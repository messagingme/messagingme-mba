/**
 * LE CATALOGUE DES E-MAILS DU PRODUIT (lot 7, spec `docs/superpowers/specs/2026-10-14-emails-produit-design.md`).
 *
 * Le catalogue vit dans le code, les textes modifiés en base (`emails_produit_textes`, migration 0234) : chaque modèle
 * déclare ici sa catégorie, ses variables et ses textes d'origine en français et en anglais. Une ligne en base remplace
 * le texte d'origine de SA langue ; « Rétablir » la supprime. Ajouter un e-mail, c'est ajouter une entrée ici.
 *
 * Les catégories décident de ce qu'une personne peut couper (décision de Julien du 2026-10-14) : `service` part
 * toujours (crédit, numéro, limites) ; `transfert` et `commercial` portent un lien de désinscription.
 *
 * 🔴 Les textes sont au VOUVOIEMENT, sans tiret long (règle de rédaction de Julien), et ne citent aucune donnée de
 * contact : seulement l'espace, des dates, des liens de la console et des pages publiques du centre d'aide.
 */
import {
  AIDE_AGENT_IA, AIDE_BLOC_TEMPLATE, AIDE_BULLE, AIDE_COMPTE_META_BUSINESS, AIDE_DEPANNAGE, AIDE_GARDER_APPLICATION,
  AIDE_GUIDE, AIDE_INBOX, AIDE_OFFRE, AIDE_PAYER_META, AIDE_SHOPIFY, type AdresseAide,
} from '../../web/lib/partage/aide-connexion';
import { FILMS, type FilmsDuModele } from './films';
import { prixLisible, TARIFS_HT, type Tarifs } from '../../web/lib/partage/devises';

/**
 * Les deux langues ÉCRITES AU CATALOGUE, que `/ops` réécrit. Une personne en lit sept (`web/lib/partage/langues.ts`) : les
 * cinq autres se traduisent dans `langues/`, lues par `traductions.ts`.
 */
export const LANGUES = ['fr', 'en'] as const;
export type Langue = (typeof LANGUES)[number];

export const CATEGORIES = ['service', 'transfert', 'commercial'] as const;
export type Categorie = (typeof CATEGORIES)[number];

/** Ce qu'une personne peut couper : les deux catégories qui portent un lien de désinscription. */
export type CategorieCoupable = Exclude<Categorie, 'service'>;

export function estCoupable(c: Categorie): c is CategorieCoupable {
  return c !== 'service';
}

/**
 * Une variable qu'un texte peut citer (`{{nom}}`). `date` : une date ISO, écrite au rendu dans la langue de la personne
 * et le fuseau de l'espace ; `lien` : une adresse de la console ; `texte` : une valeur, échappée au rendu. L'exemple
 * remplit l'aperçu de `/ops`.
 */
export interface Variable {
  readonly description: string;
  /** `date_heure` : le jour et l'heure ; `euros` : un montant en micro-euros, écrit dans la langue de la personne ; `cause_coupure` : la raison de Meta, idem. */
  readonly forme: 'texte' | 'date' | 'date_heure' | 'lien' | 'euros' | 'cause_coupure' | 'prix';
  readonly exemple: string;
  /**
   * Un prix d'abonnement (`forme: 'prix'`), pris dans la grille au moment de l'envoi et écrit avec sa devise, celle de
   * l'espace (`CLE_DEVISE`) : l'émetteur n'en passe aucun.
   */
  readonly prix?: (t: Tarifs) => number;
}

/** Une variable de prix : son exemple, celui de l'aperçu, est le prix en euros. */
const variablePrix = (description: string, prix: (t: Tarifs) => number): Variable =>
  ({ description, forme: 'prix', exemple: prixLisible(prix(TARIFS_HT.eur), 'eur', 'fr'), prix });

export interface Bouton {
  readonly libelle: string;
  readonly lien: string;
}

/** Un texte d'e-mail : un sujet, des paragraphes séparés par une ligne vide, et un bouton facultatif. */
export interface TexteEmail {
  readonly sujet: string;
  readonly corps: string;
  readonly bouton: Bouton | null;
}

export interface ModeleEmail {
  readonly cle: string;
  readonly categorie: Categorie;
  /** Le nom du modèle dans `/ops`. */
  readonly nom: string;
  /** Quand il part, en une phrase, pour `/ops`. */
  readonly quand: string;
  readonly variables: Readonly<Record<string, Variable>>;
  readonly textes: Readonly<Record<Langue, TexteEmail>>;
  /** La ligne sous le bouton, vers la page publique qui montre le geste (`LIGNES_AIDE`) ; absente : aucune page ne l'aide. */
  readonly aide?: LigneAide;
  /** Le film qui montre le geste, entre le corps et le bouton (`films.ts`) ; absent : aucun film ne le montre. */
  readonly film?: FilmsDuModele;
  /** L'encadré qui mène à notre assistant WhatsApp, sous le bouton (`assistant.ts`) ; il ne s'écrit qu'avec son numéro. */
  readonly assistant?: true;
}

/**
 * LA LIGNE SOUS LE BOUTON (aide à la connexion, lot 5) : la page publique du centre d'aide qui montre le geste pas à pas,
 * dans la langue de la personne. Elle vient du code, jamais de `/ops`, qui ne garde que le sujet, le corps et le bouton :
 * un texte réécrit la garde. Les adresses viennent de `web/lib/partage/aide-connexion.ts`, vérifiées sur le site, et
 * `tests/emails-produit.test.ts` tient la table : chaque modèle porte sa ligne, ou figure parmi ceux qui n'en ont pas.
 */
export interface LigneAide {
  readonly page: AdresseAide;
  readonly libelle: Readonly<Record<Langue, string>>;
}

const ligne = (page: AdresseAide, fr: string, en: string): LigneAide => ({ page, libelle: { fr, en } });

export const LIGNES_AIDE = {
  depannage: ligne(AIDE_DEPANNAGE, 'Ça bloque ? Le dépannage, pas à pas', 'Stuck? Troubleshooting, step by step'),
  guide: ligne(AIDE_GUIDE, 'Connecter mon numéro : le guide, en quelques questions', 'Connect my number: the guide, in a few questions'),
  application: ligne(AIDE_GARDER_APPLICATION, 'Garder mon application WhatsApp Business, pas à pas', 'Keep my WhatsApp Business app, step by step'),
  agent: ligne(AIDE_AGENT_IA, 'Construire un agent IA, pas à pas', 'Build an AI agent, step by step'),
  bulle: ligne(AIDE_BULLE, 'Poser une bulle WhatsApp sur mon site, pas à pas', 'Put a WhatsApp bubble on my site, step by step'),
  inbox: ligne(AIDE_INBOX, 'Répondre à un client dans l’Inbox, pas à pas', 'Reply to a customer in the Inbox, step by step'),
  chezMeta: ligne(AIDE_COMPTE_META_BUSINESS, 'Ce qu’il faut chez Meta, pas à pas', 'What you need at Meta, step by step'),
  payerMeta: ligne(AIDE_PAYER_META, 'Payer Meta : votre carte, ou la ligne de crédit', 'Pay Meta: your card, or the credit line'),
  offre: ligne(AIDE_OFFRE, 'Choisir mon offre : ce que chacune comprend', 'Choose my plan: what each one includes'),
  shopify: ligne(AIDE_SHOPIFY, 'Brancher ma boutique Shopify, pas à pas', 'Connect my Shopify store, step by step'),
  blocTemplate: ligne(AIDE_BLOC_TEMPLATE, 'Le bloc « Envoyer un template », pas à pas', 'The “Send a template” block, step by step'),
} as const satisfies Record<string, LigneAide>;

/** Tout le chemin, jusqu'au dernier bouton de Meta : le lien se perd à n'importe quel écran. */
const PARCOURS: FilmsDuModele = { ordinateur: FILMS.parcours, telephone: FILMS.telephone };

/** Les variables que tout texte peut citer. */
export const VARIABLES_COMMUNES: Readonly<Record<string, Variable>> = {
  espace: { description: 'Le nom de l’espace', forme: 'texte', exemple: 'Boulangerie Martin' },
};

const LIEN_NUMERO: Variable = { description: 'La page « Connecter WhatsApp » de la console', forme: 'lien', exemple: 'https://console.messagingme.app/connecter-whatsapp' };
const DATE_LIBERATION: Variable = { description: 'Le jour où le numéro sera libéré', forme: 'date', exemple: '2026-11-02T10:00:00.000Z' };
const LIEN_OFFRE: Variable = { description: 'La page Offre de la console', forme: 'lien', exemple: 'https://console.messagingme.app/offre' };
/** Le compte à la place de « 80 % » : l'import des anciennes conversations amène d'un coup au-delà du seuil (`PART_DE_LA_LIMITE`). */
const CONTACTS: Variable = { description: 'Les contacts que compte l’espace, ceux qui lui ont écrit les premiers compris', forme: 'texte', exemple: '900' };
const LIMITE: Variable = { description: 'La limite de l’offre de l’espace', forme: 'texte', exemple: '1000' };
const LIMITE_APPELS: Variable = { description: 'Le plafond d’appels par jour de la formule de l’espace', forme: 'texte', exemple: '1 000' };
const LIMITE_APPELS_SOLO: Variable = { description: 'Le plafond d’appels par jour de la formule Solo', forme: 'texte', exemple: '5 000' };
const LIMITE_APPELS_MOIS: Variable = { description: 'Le plafond d’appels par mois de la formule de l’espace', forme: 'texte', exemple: '10 000' };
const LIMITE_APPELS_MOIS_SOLO: Variable = { description: 'Le plafond d’appels par mois de la formule Solo', forme: 'texte', exemple: '50 000' };
const LIMITE_APPELS_HEURE: Variable = { description: 'Le plafond d’appels par heure de l’offre Free', forme: 'texte', exemple: '100' };
const LIMITE_APPELS_HEURE_SOLO: Variable = { description: 'Le plafond d’appels par heure de la formule Solo', forme: 'texte', exemple: '250' };
const LIMITE_APPELS_HEURE_DE_LA_FORMULE: Variable = { description: 'Le plafond d’appels par heure de la formule de l’espace', forme: 'texte', exemple: '250' };
const LIMITE_APPELS_HEURE_PRO: Variable = { description: 'Le plafond d’appels par heure de l’offre Pro', forme: 'texte', exemple: '1 000' };
/** L'effacement à venir (2026-12-29) : ce que le Pro garderait, et les durées des deux formules, lues dans la grille. */
const CONVERSATIONS_A_EFFACER: Variable = { description: 'Les conversations qui s’effacent dans les jours qui viennent et que le Pro garderait', forme: 'texte', exemple: '10' };
const HORIZON_EFFACEMENT: Variable = { description: 'Le nombre de jours que regarde l’e-mail', forme: 'texte', exemple: '7' };
const CONSERVATION_FREE: Variable = { description: 'Le nombre de jours que l’offre Free garde une conversation après son dernier message', forme: 'texte', exemple: '30' };
const CONSERVATION_PRO: Variable = { description: 'Le même nombre de jours en Pro', forme: 'texte', exemple: '60' };
const BOUTIQUE_SHOPIFY: Variable = { description: 'Le domaine de la boutique Shopify branchée', forme: 'texte', exemple: 'ma-boutique.myshopify.com' };
const LIEN_INTEGRATIONS: Variable = { description: 'La page Intégrations de la console', forme: 'lien', exemple: 'https://console.messagingme.app/integrations' };
const BOUTIQUE_WOO: Variable = { description: 'L’adresse de la boutique WooCommerce branchée', forme: 'texte', exemple: 'https://ma-boutique.fr' };
const NOM_SCENARIO: Variable = { description: 'Le nom du scénario dans le constructeur', forme: 'texte', exemple: 'Relance panier' };
const LIEN_SCENARIO: Variable = { description: 'Le scénario ouvert dans le constructeur de la console', forme: 'lien', exemple: 'https://console.messagingme.app/workflows?open=00000000-0000-0000-0000-000000000000' };
const RAISON_MISE_EN_LIGNE: Variable = { description: 'Ce qui a empêché la mise en ligne : la raison du refus de Meta, ou la règle du constructeur', forme: 'texte', exemple: 'Meta a refusé le template « relance_panier_mi3k2x1a » (raison : INVALID_FORMAT)' };
/** La limite de contacts du Pro, lue dans la grille (`DROITS.pro`), que l'e-mail de la Free cite (spec offres v2, livraison 5). */
const LIMITE_PRO: Variable = { description: 'La limite de contacts de l’offre Pro', forme: 'texte', exemple: '5000' };
/**
 * Le pack de contacts du Pro (2026-11-25), et du Business (2026-11-26, au mois seulement) : ses contacts, son prix HT au
 * mois et à l'an, lus dans `CONTACTS_PAR_PACK` et la grille des prix (`TARIFS_HT`), jamais recopiés
 * ici ; le lien ouvre l'achat sur la page Offre.
 */
const CONTACTS_PACK: Variable = { description: 'Les contacts qu’un pack ajoute à la limite', forme: 'texte', exemple: '1 000' };
const PRIX_PACK_MOIS = variablePrix('Le prix HT d’un pack de contacts au mois, avec sa devise', (t) => t.packContacts.mois);
const PRIX_PACK_AN = variablePrix('Le prix HT d’un pack de contacts à l’an, avec sa devise', (t) => t.packContacts.an);
const PRIX_NUMERO = variablePrix('Le prix HT du numéro fourni au mois, avec sa devise', (t) => t.numero.mois);
const PRIX_LIGNE = variablePrix('Le prix HT de la ligne de crédit, par numéro et par mois, avec sa devise', (t) => t.ligneCredit.mois);
const PRIX_SOLO_MOIS = variablePrix('Le prix HT du Solo au mois, avec sa devise', (t) => t.solo.mois);
const PRIX_PRO_MOIS = variablePrix('Le prix HT du Pro au mois, avec sa devise', (t) => t.pro.mois);
const PRIX_SOLO_AN = variablePrix('Le prix HT du Solo à l’an, avec sa devise', (t) => t.solo.an);
const LIEN_PACK: Variable = { description: 'L’achat d’un pack de contacts, sur la page Offre de la console', forme: 'lien', exemple: 'https://console.messagingme.app/offre?pack=ajouter' };
const LIEN_CONSOLE: Variable = { description: 'L’accueil de la console', forme: 'lien', exemple: 'https://console.messagingme.app/accueil' };
const LIEN_SUPPORT: Variable = { description: 'La page Support de la console', forme: 'lien', exemple: 'https://console.messagingme.app/support' };
const NUMERO_APPLICATION: Variable = { description: 'Le numéro du compte de l’application WhatsApp Business', forme: 'texte', exemple: '+447700900000' };
/** Les défauts d'un constat du suivi après séance, mis en texte par `texteDesDefauts` (`src/csm/suivi/email.ts`). */
const DEFAUTS_DU_SUIVI: Variable = {
  description: 'Les défauts relevés par le suivi, un par ligne et trois au plus : l’objet, puis ce qui s’est passé',
  forme: 'texte',
  exemple: '« Relance panier » : bloc « Message » : le modèle relance_panier n’existe plus chez Meta (#132001)\n'
    + '« Accueil » : l’appel « Vérifier la commande » n’a pas répondu',
};

export const CATALOGUE = [
  {
    cle: 'credit_epuise',
    categorie: 'service',
    nom: 'Crédit IA épuisé',
    quand: 'Un message arrive ou un agent IA veut répondre alors que le crédit IA est à zéro. Une fois par jour au plus.',
    variables: {
      lien_credit: { description: 'La page Crédit IA de la console', forme: 'lien', exemple: 'https://console.messagingme.app/parametres/credit' },
    },
    textes: {
      fr: {
        sujet: 'Crédit IA épuisé : vos agents IA ne répondent plus',
        corps: 'Bonjour,\n\nLe crédit IA de l’espace {{espace}} est épuisé. Vos agents IA, dont le répondeur automatique, ne '
          + 'répondent plus : les messages qu’ils auraient pris arrivent dans « À traiter » de l’Inbox, pour votre équipe.\n\n'
          + 'Rechargez le crédit pour qu’ils reprennent, depuis la console ou en le demandant à votre IA.\n\nCette alerte part une '
          + 'fois par jour au plus.',
        bouton: { libelle: 'Recharger le crédit IA', lien: '{{lien_credit}}' },
      },
      en: {
        sujet: 'AI credit used up: your AI agents no longer reply',
        corps: 'Hello,\n\nThe AI credit of the {{espace}} workspace is used up. Your AI agents, including the automatic '
          + 'responder, no longer reply: the messages they would have taken go to “To handle” in the Inbox, for your team.\n\n'
          + 'Top up the credit so they start again, from the console or by asking your AI.\n\nThis alert is sent at most once '
          + 'a day.',
        bouton: { libelle: 'Top up AI credit', lien: '{{lien_credit}}' },
      },
    },
  },
  {
    cle: 'numero_suspendu_fin',
    categorie: 'service',
    nom: 'Numéro fourni suspendu : abonnement terminé',
    quand: 'L’abonnement du numéro fourni est terminé : ses envois sont coupés, le numéro reste réservé 7 jours.',
    variables: { date_liberation: DATE_LIBERATION, lien_numero: LIEN_NUMERO },
    textes: {
      fr: {
        sujet: 'Votre numéro WhatsApp n’envoie plus de messages',
        corps: 'Bonjour,\n\nL’abonnement du numéro WhatsApp fourni à l’espace {{espace}} est terminé : ses envois sont coupés '
          + '(réponses de l’Inbox, campagnes, scénarios, agents IA et API).\n\nLe numéro reste réservé à votre espace jusqu’au '
          + '{{date_liberation}}. Pour le garder, réabonnez-vous avant cette date depuis la page « Connecter WhatsApp » de la '
          + 'console, ou demandez-le à votre IA : vous retrouvez le même numéro, sans rien reconfigurer.\n\nPassé cette date, il '
          + 'sera libéré et ne pourra plus être rendu.',
        bouton: { libelle: 'Ouvrir « Connecter WhatsApp »', lien: '{{lien_numero}}' },
      },
      en: {
        sujet: 'Your WhatsApp number no longer sends messages',
        corps: 'Hello,\n\nThe subscription for the WhatsApp number provided to the {{espace}} workspace has ended: its sends '
          + 'are stopped (Inbox replies, campaigns, scenarios, AI agents and API).\n\nThe number stays reserved for your '
          + 'workspace until {{date_liberation}}. To keep it, subscribe again before that date from the “Connect WhatsApp” '
          + 'page of the console, or ask your AI: you get the same number back, with nothing to set up again.\n\nAfter that '
          + 'date, it will be released and cannot be given back.',
        bouton: { libelle: 'Open “Connect WhatsApp”', lien: '{{lien_numero}}' },
      },
    },
  },
  {
    cle: 'numero_suspendu_impaye',
    categorie: 'service',
    nom: 'Numéro fourni suspendu : facture impayée',
    quand: 'Le renouvellement du numéro fourni n’est pas payé depuis 7 jours : ses envois sont coupés.',
    variables: { lien_numero: LIEN_NUMERO },
    textes: {
      fr: {
        sujet: 'Votre numéro WhatsApp n’envoie plus de messages',
        corps: 'Bonjour,\n\nLe renouvellement de l’abonnement du numéro WhatsApp fourni à l’espace {{espace}} n’a pas été payé '
          + 'depuis 7 jours : ses envois sont coupés (réponses de l’Inbox, campagnes, scénarios, agents IA et API).\n\nRéglez '
          + 'la facture depuis la page « Connecter WhatsApp » de la console (« Gérer mon abonnement »), ou demandez-le à '
          + 'votre IA : les envois reprennent dès le paiement.',
        bouton: { libelle: 'Ouvrir « Connecter WhatsApp »', lien: '{{lien_numero}}' },
      },
      en: {
        sujet: 'Your WhatsApp number no longer sends messages',
        corps: 'Hello,\n\nThe renewal of the subscription for the WhatsApp number provided to the {{espace}} workspace has not '
          + 'been paid for 7 days: its sends are stopped (Inbox replies, campaigns, scenarios, AI agents and API).\n\nPay the '
          + 'invoice from the “Connect WhatsApp” page of the console (“Manage my subscription”), or ask your AI: sends resume '
          + 'as soon as it is paid.',
        bouton: { libelle: 'Open “Connect WhatsApp”', lien: '{{lien_numero}}' },
      },
    },
  },
  {
    cle: 'numero_rappel_liberation',
    categorie: 'service',
    nom: 'Numéro fourni : libéré dans 2 jours',
    quand: 'Deux jours avant la libération d’un numéro fourni dont l’abonnement est terminé.',
    variables: { date_liberation: DATE_LIBERATION, lien_numero: LIEN_NUMERO },
    textes: {
      fr: {
        sujet: 'Votre numéro WhatsApp sera libéré le {{date_liberation}}',
        corps: 'Bonjour,\n\nL’abonnement du numéro WhatsApp fourni à l’espace {{espace}} est terminé, et le numéro sera libéré '
          + 'le {{date_liberation}} : il quittera votre espace et ne pourra plus être rendu.\n\nPour le garder, réabonnez-vous '
          + 'avant cette date depuis la page « Connecter WhatsApp » de la console, ou demandez-le à votre IA.',
        bouton: { libelle: 'Ouvrir « Connecter WhatsApp »', lien: '{{lien_numero}}' },
      },
      en: {
        sujet: 'Your WhatsApp number will be released on {{date_liberation}}',
        corps: 'Hello,\n\nThe subscription for the WhatsApp number provided to the {{espace}} workspace has ended, and the '
          + 'number will be released on {{date_liberation}}: it will leave your workspace and cannot be given back.\n\nTo '
          + 'keep it, subscribe again before that date from the “Connect WhatsApp” page of the console, or ask your AI.',
        bouton: { libelle: 'Open “Connect WhatsApp”', lien: '{{lien_numero}}' },
      },
    },
  },
  {
    cle: 'numero_libere',
    categorie: 'service',
    aide: LIGNES_AIDE.guide,
    nom: 'Numéro fourni libéré',
    quand: 'Le numéro fourni est libéré, 7 jours après la fin de son abonnement.',
    variables: { lien_numero: LIEN_NUMERO },
    textes: {
      fr: {
        sujet: 'Votre numéro WhatsApp a été libéré',
        corps: 'Bonjour,\n\nL’abonnement du numéro WhatsApp fourni à l’espace {{espace}} étant terminé depuis 7 jours, le '
          + 'numéro a été libéré : il ne fait plus partie de votre espace et ne peut plus être rendu.\n\nPour continuer sur '
          + 'WhatsApp, connectez un autre numéro depuis la page « Connecter WhatsApp » de la console.',
        bouton: { libelle: 'Ouvrir « Connecter WhatsApp »', lien: '{{lien_numero}}' },
      },
      en: {
        sujet: 'Your WhatsApp number has been released',
        corps: 'Hello,\n\nThe subscription for the WhatsApp number provided to the {{espace}} workspace ended 7 days ago, so '
          + 'the number has been released: it is no longer part of your workspace and cannot be given back.\n\nTo carry on '
          + 'with WhatsApp, connect another number from the “Connect WhatsApp” page of the console.',
        bouton: { libelle: 'Open “Connect WhatsApp”', lien: '{{lien_numero}}' },
      },
    },
  },
  {
    // LES CINQ TEXTES DE L'AIDE À LA CONNEXION, un par blocage : `src/emails-produit/aide-connexion.ts` choisit.
    // Service, et non commercial (sa décision du 2026-12-17) : ils aident à finir un geste en cours.
    cle: 'aide_connexion',
    categorie: 'service',
    assistant: true,
    aide: LIGNES_AIDE.depannage,
    film: PARCOURS,
    nom: 'Connexion du numéro : pas encore relié',
    quand: 'La fenêtre de Meta a été quittée, laissée sans réponse, ou fermée sur un autre écran que le code ou le choix du compte ; ou elle ne s’est pas ouverte, a fini sur une erreur, ou a relié le compte sans numéro. Trois minutes après (vingt si la fenêtre de Meta n’a rien rendu), si aucun numéro n’est relié. Un seul des cinq e-mails de connexion par espace.',
    variables: { lien_numero: LIEN_NUMERO, lien_support: LIEN_SUPPORT },
    textes: {
      fr: {
        sujet: 'Votre numéro WhatsApp n’est pas encore relié',
        corps: 'Bonjour,\n\nVous avez commencé à relier le numéro de l’espace {{espace}}, et il reste quelques minutes. '
          + 'Rouvrez « Connecter WhatsApp ».\n\nUn écran vous bloque ? Envoyez-nous une capture depuis la page Support '
          + '({{lien_support}}), on vous répond.',
        bouton: { libelle: 'Reprendre la connexion', lien: '{{lien_numero}}' },
      },
      en: {
        sujet: 'Your WhatsApp number is not connected yet',
        corps: 'Hello,\n\nYou started connecting the number of the {{espace}} workspace, and only a few minutes are left. '
          + 'Open “Connect WhatsApp” again.\n\nStuck on a screen? Send us a screenshot from the Support page '
          + '({{lien_support}}) and we will answer you.',
        bouton: { libelle: 'Resume the connection', lien: '{{lien_numero}}' },
      },
    },
  },
  {
    cle: 'aide_connexion_perdue',
    categorie: 'service',
    assistant: true,
    aide: LIGNES_AIDE.depannage,
    film: PARCOURS,
    nom: 'Connexion du numéro : le lien avec Meta s’est perdu',
    quand: 'La fenêtre de Meta s’est fermée sans rien rendre à la console. Trois minutes après (vingt si la fenêtre de Meta n’a rien rendu), si aucun numéro n’est relié. Un seul des cinq e-mails de connexion par espace.',
    variables: { lien_numero: LIEN_NUMERO },
    textes: {
      fr: {
        sujet: 'Votre numéro WhatsApp : il reste à finir la connexion',
        corps: 'Bonjour,\n\nLa fenêtre de Meta s’est fermée ou a perdu le lien avec notre page. Ça arrive souvent, et vous '
          + 'n’avez rien cassé.\n\nRouvrez « Connecter WhatsApp » : Meta reprend en général ce que vous avez déjà rempli. Ne '
          + 'fermez aucune page avant d’avoir cliqué sur le dernier bouton de Meta : « Terminer », « Ignorer et terminer la '
          + 'configuration » ou « Continue to feature setup ». Le numéro n’est relié qu’après ce clic ; la carte bancaire '
          + 'peut attendre.',
        bouton: { libelle: 'Reprendre la connexion', lien: '{{lien_numero}}' },
      },
      en: {
        sujet: 'Your WhatsApp number: the connection still needs finishing',
        corps: 'Hello,\n\nMeta’s window closed or lost its link with our page. It happens often, and you have not broken '
          + 'anything.\n\nOpen “Connect WhatsApp” again: Meta usually picks up what you have already filled in. Do not '
          + 'close any page before you have clicked Meta’s last button: “Finish” or “Continue to feature setup” (its name can '
          + 'vary). Your number is connected only after that click; the payment card can wait.',
        bouton: { libelle: 'Resume the connection', lien: '{{lien_numero}}' },
      },
    },
  },
  {
    cle: 'aide_connexion_code',
    categorie: 'service',
    assistant: true,
    aide: LIGNES_AIDE.application,
    film: { ordinateur: FILMS.code, telephone: FILMS.telephone },
    nom: 'Connexion du numéro : arrêt au code de Meta',
    quand: 'La fenêtre de Meta a été fermée sur l’écran du code QR, application WhatsApp Business gardée. Trois minutes après (vingt si la fenêtre de Meta n’a rien rendu), si aucun numéro n’est relié. Un seul des cinq e-mails de connexion par espace.',
    variables: { lien_numero: LIEN_NUMERO },
    textes: {
      fr: {
        sujet: 'Le code de Meta : comment le valider',
        corps: 'Bonjour,\n\nVous étiez presque au bout. Sur votre téléphone, ouvrez dans WhatsApp Business le message de « '
          + 'Facebook Business », touchez « Connect », puis scannez ou collez le code.\n\nRevenez ensuite chez Meta '
          + 'et allez jusqu’au dernier bouton : « Terminer », « Ignorer et terminer la configuration » ou « Continue to feature '
          + 'setup ». Le numéro n’est relié qu’après ce clic ; la carte bancaire peut attendre.',
        bouton: { libelle: 'Reprendre la connexion', lien: '{{lien_numero}}' },
      },
      en: {
        sujet: 'Meta’s code: how to confirm it',
        corps: 'Hello,\n\nYou were almost there. On your phone, open the message from “Facebook Business” in WhatsApp '
          + 'Business, tap “Connect”, then scan or paste the code.\n\nThen go back to Meta and go on to the last '
          + 'button: “Finish” or “Continue to feature setup” (its name can vary). Your number is connected only after that '
          + 'click; the payment card can wait.',
        bouton: { libelle: 'Resume the connection', lien: '{{lien_numero}}' },
      },
    },
  },
  {
    cle: 'aide_connexion_compte',
    categorie: 'service',
    assistant: true,
    aide: LIGNES_AIDE.chezMeta,
    film: { ordinateur: FILMS.compte, telephone: FILMS.telephone },
    nom: 'Connexion du numéro : arrêt au choix du compte Meta',
    quand: 'La fenêtre de Meta a été fermée sur le choix ou la création du portefeuille business. Trois minutes après (vingt si la fenêtre de Meta n’a rien rendu), si aucun numéro n’est relié. Un seul des cinq e-mails de connexion par espace.',
    variables: { lien_numero: LIEN_NUMERO },
    textes: {
      fr: {
        sujet: 'Quel compte Meta choisir ?',
        corps: 'Bonjour,\n\nVotre entreprise est dans la liste ? Choisissez-la. Sinon, choisissez « Créez un portefeuille '
          + 'business » et donnez son nom.\n\nAucune carte bancaire n’est nécessaire à cette étape.',
        bouton: { libelle: 'Reprendre la connexion', lien: '{{lien_numero}}' },
      },
      en: {
        sujet: 'Which Meta account should you choose?',
        corps: 'Hello,\n\nIs your business in the list? Choose it. If not, choose “Create a business portfolio” and enter '
          + 'its name.\n\nNo bank card is needed at this step.',
        bouton: { libelle: 'Resume the connection', lien: '{{lien_numero}}' },
      },
    },
  },
  {
    cle: 'aide_connexion_finie',
    categorie: 'service',
    assistant: true,
    aide: LIGNES_AIDE.depannage,
    film: PARCOURS,
    nom: 'Connexion du numéro : tout est fait chez Meta',
    quand: 'Meta a annoncé que le client a fini de son côté, et aucun numéro n’est relié trois minutes après. Un seul des cinq e-mails de connexion par espace.',
    variables: { lien_numero: LIEN_NUMERO },
    textes: {
      fr: {
        sujet: 'Votre numéro WhatsApp : tout est fait chez Meta, il reste un bouton',
        corps: 'Bonjour,\n\nVous avez terminé les étapes de Meta pour le numéro de l’espace {{espace}}, mais notre page n’a pas '
          + 'reçu la fin de la connexion : votre numéro n’est pas encore relié.\n\nRouvrez « Connecter WhatsApp » et reprenez la '
          + 'connexion : Meta reprend en général ce que vous avez déjà rempli. Gardez la page ouverte '
          + 'jusqu’à ce qu’elle annonce votre numéro connecté.',
        bouton: { libelle: 'Reprendre la connexion', lien: '{{lien_numero}}' },
      },
      en: {
        sujet: 'Your WhatsApp number: all done at Meta, one button left',
        corps: 'Hello,\n\nYou have completed Meta’s steps for the number of the {{espace}} workspace, but our page did not receive '
          + 'the end of the connection: your number is not connected yet.\n\nOpen “Connect WhatsApp” again and resume the '
          + 'connection: Meta usually picks up what you have already filled in. Keep the page open until it says '
          + 'that your number is connected.',
        bouton: { libelle: 'Resume the connection', lien: '{{lien_numero}}' },
      },
    },
  },
  {
    // Tâche 6 du plan de la coexistence : Meta a coupé la liaison d'un numéro gardé dans l'application WhatsApp Business
    // (`account_update`, `src/webhooks/coupures-coexistence.ts`). Une fois par coupure (occasion `coupure:<numéro>:<instant>`),
    // tout de suite ou trente minutes après (`./coupure-coexistence.ts`).
    // Face au client, jamais le mot « coexistence » : « garder votre application WhatsApp Business ».
    cle: 'coexistence_coupee',
    categorie: 'service',
    aide: LIGNES_AIDE.application,
    film: PARCOURS,
    nom: 'Application WhatsApp Business : Meta a coupé la liaison',
    quand: 'Meta coupe la liaison d’un numéro gardé dans l’application WhatsApp Business (webhook account_update) : le numéro est délié et ses campagnes WhatsApp mises en pause. '
      + 'Tout de suite si Meta retire l’accès (PARTNER_REMOVED) ; si elle annonce un compte parti (ACCOUNT_OFFBOARDED), seulement quand la coupure tient encore trente minutes après.',
    variables: {
      numero: { description: 'Le numéro WhatsApp coupé, tel que Meta l’affiche', forme: 'texte', exemple: '+33 6 12 34 56 78' },
      cause: { description: 'Pourquoi Meta a coupé la liaison (la raison de Meta, écrite dans la langue de la personne)', forme: 'cause_coupure', exemple: 'PRIMARY_INACTIVITY' },
      lien_numero: LIEN_NUMERO,
    },
    textes: {
      fr: {
        sujet: 'Votre numéro WhatsApp n’envoie plus de messages par Messaging Me',
        corps: 'Bonjour,\n\nMeta a coupé la liaison entre votre application WhatsApp Business et Messaging Me pour le numéro '
          + '{{numero}} de l’espace {{espace}}. {{cause}}\n\nDepuis, plus aucun message ne part par Messaging Me (réponses de l’Inbox, campagnes, scénarios, '
          + 'agents IA et API), et les campagnes WhatsApp en cours sont en pause.\n\nPour rétablir la liaison, ouvrez l’application WhatsApp Business sur votre téléphone, '
          + 'puis gardez-la de nouveau depuis la page « Connecter WhatsApp » de la console, comme la première fois, ou '
          + 'demandez-le à votre IA. Les campagnes reprennent dès que la liaison est refaite. '
          + 'Si Meta crée un nouveau compte WhatsApp à cette occasion, vérifiez vos modèles, puis relancez vos campagnes vous-même.',
        bouton: { libelle: 'Ouvrir « Connecter WhatsApp »', lien: '{{lien_numero}}' },
      },
      en: {
        sujet: 'Your WhatsApp number no longer sends messages through Messaging Me',
        corps: 'Hello,\n\nMeta has cut the link between your WhatsApp Business app and Messaging Me for the number {{numero}} '
          + 'of the {{espace}} workspace. {{cause}}\n\nSince then, '
          + 'no message goes out through Messaging Me (Inbox replies, campaigns, scenarios, AI agents and API), and the '
          + 'running WhatsApp campaigns are paused.\n\nTo restore the link, open '
          + 'the WhatsApp Business app on your phone, then keep it again from the “Connect WhatsApp” page of the console, as the '
          + 'first time, or ask your AI. Campaigns resume as soon as the link is back. '
          + 'If Meta creates a new WhatsApp account on that occasion, check your templates, then restart your campaigns yourself.',
        bouton: { libelle: 'Open “Connect WhatsApp”', lien: '{{lien_numero}}' },
      },
    },
  },
  {
    cle: 'essai_rappel',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Essai gratuit : la fin dans deux jours',
    quand: 'L’essai gratuit sans carte (Solo 7 jours, Pro 14 jours) se termine dans moins de 48 heures, sans formule payée.',
    variables: {
      formule: { description: 'La formule essayée : Solo ou Pro', forme: 'texte', exemple: 'Pro' },
      date_fin_essai: { description: 'Le jour et l’heure où l’essai se termine', forme: 'date_heure', exemple: '2026-12-31T12:00:00.000Z' },
      lien_offre: { description: 'La page Offre de la console', forme: 'lien', exemple: 'https://console.messagingme.app/offre' },
    },
    textes: {
      fr: {
        sujet: 'Votre essai de la formule {{formule}} se termine le {{date_fin_essai}}',
        corps: 'Bonjour,\n\nL’essai gratuit de la formule {{formule}} de l’espace {{espace}} se termine le {{date_fin_essai}}.\n\n'
          + 'Pour garder la formule {{formule}}, payez-la depuis la page « Offre » de la console, ou demandez-le à votre IA. Sinon, '
          + 'votre espace repassera en formule Free à cette date : rien n’est effacé, et payer la formule rouvre tout.',
        bouton: { libelle: 'Payer la formule {{formule}}', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'Your {{formule}} plan trial ends on {{date_fin_essai}}',
        corps: 'Hello,\n\nThe free {{formule}} plan trial of the {{espace}} workspace ends on {{date_fin_essai}}.\n\n'
          + 'To keep the {{formule}} plan, pay for it from the “Plan” page of the console, or ask your AI. Otherwise, your '
          + 'workspace goes back to the Free plan on that date: nothing is erased, and paying for the plan reopens everything.',
        bouton: { libelle: 'Pay for the {{formule}} plan', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    cle: 'essai_fini',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Essai gratuit terminé : retour en Free',
    quand: 'L’essai gratuit sans carte s’est terminé sans formule payée : l’espace est revenu en formule Free.',
    variables: {
      formule: { description: 'La formule essayée : Solo ou Pro', forme: 'texte', exemple: 'Pro' },
      lien_offre: { description: 'La page Offre de la console', forme: 'lien', exemple: 'https://console.messagingme.app/offre' },
    },
    textes: {
      fr: {
        sujet: 'Votre essai de la formule {{formule}} est terminé',
        corps: 'Bonjour,\n\nL’essai gratuit de la formule {{formule}} de l’espace {{espace}} est terminé : votre espace est '
          + 'revenu en formule Free. Rien n’est effacé.\n\nPour retrouver la formule {{formule}}, payez-la depuis la page '
          + '« Offre » de la console, ou demandez-le à votre IA : tout se rouvre tout de suite.',
        bouton: { libelle: 'Payer la formule {{formule}}', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'Your {{formule}} plan trial has ended',
        corps: 'Hello,\n\nThe free {{formule}} plan trial of the {{espace}} workspace has ended: your workspace is back '
          + 'on the Free plan. Nothing is erased.\n\nTo get the {{formule}} plan back, pay for it from the “Plan” page of '
          + 'the console, or ask your AI: everything reopens right away.',
        bouton: { libelle: 'Pay for the {{formule}} plan', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    cle: 'pro_suite_numero',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Fin de la formule Pro : la suite du numéro fourni',
    quand: 'L’offre Pro arrive à sa fin prévue : le numéro inclus se paie alors chaque mois, ou se rend.',
    variables: {
      date_fin_pro: { description: 'Le jour où l’offre Pro se termine', forme: 'date', exemple: '2026-11-15T10:00:00.000Z' },
      lien_offre: { description: 'La page Offre de la console', forme: 'lien', exemple: 'https://console.messagingme.app/offre' },
      prix_numero: PRIX_NUMERO,
    },
    textes: {
      fr: {
        sujet: 'Votre offre Pro se termine le {{date_fin_pro}} : et votre numéro WhatsApp ?',
        corps: 'Bonjour,\n\nL’offre Pro de l’espace {{espace}} se termine le {{date_fin_pro}}. Le numéro WhatsApp que nous '
          + 'vous avons fourni y était inclus.\n\nÀ cette date, vous le gardez : il passera à {{prix_numero}} HT par mois, prélevés sur '
          + 'la même carte que votre formule Pro, sans rien reconfigurer.\n\nSi vous préférez le rendre, choisissez-le sur la page '
          + '« Offre » de la console, ou demandez-le à votre IA : ses envois seront coupés à la fin de la formule Pro, puis il sera libéré '
          + '7 jours après.',
        bouton: { libelle: 'Ouvrir la page « Offre »', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'Your Pro plan ends on {{date_fin_pro}}: what about your WhatsApp number?',
        corps: 'Hello,\n\nThe Pro plan of the {{espace}} workspace ends on {{date_fin_pro}}. The WhatsApp number we provided '
          + 'was included in it.\n\nOn that date, you keep it: it will cost {{prix_numero}} excl. VAT per month, charged to the same '
          + 'card as your Pro, with nothing to set up again.\n\nIf you would rather give it back, choose so on the “Plan” '
          + 'page of the console, or ask your AI: its sends will stop at the end of the Pro, then it will be released 7 days '
          + 'later.',
        bouton: { libelle: 'Open the “Plan” page', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    cle: 'credit_bas',
    categorie: 'service',
    nom: 'Crédit IA presque épuisé',
    quand: 'Un débit fait passer le crédit IA sous 0,50 €. Une fois par recharge.',
    variables: {
      solde: { description: 'Le crédit restant', forme: 'euros', exemple: '420000' },
      lien_credit: { description: 'La page Crédit IA de la console', forme: 'lien', exemple: 'https://console.messagingme.app/parametres/credit' },
    },
    textes: {
      fr: {
        sujet: 'Crédit IA bientôt épuisé : il reste {{solde}}',
        corps: 'Bonjour,\n\nLe crédit IA de l’espace {{espace}} passe sous 0,50 € : il reste {{solde}}. Quand il sera à zéro, '
          + 'vos agents IA, dont le répondeur automatique, ne répondront plus, et les messages iront dans « À traiter » de '
          + 'l’Inbox.\n\nRechargez dès maintenant, depuis la console ou en le demandant à votre IA, pour qu’ils continuent sans '
          + 'interruption.',
        bouton: { libelle: 'Recharger le crédit IA', lien: '{{lien_credit}}' },
      },
      en: {
        sujet: 'AI credit running low: {{solde}} left',
        corps: 'Hello,\n\nThe AI credit of the {{espace}} workspace has dropped below €0.50: {{solde}} left. When it reaches '
          + 'zero, your AI agents, including the automatic responder, will stop replying, and messages will go to “To handle” '
          + 'in the Inbox.\n\nTop up now, from the console or by asking your AI, so they keep going without interruption.',
        bouton: { libelle: 'Top up AI credit', lien: '{{lien_credit}}' },
      },
    },
  },
  {
    cle: 'credit_whatsapp_bas',
    categorie: 'service',
    aide: LIGNES_AIDE.payerMeta,
    nom: 'Ligne de crédit presque épuisée',
    quand: 'Un message fait passer le solde de la ligne de crédit sous 10 €. Une fois par recharge.',
    variables: {
      solde: { description: 'Le solde restant de la ligne de crédit', forme: 'euros', exemple: '8420000' },
      lien_credit_whatsapp: { description: 'L’onglet Ligne de crédit de la page Offre', forme: 'lien', exemple: 'https://console.messagingme.app/offre?tab=whatsapp' },
    },
    textes: {
      fr: {
        sujet: 'Ligne de crédit bientôt épuisée : il reste {{solde}}',
        corps: 'Bonjour,\n\nLe solde de la ligne de crédit de l’espace {{espace}} passe sous 10 € : il reste {{solde}}. Quand il sera à '
          + 'zéro, plus aucun message WhatsApp ne partira de votre numéro, réponses à vos clients comprises, et vos campagnes '
          + 'se mettront en pause.\n\nRechargez dès maintenant, depuis la console ou en le demandant à votre IA, pour que vos '
          + 'messages continuent de partir.',
        bouton: { libelle: 'Recharger la ligne de crédit', lien: '{{lien_credit_whatsapp}}' },
      },
      en: {
        sujet: 'Credit line running low: {{solde}} left',
        corps: 'Hello,\n\nThe credit line balance of the {{espace}} workspace has dropped below €10: {{solde}} left. When it '
          + 'reaches zero, no WhatsApp message will leave your number any more, replies to your customers included, and your '
          + 'campaigns will pause.\n\nTop up now, from the console or by asking your AI, so your messages keep going.',
        bouton: { libelle: 'Top up the credit line', lien: '{{lien_credit_whatsapp}}' },
      },
    },
  },
  {
    cle: 'credit_whatsapp_epuise',
    categorie: 'service',
    aide: LIGNES_AIDE.payerMeta,
    nom: 'Ligne de crédit épuisée',
    quand: 'Un message WhatsApp est refusé, la ligne de crédit épuisée. Une fois par jour au plus.',
    variables: {
      lien_credit_whatsapp: { description: 'L’onglet Ligne de crédit de la page Offre', forme: 'lien', exemple: 'https://console.messagingme.app/offre?tab=whatsapp' },
    },
    textes: {
      fr: {
        sujet: 'Ligne de crédit épuisée : vos messages WhatsApp ne partent plus',
        corps: 'Bonjour,\n\nLa ligne de crédit de l’espace {{espace}} est épuisée. Plus aucun message WhatsApp ne part de '
          + 'votre numéro, réponses à vos clients comprises : vos campagnes sont en pause, et les conversations que le '
          + 'répondeur automatique aurait prises arrivent dans « À traiter » de l’Inbox.\n\nRechargez la ligne de crédit, depuis la '
          + 'console ou en le demandant à votre IA : vos campagnes reprennent d’elles-mêmes.\n\nCette alerte part une fois par '
          + 'jour au plus.',
        bouton: { libelle: 'Recharger la ligne de crédit', lien: '{{lien_credit_whatsapp}}' },
      },
      en: {
        sujet: 'Credit line used up: your WhatsApp messages no longer go out',
        corps: 'Hello,\n\nThe credit line of the {{espace}} workspace is used up. No WhatsApp message leaves your number '
          + 'any more, replies to your customers included: your campaigns are paused, and the conversations the automatic '
          + 'responder would have taken go to “To handle” in the Inbox.\n\nTop up the credit line, from the console or by asking '
          + 'your AI: your campaigns resume on their own.\n\nThis alert is sent at most once a day.',
        bouton: { libelle: 'Top up the credit line', lien: '{{lien_credit_whatsapp}}' },
      },
    },
  },
  {
    cle: 'budget_messages_seuil',
    categorie: 'service',
    aide: LIGNES_AIDE.payerMeta,
    nom: 'Budget des messages WhatsApp : 80 % atteints',
    quand: 'Un message fait passer les envois du mois à 80 % du budget mensuel des messages WhatsApp. Une fois par mois et par montant de budget.',
    variables: {
      budget: { description: 'Le budget mensuel des messages WhatsApp de l’espace, hors taxes', forme: 'euros', exemple: '5000000' },
    },
    textes: {
      fr: {
        sujet: 'Budget des messages WhatsApp : 80 % atteints',
        corps: 'Bonjour,\n\nLes messages WhatsApp de l’espace {{espace}} ont atteint 80 % de son budget mensuel de {{budget}} HT, '
          + 'comptés au tarif le plus élevé de Meta. Une fois le budget atteint, Messaging Me n’enverra plus aucun message que Meta '
          + 'facture, jusqu’au 1er du mois. Les messages que Meta ne facture pas, comme une réponse à un client qui vient '
          + 'd’écrire, continueront de partir.\n\nPour relever le budget, demandez-le à votre IA.',
        bouton: null,
      },
      en: {
        sujet: 'WhatsApp message budget: 80% reached',
        corps: 'Hello,\n\nThe WhatsApp messages of the {{espace}} workspace have reached 80% of its monthly budget of {{budget}} '
          + 'excluding VAT, counted at Meta’s highest rate. Once the budget is reached, Messaging Me will stop sending any message '
          + 'Meta charges for, until the 1st of the month. Messages Meta doesn’t charge for, such as a reply to a customer who has '
          + 'just written, will keep going out.\n\nTo raise the budget, ask your AI.',
        bouton: null,
      },
    },
  },
  {
    cle: 'budget_messages_atteint',
    categorie: 'service',
    aide: LIGNES_AIDE.payerMeta,
    nom: 'Budget des messages WhatsApp atteint',
    quand: 'Un message WhatsApp facturé par Meta est refusé, le budget mensuel atteint. Une fois par mois et par montant de budget.',
    variables: {
      budget: { description: 'Le budget mensuel des messages WhatsApp de l’espace, hors taxes', forme: 'euros', exemple: '5000000' },
    },
    textes: {
      fr: {
        sujet: 'Budget des messages WhatsApp atteint : les envois facturés sont arrêtés',
        corps: 'Bonjour,\n\nL’espace {{espace}} a atteint son budget mensuel de {{budget}} HT pour les messages WhatsApp. Messaging Me '
          + 'n’envoie plus aucun message que Meta facture, jusqu’au 1er du mois : vos campagnes s’arrêtent là, et leurs '
          + 'destinataires restants ne sont pas servis. Les messages que Meta ne facture pas, comme une réponse à un client qui '
          + 'vient d’écrire, continuent de partir.\n\nPour relever le budget, demandez-le à votre IA. Cette alerte part une fois '
          + 'par mois et par montant de budget au plus.',
        bouton: null,
      },
      en: {
        sujet: 'WhatsApp message budget reached: charged messages have stopped',
        corps: 'Hello,\n\nThe {{espace}} workspace has reached its monthly WhatsApp message budget of {{budget}} excluding VAT. '
          + 'Messaging Me no longer sends any message Meta charges for, until the 1st of the month: your campaigns stop there, '
          + 'and their remaining recipients are not served. Messages Meta doesn’t charge for, such as a reply to a customer who '
          + 'has just written, keep going out.\n\nTo raise the budget, ask your AI. This alert is sent at most once a month '
          + 'and per budget amount.',
        bouton: null,
      },
    },
  },
  {
    cle: 'paiement_refuse_numero',
    categorie: 'service',
    nom: 'Paiement refusé : numéro fourni',
    quand: 'Le paiement du renouvellement du numéro fourni échoue. Une fois par facture.',
    variables: {
      date_coupure: { description: 'Le jour où les envois seront coupés sans paiement', forme: 'date', exemple: '2026-10-21T10:00:00.000Z' },
      lien_numero: LIEN_NUMERO,
    },
    textes: {
      fr: {
        sujet: 'Le paiement de votre numéro WhatsApp a échoué',
        corps: 'Bonjour,\n\nLe paiement du renouvellement du numéro WhatsApp fourni à l’espace {{espace}} a échoué. Notre '
          + 'prestataire de paiement va réessayer dans les prochains jours.\n\nSans paiement, les envois du numéro seront '
          + 'coupés le {{date_coupure}} (réponses de l’Inbox, campagnes, scénarios, agents IA et API). Mettez à jour votre '
          + 'carte depuis la page « Connecter WhatsApp » de la console (« Gérer mon abonnement »), ou demandez-le à votre IA.',
        bouton: { libelle: 'Mettre à jour ma carte', lien: '{{lien_numero}}' },
      },
      en: {
        sujet: 'The payment for your WhatsApp number failed',
        corps: 'Hello,\n\nThe renewal payment for the WhatsApp number provided to the {{espace}} workspace failed. Our '
          + 'payment provider will try again over the next few days.\n\nWithout payment, the number’s sends will stop on '
          + '{{date_coupure}} (Inbox replies, campaigns, scenarios, AI agents and API). Update your card from the “Connect '
          + 'WhatsApp” page of the console (“Manage my subscription”), or ask your AI.',
        bouton: { libelle: 'Update my card', lien: '{{lien_numero}}' },
      },
    },
  },
  {
    cle: 'paiement_refuse_pro',
    categorie: 'service',
    nom: 'Paiement refusé : offre Pro',
    quand: 'Le paiement du renouvellement de l’offre Pro échoue, dans un espace effectivement en Pro (ni Entreprise ni Business) et sans option Ligne de crédit en cours ou en retard : avec elle, c’est « Paiement refusé : offre Pro avec l’option Ligne de crédit », qui se coupe à part. Une fois par facture.',
    variables: {
      lien_offre: { description: 'La page Offre de la console', forme: 'lien', exemple: 'https://console.messagingme.app/offre' },
    },
    textes: {
      fr: {
        sujet: 'Le paiement de votre offre Pro a échoué',
        corps: 'Bonjour,\n\nLe paiement du renouvellement de l’offre Pro de l’espace {{espace}} a échoué. Notre prestataire '
          + 'de paiement va réessayer dans les prochains jours.\n\nSans paiement, l’espace repassera en offre Free, avec '
          + 'ses limites. Mettez à jour votre carte depuis la page « Offre » de la console, ou demandez-le à votre IA.',
        bouton: { libelle: 'Mettre à jour ma carte', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'The payment for your Pro plan failed',
        corps: 'Hello,\n\nThe renewal payment for the Pro plan of the {{espace}} workspace failed. Our payment provider '
          + 'will try again over the next few days.\n\nWithout payment, the workspace will go back to the Free plan, with '
          + 'its limits. Update your card from the “Plan” page of the console, or ask your AI.',
        bouton: { libelle: 'Update my card', lien: '{{lien_offre}}' },
      },
    },
  },
  // Le crédit d'une agence (0389) : bientôt trop court, puis les clients passés en Free.
  {
    cle: 'agence_credit_bientot',
    categorie: 'service',
    nom: 'Crédit d’une agence bientôt trop court',
    quand: 'Le crédit d’une agence ne couvre pas une échéance de ses clients dans les sept jours, puis la veille. Une fois chacun par recharge.',
    variables: {
      manque: { description: 'Ce qu’il manque pour le mois qui vient, HT', forme: 'euros', exemple: '15000000' },
      date_echeance: { description: 'La première échéance que le crédit ne couvre pas', forme: 'date', exemple: '2027-01-07T10:00:00.000Z' },
      lien_agence: { description: 'L’onglet Facturation de l’agence', forme: 'lien', exemple: 'https://console.messagingme.app/agence' },
    },
    textes: {
      fr: {
        sujet: 'Rechargez le crédit de votre agence avant le {{date_echeance}}',
        corps: 'Bonjour,\n\nLe crédit de votre agence (espace {{espace}}) ne couvre pas ce qui se renouvelle à partir du {{date_echeance}} : '
          + 'il manque {{manque}} HT pour le mois qui vient.\n\nSans recharge, les clients qui ne sont plus couverts passent en Free à leur échéance, et '
          + 'vos options s’arrêtent. Rien ne sera effacé. Rechargez depuis l’onglet « Facturation ».',
        bouton: { libelle: 'Recharger mon crédit', lien: '{{lien_agence}}' },
      },
      en: {
        sujet: 'Top up your agency credit before {{date_echeance}}',
        corps: 'Hello,\n\nYour agency credit ({{espace}} workspace) does not cover what renews from {{date_echeance}}: {{manque}} excl. VAT is '
          + 'missing for the coming month.\n\nWithout a top-up, the clients that are no longer covered move to Free on their renewal date, and your options '
          + 'stop. Nothing will be deleted. Top up from the “Billing” tab.',
        bouton: { libelle: 'Top up my credit', lien: '{{lien_agence}}' },
      },
    },
  },
  {
    cle: 'agence_credit_insuffisant',
    categorie: 'service',
    nom: 'Clients d’une agence passés en Free',
    quand: 'Le crédit d’une agence n’a pas suffi au mois d’un client : il est en Free. Une fois par recharge, et quand la liste change.',
    variables: {
      clients: { description: 'Les clients passés en Free', forme: 'texte', exemple: 'Boutique Marie, Maison Léon' },
      lien_agence: { description: 'L’onglet Facturation de l’agence', forme: 'lien', exemple: 'https://console.messagingme.app/agence' },
    },
    textes: {
      fr: {
        sujet: 'Crédit insuffisant : des clients de votre agence sont en Free',
        corps: 'Bonjour,\n\nLe crédit de votre agence (espace {{espace}}) ne suffit plus pour payer tous vos clients. Passés en Free, avec ses '
          + 'limites : {{clients}}.\n\nRien n’est effacé. Dès que vous rechargez, chacun retrouve sa formule, sans rien refaire.',
        bouton: { libelle: 'Recharger mon crédit', lien: '{{lien_agence}}' },
      },
      en: {
        sujet: 'Credit too low: some of your agency’s clients are on Free',
        corps: 'Hello,\n\nYour agency credit ({{espace}} workspace) is no longer enough to pay for all your clients. Moved to Free, with its limits: '
          + '{{clients}}.\n\nNothing is deleted. As soon as you top up, each one gets their plan back, with nothing to redo.',
        bouton: { libelle: 'Top up my credit', lien: '{{lien_agence}}' },
      },
    },
  },
  // La ligne de crédit d'un client d'agence (0386) : l'agence la recharge, c'est donc elle qui est prévenue.
  {
    cle: 'credit_whatsapp_bas_client',
    categorie: 'service',
    aide: LIGNES_AIDE.payerMeta,
    nom: 'Ligne de crédit d’un client d’agence presque épuisée',
    quand: 'Un message fait passer sous 10 € le solde de la ligne de crédit d’un client d’agence. À l’agence, une fois par recharge.',
    variables: {
      client: { description: 'Le nom du client de l’agence', forme: 'texte', exemple: 'Boutique Marie' },
      solde: { description: 'Le solde restant de sa ligne de crédit', forme: 'euros', exemple: '8420000' },
      lien_clients: { description: 'L’onglet Clients de l’agence', forme: 'lien', exemple: 'https://console.messagingme.app/clients' },
    },
    textes: {
      fr: {
        sujet: '{{client}} : ligne de crédit bientôt épuisée',
        corps: 'Bonjour,\n\nLe solde de la ligne de crédit de votre client {{client}} passe sous 10 € : il reste {{solde}}. Quand il '
          + 'sera à zéro, plus aucun message WhatsApp ne partira de son numéro, réponses à ses clients comprises, et ses '
          + 'campagnes se mettront en pause.\n\nRechargez-la dans « Clients », « Gérer ».',
        bouton: { libelle: 'Recharger pour ce client', lien: '{{lien_clients}}' },
      },
      en: {
        sujet: '{{client}}: credit line running low',
        corps: 'Hello,\n\nThe credit line balance of your client {{client}} has dropped below €10: {{solde}} left. When it '
          + 'reaches zero, no WhatsApp message will leave their number any more, replies to their customers included, and their '
          + 'campaigns will pause.\n\nTop it up in “Clients”, “Manage”.',
        bouton: { libelle: 'Top up for this client', lien: '{{lien_clients}}' },
      },
    },
  },
  {
    cle: 'credit_whatsapp_epuise_client',
    categorie: 'service',
    aide: LIGNES_AIDE.payerMeta,
    nom: 'Ligne de crédit d’un client d’agence épuisée',
    quand: 'Un message WhatsApp d’un client d’agence est refusé, sa ligne de crédit épuisée. À l’agence, une fois par jour et par client au plus.',
    variables: {
      client: { description: 'Le nom du client de l’agence', forme: 'texte', exemple: 'Boutique Marie' },
      lien_clients: { description: 'L’onglet Clients de l’agence', forme: 'lien', exemple: 'https://console.messagingme.app/clients' },
    },
    textes: {
      fr: {
        sujet: '{{client}} : ses messages WhatsApp ne partent plus',
        corps: 'Bonjour,\n\nLa ligne de crédit de votre client {{client}} est épuisée. Plus aucun message WhatsApp ne part de son '
          + 'numéro, réponses à ses clients comprises, et ses campagnes sont en pause.\n\nRechargez-la dans « Clients », '
          + '« Gérer » : ses campagnes reprennent d’elles-mêmes.\n\nCette alerte part une fois par jour au plus.',
        bouton: { libelle: 'Recharger pour ce client', lien: '{{lien_clients}}' },
      },
      en: {
        sujet: '{{client}}: their WhatsApp messages no longer go out',
        corps: 'Hello,\n\nThe credit line of your client {{client}} is used up. No WhatsApp message leaves their number any '
          + 'more, replies to their customers included, and their campaigns are paused.\n\nTop it up in “Clients”, “Manage”: '
          + 'their campaigns resume on their own.\n\nThis alert is sent at most once a day.',
        bouton: { libelle: 'Top up for this client', lien: '{{lien_clients}}' },
      },
    },
  },
  // Le Solo (spec du 2026-12-16, lot 2) : le texte de son jumeau, au nom de sa formule.
  {
    cle: 'paiement_refuse_solo',
    categorie: 'service',
    nom: 'Paiement refusé : formule Solo',
    quand: 'Le paiement du renouvellement de la formule Solo échoue, dans un espace effectivement en Solo (le Solo n’a jamais l’option Ligne de crédit). Une fois par facture.',
    variables: {
      lien_offre: { description: 'La page Offre de la console', forme: 'lien', exemple: 'https://console.messagingme.app/offre' },
    },
    textes: {
      fr: {
        sujet: 'Le paiement de votre formule Solo a échoué',
        corps: 'Bonjour,\n\nLe paiement du renouvellement de la formule Solo de l’espace {{espace}} a échoué. Notre prestataire '
          + 'de paiement va réessayer dans les prochains jours.\n\nSans paiement, l’espace repassera en offre Free, avec '
          + 'ses limites. Mettez à jour votre carte depuis la page « Offre » de la console, ou demandez-le à votre IA.',
        bouton: { libelle: 'Mettre à jour ma carte', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'The payment for your Solo plan failed',
        corps: 'Hello,\n\nThe renewal payment for the Solo plan of the {{espace}} workspace failed. Our payment provider '
          + 'will try again over the next few days.\n\nWithout payment, the workspace will go back to the Free plan, with '
          + 'its limits. Update your card from the “Plan” page of the console, or ask your AI.',
        bouton: { libelle: 'Update my card', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    // La variante du Pro quand l'espace a une option Crédit WhatsApp vivante (V11 du plan
    // `2026-11-10-credit-whatsapp-vente-libre-service.md`, texte validé par Julien le 2026-11-11) : la formule repassée en
    // Free résilie l'option d'office, sans `option_wa_arretee`, donc cet e-mail est le seul avertissement. Le reste suit
    // `paiement_refuse_pro` mot pour mot (tenu par `tests/emails-produit-alertes.test.ts`).
    cle: 'paiement_refuse_pro_option',
    categorie: 'service',
    nom: 'Paiement refusé : offre Pro avec l’option Ligne de crédit',
    quand: 'Le paiement du renouvellement de l’offre Pro échoue, dans un espace effectivement en Pro (ni Entreprise ni Business) qui a une option Ligne de crédit en cours ou en retard : elle s’arrêtera avec l’offre. À la place de « Paiement refusé : offre Pro », et se coupe à part de lui. Une fois par facture.',
    variables: {
      lien_offre: { description: 'La page Offre de la console', forme: 'lien', exemple: 'https://console.messagingme.app/offre' },
    },
    textes: {
      fr: {
        sujet: 'Le paiement de votre offre Pro a échoué',
        corps: 'Bonjour,\n\nLe paiement du renouvellement de l’offre Pro de l’espace {{espace}} a échoué. Notre prestataire '
          + 'de paiement va réessayer dans les prochains jours.\n\nSans paiement, l’espace repassera en offre Free, avec '
          + 'ses limites, et son option Ligne de crédit s’arrêtera avec elle : les messages WhatsApp des numéros de '
          + 'l’option s’arrêteront, réponses à vos clients comprises. Le solde de la ligne de crédit est conservé. Mettez à jour '
          + 'votre carte depuis la page « Offre » de la console, ou demandez-le à votre IA.',
        bouton: { libelle: 'Mettre à jour ma carte', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'The payment for your Pro plan failed',
        corps: 'Hello,\n\nThe renewal payment for the Pro plan of the {{espace}} workspace failed. Our payment provider '
          + 'will try again over the next few days.\n\nWithout payment, the workspace will go back to the Free plan, with '
          + 'its limits, and its Credit line option will stop with it: the WhatsApp messages of the option’s numbers '
          + 'will stop, replies to your customers included. The credit line balance is kept. Update your card from the '
          + '“Plan” page of the console, or ask your AI.',
        bouton: { libelle: 'Update my card', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    cle: 'paiement_refuse_option_wa',
    categorie: 'service',
    nom: 'Paiement refusé : option Ligne de crédit',
    quand: 'Le paiement du renouvellement de l’option Ligne de crédit échoue. Une fois par facture.',
    variables: {
      lien_credit_whatsapp: { description: 'L’onglet Ligne de crédit de la page Offre', forme: 'lien', exemple: 'https://console.messagingme.app/offre?tab=whatsapp' },
    },
    textes: {
      fr: {
        sujet: 'Le paiement de votre option Ligne de crédit a échoué',
        corps: 'Bonjour,\n\nLe paiement du renouvellement de l’option Ligne de crédit de l’espace {{espace}} a échoué. Notre '
          + 'prestataire de paiement va réessayer dans les prochains jours.\n\nSans paiement, les messages WhatsApp des numéros '
          + 'de l’option s’arrêteront, réponses à vos clients comprises. Mettez à jour votre carte depuis l’onglet Ligne '
          + 'de crédit de la page « Offre » de la console.',
        bouton: { libelle: 'Mettre à jour ma carte', lien: '{{lien_credit_whatsapp}}' },
      },
      en: {
        sujet: 'The payment for your Credit line option failed',
        corps: 'Hello,\n\nThe renewal payment for the Credit line option of the {{espace}} workspace failed. Our payment '
          + 'provider will try again over the next few days.\n\nWithout payment, the WhatsApp messages of the option’s numbers '
          + 'will stop, replies to your customers included. Update your card from the Credit line tab of the “Plan” page '
          + 'of the console.',
        bouton: { libelle: 'Update my card', lien: '{{lien_credit_whatsapp}}' },
      },
    },
  },
  {
    // Décision de Julien du 2026-11-04 : un e-mail « sans promesse ». Il dit l'option résiliée et invite à nous contacter ;
    // le remboursement se décide au cas par cas, il n'est jamais annoncé.
    cle: 'option_wa_sans_droit',
    categorie: 'service',
    aide: LIGNES_AIDE.payerMeta,
    nom: 'Option Ligne de crédit payée sans droit',
    quand: 'L’option Ligne de crédit est payée alors que la formule de l’espace n’y donne plus droit (un essai de la formule Pro fini avant le paiement) : elle est résiliée aussitôt. Une fois par abonnement.',
    variables: { lien_offre: LIEN_OFFRE },
    textes: {
      fr: {
        sujet: 'Votre option Ligne de crédit est résiliée',
        corps: 'Bonjour,\n\nL’option Ligne de crédit de l’espace {{espace}} a été payée alors que la formule de l’espace n’y '
          + 'donnait plus droit, par exemple après la fin d’un essai de la formule Pro. Nous l’avons résiliée : ses numéros '
          + 'n’envoient pas par la ligne de crédit.\n\nPour toute question sur ce paiement, contactez-nous depuis le Support '
          + 'de la console.',
        bouton: { libelle: 'Voir mon offre', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'Your Credit line option has been cancelled',
        corps: 'Hello,\n\nThe Credit line option of the {{espace}} workspace was paid while the workspace’s plan no '
          + 'longer included it, for example after a Pro plan trial ended. We have cancelled it: its numbers do not send '
          + 'through the credit line.\n\nFor any question about this payment, contact us from the console Support.',
        bouton: { libelle: 'See my plan', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    // La conversion (révision du 2026-11-04, lot C, moment 2 ; textes validés par Julien le 2026-11-06) : la formule de
    // l'espace devient payée, l'option en vente. Le prix est celui de l'option (`PRIX_OPTION_WA_HT_CENTIMES`, tenu égal par
    // `tests/credit-whatsapp-conversion.test.ts`). Une proposition payante : commerciale, avec son lien de désinscription
    // (décision de Julien du 2026-11-09, jaune 11 de la relecture du lot C).
    cle: 'ligne_credit_disponible',
    categorie: 'commercial',
    aide: LIGNES_AIDE.payerMeta,
    nom: 'Ligne de crédit disponible',
    quand: 'La formule de l’espace devient payée (l’essai de la formule Pro fini et payé ou écourté, un Business confirmé) et l’option Ligne de crédit est en vente. Une fois par administrateur, à ce moment-là (dans les 25 jours qui suivent la fin de l’essai de la formule Pro).',
    variables: { lien_numero: LIEN_NUMERO, prix_ligne: PRIX_LIGNE },
    textes: {
      fr: {
        sujet: 'Vos messages WhatsApp, payés chez Messaging Me',
        corps: 'Bonjour,\n\nLa formule de l’espace {{espace}} est active : vous pouvez maintenant payer vos messages WhatsApp '
          + 'chez Messaging Me, sans carte chez Meta, {{prix_ligne}} HT par numéro et par mois.\n\nUn numéro connecté sans '
          + 'l’application WhatsApp Business garde ses conversations, ses modèles sont recopiés, et leur qualité repart de '
          + 'zéro ; un numéro qui garde l’application reste sur votre carte chez Meta.',
        bouton: { libelle: 'Prendre l’option', lien: '{{lien_numero}}' },
      },
      en: {
        sujet: 'Your WhatsApp messages, paid at Messaging Me',
        corps: 'Hello,\n\nThe plan of the {{espace}} workspace is active: you can now pay for your WhatsApp messages at '
          + 'Messaging Me, with no card at Meta, {{prix_ligne}} excl. VAT per number per month.\n\nA number connected without the '
          + 'WhatsApp Business app keeps its conversations, its templates are copied over, and their quality starts again '
          + 'from zero; a number that keeps the app stays on your card at Meta.',
        bouton: { libelle: 'Take the option', lien: '{{lien_numero}}' },
      },
    },
  },
  {
    // L'ANNONCE DU SOLO (lot 3 de l'offre Solo, 2026-12-16) : une seule fois, aux administrateurs des espaces en Free, le jour
    // où le Solo est en vente. Texte et destinataires relus par Julien avant l'envoi (spec, « L'annonce aux espaces Free ») ;
    // émis par un script ponctuel (`docs/prive/offre-solo/annonce-solo.mts`), jamais par le produit. Une proposition
    // payante : commerciale, avec son lien de désinscription.
    cle: 'annonce_solo',
    categorie: 'commercial',
    aide: LIGNES_AIDE.offre,
    nom: 'Annonce du Solo',
    quand: 'Une seule fois, le jour de la mise en vente du Solo, aux administrateurs des espaces en Free, par un script lancé après l’accord de Julien sur le texte et la liste.',
    variables: { lien_offre: LIEN_OFFRE, prix_solo_mois: PRIX_SOLO_MOIS, prix_solo_an: PRIX_SOLO_AN },
    textes: {
      fr: {
        sujet: 'Nouveau : la console Messaging Me pour {{prix_solo_mois}} HT par mois',
        corps: 'Bonjour,\n\nL’espace {{espace}} est en formule Free. Nous ouvrons aujourd’hui la formule Solo : la console '
          + 'de Messaging Me pour une personne seule, à {{prix_solo_mois}} HT par mois ou {{prix_solo_an}} HT par an.\n\nVous y répondez à vos '
          + 'clients dans l’Inbox, vous construisez vos scénarios, vous suivez vos statistiques, et l’assistant construit '
          + 'votre agent IA avec vous, pour 250 contacts au lieu de 100. Votre widget ne porte plus la mention Messaging '
          + 'Me.\n\nLa formule Solo se prend sur la page Offre, en un clic, sans essai. Pour une équipe, la formule Pro '
          + 'reste ouverte au même endroit.',
        bouton: { libelle: 'Voir la formule Solo', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'New: the Messaging Me console for {{prix_solo_mois}} excl. VAT a month',
        corps: 'Hello,\n\nThe {{espace}} workspace is on Free. Today we are opening Solo: the Messaging Me console for one '
          + 'person, at {{prix_solo_mois}} excl. VAT a month or {{prix_solo_an}} excl. VAT a year.\n\nYou reply to your customers in the Inbox, '
          + 'build your scenarios, follow your statistics, and the assistant builds your AI agent with you, for 250 '
          + 'contacts instead of 100. Your widget no longer carries the Messaging Me mention.\n\nSolo is taken on the Plan '
          + 'page, in one click, with no trial. For a team, Pro stays open in the same place.',
        bouton: { libelle: 'See Solo', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    // L'ANNONCE DE PLUSIEURS NUMÉROS SOUS UNE FORMULE (demande de Julien du 2026-12-30, texte et liste validés par lui) : une seule
    // fois, aux administrateurs des espaces en Free qui ont un numéro, par un script ponctuel, jamais par le produit. 🔴 Elle ne
    // parle ni des appels d'API ni des suppressions de contacts. Ses chiffres sont ceux de la grille (`tests/emails-produit.test.ts`).
    cle: 'annonce_plusieurs_numeros',
    categorie: 'commercial',
    aide: LIGNES_AIDE.offre,
    nom: 'Annonce de plusieurs numéros par formule',
    quand: 'Une seule fois, aux administrateurs des espaces en Free qui ont un numéro WhatsApp, par un script lancé après l’accord de Julien sur le texte et la liste.',
    variables: { prix_solo: PRIX_SOLO_MOIS, prix_pro: PRIX_PRO_MOIS, lien_offre: LIEN_OFFRE },
    textes: {
      fr: {
        sujet: 'Nouveau : deux numéros WhatsApp avec la formule Solo, quatre avec la Pro',
        corps: 'Bonjour,\n\n'
          + 'Vous avez un deuxième numéro WhatsApp, pour une autre ville ou une autre activité ? Il peut maintenant rejoindre le premier, sous '
          + 'une seule formule et sans supplément.\n\n'
          + 'La formule Solo couvre 2 numéros et 250 contacts en tout, pour {{prix_solo}} HT par mois. La formule Pro couvre 4 numéros et 1 000 '
          + 'contacts en tout, pour {{prix_pro}} HT par mois. Chaque numéro garde ses conversations.\n\n'
          + 'Choisissez votre formule, puis écrivez-nous depuis le Support : nous relions votre deuxième numéro pour vous.',
        bouton: { libelle: 'Voir les formules', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'New: two WhatsApp numbers with Solo, four with Pro',
        corps: 'Hello,\n\n'
          + 'Do you have a second WhatsApp number, for another city or another business? It can now join the first one, under a single plan and '
          + 'at no extra cost.\n\n'
          + 'The Solo plan covers 2 numbers and 250 contacts in total, for {{prix_solo}} excl. VAT a month. The Pro plan covers 4 numbers and '
          + '1,000 contacts in total, for {{prix_pro}} excl. VAT a month. Each number keeps its own conversations.\n\n'
          + 'Choose your plan, then write to us from the Support page: we connect your second number for you.',
        bouton: { libelle: 'See plans', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    // Le même moment HORS VENTE (décision de Julien du 2026-11-06, « dès maintenant, sur demande ») : l'option ne se prend pas
    // en ligne, elle se demande au Support. Le même prix et la même catégorie que l'e-mail de vente.
    cle: 'ligne_credit_sur_demande',
    categorie: 'commercial',
    aide: LIGNES_AIDE.payerMeta,
    nom: 'Ligne de crédit sur demande',
    quand: 'La formule de l’espace devient payée (l’essai de la formule Pro fini et payé ou écourté, un Business confirmé) alors que l’option Ligne de crédit n’est pas en vente en ligne. Une fois par administrateur, à ce moment-là (dans les 25 jours qui suivent la fin de l’essai de la formule Pro).',
    variables: { lien_support: LIEN_SUPPORT, prix_ligne: PRIX_LIGNE },
    textes: {
      fr: {
        sujet: 'Vos messages WhatsApp, payés chez Messaging Me',
        corps: 'Bonjour,\n\nLa formule de l’espace {{espace}} est active : vous pouvez payer vos messages WhatsApp chez '
          + 'Messaging Me, sans carte chez Meta, {{prix_ligne}} HT par numéro et par mois. La ligne de crédit se prend sur demande : '
          + 'écrivez-nous depuis le Support de la console.\n\nUn numéro connecté sans l’application WhatsApp Business garde '
          + 'ses conversations, ses modèles sont recopiés, et leur qualité repart de zéro ; un numéro qui garde '
          + 'l’application reste sur votre carte chez Meta.',
        bouton: { libelle: 'Écrire au Support', lien: '{{lien_support}}' },
      },
      en: {
        sujet: 'Your WhatsApp messages, paid at Messaging Me',
        corps: 'Hello,\n\nThe plan of the {{espace}} workspace is active: you can pay for your WhatsApp messages at '
          + 'Messaging Me, with no card at Meta, {{prix_ligne}} excl. VAT per number per month. The credit line is available on '
          + 'request: write to us from the console Support.\n\nA number connected without the WhatsApp Business app keeps '
          + 'its conversations, its templates are copied over, and their quality starts again from zero; a number that '
          + 'keeps the app stays on your card at Meta.',
        bouton: { libelle: 'Write to Support', lien: '{{lien_support}}' },
      },
    },
  },
  {
    // L'arrêt de l'option (lot C, moment 3 ; texte validé par Julien le 2026-11-06) : la fin d'une option que Stripe
    // annonce (une résiliation, un impayé abandonné), toutes les lignes de l'espace arrêtées, alors que la formule permet
    // de la reprendre (relecture du lot C, jaunes 2, 4 et 5). Une option payée sans droit a son propre e-mail
    // (`option_wa_sans_droit`), une fin de droit n'en a pas.
    cle: 'option_wa_arretee',
    categorie: 'service',
    aide: LIGNES_AIDE.payerMeta,
    nom: 'Option Ligne de crédit arrêtée',
    quand: 'L’option Ligne de crédit se termine (résiliée, ou un impayé que Stripe abandonne) et toutes les lignes de l’espace sont arrêtées, la formule permettant de la reprendre (ni en retard de paiement, ni une formule Pro dont la fin programmée est passée) et l’option en vente. Un espace qui garde une ligne posée à la main ne la reçoit pas. Une fois par abonnement, dans les trois jours qui suivent la fin.',
    variables: { lien_numero: LIEN_NUMERO },
    textes: {
      fr: {
        sujet: 'Vos envois par la ligne de crédit sont arrêtés',
        corps: 'Bonjour,\n\nL’option Ligne de crédit de l’espace {{espace}} est terminée : vos envois par la ligne de crédit '
          + 'sont arrêtés, votre solde est conservé.\n\nPour envoyer de nouveau : reprenez l’option, ou connectez '
          + 'votre numéro avec votre carte chez Meta.',
        bouton: { libelle: 'Connecter WhatsApp', lien: '{{lien_numero}}' },
      },
      en: {
        sujet: 'Your sends through the credit line are stopped',
        corps: 'Hello,\n\nThe Credit line option of the {{espace}} workspace has ended: your sends through the credit '
          + 'line are stopped, your balance is kept.\n\nTo send again: take the option again, or connect your '
          + 'number with your card at Meta.',
        bouton: { libelle: 'Connect WhatsApp', lien: '{{lien_numero}}' },
      },
    },
  },
  {
    cle: 'limite_modeles_80',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Offre Free : 80 % des modèles du mois',
    quand: 'Un espace Free a envoyé 80 % des modèles de son mois. Une fois par mois.',
    variables: { limite: LIMITE, lien_offre: LIEN_OFFRE },
    textes: {
      fr: {
        sujet: 'Vous avez envoyé 80 % des modèles de votre mois',
        corps: 'Bonjour,\n\nL’espace {{espace}} a envoyé 80 % des {{limite}} modèles WhatsApp que l’offre Free permet ce '
          + 'mois-ci. Au-delà, les envois de modèles seront refusés jusqu’au mois prochain ; les réponses dans les 24 heures '
          + 'qui suivent un message du client restent possibles.\n\nL’offre Pro n’a pas cette limite.',
        bouton: { libelle: 'Voir les offres', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'You have sent 80% of this month’s templates',
        corps: 'Hello,\n\nThe {{espace}} workspace has sent 80% of the {{limite}} WhatsApp templates the Free plan allows this '
          + 'month. Beyond that, template sends will be refused until next month; replies within 24 hours of a customer '
          + 'message remain possible.\n\nThe Pro plan has no such limit.',
        bouton: { libelle: 'See plans', lien: '{{lien_offre}}' },
      },
    },
  },
  // Le Solo (spec du 2026-12-16, lot 2) : le texte de son jumeau, au nom de sa formule.
  {
    cle: 'limite_modeles_solo_80',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Formule Solo : 80 % des modèles du mois',
    quand: 'Un espace Solo a envoyé 80 % des modèles de son mois. Une fois par mois.',
    variables: { limite: LIMITE, lien_offre: LIEN_OFFRE },
    textes: {
      fr: {
        sujet: 'Vous avez envoyé 80 % des modèles de votre mois',
        corps: 'Bonjour,\n\nL’espace {{espace}} a envoyé 80 % des {{limite}} modèles WhatsApp que la formule Solo permet ce '
          + 'mois-ci. Au-delà, les envois de modèles seront refusés jusqu’au mois prochain ; les réponses dans les 24 heures '
          + 'qui suivent un message du client restent possibles.\n\nL’offre Pro n’a pas cette limite.',
        bouton: { libelle: 'Voir les offres', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'You have sent 80% of this month’s templates',
        corps: 'Hello,\n\nThe {{espace}} workspace has sent 80% of the {{limite}} WhatsApp templates the Solo plan allows this '
          + 'month. Beyond that, template sends will be refused until next month; replies within 24 hours of a customer '
          + 'message remain possible.\n\nThe Pro plan has no such limit.',
        bouton: { libelle: 'See plans', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    cle: 'limite_modeles_100',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Offre Free : modèles du mois épuisés',
    quand: 'Un espace Free a envoyé tous les modèles de son mois. Une fois par mois.',
    variables: { limite: LIMITE, lien_offre: LIEN_OFFRE },
    textes: {
      fr: {
        sujet: 'Limite atteinte : vos modèles WhatsApp ne partent plus ce mois-ci',
        corps: 'Bonjour,\n\nL’espace {{espace}} a envoyé les {{limite}} modèles WhatsApp que l’offre Free permet ce mois-ci : '
          + 'les envois de modèles (campagnes, relances, scénarios) sont refusés jusqu’au mois prochain. Les réponses dans '
          + 'les 24 heures qui suivent un message du client restent possibles.\n\nPassez en Pro pour envoyer sans cette '
          + 'limite, tout de suite.',
        bouton: { libelle: 'Passer en Pro', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'Limit reached: your WhatsApp templates no longer go out this month',
        corps: 'Hello,\n\nThe {{espace}} workspace has sent the {{limite}} WhatsApp templates the Free plan allows this month: '
          + 'template sends (campaigns, follow-ups, scenarios) are refused until next month. Replies within 24 hours of a '
          + 'customer message remain possible.\n\nUpgrade to Pro to send without this limit, right away.',
        bouton: { libelle: 'Upgrade to Pro', lien: '{{lien_offre}}' },
      },
    },
  },
  // Le Solo (spec du 2026-12-16, lot 2) : le texte de son jumeau, au nom de sa formule.
  {
    cle: 'limite_modeles_solo_100',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Formule Solo : modèles du mois épuisés',
    quand: 'Un espace Solo a envoyé tous les modèles de son mois. Une fois par mois.',
    variables: { limite: LIMITE, lien_offre: LIEN_OFFRE },
    textes: {
      fr: {
        sujet: 'Limite atteinte : vos modèles WhatsApp ne partent plus ce mois-ci',
        corps: 'Bonjour,\n\nL’espace {{espace}} a envoyé les {{limite}} modèles WhatsApp que la formule Solo permet ce mois-ci : '
          + 'les envois de modèles (campagnes, relances, scénarios) sont refusés jusqu’au mois prochain. Les réponses dans '
          + 'les 24 heures qui suivent un message du client restent possibles.\n\nPassez en Pro pour envoyer sans cette '
          + 'limite, tout de suite.',
        bouton: { libelle: 'Passer en Pro', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'Limit reached: your WhatsApp templates no longer go out this month',
        corps: 'Hello,\n\nThe {{espace}} workspace has sent the {{limite}} WhatsApp templates the Solo plan allows this month: '
          + 'template sends (campaigns, follow-ups, scenarios) are refused until next month. Replies within 24 hours of a '
          + 'customer message remain possible.\n\nUpgrade to Pro to send without this limit, right away.',
        bouton: { libelle: 'Upgrade to Pro', lien: '{{lien_offre}}' },
      },
    },
  },
  // LES PLAFONDS D'APPELS, PAR JOUR ET PAR HEURE (plan `docs/superpowers/plans/2026-12-27-plafond-appels-jour.md`, textes validés
  // par Julien le 2026-12-27). 🔴 Ces sept textes ne nomment qu'une sortie, la formule payante et la page Offre : aucun ne dit
  // comment rester sous un plafond sans payer. L'annonce est la même pour tous : elle ne cite pas les appels de l'espace.
  {
    cle: 'annonce_plafond_appels',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Annonce des plafonds d’appels par heure et par jour',
    quand: 'Une seule fois, la veille de l’application des plafonds d’appels par heure et par jour, aux administrateurs des espaces Free qui les dépassent déjà, par un script lancé après l’accord de Julien sur le texte et la liste.',
    variables: {
      date: { description: 'Le jour où les plafonds s’appliquent', forme: 'date', exemple: '2026-12-29T10:00:00.000Z' },
      limite_heure: LIMITE_APPELS_HEURE, limite_jour: LIMITE_APPELS,
      limite_heure_solo: LIMITE_APPELS_HEURE_SOLO, limite_jour_solo: LIMITE_APPELS_SOLO,
      prix_solo: PRIX_SOLO_MOIS, limite_heure_pro: LIMITE_APPELS_HEURE_PRO, prix_pro: PRIX_PRO_MOIS, lien_offre: LIEN_OFFRE,
    },
    textes: {
      fr: {
        sujet: 'À partir du {{date}}, {{limite_heure}} appels par heure et {{limite_jour}} par jour en offre Free',
        corps: 'Bonjour,\n\n'
          + 'À partir du {{date}}, l’offre Free permet {{limite_heure}} appels à notre API par heure et {{limite_jour}} par jour. Au-delà, les appels '
          + 'seront refusés jusqu’à l’heure suivante, ou jusqu’à minuit, heure de Paris.\n\n'
          + 'Pour continuer sans interruption, la formule Solo permet {{limite_heure_solo}} appels par heure et {{limite_jour_solo}} par jour, '
          + 'pour {{prix_solo}} HT par mois. L’offre Pro en permet {{limite_heure_pro}} par heure, sans plafond par jour, pour {{prix_pro}} HT par mois.',
        bouton: { libelle: 'Passer en Solo', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'From {{date}}, {{limite_heure}} API calls an hour and {{limite_jour}} a day on the Free plan',
        corps: 'Hello,\n\n'
          + 'From {{date}}, the Free plan allows {{limite_heure}} calls to our API an hour and {{limite_jour}} a day. Beyond that, calls will be '
          + 'refused until the next hour, or until midnight, Paris time.\n\n'
          + 'To carry on without interruption, the Solo plan allows {{limite_heure_solo}} calls an hour and {{limite_jour_solo}} a day, for '
          + '{{prix_solo}} excl. VAT a month. The Pro plan allows {{limite_heure_pro}} an hour, with no daily limit, for {{prix_pro}} excl. VAT a month.',
        bouton: { libelle: 'Upgrade to Solo', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    cle: 'limite_appels_80',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Offre Free : 80 % des appels du jour',
    quand: 'Une fois par mois, la première fois que l’espace atteint 80 % de son plafond d’appels du jour (API, MCP et webhooks entrants).',
    variables: { limite: LIMITE_APPELS, limite_solo: LIMITE_APPELS_SOLO, prix_solo: PRIX_SOLO_MOIS, limite_heure_pro: LIMITE_APPELS_HEURE_PRO, prix_pro: PRIX_PRO_MOIS, lien_offre: LIEN_OFFRE },
    textes: {
      fr: {
        sujet: 'Vous avez utilisé 80 % de vos appels du jour',
        corps: 'Bonjour,\n\n'
          + 'L’espace {{espace}} a utilisé 80 % des {{limite}} appels à l’API que l’offre Free permet par jour. Au-delà, les appels seront refusés jusqu’à minuit, heure de Paris.\n\n'
          + 'La formule Solo en permet {{limite_solo}} par jour, pour {{prix_solo}} HT par mois. L’offre Pro en permet {{limite_heure_pro}} par heure, sans plafond par jour, pour {{prix_pro}} HT par mois.',
        bouton: { libelle: 'Passer en Solo', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'You have used 80% of today’s API calls',
        corps: 'Hello,\n\n'
          + 'The {{espace}} workspace has used 80% of the {{limite}} API calls the Free plan allows per day. Beyond that, calls will be refused until midnight, Paris time.\n\n'
          + 'The Solo plan allows {{limite_solo}} a day, for {{prix_solo}} excl. VAT a month. The Pro plan allows {{limite_heure_pro}} an hour, with no daily limit, for {{prix_pro}} excl. VAT a month.',
        bouton: { libelle: 'Upgrade to Solo', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    cle: 'limite_appels_100',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Offre Free : plafond d’appels du jour atteint',
    quand: 'Chaque jour où l’espace atteint son plafond d’appels du jour (API, MCP et webhooks entrants), dans les cinq minutes. Une fois par jour.',
    variables: { limite: LIMITE_APPELS, limite_solo: LIMITE_APPELS_SOLO, prix_solo: PRIX_SOLO_MOIS, limite_heure_pro: LIMITE_APPELS_HEURE_PRO, prix_pro: PRIX_PRO_MOIS, lien_offre: LIEN_OFFRE },
    textes: {
      fr: {
        sujet: 'Votre espace a atteint sa limite d’appels du jour',
        corps: 'Bonjour,\n\n'
          + 'L’espace {{espace}} a atteint les {{limite}} appels à l’API que l’offre Free permet par jour. Les appels sont refusés jusqu’à minuit, heure de Paris.\n\n'
          + 'La formule Solo en permet {{limite_solo}} par jour, pour {{prix_solo}} HT par mois. L’offre Pro en permet {{limite_heure_pro}} par heure, sans plafond par jour, pour {{prix_pro}} HT par mois.',
        bouton: { libelle: 'Passer en Solo', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'Your workspace has reached its daily API call limit',
        corps: 'Hello,\n\n'
          + 'The {{espace}} workspace has reached the {{limite}} API calls the Free plan allows per day. Calls are refused until midnight, Paris time.\n\n'
          + 'The Solo plan allows {{limite_solo}} a day, for {{prix_solo}} excl. VAT a month. The Pro plan allows {{limite_heure_pro}} an hour, with no daily limit, for {{prix_pro}} excl. VAT a month.',
        bouton: { libelle: 'Upgrade to Solo', lien: '{{lien_offre}}' },
      },
    },
  },
  // Le Solo : le texte de son jumeau, au nom de sa formule ; la suivante est le Pro, sans plafond par jour.
  {
    cle: 'limite_appels_solo_80',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Formule Solo : 80 % des appels du jour',
    quand: 'Une fois par mois, la première fois que l’espace atteint 80 % de son plafond d’appels du jour (API, MCP et webhooks entrants).',
    variables: { limite: LIMITE_APPELS, limite_heure_pro: LIMITE_APPELS_HEURE_PRO, prix_pro: PRIX_PRO_MOIS, lien_offre: LIEN_OFFRE },
    textes: {
      fr: {
        sujet: 'Vous avez utilisé 80 % de vos appels du jour',
        corps: 'Bonjour,\n\n'
          + 'L’espace {{espace}} a utilisé 80 % des {{limite}} appels à l’API que la formule Solo permet par jour. Au-delà, les appels seront refusés jusqu’à minuit, heure de Paris.\n\n'
          + 'L’offre Pro en permet {{limite_heure_pro}} par heure, sans plafond par jour, pour {{prix_pro}} HT par mois.',
        bouton: { libelle: 'Voir les offres', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'You have used 80% of today’s API calls',
        corps: 'Hello,\n\n'
          + 'The {{espace}} workspace has used 80% of the {{limite}} API calls the Solo plan allows per day. Beyond that, calls will be refused until midnight, Paris time.\n\n'
          + 'The Pro plan allows {{limite_heure_pro}} an hour, with no daily limit, for {{prix_pro}} excl. VAT a month.',
        bouton: { libelle: 'See plans', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    cle: 'limite_appels_solo_100',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Formule Solo : plafond d’appels du jour atteint',
    quand: 'Chaque jour où l’espace atteint son plafond d’appels du jour (API, MCP et webhooks entrants), dans les cinq minutes. Une fois par jour.',
    variables: { limite: LIMITE_APPELS, limite_heure_pro: LIMITE_APPELS_HEURE_PRO, prix_pro: PRIX_PRO_MOIS, lien_offre: LIEN_OFFRE },
    textes: {
      fr: {
        sujet: 'Votre espace a atteint sa limite d’appels du jour',
        corps: 'Bonjour,\n\n'
          + 'L’espace {{espace}} a atteint les {{limite}} appels à l’API que la formule Solo permet par jour. Les appels sont refusés jusqu’à minuit, heure de Paris.\n\n'
          + 'L’offre Pro en permet {{limite_heure_pro}} par heure, sans plafond par jour, pour {{prix_pro}} HT par mois.',
        bouton: { libelle: 'Voir les offres', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'Your workspace has reached its daily API call limit',
        corps: 'Hello,\n\n'
          + 'The {{espace}} workspace has reached the {{limite}} API calls the Solo plan allows per day. Calls are refused until midnight, Paris time.\n\n'
          + 'The Pro plan allows {{limite_heure_pro}} an hour, with no daily limit, for {{prix_pro}} excl. VAT a month.',
        bouton: { libelle: 'See plans', lien: '{{lien_offre}}' },
      },
    },
  },
  // LE PLAFOND DE L'HEURE ATTEINT (décision de Julien du 2026-12-27) : au plus UN e-mail par espace et par jour de Paris, même
  // quand dix heures se remplissent. Le balayage des appels le décide (`src/emails-produit/appels.ts`).
  {
    cle: 'limite_appels_heure',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Offre Free : plafond d’appels de l’heure atteint',
    quand: 'Un espace Free atteint son plafond d’appels par heure (API, MCP et webhooks entrants), dans les cinq minutes. Au plus une fois par jour, même si plusieurs heures se remplissent.',
    variables: {
      limite_heure: LIMITE_APPELS_HEURE, limite_heure_solo: LIMITE_APPELS_HEURE_SOLO, limite_jour_solo: LIMITE_APPELS_SOLO,
      prix_solo: PRIX_SOLO_MOIS, limite_heure_pro: LIMITE_APPELS_HEURE_PRO, prix_pro: PRIX_PRO_MOIS, lien_offre: LIEN_OFFRE,
    },
    textes: {
      fr: {
        sujet: 'Votre espace a atteint sa limite d’appels de l’heure',
        corps: 'Bonjour,\n\n'
          + 'L’espace {{espace}} a atteint les {{limite_heure}} appels à l’API que l’offre Free permet par heure. Les appels sont refusés jusqu’à l’heure suivante.\n\n'
          + 'La formule Solo en permet {{limite_heure_solo}} par heure et {{limite_jour_solo}} par jour, pour {{prix_solo}} HT par mois. L’offre Pro en permet {{limite_heure_pro}} par heure, sans plafond par jour, pour {{prix_pro}} HT par mois.',
        bouton: { libelle: 'Passer en Solo', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'Your workspace has reached its hourly API call limit',
        corps: 'Hello,\n\n'
          + 'The {{espace}} workspace has reached the {{limite_heure}} API calls the Free plan allows per hour. Calls are refused until the next hour.\n\n'
          + 'The Solo plan allows {{limite_heure_solo}} an hour and {{limite_jour_solo}} a day, for {{prix_solo}} excl. VAT a month. The Pro plan allows {{limite_heure_pro}} an hour, with no daily limit, for {{prix_pro}} excl. VAT a month.',
        bouton: { libelle: 'Upgrade to Solo', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    cle: 'limite_appels_solo_heure',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Formule Solo : plafond d’appels de l’heure atteint',
    quand: 'Un espace Solo atteint son plafond d’appels par heure (API, MCP et webhooks entrants), dans les cinq minutes. Au plus une fois par jour, même si plusieurs heures se remplissent.',
    variables: { limite_heure: LIMITE_APPELS_HEURE_DE_LA_FORMULE, limite_heure_pro: LIMITE_APPELS_HEURE_PRO, prix_pro: PRIX_PRO_MOIS, lien_offre: LIEN_OFFRE },
    textes: {
      fr: {
        sujet: 'Votre espace a atteint sa limite d’appels de l’heure',
        corps: 'Bonjour,\n\n'
          + 'L’espace {{espace}} a atteint les {{limite_heure}} appels à l’API que la formule Solo permet par heure. Les appels sont refusés jusqu’à l’heure suivante.\n\n'
          + 'L’offre Pro en permet {{limite_heure_pro}} par heure, sans plafond par jour, pour {{prix_pro}} HT par mois.',
        bouton: { libelle: 'Voir les offres', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'Your workspace has reached its hourly API call limit',
        corps: 'Hello,\n\n'
          + 'The {{espace}} workspace has reached the {{limite_heure}} API calls the Solo plan allows per hour. Calls are refused until the next hour.\n\n'
          + 'The Pro plan allows {{limite_heure_pro}} an hour, with no daily limit, for {{prix_pro}} excl. VAT a month.',
        bouton: { libelle: 'See plans', lien: '{{lien_offre}}' },
      },
    },
  },
  // LE PLAFOND DU MOIS (décision de Julien du 2026-12-30, plan `docs/superpowers/plans/2026-12-30-plafond-appels-mois.md`) : les
  // mêmes règles de texte que le jour et l'heure. Aucune annonce : écartée par Julien le même jour.
  {
    cle: 'limite_appels_mois_80',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Offre Free : 80 % des appels du mois',
    quand: 'Une fois par mois, dans les cinq minutes, quand l’espace atteint 80 % de son plafond d’appels du mois (API, MCP et webhooks entrants).',
    variables: { limite_mois: LIMITE_APPELS_MOIS, limite_mois_solo: LIMITE_APPELS_MOIS_SOLO, prix_solo: PRIX_SOLO_MOIS, limite_heure_pro: LIMITE_APPELS_HEURE_PRO, prix_pro: PRIX_PRO_MOIS, lien_offre: LIEN_OFFRE },
    textes: {
      fr: {
        sujet: 'Vous avez utilisé 80 % de vos appels du mois',
        corps: 'Bonjour,\n\n'
          + 'L’espace {{espace}} a utilisé 80 % des {{limite_mois}} appels à l’API que l’offre Free permet par mois. Au-delà, les appels seront refusés jusqu’au 1er du mois prochain.\n\n'
          + 'La formule Solo en permet {{limite_mois_solo}} par mois, pour {{prix_solo}} HT par mois. L’offre Pro en permet {{limite_heure_pro}} par heure, sans plafond par jour ni par mois, pour {{prix_pro}} HT par mois.',
        bouton: { libelle: 'Passer en Solo', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'You have used 80% of this month’s API calls',
        corps: 'Hello,\n\n'
          + 'The {{espace}} workspace has used 80% of the {{limite_mois}} API calls the Free plan allows per month. Beyond that, calls will be refused until the 1st of next month.\n\n'
          + 'The Solo plan allows {{limite_mois_solo}} a month, for {{prix_solo}} excl. VAT a month. The Pro plan allows {{limite_heure_pro}} an hour, with no daily or monthly limit, for {{prix_pro}} excl. VAT a month.',
        bouton: { libelle: 'Upgrade to Solo', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    cle: 'limite_appels_mois_100',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Offre Free : plafond d’appels du mois atteint',
    quand: 'Une fois par mois, dans les cinq minutes, quand l’espace atteint son plafond d’appels du mois (API, MCP et webhooks entrants).',
    variables: { limite_mois: LIMITE_APPELS_MOIS, limite_mois_solo: LIMITE_APPELS_MOIS_SOLO, prix_solo: PRIX_SOLO_MOIS, limite_heure_pro: LIMITE_APPELS_HEURE_PRO, prix_pro: PRIX_PRO_MOIS, lien_offre: LIEN_OFFRE },
    textes: {
      fr: {
        sujet: 'Votre espace a atteint sa limite d’appels du mois',
        corps: 'Bonjour,\n\n'
          + 'L’espace {{espace}} a atteint les {{limite_mois}} appels à l’API que l’offre Free permet par mois. Les appels sont refusés jusqu’au 1er du mois prochain.\n\n'
          + 'La formule Solo en permet {{limite_mois_solo}} par mois, pour {{prix_solo}} HT par mois. L’offre Pro en permet {{limite_heure_pro}} par heure, sans plafond par jour ni par mois, pour {{prix_pro}} HT par mois.',
        bouton: { libelle: 'Passer en Solo', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'Your workspace has reached its monthly API call limit',
        corps: 'Hello,\n\n'
          + 'The {{espace}} workspace has reached the {{limite_mois}} API calls the Free plan allows per month. Calls are refused until the 1st of next month.\n\n'
          + 'The Solo plan allows {{limite_mois_solo}} a month, for {{prix_solo}} excl. VAT a month. The Pro plan allows {{limite_heure_pro}} an hour, with no daily or monthly limit, for {{prix_pro}} excl. VAT a month.',
        bouton: { libelle: 'Upgrade to Solo', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    cle: 'limite_appels_mois_solo_80',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Formule Solo : 80 % des appels du mois',
    quand: 'Une fois par mois, dans les cinq minutes, quand l’espace atteint 80 % de son plafond d’appels du mois (API, MCP et webhooks entrants).',
    variables: { limite_mois: LIMITE_APPELS_MOIS, limite_heure_pro: LIMITE_APPELS_HEURE_PRO, prix_pro: PRIX_PRO_MOIS, lien_offre: LIEN_OFFRE },
    textes: {
      fr: {
        sujet: 'Vous avez utilisé 80 % de vos appels du mois',
        corps: 'Bonjour,\n\n'
          + 'L’espace {{espace}} a utilisé 80 % des {{limite_mois}} appels à l’API que la formule Solo permet par mois. Au-delà, les appels seront refusés jusqu’au 1er du mois prochain.\n\n'
          + 'L’offre Pro en permet {{limite_heure_pro}} par heure, sans plafond par jour ni par mois, pour {{prix_pro}} HT par mois.',
        bouton: { libelle: 'Voir les offres', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'You have used 80% of this month’s API calls',
        corps: 'Hello,\n\n'
          + 'The {{espace}} workspace has used 80% of the {{limite_mois}} API calls the Solo plan allows per month. Beyond that, calls will be refused until the 1st of next month.\n\n'
          + 'The Pro plan allows {{limite_heure_pro}} an hour, with no daily or monthly limit, for {{prix_pro}} excl. VAT a month.',
        bouton: { libelle: 'See plans', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    cle: 'limite_appels_mois_solo_100',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Formule Solo : plafond d’appels du mois atteint',
    quand: 'Une fois par mois, dans les cinq minutes, quand l’espace atteint son plafond d’appels du mois (API, MCP et webhooks entrants).',
    variables: { limite_mois: LIMITE_APPELS_MOIS, limite_heure_pro: LIMITE_APPELS_HEURE_PRO, prix_pro: PRIX_PRO_MOIS, lien_offre: LIEN_OFFRE },
    textes: {
      fr: {
        sujet: 'Votre espace a atteint sa limite d’appels du mois',
        corps: 'Bonjour,\n\n'
          + 'L’espace {{espace}} a atteint les {{limite_mois}} appels à l’API que la formule Solo permet par mois. Les appels sont refusés jusqu’au 1er du mois prochain.\n\n'
          + 'L’offre Pro en permet {{limite_heure_pro}} par heure, sans plafond par jour ni par mois, pour {{prix_pro}} HT par mois.',
        bouton: { libelle: 'Voir les offres', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'Your workspace has reached its monthly API call limit',
        corps: 'Hello,\n\n'
          + 'The {{espace}} workspace has reached the {{limite_mois}} API calls the Solo plan allows per month. Calls are refused until the 1st of next month.\n\n'
          + 'The Pro plan allows {{limite_heure_pro}} an hour, with no daily or monthly limit, for {{prix_pro}} excl. VAT a month.',
        bouton: { libelle: 'See plans', lien: '{{lien_offre}}' },
      },
    },
  },
  // L'effacement des conversations (2026-12-29). 🔴 Le Solo n'y est pas nommé : il garde les conversations aussi longtemps que la
  // Free. Le nombre ne compte que celles que le Pro garderait (`PgEmailsProduitStore.effacementsProches`) : « au moins », parce qu'un
  // historique importé peut en perdre de plus vieilles, que le Pro effacerait aussi.
  {
    cle: 'conversations_bientot_effacees',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Offre Free : des conversations s’effacent bientôt',
    quand: 'Au moins cinq conversations d’un espace Free s’effacent dans les sept jours, et le Pro les garderait. Au plus une fois tous les trente jours.',
    variables: {
      conversations: CONVERSATIONS_A_EFFACER, horizon: HORIZON_EFFACEMENT, conservation: CONSERVATION_FREE, conservation_pro: CONSERVATION_PRO,
      prix_pro: PRIX_PRO_MOIS, lien_offre: LIEN_OFFRE,
    },
    textes: {
      fr: {
        sujet: '{{conversations}} conversations s’effacent de Messaging Me dans les {{horizon}} jours',
        corps: 'Bonjour,\n\n'
          + 'Au moins {{conversations}} conversations de l’espace {{espace}} s’effacent de Messaging Me dans les {{horizon}} prochains jours : l’offre Free '
          + 'garde une conversation {{conservation}} jours après son dernier message.\n\n'
          + 'Passez en Pro dès maintenant et vous les gardez : l’historique y reste {{conservation_pro}} jours, dans l’Inbox comme pour votre IA et vos outils, '
          + 'pour {{prix_pro}} HT par mois.\n\n'
          + 'Vos contacts restent, et si vous utilisez aussi WhatsApp sur votre téléphone, rien n’y est effacé.',
        bouton: { libelle: 'Garder mes conversations', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: '{{conversations}} conversations will be deleted from Messaging Me within {{horizon}} days',
        corps: 'Hello,\n\n'
          + 'At least {{conversations}} conversations in the {{espace}} workspace will be deleted from Messaging Me within the next {{horizon}} days: the Free '
          + 'plan keeps a conversation for {{conservation}} days after its last message.\n\n'
          + 'Upgrade to Pro now and you keep them: the history stays for {{conservation_pro}} days, in the Inbox and for your AI and your tools, '
          + 'for {{prix_pro}} excl. VAT a month.\n\n'
          + 'Your contacts stay, and if you also use WhatsApp on your phone, nothing is deleted there.',
        bouton: { libelle: 'Keep my conversations', lien: '{{lien_offre}}' },
      },
    },
  },
  // La Free compte tous ses contacts, ceux qui écrivent les premiers compris (décision de Julien du 2026-10-25) ; le Pro
  // et le Business, plus bas, de même depuis le 2026-11-13, et toutes les offres depuis le 2026-11-25.
  {
    cle: 'limite_contacts_80',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Offre Free : 80 % des contacts',
    quand: 'Un espace Free atteint 80 % de sa limite de contacts, ceux qui lui ont écrit les premiers compris. Une fois à chaque franchissement.',
    variables: { contacts: CONTACTS, limite: LIMITE, limite_pro: LIMITE_PRO, lien_offre: LIEN_OFFRE },
    textes: {
      fr: {
        sujet: 'Vous approchez de votre limite de contacts',
        corps: 'Bonjour,\n\nL’espace {{espace}} compte {{contacts}} des {{limite}} contacts que l’offre Free permet, ceux qui vous ont '
          + 'écrit les premiers compris. Au-delà, il ne sera plus possible d’en créer ni d’en importer, et un nouveau client '
          + 'qui vous écrit n’entrera pas dans Messaging Me.\n\nL’offre Pro en permet {{limite_pro}}.',
        bouton: { libelle: 'Voir les offres', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'You are close to your contact limit',
        corps: 'Hello,\n\nThe {{espace}} workspace has {{contacts}} of the {{limite}} contacts the Free plan allows, including those '
          + 'who wrote to you first. Beyond that, creating or importing contacts will no longer be possible, and a new '
          + 'customer who writes to you will not get into Messaging Me.\n\nThe Pro plan allows {{limite_pro}}.',
        bouton: { libelle: 'See plans', lien: '{{lien_offre}}' },
      },
    },
  },
  // Le Solo (spec du 2026-12-16, lot 2) : le texte de son jumeau, au nom de sa formule.
  {
    cle: 'limite_contacts_solo_80',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Formule Solo : 80 % des contacts',
    quand: 'Un espace Solo atteint 80 % de sa limite de contacts, ceux qui lui ont écrit les premiers compris. Une fois à chaque franchissement.',
    variables: { contacts: CONTACTS, limite: LIMITE, limite_pro: LIMITE_PRO, lien_offre: LIEN_OFFRE },
    textes: {
      fr: {
        sujet: 'Vous approchez de votre limite de contacts',
        corps: 'Bonjour,\n\nL’espace {{espace}} compte {{contacts}} des {{limite}} contacts que la formule Solo permet, ceux qui vous ont '
          + 'écrit les premiers compris. Au-delà, il ne sera plus possible d’en créer ni d’en importer, et un nouveau client '
          + 'qui vous écrit n’entrera pas dans Messaging Me.\n\nL’offre Pro en permet {{limite_pro}}.',
        bouton: { libelle: 'Voir les offres', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'You are close to your contact limit',
        corps: 'Hello,\n\nThe {{espace}} workspace has {{contacts}} of the {{limite}} contacts the Solo plan allows, including those '
          + 'who wrote to you first. Beyond that, creating or importing contacts will no longer be possible, and a new '
          + 'customer who writes to you will not get into Messaging Me.\n\nThe Pro plan allows {{limite_pro}}.',
        bouton: { libelle: 'See plans', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    cle: 'limite_contacts_100',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Offre Free : limite de contacts atteinte',
    quand: 'Un espace Free atteint sa limite de contacts, ceux qui lui ont écrit les premiers compris. Une fois à chaque franchissement.',
    variables: { limite: LIMITE, limite_pro: LIMITE_PRO, lien_offre: LIEN_OFFRE },
    textes: {
      fr: {
        sujet: 'Limite atteinte : votre espace Free est plein',
        corps: 'Bonjour,\n\nL’espace {{espace}} a atteint les {{limite}} contacts que l’offre Free permet, ceux qui vous ont '
          + 'écrit les premiers compris : créer ou importer un contact est refusé, et un nouveau client qui vous écrit '
          + 'n’entre plus dans Messaging Me (son message n’y est pas enregistré, et vos agents IA ne lui répondent pas).'
          + '\n\nPassez en Pro pour en gérer jusqu’à {{limite_pro}}, tout de suite, ou supprimez des contacts dont vous '
          + 'n’avez plus besoin, en le demandant à votre IA.',
        bouton: { libelle: 'Passer en Pro', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'Limit reached: your Free workspace is full',
        corps: 'Hello,\n\nThe {{espace}} workspace has reached the {{limite}} contacts the Free plan allows, including those '
          + 'who wrote to you first: creating or importing a contact is refused, and a new customer who writes to you no '
          + 'longer gets into Messaging Me (their message is not recorded there, and your AI agents do not reply to them).'
          + '\n\nUpgrade to Pro to manage up to {{limite_pro}}, right away, or delete contacts you no longer need by asking '
          + 'your AI.',
        bouton: { libelle: 'Upgrade to Pro', lien: '{{lien_offre}}' },
      },
    },
  },
  // Le Solo (spec du 2026-12-16, lot 2) : le texte de son jumeau, au nom de sa formule.
  {
    cle: 'limite_contacts_solo_100',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Formule Solo : limite de contacts atteinte',
    quand: 'Un espace Solo atteint sa limite de contacts, ceux qui lui ont écrit les premiers compris. Une fois à chaque franchissement.',
    variables: { limite: LIMITE, limite_pro: LIMITE_PRO, lien_offre: LIEN_OFFRE },
    textes: {
      fr: {
        sujet: 'Limite atteinte : votre espace Solo est plein',
        corps: 'Bonjour,\n\nL’espace {{espace}} a atteint les {{limite}} contacts que la formule Solo permet, ceux qui vous ont '
          + 'écrit les premiers compris : créer ou importer un contact est refusé, et un nouveau client qui vous écrit '
          + 'n’entre plus dans Messaging Me (son message n’y est pas enregistré, et vos agents IA ne lui répondent pas).'
          + '\n\nPassez en Pro pour en gérer jusqu’à {{limite_pro}}, tout de suite, ou supprimez des contacts dont vous '
          + 'n’avez plus besoin, en le demandant à votre IA.',
        bouton: { libelle: 'Passer en Pro', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'Limit reached: your Solo workspace is full',
        corps: 'Hello,\n\nThe {{espace}} workspace has reached the {{limite}} contacts the Solo plan allows, including those '
          + 'who wrote to you first: creating or importing a contact is refused, and a new customer who writes to you no '
          + 'longer gets into Messaging Me (their message is not recorded there, and your AI agents do not reply to them).'
          + '\n\nUpgrade to Pro to manage up to {{limite_pro}}, right away, or delete contacts you no longer need by asking '
          + 'your AI.',
        bouton: { libelle: 'Upgrade to Pro', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    // Au-delà de 100 % (plan du 2026-10-26) : un espace revenu en Free avec plus de contacts que sa limite (fin du Pro, de
    // l'essai, sortie de l'Entreprise). Il remplace l'alerte de 100 % au même balayage : il dit combien supprimer, et comment.
    cle: 'limite_contacts_depassee',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Offre Free : limite de contacts dépassée',
    quand: 'Un espace Free compte plus de contacts que sa limite, par exemple au retour en formule Free après la formule Pro. Une fois à chaque franchissement.',
    variables: {
      contacts: { description: 'Les contacts que compte l’espace, ceux qui lui ont écrit les premiers compris', forme: 'texte', exemple: '3000' },
      limite: LIMITE,
      a_supprimer: { description: 'Les contacts à supprimer pour revenir à la limite', forme: 'texte', exemple: '2900' },
      limite_pro: LIMITE_PRO,
      lien_offre: LIEN_OFFRE,
    },
    textes: {
      fr: {
        sujet: 'Votre espace Free compte trop de contacts',
        corps: 'Bonjour,\n\nL’espace {{espace}} compte {{contacts}} contacts, pour {{limite}} dans l’offre Free (ceux qui vous ont '
          + 'écrit les premiers compris). Supprimez-en au moins {{a_supprimer}} pour revenir à la limite, et quelques-uns de '
          + 'plus pour faire de la place, en le demandant à votre IA : tant que l’espace dépasse sa limite, ces suppressions ne '
          + 'sont pas limitées par jour.\n\nTant que l’espace est plein, aucun contact ne peut être créé ni importé, et un '
          + 'nouveau client qui vous écrit n’entre pas dans Messaging Me (son message n’y est pas enregistré, et vos agents IA '
          + 'ne lui répondent pas). Vos contacts actuels vous écrivent et reçoivent vos messages comme avant.\n\nPassez en Pro '
          + 'pour en gérer jusqu’à {{limite_pro}}, tout de suite.',
        bouton: { libelle: 'Voir mon offre', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'Your Free workspace has too many contacts',
        corps: 'Hello,\n\nThe {{espace}} workspace has {{contacts}} contacts, for {{limite}} on the Free plan (including those who '
          + 'wrote to you first). Delete at least {{a_supprimer}} of them to get back to the limit, and a few more to make '
          + 'room, by asking your AI: as long as the workspace is above its limit, these deletions are not capped per day.'
          + '\n\nAs long as the workspace is full, no contact can be created or imported, and a new customer who writes to '
          + 'you does not get into Messaging Me (their message is not recorded there, and your AI agents do not reply to '
          + 'them). Your current contacts write to you and receive your messages as before.\n\nUpgrade to Pro to manage up '
          + 'to {{limite_pro}}, right away.',
        bouton: { libelle: 'See my plan', lien: '{{lien_offre}}' },
      },
    },
  },
  // Le Solo (spec du 2026-12-16, lot 2) : le texte de son jumeau, au nom de sa formule.
  {
    cle: 'limite_contacts_solo_depassee',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Formule Solo : limite de contacts dépassée',
    quand: 'Un espace Solo compte plus de contacts que sa limite, par exemple après une descente du Pro au Solo. Une fois à chaque franchissement.',
    variables: {
      contacts: { description: 'Les contacts que compte l’espace, ceux qui lui ont écrit les premiers compris', forme: 'texte', exemple: '3000' },
      limite: LIMITE,
      a_supprimer: { description: 'Les contacts à supprimer pour revenir à la limite', forme: 'texte', exemple: '2900' },
      limite_pro: LIMITE_PRO,
      lien_offre: LIEN_OFFRE,
    },
    textes: {
      fr: {
        sujet: 'Votre espace Solo compte trop de contacts',
        corps: 'Bonjour,\n\nL’espace {{espace}} compte {{contacts}} contacts, pour {{limite}} dans la formule Solo (ceux qui vous ont '
          + 'écrit les premiers compris). Supprimez-en au moins {{a_supprimer}} pour revenir à la limite, et quelques-uns de '
          + 'plus pour faire de la place, en le demandant à votre IA : tant que l’espace dépasse sa limite, ces suppressions ne '
          + 'sont pas limitées par jour.\n\nTant que l’espace est plein, aucun contact ne peut être créé ni importé, et un '
          + 'nouveau client qui vous écrit n’entre pas dans Messaging Me (son message n’y est pas enregistré, et vos agents IA '
          + 'ne lui répondent pas). Vos contacts actuels vous écrivent et reçoivent vos messages comme avant.\n\nPassez en Pro '
          + 'pour en gérer jusqu’à {{limite_pro}}, tout de suite.',
        bouton: { libelle: 'Voir mon offre', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'Your Solo workspace has too many contacts',
        corps: 'Hello,\n\nThe {{espace}} workspace has {{contacts}} contacts, for {{limite}} on the Solo plan (including those who '
          + 'wrote to you first). Delete at least {{a_supprimer}} of them to get back to the limit, and a few more to make '
          + 'room, by asking your AI: as long as the workspace is above its limit, these deletions are not capped per day.'
          + '\n\nAs long as the workspace is full, no contact can be created or imported, and a new customer who writes to '
          + 'you does not get into Messaging Me (their message is not recorded there, and your AI agents do not reply to '
          + 'them). Your current contacts write to you and receive your messages as before.\n\nUpgrade to Pro to manage up '
          + 'to {{limite_pro}}, right away.',
        bouton: { libelle: 'See my plan', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    cle: 'limite_contacts_pro_80',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Offre Pro : 80 % des contacts',
    quand: 'Un espace Pro atteint 80 % de sa limite de contacts, ceux qui lui ont écrit les premiers compris. Une fois à chaque franchissement.',
    variables: {
      contacts: CONTACTS, limite: LIMITE, lien_offre: LIEN_OFFRE, contacts_pack: CONTACTS_PACK, prix_pack_mois: PRIX_PACK_MOIS, prix_pack_an: PRIX_PACK_AN,
      lien_pack: LIEN_PACK,
    },
    textes: {
      fr: {
        sujet: 'Vous approchez de votre limite de contacts',
        corps: 'Bonjour,\n\nL’espace {{espace}} compte {{contacts}} des {{limite}} contacts que l’offre Pro permet, ceux qui vous ont '
          + 'écrit les premiers compris. Au-delà, il ne sera plus possible d’en créer ni d’en importer, et un nouveau client '
          + 'qui vous écrit n’entrera pas dans Messaging Me.\n\nAjoutez {{contacts_pack}} contacts pour {{prix_pack_mois}} HT '
          + 'par mois ({{prix_pack_an}} HT par an avec la formule Pro annuelle), en un clic depuis la page Offre. L’offre '
          + 'Business va plus loin : demandez-la depuis la même page.',
        bouton: { libelle: 'Ajouter des contacts', lien: '{{lien_pack}}' },
      },
      en: {
        sujet: 'You are close to your contact limit',
        corps: 'Hello,\n\nThe {{espace}} workspace has {{contacts}} of the {{limite}} contacts the Pro plan allows, including those who '
          + 'wrote to you first. Beyond that, creating or importing contacts will no longer be possible, and a new customer '
          + 'who writes to you will not get into Messaging Me.\n\nAdd {{contacts_pack}} contacts for {{prix_pack_mois}} excl. '
          + 'VAT a month ({{prix_pack_an}} excl. VAT a year with yearly Pro), in one click from the Plan page. The Business '
          + 'plan goes further: ask for it from the same page.',
        bouton: { libelle: 'Add contacts', lien: '{{lien_pack}}' },
      },
    },
  },
  {
    cle: 'limite_contacts_pro_100',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Offre Pro : limite de contacts atteinte',
    quand: 'Un espace Pro atteint sa limite de contacts, ceux qui lui ont écrit les premiers compris. Une fois à chaque franchissement.',
    variables: {
      limite: LIMITE, lien_offre: LIEN_OFFRE, contacts_pack: CONTACTS_PACK, prix_pack_mois: PRIX_PACK_MOIS, prix_pack_an: PRIX_PACK_AN,
      lien_pack: LIEN_PACK,
    },
    textes: {
      fr: {
        sujet: 'Limite atteinte : votre espace Pro est plein',
        corps: 'Bonjour,\n\nL’espace {{espace}} a atteint les {{limite}} contacts que l’offre Pro permet, ceux qui vous ont '
          + 'écrit les premiers compris : créer ou importer un contact est refusé, et un nouveau client qui vous écrit '
          + 'n’entre plus dans Messaging Me (son message n’y est pas enregistré, et vos agents IA ne lui répondent pas).'
          + '\n\nAjoutez {{contacts_pack}} contacts pour {{prix_pack_mois}} HT par mois ({{prix_pack_an}} HT par an avec '
          + 'la formule Pro annuelle), en un clic depuis la page Offre : la limite monte dès le paiement accepté. L’offre '
          + 'Business va plus loin, ou supprimez des contacts dont vous n’avez plus besoin.',
        bouton: { libelle: 'Ajouter des contacts', lien: '{{lien_pack}}' },
      },
      en: {
        sujet: 'Limit reached: your Pro workspace is full',
        corps: 'Hello,\n\nThe {{espace}} workspace has reached the {{limite}} contacts the Pro plan allows, including those '
          + 'who wrote to you first: creating or importing a contact is refused, and a new customer who writes to you no '
          + 'longer gets into Messaging Me (their message is not recorded there, and your AI agents do not reply to them).'
          + '\n\nAdd {{contacts_pack}} contacts for {{prix_pack_mois}} excl. VAT a month ({{prix_pack_an}} excl. VAT a year '
          + 'with yearly Pro), in one click from the Plan page: the limit goes up as soon as the payment is accepted. The '
          + 'Business plan goes further, or delete contacts you no longer need.',
        bouton: { libelle: 'Add contacts', lien: '{{lien_pack}}' },
      },
    },
  },
  // Le Business compte tous ses contacts lui aussi depuis le 2026-11-13 : ses seuils sont ceux de la famille du Pro
  // (`emissionContacts`), ses textes renvoient à l'Entreprise.
  {
    cle: 'limite_contacts_business_80',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Offre Business : 80 % des contacts',
    quand: 'Un espace Business atteint 80 % de sa limite de contacts, ceux qui lui ont écrit les premiers compris, quand les packs de contacts ne sont pas en vente. Une fois à chaque franchissement.',
    variables: { contacts: CONTACTS, limite: LIMITE, lien_offre: LIEN_OFFRE },
    textes: {
      fr: {
        sujet: 'Vous approchez de votre limite de contacts',
        corps: 'Bonjour,\n\nL’espace {{espace}} compte {{contacts}} des {{limite}} contacts que l’offre Business permet, ceux qui '
          + 'vous ont écrit les premiers compris. Au-delà, il ne sera plus possible d’en créer ni d’en importer, et un '
          + 'nouveau client qui vous écrit n’entrera pas dans Messaging Me.\n\nL’offre Entreprise fixe le nombre de '
          + 'contacts à votre mesure : demandez-la depuis la page Offre.',
        bouton: { libelle: 'Voir les offres', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'You are close to your contact limit',
        corps: 'Hello,\n\nThe {{espace}} workspace has {{contacts}} of the {{limite}} contacts the Business plan allows, including '
          + 'those who wrote to you first. Beyond that, creating or importing contacts will no longer be possible, and a '
          + 'new customer who writes to you will not get into Messaging Me.\n\nThe Enterprise plan sets the number of '
          + 'contacts to your needs: ask for it from the Plan page.',
        bouton: { libelle: 'See plans', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    cle: 'limite_contacts_business_100',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Offre Business : limite de contacts atteinte',
    quand: 'Un espace Business atteint sa limite de contacts, ceux qui lui ont écrit les premiers compris, quand les packs de contacts ne sont pas en vente. Une fois à chaque franchissement.',
    variables: { limite: LIMITE, lien_offre: LIEN_OFFRE },
    textes: {
      fr: {
        sujet: 'Limite atteinte : votre espace Business est plein',
        corps: 'Bonjour,\n\nL’espace {{espace}} a atteint les {{limite}} contacts que l’offre Business permet, ceux qui vous '
          + 'ont écrit les premiers compris : créer ou importer un contact est refusé, et un nouveau client qui vous écrit '
          + 'n’entre plus dans Messaging Me (son message n’y est pas enregistré, et vos agents IA ne lui répondent pas).'
          + '\n\nL’offre Entreprise fixe le nombre de contacts à votre mesure : demandez-la depuis la page Offre, ou '
          + 'supprimez des contacts dont vous n’avez plus besoin.',
        bouton: { libelle: 'Voir les offres', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'Limit reached: your Business workspace is full',
        corps: 'Hello,\n\nThe {{espace}} workspace has reached the {{limite}} contacts the Business plan allows, including '
          + 'those who wrote to you first: creating or importing a contact is refused, and a new customer who writes to you '
          + 'no longer gets into Messaging Me (their message is not recorded there, and your AI agents do not reply to '
          + 'them).\n\nThe Enterprise plan sets the number of contacts to your needs: ask for it from the Plan page, or '
          + 'delete contacts you no longer need.',
        bouton: { libelle: 'See plans', lien: '{{lien_offre}}' },
      },
    },
  },
  // Le Business achète des packs de contacts depuis le 2026-11-26 : tant qu'ils sont en vente, ses alertes de franchissement
  // proposent le pack (au prix mensuel seul) au lieu de l'Entreprise (`emissionContacts`). Les deux d'au-dessus restent pour
  // une copie où les packs ne sont pas en vente.
  {
    cle: 'limite_contacts_business_pack_80',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Offre Business : 80 % des contacts, le pack proposé',
    quand: 'Un espace Business atteint 80 % de sa limite de contacts, ceux qui lui ont écrit les premiers compris, quand les packs de contacts sont en vente. Une fois à chaque franchissement.',
    variables: { contacts: CONTACTS, limite: LIMITE, contacts_pack: CONTACTS_PACK, prix_pack_mois: PRIX_PACK_MOIS, lien_pack: LIEN_PACK },
    textes: {
      fr: {
        sujet: 'Vous approchez de votre limite de contacts',
        corps: 'Bonjour,\n\nL’espace {{espace}} compte {{contacts}} des {{limite}} contacts que l’offre Business permet, ceux qui '
          + 'vous ont écrit les premiers compris. Au-delà, il ne sera plus possible d’en créer ni d’en importer, et un '
          + 'nouveau client qui vous écrit n’entrera pas dans Messaging Me.\n\nAjoutez {{contacts_pack}} contacts pour '
          + '{{prix_pack_mois}} HT par mois, en un clic depuis la page Offre.',
        bouton: { libelle: 'Ajouter des contacts', lien: '{{lien_pack}}' },
      },
      en: {
        sujet: 'You are close to your contact limit',
        corps: 'Hello,\n\nThe {{espace}} workspace has {{contacts}} of the {{limite}} contacts the Business plan allows, including '
          + 'those who wrote to you first. Beyond that, creating or importing contacts will no longer be possible, and a '
          + 'new customer who writes to you will not get into Messaging Me.\n\nAdd {{contacts_pack}} contacts for '
          + '{{prix_pack_mois}} excl. VAT a month, in one click from the Plan page.',
        bouton: { libelle: 'Add contacts', lien: '{{lien_pack}}' },
      },
    },
  },
  {
    cle: 'limite_contacts_business_pack_100',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Offre Business : limite de contacts atteinte, le pack proposé',
    quand: 'Un espace Business atteint sa limite de contacts, ceux qui lui ont écrit les premiers compris, quand les packs de contacts sont en vente. Une fois à chaque franchissement.',
    variables: { limite: LIMITE, contacts_pack: CONTACTS_PACK, prix_pack_mois: PRIX_PACK_MOIS, lien_pack: LIEN_PACK },
    textes: {
      fr: {
        sujet: 'Limite atteinte : votre espace Business est plein',
        corps: 'Bonjour,\n\nL’espace {{espace}} a atteint les {{limite}} contacts que l’offre Business permet, ceux qui vous '
          + 'ont écrit les premiers compris : créer ou importer un contact est refusé, et un nouveau client qui vous écrit '
          + 'n’entre plus dans Messaging Me (son message n’y est pas enregistré, et vos agents IA ne lui répondent pas).'
          + '\n\nAjoutez {{contacts_pack}} contacts pour {{prix_pack_mois}} HT par mois, en un clic depuis la page Offre : '
          + 'la limite monte dès le paiement accepté. Ou supprimez des contacts dont vous n’avez plus besoin.',
        bouton: { libelle: 'Ajouter des contacts', lien: '{{lien_pack}}' },
      },
      en: {
        sujet: 'Limit reached: your Business workspace is full',
        corps: 'Hello,\n\nThe {{espace}} workspace has reached the {{limite}} contacts the Business plan allows, including '
          + 'those who wrote to you first: creating or importing a contact is refused, and a new customer who writes to you '
          + 'no longer gets into Messaging Me (their message is not recorded there, and your AI agents do not reply to '
          + 'them).\n\nAdd {{contacts_pack}} contacts for {{prix_pack_mois}} excl. VAT a month, in one click from the Plan '
          + 'page: the limit goes up as soon as the payment is accepted. Or delete contacts you no longer need.',
        bouton: { libelle: 'Add contacts', lien: '{{lien_pack}}' },
      },
    },
  },
  {
    // La porte d'un espace plein (décisions de Julien du 2026-10-25 et du 2026-11-13, `src/webhooks/espace-plein.ts`) : le
    // message d'un inconnu n'est pas entré, en Free, en Pro ou en Business (celui-ci a sa variante qui propose le pack, tant
    // que les packs sont en vente). Une occasion par jour (`plein:<jour>`), quel que soit le nombre d'inconnus. Le texte ne
    // nomme pas l'offre : l'alerte ne connaît que la limite.
    cle: 'espace_plein_entrant',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Espace plein : un nouveau client n’est pas entré',
    quand: 'Un inconnu écrit à un espace Free, Pro ou Business qui a déjà tous ses contacts : son message n’entre pas dans Messaging Me. Une fois par jour au plus.',
    variables: { limite: LIMITE, lien_offre: LIEN_OFFRE },
    textes: {
      fr: {
        sujet: 'Votre espace est plein : un nouveau client n’est pas entré',
        corps: 'Bonjour,\n\nUn nouveau client vous a écrit sur WhatsApp, mais l’espace {{espace}} a déjà les {{limite}} '
          + 'contacts que permet son offre : son message n’est pas entré dans Messaging Me. Il n’a ni fiche ni conversation, '
          + 'et vos agents IA ne lui ont pas répondu.\n\nPassez à l’offre supérieure pour recevoir tous vos clients, ou '
          + 'supprimez des contacts dont vous n’avez plus besoin, en le demandant à votre IA.\n\nCette alerte part une fois par '
          + 'jour au plus.',
        bouton: { libelle: 'Voir les offres', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'Your workspace is full: a new customer did not get in',
        corps: 'Hello,\n\nA new customer wrote to you on WhatsApp, but the {{espace}} workspace already has the {{limite}} '
          + 'contacts its plan allows: their message did not get into Messaging Me. They have no record and no '
          + 'conversation, and your AI agents did not reply to them.\n\nMove to the next plan up to receive all your '
          + 'customers, or delete contacts you no longer need by asking your AI.\n\nThis alert is sent at most once a day.',
        bouton: { libelle: 'See plans', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    // La porte d'un espace plein, pour le Business (2026-11-26) : le même événement que `espace_plein_entrant`, une occasion
    // par jour, et le pack de 1 000 contacts au lieu d'une offre supérieure, tant que les packs sont en vente.
    cle: 'espace_plein_entrant_business',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Espace Business plein : un nouveau client n’est pas entré',
    quand: 'Un inconnu écrit à un espace Business qui a déjà tous ses contacts, quand les packs de contacts sont en vente : son message n’entre pas dans Messaging Me. Une fois par jour au plus.',
    variables: { limite: LIMITE, contacts_pack: CONTACTS_PACK, prix_pack_mois: PRIX_PACK_MOIS, lien_pack: LIEN_PACK },
    textes: {
      fr: {
        sujet: 'Votre espace est plein : un nouveau client n’est pas entré',
        corps: 'Bonjour,\n\nUn nouveau client vous a écrit sur WhatsApp, mais l’espace {{espace}} a déjà les {{limite}} '
          + 'contacts que permet votre offre Business : son message n’est pas entré dans Messaging Me. Il n’a ni fiche ni '
          + 'conversation, et vos agents IA ne lui ont pas répondu.\n\nAjoutez {{contacts_pack}} contacts pour '
          + '{{prix_pack_mois}} HT par mois, en un clic depuis la page Offre, ou supprimez des contacts dont vous n’avez '
          + 'plus besoin, en le demandant à votre IA.\n\nCette alerte part une fois par jour au plus.',
        bouton: { libelle: 'Ajouter des contacts', lien: '{{lien_pack}}' },
      },
      en: {
        sujet: 'Your workspace is full: a new customer did not get in',
        corps: 'Hello,\n\nA new customer wrote to you on WhatsApp, but the {{espace}} workspace already has the {{limite}} '
          + 'contacts your Business plan allows: their message did not get into Messaging Me. They have no record and no '
          + 'conversation, and your AI agents did not reply to them.\n\nAdd {{contacts_pack}} contacts for '
          + '{{prix_pack_mois}} excl. VAT a month, in one click from the Plan page, or delete contacts you no longer need '
          + 'by asking your AI.\n\nThis alert is sent at most once a day.',
        bouton: { libelle: 'Add contacts', lien: '{{lien_pack}}' },
      },
    },
  },
  // L'Entreprise dont /ops a posé une limite de contacts (décision de Julien du 2026-11-26) : ni pack ni offre supérieure,
  // « il nous contacte et on s'arrange ». Ses seuils sont ceux du Pro et du Business (`emissionContacts`), ses textes
  // renvoient au Support, et nous sommes prévenus sur Telegram en même temps.
  {
    cle: 'limite_contacts_entreprise_80',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Offre Entreprise : 80 % des contacts',
    quand: 'Un espace Entreprise atteint 80 % de la limite de contacts de son contrat. Une fois à chaque franchissement.',
    variables: { contacts: CONTACTS, limite: LIMITE, lien_support: LIEN_SUPPORT },
    textes: {
      fr: {
        sujet: 'Vous approchez de la limite de contacts de votre contrat',
        corps: 'Bonjour,\n\nL’espace {{espace}} compte {{contacts}} des {{limite}} contacts que prévoit votre contrat Entreprise, ceux '
          + 'qui vous ont écrit les premiers compris.\n\nPour relever cette limite, contactez-nous depuis le Support de la '
          + 'console : nous l’ajustons à vos besoins.',
        bouton: { libelle: 'Écrire au Support', lien: '{{lien_support}}' },
      },
      en: {
        sujet: 'You are close to the contact limit of your contract',
        corps: 'Hello,\n\nThe {{espace}} workspace has {{contacts}} of the {{limite}} contacts your Enterprise contract provides for, '
          + 'including those who wrote to you first.\n\nTo raise this limit, contact us from the console Support: we adjust '
          + 'it to your needs.',
        bouton: { libelle: 'Write to Support', lien: '{{lien_support}}' },
      },
    },
  },
  {
    cle: 'limite_contacts_entreprise_100',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Offre Entreprise : limite de contacts atteinte',
    quand: 'Un espace Entreprise atteint la limite de contacts de son contrat, sans l’option « le plus ancien laisse sa place ». Une fois à chaque franchissement.',
    variables: { limite: LIMITE, lien_support: LIEN_SUPPORT },
    textes: {
      fr: {
        sujet: 'Limite atteinte : votre espace Entreprise est plein',
        corps: 'Bonjour,\n\nL’espace {{espace}} a atteint les {{limite}} contacts que prévoit votre contrat Entreprise, ceux '
          + 'qui vous ont écrit les premiers compris : créer ou importer un contact est refusé, et un nouveau client qui vous '
          + 'écrit n’entre plus dans Messaging Me (son message n’y est pas enregistré, et vos agents IA ne lui répondent pas).'
          + '\n\nContactez-nous depuis le Support de la console : nous relevons votre limite.',
        bouton: { libelle: 'Écrire au Support', lien: '{{lien_support}}' },
      },
      en: {
        sujet: 'Limit reached: your Enterprise workspace is full',
        corps: 'Hello,\n\nThe {{espace}} workspace has reached the {{limite}} contacts your Enterprise contract provides for, '
          + 'including those who wrote to you first: creating or importing a contact is refused, and a new customer who '
          + 'writes to you no longer gets into Messaging Me (their message is not recorded there, and your AI agents do not '
          + 'reply to them).\n\nContact us from the console Support: we raise your limit.',
        bouton: { libelle: 'Write to Support', lien: '{{lien_support}}' },
      },
    },
  },
  {
    cle: 'limite_contacts_entreprise_remplacement',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Offre Entreprise : limite atteinte, les plus anciens laissent leur place',
    quand: 'Un espace Entreprise atteint la limite de contacts de son contrat avec l’option « le plus ancien laisse sa place » cochée. Une fois à chaque franchissement.',
    variables: { limite: LIMITE, lien_support: LIEN_SUPPORT },
    textes: {
      fr: {
        sujet: 'Limite atteinte : vos plus anciens contacts vont laisser leur place',
        corps: 'Bonjour,\n\nL’espace {{espace}} a atteint les {{limite}} contacts que prévoit votre contrat Entreprise, ceux '
          + 'qui vous ont écrit les premiers compris. L’option « le plus ancien laisse sa place » est active : à partir de '
          + 'maintenant, chaque nouveau contact efface le plus ancien, avec sa conversation, ses messages et son analyse. '
          + 'C’est irréversible.\n\nPour garder tous vos contacts, contactez-nous depuis le Support de la console : nous '
          + 'relevons votre limite.',
        bouton: { libelle: 'Écrire au Support', lien: '{{lien_support}}' },
      },
      en: {
        sujet: 'Limit reached: your oldest contacts will make room',
        corps: 'Hello,\n\nThe {{espace}} workspace has reached the {{limite}} contacts your Enterprise contract provides for, '
          + 'including those who wrote to you first. The “oldest makes room” option is on: from now on, each new contact '
          + 'erases the oldest one, with its conversation, messages and analysis. This cannot be undone.\n\nTo keep all your '
          + 'contacts, contact us from the console Support: we raise your limit.',
        bouton: { libelle: 'Write to Support', lien: '{{lien_support}}' },
      },
    },
  },
  {
    // La porte d'un espace plein, pour l'Entreprise (2026-11-26) : le même événement que `espace_plein_entrant`, une
    // occasion par jour, et un texte qui renvoie au Support au lieu d'une offre supérieure.
    cle: 'espace_plein_entrant_entreprise',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Espace Entreprise plein : un nouveau client n’est pas entré',
    quand: 'Un inconnu écrit à un espace Entreprise qui a déjà tous les contacts de son contrat : son message n’entre pas dans Messaging Me. Une fois par jour au plus.',
    variables: { limite: LIMITE, lien_support: LIEN_SUPPORT },
    textes: {
      fr: {
        sujet: 'Votre espace est plein : un nouveau client n’est pas entré',
        corps: 'Bonjour,\n\nUn nouveau client vous a écrit sur WhatsApp, mais l’espace {{espace}} a déjà les {{limite}} '
          + 'contacts que prévoit votre contrat Entreprise : son message n’est pas entré dans Messaging Me. Il n’a ni fiche ni '
          + 'conversation, et vos agents IA ne lui ont pas répondu.\n\nContactez-nous depuis le Support de la console : nous '
          + 'relevons votre limite.\n\nCette alerte part une fois par jour au plus.',
        bouton: { libelle: 'Écrire au Support', lien: '{{lien_support}}' },
      },
      en: {
        sujet: 'Your workspace is full: a new customer did not get in',
        corps: 'Hello,\n\nA new customer wrote to you on WhatsApp, but the {{espace}} workspace already has the {{limite}} '
          + 'contacts your Enterprise contract provides for: their message did not get into Messaging Me. They have no record '
          + 'and no conversation, and your AI agents did not reply to them.\n\nContact us from the console Support: we raise '
          + 'your limit.\n\nThis alert is sent at most once a day.',
        bouton: { libelle: 'Write to Support', lien: '{{lien_support}}' },
      },
    },
  },
  {
    cle: 'transfert_equipe',
    categorie: 'transfert',
    aide: LIGNES_AIDE.inbox,
    nom: 'Une conversation attend l’équipe',
    quand: 'Un agent IA, l’agent de Meta ou un scénario passe la main à l’équipe alors que le contact vient d’écrire.',
    variables: {
      contact: { description: 'Le nom du contact, ou son numéro masqué', forme: 'texte', exemple: 'Camille D.' },
      fin_fenetre: { description: 'La fin de la fenêtre de 24 heures pour répondre librement', forme: 'date_heure', exemple: '2026-10-15T09:30:00.000Z' },
      lien_conversation: { description: 'La conversation dans l’Inbox', forme: 'lien', exemple: 'https://console.messagingme.app/inbox?c=exemple&e=exemple' },
    },
    textes: {
      fr: {
        sujet: 'Une conversation attend votre équipe : {{contact}}',
        corps: 'Bonjour,\n\nLa conversation avec {{contact}} vient d’être confiée à l’équipe de l’espace {{espace}} : le '
          + 'contact attend une réponse.\n\nVous pouvez lui répondre librement jusqu’au {{fin_fenetre}} ; passé ce délai, il '
          + 'faut un modèle validé (un numéro relié par l’application WhatsApp Business n’a pas cette limite).',
        bouton: { libelle: 'Ouvrir la conversation', lien: '{{lien_conversation}}' },
      },
      en: {
        sujet: 'A conversation is waiting for your team: {{contact}}',
        corps: 'Hello,\n\nThe conversation with {{contact}} has just been handed to the {{espace}} workspace team: the contact '
          + 'is waiting for a reply.\n\nYou can reply freely until {{fin_fenetre}}; after that, an approved template is '
          + 'needed (a number linked through the WhatsApp Business app has no such limit).',
        bouton: { libelle: 'Open the conversation', lien: '{{lien_conversation}}' },
      },
    },
  },
  {
    // La version d'un espace dont l'offre n'ouvre pas l'Inbox (la Free, grill du 2026-10-22) : le bouton de l'autre
    // mènerait à une Inbox fermée. Même catégorie, donc même désabonnement, et même plafond du jour (`CLES_TRANSFERT`).
    cle: 'transfert_equipe_free',
    categorie: 'transfert',
    aide: LIGNES_AIDE.offre,
    nom: 'Une conversation attend une réponse (sans Inbox)',
    quand: 'Comme « Une conversation attend l’équipe », pour un espace dont l’offre n’ouvre pas l’Inbox : on lui répond depuis son IA ou depuis son application.',
    variables: {
      contact: { description: 'Le nom du contact, ou son numéro masqué', forme: 'texte', exemple: 'Camille D.' },
      fin_fenetre: { description: 'La fin de la fenêtre de 24 heures pour répondre librement', forme: 'date_heure', exemple: '2026-10-15T09:30:00.000Z' },
      lien_offre: { description: 'La page de l’offre, où passer en Pro', forme: 'lien', exemple: 'https://console.messagingme.app/offre' },
    },
    textes: {
      fr: {
        sujet: 'Une conversation attend votre réponse : {{contact}}',
        corps: 'Bonjour,\n\nLa conversation avec {{contact}} vient d’être confiée à l’équipe de l’espace {{espace}} : le '
          + 'contact attend une réponse.\n\nRépondez-lui depuis votre IA, en lui demandant les conversations qui attendent une '
          + 'réponse, ou depuis votre application. Par l’un ou l’autre, la réponse est libre jusqu’au {{fin_fenetre}} ; '
          + 'ensuite, il faut un modèle validé (un numéro relié par l’application WhatsApp Business n’a pas cette limite).'
          + '\n\nL’Inbox de la console, pour répondre à plusieurs, fait partie de l’offre Pro.',
        bouton: { libelle: 'Voir l’offre Pro', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'A conversation is waiting for your reply: {{contact}}',
        corps: 'Hello,\n\nThe conversation with {{contact}} has just been handed to the {{espace}} workspace team: the contact '
          + 'is waiting for a reply.\n\nReply from your AI, by asking it for the conversations waiting for a reply, or from '
          + 'your application. Either way, the reply is free until {{fin_fenetre}}; after that, an approved template is '
          + 'needed (a number linked through the WhatsApp Business app has no such limit).\n\nThe console Inbox, to reply as '
          + 'a team, is part of the Pro plan.',
        bouton: { libelle: 'See the Pro plan', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    // Un visiteur du chat du site : ni fenêtre de 24 heures, ni numéro. Un seul modèle pour toutes les offres : sans Inbox,
    // l'appelant laisse `lien_conversation` vide, et `rendre` retire le bouton.
    cle: 'transfert_equipe_site',
    categorie: 'transfert',
    aide: LIGNES_AIDE.inbox,
    nom: 'Un visiteur du site attend l’équipe',
    quand: 'Comme « Une conversation attend l’équipe », pour un visiteur qui écrit depuis le Live Chat.',
    variables: {
      contact: { description: 'Le nom du visiteur, ou le code court qui le désigne dans la console', forme: 'texte', exemple: '4f1c' },
      lien_conversation: { description: 'La conversation dans l’Inbox ; vide si l’offre ne l’ouvre pas', forme: 'lien', exemple: 'https://console.messagingme.app/inbox?c=exemple&e=exemple' },
    },
    textes: {
      fr: {
        sujet: 'Un visiteur de votre site attend votre équipe : {{contact}}',
        corps: 'Bonjour,\n\nUn visiteur de votre site ({{contact}}) attend une réponse : sa conversation vient d’être confiée à '
          + 'l’équipe de l’espace {{espace}}.\n\nVous pouvez lui répondre à tout moment, depuis votre IA ou depuis votre '
          + 'application : le Live Chat n’a pas la limite des 24 heures. Il y lira votre réponse s’il est encore '
          + 'sur votre site, sinon à son prochain passage.',
        bouton: { libelle: 'Ouvrir la conversation', lien: '{{lien_conversation}}' },
      },
      en: {
        sujet: 'A visitor of your website is waiting for your team: {{contact}}',
        corps: 'Hello,\n\nA visitor of your website ({{contact}}) is waiting for a reply: their conversation has just been '
          + 'handed to the {{espace}} workspace team.\n\nYou can reply at any time, from your AI or from your application: '
          + 'Live Chat has no 24-hour limit. They will read your reply there if they are still on your website, or on '
          + 'their next visit.',
        bouton: { libelle: 'Open the conversation', lien: '{{lien_conversation}}' },
      },
    },
  },
  {
    cle: 'bienvenue',
    categorie: 'commercial',
    aide: LIGNES_AIDE.guide,
    film: { ordinateur: FILMS.demarrer },
    nom: 'Bienvenue',
    quand: 'Un espace vient d’être créé : à ses administrateurs connectés, dans les deux jours.',
    variables: { lien_console: LIEN_CONSOLE },
    textes: {
      fr: {
        sujet: 'Bienvenue sur Messaging Me',
        corps: 'Bonjour,\n\nVotre espace {{espace}} est prêt. Trois étapes le mettent en service : connecter votre numéro '
          + 'WhatsApp, construire un agent IA à partir de votre site pour qu’il réponde à vos clients, et poser la bulle '
          + 'WhatsApp sur votre site.\n\nTout se fait depuis la console, ou en le demandant à votre IA : elle connaît chaque '
          + 'étape et reprend là où vous en êtes.',
        bouton: { libelle: 'Ouvrir la console', lien: '{{lien_console}}' },
      },
      en: {
        sujet: 'Welcome to Messaging Me',
        corps: 'Hello,\n\nYour {{espace}} workspace is ready. Three steps put it in service: connect your WhatsApp number, '
          + 'build an AI agent from your website so it answers your customers, and add the WhatsApp bubble to your '
          + 'website.\n\nEverything can be done from the console, or by asking your AI: it knows each step and picks up '
          + 'where you left off.',
        bouton: { libelle: 'Open the console', lien: '{{lien_console}}' },
      },
    },
  },
  {
    cle: 'relance_numero',
    categorie: 'commercial',
    aide: LIGNES_AIDE.depannage,
    film: { ...PARCOURS, siApplication: true },
    nom: 'Relance : numéro pas connecté',
    quand: 'L’espace existe depuis 24 heures sans numéro WhatsApp. Une fois, dans la semaine qui suit.',
    variables: { lien_numero: LIEN_NUMERO },
    textes: {
      fr: {
        sujet: 'Votre numéro WhatsApp n’est pas encore connecté',
        corps: 'Bonjour,\n\nL’espace {{espace}} n’a pas encore de numéro WhatsApp. C’est la première étape : sans numéro, '
          + 'vos clients ne peuvent pas vous écrire.\n\nConnectez votre propre numéro, ou prenez un numéro fourni en '
          + 'quelques minutes, depuis la page « Connecter WhatsApp » de la console, ou demandez-le à votre IA. Le guide '
          + 'vous mène au bon chemin, en quelques questions.',
        // Le guide plutôt que la console (lot 5 de l'aide à la connexion) : il mène au bon geste dans les deux cas.
        bouton: { libelle: 'Trouver mon chemin', lien: AIDE_GUIDE.fr },
      },
      en: {
        sujet: 'Your WhatsApp number is not connected yet',
        corps: 'Hello,\n\nThe {{espace}} workspace does not have a WhatsApp number yet. It is the first step: without a '
          + 'number, your customers cannot write to you.\n\nConnect your own number, or take a provided number in a few '
          + 'minutes, from the “Connect WhatsApp” page of the console, or ask your AI. The guide leads you to the right '
          + 'way, in a few questions.',
        bouton: { libelle: 'Find my way', lien: AIDE_GUIDE.en },
      },
    },
  },
  {
    cle: 'relance_repondeur',
    categorie: 'commercial',
    aide: LIGNES_AIDE.agent,
    nom: 'Relance : aucun répondeur',
    quand: 'Le numéro est connecté depuis 24 heures et aucun répondeur (agent IA, agent de Meta, scénario) n’est en place. Une fois, dans la semaine qui suit.',
    variables: { lien_agents: { description: 'La page Agents IA de la console', forme: 'lien', exemple: 'https://console.messagingme.app/agents' } },
    textes: {
      fr: {
        sujet: 'Votre numéro est connecté : qui répond à vos clients ?',
        corps: 'Bonjour,\n\nLe numéro WhatsApp de l’espace {{espace}} est connecté, mais aucun répondeur automatique n’est '
          + 'en place : chaque message attend que quelqu’un de votre équipe réponde.\n\nConstruisez un agent IA à partir de votre site '
          + 'en quelques minutes, ou demandez-le à votre IA : vos clients auront une réponse à toute heure.',
        bouton: { libelle: 'Construire un agent IA', lien: '{{lien_agents}}' },
      },
      en: {
        sujet: 'Your number is connected: who answers your customers?',
        corps: 'Hello,\n\nThe WhatsApp number of the {{espace}} workspace is connected, but no automatic responder is in '
          + 'place: every message waits for someone on your team to answer.\n\nBuild an AI agent from your website in a few '
          + 'minutes, or ask your AI: your customers will get an answer at any hour.',
        bouton: { libelle: 'Build an AI agent', lien: '{{lien_agents}}' },
      },
    },
  },
  {
    cle: 'relance_silence',
    categorie: 'commercial',
    aide: LIGNES_AIDE.bulle,
    nom: 'Relance : aucun message en une semaine',
    quand: 'Le numéro est en service depuis 7 jours et n’a reçu ni envoyé aucun message. Une fois, dans la semaine qui suit.',
    variables: { lien_widgets: { description: 'La page Widgets de la console (la bulle WhatsApp)', forme: 'lien', exemple: 'https://console.messagingme.app/widgets' } },
    textes: {
      fr: {
        sujet: 'Votre numéro WhatsApp n’a encore reçu aucun message',
        corps: 'Bonjour,\n\nLe numéro WhatsApp de l’espace {{espace}} est en service depuis une semaine, mais il n’a encore '
          + 'reçu ni envoyé aucun message.\n\nPour que vos clients vous écrivent, posez la bulle WhatsApp sur votre site, '
          + 'ou partagez votre numéro. Votre IA peut créer la bulle et vous donner le code à coller.',
        bouton: { libelle: 'Poser la bulle WhatsApp', lien: '{{lien_widgets}}' },
      },
      en: {
        sujet: 'Your WhatsApp number has not received any message yet',
        corps: 'Hello,\n\nThe WhatsApp number of the {{espace}} workspace has been in service for a week, but it has not '
          + 'received or sent any message yet.\n\nFor your customers to write to you, add the WhatsApp bubble to your '
          + 'website, or share your number. Your AI can create the bubble and give you the code to paste.',
        bouton: { libelle: 'Add the WhatsApp bubble', lien: '{{lien_widgets}}' },
      },
    },
  },
  {
    cle: 'recap_semaine',
    categorie: 'commercial',
    nom: 'Récapitulatif de la semaine (Free)',
    quand: 'Le lundi à partir de 9 h (Paris, rattrapé le mardi), aux espaces Free, pour la semaine écoulée. Rien si elle est vide.',
    variables: {
      semaine_du: { description: 'Le lundi de la semaine écoulée', forme: 'date', exemple: '2026-10-05T10:00:00.000Z' },
      messages_recus: { description: 'Les messages reçus dans la semaine', forme: 'texte', exemple: '42' },
      messages_envoyes: { description: 'Les messages envoyés dans la semaine', forme: 'texte', exemple: '57' },
      conversations: { description: 'Les conversations actives dans la semaine', forme: 'texte', exemple: '18' },
      demandes: { description: 'Les conversations confiées à l’équipe dans la semaine', forme: 'texte', exemple: '3' },
      credit: { description: 'Le crédit IA restant', forme: 'euros', exemple: '3420000' },
      lien_offre: LIEN_OFFRE,
    },
    textes: {
      fr: {
        sujet: 'Votre semaine sur WhatsApp : {{messages_recus}} messages reçus',
        corps: 'Bonjour,\n\nLa semaine du {{semaine_du}} pour l’espace {{espace}} :\n{{messages_recus}} messages reçus, '
          + '{{messages_envoyes}} envoyés, {{conversations}} conversations, dont {{demandes}} confiées à votre équipe.\n'
          + 'Crédit IA restant : {{credit}}.\n\nL’offre Pro ajoute les statistiques détaillées, l’Inbox de l’équipe et '
          + 'les scénarios, sans limite de modèles.',
        bouton: { libelle: 'Voir les offres', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'Your week on WhatsApp: {{messages_recus}} messages received',
        corps: 'Hello,\n\nThe week of {{semaine_du}} for the {{espace}} workspace:\n{{messages_recus}} messages received, '
          + '{{messages_envoyes}} sent, {{conversations}} conversations, {{demandes}} of them handed to your team.\n'
          + 'AI credit left: {{credit}}.\n\nThe Pro plan adds detailed statistics, the team Inbox and scenarios, with no '
          + 'template limit.',
        bouton: { libelle: 'See plans', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    cle: 'shopify_limite_contacts',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'Shopify : messages non partis, limite de contacts',
    quand: 'Un message de commande Shopify ne part pas parce que la limite de contacts de l’offre est atteinte. Une fois par mois civil.',
    variables: { boutique: BOUTIQUE_SHOPIFY, lien_offre: LIEN_OFFRE },
    textes: {
      fr: {
        sujet: 'Des clients de votre boutique Shopify ne reçoivent plus leurs messages',
        corps: 'Bonjour,\n\nL’espace {{espace}} a atteint la limite de contacts de son offre : les messages de commande de la '
          + 'boutique {{boutique}} ne partent plus vers les nouveaux clients. Les clients déjà dans vos contacts les reçoivent '
          + 'toujours.\n\nPassez à l’offre supérieure pour que chaque client reçoive à nouveau sa confirmation.',
        bouton: { libelle: 'Voir les offres', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'Customers of your Shopify store no longer receive their messages',
        corps: 'Hello,\n\nThe {{espace}} workspace has reached its plan’s contact limit: order messages from the {{boutique}} '
          + 'store no longer go out to new customers. Customers already in your contacts still receive them.\n\nUpgrade your '
          + 'plan so every customer gets their confirmation again.',
        bouton: { libelle: 'See plans', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    cle: 'woocommerce_limite_contacts',
    categorie: 'service',
    aide: LIGNES_AIDE.offre,
    nom: 'WooCommerce : messages non partis, limite de contacts',
    quand: 'Un message de commande WooCommerce ne part pas parce que la limite de contacts de l’offre est atteinte. Une fois par mois civil.',
    variables: { boutique: BOUTIQUE_WOO, lien_offre: LIEN_OFFRE },
    textes: {
      fr: {
        sujet: 'Des clients de votre boutique WooCommerce ne reçoivent plus leurs messages',
        corps: 'Bonjour,\n\nL’espace {{espace}} a atteint la limite de contacts de son offre : les messages de commande de la '
          + 'boutique {{boutique}} ne partent plus vers les nouveaux clients. Les clients déjà dans vos contacts les reçoivent '
          + 'toujours.\n\nPassez à l’offre supérieure pour que chaque client reçoive à nouveau sa confirmation.',
        bouton: { libelle: 'Voir les offres', lien: '{{lien_offre}}' },
      },
      en: {
        sujet: 'Customers of your WooCommerce store no longer receive their messages',
        corps: 'Hello,\n\nThe {{espace}} workspace has reached its plan’s contact limit: order messages from the {{boutique}} '
          + 'store no longer go out to new customers. Customers already in your contacts still receive them.\n\nUpgrade your '
          + 'plan so every customer gets their confirmation again.',
        bouton: { libelle: 'See plans', lien: '{{lien_offre}}' },
      },
    },
  },
  {
    cle: 'woocommerce_cles_refusees',
    categorie: 'service',
    nom: 'WooCommerce : la boutique refuse nos clés',
    quand: 'La relecture de sûreté reçoit un refus de la boutique WooCommerce (clés supprimées ou révoquées) : la boutique est débranchée, ses messages de commande ne partent plus. Une fois par débranchement.',
    variables: { boutique: BOUTIQUE_WOO, lien_integrations: LIEN_INTEGRATIONS },
    textes: {
      fr: {
        sujet: 'Votre boutique WooCommerce est débranchée',
        corps: 'Bonjour,\n\nLa boutique {{boutique}} refuse désormais les clés de l’espace {{espace}} : elles ont été supprimées ou '
          + 'révoquées dans WooCommerce. La boutique est débranchée, et ses messages de commande ne partent plus.\n\n'
          + 'Pour les reprendre, rebranchez la boutique depuis Tools > Intégrations > WooCommerce.',
        bouton: { libelle: 'Rebrancher la boutique', lien: '{{lien_integrations}}' },
      },
      en: {
        sujet: 'Your WooCommerce store is disconnected',
        corps: 'Hello,\n\nThe {{boutique}} store now refuses the keys of the {{espace}} workspace: they were deleted or revoked '
          + 'in WooCommerce. The store is disconnected, and its order messages no longer go out.\n\nTo resume them, connect '
          + 'the store again from Tools > Integrations > WooCommerce.',
        bouton: { libelle: 'Connect the store again', lien: '{{lien_integrations}}' },
      },
    },
  },
  {
    cle: 'shopify_demande_donnees',
    categorie: 'service',
    nom: 'Shopify : un client demande ses données',
    quand: 'Shopify transmet la demande d’un client de la boutique qui veut connaître ses données (customers/data_request).',
    variables: { boutique: BOUTIQUE_SHOPIFY },
    textes: {
      fr: {
        sujet: 'Un client de votre boutique Shopify demande ses données',
        corps: 'Bonjour,\n\nShopify nous transmet la demande d’un client de la boutique {{boutique}} qui veut connaître les '
          + 'données que vous détenez sur lui. La demande, avec le nom du client, est dans l’administration de votre '
          + 'boutique.\n\nDans l’espace {{espace}}, sa fiche se retrouve par son numéro dans les contacts de la console, ou '
          + 'depuis votre IA, avec l’outil get_contact. C’est à vous de lui répondre.',
        bouton: null,
      },
      en: {
        sujet: 'A customer of your Shopify store requests their data',
        corps: 'Hello,\n\nShopify forwards the request of a customer of the {{boutique}} store who wants to know the data you '
          + 'hold about them. The request, with the customer’s name, is in your store’s admin.\n\nIn the {{espace}} '
          + 'workspace, their record can be found by phone number in the console contacts, or from your AI with the '
          + 'get_contact tool. It is up to you to answer them.',
        bouton: null,
      },
    },
  },
  // La publication programmée du constructeur (menu « Scénario », lot 3, décision 18) : « Publier » pendant la validation
  // d’un template écrit depuis un bloc programme la mise en ligne, qui se fait seule à l’approbation.
  {
    cle: 'scenario_programme_en_ligne',
    categorie: 'service',
    aide: LIGNES_AIDE.blocTemplate,
    nom: 'Scénario : la mise en ligne programmée est faite',
    quand: 'Meta approuve le dernier template écrit depuis un bloc d’un scénario publié pendant sa validation : la version publiée part.',
    variables: { scenario: NOM_SCENARIO, lien_scenario: LIEN_SCENARIO },
    textes: {
      fr: {
        sujet: 'Votre scénario « {{scenario}} » est en ligne',
        corps: 'Bonjour,\n\nMeta a approuvé le template que vous avez écrit dans le scénario « {{scenario}} » : la version que '
          + 'vous avez publiée est en ligne, et vos contacts la reçoivent désormais.',
        bouton: { libelle: 'Ouvrir le scénario', lien: '{{lien_scenario}}' },
      },
      en: {
        sujet: 'Your “{{scenario}}” scenario is live',
        corps: 'Hello,\n\nMeta approved the template you wrote in the “{{scenario}}” scenario: the version you published '
          + 'is live, and your contacts now receive it.',
        bouton: { libelle: 'Open the scenario', lien: '{{lien_scenario}}' },
      },
    },
  },
  {
    cle: 'scenario_programme_refuse',
    categorie: 'service',
    aide: LIGNES_AIDE.blocTemplate,
    nom: 'Scénario : la mise en ligne programmée n’a pas eu lieu',
    quand: 'Meta refuse un template écrit depuis un bloc d’un scénario publié pendant sa validation, ou une règle du constructeur bloque la mise en ligne. La version en ligne ne change pas.',
    variables: { scenario: NOM_SCENARIO, raison: RAISON_MISE_EN_LIGNE, lien_scenario: LIEN_SCENARIO },
    textes: {
      fr: {
        sujet: 'La mise en ligne de « {{scenario}} » n’a pas eu lieu',
        corps: 'Bonjour,\n\nLa version du scénario « {{scenario}} » que vous avez publiée n’est pas partie : {{raison}}. '
          + 'Rien n’a changé pour vos contacts : la version précédente continue de tourner.\n\nCorrigez le bloc dans le '
          + 'constructeur, puis publiez à nouveau.',
        bouton: { libelle: 'Corriger le scénario', lien: '{{lien_scenario}}' },
      },
      en: {
        sujet: '“{{scenario}}” did not go live',
        corps: 'Hello,\n\nThe version of the “{{scenario}}” scenario you published did not go out: {{raison}}. '
          + 'Nothing changed for your contacts: the previous version keeps running.\n\nFix the block in the builder, '
          + 'then publish again.',
        bouton: { libelle: 'Fix the scenario', lien: '{{lien_scenario}}' },
      },
    },
  },
  // La filière application WhatsApp Business (2026-10-22). Un espace Free n'a pas de console : chaque texte renvoie à Claude.
  {
    cle: 'application_numero_coupe',
    categorie: 'service',
    aide: LIGNES_AIDE.application,
    nom: 'Numéro de l’application coupé par WhatsApp',
    quand: 'WhatsApp coupe le numéro d’un compte de l’application WhatsApp Business relié à l’espace.',
    variables: { numero: NUMERO_APPLICATION },
    textes: {
      fr: {
        sujet: 'WhatsApp a coupé votre numéro',
        corps: 'Bonjour,\n\nWhatsApp a coupé le numéro {{numero}}, relié à l’espace {{espace}} par l’application WhatsApp '
          + 'Business : plus aucun message ne part ni n’arrive par Messaging Me.\n\nUn numéro coupé par WhatsApp ne peut plus '
          + 'être relié. Demandez la suite à votre IA : un autre numéro, ou l’API WhatsApp officielle avec un '
          + 'compte Meta Business.',
        bouton: null,
      },
      en: {
        sujet: 'WhatsApp has cut your number',
        corps: 'Hello,\n\nWhatsApp has cut the number {{numero}}, linked to the {{espace}} workspace through the WhatsApp '
          + 'Business app: no message goes out or comes in through Messaging Me anymore.\n\nA number cut by WhatsApp cannot be '
          + 'linked again. Ask your AI what comes next: another number, or the official WhatsApp API with a '
          + 'Meta Business account.',
        bouton: null,
      },
    },
  },
  {
    cle: 'application_premiers_geles',
    categorie: 'service',
    aide: LIGNES_AIDE.application,
    nom: 'Premiers messages de l’application suspendus',
    quand: 'WhatsApp refuse un message écrit en premier par le numéro de l’application WhatsApp Business relié à l’espace.',
    variables: { numero: NUMERO_APPLICATION },
    textes: {
      fr: {
        sujet: 'WhatsApp a refusé un message de votre numéro',
        corps: 'Bonjour,\n\nWhatsApp a refusé un premier message du numéro {{numero}}, relié à l’espace {{espace}} par '
          + 'l’application WhatsApp Business. Les premiers messages de ce numéro (Shopify, votre IA, l’API) sont suspendus '
          + 'pendant 72 heures.\n\nLes réponses aux clients qui vous écrivent continuent de partir.',
        bouton: null,
      },
      en: {
        sujet: 'WhatsApp refused a message from your number',
        corps: 'Hello,\n\nWhatsApp refused a first message from the number {{numero}}, linked to the {{espace}} workspace '
          + 'through the WhatsApp Business app. The first messages of this number (Shopify, your AI, the API) are suspended '
          + 'for 72 hours.\n\nReplies to customers who write to you keep going out.',
        bouton: null,
      },
    },
  },
  {
    cle: 'application_appareil_retire',
    categorie: 'service',
    aide: LIGNES_AIDE.application,
    nom: 'Numéro de l’application délié depuis le téléphone',
    quand: 'L’appareil Messaging Me est retiré depuis le téléphone (Appareils connectés de WhatsApp Business).',
    variables: { numero: NUMERO_APPLICATION },
    textes: {
      fr: {
        sujet: 'Votre numéro WhatsApp n’est plus relié',
        corps: 'Bonjour,\n\nLe numéro {{numero}} n’est plus relié à l’espace {{espace}} : l’appareil Messaging Me a été retiré '
          + 'depuis le téléphone (WhatsApp Business, Appareils connectés). Plus aucun message ne part ni n’arrive par '
          + 'Messaging Me.\n\nPour le relier de nouveau, demandez à votre IA un nouveau lien de connexion : il '
          + 'suffit de scanner le QR code.',
        bouton: null,
      },
      en: {
        sujet: 'Your WhatsApp number is no longer linked',
        corps: 'Hello,\n\nThe number {{numero}} is no longer linked to the {{espace}} workspace: the Messaging Me device was '
          + 'removed from the phone (WhatsApp Business, Linked devices). No message goes out or comes in through Messaging Me '
          + 'anymore.\n\nTo link it again, ask your AI for a new connection link: scanning the QR code is all '
          + 'it takes.',
        bouton: null,
      },
    },
  },
  {
    cle: 'application_en_sommeil',
    categorie: 'service',
    aide: LIGNES_AIDE.application,
    nom: 'Numéro de l’application en sommeil',
    quand: 'Un compte de l’application WhatsApp Business relié n’a reçu ni envoyé aucun message depuis le délai réglé (30 jours par défaut).',
    variables: {
      numero: NUMERO_APPLICATION,
      jours: { description: 'Le nombre de jours sans message qui endort la connexion', forme: 'texte', exemple: '30' },
    },
    textes: {
      fr: {
        sujet: 'Votre numéro WhatsApp est en sommeil',
        corps: 'Bonjour,\n\nLe numéro {{numero}}, relié à l’espace {{espace}} par l’application WhatsApp Business, n’a reçu ni '
          + 'envoyé aucun message depuis {{jours}} jours : sa connexion est mise en sommeil. Tant qu’il dort, les messages '
          + 'qu’il reçoit n’arrivent pas dans Messaging Me.\n\nPour le réveiller, demandez à votre IA un '
          + 'nouveau lien de connexion.',
        bouton: null,
      },
      en: {
        sujet: 'Your WhatsApp number is asleep',
        corps: 'Hello,\n\nThe number {{numero}}, linked to the {{espace}} workspace through the WhatsApp Business app, has '
          + 'neither received nor sent any message for {{jours}} days: its connection has been put to sleep. While it sleeps, '
          + 'the messages it receives do not reach Messaging Me.\n\nTo wake it up, ask your AI for a new '
          + 'connection link.',
        bouton: null,
      },
    },
  },
  /**
   * LE SUIVI APRÈS SÉANCE (CSM virtuel, lot 6, livraison 6.3 ; plan `docs/superpowers/plans/2026-12-17-csm-lot6-3-email.md`).
   * À la conclusion d'un constat, un seul de ces quatre e-mails, à l'administrateur qui avait cliqué la mise en ligne (aux
   * administrateurs s'il ne l'est plus), une fois par constat (`emailDuSuivi`, `src/csm/suivi/email.ts`). Les défauts ne
   * portent aucune donnée de contact (`texteDesDefauts`).
   */
  {
    cle: 'suivi_correction_prete',
    categorie: 'service',
    nom: 'Suivi après séance : une correction attend le clic',
    quand: 'Le suivi d’une mise en ligne faite par la page du oui (J+1, puis J+7) relève un défaut, et le CSM de la console en prépare seul la correction. À l’administrateur qui avait cliqué, une fois par constat.',
    variables: {
      defauts: DEFAUTS_DU_SUIVI,
      lien_correction: { description: 'La page du oui de la correction, espace compris', forme: 'lien', exemple: 'https://console.messagingme.app/mise-en-ligne?id=00000000-0000-0000-0000-000000000000&e=00000000-0000-0000-0000-000000000001' },
      expire_le: { description: 'L’heure où le bouton de la correction expire, relue en base', forme: 'date_heure', exemple: '2026-12-18T14:30:00.000Z' },
    },
    textes: {
      fr: {
        sujet: 'Une correction attend votre clic dans l’espace {{espace}}',
        corps: 'Bonjour,\n\nAprès une mise en ligne dans l’espace {{espace}}, notre suivi a relevé ce qui ne fonctionne pas comme '
          + 'prévu :\n\n{{defauts}}\n\nLe CSM de la console a préparé une correction. Rien ne change tant que vous n’avez pas '
          + 'cliqué : ouvrez « Voir la correction », relisez ce qu’elle fait, puis cliquez sur le bouton de la page.\n\nCe bouton '
          + 'reste valable jusqu’au {{expire_le}}. Passé ce délai, demandez de nouveau la correction au CSM de la console.',
        bouton: { libelle: 'Voir la correction', lien: '{{lien_correction}}' },
      },
      en: {
        sujet: 'A fix is waiting for your click in the {{espace}} workspace',
        corps: 'Hello,\n\nAfter a go-live in the {{espace}} workspace, our follow-up found what does not work as planned:\n\n'
          + '{{defauts}}\n\nThe console’s AI assistant has prepared a fix. Nothing changes until you click: open “See the fix”, '
          + 'read what it does, then click the button on the page.\n\nThat button stays valid until {{expire_le}}. After that, '
          + 'ask the console’s AI assistant for the fix again.',
        bouton: { libelle: 'See the fix', lien: '{{lien_correction}}' },
      },
    },
  },
  {
    cle: 'suivi_sans_credit',
    categorie: 'service',
    nom: 'Suivi après séance : pas de correction, crédit IA épuisé',
    quand: 'Le suivi d’une mise en ligne faite par la page du oui relève un défaut, et le CSM de la console ne peut pas en préparer la correction : le crédit IA de l’espace est épuisé. À l’administrateur qui avait cliqué, une fois par constat.',
    variables: {
      defauts: DEFAUTS_DU_SUIVI,
      lien_credit: { description: 'La page Crédit IA de la console', forme: 'lien', exemple: 'https://console.messagingme.app/parametres/credit' },
    },
    textes: {
      fr: {
        sujet: 'Une correction n’a pas pu être préparée : crédit IA épuisé',
        corps: 'Bonjour,\n\nAprès une mise en ligne dans l’espace {{espace}}, notre suivi a relevé ce qui ne fonctionne pas comme '
          + 'prévu :\n\n{{defauts}}\n\nLe CSM de la console n’a pas pu préparer la correction : le crédit IA de l’espace est '
          + 'épuisé. Rechargez-le avec « Recharger le crédit IA », puis demandez la correction au CSM de la console (« Aide », '
          + 'puis « Me faire accompagner », en haut à droite de chaque écran).',
        bouton: { libelle: 'Recharger le crédit IA', lien: '{{lien_credit}}' },
      },
      en: {
        sujet: 'A fix could not be prepared: AI credit used up',
        corps: 'Hello,\n\nAfter a go-live in the {{espace}} workspace, our follow-up found what does not work as planned:\n\n'
          + '{{defauts}}\n\nThe console’s AI assistant could not prepare the fix: the workspace’s AI credit is used up. Top it '
          + 'up with “Top up AI credit”, then ask the console’s AI assistant for the fix (“Help”, then “Get guided”, at the top right of '
          + 'every screen).',
        bouton: { libelle: 'Top up AI credit', lien: '{{lien_credit}}' },
      },
    },
  },
  {
    cle: 'suivi_sans_correction',
    categorie: 'service',
    nom: 'Suivi après séance : pas de correction, à reprendre',
    quand: 'Le suivi d’une mise en ligne faite par la page du oui relève un défaut, et le CSM de la console ne peut pas en préparer seul la correction (une autre cause que le crédit IA ou une formule Free). À l’administrateur qui avait cliqué, ou aux administrateurs s’il ne l’est plus, une fois par constat ; un J+7 qui ne redit que les défauts déjà dits au J+1 n’envoie rien.',
    variables: { defauts: DEFAUTS_DU_SUIVI, lien_console: LIEN_CONSOLE },
    textes: {
      fr: {
        sujet: 'Une correction à reprendre dans l’espace {{espace}}',
        corps: 'Bonjour,\n\nAprès une mise en ligne dans l’espace {{espace}}, notre suivi a relevé ce qui ne fonctionne pas comme '
          + 'prévu :\n\n{{defauts}}\n\nLe CSM de la console n’a pas pu préparer la correction seul. Reprenez-la dans la console '
          + 'avec lui (« Aide », puis « Me faire accompagner », en haut à droite de chaque écran), ou demandez-la à votre IA.',
        bouton: { libelle: 'Ouvrir la console', lien: '{{lien_console}}' },
      },
      en: {
        sujet: 'A fix to pick up in the {{espace}} workspace',
        corps: 'Hello,\n\nAfter a go-live in the {{espace}} workspace, our follow-up found what does not work as planned:\n\n'
          + '{{defauts}}\n\nThe console’s AI assistant could not prepare the fix on its own. Pick it up in the console with '
          + 'the assistant (“Help”, then “Get guided”, at the top right of every screen), or ask your AI.',
        bouton: { libelle: 'Open the console', lien: '{{lien_console}}' },
      },
    },
  },
  {
    // La Free n'a pas de console (son accueil lui dit que tout se fait depuis Claude Code) : ni console ni bouton ici.
    cle: 'suivi_sans_correction_claude',
    categorie: 'service',
    nom: 'Suivi après séance : pas de correction, à demander à votre IA (formule Free)',
    quand: 'Le suivi d’une mise en ligne faite par la page du oui relève un défaut dans un espace en formule Free, qui n’a ni console ni CSM : la correction se demande à son IA. À l’administrateur qui avait cliqué, une fois par constat ; un J+7 qui ne redit que les défauts déjà dits au J+1 n’envoie rien.',
    variables: { defauts: DEFAUTS_DU_SUIVI },
    textes: {
      fr: {
        sujet: 'Une correction à demander à votre IA dans l’espace {{espace}}',
        corps: 'Bonjour,\n\nAprès une mise en ligne dans l’espace {{espace}}, notre suivi a relevé ce qui ne fonctionne pas comme '
          + 'prévu :\n\n{{defauts}}\n\nDemandez la correction à votre IA : elle la préparera avec vous, et vous la mettrez en ligne '
          + 'd’un clic.',
        bouton: null,
      },
      en: {
        sujet: 'A fix to ask your AI for in the {{espace}} workspace',
        corps: 'Hello,\n\nAfter a go-live in the {{espace}} workspace, our follow-up found what does not work as planned:\n\n'
          + '{{defauts}}\n\nAsk your AI for the fix: it will prepare it with you, and you will put it live in one click.',
        bouton: null,
      },
    },
  },
] as const satisfies readonly ModeleEmail[];

export type CleEmail = (typeof CATALOGUE)[number]['cle'];

/** Les versions de « une conversation attend » : le plafond du jour les compte ensemble (`transfertsDuJour`). */
export const CLES_TRANSFERT = ['transfert_equipe', 'transfert_equipe_free', 'transfert_equipe_site'] as const satisfies readonly CleEmail[];

const PAR_CLE: ReadonlyMap<string, ModeleEmail> = new Map(CATALOGUE.map((m) => [m.cle, m]));

/** Le modèle d'une clé, ou `null` : une clé lue en base ou dans une adresse n'est pas forcément du catalogue. */
export function modeleDe(cle: string): ModeleEmail | null {
  return PAR_CLE.get(cle) ?? null;
}

/** Les variables qu'un modèle permet : les siennes et les communes. */
export function variablesDe(m: ModeleEmail): Readonly<Record<string, Variable>> {
  return { ...VARIABLES_COMMUNES, ...m.variables };
}

/** Les noms cités par un texte (`{{nom}}`), dans l'ordre, sans doublon. */
export function variablesCitees(texte: TexteEmail): string[] {
  const vus = new Set<string>();
  for (const morceau of [texte.sujet, texte.corps, texte.bouton?.libelle ?? '', texte.bouton?.lien ?? '']) {
    for (const m of morceau.matchAll(/\{\{\s*([^{}\s]+)\s*\}\}/g)) vus.add(m[1]!);
  }
  return [...vus];
}

/** Les variables citées qu'un modèle ne connaît pas. Vide = le texte est enregistrable. */
export function variablesInconnues(m: ModeleEmail, texte: TexteEmail): string[] {
  const permises = variablesDe(m);
  return variablesCitees(texte).filter((v) => !Object.hasOwn(permises, v));
}
