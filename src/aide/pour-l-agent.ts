import type { FicheTrouvee, KnowledgeStore } from '../agent/knowledge';
import type { DepotAide, FicheAide } from './fiches';

/**
 * L'AGENT DE L'ESPACE D'AIDE SAIT CE QUE SAIT LE BOT D'AIDE DE LA CONSOLE (Julien, 2026-12-23) : toutes les fiches d'aide,
 * lues dans la table du bot, donc à jour à chaque `aide:charger` sans rien recopier, en plus des siennes (les tarifs, les
 * pannes connues). 🔴 Pour le seul espace d'aide : ces fiches parlent de NOTRE console, l'agent d'un client n'a pas à les
 * servir à ses propres clients. Il ne reçoit rien d'autre du produit : ce qu'il n'a pas, personne ne peut le lui faire dire.
 */
export function avecFichesDAide(propres: KnowledgeStore, aide: DepotAide, espaceAide: string | null): KnowledgeStore {
  if (espaceAide === null) return propres;
  // Préfixé : les deux tables ont leurs identifiants, une fiche d'aide ne se confond pas avec une fiche de l'agent.
  const fiche = ({ id, titre, corps, termesTrouves, couverture, proximiteTitre, similarite }: FicheAide): FicheTrouvee => ({
    id: `aide:${id}`, titre, corps, sourceUrl: null, termesTrouves, couverture, proximiteTitre,
    ...(similarite === undefined ? {} : { similarite }),
  });
  return {
    chercher: async (tenantId, agentId, requete, limite) => {
      const siennes = await propres.chercher(tenantId, agentId, requete, limite);
      return tenantId === espaceAide ? [...siennes, ...(await aide.chercher(requete, limite)).map(fiche)] : siennes;
    },
    chercherParVecteur: async (tenantId, agentId, vecteur, limite) => {
      const siennes = await propres.chercherParVecteur?.(tenantId, agentId, vecteur, limite) ?? [];
      return tenantId === espaceAide ? [...siennes, ...(await aide.chercherParVecteur?.(vecteur, limite) ?? []).map(fiche)] : siennes;
    },
  };
}
