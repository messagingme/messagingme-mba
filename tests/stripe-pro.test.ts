import { describe, it, expect } from 'vitest';
import type { ReponseStripe, TransportStripe } from '../src/stripe/client';
import { CHANGEMENT_AU_CLIC, ouvrirPro, ouvrirPortailPro, PRO_INDISPONIBLE, type DepsPro } from '../src/stripe/pro';
import type { Offre } from '../src/offres/offres';

/**
 * OUVRIR LE PAIEMENT DU PRO, ET SON PORTAIL (lot 6, livraison B1, tâche 10). Le prix configuré est relu chez Stripe AVANT
 * d'ouvrir un paiement et recoupé avec la grille (`PRIX_PRO_HT_CENTIMES`) : un prix d'un autre montant, d'une autre devise
 * ou d'une autre récurrence laisserait payer le client pour autre chose que ce qu'on lui vend. Rien n'est créé chez Stripe
 * dans ce cas. Un espace déjà Pro est renvoyé au portail : deux Pro vivants ne se paient pas.
 */
const T1 = '5f0c1e2a-8b7d-4c3e-9a1f-2d6b7e8c9f01';

class FauxStripe implements TransportStripe {
  readonly posts: Array<{ url: string; corps: URLSearchParams }> = [];
  readonly lus: string[] = [];
  constructor(private readonly prix: Record<string, unknown>, private readonly reponses: ReponseStripe[]) {}
  async post(url: string, corps: string): Promise<ReponseStripe> {
    this.posts.push({ url, corps: new URLSearchParams(corps) });
    const r = this.reponses.shift();
    if (!r) throw new Error('appel non prévu');
    return r;
  }
  /** Aucun arrêt d'abonnement dans ces cas : un appel serait une régression. */
  async delete(): Promise<ReponseStripe> {
    throw new Error('arrêt d’abonnement non prévu');
  }
  async get(url: string): Promise<ReponseStripe> {
    this.lus.push(url);
    const id = decodeURIComponent(url.split('/').pop() ?? '');
    return { status: 200, json: this.prix[id] };
  }
}

const MOIS = { id: 'price_pro_mois', unit_amount: 4900, currency: 'eur', recurring: { interval: 'month', interval_count: 1 } };
const AN = { id: 'price_pro_an', unit_amount: 49000, currency: 'eur', recurring: { interval: 'year', interval_count: 1 } };
const SESSION = { status: 200, json: { id: 'cs_test_pro', url: 'https://checkout.stripe.com/c/pay/cs_test_pro' } };
const PORTAIL = { status: 200, json: { id: 'bps_1', url: 'https://billing.stripe.com/p/session/pro' } };

function deps(o: { prix?: Record<string, unknown>; reponses?: ReponseStripe[]; client?: string | null; autorise?: boolean; vivant?: boolean; formuleVivante?: 'pro' | 'solo' | null; abonnement?: { abonnementId: string; periodicite: 'mois' | 'an'; essaiFinLe: Date | null }; descentes?: boolean[]; prixVides?: boolean; offre?: Offre; remise?: string | null; filiere?: 'api' | 'application' | null; essai?: 'nouveau' | 'en_cours' } = {}) {
  const remisesDemandees: string[] = [];
  const transport = new FauxStripe(o.prix ?? { price_pro_mois: MOIS, price_pro_an: AN }, o.reponses ?? [{ status: 200, json: { id: 'cus_A' } }, SESSION]);
  const d: DepsPro = {
    stripe: { cle: 'rk_test_fausse', livemode: false, prix: { refill_5: '', refill_10: '', refill_50: '', refill_100: '' }, transport, pageCredit: 'https://x', pageAgence: 'https://console.test/agence', pageClaude: 'https://x' },
    prixProMois: o.prixVides ? '' : 'price_pro_mois',
    prixProAn: o.prixVides ? '' : 'price_pro_an',
    urlConsole: 'https://console.exemple/',
    deviseDe: async () => 'eur',
    clients: { clientDe: async () => o.client ?? null, retenirClient: async (_t, _l, c) => c },
    payeurAutorise: async () => o.autorise ?? true,
    prixSoloMois: o.prixVides ? '' : 'price_solo_mois',
    prixSoloAn: o.prixVides ? '' : 'price_solo_an',
    formuleVivante: async () => o.formuleVivante ?? (o.vivant ? 'pro' : null),
    abonnementVivant: async () => o.abonnement ?? null,
    noterDescenteSolo: async (_t, descente) => { o.descentes?.push(descente); return null; },
    offreDe: async () => o.offre ?? 'base',
    // Par défaut, aucun numéro payé pendant un essai sans carte : pas de remise (ses cas le disent).
    remiseNumero: async (t) => { remisesDemandees.push(t); return o.remise ?? null; },
    // Par défaut, l'espace a déjà pris son essai : le paiement s'ouvre (les cas de l'essai le disent).
    essai: async (_t, formule) => (o.essai === undefined
      ? { ok: false, statut: 409, erreur: 'essai déjà pris', details: { code: 'essai_deja_pris' } }
      : { ok: true, valeur: { formule, finLe: '2026-12-31T12:00:00.000Z', nouveau: o.essai === 'nouveau' } }),
    // Par défaut, la filière API (2026-10-22) : la filière application a son cas.
    filiereDe: async () => (o.filiere === undefined ? 'api' : o.filiere),
  };
  return { d, transport, remisesDemandees };
}

describe('ouvrirPro', () => {
  it('🔴 filière application : le Pro est refusé avec la phrase des contraintes, rien n’est créé chez Stripe', async () => {
    const { d, transport } = deps({ filiere: 'application' });
    const r = await ouvrirPro(d, T1, 'mois', 'u1', 'claude');
    expect(r).toMatchObject({ ok: false, statut: 409, details: { code: 'filiere_application' } });
    expect(r.ok ? '' : r.erreur).toMatch(/API WhatsApp/);
    // La coexistence (plan 2026-10-24, tâche 4) : le même numéro passe au Pro, l'application gardée.
    expect(r.ok ? '' : r.erreur).toMatch(/Pour la formule Pro, passez ce même numéro sur l’API officielle de WhatsApp : demandez-le à votre IA, puis, sur la page qu’elle vous donne, appuyez sur « Ouvrir la fenêtre de Meta »\.$/);
    // 🔴 Sans le mot de Meta (Julien, 2026-10-25) : le client ne le comprend pas.
    expect(r.ok ? '' : r.erreur).not.toMatch(/coexistence/i);
    expect(r.ok ? '' : r.erreur).not.toMatch(/pour l’instant/);
    expect([transport.posts, transport.lus]).toEqual([[], []]);
  });

  it('🟡 une Entreprise sans Pro : 409, rien n’est créé chez Stripe (le Pro ne lui ajouterait rien)', async () => {
    const { d, transport } = deps({ offre: 'entreprise' });
    expect(await ouvrirPro(d, T1, 'mois', 'u1', 'offre')).toMatchObject({ ok: false, statut: 409, details: { code: 'deja_entreprise' } });
    expect([transport.posts, transport.lus]).toEqual([[], []]);
  });

  it('🔴 un Business sans Pro : 409, rien n’est créé chez Stripe (Julien le facture déjà, un Pro le ferait payer deux fois)', async () => {
    const { d, transport } = deps({ offre: 'business' });
    expect(await ouvrirPro(d, T1, 'mois', 'u1', 'offre')).toMatchObject({ ok: false, statut: 409, details: { code: 'deja_business' } });
    expect([transport.posts, transport.lus]).toEqual([[], []]);
  });

  it('une Entreprise qui a encore un Pro vivant garde le portail, pour le résilier', async () => {
    const { d } = deps({ offre: 'entreprise', vivant: true, client: 'cus_A', reponses: [PORTAIL] });
    expect(await ouvrirPro(d, T1, 'an', 'u1', 'offre')).toEqual({ ok: true, valeur: { url: 'https://billing.stripe.com/p/session/pro', portail: true } });
  });

  it('🔴 le mensuel : le prix du mois relu, une session d’abonnement Pro, retour sur la page de l’offre', async () => {
    const { d, transport } = deps();
    expect(await ouvrirPro(d, T1, 'mois', 'u1', 'offre')).toEqual({ ok: true, valeur: { url: 'https://checkout.stripe.com/c/pay/cs_test_pro', portail: false } });
    expect(transport.lus.at(-1)).toMatch(/\/prices\/price_pro_mois$/);
    const session = transport.posts.find((p) => p.url.endsWith('/checkout/sessions'))!;
    expect(session.corps.get('line_items[0][price]')).toBe('price_pro_mois');
    expect(session.corps.get('metadata[produit]')).toBe('pro');
    expect(session.corps.get('metadata[periodicite]')).toBe('mois');
    expect(session.corps.get('success_url')).toBe('https://console.exemple/offre?pro=recu');
    expect(session.corps.get('cancel_url')).toBe('https://console.exemple/offre?pro=abandon');
  });

  it('🔴 ouvert depuis Claude (subscribe_pro) : retour sur la page publique « paiement reçu » (spec offres v2)', async () => {
    // La personne de Claude Code n'a pas de session de console : la page de l'offre lui demanderait de se connecter.
    const { d, transport } = deps();
    expect(await ouvrirPro(d, T1, 'mois', 'u1', 'claude')).toMatchObject({ ok: true, valeur: { portail: false } });
    const session = transport.posts.find((p) => p.url.endsWith('/checkout/sessions'))!;
    expect(session.corps.get('success_url')).toBe('https://console.exemple/paiement-recu?produit=pro');
    expect(session.corps.get('cancel_url')).toBe('https://console.exemple/paiement-recu?produit=pro&abonnement=abandon');
  });

  it('🔴 l’annuel : le prix de l’an relu, sa session', async () => {
    const { d, transport } = deps();
    expect(await ouvrirPro(d, T1, 'an', 'u1', 'offre')).toMatchObject({ ok: true, valeur: { portail: false } });
    expect(transport.lus.at(-1)).toMatch(/\/prices\/price_pro_an$/);
    expect(transport.posts.find((p) => p.url.endsWith('/checkout/sessions'))!.corps.get('metadata[periodicite]')).toBe('an');
  });

  it('🔴 un prix qui n’est pas celui de la grille : refusé, RIEN créé chez Stripe', async () => {
    for (const [periodicite, prix] of [
      ['mois', { ...MOIS, unit_amount: 3900 }],
      ['mois', { ...MOIS, currency: 'usd' }],
      ['mois', { ...MOIS, recurring: { interval: 'year', interval_count: 1 } }],
      ['an', { ...AN, unit_amount: 4900 }],
      ['an', { ...AN, recurring: null }],
    ] as const) {
      const { d, transport } = deps({ prix: { price_pro_mois: prix, price_pro_an: prix } });
      expect(await ouvrirPro(d, T1, periodicite, 'u1', 'offre')).toMatchObject({ ok: false, statut: 422, details: { code: 'prix_incoherent' } });
      expect(transport.posts).toEqual([]);
    }
  });

  it('🔴 un espace déjà Pro est renvoyé au portail, sans nouvelle session de paiement', async () => {
    const { d, transport } = deps({ vivant: true, client: 'cus_A', reponses: [PORTAIL] });
    expect(await ouvrirPro(d, T1, 'mois', 'u1', 'offre')).toEqual({ ok: true, valeur: { url: 'https://billing.stripe.com/p/session/pro', portail: true } });
    expect(transport.posts.map((p) => p.url)).toEqual(['https://api.stripe.com/v1/billing_portal/sessions']);
    expect(transport.posts[0]!.corps.get('return_url')).toBe('https://console.exemple/offre');
  });

  it('prix absents, Stripe non configuré, ou payeur refusé (mode test hors exploitation) : 503, rien chez Stripe', async () => {
    for (const o of [{ prixVides: true }, { autorise: false }]) {
      const { d, transport } = deps(o);
      expect(await ouvrirPro(d, T1, 'mois', 'u1', 'offre')).toEqual(PRO_INDISPONIBLE);
      expect(transport.posts).toEqual([]);
    }
    const sans = deps();
    expect(await ouvrirPro({ ...sans.d, stripe: null }, T1, 'mois', 'u1', 'offre')).toEqual(PRO_INDISPONIBLE);
  });
});

describe('ouvrirPortailPro', () => {
  it('le portail du client de l’espace, retour sur la page de l’offre ; sans client Stripe, rien à gérer (409)', async () => {
    const { d, transport } = deps({ client: 'cus_A', reponses: [PORTAIL] });
    expect(await ouvrirPortailPro(d, T1, 'u1')).toEqual({ ok: true, valeur: { url: 'https://billing.stripe.com/p/session/pro' } });
    expect(transport.posts[0]!.corps.get('return_url')).toBe('https://console.exemple/offre');
    const sans = deps({ client: null });
    expect(await ouvrirPortailPro(sans.d, T1, 'u1')).toMatchObject({ ok: false, statut: 409 });
  });

  it('🟡 Stripe pas câblé, ou un payeur non autorisé : le refus du PRO, pas celui du numéro (jaune 10 de la relecture)', async () => {
    const { d } = deps({ autorise: false });
    expect(await ouvrirPortailPro(d, T1, 'u1')).toEqual(PRO_INDISPONIBLE);
    expect(await ouvrirPortailPro({ ...d, stripe: null }, T1, 'u1')).toEqual(PRO_INDISPONIBLE);
  });
});

/**
 * PLUS AUCUN ESSAI CHEZ STRIPE (2026-12-17) : l'essai est gratuit, sans carte, chez nous (`src/offres/essai.ts`) ; payer
 * prélève tout de suite. Et le numéro fourni né pendant l'essai Pro sans carte est déduit du Pro par une remise posée dans la
 * session, qui ferme le champ du code promo (Stripe refuse les deux ensemble).
 */
describe('le paiement après l’essai sans carte', () => {
  it('🔴 une session du Pro n’ouvre plus jamais d’essai chez Stripe', async () => {
    const { d, transport } = deps();
    expect(await ouvrirPro(d, T1, 'mois', 'u1', 'offre')).toEqual({ ok: true, valeur: { url: 'https://checkout.stripe.com/c/pay/cs_test_pro', portail: false } });
    const corps = Object.fromEntries(transport.posts.find((p) => p.url.endsWith('/checkout/sessions'))!.corps);
    expect(Object.keys(corps).filter((k) => /trial|essai/.test(k))).toEqual([]);
    expect(corps['allow_promotion_codes']).toBe('true');
    expect(corps['discounts[0][coupon]']).toBeUndefined();
  });

  it('🔴 un espace qui a droit à l’essai ne paie pas, QUELLE QUE SOIT la console : l’essai s’ouvre, rien chez Stripe, l’adresse du retour', async () => {
    // Une console d'avant le déploiement, restée ouverte, promet « Essayer Pro 14 jours » et appelle le paiement.
    for (const [formule, retour, url] of [
      ['pro', 'offre', 'https://console.exemple/offre?pro=recu'], ['solo', 'offre', 'https://console.exemple/offre?solo=recu'],
      ['pro', 'claude', 'https://console.exemple/paiement-recu?produit=pro'],
    ] as const) {
      const { d, transport } = deps({ essai: 'nouveau' });
      expect(await ouvrirPro(d, T1, 'mois', 'u1', retour, formule), `${formule} ${retour}`).toEqual({
        ok: true, valeur: { url, portail: false, essai: { finLe: '2026-12-31T12:00:00.000Z' } },
      });
      expect(transport.posts).toEqual([]);
    }
    // L'essai court déjà : le client veut payer, la session s'ouvre, sans essai chez Stripe.
    const enCours = deps({ essai: 'en_cours' });
    expect(await ouvrirPro(enCours.d, T1, 'mois', 'u1', 'offre')).toEqual({ ok: true, valeur: { url: 'https://checkout.stripe.com/c/pay/cs_test_pro', portail: false } });
    expect(enCours.transport.posts.some((p) => p.url.endsWith('/checkout/sessions'))).toBe(true);
  });

  it('🔴 en essai Solo EN ATTENTE du numéro (2026-12-18), « Payer le Pro » paie : l’essai n’est pas même demandé, il ne bascule pas', async () => {
    let demandes = 0;
    const { d, transport } = deps({ offre: 'solo', essai: 'nouveau' });
    const origine = d.essai;
    d.essai = async (t, f) => { demandes += 1; return origine(t, f); };
    expect(await ouvrirPro(d, T1, 'mois', 'u1', 'offre', 'pro')).toMatchObject({ ok: true, valeur: { portail: false } });
    expect(demandes).toBe(0);
    expect(transport.posts.some((p) => p.url.endsWith('/checkout/sessions'))).toBe(true);
  });

  it('🔴 jamais d’essai pour une filière application, une Entreprise, un Business ou une formule déjà vivante : le refus d’avant, l’essai pas même demandé', async () => {
    for (const o of [{ filiere: 'application' as const }, { offre: 'entreprise' as const }, { offre: 'business' as const }, { formuleVivante: 'solo' as const, offre: 'entreprise' as const }]) {
      let demandes = 0;
      const { d } = deps({ ...o, essai: 'nouveau' });
      const origine = d.essai;
      d.essai = async (t, f) => { demandes += 1; return origine(t, f); };
      expect((await ouvrirPro(d, T1, 'mois', 'u1', 'offre')).ok, JSON.stringify(o)).toBe(false);
      expect(demandes, JSON.stringify(o)).toBe(0);
    }
  });

  it('🔴 le numéro né pendant l’essai Pro sans carte : la remise dans la session, et plus de champ du code promo', async () => {
    const { d, transport, remisesDemandees } = deps({ remise: 'coupon_numero' });
    await ouvrirPro(d, T1, 'mois', 'u1', 'offre');
    const corps = Object.fromEntries(transport.posts.find((p) => p.url.endsWith('/checkout/sessions'))!.corps);
    expect(corps['discounts[0][coupon]']).toBe('coupon_numero');
    expect(corps['allow_promotion_codes']).toBeUndefined();
    expect(remisesDemandees).toEqual([T1]);
  });
});

/**
 * LE SOLO (spec du 2026-12-16) : le même abonnement d'offre, à un autre prix, sans essai. Un espace qui a déjà une
 * formule vivante n'ouvre jamais un second paiement : la même formule va au portail, l'autre est refusée tant que la
 * montée et la descente (lot 1b) ne sont pas ouvertes.
 */
describe('le Solo', () => {
  const SOLO_MOIS = { id: 'price_solo_mois', unit_amount: 1500, currency: 'eur', recurring: { interval: 'month', interval_count: 1 } };
  const SOLO_AN = { id: 'price_solo_an', unit_amount: 15000, currency: 'eur', recurring: { interval: 'year', interval_count: 1 } };
  const prix = { price_pro_mois: MOIS, price_pro_an: AN, price_solo_mois: SOLO_MOIS, price_solo_an: SOLO_AN };

  it('🔴 le mensuel : le prix du Solo relu et recoupé, la marque `formule: solo` sur la session ET l’abonnement, sans essai ni remise', async () => {
    // L'essai du Solo est chez nous, sans carte (2026-12-17) ; la remise du numéro n'est jamais pour lui, même posée.
    const { d, transport, remisesDemandees } = deps({ prix, remise: 'coupon_numero' });
    expect(await ouvrirPro(d, T1, 'mois', 'u1', 'offre', 'solo')).toEqual({
      ok: true, valeur: { url: 'https://checkout.stripe.com/c/pay/cs_test_pro', portail: false },
    });
    expect(remisesDemandees).toEqual([]);
    expect(transport.lus.at(-1)).toMatch(/\/prices\/price_solo_mois$/);
    const corps = Object.fromEntries(transport.posts.find((p) => p.url.endsWith('/checkout/sessions'))!.corps);
    expect(corps).toMatchObject({
      'line_items[0][price]': 'price_solo_mois', 'metadata[produit]': 'pro', 'metadata[formule]': 'solo',
      'subscription_data[metadata][formule]': 'solo', 'metadata[periodicite]': 'mois',
      success_url: 'https://console.exemple/offre?solo=recu', cancel_url: 'https://console.exemple/offre?solo=abandon',
    });
    expect(corps['subscription_data[trial_period_days]']).toBeUndefined();
    expect(corps['metadata[essai]']).toBeUndefined();
    expect(corps['discounts[0][coupon]']).toBeUndefined();
  });

  it('🔴 le Pro reste sans marque de formule (un abonnement d’avant le Solo se lit pareil)', async () => {
    const { d, transport } = deps({ prix });
    await ouvrirPro(d, T1, 'an', 'u1', 'claude');
    const corps = transport.posts.find((p) => p.url.endsWith('/checkout/sessions'))!.corps;
    expect(corps.get('line_items[0][price]')).toBe('price_pro_an');
    expect(corps.get('metadata[formule]')).toBeNull();
  });

  it('🔴 un prix Solo qui n’est pas celui de la grille (le prix du Pro posé par erreur) : refusé, rien créé', async () => {
    const { d, transport } = deps({ prix: { ...prix, price_solo_mois: { ...MOIS, id: 'price_solo_mois' } } });
    const r = await ouvrirPro(d, T1, 'mois', 'u1', 'offre', 'solo');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erreur).toMatch(/formule Solo est momentanément indisponible/);
    expect(transport.posts).toEqual([]);
  });

  it('🔴 un Solo vivant qui redemande le Solo va au portail ; une formule vivante hors Solo et Pro n’ouvre jamais un second paiement', async () => {
    const portail = deps({ prix, formuleVivante: 'solo', offre: 'solo', client: 'cus_A', reponses: [PORTAIL] });
    expect(await ouvrirPro(portail.d, T1, 'mois', 'u1', 'offre', 'solo')).toMatchObject({ ok: true, valeur: { portail: true } });
    // Une Entreprise qui garde un Solo : ni montée ni Checkout.
    const ent = deps({ prix, formuleVivante: 'solo', offre: 'entreprise' });
    expect(await ouvrirPro(ent.d, T1, 'mois', 'u1', 'offre', 'pro')).toMatchObject({ ok: false, statut: 409, details: { code: 'changement_de_formule' } });
    expect(ent.transport.posts).toEqual([]);
  });

  it('🔴 les prix du Solo absents : 503 du Solo, même si le Pro est en vente', async () => {
    const { d, transport } = deps({ prix });
    d.prixSoloMois = '';
    expect(await ouvrirPro(d, T1, 'mois', 'u1', 'offre', 'solo')).toMatchObject({ ok: false, statut: 503, details: { code: 'solo_indisponible' } });
    expect(transport.posts).toEqual([]);
  });

  it('la filière application : le Solo aussi est refusé, avec son nom', async () => {
    const { d } = deps({ prix, filiere: 'application' });
    const r = await ouvrirPro(d, T1, 'mois', 'u1', 'offre', 'solo');
    expect(r).toMatchObject({ ok: false, statut: 409 });
    if (!r.ok) expect(r.erreur).toMatch(/La formule Solo passe par l’API WhatsApp officielle/);
  });
});

/**
 * MONTER ET DESCENDRE (lot 1b du Solo, décision de Julien du 2026-12-16). Monter change le prix de la ligne du Solo, facturé
 * au prorata et appliqué seulement si la facture est payée ; descendre résilie le Pro à l'échéance et marque la descente.
 */
describe('la montée et la descente', () => {
  const SOLO_MOIS = { id: 'price_solo_mois', unit_amount: 1500, currency: 'eur', recurring: { interval: 'month', interval_count: 1 } };
  const prix = { price_pro_mois: MOIS, price_pro_an: AN, price_solo_mois: SOLO_MOIS };
  const ABONNEMENT = { abonnementId: 'sub_A', periodicite: 'mois' as const, essaiFinLe: null };
  // L'abonnement se LIT par un GET : le faux Stripe le rend par son identifiant, comme un prix.
  const lu = (prixLigne: string) => ({ ...prix, sub_A: { id: 'sub_A', status: 'active', currency: 'eur', items: { data: [{ id: 'si_1', quantity: 1, price: { id: prixLigne, unit_amount: 1500 } }] } } });
  const change = (attente: boolean) => ({ status: 200, json: {
    id: 'sub_A', status: 'active', currency: 'eur', items: { data: [{ id: 'si_1', quantity: 1, price: { id: 'price_pro_mois', unit_amount: 4900 } }] },
    pending_update: attente ? {} : null, latest_invoice: { id: 'in_1', hosted_invoice_url: 'https://invoice.stripe.com/i/1' },
  } });

  it('🔴 un Solo monte au Pro : le prix de SA ligne passe au Pro, au prorata, appliqué si payé, la formule réécrite', async () => {
    const { d, transport } = deps({ prix: lu('price_solo_mois'), formuleVivante: 'solo', offre: 'solo', abonnement: ABONNEMENT, reponses: [change(false)] });
    expect(await ouvrirPro(d, T1, 'an', 'u1', 'offre', 'pro')).toEqual({
      ok: true, valeur: { url: 'https://console.exemple/offre?pro=recu', portail: false, montee: { enAttente: false } },
    });
    // Le prix du Pro relu à la périodicité de l'ABONNEMENT (mensuel), jamais celle demandée.
    expect(transport.lus).toContain('https://api.stripe.com/v1/prices/price_pro_mois');
    const p = Object.fromEntries(transport.posts.at(-1)!.corps);
    expect(transport.posts.at(-1)!.url).toBe('https://api.stripe.com/v1/subscriptions/sub_A');
    expect(p).toMatchObject({
      'items[0][id]': 'si_1', 'items[0][price]': 'price_pro_mois', 'items[0][quantity]': '1', proration_behavior: 'always_invoice',
      payment_behavior: 'pending_if_incomplete', 'metadata[formule]': 'pro',
    });
    expect(transport.posts.some((x) => x.url.endsWith('/checkout/sessions'))).toBe(false);
  });

  it('🔴 la facture de la montée attend son paiement : rien n’est appliqué, son adresse est rendue, à la page Offre comme au clic', async () => {
    const { d } = deps({ prix: lu('price_solo_mois'), formuleVivante: 'solo', offre: 'solo', abonnement: ABONNEMENT, reponses: [change(true), change(true)] });
    expect(await ouvrirPro(d, T1, 'mois', 'u1', 'offre', 'pro')).toMatchObject({
      ok: true, valeur: { url: 'https://invoice.stripe.com/i/1', montee: { enAttente: true } },
    });
    expect(await ouvrirPro(d, T1, 'mois', 'u1', 'oui', 'pro')).toMatchObject({
      ok: false, statut: 402, details: { code: 'montee_en_attente', url: 'https://invoice.stripe.com/i/1' },
    });
  });

  it('🔴 demandé par une IA, un changement de formule se juge et s’arrête là : aucune écriture chez Stripe, aucune descente notée', async () => {
    const descentes: boolean[] = [];
    const monte = deps({ prix: lu('price_solo_mois'), formuleVivante: 'solo', offre: 'solo', abonnement: ABONNEMENT, reponses: [] });
    const descend = deps({ prix: lu('price_pro_mois'), formuleVivante: 'pro', offre: 'pro', abonnement: ABONNEMENT, descentes, reponses: [] });
    for (const [{ d, transport }, vers] of [[monte, 'pro'], [descend, 'solo']] as const) {
      expect(await ouvrirPro(d, T1, 'mois', 'u1', 'claude', vers), vers).toMatchObject({ ok: false, statut: 409, details: { code: CHANGEMENT_AU_CLIC } });
      expect(transport.posts).toEqual([]);
    }
    expect(descentes).toEqual([]);
  });

  it('🔴 un Solo résilié qui passe en Pro continue : la résiliation est retirée dans le MÊME appel que le prélèvement', async () => {
    const resilie = { ...lu('price_solo_mois'), sub_A: { ...lu('price_solo_mois').sub_A, cancel_at_period_end: true, cancel_at: 1798800000 } };
    const { d, transport } = deps({ prix: resilie, formuleVivante: 'solo', offre: 'solo', abonnement: ABONNEMENT, reponses: [change(false)] });
    expect(await ouvrirPro(d, T1, 'mois', 'u1', 'offre', 'pro')).toMatchObject({ ok: true, valeur: { montee: { enAttente: false } } });
    expect(transport.posts).toHaveLength(1);
    expect(Object.fromEntries(transport.posts[0]!.corps)).toMatchObject({ 'items[0][price]': 'price_pro_mois', cancel_at_period_end: 'false' });
    // Sans résiliation, rien n'en est dit à Stripe.
    const court = deps({ prix: lu('price_solo_mois'), formuleVivante: 'solo', offre: 'solo', abonnement: ABONNEMENT, reponses: [change(false)] });
    await ouvrirPro(court.d, T1, 'mois', 'u1', 'offre', 'pro');
    expect(court.transport.posts[0]!.corps.get('cancel_at_period_end')).toBeNull();
  });

  it('🔴 une fin posée hors de la console (la page de Stripe, notre tableau de bord) : refusé, rien n’est prélevé, et le refus dit où la retirer', async () => {
    const datee = { ...lu('price_solo_mois'), sub_A: { ...lu('price_solo_mois').sub_A, cancel_at_period_end: false, cancel_at: 1798800000 } };
    const { d, transport } = deps({ prix: datee, formuleVivante: 'solo', offre: 'solo', abonnement: ABONNEMENT, reponses: [] });
    expect(await ouvrirPro(d, T1, 'mois', 'u1', 'offre', 'pro')).toMatchObject({ ok: false, statut: 409, erreur: expect.stringContaining('« Changer de carte bancaire »'), details: { code: 'fin_datee' } });
    expect(transport.posts).toEqual([]);
  });

  it('🔴 Claude annonce le prix de la période qu’il demande : une autre que celle de l’abonnement est refusée, rien n’est prélevé', async () => {
    const annuel = { ...ABONNEMENT, periodicite: 'an' as const };
    const monte = deps({ prix: lu('price_solo_an'), formuleVivante: 'solo', offre: 'solo', abonnement: annuel, reponses: [] });
    const r = await ouvrirPro(monte.d, T1, 'mois', 'u1', 'claude', 'pro');
    expect(r).toMatchObject({ ok: false, statut: 409, details: { code: 'periodicite_de_l_abonnement' } });
    expect(!r.ok && r.erreur).toMatch(/à 490\s€ HT par an/);
    expect(!r.ok && r.erreur).toContain('periodicite = an');
    expect(monte.transport.posts).toEqual([]);
    const descend = deps({ formuleVivante: 'pro', offre: 'pro', abonnement: ABONNEMENT, reponses: [] });
    const s = await ouvrirPro(descend.d, T1, 'an', 'u1', 'claude', 'solo');
    expect(s).toMatchObject({ ok: false, statut: 409, details: { code: 'periodicite_de_l_abonnement' } });
    expect(!s.ok && s.erreur).toMatch(/à 15\s€ HT par mois/);
    expect(descend.transport.posts).toEqual([]);
  });

  it('🔴 la montée attend son paiement et Stripe ne rend pas l’adresse de la facture : un refus clair, jamais « paiement reçu »', async () => {
    const sans = change(true);
    sans.json.latest_invoice = { id: 'in_1', hosted_invoice_url: null as unknown as string };
    const { d } = deps({ prix: lu('price_solo_mois'), formuleVivante: 'solo', offre: 'solo', abonnement: ABONNEMENT, reponses: [sans, sans] });
    for (const retour of ['offre', 'oui'] as const) {
      expect(await ouvrirPro(d, T1, 'mois', 'u1', retour, 'pro'), retour).toMatchObject({ ok: false, statut: 409, details: { code: 'montee_en_attente' } });
    }
  });

  it('🔴 la même montée encore en vol chez Stripe (deux clics très rapprochés) : « déjà en cours », jamais une seconde écriture', async () => {
    const enVol = { status: 409, json: { error: { type: 'idempotency_error', code: 'idempotency_key_in_use', message: 'There is currently another in-progress request using this idempotent key' } } };
    for (const retour of ['offre', 'oui'] as const) {
      const { d, transport } = deps({ prix: lu('price_solo_mois'), formuleVivante: 'solo', offre: 'solo', abonnement: ABONNEMENT, reponses: [enVol] });
      expect(await ouvrirPro(d, T1, 'mois', 'u1', retour, 'pro'), retour).toMatchObject({ ok: false, statut: 409, details: { code: 'montee_en_cours' } });
      expect(transport.posts).toHaveLength(1);
    }
  });

  it('🔴 un abonnement sans ligne au prix du Solo : refusé, rien changé chez Stripe', async () => {
    const { d, transport } = deps({ prix: lu('price_autre'), formuleVivante: 'solo', offre: 'solo', abonnement: ABONNEMENT, reponses: [] });
    expect(await ouvrirPro(d, T1, 'mois', 'u1', 'offre', 'pro')).toMatchObject({ ok: false, statut: 409, details: { code: 'montee_impossible' } });
    expect(transport.posts).toEqual([]);
  });

  it('🔴 un Pro descend au Solo : sa résiliation à l’échéance chez Stripe, puis la descente notée, sans paiement', async () => {
    const descentes: boolean[] = [];
    const resilie = { status: 200, json: { id: 'sub_A', cancel_at_period_end: true, items: { data: [{ current_period_end: 1_800_000_000 }] } } };
    const { d, transport } = deps({ prix, formuleVivante: 'pro', offre: 'pro', abonnement: ABONNEMENT, descentes, reponses: [resilie] });
    const r = await ouvrirPro(d, T1, 'mois', 'u1', 'offre', 'solo');
    expect(r).toMatchObject({ ok: true, valeur: { url: 'https://console.exemple/offre?descente=programmee', portail: false } });
    expect(transport.posts.map((x) => [x.url, x.corps.get('cancel_at_period_end')])).toEqual([['https://api.stripe.com/v1/subscriptions/sub_A', 'true']]);
    // Posée avant la résiliation, reposée après (un webhook en vol l'aurait effacée).
    expect(descentes).toEqual([true, true]);
  });

  it('🔴 Stripe refuse la résiliation : la descente posée d’avance est retirée', async () => {
    const descentes: boolean[] = [];
    const refuse = { status: 400, json: { error: { type: 'invalid_request_error', message: 'non' } } };
    const { d } = deps({ prix, formuleVivante: 'pro', offre: 'pro', abonnement: ABONNEMENT, descentes, reponses: [refuse] });
    expect((await ouvrirPro(d, T1, 'mois', 'u1', 'offre', 'solo')).ok).toBe(false);
    expect(descentes).toEqual([true, false]);
  });

  it('🔴 pendant l’essai du Pro : pas de descente, rien chez Stripe', async () => {
    const descentes: boolean[] = [];
    const { d, transport } = deps({
      prix, formuleVivante: 'pro', offre: 'pro', descentes, abonnement: { ...ABONNEMENT, essaiFinLe: new Date(Date.now() + 86_400_000) },
    });
    expect(await ouvrirPro(d, T1, 'mois', 'u1', 'offre', 'solo')).toMatchObject({ ok: false, statut: 409, details: { code: 'descente_pendant_essai' } });
    expect(transport.posts).toEqual([]);
    expect(descentes).toEqual([]);
  });
});
