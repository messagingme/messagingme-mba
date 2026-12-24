import { describe, expect, it } from 'vitest';
import { totalMensuelCentimes } from '../src/agences/prix';
import type { AbonnementAgence, AFacturer } from '../src/agences/abonnement.pg';
import { ouvrirPaiementAgence, porterLesClients, PRODUIT_AGENCE, type AgenceChezStripe, type DepsPaiementAgence, type DepsPasseAgences } from '../src/stripe/agence';
import type { ReponseStripe, TransportStripe } from '../src/stripe/client';
import { creerTraitementAbonnements, type DepsTraitementAbonnements } from '../src/stripe/traitement-abonnements';
import { stripeAgenceInerte, stripeNumeroInerte, stripeOptionInerte, stripePacksBusinessInerte, stripeProInerte } from './routes-inertes';

/**
 * L'ABONNEMENT D'UNE AGENCE (0380) : payé, il ouvre l'agence sans nous ; ses clients au numéro relié se portent sur sa facture ;
 * impayé, elle est suspendue, repayé, rouverte. Le magasin est éprouvé contre une vraie base
 * (`tests/integration/agence-abonnement.integration.test.ts`).
 */
const T1 = '5f0c1e2a-8b7d-4c3e-9a1f-2d6b7e8c9f01';
const PRIX = { agence: 'price_a', solo: 'price_s', pro: 'price_p' };
const prixStripe = (id: string, montant: number, o: Record<string, unknown> = {}) =>
  ({ id, unit_amount: montant, currency: 'eur', recurring: { interval: 'month', interval_count: 1 }, ...o });
const TARIF = { price_a: prixStripe('price_a', 15_000), price_s: prixStripe('price_s', 1_000), price_p: prixStripe('price_p', 3_000) };
type Ligne = [id: string, prix: string, quantite: number];
const abonnement = (lignes: Ligne[], statut = 'active') => ({
  id: 'sub_a', status: statut, latest_invoice: 'in_1',
  items: { data: lignes.map(([id, prix, quantity]) => ({ id, quantity, price: { id: prix, unit_amount: 1 } })) },
});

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
    // Stripe applique les lignes demandées à l'abonnement qu'il garde.
    const a = this.objets.sub_a as ReturnType<typeof abonnement>;
    for (let i = 0; champs[`items[${i}][id]`] ?? champs[`items[${i}][price]`]; i += 1) {
      const id = champs[`items[${i}][id]`];
      const quantity = Number(champs[`items[${i}][quantity]`]);
      if (id === undefined) a.items.data.push({ id: `si_${i}`, quantity, price: { id: champs[`items[${i}][price]`]!, unit_amount: 1 } });
      else if (champs[`items[${i}][deleted]`] === 'true') a.items.data = a.items.data.filter((l) => l.id !== id);
      else a.items.data.find((l) => l.id === id)!.quantity = quantity;
    }
    return { status: 200, json: a };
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

it('🔴 le total du mois : 150 €, 10 € par client en Solo, 30 € par client en Pro', () => {
  expect(totalMensuelCentimes({ solo: 0, pro: 0 })).toBe(15_000);
  expect(totalMensuelCentimes({ solo: 3, pro: 2 })).toBe(24_000);
});

describe('payer', () => {
  function monter(o: Partial<DepsPaiementAgence> = {}, objets: Record<string, unknown> = {}) {
    const transport = new FauxStripe({ ...TARIF, sessions: { object: 'list', data: [] }, ...objets });
    let tenus = 0;
    const d: DepsPaiementAgence = {
      stripe: { ...stripe(transport), prix: { refill_5: '', refill_10: '', refill_50: '', refill_100: '' }, pageCredit: 'https://c/credit' } as never,
      clients: { clientDe: async () => null, retenirClient: async (_t: string, _l: boolean, c: string) => c } as never,
      payeurAutorise: async () => true, urlConsole: 'https://console.test', prix: PRIX,
      abonnements: { deLEspace: async () => null },
      offreDe: async () => ({ offre: 'base', agence: null }),
      formulePayee: async () => false, suspendueParNous: async () => false,
      verrous: { prendre: async () => { tenus += 1; return {} as never; }, relacher: async () => { tenus -= 1; } },
      ...o,
    };
    return { d, transport, tenus: () => tenus };
  }
  const session = (t: FauxStripe) => t.posts.find((p) => p.chemin === '/checkout/sessions')?.corps;

  it('🔴 ouvre la page de Stripe au prix de l’agence, marquée pour le webhook, et rend le verrou', async () => {
    const { d, transport, tenus } = monter();
    expect(await ouvrirPaiementAgence(d, T1, 'u1')).toEqual({ ok: true, valeur: { url: 'https://checkout.stripe.com/c/1' } });
    expect(session(transport)).toMatchObject({
      'line_items[0][price]': 'price_a', 'subscription_data[metadata][produit]': PRODUIT_AGENCE, 'subscription_data[metadata][tenant_id]': T1,
      success_url: 'https://console.test/agence?paiement=recu', cancel_url: 'https://console.test/agence?paiement=abandon',
    });
    expect(tenus()).toBe(0);
  });

  const vivant = { finiLe: null } as AbonnementAgence;
  it.each<[string, Partial<DepsPaiementAgence>, string]>([
    ['l’espace du client d’une agence', { offreDe: async () => ({ offre: 'pro', agence: { role: 'marchand' } }) }, 'espace_marchand'],
    ['une agence que nous avons suspendue', { suspendueParNous: async () => true }, 'agence_suspendue'],
    ['une agence qui paie déjà', { abonnements: { deLEspace: async () => vivant } }, 'deja_agence'],
    ['une Entreprise', { offreDe: async () => ({ offre: 'entreprise', agence: null }) }, 'offre_manuelle'],
    ['un espace qui paie un Solo ou un Pro', { formulePayee: async () => true }, 'deja_abonne'],
    ['une offre sans prix posés', { prix: { agence: '', solo: '', pro: '' } }, 'agence_indisponible'],
  ])('🔴 refuse %s, sans rien créer chez Stripe', async (_nom, o, code) => {
    const { d, transport } = monter(o);
    expect(await ouvrirPaiementAgence(d, T1, 'u1')).toMatchObject({ ok: false, details: { code } });
    expect(transport.posts).toEqual([]);
  });

  it('🔴 un seul des trois prix faux chez Stripe, et rien ne se vend', async () => {
    const { d, transport } = monter({}, { price_p: prixStripe('price_p', 300) });
    expect(await ouvrirPaiementAgence(d, T1, 'u1')).toMatchObject({ ok: false, statut: 422, details: { code: 'prix_incoherent' } });
    expect(session(transport)).toBeUndefined();
  });
});

describe('porter les clients sur la facture', () => {
  async function passer(lignes: Ligne[], voulu: AFacturer['voulu'], o: { statut?: string; objets?: Record<string, unknown>; plus?: AFacturer[]; suspendues?: Array<{ tenantId: string; nom: string; abonnementId: string }> } = {}) {
    const transport = new FauxStripe({ ...TARIF, sub_a: abonnement(lignes, o.statut), ...(o.objets ?? {}) });
    const notes: unknown[] = [];
    const finis: unknown[] = [];
    const alertes: string[] = [];
    const prevenus: string[] = [];
    const d: DepsPasseAgences = {
      stripe: stripe(transport), prix: PRIX, now: () => new Date('2027-01-01T00:00:00Z'),
      abonnements: {
        aFacturer: async () => [...(o.plus ?? []), { abonnementId: 'sub_a', tenantId: T1, livemode: true, voulu }],
        noter: async (id, lu) => { notes.push([id, lu.solo, lu.pro]); return null; },
        finir: async (id, raison) => { finis.push([id, raison]); return null; },
        aligner: async () => ({ suspendues: o.suspendues ?? [], reprises: [] }),
      },
      prevenirSuspension: async (t, a) => { prevenus.push(`${t}:${a}`); },
      alerter: (cle) => { alertes.push(cle); },
    };
    const r = await porterLesClients(d);
    return { r, transport, notes, finis, alertes, prevenus };
  }
  const AGENCE: Ligne = ['si_a', 'price_a', 1];

  it('🔴 un premier client en Solo s’ajoute, au prorata sur la facture suivante, et la ligne de l’agence ne bouge pas', async () => {
    const { r, transport, notes } = await passer([AGENCE], { solo: 1, pro: 0 });
    expect(transport.posts).toEqual([{ chemin: '/subscriptions/sub_a', corps: { proration_behavior: 'create_prorations', 'items[0][price]': 'price_s', 'items[0][quantity]': '1' } }]);
    expect(notes).toEqual([['sub_a', 1, 0]]);
    expect(r).toMatchObject({ portes: 1, echecs: 0 });
  });

  it('🔴 un client passé de Solo à Pro : une ligne retirée, l’autre à la bonne quantité, d’un seul geste', async () => {
    const { transport, notes } = await passer([AGENCE, ['si_s', 'price_s', 1], ['si_p', 'price_p', 2]], { solo: 0, pro: 3 });
    expect(transport.posts.map((p) => p.corps)).toEqual([{
      proration_behavior: 'create_prorations', 'items[0][id]': 'si_s', 'items[0][deleted]': 'true', 'items[1][id]': 'si_p', 'items[1][quantity]': '3',
    }]);
    expect(notes).toEqual([['sub_a', 0, 3]]);
  });

  it('🔴 une réponse perdue ne facture pas deux fois : ce que Stripe porte déjà se note, sans rien écrire', async () => {
    const { transport, notes, r } = await passer([AGENCE, ['si_s', 'price_s', 2]], { solo: 2, pro: 0 });
    expect(transport.posts).toEqual([]);
    expect(notes).toEqual([['sub_a', 2, 0]]);
    expect(r.portes).toBe(0);
  });

  it('une ligne en double chez Stripe est retirée', async () => {
    const { transport } = await passer([AGENCE, ['si_1', 'price_s', 2], ['si_2', 'price_s', 1]], { solo: 2, pro: 0 });
    expect(transport.posts[0]!.corps).toEqual({ proration_behavior: 'create_prorations', 'items[0][id]': 'si_2', 'items[0][deleted]': 'true' });
  });

  it.each([['canceled', 'resiliation'], ['unpaid', 'impaye']])('🔴 fini chez Stripe (%s) sans que l’événement nous parvienne : fini chez nous (%s)', async (statut, raison) => {
    const { finis, transport } = await passer([AGENCE], { solo: 1, pro: 0 }, { statut });
    expect(finis).toEqual([['sub_a', raison]]);
    expect(transport.posts).toEqual([]);
    // Un impayé abandonné reste vivant chez Stripe, qui le prélèverait encore : il est résilié là-bas aussi.
    expect(transport.resilies).toEqual(statut === 'unpaid' ? ['sub_a'] : []);
  });

  it('🔴 un worker sans les prix de l’agence le dit, dès qu’une agence est à facturer', async () => {
    const alertes: string[] = [];
    const passe = (aFacturer: AFacturer[]) => porterLesClients({
      stripe: null, prix: { agence: '', solo: '', pro: '' }, prevenirSuspension: async () => {}, alerter: (cle) => { alertes.push(cle); },
      abonnements: { aFacturer: async () => aFacturer, noter: async () => null, finir: async () => null, aligner: async () => ({ suspendues: [], reprises: [] }) },
    });
    await passe([]);
    expect(alertes).toEqual([]);
    await passe([{ abonnementId: 'sub_a', tenantId: T1, livemode: true, voulu: { solo: 1, pro: 0 } }]);
    expect(alertes).toEqual(['agence-non-reglee']);
  });

  it('🔴 rien ne s’écrit sans la ligne de l’agence, ni avec un prix faux : l’équipe est prévenue', async () => {
    const sans = await passer([['si_s', 'price_s', 1]], { solo: 2, pro: 0 });
    const faux = await passer([AGENCE], { solo: 1, pro: 0 }, { objets: { price_s: prixStripe('price_s', 100_000) } });
    for (const p of [sans, faux]) {
      expect(p.transport.posts).toEqual([]);
      expect(p.notes).toEqual([]);
      expect(p.alertes).toHaveLength(1);
    }
  });

  it('🔴 l’échec d’une agence n’arrête pas les autres, et un abonnement de test n’est pas touché en production', async () => {
    const autre = { tenantId: 't2', voulu: { solo: 9, pro: 9 } };
    const { r, notes, alertes } = await passer([AGENCE], { solo: 1, pro: 0 }, {
      objets: { sub_casse: 400 },
      plus: [{ ...autre, abonnementId: 'sub_casse', livemode: true }, { ...autre, abonnementId: 'sub_test', livemode: false }],
    });
    expect(r).toMatchObject({ portes: 1, echecs: 1 });
    expect(notes).toEqual([['sub_a', 1, 0]]);
    expect(alertes).toEqual(['agence-facture:sub_casse']);
  });

  it('une agence suspendue par son impayé est prévenue', async () => {
    const { r, prevenus } = await passer([AGENCE], { solo: 0, pro: 0 }, { suspendues: [{ tenantId: T1, nom: 'Paul', abonnementId: 'sub_a' }] });
    expect(r.suspendues).toBe(1);
    expect(prevenus).toEqual([`${T1}:sub_a`]);
  });
});

describe('le webhook', () => {
  const META = { tenant_id: T1, produit: PRODUIT_AGENCE };
  const ligne = (o: Partial<AbonnementAgence> = {}): AbonnementAgence => ({
    abonnementId: 'sub_a', tenantId: T1, livemode: true, statut: 'actif', solo: 0, pro: 0, enRetardLe: null, periodeFin: null, finPrevueLe: null, finiLe: null, finRaison: null, ...o,
  });
  function monter(o: {
    relu?: AgenceChezStripe | null; connu?: boolean; issue?: 'fini' | 'doublon'; ouverture?: 'ouverte' | 'existante' | 'marchand'; suspend?: boolean;
  } = {}) {
    const journal: string[] = [];
    const alertes: string[] = [];
    const relu = o.relu === undefined ? { statut: 'active', solo: 0, pro: 0, finPrevueLe: null, lignes: [] } : o.relu;
    const agence: DepsTraitementAbonnements['agence'] = {
      enregistrer: async (a) => {
        journal.push(`enregistrer ${a.tenantId}`);
        return o.issue ? { etat: o.issue } : { etat: 'enregistre', tenantId: a.tenantId, nouveau: o.connu !== true };
      },
      majStatut: async (_id, statut) => { journal.push(`statut ${statut}`); return o.connu ? ligne({ statut, enRetardLe: statut === 'en_retard' ? new Date('2027-01-01T00:00:00Z') : null }) : null; },
      noter: async () => { journal.push('noter'); return o.connu ? ligne() : null; },
      finir: async (_id, raison) => { journal.push(`finir ${raison}`); return o.connu ? ligne({ statut: 'resilie' }) : null; },
      ouvrir: async (t) => { journal.push(`ouvrir ${t}`); return o.ouverture ?? 'ouverte'; },
      aligner: async (t) => { journal.push(`aligner ${t}`); return { suspendues: o.suspend ? [{ tenantId: T1, nom: 'Paul', abonnementId: 'sub_a' }] : [], reprises: [] }; },
      chezStripe: async () => relu,
      resilier: async () => { journal.push('resilier'); return true; },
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
  const SESSION = { id: 'cs_1', mode: 'subscription', payment_status: 'paid', subscription: 'sub_a', metadata: META };
  const FACTURE = { id: 'in_1', parent: { subscription_details: { subscription: 'sub_a', metadata: META } }, lines: { data: [{ period: { end: 1_800_000_000 } }] } };
  const ABONNEMENT = { id: 'sub_a', metadata: META };
  const ACQUITTE = { issue: 'acquitte' };

  it('🔴 le paiement ouvre l’agence, sans personne', async () => {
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

  it('🔴 une simple modification n’ouvre jamais une agence : seul un paiement l’enregistre', async () => {
    const { envoyer, journal } = monter({ connu: false });
    await envoyer('customer.subscription.updated', ABONNEMENT);
    expect(journal.filter((l) => l.startsWith('ouvrir') || l.startsWith('enregistrer'))).toEqual([]);
  });

  it('🔴 un impayé abandonné par Stripe est résilié chez lui, puis fini chez nous', async () => {
    const { envoyer, journal } = monter({ connu: true, relu: { statut: 'unpaid', solo: 0, pro: 0, finPrevueLe: null, lignes: [] } });
    await envoyer('customer.subscription.updated', ABONNEMENT);
    expect(journal).toEqual(['resilier', 'finir impaye', `aligner ${T1}`, 'invalider']);
  });

  it('🔴 une résiliation suspend l’agence et le lui dit ; rejouée, elle ne fait plus rien', async () => {
    const premier = monter({ connu: true, suspend: true });
    await premier.envoyer('customer.subscription.deleted', ABONNEMENT);
    expect(premier.journal).toEqual(['finir resiliation', `aligner ${T1}`, 'invalider', 'suspension']);
    const rejeu = monter({ connu: false });
    await rejeu.envoyer('customer.subscription.deleted', ABONNEMENT);
    expect(rejeu.journal).toEqual(['finir resiliation']);
  });

  it('🔴 un abonnement d’agence mal formé est refusé, jamais confié au numéro', async () => {
    const { envoyer } = monter();
    expect(await envoyer('checkout.session.completed', { ...SESSION, metadata: { produit: PRODUIT_AGENCE } })).toEqual({ issue: 'illisible', domaine: 'agence' });
  });

  it('l’abonnement inerte des autres tests suffit à monter le webhook', () => {
    expect(Object.keys(stripeAgenceInerte)).toContain('ouvrir');
  });
});
