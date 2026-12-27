import type { Pool } from 'pg';
import { ATTEND_UN_HUMAIN_SQL, premierSansReponse } from './a-traiter-hubspot.pg';
import { ecritureSql, type PorteeActeur } from './assignment';

/** Une conversation qui vient d'entrer dans « À traiter ». */
export interface AttenteRecente {
  id: string;
  nom: string | null;
  waId: string;
  apercu: string | null;
  /** L'instant où quelqu'un s'est mis à attendre : la console ne sonne qu'une fois pour lui. */
  depuis: string;
}

/** Passé ce délai, une entrée n'est plus une nouvelle : la pastille la dit encore, la cloche non. */
const RECENT = `now() - interval '5 minutes'`;
/**
 * Et avant celui-ci, elle attend encore son tour : un fil ouvert se relit toutes les quatre secondes et passe « lu ». Sans ce délai, la
 * conversation qu'une personne est en train de tenir sonnerait à chaque message chez toutes les autres.
 */
const LAISSE_LE_TEMPS_DE_LIRE = `now() - interval '6 seconds'`;
/** La dernière fois que quelqu’un l’a ouverte. */
const OUVERTE_LE = `coalesce(c.last_read_at, to_timestamp(0))`;

/**
 * CE QUI FAIT SONNER LA CONSOLE, quel que soit le canal. « Attend un humain » est la règle de la page HubSpot : un fil auquel un robot va
 * répondre ne sonne pas. Un e-mail reçu, si : aucun robot n'y répond. Et il concerne cette personne, comme sa pastille.
 *
 * L'attente part de l'escalade, sinon du premier message resté sans réponse, que personne n'a encore ouverts : qui insiste ne sonne pas une
 * seconde fois, et un « merci » lu sans y répondre ne rend pas muette la question d'après. Une réaction (👍) ne demande rien.
 *
 * Les deux premières lectures bornent le reste à ce qui a bougé (`conversations_tenant_recent_idx`, `conversations_control_held_idx`) :
 * cette requête part toutes les dix secondes de chaque console dont la cloche est allumée.
 */
export class PgGuetInbox {
  constructor(private readonly pool: Pick<Pool, 'query'>) {}

  /** La conversation entrée en dernier, depuis moins de cinq minutes ; `null` : personne ne vient de se mettre à attendre. */
  async derniereAttente(tenantId: string, portee: PorteeActeur): Promise<AttenteRecente | null> {
    const params: unknown[] = [tenantId];
    const concerne = ecritureSql(portee, params);
    const r = await this.pool.query<{ id: string; nom: string | null; wa_id: string; apercu: string | null; depuis: Date }>(
      `with bougees as (
         select id from conversations where tenant_id = $1 and last_message_at > ${RECENT}
          union
         select id from conversations where tenant_id = $1 and control_owner <> 'app_workflow' and control_changed_at > ${RECENT}
       ), attendent as (
         select c.id, c.wa_id, ct.profile_name as nom, left(c.last_preview, 140) as apercu,
                greatest(
                  case when not (${ATTEND_UN_HUMAIN_SQL}) then null
                       when c.escaladee_le > ${OUVERTE_LE} then c.escaladee_le
                       else ${premierSansReponse('c.id', ` and m.type is distinct from 'reaction' and m.created_at > ${OUVERTE_LE}`)} end,
                  case when c.email_a_traiter_le > ${OUVERTE_LE} and c.archived_at is null and ct.blocked_at is null then c.email_a_traiter_le end
                ) as depuis
           from bougees b
           join conversations c on c.id = b.id
           left join contacts ct on ct.id = c.contact_id
          where c.tenant_id = $1 and ${concerne}
       )
       select * from attendent where depuis > ${RECENT} and depuis < ${LAISSE_LE_TEMPS_DE_LIRE} order by depuis desc, id desc limit 1`,
      params,
    );
    const l = r.rows[0];
    return l === undefined ? null : { id: l.id, nom: l.nom, waId: l.wa_id, apercu: l.apercu, depuis: l.depuis.toISOString() };
  }
}
