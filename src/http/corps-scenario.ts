import { z } from 'zod';
import { parseGraph } from '../workflow/graph';
import { nonEmpty } from './scope';

/*
 * LES CORPS DES DEUX SAUVEGARDES DU BUILDER, LUS PAR LEUR SCHÉMA (lot 1 du CSM virtuel, B10, livraison 8c-5), exportés pour
 * la parité des champs (`tests/parite/champs.ts`), qui les compare à `create_scenario` et `update_scenario`.
 *
 * 🔴 La console envoie un `PATCH /workflows/:id` à chaque enregistrement automatique de l'éditeur, et au départ de la page :
 * un corps légitime refusé couperait l'édition de tout scénario, et un graphe lu autrement changerait ce qui s'exécute à la
 * publication. Le schéma ne dit donc que ce que la lecture d'avant faisait : le nom, un texte non blanc, rendu sans ses
 * blancs ; le graphe, jugé par `parseGraph` lui-même, sans copie de ses règles, qui en rend le graphe propre, celui qui part
 * vers `mintNodeCodes` et la base. Les routes lisent chaque champ à sa place (`.shape`), le nom avant le graphe :
 * `parseGraph` peut lever (une position dont la forme nombre lève, `{ "x": { "valueOf": 1, "toString": 1 } }`), et ne lève
 * alors qu'après le refus du nom, comme avant. Aucun `.strict()` : une clé inconnue reste ignorée.
 */

/** Le refus d'un graphe, la phrase des deux routes. */
export const GRAPHE_INVALIDE = 'graphe invalide (nodes/edges, types, arêtes orphelines)';

/** Le nom d'un scénario : un texte non blanc (`nonEmpty`, `min(1)` le disant au schéma JSON), rendu sans ses blancs. */
const nomDuScenario = z.string().min(1).refine(nonEmpty).trim();

/**
 * Le graphe du Builder : `parseGraph` le juge et en rend le graphe propre (les clés inconnues retirées), ou le refuse.
 * Absent, rien n'est lu : la création démarre vide, la modification ne touche pas au graphe. `null` n'est pas une absence.
 */
const grapheDuBuilder = z.unknown().transform((v, ctx) => {
  const graphe = parseGraph(v);
  if (graphe === null) {
    ctx.addIssue({ code: 'custom', message: GRAPHE_INVALIDE });
    return z.NEVER;
  }
  return graphe;
}).optional();

/** `POST .../workflows` : le nom, requis ; le graphe, facultatif. */
export const corpsCreationScenario = z.object({ name: nomDuScenario, graph: grapheDuBuilder });

/** `PATCH .../workflows/:id` : le nom et le graphe, chacun facultatif ; `null` est refusé, comme avant. */
export const corpsModificationScenario = z.object({ name: nomDuScenario.optional(), graph: grapheDuBuilder });
