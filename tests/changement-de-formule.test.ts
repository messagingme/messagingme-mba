import { beforeAll, describe, it, expect, vi } from 'vitest';
import { signSession } from '../src/auth/token';
import { cibleDeLEcriture } from '../src/csm/console/cibles';
import { creerExecuteurCsm } from '../src/csm/console/executeur';
import { pageStripeDeLEcriture } from '../src/csm/console/page-stripe';
import { DELAI_ATTENTE_MS, PAS_ATTENTE_MS } from '../src/mcp/connexion-numero';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { traiterMessage } from '../src/mcp/serveur';
import { accepter, proposer, reprendre } from '../src/mise-en-ligne/mise-en-ligne';
import type { AgenceDeLEspace } from '../src/offres/offre.pg';
import { DROITS, type FormulePayee, type Offre } from '../src/offres/offres';
import type { VueOffre } from '../src/offres/vue';
import { buildServer } from '../src/server';
import type { ReponseStripe, TransportStripe } from '../src/stripe/client';
import { CHANGEMENT_AU_CLIC, jugerDescente, ouvrirPro, type DepsPro, type PeriodicitePro } from '../src/stripe/pro';
import { TARIFS_HT, type Devise } from '../web/lib/partage/devises';
import { FakeQueue } from './fake-queue';
import { ADMIN, CSM, T, monter } from './mise-en-ligne-fixtures';
import { envoisAuOuiInertes } from './routes-inertes';

/**
 * 🔴 CHANGER DE FORMULE DEPUIS UNE IA (Julien, 2026-12-28), de bout en bout : l'outil `subscribe_pro` par `/mcp` et par le CSM de
 * la console, et le VRAI `ouvrirPro` devant un faux Stripe qui garde son état. De Solo à Pro, l'IA rend la page de Stripe où la
 * personne paie, puis attend que la formule s'ouvre (`get_plan`) ; de Pro à Solo, rien n'est à payer : un clic d'administrateur.
 * Aucun achat ne part d'une IA sans l'un des deux.
 *
 * Le faux Stripe est sévère exprès : toute écriture sur l'abonnement qui porte une clé d'idempotence neuve DÉBITE, même si le
 * prix était déjà celui du Pro. Un seul débit se prouve donc par ce que NOUS envoyons, pas par ce que Stripe aurait la bonté
 * d'ignorer.
 */
const ECHEANCE = '2027-01-08T10:00:00.000Z';
const FIN_S = Date.parse(ECHEANCE) / 1000;
const PAIEMENT = 'https://checkout.stripe.com/c/pay/cs_1';
const PORTAIL = 'https://billing.stripe.com/p/session/bps_1';
/** La page qui fait payer la différence : une session du portail, ouverte sur ce seul changement. */
const FLUX = 'https://billing.stripe.com/p/session/bps_2/flow';
const PAGE_OFFRE = 'https://console.exemple/offre';

type Humeur = 'paye' | 'refuse' | 'panne' | 'reponse_perdue' | 'muet';
/** Ce que Stripe refuse de la page de paiement de la montée. */
type PanneDuPortail = 'lister' | 'creer' | 'session' | 'muet' | 'sans_adresse';
const REFUS_DU_PORTAIL: ReponseStripe = { status: 403, json: { error: { type: 'invalid_request_error', message: 'The provided key does not have the required permissions' } } };

class StripeVivant implements TransportStripe {
  prix = 'price_solo_mois';
  facture = 'in_0';
  statut = 'active';
  devise: Devise = 'eur';
  finDePeriode = false;
  finDatee = false;
  humeur: Humeur = 'paye';
  /** La lecture en panne : Stripe ne répond pas aux GET. */
  lectureMuette = false;
  /** Un tarif posé de travers chez Stripe. */
  tarifFaux = false;
  portail: PanneDuPortail | null = null;
  /** Les configurations du portail : celle par défaut du compte, que tous nos autres portails utilisent. */
  readonly configurations: Array<{ id: string; metadata: Record<string, string> }> = [{ id: 'bpc_du_compte', metadata: {} }];
  readonly posts: Array<{ url: string; corps: Record<string, string>; cle: string }> = [];
  readonly debits: string[] = [];
  private readonly rejouees = new Map<string, ReponseStripe>();

  private abonnement(): ReponseStripe {
    return { status: 200, json: {
      id: 'sub_A', status: this.statut, currency: this.devise, cancel_at_period_end: this.finDePeriode,
      cancel_at: this.finDatee ? FIN_S : null, latest_invoice: this.facture, pending_update: null,
      items: { data: [{ id: 'si_1', quantity: 1, current_period_end: FIN_S, price: { id: this.prix, unit_amount: 1500, currency: 'eur' } }] },
    } };
  }

  async post(url: string, texte: string, entetes: Record<string, string>): Promise<ReponseStripe> {
    const corps = Object.fromEntries(new URLSearchParams(texte));
    const cle = entetes['idempotency-key'] ?? '';
    this.posts.push({ url, corps, cle });
    // Les pages de Stripe (un paiement, le portail) : la personne y paie elle-même.
    if (url.endsWith('/checkout/sessions')) return { status: 200, json: { id: 'cs_1', url: PAIEMENT } };
    if (url.endsWith('/billing_portal/configurations')) {
      if (this.portail === 'creer') return REFUS_DU_PORTAIL;
      const metadata = Object.fromEntries(Object.entries(corps).flatMap(([k, v]) => { const m = /^metadata\[(\w+)\]$/.exec(k); return m ? [[m[1]!, v]] : []; }));
      const id = `bpc_${this.configurations.length}`;
      this.configurations.push({ id, metadata });
      return { status: 200, json: { id, metadata } };
    }
    if (url.endsWith('/billing_portal/sessions')) {
      if (corps['flow_data[type]'] === undefined) return { status: 200, json: { id: 'bps_1', url: PORTAIL } };
      if (this.portail === 'muet') throw new Error('ETIMEDOUT');
      if (this.portail === 'session') return REFUS_DU_PORTAIL;
      return { status: 200, json: { id: 'bps_2', ...(this.portail === 'sans_adresse' ? {} : { url: FLUX }) } };
    }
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
      this.debits.push(`${this.prix}->${nouveau}`);
      this.prix = nouveau;
      if (corps.cancel_at_period_end === 'false') this.finDePeriode = false;
      r = this.abonnement();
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
    if (url.includes('/billing_portal/configurations?')) return this.portail === 'lister' ? REFUS_DU_PORTAIL : { status: 200, json: { data: this.configurations } };
    const m = /\/prices\/(price_(solo|pro)_(mois|an)\w*)/.exec(url);
    if (!m) throw new Error(`lecture inattendue chez Stripe : ${url}`);
    const [formule, periodicite] = [m[2] as FormulePayee, m[3] as PeriodicitePro];
    const montant = (d: Devise): number => TARIFS_HT[d][formule][periodicite] + (this.tarifFaux ? 100 : 0);
    return { status: 200, json: {
      id: m[1], product: `prod_${formule}`, unit_amount: montant('eur'), currency: 'eur', recurring: { interval: periodicite === 'an' ? 'year' : 'month', interval_count: 1 },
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
      descente: {
        juger: (t, p) => jugerDescente(d, t, p),
        programmer: (t, p, payeur) => ouvrirPro(d, t, p, payeur, 'oui', 'solo'),
      },
    } },
  });
  const offres = { offreDe: async () => ({ offre: b.offre, droits: DROITS[b.offre], retourEnBaseLe: null, agence: b.agence }) };
  m.deps.repondeur = { ...m.deps.repondeur, offres };
  /** Le webhook de Stripe : la base prend l'état de l'abonnement. */
  const webhook = (): void => {
    b.formule = s.prix.startsWith('price_pro') && s.statut === 'active' ? 'pro' : 'solo';
    b.offre = b.formule;
    b.finPrevueLe = s.finDePeriode ? ECHEANCE : null;
  };
  /** L'attente de `get_plan` : l'horloge du test, et ce qui arrive pendant qu'elle attend. */
  const attente = { t: 0, pas: 0, lectures: 0, pendant: (_pas: number): void => {} };
  /** L'offre telle que cette copie de l'API la garde (`OffresEnCache`) : relue seulement une fois oubliée. */
  let gardee: Promise<VueOffre> | null = null;
  const vueGardee = (): Promise<VueOffre> => (gardee ??= vue());
  const reste = (): unknown => new Proxy(function () {} as never, {
    get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : reste()), apply: () => reste(),
  });
  const branches: Record<string, unknown> = {
    offres, misesEnLigne: m.deps, couteux: { consommer: async () => ({ accepte: true, attenteMs: 0 }) },
    numero: { abonnement: async () => null, suiteDuPro: async () => null },
    application: { filiere: async () => b.filiere },
    offre: { vue: vueGardee, pro: {
      ouvrir: (t: string, p: PeriodicitePro, payeur: string, retour: 'claude', f: FormulePayee) => ouvrirPro(d, t, p, payeur, retour, f),
      attente: {
        formuleVivante: async () => { attente.lectures += 1; return b.formule; },
        invalider: () => { gardee = null; },
        attendre: async (ms: number) => { attente.t += ms; attente.pendant(++attente.pas); },
        maintenant: () => attente.t,
      },
    } },
  };
  const mcp = new Proxy({}, { get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : branches[p] ?? reste()) }) as DepsMcp;
  return { s, b, d, m, mcp, payeurs, webhook, attente };
}
type Espace = ReturnType<typeof espace>;
const enPro = (b: Base, s: StripeVivant): void => { b.formule = 'pro'; b.offre = 'pro'; s.prix = 'price_pro_mois'; };

interface Rendu { erreur: boolean; texte: string; valeur: Record<string, unknown> }
/** Un outil par `POST /mcp` (la connexion d'une IA), ou par le CSM de la console : la même porte. */
async function parMcp(e: Espace, args: Record<string, unknown>, nom = 'subscribe_pro'): Promise<Rendu> {
  const qui = { tenantId: T, scopes: ['mcp:read', 'mcp:write'], personne: CSM, acces: 'oauth:a-1' };
  const r = await traiterMessage(e.mcp, qui, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: nom, arguments: args } });
  const res = (r as { result: { isError?: boolean; content: Array<{ text: string }> } }).result;
  const texte = res.content[0]!.text;
  return { erreur: res.isError === true, texte, valeur: res.isError === true ? {} : JSON.parse(texte) as Record<string, unknown> };
}
async function parLeCsm(e: Espace, args: Record<string, unknown>, nom = 'subscribe_pro'): Promise<Rendu> {
  const r = await creerExecuteurCsm(e.mcp).appeler({ tenantId: T, userId: CSM.userId, seanceId: 's1' }, nom, args);
  return { erreur: r.erreur, texte: r.texte, valeur: (r.valeur ?? {}) as Record<string, unknown> };
}
const idDuBouton = (r: Rendu): string => (r.valeur.go_live as { go_live_id: string }).go_live_id;
/** La descente préparée par une IA : le bouton du oui. */
async function preparer(e: Espace): Promise<string> {
  const r = await parMcp(e, { formule: 'solo', periodicite: 'mois' });
  if (r.erreur) throw new Error(r.texte);
  return idDuBouton(r);
}
const resultatDe = (v: Awaited<ReturnType<typeof accepter>>) => {
  if (!v.ok) throw new Error(v.erreur);
  return { etat: v.valeur.etat, resultat: v.valeur.actions[0]!.resultat };
};

const PORTES = [['par /mcp', parMcp], ['par le CSM de la console', parLeCsm]] as const;
/** Une IA attend sans finir son tour ; le CSM de la console relit l'offre quand la personne revient, et n'entend pas parler d'attente. */
const ATTENDRE = /get_plan avec attendre_formule = pro[\s\S]*sans rendre la main[\s\S]*Ne lui demandez pas de vous faire signe[\s\S]*une douzaine d’appels de suite sans paiement[\s\S]*de vous écrire quand elle a payé/;
const RELIRE = /^(?!.*(?:attendre_formule|rendre la main|douzaine)).*Quand elle revient, relisez get_plan : ne dites la formule Pro ouverte que s’il le dit\.$/s;

describe('🔴 de Solo à Pro par une IA : la page de Stripe où payer', () => {
  it.each(PORTES)('%s : le lien et les montants, aucun débit, aucun bouton en base, et Stripe reçoit ces champs-là', async (_nom, appeler) => {
    const e = espace();
    const r = await appeler(e, { periodicite: 'mois' });
    expect(r.erreur, r.texte).toBe(false);
    expect(r.valeur).toMatchObject({
      url: FLUX, expire_dans_minutes: 5, formule: 'pro', depuis_formule: 'solo', periodicite: 'mois', montant_ht_eur: 49, difference_ht_eur: 34,
      suite: expect.stringMatching(appeler === parLeCsm ? RELIRE : /^Donnez ce lien à la personne, puis appelez aussitôt get_plan avec attendre_formule = pro : /),
    });
    for (const cle of ['go_live', 'page_offre', 'debit_au_clic']) expect(r.valeur).not.toHaveProperty(cle);
    expect([e.s.debits, e.m.store.lignes.size, e.b.formule]).toEqual([[], 0, 'solo']);
    expect(e.s.posts.map((p) => [p.url.replace('https://api.stripe.com/v1', ''), p.corps])).toEqual([
      ['/billing_portal/configurations', {
        'features[subscription_update][enabled]': 'true',
        'features[subscription_update][default_allowed_updates][0]': 'price',
        'features[subscription_update][proration_behavior]': 'always_invoice',
        'features[subscription_update][products][0][product]': 'prod_pro',
        'features[subscription_update][products][0][prices][0]': 'price_pro_mois',
        'features[payment_method_update][enabled]': 'true',
        'metadata[usage]': 'changement_de_formule',
        'metadata[prix]': 'price_pro_mois',
      }],
      ['/billing_portal/sessions', {
        customer: 'cus_1',
        configuration: 'bpc_1',
        // La personne d'une IA n'a pas forcément de session de console : la page publique, qu'elle ait payé ou renoncé.
        return_url: 'https://console.exemple/paiement-recu?produit=pro&abonnement=abandon',
        'flow_data[type]': 'subscription_update_confirm',
        'flow_data[subscription_update_confirm][subscription]': 'sub_A',
        'flow_data[subscription_update_confirm][items][0][id]': 'si_1',
        'flow_data[subscription_update_confirm][items][0][price]': 'price_pro_mois',
        'flow_data[subscription_update_confirm][items][0][quantity]': '1',
        'flow_data[after_completion][type]': 'redirect',
        'flow_data[after_completion][redirect][return_url]': 'https://console.exemple/paiement-recu?produit=pro',
      }],
    ]);
    // Le panneau du CSM ouvre cette page par son bouton, devant le bloc de l'Offre qui fait le même passage.
    expect(pageStripeDeLEcriture('subscribe_pro', r.valeur, r.texte)?.page).toBe(FLUX);
    expect(cibleDeLEcriture('subscribe_pro', {}, r.valeur)).toEqual({ chemin: '/offre', testid: 'offre-solo-montee' });
  });

  it('🔴 la configuration du portail : créée une fois, réutilisée ensuite, une autre pour un prix changé, jamais celle du compte', async () => {
    const e = espace();
    const configurationDe = async (): Promise<string> => {
      await parMcp(e, { periodicite: 'mois' });
      return e.s.posts.at(-1)!.corps.configuration!;
    };
    expect([await configurationDe(), await configurationDe()]).toEqual(['bpc_1', 'bpc_1']);
    expect(e.s.configurations).toHaveLength(2);
    e.d.prixProMois = 'price_pro_mois_neuf';
    expect([await configurationDe(), await configurationDe()]).toEqual(['bpc_2', 'bpc_2']);
    expect(e.s.configurations.map((c) => c.metadata.prix)).toEqual([undefined, 'price_pro_mois', 'price_pro_mois_neuf']);
    // Une session expire au bout de cinq minutes : une clé d'idempotence reprise rendrait un lien mort.
    expect(new Set(e.s.posts.map((p) => p.cle)).size).toBe(e.s.posts.length);
    expect(e.s.posts.every((p) => p.cle !== '')).toBe(true);
  });

  it('un Solo annuel monte au Pro annuel, et une autre devise dit ses prix', async () => {
    const an = await parMcp(espace((b, s) => { b.periodicite = 'an'; s.prix = 'price_solo_an'; }), { periodicite: 'an' });
    expect(an.valeur).toMatchObject({ url: FLUX, periodicite: 'an', montant_ht_eur: 490, difference_ht_eur: 340 });
    const turc = await parMcp(espace((_b, s) => { s.devise = 'try'; }), { periodicite: 'mois' });
    expect(turc.valeur).toMatchObject({ url: FLUX, devise: 'try', montant_ht: TARIFS_HT.try.pro.mois / 100, difference_ht: (TARIFS_HT.try.pro.mois - TARIFS_HT.try.solo.mois) / 100 });
  });

  const REPLIS: ReadonlyArray<[string, (e: Espace) => void, boolean]> = [
    ['la clé ne peut pas lire les configurations', (e) => { e.s.portail = 'lister'; }, true],
    ['la clé ne peut pas en créer', (e) => { e.s.portail = 'creer'; }, true],
    ['Stripe refuse la page (un abonnement de plusieurs lignes)', (e) => { e.s.portail = 'session'; }, true],
    ['Stripe ne répond pas', (e) => { e.s.portail = 'muet'; }, true],
    ['Stripe ne rend pas d’adresse', (e) => { e.s.portail = 'sans_adresse'; }, true],
    ['l’espace n’a pas de client chez Stripe', (e) => { e.d.clients.clientDe = async () => null; }, false],
    // La page de Stripe ferait payer un Pro qui s'arrêterait quand même ; le bouton de l'Offre retire la résiliation.
    ['le Solo est résilié à l’échéance', (e) => { e.b.finPrevueLe = ECHEANCE; e.s.finDePeriode = true; }, false],
  ];
  it.each(REPLIS)('🔴 %s : la page Offre, dite comme telle, aucun débit, jamais une impasse', async (_nom, regler, journalisee) => {
    const journal = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const [, appeler] of PORTES) {
        const e = espace();
        regler(e);
        journal.mockClear();
        const r = await appeler(e, { periodicite: 'mois' });
        expect(r.erreur, r.texte).toBe(false);
        expect(r.valeur).toMatchObject({
          page_offre: PAGE_OFFRE, formule: 'pro', montant_ht_eur: 49, difference_ht_eur: 34,
          suite: expect.stringMatching(/la page Offre de la console[^.]*« Passer en Pro maintenant »/),
        });
        expect(r.valeur.suite).toMatch(appeler === parLeCsm ? RELIRE : ATTENDRE);
        expect(r.valeur).not.toHaveProperty('url');
        expect([e.s.debits, e.m.store.lignes.size]).toEqual([[], 0]);
        expect(journal.mock.calls.filter(([l]) => String(l).includes('"geste":"montee_portail"'))).toHaveLength(journalisee ? 1 : 0);
        // Le panneau n'a pas de page de Stripe à ouvrir : il montre le bouton de l'Offre.
        expect(pageStripeDeLEcriture('subscribe_pro', r.valeur, r.texte)).toBeNull();
        expect(cibleDeLEcriture('subscribe_pro', {}, r.valeur)?.testid).toBe('offre-solo-montee');
      }
    } finally { journal.mockRestore(); }
  });

  it('🔴 déjà payé chez Stripe, le webhook en route : aucun second lien ; facture en attente : la régler, pas repayer', async () => {
    const paye = espace((_b, s) => { s.prix = 'price_pro_mois'; });
    expect(await parMcp(paye, { periodicite: 'mois' })).toMatchObject({ erreur: true, texte: expect.stringMatching(/déjà payé/) });
    const du = espace((_b, s) => { s.prix = 'price_pro_mois'; s.statut = 'past_due'; });
    expect(await parMcp(du, { periodicite: 'mois' })).toMatchObject({ erreur: true, texte: expect.stringMatching(/réglez sa facture dans « Vos factures »/) });
    expect([paye.s.posts, du.s.posts]).toEqual([[], []]);
  });

  it.each(PORTES)('%s, sans autre formule payée, rien ne change : la page de paiement, ou le portail', async (_nom, appeler) => {
    const libre = espace((b) => { b.formule = null; b.offre = 'base'; });
    expect((await appeler(libre, { periodicite: 'mois' })).valeur).toMatchObject({
      url: PAIEMENT, formule: 'pro', portail: false, montant_ht_eur: 49, suite: expect.stringMatching(appeler === parLeCsm ? RELIRE : ATTENDRE),
    });
    const deja = espace(enPro);
    expect((await appeler(deja, { periodicite: 'mois' })).valeur).toEqual({ url: PORTAIL, portail: true });
    for (const e of [libre, deja]) expect([e.s.debits, e.m.store.lignes.size]).toEqual([[], 0]);
  });
});

describe('🔴 l’IA apprend que la formule est ouverte (`get_plan`, `attendre_formule`)', () => {
  const attendre = (e: Espace, formule: unknown = 'pro') => parMcp(e, { attendre_formule: formule }, 'get_plan');

  it('rend dès que le webhook a écrit la base, avec la NOUVELLE formule et non celle que cette copie gardait', async () => {
    const e = espace();
    // L'offre d'avant le paiement est en mémoire : la lire au retour dirait « Solo » à qui vient de payer le Pro.
    expect((await parMcp(e, {}, 'get_plan')).valeur).toMatchObject({ offre: 'solo' });
    e.attente.pendant = (pas) => { if (pas === 3) { e.s.prix = 'price_pro_mois'; e.webhook(); } };
    expect((await attendre(e)).valeur).toMatchObject({
      offre: 'pro', abonnement: { formule: 'pro' }, formule_ouverte: true, suite: expect.stringMatching(/la formule Pro est ouverte : dites-le/),
    });
    expect([e.attente.pas, e.attente.t]).toEqual([3, 3 * PAS_ATTENTE_MS]);
  });

  it('déjà ouverte : rendue tout de suite, sans attendre', async () => {
    const e = espace(enPro);
    expect((await attendre(e)).valeur).toMatchObject({ formule_ouverte: true });
    expect([e.attente.pas, e.attente.lectures]).toEqual([0, 1]);
  });

  it('🔴 pas payé : rien que `formule_ouverte` et la suite, l’offre jamais lue ; rappeler tout de suite, sans finir son tour', async () => {
    const e = espace();
    e.mcp.offre.vue = async () => { throw new Error('la vue entière ne se lit pas tant que rien n’est payé'); };
    const r = (await attendre(e)).valeur;
    expect(Object.keys(r).sort()).toEqual(['formule_ouverte', 'suite']);
    expect(r.formule_ouverte).toBe(false);
    expect(r.suite).toMatch(/n’est pas ouverte, ne dites pas qu’elle l’est\. Rappelez tout de suite get_plan/);
    expect(r.suite).toMatch(ATTENDRE);
    expect(r.suite).toMatch(/Si son lien ne s’ouvre plus, rappelez subscribe_pro/);
    expect(e.attente.t).toBeLessThanOrEqual(DELAI_ATTENTE_MS);
    expect(e.attente.pas).toBe(Math.floor(DELAI_ATTENTE_MS / PAS_ATTENTE_MS));
  });

  it('🔴 le prix du Pro posé sur une facture impayée ne l’ouvre pas', async () => {
    const e = espace();
    e.attente.pendant = () => { e.s.prix = 'price_pro_mois'; e.s.statut = 'past_due'; e.webhook(); };
    expect((await attendre(e)).valeur).toMatchObject({ formule_ouverte: false });
  });

  it('🔴 le CSM de la console ne boucle pas : ni paramètre ni consigne d’attente, une lecture fraîche de l’offre', async () => {
    const e = espace();
    const lus = await creerExecuteurCsm(e.mcp).catalogue();
    const [plan, payer] = ['get_plan', 'subscribe_pro'].map((n) => lus.find((o) => o.name === n)!);
    expect(plan!.parameters).toEqual({ type: 'object', properties: {}, additionalProperties: false });
    for (const o of [plan!, payer!]) expect(o.description, o.name).not.toMatch(/attendre_formule|formule_ouverte|successive calls/);
    // Une IA connectée, elle, lit l'attente dans les deux.
    for (const n of ['get_plan', 'subscribe_pro']) {
      expect(OUTILS.find((o) => o.nom === n)!.description, n).toMatch(/attendre_formule/);
      expect(OUTILS.find((o) => o.nom === n)!.description, n).toMatch(/successive calls/);
    }
    expect((await parLeCsm(e, {}, 'get_plan')).valeur).toMatchObject({ offre: 'solo' });
    e.s.prix = 'price_pro_mois';
    e.webhook();
    // Même avec le paramètre deviné : jamais d'attente, et la formule d'après le paiement.
    const r = (await parLeCsm(e, { attendre_formule: 'pro' }, 'get_plan')).valeur;
    expect(r).toMatchObject({ offre: 'pro' });
    expect(r).not.toHaveProperty('suite');
    expect([e.attente.pas, e.attente.lectures]).toEqual([0, 0]);
  });

  it('sans le paramètre, `get_plan` lit et rend, comme avant ; une formule inconnue est refusée', async () => {
    const e = espace();
    expect((await parMcp(e, {}, 'get_plan')).valeur).not.toHaveProperty('formule_ouverte');
    expect((await attendre(e, 'business')).erreur).toBe(true);
    expect([e.attente.pas, e.attente.lectures]).toEqual([0, 0]);
  });
});

describe('de Pro à Solo, rien à payer : un bouton, et le clic d’un administrateur', () => {
  it.each(PORTES)('🔴 %s : un bouton, aucune écriture, aucune page', async (_nom, appeler) => {
    const e = espace(enPro);
    const r = await appeler(e, { periodicite: 'mois', formule: 'solo' });
    expect(r.valeur).toMatchObject({ formule: 'solo', montant_ht_eur: 15, descente_le: ECHEANCE, go_live: { bouton: 'Passer en formule Solo à l’échéance' } });
    expect(r.valeur).not.toHaveProperty('url');
    expect([e.s.posts, e.b.descenteSolo, e.m.store.lignes.size]).toEqual([[], false, 1]);
    expect(cibleDeLEcriture('subscribe_pro', {}, r.valeur)?.chemin).toContain(idDuBouton(r));
    expect(pageStripeDeLEcriture('subscribe_pro', r.valeur, r.texte)).toBeNull();
  });

  it('🔴 la page dit quand, à quel prix, ce que Solo ne comprend pas, et ce que devient le numéro fourni', async () => {
    const lignes = async (numero: Base['numero']) => ((await parMcp(espace((b, s) => { enPro(b, s); b.numero = numero; }), { periodicite: 'mois', formule: 'solo' })).valeur as { recapitulatif: string[] }).recapitulatif;
    const sans = await lignes(null);
    expect(sans[0]).toMatch(/^Votre formule Pro reste ouverte jusqu’au .*janvier 2027.* : vous gardez tout jusque-là\. Rien n’est débité à votre clic, et rien n’est remboursé\.$/);
    expect(sans[1]).toBe('Ensuite, votre espace passe en formule Solo, à 15\u00a0€ HT par mois, débités sur la même carte.');
    expect(sans[2]).toBe(`En Solo : un seul utilisateur (les autres seront suspendus), ${DROITS.solo.limites.contacts} contacts et ${DROITS.solo.limites.conservationJours} jours d’historique.`);
    expect(sans).toHaveLength(4);
    expect((await lignes('facture'))[3]).toMatch(/passera alors à 3,50\s€ HT par mois/);
    expect((await lignes('rendu'))[3]).toMatch(/sera alors rendu/);
  });

  it('🔴 au clic : le Pro résilié à l’échéance et le Solo noté à sa suite, au nom de qui clique, sans aucun débit ; déjà programmée, elle ne se prépare plus', async () => {
    const e = espace(enPro);
    const id = await preparer(e);
    e.payeurs.length = 0;
    expect(resultatDe(await accepter(e.m.deps, T, id, ADMIN))).toEqual({ etat: 'faite', resultat: { ok: true, etat: 'descente_programmee', finPrevueLe: ECHEANCE } });
    expect(e.s.posts.map((p) => p.corps)).toEqual([{ cancel_at_period_end: 'true' }]);
    expect([e.s.debits, e.b.descenteSolo, e.payeurs]).toEqual([[], true, [ADMIN.userId]]);
    e.webhook();
    const encore = await parMcp(e, { periodicite: 'mois', formule: 'solo' });
    expect(encore).toMatchObject({ erreur: true, texte: expect.stringMatching(/déjà programmé pour le .*janvier 2027/) });
    expect(e.s.posts).toHaveLength(1);
  });

  const CHANGEMENTS: ReadonlyArray<[string, (e: Espace) => void, RegExp]> = [
    ['déjà en Solo', (e) => { e.s.prix = 'price_solo_mois'; e.webhook(); }, /déjà en formule Solo/],
    ['l’abonnement fini', (e) => { e.b.formule = null; e.b.offre = 'base'; }, /plus d’abonnement en cours/],
    ['passé à l’année', (e) => { e.b.periodicite = 'an'; }, /est annuel : le passage en Solo garde cette période, à 150\s€ HT par an\. Rien n’a changé\. Demandez à votre IA/],
    ['résilié sur la page de Stripe', (e) => { e.s.finDatee = true; }, /résilié hors de la console/],
    ['un tarif faux chez Stripe', (e) => { e.s.tarifFaux = true; }, /tarif est en cours de correction/],
    ['passé en Entreprise', (e) => { e.b.offre = 'entreprise'; }, /Contactez le Support/],
    ['confié à une agence', (e) => { e.b.agence = { role: 'marchand', nom: 'Agence Dupont', nomSousLeWidget: null }; }, /votre agence qui gère les achats/],
    ['un prix qui n’est plus celui montré (la devise de l’abonnement)', (e) => { e.s.devise = 'try'; }, /a changé depuis/],
  ];
  it.each(CHANGEMENTS)('🔴 l’état a changé depuis la préparation (%s) : le clic refuse avec sa phrase, rien n’est écrit chez Stripe', async (_nom, changer, phrase) => {
    const e = espace(enPro);
    const id = await preparer(e);
    changer(e);
    expect(await accepter(e.m.deps, T, id, ADMIN)).toMatchObject({ ok: false, statut: 409, erreur: expect.stringMatching(phrase) });
    expect(e.s.posts).toEqual([]);
  });

  it('🔴 Stripe ne répond pas quand le clic relit : rien n’est parti, et le MÊME bouton resservira', async () => {
    const e = espace(enPro);
    const id = await preparer(e);
    e.s.lectureMuette = true;
    expect(await accepter(e.m.deps, T, id, ADMIN)).toMatchObject({ ok: false, statut: 503, erreur: expect.stringMatching(/rien n’est parti, et ce bouton reste valable/) });
    e.s.lectureMuette = false;
    expect(resultatDe(await accepter(e.m.deps, T, id, ADMIN)).etat).toBe('faite');
    expect(e.s.posts).toHaveLength(1);
  });

  it('la réponse perdue : la reprise la note, sans la dire refusée', async () => {
    const e = espace((b, s) => { enPro(b, s); s.humeur = 'reponse_perdue'; });
    const id = await preparer(e);
    expect(resultatDe(await accepter(e.m.deps, T, id, ADMIN)).etat).toBe('interrompue');
    // Sans réponse, la marque est retirée : jamais un Solo débité à la fin d'un Pro que personne n'aurait su descendu.
    expect(e.b.descenteSolo).toBe(false);
    e.s.humeur = 'paye';
    expect(resultatDe(await reprendre(e.m.deps, T, id)).resultat).toEqual({ ok: true, etat: 'descente_programmee', finPrevueLe: ECHEANCE });
    expect([e.b.descenteSolo, e.s.debits]).toEqual([true, []]);
  });

  it('🔴 la marque de descente seule, le Pro pas résilié (une copie arrêtée entre les deux) : la reprise résilie, elle ne dit pas « déjà fait »', async () => {
    const e = espace((b, s) => { enPro(b, s); s.humeur = 'muet'; });
    const id = await preparer(e);
    expect(resultatDe(await accepter(e.m.deps, T, id, ADMIN)).etat).toBe('interrompue');
    e.b.descenteSolo = true;
    e.s.humeur = 'paye';
    expect(resultatDe(await reprendre(e.m.deps, T, id)).resultat).toEqual({ ok: true, etat: 'descente_programmee', finPrevueLe: ECHEANCE });
    expect(e.s.finDePeriode).toBe(true);
  });

  it.each([
    ['un clic interrompu depuis plus de 23 heures', (e: Espace) => { e.m.horloge.now += 24 * 60 * 60_000; }, 'trop_tard'],
    ['un tarif changé depuis le clic', (e: Espace, id: string) => { Object.assign(e.m.store.lignes.get(id)!.actions[0]!, { prixHtCentimes: 900 }); }, 'modifiee'],
  ] as const)('🔴 %s ne se reprend plus : les conditions montrées ont pu changer', async (_nom, changer, code) => {
    const e = espace((b, s) => { enPro(b, s); s.humeur = 'muet'; });
    const id = await preparer(e);
    await accepter(e.m.deps, T, id, ADMIN);
    e.s.humeur = 'paye';
    changer(e, id);
    expect(resultatDe(await reprendre(e.m.deps, T, id))).toMatchObject({ etat: 'echouee', resultat: { ok: false, code } });
    expect(e.s.finDePeriode).toBe(false);
  });

  it('🔴 Stripe refuse net : rien ne change, la phrase le dit, et son message, qui parle de notre compte, ne se montre pas', async () => {
    const e = espace((b, s) => { enPro(b, s); s.humeur = 'refuse'; });
    expect(resultatDe(await accepter(e.m.deps, T, await preparer(e), ADMIN))).toMatchObject({
      etat: 'echouee', resultat: { ok: false, code: 'descente_impossible', message: expect.stringMatching(/votre formule Pro ne change pas/) },
    });
    expect([e.s.finDePeriode, e.b.descenteSolo]).toEqual([false, false]);
    expect(JSON.stringify([...e.m.store.lignes.values()])).not.toContain('declined');
  });

  it('🔴 un passage en Pro préparé avant ce lot : ni débit ni erreur serveur, sa page, son clic et sa reprise renvoient à la page de Stripe', async () => {
    expect(await proposer(espace().m.deps, T, CSM, [{ type: 'changer_formule', vers: 'pro', periodicite: 'mois' }])).toMatchObject({ ok: false, statut: 409, details: { code: 'montee_sur_stripe' } });
    const e = espace(enPro);
    const id = await preparer(e);
    // Ce que la base garde d'une demande d'alors.
    const l = e.m.store.lignes.get(id)!;
    Object.assign(l.actions[0]!, { vers: 'pro', nom: 'la formule Pro', prixHtCentimes: 4900, reprise: false, numero: null });
    e.s.prix = 'price_solo_mois';
    e.webhook();
    expect(await accepter(e.m.deps, T, id, ADMIN)).toMatchObject({ ok: false, statut: 409, erreur: expect.stringMatching(/se paie sur la page de Stripe/) });
    // Acceptée avant le déploiement, puis reprise.
    Object.assign(l, { etat: 'acceptee', accepteePar: ADMIN.userId, accepteeLe: e.m.horloge.now });
    // Débitée avant la coupure, le webhook passé : « déjà fait », jamais « ce bouton ne sert plus » à qui vient de payer.
    const payee = structuredClone(l);
    e.s.prix = 'price_pro_mois';
    e.webhook();
    expect(resultatDe(await reprendre(e.m.deps, T, id))).toMatchObject({ etat: 'faite', resultat: { ok: true, etat: 'formule_deja_changee' } });
    e.s.prix = 'price_solo_mois';
    e.webhook();
    e.m.store.lignes.set(id, payee);
    expect(resultatDe(await reprendre(e.m.deps, T, id))).toMatchObject({ etat: 'echouee', resultat: { ok: false, code: 'montee_sur_stripe' } });
    expect(e.s.posts).toEqual([]);
  });
});

describe('🔴 la montée par le bouton de la page Offre : un seul débit', () => {
  const monter1 = (e: Espace, qui = ADMIN.userId) => ouvrirPro(e.d, T, 'mois', qui, 'offre', 'pro');

  it('un double clic et deux administrateurs au même instant', async () => {
    const e = espace();
    await Promise.all([monter1(e), monter1(e), monter1(e, 'u-admin2')]);
    expect(e.s.posts.length).toBeGreaterThan(1);
    expect(new Set(e.s.posts.map((p) => p.cle)).size).toBe(1);
    expect(e.s.debits).toEqual(['price_solo_mois->price_pro_mois']);
    // Puis un second clic avant le webhook.
    expect(await monter1(e)).toMatchObject({ ok: false, statut: 409, details: { code: 'deja_en_pro' } });
    expect(e.s.debits).toHaveLength(1);
  });

  it.each([['une panne de Stripe', 'panne'], ['une carte refusée net, changée depuis', 'refuse']] as const)('%s ne bloque pas le client un jour entier : dix minutes après, un nouvel essai débite une fois', async (_nom, humeur) => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-28T10:01:00Z') });
    try {
      const e = espace((_b, s) => { s.humeur = humeur; });
      await monter1(e);
      e.s.humeur = 'paye';
      // Dans la même tranche, Stripe rejoue son erreur ; à la suivante, la clé est neuve.
      vi.setSystemTime(Date.now() + 10 * 60_000);
      await monter1(e);
      expect(e.s.debits).toEqual(['price_solo_mois->price_pro_mois']);
      expect(new Set(e.s.posts.map((p) => p.cle)).size).toBe(2);
    } finally { vi.useRealTimers(); }
  });
});

describe('🔴 chaque refus se lit à l’appel de l’outil : ni lien, ni bouton pour rien', () => {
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
    for (const [, appeler] of PORTES) {
      expect(await appeler(e, { formule: vers, periodicite })).toMatchObject({ erreur: true, texte: expect.stringContaining(code) });
    }
    expect([e.m.store.lignes.size, e.s.posts]).toEqual([0, []]);
  });

  it('Stripe muet : l’outil dit d’attendre, sans lien ni bouton ; l’abonnement illisible en base est une panne', async () => {
    for (const regler of [() => {}, enPro]) {
      const e = espace(regler);
      e.s.lectureMuette = true;
      expect(await parMcp(e, { periodicite: 'mois', formule: e.b.formule === 'pro' ? 'solo' : 'pro' })).toMatchObject({ erreur: true, texte: expect.stringMatching(/prestataire de paiement n’a pas répondu/) });
      expect([e.m.store.lignes.size, e.s.posts]).toEqual([0, []]);
    }
    const e = espace();
    e.d.abonnementVivant = async () => { throw new Error('base muette'); };
    const r = await traiterMessage(e.mcp, { tenantId: T, scopes: ['mcp:read', 'mcp:write'], personne: CSM, acces: 'oauth:a-1' }, {
      jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'subscribe_pro', arguments: { periodicite: 'mois' } },
    });
    expect(JSON.stringify(r)).not.toMatch(/https:|go_live/);
    expect(e.s.posts).toEqual([]);
  });

  it('🔴 `ouvrirPro` appelé pour une IA ne change jamais un abonnement, quoi que fasse l’outil', async () => {
    const monte = espace();
    expect(await ouvrirPro(monte.d, T, 'mois', CSM.userId, 'claude', 'pro')).toMatchObject({ ok: true, valeur: { url: FLUX, monteeAPayer: 'stripe' } });
    const descend = espace(enPro);
    expect(await ouvrirPro(descend.d, T, 'mois', CSM.userId, 'claude', 'solo')).toMatchObject({ ok: false, details: { code: CHANGEMENT_AU_CLIC } });
    for (const e of [monte, descend]) {
      expect(e.s.posts.filter((p) => p.url.includes('/subscriptions/'))).toEqual([]);
      expect(e.b.descenteSolo).toBe(false);
    }
  });

  it('🔴 le clic n’ouvre ni portail, ni essai, ni page de paiement : sans Pro à descendre, il refuse', async () => {
    const libre = espace((b) => { b.formule = null; b.offre = 'base'; });
    expect(await ouvrirPro(libre.d, T, 'mois', ADMIN.userId, 'oui', 'solo')).toMatchObject({ ok: false, statut: 409, details: { code: 'aucun_abonnement' } });
    const deja = espace();
    expect(await ouvrirPro(deja.d, T, 'mois', ADMIN.userId, 'oui', 'solo')).toMatchObject({ ok: false, statut: 409, details: { code: 'deja_dans_la_formule' } });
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

  it('🔴 un membre, ou l’administrateur d’un autre espace, ne change rien ; l’administrateur de CET espace, oui', async () => {
    const e = espace(enPro);
    const id = await preparer(e);
    const server = buildServer({ queue: new FakeQueue(), auth: { users: { findIdentity: async () => null }, secret: SECRET }, misesEnLigne: e.m.deps });
    const clic = (jeton: string, tenant = T) => server.inject({
      method: 'POST', url: `/tenants/${tenant}/mises-en-ligne/${id}/accepter`, headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` }, payload: {},
    });
    expect((await clic(jetons.agent!)).statusCode).toBe(403);
    expect((await clic(jetons.autreEspace!)).statusCode).toBe(403);
    expect((await clic(jetons.autreEspace!, 't2')).statusCode).toBe(404);
    expect(e.s.posts).toEqual([]);
    expect((await clic(jetons.admin!)).json()).toMatchObject({ etat: 'faite', actions: [{ type: 'changer_formule', resultat: { etat: 'descente_programmee' } }] });
    expect(e.s.posts).toHaveLength(1);
    await server.close();
  });

  it('🔴 un administrateur retiré avant l’exécution : rien n’est changé', async () => {
    const e = espace(enPro);
    const id = await preparer(e);
    e.m.store.admins.delete(ADMIN.userId);
    expect(resultatDe(await accepter(e.m.deps, T, id, ADMIN))).toMatchObject({ etat: 'echouee', resultat: { ok: false, code: 'acces_revoque' } });
    expect(e.s.posts).toEqual([]);
  });

  it('🔴 ni chez le marchand d’une agence, ni pour l’espace d’une agence', async () => {
    for (const agence of [{ role: 'marchand', nom: 'Agence Dupont', nomSousLeWidget: null }, { role: 'agence', suspendue: false, supportPrioritaire: false }] as const) {
      for (const [regler, vers] of [[() => {}, 'pro'], [enPro, 'solo']] as const) {
        const e = espace((b, s) => { regler(b, s); b.agence = agence; });
        for (const [, appeler] of PORTES) expect((await appeler(e, { periodicite: 'mois', formule: vers })).texte, agence.role).toMatch(/C’est votre agence qui gère les achats|créez un client à votre nom/);
        expect(await proposer(e.m.deps, T, CSM, [{ type: 'changer_formule', vers, periodicite: 'mois' }]), agence.role).toMatchObject({ ok: false, details: { code: 'gere_par_agence' } });
        expect(e.s.posts).toEqual([]);
      }
    }
  });

  it('rien de ce qui est gardé ne nomme une personne', async () => {
    const e = espace(enPro);
    const l = await e.m.store.lire(T, await preparer(e));
    expect(Object.keys(l!.actions[0]!).sort()).toEqual(['finLe', 'nom', 'numero', 'periodicite', 'prixHtCentimes', 'type', 'vers']);
  });
});
