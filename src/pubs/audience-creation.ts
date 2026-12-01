import type { ContactFilters } from '../crm/contact-store.pg';
import type { AudiencePoussee } from './audiences.pg';

/**
 * LA CRÉATION D'UNE AUDIENCE DEPUIS UN SEGMENT (lot 1 du plan des audiences depuis un segment) : l'assemblage des
 * trois gestes, isolé du câblage pour qu'il soit exercé sans Meta, sans base et sans file.
 */

/** Ce que le client voit de l'audience dans son Gestionnaire de publicités, sous le nom qu'il a choisi. */
export const DESCRIPTION_AUDIENCE = 'Liste de clients poussée par Messaging Me depuis un segment de contacts.';

export interface DepsCreationAudience {
  creerChezMeta(tenantId: string, nom: string, description: string): Promise<{ audienceId: string; comptePubId: string }>;
  inscrire(tenantId: string, v: {
    audienceId: string; comptePubId: string; nom: string; filtres: ContactFilters; creePar: string | null;
  }): Promise<AudiencePoussee>;
  enfiler(job: { audiencePubId: string }): Promise<void>;
}

/**
 * Crée l'audience chez Meta, l'inscrit chez nous, puis enfile le premier paquet.
 *
 * 🔴 L'ORDRE EST CELUI-LÀ, ET IL A UN SENS. Créer chez Meta d'abord peut laisser, si l'inscription échoue, une
 * audience VIDE dans le compte du client : visible, inoffensive, supprimable d'un clic. L'ordre inverse laisserait une
 * ligne chez nous qui désigne une audience qui n'existe pas, que la poussée réessaierait indéfiniment contre un 4xx.
 * Entre les deux restes possibles, on choisit celui qui se voit et se nettoie.
 *
 * L'enfilement est le dernier geste : un job perdu laisse une audience `en_cours` que le balayage du lot 2 reprendra,
 * là où une ligne jamais écrite serait définitivement perdue.
 */
export function creerAudienceDepuisSegment(d: DepsCreationAudience): (
  tenantId: string,
  v: { nom: string; filtres: ContactFilters; creePar: string | null },
) => Promise<AudiencePoussee> {
  return async (tenantId, v) => {
    const { audienceId, comptePubId } = await d.creerChezMeta(tenantId, v.nom, DESCRIPTION_AUDIENCE);
    const ligne = await d.inscrire(tenantId, {
      audienceId, comptePubId, nom: v.nom, filtres: v.filtres, creePar: v.creePar,
    });
    await d.enfiler({ audiencePubId: ligne.id });
    return ligne;
  };
}
