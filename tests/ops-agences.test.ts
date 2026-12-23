import { describe, it, expect, beforeAll } from 'vitest';
import type { Agence, EspaceMarchand } from '../src/agences/store.pg';
import { signSession } from '../src/auth/token';
import type { OpsAgencesDeps } from '../src/http/ops-agences';
import { buildServer } from '../src/server';
import { accesOps, ADRESSE_OPS, SECRET_OPS } from './acces-ops';
import { FakeQueue } from './fake-queue';
import { capturerJournal } from './journal';

/** LES AGENCES DANS /ops (0367), par le vrai câblage. Ce que la base en fait : `agences-clients.integration.test.ts`. */
const T1 = '4169c753-311a-43bb-a334-d8a2cb7caf6f';
const MARCHAND = '11111111-2222-4333-8444-555555555555';
const INCONNU = '22222222-2222-4333-8444-555555555555';
const REGLAGE = { nom: 'Agence', plafondFree: 20, suspendue: false, note: 'contrat signé' };

const acces = accesOps();
const ops: Record<string, string> = {};
beforeAll(async () => {
  const s = buildServer({ queue: new FakeQueue(), auth: acces.auth });
  ops.authorization = `Bearer ${await acces.jeton(s)}`;
  await s.close();
});

const VERSION = '33333333-2222-4333-8444-555555555555';
const RETIRER = 'retrait';
function monter(o: { abonnementVivant?: boolean; avant?: Agence; validation?: 'ok' | 'inconnu' | 'changee' | 'prise'; ouverture?: boolean } = {}) {
  const marques: unknown[] = [];
  const ouvertes: string[] = [];
  const regles: unknown[] = [];
  const invalides: string[] = [];
  const traces: Array<{ tenantId: string; email: string | null; action: string; detail: Record<string, unknown> | undefined }> = [];
  const agence: Agence = { id: 'g1', tenantId: T1, nom: 'Agence', plafondFree: 20, suspendueLe: null };
  const deps: OpsAgencesDeps = {
    agences: {
      toutes: async () => [{ ...agence, espace: 'Espace de l’agence', abonnementVivant: o.abonnementVivant ?? false }],
      marchands: async (ids) => new Map(ids.map((id) => [id, [{ id: MARCHAND, nom: 'Boutique', formule: 'pro' } as EspaceMarchand]])),
      regler: async (t, r) => {
        if (t === INCONNU) return 'inconnu';
        if (t === MARCHAND) return 'marchand';
        regles.push([t, r]);
        return { avant: o.avant ?? null, apres: { ...agence, nom: r.nom, plafondFree: r.plafondFree, suspendueLe: r.suspendue ? '2026-12-22T00:00:00.000Z' : null }, abonnementVivant: o.abonnementVivant ?? false };
      },
    },
    marques: {
      deAgences: async (ids) => new Map(ids.map((id) => [id, { proposee: null, validee: null }])),
      sousDomainePropose: async (_t, version) => (version === VERSION && o.validation === undefined ? 'paul' : null),
      valider: async (t, version, par) => { marques.push([t, version, par]); return o.validation ?? 'ok'; },
      retirer: async (t) => { marques.push([t, RETIRER]); return 'ok'; },
    },
    domaineAgences: 'agences.exemple',
    ouvrirAdresse: async (nom) => { ouvertes.push(nom); return o.ouverture ?? true; },
    invaliderOffre: (t) => { invalides.push(t); },
    audit: async (tenantId, acteur, action, _cible, detail) => { traces.push({ tenantId, email: acteur.email, action, detail }); },
  };
  return { server: buildServer({ queue: new FakeQueue(), auth: acces.auth, opsAgences: deps }), regles, invalides, traces, marques, ouvertes };
}
const regler = (m: ReturnType<typeof monter>, tenant: string, corps: unknown, headers = ops) =>
  m.server.inject({ method: 'PUT', url: `/ops/agences/${tenant}`, headers, payload: corps as object });

describe('les agences dans /ops', () => {
  it('🔴 sans session d’exploitation, ou avec celle d’un admin d’espace : 401 sur chaque route, rien n’est écrit', async () => {
    const m = monter();
    const admin = await signSession({ userId: 'u1', tenantId: T1, role: 'admin' }, SECRET_OPS);
    for (const headers of [{}, { authorization: `Bearer ${admin}` }]) {
      expect((await m.server.inject({ method: 'GET', url: '/ops/agences', headers })).statusCode).toBe(401);
      expect((await regler(m, T1, REGLAGE, headers as Record<string, string>)).statusCode).toBe(401);
    }
    expect(m.regles).toEqual([]);
    await m.server.close();
  });

  it('lit chaque agence, son plafond, son état et ses espaces', async () => {
    const m = monter({ abonnementVivant: true });
    const res = await m.server.inject({ method: 'GET', url: '/ops/agences', headers: ops });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      agences: [{ tenantId: T1, nom: 'Agence', espace: 'Espace de l’agence', plafondFree: 20, suspendueLe: null, abonnementVivant: true, clients: [{ id: MARCHAND, formule: 'pro' }] }],
    });
    await m.server.close();
  });

  it('🔴 suspendre : tracé sous l’adresse de l’exploitant, et le cache de l’offre vidé pour l’agence ET ses marchands', async () => {
    const m = monter({ avant: { id: 'g1', tenantId: T1, nom: 'Agence', plafondFree: 20, suspendueLe: null } });
    const { resultat: res, lignes } = await capturerJournal(() => regler(m, T1, { ...REGLAGE, suspendue: true }));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ suspendueLe: '2026-12-22T00:00:00.000Z', avertissement: null });
    expect(m.invalides).toEqual([T1, MARCHAND]);
    expect(m.traces).toEqual([{ tenantId: T1, email: ADRESSE_OPS, action: 'ops.agence_reglee', detail: { ouverte: false, plafondFree: 20, suspendue: true, plafondFreeAvant: 20, suspendueAvant: false } }]);
    expect(lignes).toContainEqual(expect.objectContaining({ msg: 'ops_agence', tenantId: T1, par: ADRESSE_OPS, note: 'contrat signé' }));
    await m.server.close();
  });

  it('ouvrir une agence sur un espace qui paie encore une formule : fait, avec un avertissement', async () => {
    const m = monter({ abonnementVivant: true });
    const res = await regler(m, T1, REGLAGE);
    expect(res.statusCode).toBe(200);
    expect(res.json<{ avertissement: string }>().avertissement).toMatch(/abonnement payé/);
    expect(m.traces[0]!.detail).toMatchObject({ ouverte: true });
    await m.server.close();
  });

  it('🔴 l’espace d’un marchand n’ouvre pas d’agence (409) ; un espace inconnu ou mal formé : 404', async () => {
    const m = monter();
    const res = await regler(m, MARCHAND, REGLAGE);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'espace_marchand' });
    for (const t of [INCONNU, 'pas-un-uuid']) expect((await regler(m, t, REGLAGE)).statusCode).toBe(404);
    expect([m.invalides, m.traces]).toEqual([[], []]);
    await m.server.close();
  });

  it('🔴 valider une marque : la version relue, sous l’adresse de l’exploitant ; changée ou prise, 409 et aucune trace', async () => {
    const url = `/ops/agences/${T1}/marque/validation`;
    const m = monter();
    const envoyer = (s: ReturnType<typeof monter>, u: string, payload: object, headers = ops) => s.server.inject({ method: 'POST', url: u, headers, payload });
    for (const corps of [{ note: 'vue' }, { version: 'x', note: 'vue' }, { version: VERSION }, { version: VERSION, note: ' ' }]) expect((await envoyer(m, url, corps)).statusCode).toBe(400);
    for (const u of [url, `/ops/agences/${T1}/marque/retrait`]) expect((await envoyer(m, u, { version: VERSION, note: 'vue' }, {})).statusCode).toBe(401);
    expect(m.marques).toEqual([]);
    expect((await envoyer(m, url, { version: VERSION, note: 'logo relu' })).statusCode).toBe(200);
    expect((await envoyer(m, `/ops/agences/${T1}/marque/retrait`, { note: 'demandé' })).statusCode).toBe(200);
    expect(m.ouvertes).toEqual(['paul.agences.exemple']);
    expect(m.marques).toEqual([[T1, VERSION, ADRESSE_OPS], [T1, RETIRER]]);
    expect(m.traces.map((t) => [t.email, t.action])).toEqual([[ADRESSE_OPS, 'ops.marque_validee'], [ADRESSE_OPS, 'ops.marque_retiree']]);
    await m.server.close();
    // L'adresse ne s'ouvre pas : rien n'est validé, sinon les invitations partiraient vers une adresse morte.
    const fermee = monter({ ouverture: false });
    const refusee = await envoyer(fermee, url, { version: VERSION, note: 'vue' });
    expect([refusee.statusCode, refusee.json().code, fermee.marques, fermee.traces]).toEqual([409, 'adresse_non_ouverte', [], []]);
    await fermee.server.close();
    for (const [validation, statut] of [['changee', 409], ['prise', 409], ['inconnu', 404]] as const) {
      const r = monter({ validation });
      expect((await envoyer(r, url, { version: VERSION, note: 'vue' })).statusCode, validation).toBe(statut);
      expect(r.traces).toEqual([]);
      await r.server.close();
    }
  });

  it('🔴 un réglage incomplet, sans note ou avec un champ inconnu : 400, rien n’est écrit', async () => {
    const m = monter();
    const { nom: _n, ...sansNom } = REGLAGE;
    const { suspendue: _s, ...sansEtat } = REGLAGE;
    for (const corps of [sansNom, sansEtat, { ...REGLAGE, note: ' ' }, { ...REGLAGE, plafondFree: -1 }, { ...REGLAGE, plafondFree: 1.5 }, { ...REGLAGE, autre: 1 }, null]) {
      expect((await regler(m, T1, corps)).statusCode).toBe(400);
    }
    expect(m.regles).toEqual([]);
    await m.server.close();
  });
});
