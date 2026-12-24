import { OUTILS } from '../../src/mcp/outils';
import { outilsDeLAgence } from '../../src/mcp/outils-agence';
import { mcpAgenceInerte } from '../routes-inertes';

/** Tous les outils que la parité connaît : ceux de la console, et ceux d'une agence, hors du catalogue commun (`src/mcp/outils-agence.ts`). */
export const TOUS_LES_OUTILS = [...OUTILS, ...outilsDeLAgence(mcpAgenceInerte)];
