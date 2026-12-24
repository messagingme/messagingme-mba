import type { OptionAgence } from './partage/options-agence';

/** Le nom d'une option d'agence, partout le même : la page Facturation, son historique, `/ops`. */
export function titreOption(o: OptionAgence, t: (fr: string, en: string) => string): string {
  return o === 'support' ? t('Support prioritaire', 'Priority support') : t('Votre nom sous les widgets', 'Your name under the widgets');
}
