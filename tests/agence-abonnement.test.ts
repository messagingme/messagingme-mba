import { describe, expect, it } from 'vitest';
import { duCeMois, moisDeLAgence, PRIX_AGENCE_HT_CENTIMES, totalMensuelCentimes } from '../src/agences/prix';
import type { AbonnementAgence, AFacturer } from '../src/agences/abonnement.pg';
import { ouvrirPaiementAgence, porterLesClients, PRODUIT_AGENCE, refusDevenirAgence, type AgenceChezStripe, type DepsPaiementAgence, type DepsPasseAgences } from '../src/stripe/agence';
import type { ReponseStripe, TransportStripe } from '../src/stripe/client';
import { creerTraitementAbonnements, type DepsTraitementAbonnements } from '../src/stripe/traitement-abonnements';
import { stripeAgenceInerte, stripeNumeroInerte, stripeOptionInerte, stripePacksBusinessInerte, stripeProInerte } from './routes-inertes';

/**
 * L'ABONNEMENT D'UNE AGENCE (0380) : à 0 €, il porte sa carte ; ses clients au numéro relié se portent sur sa facture, le premier au
 * prix normal ; impayé, elle est suspendue, repayé, rouverte. Le magasin est éprouvé contre une vraie base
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
const voulus = (premier: AFacturer['voulu']['premier'], solo = 0, pro = 0, options: AFacturer['voulu']['options'] = [], lignes = 0): AFacturer['voulu'] => ({ premier, solo, pro, lignes, options });
type Ligne = [id: string, prix: string, quantite: number];
/** Le mois payé court jusqu'au 31 janvier ; la passe tourne le 1er, ou le dernier jour. */
const FIN_DU_MOIS = new Date('2027-01-31T12:00:00Z');
const DERNIER_JOUR = new Date('2027-01-30T18:00:00Z');
const abonnement = (lignes: Ligne[], statut = 'active') => ({
  id: 'sub_a', status: statut, latest_invoice: 'in_1',
  items: { data: lignes.map(([id, prix, quantity]) => ({ id, quantity, current_period_end: FIN_DU_MOIS.getTime() / 1000, price: { id: prix, unit_amount: 1 } })) },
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
      if (id === undefined) a.items.data.push({ id: `si_${i}`, quantity, current_period_end: FIN_DU_MOIS.getTime() / 1000, price: { id: champs[`items[${i}][price]`]!, unit_amount: 1 } });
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

it('🔴 le total du mois : rien sans client, le premier au prix normal (15 ou 49 €), les suivants à 10 et 30 €', () => {
  expect(totalMensuelCentimes(voulus(null))).toBe(0);
  expect(totalMensuelCentimes(voulus('solo'))).toBe(1_500);
  expect(totalMensuelCentimes(voulus('pro', 3, 2))).toBe(13_900);
});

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

describe('porter les clients sur la facture', () => {
  async function passer(lignes: Ligne[], voulu: AFacturer['voulu'], o: { statut?: string; le?: Date; objets?: Record<string, unknown>; plus?: AFacturer[]; suspendues?: Array<{ tenantId: string; nom: string; abonnementId: string }>; lignesDuMois?: number } = {}) {
    const transport = new FauxStripe({ ...TARIF, sub_a: abonnement(lignes, o.statut), ...(o.objets ?? {}) });
    const notes: unknown[] = [];
    const finis: unknown[] = [];
    const alertes: string[] = [];
    const prevenus: string[] = [];
    const d: DepsPasseAgences = {
      stripe: stripe(transport), prix: PRIX, now: () => o.le ?? new Date('2027-01-01T00:00:00Z'),
      abonnements: {
        aFacturer: async () => [...(o.plus ?? []), { abonnementId: 'sub_a', tenantId: T1, livemode: true, voulu, lignesDuMois: o.lignesDuMois ?? voulu.lignes }],
        noter: async (id, lu) => { notes.push([id, lu.premier, lu.solo, lu.pro]); return null; },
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

  it('🔴 un premier client en Solo s’ajoute au prix normal, au prorata sur la facture suivante, et la ligne de l’agence ne bouge pas', async () => {
    const { r, transport, notes } = await passer([AGENCE], voulus('solo'));
    expect(transport.posts).toEqual([{ chemin: '/subscriptions/sub_a', corps: { proration_behavior: 'create_prorations', 'items[0][price]': 'price_s1', 'items[0][quantity]': '1' } }]);
    expect(notes).toEqual([['sub_a', 'solo', 0, 0]]);
    expect(r).toMatchObject({ portes: 1, echecs: 0 });
  });

  it('🔴 le deuxième client s’ajoute au tarif agence, et le premier garde sa ligne', async () => {
    const { transport, notes } = await passer([AGENCE, ['si_1', 'price_p1', 1]], voulus('pro', 0, 1));
    expect(transport.posts.map((p) => p.corps)).toEqual([{ proration_behavior: 'create_prorations', 'items[0][price]': 'price_p', 'items[0][quantity]': '1' }]);
    expect(notes).toEqual([['sub_a', 'pro', 0, 1]]);
  });

  it('🔴 le premier parti, le suivant prend sa place au prix normal le mois d’après : jamais deux prix normaux', async () => {
    const { transport, notes } = await passer([AGENCE, ['si_1', 'price_s1', 1], ['si_p', 'price_p', 1]], voulus('pro'), { le: DERNIER_JOUR });
    expect(transport.posts.map((p) => p.corps)).toEqual([{
      proration_behavior: 'none', 'items[0][id]': 'si_1', 'items[0][deleted]': 'true', 'items[1][price]': 'price_p1', 'items[1][quantity]': '1',
      'items[2][id]': 'si_p', 'items[2][deleted]': 'true',
    }]);
    expect(notes).toEqual([['sub_a', 'pro', 0, 0]]);
  });

  it('🔴 un client passé de Solo à Pro : une ligne retirée, l’autre à la bonne quantité, d’un seul geste', async () => {
    const { transport, notes } = await passer([AGENCE, ['si_1', 'price_p1', 1], ['si_s', 'price_s', 1], ['si_p', 'price_p', 2]], voulus('pro', 0, 3));
    expect(transport.posts.map((p) => p.corps)).toEqual([{
      proration_behavior: 'create_prorations', 'items[0][id]': 'si_s', 'items[0][deleted]': 'true', 'items[1][id]': 'si_p', 'items[1][quantity]': '3',
    }]);
    expect(notes).toEqual([['sub_a', 'pro', 0, 3]]);
  });

  it.each([
    ['un client retiré', voulus('pro', 0, 1), { 'items[0][id]': 'si_p', 'items[0][quantity]': '1' }],
    ['un client passé de Pro à Solo', voulus('pro', 1, 1), { 'items[0][price]': 'price_s', 'items[0][quantity]': '1', 'items[1][id]': 'si_p', 'items[1][quantity]': '1' }],
    ['le dernier client parti', voulus(null), { 'items[0][id]': 'si_1', 'items[0][deleted]': 'true', 'items[1][id]': 'si_p', 'items[1][deleted]': 'true' }],
  ])('🔴 un mois entamé est dû : %s se porte le dernier jour, sans avoir', async (_quoi, voulu, lignes) => {
    const payees: Ligne[] = [AGENCE, ['si_1', 'price_p1', 1], ['si_p', 'price_p', 2]];
    const avant = await passer(payees, voulu);
    expect(avant.transport.posts).toEqual([]);
    expect(avant.notes).toEqual([['sub_a', 'pro', 0, 2]]);
    const { transport } = await passer(payees, voulu, { le: DERNIER_JOUR });
    expect(transport.posts.map((p) => p.corps)).toEqual([{ proration_behavior: 'none', ...lignes }]);
  });

  it('🔴 un client parti puis revenu dans le mois ne paie pas deux fois, même seul client de l’agence', async () => {
    const payees: Ligne[] = [AGENCE, ['si_1', 'price_p1', 1]];
    const parti = await passer(payees, voulus(null), { le: new Date('2027-01-10T00:00:00Z') });
    expect(parti.transport.posts).toEqual([]);
    const revenu = await passer((parti.transport.objets.sub_a as ReturnType<typeof abonnement>).items.data.map((l): Ligne => [l.id, l.price.id, l.quantity]), voulus('pro'), { le: new Date('2027-01-12T00:00:00Z') });
    expect(revenu.transport.posts).toEqual([]);
  });

  it('🔴 un départ et un ajout ensemble : l’ajout seul, sans rien rendre ; la baisse attend le dernier jour', async () => {
    // Le premier (Pro) s'en va, deux clients en Solo arrivent : une place payée se reprend, une seule est neuve.
    const lignes: Ligne[] = [AGENCE, ['si_1', 'price_p1', 1], ['si_s', 'price_s', 1]];
    const { transport } = await passer(lignes, voulus('solo', 2), { le: DERNIER_JOUR });
    expect(transport.posts.map((p) => p.corps)).toEqual([{ proration_behavior: 'create_prorations', 'items[0][id]': 'si_s', 'items[0][quantity]': '2' }]);
  });

  it('🔴 une option prise s’ajoute tout de suite, sans toucher aux clients ; arrêtée, elle reste jusqu’au dernier jour du mois payé', async () => {
    const clients: Ligne[] = [AGENCE, ['si_1', 'price_p1', 1]];
    const prise = await passer(clients, voulus('pro', 0, 0, ['support']));
    expect(prise.transport.posts.map((p) => p.corps)).toEqual([{ proration_behavior: 'create_prorations', 'items[0][price]': 'price_sup', 'items[0][quantity]': '1' }]);
    const payees: Ligne[] = [...clients, ['si_o', 'price_sup', 1]];
    expect((await passer(payees, voulus('pro'))).transport.posts).toEqual([]);
    const fin = await passer(payees, voulus('pro'), { le: DERNIER_JOUR });
    expect(fin.transport.posts.map((p) => p.corps)).toEqual([{ proration_behavior: 'none', 'items[0][id]': 'si_o', 'items[0][deleted]': 'true' }]);
  });

  it('🔴 une option dont le prix manque ici ne se facture pas, l’équipe est prévenue, et les clients se facturent quand même', async () => {
    const { transport, alertes } = await passer([AGENCE], voulus('solo', 0, 0, ['widget']));
    expect(transport.posts.map((p) => p.corps)).toEqual([{ proration_behavior: 'create_prorations', 'items[0][price]': 'price_s1', 'items[0][quantity]': '1' }]);
    expect(alertes).toEqual(['agence-option-sans-prix:sub_a']);
  });

  it('🔴 la ligne de crédit d’un client s’ajoute à 20 €, sans toucher aux clients ; arrêtée, elle reste jusqu’au dernier jour du mois payé', async () => {
    const clients: Ligne[] = [AGENCE, ['si_1', 'price_p1', 1], ['si_p', 'price_p', 1]];
    const prise = await passer(clients, voulus('pro', 0, 1, [], 1));
    expect(prise.transport.posts.map((p) => p.corps)).toEqual([{ proration_behavior: 'create_prorations', 'items[0][price]': 'price_l', 'items[0][quantity]': '1' }]);
    const payees: Ligne[] = [...clients, ['si_l', 'price_l', 2]];
    expect((await passer(payees, voulus('pro', 0, 1, [], 1))).transport.posts).toEqual([]);
    const fin = await passer(payees, voulus('pro', 0, 1, [], 1), { le: DERNIER_JOUR });
    expect(fin.transport.posts.map((p) => p.corps)).toEqual([{ proration_behavior: 'none', 'items[0][id]': 'si_l', 'items[0][quantity]': '1' }]);
  });

  it('🔴 une ligne arrêtée sert encore ce mois-ci : celle d’un autre client se paie en plus, et le dernier jour ne la refacture pas', async () => {
    const payees: Ligne[] = [AGENCE, ['si_1', 'price_p1', 1], ['si_p', 'price_p', 1], ['si_l', 'price_l', 1]];
    const voulu = voulus('pro', 0, 1, [], 1);
    const deux = await passer(payees, voulu, { lignesDuMois: 2 });
    expect(deux.transport.posts.map((p) => p.corps)).toEqual([{ proration_behavior: 'create_prorations', 'items[0][id]': 'si_l', 'items[0][quantity]': '2' }]);
    // La baisse est portée, l'arrêtée court encore quelques heures.
    expect((await passer(payees, voulu, { lignesDuMois: 2, le: DERNIER_JOUR })).transport.posts).toEqual([]);
  });

  it('🔴 le mois dû ne baisse jamais, couvre toujours les clients présents, et ne se paie qu’une fois', () => {
    const options = [[], ['support'], ['widget'], ['support', 'widget']] as AFacturer['voulu']['options'][];
    const etats = [0, 1].flatMap((lignes) => options.flatMap((o) => (['solo', 'pro', null] as const).flatMap((premier) => (premier === null ? [voulus(null, 0, 0, o, lignes)]
      : [0, 1, 2].flatMap((solo) => [0, 1].map((pro) => voulus(premier, solo, pro, o, lignes)))))));
    const pros = (q: AFacturer['voulu']) => q.pro + Number(q.premier === 'pro');
    const tous = (q: AFacturer['voulu']) => q.solo + q.pro + Number(q.premier !== null);
    for (const paye of etats) {
      for (const voulu of etats) {
        const du = duCeMois(paye, voulu);
        const cas = JSON.stringify({ paye, voulu, du });
        expect(Math.min(du.solo, du.pro), cas).toBeGreaterThanOrEqual(0);
        expect(pros(du), cas).toBe(Math.max(pros(paye), pros(voulu)));
        expect(tous(du), cas).toBe(Math.max(tous(paye), tous(voulu)));
        expect(du.lignes, cas).toBe(Math.max(paye.lignes, voulu.lignes));
        expect(new Set(du.options), cas).toEqual(new Set([...paye.options, ...voulu.options]));
        expect(du === paye || totalMensuelCentimes(du) > totalMensuelCentimes(paye), cas).toBe(true);
        expect(duCeMois(du, voulu), cas).toBe(du);
        expect(duCeMois(du, paye), cas).toBe(du);
      }
    }
  });

  it('🔴 le mois affiché est celui qui se facture : ses lignes en font toujours le total, sans place libre négative', () => {
    const client = (id: number, formule: 'solo' | 'pro', premier: boolean) => ({ id: String(id), nom: String(id), formule, premier, depuis: new Date(id), ligne: formule === 'pro' && id % 2 === 0 });
    const listes = [[]] as ReturnType<typeof client>[][];
    for (const formules of ['s', 'p', 'ss', 'sp', 'ps', 'pp', 'ssp', 'psp', 'ppp']) listes.push([...formules].map((f, i) => client(i, f === 's' ? 'solo' : 'pro', i === 0)));
    for (const paye of [voulus(null), voulus('solo'), voulus('pro'), voulus('solo', 0, 1), voulus('pro', 2), voulus('solo', 1, 1, ['support']), voulus('pro', 0, 1, [], 2)]) {
      for (const presents of listes) {
        for (const options of [[], ['widget']] as AFacturer['voulu']['options'][]) {
          const m = moisDeLAgence(paye, presents, options);
          const cas = JSON.stringify({ paye, presents, options, m });
          expect(m.libreCentimes, cas).toBeGreaterThanOrEqual(0);
          expect(m.clients.filter((c) => c.premier).length, cas).toBeLessThanOrEqual(1);
          expect(m.lignesFinies, cas).toBeGreaterThanOrEqual(0);
          const lignes = (m.lignesFinies + m.clients.filter((c) => c.ligne).length) * PRIX_AGENCE_HT_CENTIMES.ligne;
          const dues = new Set([...paye.options, ...options]);
          expect(m.clients.reduce((n, c) => n + c.centimes, 0) + m.libreCentimes + lignes + [...dues].reduce((n, o) => n + PRIX_AGENCE_HT_CENTIMES.options[o], 0), cas).toBe(m.totalCentimes);
        }
      }
    }
    // Le premier, en Solo, s'arrête : celui en Pro reste à 30 € jusqu'à la prochaine facture, et le mois à 45 €.
    expect(moisDeLAgence(voulus('solo', 0, 1), [client(3, 'pro', true)], [])).toMatchObject({ totalCentimes: 4_500, libreCentimes: 1_500, clients: [{ premier: false, centimes: 3_000 }] });
  });

  it('🔴 une ligne que ce worker ne connaît pas se paie sans se voir : l’équipe est prévenue, rien n’y touche', async () => {
    const { transport, alertes } = await passer([AGENCE, ['si_1', 'price_p1', 1], ['si_v', 'price_retire', 1]], voulus('pro'));
    expect(transport.posts).toEqual([]);
    expect(alertes).toEqual(['agence-ligne-inconnue:sub_a']);
  });

  it('🔴 une réponse perdue ne facture pas deux fois : ce que Stripe porte déjà se note, sans rien écrire', async () => {
    const { transport, notes, r } = await passer([AGENCE, ['si_1', 'price_s1', 1], ['si_s', 'price_s', 2]], voulus('solo', 2));
    expect(transport.posts).toEqual([]);
    expect(notes).toEqual([['sub_a', 'solo', 2, 0]]);
    expect(r.portes).toBe(0);
  });

  it('une ligne en double chez Stripe est retirée', async () => {
    const { transport } = await passer([AGENCE, ['si_1', 'price_s', 2], ['si_2', 'price_s', 1]], voulus(null, 2), { le: DERNIER_JOUR });
    expect(transport.posts[0]!.corps).toEqual({ proration_behavior: 'none', 'items[0][id]': 'si_2', 'items[0][deleted]': 'true' });
  });

  it.each([['canceled', 'resiliation'], ['unpaid', 'impaye']])('🔴 fini chez Stripe (%s) sans que l’événement nous parvienne : fini chez nous (%s)', async (statut, raison) => {
    const { finis, transport } = await passer([AGENCE], voulus('solo'), { statut });
    expect(finis).toEqual([['sub_a', raison]]);
    expect(transport.posts).toEqual([]);
    // Un impayé abandonné reste vivant chez Stripe, qui le prélèverait encore : il est résilié là-bas aussi.
    expect(transport.resilies).toEqual(statut === 'unpaid' ? ['sub_a'] : []);
  });

  it('🔴 un worker sans les prix de l’agence le dit, dès qu’une agence est à facturer', async () => {
    const alertes: string[] = [];
    const passe = (aFacturer: AFacturer[]) => porterLesClients({
      stripe: null, prix: { agence: '', solo: '', pro: '', premier: { solo: '', pro: '' }, ligne: '', options: { support: '', widget: '' } }, prevenirSuspension: async () => {}, alerter: (cle) => { alertes.push(cle); },
      abonnements: { aFacturer: async () => aFacturer, noter: async () => null, finir: async () => null, aligner: async () => ({ suspendues: [], reprises: [] }) },
    });
    await passe([]);
    expect(alertes).toEqual([]);
    await passe([{ abonnementId: 'sub_a', tenantId: T1, livemode: true, lignesDuMois: 0, voulu: voulus('solo') }]);
    expect(alertes).toEqual(['agence-non-reglee']);
  });

  it('🔴 rien ne s’écrit sans la ligne de l’agence, ni avec un prix faux : l’équipe est prévenue', async () => {
    const sans = await passer([['si_s', 'price_s', 1]], voulus(null, 2));
    const faux = await passer([AGENCE], voulus('solo', 1), { objets: { price_s: prixStripe('price_s', 100_000) } });
    for (const p of [sans, faux]) {
      expect(p.transport.posts).toEqual([]);
      expect(p.notes).toEqual([]);
      expect(p.alertes).toHaveLength(1);
    }
  });

  it('🔴 l’échec d’une agence n’arrête pas les autres, et un abonnement de test n’est pas touché en production', async () => {
    const autre = { tenantId: 't2', lignesDuMois: 0, voulu: voulus('pro', 9, 9) };
    const { r, notes, alertes } = await passer([AGENCE], voulus('solo'), {
      objets: { sub_casse: 400 },
      plus: [{ ...autre, abonnementId: 'sub_casse', livemode: true }, { ...autre, abonnementId: 'sub_test', livemode: false }],
    });
    expect(r).toMatchObject({ portes: 1, echecs: 1 });
    expect(notes).toEqual([['sub_a', 'solo', 0, 0]]);
    expect(alertes).toEqual(['agence-facture:sub_casse']);
  });

  it('une agence suspendue par son impayé est prévenue', async () => {
    const { r, prevenus } = await passer([AGENCE], voulus(null), { suspendues: [{ tenantId: T1, nom: 'Paul', abonnementId: 'sub_a' }] });
    expect(r.suspendues).toBe(1);
    expect(prevenus).toEqual([`${T1}:sub_a`]);
  });
});

describe('le webhook', () => {
  const META = { tenant_id: T1, produit: PRODUIT_AGENCE };
  const ligne = (o: Partial<AbonnementAgence> = {}): AbonnementAgence => ({
    abonnementId: 'sub_a', tenantId: T1, livemode: true, statut: 'actif', premier: null, solo: 0, pro: 0, lignes: 0, options: [], enRetardLe: null, periodeFin: null, finPrevueLe: null, finiLe: null, finRaison: null, ...o,
  });
  function monter(o: {
    relu?: AgenceChezStripe | null; connu?: boolean; issue?: 'fini' | 'doublon'; ouverture?: 'ouverte' | 'existante' | 'marchand'; suspend?: boolean;
  } = {}) {
    const journal: string[] = [];
    const alertes: string[] = [];
    const relu = o.relu === undefined ? { statut: 'active', premier: null, solo: 0, pro: 0, lignes: 0, options: [], finPrevueLe: null, periodeFin: null, detail: [] } : o.relu;
    const agence: DepsTraitementAbonnements['agence'] = {
      enregistrer: async (a) => {
        journal.push(`enregistrer ${a.tenantId}`);
        return o.issue ? { etat: o.issue } : { etat: 'enregistre', tenantId: a.tenantId, nouveau: o.connu !== true };
      },
      majStatut: async (_id, statut) => { journal.push(`statut ${statut}`); return o.connu ? ligne({ statut, enRetardLe: statut === 'en_retard' ? new Date('2027-01-01T00:00:00Z') : null }) : null; },
      noter: async () => { journal.push('noter'); return o.connu ? ligne() : null; },
      finir: async (_id, raison) => { journal.push(`finir ${raison}`); return o.connu ? ligne({ statut: 'resilie' }) : null; },
      ouvrir: async (t) => { journal.push(`ouvrir ${t}`); return o.ouverture ?? 'ouverte'; },
      facturePayee: async (t, f) => { journal.push(`facture ${t} ${f.id} ${f.centimes}`); },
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
    const { envoyer, journal } = monter({ connu: true, relu: { statut: 'unpaid', premier: null, solo: 0, pro: 0, lignes: 0, options: [], finPrevueLe: null, periodeFin: null, detail: [] } });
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
