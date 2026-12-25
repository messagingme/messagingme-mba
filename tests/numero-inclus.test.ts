import { describe, it, expect } from 'vitest';
import { inclutLeNumero, surFinDeLOffreManuelle, surFinDuPro, surNumeroPayePendantLEssai, surPassageEnPro, type DepsNumeroInclus, type FinDuPro } from '../src/offres/numero-inclus';
import type { ReponseStripe, TransportStripe } from '../src/stripe/client';
import type { AbonnementNumero, IssueEnregistrement } from '../src/stripe/abonnements.pg';

/**
 * LE NUMÉRO INCLUS DANS LE PRO (lot 6, livraison B2b, tâche 12). Au passage en Pro, l'abonnement du numéro seul s'arrête
 * avec un avoir au prorata ; à la fin du Pro, il est recréé sur la carte du Pro (résiliation), ou le numéro suit le chemin
 * du lot 4 (impayé, numéro rendu, échec de la création : décisions de Julien du 2026-10-07 et du 2026-10-08). Contre un
 * transport Stripe simulé : aucun appel ne part chez Stripe.
 */
const T = '5f0c1e2a-8b7d-4c3e-9a1f-2d6b7e8c9f01';

class FauxStripe implements TransportStripe {
  readonly appels: Array<{ methode: 'GET' | 'POST' | 'DELETE'; url: string; corps: URLSearchParams; cle: string }> = [];
  constructor(private readonly reponses: ReponseStripe[]) {}
  private repondre(methode: 'GET' | 'POST' | 'DELETE', url: string, corps: string, entetes: Record<string, string>): ReponseStripe {
    this.appels.push({ methode, url, corps: new URLSearchParams(corps), cle: entetes['idempotency-key'] ?? '' });
    const r = this.reponses.shift();
    if (!r) throw new Error('appel non prévu');
    return r;
  }
  async post(url: string, corps: string, entetes: Record<string, string>) { return this.repondre('POST', url, corps, entetes); }
  async delete(url: string, corps: string, entetes: Record<string, string>) { return this.repondre('DELETE', url, corps, entetes); }
  // La pose de la remise de l'essai relit l'abonnement d'abord (lot 2 du 2026-11-17).
  async get(url: string, entetes: Record<string, string>) { return this.repondre('GET', url, '', entetes); }
}

const numeroSeul = (o: Partial<AbonnementNumero> = {}): AbonnementNumero => ({
  abonnementId: 'sub_NUM', tenantId: T, livemode: true, statut: 'actif', periodeFin: null, premierEchecLe: null,
  finPrevueLe: null, finiLe: null, libereLe: null, ...o,
});

function monter(o: {
  reponses?: ReponseStripe[]; numero?: AbonnementNumero | null; attribue?: boolean; stripe?: boolean; livemode?: boolean;
  apporte?: boolean; proVivant?: boolean; offreManuelle?: boolean; issueEnregistrement?: IssueEnregistrement;
  /** Lot 2 du 2026-11-17 : la remise configurée (vide = non), le Pro en essai, et le numéro payé pendant l'essai. */
  coupon?: string; devise?: 'try'; proEnEssai?: { abonnementId: string; livemode: boolean } | null; payePendantLEssai?: boolean;
} = {}) {
  const transport = new FauxStripe(o.reponses ?? []);
  const journal: string[] = [];
  const alertes: string[] = [];
  const d: DepsNumeroInclus = {
    stripe: o.stripe === false ? null : { cle: 'rk_live_fausse', livemode: o.livemode ?? true, transport },
    prixNumero: 'price_numero',
    couponNumeroEssai: o.coupon ?? '',
    numero: {
      deLEspace: async () => (o.numero === undefined ? null : o.numero),
      numeroAttribue: async () => o.attribue ?? true,
      numeroApporte: async () => o.apporte ?? false,
      enregistrer: async (a) => {
        journal.push(`enregistre:${a.abonnementId}:${a.periodeFin?.toISOString() ?? '-'}`);
        return o.issueEnregistrement ?? { etat: 'enregistre', numero: '33100000000' };
      },
      oublierAvisDeSuspension: async (t) => { journal.push(`avis-oublies:${t}`); },
      porterLaFinParLePro: async (a) => { journal.push(`porte:${a.abonnementPro}:${a.finiLe.toISOString()}`); return true; },
      porterLaFinParLOps: async (a) => { journal.push(`porte-ops:${a.livemode}:${a.finiLe.toISOString()}`); return true; },
      payePendantLEssai: async () => o.payePendantLEssai ?? false,
    },
    reprendreCampagnes: async (t) => { journal.push(`campagnes:${t}`); },
    proVivant: async () => o.proVivant ?? false,
    proEnEssai: async () => o.proEnEssai ?? null,
    deviseDe: async () => o.devise ?? 'eur',
    offreManuelleCouvre: async () => o.offreManuelle ?? false,
    alerter: async (texte) => { alertes.push(texte); },
  };
  return { d, transport, journal, alertes };
}

describe('au passage en Pro', () => {
  it('🔴 pendant l’essai de 14 jours (spec offres v2) : les avis et les pauses sont levés, mais l’abonnement du numéro payé à part n’est PAS arrêté', async () => {
    const m = monter({ numero: numeroSeul() });
    await surPassageEnPro(m.d, T, { arreterLeNumeroSeul: false });
    expect(m.transport.appels).toEqual([]);
    expect(m.journal).toEqual([`avis-oublies:${T}`, `campagnes:${T}`]);
    expect(m.alertes).toEqual([]);
  });

  it('🔴 un numéro seul vivant est arrêté chez Stripe avec un avoir ; les avis de suspension et les pauses sont levés (J5, J6)', async () => {
    const m = monter({ numero: numeroSeul(), reponses: [{ status: 200, json: { id: 'sub_NUM', status: 'canceled' } }] });
    await surPassageEnPro(m.d, T, { arreterLeNumeroSeul: true });
    expect(m.transport.appels).toMatchObject([{ methode: 'DELETE', url: 'https://api.stripe.com/v1/subscriptions/sub_NUM', cle: 'avoir-sub_NUM' }]);
    expect(Object.fromEntries(m.transport.appels[0]!.corps)).toEqual({ prorate: 'true', invoice_now: 'true' });
    expect(m.journal).toEqual([`avis-oublies:${T}`, `campagnes:${T}`]);
    expect(m.alertes).toEqual([]);
  });

  it('un numéro seul déjà fini, ou aucun : rien n’est demandé à Stripe, mais avis et pauses sont quand même levés', async () => {
    for (const numero of [null, numeroSeul({ statut: 'resilie', finiLe: new Date() })]) {
      const m = monter({ numero });
      await surPassageEnPro(m.d, T, { arreterLeNumeroSeul: true });
      expect(m.transport.appels).toEqual([]);
      expect(m.journal).toEqual([`avis-oublies:${T}`, `campagnes:${T}`]);
    }
  });

  it('🔴 Stripe refuse l’arrêt (clé sans le droit d’écrire, par exemple) : Julien est prévenu, rien ne lève', async () => {
    const m = monter({ numero: numeroSeul(), reponses: [{ status: 403, json: { error: { type: 'invalid_request_error', message: 'restricted' } } }] });
    await expect(surPassageEnPro(m.d, T, { arreterLeNumeroSeul: true })).resolves.toBeUndefined();
    expect(m.alertes).toHaveLength(1);
    expect(m.alertes[0]).toMatch(/sub_NUM/);
    expect(m.alertes[0]).toMatch(/avoir/);
  });

  it('🔴 J2 : un arrêt déjà en cours sous la même clé (409 idempotency_key_in_use) n’est pas un refus : aucune alerte', async () => {
    // La session et la facture du Pro arrivent ensemble : deux passages en Pro envoient le même DELETE à quelques
    // millisecondes, Stripe répond 409 au second alors que l'arrêt se fait.
    const m = monter({ numero: numeroSeul(), reponses: [{ status: 409, json: { error: { type: 'idempotency_error', code: 'idempotency_key_in_use', message: 'in use' } } }] });
    await expect(surPassageEnPro(m.d, T, { arreterLeNumeroSeul: true })).resolves.toBeUndefined();
    expect(m.alertes).toEqual([]);
  });

  it('🔴 J7 : un numéro seul en retard de paiement s’arrête SANS avoir : aucun crédit sur une période jamais payée', async () => {
    const m = monter({ numero: numeroSeul({ statut: 'en_retard', premierEchecLe: new Date() }), reponses: [{ status: 200, json: { id: 'sub_NUM', status: 'canceled' } }] });
    await surPassageEnPro(m.d, T, { arreterLeNumeroSeul: true });
    expect(m.transport.appels).toHaveLength(1);
    expect(Object.fromEntries(m.transport.appels[0]!.corps)).toEqual({});
    expect(m.transport.appels[0]!.cle).toBe('arret-sub_NUM');
  });

  it('sans Stripe, ou un numéro seul d’un autre mode que la clé : aucun appel, Julien prévenu', async () => {
    for (const o of [{ stripe: false }, { livemode: false }]) {
      const m = monter({ numero: numeroSeul(), ...o });
      await surPassageEnPro(m.d, T, { arreterLeNumeroSeul: true });
      expect(m.transport.appels).toEqual([]);
      expect(m.alertes).toHaveLength(1);
    }
  });
});

const FIN = new Date('2026-11-08T10:00:00Z');
const fin = (o: Partial<FinDuPro> = {}): FinDuPro => ({
  tenantId: T, abonnementPro: 'sub_PRO', livemode: true, raison: 'resiliation', finiLe: FIN, rendreNumero: false,
  // Le Pro finit à sa fin PRÉVUE, donc annoncée (console, Claude, e-mail) : le cas où le numéro seul se recrée.
  finPrevueLe: FIN, customerId: 'cus_A', carte: 'pm_PRO', devise: 'eur', ...o,
});
const CREE: ReponseStripe = { status: 200, json: { id: 'sub_NEUF', status: 'active', items: { data: [{ current_period_end: 1_800_000_000 }] } } };

describe('à la fin du Pro', () => {
  it('🔴 résilié, numéro gardé : le numéro seul est recréé sur la carte du Pro et enregistré tout de suite', async () => {
    const m = monter({ reponses: [CREE] });
    expect(await surFinDuPro(m.d, fin())).toBe('recree');
    expect(m.transport.appels).toHaveLength(1);
    const corps = Object.fromEntries(m.transport.appels[0]!.corps);
    expect(corps).toMatchObject({ customer: 'cus_A', currency: 'eur', 'items[0][price]': 'price_numero', default_payment_method: 'pm_PRO', 'metadata[tenant_id]': T });
    // Un rejeu de la fin (Stripe rejoue) retrouve le même abonnement, jamais un second.
    expect(m.transport.appels[0]!.cle).toBe('numero-apres-pro-sub_PRO');
    expect(m.journal).toEqual([`enregistre:sub_NEUF:${new Date(1_800_000_000 * 1000).toISOString()}`]);
  });

  it('🔴 un Pro en reals : le numéro seul garde sa devise ; une devise inconnue ne recrée rien', async () => {
    const m = monter({ reponses: [CREE] });
    expect(await surFinDuPro(m.d, fin({ devise: 'brl' }))).toBe('recree');
    expect(m.transport.appels[0]!.corps.get('currency')).toBe('brl');
    expect(m.alertes.join(' ')).toMatch(/23\sR\$ HT par mois/);
    const inconnue = monter();
    expect(await surFinDuPro(inconnue.d, fin({ devise: null }))).toBe('porte');
    expect(inconnue.transport.appels).toEqual([]);
    expect(inconnue.alertes).toHaveLength(1);
  });

  it('🔴 impayé : rien chez Stripe, l’espace reçoit une ligne finie à la fin du Pro, et le lot 4 suspend puis libère', async () => {
    const m = monter();
    expect(await surFinDuPro(m.d, fin({ raison: 'impaye' }))).toBe('porte');
    expect(m.transport.appels).toEqual([]);
    expect(m.journal).toEqual([`porte:sub_PRO:${FIN.toISOString()}`]);
  });

  it('🔴 numéro rendu : rien chez Stripe, le même chemin (gardé 7 jours, puis libéré)', async () => {
    const m = monter();
    expect(await surFinDuPro(m.d, fin({ rendreNumero: true }))).toBe('porte');
    expect(m.transport.appels).toEqual([]);
    expect(m.journal).toEqual([`porte:sub_PRO:${FIN.toISOString()}`]);
  });

  it('🔴 la création échoue (carte refusée) : comme un impayé, et Julien est prévenu', async () => {
    const m = monter({ reponses: [{ status: 402, json: { error: { type: 'card_error', code: 'card_declined', message: 'declined' } } }] });
    expect(await surFinDuPro(m.d, fin())).toBe('porte');
    expect(m.journal).toEqual([`porte:sub_PRO:${FIN.toISOString()}`]);
    expect(m.alertes.join(' ')).toMatch(/card_declined|refus/);
  });

  it('sans carte sur le Pro, ou sans Stripe : comme un impayé, Julien prévenu, aucun appel', async () => {
    for (const o of [{ f: fin({ carte: null }) }, { f: fin(), stripe: false }]) {
      const m = monter({ stripe: o.stripe });
      expect(await surFinDuPro(m.d, o.f)).toBe('porte');
      expect(m.transport.appels).toEqual([]);
      expect(m.alertes).toHaveLength(1);
    }
  });

  it('🔴 R1 : un Pro arrêté TOUT DE SUITE (sans fin prévue, ou bien avant elle) ne recrée rien : rien n’a été annoncé', async () => {
    // Julien qui résilie à la main avant une suppression d'espace (RC8), ou à la demande d'un client : prélever le numéro
    // seul sur la carte d'un client qui part, sans annonce, serait de l'argent pris à tort.
    for (const finPrevueLe of [null, new Date(FIN.getTime() + 10 * 24 * 3_600_000)]) {
      const m = monter({ reponses: [CREE] });
      expect(await surFinDuPro(m.d, fin({ finPrevueLe }))).toBe('porte');
      expect(m.transport.appels).toEqual([]);
      expect(m.journal).toEqual([`porte:sub_PRO:${FIN.toISOString()}`]);
      expect(m.alertes.join(' ')).toMatch(/immédiate/);
    }
  });

  it('une fin à quelques heures de la fin prévue reste la fin prévue : le numéro seul se recrée', async () => {
    const m = monter({ reponses: [CREE] });
    expect(await surFinDuPro(m.d, fin({ finPrevueLe: new Date(FIN.getTime() + 3 * 3_600_000) }))).toBe('recree');
  });

  it('🔴 J2 : une création déjà en cours sous la même clé (409) : ni ligne portée, ni alerte, l’autre appel finit le travail', async () => {
    const m = monter({ reponses: [{ status: 409, json: { error: { type: 'idempotency_error', code: 'idempotency_key_in_use', message: 'in use' } } }] });
    expect(await surFinDuPro(m.d, fin())).toBe('en_cours');
    expect(m.journal).toEqual([]);
    expect(m.alertes).toEqual([]);
  });

  it('🔴 J5 : un AUTRE Pro vivant à la fin de celui-ci (un rejeu tardif) : rien chez Stripe, rien de porté', async () => {
    const m = monter({ proVivant: true, reponses: [CREE] });
    expect(await surFinDuPro(m.d, fin())).toBe('pro_vivant');
    expect(m.transport.appels).toEqual([]);
    expect(m.journal).toEqual([]);
    expect(m.alertes).toEqual([]);
  });

  it('🔴 J5 : un numéro seul recréé que l’enregistrement ne prend pas (déjà résilié, doublon) : Julien vérifie, pas « reprend »', async () => {
    for (const issueEnregistrement of [{ etat: 'resilie' } as const, { etat: 'doublon' } as const]) {
      const m = monter({ reponses: [CREE], issueEnregistrement });
      expect(await surFinDuPro(m.d, fin())).toBe('a_verifier');
      expect(m.alertes).toHaveLength(1);
      expect(m.alertes[0]).toMatch(/sub_NEUF/);
      expect(m.alertes[0]).toMatch(new RegExp(issueEnregistrement.etat));
      expect(m.alertes[0]).not.toMatch(/reprend/);
    }
  });

  it('🔴 J8 : le client envoie par SON numéro : le numéro fourni n’est pas recréé, il suit le lot 4 (libéré 7 jours après)', async () => {
    const m = monter({ apporte: true, reponses: [CREE] });
    expect(await surFinDuPro(m.d, fin())).toBe('porte');
    expect(m.transport.appels).toEqual([]);
    expect(m.journal).toEqual([`porte:sub_PRO:${FIN.toISOString()}`]);
    expect(m.alertes).toEqual([]);
  });

  it('🔴 un numéro seul vivant (l’essai ne l’a pas arrêté) que le client a choisi de RENDRE : il est arrêté chez Stripe à la fin du Pro, avec un avoir', async () => {
    // Le rouge 2 de la relecture de la livraison 6 : sans cela, le choix « Rendre mon numéro » pris pendant un essai était
    // ignoré et le numéro seul, jamais arrêté, restait prélevé à 3,50 € HT par mois.
    const m = monter({ numero: numeroSeul(), reponses: [{ status: 200, json: { id: 'sub_NUM', status: 'canceled' } }] });
    expect(await surFinDuPro(m.d, fin({ rendreNumero: true }))).toBe('rendu');
    expect(m.transport.appels).toMatchObject([{ methode: 'DELETE', url: 'https://api.stripe.com/v1/subscriptions/sub_NUM', cle: 'avoir-sub_NUM' }]);
  });

  it('aucun numéro fourni attribué : rien à faire ; un numéro seul déjà vivant : il continue', async () => {
    const sans = monter({ attribue: false });
    expect(await surFinDuPro(sans.d, fin())).toBe('sans_numero');
    const deja = monter({ numero: numeroSeul() });
    expect(await surFinDuPro(deja.d, fin())).toBe('deja_abonne');
    expect([...sans.journal, ...deja.journal, ...sans.transport.appels, ...deja.transport.appels]).toEqual([]);
  });
});

describe('quand une offre posée à la main couvre le numéro (spec Business)', () => {
  it('🔴 la fin d’un Pro payé pendant un Business ne recrée pas le numéro seul à 3,50 € : le Business le couvre', async () => {
    const m = monter({ offreManuelle: true, reponses: [CREE] });
    expect(await surFinDuPro(m.d, fin())).toBe('couvert_par_offre');
    expect(m.transport.appels).toEqual([]);
    expect(m.journal).toEqual([]);
    expect(m.alertes).toEqual([]);
  });
});

describe('à la fin d’une offre posée à la main (Business, Entreprise)', () => {
  const RETRAIT = new Date('2026-11-02T09:00:00Z');

  it('🔴 un numéro fourni que plus rien ne couvre : une ligne finie portée par /ops, le lot 4 suspend puis libère ; rien chez Stripe', async () => {
    const m = monter();
    expect(await surFinDeLOffreManuelle(m.d, { tenantId: T, finiLe: RETRAIT })).toBe('porte');
    expect(m.journal).toEqual([`porte-ops:true:${RETRAIT.toISOString()}`]);
    expect(m.transport.appels).toEqual([]);
  });

  it('un Pro vivant, ou une autre offre posée à la main, couvre encore le numéro : rien à faire', async () => {
    const pro = monter({ proVivant: true });
    expect(await surFinDeLOffreManuelle(pro.d, { tenantId: T, finiLe: RETRAIT })).toBe('pro_vivant');
    const offre = monter({ offreManuelle: true });
    expect(await surFinDeLOffreManuelle(offre.d, { tenantId: T, finiLe: RETRAIT })).toBe('couvert_par_offre');
    expect([...pro.journal, ...offre.journal]).toEqual([]);
  });

  it('aucun numéro fourni, ou un numéro seul déjà payé : rien de porté, il continue', async () => {
    const sans = monter({ attribue: false });
    expect(await surFinDeLOffreManuelle(sans.d, { tenantId: T, finiLe: RETRAIT })).toBe('sans_numero');
    const deja = monter({ numero: numeroSeul() });
    expect(await surFinDeLOffreManuelle(deja.d, { tenantId: T, finiLe: RETRAIT })).toBe('deja_abonne');
    expect([...sans.journal, ...deja.journal, ...sans.transport.appels, ...deja.transport.appels]).toEqual([]);
  });

  it('sans Stripe configuré, la ligne porte le mode test : elle ne vise de toute façon aucun abonnement Stripe', async () => {
    const m = monter({ stripe: false });
    expect(await surFinDeLOffreManuelle(m.d, { tenantId: T, finiLe: RETRAIT })).toBe('porte');
    expect(m.journal).toEqual([`porte-ops:false:${RETRAIT.toISOString()}`]);
  });
});

describe('le numéro payé pendant l’essai du Pro (lot 2 du 2026-11-17)', () => {
  const COUPON = 'numero-pendant-essai';
  const PRO = { abonnementId: 'sub_PRO', livemode: true };
  const LU = (discounts: unknown[] = []) => ({ status: 200, json: { id: 'sub_PRO', discounts } });

  it('🔴 la grille, sauf un Pro EN ESSAI : il n’inclut pas le numéro ; un Business ou une Entreprise le couvrent toujours', async () => {
    const offre = (o: string, numeroInclus: boolean) => ({ offre: o, droits: { limites: { numeroInclus } } });
    expect(await inclutLeNumero(offre('pro', true), async () => false)).toBe(true);
    expect(await inclutLeNumero(offre('pro', true), async () => true)).toBe(false);
    // L'essai n'est même pas lu hors du Pro : une offre posée dans /ops couvre le numéro, Pro en essai ou non.
    const jamais = async (): Promise<boolean> => { throw new Error('l’essai lu hors du Pro'); };
    expect(await inclutLeNumero(offre('business', true), jamais)).toBe(true);
    expect(await inclutLeNumero(offre('entreprise', true), jamais)).toBe(true);
    expect(await inclutLeNumero(offre('base', false), jamais)).toBe(false);
  });

  it('hors essai : rien chez Stripe, aucune alerte', async () => {
    const m = monter({ coupon: COUPON, proEnEssai: null });
    expect(await surNumeroPayePendantLEssai(m.d, T, 'sub_NUM')).toBe('hors_essai');
    expect(m.transport.appels).toEqual([]);
    expect(m.alertes).toEqual([]);
  });

  it('🔴 lot 3 : un numéro payé AVANT l’essai (rejeu tardif de son événement, arrivé pendant l’essai) : aucune remise', async () => {
    const m = monter({ coupon: COUPON, proEnEssai: PRO, payePendantLEssai: false });
    expect(await surNumeroPayePendantLEssai(m.d, T, 'sub_NUM')).toBe('hors_essai');
    expect(m.transport.appels).toEqual([]);
    expect(m.alertes).toEqual([]);
  });

  it('🔴 en essai : la remise est posée sur le Pro, relu d’abord, sous une clé d’idempotence propre au numéro', async () => {
    const m = monter({ coupon: COUPON, proEnEssai: PRO, payePendantLEssai: true, reponses: [LU(), { status: 200, json: { id: 'sub_PRO' } }] });
    expect(await surNumeroPayePendantLEssai(m.d, T, 'sub_NUM')).toBe('posee');
    expect(m.transport.appels.map((a) => a.methode)).toEqual(['GET', 'POST']);
    expect(m.transport.appels[1]).toMatchObject({ url: 'https://api.stripe.com/v1/subscriptions/sub_PRO', cle: 'remise-numero-essai-sub_NUM' });
    expect(m.transport.appels[1]!.corps.get('discounts[0][coupon]')).toBe(COUPON);
    expect(m.alertes).toEqual([]);
  });

  it('🔴 déjà posée (un rejeu du webhook) : une lecture, aucune écriture, aucune alerte', async () => {
    const m = monter({ coupon: COUPON, proEnEssai: PRO, payePendantLEssai: true, reponses: [LU([{ id: 'di_1', source: { coupon: COUPON } }])] });
    expect(await surNumeroPayePendantLEssai(m.d, T, 'sub_NUM')).toBe('deja');
    expect(m.transport.appels.map((a) => a.methode)).toEqual(['GET']);
    expect(m.alertes).toEqual([]);
  });

  it('🔴 remise pas configurée, ou Stripe d’un autre mode : rien chez Stripe, Julien prévenu de la poser à la main', async () => {
    const sansCoupon = monter({ coupon: '', proEnEssai: PRO, payePendantLEssai: true });
    expect(await surNumeroPayePendantLEssai(sansCoupon.d, T, 'sub_NUM')).toBe('a_poser_a_la_main');
    expect(sansCoupon.alertes[0]).toMatch(/STRIPE_COUPON_NUMERO_ESSAI/);
    expect(sansCoupon.alertes[0]).toMatch(/sub_PRO/);
    expect(sansCoupon.alertes[0]).toMatch(/une remise de 3,50\s€ « une fois »/);
    const turc = monter({ coupon: '', proEnEssai: PRO, payePendantLEssai: true, devise: 'try' });
    await surNumeroPayePendantLEssai(turc.d, T, 'sub_NUM');
    expect(turc.alertes[0]).toMatch(/une remise de 219\s₺ « une fois »/);
    const autreMode = monter({ coupon: COUPON, proEnEssai: { abonnementId: 'sub_PRO', livemode: false }, payePendantLEssai: true });
    expect(await surNumeroPayePendantLEssai(autreMode.d, T, 'sub_NUM')).toBe('a_poser_a_la_main');
    expect([sansCoupon.transport.appels, autreMode.transport.appels]).toEqual([[], []]);
  });

  it('🔴 Stripe refuse la pose : rien ne lève, Julien est prévenu ; une pose déjà en cours (409) n’est pas un refus', async () => {
    const refus = monter({ coupon: COUPON, proEnEssai: PRO, payePendantLEssai: true, reponses: [LU(), { status: 400, json: { error: { type: 'invalid_request_error', code: 'resource_missing', message: 'No such coupon' } } }] });
    await expect(surNumeroPayePendantLEssai(refus.d, T, 'sub_NUM')).resolves.toBe('a_poser_a_la_main');
    expect(refus.alertes).toHaveLength(1);
    expect(refus.alertes[0]).toMatch(/resource_missing/);
    const enCours = monter({ coupon: COUPON, proEnEssai: PRO, payePendantLEssai: true, reponses: [LU(), { status: 409, json: { error: { type: 'idempotency_error', code: 'idempotency_key_in_use', message: 'in use' } } }] });
    expect(await surNumeroPayePendantLEssai(enCours.d, T, 'sub_NUM')).toBe('en_cours');
    expect(enCours.alertes).toEqual([]);
  });

  it('🔴 au passage en Pro payant, le numéro payé pendant l’essai s’arrête SANS avoir : la remise l’a déjà remboursé', async () => {
    const m = monter({ coupon: COUPON, payePendantLEssai: true, numero: numeroSeul(), reponses: [{ status: 200, json: { id: 'in_PRO1', discounts: [{ id: 'di_1', source: { coupon: COUPON } }] } }, { status: 200, json: { id: 'sub_NUM', status: 'canceled' } }] });
    await surPassageEnPro(m.d, T, { arreterLeNumeroSeul: true, factureId: 'in_PRO1' });
    expect(m.transport.appels).toMatchObject([
      { methode: 'GET', url: 'https://api.stripe.com/v1/invoices/in_PRO1?expand%5B%5D=discounts' },
      { methode: 'DELETE', url: 'https://api.stripe.com/v1/subscriptions/sub_NUM', cle: 'arret-sub_NUM' },
    ]);
    expect(Object.fromEntries(m.transport.appels[1]!.corps)).toEqual({});
  });

  it('🔴 lot 3 : la remise absente de la facture payée (refusée, jamais posée, consommée ailleurs), sans facture, ou illisible : l’avoir reste', async () => {
    const ARRETE = { status: 200, json: { id: 'sub_NUM', status: 'canceled' } };
    const cas: Array<{ nom: string; reponses: ReponseStripe[]; factureId?: string }> = [
      { nom: 'sans la remise', factureId: 'in_PRO1', reponses: [{ status: 200, json: { id: 'in_PRO1', discounts: [{ id: 'di_9', source: { coupon: 'AUTRE' } }] } }, ARRETE] },
      { nom: 'sans facture', reponses: [ARRETE] },
      { nom: 'illisible', factureId: 'in_PRO1', reponses: [{ status: 500, json: { error: { type: 'api_error', message: 'panne' } } }, ARRETE] },
    ];
    for (const c of cas) {
      const m = monter({ coupon: COUPON, payePendantLEssai: true, numero: numeroSeul(), reponses: c.reponses });
      await surPassageEnPro(m.d, T, { arreterLeNumeroSeul: true, ...(c.factureId ? { factureId: c.factureId } : {}) });
      const arret = m.transport.appels.find((a) => a.methode === 'DELETE')!;
      expect(Object.fromEntries(arret.corps), c.nom).toEqual({ prorate: 'true', invoice_now: 'true' });
    }
  });

  it('🔴 sans remise configurée, le numéro payé pendant l’essai garde son avoir au prorata (rien ne l’a remboursé)', async () => {
    const m = monter({ coupon: '', payePendantLEssai: true, numero: numeroSeul(), reponses: [{ status: 200, json: { id: 'sub_NUM', status: 'canceled' } }] });
    await surPassageEnPro(m.d, T, { arreterLeNumeroSeul: true });
    expect(Object.fromEntries(m.transport.appels[0]!.corps)).toEqual({ prorate: 'true', invoice_now: 'true' });
  });

  it('sans Stripe : la remise ne peut pas être vérifiée sur la facture, Julien est prévenu d’arrêter à la main AVEC l’avoir', async () => {
    const m = monter({ coupon: COUPON, payePendantLEssai: true, numero: numeroSeul(), stripe: false });
    await surPassageEnPro(m.d, T, { arreterLeNumeroSeul: true, factureId: 'in_PRO1' });
    expect(m.alertes[0]).toMatch(/avec un avoir au prorata/);
  });
});
