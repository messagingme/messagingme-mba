// scripts/vitrine/indonesien.ts
// L'indonésien du site (2027-01-01, plan docs/superpowers/plans/2026-12-29-vitrine-neuf-langues.md, lot 6) : une version pour
// l'Indonésie, au vouvoiement (« Anda »), comme la console. Les écrans cités portent leur libellé de `web/lib/langues/id.json`. Sans gabarit
// d'en-tête : le menu et le pied français passent par `indonesien/entete.json`.
// `traduire.ts` génère les pages ; `tests/vitrine-indonesien.test.ts` les tient.
import type { LangueTraduite } from './langues-traduites';
import { typographie } from './allemand';
import { JUMELLES } from './jumelles-en';
import { JUMELLES_ID } from './jumelles-id';

/** Ce qui a encore l'air français dans un texte indonésien. L'indonésien s'écrit sans accent ni élision : le moindre accent est français. */
export const FRANCAIS_ID = /[àâçéèêëîïôœûùü]|(?<!\p{L})(?:une|des|du|au|aux|ce|cette|faut|vous|votre|vos|pour|avec|sans|dans|chaque|est|sont|et|ou|les|sur|par|voir|savoir|fermer|installez|choisissez|collez|ajoutez|reliez|utilitaire|relance|rappel|connexion|depuis)(?!\p{L})|(?<!\p{L})(?:[cdjlmnst]|qu)’(?=\p{L})/iu;

/** L'adresse postale du pied, et le français cité exprès : ce que Meta (dans le film), la carte HubSpot ou un message affichent en français. */
export const FRANCAIS_CITE_ID: readonly string[] = [
  '6, rue d’Armaillé 75017 Paris', 'La French Tech', 'Léa', 'Gan Prévoyance', 'Mieux Assuré', 'Vélo Rapide', '“Rendre au robot”', '“Envoyer le modèle”', '“(aperçu)”', '“à vous”', '“automatique: campagne Rentrée”', '“automatique : campagne Rentrée”', 'kampanye Rentrée', '“Ignorer et terminer la configuration”', '“Bonjour à vous”',
  '“RDV pris (Calendly)”', '“Date du RDV (Calendly)”', '“lundi 7 décembre à 14 h”', '“Pièce reçue le …”', '“Je lance le test.”',
];

export const INDONESIEN: LangueTraduite<'id'> = {
  nom: 'Bahasa Indonesia',
  hreflang: 'id',
  drapeau: '<svg viewBox="0 0 20 14" aria-hidden="true"><rect width="20" height="14" fill="#FFF"/><rect width="20" height="7" fill="#CE1126"/></svg>',
  dictionnaires: 'indonesien',
  cle: 'id', jumelles: JUMELLES_ID, repli: JUMELLES, lang: 'id', locale: 'id_ID', inLanguage: 'id', francais: FRANCAIS_ID,
  finition: typographie('“', '”'),
  voulu: FRANCAIS_CITE_ID,
};
