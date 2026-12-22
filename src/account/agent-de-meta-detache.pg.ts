import type { PoolClient } from 'pg';
import { consommateurMba } from '../agent/consommateur';

/**
 * L'AGENT DE META D'UN NUMÉRO QUE L'ESPACE N'A PLUS (déconnecté, ou revenu sous un autre identifiant) : il vit chez Meta
 * sur l'ancien compte. Ses consentements d'outils et sa liste s'effacent, il s'éteint dans les réglages, et le répondeur
 * repasse de `mba` à `equipe`. Dans la transaction de l'appelant.
 */
export async function oublierAgentDeMeta(client: PoolClient, tenantId: string, numeros: readonly string[]): Promise<void> {
  await client.query(
    'delete from agent_tool_consommateurs where tenant_id = $1 and consommateur = any($2::text[])',
    [tenantId, numeros.map(consommateurMba)],
  );
  await client.query('delete from mba_liste where tenant_id = $1', [tenantId]);
  await client.query(
    `update tenant_settings
        set mba_enabled = false,
            repondeur_mode = case when repondeur_mode = 'mba' then 'equipe' else repondeur_mode end
      where tenant_id = $1`,
    [tenantId],
  );
}
