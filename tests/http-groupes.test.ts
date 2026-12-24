import { describe, it, expect, beforeAll } from 'vitest';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import type { GroupesDep, GroupesRouteDeps } from '../src/http/groupes';
import type { Groupe } from '../src/inbox/groupes.pg';
import { DROITS, type Offre } from '../src/offres/offres';
import { REGLES_PAR_DEFAUT } from '../src/inbox/assignment';

/**
 * LES ROUTES DES GROUPES DE L'INBOX (plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`, lot 2) : admins
 * seulement, Business et Entreprise seulement, corps lus par leur schéma, chaque écriture au journal sans le nom du groupe.
 * L'isolation entre espaces est prouvée par `tests/scope-tenant.test.ts` (chaque route d'un module `tenant`) et par le
 * test d'intégration du magasin.
 */

const SECRET = 'test-secret';
const G1 = '11111111-1111-4111-8111-111111111111';
const U1 = '22222222-2222-4222-8222-222222222222';
const tokens: Record<string, string> = {};
beforeAll(async () => {
  for (const role of ['admin', 'manager', 'agent']) tokens[role] = await signSession({ userId: `u-${role}`, tenantId: 't1', role }, SECRET);
});
const noUsers: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
const h = (role: string) => ({ headers: { 'content-type': 'application/json', authorization: `Bearer ${tokens[role]}` } });

const GROUPE: Groupe = { id: G1, nom: 'Sinistres', regle: 'aucune', conversations: 2, membres: [] };

interface Trace { action: string; target: { kind: string; id: string }; detail: Record<string, unknown> | undefined }

function app(opts: { offre?: Offre; groupes?: Partial<GroupesDep>; consoleDuMarchand?: (t: string) => Promise<string | null> } = {}) {
  const appels: Array<[string, ...unknown[]]> = [];
  const journal: Trace[] = [];
  const groupes: GroupesDep = {
    lister: async (t) => { appels.push(['lister', t]); return [GROUPE]; },
    creer: async (t, nom) => { appels.push(['creer', t, nom]); return nom === 'Pris' ? 'nom_pris' : { ...GROUPE, nom }; },
    modifier: async (t, id, patch) => { appels.push(['modifier', t, id, patch]); return id === G1 ? { ...GROUPE, ...patch } : null; },
    supprimer: async (t, id) => { appels.push(['supprimer', t, id]); return id === G1 ? { rendues: 2 } : null; },
    poserMembre: async (t, id, u, poids) => { appels.push(['poserMembre', t, id, u, poids]); return id === G1 && u === U1; },
    retirerMembre: async (t, id, u) => { appels.push(['retirerMembre', t, id, u]); return id === G1 && u === U1; },
    reglesAffectation: async (t) => { appels.push(['regles', t]); return { ...REGLES_PAR_DEFAUT }; },
    poserReglesAffectation: async (t, patch) => {
      appels.push(['poserRegles', t, patch]);
      return { ...REGLES_PAR_DEFAUT, ...patch };
    },
    ...opts.groupes,
  };
  const deps: GroupesRouteDeps = {
    groupes,
    audit: async (_tenant, _actor, action, target, detail) => { journal.push({ action, target, detail }); },
  };
  const offre = opts.offre ?? 'business';
  const server = buildServer({
    queue: new FakeQueue(),
    auth: { users: noUsers, secret: SECRET },
    groupes: deps,
    ...(opts.consoleDuMarchand ? { consoleDuMarchand: opts.consoleDuMarchand } : {}),
    offres: { offreDe: async () => ({ offre, droits: DROITS[offre], retourEnBaseLe: null, agence: null }) },
  });
  return { server, appels, journal };
}

describe('groupes : qui y a accès', () => {
  it.each(['manager', 'agent'])('🔴 un %s ne lit ni n’écrit les groupes (403)', async (role) => {
    const { server, appels } = app();
    expect((await server.inject({ method: 'GET', url: '/tenants/t1/groupes', ...h(role) })).statusCode).toBe(403);
    expect((await server.inject({ method: 'POST', url: '/tenants/t1/groupes', payload: { nom: 'X' }, ...h(role) })).statusCode).toBe(403);
    expect(appels).toEqual([]);
    await server.close();
  });

  it('🔴 le refus d’une offre, chez le client d’une agence : ni notre formule, ni notre adresse ; ailleurs, inchangé', async () => {
    for (const [console_, attendu] of [['https://paul.agences.exemple', /Voyez avec votre agence\.$/], [null, /Passez en .* : https?:\/\/.*\/offre$/]] as const) {
      const { server } = app({ offre: 'pro', consoleDuMarchand: async (t) => (t === 't1' ? console_ : null) });
      const corps = (await server.inject({ method: 'GET', url: '/tenants/t1/groupes', ...h('admin') })).json() as { error: string; code: string; upgradeUrl: string };
      expect(corps.error).toMatch(attendu);
      expect(corps.code).toBe('plan_feature_unavailable');
      if (console_ !== null) expect([corps.upgradeUrl, corps.error.includes('Passez')]).toEqual([`${console_}/offre`, false]);
      await server.close();
    }
  });

  it('🔴 en Pro, la fonction est fermée (402), même pour un admin', async () => {
    const { server, appels } = app({ offre: 'pro' });
    const res = await server.inject({ method: 'GET', url: '/tenants/t1/groupes', ...h('admin') });
    expect(res.statusCode).toBe(402);
    expect(appels).toEqual([]);
    await server.close();
  });

  it('un admin en Business lit les groupes de son espace', async () => {
    const { server, appels } = app();
    const res = await server.inject({ method: 'GET', url: '/tenants/t1/groupes', ...h('admin') });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ groupes: Groupe[] }>().groupes[0]?.nom).toBe('Sinistres');
    expect(appels).toEqual([['lister', 't1']]);
    await server.close();
  });
});

describe('groupes : créer, modifier, supprimer', () => {
  it.each([[{}], [{ nom: '   ' }], [{ nom: 'x'.repeat(61) }], [{ nom: 'Ok', autre: 1 }]])('création refusée : %j (400)', async (corps) => {
    const { server, appels } = app();
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/groupes', payload: corps, ...h('admin') });
    expect(res.statusCode).toBe(400);
    expect(appels).toEqual([]);
    await server.close();
  });

  it('création : le nom ramené à ses bords, 201, au journal sans le nom', async () => {
    const { server, appels, journal } = app();
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/groupes', payload: { nom: '  Sinistres  ' }, ...h('admin') });
    expect(res.statusCode).toBe(201);
    expect(appels).toEqual([['creer', 't1', 'Sinistres']]);
    expect(journal).toEqual([{ action: 'groupe.cree', target: { kind: 'groupe', id: G1 }, detail: {} }]);
    await server.close();
  });

  it('un nom déjà pris : 409, rien au journal', async () => {
    const { server, journal } = app();
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/groupes', payload: { nom: 'Pris' }, ...h('admin') });
    expect(res.statusCode).toBe(409);
    expect(res.json<{ code: string }>().code).toBe('nom_pris');
    expect(journal).toEqual([]);
    await server.close();
  });

  it('modifier : rien à changer ou une règle inconnue = 400 ; un groupe inconnu ou un identifiant mal formé = 404', async () => {
    const { server } = app();
    const patch = (url: string, payload: unknown) => server.inject({ method: 'PATCH', url, payload: payload as object, ...h('admin') });
    expect((await patch(`/tenants/t1/groupes/${G1}`, {})).statusCode).toBe(400);
    expect((await patch(`/tenants/t1/groupes/${G1}`, { regle: 'fifo' })).statusCode).toBe(400);
    expect((await patch('/tenants/t1/groupes/33333333-3333-4333-8333-333333333333', { regle: 'hasard' })).statusCode).toBe(404);
    expect((await patch('/tenants/t1/groupes/pas-un-uuid', { regle: 'hasard' })).statusCode).toBe(404);
    await server.close();
  });

  it('changer la règle : 200, et le journal dit la règle', async () => {
    const { server, journal } = app();
    const res = await server.inject({ method: 'PATCH', url: `/tenants/t1/groupes/${G1}`, payload: { regle: 'tour_de_role' }, ...h('admin') });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ groupe: Groupe }>().groupe.regle).toBe('tour_de_role');
    expect(journal).toEqual([{ action: 'groupe.modifie', target: { kind: 'groupe', id: G1 }, detail: { champs: ['regle'], regle: 'tour_de_role' } }]);
    await server.close();
  });

  it('supprimer : rend le nombre de conversations revenues au pot commun, et le journal aussi', async () => {
    const { server, journal } = app();
    const res = await server.inject({ method: 'DELETE', url: `/tenants/t1/groupes/${G1}`, ...h('admin') });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ conversationsRendues: number }>().conversationsRendues).toBe(2);
    expect(journal[0]).toEqual({ action: 'groupe.supprime', target: { kind: 'groupe', id: G1 }, detail: { conversations_rendues: 2 } });
    await server.close();
  });
});

describe('groupes : les membres', () => {
  it.each([[{ poids: 101 }], [{ poids: -1 }], [{ poids: 50.5 }], [{ poids: '50' }]])('poids refusé : %j (400)', async (corps) => {
    const { server, appels } = app();
    const res = await server.inject({ method: 'PUT', url: `/tenants/t1/groupes/${G1}/membres/${U1}`, payload: corps, ...h('admin') });
    expect(res.statusCode).toBe(400);
    expect(appels).toEqual([]);
    await server.close();
  });

  it('mettre un membre avec un poids : 200, le poids transmis, au journal', async () => {
    const { server, appels, journal } = app();
    const res = await server.inject({ method: 'PUT', url: `/tenants/t1/groupes/${G1}/membres/${U1}`, payload: { poids: 50 }, ...h('admin') });
    expect(res.statusCode).toBe(200);
    expect(appels).toEqual([['poserMembre', 't1', G1, U1, 50]]);
    expect(journal).toEqual([{ action: 'groupe.membre_pose', target: { kind: 'groupe', id: G1 }, detail: { membre: U1, poids: 50 } }]);
    await server.close();
  });

  it('sans corps : le poids reste au magasin (100 à l’entrée, inchangé ensuite)', async () => {
    const { server, appels } = app();
    const res = await server.inject({ method: 'PUT', url: `/tenants/t1/groupes/${G1}/membres/${U1}`, ...h('admin') });
    expect(res.statusCode).toBe(200);
    expect(appels).toEqual([['poserMembre', 't1', G1, U1, undefined]]);
    await server.close();
  });

  it('un membre ou un groupe hors de l’espace : 404, rien au journal', async () => {
    const { server, journal } = app();
    const autre = '44444444-4444-4444-8444-444444444444';
    expect((await server.inject({ method: 'PUT', url: `/tenants/t1/groupes/${G1}/membres/${autre}`, ...h('admin') })).statusCode).toBe(404);
    expect((await server.inject({ method: 'DELETE', url: `/tenants/t1/groupes/${G1}/membres/${autre}`, ...h('admin') })).statusCode).toBe(404);
    expect(journal).toEqual([]);
    await server.close();
  });

  it('retirer un membre : 200, au journal', async () => {
    const { server, journal } = app();
    const res = await server.inject({ method: 'DELETE', url: `/tenants/t1/groupes/${G1}/membres/${U1}`, ...h('admin') });
    expect(res.statusCode).toBe(200);
    expect(journal).toEqual([{ action: 'groupe.membre_retire', target: { kind: 'groupe', id: G1 }, detail: { membre: U1 } }]);
    await server.close();
  });
});

describe('les deux règles de réaffectation (lot 3, Paramètres > Général)', () => {
  it('🔴 réservées aux admins (403) et au Business (402), lecture comprise', async () => {
    for (const role of ['manager', 'agent']) {
      const { server, appels } = app();
      expect((await server.inject({ method: 'GET', url: '/tenants/t1/regles-affectation', ...h(role) })).statusCode).toBe(403);
      expect((await server.inject({ method: 'PATCH', url: '/tenants/t1/regles-affectation', payload: { managersHorsGroupes: false }, ...h(role) })).statusCode).toBe(403);
      expect(appels).toEqual([]);
      await server.close();
    }
    const pro = app({ offre: 'pro' });
    expect((await pro.server.inject({ method: 'GET', url: '/tenants/t1/regles-affectation', ...h('admin') })).statusCode).toBe(402);
    expect((await pro.server.inject({ method: 'PATCH', url: '/tenants/t1/regles-affectation', payload: { managersHorsGroupes: false }, ...h('admin') })).statusCode).toBe(402);
    expect(pro.appels).toEqual([]);
    await pro.server.close();
  });

  it('un admin lit les deux règles de son espace', async () => {
    const { server, appels } = app();
    const res = await server.inject({ method: 'GET', url: '/tenants/t1/regles-affectation', ...h('admin') });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(REGLES_PAR_DEFAUT);
    expect(appels).toEqual([['regles', 't1']]);
    await server.close();
  });

  it('🔴 une règle changée passe au journal avec avant et après ; une écriture sans changement n’y laisse rien', async () => {
    const { server, appels, journal } = app();
    const res = await server.inject({ method: 'PATCH', url: '/tenants/t1/regles-affectation', payload: { agentsPeuventReaffecter: true }, ...h('admin') });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ...REGLES_PAR_DEFAUT, agentsPeuventReaffecter: true });
    expect(appels).toContainEqual(['poserRegles', 't1', { agentsPeuventReaffecter: true }]);
    expect(journal).toEqual([{
      action: 'settings.regles_affectation', target: { kind: 'tenant', id: 't1' },
      detail: { avant: REGLES_PAR_DEFAUT, apres: { ...REGLES_PAR_DEFAUT, agentsPeuventReaffecter: true } },
    }]);
    const pareil = await server.inject({ method: 'PATCH', url: '/tenants/t1/regles-affectation', payload: { managersHorsGroupes: true }, ...h('admin') });
    expect(pareil.statusCode).toBe(200);
    expect(journal).toHaveLength(1);
    await server.close();
  });

  it('un corps vide, une clé inconnue ou une valeur non booléenne : 400, rien n’est écrit', async () => {
    const { server, appels } = app();
    for (const payload of [{}, { autre: true }, { agentsPeuventReaffecter: 'oui' }, { managersHorsGroupes: null },
      { visibiliteAgents: 'tout' }, { visibiliteManagers: 'collegues' }, { visibiliteAgentsNonAffectees: 'non' }]) {
      expect((await server.inject({ method: 'PATCH', url: '/tenants/t1/regles-affectation', payload, ...h('admin') })).statusCode).toBe(400);
    }
    expect(appels).toEqual([]);
    await server.close();
  });
});

describe('la visibilité réglée par la même route (lot 4)', () => {
  it('🔴 un admin règle ce que voient agents et managers ; le journal porte les six règles avant et après', async () => {
    const { server, appels, journal } = app();
    const corps = { visibiliteAgents: 'siennes', visibiliteAgentsNonAffectees: false, visibiliteManagers: 'groupes', visibiliteManagersNonAffectees: false };
    const res = await server.inject({ method: 'PATCH', url: '/tenants/t1/regles-affectation', payload: corps, ...h('admin') });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ...REGLES_PAR_DEFAUT, ...corps });
    expect(appels).toContainEqual(['poserRegles', 't1', corps]);
    expect(journal).toEqual([{ action: 'settings.regles_affectation', target: { kind: 'tenant', id: 't1' }, detail: { avant: REGLES_PAR_DEFAUT, apres: { ...REGLES_PAR_DEFAUT, ...corps } } }]);
    await server.close();
  });
});
