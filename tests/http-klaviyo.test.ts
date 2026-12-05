import { describe, it, expect, beforeAll } from 'vitest';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import type { KlaviyoRouteDeps } from '../src/http/klaviyo';
import type { AttestationKlaviyo, EtatKlaviyo, MagasinKlaviyo, SegmentKlaviyoEnBase } from '../src/klaviyo/klaviyo.pg';
import { PAS_BRANCHE, TEXTE_ATTESTATION_KLAVIYO, type JobKlaviyo } from '../src/klaviyo/synchro';
import { SIGNAUX_ETEINTS, fauxKlaviyo } from './klaviyo-faux';

/**
 * LES ROUTES DE TOOLS > INTÉGRATIONS > KLAVIYO (lot B, tâche 5), sur le vrai serveur et les vraies fonctions de la
 * synchronisation, devant un magasin en mémoire et un compte Klaviyo simulé : réservées aux admins (lecture comprise), la
 * clé essayée chez Klaviyo avant d'être gardée et jamais rendue ni journalisée, les refus lisibles (jamais un 401). L'accès
 * d'un autre espace est tenu pour chaque route par `tests/scope-tenant.test.ts`, depuis le registre.
 */
const SECRET = 'test-secret';
let admin = '';
let agent = '';
beforeAll(async () => {
  admin = await signSession({ userId: 'u1', tenantId: 't1', role: 'admin' }, SECRET);
  agent = await signSession({ userId: 'u2', tenantId: 't1', role: 'agent' }, SECRET);
});
const noUsers: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
const en = (jeton: string) => ({ headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` } });
const URL = '/tenants/t1/integrations/klaviyo';
const CLE = 'pk_0123456789abcdef0123456789abcdef01';

/** Un magasin en mémoire : un espace, son branchement, son historique d'attestations et les segments connus. */
function magasinEnMemoire(connus: string[] = []) {
  let etat: EtatKlaviyo | null = null;
  let cle: string | null = null;
  const attestations: AttestationKlaviyo[] = [];
  const suivis = new Set<string>();
  const magasin: MagasinKlaviyo = {
    etat: async () => etat,
    cleChiffree: async () => cle,
    brancher: async (_t, c) => {
      cle = c;
      etat = { etat: 'branchee', refusCleLe: null, brancheeLe: new Date('2026-12-04T10:00:00Z'), synchroLe: null, demandeeLe: null, enCoursDepuis: null,
        majLe: new Date('2026-12-04T10:00:00Z'), issue: null, issueLe: null, message: null, profilsLus: 0, fichesCreees: 0, tenue: false, signaux: SIGNAUX_ETEINTS };
    },
    debrancher: async () => { const avait = etat !== null; etat = null; cle = null; return avait; },
    refuserCle: async () => undefined,
    attester: async (_t, a) => { attestations.push({ coche: a.coche, texte: a.texte, email: null, le: new Date() }); },
    attestation: async () => attestations.at(-1) ?? null,
    demander: async () => (etat === null ? null : new Date()),
    annulerDemande: async () => undefined,
    dues: async () => [],
    prendre: async () => null,
    relacher: async () => undefined,
    finir: async () => true,
    ecrireSegments: async () => true,
    suivre: async (_t, ids) => {
      const inconnus = ids.filter((id) => !connus.includes(id));
      if (inconnus.length === 0) { suivis.clear(); ids.forEach((id) => suivis.add(id)); }
      return { inconnus };
    },
    prochainSegment: async () => null,
    ecrirePage: async () => ({ creees: 0 }),
    segments: async (): Promise<SegmentKlaviyoEnBase[]> => connus.map((id) => ({
      segmentId: id, nom: `Segment ${id}`, suivi: suivis.has(id), absent: false, luLe: null, partiel: false, membres: 0, fiches: 0, sansMobile: 0, horsLimite: 0,
    })),
  };
  /** Le réglage de la remontée (lot C), sur la même ligne : `false` sans branchement, comme le vrai magasin. */
  const regler = (r: { actifs: boolean; resume: boolean }): boolean => {
    if (etat === null) return false;
    etat = { ...etat, signaux: { ...etat.signaux, ...r } };
    return true;
  };
  return { magasin, attestations, cle: () => cle, regler };
}

function monter(o: { statutKlaviyo?: number; connus?: string[] } = {}) {
  const m = magasinEnMemoire(o.connus);
  const jobs: JobKlaviyo[] = [];
  const audit: Array<{ action: string; cible: unknown; detail: unknown }> = [];
  /** Les invalidations du cache des espaces actifs de l'émetteur (lot C). */
  const invalidations = { n: 0 };
  const http = o.statutKlaviyo === undefined
    ? fauxKlaviyo([{ id: 'Vip', nom: 'VIP', pages: [] }])
    : { async get() { return { status: o.statutKlaviyo!, json: { errors: [] } }; } };
  const deps: KlaviyoRouteDeps = {
    synchro: {
      magasin: m.magasin, http, chiffrer: (c) => `chiffree:${c}`, dechiffrer: (c) => c.replace(/^chiffree:/, ''),
      fichesParNumeros: async () => new Map(), numerosEnRefus: async () => new Set(), effacements: async () => new Map(),
      purgesAvantTrace: async () => false, places: async () => ({ limite: null, comptees: 0 }),
      enfiler: async (job) => { jobs.push(job); }, retry: { maxRetries: 0, sleep: async () => undefined },
    },
    audit: async (_t, _acteur, action, cible, detail) => { audit.push({ action, cible, detail }); },
    signaux: { regler: async (_t, r) => m.regler(r), invalider: () => { invalidations.n += 1; } },
  };
  const app = buildServer({ queue: new FakeQueue(), auth: { users: noUsers, secret: SECRET }, klaviyo: deps });
  return { app, m, jobs, audit, invalidations };
}

describe('Tools > Intégrations > Klaviyo', () => {
  it('non branché : la lecture le dit, sans segment', async () => {
    const { app } = monter();
    const r = await app.inject({ method: 'GET', url: URL, ...en(admin) });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ branchee: false, etat: null, segments: [], segmentsMax: 20, texteAttestation: TEXTE_ATTESTATION_KLAVIYO });
  });

  it('🔴 réservé aux admins, lecture comprise', async () => {
    const { app, m } = monter();
    expect((await app.inject({ method: 'GET', url: URL, ...en(agent) })).statusCode).toBe(403);
    expect((await app.inject({ method: 'PUT', url: `${URL}/cle`, ...en(agent), payload: { cle: CLE, attestation: true } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: `${URL}/synchroniser`, ...en(agent) })).statusCode).toBe(403);
    expect(m.cle()).toBeNull();
  });

  it('🔴 brancher : la clé essayée, gardée chiffrée, l’attestation historisée, une synchronisation enfilée ; ni la réponse ni le journal ne la portent', async () => {
    const { app, m, jobs, audit } = monter();
    const r = await app.inject({ method: 'PUT', url: `${URL}/cle`, ...en(admin), payload: { cle: CLE, attestation: true } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ branchee: true, etat: 'branchee', attestation: { texte: TEXTE_ATTESTATION_KLAVIYO.fr } });
    expect(m.cle()).toBe(`chiffree:${CLE}`);
    expect(jobs).toEqual([{ tenantId: 't1' }]);
    expect(audit).toEqual([{ action: 'integration.modifiee', cible: { kind: 'integration', id: 'klaviyo' }, detail: { quoi: 'branchement' } }]);
    expect(r.body).not.toContain(CLE);
    expect(JSON.stringify(audit)).not.toContain(CLE);
    // Une seconde clé : le journal dit qu'elle est remplacée.
    await app.inject({ method: 'PUT', url: `${URL}/cle`, ...en(admin), payload: { cle: `${CLE}9`, attestation: true, langue: 'en' } });
    expect(audit.at(-1)).toMatchObject({ detail: { quoi: 'cle_remplacee' } });
    expect(m.attestations.at(-1)?.texte).toBe(TEXTE_ATTESTATION_KLAVIYO.en);
  });

  it('🔴 une clé que Klaviyo refuse : 422 lisible, jamais 401, rien d’écrit ni de journalisé', async () => {
    for (const statut of [401, 403, 500]) {
      const { app, m, audit } = monter({ statutKlaviyo: statut });
      const r = await app.inject({ method: 'PUT', url: `${URL}/cle`, ...en(admin), payload: { cle: CLE, attestation: true } });
      expect(r.statusCode).toBe(422);
      expect(r.json().error).toMatch(/Klaviyo/);
      expect(m.cle()).toBeNull();
      expect(m.attestations).toEqual([]);
      expect(audit).toEqual([]);
    }
  });

  it('un corps mal formé, une clé qui n’est pas privée ou sans attestation : 400, rien d’appelé', async () => {
    const { app, m } = monter();
    expect((await app.inject({ method: 'PUT', url: `${URL}/cle`, ...en(admin), payload: { cle: CLE, attestation: true, autre: 1 } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PUT', url: `${URL}/cle`, ...en(admin), payload: { cle: 'AbC123', attestation: true } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PUT', url: `${URL}/cle`, ...en(admin), payload: { cle: CLE, attestation: false } })).statusCode).toBe(400);
    expect(m.cle()).toBeNull();
  });

  it('🔴 les segments suivis : 20 au plus, des identifiants Klaviyo, connus de l’espace ; puis une synchronisation', async () => {
    const connus = Array.from({ length: 21 }, (_, i) => `S${i}`);
    const { app, jobs } = monter({ connus });
    await app.inject({ method: 'PUT', url: `${URL}/cle`, ...en(admin), payload: { cle: CLE, attestation: true } });
    jobs.length = 0;
    const trop = await app.inject({ method: 'PUT', url: `${URL}/segments`, ...en(admin), payload: { suivis: connus } });
    expect(trop.statusCode).toBe(422);
    expect(trop.json().error).toMatch(/20 segments suivis au plus/);
    expect((await app.inject({ method: 'PUT', url: `${URL}/segments`, ...en(admin), payload: { suivis: ['../x'] } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PUT', url: `${URL}/segments`, ...en(admin), payload: { suivis: ['Inconnu'] } })).statusCode).toBe(409);
    expect(jobs).toEqual([]);
    const ok = await app.inject({ method: 'PUT', url: `${URL}/segments`, ...en(admin), payload: { suivis: ['S1', 'S2'] } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().segments.filter((s: { suivi: boolean }) => s.suivi).map((s: { segmentId: string }) => s.segmentId)).toEqual(['S1', 'S2']);
    expect(jobs).toEqual([{ tenantId: 't1' }]);
  });

  it('non branché : synchroniser et suivre sont refusés en 409, débrancher en 404 ; branché, débrancher se journalise', async () => {
    const { app, audit } = monter();
    expect(await app.inject({ method: 'POST', url: `${URL}/synchroniser`, ...en(admin) })).toMatchObject({ statusCode: 409 });
    expect((await app.inject({ method: 'POST', url: `${URL}/synchroniser`, ...en(admin) })).json().error).toBe(PAS_BRANCHE);
    expect((await app.inject({ method: 'PUT', url: `${URL}/segments`, ...en(admin), payload: { suivis: [] } })).statusCode).toBe(409);
    expect((await app.inject({ method: 'DELETE', url: URL, ...en(admin) })).statusCode).toBe(404);
    await app.inject({ method: 'PUT', url: `${URL}/cle`, ...en(admin), payload: { cle: CLE, attestation: true } });
    const r = await app.inject({ method: 'DELETE', url: URL, ...en(admin) });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ branchee: false });
    expect(audit.at(-1)).toEqual({ action: 'integration.debranchee', cible: { kind: 'integration', id: 'klaviyo' }, detail: {} });
  });

  describe('la remontée des signaux WhatsApp (lot C)', () => {
    it('🔴 la vue l’annonce : `null` sans branchement, éteinte au branchement ; une API qui l’annonce porte la route', async () => {
      const { app } = monter();
      expect((await app.inject({ method: 'GET', url: URL, ...en(admin) })).json().signaux).toBeNull();
      const b = await app.inject({ method: 'PUT', url: `${URL}/cle`, ...en(admin), payload: { cle: CLE, attestation: true } });
      expect(b.json().signaux).toEqual({ actifs: false, resume: false, refus: null, envoyes: 0, envoyesLe: null, sansProfil: 0, sansProfilLe: null });
    });

    it('🔴 l’interrupteur : réservé aux admins, refusé sans branchement, posé, journalisé, et le cache de l’émetteur invalidé', async () => {
      const { app, audit, invalidations } = monter();
      const corps = { actifs: true, resume: false };
      expect((await app.inject({ method: 'PUT', url: `${URL}/signaux`, ...en(agent), payload: corps })).statusCode).toBe(403);
      const sans = await app.inject({ method: 'PUT', url: `${URL}/signaux`, ...en(admin), payload: corps });
      expect(sans.statusCode).toBe(409);
      expect(sans.json().error).toBe(PAS_BRANCHE);
      expect(invalidations.n).toBe(0);
      await app.inject({ method: 'PUT', url: `${URL}/cle`, ...en(admin), payload: { cle: CLE, attestation: true } });
      const avant = invalidations.n;
      const r = await app.inject({ method: 'PUT', url: `${URL}/signaux`, ...en(admin), payload: { actifs: true, resume: true } });
      expect(r.statusCode).toBe(200);
      expect(r.json().signaux).toMatchObject({ actifs: true, resume: true, refus: null });
      expect(invalidations.n).toBe(avant + 1);
      expect(audit.at(-1)).toEqual({
        action: 'integration.modifiee', cible: { kind: 'integration', id: 'klaviyo' }, detail: { quoi: 'evenements', actifs: true, resume: true },
      });
    });

    it('un corps mal formé : 400, rien d’écrit ni d’invalidé', async () => {
      const { app, invalidations } = monter();
      await app.inject({ method: 'PUT', url: `${URL}/cle`, ...en(admin), payload: { cle: CLE, attestation: true } });
      const avant = invalidations.n;
      for (const payload of [{ actifs: true }, { actifs: 'oui', resume: false }, { actifs: true, resume: false, autre: 1 }]) {
        expect((await app.inject({ method: 'PUT', url: `${URL}/signaux`, ...en(admin), payload })).statusCode, JSON.stringify(payload)).toBe(400);
      }
      expect(invalidations.n).toBe(avant);
      expect((await app.inject({ method: 'GET', url: URL, ...en(admin) })).json().signaux.actifs).toBe(false);
    });

    it('🔴 une clé neuve (qui lève une suspension) et le débranchement invalident aussi le cache ; une clé refusée, non', async () => {
      const { app, invalidations } = monter();
      await app.inject({ method: 'PUT', url: `${URL}/cle`, ...en(admin), payload: { cle: CLE, attestation: true } });
      expect(invalidations.n).toBe(1);
      await app.inject({ method: 'DELETE', url: URL, ...en(admin) });
      expect(invalidations.n).toBe(2);
      const refusee = monter({ statutKlaviyo: 401 });
      await refusee.app.inject({ method: 'PUT', url: `${URL}/cle`, ...en(admin), payload: { cle: CLE, attestation: true } });
      expect(refusee.invalidations.n).toBe(0);
    });
  });
});
