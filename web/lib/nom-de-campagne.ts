import { LIBELLES_EVENEMENTS } from './partage/shopify-messages';
import { LIBELLES_AUTOMATIONS_WOO } from './partage/woocommerce-messages';

type Libelle = readonly [fr: string, en: string];

/** Le segment que le serveur écrit pour un libellé d'automation : son français, en minuscules. */
const enMinuscules = (libelles: Readonly<Record<string, Libelle>>): ReadonlyArray<readonly [string, Libelle]> =>
  Object.values(libelles).map((l) => [l[0].toLowerCase(), l] as const);

/**
 * Les lignes de Campagnes que le serveur NOMME : `<marque> · <segment français>`, puis ` · <suite>` (le numéro de la
 * commande, le nom de la ligne HubSpot). Ce nom est un contrat en base (l'attribution des ventes reconnaît une ligne par
 * lui : `PREFIXE_LIGNE_SHOPIFY`, `PREFIXE_LIGNE_WOO`, `nomDansCampagnes`), donc il ne change pas : c'est l'écran qui
 * traduit le segment. « HubSpot · workflow … » n'a rien à traduire.
 */
const LIGNES_NOMMEES: ReadonlyArray<readonly [marque: string, segments: ReadonlyArray<readonly [string, Libelle]>]> = [
  ['Shopify · ', enMinuscules(LIBELLES_EVENEMENTS)],
  ['WooCommerce · ', enMinuscules(LIBELLES_AUTOMATIONS_WOO)],
  ['HubSpot · ', [['étape', ['Étape du deal', 'Deal stage']], ['rendez-vous', ['Rendez-vous', 'Appointment']]]],
];

/**
 * Le nom d'une campagne, dans la langue de la console. La ligne d'une automation Shopify, WooCommerce ou HubSpot naît
 * sous un nom français : son segment se traduit, sa marque et sa suite restent. En français, et pour tout autre nom (une
 * campagne nommée par le client, un envoi de l'API), le nom ressort tel quel.
 */
export function nomDeCampagne(nom: string, t: (fr: string, en: string) => string): string {
  for (const [marque, segments] of LIGNES_NOMMEES) {
    if (!nom.startsWith(marque)) continue;
    const reste = nom.slice(marque.length);
    const trouve = segments.find(([segment]) => reste === segment || reste.startsWith(`${segment} · `));
    if (!trouve) return nom;
    const [segment, libelle] = trouve;
    const traduit = t(...libelle);
    return traduit === libelle[0] ? nom : `${marque}${traduit}${reste.slice(segment.length)}`;
  }
  return nom;
}
