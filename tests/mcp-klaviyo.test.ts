import { describe, it, expect, vi } from 'vitest';
import { OUTILS_KLAVIYO } from '../src/mcp/outils-klaviyo';
import type { DepsMcp, OutilMcp } from '../src/mcp/outils';
import { RefusOutil } from '../src/mcp/saisie';
import type { AttestationKlaviyo, EtatKlaviyo, MagasinKlaviyo, SegmentKlaviyoEnBase } from '../src/klaviyo/klaviyo.pg';
import { TEXTE_ATTESTATION_KLAVIYO, type DepsSynchroKlaviyo } from '../src/klaviyo/synchro';
import { SIGNAUX_ETEINTS, fauxKlaviyo } from './klaviyo-faux';

/**
 * LES QUATRE OUTILS KLAVIYO DE CLAUDE (lot B, livraison B2), sur les vraies fonctions de la synchronisation, devant un
 * magasin en mémoire et un compte Klaviyo simulé : l'attestation exigée, la clé jamais rendue, l'origine `claude_code`
 * historisée, le choix des segments, le plafond des opérations lourdes consommé par les écritures qui appellent Klaviyo.
 * Leur fonction d'offre (`console`) et leurs annotations sont tenues par `tests/mcp-serveur.test.ts`.
 */
const T = '11111111-1111-4111-8111-111111111111';
const CLE = 'pk_0123456789abcdef0123456789abcdef01';
const outil = (nom: string): OutilMcp => OUTILS_KLAVIYO.find((o) => o.nom === nom)!;

function monter(o: { connus?: string[]; plafond?: boolean } = {}) {
  let etat: EtatKlaviyo | null = null;
  let cle: string | null = null;
  const attestations: Array<AttestationKlaviyo & { origine: string; par: string | null }> = [];
  const suivis = new Set<string>();
  const connus = o.connus ?? [];
  const magasin: MagasinKlaviyo = {
    etat: async () => etat,
    cleChiffree: async () => cle,
    brancher: async (_t, c) => {
      cle = c;
      etat = { etat: 'branchee', refusCleLe: null, brancheeLe: new Date('2026-12-04T10:00:00Z'), synchroLe: null, demandeeLe: null, enCoursDepuis: null,
        majLe: new Date(), issue: null, issueLe: null, message: null, profilsLus: 0, fichesCreees: 0, tenue: false, signaux: SIGNAUX_ETEINTS };
    },
    debrancher: async () => { const avait = etat !== null; etat = null; cle = null; return avait; },
    refuserCle: async () => undefined,
    attester: async (_t, a) => { attestations.push({ coche: a.coche, texte: a.texte, email: null, le: new Date(), origine: a.origine, par: a.par }); },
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
  const jobs: unknown[] = [];
  const klaviyo: DepsSynchroKlaviyo = {
    magasin, http: fauxKlaviyo([{ id: 'S1', nom: 'VIP', pages: [] }]), chiffrer: (c) => `chiffree:${c}`, dechiffrer: (c) => c.replace(/^chiffree:/, ''),
    fichesParNumeros: async () => new Map(), numerosEnRefus: async () => new Set(), effacements: async () => new Map(),
    purgesAvantTrace: async () => false, places: async () => ({ limite: null, comptees: 0 }),
    enfiler: async (job) => { jobs.push(job); }, retry: { maxRetries: 0, sleep: async () => undefined },
  };
  const consommer = vi.fn(async () => (o.plafond === true ? { accepte: false, attenteMs: 30_000 } : { accepte: true, attenteMs: 0 }));
  const deps = { klaviyo, couteux: { consommer } } as unknown as DepsMcp;
  return { deps, attestations, jobs, consommer, cle: () => cle };
}

const personne = { userId: 'u1' };

describe('les outils Klaviyo de Claude', () => {
  it('🔴 get_klaviyo_state : non branché, la suite à faire, et jamais la clé', async () => {
    const m = monter();
    const r = await outil('get_klaviyo_state').executer(m.deps, T, {}, personne as never);
    expect(r).toMatchObject({ connected: false, key_refused: false, segments: { max_followed: 20, list: [] } });
    expect((r as { next_step: string }).next_step).toMatch(/^connect_klaviyo/);
  });

  it('🔴 connect_klaviyo : sans l’attestation confirmée, refusé sans rien consommer ni appeler', async () => {
    const m = monter();
    await expect(outil('connect_klaviyo').executer(m.deps, T, { private_key: CLE }, personne as never)).rejects.toThrow(RefusOutil);
    await expect(outil('connect_klaviyo').executer(m.deps, T, { private_key: CLE, profiles_consent_attested: false }, personne as never)).rejects.toThrow(/profiles_consent_attested/);
    expect(m.consommer).not.toHaveBeenCalled();
    expect(m.cle()).toBeNull();
  });

  it('🔴 connect_klaviyo : la clé essayée et gardée chiffrée, l’attestation historisée au nom de la personne, origine claude_code ; la réponse ne la porte pas', async () => {
    const m = monter();
    const r = await outil('connect_klaviyo').executer(m.deps, T, { private_key: CLE, profiles_consent_attested: true }, personne as never);
    expect(m.consommer).toHaveBeenCalledTimes(1);
    expect(m.cle()).toBe(`chiffree:${CLE}`);
    expect(m.attestations).toEqual([expect.objectContaining({ coche: true, texte: TEXTE_ATTESTATION_KLAVIYO.fr, origine: 'claude_code', par: 'u1' })]);
    expect(r).toMatchObject({ connected: true });
    expect(JSON.stringify(r)).not.toContain(CLE);
  });

  it('le plafond des opérations lourdes refuse le branchement et la synchronisation, avec le délai', async () => {
    const m = monter({ plafond: true });
    await expect(outil('connect_klaviyo').executer(m.deps, T, { private_key: CLE, profiles_consent_attested: true }, personne as never)).rejects.toThrow(RefusOutil);
    await expect(outil('sync_klaviyo_segments').executer(m.deps, T, {}, personne as never)).rejects.toThrow(RefusOutil);
    expect(m.cle()).toBeNull();
  });

  it('🔴 sync_klaviyo_segments : des identifiants Klaviyo, 20 au plus ; le choix exact, puis une lecture ; sans segments, la lecture seule', async () => {
    const m = monter({ connus: ['S1', 'S2'] });
    await outil('connect_klaviyo').executer(m.deps, T, { private_key: CLE, profiles_consent_attested: true }, personne as never);
    m.jobs.length = 0;
    await expect(outil('sync_klaviyo_segments').executer(m.deps, T, { segments: ['../x'] }, personne as never)).rejects.toThrow(/segments/);
    await expect(outil('sync_klaviyo_segments').executer(m.deps, T, { segments: Array.from({ length: 21 }, (_, i) => `S${i}`) }, personne as never)).rejects.toThrow(RefusOutil);
    await expect(outil('sync_klaviyo_segments').executer(m.deps, T, { segments: ['Inconnu'] }, personne as never)).rejects.toThrow(RefusOutil);
    const r = await outil('sync_klaviyo_segments').executer(m.deps, T, { segments: ['S2'] }, personne as never);
    expect((r as { segments: { list: Array<{ id: string; followed: boolean }> } }).segments.list.filter((s) => s.followed).map((s) => s.id)).toEqual(['S2']);
    expect(r).toMatchObject({ sync_started: true, next_step: null });
    const seule = await outil('sync_klaviyo_segments').executer(m.deps, T, {}, personne as never);
    expect(seule).toMatchObject({ sync_started: true });
    expect(m.jobs).toHaveLength(2);
  });

  it('sync_klaviyo_segments sans branchement : le refus de la carte, lisible', async () => {
    const m = monter();
    await expect(outil('sync_klaviyo_segments').executer(m.deps, T, {}, personne as never)).rejects.toThrow(/Klaviyo n’est pas branché/);
  });

  it('disconnect_klaviyo : débranche, et dit s’il y avait quelque chose', async () => {
    const m = monter();
    expect(await outil('disconnect_klaviyo').executer(m.deps, T, {}, personne as never)).toEqual({ disconnected: true, was_connected: false });
    await outil('connect_klaviyo').executer(m.deps, T, { private_key: CLE, profiles_consent_attested: true }, personne as never);
    expect(await outil('disconnect_klaviyo').executer(m.deps, T, {}, personne as never)).toEqual({ disconnected: true, was_connected: true });
    expect(m.cle()).toBeNull();
  });
});
