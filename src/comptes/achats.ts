import { refus, type Refus } from '../lib/issue';
import type { OffreEspace } from '../offres/offre.pg';

/**
 * LA FORMULE, LE NUMÉRO FOURNI ET LA LIGNE DE CRÉDIT SE RÈGLENT DEPUIS LE COMPTE (comptes à plusieurs numéros, lot 2). Un
 * numéro ajouté à un compte vit sur la formule de son principal : il n'en prend pas une à lui, ni essai, ni numéro fourni,
 * ni ligne de crédit. Trois portes, une règle, comme chez un marchand (`src/agences/achats.ts`) : les routes
 * (`ajouteRefuse`, lu par `etapeAchats`), les outils de Claude et du CSM (`ACHATS_DU_COMPTE`, `src/mcp/serveur.ts`), et le
 * « oui » d'une mise en ligne. Son crédit d'IA, son crédit de messages et l'abonnement de son propre numéro lui restent.
 */
export const REFUS_ESPACE_AJOUTE = refus(409, 'Cela se règle depuis le compte : ouvrez l’espace de votre premier numéro.', { code: 'gere_par_le_compte' });

/** Le refus d'un achat de la formule depuis un numéro ajouté, ou `null` (un principal, un espace seul, une offre illisible). */
export function refusDAchatDuCompte(compte: OffreEspace['compte']): Refus | null {
  return compte?.ajoute === true ? REFUS_ESPACE_AJOUTE : null;
}
