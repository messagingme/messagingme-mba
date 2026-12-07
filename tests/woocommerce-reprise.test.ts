import { describe, it, expect } from 'vitest';
import { monterReprise, MIDI_REPRISE } from './reprise-faux';
import { debutDeFenetre, PHRASE_ATTESTATION_RETIREE } from '../src/shopify/reprise';
import {
  apercuRepriseWoo, etatRepriseWoo, lancerRepriseWoo, LECTEUR_WOO, lirePageWoo, PHRASE_ATTESTATION_RATTRAPAGE_WOO, plateformeWoo, traiterRepriseWoo,
  type DepsRepriseWoo,
} from '../src/woocommerce/reprise';
import type { RefusWoo } from '../src/woocommerce/api';
import { lireCommandeWoo, type CommandeWoo } from '../src/woocommerce/commande';
import type { AccesWoo, AttestationWoo, VueBoutiqueWoo } from '../src/woocommerce/store.pg';

/**
 * LE RATTRAPAGE DES COMMANDES WOOCOMMERCE (plan 2026-12-07, lot 3, tâche 2) : l'adaptateur WooCommerce du moteur commun.
 * Le moteur (`monterReprise`, les faux du rattrapage Shopify) porte les règles et se joue dans `tests/shopify-reprise.test.ts` ;
 * ici, ce que l'adaptateur y met : quelle boutique s'ouvre, quelle page se lit, quels numéros d'une commande fondent une fiche.
 */
const T = '5f0c1e2a-8b7d-4c3e-9a1f-2d6b7e8c9f01';
const ADRESSE = 'https://boutique.exemple.fr';
const ACHETEUR = '+33612345678';
const DEJA = '+33698765432';
const LIVRAISON = '+33611112222';

const ACCES: AccesWoo = {
  adresse: ADRESSE, cles: { cle: 'ck_x', secret: 'cs_x' }, secretWebhooks: 'w', reception: 'r'.repeat(32), webhooks: [3, 4], etat: 'connectee',
};
const VUE: VueBoutiqueWoo = {
  adresse: ADRESSE, nom: 'Boutique', devise: 'EUR', email: null, etat: 'connectee', motifCoupure: null, coupeeLe: null,
  brancheeLe: '2026-12-05T09:00:00.000Z', origine: 'console', webhooks: [3, 4], avisEnvoyeLe: null, commandesDepuis: '2026-12-05T09:00:00.000Z',
};
const ATTESTATION: AttestationWoo = { coche: true, texte: 'J’atteste…', email: 'moi@test', le: '2026-12-07T08:00:00.000Z', adresse: ADRESSE };

/** Une commande telle que l'API REST la rend ; le téléphone de facturation au format national, comme le saisit un client. */
function brute(id: number, o: { facturation?: string | null; livraison?: string | null; payee?: string | null; prenom?: string } = {}): Record<string, unknown> {
  return {
    id, number: String(id), status: 'completed', date_paid_gmt: o.payee === undefined ? '2026-11-10T10:00:00' : o.payee,
    date_completed_gmt: null, date_modified_gmt: '2026-11-10T10:00:00', total: '42.00', currency: 'EUR', customer_id: 0,
    billing: { first_name: o.prenom ?? 'Camille', last_name: 'Martin', phone: o.facturation === undefined ? '06 12 34 56 78' : o.facturation, country: 'FR' },
    shipping: { first_name: null, last_name: null, phone: o.livraison ?? null, country: 'FR' },
    line_items: [{ id: 1, product_id: 7, variation_id: 0, sku: 'TS-1', name: 'T-shirt', quantity: 2 }],
  };
}
const commande = (b: Record<string, unknown>): CommandeWoo => lireCommandeWoo(b)!;

type PageApi = { ok: true; commandes: unknown[]; derniere: boolean } | RefusWoo;

function monter(o: {
  acces?: AccesWoo | null;
  attestationWoo?: AttestationWoo | null;
  /** Les pages de l'API, par numéro (1 : la première) ; au-delà, une page vide et finale. */
  pagesApi?: PageApi[];
} & Omit<NonNullable<Parameters<typeof monterReprise>[0]>, 'attestation' | 'pages'> = {}) {
  const { acces, attestationWoo: attestation, pagesApi: pages, ...moteur } = o;
  const m = monterReprise(moteur);
  const etat = { acces: acces === undefined ? ACCES : acces, attestation: attestation === undefined ? ATTESTATION : attestation };
  const appels: Array<{ page: number; depuis: string; cle: string }> = [];
  const d: DepsRepriseWoo = {
    moteur: m.deps,
    plateforme: plateformeWoo({
      store: { acces: async () => etat.acces, lire: async () => VUE, attestation: async () => etat.attestation },
      api: {
        commandesPayeesDepuis: async (_adresse, cles, depuis, page) => {
          appels.push({ page, depuis: depuis.toISOString(), cle: cles.cle });
          return pages?.[page - 1] ?? { ok: true, commandes: [], derniere: true };
        },
      },
    }),
  };
  return { d, ...m, etat, appels };
}

describe('le lecteur des commandes WooCommerce', () => {
  it('🔴 seule la facturation fonde une fiche ; le message suit la facturation, puis la livraison ; un fixe est sauté', () => {
    const c = commande(brute(7));
    expect(LECTEUR_WOO.id(c)).toBe('wc:7');
    expect(LECTEUR_WOO.acheteur(c, null)).toBe(ACHETEUR);
    expect(LECTEUR_WOO.numero(c, null)).toBe(ACHETEUR);
    expect(LECTEUR_WOO.nom(c, ACHETEUR, null)).toBe('Camille Martin');
    expect(LECTEUR_WOO.clientId(c)).toBeNull();
    // Un cadeau : seule la livraison porte un numéro. Le message le suivrait, jamais une fiche.
    const cadeau = commande(brute(8, { facturation: null, livraison: '06 11 11 22 22' }));
    expect(LECTEUR_WOO.numero(cadeau, null)).toBe(LIVRAISON);
    expect(LECTEUR_WOO.acheteur(cadeau, null)).toBeNull();
    // Un fixe à la facturation : sauté, aucune fiche.
    expect(LECTEUR_WOO.acheteur(commande(brute(9, { facturation: '01 23 45 67 89' })), null)).toBeNull();
  });

  it('la date de paiement se lit en UTC ; absente, elle ne se lit pas ; le détail porte le montant et les produits', () => {
    expect(LECTEUR_WOO.payeeLe(commande(brute(7)))).toBe(Date.UTC(2026, 10, 10, 10));
    expect(LECTEUR_WOO.payeeLe(commande(brute(7, { payee: null })))).toBeNaN();
    const d = LECTEUR_WOO.details(commande(brute(7)), 'EUR', () => MIDI_REPRISE);
    expect(d).toMatchObject({ montant: '42.00', devise: 'EUR', payeeLe: new Date(Date.UTC(2026, 10, 10, 10)) });
    expect(d.lignes?.lignes).toEqual([expect.objectContaining({ titre: 'T-shirt', quantite: 2, sku: 'TS-1', produitId: '7' })]);
  });
});

describe('une page de l’API REST', () => {
  const api = (r: PageApi) => ({ commandesPayeesDepuis: async () => r });
  const acces = { adresse: ADRESSE, cles: ACCES.cles! };
  const depuis = new Date('2026-10-01T00:00:00Z');

  it('le curseur est le numéro de la page suivante ; une commande sans paiement ou illisible est écartée, comptée', async () => {
    const p = await lirePageWoo(api({ ok: true, commandes: [brute(1), brute(2, { payee: null }), { id: 'x' }], derniere: false }), acces, { depuis, apres: '3' });
    expect(p).toMatchObject({ ok: true, ecartees: 2, suivant: '4' });
    if (p.ok) expect(p.commandes.map((c) => c.corps.id)).toEqual([1]);
    expect(await lirePageWoo(api({ ok: true, commandes: [], derniere: true }), acces, { depuis, apres: null })).toMatchObject({ ok: true, suivant: null });
  });

  it('🔴 une commande au paiement à la livraison (« En cours », sans date de paiement) est lue, datée par sa création', async () => {
    const cod = { ...brute(6, { payee: null }), status: 'processing', date_created_gmt: '2026-11-30T09:00:00' };
    const p = await lirePageWoo(api({ ok: true, commandes: [cod], derniere: true }), acces, { depuis, apres: null });
    expect(p).toMatchObject({ ok: true, ecartees: 0 });
    if (p.ok) expect(LECTEUR_WOO.payeeLe(p.commandes[0]!.corps)).toBe(Date.UTC(2026, 10, 30, 9));
  });

  it('🔴 une clé révoquée arrête le rattrapage ; une panne de la boutique se rejoue', async () => {
    expect(await lirePageWoo(api({ ok: false, cause: 'cles', message: 'révoquée' }), acces, { depuis, apres: null })).toEqual({ ok: false, code: 'acces_refuse', message: 'révoquée' });
    expect(await lirePageWoo(api({ ok: false, cause: 'panne', message: 'muette' }), acces, { depuis, apres: null })).toEqual({ ok: false, code: 'passager', message: 'muette' });
  });
});

describe('ouvrir la boutique', () => {
  it('🔴 sans boutique branchée, sans attestation pour CETTE adresse, ou sans clés : refusé, rien n’est lu', async () => {
    const cas: Array<[Parameters<typeof monter>[0], RegExp]> = [
      [{ acces: null }, /Aucune boutique WooCommerce/],
      [{ acces: { ...ACCES, etat: 'coupee' } }, /coupée/],
      [{ attestationWoo: null }, /attestez/],
      [{ attestationWoo: { ...ATTESTATION, adresse: 'https://autre.exemple.fr' } }, /attestez/],
      [{ attestationWoo: { ...ATTESTATION, coche: false } }, /attestez/],
      [{ acces: { ...ACCES, cles: null } }, /clés/],
      [{ acces: { ...ACCES, adresse: `https://b.fr/${'a'.repeat(250)}` }, attestationWoo: { ...ATTESTATION, adresse: `https://b.fr/${'a'.repeat(250)}` } }, /trop longue/],
    ];
    for (const [o, phrase] of cas) {
      const { d, appels } = monter(o);
      const r = await apercuRepriseWoo(d, T);
      expect(r, String(phrase)).toMatchObject({ ok: false, statut: 409, message: expect.stringMatching(phrase) });
      expect(appels).toEqual([]);
    }
    const sans = await lancerRepriseWoo(monter({ attestationWoo: null }).d, T, null);
    expect(sans).toEqual({ ok: false, statut: 409, message: PHRASE_ATTESTATION_RATTRAPAGE_WOO, cause: 'attestation_absente' });
  });
});

describe('l’aperçu', () => {
  it('🔴 compte sans rien écrire : rattachées, fiches à créer, cadeau sans fiche, écartées ; 24 mois hors Free, 60 jours en Free', async () => {
    const pages: PageApi[] = [
      { ok: true, commandes: [brute(1), brute(2, { facturation: '06 98 76 54 32' })], derniere: false },
      { ok: true, commandes: [brute(3, { facturation: null, livraison: '06 11 11 22 22' }), brute(4, { payee: null })], derniere: true },
    ];
    const { d, trace, appels } = monter({ pagesApi: pages, fiches: { [DEJA]: 'fiche-deja' } });
    const r = await apercuRepriseWoo(d, T);
    expect(r).toMatchObject({ ok: true, valeur: { lues: 3, rattachables: 2, fichesACreer: 1, sansFiche: 1, ecartees: 1, complet: true, fenetre: { longue: true } } });
    expect(trace.ecrites).toEqual([]);
    expect(appels.map((a) => a.page)).toEqual([1, 2]);
    expect(appels[0]!.depuis).toBe(debutDeFenetre(MIDI_REPRISE, true).toISOString());
    const free = monter({ pagesApi: pages, offre: 'base' });
    expect(await apercuRepriseWoo(free.d, T)).toMatchObject({ ok: true, valeur: { fenetre: { longue: false, limite: 'free' } } });
    expect(free.appels[0]!.depuis).toBe(debutDeFenetre(MIDI_REPRISE, false).toISOString());
  });
});

describe('le rattrapage', () => {
  it('🔴 crée la fiche de l’acheteur sur la foi de l’attestation, rattache les commandes, page après page, sans client de plateforme', async () => {
    const pages: PageApi[] = [
      { ok: true, commandes: [brute(1)], derniere: false },
      { ok: true, commandes: [brute(2, { facturation: '06 98 76 54 32' }), brute(5)], derniere: true },
    ];
    const { d, trace } = monter({ pagesApi: pages, fiches: { [DEJA]: 'fiche-deja' } });
    const l = await lancerRepriseWoo(d, T, 'u1');
    expect(l).toMatchObject({ ok: true, valeur: { statut: 'en_attente' } });
    await traiterRepriseWoo(d, trace.jobs[0]!.job);
    expect(trace.creees).toEqual([{
      numero: ACHETEUR, nom: 'Camille Martin', source: `rattrapage WooCommerce, attestation du 2026-12-07 pour ${ADRESSE}`, contactId: `fiche-${ACHETEUR}`,
    }]);
    expect(trace.liees.map((x) => [x.commandeId, x.contactId, x.clientId])).toEqual([
      ['wc:1', `fiche-${ACHETEUR}`, null], ['wc:2', 'fiche-deja', null], ['wc:5', `fiche-${ACHETEUR}`, null],
    ]);
    expect(await etatRepriseWoo(d, T)).toMatchObject({ statut: 'termine', comptes: { lues: 3, rattachees: 3, fichesCreees: 1 } });
  });

  it('🔴 un contact supprimé après le paiement n’est jamais recréé ; un cadeau ne fonde aucune fiche', async () => {
    const pages: PageApi[] = [{ ok: true, commandes: [brute(1), brute(3, { facturation: null, livraison: '06 11 11 22 22' })], derniere: true }];
    const { d, trace } = monter({ pagesApi: pages, effacements: { [ACHETEUR]: '2026-11-20T00:00:00.000Z' } });
    await lancerRepriseWoo(d, T, null);
    await traiterRepriseWoo(d, trace.jobs[0]!.job);
    expect(trace.creees).toEqual([]);
    expect(trace.liees).toEqual([]);
    expect(await etatRepriseWoo(d, T)).toMatchObject({ statut: 'termine', comptes: { lues: 2, sansFiche: 2 } });
  });

  it('🔴 l’attestation retirée en route arrête le rattrapage sans rien écrire ; une clé révoquée aussi', async () => {
    const page: PageApi[] = [{ ok: true, commandes: [brute(1)], derniere: true }];
    const retiree = monter({ pagesApi: page });
    await lancerRepriseWoo(retiree.d, T, null);
    retiree.etat.attestation = null;
    await traiterRepriseWoo(retiree.d, retiree.trace.jobs[0]!.job);
    expect(retiree.trace.ecrites).toEqual([]);
    expect(await etatRepriseWoo(retiree.d, T)).toMatchObject({ statut: 'refuse', erreur: PHRASE_ATTESTATION_RETIREE });

    const revoquee = monter({ pagesApi: [{ ok: false, cause: 'cles', message: 'WooCommerce refuse la clé' }] });
    await lancerRepriseWoo(revoquee.d, T, null);
    await traiterRepriseWoo(revoquee.d, revoquee.trace.jobs[0]!.job);
    expect(await etatRepriseWoo(revoquee.d, T)).toMatchObject({ statut: 'refuse', erreur: 'WooCommerce refuse la clé' });
  });

  it('une panne passagère de la boutique remonte : pg-boss rejoue le job', async () => {
    const { d, trace } = monter({ pagesApi: [{ ok: false, cause: 'panne', message: 'La boutique n’a pas répondu' }] });
    await lancerRepriseWoo(d, T, null);
    await expect(traiterRepriseWoo(d, trace.jobs[0]!.job)).rejects.toThrow(/pas répondu/);
  });

  it('l’état ne montre pas le rattrapage d’une autre adresse', async () => {
    const { d, trace, etat } = monter({ pagesApi: [{ ok: true, commandes: [], derniere: true }] });
    await lancerRepriseWoo(d, T, null);
    await traiterRepriseWoo(d, trace.jobs[0]!.job);
    expect(await etatRepriseWoo(d, T)).not.toBeNull();
    etat.acces = { ...ACCES, adresse: 'https://autre.exemple.fr' };
    expect(await etatRepriseWoo(d, T)).toBeNull();
  });
});
