import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import { DROITS_CLE_APPLICATION, VARIABLE_CLE, type ApiScope } from '../../web/lib/partage/droits-api';
import type { DepsMcp, OutilMcp } from './outils';
import type { ViaMcp } from './via';
import { DELAI_ATTENTE_MS, PAS_ATTENTE_MS } from './connexion-numero';
import { RefusOutil, texteObligatoire, valeurOuRefus } from './saisie';
import { LOURDE, ecriture, lecture, montantHt, personneRequise, plafondCouteux, signataire } from './outils-agent';
import { creerCleApi } from '../auth/creer-cle';
import { PRIX_PRO_HT_CENTIMES, PRIX_SOLO_HT_CENTIMES, type FormulePayee } from '../offres/offres';
import { CHANGEMENT_AU_CLIC, NOM_FORMULE, type PeriodicitePro, type RetourPro } from '../stripe/pro';
import { PLACES_OPTION_MAX, PRIX_OPTION_WA_HT_CENTIMES } from '../stripe/option-credit-whatsapp';
import { TARIFS_HT } from '../../web/lib/partage/devises';
import type { VueOffre } from '../offres/vue';
import type { StatutOption } from '../credit-whatsapp/options.pg';
import type { Issue } from '../lib/issue';
import { LISTES } from './ecran';
import type { OffrePaiementRouteDeps } from '../http/offre-paiement';
import { proposer } from '../mise-en-ligne/mise-en-ligne';
import type { ObjetQuantite } from '../mise-en-ligne/envois';
import { boutonDuOui } from './outils-mise-en-ligne';
import { BUDGET_MAX_MICRO_EUR, BUDGET_MIN_MICRO_EUR, type AuteurBudget, type IssueReglage, type VueBudget } from '../budget-meta/reglage';

/** Le budget mensuel des messages WhatsApp tel que Claude le lit (les mêmes champs que `GET /v1/message-budget`). */
function vueBudgetMcp(v: VueBudget) {
  const numero = { carte: 'card', ligne: 'credit_line', aucun: 'none' } as const;
  return {
    amount_eur: v.montantEuros, month: v.mois, spent_eur: v.consommeEuros, remaining_eur: v.restantEuros, since: v.depuis,
    number_billing: numero[v.numero],
  };
}

/** Le réglage du budget pour Claude : la MÊME fonction que `PATCH /v1/message-budget`, au nom d'un administrateur. */
export interface DepsBudgetMessagesMcp {
  lire(tenantId: string): Promise<VueBudget>;
  fixer(tenantId: string, montantEuros: number | null, auteur: AuteurBudget): Promise<IssueReglage>;
}

/**
 * CE QU'UNE FREE FAIT DEPUIS CLAUDE CODE PLUTÔT QUE DANS LA CONSOLE (spec offres v2, livraison 4) : créer la clé de son
 * application, et payer le Pro. Les MÊMES fonctions que la console (`creerCleApi`, `ouvrirPro`) : l'outil n'y ajoute que
 * la personne (un consentement OAuth, que seul un administrateur donne) et le plafond des opérations lourdes.
 */
export interface DepsOffreMcp {
  /**
   * Le paiement du Pro, la MÊME ouverture que `POST /offre/paiement` (`ouvrirPro`, `src/stripe/pro.ts`). De Solo à Pro, elle rend
   * la page de Stripe où payer la différence (`monteeAPayer`) ; de Pro à Solo, rien n'est à payer : elle refuse avec le code
   * `CHANGEMENT_AU_CLIC`, et l'outil prépare le clic. 🔴 `claude` et rien d'autre : le type interdit à un outil de se dire la
   * page Offre ou le clic, les deux seuls qui changent un abonnement sans page de Stripe.
   */
  ouvrir(
    tenantId: string, periodicite: PeriodicitePro, payeur: string, retour: Extract<RetourPro, 'claude'>, formule: FormulePayee,
  ): Promise<Issue<{ url: string; portail: boolean; essai?: { finLe: string | null }; monteeAPayer?: 'stripe' | 'page_offre' }>>;
  /**
   * L'attente du paiement (`get_plan`, `attendre_formule`). `formuleVivante` : celle de l'abonnement, lue en BASE (le webhook de
   * Stripe l'écrit, parfois sur une autre copie de l'API) ; `invalider` : oublie l'offre que cette copie gardait.
   */
  attente: {
    formuleVivante(tenantId: string): Promise<FormulePayee | null>;
    invalider(tenantId: string): void;
    attendre(ms: number): Promise<void>;
    maintenant(): number;
  };
}

/**
 * L'ATTENTE NE REND PAS LA MAIN, la leçon de `RAPPEL_ATTENTE` (`./connexion-numero.ts`) : taper sa carte prend une à deux minutes,
 * un appel en attend moins d'une demie, et l'IA qui finit son tour ne peut plus rien écrire avant le prochain message.
 */
const SANS_RENDRE_LA_MAIN = 'sans rendre la main : dès que vous la rendez, vous ne pouvez plus rien écrire avant le prochain message de '
  + 'la personne, et elle est sur la page de paiement, pas ici. Ne lui demandez pas de vous faire signe pendant cette attente. Ne vous '
  + 'arrêtez qu’après une douzaine d’appels de suite sans paiement (cinq minutes environ), en lui disant alors de vous écrire quand elle a payé.';

/**
 * L'attente, dite dans les deux descriptions en FAITS : une consigne y est refusée par le répertoire de Claude
 * (`tests/mcp-repertoire.test.ts`), elle vit dans la `suite` rendue. Le CSM de la console ne la lit pas (`sansAttenteDuPaiement`) :
 * chaque appel y est un pas de modèle, et la personne doit pouvoir cliquer le bouton du panneau.
 */
export const ATTENTE_DU_PAIEMENT = {
  get_plan: 'After a payment link of subscribe_pro, attendre_formule makes it wait until that plan is paid and open '
    + `(${DELAI_ATTENTE_MS / 1000} seconds at most). formule_ouverte false comes alone with suite: no payment yet, and successive calls follow it `
    + 'until formule_ouverte true, which comes with the whole plan and is the only proof of the payment. ',
  subscribe_pro: 'After the link, successive calls of get_plan with attendre_formule (solo or pro) follow the payment until the plan '
    + 'is open; paying takes a few minutes. ',
} as const;

/**
 * ATTENDRE QU'UN PAIEMENT OUVRE LA FORMULE (Julien, 2026-12-28 : « que l'IA soit au courant que le client a changé de formule,
 * c'est ça le plus important »). Une lecture par pas, la main rendue avant la coupure du proxy, comme `watch_whatsapp_connection`.
 * 🔴 Jamais par le cache de l'offre, qui garderait l'ancienne formule ; et la vue rendue une fois ouverte est relue en base.
 */
export async function vueApresPaiement(
  deps: Pick<DepsMcp['offre'], 'vue'> & { pro: Pick<DepsOffreMcp, 'attente'> }, tenantId: string, formule: FormulePayee,
): Promise<{ formule_ouverte: false; suite: string } | (VueOffre & { formule_ouverte: true; suite: string })> {
  const { attente } = deps.pro;
  const debut = attente.maintenant();
  let ouverte = (await attente.formuleVivante(tenantId)) === formule;
  while (!ouverte && attente.maintenant() - debut + PAS_ATTENTE_MS <= DELAI_ATTENTE_MS) {
    await attente.attendre(PAS_ATTENTE_MS);
    ouverte = (await attente.formuleVivante(tenantId)) === formule;
  }
  const nom = NOM_FORMULE[formule];
  if (!ouverte) {
    return {
      formule_ouverte: false,
      suite: `Aucun paiement confirmé pour l’instant : la formule ${nom} n’est pas ouverte, ne dites pas qu’elle l’est. Rappelez tout de suite `
        + `get_plan avec attendre_formule = ${formule}, ${SANS_RENDRE_LA_MAIN} Si son lien ne s’ouvre plus, rappelez subscribe_pro pour un nouveau.`,
    };
  }
  attente.invalider(tenantId);
  return {
    ...await deps.vue(tenantId),
    formule_ouverte: true,
    suite: `Le paiement est confirmé, la formule ${nom} est ouverte : dites-le à la personne, puis reprenez ce qu’elle voulait faire `
      + '(un outil qui refuserait encore selon l’ancienne formule l’acceptera dans la demi-minute).',
  };
}

/** La suite d'un lien de paiement, dite à l'IA qui vient de le recevoir. `via` : le CSM de la console relit l'offre, sans attendre. */
function suiteDuPaiement(formule: FormulePayee, via: ViaMcp | undefined, lien?: string): string {
  const nom = NOM_FORMULE[formule];
  if (via === 'csm') return `${lien ?? 'La personne paie par le bouton du panneau'}. Quand elle revient, relisez get_plan : ne dites la formule ${nom} ouverte que s’il le dit.`;
  return `${lien ?? 'Donnez ce lien à la personne'}, puis appelez aussitôt get_plan avec attendre_formule = ${formule} : il attend le paiement et dit `
    + `quand la formule ${nom} est ouverte. Confirmez-le alors à la personne, jamais avant ; d’ici là, rappelez-le ${SANS_RENDRE_LA_MAIN}`;
}

/**
 * Les droits qu'une clé créée par Claude peut porter : une clé à droits LIMITÉS (spec offres v2). Ni le MCP, ni les
 * webhooks, ni la suppression de contacts : ces clés-là se créent dans la console. La lecture des fils et des contacts
 * en fait partie depuis le lot 13 : l'application d'un vibe codeur lit le fil pour répondre.
 * 🔴 Une clé créée ici reste rattachée à l'autorisation de l'application qui l'a demandée (lot D de l'audit, 0282) :
 * un admin qui révoque cette application dans la console révoque la clé avec elle. Les autres fins de l'autorisation
 * (déconnexion par le client, jeton rejoué, fin de vie) la laissent vivre, décision de Julien du 2026-11-06.
 */
const DROITS_PAR_CLAUDE = ['contacts:read', 'contacts:write', 'sends:create', 'conversations:read', 'templates:write'] as const satisfies readonly ApiScope[];

/**
 * La prise de l'option ligne de crédit depuis Claude (`take_credit_line`, plan 2026-11-13) : la MÊME ouverture que l'onglet
 * de la console (`ouvrirOption`, câblée avec l'origine `claude`, retour sur la page publique « paiement reçu »), et l'option
 * vivante de l'espace, pour que Claude sache si elle est payée sans ouvrir un second paiement.
 */
export interface DepsOptionMcp {
  ouvrir(tenantId: string, places: number, payeur: string): Promise<Issue<{ url: string }>>;
  etat(tenantId: string): Promise<{ statut: StatutOption; places: number } | null>;
}

const PERIODICITES: readonly PeriodicitePro[] = ['mois', 'an'];

/**
 * Les factures et le tarif réel du Pro (B10, livraison 6a) : les MÊMES lectures chez Stripe que l'onglet Facturation de la
 * page Offre (`facturesDeLEspace`, `tarifDuPro`).
 */
export type DepsGestionOffreMcp = Pick<OffrePaiementRouteDeps, 'factures' | 'tarif'>;

/** Les quantités de l'offre, sous leur nom d'argument. */
const ARTICLES: Readonly<Record<string, ObjetQuantite>> = { seats: 'sieges', contact_packs: 'packs', credit_line_places: 'places' };
const QUE_PREPARE = 'Nothing changes before an administrator clicks the button of go_live in the console (the person clicks it, '
  + 'never you): show the summary, then give the link. Returns the summary and go_live.';

export const OUTILS_OFFRE: OutilMcp[] = [
  {
    ...ficheOutilMcp('create_api_key'),
    fonction: null,
    description:
      'Creates an API key for the workspace\'s application, the one its code uses to call the API. The key is shown ONCE, '
      + 'in this result, and it passes through this conversation with the assistant: put it at once in the application\'s '
      + `.env file as ${VARIABLE_CLE} (a file git does not track), never in the code, and revoke it if it leaks (revoke_api_key, `
      + `or the console API keys page). Without scopes, the application key's: ${DROITS_CLE_APPLICATION.join(', ')}. Only limited scopes; a key `
      + 'with MCP, webhook or contact deletion scopes is created in the console. The plan caps active keys '
      + '(the refusal plan_limit_reached says so; revoking one frees a place). The key stays tied to this connection of '
      + 'the assistant: an administrator who revokes this connection in the console (Authorized applications) revokes '
      + 'the key with it, and the application that uses it stops. ' + LOURDE,
    // Une clé de plus à chaque appel ; rien ne sort chez un tiers.
    annotations: ecriture('Create an API key', false, false),
    entree: {
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 100, description: 'A name to recognise the key, e.g. "My application".' },
        scopes: {
          type: 'array', items: { type: 'string', enum: [...DROITS_PAR_CLAUDE] }, minItems: 1,
          description: 'The scopes of the key; omit for the application key\'s.',
        },
      },
      required: ['name'],
    },
    ecran: () => LISTES.cles,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      // La personne de la console (son CSM, lot 4) n'a pas d'autorisation où rattacher la clé, et une clé rendue en clair
      // ne passe pas par sa conversation : elle se crée sur la page Clés d'API (l'outil lui est aussi fermé, en amont).
      if (p.autorisationId === null) {
        throw new RefusOutil('une clé d’API se crée sur la page Clés d’API de la console, pas par l’accompagnement', 'forbidden');
      }
      const autorisationId = p.autorisationId;
      const nom = texteObligatoire(args, 'name', 100);
      const permis: readonly string[] = DROITS_PAR_CLAUDE;
      if (args.scopes !== undefined && (!Array.isArray(args.scopes) || !args.scopes.every((s) => typeof s === 'string' && permis.includes(s)))) {
        throw new RefusOutil('scopes : une liste de droits, parmi ' + DROITS_PAR_CLAUDE.join(', ')
          + ' ; une clé aux droits plus larges (MCP, webhooks, suppression de contacts) se crée dans la console', 'invalid_args');
      }
      const scopes = (args.scopes as string[] | undefined) ?? [...DROITS_CLE_APPLICATION];
      await plafondCouteux(deps, tenantId);
      const cle = valeurOuRefus(await creerCleApi(
        deps.cles, tenantId, { name: nom, scopes }, { userId: p.userId, email: null }, { via: 'mcp', autorisationId },
      ));
      return { ...cle, variable: VARIABLE_CLE, montree_une_fois: true };
    },
  },
  {
    ...ficheOutilMcp('subscribe_pro'),
    fonction: null,
    description:
      'Opens the payment of the Pro plan and returns the URL of the Stripe checkout page; the payment itself is made by the '
      + `person on that page (monthly: €${PRIX_PRO_HT_CENTIMES.mois / 100}, yearly: €${PRIX_PRO_HT_CENTIMES.an / 100}, `
      + 'EXCLUDING TAX, the tax calculated by Stripe from the country and VAT number entered there; a workspace that pays in another '
      + 'currency has its own prices, get_plan gives them: the result then has montant_ht and devise). The plan switches '
      + 'once Stripe has confirmed it, not before (get_plan). '
      + ATTENTE_DU_PAIEMENT.subscribe_pro
      + 'A workspace that never had a paid plan nor a trial gets a FREE TRIAL '
      + 'instead, with no card and no payment page: Pro 14 days, Solo 7 days; the plan opens at once and the result is '
      + 'essai: true with essai_fin_le, and no url (nothing to pay; at the end, without payment, the workspace goes back to '
      + 'Free). The trial STARTS when the WhatsApp number is connected: until then essai_fin_le is null and the trial does not '
      + 'run out. Called again during that trial, or once a trial was taken, it opens the payment, charged at once (no trial '
      + 'on Stripe). A Business or Entreprise workspace is refused: its plan is set by '
      + 'Messaging Me, not paid online. A workspace already on Pro gets its Stripe portal instead (portail: true); '
      + 'an Entreprise workspace is refused. '
      + `formule (optional, default pro): solo opens the Solo plan instead (monthly: €${PRIX_SOLO_HT_CENTIMES.mois / 100}, yearly: `
      + `€${PRIX_SOLO_HT_CENTIMES.an / 100}, excluding tax), ONLY when get_plan gives prixSolo (otherwise it is not on `
      + 'sale and is refused). From a paid Solo to Pro (depuis_formule: solo), url is the Stripe page that shows and charges the '
      + 'difference, pro rata (difference_ht_eur is for a full period), on the same subscription: nothing is charged before the '
      + 'person confirms there. That link expires after 5 minutes if it is not opened: call again for a new one. When Stripe '
      + 'cannot open it, page_offre comes instead of url: the Plan page of the console, where an administrator clicks '
      + '"Passer en Pro maintenant". From a paid Pro to Solo there is nothing to pay, so no url: the call only PREPARES the '
      + 'change and returns a summary and go_live. Nothing changes before an administrator clicks the button of go_live in the '
      + 'console (the person clicks it, never you): show the summary, then give the link. The click cancels Pro at the end of the '
      + 'paid period (descente_le), then Solo starts on the same card; set_pro_cancellation with cancel false cancels both. '
      + 'Either way the running billing period is kept: periodicite must '
      + 'be the one of the running subscription (get_plan, abonnement.periodicite), any other is refused with the price that '
      + 'applies, nothing changed. ' + LOURDE,
    // Monde ouvert : elle crée une session chez Stripe. Non idempotente : une session de plus à chaque appel.
    annotations: ecriture('Open the Pro plan payment', false, true),
    entree: {
      type: 'object',
      properties: {
        periodicite: { type: 'string', enum: [...PERIODICITES], description: 'mois (monthly) or an (yearly).' },
        formule: { type: 'string', enum: ['pro', 'solo'], description: 'pro (default) or solo.' },
      },
      required: ['periodicite'],
    },
    ecran: () => LISTES.offre,
    async executer(deps, tenantId, args, personne, via) {
      const payeur = signataire(personne);
      const periodicite = args.periodicite;
      if (periodicite !== 'mois' && periodicite !== 'an') throw new RefusOutil('periodicite : mois ou an', 'invalid_args');
      const formule = args.formule ?? 'pro';
      if (formule !== 'pro' && formule !== 'solo') throw new RefusOutil('formule : pro ou solo', 'invalid_args');
      await plafondCouteux(deps, tenantId);
      // Retour sur la page publique « paiement reçu » : la personne de Claude Code n'a pas de session de console.
      const ouvert = await deps.offre.pro.ouvrir(tenantId, periodicite, payeur, 'claude', formule);
      // 🔴 De Pro à Solo, rien à payer, donc aucune page de Stripe : `ouvrirPro` l'a jugé possible, et seul un clic le programme.
      if (!ouvert.ok && ouvert.details?.code === CHANGEMENT_AU_CLIC) {
        const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, personneRequise(personne), [{ type: 'changer_formule', vers: formule, periodicite }]));
        // Le récapitulatif dit déjà le prix et les dates : la vue illisible ne prive pas la personne de son bouton.
        const vue = await deps.offre.vue(tenantId).catch(() => null);
        return {
          formule, periodicite,
          ...(vue === null ? {} : {
            ...montantHt('montant_ht_eur', TARIFS_HT[vue.devise.code][formule][periodicite], vue.devise.code),
            descente_le: vue.abonnement?.finPrevueLe ?? vue.abonnement?.prochaineEcheanceLe ?? null,
          }),
          recapitulatif: oui.recapitulatif, go_live: boutonDuOui(oui),
        };
      }
      const p = valeurOuRefus(ouvert);
      // L'essai sans carte (2026-12-17) : l'espace y avait droit, `ouvrirPro` l'a ouvert au lieu de Stripe. Rien à payer,
      // aucune adresse à donner. Un essai qui court déjà, ou déjà pris, rend le paiement, comme avant.
      if (p.essai) return { essai: true, formule, essai_fin_le: p.essai.finLe, rien_a_payer: true };
      // Le portail d'un espace déjà Pro n'est pas un paiement : aucun montant que Claude annoncerait « à payer ».
      if (p.portail) return { url: p.url, portail: true };
      // La vue dit la devise de l'espace et son essai ; illisible, elle ne prive pas la personne de son lien, le montant se tait.
      const vue = await deps.offre.vue(tenantId).catch(() => null);
      const prix = vue === null ? null : TARIFS_HT[vue.devise.code];
      const montant = vue === null || prix === null ? {} : montantHt('montant_ht_eur', prix[formule][periodicite], vue.devise.code);
      if (p.monteeAPayer) {
        return {
          ...(p.monteeAPayer === 'stripe' ? { url: p.url, expire_dans_minutes: 5 } : { page_offre: p.url }),
          periodicite, formule, depuis_formule: 'solo',
          ...montant,
          ...(vue === null || prix === null ? {} : montantHt('difference_ht_eur', prix.pro[periodicite] - prix.solo[periodicite], vue.devise.code)),
          suite: suiteDuPaiement(formule, via, p.monteeAPayer === 'stripe' ? undefined
            : 'Stripe n’a pas pu ouvrir la page de ce paiement : donnez ce lien, la page Offre de la console, où un administrateur clique sur '
              + '« Passer en Pro maintenant » ; rien n’est débité avant ce clic'),
        };
      }
      return {
        url: p.url,
        periodicite,
        formule,
        portail: false,
        // Payer pendant l'essai sans carte y met fin.
        ...(vue !== null && vue.essai.formule !== null ? { essai_en_cours: true } : {}),
        ...montant,
        taxe: 'calculée par Stripe sur la page de paiement, selon le pays et le numéro de TVA saisis',
        suite: suiteDuPaiement(formule, via),
      };
    },
  },
  {
    ...ficheOutilMcp('take_credit_line'),
    fonction: null,
    description:
      'Opens the payment of the Credit line option and returns the URL of the Stripe checkout page; the payment itself is '
      + 'made by the person on that page. With the option, the WhatsApp messages of the workspace numbers are paid by '
      + 'the Messaging Me credit line, prepaid by the person (buy_credit, credit "whatsapp"), with no card at Meta: '
      + `€${PRIX_OPTION_WA_HT_CENTIMES / 100} EXCLUDING TAX per number per month (or its price in the workspace currency, get_credit gives it), paid when taken, even during the trial `
      + 'of the Pro plan. It is taken on a Pro workspace (or a confirmed Business): first subscribe_pro, then wait until '
      + 'get_plan shows Pro, then this tool, ALWAYS before start_whatsapp_connection: a number connected with its card at '
      + 'Meta can no longer move onto the credit line (refusal numero_avec_carte; the person writes to Support). Once '
      + 'Stripe has confirmed it, the connection link opens without a card at Meta. A credit line does not pay a number '
      + 'that keeps the WhatsApp Business app. Called again while the option exists, it opens nothing and returns '
      + 'deja_prise with its statut (actif: paid; en_retard: a payment is due) and its places. Refusals keep their code: '
      + 'option_avec_le_pro (not on Pro), option_inutile (Entreprise, already included), option_apres_essai (a Business '
      + 'not confirmed yet), formule_en_retard, option_en_cours (another payment is opening: retry in a few seconds). '
      + LOURDE,
    // Monde ouvert : elle crée une session chez Stripe. Non idempotente : une session de plus à chaque appel.
    annotations: ecriture('Take the credit line option', false, true),
    entree: {
      type: 'object',
      properties: {
        places: {
          type: 'integer', minimum: 1, maximum: PLACES_OPTION_MAX,
          description: `How many numbers the option covers (1 by default; beyond ${PLACES_OPTION_MAX}, contact us).`,
        },
      },
    },
    ecran: () => LISTES.offre,
    async executer(deps, tenantId, args, personne) {
      const payeur = signataire(personne);
      const places = args.places ?? 1;
      if (typeof places !== 'number' || !Number.isInteger(places) || places < 1 || places > PLACES_OPTION_MAX) {
        throw new RefusOutil(`places : un entier de 1 à ${PLACES_OPTION_MAX}`, 'invalid_args');
      }
      await plafondCouteux(deps, tenantId);
      // Déjà prise : son état, jamais un second paiement (la prise le refuserait, sans dire si elle est payée).
      const vivante = await deps.offre.option.etat(tenantId);
      if (vivante !== null) return { deja_prise: true, statut: vivante.statut, places: vivante.places };
      const o = valeurOuRefus(await deps.offre.option.ouvrir(tenantId, places, payeur));
      const devise = await deps.offre.vue(tenantId).then((v) => v.devise.code, () => null);
      return {
        url: o.url,
        places,
        ...(devise === null ? {} : montantHt('montant_ht_eur_par_mois', places * TARIFS_HT[devise].ligneCredit.mois, devise)),
        taxe: 'calculée par Stripe sur la page de paiement, selon le pays et le numéro de TVA saisis',
      };
    },
  },
  {
    ...ficheOutilMcp('get_billing'),
    fonction: null,
    description:
      'The billing of the workspace, read at Stripe as the Billing tab of the console Plan page shows it: the latest '
      + 'invoices, most recent first, each with its date, what it bills (objet: pro, numero for the provided number, '
      + 'option_ligne_credit, recharge_ligne_credit, recharge_credit_ia, autre with its Stripe label), its total including tax, '
      + 'its status (payee, a_regler, impayee, annulee) and the links of its page and its PDF; plus_sur_stripe says older '
      + 'ones are on the Stripe portal (subscribe_pro gives it to a Pro workspace). And tarif, the real price of the running '
      + 'Pro read on its subscription: the price excluding tax per period, that of one extra user (null without an extra '
      + 'user paid), and remise when a promo code applies (the invoices then give the amount paid); null without a running '
      + 'Pro, and tarif_illisible: true when Stripe could not give the price (the invoices are still given). A workspace '
      + 'that never paid has no invoice.',
    annotations: lecture('Read the invoices and the price', true),
    entree: { type: 'object', properties: {} },
    async executer(deps, tenantId, _args, personne) {
      const payeur = signataire(personne);
      const [f, t] = await Promise.all([deps.offre.gestion.factures(tenantId, payeur), deps.offre.gestion.tarif(tenantId, payeur)]);
      const factures = valeurOuRefus(f);
      // Sans Pro en cours, pas de tarif à lire ; un tarif illisible chez Stripe ne cache pas les factures.
      const sansTarif = !t.ok && (t.details?.code === 'aucun_pro' || t.details?.code === 'tarif_impossible');
      const tarif = sansTarif ? null : valeurOuRefus(t);
      return {
        factures: factures.factures.map((x) => ({
          id: x.id, numero: x.numero, le: x.le, objet: x.objet, libelle: x.libelle, ...montantHt('total_ttc_eur', x.totalCentimes, x.devise),
          devise: x.devise, statut: x.statut, url_page: x.urlPage, url_pdf: x.urlPdf,
        })),
        plus_sur_stripe: factures.plusSurStripe,
        tarif: tarif === null ? null : {
          ...montantHt('pro_ht_eur', tarif.proHtCentimes, tarif.devise),
          ...montantHt('siege_ht_eur', tarif.siegeHtCentimes, tarif.devise),
          remise: tarif.remise,
        },
        ...(!t.ok && t.details?.code === 'tarif_impossible' ? { tarif_illisible: true } : {}),
      };
    },
  },
  {
    ...ficheOutilMcp('change_plan_quantity'),
    fonction: null,
    description:
      'Prepares adding or removing ONE paid unit of the plan, as the console does: an extra user of the Pro plan (seats), '
      + 'a pack of 1,000 contacts (contact_packs, Pro or Business) or a number on the Credit line option '
      + '(credit_line_places: on a Pro or Business whose option is paid and has no end set, up to the places maximum). An '
      + 'addition charges the card of the subscription at the click (the prorata until the end of the period; during a Pro '
      + 'trial, nothing is charged before it ends); the first pack of a Business gives a Stripe payment page instead, after '
      + 'the click; a removal refunds nothing, and is refused while the active members, the counted contacts or the covered '
      + 'numbers do not fit in what remains. get_plan gives the users and packs bought (sieges.achetes, '
      + 'packsContacts.achetes) and their price, get_credit the places of the credit line (ligne_de_credit.option.places). '
      + 'The click refuses if the number changed meanwhile. If a click ends on an invoice to pay (a payment waiting, for '
      + 'instance a card asking for an authentication: the go-live gives its link), do NOT prepare the same addition '
      + 'again: it would be charged a second time; the person pays that invoice. ' + QUE_PREPARE,
    annotations: ecriture('Prepare a change of a paid quantity', false, false),
    entree: {
      type: 'object',
      properties: {
        item: { type: 'string', enum: Object.keys(ARTICLES), description: 'seats, contact_packs or credit_line_places.' },
        change: { type: 'string', enum: ['add', 'remove'], description: 'add or remove one unit.' },
      },
      required: ['item', 'change'],
    },
    ecran: () => LISTES.offre,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const objet = typeof args.item === 'string' && Object.hasOwn(ARTICLES, args.item) ? ARTICLES[args.item]! : null;
      if (objet === null) throw new RefusOutil('item : seats, contact_packs ou credit_line_places', 'invalid_args');
      if (args.change !== 'add' && args.change !== 'remove') throw new RefusOutil('change : add ou remove', 'invalid_args');
      // D'où le pas part : ce que la console affiche. Une quantité hors vente part de 0, et le relevé du oui le refuse avec sa phrase.
      let depuis: number;
      if (objet === 'places') {
        depuis = (await deps.offre.option.etat(tenantId))?.places ?? 0;
      } else {
        const vue = await deps.offre.vue(tenantId);
        depuis = (objet === 'sieges' ? vue.sieges?.achetes : vue.packsContacts?.achetes) ?? 0;
      }
      if (args.change === 'remove' && depuis === 0) throw new RefusOutil('rien à retirer : aucune unité de cette sorte n’est payée', 'conflict');
      const cible = args.change === 'add' ? depuis + 1 : depuis - 1;
      const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, p, [{ type: 'quantite_offre', objet, depuis, cible }]));
      return { item: args.item, depuis, cible, recapitulatif: oui.recapitulatif, go_live: boutonDuOui(oui) };
    },
  },
  {
    ...ficheOutilMcp('set_pro_cancellation'),
    fonction: null,
    description:
      'Prepares cancelling the Pro plan (cancel true: it stays open until the end of the paid period or of the trial, then '
      + 'the workspace goes back to Free; nothing is refunded), or withdrawing that cancellation while Pro still runs '
      + '(cancel false: it goes on and renews on the same card), as the console Plan page does. get_plan tells where the '
      + 'subscription stands (abonnement.statut, finPrevueLe). ' + QUE_PREPARE,
    annotations: ecriture('Prepare cancelling or keeping the Pro plan', false, false),
    entree: {
      type: 'object',
      properties: { cancel: { type: 'boolean', description: 'true cancels at the end of the period; false withdraws the cancellation.' } },
      required: ['cancel'],
    },
    ecran: () => LISTES.offre,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      if (typeof args.cancel !== 'boolean') throw new RefusOutil('cancel : true ou false', 'invalid_args');
      const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, p, [{ type: 'resiliation_pro', resilier: args.cancel }]));
      return { cancel: args.cancel, recapitulatif: oui.recapitulatif, go_live: boutonDuOui(oui) };
    },
  },
  {
    ...ficheOutilMcp('start_pro_now'),
    fonction: null,
    description:
      'Prepares starting the Pro plan now, during its free trial, as the console Plan page does: at the click, Stripe '
      + 'charges at once the first payment on the card taken at the start of the trial; if it refuses, nothing changes and '
      + 'the trial goes on. Refused outside a running trial, and while a cancellation is set (set_pro_cancellation with '
      + 'cancel false first). The Credit line option does not need it: it is taken during the trial (take_credit_line). '
      + QUE_PREPARE,
    annotations: ecriture('Prepare starting the Pro plan now', false, false),
    entree: { type: 'object', properties: {} },
    ecran: () => LISTES.offre,
    async executer(deps, tenantId, _args, personne) {
      const p = personneRequise(personne);
      const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, p, [{ type: 'demarrer_pro' }]));
      return { recapitulatif: oui.recapitulatif, go_live: boutonDuOui(oui) };
    },
  },
  {
    ...ficheOutilMcp('get_message_budget'),
    fonction: null,
    description:
      'The monthly WhatsApp message budget of the workspace, in euros excluding VAT, for a number paid by card at Meta: '
      + 'amount_eur (null without a budget: nothing is capped), month (Paris time), spent_eur this month, remaining_eur, since '
      + '(when it was set; that first month counts from then) and number_billing (card: the budget applies; credit_line '
      + 'or none: it does not). Messaging Me stops sending any message Meta charges for once the month\'s messages, '
      + 'counted at Meta\'s highest rate for the recipient\'s country, would exceed it; a campaign stops there and its next '
      + 'WhatsApp recipients are skipped, never resent later. Messages Meta does not charge for still go out: a reply within '
      + 'the 24-hour window, within the free service allowance of the number, and a utility template sent while the '
      + 'customer\'s window is open, in a workspace with one number. '
      + 'Limits: the budget is excluding VAT; messages sent outside Messaging Me (the WhatsApp Business app, another app on the '
      + 'same WhatsApp account) and the replies of the Meta Business Agent are neither stopped nor counted; a Meta price change '
      + 'not yet loaded can skew the count; a WhatsApp account billed in another currency than euros adds the exchange rate. '
      + 'It is not a guarantee on Meta\'s invoice.',
    annotations: lecture('Read the WhatsApp message budget', false),
    entree: { type: 'object', properties: {} },
    async executer(deps, tenantId) {
      return vueBudgetMcp(await deps.budgetMessages.lire(tenantId));
    },
  },
  {
    ...ficheOutilMcp('set_message_budget'),
    fonction: null,
    description:
      'Sets, raises, lowers or removes the monthly WhatsApp message budget of the workspace, in euros excluding VAT, as an '
      + 'administrator: amount_eur from 0.01 to 100,000 with two decimals at most, or null to remove it (nothing is capped '
      + 'any more). The amount is the user\'s own figure, never an invented one. It applies at once: lowered under what this '
      + 'month has used, every message Meta charges for is refused until the 1st; raised, new sends are accepted again, while '
      + 'campaign recipients already skipped are not resent. Returns the budget as get_message_budget does. '
      + 'Limits: the budget is excluding VAT; messages sent outside Messaging Me (the WhatsApp Business app, another app on the '
      + 'same WhatsApp account) and the replies of the Meta Business Agent are neither stopped nor counted; a Meta price change '
      + 'not yet loaded can skew the count; a WhatsApp account billed in another currency than euros adds the exchange rate. '
      + 'It is not a guarantee on Meta\'s invoice.',
    ecran: () => LISTES.offre,
    annotations: ecriture('Set the WhatsApp message budget', true, false),
    entree: {
      type: 'object',
      properties: {
        amount_eur: {
          type: ['number', 'null'], minimum: BUDGET_MIN_MICRO_EUR / 1_000_000, maximum: BUDGET_MAX_MICRO_EUR / 1_000_000,
          description: 'The monthly budget in euros excluding VAT, two decimals at most; null removes the budget.',
        },
      },
      required: ['amount_eur'],
      additionalProperties: false,
    },
    async executer(deps, tenantId, args, personne) {
      const montant = args.amount_eur;
      if (montant !== null && typeof montant !== 'number') throw new RefusOutil('amount_eur : un nombre d’euros, ou null pour retirer le budget', 'invalid_args');
      const issue = await deps.budgetMessages.fixer(tenantId, montant, { userId: signataire(personne), email: null, admin: true });
      if (!issue.ok) throw new RefusOutil(issue.message, issue.code === 'invalid_body' ? 'invalid_args' : 'conflict', { cause: issue.code });
      return vueBudgetMcp(issue.vue);
    },
  },
];

