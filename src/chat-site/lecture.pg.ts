import type { Pool } from 'pg';
import { estVisiteurSql } from '../crm/identity';
import { ATTEND_UN_MESSAGE_SQL } from '../inbox/store.pg';
import { formulairesDe, reponseDe, type ContenuDuSite } from './contenu';

/** Un message tel que le panneau d'un visiteur le montre. */
export interface MessageDuPanneau {
  /** `conversation_messages.meta_message_id` : le navigateur y reconnaît ses propres envois. */
  id: string;
  de: 'visiteur' | 'site';
  contenu: ContenuDuSite;
  le: Date;
  /** Déjà montré au visiteur. Les siens le sont toujours. */
  lu: boolean;
}

/** Où en est un fil : qui le tient, à qui c'est de parler, et son visiteur. */
export interface EtatDuFil {
  /** Personne de l'équipe ne le tient. */
  robot: boolean;
  /** L'équipe le tient, et c'est à elle de répondre. */
  attendEquipe: boolean;
  /** Depuis combien de temps rien ne s'y est dit, de lui ou de nous. */
  muetDepuisMs: number;
  /** Depuis combien de temps son panneau n'a plus relu ; `null` : jamais relu. */
  vuIlYaMs: number | null;
  /** La page du site où il était alors ; `null` : il ne l'a pas dit. */
  page: string | null;
}

/** Combien de messages d'un fil le panneau montre au plus. */
const MESSAGES_MAX = 100;
/** Le début du dernier message, que sa bulle montre panneau fermé. */
const APERCU_MAX = 120;

/**
 * CE QU'UN VISITEUR LIT, ET RIEN D'AUTRE. 🔴 La route est publique et la RLS est contournée : ces requêtes sont le seul contrôle.
 * L'espace vient du widget, le visiteur de son jeton signé, et chaque requête exige les deux, l'adresse d'un VISITEUR et le canal
 * `site` : ni le fil d'un numéro ni un message WhatsApp ou RCS ne sortent d'ici, même demandés par leur adresse.
 */
const SON_FIL = `c.tenant_id = $1 and c.wa_id = $2 and ${estVisiteurSql('$2')}`;
const DU_VISITEUR = `${SON_FIL} and m.channel = 'site'`;

export class PgLectureDuSite {
  constructor(private readonly pool: Pick<Pool, 'query'>) {}

  /** Où en est le fil de ce visiteur ; `null` : il n'en a pas. */
  async etat(tenantId: string, visiteurId: string): Promise<EtatDuFil | null> {
    const r = await this.pool.query<{ robot: boolean; attend_equipe: boolean; muet_depuis_ms: number; vu_il_y_a_ms: number | null; page: string | null }>(
      `select c.control_owner = 'app_workflow' as robot, (c.control_owner = 'app_human' and ${ATTEND_UN_MESSAGE_SQL}) as attend_equipe,
              (extract(epoch from now() - c.last_message_at) * 1000)::float8 as muet_depuis_ms,
              (extract(epoch from now() - c.visiteur_vu_le) * 1000)::float8 as vu_il_y_a_ms, c.visiteur_page as page
         from conversations c where ${SON_FIL}`,
      [tenantId, visiteurId],
    );
    const l = r.rows[0];
    return l === undefined ? null : { robot: l.robot, attendEquipe: l.attend_equipe, muetDepuisMs: l.muet_depuis_ms, vuIlYaMs: l.vu_il_y_a_ms, page: l.page };
  }

  /** Il est là, sur cette page. */
  async noterPresence(tenantId: string, visiteurId: string, page: string | null): Promise<void> {
    await this.pool.query(`update conversations c set visiteur_vu_le = now(), visiteur_page = $3 where ${SON_FIL}`, [tenantId, visiteurId, page]);
  }

  /** Les derniers messages du fil, du plus ancien au plus récent ; `depuis` : seulement ceux d'après. */
  async fil(tenantId: string, visiteurId: string, depuis: Date | null): Promise<MessageDuPanneau[]> {
    const lignes = await this.pool.query<{ meta_message_id: string; direction: 'in' | 'out'; type: string; body: string | null; contenu: ContenuDuSite | null; joint: boolean; media_nom: string | null; statut: string | null; created_at: Date }>(
      `select m.meta_message_id, m.direction, m.type, m.body, m.contenu, m.media_id is not null as joint, m.media_nom, m.statut, m.created_at
         from conversations c join conversation_messages m on m.conversation_id = c.id
        where ${DU_VISITEUR} and m.meta_message_id is not null and ($3::timestamptz is null or m.created_at > $3::timestamptz)
        order by m.created_at desc, m.id desc limit ${MESSAGES_MAX}`,
      [tenantId, visiteurId, depuis],
    );
    return lignes.rows.reverse().map((l) => ({
      id: l.meta_message_id,
      de: l.direction === 'in' ? 'visiteur' : 'site',
      contenu: l.contenu ?? (l.joint ? { texte: '', joint: { type: l.type, ...(l.media_nom ? { nom: l.media_nom } : {}) } } : { texte: l.body ?? '' }),
      le: l.created_at,
      lu: l.direction === 'in' || l.statut === 'read',
    }));
  }

  /** Combien de NOS messages il n'a pas encore vus, et le dernier texte qu'ils disent. */
  async nonVus(tenantId: string, visiteurId: string): Promise<{ combien: number; texte: string | null }> {
    const r = await this.pool.query<{ combien: number; texte: string | null }>(
      `select count(*)::int as combien, left((array_agg(m.body order by m.created_at desc, m.id desc) filter (where btrim(m.body) <> ''))[1], ${APERCU_MAX}) as texte
         from conversations c join conversation_messages m on m.conversation_id = c.id
        where ${DU_VISITEUR} and m.direction = 'out' and m.statut is distinct from 'read'`,
      [tenantId, visiteurId],
    );
    return r.rows[0]!;
  }

  /** Ce qu'un de NOS messages du site montre, pour en servir un fichier ; `null` : pas un message du site de cet espace. */
  async contenuEnvoye(tenantId: string, messageId: string): Promise<ContenuDuSite | null> {
    const r = await this.pool.query<{ contenu: ContenuDuSite | null }>(
      `select m.contenu from conversation_messages m join conversations c on c.id = m.conversation_id
        where c.tenant_id = $1 and m.meta_message_id = $2 and m.channel = 'site' and m.direction = 'out'`,
      [tenantId, messageId],
    );
    return r.rows[0]?.contenu ?? null;
  }

  /** Quand quelque chose s'est écrit pour la dernière fois dans ce fil, de lui ou de nous ; `null` : jamais. */
  async dernierEchange(tenantId: string, visiteurId: string): Promise<Date | null> {
    const r = await this.pool.query<{ last_message_at: Date | null }>(
      'select last_message_at from conversations where tenant_id = $1 and wa_id = $2', [tenantId, visiteurId]);
    return r.rows[0]?.last_message_at ?? null;
  }

  /** Ce que montre CE message, envoyé à CE visiteur ; `null` : il n'est pas pour lui. */
  private async montre(tenantId: string, visiteurId: string, messageId: string): Promise<ContenuDuSite | null> {
    const r = await this.pool.query<{ contenu: ContenuDuSite | null }>(
      `select m.contenu from conversations c join conversation_messages m on m.conversation_id = c.id
        where ${DU_VISITEUR} and m.direction = 'out' and m.meta_message_id = $3`,
      [tenantId, visiteurId, messageId],
    );
    return r.rows[0]?.contenu ?? null;
  }

  /** Le texte de la réponse `id` que CE message, envoyé à CE visiteur, lui propose ; null : il ne la lui propose pas. */
  async reponseProposee(tenantId: string, visiteurId: string, messageId: string, id: string): Promise<string | null> {
    const contenu = await this.montre(tenantId, visiteurId, messageId);
    return contenu && reponseDe(contenu, id);
  }

  /** CE message, envoyé à CE visiteur, lui propose-t-il ce formulaire ? */
  async proposeFormulaire(tenantId: string, visiteurId: string, messageId: string, flowId: string): Promise<boolean> {
    const contenu = await this.montre(tenantId, visiteurId, messageId);
    return contenu !== null && formulairesDe(contenu).includes(flowId);
  }

  /** Le visiteur vient de les avoir sous les yeux : l'Inbox les dit « lu ». */
  async marquerLus(tenantId: string, visiteurId: string, ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.pool.query(
      `update conversation_messages m set statut = 'read', statut_le = now() from conversations c
        where c.id = m.conversation_id and ${DU_VISITEUR} and m.direction = 'out' and m.meta_message_id = any($3::text[])
          and m.statut is distinct from 'read'`,
      [tenantId, visiteurId, [...ids]],
    );
  }
}
