import { beforeAll, describe, it, expect, vi } from 'vitest';
import { signSession } from '../src/auth/token';
import { cibleDeLEcriture } from '../src/csm/console/cibles';
import { creerExecuteurCsm } from '../src/csm/console/executeur';
import { pageStripeDeLEcriture } from '../src/csm/console/page-stripe';
import type { DepsMcp } from '../src/mcp/outils';
import { traiterMessage } from '../src/mcp/serveur';
import { accepter, proposer, reprendre } from '../src/mise-en-ligne/mise-en-ligne';
import type { AgenceDeLEspace } from '../src/offres/offre.pg';
import { DROITS, type FormulePayee, type Offre } from '../src/offres/offres';
import type { VueOffre } from '../src/offres/vue';
import { buildServer } from '../src/server';
import type { ReponseStripe, TransportStripe } from '../src/stripe/client';
import { CHANGEMENT_AU_CLIC, jugerChangementDeFormule, ouvrirPro, type DepsPro, type PeriodicitePro } from '../src/stripe/pro';
import { TARIFS_HT, type Devise } from '../web/lib/partage/devises';
import { FakeQueue } from './fake-queue';
import { ADMIN, CSM, T, monter } from './mise-en-ligne-fixtures';
import { envoisAuOuiInertes } from './routes-inertes';

/**
 * 🔴 CHANGER DE FORMULE DEPUIS UNE IA ATTEND LE CLIC D'UN ADMINISTRATEUR (Julien, 2026-12-28), de bout en bout : l'outil
 * `subscribe_pro` par `/mcp` et par le CSM de la console, le bouton, le clic, et le VRAI `ouvrirPro` devant un faux Stripe qui
 * garde son état. Aucun achat ne part d'une IA sans ce clic ou sans la page de paiement.
 *
 * Le faux Stripe est sévère exprès : toute écriture qui porte une clé d'idempotence neuve DÉBITE, même si le prix était déjà
 * celui du Pro. Un seul débit se prouve donc par ce que NOUS envoyons, pas par ce que Stripe aurait la bonté d'ignorer.
 */
const ECHEANCE = '2027-01-08T10:00:00.000Z';
const FIN_S = Date.parse(ECHEANCE) / 1000;
const FACTURE = 'https://invoice.stripe.com/i/in_attente';
const PAIEMENT = 'https://checkout.stripe.com/c/pay/cs_1';
const PORTAIL = 'https://billing.stripe.com/p/session/bps_1';

type Humeur = 'paye' | 'attente' | 'refuse' | 'panne' | 'reponse_perdue' | 'muet';
class StripeVivant implements TransportStripe {
  prix = 'price_solo_mois';
  facture = 'in_0';
  devise: Devise = 'eur';
  finDePeriode = false;
  finDatee = false;
  humeur: Humeur = 'paye';
  /** La lecture en panne : Stripe ne répond pas aux GET. */
  lectureMuette = false;
  /** Un tarif posé de travers chez Stripe. */
  tarifFaux = false;
  readonly posts: Array<{ url: string; corps: Record<string, string>; cle: string }> = [];
  readonly debits: string[] = [];
  private readonly rejouees = new Map<string, ReponseStripe>();

  private abonnement(pending = false): ReponseStripe {
    return { status: 200, json: {
      id: 'sub_A', status: 'active', currency: this.devise, cancel_at_period_end: this.finDePeriode,
      cancel_at: this.finDatee ? FIN_S : null, latest_invoice: pending ? { id: this.facture, hosted_invoice_url: FACTURE } : this.facture,
      pending_update: pending ? { expires_at: FIN_S } : null,
      items: { data: [{ id: 'si_1', quantity: 1, current_period_end: FIN_S, price: { id: this.prix, unit_amount: 1500, currency: 'eur' } }] },
    } };
  }

  async post(url: string, texte: string, entetes: Record<string, string>): Promise<ReponseStripe> {
    const corps = Object.fromEntries(new URLSearchParams(texte));
    const cle = entetes['idempotency-key'] ?? '';
    this.posts.push({ url, corps, cle });
    // Les pages de Stripe (un paiement, le portail) : la personne y paie elle-même.
    if (url.endsWith('/checkout/sessions')) return { status: 200, json: { id: 'cs_1', url: PAIEMENT } };
    if (url.endsWith('/billing_portal/sessions')) return { status: 200, json: { id: 'bps_1', url: PORTAIL } };
    if (!url.endsWith('/subscriptions/sub_A')) throw new Error(`écriture inattendue chez Stripe : ${url}`);
    // Laisse passer l'autre clic avant de répondre : deux clics simultanés lisent le même état de départ.
    await new Promise((r) => setTimeout(r, 1));
    const rejouee = this.rejouees.get(cle);
    if (rejouee) return rejouee;
    if (this.humeur === 'muet') throw new Error('ETIMEDOUT');
    // Une ERREUR s'enregistre sous sa clé, comme une réussite, et se rejoue au moins 24 heures (docs.stripe.com/api/idempotent_requests).
    if (this.humeur === 'refuse' || this.humeur === 'panne') {
      const erreur: ReponseStripe = this.humeur === 'panne' ? { status: 500, json: { error: { type: 'api_error', message: 'Internal error' } } }
        : { status: 402, json: { error: { type: 'card_error', code: 'card_declined', message: 'Your card was declined.' } } };
      this.rejouees.set(cle, erreur);
      return erreur;
    }
    const nouveau = corps['items[0][price]'];
    let r: ReponseStripe;
    if (nouveau !== undefined) {
      this.facture = `in_${this.posts.length}`;
      if (this.humeur === 'attente') r = this.abonnement(true);
      else {
        this.debits.push(`${this.prix}->${nouveau}`);
        this.prix = nouveau;
        if (corps.cancel_at_period_end === 'false') this.finDePeriode = false;
        r = this.abonnement();
      }
    } else {
      this.finDePeriode = corps.cancel_at_period_end === 'true';
      r = this.abonnement();
    }
    this.rejouees.set(cle, r);
    if (this.humeur === 'reponse_perdue') throw new Error('ETIMEDOUT');
    return r;
  }

  async get(url: string): Promise<ReponseStripe> {
    if (this.lectureMuette) throw new Error('ETIMEDOUT');
    if (url.includes('/subscriptions/')) return this.abonnement();
    const m = /\/prices\/price_(solo|pro)_(mois|an)/.exec(url);
    if (!m) throw new Error(`lecture inattendue chez Stripe : ${url}`);
    const [formule, periodicite] = [m[1] as FormulePayee, m[2] as PeriodicitePro];
    const montant = (d: Devise): number => TARIFS_HT[d][formule][periodicite] + (this.tarifFaux ? 100 : 0);
    return { status: 200, json: {
      id: `price_${formule}_${periodicite}`, unit_amount: montant('eur'), currency: 'eur', recurring: { interval: periodicite === 'an' ? 'year' : 'month', interval_count: 1 },
      currency_options: Object.fromEntries((['eur', 'try'] as const).map((d) => [d, { unit_amount: montant(d), tax_behavior: 'exclusive' }])),
    } };
  }

  async delete(): Promise<ReponseStripe> { throw new Error('arrêt d’abonnement inattendu'); }
}

/** L'espace en base : ce que le webhook de Stripe y a écrit. */
interface Base {
  formule: FormulePayee | null; offre: Offre; periodicite: PeriodicitePro; essaiFinLe: Date | null; finPrevueLe: string | null; descenteSolo: boolean;
  numero: 'rendu' | 'facture' | null; agence: AgenceDeLEspace; filiere: 'api' | 'application'; payeurs: Set<string> | null; prixVides: boolean;
}

function espace(regler: (b: Base, s: StripeVivant) => void = () => {}) {
  const s = new StripeVivant();
  const b: Base = {
    formule: 'solo', offre: 'solo', periodicite: 'mois', essaiFinLe: null, finPrevueLe: null, descenteSolo: false, numero: null, agence: null,
    filiere: 'api', payeurs: null, prixVides: false,
  };
  regler(b, s);
  const payeurs: string[] = [];
  const d: DepsPro = {
    stripe: { cle: 'rk_test_fausse', livemode: false, prix: { refill_5: '', refill_10: '', refill_50: '', refill_100: '' }, transport: s, pageCredit: 'https://x', pageAgence: 'https://x', pageClaude: 'https://x' },
    prixProMois: b.prixVides ? '' : 'price_pro_mois', prixProAn: b.prixVides ? '' : 'price_pro_an',
    prixSoloMois: b.prixVides ? '' : 'price_solo_mois', prixSoloAn: b.prixVides ? '' : 'price_solo_an',
    urlConsole: 'https://console.exemple', deviseDe: async () => s.devise,
    clients: { clientDe: async () => 'cus_1', retenirClient: async (_t, _l, c) => c },
    payeurAutorise: async (p) => { payeurs.push(p); return b.payeurs === null || b.payeurs.has(p); },
    formuleVivante: async () => b.formule,
    abonnementVivant: async () => (b.formule === null ? null : { abonnementId: 'sub_A', periodicite: b.periodicite, essaiFinLe: b.essaiFinLe }),
    noterDescenteSolo: async (_t, v) => { b.descenteSolo = v; return null; },
    offreDe: async () => b.offre,
    remiseNumero: async () => null, filiereDe: async () => b.filiere,
    essai: async () => ({ ok: false, statut: 409, erreur: 'essai déjà pris', details: { code: 'essai_deja_pris' } }),
  };
  const vue = async (): Promise<VueOffre> => ({
    offre: b.offre, devise: { code: s.devise, figee: true, enVente: ['eur', 'try'] }, essai: { formule: null },
    suiteDuNumero: b.numero === null ? null : { finPrevueLe: null, rendreNumero: b.numero === 'rendu' },
    abonnement: b.formule === null ? null : {
      statut: 'actif', formule: b.formule, descenteSolo: b.descenteSolo, periodicite: b.periodicite,
      prochaineEcheanceLe: b.finPrevueLe === null ? ECHEANCE : null, finPrevueLe: b.finPrevueLe, essaiFinLe: null,
    },
  }) as unknown as VueOffre;
  const m = monter({
    offre: b.offre,
    envois: { ...envoisAuOuiInertes, offre: {
      ...envoisAuOuiInertes.offre, vue,
      formule: {
        juger: (t, vers, p) => jugerChangementDeFormule(d, t, p, vers),
        changer: (t, vers, p, payeur) => ouvrirPro(d, t, p, payeur, 'oui', vers),
      },
    } },
  });
  const offres = { offreDe: async () => ({ offre: b.offre, droits: DROITS[b.offre], retourEnBaseLe: null, agence: b.agence }) };
  m.deps.repondeur = { ...m.deps.repondeur, offres };
  /** Le webhook de Stripe : la base prend l'état de l'abonnement. */
  const webhook = (): void => {
    b.formule = s.prix.startsWith('price_pro') ? 'pro' : 'solo';
    b.offre = b.formule;
    b.finPrevueLe = s.finDePeriode ? ECHEANCE : null;
  };
  const reste = (): unknown => new Proxy(function () {} as never, {
    get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : reste()), apply: () => reste(),
  });
  const branches: Record<string, unknown> = {
    offres, misesEnLigne: m.deps, couteux: { consommer: async () => ({ accepte: true, attenteMs: 0 }) },
    numero: { abonnement: async () => null, suiteDuPro: async () => null },
    application: { filiere: async () => b.filiere },
    offre: { vue, pro: { ouvrir: (t: string, p: PeriodicitePro, payeur: string, retour: 'claude', f: FormulePayee) => ouvrirPro(d, t, p, payeur, retour, f) } },
  };
  const mcp = new Proxy({}, { get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : branches[p] ?? reste()) }) as DepsMcp;
  return { s, b, d, m, mcp, payeurs, webhook };
}
type Espace = ReturnType<typeof espace>;
const enPro = (b: Base, s: StripeVivant): void => { b.formule = 'pro'; b.offre = 'pro'; s.prix = 'price_pro_mois'; };

interface Rendu { erreur: boolean; texte: string; valeur: Record<string, unknown> }
/** `subscribe_pro` par `POST /mcp` (la connexion d'une IA), ou par le CSM de la console : la même porte. */
async function parMcp(e: Espace, args: Record<string, unknown>): Promise<Rendu> {
  const qui = { tenantId: T, scopes: ['mcp:read', 'mcp:write'], personne: CSM, acces: 'oauth:a-1' };
  const r = await traiterMessage(e.mcp, qui, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'subscribe_pro', arguments: args } });
  const res = (r as { result: { isError?: boolean; content: Array<{ text: string }> } }).result;
  const texte = res.content[0]!.text;
  return { erreur: res.isError === true, texte, valeur: res.isError === true ? {} : JSON.parse(texte) as Record<string, unknown> };
}
async function parLeCsm(e: Espace, args: Record<string, unknown>): Promise<Rendu> {
  const r = await creerExecuteurCsm(e.mcp).appeler({ tenantId: T, userId: CSM.userId, seanceId: 's1' }, 'subscribe_pro', args);
  return { erreur: r.erreur, texte: r.texte, valeur: (r.valeur ?? {}) as Record<string, unknown> };
}
const idDuBouton = (r: Rendu): string => (r.valeur.go_live as { go_live_id: string }).go_live_id;
async function preparer(e: Espace, vers: FormulePayee, periodicite: PeriodicitePro = 'mois'): Promise<string> {
  const r = await parMcp(e, { formule: vers, periodicite });
  if (r.erreur) throw new Error(r.texte);
  return idDuBouton(r);
}
const resultatDe = (v: Awaited<ReturnType<typeof accepter>>) => {
  if (!v.ok) throw new Error(v.erreur);
  return { etat: v.valeur.etat, resultat: v.valeur.actions[0]!.resultat };
};

describe('préparer ne touche pas Stripe', () => {
  it.each([['par /mcp', parMcp], ['par le CSM de la console', parLeCsm]] as const)('🔴 %s, dans les deux sens : un bouton, aucune écriture, aucune page', async (_nom, appeler) => {
    const montee = espace();
    const r = await appeler(montee, { periodicite: 'mois' });
    expect(r.erreur, r.texte).toBe(false);
    expect(r.valeur).toMatchObject({
      formule: 'pro', periodicite: 'mois', debit_au_clic: true, montant_ht_eur: 49, difference_ht_eur: 34, go_live: { bouton: 'Passer en formule Pro maintenant' },
    });
    expect(r.valeur).not.toHaveProperty('url');
    const pro = espace(enPro);
    const s = await appeler(pro, { periodicite: 'mois', formule: 'solo' });
    expect(s.valeur).toMatchObject({
      formule: 'solo', debit_au_clic: false, montant_ht_eur: 15, descente_le: ECHEANCE, go_live: { bouton: 'Passer en formule Solo à l’échéance' },
    });
    expect(s.valeur).not.toHaveProperty('url');
    for (const e of [montee, pro]) {
      expect(e.s.posts).toEqual([]);
      expect(e.b.descenteSolo).toBe(false);
      expect(e.m.store.lignes.size).toBe(1);
    }
    // Le panneau du CSM ouvre la page du oui, jamais une page de Stripe.
    expect(cibleDeLEcriture('subscribe_pro', {}, r.valeur)?.chemin).toContain(idDuBouton(r));
    expect(pageStripeDeLEcriture('subscribe_pro', r.valeur, r.texte)).toBeNull();
  });

  it.each([['par /mcp', parMcp], ['par le CSM de la console', parLeCsm]] as const)('%s, sans autre formule payée, rien ne change : la page de paiement, ou le portail, et aucun bouton', async (_nom, appeler) => {
    const libre = espace((b) => { b.formule = null; b.offre = 'base'; });
    expect((await appeler(libre, { periodicite: 'mois' })).valeur).toMatchObject({ url: PAIEMENT, formule: 'pro', portail: false, montant_ht_eur: 49 });
    const deja = espace(enPro);
    expect((await appeler(deja, { periodicite: 'mois' })).valeur).toEqual({ url: PORTAIL, portail: true });
    for (const e of [libre, deja]) expect([e.s.debits, e.m.store.lignes.size]).toEqual([[], 0]);
  });

  it('🔴 l’abonnement illisible en base : une panne, aucun bouton, aucune écriture', async () => {
    const e = espace();
    e.d.abonnementVivant = async () => { throw new Error('base muette'); };
    const r = await traiterMessage(e.mcp, { tenantId: T, scopes: ['mcp:read', 'mcp:write'], personne: CSM, acces: 'oauth:a-1' }, {
      jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'subscribe_pro', arguments: { periodicite: 'mois' } },
    });
    expect(JSON.stringify(r)).not.toContain('go_live');
    expect([e.s.posts, e.m.store.lignes.size]).toEqual([[], 0]);
  });

  it('🔴 la page dit le prix, ce que le clic débite et sur quelle carte, et ce que l’on garde si le paiement échoue', async () => {
    const e = espace();
    const { recapitulatif } = (await parMcp(e, { periodicite: 'mois' })).valeur as { recapitulatif: string[] };
    expect(recapitulatif).toEqual([
      'Votre espace passe de la formule Solo à la formule Pro dès votre clic : 49\u00a0€ HT par mois, au lieu de 15\u00a0€ HT, sur la carte de votre abonnement.',
      expect.stringMatching(/^La différence est débitée tout de suite : 34\s€ HT pour un mois entier, hors code promo, au prorata du temps qui reste jusqu’au .*janvier 2027.*\.$/),
      'Si le paiement n’aboutit pas, rien ne change : votre espace reste en formule Solo.',
    ]);
    const an = espace((b, s) => { b.periodicite = 'an'; s.prix = 'price_solo_an'; b.finPrevueLe = ECHEANCE; s.finDePeriode = true; });
    const annuel = ((await parMcp(an, { periodicite: 'an' })).valeur as { recapitulatif: string[] }).recapitulatif;
    expect(annuel.join('\n')).toMatch(/490\s€ HT par an, au lieu de 150\s€ HT[\s\S]*340\s€ HT pour une année entière/);
    expect(annuel).toContain('Votre résiliation programmée est annulée : l’abonnement continue.');
    const turc = espace((_b, s) => { s.devise = 'try'; });
    const enLivres = await parMcp(turc, { periodicite: 'mois' });
    expect((enLivres.valeur as { recapitulatif: string[] }).recapitulatif[0]).toMatch(/₺ HT par mois, au lieu de [\d\s]+₺ HT/);
    expect(enLivres.valeur).toMatchObject({ devise: 'try', montant_ht: TARIFS_HT.try.pro.mois / 100, difference_ht: (TARIFS_HT.try.pro.mois - TARIFS_HT.try.solo.mois) / 100 });
  });

  it('🔴 la descente dit quand, à quel prix, ce que Solo ne comprend pas, et ce que devient le numéro fourni', async () => {
    const lignes = async (numero: Base['numero']) => ((await parMcp(espace((b, s) => { enPro(b, s); b.numero = numero; }), { periodicite: 'mois', formule: 'solo' })).valeur as { recapitulatif: string[] }).recapitulatif;
    const sans = await lignes(null);
    expect(sans[0]).toMatch(/^Votre formule Pro reste ouverte jusqu’au .*janvier 2027.* : vous gardez tout jusque-là\. Rien n’est débité à votre clic, et rien n’est remboursé\.$/);
    expect(sans[1]).toBe('Ensuite, votre espace passe en formule Solo, à 15\u00a0€ HT par mois, débités sur la même carte.');
    expect(sans[2]).toBe(`En Solo : un seul utilisateur (les autres seront suspendus), ${DROITS.solo.limites.contacts} contacts et ${DROITS.solo.limites.conservationJours} jours d’historique.`);
    expect(sans).toHaveLength(4);
    expect((await lignes('facture'))[3]).toMatch(/passera alors à 3,50\s€ HT par mois/);
    expect((await lignes('rendu'))[3]).toMatch(/sera alors rendu/);
  });
});

describe('au clic', () => {
  it('🔴 la montée : UN débit, au prix du Pro et au prorata, au nom de l’administrateur ; un second clic rend le résultat', async () => {
    const e = espace();
    const id = await preparer(e, 'pro');
    e.payeurs.length = 0;
    expect(resultatDe(await accepter(e.m.deps, T, id, ADMIN))).toEqual({ etat: 'faite', resultat: { ok: true, etat: 'formule_changee' } });
    expect(e.s.debits).toEqual(['price_solo_mois->price_pro_mois']);
    expect(e.s.posts[0]!.corps).toMatchObject({
      'items[0][id]': 'si_1', 'items[0][price]': 'price_pro_mois', 'items[0][quantity]': '1', proration_behavior: 'always_invoice',
      payment_behavior: 'pending_if_incomplete', 'metadata[formule]': 'pro',
    });
    // 🔴 Le payeur est celui qui clique, jamais la personne dont l'IA a préparé.
    expect(e.payeurs).toEqual([ADMIN.userId]);
    expect(resultatDe(await accepter(e.m.deps, T, id, ADMIN)).etat).toBe('faite');
    expect(e.s.posts).toHaveLength(1);
  });

  it('🔴 un Solo résilié continue : sa résiliation est retirée dans le même appel', async () => {
    const e = espace((b, s) => { b.finPrevueLe = ECHEANCE; s.finDePeriode = true; });
    await accepter(e.m.deps, T, await preparer(e, 'pro'), ADMIN);
    expect(e.s.posts).toHaveLength(1);
    expect(e.s.posts[0]!.corps.cancel_at_period_end).toBe('false');
    expect(e.s.finDePeriode).toBe(false);
  });

  it('🔴 la descente : le Pro résilié à l’échéance et le Solo noté à sa suite, sans aucun débit ; déjà programmée, elle ne se prépare plus', async () => {
    const e = espace(enPro);
    const id = await preparer(e, 'solo');
    expect(resultatDe(await accepter(e.m.deps, T, id, ADMIN))).toEqual({ etat: 'faite', resultat: { ok: true, etat: 'descente_programmee', finPrevueLe: ECHEANCE } });
    expect(e.s.posts.map((p) => p.corps)).toEqual([{ cancel_at_period_end: 'true' }]);
    expect([e.s.debits, e.b.descenteSolo]).toEqual([[], true]);
    e.webhook();
    const encore = await parMcp(e, { periodicite: 'mois', formule: 'solo' });
    expect(encore).toMatchObject({ erreur: true, texte: expect.stringMatching(/déjà programmé pour le .*janvier 2027/) });
    expect(e.s.posts).toHaveLength(1);
  });

  const CHANGEMENTS: ReadonlyArray<[string, (e: Espace) => void, RegExp]> = [
    ['déjà en Pro', (e) => { e.s.prix = 'price_pro_mois'; e.webhook(); }, /déjà en formule Pro/],
    ['déjà payé chez Stripe, le webhook en route', (e) => { e.s.prix = 'price_pro_mois'; }, /déjà payé/],
    ['l’abonnement fini', (e) => { e.b.formule = null; e.b.offre = 'base'; }, /plus d’abonnement en cours/],
    ['passé à l’année', (e) => { e.b.periodicite = 'an'; }, /est annuel : le passage en Pro garde cette période, à 490\s€ HT par an\. Rien n’a changé\. Demandez à votre IA/],
    ['résilié sur la page de Stripe', (e) => { e.s.finDatee = true; }, /résilié hors de la console/],
    ['résilié dans la console', (e) => { e.b.finPrevueLe = ECHEANCE; e.s.finDePeriode = true; }, /a changé depuis/],
    ['un tarif faux chez Stripe', (e) => { e.s.tarifFaux = true; }, /tarif est en cours de correction/],
    ['passé en Entreprise', (e) => { e.b.offre = 'entreprise'; }, /Contactez le Support/],
    ['confié à une agence', (e) => { e.b.agence = { role: 'marchand', nom: 'Agence Dupont', nomSousLeWidget: null }; }, /votre agence qui gère les achats/],
  ];
  it.each(CHANGEMENTS)('🔴 l’état a changé depuis la préparation (%s) : le clic refuse avec sa phrase, rien n’est écrit chez Stripe', async (_nom, changer, phrase) => {
    const e = espace();
    const id = await preparer(e, 'pro');
    changer(e);
    const r = await accepter(e.m.deps, T, id, ADMIN);
    expect(r).toMatchObject({ ok: false, statut: 409, erreur: expect.stringMatching(phrase) });
    expect(e.s.posts).toEqual([]);
  });

  it('🔴 un prix affiché qui n’est plus celui de la grille (la devise de l’abonnement) rend le clic caduc', async () => {
    const e = espace();
    const id = await preparer(e, 'pro');
    e.s.devise = 'try';
    expect(await accepter(e.m.deps, T, id, ADMIN)).toMatchObject({ ok: false, statut: 409, details: { code: 'modifiee' } });
    expect(e.s.posts).toEqual([]);
  });

  it('🔴 Stripe ne répond pas quand le clic relit : rien n’est parti, et le MÊME bouton resservira', async () => {
    const e = espace();
    const id = await preparer(e, 'pro');
    e.s.lectureMuette = true;
    expect(await accepter(e.m.deps, T, id, ADMIN)).toMatchObject({ ok: false, statut: 503, erreur: expect.stringMatching(/rien n’est parti, et ce bouton reste valable/) });
    e.s.lectureMuette = false;
    expect(resultatDe(await accepter(e.m.deps, T, id, ADMIN)).etat).toBe('faite');
    expect(e.s.debits).toHaveLength(1);
  });
});

describe('🔴 un seul débit', () => {
  it('un double clic, deux administrateurs sur deux boutons, et la page Offre au même instant', async () => {
    const e = espace();
    const [un, deux] = [await preparer(e, 'pro'), await preparer(e, 'pro')];
    expect(un).not.toBe(deux);
    await Promise.all([
      accepter(e.m.deps, T, un, ADMIN), accepter(e.m.deps, T, un, ADMIN), accepter(e.m.deps, T, deux, { userId: 'u-admin2' }),
      ouvrirPro(e.d, T, 'mois', 'u-admin2', 'offre', 'pro'),
    ]);
    expect(e.s.posts.length).toBeGreaterThan(1);
    expect(new Set(e.s.posts.map((p) => p.cle)).size).toBe(1);
    expect(e.s.debits).toEqual(['price_solo_mois->price_pro_mois']);
  });

  it('un second bouton après le premier, avant que le webhook ne passe', async () => {
    const e = espace();
    const [un, deux] = [await preparer(e, 'pro'), await preparer(e, 'pro')];
    await accepter(e.m.deps, T, un, ADMIN);
    expect(await accepter(e.m.deps, T, deux, ADMIN)).toMatchObject({ ok: false, statut: 409, erreur: expect.stringMatching(/déjà payé/) });
    expect(await parMcp(e, { periodicite: 'mois' })).toMatchObject({ erreur: true, texte: expect.stringMatching(/déjà payé/) });
    expect(e.s.debits).toHaveLength(1);
  });

  it('la réponse perdue après le débit : ni « fait » ni « refusé », et la reprise le trouve payé', async () => {
    const e = espace((_b, s) => { s.humeur = 'reponse_perdue'; });
    const id = await preparer(e, 'pro');
    expect(resultatDe(await accepter(e.m.deps, T, id, ADMIN))).toEqual({ etat: 'interrompue', resultat: null });
    e.s.humeur = 'paye';
    expect(resultatDe(await reprendre(e.m.deps, T, id))).toEqual({ etat: 'faite', resultat: { ok: true, etat: 'formule_deja_changee' } });
    // Le webhook passé entre-temps : la base suffit, Stripe n'est pas même relu.
    expect(e.s.debits).toHaveLength(1);
    const apres = espace((_b, s) => { s.humeur = 'reponse_perdue'; });
    const autre = await preparer(apres, 'pro');
    await accepter(apres.m.deps, T, autre, ADMIN);
    apres.webhook();
    apres.s.lectureMuette = true;
    expect(resultatDe(await accepter(apres.m.deps, T, autre, ADMIN)).resultat).toEqual({ ok: true, etat: 'formule_deja_changee' });
    expect(apres.s.debits).toHaveLength(1);
  });

  it('Stripe muet avant tout débit : la reprise débite, une fois', async () => {
    const e = espace((_b, s) => { s.humeur = 'muet'; });
    const id = await preparer(e, 'pro');
    expect(resultatDe(await accepter(e.m.deps, T, id, ADMIN)).etat).toBe('interrompue');
    expect(e.s.debits).toEqual([]);
    e.s.humeur = 'paye';
    expect(resultatDe(await accepter(e.m.deps, T, id, ADMIN))).toEqual({ etat: 'faite', resultat: { ok: true, etat: 'formule_changee' } });
    expect(e.s.debits).toHaveLength(1);
  });

  it.each([['une panne de Stripe', 'panne'], ['une carte refusée net, changée depuis', 'refuse']] as const)('🔴 %s ne bloque pas le client un jour entier : dix minutes après, un nouvel essai débite une fois, page Offre comprise', async (_nom, humeur) => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-28T10:01:00Z') });
    try {
      for (const essayer of [
        async (e: Espace) => { await accepter(e.m.deps, T, await preparer(e, 'pro'), ADMIN); },
        async (e: Espace) => { await ouvrirPro(e.d, T, 'mois', ADMIN.userId, 'offre', 'pro'); },
      ]) {
        const e = espace((_b, s) => { s.humeur = humeur; });
        await essayer(e);
        e.s.humeur = 'paye';
        // Dans la même tranche, Stripe rejoue son erreur ; à la suivante, la clé est neuve.
        vi.setSystemTime(Date.now() + 10 * 60_000);
        await essayer(e);
        expect(e.s.debits).toEqual(['price_solo_mois->price_pro_mois']);
        expect(new Set(e.s.posts.map((p) => p.cle)).size).toBe(2);
      }
    } finally { vi.useRealTimers(); }
  });

  it('🔴 la marque de descente seule, le Pro pas résilié (une copie arrêtée entre les deux) : la reprise résilie, elle ne dit pas « déjà fait »', async () => {
    const e = espace((b, s) => { enPro(b, s); s.humeur = 'muet'; });
    const id = await preparer(e, 'solo');
    expect(resultatDe(await accepter(e.m.deps, T, id, ADMIN)).etat).toBe('interrompue');
    e.b.descenteSolo = true;
    e.s.humeur = 'paye';
    expect(resultatDe(await reprendre(e.m.deps, T, id)).resultat).toEqual({ ok: true, etat: 'descente_programmee', finPrevueLe: ECHEANCE });
    expect(e.s.finDePeriode).toBe(true);
  });

  it('🔴 un clic interrompu depuis plus de 23 heures ne débite plus : les conditions montrées ont pu changer', async () => {
    const e = espace((_b, s) => { s.humeur = 'muet'; });
    const id = await preparer(e, 'pro');
    await accepter(e.m.deps, T, id, ADMIN);
    e.s.humeur = 'paye';
    e.m.horloge.now += 24 * 60 * 60_000;
    expect(resultatDe(await reprendre(e.m.deps, T, id))).toMatchObject({ etat: 'echouee', resultat: { ok: false, code: 'trop_tard' } });
    expect(e.s.debits).toEqual([]);
  });

  it('une reprise après un changement de tarif ne débite pas un prix que personne n’a montré', async () => {
    const e = espace((_b, s) => { s.humeur = 'muet'; });
    const id = await preparer(e, 'pro');
    await accepter(e.m.deps, T, id, ADMIN);
    e.s.humeur = 'paye';
    Object.assign(e.m.store.lignes.get(id)!.actions[0]!, { prixHtCentimes: 3900 });
    expect(resultatDe(await reprendre(e.m.deps, T, id))).toMatchObject({ etat: 'echouee', resultat: { ok: false, code: 'modifiee', message: expect.stringMatching(/rien n’est débité/) } });
    expect(e.s.debits).toEqual([]);
  });

  it('la descente dont la réponse s’est perdue : la reprise la note, sans la dire refusée', async () => {
    const e = espace((b, s) => { enPro(b, s); s.humeur = 'reponse_perdue'; });
    const id = await preparer(e, 'solo');
    expect(resultatDe(await accepter(e.m.deps, T, id, ADMIN)).etat).toBe('interrompue');
    // Sans réponse, la marque est retirée : jamais un Solo débité à la fin d'un Pro que personne n'aurait su descendu.
    expect(e.b.descenteSolo).toBe(false);
    e.s.humeur = 'paye';
    expect(resultatDe(await reprendre(e.m.deps, T, id)).resultat).toEqual({ ok: true, etat: 'descente_programmee', finPrevueLe: ECHEANCE });
    expect([e.b.descenteSolo, e.s.debits]).toEqual([true, []]);
  });
});

describe('le paiement n’aboutit pas', () => {
  it('🔴 une facture en attente (carte refusée, authentification) : son adresse, l’espace reste en Solo', async () => {
    const e = espace((_b, s) => { s.humeur = 'attente'; });
    const v = resultatDe(await accepter(e.m.deps, T, await preparer(e, 'pro'), ADMIN));
    expect(v).toMatchObject({ etat: 'echouee', resultat: { ok: false, code: 'montee_en_attente', url: FACTURE, message: expect.stringMatching(/reste en formule Solo tant que sa facture n’est pas réglée/) } });
    expect([e.s.debits, e.s.prix]).toEqual([[], 'price_solo_mois']);
  });

  it('🔴 Stripe refuse net : rien ne change, dans les deux sens, et la phrase le dit', async () => {
    const e = espace((_b, s) => { s.humeur = 'refuse'; });
    expect(resultatDe(await accepter(e.m.deps, T, await preparer(e, 'pro'), ADMIN))).toMatchObject({
      etat: 'echouee', resultat: { ok: false, code: 'paiement_impossible', message: expect.stringMatching(/rien n’est débité, votre espace reste en formule Solo/) },
    });
    const pro = espace((b, s) => { enPro(b, s); s.humeur = 'refuse'; });
    expect(resultatDe(await accepter(pro.m.deps, T, await preparer(pro, 'solo'), ADMIN))).toMatchObject({
      etat: 'echouee', resultat: { ok: false, code: 'descente_impossible', message: expect.stringMatching(/votre formule Pro ne change pas/) },
    });
    expect([e.s.debits, pro.s.finDePeriode, pro.b.descenteSolo]).toEqual([[], false, false]);
    // Le message de Stripe parle de notre compte : jamais montré.
    expect(JSON.stringify([...e.m.store.lignes.values()])).not.toContain('declined');
  });
});

describe('🔴 chaque refus se lit à la préparation, avec la phrase de l’exécution : aucun bouton à cliquer pour rien', () => {
  const REFUS: ReadonlyArray<[string, FormulePayee, PeriodicitePro, (b: Base, s: StripeVivant) => void, string]> = [
    ['hors vente', 'pro', 'mois', (b) => { b.prixVides = true; }, 'pro_indisponible'],
    ['un payeur refusé (mode test)', 'pro', 'mois', (b) => { b.payeurs = new Set(); }, 'pro_indisponible'],
    ['une autre période', 'pro', 'an', () => {}, 'periodicite_de_l_abonnement'],
    ['une autre période, en descente', 'solo', 'an', enPro, 'periodicite_de_l_abonnement'],
    ['un tarif faux', 'pro', 'mois', (_b, s) => { s.tarifFaux = true; }, 'prix_incoherent'],
    ['un tarif faux, en descente', 'solo', 'mois', (b, s) => { enPro(b, s); s.tarifFaux = true; }, 'prix_incoherent'],
    ['une ligne inconnue', 'pro', 'mois', (_b, s) => { s.prix = 'price_autre'; }, 'montee_impossible'],
    ['une fin datée', 'pro', 'mois', (_b, s) => { s.finDatee = true; }, 'fin_datee'],
    ['une fin datée, en descente', 'solo', 'mois', (b, s) => { enPro(b, s); s.finDatee = true; }, 'fin_datee'],
    ['un essai en cours', 'solo', 'mois', (b, s) => { enPro(b, s); b.essaiFinLe = new Date(Date.now() + 86_400_000); }, 'descente_pendant_essai'],
    ['une Entreprise qui garde un Solo', 'pro', 'mois', (b) => { b.offre = 'entreprise'; }, 'changement_de_formule'],
    ['un Business qui garde un Pro', 'solo', 'mois', (b, s) => { enPro(b, s); b.offre = 'business'; }, 'changement_de_formule'],
  ];
  it.each(REFUS)('%s', async (_nom, vers, periodicite, regler, code) => {
    const e = espace(regler);
    for (const appeler of [parMcp, parLeCsm]) {
      const r = await appeler(e, { formule: vers, periodicite });
      expect(r).toMatchObject({ erreur: true, texte: expect.stringContaining(code) });
      const execute = await ouvrirPro(e.d, T, periodicite, ADMIN.userId, 'oui', vers);
      expect(execute).toMatchObject({ ok: false, details: { code } });
      expect(r.texte).toContain(execute.ok ? '?' : execute.erreur);
    }
    expect(e.m.store.lignes.size).toBe(0);
    expect(e.s.posts).toEqual([]);
  });

  it('Stripe muet à la préparation : l’outil dit d’attendre, sans bouton', async () => {
    const e = espace((_b, s) => { s.lectureMuette = true; });
    expect(await parMcp(e, { periodicite: 'mois' })).toMatchObject({ erreur: true, texte: expect.stringMatching(/prestataire de paiement n’a pas répondu/) });
    expect(e.m.store.lignes.size).toBe(0);
  });

  it('🔴 `ouvrirPro` appelé pour une IA n’écrit jamais un changement de formule, quoi que fasse l’outil', async () => {
    for (const [regler, vers] of [[() => {}, 'pro'], [enPro, 'solo']] as const) {
      const e = espace(regler);
      expect(await ouvrirPro(e.d, T, 'mois', CSM.userId, 'claude', vers)).toMatchObject({ ok: false, details: { code: CHANGEMENT_AU_CLIC } });
      expect([e.s.posts, e.b.descenteSolo]).toEqual([[], false]);
    }
  });

  it('🔴 le clic n’ouvre ni portail, ni essai, ni page de paiement : sans abonnement à changer, il refuse', async () => {
    const libre = espace((b) => { b.formule = null; b.offre = 'base'; });
    expect(await ouvrirPro(libre.d, T, 'mois', ADMIN.userId, 'oui', 'pro')).toMatchObject({ ok: false, statut: 409, details: { code: 'aucun_abonnement' } });
    const deja = espace(enPro);
    expect(await ouvrirPro(deja.d, T, 'mois', ADMIN.userId, 'oui', 'pro')).toMatchObject({ ok: false, statut: 409, details: { code: 'deja_dans_la_formule' } });
    expect([libre.s.posts, deja.s.posts]).toEqual([[], []]);
  });
});

describe('qui peut', () => {
  const SECRET = 'test-secret';
  const jetons: Record<string, string> = {};
  beforeAll(async () => {
    jetons.agent = await signSession({ userId: 'u-agent', tenantId: T, role: 'agent' }, SECRET);
    jetons.autreEspace = await signSession({ userId: ADMIN.userId, tenantId: 't2', role: 'admin' }, SECRET);
    jetons.admin = await signSession({ userId: ADMIN.userId, tenantId: T, role: 'admin' }, SECRET);
  });

  it('🔴 un membre, ou l’administrateur d’un autre espace, ne débite rien ; l’administrateur de CET espace, oui', async () => {
    const e = espace();
    const id = await preparer(e, 'pro');
    const server = buildServer({ queue: new FakeQueue(), auth: { users: { findIdentity: async () => null }, secret: SECRET }, misesEnLigne: e.m.deps });
    const clic = (jeton: string, tenant = T) => server.inject({
      method: 'POST', url: `/tenants/${tenant}/mises-en-ligne/${id}/accepter`, headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` }, payload: {},
    });
    expect((await clic(jetons.agent!)).statusCode).toBe(403);
    expect((await clic(jetons.autreEspace!)).statusCode).toBe(403);
    expect((await clic(jetons.autreEspace!, 't2')).statusCode).toBe(404);
    expect(e.s.posts).toEqual([]);
    expect((await clic(jetons.admin!)).json()).toMatchObject({ etat: 'faite', actions: [{ type: 'changer_formule', resultat: { etat: 'formule_changee' } }] });
    expect(e.s.debits).toHaveLength(1);
    await server.close();
  });

  it('🔴 un administrateur retiré avant l’exécution : rien n’est débité', async () => {
    const e = espace();
    const id = await preparer(e, 'pro');
    e.m.store.admins.delete(ADMIN.userId);
    expect(resultatDe(await accepter(e.m.deps, T, id, ADMIN))).toMatchObject({ etat: 'echouee', resultat: { ok: false, code: 'acces_revoque' } });
    expect(e.s.posts).toEqual([]);
  });

  it('🔴 ni chez le marchand d’une agence, ni pour l’espace d’une agence', async () => {
    for (const agence of [{ role: 'marchand', nom: 'Agence Dupont', nomSousLeWidget: null }, { role: 'agence', suspendue: false, supportPrioritaire: false }] as const) {
      const e = espace((b) => { b.agence = agence; });
      for (const appeler of [parMcp, parLeCsm]) expect((await appeler(e, { periodicite: 'mois' })).texte, agence.role).toMatch(/C’est votre agence qui gère les achats|créez un client à votre nom/);
      expect(await proposer(e.m.deps, T, CSM, [{ type: 'changer_formule', vers: 'pro', periodicite: 'mois' }]), agence.role).toMatchObject({ ok: false, details: { code: 'gere_par_agence' } });
      expect(e.s.posts).toEqual([]);
    }
  });

  it('rien de ce qui est gardé ne nomme une personne', async () => {
    const e = espace();
    const l = await e.m.store.lire(T, await preparer(e, 'pro'));
    expect(Object.keys(l!.actions[0]!).sort()).toEqual(['finLe', 'nom', 'numero', 'periodicite', 'prixHtCentimes', 'reprise', 'type', 'vers']);
  });
});
