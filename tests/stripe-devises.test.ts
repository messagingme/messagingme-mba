import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import {
  creerAbonnementNumeroSeul, creerAbonnementSolo, creerSessionAbonnement, creerSessionCheckout, lireAbonnementStripe, lirePrixStripe,
  type ReponseStripe, type TransportStripe,
} from '../src/stripe/client';
import { ecartDePrix, type ArticleEnLigne } from '../src/stripe/prix';
import { ouvrirAbonnement, type DepsAbonnement } from '../src/stripe/abonnement';
import { ouvrirPro, type DepsPro } from '../src/stripe/pro';
import { changerSieges, type DepsSieges } from '../src/stripe/sieges';
import { changerPacksContacts, type DepsPacksContacts } from '../src/stripe/packs-contacts';
import { changerPacksBusiness, type DepsPacksBusiness } from '../src/stripe/packs-business';
import { changerPlaces, ouvrirOption, type DepsOptionCredit } from '../src/stripe/option-credit-whatsapp';
import { tarifDuPro, type DepsGestionPro } from '../src/stripe/gestion-pro';
import { DEVISES, TARIFS_HT, type Devise } from '../web/lib/partage/devises';

/**
 * CHAQUE PAIEMENT DIT SA DEVISE, ET VAUT LE PRIX DE LA GRILLE DANS CETTE DEVISE. Contre un transport simulé, dont les
 * réponses ont la forme que Stripe rend (épreuve du 2026-12-25) : le prix d'un abonné en livres turques se lit en euros,
 * son montant à lui n'est que dans `currency_options`, rendu seulement si on le demande.
 */
const T1 = '5f0c1e2a-8b7d-4c3e-9a1f-2d6b7e8c9f01';
const S = { cle: 'cle-factice', livemode: false, prix: { refill_5: '', refill_10: '', refill_50: '', refill_100: '' }, pageCredit: 'https://x', pageAgence: 'https://x', pageClaude: 'https://x' };

class FauxStripe implements TransportStripe {
  readonly lus: URL[] = [];
  readonly posts: Array<{ chemin: string; corps: URLSearchParams }> = [];
  constructor(private readonly objets: Record<string, unknown>, private readonly reponses: ReponseStripe[] = []) {}
  async get(url: string): Promise<ReponseStripe> {
    const u = new URL(url);
    this.lus.push(u);
    const o = structuredClone(this.objets[u.pathname.split('/').pop()!]) as Record<string, unknown> | undefined;
    if (!o) return { status: 404, json: { error: { message: 'inconnu' } } };
    // Comme Stripe : les montants des autres devises ne viennent que demandés.
    const demande = u.searchParams.get('expand[0]');
    if (demande !== 'currency_options') delete o.currency_options;
    for (const l of (o.items as { data: Array<{ price: Record<string, unknown> }> } | undefined)?.data ?? []) {
      if (demande !== 'items.data.price.currency_options') delete l.price.currency_options;
    }
    return { status: 200, json: o };
  }
  async post(url: string, corps: string): Promise<ReponseStripe> {
    this.posts.push({ chemin: new URL(url).pathname, corps: new URLSearchParams(corps) });
    return this.reponses.shift() ?? { status: 200, json: { id: 'cs_1', url: 'https://checkout.stripe.com/c/1', status: 'active' } };
  }
  async delete(): Promise<ReponseStripe> { throw new Error('non prévu'); }
}

/** Un prix comme celui de la production une fois les devises posées : l'euro au premier plan, les autres en options. */
function prixDe(article: ArticleEnLigne, periodicite: 'mois' | 'an', o: { sauf?: Devise; faux?: Partial<Record<Devise, unknown>> } = {}) {
  const montant = (d: Devise): number => (TARIFS_HT[d][article] as { mois: number; an: number })[periodicite];
  return {
    id: `price_${article}`, unit_amount: montant('eur'), currency: 'eur', tax_behavior: 'exclusive',
    recurring: { interval: periodicite === 'an' ? 'year' : 'month', interval_count: 1 },
    currency_options: Object.fromEntries(DEVISES.filter((d) => d !== o.sauf)
      .map((d) => [d, { unit_amount: montant(d), tax_behavior: 'exclusive', ...(o.faux?.[d] as object | undefined) }])),
  };
}
const ecart = (prix: unknown, article: ArticleEnLigne, periodicite: 'mois' | 'an', devise: string) =>
  ecartDePrix({ cle: S.cle, transport: new FauxStripe({ price_x: prix }) }, { prix: 'price_x', article, periodicite, devise });

describe('ecartDePrix : le prix de Stripe contre la grille', () => {
  const VENDUS: ReadonlyArray<[ArticleEnLigne, 'mois' | 'an']> = [
    ['solo', 'mois'], ['solo', 'an'], ['pro', 'mois'], ['pro', 'an'], ['siege', 'mois'], ['siege', 'an'],
    ['packContacts', 'mois'], ['packContacts', 'an'], ['numero', 'mois'], ['ligneCredit', 'mois'],
  ];

  it('🔴 dans chaque devise, le montant de la grille passe et un centime de moins est refusé', async () => {
    for (const [article, periodicite] of VENDUS) {
      for (const devise of DEVISES) {
        const nom = `${article} ${periodicite} ${devise}`;
        expect(await ecart(prixDe(article, periodicite), article, periodicite, devise), nom).toBeNull();
        const attendu = (TARIFS_HT[devise][article] as { mois: number; an: number })[periodicite];
        const faux = prixDe(article, periodicite, { faux: { [devise]: { unit_amount: attendu - 1 } } });
        if (devise === 'eur') faux.unit_amount = attendu - 1;
        expect(await ecart(faux, article, periodicite, devise), nom).toMatchObject({ attenduCentimes: attendu, luCentimes: attendu - 1, deviseVoulue: devise });
      }
    }
  });

  it('🔴 le bon montant à la mauvaise période : refusé, il se prélèverait douze fois trop souvent, ou trop peu', async () => {
    for (const recurring of [{ interval: 'month', interval_count: 1 }, { interval: 'year', interval_count: 2 }, null]) {
      expect(await ecart({ ...prixDe('pro', 'an'), recurring }, 'pro', 'an', 'try')).toMatchObject({ luCentimes: TARIFS_HT.try.pro.an });
    }
  });

  it('🔴 une devise pas posée sur ce prix : refusée, jamais le montant en euros à la place', async () => {
    expect(await ecart(prixDe('pro', 'mois', { sauf: 'gbp' }), 'pro', 'mois', 'gbp')).toMatchObject({ luCentimes: null, devise: 'eur', deviseVoulue: 'gbp' });
  });

  it('🔴 hors de l’euro, une taxe qui ne s’ajoute pas au prix est refusée ; en euros, rien ne change', async () => {
    expect(await ecart(prixDe('solo', 'mois', { faux: { usd: { tax_behavior: 'unspecified' } } }), 'solo', 'mois', 'usd')).toMatchObject({ taxe: 'unspecified' });
    expect(await ecart({ ...prixDe('solo', 'mois'), tax_behavior: 'unspecified' }, 'solo', 'mois', 'eur')).toBeNull();
  });

  it('une autre récurrence, un article sans prix à l’année, une devise hors de la grille : refusés', async () => {
    expect(await ecart(prixDe('pro', 'an'), 'pro', 'mois', 'usd')).not.toBeNull();
    expect(await ecart(prixDe('numero', 'mois'), 'numero', 'an', 'eur')).not.toBeNull();
    expect(await ecart(prixDe('pro', 'mois'), 'pro', 'mois', 'chf')).toMatchObject({ horsGrille: true });
  });

  it('en euros, la requête est celle d’avant : rien d’étendu', async () => {
    const t = new FauxStripe({ price_x: prixDe('pro', 'mois') });
    expect(await lirePrixStripe(t, { cle: S.cle, prix: 'price_x' })).toMatchObject({ montantCentimes: 4900, devise: 'eur', taxe: 'exclusive' });
    expect(t.lus[0]!.search).toBe('');
  });
});

describe('🔴 chaque création chez Stripe dit sa devise', () => {
  it('les quatre appels la portent ; une recharge dit toujours l’euro', async () => {
    const t = new FauxStripe({});
    const commun = { cle: S.cle, tenantId: T1, prix: 'price_x', customerId: 'cus_1', idempotence: 'i' };
    await creerSessionAbonnement(t, { ...commun, produit: 'pro', devise: 'try', urlSucces: 'https://x', urlAbandon: 'https://x' });
    await creerAbonnementNumeroSeul(t, { ...commun, devise: 'gbp', carte: 'pm_1' }).catch(() => undefined);
    await creerAbonnementSolo(t, { ...commun, devise: 'brl', carte: 'pm_1', periodicite: 'mois' }).catch(() => undefined);
    await creerSessionCheckout(t, { ...commun, offre: 'refill_50', urlSucces: 'https://x', urlAbandon: 'https://x' } as never);
    expect(t.posts.map((p) => [p.chemin, p.corps.get('currency')])).toEqual([
      ['/v1/checkout/sessions', 'try'], ['/v1/subscriptions', 'gbp'], ['/v1/subscriptions', 'brl'], ['/v1/checkout/sessions', 'eur'],
    ]);
  });

  /**
   * Sur un prix qui porte plusieurs devises, une création sans `currency` laisse Stripe choisir : le client lirait un prix et
   * en paierait un autre. Une création neuve ailleurs que dans `client.ts`, ou sans devise, casse ce test.
   */
  it('aucune création de paiement ou d’abonnement n’oublie sa devise', () => {
    const dossier = new URL('../src/stripe/', import.meta.url);
    const creations: string[] = [];
    for (const f of readdirSync(dossier).filter((n) => n.endsWith('.ts'))) {
      const texte = readFileSync(new URL(f, dossier), 'utf8');
      for (const m of texte.matchAll(/'\/(?:checkout\/sessions|subscriptions)', \{([\s\S]*?)\n {2}\}/g)) {
        creations.push(f);
        expect(m[1], f).toMatch(/\n {4}currency: /);
      }
    }
    expect(creations).toEqual(['client.ts', 'client.ts', 'client.ts', 'client.ts']);
  });
});

const communes = (transport: TransportStripe, devise: Devise) => ({
  stripe: { ...S, transport }, clients: { clientDe: async () => 'cus_1', retenirClient: async (_t: string, _l: boolean, c: string) => c },
  payeurAutorise: async () => true, urlConsole: 'https://console.exemple', deviseDe: async () => devise,
});
const pro = (transport: TransportStripe, devise: Devise): DepsPro => ({
  ...communes(transport, devise), prixProMois: 'price_pro', prixProAn: 'price_pro_an', prixSoloMois: 'price_solo', prixSoloAn: 'price_solo_an',
  formuleVivante: async () => null, abonnementVivant: async () => null, noterDescenteSolo: async () => null, offreDe: async () => 'base',
  remiseNumero: async () => null, filiereDe: async () => 'api',
  essai: async () => ({ ok: false, statut: 409, erreur: 'déjà pris', details: { code: 'essai_deja_pris' } }),
});

describe('ouvrir un paiement dans la devise de l’espace', () => {
  it('🔴 le Pro et le numéro, en livres turques', async () => {
    const t = new FauxStripe({ price_pro: prixDe('pro', 'mois'), price_numero: prixDe('numero', 'mois') });
    expect((await ouvrirPro(pro(t, 'try'), T1, 'mois', 'u1', 'offre')).ok).toBe(true);
    const numero: DepsAbonnement = { ...communes(t, 'try'), prixNumero: 'price_numero' };
    expect((await ouvrirAbonnement(numero, T1, 'console', 'u1')).ok).toBe(true);
    expect(t.posts.map((p) => p.corps.get('currency'))).toEqual(['try', 'try']);
  });

  it('🔴 la ligne de crédit et les premiers contacts du Business, en livres turques', async () => {
    const t = new FauxStripe({ price_ligneCredit: prixDe('ligneCredit', 'mois'), price_packContacts: prixDe('packContacts', 'mois'), sessions: { object: 'list', data: [] } });
    const verrous = { prendre: async () => ({ jeton: 'j', cles: [] }), relacher: async () => undefined };
    const ligne = {
      ...communes(t, 'try'), prixOption: 'price_ligneCredit', options: { vivante: async () => null }, offre: async () => 'pro', verrous,
      numeroAvecCarte: async () => false, optionPrenable: async () => true, formuleEnRetard: async () => false,
    } as unknown as DepsOptionCredit;
    expect((await ouvrirOption(ligne, T1, 1, 'u1')).ok).toBe(true);
    const contacts = { ...communes(t, 'try'), prixPackMois: 'price_packContacts', packs: { vivant: async () => null }, verrous } as unknown as DepsPacksBusiness;
    expect((await changerPacksBusiness(contacts, T1, { contactsInclus: 5000 }, { depuis: 0, cible: 1 }, 'u1')).ok).toBe(true);
    expect(t.posts.map((p) => p.corps.get('currency'))).toEqual(['try', 'try']);
  });

  it('🔴 la devise n’est pas encore posée chez Stripe : refus, aucune page ouverte', async () => {
    const t = new FauxStripe({ price_pro: prixDe('pro', 'mois', { sauf: 'try' }) });
    expect(await ouvrirPro(pro(t, 'try'), T1, 'mois', 'u1', 'offre')).toMatchObject({ ok: false, statut: 422, details: { code: 'prix_incoherent' } });
    expect(t.posts).toEqual([]);
  });
});

/**
 * Le câblage, lu dans le code : un `deviseDe` qui rendrait l'euro en dur passerait partout ailleurs, et prélèverait en euros
 * un client qui a lu son prix en livres.
 */
describe('le câblage de la devise', () => {
  it('🔴 les ventes, les écrans qui disent un prix, la route et le webhook lisent le même magasin', () => {
    const api = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
    expect(api).toContain('const devises = new PgDevisesStore(pool, config.DEVISES_EN_VENTE);');
    expect(api).toContain('const deviseDe = async (tenant: string): Promise<Devise> => (await devises.lire(tenant)).devise;');
    expect(api.match(/^\s+deviseDe,$/gm)).toHaveLength(7);
    expect(api.match(/\bdeviseDe:/g)).toBeNull();
    expect(api.match(/^\s+devises,$/gm)).toHaveLength(2);
    expect(api).toContain('suivreDevise: (tenantId: string, devise: Devise) => devises.suivre(tenantId, devise),');
  });
});

/** Un abonnement en livres turques comme Stripe le rend : ses lignes au prix de l'euro, la devise sur l'abonnement. */
const abonnementTry = (...lignes: Array<[ArticleEnLigne, number]>) => ({
  id: 'sub_1', status: 'active', currency: 'try', latest_invoice: 'in_1',
  items: { data: lignes.map(([article, quantity]) => ({ id: `si_${article}`, quantity, price: prixDe(article, 'mois') })) },
});

describe('un abonnement garde sa devise', () => {
  /** Tout ce que les cinq gestes lisent. L'espace, lui, est noté en euros : c'est l'abonnement qui doit décider. */
  const deps = (transport: TransportStripe) => ({
    ...communes(transport, 'eur'), prixSiegeMois: 'price_siege', prixSiegeAn: 'price_siege_an', prixPackMois: 'price_packContacts', prixPackAn: 'price_pack_an',
    prixOption: 'price_ligneCredit', proVivant: async () => ({ abonnementId: 'sub_1', periodicite: 'mois' }), membres: async () => 1, contacts: async () => 1,
    noterSieges: async () => null, noterPacks: async () => null, invalider: () => {}, alerter: async () => {}, numerosCouverts: async () => 0,
    reprendreCampagnes: async () => 0, options: { vivante: async () => ({ abonnementId: 'sub_1' }), noterPlaces: async () => null },
    packs: { vivant: async () => ({ abonnementId: 'sub_1', packs: 1 }), noterPacks: async () => null },
  });
  type Geste = [nom: string, lignes: Array<[ArticleEnLigne, number]>, ajoute: ArticleEnLigne, faire: (t: TransportStripe) => Promise<unknown>];
  const GESTES: Geste[] = [
    ['un utilisateur', [['pro', 1]], 'siege', (t) => changerSieges(deps(t) as unknown as DepsSieges, T1, { depuis: 0, cible: 1 }, 'u1')],
    ['des contacts du Pro', [['pro', 1]], 'packContacts', (t) => changerPacksContacts(deps(t) as unknown as DepsPacksContacts, T1, { depuis: 0, cible: 1 }, 'u1')],
    ['des contacts du Business', [['packContacts', 1]], 'packContacts', (t) =>
      changerPacksBusiness(deps(t) as unknown as DepsPacksBusiness, T1, { contactsInclus: 5000 }, { depuis: 1, cible: 2 }, 'u1')],
    ['un numéro sur la ligne de crédit', [['ligneCredit', 1]], 'ligneCredit', (t) => changerPlaces(deps(t) as unknown as DepsOptionCredit, T1, { depuis: 1, cible: 2 }, 'u1')],
    ['la montée du Solo au Pro', [['solo', 1]], 'pro', (t) => ouvrirPro({
      ...pro(t, 'eur'), offreDe: async () => 'solo', formuleVivante: async () => 'solo', abonnementVivant: async () => ({ abonnementId: 'sub_1', periodicite: 'mois', essaiFinLe: null }),
    }, T1, 'mois', 'u1', 'offre', 'pro')],
  ];

  it.each(GESTES)('🔴 %s : au prix de la devise de l’abonnement, sinon rien n’est prélevé', async (_nom, lignes, ajoute, faire) => {
    const applique = { status: 200, json: { ...abonnementTry(...lignes), pending_update: null, latest_invoice: { id: 'in_2', status: 'paid', hosted_invoice_url: null } } };
    const juste = new FauxStripe({ sub_1: abonnementTry(...lignes), [`price_${ajoute}`]: prixDe(ajoute, 'mois') }, [applique]);
    await faire(juste);
    expect(juste.posts).toHaveLength(1);
    // Sans son montant en livres turques, le prix est refusé, même si celui en euros est juste.
    const absent = new FauxStripe({ sub_1: abonnementTry(...lignes), [`price_${ajoute}`]: prixDe(ajoute, 'mois', { sauf: 'try' }) });
    expect(await faire(absent)).toMatchObject({ ok: false, statut: 422, details: { code: 'prix_incoherent' } });
    expect(absent.posts).toEqual([]);
  });

  it('🔴 le tarif de l’abonné se lit dans sa devise ; sans les montants étendus, il est inconnu, jamais celui de l’euro', async () => {
    const t = new FauxStripe({ sub_1: abonnementTry(['pro', 1], ['siege', 2]) });
    const d = { stripe: { ...S, transport: t }, payeurAutorise: async () => true, proVivant: async () => ({ abonnementId: 'sub_1' }), prixSiege: ['price_siege'], prixPacksContacts: [] } as unknown as DepsGestionPro;
    expect(await tarifDuPro(d, T1, 'u1')).toEqual({ ok: true, valeur: { devise: 'try', proHtCentimes: 299000, siegeHtCentimes: 89900, remise: false } });
    const sans = await lireAbonnementStripe(t, { cle: S.cle, abonnementId: 'sub_1' });
    expect(sans.lignes.map((l) => l.montantCentimes)).toEqual([null, null]);
  });
});
