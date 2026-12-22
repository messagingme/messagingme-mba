/**
 * LE MODE OPÉRATOIRE DE LA FENÊTRE DE META (lot 3 du tunnel du numéro, spec
 * `docs/superpowers/specs/2026-12-17-tunnel-numero-accompagne-design.md` § 9) : pour chaque cas, les écrans que Meta va
 * montrer, dans l'ordre, avec le geste à faire. Le panneau `components/ModeOperatoire.tsx` les déplie tous, l'un sous
 * l'autre : aucun clic n'est nécessaire tant que la fenêtre de Meta est ouverte (un clic dans la page la ferait passer
 * derrière).
 *
 * Les consignes suivent les fiches d'aide (« Numéro fourni par Messaging Me », « Garder mon application WhatsApp
 * Business »). Le geste se met en gras entre `**`. Les captures viennent de `web/public/mode-operatoire/`, recadrées par
 * `scripts/mode-operatoire/recadrer.py`, en français ; un écran filmé en anglais a aussi `captureEn`, avec SES repères (la
 * fenêtre du téléphone n'a pas les proportions de celle de l'ordinateur). Sans elle, la console anglaise garde l'image
 * française, dont la consigne cite les libellés anglais de Meta. Un repère est un cercle en pourcentage de l'image : `x`, `y` (coin haut gauche), `l`, `h`.
 *
 * La ligne de crédit (la fenêtre du partenaire) n'a pas de mode opératoire : ses écrans diffèrent, et ses captures ne sont
 * pas encore faites. Le panneau ne s'y ouvre pas.
 */
type Texte = { readonly fr: string; readonly en: string };

export interface Repere { readonly x: number; readonly y: number; readonly l: number; readonly h: number }

export interface EcranMeta {
  readonly cle: string;
  readonly titre: Texte;
  readonly consigne: Texte;
  /** Le nom du fichier dans `web/public/mode-operatoire/`, sans extension. */
  readonly capture?: string;
  readonly reperes?: readonly Repere[];
  /** Le même écran de Meta en anglais (`<nom>.en`), et ses propres repères ; absent : pas encore filmé. */
  readonly captureEn?: { readonly nom: string; readonly reperes?: readonly Repere[] };
  /** L'écran où se tape le code : le panneau y montre le code capté, en direct (numéro fourni). */
  readonly code?: true;
  /** L'écran où se saisit le numéro fourni : le panneau le rappelle. */
  readonly numero?: true;
}

/** L'image d'un écran dans la langue du lecteur, avec les repères de CETTE image : jamais ceux de l'autre langue. */
export function captureDe(ecran: EcranMeta, langue: 'fr' | 'en'): { nom: string; reperes: readonly Repere[] } | null {
  if (langue === 'en' && ecran.captureEn) return { nom: ecran.captureEn.nom, reperes: ecran.captureEn.reperes ?? [] };
  return ecran.capture ? { nom: ecran.capture, reperes: ecran.reperes ?? [] } : null;
}

export type CasModeOperatoire = 'fourni' | 'apporte' | 'coexistence';

/** Le cas du panneau, depuis l'issue ouverte de la page ; `null` : pas de panneau (aucune issue, ou la ligne de crédit). */
export function casDuModeOperatoire(choix: string | null, parLaLigne: boolean): CasModeOperatoire | null {
  if (parLaLigne) return null;
  if (choix === 'fourni' || choix === 'apporte' || choix === 'coexistence') return choix;
  // Le numéro fourni mis dans l'application : la fenêtre de Meta est alors celle qui garde l'application.
  if (choix === 'fourni_application') return 'coexistence';
  return null;
}

const CONNEXION: EcranMeta = {
  cle: 'connexion',
  titre: { fr: 'Se connecter', en: 'Log in' },
  consigne: {
    fr: 'Connectez-vous avec votre profil Facebook, puis **« Continuer »**.',
    en: 'Log in with your Facebook profile, then **“Continue”**.',
  },
};

const PORTEFEUILLE = (capture: string, reperes: readonly Repere[], captureEn?: EcranMeta['captureEn']): EcranMeta => ({
  cle: 'portefeuille',
  titre: { fr: 'Votre portefeuille business', en: 'Your business portfolio' },
  consigne: {
    fr: 'Choisissez **« Créez un portefeuille business »**, ou le vôtre s’il est dans la liste, même oublié. Puis « Suivant ».',
    en: 'Choose **“Create a business portfolio”**, or yours if it is in the list, even a forgotten one. Then “Next”.',
  },
  capture,
  reperes,
  ...(captureEn ? { captureEn } : {}),
});

const ENTREPRISE: EcranMeta = {
  cle: 'entreprise',
  titre: { fr: 'Votre entreprise', en: 'Your business' },
  consigne: {
    fr: 'Pour un nouveau portefeuille : **le nom de votre entreprise**, une adresse e-mail, le pays et votre site. Puis « Suivant ».',
    en: 'For a new portfolio: **your business name**, an email address, the country and your website. Then “Next”.',
  },
  capture: 'entreprise',
};

const PARTAGE: EcranMeta = {
  cle: 'partage',
  titre: { fr: 'Autoriser Messaging Me', en: 'Authorise Messaging Me' },
  consigne: {
    fr: 'Meta récapitule ce que Messaging Me pourra faire avec votre compte WhatsApp. **« Confirmer »**.',
    en: 'Meta sums up what Messaging Me will be able to do with your WhatsApp account. **“Confirm”**.',
  },
  capture: 'partage',
  reperes: [{ x: 76, y: 89, l: 23, h: 9 }],
  captureEn: { nom: 'partage.en', reperes: [{ x: 1, y: 92, l: 98, h: 7 }] },
};

/** La saisie d'un numéro, en anglais : le sien et celui de son application. Le numéro FOURNI n'est pas filmé. */
const NUMERO_EN: EcranMeta['captureEn'] = { nom: 'numero-application.en', reperes: [{ x: 4, y: 42, l: 94, h: 13 }] };

/** Le numéro, son code, puis le portefeuille : la fenêtre de Meta ordinaire (numéro fourni, ou le sien). */
const FOURNI: readonly EcranMeta[] = [
  CONNEXION,
  {
    cle: 'numero',
    titre: { fr: 'Votre numéro', en: 'Your number' },
    consigne: {
      fr: 'Dans « Numéro de téléphone », choisissez **« Saisir un nouveau numéro de téléphone »**. Pays **GB +44**, puis les chiffres qui suivent +44. Cochez **« Appel téléphonique »**, jamais « Message texte ». Puis « Suivant ».',
      en: 'In “Phone number”, choose **“Enter a new phone number”**. Country **GB +44**, then the digits after +44. Tick **“Phone call”**, never “Text message”. Then “Next”.',
    },
    capture: 'numero-fourni',
    reperes: [{ x: 3, y: 28, l: 94, h: 12 }, { x: 32, y: 60, l: 33, h: 10 }],
    numero: true,
  },
  {
    cle: 'code',
    titre: { fr: 'Le code', en: 'The code' },
    consigne: {
      fr: 'Meta appelle le numéro : le code s’affiche ici en quelques secondes. **Tapez-le dans la fenêtre de Meta.** Rien au bout de 45 secondes : redemandez-le, toujours par l’appel.',
      en: 'Meta calls the number: the code shows here within seconds. **Type it in Meta’s window.** Nothing after 45 seconds: ask for it again, still by call.',
    },
    code: true,
  },
  PORTEFEUILLE('portefeuille', [{ x: 3, y: 35, l: 95, h: 11 }]),
  ENTREPRISE,
  PARTAGE,
  {
    cle: 'terminer',
    titre: { fr: 'Terminer', en: 'Finish' },
    consigne: {
      fr: '« Votre compte est associé à Messaging Me » : **« Ignorer et terminer la configuration »**. Le moyen de paiement chez Meta peut attendre vos premiers modèles.',
      en: '“Your account is connected to Messaging Me”: **click the button that finishes the setup without a payment method**. Meta’s payment method can wait for your first templates.',
    },
    capture: 'terminer-fourni',
    reperes: [{ x: 7, y: 87, l: 50, h: 8 }],
  },
];

/** Son numéro, par l'API : les mêmes écrans, avec son numéro et son pays, le code reçu sur son téléphone. */
const APPORTE: readonly EcranMeta[] = FOURNI.map((e): EcranMeta => {
  if (e.cle === 'numero') {
    return {
      cle: 'numero',
      titre: e.titre,
      consigne: {
        fr: 'Dans « Numéro de téléphone », choisissez **« Saisir un nouveau numéro de téléphone »**, puis votre numéro avec son pays. Choisissez **« Message texte »** ou « Appel téléphonique ». Puis « Suivant ».',
        en: 'In “Phone number”, choose **“Enter a new phone number”**, then your number with its country. Choose **“Text message”** or “Phone call”. Then “Next”.',
      },
      capture: 'numero-application',
      reperes: [{ x: 3, y: 28, l: 95, h: 13 }],
      captureEn: NUMERO_EN,
    };
  }
  if (e.cle === 'code') {
    return {
      cle: 'code',
      titre: e.titre,
      consigne: {
        fr: 'Meta envoie un code à votre téléphone, par SMS ou par appel. **Tapez-le dans la fenêtre de Meta.**',
        en: 'Meta sends a code to your phone, by text or by call. **Type it in Meta’s window.**',
      },
    };
  }
  return e;
});

/** L'application gardée (coexistence) : le numéro de l'application, son profil, puis le code QR scanné du téléphone. */
const COEXISTENCE: readonly EcranMeta[] = [
  CONNEXION,
  {
    cle: 'numero',
    titre: { fr: 'Le numéro de votre application', en: 'Your app’s number' },
    consigne: {
      fr: 'Choisissez **« Saisir un nouveau numéro de téléphone »**, jamais un numéro virtuel, puis le numéro de votre application WhatsApp Business, avec son pays. Choisissez comment Meta le vérifie, et suivez ce qu’il demande.',
      en: 'Choose **“Enter a new phone number”**, never a virtual number, then your WhatsApp Business app’s number, with its country. Choose how Meta verifies it, and follow what it asks.',
    },
    capture: 'numero-application',
    reperes: [{ x: 3, y: 28, l: 95, h: 13 }],
    captureEn: NUMERO_EN,
  },
  {
    cle: 'profil',
    titre: { fr: 'Vérifier votre profil', en: 'Check your profile' },
    consigne: {
      fr: 'Meta montre le profil de votre application : son nom, sa photo, votre numéro. **S’il correspond, « Suivant »** ; sinon, revenez corriger le numéro.',
      en: 'Meta shows your app’s profile: its name, photo and number. **If it matches, “Next”**; otherwise, go back and fix the number.',
    },
    capture: 'profil',
    captureEn: { nom: 'profil.en' },
  },
  PORTEFEUILLE('portefeuille-application', [{ x: 3, y: 43, l: 95, h: 14 }], {
    nom: 'portefeuille-application.en', reperes: [{ x: 4, y: 36, l: 94, h: 13 }],
  }),
  ENTREPRISE,
  {
    cle: 'qr',
    titre: { fr: 'Relier votre application', en: 'Link your app' },
    consigne: {
      fr: 'Sur votre téléphone, dans WhatsApp Business : **« Connect »** dans le message de « Facebook Business », ou ⋮ « Paramètres », « Compte », « Applications et services professionnels ». Confirmez le partage de l’historique, puis **scannez le code QR** de la fenêtre.',
      en: 'On your phone, in WhatsApp Business: **“Connect”** in the message from “Facebook Business”, or ⋮ “Settings”, “Account”, “Business apps and services”. Confirm sharing the history, then **scan the QR code** in the window.',
    },
    capture: 'qr',
    reperes: [{ x: 18, y: 36, l: 61, h: 48 }],
  },
  {
    cle: 'compte-whatsapp',
    titre: { fr: 'Confirmer votre compte WhatsApp Business', en: 'Confirm your WhatsApp Business account' },
    consigne: {
      fr: 'Vérifiez son nom et son fuseau horaire, puis **« Suivant »**.',
      en: 'Check its name and time zone, then **“Next”**.',
    },
    capture: 'compte-whatsapp',
    captureEn: { nom: 'compte-whatsapp.en' },
  },
  PARTAGE,
  {
    cle: 'terminer',
    titre: { fr: 'Terminer', en: 'Finish' },
    consigne: {
      fr: '« Votre compte est associé à Messaging Me » : **« Terminer »**. Le moyen de paiement chez Meta peut attendre votre premier modèle.',
      en: '“Your account is connected to Messaging Me”: **“Continue to feature setup”** (or “Finish”). Meta’s payment method can wait for your first template.',
    },
    capture: 'terminer-application',
    reperes: [{ x: 78, y: 89, l: 20, h: 8 }],
    captureEn: { nom: 'terminer-application.en', reperes: [{ x: 4, y: 88, l: 94, h: 10 }] },
  },
];

export const MODE_OPERATOIRE: Readonly<Record<CasModeOperatoire, readonly EcranMeta[]>> = {
  fourni: FOURNI,
  apporte: APPORTE,
  coexistence: COEXISTENCE,
};

/** Le nom du cas, en tête du panneau. */
export const NOM_DU_CAS: Readonly<Record<CasModeOperatoire, Texte>> = {
  fourni: { fr: 'Votre numéro fourni par Messaging Me', en: 'Your number provided by Messaging Me' },
  apporte: { fr: 'Votre numéro', en: 'Your number' },
  coexistence: { fr: 'Votre application WhatsApp Business gardée', en: 'Keeping your WhatsApp Business app' },
};

/** Une consigne découpée en morceaux : `gras` pour le geste, entre `**`. */
export function morceauxDeConsigne(texte: string): Array<{ texte: string; gras: boolean }> {
  return texte.split('**').map((t, i) => ({ texte: t, gras: i % 2 === 1 })).filter((m) => m.texte.length > 0);
}
