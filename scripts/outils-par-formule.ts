import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ROUTES_V1 } from '../src/api/openapi/registre';
import { OUTILS } from '../src/mcp/outils';
import type { Offre } from '../src/offres/offres';
import { offreDeLaFonction, offreDeLOutil } from '../src/offres/offre-des-outils';
import type { NomOutilMcp } from '../web/lib/partage/catalogue-mcp';
import { DROIT_CLIENTS } from '../web/lib/partage/droits-api';

/**
 * ÉMET LA PLUS PETITE FORMULE QUI OUVRE CHAQUE OUTIL MCP ET CHAQUE POINT D'API, pour la console (Julien, 2026-12-24 : le nombre
 * d'outils sur les cartes du tunnel, et le tableau des outils par formule). La console ne peut pas importer `src/` : la table
 * est émise depuis le catalogue du serveur, le registre de l'API et la grille des offres. `tests/outils-par-formule.test.ts`
 * la compare à sa génération : un outil ajouté, ou une fonction qui change de formule, rend la CI rouge.
 */
const FORMULE: Readonly<Record<Offre, string>> = { base: 'free', solo: 'solo', pro: 'pro', business: 'business', entreprise: 'entreprise' };

/** Les points d'API d'une formule : sans ceux d'une agence, qu'aucune formule n'ouvre (son espace est en Free, son offre est à part). */
export const POINTS_DES_FORMULES = ROUTES_V1.filter((r) => r.droit !== DROIT_CLIENTS);

const lignes = (paires: ReadonlyArray<readonly [string, Offre]>): string =>
  paires.map(([cle, offre]) => `  ${JSON.stringify(cle)}: '${FORMULE[offre]}',`).sort().join('\n');

export function rendreOutilsParFormule(): string {
  return `import type { NomOutilMcp } from './partage/catalogue-mcp';
import type { FormuleChoisie } from './questions-numero';

/**
 * LA PLUS PETITE FORMULE QUI OUVRE CHAQUE OUTIL MCP ET CHAQUE POINT D'API, ÉMISE. Ne pas éditer à la main : lancer
 * \`npm run offres:outils\`. Sa source est le serveur (\`src/mcp/\`, \`src/api/openapi/registre.ts\`, \`src/offres/offres.ts\`).
 */
export const FORMULE_DES_OUTILS: Readonly<Record<NomOutilMcp, FormuleChoisie>> = {
${lignes(OUTILS.map((o) => [o.nom, offreDeLOutil(o.nom as NomOutilMcp)] as const))}
};

/** Par « MÉTHODE chemin », comme la liste des endpoints de la documentation (\`api-doc-endpoints.ts\`). */
export const FORMULE_DES_POINTS_API: Readonly<Record<string, FormuleChoisie>> = {
${lignes(POINTS_DES_FORMULES.map((r) => [`${r.methode} ${r.chemin}`, offreDeLaFonction(r.fonction ?? null)] as const))}
};
`;
}

const cible = fileURLToPath(new URL('../web/lib/formule-des-outils.ts', import.meta.url));
// Écrit seulement quand le script est lancé pour lui-même : le test l'importe pour comparer.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(cible, rendreOutilsParFormule(), 'utf8');
  // eslint-disable-next-line no-console
  console.log(`${OUTILS.length} outils MCP et ${POINTS_DES_FORMULES.length} points d'API écrits dans web/lib/formule-des-outils.ts`);
}
