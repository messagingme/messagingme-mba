/**
 * LES QUESTIONS DU NUMÉRO DANS LA CONSOLE (2026-10-30, plan `docs/superpowers/plans/2026-10-30-tunnel-numero-console-plugin.md`) :
 * celles du tunnel de la vitrine (`scripts/vitrine/tunnel-textes.ts`, l'arbre de Julien), à partir de la deuxième, car
 * l'espace a déjà son offre. `tests/questions-numero-vitrine.test.ts` les tient égales à la vitrine, au mot près. La page
 * du lien (`/brancher`) les pose aussi, quelle que soit l'IA qui l'a donné : aucune IA ni skill ne les pose plus elle-même.
 * Plus aucune voie par QR code.
 */
import { AIDE_COMPTE_META_BUSINESS, AIDE_PAYER_META } from './partage/aide-connexion';
import { TARIFS_HT, type Devise } from './partage/devises';

type Texte = { readonly fr: string; readonly en: string };

/** Où vérifier qu'on a un compte Meta Business : la console en fait un lien, la vitrine aussi. */
export const META_BUSINESS_URL = 'https://business.facebook.com/';

/**
 * LA PREMIÈRE QUESTION, LA FORMULE (lot 3b, Julien, 2026-11-09 : le premier écran d'un espace neuf « commence par les
 * quatre cartes de la vitrine », l'essai du Pro « bien visible »). La question, son aide et les quatre cartes, aux mots de
 * la vitrine (`scripts/vitrine/tunnel-textes.ts`, `tests/questions-numero-vitrine.test.ts`) ; les prix sont ceux de la
 * grille, dans la devise de l'espace (`prixDeLaCarte`), et le test tient ceux de la vitrine égaux en euros. Les boutons, eux, sont ceux de la console (`ChoixOffre`).
 */
export const QUESTION_OFFRE = {
  texte: { fr: 'Quelle formule voulez-vous ?', en: 'Which plan do you want?' },
  /** Le lien vers la grille des formules de la vitrine (2026-11-13, à la place de « Vous pourrez en changer plus tard »). */
  precision: { fr: 'Pour comparer les formules', en: 'Compare the plans' },
  tarifs: { fr: 'https://app.messagingme.fr/tarifs/', en: 'https://app.messagingme.fr/en/pricing/' },
} as const satisfies Record<string, Texte>;

/** Les cinq formules d'un espace, dans l'ordre de la vitrine. */
export type FormuleChoisie = 'free' | 'solo' | 'pro' | 'business' | 'entreprise';

export const CARTES_OFFRE: ReadonlyArray<{
  readonly offre: FormuleChoisie; readonly libelle: Texte; readonly titre: Texte; readonly badge?: Texte;
  /** L'unité sous le prix, et une ligne au pied (Free : ce qu'il faut pour s'en servir), 2026-11-13. */
  readonly unite?: Texte; readonly note?: Texte;
  readonly plus: readonly Texte[]; readonly moins: readonly Texte[];
}> = [
  {
    offre: 'free', libelle: { fr: 'Free', en: 'Free' }, titre: { fr: 'Free', en: 'Free' },
    unite: { fr: 'sans limite de durée', en: 'with no time limit' },
    note: { fr: 'Se pilote depuis votre IA : Claude, Codex ou une autre', en: 'Run it from your AI: Claude, Codex or another' },
    plus: [], moins: [],
  },
  {
    // Le Solo (2026-12-17), entre la Free et le Pro ; la console ne le montre qu'en vente (`prixSolo`).
    offre: 'solo', libelle: { fr: 'Solo', en: 'Solo' }, titre: { fr: 'Solo', en: 'Solo' },
    // Son essai (2026-12-17), aux mots de la vitrine ; la console ne le montre qu'à un espace qui y a droit (`ChoixOffre`).
    badge: { fr: '7 jours d’essai gratuit', en: '7-day free trial' },
    unite: { fr: 'par mois', en: 'a month' },
    note: { fr: 'Pour un seul utilisateur', en: 'For a single user' },
    plus: [], moins: [],
  },
  {
    offre: 'pro', libelle: { fr: 'Pro', en: 'Pro' }, titre: { fr: 'Pro', en: 'Pro' },
    badge: { fr: '14 jours d’essai gratuit', en: '14-day free trial' },
    unite: { fr: 'par mois', en: 'a month' },
    plus: [], moins: [],
  },
  {
    offre: 'business', libelle: { fr: 'Business', en: 'Business' }, titre: { fr: 'Business', en: 'Business' },
    unite: { fr: 'par mois', en: 'a month' },
    plus: [], moins: [],
  },
  {
    offre: 'entreprise', libelle: { fr: 'Entreprise', en: 'Enterprise' }, titre: { fr: 'Entreprise', en: 'Enterprise' },
    plus: [], moins: [],
  },
];

/** Le prix en grand d'une carte, HT par mois et en centimes ; `null` : l'Entreprise, sur devis. */
export const prixDeLaCarte = (offre: FormuleChoisie, devise: Devise): number | null =>
  (offre === 'entreprise' ? null : offre === 'free' ? 0 : TARIFS_HT[devise][offre].mois);
export const SUR_DEVIS: Texte = { fr: 'Sur devis', en: 'On quote' };

/**
 * QUI PAIE META, juste après l'offre (révision du Crédit WhatsApp, lot B, textes validés par Julien le 2026-11-06) : deux
 * cartes, chaque bouton sous la sienne. La carte du moyen de paiement chez Meta (son libellé et ses deux liens, Julien,
 * 2026-11-09, lot 3a) mène à l'arbre du numéro ; la carte du Crédit WhatsApp est
 * grisée tant qu'il n'est pas en vente en ligne (en Free, il vient avec la formule Pro ; ailleurs, sur demande). Les mêmes
 * mots que la vitrine (`tests/questions-numero-vitrine.test.ts`) ; la console y ajoute l'état de l'espace (`QuiRegleMeta`).
 *
 * ⚠️ `carte.texte` et `grisee` sont les mots de la VITRINE, tenus égaux par le test de parité : la console dit ses
 * variantes validées (`QuiRegleMeta` : « Vous connectez votre numéro, et Meta vous facture vos modèles sur ce moyen de
 * paiement. », « Sur demande :
 * écrivez-nous depuis le Support. ») ; le titre, la question, sa précision et le texte du Crédit WhatsApp sont communs
 * (jaune 8 de la relecture du lot B).
 */
export const QUESTION_PAIEMENT = {
  texte: { fr: 'Quelle solution pour payer vos messages Meta ?', en: 'How do you want to pay for your Meta messages?' },
  // Une boutade, pas une icône (Julien, 2026-12-18 : « mets un emoji à la fin, c'est censé être une boutade ») : le même
  // clin d'œil que la vitrine, seul emoji de la console hors contenu, déclaré dans `tests/web-icones.test.ts`.
  precision: { fr: 'Eh oui, Meta facture chaque modèle que vous envoyez 💸', en: 'Yes, Meta bills each template you send 💸' },
  /** Ce qui reste gratuit, dit sous la boutade (Julien, 2026-12-18) : les envois faits depuis l'application. */
  gratuit: {
    fr: 'Si vous utilisez l’application WhatsApp Business, tous les envois que vous ferez depuis l’application continueront toutefois d’être gratuits.',
    en: 'If you use the WhatsApp Business app, everything you send from the app will still be free.',
  },
  carte: {
    titre: {
      fr: 'Je mettrai un moyen de paiement (Visa / Mastercard) sur mon compte Meta Business',
      en: 'I will add a payment method (Visa / Mastercard) to my Meta Business account',
    },
    texte: { fr: 'Meta vous facture vos modèles sur ce moyen de paiement.', en: 'Meta bills your templates to this payment method.' },
    /** Ses deux liens, les fiches de la vitrine (`AIDE_PAYER_META`, `AIDE_COMPTE_META_BUSINESS`). */
    liens: [
      { libelle: { fr: 'Pourquoi un moyen de paiement ?', en: 'Why a payment method?' }, href: AIDE_PAYER_META, fenetre: 'paiement' },
      { libelle: { fr: 'Qu’est-ce qu’un compte Meta Business ?', en: 'What is a Meta Business account?' }, href: AIDE_COMPTE_META_BUSINESS, fenetre: 'compte' },
    ],
  },
  credit: {
    titre: { fr: 'Ligne de crédit', en: 'Credit line' },
    /** `prix` : l'option (`ligneCredit`), écrite dans la devise de l'espace. */
    texte: (prix: string): Texte => ({
      fr: `Vous prépayez vos messages chez Messaging Me, sans carte chez Meta : ${prix} par numéro et par mois, avec la formule Pro ou Business.`,
      en: `You prepay your messages at Messaging Me, with no card at Meta: ${prix} per number per month, with the Pro or Business plan.`,
    }),
  },
  grisee: {
    free: { fr: 'Avec la formule Pro.', en: 'With the Pro plan.' },
    pro: { fr: 'Sur demande : écrivez-nous.', en: 'On request: write to us.' },
  },
} as const;

/**
 * « VOTRE NUMÉRO, OU LE NÔTRE ? » (Julien, 2026-11-10, lot 3v) : l'option du Crédit WhatsApp payée, le numéro passe par
 * la fenêtre du partenaire, le nôtre (le numéro fourni) comme le sien. Le sien, s'il sert déjà dans l'application
 * WhatsApp du téléphone, reçoit AVANT la fenêtre la phrase validée (`application`, précédée d'`ISSUE_API.garder`).
 * 🔴 Jamais « quitter l'application » : personne ne le comprend.
 */
export const QUESTION_LIGNE_NUMERO = {
  texte: { fr: 'Votre numéro, ou le nôtre ?', en: 'Your number, or ours?' },
  // Les réponses disent ce que la personne a ou n'a pas (Julien, 2026-11-13) : « Le mien » / « Le vôtre » ne se
  // comprenaient pas sous la carte. Les clés restent `mien` et `notre` (attributs de test, état de la carte).
  mien: { fr: 'J’utilise un numéro existant', en: 'I’ll use an existing number' },
  notre: { fr: 'J’ai besoin d’un numéro', en: 'I need a number' },
  // Le titre de la carte chez Meta s'y cite tel quel : il se lit dans `QUESTION_PAIEMENT`, jamais recopié (jaune 5 de la
  // relecture du lot 3v).
  application: {
    fr: `Avec la ligne de crédit, il n’y marchera plus : vos clients vous écriront dans Messaging Me, et vous leur répondrez là (la console ou votre IA). Pour garder l’application : « ${QUESTION_PAIEMENT.carte.titre.fr} », ou un numéro de chez nous.`,
    en: `With the credit line, it will no longer work there: your customers will write to you in Messaging Me, and you will reply there (the console or your AI). To keep the app: “${QUESTION_PAIEMENT.carte.titre.en}”, or a number from us.`,
  },
  /**
   * La même, sur la page du lien (`NumeroExistantParLaLigne`) : ni la carte de la question du paiement, ni toujours un numéro
   * fourni n'y sont proposés. Garder l'application y est un choix de la console.
   */
  applicationParLeLien: {
    fr: 'Avec la ligne de crédit, il n’y marchera plus : vos clients vous écriront dans Messaging Me, et vous leur répondrez là (la console ou votre IA). Pour garder l’application, Meta se règle par carte : ce choix se fait dans la console, page Connecter WhatsApp.',
    en: 'With the credit line, it will no longer work there: your customers will write to you in Messaging Me, and you will reply there (the console or your AI). To keep the app, Meta is paid by card: this choice is made in the console, on the Connect WhatsApp page.',
  },
} as const satisfies Record<string, Texte>;

// Les conditions de la fenêtre du partenaire vivent avec celles de la carte (lot 3v-2b) : le serveur MCP les lit aussi.
export { NUMERO_LIGNE_MIEN, PREREQUIS_LIGNE } from './partage/etapes-meta';

/** Les voies qui gardent l'application WhatsApp Business : le Crédit WhatsApp n'y est pas possible (spec, décision 8). */
export const NOTE_CARTE_APPLICATION: Texte = {
  fr: 'Vous payez Meta avec votre carte : la ligne de crédit n’est pas possible avec l’application.',
  en: 'You pay Meta with your card: the credit line is not possible with the app.',
};

/**
 * Au moment de payer l'option, quand tous les numéros de l'espace gardent l'application (décision 8) : la carte
 * « Crédit WhatsApp » (`QuiRegleMeta`) et l'onglet Crédit WhatsApp le disent pareil.
 */
export const AVERTISSEMENT_APPLICATION: Texte = {
  fr: 'Vos numéros connectés gardent l’application WhatsApp Business : ils restent payés par votre carte chez Meta, la ligne de crédit n’est pas possible avec l’application. L’option sert à connecter un nouveau numéro, sans l’application.',
  en: 'Your connected numbers keep the WhatsApp Business app: they stay paid by your card at Meta, the credit line is not possible with the app. The option is for connecting a new number, without the app.',
};

export const QUESTION_COMPTE = {
  texte: { fr: 'Avez-vous un compte Meta Business ?', en: 'Do you have a Meta Business account?' },
  precision: { fr: 'L’ancien Business Manager : le compte de votre entreprise chez Meta.', en: 'Formerly Business Manager: your business’s account at Meta.' },
  oui: { fr: 'Oui', en: 'Yes' },
  non: { fr: 'Non', en: 'No' },
  nsp: { fr: 'Je ne sais pas', en: 'I don’t know' },
  noteNon: { fr: 'Rien à préparer : la fenêtre de Meta vous le fera créer en chemin.', en: 'Nothing to prepare: Meta’s window will have you create it along the way.' },
  /** La note de « Je ne sais pas », coupée autour du lien vers business.facebook.com. */
  noteNsp: {
    avant: { fr: 'Pour le vérifier : ', en: 'To check: ' },
    apres: {
      fr: '. Si vous faites de la publicité sur Facebook ou Instagram, vous en avez sans doute un. Sinon, la fenêtre de Meta vous le fera créer en chemin.',
      en: '. If you advertise on Facebook or Instagram, you probably have one. Otherwise, Meta’s window will have you create it along the way.',
    },
  },
} as const satisfies Record<string, Texte | Record<string, Texte>>;

/**
 * Sans compte Meta Business (ou sans le savoir). « Oui » : qui utilise l'application y a un numéro, donc « Voulez-vous
 * utiliser ce numéro-là ? » (`QUESTION_MEME_NUMERO`, Julien, 2026-12-17) ; « Non » (lot 4 du 2026-11-17) : comment
 * utiliser WhatsApp (`QUESTION_DEPLOIEMENT`), l'application étant alors à installer. Son titre porte la bulle de
 * « WhatsApp Business » (`BULLE_WHATSAPP_BUSINESS`).
 */
export const QUESTION_APPLICATION = {
  texte: { fr: 'Utilisez-vous l’application WhatsApp Business ?', en: 'Do you use the WhatsApp Business app?' },
  precision: { fr: 'L’application des professionnels, distincte de WhatsApp.', en: 'The app for businesses, separate from WhatsApp.' },
  oui: { fr: 'Oui', en: 'Yes' },
  non: { fr: 'Non', en: 'No' },
} as const satisfies Record<string, Texte>;

/**
 * UNE CARTE D'UN CHOIX QUI ENGAGE (Julien, 2026-12-17, conception `docs/superpowers/specs/2026-12-17-tunnel-numero-accompagne-design.md`,
 * § 7.5) : ce qu'on gagne (`plus`, puces vertes), ce qu'on n'a pas (`moins`, puces grises), une ligne au pied, et la
 * réponse dessous (`libelle`). Elle remplace la ligne et la bulle « Ce que ça change », trop cachées pour un choix qui
 * engage. Les mêmes mots que les voies de la vitrine (`tests/questions-numero-vitrine.test.ts`), textes validés par Julien.
 */
export interface CarteChoix {
  readonly titre: Texte;
  readonly plus: readonly Texte[];
  readonly moins: readonly Texte[];
  readonly pied?: Texte;
  readonly libelle: Texte;
}

/**
 * Avec l'application, ou en la gardant, les clients voient le numéro et pas le nom de l'entreprise ; par l'API, le nom
 * (vérifié sur un téléphone par Julien, 2026-12-17, décision 8 de la conception).
 */
/** Par l'API, le nom de l'entreprise remplace le numéro (décision 8) : la puce qui ouvre « Ce que vos clients voient ». */
export const NOM_AFFICHE: Texte = { fr: 'Le nom de votre entreprise s’affiche à la place du numéro.', en: 'Your business name shows instead of the number.' };

export const NUMERO_VU: Texte = {
  fr: 'Vos clients voient votre numéro, pas le nom de votre entreprise.',
  en: 'Your customers see your number, not your business name.',
};

/**
 * LE CAS 4 (Julien, 2026-11-08, lot 3a) : l'application WhatsApp Business, mais pour un autre numéro. Oui, on la garde ;
 * Non (lot 4 du 2026-11-17) : un 2e compte dans l'application, ou l'API (`QUESTION_DEPLOIEMENT`, `DEPLOIEMENT_SECOND`) ?
 * Ses deux réponses en cartes à puces depuis le 2026-12-17 (`CARTES_MEME_NUMERO`).
 */
export const QUESTION_MEME_NUMERO = {
  texte: { fr: 'Voulez-vous utiliser ce numéro-là ?', en: 'Do you want to use that number?' },
  precision: { fr: 'Celui de votre application WhatsApp Business.', en: 'The one in your WhatsApp Business app.' },
  oui: { fr: 'Oui', en: 'Yes' },
  non: { fr: 'Non', en: 'No' },
} as const satisfies Record<string, Texte>;

/**
 * Une fois le numéro connecté sans ligne de crédit (Julien, 2026-12-17, sur l'écran de production) : le titre du rappel
 * (`RappelCarteMeta`), et pour un numéro qui garde l'application, ce qui y reste gratuit. Claude le dit avec les mêmes mots
 * (la skill de mise en service, `tests/questions-numero-vitrine.test.ts`).
 */
export const RAPPEL_CARTE = {
  titre: {
    fr: 'Ce qu’il vous reste à faire pour envoyer des messages via l’API : mettre un moyen de paiement',
    en: 'What is left to do to send messages through the API: add a payment method',
  },
  application: {
    fr: 'Les messages que vous envoyez depuis l’application WhatsApp Business restent gratuits.',
    en: 'The messages you send from the WhatsApp Business app stay free.',
  },
  /** Ce que la carte manquante bloque, en une phrase (Julien, 2026-12-17 : « arrête de baratiner »). */
  sansCarte: {
    fr: 'Sans carte Visa ou Mastercard chez Meta, vos modèles ne partent pas (vos réponses dans les 24 h, si).',
    en: 'Without a Visa or Mastercard card at Meta, your templates don’t go out (your replies within 24 hours do).',
  },
  /** Le bouton, aux mots de Julien : il ouvre le Gestionnaire WhatsApp de Meta (`GESTIONNAIRE_WHATSAPP`). */
  bouton: { fr: 'Mettre un moyen de paiement', en: 'Add a payment method' },
  /** La suite chez Meta, en une ligne, aux libellés de ses écrans (`ETAPES_CARTE_META`, relus le 2026-10-13). */
  chemin: {
    fr: 'Chez Meta : ⋮ sur votre compte WhatsApp, « Gérer les paramètres du compte », « Paramètres de paiement », puis « Ajouter un moyen de paiement ».',
    en: 'At Meta: ⋮ on your WhatsApp account, “Manage account settings”, “Payment settings”, then “Add payment method”.',
  },
} as const satisfies Record<string, Texte>;

/** Les deux cartes de « Voulez-vous utiliser ce numéro-là ? » (Julien, 2026-12-17) : la réponse reste « Oui » ou « Non ». */
export const CARTES_MEME_NUMERO = {
  oui: {
    titre: { fr: 'Oui, ce numéro-là', en: 'Yes, that number' },
    plus: [
      { fr: 'Vous continuez à parler à vos clients depuis l’application WhatsApp Business.', en: 'You keep talking to your customers from the WhatsApp Business app.' },
      { fr: 'Vous automatisez aussi vos messages (envois et réponses) avec Messaging Me.', en: 'You also automate your messages (sending and replies) with Messaging Me.' },
    ],
    moins: [NUMERO_VU],
    pied: {
      fr: 'Messaging Me relie votre numéro de l’application à l’API officielle de WhatsApp, par la coexistence de Meta.',
      en: 'Messaging Me connects your app number to the official WhatsApp API, through Meta’s coexistence.',
    },
    libelle: QUESTION_MEME_NUMERO.oui,
  },
  non: {
    titre: { fr: 'Non, un autre numéro', en: 'No, another number' },
    plus: [],
    moins: [],
    pied: { fr: 'Vous choisirez ensuite : un 2e compte dans l’application, ou l’API officielle.', en: 'You will then choose: a 2nd account in the app, or the official API.' },
    libelle: QUESTION_MEME_NUMERO.non,
  },
} as const satisfies Record<'oui' | 'non', CarteChoix>;

/**
 * COMMENT VOULEZ-VOUS UTILISER WHATSAPP ? (Julien, 2026-11-17, lot 4) L'application WhatsApp Business ou l'API officielle,
 * en deux cartes à puces depuis le 2026-12-17 (les faits de la bulle d'avant restent dans la fiche de l'application
 * gardée). Posée à deux endroits : sans l'application (la choisir, c'est l'installer d'abord, `NOTE_INSTALLER_APPLICATION`),
 * et pour un autre numéro que le sien (`DEPLOIEMENT_SECOND`, un 2e compte). L'application mène ensuite à
 * `QUESTION_FOURNIR`, l'API à `QUESTION_NUMERO`. Les mêmes mots que les cartes de la vitrine (`tests/questions-numero-vitrine.test.ts`).
 */
export const QUESTION_DEPLOIEMENT = {
  texte: { fr: 'Comment voulez-vous utiliser WhatsApp ?', en: 'How do you want to use WhatsApp?' },
  precision: { fr: 'Deux façons de relier votre numéro à Messaging Me.', en: 'Two ways to connect your number to Messaging Me.' },
  application: {
    titre: { fr: 'Avec l’application WhatsApp Business', en: 'With the WhatsApp Business app' },
    plus: [
      { fr: 'Vous utilisez l’application au quotidien pour répondre et envoyer vos messages.', en: 'You use the app every day to reply and send your messages.' },
      { fr: 'Vous automatisez aussi vos envois et vos réponses avec Messaging Me.', en: 'You also automate your sending and replies with Messaging Me.' },
    ],
    moins: [NUMERO_VU],
    libelle: { fr: 'Avec l’application', en: 'With the app' },
  },
  api: {
    titre: { fr: 'Directement par l’API officielle', en: 'Directly through the official API' },
    plus: [
      { fr: 'Toutes vos réponses et vos envois se font dans Messaging Me.', en: 'All your replies and sends happen in Messaging Me.' },
      NOM_AFFICHE,
    ],
    moins: [{ fr: 'Pas d’application pour répondre depuis votre téléphone.', en: 'No app to reply from your phone.' }],
    libelle: { fr: 'Par l’API', en: 'Through the API' },
  },
} as const satisfies { texte: Texte; precision: Texte; application: CarteChoix; api: CarteChoix };

/** Sans l'application, la choisir, c'est d'abord l'installer (Julien, 2026-11-17, lot 4) : sous la question, ses magasins. */
export const NOTE_INSTALLER_APPLICATION: Texte = {
  fr: 'Installez d’abord WhatsApp Business sur votre téléphone : elle est gratuite.',
  en: 'First install WhatsApp Business on your phone: it is free.',
};

/**
 * Pour un autre numéro que celui de son application (Julien, 2026-11-17, lot 4) : un 2e compte dans la même application,
 * qui en porte deux au plus, le pied de sa carte. Le reste de la carte est celui de `QUESTION_DEPLOIEMENT.application`.
 */
export const DEPLOIEMENT_SECOND: CarteChoix = {
  ...QUESTION_DEPLOIEMENT.application,
  titre: { fr: 'Un 2e compte dans l’application WhatsApp Business', en: 'A 2nd account in the WhatsApp Business app' },
  pied: { fr: 'Une application WhatsApp Business porte deux comptes au plus.', en: 'A WhatsApp Business app holds two accounts at most.' },
};

/**
 * La bulle de « WhatsApp Business », au titre de `QUESTION_APPLICATION` (Julien, 2026-11-17, lot 4) : ce qu'est
 * l'application, avec son logo (`LOGO_WHATSAPP_BUSINESS`) et ses magasins.
 */
export const BULLE_WHATSAPP_BUSINESS = {
  terme: { fr: 'WhatsApp Business', en: 'WhatsApp Business' },
  texte: {
    fr: 'L’application WhatsApp des professionnels, gratuite : son logo est la bulle verte de WhatsApp, marquée d’un +. Elle est distincte de WhatsApp, l’application ordinaire.',
    en: 'WhatsApp’s app for businesses, free: its logo is WhatsApp’s green bubble, marked with a +. It is separate from WhatsApp, the regular app.',
  },
} as const satisfies Record<string, Texte>;
/** Le logo de l'application WhatsApp Business, celui de la vitrine (`site/img/logos/whatsapp-business.png`, la bulle et son +, comme sur Android : Julien, 2026-12-17). */
export const LOGO_WHATSAPP_BUSINESS = '/logos/whatsapp-business.png';

/**
 * LES ÉTAPES À VENIR DU NUMÉRO FOURNI (Julien, 2026-11-17, lot 4) : sous son paiement, la première en cours et les
 * suivantes grisées, pour voir qu'après le paiement viennent le numéro et la fenêtre de Meta.
 */
export const ETAPES_A_VENIR = {
  payer: { fr: 'Payer le numéro', en: 'Pay for the number' },
  obtenir: { fr: 'Obtenir le numéro', en: 'Get the number' },
  api: [
    { fr: 'Votre numéro s’affiche, et son code quand Meta l’appelle', en: 'Your number shows, and its code when Meta calls it' },
    { fr: 'La fenêtre de Meta : vous y saisissez le numéro et le code', en: 'Meta’s window: you enter the number and the code' },
  ],
  application: [
    { fr: 'Vous l’ajoutez dans l’application : son code s’affiche ici', en: 'You add it in the app: its code shows here' },
    { fr: 'La fenêtre de Meta garde votre application', en: 'Meta’s window keeps your app' },
  ],
} as const;

/**
 * UN NUMÉRO DE CHEZ NOUS, RELIÉ PAR LA FENÊTRE DE META (mode `fourni`) : le titre et la première phrase de l'issue
 * `fourni` de la vitrine (Julien, 2026-11-12 : sans compte Meta Business, ni application, ni numéro ; la fenêtre de Meta
 * crée le compte en chemin).
 */
export const ISSUE_FOURNI = {
  titre: { fr: 'Un numéro de chez nous, relié par Meta', en: 'A number from us, connected through Meta' },
  texte: {
    fr: 'Nous vous fournissons un numéro dédié : la fenêtre de Meta le relie à l’API officielle de WhatsApp, il envoie vos messages, et votre agent IA répond.',
    en: 'We provide a dedicated number: Meta’s window connects it to the official WhatsApp API, it sends your messages, and your AI agent answers.',
  },
} as const satisfies Record<string, Texte>;

/**
 * FAUT-IL FOURNIR UN NUMÉRO ? (Julien, 2026-11-17, lot 3) Après le choix de l'application (`QUESTION_DEPLOIEMENT`, lot 4) :
 * Oui, un numéro de chez nous mis DANS l'application (`ISSUE_FOURNI_APPLICATION`, mode `fourni_application`) ; Non, un
 * numéro à soi qu'on y installe (`ISSUE_INSTALLER`). Dans les deux cas, la fenêtre de Meta garde ensuite l'application.
 */
/**
 * Les deux réponses de « Souhaitez-vous qu'on vous fournisse un numéro ? », sur l'application comme sur l'API (Julien,
 * 2026-12-17 : « on sait pas si vraiment on propose de fournir ou pas un numéro », des réponses qui disent ce qu'elles
 * font).
 */
const FOURNIR_OUI: Texte = { fr: 'Oui, Messaging Me fournit un numéro', en: 'Yes, Messaging Me provides a number' };
const FOURNIR_NON: Texte = { fr: 'Non merci, je fournis moi-même un numéro', en: 'No thanks, I provide my own number' };

export const QUESTION_FOURNIR = {
  texte: { fr: 'Souhaitez-vous qu’on vous fournisse un numéro ?', en: 'Would you like us to provide a number?' },
  precision: { fr: 'Un numéro britannique dédié, que vous mettez dans votre application WhatsApp Business.', en: 'A dedicated UK number, which you put in your WhatsApp Business app.' },
  oui: FOURNIR_OUI,
  non: FOURNIR_NON,
} as const satisfies Record<string, Texte>;

/** La suite commune des deux issues qui gardent l'application après y avoir mis un numéro (la vitrine, `relierEnGardant`). */
export const RELIER_EN_GARDANT: Texte = {
  fr: 'Puis, une fois cette opération faite, appuyez sur le bouton « Ouvrir la fenêtre de Meta », qui relie ainsi votre application à Messaging Me. Vous gardez donc votre numéro : vous répondez depuis votre téléphone, et vos confirmations, rappels, relances et tous vos messages automatiques partent de Messaging Me.',
  en: 'Then, once this is done, press the “Open the Meta window” button, which connects your app to Messaging Me. You keep your number: you reply from your phone, and your confirmations, reminders, follow-ups and all your automatic messages go out from Messaging Me.',
};

/** Le numéro de chez nous mis DANS l'application : le titre et les deux premières phrases de l'issue de la vitrine. */
export const ISSUE_FOURNI_APPLICATION = {
  titre: { fr: 'Un numéro de chez nous, dans votre application WhatsApp Business', en: 'A number from us, in your WhatsApp Business app' },
  texte: {
    fr: 'Nous vous fournissons un numéro dédié. Vous l’ajoutez dans votre application WhatsApp Business : le code de vérification s’affiche sur la page de connexion.',
    en: 'We provide a dedicated number. You add it in your WhatsApp Business app: the verification code shows on the connection page.',
  },
  suite: RELIER_EN_GARDANT,
} as const satisfies Record<string, Texte>;

/**
 * LE PRIX DU NUMÉRO FOURNI, SELON LA FORMULE (Julien, 2026-11-17, lot 5 : « quand tu as choisi le Pro, ne pas parler du
 * Free »). La vitrine le montre sous la formule choisie (le `prix` de ses issues), la console selon l'espace : inclus,
 * en essai du Pro, ou Free. `free` et `pro`, les mêmes mots que la vitrine (`tests/questions-numero-vitrine.test.ts`).
 * Les prix arrivent écrits, dans la devise de l'espace : le numéro, puis la formule Pro au mois et à l'année.
 */
export const PRIX_NUMERO_FOURNI = {
  free: (numero: string): Texte => ({
    fr: `Ce numéro coûte ${numero} par mois en formule Free, et il est inclus en formule Pro.`,
    en: `This number costs ${numero} a month with the Free plan, and is included in Pro.`,
  }),
  pro: (numero: string, mois: string, an: string): Texte => ({
    fr: `Pendant les 14 jours d’essai de la formule Pro, ce numéro se paie ${numero}, déduits de votre première facture de formule Pro (${mois} par mois, ou ${an} à l’année). Sans formule Pro au bout de l’essai, ces ${numero} ne vous sont pas remboursés.`,
    en: `During the 14-day Pro trial, this number costs ${numero}, deducted from your first Pro plan invoice (${mois} a month, or ${an} a year). Without the Pro plan at the end of the trial, these ${numero} are not refunded.`,
  }),
  inclus: { fr: 'Inclus dans votre offre : rien à payer.', en: 'Included in your plan: nothing to pay.' },
} as const;

/**
 * Un numéro à soi installé dans l'application, puis gardée : le titre de l'issue de la vitrine, et un avertissement d'une
 * ligne (Julien, 2026-12-17 : « c'est du blabla long à lire, mets un point d'exclamation, et puis c'est tout »).
 */
export const ISSUE_INSTALLER = {
  titre: { fr: 'Mettez un numéro à vous dans l’application', en: 'Put a number of yours in the app' },
  texte: {
    fr: 'Avant d’appuyer sur « Ouvrir la fenêtre de Meta », assurez-vous que votre numéro est enregistré sur votre application WhatsApp Business.',
    en: 'Before pressing “Open the Meta window”, make sure your number is registered in your WhatsApp Business app.',
  },
} as const satisfies Record<string, Texte>;

/**
 * Le bloc qui garde l'application, dans la console (Julien, 2026-12-17 : « garde juste, si le mec n'a pas de compte Meta,
 * qu'il se crée en chemin ; et dans tous les cas, saisissez votre numéro, puis suivez les écrans »). Claude garde ses
 * phrases (`COEXISTENCE_PHRASES`), qu'il dit de vive voix.
 */
export const GARDER_APPLICATION_COURT = {
  sansCompte: {
    fr: 'Pas encore de compte Meta Business ? La fenêtre de Meta permettra de le créer en chemin.',
    en: 'No Meta Business account yet? Meta’s window will let you create it along the way.',
  },
  numero: {
    fr: 'Saisissez votre numéro dans « Saisir un nouveau numéro de téléphone », puis suivez les écrans.',
    en: 'Enter your number under “Enter a new phone number”, then follow the screens.',
  },
  /** Sur un ordinateur seulement (2026-12-22) : le code QR se scanne du téléphone, et on le découvrait dans la fenêtre. */
  aPortee: {
    fr: 'Gardez à portée de main votre téléphone avec WhatsApp Business (vous y scannerez un code QR) et votre accès Facebook.',
    en: 'Keep your phone with WhatsApp Business at hand (you will scan a QR code with it), and your Facebook login.',
  },
  /** À la suite, sur un ordinateur (Julien, 2026-12-29) : après le code, WhatsApp renvoie vers nous, avant la fin chez Meta. */
  apresLeCode: {
    fr: 'Après le code QR, WhatsApp vous dira de finir dans Messaging Me. Revenez d’abord sur la fenêtre de Meta et allez jusqu’au bout : votre numéro s’affichera ensuite ici, connecté.',
    en: 'After the QR code, WhatsApp will tell you to finish in Messaging Me. Go back to Meta’s window first and go through to the end: your number will then appear here, connected.',
  },
  /** La même chez le client d'une agence, où notre nom ne paraît pas. */
  apresLeCodeSansNom: {
    fr: 'Après le code QR, WhatsApp vous dira de finir ailleurs. Revenez d’abord sur la fenêtre de Meta et allez jusqu’au bout : votre numéro s’affichera ensuite ici, connecté.',
    en: 'After the QR code, WhatsApp will tell you to finish elsewhere. Go back to Meta’s window first and go through to the end: your number will then appear here, connected.',
  },
} as const satisfies Record<string, Texte>;

/** WHATSAPP ORDINAIRE (lot 3a) : la phrase vit dans la source partagée, que lisent aussi la 3e condition chez Meta et Claude. */
export { WHATSAPP_ORDINAIRE } from './partage/etapes-meta';

/**
 * Les fiches officielles de WhatsApp Business, sous la phrase de WhatsApp ordinaire (on l'installe sur le même téléphone
 * pour reprendre le numéro), celles de l'issue `garder` de la vitrine (`MAGASINS`), avec leur icône (`@/lib/icones`).
 */
export const MAGASINS_APPLICATION = [
  { libelle: { fr: 'App Store (iPhone)', en: 'App Store (iPhone)' }, href: 'https://apps.apple.com/app/whatsapp-business/id1386412985', icone: 'appstore' },
  { libelle: { fr: 'Google Play (Android)', en: 'Google Play (Android)' }, href: 'https://play.google.com/store/apps/details?id=com.whatsapp.w4b', icone: 'googleplay' },
] as const;

/**
 * Après le choix de l'API (`QUESTION_DEPLOIEMENT`, Julien, 2026-11-17, lot 4), la même question que sur l'application
 * depuis le 2026-12-17 (Julien : « on sait pas si vraiment on propose de fournir ou pas un numéro ») : Oui, un numéro de
 * chez nous relié par la fenêtre de Meta (`ISSUE_FOURNI`) ; Non, le sien, en numéro API. La réponse `oui` veut donc dire
 * « fournissez-moi » ; avant ce jour elle voulait dire « j'ai le mien » (la mémoire de l'onglet est passée en version 2).
 */
export const QUESTION_NUMERO = {
  texte: QUESTION_FOURNIR.texte,
  precision: { fr: 'Un numéro britannique dédié, relié à l’API officielle de WhatsApp.', en: 'A dedicated UK number, connected to the official WhatsApp API.' },
  oui: FOURNIR_OUI,
  non: FOURNIR_NON,
} as const satisfies Record<string, Texte>;

/**
 * Avec un compte Meta Business, ou sans l'application avec un numéro : le numéro API, et la ligne qui rappelle qu'on
 * peut garder son application (WhatsApp ordinaire y passe d'abord).
 */
export const ISSUE_API = {
  titre: { fr: 'Votre numéro API', en: 'Your API number' },
  garder: { fr: 'Votre numéro sert déjà dans WhatsApp ou dans l’application WhatsApp Business ?', en: 'Is your number already used in WhatsApp or in the WhatsApp Business app?' },
  lien: { fr: 'Vous pouvez le garder', en: 'You can keep it' },
} as const satisfies Record<string, Texte>;

/**
 * Après « Non merci, je fournis moi-même un numéro » sur l'API, dans la console (Julien, 2026-12-17 : la question est
 * posée, jamais supposée, comme Claude la pose) : où sert déjà ce numéro ? Libre, la fenêtre de Meta en fait le numéro
 * API ; dans WhatsApp Business, on garde l'application ; dans WhatsApp, WhatsApp Business s'installe sur le même
 * téléphone, puis on la garde. La vitrine garde sa ligne « Vous pouvez le garder » (`ISSUE_API`).
 */
export const QUESTION_SERT = {
  texte: { fr: 'Votre numéro sert-il déjà dans WhatsApp ?', en: 'Is your number already used in WhatsApp?' },
  precision: { fr: 'Dans WhatsApp ou dans l’application WhatsApp Business, sur un téléphone.', en: 'In WhatsApp or in the WhatsApp Business app, on a phone.' },
  libre: { fr: 'Non, il est libre', en: 'No, it is free' },
  business: { fr: 'Oui, dans WhatsApp Business', en: 'Yes, in WhatsApp Business' },
  whatsapp: { fr: 'Oui, dans WhatsApp', en: 'Yes, in WhatsApp' },
} as const satisfies Record<string, Texte>;

/**
 * REPRENDRE SES ANCIENNES CONVERSATIONS (plan 2026-12-24-import-historique-whatsapp-lot-2) : Meta ne les donne qu'une fois,
 * dans les 24 heures de la connexion, donc la question se pose AVANT sa fenêtre. Aucune réponse choisie d'avance (Julien,
 * 2026-12-22), et la place prise dans la formule est dite.
 */
export const QUESTION_HISTORIQUE = {
  texte: { fr: 'Reprendre vos conversations WhatsApp récentes ?', en: 'Bring in your recent WhatsApp conversations?' },
  oui: { fr: 'Oui, les reprendre', en: 'Yes, bring them in' },
  non: { fr: 'Non merci', en: 'No thanks' },
} as const satisfies Record<string, Texte>;

/** Ce que la reprise apporte à cet espace : ses places et leur ancienneté viennent du serveur (`EsConfig.historique`). */
export function precisionHistorique(p: { places: number | null; jours: number }): Texte {
  const compte = { fr: 'Chaque client repris devient un contact et compte dans votre formule.', en: 'Each customer brought in becomes a contact and counts in your plan.' };
  if (p.places === null) {
    return p.jours === 0 ? compte : {
      fr: `Les clients des ${p.jours} derniers jours. Chaque client repris devient un contact et compte dans votre formule.`,
      en: `Customers from the last ${p.jours} days. Each customer brought in becomes a contact and counts in your plan.`,
    };
  }
  return p.jours === 0 ? {
    fr: `Les plus récentes d’abord, jusqu’à ${p.places} clients. Chaque client repris devient un contact et compte dans votre formule.`,
    en: `Most recent first, up to ${p.places} customers. Each customer brought in becomes a contact and counts in your plan.`,
  } : {
    fr: `Jusqu’à ${p.places} clients des ${p.jours} derniers jours. Chaque client repris devient un contact et compte dans votre formule.`,
    en: `Up to ${p.places} customers from the last ${p.jours} days. Each customer brought in becomes a contact and counts in your plan.`,
  };
}

/** Le geste sans lequel Meta ne donne rien (erreur 2593109) : il se fait sur le téléphone, pendant la connexion. */
export const HISTORIQUE_A_ACCEPTER: Texte = {
  fr: 'Sur votre téléphone, WhatsApp vous demandera de partager vos discussions : acceptez, sinon rien ne sera repris.',
  en: 'On your phone, WhatsApp will ask you to share your chats: accept, otherwise nothing is brought in.',
};

/**
 * LE NUMÉRO FOURNI MIS DANS L'APPLICATION (mode `fourni_application`, le « parcours C ») : retiré de l'arbre le
 * 2026-11-12, de nouveau proposé le 2026-11-17 (lot 3, `QUESTION_FOURNIR`) ; un numéro déjà attribué ainsi (le lien de
 * Claude, ou la mémoire de l'onglet) reprend là où il en était, avec ce qu'il permet et la suite. Plus aucun chiffre de
 * jours : un numéro neuf passe en coexistence sans attendre (testé, Julien, 2026-11-11).
 */
export const SUITE_FOURNI_APPLICATION: Texte = {
  fr: 'Dès le premier jour, vous répondez à vos clients depuis l’application. Puis branchez le numéro en gardant l’application, pour que vos confirmations, rappels et relances partent aussi de Messaging Me.',
  en: 'From day one, you reply to your customers from the app. Then connect the number while keeping the app, so your confirmations, reminders and follow-ups also go out from Messaging Me.',
};

/**
 * LES FENÊTRES D'EXPLICATION DU TUNNEL (lot 2, Julien, 2026-12-17 : « je veux un truc visuel, qu'on comprenne en un
 * coup d'œil »). Texte court, l'image d'abord, un lien vers la fiche qui détaille. Les prix ne s'écrivent pas ici : ils
 * viennent de la copie de la grille (`grille-meta.ts`). `{prix}` et `{date}` se remplacent à l'affichage.
 */
export const FENETRE_PAIEMENT = {
  titre: { fr: 'Pourquoi un moyen de paiement ?', en: 'Why a payment method?' },
  tete: {
    fr: 'Meta facture les messages que votre entreprise envoie, sur la carte de votre compte Meta Business.',
    en: 'Meta bills the messages your business sends, to the card on your Meta Business account.',
  },
  premier: { fr: 'Vous écrivez en premier : un modèle, validé par Meta', en: 'You write first: a template, approved by Meta' },
  categories: [
    { cle: 'marketing', nom: { fr: 'Marketing', en: 'Marketing' }, exemples: { fr: 'promo, relance', en: 'promotion, follow-up' } },
    { cle: 'utility', nom: { fr: 'Utilitaire', en: 'Utility' }, exemples: { fr: 'confirmation, rappel', en: 'confirmation, reminder' } },
    { cle: 'authentication', nom: { fr: 'Authentification', en: 'Authentication' }, exemples: { fr: 'code de connexion', en: 'login code' } },
  ],
  reponse: { fr: 'Votre client vous écrit : vous répondez dans les 24 h', en: 'Your customer writes to you: you reply within 24 hours' },
  franchise: {
    fr: '1 000 réponses gratuites par mois et par numéro, puis {prix} la réponse',
    en: '1,000 free replies per month per number, then {prix} per reply',
  },
  sansCarte: {
    fr: 'Sans carte, vos modèles ne partent pas ; vos réponses dans les 24 h, si.',
    en: 'Without a card, your templates don’t go out; your replies within 24 hours do.',
  },
  ligne: {
    fr: 'Ou la ligne de crédit : vous prépayez chez Messaging Me, sans carte chez Meta.',
    en: 'Or the credit line: you prepay at Messaging Me, with no card at Meta.',
  },
  date: { fr: 'Tarifs de Meta en France au {date}.', en: 'Meta’s rates in France as of {date}.' },
  lien: { fr: 'Poser votre carte, pas à pas', en: 'Add your card, step by step' },
} as const;

/** « Qu'est-ce qu'un compte Meta Business ? » : la capture de Julien (le portefeuille « Messaging Me »), recadrée. */
export const FENETRE_COMPTE_META = {
  titre: { fr: 'Qu’est-ce qu’un compte Meta Business ?', en: 'What is a Meta Business account?' },
  image: '/aide/compte-meta-business.webp',
  alt: {
    fr: 'L’accueil de Meta Business Suite : le nom du compte en haut, son menu à gauche.',
    en: 'The Meta Business Suite home: the account name at the top, its menu on the left.',
  },
  lignes: [
    {
      fr: 'Le compte de votre entreprise chez Meta, sur business.facebook.com (l’ancien Business Manager).',
      en: 'Your business’s account at Meta, on business.facebook.com (formerly Business Manager).',
    },
    {
      fr: 'Il réunit votre page Facebook, votre Instagram, vos publicités et votre compte WhatsApp.',
      en: 'It brings together your Facebook page, your Instagram, your ads and your WhatsApp account.',
    },
    { fr: 'Pas de compte ? La fenêtre de Meta vous le fait créer en chemin.', en: 'No account? Meta’s window has you create it along the way.' },
  ],
  lien: { fr: 'Ce qu’il faut chez Meta', en: 'What you need at Meta' },
} as const;

/**
 * Le nom affiché (décision 8, vérifiée par Julien sur un téléphone, contact non enregistré) : avec l'application, ou en
 * la gardant, le numéro ; par l'API, le nom de l'entreprise. Le numéro est un numéro de fiction (plage réservée par
 * l'ARCEP), le nom est inventé.
 */
export const FENETRE_NOM = {
  titre: { fr: 'Ce que vos clients voient', en: 'What your customers see' },
  application: { fr: 'Avec l’application', en: 'With the app' },
  api: { fr: 'Par l’API', en: 'Through the API' },
  numero: '+33 6 39 98 12 34',
  nom: 'Boulangerie Martin',
  message: { fr: 'Votre commande est prête.', en: 'Your order is ready.' },
  legende: { fr: 'Le nom affiché se choisit chez Meta, qui le relit.', en: 'The display name is chosen at Meta, which reviews it.' },
} as const;

/** L'iPhone de « Utilisez-vous l'application WhatsApp Business ? » : laquelle des deux icônes est la bonne. */
export const IPHONE_WHATSAPP_BUSINESS = {
  oui: { fr: 'L’icône avec un + : WhatsApp Business', en: 'The icon with a +: WhatsApp Business' },
  non: { fr: 'Pas WhatsApp, l’application ordinaire', en: 'Not WhatsApp, the regular app' },
  alt: {
    fr: 'Un iPhone : l’icône WA Business entourée, l’icône WhatsApp barrée.',
    en: 'An iPhone: the WA Business icon circled, the WhatsApp icon crossed out.',
  },
} as const;
