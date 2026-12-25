import type { Pool } from 'pg';

/**
 * LA GARDE DU CRITÈRE « SEGMENT KLAVIYO » (intégration Klaviyo, lot B, livraison B2), à part du magasin Klaviyo et sans
 * autre dépendance : `PgContactStore` l'importe, et le magasin Klaviyo importe `PgContactStore` (un cycle sinon), comme la
 * garde des segments Shopify (`src/shopify/etiquettes-garde.ts`).
 */

/** Le nom du critère dans la phrase d'un refus, celui de la validation (`src/crm/contact-filters.ts`). */
const CRITERE = 'filtre « segment Klaviyo »';

/**
 * 🔴 LA GARDE, partagée par toutes les lectures par filtres (`PgContactStore`) : la phrase du refus, ou `null`. Chaque
 * segment visé doit être connu de l'espace (Klaviyo branché, la liste lue), suivi, encore chez Klaviyo et lu en entier au
 * moins une fois ; sinon le critère est REFUSÉ et la phrase nomme le segment (le nom qu'on avait pour un segment
 * supprimé), jamais « personne », qui serait une campagne vide prise pour une vérité. Lu, il s'applique, même à zéro fiche ;
 * une clé refusée depuis ne l'empêche pas (les membres de la dernière lecture complète restent). Aucun segment visé, aucune
 * requête.
 */
export async function refusDesSegmentsKlaviyo(pool: Pick<Pool, 'query'>, tenantId: string, segments: readonly string[]): Promise<string | null> {
  if (segments.length === 0) return null;
  const res = await pool.query<{ segment_id: string; nom: string; suivi: boolean; absent: boolean; lu: boolean }>(
    `select s.segment_id, s.nom, s.suivi, s.absent_le is not null as absent, s.lu_le is not null as lu
       from klaviyo_segments s where s.tenant_id = $1 and s.segment_id = any($2::text[])`,
    [tenantId, [...segments]],
  );
  const connus = new Map(res.rows.map((r) => [r.segment_id, r]));
  for (const id of segments) {
    const s = connus.get(id);
    if (!s) {
      return `${CRITERE} : le segment ${id} n’est pas connu de cet espace. Les segments se lisent une fois Klaviyo branché `
        + '(Tools > Intégrations > Klaviyo, ou connect_klaviyo depuis votre IA).';
    }
    if (s.absent) return `${CRITERE} : le segment « ${s.nom} » n’existe plus dans votre compte Klaviyo.`;
    if (!s.suivi) {
      return `${CRITERE} : le segment « ${s.nom} » n’est pas suivi. Choisissez-le dans Tools > Intégrations > Klaviyo, ou par `
        + 'sync_klaviyo_segments depuis votre IA, puis réessayez quand il a été lu.';
    }
    if (!s.lu) return `${CRITERE} : les profils du segment « ${s.nom} » n’ont pas encore été lus. Réessayez quand la synchronisation a abouti.`;
  }
  return null;
}
