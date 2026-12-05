import { describe, it, expect, vi } from 'vitest';
import { LimiteOffreError } from '../src/offres/refus';
import type { MagasinKlaviyo } from '../src/klaviyo/klaviyo.pg';
import {
  DROITS_AU_BRANCHEMENT, TEXTE_ATTESTATION_KLAVIYO, brancherKlaviyo, numeroUtilisable, preparerPage, synchroniserKlaviyo,
  traiterKlaviyo, vueKlaviyo, type DepsSynchroKlaviyo,
} from '../src/klaviyo/synchro';
import { SIGNAUX_ETEINTS, fauxKlaviyo } from './klaviyo-faux';

/**
 * LA SYNCHRONISATION KLAVIYO sans base (lot B, tâche 4) : ce qu'une page fait des profils (`preparerPage`), le branchement
 * qui essaie la clé AVANT de la garder, la page réécrite sans création quand la limite de l'offre se remplit entre le compte
 * et l'écriture, la vue qui ne rend jamais la clé. Le magasin et le job contre un vrai Postgres :
 * `tests/integration/klaviyo-store.integration.test.ts`.
 */
const T = '11111111-1111-4111-8111-111111111111';

function magasinFaux(sur: Partial<MagasinKlaviyo> = {}): MagasinKlaviyo {
  return {
    etat: vi.fn(async () => null),
    cleChiffree: vi.fn(async () => null),
    brancher: vi.fn(async () => undefined),
    debrancher: vi.fn(async () => true),
    refuserCle: vi.fn(async () => undefined),
    attester: vi.fn(async () => undefined),
    attestation: vi.fn(async () => null),
    demander: vi.fn(async () => null),
    annulerDemande: vi.fn(async () => undefined),
    dues: vi.fn(async () => []),
    prendre: vi.fn(async () => null),
    relacher: vi.fn(async () => undefined),
    finir: vi.fn(async () => true),
    ecrireSegments: vi.fn(async () => true),
    suivre: vi.fn(async () => ({ inconnus: [] })),
    prochainSegment: vi.fn(async () => null),
    ecrirePage: vi.fn(async () => ({ creees: 0 })),
    segments: vi.fn(async () => []),
    ...sur,
  };
}

const etatBranche = { etat: 'branchee' as const, refusCleLe: null, brancheeLe: new Date(), synchroLe: null, demandeeLe: null, enCoursDepuis: null,
  majLe: new Date(), issue: null, issueLe: null, message: null, profilsLus: 0, fichesCreees: 0, tenue: false, signaux: SIGNAUX_ETEINTS };

function deps(sur: Partial<DepsSynchroKlaviyo> = {}): DepsSynchroKlaviyo {
  return {
    magasin: magasinFaux(),
    http: fauxKlaviyo([]),
    chiffrer: (c) => `chiffree:${c}`,
    dechiffrer: (c) => c.replace(/^chiffree:/, ''),
    fichesParNumeros: async () => new Map(),
    numerosEnRefus: async () => new Set(),
    effacements: async () => new Map(),
    purgesAvantTrace: async () => false,
    places: async () => ({ limite: null, comptees: 0 }),
    enfiler: vi.fn(async () => undefined),
    retry: { maxRetries: 0, sleep: async () => undefined },
    ...sur,
  };
}

describe('un profil Klaviyo devient-il un mobile utilisable ?', () => {
  it('🔴 un mobile en E.164 oui ; absent, invalide ou fixe, non', () => {
    expect(numeroUtilisable('+33612345678')).toBe('+33612345678');
    expect(numeroUtilisable('+447911123456')).toBe('+447911123456');
    expect(numeroUtilisable(null)).toBeNull();
    expect(numeroUtilisable('pas un numéro')).toBeNull();
    expect(numeroUtilisable('+33140000000')).toBeNull();
  });
});

describe('ce qu’une page fait des profils', () => {
  const source = 'synchronisation Klaviyo, attestation du 2026-12-04';
  const profil = (id: string, telephone: string | null, prenom: string | null = null) => ({ id, telephone, prenom, nom: null });

  it('🔴 relie un mobile qui a sa fiche, fonde celle d’un inconnu, compte les profils sans mobile', async () => {
    const p = await preparerPage(deps({ fichesParNumeros: async () => new Map([['+33600000001', 'f1']]) }), T,
      [profil('A', '+33600000001'), profil('B', '+33600000002', 'Léa'), profil('C', null), profil('D', '+33140000000')],
      { purgesAvantTrace: false, source });
    expect(p).toEqual({
      lus: 4, sansMobile: 2, horsLimite: 0, source,
      aCreer: [{ numero: '+33600000002', nom: 'Léa' }],
      liens: [{ profileId: 'A', numero: '+33600000001' }, { profileId: 'B', numero: '+33600000002' }],
    });
  });

  it('🔴 le même mobile sur deux profils : une seule fiche fondée, deux liens', async () => {
    const p = await preparerPage(deps(), T, [profil('A', '+33600000003'), profil('B', '+33600000003', 'Marc')], { purgesAvantTrace: false, source });
    expect(p.aCreer).toEqual([{ numero: '+33600000003', nom: 'Marc' }]);
    expect(p.liens.map((l) => l.profileId)).toEqual(['A', 'B']);
  });

  it('🔴 au-delà des places de l’offre : les profils en trop sont comptés, aucune fiche fondée ; les fiches existantes restent reliées', async () => {
    const p = await preparerPage(deps({
      fichesParNumeros: async () => new Map([['+33600000010', 'f']]), places: async () => ({ limite: 5, comptees: 4 }),
    }), T, [profil('E', '+33600000010'), profil('N1', '+33600000011'), profil('N2', '+33600000012'), profil('N2bis', '+33600000012')],
    { purgesAvantTrace: false, source });
    expect(p.aCreer.map((f) => f.numero)).toEqual(['+33600000011']);
    expect(p.horsLimite).toBe(2);
    expect(p.liens.map((l) => l.profileId)).toEqual(['E', 'N1']);
  });

  it('🔴 un numéro effacé de l’espace, ou en refus, n’est jamais fondé ; un espace purgé avant la trace ne fonde aucune fiche', async () => {
    const d = deps({
      effacements: async () => new Map([['+33600000020', new Date('2026-12-01')]]),
      numerosEnRefus: async () => new Set(['+33600000021']),
    });
    const p = await preparerPage(d, T, [profil('X', '+33600000020'), profil('Y', '+33600000021'), profil('Z', '+33600000022')], { purgesAvantTrace: false, source });
    expect(p.aCreer.map((f) => f.numero)).toEqual(['+33600000022']);
    expect(p.liens.map((l) => l.profileId)).toEqual(['Z']);
    expect(p.horsLimite).toBe(0);

    const avant = await preparerPage(deps({ fichesParNumeros: async () => new Map([['+33600000030', 'f']]) }), T,
      [profil('V', '+33600000030'), profil('W', '+33600000031')], { purgesAvantTrace: true, source });
    expect(avant.aCreer).toEqual([]);
    expect(avant.liens.map((l) => l.profileId)).toEqual(['V']);
  });
});

describe('le branchement', () => {
  const corps = { attestation: true, langue: 'fr' as const, par: null, origine: 'console' as const };

  it('🔴 refuse une clé mal formée ou sans attestation, sans appeler Klaviyo ni rien écrire', async () => {
    const http = fauxKlaviyo([]);
    const d = deps({ http });
    expect(await brancherKlaviyo(d, T, { ...corps, cle: 'Xy12Ab' })).toMatchObject({ ok: false, statut: 400 });
    expect(await brancherKlaviyo(d, T, { ...corps, cle: 'pk_abcdef123456', attestation: false })).toMatchObject({ ok: false, statut: 400 });
    expect(http.appels).toEqual([]);
    expect(d.magasin.brancher).not.toHaveBeenCalled();
    expect(d.magasin.attester).not.toHaveBeenCalled();
  });

  it('🔴 une clé que Klaviyo refuse (401, 403) ou une panne : refus lisible, rien d’écrit', async () => {
    for (const [statut, attendu] of [[401, 422], [403, 422], [500, 422]] as const) {
      const http = { appels: [] as string[], async get() { return { status: statut, json: { errors: [] } }; } };
      const d = deps({ http });
      const r = await brancherKlaviyo(d, T, { ...corps, cle: 'pk_abcdef123456' });
      expect(r).toMatchObject({ ok: false, statut: attendu });
      if (statut === 403) expect(r).toMatchObject({ message: DROITS_AU_BRANCHEMENT });
      expect(d.magasin.brancher).not.toHaveBeenCalled();
      expect(d.magasin.attester).not.toHaveBeenCalled();
    }
  });

  it('🔴 une clé acceptée : l’attestation historisée mot pour mot, la clé gardée CHIFFRÉE, une synchronisation enfilée ; la vue ne la rend jamais', async () => {
    let branchee = false;
    const magasin = magasinFaux({
      brancher: vi.fn(async () => { branchee = true; }),
      etat: vi.fn(async () => (branchee ? etatBranche : null)),
      demander: vi.fn(async () => new Date()),
    });
    const d = deps({ magasin, http: fauxKlaviyo([{ id: 'S1', nom: 'VIP', pages: [] }]) });
    const r = await brancherKlaviyo(d, T, { ...corps, cle: '  pk_abcdef123456  ', langue: 'en' });
    expect(r.ok).toBe(true);
    expect(magasin.attester).toHaveBeenCalledWith(T, { coche: true, texte: TEXTE_ATTESTATION_KLAVIYO.en, par: null, origine: 'console' });
    expect(magasin.brancher).toHaveBeenCalledWith(T, 'chiffree:pk_abcdef123456');
    expect(d.enfiler).toHaveBeenCalledWith({ tenantId: T }, 0);
    expect(JSON.stringify(r)).not.toContain('pk_');
  });

  it('une clé que l’instance ne sait pas chiffrer : 503, rien d’écrit', async () => {
    const d = deps({ http: fauxKlaviyo([]), chiffrer: () => { throw new Error('ENCRYPTION_KEY absente'); } });
    expect(await brancherKlaviyo(d, T, { ...corps, cle: 'pk_abcdef123456' })).toMatchObject({ ok: false, statut: 503 });
    expect(d.magasin.attester).not.toHaveBeenCalled();
  });
});

describe('la synchronisation', () => {
  it('🔴 un job qui n’a pas pu être enfilé efface sa demande, et l’échec remonte', async () => {
    const le = new Date();
    const magasin = magasinFaux({ etat: vi.fn(async () => etatBranche), demander: vi.fn(async () => le) });
    const d = deps({ magasin, enfiler: vi.fn(async () => { throw new Error('file en panne'); }) });
    await expect(synchroniserKlaviyo(d, T)).rejects.toThrow('file en panne');
    expect(magasin.annulerDemande).toHaveBeenCalledWith(T, le);
  });

  it('🔴 la limite remplie entre le compte et l’écriture : la page se réécrit sans création, ses fiches neuves comptées hors limite', async () => {
    let tour = 0;
    const ecrirePage = vi.fn<MagasinKlaviyo['ecrirePage']>(async (_t, _j, _s, p) => {
      if (p.aCreer.length > 0) throw new LimiteOffreError(T, 'contacts', 10);
      return { creees: 0 };
    });
    const magasin = magasinFaux({
      prendre: vi.fn(async () => ({ jeton: 'j' })),
      cleChiffree: vi.fn(async () => 'chiffree:pk_abcdef123456'),
      etat: vi.fn(async () => etatBranche),
      attestation: vi.fn(async () => ({ coche: true, texte: 't', email: null, le: new Date('2026-12-04T10:00:00Z') })),
      prochainSegment: vi.fn(async () => (tour++ === 0 ? { segmentId: 'S', nom: 'S', curseur: null } : null)),
      ecrirePage,
    });
    const http = fauxKlaviyo([{ id: 'S', nom: 'S', pages: [[{ id: 'A', tel: '+33600000001' }, { id: 'B', tel: '+33600000002' }]] }]);
    await traiterKlaviyo(deps({ magasin, http }), { tenantId: T });
    expect(ecrirePage).toHaveBeenCalledTimes(2);
    expect(ecrirePage.mock.calls[1]![3]).toMatchObject({ aCreer: [], liens: [], horsLimite: 2, lus: 2, suivant: null });
    expect(magasin.finir).toHaveBeenCalledWith(T, 'j', 'lue', null);
  });

  it('🔴 une page qui rend son propre curseur est une panne, jamais une lecture sans fin', async () => {
    let tour = 0;
    const magasin = magasinFaux({
      prendre: vi.fn(async () => ({ jeton: 'j' })),
      cleChiffree: vi.fn(async () => 'chiffree:pk_abcdef123456'),
      etat: vi.fn(async () => etatBranche),
      attestation: vi.fn(async () => ({ coche: true, texte: 't', email: null, le: new Date('2026-12-04T10:00:00Z') })),
      prochainSegment: vi.fn(async () => (tour++ === 0 ? { segmentId: 'S', nom: 'S', curseur: null } : null)),
    });
    const suite = 'https://a.klaviyo.com/api/segments/S/profiles/?page%5Bcursor%5D=p1';
    const http = {
      appels: [] as string[],
      async get(url: string) {
        http.appels.push(url);
        if (new URL(url).pathname === '/api/segments/') return { status: 200, json: { data: [{ id: 'S', attributes: { name: 'S' } }], links: { next: null } } };
        // Au-delà de trois pages, une panne : sans la garde, le test échoue vite au lieu de tourner deux minutes.
        if (http.appels.filter((u) => u.includes('/profiles/')).length > 3) return { status: 500, json: null };
        return { status: 200, json: { data: [{ id: 'A', attributes: { phone_number: '+33600000001' } }], links: { next: suite } } };
      },
    };
    await traiterKlaviyo(deps({ magasin, http }), { tenantId: T });
    expect(http.appels.filter((u) => u.includes('/profiles/'))).toHaveLength(2);
    expect(magasin.finir).toHaveBeenCalledWith(T, 'j', 'erreur', expect.stringContaining('statut 200'));
  });

  it('🔴 l’essai de la clé au branchement : un seul réessai, jamais les cinq du job (Cloudflare coupe à 100 s)', async () => {
    const http = { appels: 0, async get() { http.appels += 1; return { status: 503, json: null }; } };
    const d = deps({ http, retry: { sleep: async () => undefined } });
    expect(await brancherKlaviyo(d, T, { cle: 'pk_abcdef123456', attestation: true, langue: 'fr', par: null, origine: 'console' }))
      .toMatchObject({ ok: false, statut: 422 });
    expect(http.appels).toBe(2);
  });

  it('un job illisible ne prend rien', async () => {
    const d = deps();
    await traiterKlaviyo(d, { tenantId: 'pas-un-uuid' });
    expect(d.magasin.prendre).not.toHaveBeenCalled();
  });
});

describe('la vue', () => {
  it('🔴 en cours tant que le bail court ; le refus dit tant qu’aucune ne tourne ; ni clé ni segments sans branchement', () => {
    const maintenant = Date.parse('2026-12-04T12:00:00Z');
    const enCours = vueKlaviyo({ ...etatBranche, enCoursDepuis: new Date(maintenant - 60_000), majLe: new Date(maintenant - 3_600_000), tenue: true }, [], null, maintenant);
    expect(enCours.synchro).toMatchObject({ enCours: true, refus: null });
    const refusee = vueKlaviyo({ ...etatBranche, etat: 'cle_refusee', issue: 'cle_refusee', message: 'refusée' }, [], null, maintenant);
    expect(refusee).toMatchObject({ branchee: true, etat: 'cle_refusee', synchro: { enCours: false, refus: { code: 'cle_refusee', message: 'refusée' } } });
    expect(vueKlaviyo(null, [], null, maintenant)).toMatchObject({ branchee: false, etat: null, segments: [], attestation: null });
    expect(vueKlaviyo(etatBranche, [], { coche: false, texte: 't', email: null, le: new Date() }, maintenant).attestation).toBeNull();
  });
});
