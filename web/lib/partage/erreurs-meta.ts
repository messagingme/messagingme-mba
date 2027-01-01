/**
 * LES ERREURS DE LA FENÊTRE DE META QUE NOUS SAVONS EXPLIQUER (essai 263, 2026-11-16), écrites une fois : la page de
 * connexion les affiche quand la fenêtre se ferme sur elles (`lireErreurEs`, `web/lib/message-es.ts`), et le dépannage de
 * la vitrine (`scripts/vitrine/depannage-textes.ts`) les reprend telles quelles.
 *
 * #2388386 : « Pour utiliser ce numéro de téléphone, vous devrez supprimer un numéro existant dans Meta Business Suite ou
 * demander des numéros supplémentaires sur votre compte. » Un portefeuille Meta Business commence à DEUX numéros
 * enregistrés ; la limite monte (jusqu'à 20) après la vérification de l'entreprise, au jugement de Meta. Vécu par Julien
 * à l'essai 263 sur un portefeuille récent qui avait déjà ses deux numéros. Documentation de Meta : « Business phone
 * numbers », limite des numéros enregistrés.
 */
export const LIMITE_NUMEROS = {
  code: '2388386',
  titre: {
    fr: 'Meta dit de supprimer un numéro existant ou de demander des numéros supplémentaires (#2388386)',
    en: 'Meta says to remove an existing number or request more numbers (#2388386)',
  },
  cause: {
    fr: 'Votre compte Meta Business a déjà ses deux numéros : c’est la limite de Meta tant que l’entreprise n’est pas vérifiée.',
    en: 'Your Meta Business account already has its two numbers: that is Meta’s limit until the business is verified.',
  },
  sorties: [
    {
      fr: 'Le plus simple : rouvrez la fenêtre de Meta et, à l’écran du compte, choisissez « Créez un portefeuille business » : un nouveau compte, avec sa propre limite.',
      en: 'The simplest: reopen Meta’s window and, on the account screen, choose “Create a business portfolio”: a new account, with its own limit.',
    },
    {
      fr: 'Ou libérez une place : dans le Gestionnaire WhatsApp de Meta (business.facebook.com), Numéros de téléphone, supprimez un numéro que vous n’utilisez plus, puis rouvrez la fenêtre.',
      en: 'Or free a slot: in Meta’s WhatsApp Manager (business.facebook.com), Phone numbers, delete a number you no longer use, then reopen the window.',
    },
    {
      fr: 'Ou faites vérifier votre entreprise dans le Centre de sécurité de Meta : une fois vérifiée, Meta peut monter la limite jusqu’à 20 numéros.',
      en: 'Or have your business verified in Meta’s Security Center: once verified, Meta can raise the limit up to 20 numbers.',
    },
  ],
} as const;

/**
 * #3441072 : « Ce numéro est dans l'application WhatsApp Business, et ce partenaire ne peut pas encore relier ces
 * numéros. » Meta le rend quand la fenêtre est ouverte SANS `featureType: whatsapp_business_app_onboarding`, c'est-à-dire
 * sur le chemin API (`apporte`, `fourni`, la ligne de crédit), pour un numéro qui sert dans l'application. Nous relions
 * ces numéros : c'est la coexistence, que la même fenêtre ouvre avec l'option. Vécu par l'espace 7jgxyw le 2026-12-17.
 * #3441070 dit la même chose pour un numéro de WhatsApp ou de l'application : même sortie. Table d'erreurs de Meta,
 * « Embedded Signup errors ».
 */
export const NUMERO_DE_L_APPLICATION = {
  code: '3441072',
  gardeLApplication: true,
  titre: {
    fr: 'Meta refuse ce numéro par ce chemin : il sert dans votre application WhatsApp Business (#3441072)',
    en: 'Meta refuses this number on this path: it is used in your WhatsApp Business app (#3441072)',
  },
  cause: {
    fr: 'La fenêtre a été ouverte pour un numéro qui ne sert dans aucune application WhatsApp. Le vôtre fonctionne dans l’application WhatsApp Business : il se relie en la gardant.',
    en: 'The window was opened for a number used in no WhatsApp app. Yours works in the WhatsApp Business app: it connects by keeping the app.',
  },
  sorties: [
    {
      fr: 'Reprenez la connexion en choisissant de garder votre application WhatsApp Business : vous gardez l’application, vos contacts et vos conversations.',
      en: 'Start the connection again and choose to keep your WhatsApp Business app: you keep the app, your contacts and your chats.',
    },
    {
      fr: 'Ou, pour relier un autre numéro, qui ne sert dans aucune application WhatsApp, rouvrez la fenêtre et saisissez ce numéro-là.',
      en: 'Or, to connect another number, used in no WhatsApp app, reopen the window and enter that number.',
    },
  ],
} as const;

/**
 * #3441067 : un autre compte Meta Business tient déjà le numéro. La table d'erreurs de Meta (« Embedded Signup errors »,
 * relue le 2027-01-01) n'a que trois sorties : un administrateur de ce compte y donne accès, il en retire le numéro, ou la
 * personne relie un autre numéro. Ce compte n'apparaît pas parmi les siens : un client l'a retrouvé par la Page Facebook
 * reliée à son application (décembre 2026). Retirer la Page reste une piste, pas une promesse : elle ne s'écrit pas ici.
 */
export const NUMERO_D_UN_AUTRE_COMPTE = {
  code: '3441067',
  titre: {
    fr: 'Meta refuse ce numéro : un autre compte Meta Business le tient déjà (#3441067)',
    en: 'Meta refuses this number: another Meta Business account already holds it (#3441067)',
  },
  cause: {
    fr: 'C’est souvent le compte d’un associé, d’une agence ou d’un ancien prestataire : il n’apparaît donc pas parmi les vôtres.',
    en: 'It is often the account of a partner, an agency or a former provider, so it does not show among yours.',
  },
  sorties: [
    {
      fr: 'Cherchez à qui est ce compte : dans l’application WhatsApp Business, menu « Facebook et Instagram », voyez quelle Page Facebook est reliée, puis quel compte Meta Business possède cette Page.',
      en: 'Find out whose account it is: in the WhatsApp Business app, “Facebook & Instagram” menu, see which Facebook Page is linked, then which Meta Business account owns that Page.',
    },
    {
      fr: 'Demandez à un administrateur de ce compte de vous y donner accès, ou d’en retirer le numéro. Meta ne laisse personne d’autre le faire, nous compris.',
      en: 'Ask an admin of that account to give you access to it, or to remove the number from it. Meta lets nobody else do it, us included.',
    },
    {
      fr: 'En attendant, ne supprimez pas votre compte dans l’application : vos discussions seraient effacées.',
      en: 'In the meantime, do not delete your account in the app: your chats would be erased.',
    },
    {
      fr: 'Ou, pour relier un autre numéro, rouvrez la fenêtre et saisissez celui-là.',
      en: 'Or, to connect another number, reopen the window and enter that one.',
    },
  ],
} as const;

/** Une aide d'erreur de la fenêtre : son code, son titre, sa cause et ses sorties ; `gardeLApplication` : la sortie est la coexistence. */
export interface AideErreurMetaTexte {
  code: string;
  gardeLApplication?: boolean;
  titre: { fr: string; en: string };
  cause: { fr: string; en: string };
  sorties: ReadonlyArray<{ fr: string; en: string }>;
}

const AIDES: Readonly<Record<string, AideErreurMetaTexte>> = {
  [LIMITE_NUMEROS.code]: LIMITE_NUMEROS,
  [NUMERO_DE_L_APPLICATION.code]: NUMERO_DE_L_APPLICATION,
  [NUMERO_D_UN_AUTRE_COMPTE.code]: NUMERO_D_UN_AUTRE_COMPTE,
  '3441070': { ...NUMERO_DE_L_APPLICATION, code: '3441070', titre: {
    fr: NUMERO_DE_L_APPLICATION.titre.fr.replace('#3441072', '#3441070'),
    en: NUMERO_DE_L_APPLICATION.titre.en.replace('#3441072', '#3441070'),
  } },
};

/** Le texte d'aide d'une erreur rendue par la fenêtre ; `null` : une erreur que nous ne savons pas expliquer. */
export function aideErreurMeta(code: string | null | undefined): AideErreurMetaTexte | null {
  return (code != null && Object.hasOwn(AIDES, code) ? AIDES[code] : undefined) ?? null;
}
