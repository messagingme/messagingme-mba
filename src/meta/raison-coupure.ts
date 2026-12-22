/**
 * POURQUOI META A COUPÉ LA LIAISON d'un numéro gardé dans l'application WhatsApp Business, en une phrase pour le client.
 * Les raisons sont celles de `disconnection_info.reason` (page « Onboard WhatsApp Business app users » de Meta, relue le
 * 2026-12-22). Une seule table pour l'e-mail, la console et Claude. Jamais le mot « coexistence » : c'est face au client.
 */
export interface CauseCoupure { fr: string; en: string }

const CAUSES: ReadonlyMap<string, CauseCoupure> = new Map([
  ['PRIMARY_INACTIVITY', {
    fr: 'L’application WhatsApp Business n’a pas été ouverte sur votre téléphone depuis environ deux semaines.',
    en: 'The WhatsApp Business app has not been opened on your phone for about two weeks.',
  }],
  ['COMPANION_INACTIVITY', {
    fr: 'Un appareil lié à votre compte WhatsApp est resté inactif environ 30 jours.',
    en: 'A device linked to your WhatsApp account stayed inactive for about 30 days.',
  }],
  ['BUSINESS_DOWNGRADE', {
    fr: 'Le numéro a été enregistré dans l’application WhatsApp ordinaire. Vérifiez qu’il est de nouveau dans WhatsApp Business avant de continuer.',
    en: 'The number was registered in the regular WhatsApp app. Check that it is back in WhatsApp Business before you continue.',
  }],
  ['CHANGE_NUMBER', {
    fr: 'Le numéro de votre compte WhatsApp a été changé dans l’application. Écrivez-nous depuis la page Support avant de continuer.',
    en: 'The number of your WhatsApp account was changed in the app. Write to us from the Support page before you continue.',
  }],
  ['ACCOUNT_DISCONNECTED', {
    fr: 'Le compte WhatsApp a été supprimé, ou déconnecté par WhatsApp.',
    en: 'The WhatsApp account was deleted, or disconnected by WhatsApp.',
  }],
  ['USER_RE_REGISTERED', {
    fr: 'Le numéro a été enregistré de nouveau dans l’application, par exemple sur un nouveau téléphone.',
    en: 'The number was registered again in the app, for example on a new phone.',
  }],
]);

/** Sans raison, ou avec une raison que Meta aurait ajoutée depuis : on ne devine pas, on cite les cas courants. */
const CAUSE_INCONNUE: CauseCoupure = {
  fr: 'Cela arrive par exemple quand l’application n’est pas ouverte pendant environ deux semaines, ou quand le numéro passe dans l’application WhatsApp ordinaire.',
  en: 'This happens for example when the app is not opened for about two weeks, or when the number moves to the regular WhatsApp app.',
};

export function causeDeCoupure(raison: string | null | undefined): CauseCoupure {
  return CAUSES.get(raison ?? '') ?? CAUSE_INCONNUE;
}
