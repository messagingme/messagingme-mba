import type { Pool } from 'pg';
import { scenariosQuiPortent } from '../workflow/scenarios-du-bloc.pg';

/**
 * LES SCÉNARIOS QUI ENVOIENT PAR UNE BOÎTE OU PAR UN MODÈLE D'E-MAIL (lot 1 du CSM virtuel, B10, livraison 7b) : ceux dont
 * un graphe (en ligne, programmé ou brouillon) porte un bloc « Envoi de mail » qui les désigne, par la lecture commune
 * des blocs (`src/workflow/scenarios-du-bloc.pg.ts`).
 */
export async function scenariosQuiEnvoient(
  pool: Pool, tenantId: string, cible: { emailAccountId: string } | { templateId: string },
): Promise<string[]> {
  return scenariosQuiPortent(pool, tenantId, { type: 'email', data: cible });
}
