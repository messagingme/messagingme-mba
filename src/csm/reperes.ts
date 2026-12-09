import { REPERES_CSM, repereCsm, type RepereCsm } from '../../web/lib/partage/reperes-csm';

/**
 * LES ZONES QUE LE CSM DE LA CONSOLE MONTRE, côté serveur (lot 4 du CSM virtuel, livraison 4.4) : l'outil de séance
 * `montrer` ouvre l'écran d'un repère et le panneau entoure son élément ; un lien `[phrase](repere:cle)` du texte du CSM
 * tire une flèche de la phrase vers la zone. La liste vit dans `web/lib/partage/reperes-csm.ts`, que la console lit aussi :
 * le panneau ne vise que ce qu'elle nomme. `tests/csm-reperes.test.ts` vérifie chaque écran contre la carte de la console
 * et chaque `data-testid` contre `web/`.
 */
export type Repere = RepereCsm;
export const REPERES = REPERES_CSM;
export const repere = repereCsm;

/** Le chemin de l'écran d'un repère, son onglet ou son volet compris ; `null` sans écran (la page déjà ouverte). */
export function cheminDuRepere(r: Repere): string | null {
  return r.chemin;
}
