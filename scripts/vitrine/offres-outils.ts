// scripts/vitrine/offres-outils.ts
// L'offre qu'ouvre un outil MCP, pour les étiquettes de la vitrine (plan `docs/superpowers/plans/2026-10-28-vitrine-cas-mcp.md`,
// point 5) : le calcul vit dans `src/offres/offre-des-outils.ts` (la consigne du CSM de la console le lit en production) ;
// ce fichier ne garde que l'étiquette HTML de la vitrine. `tests/vitrine-cas.test.ts` refuse une page restée en arrière.
import { NOMS_OFFRES } from '../../src/offres/offre-des-outils';
import type { Offre } from '../../src/offres/offres';
import type { Langue } from './cas-textes';

export { NOMS_OFFRES, offreDeLaCarte, offreDeLaFonction, offreDeLOutil } from '../../src/offres/offre-des-outils';

/** L'étiquette d'une offre, la même sur toutes les pages (`.bt-offre` dans `site.css`, mise en avant hors de la Free). */
export const etiquetteDOffre = (offre: Offre, langue: Langue): string =>
  `<span class="bt-offre" data-etiquette="${offre}">${langue === 'fr' ? `Offre ${NOMS_OFFRES.fr[offre]}` : `${NOMS_OFFRES.en[offre]} plan`}</span>`;
