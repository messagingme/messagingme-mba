import { jamaisDesabonne } from './consentement';
import { describe, it, expect, beforeAll } from 'vitest';
import Fastify from 'fastify';
import { gardesOuvertes } from './gardes';
import { buildServer, modulesDeRoutes } from '../src/server';
import { GardeUsageMemoire } from './aide/usage';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import type { InboxRouteDeps } from '../src/http/inbox';
import { creerOuvertureConversationInbox } from '../src/inbox/ouverture';
import { REGLES_PAR_DEFAUT, type ReglesAffectation } from '../src/inbox/assignment';
import { inboxDepInerte, inboxInerte, sansVisiteur } from './routes-inertes';

/**
 * 🔴 UNE CONVERSATION INVISIBLE EST UNE CONVERSATION INCONNUE (groupes de l'Inbox, lot 4, spec § 7.5). Chaque route de
 * l'Inbox qui prend une conversation (`:conversationId`) répond 404, sans que son handler ne tourne, à un agent réglé sur
 * « les siennes » qui vise la conversation d'un collègue. La liste des routes se LIT dans le module monté (Fastify), pas
 * dans ce fichier : une route ajoutée demain y entre seule, et doit passer l'étape de visibilité (`etapeVisibilite`).
 */
const SECRET = 'test-secret';
const CONV = '55555555-5555-4555-8555-555555555555';
const MSG = '66666666-6666-4666-8666-666666666666';
let jetonAgent = '';
let jetonAdmin = '';
beforeAll(async () => {
  jetonAgent = await signSession({ userId: 'u-moi', tenantId: 't1', role: 'agent' }, SECRET);
  jetonAdmin = await signSession({ userId: 'u-admin', tenantId: 't1', role: 'admin' }, SECRET);
});
const noUsers: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };

/** Les routes `:conversationId` du module Inbox, lues dans le module monté seul (hors HEAD, doublon de GET). */
async function routesDUneConversation(): Promise<Array<{ methode: string; chemin: string }>> {
  const bouchon = (): unknown => new Proxy(function () {} as never, {
    get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : bouchon()),
    apply: () => bouchon(),
  });
  const toutBouchonne = new Proxy({}, { get: (_c, p) => (typeof p === 'symbol' ? undefined : bouchon()) }) as never;
  const inbox = modulesDeRoutes(toutBouchonne, new GardeUsageMemoire(120, 0, () => Date.now(), 0)).find((m) => m.nom === 'inbox')!;
  const app = Fastify({ logger: false });
  const routes: Array<{ methode: string; chemin: string }> = [];
  app.addHook('onRoute', (r) => {
    if (!r.path.includes(':conversationId')) return;
    for (const methode of [r.method].flat()) if (methode !== 'HEAD') routes.push({ methode, chemin: r.path });
  });
  inbox.monte(app, gardesOuvertes);
  await app.ready();
  await app.close();
  return routes;
}

/** Le serveur, et le compte des appels de dépendances AUTRES que ceux de l'étape (la cible et la portée). */
function monter(regles: Partial<ReglesAffectation>) {
  let appels = 0;
  const compter = <T extends object>(o: T, permis: ReadonlySet<string> = new Set()): T => new Proxy(o, {
    get: (cible, p) => {
      const v = Reflect.get(cible, p);
      if (typeof v !== 'function' || typeof p === 'symbol' || permis.has(p)) return v;
      return (...a: unknown[]) => { appels += 1; return (v as (...x: unknown[]) => unknown).apply(cible, a); };
    },
  });
  const conversations = compter({
    ...inboxDepInerte,
    cibleDe: async () => ({ assignedTo: 'u-collegue', assignedGroup: null }),
    porteeDe: async (_t: string, acteur: { userId: string | null; role: string | null }) => ({
      acteur, mesGroupes: new Set<string>(), mesCollegues: new Set<string>(), regles: { ...REGLES_PAR_DEFAUT, ...regles },
    }),
  }, new Set(['cibleDe', 'porteeDe']));
  const deps: InboxRouteDeps = compter({
    ...inboxInerte,
    estDesabonne: jamaisDesabonne,
    inbox: conversations as never,
    ouvrirConversation: creerOuvertureConversationInbox({ conversations: conversations as never, visiteurs: sansVisiteur, lireMediaMessage: async () => null }),
    repo: { getTenantPhoneNumberId: async () => 'pn1' },
    sendReply: async () => 'wamid.OUT',
    sendTemplateMessage: async () => 'wamid.TPL',
    agentsPeuventPrendre: async () => true,
  }, new Set(['inbox']));
  const a = buildServer({ queue: new FakeQueue(), auth: { users: noUsers, secret: SECRET }, inbox: deps });
  return { a, appels: () => appels };
}

const adresse = (chemin: string): string => chemin.replace(':tenantId', 't1').replace(':conversationId', CONV).replace(/:[A-Za-z_]+/g, MSG);

describe('la visibilité tient sur chaque route d’une conversation (lot 4)', () => {
  it('garde de la garde : le module porte bien des routes d’une conversation, rangements et envois compris', async () => {
    const routes = await routesDUneConversation();
    expect(routes.length).toBeGreaterThan(20);
    const chemins = routes.map((r) => `${r.methode} ${r.chemin}`);
    for (const attendu of ['POST /tenants/:tenantId/conversations/:conversationId/reply', 'GET /tenants/:tenantId/conversations/:conversationId/messages',
      'POST /tenants/:tenantId/conversations/:conversationId/archive', 'PATCH /tenants/:tenantId/conversations/:conversationId/assignee']) {
      expect(chemins).toContain(attendu);
    }
  });

  it('🔴 un agent en « les siennes » : 404 « conversation inconnue » sur CHAQUE route, sans qu’aucun handler ne tourne', async () => {
    const routes = await routesDUneConversation();
    const { a, appels } = monter({ visibiliteAgents: 'siennes', visibiliteAgentsNonAffectees: false });
    const fautes: string[] = [];
    for (const r of routes) {
      const avant = appels();
      const res = await a.inject({
        method: r.methode as never, url: `/tenants${adresse(r.chemin).slice('/tenants'.length)}`,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${jetonAgent}` }, payload: r.methode === 'GET' || r.methode === 'DELETE' ? undefined : {},
      });
      // Une route réservée aux admins refuse l'agent par sa garde de rôle, AVANT l'étape : un 403 qui ne dit rien de la
      // conversation, lui non plus. Dans les deux cas, aucune dépendance n'a tourné.
      const inconnue = res.statusCode === 404 && res.json<{ error: string }>().error === 'conversation inconnue';
      const roleRefuse = res.statusCode === 403 && res.json<{ error: string }>().error === 'action réservée aux administrateurs';
      const juste = (inconnue || roleRefuse) && appels() === avant;
      if (!juste) fautes.push(`${r.methode} ${r.chemin} -> ${res.statusCode} ${res.body.slice(0, 60)} appels=${appels() - avant}`);
    }
    expect(fautes, `routes qui laissent passer une conversation invisible : ${fautes.join(' ; ')}`).toEqual([]);
    await a.close();
  });

  it('🔴 sous une autre forme (sans tirets, entre accolades), l’identifiant ne contourne pas l’étape : 404, aucun handler', async () => {
    // Postgres lit ces deux formes comme le même uuid (`uuid_in`) : une route qui cherche `where id = $2` trouverait la vraie
    // conversation. Le faux magasin fait de même (sa `cibleDe` répond quelle que soit la forme). Relecture du lot 4.
    const routes = await routesDUneConversation();
    const { a, appels } = monter({ visibiliteAgents: 'siennes', visibiliteAgentsNonAffectees: false });
    const fautes: string[] = [];
    for (const forme of [CONV.replace(/-/g, ''), `{${CONV}}`]) {
      for (const r of routes) {
        const avant = appels();
        const url = r.chemin.replace(':tenantId', 't1').replace(':conversationId', encodeURIComponent(forme)).replace(/:[A-Za-z_]+/g, MSG);
        const res = await a.inject({
          method: r.methode as never, url,
          headers: { 'content-type': 'application/json', authorization: `Bearer ${jetonAgent}` }, payload: r.methode === 'GET' || r.methode === 'DELETE' ? undefined : {},
        });
        const inconnue = res.statusCode === 404 && res.json<{ error: string }>().error === 'conversation inconnue';
        const roleRefuse = res.statusCode === 403 && res.json<{ error: string }>().error === 'action réservée aux administrateurs';
        if (!((inconnue || roleRefuse) && appels() === avant)) fautes.push(`${forme} ${r.methode} ${r.chemin} -> ${res.statusCode} appels=${appels() - avant}`);
      }
    }
    expect(fautes, `routes contournées par une autre forme de l’identifiant : ${fautes.join(' ; ')}`).toEqual([]);
    await a.close();
  });

  it('l’affectation dit inconnue une forme non canonique, même à un admin : jamais lue comme le pot commun', async () => {
    const { a, appels } = monter({});
    for (const forme of [CONV.replace(/-/g, ''), `{${CONV}}`]) {
      const avant = appels();
      const res = await a.inject({
        method: 'PATCH', url: `/tenants/t1/conversations/${encodeURIComponent(forme)}/assignee`,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${jetonAdmin}` }, payload: { assignee: null },
      });
      expect(res.statusCode, forme).toBe(404);
      expect(appels(), forme).toBe(avant);
    }
    await a.close();
  });

  it('l’autre sens : visible (toute l’entreprise), ou vue par un admin, la conversation n’est jamais refusée par l’étape', async () => {
    const routes = await routesDUneConversation();
    for (const [regles, jeton] of [[{ visibiliteAgents: 'entreprise' as const }, jetonAgent], [{ visibiliteAgents: 'siennes' as const }, jetonAdmin]] as const) {
      const { a, appels } = monter(regles);
      const refusMuets: string[] = [];
      for (const r of routes) {
        const avant = appels();
        const res = await a.inject({
          method: r.methode as never, url: adresse(r.chemin),
          headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` }, payload: r.methode === 'GET' || r.methode === 'DELETE' ? undefined : {},
        });
        // Le critère inverse du cas précédent : le refus de l'étape est un 404 rendu SANS qu'aucune dépendance ne tourne.
        // Un handler qui répond lui-même (un 400 sur un corps vide, un 404 de SA lecture) a tourné : ce n'est pas l'étape.
        if (res.statusCode === 404 && appels() === avant && res.body === '{"error":"conversation inconnue"}' && !r.chemin.endsWith('/detail')) {
          refusMuets.push(`${r.methode} ${r.chemin}`);
        }
      }
      expect(refusMuets, `refusées par l’étape alors que la conversation est visible : ${refusMuets.join(' ; ')}`).toEqual([]);
      await a.close();
    }
  });
});
