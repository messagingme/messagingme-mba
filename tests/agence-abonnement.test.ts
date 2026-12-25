import { describe, expect, it } from 'vitest';
import type { AbonnementAgence, AbonnementVendu, ClientFacture, EtatDuCompte, Vendu } from '../src/agences/abonnement.pg';
import { cleDe, compteDeLAgence, gestesDuCompte, vendusVoulus } from '../src/agences/prix';
import { ouvrirPaiementAgence, porterLesClients, PRODUIT_AGENCE, refusDevenirAgence, type AgenceChezStripe, type DepsPaiementAgence, type DepsPasseAgences, type PrixAgence } from '../src/stripe/agence';
import type { ReponseStripe, TransportStripe } from '../src/stripe/client';
import { creerTraitementAbonnements, type DepsTraitementAbonnements } from '../src/stripe/traitement-abonnements';
import type { OptionAgence } from '../web/lib/partage/options-agence';
import { stripeAgenceInerte, stripeNumeroInerte, stripeOptionInerte, stripePacksBusinessInerte, stripeProInerte } from './routes-inertes';

/**
 * LES ABONNEMENTS D'UNE AGENCE (0380, un par client depuis la 0387) : le sien, à 0 €, porte sa carte ; chaque client au numéro relié a
 * son mois, le premier au prix normal ; impayé, elle est suspendue, repayé, rouverte. Le magasin est éprouvé contre une vraie base
 * (`tests/integration/agence-abonnement.integration.test.ts`).
 */
const T1 = '5f0c1e2a-8b7d-4c3e-9a1f-2d6b7e8c9f01';
const PRIX = { agence: 'price_a', solo: 'price_s', pro: 'price_p', premier: { solo: 'price_s1', pro: 'price_p1' }, ligne: 'price_l', options: { support: 'price_sup', widget: '' } };
const prixStripe = (id: string, montant: number, o: Record<string, unknown> = {}) =>
  ({ id, unit_amount: montant, currency: 'eur', recurring: { interval: 'month', interval_count: 1 }, ...o });
const TARIF = {
  price_a: prixStripe('price_a', 0), price_s: prixStripe('price_s', 1_000), price_p: prixStripe('price_p', 3_000),
  price_s1: prixStripe('price_s1', 1_500), price_p1: prixStripe('price_p1', 4_900),
  price_sup: prixStripe('price_sup', 10_000), price_l: prixStripe('price_l', 2_000),
};
class FauxStripe implements TransportStripe {
  readonly posts: Array<{ chemin: string; corps: Record<string, string> }> = [];
  readonly resilies: string[] = [];
  constructor(readonly objets: Record<string, unknown>) {}
  async post(url: string, corps: string): Promise<ReponseStripe> {
    const chemin = url.replace(/^.*\/v1/, '');
    const champs = Object.fromEntries(new URLSearchParams(corps));
    this.posts.push({ chemin, corps: champs });
    if (chemin === '/customers') return { status: 200, json: { id: 'cus_1' } };
    if (chemin === '/checkout/sessions') return { status: 200, json: { id: 'cs_1', url: 'https://checkout.stripe.com/c/1' } };
    return { status: 404, json: { error: { message: 'inattendu' } } };
  }
  async delete(url: string): Promise<ReponseStripe> {
    this.resilies.push(url.split('/').pop()!.split('?')[0]!);
    return { status: 200, json: { id: 'sub_a', status: 'canceled' } };
  }
  async get(url: string): Promise<ReponseStripe> {
    const o = this.objets[decodeURIComponent(url.split('/').pop()!.split('?')[0]!)];
    if (typeof o === 'number') return { status: o, json: { error: { message: 'refus' } } };
    return o === undefined ? { status: 404, json: { error: { message: 'inconnu' } } } : { status: 200, json: o };
  }
}
const stripe = (transport: TransportStripe) => ({ cle: 'rk_live_x', livemode: true, transport });

describe('poser sa carte', () => {
  function monter(o: Partial<DepsPaiementAgence> = {}, objets: Record<string, unknown> = {}) {
    const transport = new FauxStripe({ ...TARIF, sessions: { object: 'list', data: [] }, ...objets });
    let tenus = 0;
    const d: DepsPaiementAgence = {
      stripe: { ...stripe(transport), prix: { refill_5: '', refill_10: '', refill_50: '', refill_100: '' }, pageCredit: 'https://c/credit' } as never,
      clients: { clientDe: async () => null, retenirClient: async (_t: string, _l: boolean, c: string) => c } as never,
      payeurAutorise: async () => true, urlConsole: 'https://console.test', prix: PRIX,
      abonnements: { deLEspace: async () => null },
      offreDe: async () => ({ offre: 'base', agence: null }),
      suspendueParNous: async () => false,
      aUnNumero: async () => false,
      verrous: { prendre: async () => { tenus += 1; return {} as never; }, relacher: async () => { tenus -= 1; } },
      ...o,
    };
    return { d, transport, tenus: () => tenus };
  }
  const session = (t: FauxStripe) => t.posts.find((p) => p.chemin === '/checkout/sessions')?.corps;

  it('🔴 ouvre la page de Stripe à la seule ligne à 0 €, marquée pour le webhook, et rend le verrou', async () => {
    const { d, transport, tenus } = monter();
    expect(await ouvrirPaiementAgence(d, T1, 'u1')).toEqual({ ok: true, valeur: { url: 'https://checkout.stripe.com/c/1' } });
    expect(session(transport)).toMatchObject({
      'line_items[0][price]': 'price_a', 'subscription_data[metadata][produit]': PRODUIT_AGENCE, 'subscription_data[metadata][tenant_id]': T1,
      success_url: 'https://console.test/agence?paiement=recu', cancel_url: 'https://console.test/agence?paiement=abandon',
    });
    expect(session(transport)).not.toHaveProperty('line_items[1][price]');
    expect(tenus()).toBe(0);
  });

  it('🔴 un espace qui a déjà son numéro ou sa formule ne devient pas une agence ; une agence, elle, pose toujours sa carte', async () => {
    const refusDe = async (o: Partial<DepsPaiementAgence>) => refusDevenirAgence(monter(o).d, T1);
    expect(await refusDe({ offreDe: async () => ({ offre: 'pro', agence: null }) })).toMatchObject({ statut: 409, details: { code: 'espace_occupe' } });
    expect(await refusDe({ aUnNumero: async () => true })).toMatchObject({ statut: 409, details: { code: 'espace_occupe' } });
    expect(await refusDe({})).toBeNull();
    const agence = { offreDe: async () => ({ offre: 'pro' as const, agence: { role: 'agence' as const } }), aUnNumero: async () => true };
    expect(await refusDe(agence)).toBeNull();
    expect((await ouvrirPaiementAgence(monter(agence).d, T1, 'u1')).ok).toBe(true);
  });

  const vivant = { finiLe: null } as AbonnementAgence;
  it.each<[string, Partial<DepsPaiementAgence>, string]>([
    ['l’espace du client d’une agence', { offreDe: async () => ({ offre: 'pro', agence: { role: 'marchand' } }) }, 'espace_marchand'],
    ['une agence que nous avons suspendue', { suspendueParNous: async () => true }, 'agence_suspendue'],
    ['une agence dont la carte est là', { abonnements: { deLEspace: async () => vivant } }, 'deja_agence'],
    ['une Entreprise', { offreDe: async () => ({ offre: 'entreprise', agence: null }) }, 'offre_manuelle'],
    ['une offre sans prix posés', { prix: { ...PRIX, agence: '', solo: '', pro: '' } }, 'agence_indisponible'],
    ['une offre sans le prix normal du premier client', { prix: { ...PRIX, premier: { solo: 'price_s1', pro: '' } } }, 'agence_indisponible'],
  ])('🔴 refuse %s, sans rien créer chez Stripe', async (_nom, o, code) => {
    const { d, transport } = monter(o);
    expect(await ouvrirPaiementAgence(d, T1, 'u1')).toMatchObject({ ok: false, details: { code } });
    expect(transport.posts).toEqual([]);
  });

  it.each(['price_a', 'price_s', 'price_p', 'price_s1', 'price_p1', 'price_sup'])('🔴 un seul des prix faux chez Stripe (%s), et rien ne se vend', async (faux) => {
    const { d, transport } = monter({}, { [faux]: prixStripe(faux, 300) });
    expect(await ouvrirPaiementAgence(d, T1, 'u1')).toMatchObject({ ok: false, statut: 422, details: { code: 'prix_incoherent' } });
    expect(session(transport)).toBeUndefined();
  });
});

/** Stripe tel que la passe le voit : un client, ses abonnements, chacun à sa date. L'heure est celle du test. */
interface AboFaux {
  id: string; status: string; metadata: Record<string, string>; cancel_at_period_end: boolean; default_payment_method: string | null; billing_cycle_anchor: number; latest_invoice: string | null;
  items: { data: Array<{ id: string; quantity: number; current_period_end: number; price: { id: string; unit_amount: number } }> };
}
const s1 = (d: Date): number => Math.floor(d.getTime() / 1000);
const HEURE = 3_600_000;
const LE_10_AVRIL = new Date('2027-04-10T09:00:00Z');
const LE_10_MAI = new Date('2027-05-10T10:00:00Z');

class StripeVivant implements TransportStripe {
  readonly posts: Array<{ chemin: string; corps: Record<string, string> }> = [];
  readonly resilies: string[] = [];
  readonly abos = new Map<string, AboFaux>();
  lectures = 0;
  constructor(readonly objets: Record<string, unknown>, readonly now: () => Date) {}
  poser(id: string, prix: string, o: { objet?: string; clientId?: string; statut?: string; fin?: Date; carte?: string | null; arrete?: boolean } = {}): void {
    this.abos.set(id, {
      id, status: o.statut ?? 'active', cancel_at_period_end: o.arrete ?? false, default_payment_method: o.carte ?? null, billing_cycle_anchor: s1(LE_10_AVRIL), latest_invoice: null,
      metadata: { tenant_id: T1, produit: PRODUIT_AGENCE, ...(o.objet ? { objet: o.objet } : {}), ...(o.clientId ? { client_id: o.clientId } : {}) },
      items: { data: [{ id: `si_${id}`, quantity: 1, current_period_end: s1(o.fin ?? LE_10_MAI), price: { id: prix, unit_amount: 1 } }] },
    });
  }
  async post(url: string, corps: string): Promise<ReponseStripe> {
    const chemin = url.replace(/^.*\/v1/, '');
    const c = Object.fromEntries(new URLSearchParams(corps));
    this.posts.push({ chemin, corps: c });
    if (chemin.startsWith('/customers/')) return { status: 200, json: { id: 'cus_1' } };
    const metadata = Object.fromEntries(Object.entries(c).flatMap(([k, v]) => { const m = /^metadata\[(.+)\]$/.exec(k); return m ? [[m[1]!, v]] : []; }));
    if (chemin === '/subscriptions') {
      if (this.objets[`refus:${c['items[0][price]']}`]) return { status: 402, json: { error: { message: 'refus' } } };
      const id = `sub_n${this.abos.size}`;
      const ancre = Number(c.billing_cycle_anchor);
      this.abos.set(id, { id, status: 'active', metadata, cancel_at_period_end: false, default_payment_method: null, billing_cycle_anchor: ancre, latest_invoice: null,
        items: { data: [{ id: `si_${id}`, quantity: 1, current_period_end: ancre, price: { id: c['items[0][price]']!, unit_amount: 1 } }] } });
      return { status: 200, json: this.abos.get(id) };
    }
    const a = this.abos.get(chemin.split('/').pop()!)!;
    Object.assign(a.metadata, metadata);
    if (c['items[0][price]']) a.items.data[0]!.price.id = c['items[0][price]'];
    if (c.cancel_at_period_end) a.cancel_at_period_end = c.cancel_at_period_end === 'true';
    return { status: 200, json: { ...a, current_period_end: a.items.data[0]!.current_period_end } };
  }
  async delete(url: string): Promise<ReponseStripe> {
    const id = url.split('/').pop()!.split('?')[0]!;
    this.resilies.push(id);
    this.abos.get(id)!.status = 'canceled';
    return { status: 200, json: { id, status: 'canceled' } };
  }
  async get(url: string): Promise<ReponseStripe> {
    const [chemin, q] = url.replace(/^.*\/v1/, '').split('?') as [string, string?];
    if (chemin.startsWith('/subscriptions')) this.lectures += 1;
    if (chemin === '/subscriptions') {
      if (this.objets.liste) return { status: this.objets.liste as number, json: { error: { message: 'panne' } } };
      expect(new URLSearchParams(q).get('customer')).toBe('cus_1');
      return { status: 200, json: { data: [...this.abos.values()].filter((a) => a.status !== 'canceled'), has_more: false } };
    }
    const id = decodeURIComponent(chemin.split('/').pop()!);
    const o = this.abos.get(id) ?? this.objets[id];
    return o === undefined ? { status: 404, json: { error: { message: 'inconnu' } } } : { status: 200, json: o };
  }
}

const [MARIE, ZOE, LEA] = ['a', 'b', 'c'].map((l) => `${l.repeat(8)}-0000-4000-8000-000000000000`) as [string, string, string];
const client = (id: string, formule: 'solo' | 'pro', ligne = false): ClientFacture => ({ id, nom: id === MARIE ? 'Marie' : id === ZOE ? 'Zoé' : 'Léa', formule, depuis: LE_10_AVRIL, ligne });

/** Une agence qui a sa carte. Le magasin garde ce qu'on lui écrit, comme la base (éprouvée à part). */
function monterPasse(o: { clients?: ClientFacture[]; options?: OptionAgence[]; suspendue?: boolean; objets?: Record<string, unknown>; prix?: PrixAgence; statut?: 'actif' | 'en_retard'; lu?: boolean } = {}) {
  const heure = { le: LE_10_AVRIL };
  const transport = new StripeVivant({ ...TARIF, ...(o.objets ?? {}) }, () => heure.le);
  const rangees: AbonnementAgence[] = [];
  const agence = { clients: o.clients ?? [], options: o.options ?? [], suspendue: o.suspendue ?? false, lu: o.lu ?? true };
  const alertes: string[] = [];
  const gestes: string[] = [];
  let tenu = false;
  /** `verifie_le`, comme en base : une carte neuve le reste tant que la passe ne l'a pas posée. */
  const lues = new Set<string>(agence.lu ? ['sub_a'] : []);
  const vivante = (id: string) => rangees.find((a) => a.abonnementId === id && a.finiLe === null);
  const ranger = (a: Pick<AbonnementAgence, 'abonnementId' | 'vendu'> & Partial<AbonnementAgence>): void => {
    rangees.push({ tenantId: T1, livemode: true, statut: 'actif', enRetardLe: null, periodeFin: null, finPrevueLe: null, finiLe: null, finRaison: null, ...a });
  };
  transport.poser('sub_a', 'price_a', { carte: 'pm_1' });
  ranger({ abonnementId: 'sub_a', vendu: null, statut: o.statut ?? 'actif' });
  const d: DepsPasseAgences = {
    stripe: stripe(transport), prix: o.prix ?? PRIX, now: () => heure.le,
    clients: { clientDe: async () => 'cus_1' },
    verrous: { prendre: async () => { if (tenu) return null; tenu = true; return {} as never; }, relacher: async () => { tenu = false; } },
    abonnements: {
      comptes: async () => {
        const vivants = rangees.filter((a) => a.finiLe === null);
        return vivants.length === 0 ? [] : [{
          tenantId: T1, suspendue: agence.suspendue, options: agence.options, clients: agence.clients, maitre: vivants.find((a) => a.vendu === null) ?? null,
          vivants: vivants.flatMap((a) => (a.vendu === null ? [] : [{ ...a, vendu: a.vendu, nom: null }])), aRelire: !agence.lu || vivants.some((a) => !lues.has(a.abonnementId)),
          carteNeuve: vivants.some((a) => a.vendu === null && !lues.has(a.abonnementId)),
        }];
      },
      enregistrer: async (a) => {
        if (rangees.some((r) => r.finiLe === null && (r.vendu === null ? a.vendu === null : a.vendu !== null && cleDe(r.vendu) === cleDe(a.vendu)))) return { etat: 'doublon' };
        ranger(a);
        if (a.vendu !== null) lues.add(a.abonnementId);
        gestes.push(`ranger ${a.abonnementId}`);
        return { etat: 'enregistre', tenantId: T1, nouveau: true };
      },
      majStatut: async (id, statut) => { gestes.push(`${statut} ${id}`); return null; },
      noter: async (id, lu, cartePosee) => {
        if (cartePosee === true || lu.vendu !== null) lues.add(id);
        return Object.assign(vivante(id) ?? {}, lu) as AbonnementAgence;
      },
      finir: async (id, raison, le) => { const a = vivante(id); gestes.push(`finir ${id} ${raison}`); return a ? Object.assign(a, { finiLe: le, finRaison: raison }) : null; },
      deLEspace: async () => rangees.find((a) => a.vendu === null) ?? null,
      aligner: async () => ({ suspendues: [], reprises: [] }),
    },
    prevenirSuspension: async () => {},
    alerter: (cle) => { alertes.push(cle); },
  };
  /** Un client déjà payé jusqu'au 10 mai, chez Stripe et chez nous. */
  const paye = (id: string, vendu: Vendu, prix: string, x: { arrete?: boolean; statut?: string; fin?: Date } = {}): void => {
    transport.poser(id, prix, { objet: vendu.objet, ...('clientId' in vendu ? { clientId: vendu.clientId } : {}), ...x });
    lues.add(id);
    ranger({ abonnementId: id, vendu, periodeFin: x.fin ?? LE_10_MAI, finPrevueLe: x.arrete ? LE_10_MAI : null });
  };
  const passer = async (le?: Date) => { if (le) heure.le = le; transport.posts.length = 0; return porterLesClients(d); };
  return { d, transport, rangees, agence, alertes, gestes, paye, passer, chemins: () => transport.posts.map((p) => p.chemin) };
}
const SOLO_1: Vendu = { objet: 'client', clientId: MARIE, formule: 'solo', premier: true };
const PRO_1: Vendu = { objet: 'client', clientId: MARIE, formule: 'pro', premier: true };
const PRO_2: Vendu = { objet: 'client', clientId: ZOE, formule: 'pro', premier: false };
const LE_20_AVRIL = new Date('2027-04-20T09:00:00Z');

describe('chaque client a son mois', () => {
  it('🔴 pris le 10 avril : UN abonnement à lui, au mois entier, sans prorata, dont le mois commence une heure après', async () => {
    const p = monterPasse({ clients: [client(MARIE, 'solo'), client(ZOE, 'pro')] });
    expect(await p.passer()).toMatchObject({ portes: 2, echecs: 0 });
    const commun = {
      customer: 'cus_1', 'items[0][quantity]': '1', off_session: 'true', proration_behavior: 'none', billing_cycle_anchor: String(s1(LE_10_AVRIL) + 3_600), 'automatic_tax[enabled]': 'true',
      'metadata[tenant_id]': T1, 'metadata[produit]': PRODUIT_AGENCE, 'metadata[objet]': 'client',
    };
    expect(p.transport.posts).toEqual([
      { chemin: '/subscriptions', corps: { ...commun, 'items[0][price]': 'price_s1', description: 'client : Marie', 'metadata[formule]': 'solo', 'metadata[client_id]': MARIE, 'metadata[client_nom]': 'Marie' } },
      { chemin: '/subscriptions', corps: { ...commun, 'items[0][price]': 'price_p', description: 'client : Zoé', 'metadata[formule]': 'pro', 'metadata[client_id]': ZOE, 'metadata[client_nom]': 'Zoé' } },
    ]);
    // Rien n'a changé : plus un seul appel à Stripe.
    p.transport.lectures = 0;
    expect(await p.passer()).toMatchObject({ portes: 0 });
    expect(p.transport.lectures).toBe(0);
  });

  it('🔴 un client ajouté le 20 avril ne touche pas au mois des autres', async () => {
    const p = monterPasse({ clients: [client(MARIE, 'pro'), client(ZOE, 'pro')] });
    p.paye('sub_m', PRO_1, 'price_p1');
    await p.passer(LE_20_AVRIL);
    expect(p.transport.posts).toHaveLength(1);
    expect(p.transport.posts[0]!.corps).toMatchObject({ 'items[0][price]': 'price_p', billing_cycle_anchor: String(s1(LE_20_AVRIL) + 3_600) });
  });

  it('🔴 un mois entamé est dû : un client retiré s’arrête à la fin de SON mois, sans avoir ; revenu avant, il continue sans payer', async () => {
    const p = monterPasse();
    p.paye('sub_m', PRO_1, 'price_p1');
    await p.passer(LE_20_AVRIL);
    expect(p.transport.posts).toEqual([{ chemin: '/subscriptions/sub_m', corps: { cancel_at_period_end: 'true' } }]);
    expect(p.rangees[1]!.finPrevueLe).toEqual(LE_10_MAI);
    p.agence.clients = [client(MARIE, 'pro')];
    await p.passer();
    expect(p.transport.posts).toEqual([{ chemin: '/subscriptions/sub_m', corps: { cancel_at_period_end: 'false' } }]);
    expect(p.rangees[1]!.finPrevueLe).toBeNull();
  });

  it('🔴 de Solo à Pro, la différence des jours restants se paie tout de suite et la date ne bouge pas ; pas encore facturé, il n’y en a pas', async () => {
    const p = monterPasse({ clients: [client(MARIE, 'pro')] });
    p.paye('sub_m', SOLO_1, 'price_s1');
    await p.passer(LE_20_AVRIL);
    expect(p.transport.posts).toEqual([{ chemin: '/subscriptions/sub_m', corps: {
      'items[0][id]': 'si_sub_m', 'items[0][price]': 'price_p1', 'items[0][quantity]': '1', proration_behavior: 'always_invoice', off_session: 'true', 'metadata[formule]': 'pro',
    } }]);
    const neuf = monterPasse({ clients: [client(MARIE, 'solo')] });
    await neuf.passer();
    neuf.agence.clients = [client(MARIE, 'pro')];
    await neuf.passer(new Date(LE_10_AVRIL.getTime() + HEURE / 2));
    expect(neuf.transport.posts.map((x) => x.corps)).toMatchObject([{ 'items[0][price]': 'price_p1', proration_behavior: 'none' }]);
  });

  it('🔴 de Pro à Solo, il garde Pro jusqu’à la fin du mois payé : le prix change dans ses trois dernières heures, sans avoir', async () => {
    const p = monterPasse({ clients: [client(MARIE, 'solo')] });
    p.paye('sub_m', PRO_1, 'price_p1');
    await p.passer(LE_20_AVRIL);
    await p.passer(new Date(LE_10_MAI.getTime() - 4 * HEURE));
    expect(p.chemins()).toEqual([]);
    await p.passer(new Date(LE_10_MAI.getTime() - 2 * HEURE));
    expect(p.transport.posts.map((x) => x.corps)).toMatchObject([{ 'items[0][price]': 'price_s1', proration_behavior: 'none', 'metadata[formule]': 'solo' }]);
    expect(p.transport.posts[0]!.corps).not.toHaveProperty('off_session');
  });

  it('🔴 un seul prix normal : le premier parti le garde jusqu’à la fin de son mois, puis le plus ancien le paie à SA prochaine facture', async () => {
    const p = monterPasse({ clients: [client(ZOE, 'pro'), client(LEA, 'solo')] });
    p.paye('sub_m', SOLO_1, 'price_s1', { arrete: true });
    p.paye('sub_z', PRO_2, 'price_p', { fin: new Date('2027-05-25T10:00:00Z') });
    p.paye('sub_l', { objet: 'client', clientId: LEA, formule: 'solo', premier: false }, 'price_s');
    await p.passer(LE_20_AVRIL);
    expect(p.chemins()).toEqual([]);
    // Fini chez Stripe, son événement perdu : la passe quotidienne le range, et le prix normal passe à Zoé, sans rien facturer ce jour-là.
    p.transport.abos.get('sub_m')!.status = 'canceled';
    p.agence.lu = false;
    await p.passer(new Date(LE_10_MAI.getTime() + HEURE));
    expect(p.gestes).toEqual(['finir sub_m resiliation']);
    expect(p.transport.posts.filter((x) => x.chemin !== '/customers/cus_1')).toEqual([{ chemin: '/subscriptions/sub_z', corps: { 'items[0][id]': 'si_sub_z', 'items[0][price]': 'price_p1', 'items[0][quantity]': '1', proration_behavior: 'none', 'metadata[formule]': 'pro' } }]);
  });

  it('🔴 une ligne de crédit et une option ont chacune leur mois ; suspendue, l’agence laisse tout finir et n’ajoute rien', async () => {
    const p = monterPasse({ clients: [client(MARIE, 'pro', true)], options: ['support'] });
    p.paye('sub_m', PRO_1, 'price_p1');
    await p.passer(LE_20_AVRIL);
    expect(p.transport.posts.map((x) => [x.chemin, x.corps['items[0][price]'], x.corps['metadata[objet]'], x.corps['metadata[client_id]']])).toEqual([
      ['/subscriptions', 'price_l', 'ligne', MARIE], ['/subscriptions', 'price_sup', 'support', undefined],
    ]);
    p.agence.suspendue = true;
    await p.passer();
    expect(p.transport.posts.map((x) => x.corps)).toEqual([1, 2, 3].map(() => ({ cancel_at_period_end: 'true' })));
    await p.passer();
    expect(p.chemins()).toEqual([]);
  });

  it('🔴 une réponse perdue ne facture pas deux fois : l’abonnement trouvé chez Stripe se range au lieu de se recréer', async () => {
    const p = monterPasse({ clients: [client(MARIE, 'solo')] });
    p.transport.poser('sub_perdu', 'price_s1', { objet: 'client', clientId: MARIE });
    expect(await p.passer()).toMatchObject({ portes: 0 });
    expect(p.chemins()).toEqual([]);
    expect(p.gestes).toEqual(['ranger sub_perdu']);
  });

  it('🔴 un abonnement illisible, une liste en panne ou un prix faux : rien ne se crée, l’équipe est prévenue', async () => {
    const illisible = monterPasse({ clients: [client(MARIE, 'solo')] });
    illisible.transport.poser('sub_x', 'price_retire', { objet: 'client', clientId: ZOE });
    await illisible.passer();
    const panne = monterPasse({ clients: [client(MARIE, 'solo')], objets: { liste: 503 } });
    expect(await panne.passer()).toMatchObject({ echecs: 1 });
    const faux = monterPasse({ clients: [client(MARIE, 'solo')], objets: { price_s: prixStripe('price_s', 100_000) } });
    await faux.passer();
    for (const p of [illisible, panne, faux]) expect(p.chemins()).toEqual([]);
    expect([illisible.alertes, panne.alertes, faux.alertes]).toEqual([['agence-abonnement-illisible:sub_x'], [`agence-facture:${T1}`], ['agence-prix']]);
  });

  it('🔴 deux abonnements pour le même client : le second n’est pas rangé, l’équipe est prévenue', async () => {
    const p = monterPasse({ clients: [client(MARIE, 'solo')], options: ['support'] });
    p.paye('sub_m', SOLO_1, 'price_s1');
    p.transport.poser('sub_bis', 'price_s1', { objet: 'client', clientId: MARIE });
    await p.passer();
    expect(p.alertes).toEqual(['agence-doublon:sub_bis']);
    expect(p.transport.posts.map((x) => x.corps['metadata[objet]'])).toEqual(['support']);
  });

  it('🔴 en retard de paiement, rien ne s’ajoute, un départ se porte quand même', async () => {
    const p = monterPasse({ clients: [client(ZOE, 'pro')], statut: 'en_retard' });
    p.paye('sub_m', PRO_1, 'price_p1');
    await p.passer(LE_20_AVRIL);
    expect(p.transport.posts).toEqual([{ chemin: '/subscriptions/sub_m', corps: { cancel_at_period_end: 'true' } }]);
  });

  it('🔴 la carte posée devient celle de tous ses abonnements, une fois, avant le premier ; sans carte, rien ne se crée', async () => {
    const p = monterPasse({ clients: [client(MARIE, 'solo')], lu: false });
    await p.passer();
    expect(p.transport.posts.map((x) => x.chemin)).toEqual(['/customers/cus_1', '/subscriptions']);
    expect(p.transport.posts[0]!.corps).toEqual({ 'invoice_settings[default_payment_method]': 'pm_1' });
    const sans = monterPasse({ clients: [client(MARIE, 'solo')], lu: false });
    sans.transport.abos.get('sub_a')!.default_payment_method = null;
    await sans.passer();
    expect([sans.chemins(), sans.alertes]).toEqual([[], ['agence-sans-carte:sub_a']]);
  });

  it('🔴 une carte reposée, vue chez Stripe avant son événement, devient quand même celle de tous, une seule fois', async () => {
    const p = monterPasse({ clients: [client(MARIE, 'solo')] });
    p.paye('sub_m', SOLO_1, 'price_s1');
    p.rangees[0]!.finiLe = LE_10_AVRIL;
    p.transport.abos.get('sub_a')!.status = 'canceled';
    p.transport.poser('sub_b', 'price_a', { carte: 'pm_2' });
    p.agence.lu = false;
    const posees: unknown[] = [];
    for (const _ of [1, 2, 3]) {
      await p.passer(LE_20_AVRIL);
      posees.push(...p.transport.posts.filter((x) => x.chemin === '/customers/cus_1').map((x) => x.corps));
    }
    expect(p.gestes).toEqual(['ranger sub_b']);
    expect(posees).toEqual([{ 'invoice_settings[default_payment_method]': 'pm_2' }]);
  });

  it('🔴 un impayé que Stripe abandonne finit le client ET la carte, chez lui aussi : l’agence en repose une', async () => {
    const p = monterPasse({ clients: [client(MARIE, 'solo')], lu: false });
    p.paye('sub_m', SOLO_1, 'price_s1', { statut: 'unpaid' });
    await p.passer(LE_20_AVRIL);
    expect(p.gestes).toEqual(['finir sub_m impaye', 'finir sub_a impaye']);
    expect(p.transport.resilies).toEqual(['sub_m', 'sub_a']);
    expect(p.transport.posts.filter((x) => x.chemin === '/subscriptions')).toEqual([]);
    expect(p.rangees.every((a) => a.finiLe !== null)).toBe(true);
  });

  it('🔴 un refus n’arrête pas les autres clients ; une option sans prix ici se dit, sans rien bloquer', async () => {
    const p = monterPasse({ clients: [client(MARIE, 'solo'), client(ZOE, 'pro')], options: ['widget'], objets: { 'refus:price_s1': true } });
    expect(await p.passer()).toMatchObject({ portes: 1, echecs: 1 });
    expect(p.rangees.map((a) => a.vendu)).toEqual([null, PRO_2]);
    expect(p.alertes).toEqual([`agence-facture:${T1}`, `agence-sans-prix:${T1}:widget`]);
  });

  it('🔴 un worker sans les prix de l’agence le dit dès qu’une agence est à facturer ; un abonnement de test n’est pas touché en production', async () => {
    const vides = { agence: '', solo: '', pro: '', premier: { solo: '', pro: '' }, ligne: '', options: { support: '', widget: '' } };
    const p = monterPasse({ clients: [client(MARIE, 'solo')], prix: vides });
    await p.passer();
    expect([p.chemins(), p.alertes]).toEqual([[], ['agence-non-reglee']]);
    const essai = monterPasse({ clients: [client(MARIE, 'solo')] });
    essai.rangees[0]!.livemode = false;
    await essai.passer();
    expect([essai.transport.lectures, essai.chemins()]).toEqual([0, []]);
  });

  it('une agence suspendue par son impayé est prévenue', async () => {
    const p = monterPasse();
    const prevenus: string[] = [];
    p.d.prevenirSuspension = async (t, a) => { prevenus.push(`${t}:${a}`); };
    p.d.abonnements.aligner = async () => ({ suspendues: [{ tenantId: T1, nom: 'Paul', abonnementId: 'sub_a' }], reprises: [] });
    expect((await p.passer()).suspendues).toBe(1);
    expect(prevenus).toEqual([`${T1}:sub_a`]);
  });

  /**
   * CENT JOURS D'UNE AGENCE, rejoués au hasard : clients pris, retirés, changés de formule, une passe par heure, Stripe qui facture à chaque
   * date anniversaire. Ce que chacun paie doit être ce que Julien a décidé : des mois ENTIERS, depuis son jour à lui.
   */
  it('🔴 cent jours au hasard : que des mois entiers, à la date de chacun, un seul prix normal, et personne n’est servi sans payer', () => {
    for (let graine = 1; graine <= 40; graine += 1) {
      let x = graine * 7919;
      const hasard = (n: number): number => { x = (x * 48_271) % 2_147_483_647; return x % n; };
      const etat = new Map<string, 'solo' | 'pro'>();
      const ordre: string[] = [];
      let vivants: Array<{ vendu: Extract<Vendu, { objet: 'client' }>; debut: number; fin: number | null; arrete: boolean }> = [];
      for (let h = 0; h < 2_400; h += 1) {
        // Ce que Stripe fait à l'heure dite : la première facture, un renouvellement (30 jours ici), ou la fin.
        vivants = vivants.filter((a) => {
          if (h < (a.fin ?? a.debut)) return true;
          if (a.arrete) return false;
          expect(a.fin === null || a.fin === h, 'un renouvellement à la date du client').toBe(true);
          a.fin = h + 720;
          return true;
        });
        if (hasard(60) === 0) {
          const id = [MARIE, ZOE, LEA][hasard(3)]!;
          const f = ([null, 'solo', 'pro'] as const)[hasard(3)]!;
          if (f === null) { etat.delete(id); ordre.splice(0, ordre.length, ...ordre.filter((o) => o !== id)); }
          else { etat.set(id, f); if (!ordre.includes(id)) ordre.push(id); }
        }
        const clients = ordre.map((id) => client(id, etat.get(id)!));
        const abos = vivants.map((a, i) => ({ abonnementId: String(i), livemode: true, vendu: a.vendu, nom: null, periodeFin: a.fin === null ? null : new Date(a.fin * HEURE), finPrevueLe: a.arrete ? new Date((a.fin ?? a.debut) * HEURE) : null }));
        for (const g of gestesDuCompte(vendusVoulus({ suspendue: false, clients, options: [], vivants: abos }), abos, { peutAjouter: true, maintenant: h * HEURE })) {
          if (g.type === 'creer') { vivants.push({ vendu: g.vendu as never, debut: h + 1, fin: null, arrete: false }); continue; }
          const a = vivants[Number(g.abonnement.abonnementId)]!;
          if (g.type !== 'prix') { a.arrete = g.type === 'arreter'; continue; }
          const v = g.vendu as Extract<Vendu, { objet: 'client' }>;
          // Une différence n'est due que d'un Solo DÉJÀ payé vers Pro ; une baisse n'arrive jamais avant les trois dernières heures.
          expect(g.difference).toBe(a.fin !== null && a.vendu.formule === 'solo' && v.formule === 'pro');
          if (a.vendu.formule === 'pro' && v.formule === 'solo') expect(a.fin === null || a.fin - h <= 3).toBe(true);
          a.vendu = v;
        }
        const cas = `graine ${graine}, heure ${h}`;
        expect(new Set(vivants.map((a) => a.vendu.clientId)).size, cas).toBe(vivants.length);
        expect(vivants.filter((a) => a.vendu.premier).length, cas).toBeLessThanOrEqual(1);
        for (const [id, f] of etat) {
          const a = vivants.find((v) => v.vendu.clientId === id);
          expect(a !== undefined && !a.arrete && (f === 'solo' || a.vendu.formule === 'pro'), cas).toBe(true);
        }
        for (const a of vivants) if (!etat.has(a.vendu.clientId)) expect(a.arrete, cas).toBe(true);
      }
    }
  });
});

describe('ce que la page « Facturation » montre', () => {
  const compte = (o: Partial<EtatDuCompte>): EtatDuCompte => ({ tenantId: T1, suspendue: false, options: [], clients: [], vivants: [], aRelire: false, carteNeuve: false,
    maitre: { abonnementId: 'sub_a' } as AbonnementAgence, ...o });
  const vivant = (vendu: Vendu, o: Partial<AbonnementVendu> = {}): AbonnementVendu => ({ abonnementId: cleDe(vendu), livemode: true, vendu, nom: null, periodeFin: LE_10_MAI, finPrevueLe: null, ...o });

  it('🔴 chaque client, son prix et sa date ; un client qui part reste écrit, à 0 €, jusqu’à la fin de son mois', () => {
    const m = compteDeLAgence(compte({ clients: [client(MARIE, 'solo'), client(ZOE, 'pro', true)], options: ['support'],
      vivants: [vivant(SOLO_1), vivant({ objet: 'client', clientId: LEA, formule: 'pro', premier: false }, { nom: 'Léa', finPrevueLe: LE_10_MAI })] }));
    expect(m.lignes.map((l) => [l.objet, l.nom, l.formule, l.premier, l.centimes, l.payeJusquAu, l.arretee])).toEqual([
      ['client', 'Marie', 'solo', true, 1_500, LE_10_MAI, false], ['client', 'Zoé', 'pro', false, 3_000, null, false], ['ligne', 'Zoé', null, false, 2_000, null, false],
      ['support', null, null, false, 10_000, null, false], ['client', 'Léa', 'pro', false, 0, LE_10_MAI, true],
    ]);
    expect(m.totalCentimes).toBe(16_500);
  });

  it('🔴 le premier client parti, le total compte déjà le plus ancien des autres au prix normal ; sans carte, rien ne se paie', () => {
    const m = compteDeLAgence(compte({ clients: [client(ZOE, 'pro')], vivants: [vivant(SOLO_1, { finPrevueLe: LE_10_MAI }), vivant(PRO_2)] }));
    expect(m.lignes.map((l) => [l.clientId, l.premier, l.centimes])).toEqual([[ZOE, true, 4_900], [MARIE, true, 0]]);
    expect(compteDeLAgence(compte({ maitre: null, clients: [client(MARIE, 'pro')] }))).toEqual({ totalCentimes: 0, lignes: [] });
  });
});

describe('le webhook', () => {
  const META = { tenant_id: T1, produit: PRODUIT_AGENCE };
  const ligne = (o: Partial<AbonnementAgence> = {}): AbonnementAgence => ({
    abonnementId: 'sub_a', tenantId: T1, livemode: true, statut: 'actif', vendu: null, enRetardLe: null, periodeFin: null, finPrevueLe: null, finiLe: null, finRaison: null, ...o,
  });
  function monter(o: {
    relu?: AgenceChezStripe | null; connu?: boolean; vendu?: Vendu; issue?: 'fini' | 'doublon'; ouverture?: 'ouverte' | 'existante' | 'marchand'; suspend?: boolean;
  } = {}) {
    const journal: string[] = [];
    const alertes: string[] = [];
    const relu = o.relu === undefined ? { statut: 'active', vendu: null, finPrevueLe: null } : o.relu;
    const agence: DepsTraitementAbonnements['agence'] = {
      enregistrer: async (a) => {
        journal.push(`enregistrer ${a.tenantId}${a.vendu ? ` ${cleDe(a.vendu)}` : ''}`);
        return o.issue ? { etat: o.issue } : { etat: 'enregistre', tenantId: a.tenantId, nouveau: o.connu !== true };
      },
      majStatut: async (_id, statut) => { journal.push(`statut ${statut}`); return o.connu ? ligne({ statut, enRetardLe: statut === 'en_retard' ? new Date('2027-01-01T00:00:00Z') : null }) : null; },
      noter: async () => { journal.push('noter'); return o.connu ? ligne() : null; },
      finir: async (id, raison) => { journal.push(`finir ${id} ${raison}`); return o.connu ? ligne({ statut: 'resilie', finRaison: raison, vendu: id === 'sub_a' ? null : o.vendu ?? null }) : null; },
      deLEspace: async () => ligne(),
      ouvrir: async (t) => { journal.push(`ouvrir ${t}`); return o.ouverture ?? 'ouverte'; },
      facturePayee: async (t, f) => { journal.push(`facture ${t} ${f.id} ${f.centimes}${f.objet ? ` ${f.objet} ${f.clientId} ${f.formule}` : ''}`); },
      aligner: async (t) => { journal.push(`aligner ${t}`); return { suspendues: o.suspend ? [{ tenantId: T1, nom: 'Paul', abonnementId: 'sub_a' }] : [], reprises: [] }; },
      chezStripe: async () => relu,
      resilier: async (id) => { journal.push(`resilier ${id}`); return true; },
      invalider: () => { journal.push('invalider'); },
      prevenirRefus: async (_t, f, coupure) => { journal.push(`refus ${f} ${coupure.toISOString().slice(0, 10)}`); },
      prevenirSuspension: async () => { journal.push('suspension'); },
      alerter: async (texte) => { alertes.push(texte); },
    };
    const t = creerTraitementAbonnements({
      numero: stripeNumeroInerte, pro: stripeProInerte, option: stripeOptionInerte, packsBusiness: stripePacksBusinessInerte, agence,
      paiementRefuse: async () => {}, signalerPro: async () => {}, signalerConversion: async () => {}, now: () => 1_790_000_000_000,
    });
    const envoyer = (type: string, objet: unknown) => {
      const e = { id: 'evt_1', type, livemode: true, objet };
      expect(t.concerne(e)).toBe(true);
      return t.traiter(e);
    };
    return { envoyer, journal, alertes };
  }
  const SESSION = { id: 'cs_1', mode: 'subscription', payment_status: 'no_payment_required', subscription: 'sub_a', metadata: META };
  const FACTURE = { id: 'in_1', parent: { subscription_details: { subscription: 'sub_a', metadata: META } }, lines: { data: [{ period: { end: 1_800_000_000 } }] } };
  const ABONNEMENT = { id: 'sub_a', metadata: META };
  const ACQUITTE = { issue: 'acquitte' };

  it('🔴 la carte posée (0 € ce jour-là) s’enregistre, sans personne', async () => {
    const { envoyer, journal, alertes } = monter();
    expect(await envoyer('checkout.session.completed', SESSION)).toEqual(ACQUITTE);
    expect(journal).toEqual([`enregistrer ${T1}`, `ouvrir ${T1}`, `aligner ${T1}`, 'invalider']);
    expect(alertes).toHaveLength(1);
  });

  it('une session pas encore payée n’ouvre rien', async () => {
    const { envoyer, journal } = monter();
    await envoyer('checkout.session.completed', { ...SESSION, payment_status: 'unpaid' });
    expect(journal).toEqual([]);
  });

  it('🔴 la première facture arrivée avant la session ouvre aussi l’agence', async () => {
    const { envoyer, journal } = monter();
    await envoyer('invoice.paid', FACTURE);
    expect(journal).toEqual(['statut actif', `enregistrer ${T1}`, `ouvrir ${T1}`, `aligner ${T1}`, 'invalider']);
  });

  it('🔴 un second abonnement, un fini, un espace client d’agence ou une relecture impossible : rien d’ouvert, l’équipe prévenue', async () => {
    for (const o of [{ issue: 'doublon' }, { issue: 'fini' }, { ouverture: 'marchand' }, { relu: null }] as const) {
      const { envoyer, journal, alertes } = monter(o);
      expect(await envoyer('checkout.session.completed', SESSION)).toEqual(ACQUITTE);
      expect(journal.filter((l) => l.startsWith('aligner')), JSON.stringify(o)).toEqual([]);
      expect(alertes, JSON.stringify(o)).toHaveLength(1);
    }
  });

  it('🔴 un renouvellement refusé prévient l’agence, avec la date de coupure quatorze jours plus tard', async () => {
    const { envoyer, journal } = monter({ connu: true });
    await envoyer('invoice.payment_failed', FACTURE);
    expect(journal).toEqual(['statut en_retard', 'refus in_1 2027-01-15']);
  });

  it('🔴 la facture réglée remet l’agence d’aplomb', async () => {
    const { envoyer, journal } = monter({ connu: true, ouverture: 'existante' });
    await envoyer('invoice.paid', FACTURE);
    expect(journal).toEqual(['statut actif', `ouvrir ${T1}`, `aligner ${T1}`, 'invalider']);
  });

  it('🔴 une facture payée va à l’historique de l’agence, la première comprise ; à 0 €, rien', async () => {
    for (const connu of [true, false]) {
      const { envoyer, journal } = monter({ connu });
      await envoyer('invoice.paid', { ...FACTURE, amount_paid: 7_800 });
      expect(journal.at(-1), String(connu)).toBe(`facture ${T1} in_1 7800`);
    }
    const vide = monter({ connu: true });
    await vide.envoyer('invoice.paid', { ...FACTURE, amount_paid: 0 });
    expect(vide.journal.filter((l) => l.startsWith('facture'))).toEqual([]);
  });

  it('🔴 une simple modification n’ouvre jamais une agence : seul un paiement l’enregistre', async () => {
    const { envoyer, journal } = monter({ connu: false });
    await envoyer('customer.subscription.updated', ABONNEMENT);
    expect(journal.filter((l) => l.startsWith('ouvrir') || l.startsWith('enregistrer'))).toEqual([]);
  });

  it('🔴 un impayé abandonné par Stripe est résilié chez lui, puis fini chez nous', async () => {
    const { envoyer, journal } = monter({ connu: true, relu: { statut: 'unpaid', vendu: null, finPrevueLe: null } });
    await envoyer('customer.subscription.updated', ABONNEMENT);
    expect(journal).toEqual(['resilier sub_a', 'finir sub_a impaye', `aligner ${T1}`, 'invalider']);
  });

  it('🔴 une résiliation suspend l’agence et le lui dit ; rejouée, elle ne fait plus rien', async () => {
    const premier = monter({ connu: true, suspend: true });
    await premier.envoyer('customer.subscription.deleted', ABONNEMENT);
    expect(premier.journal).toEqual(['finir sub_a resiliation', `aligner ${T1}`, 'invalider', 'suspension']);
    const rejeu = monter({ connu: false });
    await rejeu.envoyer('customer.subscription.deleted', ABONNEMENT);
    expect(rejeu.journal).toEqual(['finir sub_a resiliation']);
  });

  const CLIENT = { ...META, objet: 'client', client_id: MARIE, client_nom: 'Marie', formule: 'solo' };
  const DU_CLIENT = { ...FACTURE, amount_paid: 1_800, parent: { subscription_details: { subscription: 'sub_m', metadata: CLIENT } } };
  const VENDU = { statut: 'active', vendu: SOLO_1, finPrevueLe: null };

  it('🔴 la facture d’un client dit lequel ; arrivée avant que la passe ne range son abonnement, elle l’enregistre, sans annoncer une agence', async () => {
    const connue = monter({ connu: true, relu: VENDU });
    await connue.envoyer('invoice.paid', DU_CLIENT);
    expect(connue.journal).toEqual(['statut actif', `ouvrir ${T1}`, `aligner ${T1}`, 'invalider', `facture ${T1} in_1 1800 client ${MARIE} solo`]);
    const neuve = monter({ relu: VENDU });
    await neuve.envoyer('invoice.paid', DU_CLIENT);
    expect(neuve.journal).toContain(`enregistrer ${T1} client:${MARIE}`);
    expect(neuve.alertes).toEqual([]);
  });

  it('🔴 le client impayé que Stripe abandonne finit aussi la carte de l’agence', async () => {
    const { envoyer, journal } = monter({ connu: true, vendu: SOLO_1, relu: { ...VENDU, statut: 'unpaid' } });
    await envoyer('customer.subscription.updated', { id: 'sub_m', metadata: CLIENT });
    expect(journal).toEqual(['resilier sub_m', 'finir sub_m impaye', 'finir sub_a impaye', 'resilier sub_a', `aligner ${T1}`, 'invalider']);
  });

  it('🔴 la différence d’un passage en Pro refusée met l’agence en retard, sauf si Stripe la dit déjà réglée', async () => {
    const refusee = { ...DU_CLIENT, billing_reason: 'subscription_update' };
    const due = monter({ connu: true, relu: { ...VENDU, statut: 'past_due' } });
    await due.envoyer('invoice.payment_failed', refusee);
    expect(due.journal).toEqual(['statut en_retard', 'refus in_1 2027-01-15']);
    const reglee = monter({ connu: true, relu: VENDU });
    await reglee.envoyer('invoice.payment_failed', refusee);
    expect(reglee.journal).toEqual([]);
  });

  it('🔴 un abonnement illisible n’est ni rangé ni changé', async () => {
    const { envoyer, journal, alertes } = monter({ relu: { ...VENDU, vendu: undefined } });
    await envoyer('invoice.paid', DU_CLIENT);
    await envoyer('customer.subscription.updated', { id: 'sub_m', metadata: CLIENT });
    expect(journal.filter((l) => l.startsWith('enregistrer') || l === 'noter')).toEqual([]);
    expect(alertes).toHaveLength(1);
  });

  it('🔴 un abonnement d’agence mal formé est refusé, jamais confié au numéro', async () => {
    const { envoyer } = monter();
    expect(await envoyer('checkout.session.completed', { ...SESSION, metadata: { produit: PRODUIT_AGENCE } })).toEqual({ issue: 'illisible', domaine: 'agence' });
  });

  it('l’abonnement inerte des autres tests suffit à monter le webhook', () => {
    expect(Object.keys(stripeAgenceInerte)).toContain('ouvrir');
  });
});
