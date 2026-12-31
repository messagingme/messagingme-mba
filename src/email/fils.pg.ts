import type { Pool } from 'pg';
import { MATCH_BY_WAID_SQL } from '../crm/contact-store.pg';
import { CAUSE_MESSAGE_DU_CONTACT } from '../inbox/evenements';
import type { ConversationMessage } from '../inbox/store.pg';
import { CROCKFORD, chaineAleatoire } from '../lib/jeton-aleatoire';

/**
 * LES E-MAILS D'UNE CONVERSATION (migration 0394) : un fil par e-mail envoyé, désigné par le jeton de son adresse de réponse, et les
 * messages échangés.
 *
 * 🔴 Ils vivent À PART de `conversation_messages`, comme l'historique repris de WhatsApp : la fenêtre de 24 heures, l'agent IA, l'analyse,
 * les statistiques, l'API publique et HubSpot n'en voient rien. Les montrent : l'Inbox et `get_messages`, par `PgInboxStore`.
 * 🔴 Un e-mail ne dit jamais qui a parlé en dernier (`last_direction`) : ce sens-là est celui de WhatsApp. Il pose `email_a_traiter_le`.
 */

/** 27 caractères de 5 bits : 135 bits. Avec « reponse+ », loin des 64 caractères permis avant le « @ ». */
const LONGUEUR_JETON = 27;
const PREFIXE = 'reponse+';

export const adresseDeReponse = (jeton: string, domaine: string): string => `${PREFIXE}${jeton}@${domaine}`;

/** Le jeton d'une adresse de réponse, `null` si ce n'en est pas une. Le domaine ne compte pas : le jeton suffit. */
export function jetonDeLAdresse(adresse: string): string | null {
  const m = /^\s*<?reponse\+([0-9a-hjkmnp-tv-z]{27})@/i.exec(adresse);
  return m === null ? null : m[1]!.toLowerCase();
}

/** Une pièce jointe : son fichier (`media`, lu comme un média du chat du site), ou pourquoi il n'est pas là. */
export type PieceEmail = { nom: string; type: string; mime: string; media: string } | { nom: string; refus: 'type' | 'poids' | 'place' | 'nombre' };

/** Ce que l'écran montre d'un e-mail en plus de son texte. Le fichier d'une pièce se lit par son rang : son `media` ne sort pas. */
export interface EmailDuFil {
  sujet: string;
  expediteur: string | null;
  texteEntier: string | null;
  pieces: Array<{ nom: string; type?: string; refus?: string }>;
}

export interface FilEmail { tenantId: string; conversationId: string; waId: string }

/** De quoi répondre au dernier e-mail reçu d'une conversation. */
export interface FilARepondre {
  jeton: string;
  emailAccountId: string;
  sujet: string;
  expediteur: string;
  dernierRecuId: string | null;
  chaine: string | null;
}

/** L'aperçu de la liste des conversations. L'enveloppe dit le canal dans toutes les langues. */
export const apercuEmail = (sujet: string, texte: string): string => `✉ ${(texte || sujet).replace(/\s+/g, ' ').trim()}`.slice(0, 500);

export class PgFilsEmail {
  constructor(private readonly pool: Pick<Pool, 'query'>) {}

  /**
   * Ouvre un fil AVANT l'envoi, et rend son jeton : une réponse arrivée avant la fin de l'envoi trouve déjà sa conversation. Celle du
   * contact est créée si elle n'existe pas, sans message.
   */
  async ouvrir(tenantId: string, waId: string, emailAccountId: string, sujet: string): Promise<string> {
    const jeton = chaineAleatoire(LONGUEUR_JETON, CROCKFORD);
    await this.pool.query(
      `with conv as (
         insert into conversations (tenant_id, wa_id, contact_id)
         values ($1, $2, (select id from contacts where tenant_id = $1 ${MATCH_BY_WAID_SQL}))
         on conflict (tenant_id, wa_id) do update set contact_id = coalesce(conversations.contact_id, excluded.contact_id)
         returning id
       )
       insert into email_fils (jeton, tenant_id, conversation_id, email_account_id, sujet) select $3, $1, conv.id, $4::uuid, $5 from conv`,
      [tenantId, waId, jeton, emailAccountId, sujet],
    );
    return jeton;
  }

  /** Inscrit un e-mail parti. Celui de l'équipe (`operateur`) sort la conversation d'« À traiter » ; celui d'un scénario, non. */
  async inscrireEnvoi(jeton: string, e: {
    texte: string; sujet: string; origine: 'scenario' | 'humain'; operateur: string | null; redactionOrigine?: string | null;
  }): Promise<string> {
    const { rows: [r] } = await this.pool.query<{ id: string }>(
      `with ecrit as (
         insert into conversation_emails (conversation_id, jeton, direction, sujet, body, origine, sender_user_id, redaction_origine)
         select f.conversation_id, f.jeton, 'out', $2, $3, $4, $5::uuid, $6 from email_fils f where f.jeton = $1
         returning id, conversation_id
       ), maj as (
         update conversations c set last_message_at = now(), email_dernier_le = now(), last_preview = $7,
                email_a_traiter_le = case when $4 = 'humain' then null else c.email_a_traiter_le end
           from ecrit where c.id = ecrit.conversation_id
       )
       select id from ecrit`,
      [jeton, e.sujet, e.texte, e.origine, e.operateur, e.redactionOrigine ?? null, apercuEmail(e.sujet, e.texte)],
    );
    if (r === undefined) throw new Error('fil d’e-mail inconnu');
    return r.id;
  }

  /** L'espace et la conversation d'une adresse de réponse ; `null` : elle n'existe plus. */
  async fil(jeton: string): Promise<FilEmail | null> {
    const { rows: [r] } = await this.pool.query<{ tenant_id: string; conversation_id: string; wa_id: string }>(
      `select f.tenant_id, f.conversation_id, c.wa_id from email_fils f join conversations c on c.id = f.conversation_id and c.tenant_id = f.tenant_id
        where f.jeton = $1`, [jeton],
    );
    return r === undefined ? null : { tenantId: r.tenant_id, conversationId: r.conversation_id, waId: r.wa_id };
  }

  /**
   * Range un e-mail reçu, une seule fois (`cle`), et met sa conversation dans « À traiter », sortie d'Archivé, de « Traité » et d'« En attente »
   * comme par un message WhatsApp (le délai de reprise repart alors aussi, `upsertConversationByWaId`). Une seule instruction. `false` : déjà rangé. Lève si le fil a disparu : l'appelant le dit à l'expéditeur.
   */
  async inscrireRecu(jeton: string, e: {
    cle: string; sujet: string; texte: string; texteEntier: string | null; expediteur: string | null;
    messageId: string | null; chaine: string | null; pieces: readonly PieceEmail[];
  }): Promise<boolean> {
    const { rows: [r] } = await this.pool.query<{ connu: boolean; neuf: boolean }>(
      `with fil as (select jeton, tenant_id, conversation_id from email_fils where jeton = $1),
       ecrit as (
         insert into conversation_emails (conversation_id, jeton, direction, sujet, body, texte_entier, expediteur, cle_recue, pieces)
         select fil.conversation_id, fil.jeton, 'in', $2, $3, $4, $5, $6, $7::jsonb from fil
         on conflict on constraint conversation_emails_recu_unique do nothing
         returning conversation_id
       ),
       avant as (
         select c.id, c.archived_at, c.traitee_le, c.en_attente_le from conversations c join ecrit on ecrit.conversation_id = c.id for no key update of c
       ),
       maj as (
         update conversations c set last_message_at = now(), email_dernier_le = now(), last_preview = $8, email_a_traiter_le = now(),
                archived_at = null, traitee_le = null, en_attente_le = null,
                control_changed_at = case when avant.en_attente_le is not null then now() else c.control_changed_at end
           from avant where c.id = avant.id
         returning c.id, c.tenant_id, c.contact_id
       ),
       suite as (update email_fils f set dernier_recu_id = $9, chaine = $10 from ecrit where f.jeton = $1),
       evenement as (
         insert into conversation_evenements (tenant_id, conversation_id, type, cause)
         select maj.tenant_id, maj.id, e.type, $11::text from maj join avant on avant.id = maj.id
           cross join lateral (values
             (case when avant.archived_at is not null or avant.traitee_le is not null then 'rouverte' end),
             (case when avant.en_attente_le is not null then 'attente_levee' end)
           ) as e(type)
          where e.type is not null
       ),
       fiche as (
         update contacts k set derniere_activite_le = greatest(k.derniere_activite_le, now())
           from maj where k.id = maj.contact_id and k.tenant_id = maj.tenant_id and k.deleted_at is null
       )
       select exists (select 1 from fil) as connu, exists (select 1 from ecrit) as neuf`,
      [jeton, e.sujet, e.texte, e.texteEntier, e.expediteur, e.cle, JSON.stringify(e.pieces), apercuEmail(e.sujet, e.texte),
        e.messageId, e.chaine, CAUSE_MESSAGE_DU_CONTACT],
    );
    if (r?.connu !== true) throw new FilEmailDisparu();
    return r.neuf;
  }

  /** Le dernier e-mail reçu de cette conversation, et de quoi y répondre ; `null` : aucun, ou sans adresse d'expéditeur. */
  async aRepondre(tenantId: string, conversationId: string): Promise<FilARepondre | null> {
    const { rows: [r] } = await this.pool.query<{
      jeton: string; email_account_id: string; sujet: string; expediteur: string; dernier_recu_id: string | null; chaine: string | null;
    }>(
      `select f.jeton, f.email_account_id, e.sujet, e.expediteur, f.dernier_recu_id, f.chaine
         from conversation_emails e join email_fils f on f.jeton = e.jeton and f.tenant_id = $1
        where e.conversation_id = $2 and e.direction = 'in' and e.expediteur is not null
        order by e.created_at desc, e.id desc limit 1`,
      [tenantId, conversationId],
    );
    return r === undefined ? null : {
      jeton: r.jeton, emailAccountId: r.email_account_id, sujet: r.sujet, expediteur: r.expediteur, dernierRecuId: r.dernier_recu_id, chaine: r.chaine,
    };
  }

  /** La pièce de rang `rang` d'un e-mail de CETTE conversation ; `null` : aucune, ou refusée à l'arrivée. */
  async piece(tenantId: string, conversationId: string, emailId: string, rang: number): Promise<{ nom: string; mime: string; media: string } | null> {
    const { rows: [r] } = await this.pool.query<{ piece: PieceEmail | null }>(
      `select e.pieces -> $4::int as piece from conversation_emails e join conversations c on c.id = e.conversation_id
        where c.tenant_id = $1 and c.id = $2 and e.id = $3`, [tenantId, conversationId, emailId, rang],
    );
    const p = r?.piece;
    return p && 'media' in p ? { nom: p.nom, mime: p.mime, media: p.media } : null;
  }
}

/** L'adresse a cessé d'exister entre sa lecture et l'écriture : la conversation vient d'être effacée. */
export class FilEmailDisparu extends Error {
  constructor() { super('fil d’e-mail inconnu'); }
}

interface LigneEmail {
  id: string; direction: 'in' | 'out'; sujet: string; body: string; texte_entier: string | null; expediteur: string | null;
  redaction_origine: string | null; pieces: PieceEmail[]; created_at: Date; curseur: string; sender_name: string | null;
}

/**
 * Les e-mails d'une conversation, dans la forme des messages du fil, au plus `n` : les premiers `apres` un point (l'écran), ou les derniers
 * `avant` lui (`get_messages`). Le même tri que les messages. ⚠️ Aucune garde d'espace : l'appelant l'a posée avant, comme pour eux.
 */
export async function lireEmailsDuFil(
  pool: Pick<Pool, 'query'>, conversationId: string, n: number, borne: { apres?: { at: string; id: string } } | { avant: { at: string; id: string } | undefined },
): Promise<ConversationMessage[]> {
  const enArriere = 'avant' in borne;
  const point = enArriere ? borne.avant : borne.apres;
  const { rows } = await pool.query<LigneEmail>(
    `select e.id, e.direction, e.sujet, e.body, e.texte_entier, e.expediteur, e.redaction_origine, e.pieces, e.created_at,
            to_char(e.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as curseur,
            coalesce(nullif(u.name, ''), split_part(u.email, '@', 1)) as sender_name
       from conversation_emails e left join users u on u.id = e.sender_user_id
      where e.conversation_id = $1 and ($2::timestamptz is null or (e.created_at, e.id) ${enArriere ? '<' : '>'} ($2::timestamptz, $3::uuid))
      order by e.created_at ${enArriere ? 'desc' : 'asc'}, e.id ${enArriere ? 'desc' : 'asc'} limit $4`,
    [conversationId, point?.at ?? null, point?.id ?? null, n],
  );
  const lus = rows.map((r): ConversationMessage => ({
    id: r.id, direction: r.direction, type: 'email', body: r.body, buttonPayload: null, createdAt: r.created_at.toISOString(), curseur: r.curseur,
    metaMessageId: null, senderName: r.sender_name, channel: 'email', redactionOrigine: r.redaction_origine,
    email: {
      sujet: r.sujet, expediteur: r.expediteur, texteEntier: r.texte_entier,
      pieces: r.pieces.map((p) => ('refus' in p ? { nom: p.nom, refus: p.refus } : { nom: p.nom, type: p.type })),
    },
  }));
  return enArriere ? lus.reverse() : lus;
}
