// scripts/vitrine/espagnol.ts
// L'espagnol du site (2026-12-30, plan docs/superpowers/plans/2026-12-29-vitrine-neuf-langues.md, lot 3) : une seule version pour
// l'Espagne et l'Amérique latine, au vouvoiement (« usted »), comme la console. Les écrans cités portent leur libellé de
// `web/lib/langues/es.json`. Sans gabarit d'en-tête : le menu et le pied français passent par `espagnol/entete.json`.
// `traduire.ts` génère les pages ; `tests/vitrine-espagnol.test.ts` les tient.
import type { LangueTraduite } from './langues-traduites';
import { JUMELLES } from './jumelles-en';
import { JUMELLES_ES } from './jumelles-es';

/**
 * Ce qui a encore l'air français dans un texte espagnol. « le », « les », « un », « une » (« se une »), « sur » et
 * « ni » sont aussi des mots espagnols : ils n'y sont pas. Les bornes de mot sont celles de l'Unicode (« está » contiendrait « est » avec `\b`).
 */
export const FRANCAIS_ES = /[èùîûœëêàçôâ]|(?<!\p{L})(?:des|du|au|aux|il|ce|ne|faut|vous|votre|vos|pour|avec|sans|dans|chaque|qui|est|sont|et|voir|savoir|fermer|installez|choisissez|collez|ajoutez|reliez|utilitaire|relance|rappel|connexion|depuis)(?!\p{L})|(?<!\p{L})(?:[ldjnmst]|qu)’/iu;

/** L'adresse postale du pied, et le français cité exprès : ce que Meta (dans le film), la carte HubSpot ou un message affichent en français. */
export const FRANCAIS_CITE_ES: readonly string[] = [
  '6, rue d’Armaillé 75017 Paris', '«Ignorer et terminer la configuration»', '«Rendre au robot»', '«Envoyer le modèle»', '«(aperçu)»',
  '«à vous»', '«Bonjour à vous»', '«RDV pris (Calendly)»', '«Date du RDV (Calendly)»', '«lundi 7 décembre à 14 h»', '«Pièce reçue le …»',
];

/** Entre deux balises : ni espace avant « : ; ? ! », ni espace dans les guillemets, que le français laisse autour d'un lien ou d'un gras. */
export const typographieEs = (h: string): string => h.replace(/(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)|>([^<]*)(?=<)/g,
  (_, bloc: string | undefined, t: string | undefined) => (bloc !== undefined ? bloc : `>${t!
    .replace(/(?:&nbsp;|\u00a0|\u202f)([:;?!])/g, '$1')
    .replace(/«(?:&nbsp;|\u00a0|\u202f| )/g, '«')
    .replace(/(?:&nbsp;|\u00a0|\u202f| )»/g, '»')}`))
  // « <code>outil</code> : » : l'espace simple d'après une balise fermante.
  .replace(/(<\/(?:code|strong|b|em|a)>) (?=[:;?!](?:\s|<))/g, '$1');

export const ESPAGNOL: LangueTraduite<'es'> = {
  nom: 'Español',
  hreflang: 'es',
  drapeau: '<svg viewBox="0 0 20 14" aria-hidden="true"><rect width="20" height="14" fill="#C60B1E"/><rect y="3.5" width="20" height="7" fill="#FFC400"/></svg>',
  dictionnaires: 'espagnol',
  cle: 'es', jumelles: JUMELLES_ES, repli: JUMELLES, lang: 'es', locale: 'es_ES', inLanguage: 'es', francais: FRANCAIS_ES,
  finition: typographieEs,
  voulu: FRANCAIS_CITE_ES,
};
