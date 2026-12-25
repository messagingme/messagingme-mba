import { disponibiliteEquipe, MODE_TRANSFERT_DEFAUT } from '../agent/disponibilite-equipe';
import { cacheCourt } from '../lib/cache-court';
import type { TenantSettings } from '../settings/store.pg';

type Horaires = Pick<TenantSettings, 'agentTransfertMode' | 'timezone' | 'businessHours'>;

/** Le panneau d'un visiteur qui attend se relit toutes les deux secondes : les réglages d'un espace se gardent un peu. */
const DUREE_MS = 30_000;

/**
 * QUAND L'ÉQUIPE REPREND, pour le visiteur qu'elle fait attendre : les horaires de l'espace et son réglage de transfert, les mêmes que
 * l'agent IA annonce (`disponibiliteEquipe`). `null` : elle est là, ou il n'y a rien à promettre.
 */
export function creerRepriseDeLEquipe(
  reglages: { get(tenantId: string): Promise<Horaires> }, maintenant: () => Date = () => new Date(),
): (tenantId: string) => Promise<Date | null> {
  const gardes = cacheCourt<Horaires>(DUREE_MS);
  return async (tenantId) => {
    const r = await gardes.lire(tenantId, () => reglages.get(tenantId));
    return disponibiliteEquipe(r.agentTransfertMode ?? MODE_TRANSFERT_DEFAUT, maintenant(), r.timezone, r.businessHours).reouverture;
  };
}
