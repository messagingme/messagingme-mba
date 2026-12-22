import { describe, it, expect } from 'vitest';
import Fastify, { type FastifyRequest } from 'fastify';
import type { Agence, EspaceMarchand } from '../src/agences/store.pg';
import type { ClientsAgenceRouteDeps } from '../src/http/clients-agence';
import { modulesDeRoutes } from '../src/server';
import { DuplicateEmailError } from '../src/user/store.pg';
import { gardesOuvertes } from './gardes';
import { GardeUsageMemoire } from './aide/usage';

/**
 * LES CLIENTS D'UNE AGENCE (0367) PAR LE REGISTRE : l'isolation de `:clientId`, posée par le module sur chacune de ses
 * routes. La base qui répond à `contexte` : `tests/integration/agences-clients.integration.test.ts`.
 */
const uuid = (n: number): string => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [AGENCE, AUTRE_AGENCE, MARCHAND, MARCHAND_DE_L_AUTRE, DIRECT, INVENTE] = [1, 2, 3, 4, 5, 6].map(uuid) as [string, string, string, string, string, string];
/** Qui appartient à qui : l'espace marchand et l'espace de son agence. */
const RATTACHES: Record<string, string> = { [MARCHAND]: AGENCE, [MARCHAND_DE_L_AUTRE]: AUTRE_AGENCE };

function monter(o: { suspendue?: boolean; plafondFree?: number } = {}) {
  const agences = new Map<string, Agence>([AGENCE, AUTRE_AGENCE].map((t) => [t, {
    id: `g-${t}`, tenantId: t, nom: 'Agence', plafondFree: o.plafondFree ?? 20, suspendueLe: o.suspendue ? '2026-12-22T00:00:00.000Z' : null,
  }]));
  const ecrits: string[] = [];
  const invites: Array<{ tenant: string; email: string; role: string }> = [];
  const audit: Array<{ tenantId: string; action: string }> = [];
  const invalides: string[] = [];
  const formules = new Map<string, 'base' | 'solo' | 'pro'>([[MARCHAND, 'solo'], [MARCHAND_DE_L_AUTRE, 'pro']]);
  const deps: ClientsAgenceRouteDeps = {
    agences: {
      contexte: async (t, client) => {
        const agence = agences.get(t);
        return agence ? { agence, estClient: client !== null && RATTACHES[client] === t } : null;
      },
      marchands: async (ids) => new Map(ids.map((id) => [id, [{ id: MARCHAND, nom: 'Boutique', formule: 'solo' } as EspaceMarchand]])),
      creerMarchand: async (id, nom, formule) => {
        if (formule === 'base' && (o.plafondFree ?? 20) === 0) return 'plafond_free';
        ecrits.push(`creer ${id} ${nom} ${formule}`);
        return { id: uuid(7) };
      },
      changerFormule: async (id, client, formule) => {
        const avant = formules.get(client)!;
        ecrits.push(`formule ${id} ${client} ${formule}`);
        return { avant };
      },
    },
    invitation: {
      users: {
        createPending: async (tenant: string, email: string, role: string) => {
          if (email === 'deja@exemple.test') throw new DuplicateEmailError();
          invites.push({ tenant, email, role });
          return { id: 'u-neuf', email, name: null, role, pending: true, disabled: false, agence: false, lastLoginAt: null, createdAt: '' };
        },
        getById: async () => null,
        getTenantName: async () => 'Boutique',
      },
      createInviteToken: async () => 'jeton', appUrl: 'https://console.exemple.test',
    },
    audit: async (tenantId, _acteur, action) => { audit.push({ tenantId, action }); },
    invaliderOffre: (t) => { invalides.push(t); },
  };
  return { deps, ecrits, invites, audit, invalides };
}

/** Le module, monté PAR LE REGISTRE (étape d'espace comprise), pour la session de l'espace `espace`. */
async function app(deps: ClientsAgenceRouteDeps, espace: string) {
  const f = Fastify({ logger: false });
  const routes: Array<{ methode: string; chemin: string }> = [];
  f.addHook('onRoute', (r) => { for (const m of [r.method].flat()) if (m !== 'HEAD') routes.push({ methode: m, chemin: r.path }); });
  const session = async (req: FastifyRequest): Promise<void> => { (req as { auth?: unknown }).auth = { tenantId: espace, userId: 'u1', role: 'admin' }; };
  const module = modulesDeRoutes({ clientsAgence: deps } as never, new GardeUsageMemoire(120, 0, () => Date.now(), 0)).find((m) => m.nom === 'clientsAgence')!;
  module.monte(f, { ...gardesOuvertes, auth: session, admin: session, encadrement: session, adminOuLien: session });
  await f.ready();
  return { f, routes };
}
/** Un corps juste pour chaque écriture : un refus vient de l'isolation, jamais de la forme. */
const CORPS: Record<string, unknown> = {
  'POST /tenants/:tenantId/clients': { nom: 'Boutique', formule: 'solo' },
  'PATCH /tenants/:tenantId/clients/:clientId': { formule: 'pro' },
  'POST /tenants/:tenantId/clients/:clientId/invitations': { email: 'chef@exemple.test' },
};
const appeler = async (a: Awaited<ReturnType<typeof app>>, r: { methode: string; chemin: string }, espace: string, client = INVENTE, corps?: unknown) => {
  const payload = corps ?? CORPS[`${r.methode} ${r.chemin}`];
  return a.f.inject({
    method: r.methode as never, url: r.chemin.replace(':tenantId', espace).replace(':clientId', client),
    ...(payload === undefined ? {} : { payload: payload as object }),
  });
};
const FORMULE = { methode: 'PATCH', chemin: '/tenants/:tenantId/clients/:clientId' };
const CREER = { methode: 'POST', chemin: '/tenants/:tenantId/clients' };
const LISTE = { methode: 'GET', chemin: '/tenants/:tenantId/clients' };
const INVITER = { methode: 'POST', chemin: '/tenants/:tenantId/clients/:clientId/invitations' };

describe('les clients d’une agence', () => {
  it('🔴 chaque route à :clientId du registre refuse en 404 tout espace qui n’est pas un marchand de CETTE agence, sans rien écrire', async () => {
    const m = monter();
    const a = await app(m.deps, AGENCE);
    const cibles = a.routes.filter((r) => r.chemin.includes(':clientId'));
    expect(cibles.length).toBeGreaterThan(0);
    for (const r of cibles) {
      const reponses = new Set<string>();
      for (const client of [MARCHAND_DE_L_AUTRE, DIRECT, AGENCE, AUTRE_AGENCE, INVENTE, 'pas-un-uuid']) {
        const res = await appeler(a, r, AGENCE, client);
        expect(res.statusCode, `${r.methode} ${r.chemin} ${client}`).toBe(404);
        reponses.add(res.body);
      }
      // La même réponse partout : elle ne dit pas qu'un espace existe ailleurs.
      expect(reponses.size).toBe(1);
      // Le témoin : son propre marchand passe.
      expect((await appeler(a, r, AGENCE, MARCHAND)).statusCode, `${r.methode} ${r.chemin}`).toBeLessThan(300);
    }
    expect(m.ecrits.every((e) => e.includes(MARCHAND))).toBe(true);
    expect(m.invites.every((i) => i.tenant === MARCHAND)).toBe(true);
    await a.f.close();
  });

  it('🔴 un espace sans agence, celui d’un marchand compris : 404 partout, sur chaque route du module', async () => {
    for (const espace of [DIRECT, MARCHAND]) {
      const m = monter();
      const a = await app(m.deps, espace);
      for (const r of a.routes) expect((await appeler(a, r, espace, MARCHAND)).statusCode, `${r.methode} ${r.chemin}`).toBe(404);
      expect([m.ecrits, m.invites, m.audit]).toEqual([[], [], []]);
      await a.f.close();
    }
  });

  it('🔴 une agence suspendue lit sa liste, et chaque écriture du module est refusée en 409', async () => {
    const m = monter({ suspendue: true });
    const a = await app(m.deps, AGENCE);
    const liste = await appeler(a, LISTE, AGENCE);
    expect(liste.statusCode).toBe(200);
    expect(liste.json()).toMatchObject({ agence: { nom: 'Agence', plafondFree: 20, suspendue: true }, clients: [{ id: MARCHAND }] });
    const ecritures = a.routes.filter((r) => r.methode !== 'GET');
    expect(ecritures.length).toBe(Object.keys(CORPS).length);
    for (const r of ecritures) {
      const res = await appeler(a, r, AGENCE, MARCHAND);
      expect(res.statusCode, `${r.methode} ${r.chemin}`).toBe(409);
      expect(res.json()).toMatchObject({ code: 'agence_suspendue' });
    }
    expect([m.ecrits, m.invites, m.audit]).toEqual([[], [], []]);
    await a.f.close();
  });

  it('ouvrir un client : le nom rogné, la formule choisie, tracé chez l’agence et chez le marchand', async () => {
    const m = monter();
    const a = await app(m.deps, AGENCE);
    const res = await appeler(a, CREER, AGENCE, '', { nom: '  Boutique  ', formule: 'pro' });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ id: uuid(7), nom: 'Boutique', formule: 'pro' });
    expect(m.ecrits).toEqual([`creer g-${AGENCE} Boutique pro`]);
    expect(m.audit.map((e) => [e.tenantId, e.action])).toEqual([[AGENCE, 'agence.client_cree'], [uuid(7), 'agence.client_cree']]);
    await a.f.close();
  });

  it('un corps faux est refusé en 400 : nom vide, formule inconnue ou en trop, champ inconnu', async () => {
    const m = monter();
    const a = await app(m.deps, AGENCE);
    for (const corps of [{ nom: ' ', formule: 'pro' }, { nom: 'x', formule: 'entreprise' }, { nom: 'x' }, { nom: 'x', formule: 'pro', agenceId: 'g' }]) {
      expect((await appeler(a, CREER, AGENCE, '', corps)).statusCode).toBe(400);
    }
    for (const corps of [{}, { formule: 'business' }, { formule: 'pro', tenantId: DIRECT }]) {
      expect((await appeler(a, FORMULE, AGENCE, MARCHAND, corps)).statusCode).toBe(400);
    }
    expect((await appeler(a, INVITER, AGENCE, MARCHAND, { email: 'a@exemple.test', role: 'agent' })).statusCode).toBe(400);
    expect((await appeler(a, INVITER, AGENCE, MARCHAND, { email: 'pas-une-adresse' })).statusCode).toBe(400);
    expect([m.ecrits, m.invites]).toEqual([[], []]);
    await a.f.close();
  });

  it('le plafond de Free atteint : 409, le nombre et quoi faire', async () => {
    const m = monter({ plafondFree: 0 });
    const a = await app(m.deps, AGENCE);
    const res = await appeler(a, CREER, AGENCE, '', { nom: 'Boutique', formule: 'base' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'plafond_free' });
    await a.f.close();
  });

  it('🔴 changer la formule vide le cache de l’offre du marchand ; la même formule redemandée ne se trace pas', async () => {
    const m = monter();
    const a = await app(m.deps, AGENCE);
    expect((await appeler(a, FORMULE, AGENCE, MARCHAND, { formule: 'pro' })).statusCode).toBe(200);
    expect(m.invalides).toEqual([MARCHAND]);
    expect(m.audit.map((e) => e.action)).toEqual(['agence.formule_changee', 'agence.formule_changee']);
    expect((await appeler(a, FORMULE, AGENCE, MARCHAND, { formule: 'solo' })).statusCode).toBe(200);
    expect(m.audit).toHaveLength(2);
    await a.f.close();
  });

  it('inviter chez un client : un administrateur, dans SON espace', async () => {
    const m = monter();
    const a = await app(m.deps, AGENCE);
    expect((await appeler(a, INVITER, AGENCE, MARCHAND)).statusCode).toBe(201);
    expect(m.invites).toEqual([{ tenant: MARCHAND, email: 'chef@exemple.test', role: 'admin' }]);
    expect(m.audit.map((e) => e.tenantId).sort()).toEqual([AGENCE, MARCHAND].sort());
    expect((await appeler(a, INVITER, AGENCE, MARCHAND, { email: 'deja@exemple.test' })).statusCode).toBe(409);
    await a.f.close();
  });
});
