import { OUTILS_MCP, type OutilDocumente } from './mcp-outils';
import { FAMILLES_OUTILS } from './partage/familles-outils';

/** Une famille d'outils, ce qu'elle lit et ce qu'elle fait. */
export interface FamilleAutorisee {
  titre: { readonly fr: string; readonly en: string };
  lire: OutilDocumente[];
  agir: OutilDocumente[];
}

const FICHE = new Map(OUTILS_MCP.map((o) => [o.nom, o]));

/**
 * TOUT CE QU'UNE APPLICATION POURRA FAIRE, PAR FAMILLE : le catalogue entier, moins les outils d'un droit non demandé et moins
 * ceux que le serveur masque à cette application (`outilsMasques`). La même règle que `tools/list` (`outilsPour`,
 * `src/mcp/outils.ts`) pour une connexion autorisée ici, qui a toujours une personne ; `tests/consentement-outils.test.ts`
 * compare les deux. Une famille dont il ne reste rien n'est pas nommée.
 *
 * ⚠️ Ce module porte les phrases de tous les outils : la page ne l'importe qu'à la demande.
 */
export function outilsAutorises(droits: readonly string[], outilsMasques: readonly string[]): FamilleAutorisee[] {
  const masques = new Set(outilsMasques);
  return FAMILLES_OUTILS.map((f) => {
    const outils = f.outils.flatMap((nom) => FICHE.get(nom) ?? []).filter((o) => droits.includes(o.scope) && !masques.has(o.nom));
    return { titre: f.titre, lire: outils.filter((o) => o.scope === 'mcp:read'), agir: outils.filter((o) => o.scope === 'mcp:write') };
  }).filter((f) => f.lire.length + f.agir.length > 0);
}
