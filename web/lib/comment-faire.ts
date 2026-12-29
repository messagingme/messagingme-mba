import { PAGES_COMMENT_FAIRE } from './aide-pages';
import type { Locale } from './locale';

/** L'espace d'une agence a sa propre coquille, hors de la carte des écrans : ses deux guides s'écrivent ici. */
const PAGES_AGENCE: typeof PAGES_COMMENT_FAIRE = {
  clients: { fr: 'https://app.messagingme.fr/aide/gerer-les-clients-de-mon-agence/', en: 'https://app.messagingme.fr/en/help/manage-my-agency-clients/' },
  'agence-demarrage': { fr: 'https://app.messagingme.fr/aide/lancer-mon-agence/', en: 'https://app.messagingme.fr/en/help/launch-my-agency/' },
};

/**
 * La page « Comment faire » du centre d'aide public pour l'écran où se trouve la personne (sa clé de `nav.ts`), dans la
 * langue de la console ; `null` quand l'écran n'en a pas. La correspondance est GÉNÉRÉE depuis les fiches publiques
 * (`aide-pages.ts`, `npm run vitrine:aide`) : un écran gagne son lien quand sa fiche passe `comment_faire: oui`.
 */
export function pageCommentFaire(ecran: string, locale: Locale): string | null {
  const pages = Object.hasOwn(PAGES_AGENCE, ecran) ? PAGES_AGENCE : PAGES_COMMENT_FAIRE;
  return Object.hasOwn(pages, ecran) ? pages[ecran]![locale] : null;
}
