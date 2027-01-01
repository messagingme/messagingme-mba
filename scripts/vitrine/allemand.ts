// scripts/vitrine/allemand.ts
// L'allemand du site (2026-12-30, plan docs/superpowers/plans/2026-12-29-vitrine-neuf-langues.md, lot 4) : une version pour
// l'Allemagne, l'Autriche et la Suisse, au vouvoiement (« Sie »), comme la console. Les écrans cités portent leur libellé de
// `web/lib/langues/de.json`. Sans gabarit d'en-tête : le menu et le pied français passent par `allemand/entete.json`.
// `traduire.ts` génère les pages ; `tests/vitrine-allemand.test.ts` les tient.
import type { LangueTraduite } from './langues-traduites';
import { JUMELLES } from './jumelles-en';
import { JUMELLES_DE } from './jumelles-de';

/** Ce qui a encore l'air français dans un texte allemand. « des », « an », « plus » et « Text » sont aussi allemands : ils n'y sont pas, « à » non plus (« 3 à 5 »). */
export const FRANCAIS_DE = /[èùîûœëêçôâ]|(?<!\p{L})(?:une|du|au|aux|il|ce|ne|faut|vous|votre|vos|pour|avec|sans|dans|chaque|qui|est|sont|et|ou|le|la|les|sur|par|voir|savoir|fermer|installez|choisissez|collez|ajoutez|reliez|utilitaire|relance|rappel|connexion|depuis|modèle|modèles|numéro)(?!\p{L})|(?<!\p{L})(?:[ldjnmst]|qu)’/iu;

/** L'adresse postale du pied, et le français cité exprès : ce que Meta (dans le film), la carte HubSpot ou un message affichent en français. */
export const FRANCAIS_CITE_DE: readonly string[] = [
  '6, rue d’Armaillé 75017 Paris', 'La French Tech', '„Rendre au robot“', '„Envoyer le modèle“', '„(aperçu)“', '„à vous“', '„Bonjour à vous“',
  '„RDV pris (Calendly)“', '„Date du RDV (Calendly)“', '„lundi 7 décembre à 14 h“', '„Pièce reçue le …“', '„Je lance le test.“',
];

/** Entre deux balises : ni espace avant « : ; ? ! », ni avant la virgule d'après un gras, et des guillemets allemands collés, là où le français entoure un lien ou un gras. */
export const typographie = (ouvrant: string, fermant: string) => (h: string): string => h.replace(/(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)|>([^<]*)(?=<)/g,
  (_, bloc: string | undefined, t: string | undefined) => (bloc !== undefined ? bloc : `>${t!
    .replace(/(?:&nbsp;|\u00a0|\u202f)([:;?!])/g, '$1')
    .replace(/«(?:&nbsp;|\u00a0|\u202f| )?/g, ouvrant)
    .replace(/(?:&nbsp;|\u00a0|\u202f| )?»/g, fermant)}`))
  .replace(/(<\/(?:code|strong|b|em|a)>) (?=[,.:;?!](?:\s|<))/g, '$1');
export const typographieDe = typographie('„', '“');

export const ALLEMAND: LangueTraduite<'de'> = {
  nom: 'Deutsch',
  hreflang: 'de',
  drapeau: '<svg viewBox="0 0 20 14" aria-hidden="true"><rect width="20" height="14" fill="#000"/><rect y="4.67" width="20" height="4.67" fill="#D00"/><rect y="9.33" width="20" height="4.67" fill="#FFCE00"/></svg>',
  dictionnaires: 'allemand',
  cle: 'de', jumelles: JUMELLES_DE, repli: JUMELLES, lang: 'de', locale: 'de_DE', inLanguage: 'de', francais: FRANCAIS_DE,
  finition: typographieDe,
  voulu: FRANCAIS_CITE_DE,
};
