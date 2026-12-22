/**
 * LA FENÊTRE DE META (Embedded Signup v4) : ce que `useConnexionNumero` passe à `FB.login`, et ce que la console dit avant
 * de l'ouvrir en coexistence. Sorti de la connexion pour être testé : le parcours d'aujourd'hui ne bouge pas d'un
 * caractère.
 *
 * LA COEXISTENCE (plan `docs/superpowers/plans/2026-10-24-coexistence.md`, tâche 3) : le numéro reste dans l'application
 * WhatsApp Business et passe aussi sur l'API Cloud. Meta l'ouvre par `featureType: 'whatsapp_business_app_onboarding'`
 * (l'ancienne valeur `coexistence` est refusée depuis le 2025-05-29) et `sessionInfoVersion: '3'` ; la fin s'annonce par
 * l'événement `FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING`, que le serveur lit pour ne jamais appeler `/register`. Si Meta
 * refusait la v4 à l'essai réel, la v5 s'essaie ici, sur cette seule branche (`extras: { version: 'v5' }`).
 */
export type OptionsFenetreMeta = {
  config_id: string;
  response_type: 'code';
  override_default_response_type: true;
  extras: Record<string, unknown>;
};

/**
 * `solutionId` : la fenêtre du partenaire (lot E du Crédit WhatsApp, plan
 * `2026-11-09-credit-whatsapp-fenetre-du-partenaire.md`). Le compte qu'elle connecte est partagé avec le partenaire de
 * la ligne de crédit ; la doc de Meta passe la solution à chaque `FB.login`, dans `extras.setup`. Elle l'emporte sur la
 * coexistence : le Crédit WhatsApp exclut l'application (décision 8 de la spec). Le serveur ne la donne qu'à un espace
 * qui a droit à la ligne.
 */
export function optionsFenetreMeta(configId: string, coexistence: boolean, solutionId: string | null = null): OptionsFenetreMeta {
  return {
    config_id: configId,
    response_type: 'code',
    override_default_response_type: true,
    extras: solutionId !== null
      ? { setup: { solutionID: solutionId }, featureType: '', sessionInfoVersion: '3' }
      : coexistence
        ? { setup: {}, featureType: 'whatsapp_business_app_onboarding', sessionInfoVersion: '3' }
        : { setup: {} },
  };
}

/**
 * Le recours si la fenêtre ne s'est pas ouverte (bloquée par le navigateur), dit sous le bouton passé ce délai. Il
 * s'affiche aussi pendant qu'une fenêtre ouverte se remplit : la page ne sait pas les distinguer, d'où le conditionnel.
 */
export const DELAI_FENETRE_BLOQUEE_MS = 5000;
export const FENETRE_BLOQUEE = {
  fr: 'La fenêtre de Meta ne s’est pas ouverte ? Autorisez les fenêtres surgissantes pour ce site, puis rechargez la page.',
  en: 'The Meta window did not open? Allow pop-ups for this site, then reload the page.',
} as const;

/**
 * TOUJOURS DANS LA FENÊTRE AU BOUT DE DIX MINUTES (2026-12-22) : la page le sait, et elle se tait depuis l'ouverture. Meta
 * coupe sa fenêtre au bout d'une heure (quatre fins à 3 600 s, à quelques secondes près), et rien n'arrive d'ici là.
 * Mesuré sur 19 connexions réussies : 5 minutes en médiane, 17 en moins de 13. Passé dix minutes, le panneau dit donc en
 * tête quoi faire à l'écran qui bloque le plus, le code QR, et comment nous écrire.
 */
export const DELAI_TOUJOURS_LA_MS = 10 * 60_000;
export const TOUJOURS_LA = {
  titre: { fr: 'Toujours dans la fenêtre de Meta ?', en: 'Still in Meta’s window?' },
  /** Le code QR : le scan, puis sa sortie quand il ne passe pas (la fiche « Garder mon application », étape 6). */
  qr: { fr: 'Sur le code QR ?', en: 'On the QR code?' },
  code: {
    fr: 'Le scan ne passe pas ? Choisissez sur le téléphone de saisir plutôt le code d’accès, et tapez celui que la fenêtre affiche.',
    en: 'The scan does not work? Choose on the phone to enter the access code instead, and type the one the window shows.',
  },
  autre: { fr: 'Sur un autre écran ? ', en: 'On another screen? ' },
} as const;

/** Le bouton qui ouvre la fenêtre de Meta en coexistence, sur la carte qui garde l'application (lot 5 du 2026-11-17). */
export const COEXISTENCE_BOUTON = { fr: 'Ouvrir la fenêtre de Meta', en: 'Open the Meta window' } as const;
/** Le même bouton quand l'onglet LUI-MÊME part chez Meta (redirection, sur téléphone) : aucune fenêtre ne s'ouvre. */
export const REDIRECTION_BOUTON = { fr: 'J’ai compris, aller chez Meta', en: 'Got it, go to Meta' } as const;

/**
 * Ce que la console dit sous ce bouton, au moment du choix : ce que l'application garde et perd, ce que Meta facture, et
 * le compte Meta Business que la fenêtre crée en chemin (nous sommes Tech Provider : Meta demande ensuite un moyen de
 * paiement sur le compte WhatsApp avant le premier modèle). 🔴 Rien de « gratuit » pour ce qui part par Messaging Me.
 */
export const COEXISTENCE_PHRASES: ReadonlyArray<{ fr: string; en: string }> = [
  {
    fr: 'Votre numéro reste dans l’application, où les messages que vous tapez restent gratuits ; ceux qui partent par '
      + 'Messaging Me sont facturés par Meta. Le catalogue, les étiquettes et les messages '
      + 'd’absence de l’application ne changent pas ; ses listes de diffusion passent en lecture seule, et ses appareils liés sont '
      + 'à relier de nouveau.',
    en: 'Your number stays in the app, where the messages you type stay free; those sent through Messaging Me are billed by '
      + 'Meta. The app’s catalogue, labels and away messages do not change; its broadcast lists become read-only, and its '
      + 'linked devices have to be linked again.',
  },
  {
    fr: 'Pas encore de compte Meta Business ? La fenêtre de Meta le crée en chemin, avec votre profil Facebook. Avant le '
      + 'premier modèle, Meta vous demandera un moyen de paiement sur votre compte WhatsApp.',
    en: 'No Meta Business account yet? Meta\'s window creates one on the way, with your Facebook profile. Before the first '
      + 'template, Meta will ask for a payment method on your WhatsApp account.',
  },
];
