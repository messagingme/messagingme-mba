// scripts/vitrine/italien.ts
// L'italien du site (2026-12-30, plan docs/superpowers/plans/2026-12-29-vitrine-neuf-langues.md, lot 5) : une version pour
// l'Italie, Saint-Marin et la Suisse italienne, au vouvoiement (« Lei »), comme la console. Les écrans cités portent leur libellé de
// `web/lib/langues/it.json`. Sans gabarit d'en-tête : le menu et le pied français passent par `italien/entete.json`.
// `traduire.ts` génère les pages ; `tests/vitrine-italien.test.ts` les tient.
import type { LangueTraduite } from './langues-traduites';
import { typographieEs } from './espagnol';
import { JUMELLES } from './jumelles-en';
import { JUMELLES_IT } from './jumelles-it';

/**
 * Ce qui a encore l'air français dans un texte italien. L'italien n'accentue que la dernière lettre d'un mot (« è », « perché », « può ») :
 * un « é » ou un « è » suivi d'une lettre est français. « il », « la », « le », « ne », « qui » et « un » sont dans les deux langues, comme « l’ » et « d’ » : ils n'y sont pas.
 */
export const FRANCAIS_IT = /[êîûœëçôâ]|[éèàù]\p{L}|(?<!\p{L})(?:une|des|du|au|aux|faut|vous|votre|vos|pour|avec|sans|dans|chaque|est|sont|et|ou|les|sur|par|voir|savoir|fermer|installez|choisissez|collez|ajoutez|reliez|utilitaire|relance|rappel|connexion|depuis)(?!\p{L})|(?<!\p{L})(?:[jmt]|qu)’/iu;

/** L'adresse postale du pied, et le français cité exprès : ce que Meta (dans le film), la carte HubSpot ou un message affichent en français. */
export const FRANCAIS_CITE_IT: readonly string[] = [
  '6, rue d’Armaillé 75017 Paris', 'La French Tech', 'Léa', 'Gan Prévoyance', 'Vélo Rapide', '«Rendre au robot»', '«Envoyer le modèle»', '«(aperçu)»', '«à vous»', '«automatique: campagne Rentrée»', '«automatique : campagne Rentrée»', '«Ignorer et terminer la configuration»', '«Bonjour à vous»',
  '«RDV pris (Calendly)»', '«Date du RDV (Calendly)»', '«lundi 7 décembre à 14 h»', '«Pièce reçue le …»', '«Je lance le test.»',
];

export const ITALIEN: LangueTraduite<'it'> = {
  nom: 'Italiano',
  hreflang: 'it',
  drapeau: '<svg viewBox="0 0 20 14" aria-hidden="true"><rect width="6.67" height="14" fill="#009246"/><rect x="6.67" width="6.67" height="14" fill="#FFF"/><rect x="13.33" width="6.67" height="14" fill="#CE2B37"/></svg>',
  dictionnaires: 'italien',
  cle: 'it', jumelles: JUMELLES_IT, repli: JUMELLES, lang: 'it', locale: 'it_IT', inLanguage: 'it', francais: FRANCAIS_IT,
  finition: typographieEs,
  voulu: FRANCAIS_CITE_IT,
};
