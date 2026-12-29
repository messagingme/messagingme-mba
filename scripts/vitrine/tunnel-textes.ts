// scripts/vitrine/tunnel-textes.ts
// Les textes du tunnel du numéro WhatsApp, en français et en anglais : l'arbre de Julien du 2026-10-30, le même sur
// chaque page qui le porte (la page « Démarrer », Boutiques Shopify, SaaS et app builders), que `tunnel.ts` assemble.
// Plan `docs/superpowers/plans/2026-10-30-tunnel-numero-generique.md`. Le 2026-10-31, Julien y ajoute une quatrième
// question : sans compte Meta Business ni application, « Avez-vous déjà un numéro ? ». Le 2026-11-06, une cinquième, juste
// après l'offre : qui paie Meta (révision du Crédit WhatsApp, lot B). La vente du Crédit WhatsApp est ouverte depuis le
// 2026-11-11 (lot 3v-2) : sa réponse dit où il se prend, la console. Le 2026-11-12 (plan
// `docs/superpowers/plans/2026-11-12-arbre-numero-sans-application.md`), sans compte Meta Business ni application, on ne
// fait plus télécharger l'application : un numéro, le numéro API ; aucun, un numéro de chez nous relié par la fenêtre de
// Meta, qui crée le compte en chemin. Plus de numéro fourni mis dans l'application.
//
// 🔴 CE QUE LE TUNNEL NE DIT PLUS : le numéro relié par code, qui ne faisait que répondre (Julien, 2026-10-30 : « on
// supprime une bonne fois pour toutes l'option QR code »). Chaque voie mène à un numéro de l'API officielle, et
// l'application WhatsApp Business se garde. Ni « QR code » ni « coexistence » face au visiteur, ni « boutique » dans
// les questions : seule la demande à coller s'adapte à la page d'origine (`Origine`).
// Les chiffres viennent du code : les offres de `src/offres/offres.ts`, le numéro fourni de `src/stripe/abonnement.ts`
// (`PRIX_NUMERO_AFFICHE_HT_CENTIMES`, gardé égal par `tests/vitrine-tunnel.test.ts`).
// Les textes sont du HTML écrit par nous (`&nbsp;` compris) ; le français reçoit ses espaces insécables à l'assemblage.

import { DROITS, ESSAI_PRO_JOURS, ESSAI_SOLO_JOURS, PRIX_BUSINESS_HT_CENTIMES, PRIX_PRO_HT_CENTIMES, PRIX_SOLO_HT_CENTIMES } from '../../src/offres/offres';
import { PRIX_OPTION_WA_HT_CENTIMES } from '../../src/stripe/option-credit-whatsapp';
import { AIDE_COMPTE_META_BUSINESS, AIDE_PAYER_META } from '../../web/lib/partage/aide-connexion';
import { ETAPES_NUMERO_FOURNI } from '../../web/lib/partage/etapes-numero-fourni';
import type { Langue } from './cas-textes';

/** Le chemin d'une page de la vitrine, depuis son adresse partagée avec la console et Claude (lot 4b). */
const chemin = (adresse: string): string => new URL(adresse).pathname;

/**
 * L'onglet Crédit WhatsApp de la page Offre de la console, où l'option se prend depuis l'ouverture de la vente (lot 3v-2).
 * `&amp;` : elle entre dans du HTML (la réponse du tunnel, le lien de « Payer Meta »), qui ne passe pas par l'outil anglais.
 */
export const OFFRE_CREDIT_WHATSAPP: Readonly<Record<Langue, string>> = {
  fr: 'https://console.messagingme.app/offre?tab=whatsapp',
  en: 'https://console.messagingme.app/offre?tab=whatsapp&amp;lang=en',
};

/**
 * Le code du numéro fourni par la fenêtre de Meta, en deux phrases de la source unique (aide à la connexion, lots 2c
 * et 3a) : l'étape de l'appel (« Phone call », surtout pas « Text message ») et celle du code qui s'affiche sur la page.
 */
const codeParLAppel = (langue: Langue): string => {
  const appel = ETAPES_NUMERO_FOURNI.find((e) => e.insiste)!;
  const code = ETAPES_NUMERO_FOURNI[ETAPES_NUMERO_FOURNI.indexOf(appel) + 1]!;
  return `${appel[langue]} ${code[langue]}`;
};

/** Le numéro fourni, en centimes par mois : la valeur de `PRIX_NUMERO_HT_CENTIMES`, gardée égale par le test. */
export const PRIX_NUMERO_AFFICHE_HT_CENTIMES = 350;

/** La ligne de crédit depuis Claude (plan 2026-11-13) : l'option payée d'abord, le lien ensuite. */
const ligneDAbord = (langue: Langue): string => (langue === 'fr'
  ? `Claude ouvre d’abord le paiement de l’option, ${euros(PRIX_OPTION_WA_HT_CENTIMES, 'fr')} par numéro et par mois, payée dès sa prise, même pendant l’essai de la formule Pro. Une fois l’option payée, il vous donne le lien : la fenêtre de Meta relie votre numéro sans demander de moyen de paiement. Dans ChatGPT et Codex, prenez d’abord l’option dans la console, page Offre, onglet « Ligne de crédit ».`
  : `Claude first opens the payment of the option, ${euros(PRIX_OPTION_WA_HT_CENTIMES, 'en')} per number per month, paid when taken, even during the Pro plan trial. Once the option is paid, it gives you the link: Meta’s window connects your number without asking for a payment method. In ChatGPT and Codex, take the option in the console first, on the Plan page, “Credit line” tab.`);
/** 🔴 Rien ne se vend par ChatGPT ni Codex (`src/mcp/vente.ts`) : leur lien ne propose pas notre numéro, et la phrase à dire n'y suffit pas. */
const numeroDansLaConsole = (langue: Langue): string => (langue === 'fr'
  ? 'Dans ChatGPT et Codex, ce numéro se prend dans la console, sur la page « Connecter WhatsApp ».'
  : 'In ChatGPT and Codex, you get this number in the console, on the “Connect WhatsApp” page.');
const ligneRecharge = (langue: Langue): string => (langue === 'fr'
  ? 'Son solde part de zéro : rechargez votre ligne de crédit avant vos premiers modèles, Claude vous en donne le lien.'
  : 'Its balance starts at zero: top up your credit line before your first templates, Claude gives you the link.');

export const euros = (centimes: number, langue: Langue): string => {
  const entier = centimes % 100 === 0;
  const n = (centimes / 100).toFixed(entier ? 0 : 2);
  return langue === 'fr' ? `${n.replace('.', ',')}&nbsp;€` : `€${n}`;
};
/** Une limite chiffrée de l'offre ; une limite absente (illimitée) n'a rien à faire dans une phrase qui la chiffre. */
export const limite = (offre: 'base' | 'pro', nom: 'contacts' | 'envoisModelesMois' | 'utilisateurs'): number => {
  const v = DROITS[offre].limites[nom];
  if (v === null) throw new Error(`tunnel-textes : ${offre}.${nom} est illimité`);
  return v;
};
/** Une phrase du numéro qui ne dépend pas de l'offre. */
const memes = (p: string): Readonly<Record<OffreTunnel, string>> => ({ free: p, pro: p, solo: p });
export const milliers = (n: number, langue: Langue): string =>
  (langue === 'fr' ? n.toLocaleString('fr-FR').replace(/\s/g, '&nbsp;') : n.toLocaleString('en-US'));
/** L'icône de l'application WhatsApp Business (la bulle au « + »), à côté de la question qui la nomme. */
const LOGO_APPLICATION = '/img/logos/whatsapp-business.png';
/** Le logo de Meta, au-dessus de la question du compte Meta Business (Julien, 2026-11-13). */
const LOGO_META = '/img/logos/meta.png';
const META_BUSINESS = '<a href="https://business.facebook.com/" rel="noopener">business.facebook.com</a>';
/** Les fiches officielles de l'application WhatsApp Business (vérifiées le 2026-10-30 : 200, « WhatsApp Business App »). */
export const MAGASINS = {
  appStore: 'https://apps.apple.com/app/whatsapp-business/id1386412985',
  googlePlay: 'https://play.google.com/store/apps/details?id=com.whatsapp.w4b',
  metaBusiness: 'https://business.facebook.com/',
} as const;

/** La page qui porte le tunnel : la demande à coller en dépend, jamais les questions. */
export type Origine = 'generique' | 'shopify' | 'saas';
/** Les formules qui se branchent depuis le tunnel ; Business et Entreprise se décident avec nous (Julien, 2026-10-30). */
// Le Solo (Julien, 2026-12-17 : « pour que ça marche dans Claude Code ») : le chemin du Pro, le numéro payé à part comme
// la Free, sans ligne de crédit.
export type OffreTunnel = 'free' | 'pro' | 'solo';
export type FormuleTunnel = OffreTunnel | 'business' | 'entreprise';
/** Un lien externe, sous un mot du lexique ou dans une issue (les magasins d'applications, le compte Meta Business). */
/**
 * Un lien ; `bulle`, sa réponse courte, montrée sur place dans une bulle (survol ou clic) plutôt que de quitter le
 * tunnel (Julien, 2026-11-13), la page restant à un clic dans la bulle.
 */
export interface Lien { readonly libelle: string; readonly href: string; readonly bulle?: string }
/** Les icônes des deux magasins (Simple Icons, CC0), devant leur libellé : Julien, 2026-10-31, « les 2 petites icônes ». */
const ICONES: Readonly<Record<string, string>> = {
  [MAGASINS.appStore]: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"/></svg>',
  [MAGASINS.googlePlay]: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M22.018 13.298l-3.919 2.218-3.515-3.493 3.543-3.521 3.891 2.202a1.49 1.49 0 0 1 0 2.594zM1.337.924a1.486 1.486 0 0 0-.112.568v21.017c0 .217.045.419.124.6l11.155-11.087L1.337.924zm12.207 10.065l3.258-3.238L3.45.195a1.466 1.466 0 0 0-.946-.179l11.04 10.973zm0 2.067l-11 10.933c.298.036.612-.016.906-.183l13.324-7.54-3.23-3.21z"/></svg>',
};
/** Un lien externe en bouton, son icône devant quand il en a une : la note de l'application, les issues et le lexique. */
export const lienHtml = (l: Lien): string => `<a class="bouton bouton-trait" href="${l.href}" rel="noopener">${ICONES[l.href] ?? ''}${l.libelle}</a>`;

/** Une réponse mène à une autre question ou à une issue (`vers`) ; sans `vers`, elle montre l'aide de sa question.
 * `note` : une phrase qui s'affiche sous la question quand on la choisit (où vérifier son compte Meta Business).
 * `offre` : la réponse choisit la formule, et chaque issue ne montre ensuite que les boutons de cette formule.
 * `grisee` : la réponse ne se choisit pas dans le tunnel pour ces formules, et dit pourquoi ou où (le Crédit WhatsApp, qui
 * se prend dans la console, lot 3v-2) ; sous sa carte, elle compte comme une réponse qui mène quelque part. */
export interface Reponse {
  readonly libelle: string; readonly vers?: string; readonly note?: string; readonly offre?: FormuleTunnel;
  readonly grisee?: Readonly<Partial<Record<FormuleTunnel, string>>>;
  /** Les logos de Claude Code et de Codex en grand sur le bouton, son libellé en petit dessous (2026-11-14). */
  readonly assistants?: true;
  /** Le libellé là où toute IA convient (`DEMARRER`) ; les pages de code et Shopify, qui veulent le plugin, gardent `libelle`. */
  readonly libelleToutes?: string;
}
/** `voies` : des cartes côte à côte, et SOUS chacune la réponse de même rang (Julien, 2026-10-27 : sinon on ne sait
 * pas quel bouton va avec quelle carte) ; une réponse sans `vers` (« Je ne sais pas ») reste dessous. */
export interface Question { readonly id: string; readonly texte: string; readonly precision?: string;
  /** Une seconde ligne sous la précision, du même gris (« ce qui reste gratuit » sous la boutade du paiement, 2026-12-18). */
  readonly complement?: string; readonly aide?: string; readonly reponses: readonly Reponse[]; readonly voies?: readonly Voie[]; readonly logo?: string }
/**
 * Une carte d'un choix (une offre), avec ce qu'elle apporte et ce qu'elle coûte. `liens` : des liens texte sous ses
 * lignes (la carte du moyen de paiement chez Meta, aide à la connexion, lot 3a).
 */
export interface Voie {
  readonly titre: string; readonly plus: readonly string[]; readonly moins: readonly string[]; readonly liens?: readonly Lien[];
  /** Une mention mise en avant au-dessus du titre (l'essai du Pro, Julien, 2026-11-09 : « on comprend rien sinon »). */
  readonly badge?: string;
  /** Le titre au téléphone, avant le choix (2026-11-14) : le détail ne se lit qu'une fois la carte choisie. */
  readonly court?: string;
  /** Sous le titre court, en petit (2026-11-14). */
  readonly courtPrecision?: string;
  /** Le prix en grand sous le titre, et son unité dessous (les formules, 2026-11-13). */
  readonly prix?: string; readonly unite?: string;
  /** Une ligne au pied de la carte ; `{claude}` et `{codex}` y deviennent le logo et le nom de l'assistant. `noteToutes` : la
   * même là où toute IA convient (`libelleToutes`). */
  readonly note?: string; readonly noteToutes?: string;
}
/**
 * Une issue : `situation` se lit sans script, quand toutes les issues s'affichent l'une sous l'autre. `autre` mène à une
 * autre issue (le numéro API rappelle qu'on peut garder son application) ; `liens` : des boutons vers l'extérieur (les
 * magasins d'applications). Une issue de branchement porte `numero`, ce que la demande à coller dit du numéro, par
 * formule (le numéro fourni n'a pas le même prix), et `pasAPas`, la fiche d'aide de ce chemin, pour Pro ; une issue
 * `contact` (Business et Entreprise) finit sur la démo et le contact, sans demande à coller.
 */
export type Issue = {
  readonly id: string; readonly situation: string; readonly titre: string; readonly textes: readonly string[];
  /** Des textes propres à la formule choisie plus haut (`data-pour`, la règle de `site.css`), 2026-11-13. */
  readonly parOffre?: Readonly<Partial<Record<FormuleTunnel, readonly string[]>>>;
  /**
   * Le prix du numéro fourni selon la formule choisie plus haut (Julien, 2026-11-17, lot 5 : « quand tu as choisi le Pro,
   * ne pas parler du Free »), placé après le texte de rang `apres` (`data-pour`, la règle de `site.css`). Sans formule
   * choisie (le guide du centre d'aide), aucun prix, comme sa fin.
   */
  readonly prix?: { readonly apres: number; readonly free?: string; readonly pro: string; readonly solo?: string };
  readonly autre?: { readonly question: string; readonly lien: string; readonly vers: string };
  readonly liens?: readonly Lien[];
} & (
  | { readonly contact?: undefined; readonly console?: undefined; readonly numero: Readonly<Record<OffreTunnel, string>>; readonly pasAPas: string }
  | { readonly contact: true; readonly console?: undefined; readonly numero?: undefined; readonly pasAPas?: undefined }
  // La console (lot 3c ; en Free aussi depuis le 2026-12-29) : la création de l'espace et le pas-à-pas, sans demande à coller.
  | { readonly console: true; readonly contact?: undefined; readonly numero?: undefined; readonly pasAPas: string }
);
/** Un mot du lexique : le mot et sa phrase courte, visibles ; le détail et ses liens, au clic. */
export interface Mot { readonly terme: string; readonly court: string; readonly detail: string; readonly liens?: readonly Lien[] }

export interface TexteTunnel {
  readonly surtitre: string; readonly titre: readonly [string, string]; readonly chapeau: string;
  /** Les mots que personne ne comprend (Julien, 2026-10-24), repliés sous le tunnel, un par ligne et dépliables un à un
   * (Julien, 2026-10-30 : « ça donne pas envie de le lire »). Le titre ne compte pas les mots. */
  readonly lexique: { readonly titre: string; readonly termes: readonly Mot[] };
  readonly questions: readonly Question[]; readonly issues: readonly Issue[];
  readonly plus: string; readonly moins: string; readonly recommencer: string;
  /** Dans la bulle d'un lien, ce qui mène à sa page. */
  readonly lireFiche: string;
  /** L'étape en cours (`{n}` son rang, `{max}` le plus long parcours de l'arbre, que `tunnel.ts` calcule), et le mot
   * de l'issue. */
  readonly progression: string; readonly fin: string;
  /** Les mots des boutons de bout de tunnel : le titre de chaque offre, ses boutons, la demande et sa copie. */
  readonly appels: {
    readonly free: string; readonly pro: string; readonly solo: string; readonly plugin: string; readonly github: string;
    /** Le titre de la demande en Pro : `lien` mène au pas-à-pas du plugin, dont les étapes sont dans le bloc Free, caché. */
    /** Le titre du bloc Pro au bout de l'arbre : le Pro par Claude Code ou Codex (lot 3c), avec les trois étapes. */
    readonly proAssistant: string;
    /** Le même, en Solo. */
    readonly soloAssistant: string;
    /** Le titre du bloc Free au bout de la console (Julien, 2026-12-29). */
    readonly freeConsole: string;
    readonly copier: string; readonly copie: string;
    readonly compte: string; readonly pasAPas: string;
    /** La fin de Business et Entreprise : son titre, la démo et le contact. */
    readonly equipe: string; readonly demo: string; readonly contacter: string;
    /**
     * LES TROIS ÉTAPES DE LA FREE AVANT LA DEMANDE (Julien, 2026-11-09 : « avant de lui filer le texte à copier coller
     * dans Claude Code, il faut lui (re)donner les étapes », puis « c'est illisible […] des logos Claude Code ou Codex
     * avec la commande en face […] puis des copies d'écran des écrans suivants, faut être visuel ») : installer le plugin,
     * le relier à Messaging Me, coller la demande, presque sans texte. `tunnel.ts` pose le logo de chaque assistant et, en
     * face, ce qu'on y tape (les commandes de `web/lib/demarrer.ts`, celles des manifestes du plugin), avec un indice de
     * deux ou trois mots (`claude`, `codex`) ; à l'étape 2, les écrans de la page d'autorisation qui s'ouvre ensuite.
     * Une troisième ligne sert toute autre IA (`autre`, plan 2026-12-25, lot 4) : l'adresse du connecteur (`ADRESSE_MCP`)
     * à la place du plugin, puis la même autorisation et la même demande.
     */
    readonly etapesFree: {
      readonly installer: { readonly titre: string; readonly claude: string; readonly codex: string; readonly autre: string; readonly autreNote: string; readonly autreLien: string };
      readonly relier: {
        readonly titre: string; readonly obligatoire: string; readonly claude: string; readonly codex: string;
        readonly autre: string; readonly autreTexte: string;
        readonly navigateur: string;
        /** Ce que Codex voit sur la page d'autorisation, que le tunnel annonce (jaune de 76a0e2b4). */
        readonly codexNote: string;
        /** Le détour par e-mail, sa capture légendée (jaune de 76a0e2b4). */
        readonly detour: { readonly titre: string; readonly legende: string; readonly alt: string };
        /**
         * Les écrans de `/autoriser`, dans l'ordre : `site/img/demarrer/autoriser-<n>[-en].webp`, capturés sur la vraie
         * page par `web/e2e/captures/demarrer-autoriser.capture.ts` (`npm run aide:captures`).
         */
        readonly ecrans: readonly { readonly legende: string; readonly alt: string }[];
      };
      /**
       * L'étape 3 (Julien, 2026-11-16 : « /messagingme:demarrer avant le texte à copier coller ») : dans Claude Code, la
       * commande de la mise en service puis la demande à sa suite ; dans Codex, qui n'a pas nos commandes, la demande seule.
       */
      readonly lancer: { readonly titre: string; readonly claude: string; readonly codex: string; readonly codexTexte: string; readonly autre: string; readonly autreTexte: string };
    };
  };
  /** La demande à coller : son début (la page d'origine et l'offre), la phrase du numéro de l'issue, puis sa fin. */
  readonly demande: { readonly debut: Readonly<Record<Origine, Readonly<Record<OffreTunnel, string>>>>; readonly fin: Readonly<Record<Origine, string>> };
  /**
   * LE GUIDE DU CENTRE D'AIDE (lot 4a de l'aide à la connexion) : le même arbre, à partir de « Qui paie vos messages à
   * Meta ? », pour qui a déjà son offre. `{n}` : le plus long parcours depuis cette question, que `tunnel.ts` calcule.
   * Ses cinq points se lisent en tête, HORS du tunnel : c'est le seul endroit de la page qui nomme la coexistence, le mot
   * que l'on cherche (spec, choix de Claude). Sa fin : le pas-à-pas, la console, et la phrase à dire à son IA, sans le
   * prix (`retirer`), que Claude lit dans l'offre de l'espace.
   */
  readonly guide: {
    readonly adresse: string; readonly titre: string; readonly description: string; readonly chapeau: string;
    readonly points: { readonly titre: string; readonly liste: readonly string[] };
    readonly fin: { readonly pasAPas: string; readonly claude: string; readonly console: string };
    readonly demande: string; readonly retirer: string;
  };
}

const fr = (): TexteTunnel => {
  const numero = euros(PRIX_NUMERO_AFFICHE_HT_CENTIMES, 'fr');
  const offres: readonly Voie[] = [
    // Le nom et le prix, rien d'autre (Julien, 2026-11-13 : « pas clair, pas vendeur ; on va éviter les textes qui
    // décrivent les options ») ; Free dit seulement ce qu'il faut pour s'en servir. Les prix sont ceux du code.
    { titre: 'Free', prix: '0&nbsp;€', unite: 'sans limite de durée', note: 'Besoin d’un IDE ou de {claude} / {codex}', noteToutes: 'Se pilote depuis votre IA : {claude} {codex} ou une autre', plus: [], moins: [] },
    // L'essai sans carte (2026-12-17) : le Solo a le sien, 7 jours ; « sans carte » se dit sur la carte (Julien, 2026-12-18), dans l'issue et sur la page Tarifs.
    { titre: 'Solo', badge: `${ESSAI_SOLO_JOURS}&nbsp;jours d’essai gratuit, sans carte`, prix: euros(PRIX_SOLO_HT_CENTIMES.mois, 'fr'), unite: 'par mois', note: 'Pour un seul utilisateur', plus: [], moins: [] },
    { titre: 'Pro', badge: `${ESSAI_PRO_JOURS}&nbsp;jours d’essai gratuit, sans carte`, prix: euros(PRIX_PRO_HT_CENTIMES.mois, 'fr'), unite: 'par mois', plus: [], moins: [] },
    { titre: 'Business', prix: euros(PRIX_BUSINESS_HT_CENTIMES.mois, 'fr'), unite: 'par mois', plus: [], moins: [] },
    { titre: 'Entreprise', prix: 'Sur devis', plus: [], moins: [] },
  ];
  const garder = 'Pas de compte Meta Business ? La fenêtre de Meta le crée en chemin, avec votre profil Facebook, puis vous propose un moyen de paiement.';
  // Qui paie Meta, juste après l'offre (révision du Crédit WhatsApp, lot B, textes validés par Julien le 2026-11-06).
  // La carte chez Meta, dite par Julien le 2026-11-09 (aide à la connexion, lot 3a), avec ses deux liens.
  const paiement: readonly Voie[] = [
    {
      titre: 'Je mettrai un moyen de paiement (Visa / Mastercard) sur mon compte Meta Business', court: 'Je mettrai un moyen de paiement', courtPrecision: 'Étape à réaliser en toute fin',
      plus: ['Meta vous facture vos modèles sur ce moyen de paiement.', 'Une étape à faire tout à la fin, une fois votre numéro connecté.'],
      moins: [],
      liens: [
        {
          libelle: 'Pourquoi un moyen de paiement ?', href: chemin(AIDE_PAYER_META.fr),
          bulle: 'Meta facture vos modèles, et les réponses au-delà de sa franchise mensuelle, sur ce moyen de paiement : sans lui, vos modèles ne partent pas. Il se pose chez Meta, juste après la connexion.',
        },
        {
          libelle: 'Qu’est-ce qu’un compte Meta Business ?', href: chemin(AIDE_COMPTE_META_BUSINESS.fr),
          bulle: 'Le compte de votre entreprise chez Meta, l’ancien Business Manager. Si vous faites de la publicité sur Facebook ou Instagram, vous en avez sans doute un. Sinon, rien à préparer : il est gratuit, et la fenêtre de Meta vous le fait créer en chemin, avec votre profil Facebook.',
        },
      ],
    },
    {
      titre: 'Ligne de crédit', court: 'Je veux une ligne de crédit',
      plus: [`Vous prépayez vos messages chez Messaging Me, sans carte chez Meta : ${euros(PRIX_OPTION_WA_HT_CENTIMES, 'fr')} par numéro et par mois, avec la formule Pro ou Business.`],
      moins: [],
    },
  ];
  const carteAvecApplication = 'Vous payez Meta avec votre carte : la ligne de crédit n’est pas possible avec l’application.';
  // WhatsApp ordinaire (Julien, 2026-11-08, lot 3a) : le numéro passe dans WhatsApp Business, qui le reprend, puis se garde.
  const whatsappOrdinaire = 'Votre numéro sert dans WhatsApp, l’application ordinaire ? Installez WhatsApp Business sur le même téléphone : elle vous propose de reprendre ce numéro, avec vos conversations.';
  const magasins: readonly Lien[] = [{ libelle: 'App Store (iPhone)', href: MAGASINS.appStore }, { libelle: 'Google Play (Android)', href: MAGASINS.googlePlay }];
  // Un numéro de chez nous, relié par la fenêtre de Meta : le cas 4 et, sans compte ni application ni numéro, l'issue
  // `fourni` (2026-11-12) ; le cas 4 y ajoute ce que garde l'application.
  const deChezNous = 'Un numéro de chez nous, relié par Meta';
  const numeroDeChezNous = 'Nous vous fournissons un numéro dédié : la fenêtre de Meta le relie à l’API officielle de WhatsApp, il envoie vos messages, et votre agent IA répond.';
  // Le prix du numéro fourni, selon la formule (lot 5) : la console dit les mêmes mots (`PRIX_NUMERO_FOURNI`).
  const prixEssai = `Pendant les ${ESSAI_PRO_JOURS}&nbsp;jours d’essai de la formule Pro, ce numéro se paie ${numero}, déduits de votre première facture de formule Pro (${euros(PRIX_PRO_HT_CENTIMES.mois, 'fr')} par mois, ou ${euros(PRIX_PRO_HT_CENTIMES.an, 'fr')} à l’année). Sans formule Pro au bout de l’essai, ces ${numero} ne vous sont pas remboursés.`;
  const prixSolo = `Ce numéro coûte ${numero} par mois en formule Solo, et il est inclus en formule Pro.`;
  const prixNumero = (apres: number): NonNullable<Issue['prix']> => ({ apres, free: `Ce numéro coûte ${numero} par mois en formule Free, et il est inclus en formule Pro.`, pro: prixEssai, solo: prixSolo });
  const metaFacture = 'Meta facture vos messages, et les réponses au-delà d’une franchise mensuelle : un moyen de paiement s’ajoute chez Meta.';
  // L'application gardée (Julien, 2026-11-17, lot 3) : la suite commune du numéro fourni mis dans l'application et du
  // numéro à soi qu'on y installe.
  const relierEnGardant = 'Puis, une fois cette opération faite, appuyez sur le bouton « Ouvrir la fenêtre de Meta », qui relie ainsi votre application à Messaging Me. Vous gardez donc votre numéro : vous répondez depuis votre téléphone, et vos confirmations, rappels, relances et tous vos messages automatiques partent de Messaging Me.';
  // Les cartes à puces (Julien, 2026-12-17) de « Comment voulez-vous utiliser WhatsApp ? » et de « Voulez-vous utiliser ce
  // numéro-là ? » : ce qu'on gagne, ce qu'on n'a pas, une ligne au pied. La console dit les mêmes mots
  // (`QUESTION_DEPLOIEMENT`, `DEPLOIEMENT_SECOND`, `CARTES_MEME_NUMERO`) ; les faits de l'ancienne bulle « Ce que ça
  // change » restent dans la fiche de l'application gardée, où mène « En savoir plus ».
  const numeroVu = 'Vos clients voient votre numéro, pas le nom de votre entreprise.';
  const voieApplication = (titre: string, note?: string): Voie => ({
    titre,
    plus: ['Vous utilisez l’application au quotidien pour répondre et envoyer vos messages.', 'Vous automatisez aussi vos envois et vos réponses avec Messaging Me.'],
    moins: [numeroVu],
    ...(note ? { note } : {}),
    liens: [{ libelle: 'En savoir plus', href: '/aide/garder-mon-application-whatsapp-business/' }],
  });
  const voieApi: Voie = {
    titre: 'Directement par l’API officielle',
    plus: ['Toutes vos réponses et vos envois se font dans Messaging Me.', 'Le nom de votre entreprise s’affiche à la place du numéro.'],
    moins: ['Pas d’application pour répondre depuis votre téléphone.'],
  };
  const voiesMemeNumero: readonly Voie[] = [
    {
      titre: 'Oui, ce numéro-là',
      plus: ['Vous continuez à parler à vos clients depuis l’application WhatsApp Business.', 'Vous automatisez aussi vos messages (envois et réponses) avec Messaging Me.'],
      moins: [numeroVu],
      note: 'Messaging Me relie votre numéro de l’application à l’API officielle de WhatsApp, par la coexistence de Meta.',
    },
    { titre: 'Non, un autre numéro', plus: [], moins: [], note: 'Vous choisirez ensuite : un 2e compte dans l’application, ou l’API officielle.' },
  ];
  // Une question, deux places dans l'arbre : seul l'après de l'IA change (`deploiement` fait de même).
  const pilote = (id: string, ia: string): Question => ({
    id, texte: 'Où voulez-vous construire ?',
    reponses: [{ libelle: 'La console Messaging Me', vers: 'console' }, { libelle: 'Claude Code ou Codex', libelleToutes: 'Claude Code, Codex ou une autre IA', vers: ia, assistants: true }],
  });
  const deploiement = (id: string, application: Voie, note?: string): Question => ({
    id, texte: 'Comment voulez-vous utiliser WhatsApp ?', precision: 'Deux façons de relier votre numéro à Messaging Me.',
    voies: [application, voieApi],
    reponses: [{ libelle: 'Avec l’application', vers: 'fournir', ...(note ? { note } : {}) }, { libelle: 'Par l’API', vers: 'numero' }],
  });
  return {
    surtitre: 'Votre numéro WhatsApp',
    titre: ['Votre branchement', 'commence ici.'],
    chapeau: 'En quelques questions, sur votre formule, qui paie Meta, votre compte Meta Business, votre application WhatsApp Business et votre numéro, vous savez quoi faire.',
    lexique: {
      titre: 'Les mots de ce guide, expliqués',
      termes: [
        {
          terme: 'Le compte Meta Business', court: 'Le compte de votre entreprise chez Meta, l’ancien Business Manager.',
          detail: 'Si vous faites de la publicité sur Facebook ou Instagram, vous en avez sans doute un. Sinon, rien à préparer : il est gratuit, et la fenêtre de Meta vous le fait créer en chemin, avec votre profil Facebook.',
          liens: [{ libelle: 'Voir mon compte Meta Business', href: MAGASINS.metaBusiness }],
        },
        {
          terme: 'L’application WhatsApp Business', court: 'L’application des professionnels, distincte de WhatsApp.',
          detail: 'Elle s’installe sur un téléphone, avec le numéro de votre entreprise. Gardée, elle continue de vous servir pendant que Messaging Me envoie vos messages.',
          liens: magasins,
        },
        {
          terme: 'Le numéro API', court: 'Le numéro relié par Meta à l’API officielle de WhatsApp.',
          detail: 'C’est lui qui envoie vos messages (confirmations, rappels, relances), pilotés par Messaging Me. Meta facture ses messages.',
        },
        {
          terme: 'Garder votre application', court: 'Votre numéro WhatsApp Business devient aussi un numéro API.',
          detail: 'Meta appelle cela la « coexistence ». Vous profitez du meilleur des deux mondes : vous continuez à répondre depuis votre téléphone, et même à écrire à vos contacts, et cela reste gratuit. Et Messaging Me automatise toutes vos communications : confirmations, rappels, relances, campagnes.',
        },
      ],
    },
    // L'arbre de Julien du 2026-10-30 : l'offre, le compte Meta Business, puis l'application WhatsApp Business ; du
    // 2026-10-31 : sans application, le numéro, que nous fournissons à qui n'en a pas ; du 2026-11-06 : qui paie Meta,
    // juste après l'offre ; et du 2026-11-12 : sans application, plus rien à télécharger, le numéro se relie par Meta.
    questions: [
      {
        id: 'offre', texte: 'Quelle formule voulez-vous ?', precision: '<a href="/tarifs/">Pour comparer les formules</a>',
        voies: offres,
        reponses: [
          { libelle: 'Free', vers: 'pilote-free', offre: 'free' },
          { libelle: 'Solo', vers: 'pilote', offre: 'solo' },
          { libelle: 'Pro', vers: 'pilote', offre: 'pro' },
          { libelle: 'Business', vers: 'echange', offre: 'business' },
          { libelle: 'Entreprise', vers: 'echange', offre: 'entreprise' },
        ],
      },
      // Le Pro a la console ET Claude Code (Julien, 2026-11-09, lot 3c) : la console finit ici, Claude Code suit l'arbre. En Free
      // aussi depuis le 2026-12-29 (Julien), sans la question du paiement, qui n'y apprend rien (2026-12-17).
      pilote('pilote', 'paiement'),
      pilote('pilote-free', 'compte'),
      {
        // Le Crédit WhatsApp ne se prend pas ici : depuis l'ouverture de la vente (2026-11-11, lot 3v-2), dans la console, dès
        // l'essai de la formule Pro ; sa réponse dit où, et la Free, qu'il vient avec la formule Pro.
        id: 'paiement', texte: 'Quelle solution pour payer vos messages Meta ?', precision: 'Eh oui, Meta facture chaque modèle que vous envoyez 💸',
        complement: 'Si vous utilisez l’application WhatsApp Business, tous les envois que vous ferez depuis l’application continueront toutefois d’être gratuits.',
        voies: paiement,
        reponses: [
          { libelle: 'Je mettrai un moyen de paiement (Visa / Mastercard) sur mon compte Meta Business', vers: 'compte' },
          // Depuis Claude en formule Pro (plan 2026-11-13) : l'option se prend par Claude, avant le lien ; la Free la voit grisée.
          { libelle: 'Ligne de crédit', vers: 'numero-ligne', grisee: { free: 'Avec la formule Pro.', solo: 'Avec la formule Pro.' } },
        ],
      },
      {
        // La ligne de crédit choisie (Julien, 2026-11-13) : elle ne paie pas un numéro qui garde l'application, d'où la
        // précision ; puis le numéro, le sien ou le nôtre, chacun relié par la fenêtre du partenaire, sans carte.
        id: 'numero-ligne', texte: 'Quel numéro ?', precision: 'Avec la ligne de crédit, votre numéro quitte l’application WhatsApp Business.',
        reponses: [{ libelle: 'Un numéro à moi', vers: 'ligne-mien' }, { libelle: 'Un numéro de chez vous', vers: 'ligne-fourni' }],
      },
      {
        id: 'compte', texte: 'Avez-vous un compte Meta Business ?', precision: 'L’ancien Business Manager : le compte de votre entreprise chez Meta.', logo: LOGO_META,
        reponses: [
          { libelle: 'Oui', vers: 'application' },
          { libelle: 'Non', vers: 'application', note: 'Rien à préparer : la fenêtre de Meta vous le fera créer en chemin.' },
          { libelle: 'Je ne sais pas', vers: 'application', note: `Pour le vérifier : ${META_BUSINESS}. Si vous faites de la publicité sur Facebook ou Instagram, vous en avez sans doute un. Sinon, la fenêtre de Meta vous le fera créer en chemin.` },
        ],
      },
      {
        id: 'application', texte: 'Utilisez-vous l’application WhatsApp Business ?', precision: 'L’application des professionnels, distincte de WhatsApp.', logo: LOGO_APPLICATION,
        // Qui l'utilise y a un numéro (Julien, 2026-12-17) : on demande si c'est celui-là. Sans elle (lot 4 du 2026-11-17) :
        // comment utiliser WhatsApp, l'application étant alors à installer.
        reponses: [{ libelle: 'Oui', vers: 'meme-numero' }, { libelle: 'Non', vers: 'deploiement' }],
      },
      {
        // Le cas 4 (Julien, 2026-11-08, lot 3a) : l'application, mais pas pour ce numéro-là ; depuis le lot 4 du 2026-11-17,
        // un 2e compte dans l'application (deux au plus), ou l'API.
        id: 'meme-numero', texte: 'Voulez-vous utiliser ce numéro-là ?', precision: 'Celui de votre application WhatsApp Business.',
        voies: voiesMemeNumero,
        reponses: [{ libelle: 'Oui', vers: 'garder' }, { libelle: 'Non', vers: 'deploiement-second' }],
      },
      // Comment utiliser WhatsApp (Julien, 2026-11-17, lot 4), posée à deux endroits depuis le 2026-12-17 : sans
      // l'application, qu'on installe d'abord si on la choisit ; pour un 2e compte. Les deux mènent à « Souhaitez-vous
      // qu'on vous fournisse un numéro ? » (l'API aussi depuis le 2026-12-17).
      deploiement('deploiement', voieApplication('Avec l’application WhatsApp Business'), 'Installez d’abord WhatsApp Business sur votre téléphone : elle est gratuite.'),
      deploiement('deploiement-second', voieApplication('Un 2e compte dans l’application WhatsApp Business', 'Une application WhatsApp Business porte deux comptes au plus.')),
      {
        // Julien, 2026-11-17, lot 3 : Oui, un numéro de chez nous mis DANS l'application, puis gardée par la fenêtre de
        // Meta ; Non, un numéro à soi installé dans l'application, gardée de même.
        id: 'fournir', texte: 'Souhaitez-vous qu’on vous fournisse un numéro ?', precision: 'Un numéro britannique dédié, que vous mettez dans votre application WhatsApp Business.',
        reponses: [{ libelle: 'Oui, Messaging Me fournit un numéro', vers: 'fourni-application' }, { libelle: 'Non merci, je fournis moi-même un numéro', vers: 'installer' }],
      },
      {
        // Après le choix de l'API (lot 4 du 2026-11-17), la même question que sur l'application depuis le 2026-12-17
        // (Julien : « on sait pas si vraiment on propose de fournir ou pas un numéro ») : Oui, un numéro de chez nous,
        // relié par la fenêtre de Meta ; Non, le sien, en numéro API.
        id: 'numero', texte: 'Souhaitez-vous qu’on vous fournisse un numéro ?', precision: 'Un numéro britannique dédié, relié à l’API officielle de WhatsApp.',
        reponses: [{ libelle: 'Oui, Messaging Me fournit un numéro', vers: 'fourni' }, { libelle: 'Non merci, je fournis moi-même un numéro', vers: 'api-mien' }],
      },
    ],
    issues: [
      {
        // Par l'API, avec un numéro à soi (Julien, 2026-11-17, lot 4) : le sien seul, sans proposer d'en fournir un.
        id: 'api-mien', situation: 'Par l’API, avec un numéro à vous', titre: 'Votre numéro API',
        textes: [
          'La fenêtre de Meta prend votre compte Meta Business, ou vous le fait créer en chemin, et relie votre numéro à l’API officielle de WhatsApp : il envoie vos messages, et votre agent IA répond.',
          'Un numéro libre, qui ne sert dans aucune application WhatsApp, devient votre numéro API ; un numéro qui sert déjà dans WhatsApp ou dans l’application WhatsApp Business se garde dans l’application (ci-dessous).',
          metaFacture,
        ],
        autre: { question: 'Votre numéro sert déjà dans WhatsApp ou dans l’application WhatsApp Business ?', lien: 'Vous pouvez le garder', vers: 'garder' },
        numero: memes('Relie mon numéro libre par Meta en numéro API ; s’il me manque un compte Meta Business, guide-moi pour le créer en chemin.'),
        pasAPas: '/aide/connecter-mon-numero-whatsapp/',
      },
      {
        // Les magasins sous WhatsApp ordinaire : on installe WhatsApp Business sur le même téléphone (2026-11-12).
        id: 'garder', situation: 'Avec l’application WhatsApp Business', titre: 'Gardez votre application WhatsApp Business',
        textes: [
          'Votre numéro reste dans l’application et envoie aussi depuis Messaging Me (Meta appelle cela la « coexistence ») : vous répondez toujours depuis votre téléphone, et vos confirmations, rappels et relances partent de Messaging Me.',
          whatsappOrdinaire,
          `${garder} Meta facture les messages partis de Messaging Me, réponses comprises au-delà d’une franchise mensuelle ; ceux que vous tapez dans l’application restent gratuits.`,
          carteAvecApplication,
          'L’application garde son catalogue, ses étiquettes et son message d’absence, mais ses listes de diffusion passent en lecture seule, et il faut l’ouvrir au moins toutes les deux semaines. Ce que vous y tapez apparaît aussi dans Messaging Me, et votre agent IA se retire quand vous répondez.',
        ],
        liens: magasins,
        numero: memes('Mon numéro est dans l’application WhatsApp Business et je veux la garder : relie-le par Meta pour qu’il envoie aussi depuis Messaging Me, et s’il me manque un compte Meta Business, guide-moi pour le créer en chemin.'),
        pasAPas: '/aide/garder-mon-application-whatsapp-business/',
      },
      {
        // L'application, et un numéro de chez nous qu'on y met (Julien, 2026-11-17, lot 3 : le parcours `fourni_application`,
        // de nouveau proposé) : le code de création du compte s'affiche sur la page, puis la fenêtre de Meta la garde.
        id: 'fourni-application', situation: 'Avec l’application WhatsApp Business, et un numéro de chez nous', titre: 'Un numéro de chez nous, dans votre application WhatsApp Business',
        textes: [
          'Nous vous fournissons un numéro dédié. Vous l’ajoutez dans votre application WhatsApp Business : le code de vérification s’affiche sur la page de connexion.',
          relierEnGardant,
          garder,
          carteAvecApplication,
          numeroDansLaConsole('fr'),
        ],
        prix: prixNumero(0),
        numero: {
          free: `Je choisis l’application WhatsApp Business : fournis-moi un numéro (${numero} par mois) que je mets dans l’application, installée d’abord s’il le faut, puis relie-la par Meta en la gardant, et s’il me manque un compte Meta Business, guide-moi pour le créer en chemin.`,
          solo: `Je choisis l’application WhatsApp Business : fournis-moi un numéro (${numero} par mois) que je mets dans l’application, installée d’abord s’il le faut, puis relie-la par Meta en la gardant, et s’il me manque un compte Meta Business, guide-moi pour le créer en chemin.`,
          pro: 'Je choisis l’application WhatsApp Business : fournis-moi un numéro (inclus en formule Pro) que je mets dans l’application, installée d’abord s’il le faut, puis relie-la par Meta en la gardant, et s’il me manque un compte Meta Business, guide-moi pour le créer en chemin.',
        },
        pasAPas: '/aide/numero-fourni-par-messaging-me/',
      },
      {
        // L'application, sans numéro dedans, et sans numéro de chez nous (Julien, 2026-11-17, lot 3) : on y installe le
        // sien, puis la fenêtre de Meta la garde.
        id: 'installer', situation: 'Avec l’application WhatsApp Business, et un numéro à vous', titre: 'Mettez un numéro à vous dans l’application',
        textes: [
          // Un avertissement d'une ligne (Julien, 2026-12-17 : « et puis c'est tout »).
          'Avant d’appuyer sur « Ouvrir la fenêtre de Meta », assurez-vous que votre numéro est enregistré sur votre application WhatsApp Business.',
          garder,
          carteAvecApplication,
        ],
        numero: memes('Je choisis l’application WhatsApp Business et j’y mets un numéro à moi, installée d’abord s’il le faut : relie-la par Meta en la gardant, et s’il me manque un compte Meta Business, guide-moi pour le créer en chemin.'),
        pasAPas: '/aide/garder-mon-application-whatsapp-business/',
      },
      {
        // Par l'API, sans numéro (Julien, 2026-11-12, puis le lot 4 du 2026-11-17, qui y mène aussi qui a l'application) : un
        // numéro de chez nous, relié par la fenêtre de Meta (`fourni`), qui crée le compte en chemin ; son code se reçoit
        // par l'appel (lot 2c).
        id: 'fourni', situation: 'Par l’API, sans numéro', titre: deChezNous,
        textes: [numeroDeChezNous, codeParLAppel('fr'), garder, metaFacture, numeroDansLaConsole('fr')],
        prix: prixNumero(0),
        numero: {
          free: `Par l’API, sans numéro à moi : fournis-m’en un (${numero} par mois), relie-le par Meta en numéro API, et guide-moi pour créer mon compte Meta Business en chemin.`,
          solo: `Par l’API, sans numéro à moi : fournis-m’en un (${numero} par mois), relie-le par Meta en numéro API, et guide-moi pour créer mon compte Meta Business en chemin.`,
          pro: 'Par l’API, sans numéro à moi : fournis-m’en un (inclus en formule Pro), relie-le par Meta en numéro API, et guide-moi pour créer mon compte Meta Business en chemin.',
        },
        pasAPas: '/aide/numero-fourni-par-messaging-me/',
      },
      {
        // La ligne de crédit depuis Claude (plan 2026-11-13) : l'option d'abord, puis le lien, sans carte chez Meta.
        id: 'ligne-mien', situation: 'Avec la ligne de crédit, votre numéro', titre: 'Votre numéro, payé par la ligne de crédit',
        textes: [ligneDAbord('fr'), 'Votre numéro, avec le téléphone qui le porte, où Meta envoie un code. S’il sert dans l’application WhatsApp Business, il la quitte : vos clients vous écrivent dans Messaging Me.', 'Votre numéro est déjà connecté avec votre carte chez Meta ? La ligne de crédit ne peut pas le prendre en charge : écrivez au Support.', ligneRecharge('fr')],
        numero: memes('Je veux payer mes messages par la ligne de crédit : ouvre-moi l’option, puis relie mon numéro par Meta en numéro API, sans carte chez Meta.'),
        pasAPas: '/aide/payer-ses-messages-sans-carte-chez-meta/',
      },
      {
        id: 'ligne-fourni', situation: 'Avec la ligne de crédit, un numéro de chez nous', titre: 'Un numéro de chez nous, payé par la ligne de crédit',
        textes: [ligneDAbord('fr'), 'Nous vous fournissons un numéro dédié : la fenêtre de Meta le relie à l’API officielle de WhatsApp.', codeParLAppel('fr'), ligneRecharge('fr'), numeroDansLaConsole('fr')],
        prix: { apres: 1, pro: prixEssai },
        numero: memes('Je veux payer mes messages par la ligne de crédit : ouvre-moi l’option, puis fournis-moi un numéro (inclus en formule Pro), relié par Meta en numéro API, sans carte chez Meta.'),
        pasAPas: '/aide/payer-ses-messages-sans-carte-chez-meta/',
      },
      {
        // Le Pro par la console (lot 3c) : la console pose elle-même les questions du numéro.
        id: 'console', situation: 'Depuis la console', titre: 'Créez votre espace : la console Messaging Me vous guide', console: true,
        textes: [
          'Suivez le parcours proposé. Si vous avez besoin d’un numéro, nous pourrons vous en fournir un.',
        ],
        parOffre: {
          // 🔴 En Free, la console crée l'espace et relie le numéro ; ses écrans de construction s'ouvrent avec le Solo
          // (`DROITS.base`, la fonction `console`) : le dire ici, jamais promettre de construire dans la console en Free.
          free: ['Une fois votre espace créé, choisissez « Free » à « Quelle formule voulez-vous ? » : la console relie votre numéro pas à pas, gratuitement et sans limite de durée.',
            `Vous construisez ensuite depuis votre IA. Pour construire aussi dans la console (scénarios, agent IA, Inbox), choisissez « Essayer Solo ${ESSAI_SOLO_JOURS}&nbsp;jours ». L’essai est gratuit, sans carte.`],
          // L'essai sans carte (2026-12-17) : un clic dans la console, ni carte ni page de paiement.
          pro: [`Une fois votre espace créé, choisissez « Essayer Pro ${ESSAI_PRO_JOURS}&nbsp;jours » : l’essai gratuit démarre tout de suite, sans carte ni page de paiement. Pour garder la formule ensuite, vous la payez depuis la page Offre, au mois ou à l’année.`,
            // La ligne de crédit pendant l'essai (décisions de Julien du 2026-11-10 et du 2026-12-17, `fin-essai-option.ts`).
            `Pendant l’essai, vous pouvez déjà prendre l’option Ligne de crédit, pour prépayer vos messages WhatsApp chez nous sans carte chez Meta : elle se paie dès sa prise, ${euros(PRIX_OPTION_WA_HT_CENTIMES, 'fr')} par numéro et par mois. Sans formule Pro au bout de l’essai, elle s’arrête, sans remboursement du mois entamé.`],
          solo: [`Une fois votre espace créé, choisissez « Essayer Solo ${ESSAI_SOLO_JOURS}&nbsp;jours » à « Quelle formule voulez-vous ? » : l’essai gratuit démarre tout de suite, sans carte. Ensuite, ${euros(PRIX_SOLO_HT_CENTIMES.mois, 'fr')} par mois.`],
        },
        // Le numéro fourni, dit comme une offre (Julien, 2026-12-18). Le prix du Pro reste mot pour mot celui de la
        // console (`PRIX_NUMERO_FOURNI`, `tests/questions-numero-vitrine.test.ts`).
        prix: { apres: 0, free: prixNumero(0).free, pro: prixEssai, solo: `Ce numéro coûte ${numero} HT par mois.` },
        pasAPas: '/aide/connecter-mon-numero-whatsapp/',
      },
      {
        // Business et Entreprise ne se branchent pas seuls (Julien, 2026-10-30 : « request a demo ou contact »), et ce
        // que la page Tarifs en dit (sur facture, essai sur demande, devis) se reprend ici mot pour mot.
        id: 'echange', situation: 'En formule Business ou Entreprise', titre: 'Parlons de votre projet', contact: true,
        textes: [],
        parOffre: {
          business: [
            'Business se met en place après un échange avec nous : nous posons la formule sur votre espace, sur facture, sans paiement en ligne, et nous vous accompagnons dans la mise en service.',
            'Un essai de 14&nbsp;jours est possible sur demande.',
          ],
          entreprise: [
            'Entreprise se met en place après un échange avec nous : nous posons la formule sur votre espace, sur facture, sans paiement en ligne, et nous vous accompagnons dans la mise en service.',
            'Elle se chiffre sur devis.',
          ],
        },
      },
    ],
    plus: 'Pour :', moins: 'Contre :',
    recommencer: 'Recommencer',
    lireFiche: 'Lire la fiche',
    progression: 'Question {n} sur {max} au plus', fin: 'Votre chemin',
    appels: {
      free: 'En formule Free, depuis votre IA', pro: 'En formule Pro',
      plugin: 'L’installation pas à pas', github: 'Le dépôt GitHub',
      proAssistant: 'En formule Pro, depuis votre IA',
      solo: 'En formule Solo', soloAssistant: 'En formule Solo, depuis votre IA', freeConsole: 'En formule Free',
      copier: 'Copier', copie: 'Copié',
      compte: 'Créer mon espace', pasAPas: 'Le pas-à-pas',
      equipe: 'Avec notre équipe', demo: 'Demander une démo', contacter: 'Nous contacter',
      etapesFree: {
        installer: {
          titre: 'Ajoutez Messaging Me à votre IA', claude: 'une par une', codex: 'dans un terminal',
          autre: 'ChatGPT, Claude, Cursor…', autreNote: 'Dans ses réglages, ajoutez un connecteur personnalisé (MCP) avec cette adresse.', autreLien: 'Où, dans Claude et dans ChatGPT',
        },
        relier: {
          titre: 'Reliez votre espace', obligatoire: 'obligatoire',
          claude: 'tapez, puis choisissez', codex: 'dans un terminal',
          autre: 'dans ses réglages', autreTexte: 'Connectez-vous quand elle le demande.',
          navigateur: 'Puis, dans votre navigateur :',
          codexNote: 'La page dit « non vérifié » : c’est normal.',
          detour: {
            titre: 'Sans Google :',
            legende: 'Le lien de l’e-mail : nommez votre espace, puis revenez ici',
            alt: 'La page du lien reçu par e-mail : le nom de l’espace, votre nom et votre mot de passe, puis « Créer mon espace ».',
          },
          ecrans: [
            {
              legende: 'Google, ou votre adresse e-mail',
              alt: 'La page d’autorisation : « Continuer avec Google », « Créer mon espace avec mon adresse e-mail », ou « Connectez-vous » avec un mot de passe.',
            },
            { legende: 'Autorisez votre espace', alt: 'Le choix de l’espace : « Autoriser dans Mon entreprise ».' },
            { legende: 'C’est relié', alt: '« Autorisation accordée » : retour vers Claude Code.' },
          ],
        },
        lancer: {
          titre: 'Lancez la mise en service, avec votre demande :',
          claude: 'la commande, puis la demande à la suite',
          codex: 'la demande seule',
          codexTexte: 'Collez la demande telle quelle.',
          autre: 'la demande seule', autreTexte: 'Activez le connecteur dans la conversation, puis collez la demande.',
        },
      },
    },
    demande: {
      debut: {
        generique: { free: 'Mets en service WhatsApp avec la formule Free de Messaging Me.', pro: 'Mets en service WhatsApp avec la formule Pro de Messaging Me.', solo: 'Mets en service WhatsApp avec la formule Solo de Messaging Me.' },
        shopify: { free: 'Branche ma boutique Shopify sur WhatsApp avec la formule Free de Messaging Me.', pro: 'Branche ma boutique Shopify sur WhatsApp avec la formule Pro de Messaging Me.', solo: 'Branche ma boutique Shopify sur WhatsApp avec la formule Solo de Messaging Me.' },
        saas: { free: 'Branche WhatsApp à mon app avec la formule Free de Messaging Me.', pro: 'Branche WhatsApp à mon app avec la formule Pro de Messaging Me.', solo: 'Branche WhatsApp à mon app avec la formule Solo de Messaging Me.' },
      },
      fin: {
        generique: 'Puis crée mon agent IA à partir de mon site, pour qu’il réponde à mes clients.',
        shopify: 'Envoie la confirmation de commande, l’avis d’expédition et la relance de panier, et crée mon agent IA à partir de mon site.',
        saas: 'Puis crée la clé d’API de mon app, et mon agent IA à partir de mon site.',
      },
    },
    guide: {
      adresse: '/aide/guide-du-numero-whatsapp/',
      titre: 'Connecter son numéro WhatsApp : le guide en {n} questions',
      description: 'WhatsApp Business, coexistence ou API : trouvez en {n} questions comment connecter votre numéro WhatsApp, et le pas-à-pas de votre cas.',
      chapeau: 'Répondez aux questions, une à la fois : le guide vous mène au pas-à-pas de votre situation, à la console, et à la phrase à dire à votre IA. Ce sont les questions de la page « Connecter WhatsApp ».',
      points: {
        titre: 'Les cinq points à vérifier',
        liste: [
          'Pour payer vos messages Meta : votre carte chez Meta, ou la ligne de crédit, prépayée chez Messaging Me, à prendre dans la console avec la formule Pro ou Business (l’option se paie dès sa prise, même pendant l’essai).',
          'Un compte Meta Business : avec, votre numéro se relie en numéro API ; sans, la fenêtre de Meta vous le fait créer en chemin.',
          'L’application WhatsApp Business : vous la gardez, et Messaging Me envoie les messages automatiques à côté. Meta appelle cela la coexistence.',
          'Un numéro : le vôtre, ou un numéro que nous vous fournissons.',
          'Où sert votre numéro : dans WhatsApp Business, il y reste ; dans WhatsApp, l’application ordinaire, il passe d’abord dans WhatsApp Business ; nulle part, il se relie tel quel.',
        ],
      },
      fin: { pasAPas: 'Le pas-à-pas', claude: 'Depuis votre IA, dites-lui :', console: 'Connecter mon numéro dans la console' },
      demande: 'Connecte mon numéro WhatsApp à Messaging Me.',
      retirer: ' (inclus en formule Pro)',
    },
  };
};

const en = (): TexteTunnel => {
  const numero = euros(PRIX_NUMERO_AFFICHE_HT_CENTIMES, 'en');
  const offres: readonly Voie[] = [
    { titre: 'Free', prix: '€0', unite: 'with no time limit', note: 'Needs an IDE or {claude} / {codex}', noteToutes: 'Run it from your AI: {claude} {codex} or another', plus: [], moins: [] },
    { titre: 'Solo', badge: `${ESSAI_SOLO_JOURS}-day free trial, no card`, prix: euros(PRIX_SOLO_HT_CENTIMES.mois, 'en'), unite: 'a month', note: 'For a single user', plus: [], moins: [] },
    { titre: 'Pro', badge: `${ESSAI_PRO_JOURS}-day free trial, no card`, prix: euros(PRIX_PRO_HT_CENTIMES.mois, 'en'), unite: 'a month', plus: [], moins: [] },
    { titre: 'Business', prix: euros(PRIX_BUSINESS_HT_CENTIMES.mois, 'en'), unite: 'a month', plus: [], moins: [] },
    { titre: 'Enterprise', prix: 'On quote', plus: [], moins: [] },
  ];
  const garder = 'No Meta Business account? Meta’s window creates it along the way, with your Facebook profile, then offers a payment method.';
  const paiement: readonly Voie[] = [
    {
      titre: 'I will add a payment method (Visa / Mastercard) to my Meta Business account', court: 'I will add a payment method', courtPrecision: 'A step for the very end',
      plus: ['Meta bills your templates to this payment method.', 'A step for the very end, once your number is connected.'],
      moins: [],
      liens: [
        {
          libelle: 'Why a payment method?', href: chemin(AIDE_PAYER_META.en),
          bulle: 'Meta bills your templates, and replies beyond its monthly allowance, to this payment method: without it, your templates do not go out. You add it at Meta, right after the connection.',
        },
        {
          libelle: 'What is a Meta Business account?', href: chemin(AIDE_COMPTE_META_BUSINESS.en),
          bulle: 'Your business’s account at Meta, formerly Business Manager. If you advertise on Facebook or Instagram, you probably have one. Otherwise, nothing to prepare: it is free, and Meta’s window has you create it along the way, with your Facebook profile.',
        },
      ],
    },
    {
      titre: 'Credit line', court: 'I want a credit line',
      plus: [`You prepay your messages at Messaging Me, with no card at Meta: ${euros(PRIX_OPTION_WA_HT_CENTIMES, 'en')} per number per month, with the Pro or Business plan.`],
      moins: [],
    },
  ];
  const carteAvecApplication = 'You pay Meta with your card: the credit line is not possible with the app.';
  const whatsappOrdinaire = 'Is your number used in WhatsApp, the regular app? Install WhatsApp Business on the same phone: it offers to take over that number, with your chats.';
  const magasins: readonly Lien[] = [{ libelle: 'App Store (iPhone)', href: MAGASINS.appStore }, { libelle: 'Google Play (Android)', href: MAGASINS.googlePlay }];
  const deChezNous = 'A number from us, connected through Meta';
  const numeroDeChezNous = 'We provide a dedicated number: Meta’s window connects it to the official WhatsApp API, it sends your messages, and your AI agent answers.';
  const prixEssai = `During the ${ESSAI_PRO_JOURS}-day Pro trial, this number costs ${numero}, deducted from your first Pro plan invoice (${euros(PRIX_PRO_HT_CENTIMES.mois, 'en')} a month, or ${euros(PRIX_PRO_HT_CENTIMES.an, 'en')} a year). Without the Pro plan at the end of the trial, these ${numero} are not refunded.`;
  const prixSolo = `This number costs ${numero} a month with the Solo plan, and is included in Pro.`;
  const prixNumero = (apres: number): NonNullable<Issue['prix']> => ({ apres, free: `This number costs ${numero} a month with the Free plan, and is included in Pro.`, pro: prixEssai, solo: prixSolo });
  const metaFacture = 'Meta bills your messages, and replies beyond a monthly allowance: a payment method is added at Meta.';
  const relierEnGardant = 'Then, once this is done, press the “Open the Meta window” button, which connects your app to Messaging Me. You keep your number: you reply from your phone, and your confirmations, reminders, follow-ups and all your automatic messages go out from Messaging Me.';
  const numeroVu = 'Your customers see your number, not your business name.';
  const voieApplication = (titre: string, note?: string): Voie => ({
    titre,
    plus: ['You use the app every day to reply and send your messages.', 'You also automate your sending and replies with Messaging Me.'],
    moins: [numeroVu],
    ...(note ? { note } : {}),
    liens: [{ libelle: 'Learn more', href: '/en/help/keep-my-whatsapp-business-app/' }],
  });
  const voieApi: Voie = {
    titre: 'Directly through the official API',
    plus: ['All your replies and sends happen in Messaging Me.', 'Your business name shows instead of the number.'],
    moins: ['No app to reply from your phone.'],
  };
  const voiesMemeNumero: readonly Voie[] = [
    {
      titre: 'Yes, that number',
      plus: ['You keep talking to your customers from the WhatsApp Business app.', 'You also automate your messages (sending and replies) with Messaging Me.'],
      moins: [numeroVu],
      note: 'Messaging Me connects your app number to the official WhatsApp API, through Meta’s coexistence.',
    },
    { titre: 'No, another number', plus: [], moins: [], note: 'You will then choose: a 2nd account in the app, or the official API.' },
  ];
  // Une question, deux places dans l'arbre : seul l'après de l'IA change (`deploiement` fait de même).
  const pilote = (id: string, ia: string): Question => ({
    id, texte: 'Where do you want to build?',
    reponses: [{ libelle: 'The Messaging Me console', vers: 'console' }, { libelle: 'Claude Code or Codex', libelleToutes: 'Claude Code, Codex or another AI', vers: ia, assistants: true }],
  });
  const deploiement = (id: string, application: Voie, note?: string): Question => ({
    id, texte: 'How do you want to use WhatsApp?', precision: 'Two ways to connect your number to Messaging Me.',
    voies: [application, voieApi],
    reponses: [{ libelle: 'With the app', vers: 'fournir', ...(note ? { note } : {}) }, { libelle: 'Through the API', vers: 'numero' }],
  });
  return {
    surtitre: 'Your WhatsApp number',
    titre: ['Your setup', 'starts here.'],
    chapeau: 'In a few questions, about your plan, who pays Meta, your Meta Business account, your WhatsApp Business app and your number, you know what to do.',
    lexique: {
      titre: 'The words of this guide, explained',
      termes: [
        {
          terme: 'The Meta Business account', court: 'Your business’s account at Meta, formerly Business Manager.',
          detail: 'If you advertise on Facebook or Instagram, you probably have one. Otherwise, nothing to prepare: it is free, and Meta’s window has you create it along the way, with your Facebook profile.',
          liens: [{ libelle: 'See my Meta Business account', href: MAGASINS.metaBusiness }],
        },
        {
          terme: 'The WhatsApp Business app', court: 'The app for businesses, separate from WhatsApp.',
          detail: 'It installs on a phone, with your business’s number. Kept, it keeps serving you while Messaging Me sends your messages.',
          liens: magasins,
        },
        {
          terme: 'The API number', court: 'The number connected through Meta to the official WhatsApp API.',
          detail: 'It sends your messages (confirmations, reminders, follow-ups), driven by Messaging Me. Meta bills its messages.',
        },
        {
          terme: 'Keeping your app', court: 'Your WhatsApp Business number also becomes an API number.',
          detail: 'Meta calls this “coexistence”. You get the best of both worlds: you keep replying from your phone, and even writing to your contacts, and that stays free. And Messaging Me automates all your communications: confirmations, reminders, follow-ups, campaigns.',
        },
      ],
    },
    questions: [
      {
        id: 'offre', texte: 'Which plan do you want?', precision: '<a href="/en/pricing/">Compare the plans</a>',
        voies: offres,
        reponses: [
          { libelle: 'Free', vers: 'pilote-free', offre: 'free' },
          { libelle: 'Solo', vers: 'pilote', offre: 'solo' },
          { libelle: 'Pro', vers: 'pilote', offre: 'pro' },
          { libelle: 'Business', vers: 'echange', offre: 'business' },
          { libelle: 'Enterprise', vers: 'echange', offre: 'entreprise' },
        ],
      },
      pilote('pilote', 'paiement'),
      pilote('pilote-free', 'compte'),
      {
        id: 'paiement', texte: 'How do you want to pay for your Meta messages?', precision: 'Yes, Meta bills each template you send 💸',
        complement: 'If you use the WhatsApp Business app, everything you send from the app will still be free.',
        voies: paiement,
        reponses: [
          { libelle: 'I will add a payment method (Visa / Mastercard) to my Meta Business account', vers: 'compte' },
          { libelle: 'Credit line', vers: 'numero-ligne', grisee: { free: 'With the Pro plan.', solo: 'With the Pro plan.' } },
        ],
      },
      {
        id: 'numero-ligne', texte: 'Which number?', precision: 'With the credit line, your number leaves the WhatsApp Business app.',
        reponses: [{ libelle: 'A number of mine', vers: 'ligne-mien' }, { libelle: 'A number from you', vers: 'ligne-fourni' }],
      },
      {
        id: 'compte', texte: 'Do you have a Meta Business account?', precision: 'Formerly Business Manager: your business’s account at Meta.', logo: LOGO_META,
        reponses: [
          { libelle: 'Yes', vers: 'application' },
          { libelle: 'No', vers: 'application', note: 'Nothing to prepare: Meta’s window will have you create it along the way.' },
          { libelle: 'I don’t know', vers: 'application', note: `To check: ${META_BUSINESS}. If you advertise on Facebook or Instagram, you probably have one. Otherwise, Meta’s window will have you create it along the way.` },
        ],
      },
      {
        id: 'application', texte: 'Do you use the WhatsApp Business app?', precision: 'The app for businesses, separate from WhatsApp.', logo: LOGO_APPLICATION,
        reponses: [{ libelle: 'Yes', vers: 'meme-numero' }, { libelle: 'No', vers: 'deploiement' }],
      },
      {
        id: 'meme-numero', texte: 'Do you want to use that number?', precision: 'The one in your WhatsApp Business app.',
        voies: voiesMemeNumero,
        reponses: [{ libelle: 'Yes', vers: 'garder' }, { libelle: 'No', vers: 'deploiement-second' }],
      },
      deploiement('deploiement', voieApplication('With the WhatsApp Business app'), 'First install WhatsApp Business on your phone: it is free.'),
      deploiement('deploiement-second', voieApplication('A 2nd account in the WhatsApp Business app', 'A WhatsApp Business app holds two accounts at most.')),
      {
        id: 'fournir', texte: 'Would you like us to provide a number?', precision: 'A dedicated UK number, which you put in your WhatsApp Business app.',
        reponses: [{ libelle: 'Yes, Messaging Me provides a number', vers: 'fourni-application' }, { libelle: 'No thanks, I provide my own number', vers: 'installer' }],
      },
      {
        id: 'numero', texte: 'Would you like us to provide a number?', precision: 'A dedicated UK number, connected to the official WhatsApp API.',
        reponses: [{ libelle: 'Yes, Messaging Me provides a number', vers: 'fourni' }, { libelle: 'No thanks, I provide my own number', vers: 'api-mien' }],
      },
    ],
    issues: [
      {
        id: 'api-mien', situation: 'Through the API, with a number of yours', titre: 'Your API number',
        textes: [
          'Meta’s window takes your Meta Business account, or has you create it along the way, and connects your number to the official WhatsApp API: it sends your messages, and your AI agent answers.',
          'An available number, not used in any WhatsApp app, becomes your API number; a number already used in WhatsApp or in the WhatsApp Business app is kept in the app (below).',
          metaFacture,
        ],
        autre: { question: 'Is your number already used in WhatsApp or in the WhatsApp Business app?', lien: 'You can keep it', vers: 'garder' },
        numero: memes('Connect my available number through Meta as an API number; if I lack a Meta Business account, walk me through creating it along the way.'),
        pasAPas: '/en/help/connect-my-whatsapp-number/',
      },
      {
        id: 'garder', situation: 'With the WhatsApp Business app', titre: 'Keep your WhatsApp Business app',
        textes: [
          'Your number stays in the app and also sends from Messaging Me (Meta calls this “coexistence”): you still reply from your phone, and your confirmations, reminders and follow-ups go out from Messaging Me.',
          whatsappOrdinaire,
          `${garder} Meta bills the messages sent from Messaging Me, replies included beyond a monthly allowance; those you type in the app stay free.`,
          carteAvecApplication,
          'The app keeps its catalog, labels and away message, but its broadcast lists become read-only, and you need to open the app at least every two weeks. What you type there also shows in Messaging Me, and your AI agent steps back when you reply.',
        ],
        liens: magasins,
        numero: memes('My number is in the WhatsApp Business app and I want to keep it: connect it through Meta so it also sends from Messaging Me, and if I lack a Meta Business account, walk me through creating it along the way.'),
        pasAPas: '/en/help/keep-my-whatsapp-business-app/',
      },
      {
        id: 'fourni-application', situation: 'With the WhatsApp Business app, and a number from us', titre: 'A number from us, in your WhatsApp Business app',
        textes: [
          'We provide a dedicated number. You add it in your WhatsApp Business app: the verification code shows on the connection page.',
          relierEnGardant,
          garder,
          carteAvecApplication,
          numeroDansLaConsole('en'),
        ],
        prix: prixNumero(0),
        numero: {
          free: `I choose the WhatsApp Business app: provide me a number (${numero} a month) that I put in the app, installed first if needed, then connect the app through Meta while keeping it, and if I lack a Meta Business account, walk me through creating it along the way.`,
          solo: `I choose the WhatsApp Business app: provide me a number (${numero} a month) that I put in the app, installed first if needed, then connect the app through Meta while keeping it, and if I lack a Meta Business account, walk me through creating it along the way.`,
          pro: 'I choose the WhatsApp Business app: provide me a number (included in Pro) that I put in the app, installed first if needed, then connect the app through Meta while keeping it, and if I lack a Meta Business account, walk me through creating it along the way.',
        },
        pasAPas: '/en/help/get-a-number-provided-by-messaging-me/',
      },
      {
        id: 'installer', situation: 'With the WhatsApp Business app, and a number of yours', titre: 'Put a number of yours in the app',
        textes: [
          'Before pressing “Open the Meta window”, make sure your number is registered in your WhatsApp Business app.',
          garder,
          carteAvecApplication,
        ],
        numero: memes('I choose the WhatsApp Business app and I put a number of mine in it, installed first if needed: connect the app through Meta while keeping it, and if I lack a Meta Business account, walk me through creating it along the way.'),
        pasAPas: '/en/help/keep-my-whatsapp-business-app/',
      },
      {
        id: 'fourni', situation: 'Through the API, without a number', titre: deChezNous,
        textes: [numeroDeChezNous, codeParLAppel('en'), garder, metaFacture, numeroDansLaConsole('en')],
        prix: prixNumero(0),
        numero: {
          free: `Through the API, without a number of mine: provide one (${numero} a month), connect it through Meta as an API number, and walk me through creating my Meta Business account along the way.`,
          solo: `Through the API, without a number of mine: provide one (${numero} a month), connect it through Meta as an API number, and walk me through creating my Meta Business account along the way.`,
          pro: 'Through the API, without a number of mine: provide one (included in Pro), connect it through Meta as an API number, and walk me through creating my Meta Business account along the way.',
        },
        pasAPas: '/en/help/get-a-number-provided-by-messaging-me/',
      },
      {
        id: 'ligne-mien', situation: 'With the credit line, your number', titre: 'Your number, paid by the credit line',
        textes: [ligneDAbord('en'), 'Your number, with the phone that carries it, where Meta sends a code. If it is used in the WhatsApp Business app, it leaves it: your customers write to you in Messaging Me.', 'Your number is already connected with your card at Meta? The credit line cannot take it over: write to Support.', ligneRecharge('en')],
        numero: memes('I want my messages paid by the credit line: open the option for me, then connect my number through Meta as an API number, with no card at Meta.'),
        pasAPas: '/en/help/pay-for-your-messages-without-a-card-at-meta/',
      },
      {
        id: 'ligne-fourni', situation: 'With the credit line, a number from us', titre: 'A number from us, paid by the credit line',
        textes: [ligneDAbord('en'), 'We provide a dedicated number: Meta’s window connects it to the official WhatsApp API.', codeParLAppel('en'), ligneRecharge('en'), numeroDansLaConsole('en')],
        prix: { apres: 1, pro: prixEssai },
        numero: memes('I want my messages paid by the credit line: open the option for me, then provide a number (included in Pro), connected through Meta as an API number, with no card at Meta.'),
        pasAPas: '/en/help/pay-for-your-messages-without-a-card-at-meta/',
      },
      {
        id: 'console', situation: 'From the console', titre: 'Create your workspace: the Messaging Me console guides you', console: true,
        textes: [
          'Follow the steps it offers. If you need a number, we can provide one.',
        ],
        parOffre: {
          free: ['Once your workspace is created, choose “Free” under “Which plan do you want?”: the console connects your number step by step, free of charge and with no time limit.',
            `You then build from your AI. To build in the console too (scenarios, AI agent, Inbox), choose “Try Solo for ${ESSAI_SOLO_JOURS} days”. The trial is free, with no card.`],
          pro: [`Once your workspace is created, choose “Try Pro for ${ESSAI_PRO_JOURS} days”: the free trial starts at once, with no card and no payment page. To keep the plan afterwards, you pay for it from the Plan page, monthly or yearly.`,
            `During the trial, you can already take the Credit line option, to prepay your WhatsApp messages with us with no card at Meta: it is paid when taken, ${euros(PRIX_OPTION_WA_HT_CENTIMES, 'en')} per number per month. Without the Pro plan at the end of the trial, it stops, with no refund of the month started.`],
          solo: [`Once your workspace is created, choose “Try Solo for ${ESSAI_SOLO_JOURS} days” under “Which plan do you want?”: the free trial starts at once, with no card. Then ${euros(PRIX_SOLO_HT_CENTIMES.mois, 'en')} a month.`],
        },
        prix: { apres: 0, free: prixNumero(0).free, pro: prixEssai, solo: `This number costs ${numero} a month, excluding VAT.` },
        pasAPas: '/en/help/connect-my-whatsapp-number/',
      },
      {
        id: 'echange', situation: 'With the Business or Enterprise plan', titre: 'Let’s talk about your project', contact: true,
        textes: [],
        parOffre: {
          business: [
            'Business is set up after a conversation with us: we put the plan on your workspace, invoiced, with no online payment, and we support you through the setup.',
            'A 14-day trial is possible on request.',
          ],
          entreprise: [
            'Enterprise is set up after a conversation with us: we put the plan on your workspace, invoiced, with no online payment, and we support you through the setup.',
            'It is priced on quote.',
          ],
        },
      },
    ],
    plus: 'For:', moins: 'Against:',
    recommencer: 'Start again',
    lireFiche: 'Read the page',
    progression: 'Question {n} of {max} at most', fin: 'Your path',
    appels: {
      free: 'With the Free plan, from your AI', pro: 'With the Pro plan',
      plugin: 'Installation step by step', github: 'The GitHub repository',
      proAssistant: 'With the Pro plan, from your AI',
      solo: 'With the Solo plan', soloAssistant: 'With the Solo plan, from your AI', freeConsole: 'With the Free plan',
      copier: 'Copy', copie: 'Copied',
      compte: 'Create my workspace', pasAPas: 'The step-by-step guide',
      equipe: 'With our team', demo: 'Request a demo', contacter: 'Contact us',
      etapesFree: {
        installer: {
          titre: 'Add Messaging Me to your AI', claude: 'one at a time', codex: 'in a terminal',
          autre: 'ChatGPT, Claude, Cursor…', autreNote: 'In its settings, add a custom connector (MCP) with this address.', autreLien: 'Where, in Claude and in ChatGPT',
        },
        relier: {
          titre: 'Connect your workspace', obligatoire: 'required',
          claude: 'type, then select', codex: 'in a terminal',
          autre: 'in its settings', autreTexte: 'Sign in when it asks you to.',
          navigateur: 'Then, in your browser:',
          codexNote: 'The page says “unverified”: that is expected.',
          detour: {
            titre: 'Without Google:',
            legende: 'The email link: name your workspace, then come back here',
            alt: 'The page of the link received by email: the workspace name, your name and your password, then “Create my workspace”.',
          },
          ecrans: [
            {
              legende: 'Google, or your email address',
              alt: 'The authorization page: “Continue with Google”, “Create my workspace with my email address”, or “Sign in” with a password.',
            },
            { legende: 'Authorize your workspace', alt: 'Choosing the workspace: “Authorize in My company”.' },
            { legende: 'Connected', alt: '“Authorization granted”: back to Claude Code.' },
          ],
        },
        lancer: {
          titre: 'Start the setup, with your request:',
          claude: 'the command, then the request after it',
          codex: 'the request alone',
          codexTexte: 'Paste the request as is.',
          autre: 'the request alone', autreTexte: 'Turn the connector on in the conversation, then paste the request.',
        },
      },
    },
    demande: {
      debut: {
        generique: { free: 'Set up WhatsApp with the Messaging Me Free plan.', pro: 'Set up WhatsApp with the Messaging Me Pro plan.', solo: 'Set up WhatsApp with the Messaging Me Solo plan.' },
        shopify: { free: 'Connect my Shopify store to WhatsApp with the Messaging Me Free plan.', pro: 'Connect my Shopify store to WhatsApp with the Messaging Me Pro plan.', solo: 'Connect my Shopify store to WhatsApp with the Messaging Me Solo plan.' },
        saas: { free: 'Connect WhatsApp to my app with the Messaging Me Free plan.', pro: 'Connect WhatsApp to my app with the Messaging Me Pro plan.', solo: 'Connect WhatsApp to my app with the Messaging Me Solo plan.' },
      },
      fin: {
        generique: 'Then create my AI agent from my website, so it answers my customers.',
        shopify: 'Send the order confirmation, the shipping notice and the checkout reminder, and create my AI agent from my website.',
        saas: 'Then create my app’s API key, and my AI agent from my website.',
      },
    },
    guide: {
      adresse: '/en/help/whatsapp-number-guide/',
      titre: 'Connect your WhatsApp number: the guide in {n} questions',
      description: 'WhatsApp Business, coexistence or API: find out in {n} questions how to connect your WhatsApp number, and the walkthrough for your case.',
      chapeau: 'Answer the questions, one at a time: the guide leads you to the walkthrough for your situation, to the console, and to the sentence to tell your AI. They are the questions of the “Connect WhatsApp” page.',
      points: {
        titre: 'The five points to check',
        liste: [
          'To pay for your Meta messages: your card at Meta, or the credit line, prepaid at Messaging Me, taken in the console with the Pro or Business plan (the option is paid when taken, even during the trial).',
          'A Meta Business account: with one, your number connects as an API number; without one, Meta’s window has you create it along the way.',
          'The WhatsApp Business app: you keep it, and Messaging Me sends the automated messages alongside. Meta calls this coexistence.',
          'A number: yours, or a number we provide.',
          'Where your number is used: in WhatsApp Business, it stays there; in WhatsApp, the regular app, it first moves to WhatsApp Business; nowhere, it connects as it is.',
        ],
      },
      fin: { pasAPas: 'The walkthrough', claude: 'From your AI, tell it:', console: 'Connect my number in the console' },
      demande: 'Connect my WhatsApp number to Messaging Me.',
      retirer: ' (included in Pro)',
    },
  };
};

export const TEXTES_TUNNEL: Readonly<Record<Langue, TexteTunnel>> = { fr: fr(), en: en() };

/** Une issue qui se branche depuis le tunnel (Free ou Pro), avec sa demande à coller. */
export type IssueBranchement = Extract<Issue, { readonly numero: Readonly<Record<OffreTunnel, string>> }>;

/** La demande à coller d'une issue, pour une offre et une page d'origine : elle reprend les réponses du tunnel. */
export const demandeDe = (t: TexteTunnel, x: IssueBranchement, offre: OffreTunnel, origine: Origine): string =>
  `${t.demande.debut[origine][offre]} ${x.numero[offre]} ${t.demande.fin[origine]}`;
