import { describe, it, expect, beforeAll } from 'vitest';
import { signSession } from '../src/auth/token';
import type { ApercuDeRattachement, CompteLu } from '../src/comptes/gestion.pg';
import type { OpsComptesDeps } from '../src/http/ops-comptes';
import { buildServer } from '../src/server';
import { accesOps, ADRESSE_OPS, SECRET_OPS } from './acces-ops';
import { FakeQueue } from './fake-queue';
import { capturerJournal } from './journal';

/** LES COMPTES DANS /ops (lot 2, livraison C), par le vrai câblage. Ce que la base en fait : `comptes-gestion.integration.test.ts`. */
const P = '4169c753-311a-43bb-a334-d8a2cb7caf6f';
const E = '11111111-2222-4333-8444-555555555555';
const ABONNE = '33333333-2222-4333-8444-555555555555';
const INCONNU = '22222222-2222-4333-8444-555555555555';
const SANS_ADMIN = '44444444-2222-4333-8444-555555555555';
const NOTE = { note: 'demande du client par e-mail' };
const APERCU: ApercuDeRattachement = {
  principal: { id: P, nom: 'Atelier', offre: 'solo' }, espace: { id: E, nom: 'Atelier Lyon' },
  numeros: { apres: 3, max: 2, geles: 1 }, personnes: { apres: 2, max: 1 }, contacts: { apres: 300, max: 250 },
};
const COMPTE: CompteLu = {
  principal: { id: P, nom: 'Atelier', offre: 'solo' }, numerosMax: 2,
  espaces: [{ id: P, nom: 'Atelier', premier: true, ajouteLe: null, gele: false }, { id: E, nom: 'Atelier Lyon', premier: false, ajouteLe: '2026-12-30T10:00:00.000Z', gele: false }],
};

const acces = accesOps();
const ops: Record<string, string> = {};
beforeAll(async () => {
  const s = buildServer({ queue: new FakeQueue(), auth: acces.auth });
  ops.authorization = `Bearer ${await acces.jeton(s)}`;
  await s.close();
});

function monter() {
  const gestes: unknown[] = [];
  const invalides: string[] = [];
  const traces: Array<{ tenantId: string; email: string | null; action: string; detail: Record<string, unknown> | undefined }> = [];
  const verdict = (espace: string) => (espace === INCONNU ? { refus: 'inconnu' as const } : espace === ABONNE ? { refus: 'abonne' as const } : null);
  const deps: OpsComptesDeps = {
    comptes: {
      tous: async () => [COMPTE],
      apercu: async (_p, e) => verdict(e) ?? { refus: null, apercu: APERCU },
      rattacher: async (p, e) => { const v = verdict(e); if (v) return v; gestes.push(['rattacher', p, e]); return { refus: null, apercu: APERCU }; },
      detacher: async (p, e) => {
        if (e === INCONNU) return { refus: 'inconnu' };
        if (e === ABONNE) return { refus: 'pas_ajoute' };
        if (e === SANS_ADMIN) return { refus: 'sans_administrateur' };
        gestes.push(['detacher', p, e]);
        return { refus: null };
      },
    },
    invaliderOffre: (t) => { invalides.push(t); },
    audit: async (tenantId, acteur, action, _cible, detail) => { traces.push({ tenantId, email: acteur.email, action, detail }); },
  };
  return { server: buildServer({ queue: new FakeQueue(), auth: acces.auth, opsComptes: deps }), gestes, invalides, traces };
}
type Monte = ReturnType<typeof monter>;
const apercu = (m: Monte, espace: string, headers = ops) =>
  m.server.inject({ method: 'GET', url: `/ops/comptes/${P}/rattachement?espace=${espace}`, headers });
const rattacher = (m: Monte, espace: string, corps: unknown, headers = ops) =>
  m.server.inject({ method: 'PUT', url: `/ops/comptes/${P}/espaces/${espace}`, headers, payload: corps as object });
const detacher = (m: Monte, espace: string, corps: unknown, headers = ops) =>
  m.server.inject({ method: 'DELETE', url: `/ops/comptes/${P}/espaces/${espace}`, headers, payload: corps as object });

describe('les comptes dans /ops', () => {
  it('🔴 sans session d’exploitation, ou avec celle d’un admin d’espace : 401 sur chaque route, rien n’est écrit', async () => {
    const m = monter();
    const admin = await signSession({ userId: 'u1', tenantId: P, role: 'admin' }, SECRET_OPS);
    for (const headers of [{}, { authorization: `Bearer ${admin}` }] as Array<Record<string, string>>) {
      expect((await m.server.inject({ method: 'GET', url: '/ops/comptes', headers })).statusCode).toBe(401);
      expect((await apercu(m, E, headers)).statusCode).toBe(401);
      expect((await rattacher(m, E, NOTE, headers)).statusCode).toBe(401);
      expect((await detacher(m, E, NOTE, headers)).statusCode).toBe(401);
    }
    expect(m.gestes).toEqual([]);
    expect(m.traces).toEqual([]);
    await m.server.close();
  });

  it('lit les comptes à plusieurs numéros : le premier numéro, la formule, la limite, chaque numéro et son gel', async () => {
    const m = monter();
    const res = await m.server.inject({ method: 'GET', url: '/ops/comptes', headers: ops });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ comptes: [COMPTE] });
    await m.server.close();
  });

  it('l’aperçu rend ce que le compte deviendrait ; un refus se lit avec sa phrase, sans rien écrire', async () => {
    const m = monter();
    const ok = await apercu(m, E);
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ refus: null, apercu: APERCU });
    const refuse = await apercu(m, ABONNE);
    expect(refuse.statusCode).toBe(200);
    expect(refuse.json()).toEqual({ refus: 'abonne', message: expect.stringMatching(/abonnement/) });
    expect((await apercu(m, INCONNU)).statusCode).toBe(404);
    expect((await apercu(m, 'pas-un-uuid')).statusCode).toBe(404);
    expect((await m.server.inject({ method: 'GET', url: `/ops/comptes/${P}/rattachement`, headers: ops })).statusCode).toBe(404);
    expect(m.gestes).toEqual([]);
    expect(m.traces).toEqual([]);
    await m.server.close();
  });

  it('🔴 rattacher exige une note ; refusé, rien n’est écrit ni tracé', async () => {
    const m = monter();
    for (const corps of [{}, { note: 'no' }, { note: 'demande du client', autre: 1 }]) expect((await rattacher(m, E, corps)).statusCode).toBe(400);
    const refuse = await rattacher(m, ABONNE, NOTE);
    expect(refuse.statusCode).toBe(409);
    expect(refuse.json()).toEqual({ error: expect.stringMatching(/abonnement/), code: 'abonne' });
    expect((await rattacher(m, INCONNU, NOTE)).statusCode).toBe(404);
    expect((await rattacher(m, 'pas-un-uuid', NOTE)).statusCode).toBe(404);
    expect(m.gestes).toEqual([]);
    expect(m.traces).toEqual([]);
    expect(m.invalides).toEqual([]);
    await m.server.close();
  });

  it('🔴 rattacher : le geste part, la trace est signée de l’exploitant, l’offre des deux espaces est relue', async () => {
    const m = monter();
    const { resultat: res, lignes } = await capturerJournal(() => rattacher(m, E, NOTE));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ apercu: APERCU });
    expect(m.gestes).toEqual([['rattacher', P, E]]);
    expect(m.invalides.sort()).toEqual([P, E].sort());
    // Une trace dans le journal de chacun des deux espaces : le compte, et le numéro qui le rejoint.
    expect(m.traces).toEqual([
      { tenantId: P, email: ADRESSE_OPS, action: 'ops.compte_rattache', detail: { espace: E, numeros: 3, geles: 1 } },
      { tenantId: E, email: ADRESSE_OPS, action: 'ops.compte_rattache', detail: { premierNumero: P } },
    ]);
    expect(lignes).toContainEqual(expect.objectContaining({ msg: 'ops_compte', tenantId: P, espace: E, geste: 'rattache', par: ADRESSE_OPS, note: NOTE.note }));
    await m.server.close();
  });

  it('🔴 détacher : note exigée, un espace qui n’est pas de ce compte est refusé, et le geste fait est tracé', async () => {
    const m = monter();
    expect((await detacher(m, E, {})).statusCode).toBe(400);
    const pasLui = await detacher(m, ABONNE, NOTE);
    expect(pasLui.statusCode).toBe(409);
    expect(pasLui.json()).toMatchObject({ code: 'pas_ajoute' });
    expect((await detacher(m, INCONNU, NOTE)).statusCode).toBe(404);
    const sansAdmin = await detacher(m, SANS_ADMIN, NOTE);
    expect(sansAdmin.statusCode).toBe(409);
    expect(sansAdmin.json()).toEqual({ error: expect.stringMatching(/administrateur/), code: 'sans_administrateur' });
    expect(m.gestes).toEqual([]);
    const res = await detacher(m, E, NOTE);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(m.gestes).toEqual([['detacher', P, E]]);
    expect(m.invalides.sort()).toEqual([P, E].sort());
    expect(m.traces).toEqual([
      { tenantId: P, email: ADRESSE_OPS, action: 'ops.compte_detache', detail: { espace: E } },
      { tenantId: E, email: ADRESSE_OPS, action: 'ops.compte_detache', detail: { premierNumero: P } },
    ]);
    await m.server.close();
  });
});
