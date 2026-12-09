import type { OutilExpose } from '../../agent/llm/chat-client';
import type { DepsMcp } from '../../mcp/outils';
import { traiterMessage, type ContexteMcp, type ReponseRpc } from '../../mcp/serveur';
import { outilsDuCsmConsole } from './outils';

/**
 * LES OUTILS MCP DU CSM DE LA CONSOLE, SUR LE CHEMIN DU SERVEUR MCP (lot 4, livraison 4.2). L'exécuteur ne réécrit aucune
 * garde : il passe par `traiterMessage`, comme Claude Code, donc par le gel de l'offre, la filière application, le refus
 * des clés inconnues, l'écran de ce qui vient d'être fait et le journal (`via: 'csm'`, l'accès `csm:<séance>`). Au nom de
 * l'admin dont la séance est ouverte (`autorisationId: null` : il n'a pas d'autorisation OAuth), et seulement pour les
 * outils de la console (`outilsDuCsmConsole`), vérifiés une seconde fois au pas.
 */

/** Ce qu'un outil a rendu, tel que le fil le garde : son texte, s'il a refusé ou échoué, et l'écran de ce qu'il a fait. */
export interface ResultatOutilCsm {
  texte: string;
  erreur: boolean;
  ecran: string | null;
}

/** Qui appelle : l'espace, l'admin, sa séance. */
export interface AppelantCsm {
  tenantId: string;
  userId: string;
  seanceId: string;
}

export interface ExecuteurOutilsCsm {
  /** Les outils MCP de la console, tels que le modèle les reçoit (leur schéma, celui que `tools/list` annonce). */
  lister(): Promise<OutilExpose[]>;
  appeler(qui: AppelantCsm, nom: string, args: Record<string, unknown>): Promise<ResultatOutilCsm>;
}

const SCOPES: string[] = ['mcp:read', 'mcp:write'];

/** Le contexte d'un appel : l'admin de la séance, sans autorisation OAuth, au nom de sa séance. */
function contexte(qui: AppelantCsm): ContexteMcp {
  return {
    tenantId: qui.tenantId,
    scopes: SCOPES,
    personne: { userId: qui.userId, autorisationId: null },
    acces: `csm:${qui.seanceId}`,
    via: 'csm',
  };
}

/** Un bloc de texte qui ne porte que `{ ecran }` : celui que le serveur ajoute après une écriture (`adresseEcran`). */
function ecranDuBloc(texte: string): string | null {
  try {
    const v: unknown = JSON.parse(texte);
    if (typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).length === 1) {
      const ecran = (v as { ecran?: unknown }).ecran;
      return typeof ecran === 'string' ? ecran : null;
    }
  } catch {
    // Ce n'est pas le bloc de l'écran.
  }
  return null;
}

/** La réponse JSON-RPC lue en résultat d'outil : ses blocs de texte, une image dite, l'écran rendu à part. */
export function resultatDeLaReponse(r: ReponseRpc): ResultatOutilCsm {
  if (r === null) return { texte: 'Aucune réponse de l’outil.', erreur: true, ecran: null };
  if ('error' in r) return { texte: r.error.message, erreur: true, ecran: null };
  const res = r.result as { content?: unknown; isError?: unknown } | null;
  const blocs = Array.isArray(res?.content) ? res.content as Array<{ type?: unknown; text?: unknown }> : [];
  let ecran: string | null = null;
  const textes: string[] = [];
  for (const b of blocs) {
    if (b.type === 'text' && typeof b.text === 'string') {
      ecran = ecran ?? ecranDuBloc(b.text);
      textes.push(b.text);
    } else if (b.type === 'image') {
      textes.push('[une image, que la console montre à la personne]');
    }
  }
  return { texte: textes.join('\n'), erreur: res?.isError === true, ecran };
}

let compteur = 0;

export function creerExecuteurCsm(deps: DepsMcp): ExecuteurOutilsCsm {
  let liste: OutilExpose[] | null = null;
  return {
    async lister() {
      if (liste !== null) return liste;
      // La liste de `tools/list` ne dépend ni de l'espace ni de la personne au-delà de « une personne est là » : un appelant
      // factice suffit, et le résultat se garde pour la vie du processus (les schémas ne changent qu'au déploiement).
      const r = await traiterMessage(deps, contexte({ tenantId: '', userId: '', seanceId: '' }), { jsonrpc: '2.0', id: 0, method: 'tools/list' });
      const permis = new Set(outilsDuCsmConsole());
      const tous = r !== null && 'result' in r ? (r.result as { tools?: Array<{ name: string; description: string; inputSchema: unknown }> }).tools ?? [] : [];
      liste = tous.filter((o) => permis.has(o.name)).map((o) => ({ name: o.name, description: o.description, parameters: o.inputSchema }));
      return liste;
    },
    async appeler(qui, nom, args) {
      compteur += 1;
      const r = await traiterMessage(deps, contexte(qui), { jsonrpc: '2.0', id: compteur, method: 'tools/call', params: { name: nom, arguments: args } });
      return resultatDeLaReponse(r);
    },
  };
}

/** L'exécuteur d'un serveur monté sans le câblage MCP (les tests, l'auto-attaque) : chaque outil refuse, rien ne casse. */
export const executeurSansOutils: ExecuteurOutilsCsm = {
  lister: async () => [],
  appeler: async () => ({ texte: 'Les outils de Messaging Me ne sont pas branchés sur ce serveur.', erreur: true, ecran: null }),
};
