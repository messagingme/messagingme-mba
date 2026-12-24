import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { TEXTE_ATTESTATION_SHOPIFY } from '../web/lib/partage/shopify-messages';
import {
  attesterWoo, couperWoo, demanderBranchement, etatWoo, nomApplicationWoo, recevoirRetour, PHRASE_AILLEURS, PHRASE_AUTRE_PLATEFORME,
  type DepsGestionWoo, type DepsRetourWoo,
} from '../src/woocommerce/gestion';
import type { RefusWoo } from '../src/woocommerce/api';
import type { AccesWoo, AttestationWoo, AutorisationWoo, IssueReception, VueBoutiqueWoo } from '../src/woocommerce/store.pg';

/**
 * Le branchement d'une boutique WooCommerce (plan 2026-12-05, lot 1, tâche 4) : la demande, le retour de WooCommerce,
 * l'état, le débranchement et l'attestation, sur un faux magasin.
 */
const T = '11111111-1111-4111-8111-111111111111';
const MAINTENANT = Date.parse('2026-12-05T10:00:00Z');
const API = 'https://api.messagingme.app';
const CONSOLE = 'https://console.messagingme.app';

const VUE: VueBoutiqueWoo = {
  adresse: 'https://boutique.exemple.fr', nom: 'Boutique', devise: 'EUR', email: 'contact@boutique.exemple.fr', etat: 'connectee',
  motifCoupure: null, coupeeLe: null, brancheeLe: '2026-12-05T09:00:00.000Z', origine: 'console', webhooks: [11, 12], avisEnvoyeLe: null,
  commandesDepuis: '2026-12-05T09:00:00.000Z',
};

function monter(o: {
  branchable?: boolean; shopify?: boolean; sonde?: { ok: true; adresse: string; nom: string | null } | RefusWoo; ailleurs?: boolean;
  vue?: VueBoutiqueWoo | null; acces?: AccesWoo | null; autorisation?: AutorisationWoo | null; suppression?: { ok: true } | RefusWoo;
} = {}) {
  const journal = {
    ouvertes: [] as { empreinte: string; adresse: string; origine: string; par: string | null; expireLe: Date }[],
    sondes: [] as string[], suppressions: [] as number[], coupes: 0, attestations: [] as { texte: string; coche: boolean; origine: string }[],
  };
  let attestation: AttestationWoo | null = null;
  const deps: DepsGestionWoo = {
    store: {
      lire: async () => (o.vue === undefined ? VUE : o.vue),
      tenueAilleurs: async () => o.ailleurs ?? false,
      nomEspace: async () => 'Démo   Eduservices',
      ouvrirAutorisation: async (_t, a) => { journal.ouvertes.push(a); },
      autorisation: async () => o.autorisation ?? null,
      acces: async () => (o.acces === undefined ? null : o.acces),
      couper: async () => { journal.coupes += 1; return journal.coupes === 1; },
      attester: async (_t, a) => {
        journal.attestations.push(a);
        attestation = { coche: a.coche, texte: a.texte, email: null, le: '2026-12-05T10:00:00.000Z', adresse: a.adresse };
      },
      attestation: async () => attestation,
    },
    shopifyPresente: async () => o.shopify ?? false,
    sonder: async (adresse) => { journal.sondes.push(adresse); return o.sonde ?? { ok: true, adresse, nom: 'Boutique' }; },
    supprimerWebhook: async (_a, _c, id) => { journal.suppressions.push(id); return o.suppression ?? { ok: true }; },
    chiffrementPret: o.branchable ?? true,
    baseApi: async () => `${API}/`, nomDuProduit: async () => 'Messaging Me',
    baseConsole: async () => CONSOLE,
    now: () => MAINTENANT,
  };
  return { deps, journal };
}

describe('demanderBranchement', () => {
  it('🔴 rend le lien de l’écran « Approuver » : l’espace nommé, le jeton en user_id, le retour selon la porte, 30 minutes', async () => {
    const { deps, journal } = monter();
    const r = await demanderBranchement(deps, T, { adresse: 'Boutique.Exemple.fr/' }, 'u1', 'claude_code');
    if (!r.ok) throw new Error(r.message);
    expect(r.valeur.adresse).toBe('https://boutique.exemple.fr');
    expect(r.valeur.expireLe).toBe('2026-12-05T10:30:00.000Z');
    const lien = new URL(r.valeur.lien);
    expect(`${lien.origin}${lien.pathname}`).toBe('https://boutique.exemple.fr/wc-auth/v1/authorize');
    expect(lien.searchParams.get('app_name')).toBe('Messaging Me, espace « Démo Eduservices »');
    expect(lien.searchParams.get('scope')).toBe('read_write');
    expect(lien.searchParams.get('callback_url')).toBe(`${API}/woocommerce/autorisation`);
    expect(lien.searchParams.get('return_url')).toBe(`${API}/woocommerce/retour`);
    // Seule l'empreinte du jeton est gardée : celle de ce qui part en user_id.
    const jeton = lien.searchParams.get('user_id')!;
    expect(jeton).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(journal.ouvertes).toEqual([{
      empreinte: createHash('sha256').update(jeton).digest('hex'), adresse: 'https://boutique.exemple.fr', origine: 'claude_code', par: 'u1',
      expireLe: new Date('2026-12-05T10:30:00.000Z'),
    }]);
  });

  it('la porte console revient sur la carte de la console ; deux demandes ont deux jetons', async () => {
    const { deps, journal } = monter();
    const a = await demanderBranchement(deps, T, { adresse: 'https://boutique.exemple.fr' }, null, 'console');
    await demanderBranchement(deps, T, { adresse: 'https://boutique.exemple.fr' }, null, 'console');
    if (!a.ok) throw new Error(a.message);
    expect(new URL(a.valeur.lien).searchParams.get('return_url')).toBe(`${CONSOLE}/integrations#integration-woocommerce`);
    expect(journal.ouvertes[0]!.empreinte).not.toBe(journal.ouvertes[1]!.empreinte);
  });

  it('garde l’adresse où la sonde a abouti (une redirection vers www.)', async () => {
    const { deps, journal } = monter({ sonde: { ok: true, adresse: 'https://www.boutique.exemple.fr', nom: null } });
    const r = await demanderBranchement(deps, T, { adresse: 'boutique.exemple.fr' }, null, 'console');
    expect(r).toMatchObject({ ok: true, valeur: { adresse: 'https://www.boutique.exemple.fr' } });
    expect(journal.ouvertes[0]!.adresse).toBe('https://www.boutique.exemple.fr');
  });

  it('🔴 refuse, sans rien ouvrir : instance non configurée, adresse invalide, Shopify présent, boutique ailleurs, sonde en échec', async () => {
    const cas: [Parameters<typeof monter>[0], unknown, number, string | null][] = [
      [{ branchable: false }, 'https://boutique.exemple.fr', 503, null],
      [{}, 'https://localhost', 400, null],
      [{}, 42, 400, null],
      [{ shopify: true }, 'https://boutique.exemple.fr', 409, PHRASE_AUTRE_PLATEFORME],
      [{ ailleurs: true }, 'https://boutique.exemple.fr', 409, PHRASE_AILLEURS],
      [{ sonde: { ok: false, cause: 'permaliens', message: 'permaliens' } }, 'https://boutique.exemple.fr', 422, 'permaliens'],
      [{ sonde: { ok: false, cause: 'interdite', message: 'interne' } }, 'https://boutique.exemple.fr', 422, 'interne'],
      [{ sonde: { ok: false, cause: 'panne', message: 'panne' } }, 'https://boutique.exemple.fr', 503, 'panne'],
    ];
    for (const [o, adresse, statut, message] of cas) {
      const { deps, journal } = monter(o);
      const r = await demanderBranchement(deps, T, { adresse }, null, 'console');
      expect(r, JSON.stringify(o)).toMatchObject({ ok: false, statut });
      if (message !== null && !r.ok) expect(r.message).toBe(message);
      expect(journal.ouvertes).toEqual([]);
    }
  });

  it('nomApplicationWoo : le nom de l’espace, espaces resserrés, coupé à 60 caractères ; sans nom, « Messaging Me »', () => {
    expect(nomApplicationWoo('  Mon   espace ', 'Messaging Me')).toBe('Messaging Me, espace « Mon espace »');
    expect(nomApplicationWoo('x'.repeat(80), 'Messaging Me')).toBe(`Messaging Me, espace « ${'x'.repeat(60)} »`);
    expect(nomApplicationWoo(null, 'Messaging Me')).toBe('Messaging Me');
    expect(nomApplicationWoo('   ', 'Messaging Me')).toBe('Messaging Me');
  });
});

describe('recevoirRetour', () => {
  const JETON = 'a'.repeat(43);
  const corps = (p: Record<string, unknown> = {}) => ({
    key_id: 7, user_id: JETON, consumer_key: 'ck_x', consumer_secret: 'cs_x', key_permissions: 'read_write', ...p,
  });
  function monterRetour(issue: IssueReception, enfilerLeve = false) {
    const journal = { recues: [] as unknown[], enfiles: [] as unknown[], finies: [] as unknown[] };
    const deps: DepsRetourWoo = {
      store: {
        recevoirAutorisation: async (empreinte, cles) => { journal.recues.push({ empreinte, cles }); return issue; },
        finirAutorisation: async (t, e, echec) => { journal.finies.push({ t, e, echec }); },
      },
      enfiler: async (job) => { if (enfilerLeve) throw new Error('file indisponible'); journal.enfiles.push(job); },
    };
    return { deps, journal };
  }
  const EMPREINTE = createHash('sha256').update(JETON).digest('hex');

  it('🔴 un jeton vivant : les clés gardées par son empreinte, la finalisation en file, 200', async () => {
    const { deps, journal } = monterRetour({ issue: 'recue', tenantId: T });
    expect(await recevoirRetour(deps, corps())).toBe(200);
    expect(journal.recues).toEqual([{ empreinte: EMPREINTE, cles: { cle: 'ck_x', secret: 'cs_x' } }]);
    expect(journal.enfiles).toEqual([{ tenantId: T, empreinte: EMPREINTE }]);
  });

  it('🔴 un jeton inconnu, expiré ou déjà servi : 401, rien en file', async () => {
    for (const issue of ['inconnue', 'expiree', 'deja'] as const) {
      const { deps, journal } = monterRetour({ issue });
      expect(await recevoirRetour(deps, corps())).toBe(401);
      expect(journal.enfiles).toEqual([]);
    }
  });

  it('un corps illisible ou des clés en lecture seule : 400 ; un jeton d’une autre forme : 401, jamais cherché', async () => {
    const { deps, journal } = monterRetour({ issue: 'recue', tenantId: T });
    expect(await recevoirRetour(deps, null)).toBe(400);
    expect(await recevoirRetour(deps, corps({ consumer_secret: undefined }))).toBe(400);
    expect(await recevoirRetour(deps, corps({ key_permissions: 'read' }))).toBe(400);
    expect(await recevoirRetour(deps, corps({ user_id: 42 }))).toBe(401);
    expect(await recevoirRetour(deps, corps({ user_id: `${JETON}/` }))).toBe(401);
    expect(journal.recues).toEqual([]);
  });

  it('une file en panne : la demande close sur son échec (ses clés effacées), 503', async () => {
    const { deps, journal } = monterRetour({ issue: 'recue', tenantId: T }, true);
    expect(await recevoirRetour(deps, corps())).toBe(503);
    expect(journal.finies).toEqual([{ t: T, e: EMPREINTE, echec: 'La finalisation n’a pas pu démarrer : recommencez le branchement.' }]);
  });
});

describe('etatWoo, couperWoo, attesterWoo', () => {
  const DEMANDE: AutorisationWoo = {
    adresse: 'https://boutique.exemple.fr', origine: 'console', creeLe: '2026-12-05T09:50:00.000Z', expireLe: '2026-12-05T10:20:00.000Z',
    recueLe: null, finieLe: null, echec: null,
  };

  it('une demande est en cours tant qu’elle n’est ni finie ni expirée sans retour ; deux webhooks au moins font « ok »', async () => {
    expect((await etatWoo(monter({ autorisation: DEMANDE }).deps, T)).demande?.enCours).toBe(true);
    expect((await etatWoo(monter({ autorisation: { ...DEMANDE, expireLe: '2026-12-05T09:59:00.000Z' } }).deps, T)).demande?.enCours).toBe(false);
    expect((await etatWoo(monter({ autorisation: { ...DEMANDE, expireLe: '2026-12-05T09:59:00.000Z', recueLe: '2026-12-05T09:58:00.000Z' } }).deps, T)).demande?.enCours).toBe(true);
    // Reçue il y a plus de 15 minutes sans être close : la boutique ne répond pas, ce n'est plus « en cours ».
    expect((await etatWoo(monter({ autorisation: { ...DEMANDE, recueLe: '2026-12-05T09:44:00.000Z' } }).deps, T)).demande?.enCours).toBe(false);
    expect((await etatWoo(monter({ autorisation: { ...DEMANDE, finieLe: '2026-12-05T09:59:00.000Z' } }).deps, T)).demande?.enCours).toBe(false);
    expect((await etatWoo(monter().deps, T)).boutique?.webhooksOk).toBe(true);
    expect((await etatWoo(monter({ vue: { ...VUE, webhooks: [11] } }).deps, T)).boutique?.webhooksOk).toBe(false);
    expect((await etatWoo(monter({ branchable: false }).deps, T)).branchable).toBe(false);
  });

  it('🔴 débrancher supprime nos webhooks chez la boutique puis la coupe ; une suppression ratée ne bloque rien', async () => {
    const acces: AccesWoo = { adresse: VUE.adresse, cles: { cle: 'ck', secret: 'cs' }, secretWebhooks: 's', reception: 'r', webhooks: [11, 12], etat: 'connectee' };
    const { deps, journal } = monter({ acces, suppression: { ok: false, cause: 'panne', message: 'x' } });
    const cle = 'Messaging Me, espace « Démo Eduservices »';
    expect(await couperWoo(deps, T)).toEqual({ ok: true, valeur: { dejaCoupee: false, cleARevoquer: cle } });
    expect(journal.suppressions).toEqual([11, 12]);
    expect(await couperWoo(deps, T)).toEqual({ ok: true, valeur: { dejaCoupee: true, cleARevoquer: cle } });
    const sansCles = monter({ acces: { ...acces, cles: null } });
    await couperWoo(sansCles.deps, T);
    expect(sansCles.journal.suppressions).toEqual([]);
    expect(await couperWoo(monter({ acces: null }).deps, T)).toMatchObject({ ok: false, statut: 409 });
  });

  it('l’attestation exige une boutique branchée et enregistre la phrase de Shopify, mot pour mot, dans la langue', async () => {
    expect(await attesterWoo(monter({ vue: null }).deps, T, { coche: true, langue: 'fr', origine: 'console' }, null)).toMatchObject({ ok: false, statut: 409 });
    expect(await attesterWoo(monter({ vue: { ...VUE, etat: 'coupee' } }).deps, T, { coche: true, langue: 'fr', origine: 'console' }, null)).toMatchObject({ ok: false, statut: 409 });
    const { deps, journal } = monter();
    const r = await attesterWoo(deps, T, { coche: true, langue: 'en', origine: 'claude_code' }, 'u1');
    expect(r).toMatchObject({ ok: true, valeur: { coche: true, texte: TEXTE_ATTESTATION_SHOPIFY.en } });
    expect(journal.attestations).toEqual([{ adresse: VUE.adresse, coche: true, texte: TEXTE_ATTESTATION_SHOPIFY.en, par: 'u1', origine: 'claude_code' }]);
  });
});
