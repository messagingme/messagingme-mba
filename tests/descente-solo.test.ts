import { describe, it, expect } from 'vitest';
import type { ReponseStripe, TransportStripe } from '../src/stripe/client';
import { creerSoloApresDescente, type DepsDescenteSolo, type FinDuProDescendu } from '../src/stripe/descente-solo';
import type { IssueEnregistrementPro } from '../src/offres/abonnements-offre.pg';

/**
 * LE SOLO CRÉÉ À LA FIN D'UN PRO DESCENDU (lot 1b, décision de Julien du 2026-12-16). Sur la carte et le client du Pro,
 * hors session, au prix du Solo recoupé avec la grille ; un refus de Stripe ne lève jamais (l'espace reste en Free, Julien
 * est prévenu) ; la clé d'idempotence est celle du Pro fini, pour qu'un rejeu du webhook ne crée pas deux Solo.
 */
const T1 = '5f0c1e2a-8b7d-4c3e-9a1f-2d6b7e8c9f01';
const SOLO_MOIS = { id: 'price_solo_mois', unit_amount: 1500, currency: 'eur', recurring: { interval: 'month', interval_count: 1 } };

class FauxStripe implements TransportStripe {
  readonly posts: Array<{ url: string; corps: URLSearchParams; idempotence?: string }> = [];
  constructor(private readonly prix: Record<string, unknown>, private readonly reponses: ReponseStripe[]) {}
  async post(url: string, corps: string, entetes: Record<string, string>): Promise<ReponseStripe> {
    this.posts.push({ url, corps: new URLSearchParams(corps), idempotence: entetes['idempotency-key'] });
    const r = this.reponses.shift();
    if (!r) throw new Error('appel non prévu');
    return r;
  }
  async delete(): Promise<ReponseStripe> { throw new Error('non prévu'); }
  async get(url: string): Promise<ReponseStripe> {
    return { status: 200, json: this.prix[decodeURIComponent((url.split('/').pop() ?? '').split('?')[0]!)] };
  }
}

const CREE = { status: 200, json: { id: 'sub_solo', status: 'active', items: { data: [{ current_period_end: 1_800_000_000 }] } } };
const FIN: FinDuProDescendu = { tenantId: T1, abonnementPro: 'sub_pro', livemode: true, periodicite: 'mois', customerId: 'cus_A', carte: 'pm_A', devise: 'eur' };

function monter(o: { prix?: Record<string, unknown>; reponses?: ReponseStripe[]; stripe?: boolean; issue?: IssueEnregistrementPro; prixVides?: boolean; vivant?: boolean } = {}) {
  const transport = new FauxStripe(o.prix ?? { price_solo_mois: SOLO_MOIS }, o.reponses ?? [CREE]);
  const cap = { enregistres: [] as unknown[], alertes: [] as string[], invalides: [] as string[] };
  const d: DepsDescenteSolo = {
    stripe: o.stripe === false ? null : { cle: 'rk_live_fausse', livemode: true, transport },
    prixSoloMois: o.prixVides ? '' : 'price_solo_mois',
    prixSoloAn: o.prixVides ? '' : 'price_solo_an',
    enregistrer: async (a) => { cap.enregistres.push(a); return o.issue ?? { etat: 'enregistre', tenantId: T1, nouveau: true }; },
    invalider: (t) => { cap.invalides.push(t); },
    alerter: async (t) => { cap.alertes.push(t); },
    abonnementVivant: async () => o.vivant ?? false,
  };
  return { d, transport, cap };
}

describe('le Solo créé à la fin d’un Pro descendu', () => {
  it('🔴 sur la carte et le client du Pro, hors session, au prix du Solo, marqué Solo, puis enregistré', async () => {
    const { d, transport, cap } = monter();
    expect(await creerSoloApresDescente(d, FIN)).toBe('cree');
    const p = transport.posts[0]!;
    expect(p.url).toBe('https://api.stripe.com/v1/subscriptions');
    expect(Object.fromEntries(p.corps)).toMatchObject({
      customer: 'cus_A', currency: 'eur', 'items[0][price]': 'price_solo_mois', default_payment_method: 'pm_A', off_session: 'true',
      payment_behavior: 'error_if_incomplete', 'metadata[tenant_id]': T1, 'metadata[produit]': 'pro', 'metadata[formule]': 'solo',
      'metadata[periodicite]': 'mois',
    });
    // 🔴 Une clé par Pro fini : un rejeu du webhook ne crée jamais un second Solo.
    expect(p.idempotence).toBe('descente-solo-sub_pro');
    expect(cap.enregistres).toEqual([{ tenantId: T1, abonnementId: 'sub_solo', periodicite: 'mois', livemode: true, periodeFin: new Date(1_800_000_000_000), formule: 'solo' }]);
    expect(cap.invalides).toEqual([T1]);
    expect(cap.alertes[0]).toMatch(/Descente en Solo faite/);
  });

  it('🔴 un prix qui ne recoupe pas la grille (le prix du Pro posé par erreur) : rien créé, Julien prévenu', async () => {
    const { d, transport, cap } = monter({ prix: { price_solo_mois: { ...SOLO_MOIS, unit_amount: 4900 } } });
    expect(await creerSoloApresDescente(d, FIN)).toBe('a_la_main');
    expect(transport.posts).toEqual([]);
    expect(cap.alertes[0]).toMatch(/n'a pas pu être créé/);
  });

  it('🔴 un Pro en livres turques descend en Solo en livres turques ; un prix sans cette devise, ou une devise inconnue : à la main', async () => {
    const options = { currency_options: { try: { unit_amount: 89900, tax_behavior: 'exclusive' } } };
    const juste = monter({ prix: { price_solo_mois: { ...SOLO_MOIS, ...options } } });
    expect(await creerSoloApresDescente(juste.d, { ...FIN, devise: 'try' })).toBe('cree');
    expect(juste.transport.posts[0]!.corps.get('currency')).toBe('try');
    for (const [prix, devise] of [[SOLO_MOIS, 'try'], [{ ...SOLO_MOIS, ...options }, null]] as const) {
      const m = monter({ prix: { price_solo_mois: prix } });
      expect(await creerSoloApresDescente(m.d, { ...FIN, devise })).toBe('a_la_main');
      expect(m.transport.posts).toEqual([]);
    }
  });

  it('🔴 la carte refusée (402) : aucune exception, rien enregistré, Julien prévenu', async () => {
    const refus = { status: 402, json: { error: { type: 'card_error', code: 'card_declined', message: 'refusée' } } };
    const { d, cap } = monter({ reponses: [refus] });
    expect(await creerSoloApresDescente(d, FIN)).toBe('a_la_main');
    expect(cap.enregistres).toEqual([]);
    expect(cap.alertes[0]).toMatch(/Stripe refuse : 402, card_declined/);
  });

  it('sans Stripe, sans prix, ou sans carte : rien chez Stripe, Julien prévenu', async () => {
    for (const cas of [monter({ stripe: false }), monter({ prixVides: true })]) {
      expect(await creerSoloApresDescente(cas.d, FIN)).toBe('a_la_main');
      expect(cas.transport.posts).toEqual([]);
    }
    const sansCarte = monter();
    expect(await creerSoloApresDescente(sansCarte.d, { ...FIN, carte: null })).toBe('a_la_main');
    expect(sansCarte.transport.posts).toEqual([]);
  });

  it('🔴 un autre abonnement d’offre déjà vivant : Julien prévenu d’annuler le Solo créé', async () => {
    const { d, cap } = monter({ issue: { etat: 'doublon' } });
    expect(await creerSoloApresDescente(d, FIN)).toBe('doublon');
    expect(cap.alertes[0]).toMatch(/déjà un abonnement d'offre vivant. À annuler et rembourser/);
  });

  it('🔴 un rejeu après la création (un abonnement d’offre vit déjà) : RIEN chez Stripe, aucun second prélèvement', async () => {
    const { d, transport, cap } = monter({ vivant: true });
    expect(await creerSoloApresDescente(d, FIN)).toBe('deja');
    expect(transport.posts).toEqual([]);
    expect(cap.enregistres).toEqual([]);
  });

  it('🔴 une panne passagère de Stripe (5xx) se rejoue : elle lève, au lieu de laisser l’espace en Free', async () => {
    const { d, cap } = monter({ reponses: [{ status: 503, json: { error: { type: 'api_error', message: 'indisponible' } } }] });
    await expect(creerSoloApresDescente(d, FIN)).rejects.toThrow();
    expect(cap.alertes).toEqual([]);
  });
});
