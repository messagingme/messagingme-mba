import { jamaisDesabonne } from './consentement';
import { describe, it, expect, beforeAll } from 'vitest';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import type { InboxDep, InboxRouteDeps } from '../src/http/inbox';
import { creerOuvertureConversationInbox, type DepsOuvertureConversationInbox } from '../src/inbox/ouverture';
import { REGLES_PAR_DEFAUT, type CibleConversation, type ReglesAffectation } from '../src/inbox/assignment';
import type { AuteurDuChangement } from '../src/inbox/evenements';
import { inboxDepInerte, inboxInerte, sansVisiteur } from './routes-inertes';
import { DROITS, type Offre } from '../src/offres/offres';

/**
 * LES ROUTES DE L'INBOX AVEC LES GROUPES (plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`, tâche 3.5) :
 * qui réaffecte, vers qui, l'envoi à un groupe, la prise d'une conversation de son groupe, et ce que la liste annonce
 * pour chaque conversation. Les règles elles-mêmes sont tenues par `tests/inbox-assignment.test.ts` ; ici, le câblage.
 *
 * Le décor : Moi (u-moi) suis dans G1 avec Lou ; Paul est dans G2, sans moi.
 */
const SECRET = 'test-secret';
const CONV = '11111111-1111-4111-8111-111111111111';
const G1 = '22222222-2222-4222-8222-222222222222';
const G2 = '33333333-3333-4333-8333-333333333333';
const jetons: Record<string, string> = {};
beforeAll(async () => {
  for (const role of ['admin', 'manager', 'agent']) jetons[role] = await signSession({ userId: 'u-moi', tenantId: 't1', role }, SECRET);
});
const noUsers: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
const comme = (role: string) => ({ headers: { 'content-type': 'application/json', authorization: `Bearer ${jetons[role]}` } });

type Conversations = InboxDep & DepsOuvertureConversationInbox['conversations'];

function monter(o: { cible?: CibleConversation; regles?: Partial<ReglesAffectation>; inbox?: Partial<Conversations>; offre?: Offre } = {}) {
  const appels: Array<[string, ...unknown[]]> = [];
  const conversations: Conversations = {
    ...inboxDepInerte,
    listConversations: async () => [
      { id: CONV, waId: '33611', profileName: 'Julie', lastPreview: 'Oui', lastMessageAt: '2026-12-02T00:00:00.000Z', controlOwner: 'app_human',
        unread: false, assignedTo: o.cible?.assignedTo ?? null, assignedToName: null, assignedGroup: o.cible?.assignedGroup ?? null, assignedGroupName: null, enAttente: false },
    ],
    getConversationContext: async () => ({ waId: '33611', windowOpen: true, lastInboundAt: '2026-12-02T00:00:00.000Z' }),
    getMessages: async () => [],
    getDerniersRepris: async () => [],
    getControlOwner: async () => 'app_human',
    markConversationRead: async () => {},
    recordOutbound: async () => {},
    cibleDe: async (_t, id) => (id === CONV ? (o.cible ?? { assignedTo: null, assignedGroup: null }) : undefined),
    porteeDe: async (_t, acteur) => ({
      acteur, mesGroupes: new Set([G1]), mesCollegues: new Set(['u-moi', 'u-lou']), regles: { ...REGLES_PAR_DEFAUT, ...o.regles },
    }),
    membresPourAffectation: async () => [{ id: 'u-lou', nom: 'Lou' }, { id: 'u-paul', nom: 'Paul' }],
    groupesPourAffectation: async () => [{ id: G1, nom: 'Sinistres' }, { id: G2, nom: 'Résiliations' }],
    setAssignee: async (_t, id, who: string | null, _par: AuteurDuChangement) => { appels.push(['setAssignee', id, who]); return true; },
    envoyerAuGroupe: async (_t, ref, groupe) => {
      appels.push(['envoyerAuGroupe', ref, groupe]);
      return { groupe: { id: groupe, nom: 'Sinistres' }, personne: { id: 'u-lou', nom: 'Lou' } };
    },
    prendreSiLibre: async (_t, id, userId, permis) => { appels.push(['prendreSiLibre', id, userId, permis]); return true; },
    ...o.inbox,
  };
  const deps: InboxRouteDeps = {
    ...inboxInerte,
    estDesabonne: jamaisDesabonne,
    inbox: conversations,
    ouvrirConversation: creerOuvertureConversationInbox({ conversations, visiteurs: sansVisiteur, lireMediaMessage: async () => null }),
    repo: { getTenantPhoneNumberId: async () => 'pn1' },
    sendReply: async () => 'wamid.OUT',
    sendTemplateMessage: async () => 'wamid.TPL',
    agentsPeuventPrendre: async () => true,
  };
  const offre = o.offre ?? 'business';
  return {
    a: buildServer({
      queue: new FakeQueue(), auth: { users: noUsers, secret: SECRET }, inbox: deps,
      offres: { offreDe: async () => ({ offre, droits: DROITS[offre], retourEnBaseLe: null, agence: null }) },
    }),
    appels,
  };
}

const affecter = (a: ReturnType<typeof monter>['a'], role: string, corps: object) =>
  a.inject({ method: 'PATCH', url: `/tenants/t1/conversations/${CONV}/assignee`, payload: corps, ...comme(role) });

describe('réaffecter : qui, et vers qui', () => {
  it('🔴 un agent autorisé réaffecte LA SIENNE à une collègue de son groupe, jamais hors de ses groupes', async () => {
    const { a, appels } = monter({ cible: { assignedTo: 'u-moi', assignedGroup: null }, regles: { agentsPeuventReaffecter: true } });
    expect((await affecter(a, 'agent', { assignee: 'u-lou' })).statusCode).toBe(200);
    expect((await affecter(a, 'agent', { assignee: 'u-paul' })).statusCode).toBe(403);
    expect((await affecter(a, 'agent', { groupe: G2 })).statusCode).toBe(403);
    expect(appels).toEqual([['setAssignee', CONV, 'u-lou']]);
    await a.close();
  });

  it('🔴 un agent autorisé ne réaffecte pas celle d’un collègue', async () => {
    const { a, appels } = monter({ cible: { assignedTo: 'u-lou', assignedGroup: null }, regles: { agentsPeuventReaffecter: true } });
    const res = await affecter(a, 'agent', { assignee: 'u-moi' });
    expect(res.statusCode).toBe(403);
    expect(res.json<{ error: string }>().error).toContain('qui vous sont confiées');
    expect(appels).toEqual([]);
    await a.close();
  });

  it('un manager borné à ses groupes : un groupe ou un membre d’ailleurs est refusé ; les siens passent', async () => {
    const { a, appels } = monter({ cible: { assignedTo: 'u-lou', assignedGroup: null }, regles: { managersHorsGroupes: false } });
    expect((await affecter(a, 'manager', { assignee: 'u-paul' })).statusCode).toBe(403);
    expect((await affecter(a, 'manager', { groupe: G2 })).statusCode).toBe(403);
    expect((await affecter(a, 'manager', { groupe: G1 })).statusCode).toBe(200);
    expect(appels).toEqual([['envoyerAuGroupe', { conversationId: CONV }, G1]]);
    await a.close();
  });

  it('🔴 un manager qui ne voit pas la conversation reçoit 404, comme pour une inconnue', async () => {
    const { a, appels } = monter({
      cible: { assignedTo: 'u-paul', assignedGroup: null },
      regles: { visibiliteManagers: 'groupes', visibiliteManagersNonAffectees: false },
    });
    expect((await affecter(a, 'manager', { assignee: 'u-lou' })).statusCode).toBe(404);
    expect(appels).toEqual([]);
    await a.close();
  });
});

describe('envoyer à un groupe', () => {
  it('la règle du groupe choisit : la réponse dit la personne tirée', async () => {
    const { a } = monter();
    const res = await affecter(a, 'admin', { groupe: G1 });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ conversationId: CONV, assignee: 'u-lou', assigneeNom: 'Lou', groupe: null });
    await a.close();
  });

  it('personne d’éligible : le groupe garde la conversation, et la réponse le dit', async () => {
    const { a } = monter({ inbox: { envoyerAuGroupe: async (_t, _r, g) => ({ groupe: { id: g, nom: 'Sinistres' }, personne: null }) } });
    const res = await affecter(a, 'admin', { groupe: G1 });
    expect(res.json()).toEqual({ conversationId: CONV, assignee: null, assigneeNom: null, groupe: { id: G1, nom: 'Sinistres' } });
    await a.close();
  });

  it('un groupe inconnu : 404 ; un identifiant de groupe mal formé : 400', async () => {
    const { a } = monter({ inbox: { envoyerAuGroupe: async () => 'groupe_inconnu' } });
    expect((await affecter(a, 'admin', { groupe: G2 })).statusCode).toBe(404);
    expect((await affecter(a, 'admin', { groupe: 'pas-un-uuid' })).statusCode).toBe(400);
    await a.close();
  });
});

describe('les cibles du menu', () => {
  it('🔴 un agent autorisé ne voit que ses collègues et ses groupes ; non autorisé, 403', async () => {
    const autorise = monter({ regles: { agentsPeuventReaffecter: true } });
    const res = await autorise.a.inject({ method: 'GET', url: '/tenants/t1/conversations/membres-affectables', ...comme('agent') });
    expect(res.json()).toEqual({ membres: [{ id: 'u-lou', nom: 'Lou' }], groupes: [{ id: G1, nom: 'Sinistres' }] });
    await autorise.a.close();
    const interdit = monter();
    expect((await interdit.a.inject({ method: 'GET', url: '/tenants/t1/conversations/membres-affectables', ...comme('agent') })).statusCode).toBe(403);
    await interdit.a.close();
  });

  it('un admin voit tout le monde et tous les groupes', async () => {
    const { a } = monter();
    const res = await a.inject({ method: 'GET', url: '/tenants/t1/conversations/membres-affectables', ...comme('admin') });
    expect(res.json<{ membres: unknown[]; groupes: unknown[] }>().groupes).toHaveLength(2);
    expect(res.json<{ membres: unknown[] }>().membres).toHaveLength(2);
    await a.close();
  });
});

describe('prendre une conversation de son groupe', () => {
  it('🔴 un agent prend celle de son groupe ; l’écriture ne lui permet que ses groupes', async () => {
    const { a, appels } = monter({ cible: { assignedTo: null, assignedGroup: G1 } });
    const res = await a.inject({ method: 'POST', url: `/tenants/t1/conversations/${CONV}/assignee/moi`, ...comme('agent') });
    expect(res.statusCode).toBe(200);
    expect(appels).toEqual([['prendreSiLibre', CONV, 'u-moi', [G1]]]);
    await a.close();
  });

  it('🔴 jamais celle d’un groupe dont il n’est pas, et le refus dit pourquoi', async () => {
    const { a, appels } = monter({ cible: { assignedTo: null, assignedGroup: G2 } });
    const res = await a.inject({ method: 'POST', url: `/tenants/t1/conversations/${CONV}/assignee/moi`, ...comme('agent') });
    expect(res.statusCode).toBe(403);
    // L'espace permet aux agents de prendre : la raison est le groupe, pas le réglage (relecture du lot 3).
    expect(res.json<{ error: string }>().error).toContain('groupe dont vous n’êtes pas membre');
    expect(appels).toEqual([]);
    await a.close();
  });

  it('partie à un autre groupe entre la lecture et l’écriture : le 409 le dit', async () => {
    let lectures = 0;
    const { a } = monter({
      cible: { assignedTo: null, assignedGroup: G1 },
      inbox: {
        // Deux lectures avant l'écriture (l'étape de visibilité du lot 4, puis la route), la troisième après.
        cibleDe: async () => (lectures++ < 2 ? { assignedTo: null, assignedGroup: G1 } : { assignedTo: null, assignedGroup: G2 }),
        prendreSiLibre: async () => false,
      },
    });
    const res = await a.inject({ method: 'POST', url: `/tenants/t1/conversations/${CONV}/assignee/moi`, ...comme('agent') });
    expect(res.statusCode).toBe(409);
    expect(res.json<{ code: string }>().code).toBe('autre_groupe');
    await a.close();
  });

  it('un manager prend celle de n’importe quel groupe : aucune restriction à l’écriture', async () => {
    const { a, appels } = monter({ cible: { assignedTo: null, assignedGroup: G2 } });
    expect((await a.inject({ method: 'POST', url: `/tenants/t1/conversations/${CONV}/assignee/moi`, ...comme('manager') })).statusCode).toBe(200);
    expect(appels).toEqual([['prendreSiLibre', CONV, 'u-moi', null]]);
    await a.close();
  });
});

describe('la liste et la garde d’écriture', () => {
  it('chaque conversation dit ce que l’acteur peut en faire', async () => {
    const { a } = monter({ cible: { assignedTo: null, assignedGroup: G1 } });
    const res = await a.inject({ method: 'GET', url: '/tenants/t1/conversations', ...comme('agent') });
    const c = res.json<{ conversations: Array<{ peutAffecter: boolean; peutPrendre: boolean; peutEcrire: boolean }> }>().conversations[0]!;
    expect(c).toMatchObject({ peutAffecter: false, peutPrendre: true, peutEcrire: true });
    await a.close();
  });

  it('🔴 la barre de réponse suit la règle qui garde la réponse : fermée sur la conversation d’un groupe dont on n’est pas', async () => {
    const { a } = monter({ cible: { assignedTo: null, assignedGroup: G2 } });
    const res = await a.inject({ method: 'GET', url: '/tenants/t1/conversations', ...comme('agent') });
    expect(res.json<{ conversations: Array<{ peutEcrire: boolean }> }>().conversations[0]!.peutEcrire).toBe(false);
    await a.close();
  });

  it('🔴 répondre dans la conversation d’un groupe dont on n’est pas : 403, et le refus le dit', async () => {
    const { a } = monter({ cible: { assignedTo: null, assignedGroup: G2 } });
    const res = await a.inject({ method: 'POST', url: `/tenants/t1/conversations/${CONV}/reply`, payload: { text: 'Bonjour' }, ...comme('agent') });
    expect(res.statusCode).toBe(403);
    expect(res.json<{ error: string }>().error).toContain('groupe');
    await a.close();
  });
});

describe('les groupes sont du Business et de l’Entreprise (relecture du lot 3)', () => {
  it('🔴 en Pro : confier à un groupe est refusé par l’offre, rien n’est écrit', async () => {
    const { a, appels } = monter({ offre: 'pro' });
    const res = await affecter(a, 'admin', { groupe: G1 });
    expect(res.statusCode).toBe(402);
    expect(appels).toEqual([]);
    // Un membre reste confiable en Pro : l'affectation d'avant.
    expect((await affecter(a, 'admin', { assignee: 'u-lou' })).statusCode).toBe(200);
    await a.close();
  });

  it('en Pro : la liste des cibles ne propose aucun groupe, sans même les lire', async () => {
    let lus = 0;
    const { a } = monter({ offre: 'pro', inbox: { groupesPourAffectation: async () => { lus += 1; return [{ id: G1, nom: 'Sinistres' }]; } } });
    const res = await a.inject({ method: 'GET', url: '/tenants/t1/conversations/membres-affectables', ...comme('admin') });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ groupes: unknown[] }>().groupes).toEqual([]);
    expect(lus).toBe(0);
    await a.close();
  });
});
