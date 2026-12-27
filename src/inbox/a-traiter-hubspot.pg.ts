import type { Pool } from 'pg';
import { ATTEND_UN_MESSAGE_SQL } from './store.pg';
import { FENETRE_SERVICE_MS } from '../workflow/engine';
import { matchWaIdPredicat } from '../crm/contact-store.pg';
import { estAdresseDeVisiteur } from '../crm/identity';

/**
 * LES CONVERSATIONS QUI ATTENDENT UN HUMAIN, POUR LA PAGE « MESSAGING ME » DE HUBSPOT (lot 4 de la reprise humaine, plan
 * `~/mm-hubspot/docs/2026-10-27-lot4-page-messaging-me-plan.md`, décisions A et B validées par Julien le 2026-10-27).
 * Lecture seule, à part du magasin de l'Inbox, comme celui de l'API (`src/api/conversations-v1.pg.ts`) : la liste de la
 * console est sur le chemin chaud de l'écran, ces champs ne la concernent pas.
 *
 * Décision A : le dossier « À traiter » de la console (`ATTEND_UN_MESSAGE_SQL`, le même texte, donc sans les e-mails), restreint aux fils que tient
 * l'équipe (`app_human` : ceux de l'agent de Meta ont un robot qui répond), ni archivés, sans fin de parcours en attente
 * (`release_mba_apres_message`), d'un contact ni bloqué ni STOP. 🔴 STOP ET BLOQUÉ SE LISENT PAR LE NUMÉRO, comme les
 * routes d'envoi (`contactMuet` : `estDesabonneParWaId`, `isBlockedByWaId`), sur toute fiche du numéro : une conversation
 * sans fiche (`contact_id` nul), ou dont la fiche n'est pas celle du numéro, reste dehors si le numéro a dit STOP. Le
 * prédicat est `matchWaIdPredicat` lui-même, dont chaque branche a son index (la branche « chiffres nus » par
 * `contacts_tenant_waid_digits_idx`, migration 0096, mesurée à 0,20 ms sur 200 000 fiches). Le blocage se lit en plus sur la
 * fiche de la conversation, comme la console. `is distinct from` et non `<>` : sans fiche, un prédicat NULL exclurait
 * la conversation en silence.
 *
 * Décision B : les urgentes d'abord, puis l'attente la plus ancienne. L'attente part de l'escalade, sinon du PREMIER
 * message du client resté sans réponse (un client qui insiste ne recule pas), sinon du dernier message. Par l'index
 * `(conversation_id, created_at)` des messages, pour les seules conversations retenues.
 *
 * 🔴 ISOLATION : `c.tenant_id = $1` dans la requête même. Les messages n'ont pas d'espace : la jointure sur la
 * conversation EST le contrôle. Le nom d'un affectataire ne se lit pas ici (une jointure `users` ne filtre pas l'espace) :
 * la route le trouve parmi les membres de l'espace.
 */

/**
 * LE PRÉDICAT « ATTEND UN HUMAIN », PARTAGÉ : la page « Messaging Me » de HubSpot (ci-dessous) ET l'Inbox HubSpot
 * (`src/hubspot/inbox.ts`, lot 1 bis du 2026-11-09 : seules les conversations qui le satisfont y entrent). Un seul texte,
 * pour que les deux écrans ne divergent jamais. Il suppose `c` (la conversation) et `ct` (sa fiche, en jointure GAUCHE
 * sur `ct.id = c.contact_id`) ; il ne filtre PAS l'espace, chaque requête qui l'emploie pose `c.tenant_id = $1`.
 */
/**
 * Le contact de la conversation est joignable : ni bloqué ni STOP, sur sa fiche ni sur aucune fiche de son numéro. Jamais
 * NULL (`is null`, `is distinct from`, `not exists`), donc sa négation est sûre : l'Inbox HubSpot en fait sortir une
 * conversation dont le contact devient STOP ou bloqué (décision de Julien, 2026-11-09).
 */
export const CONTACT_JOIGNABLE_SQL = `ct.blocked_at is null
            and ct.opt_in_status is distinct from 'opted_out'
            and not exists (
              select 1 from contacts x
               where x.tenant_id = c.tenant_id and ${matchWaIdPredicat('x.', 'c.wa_id')}
                 and (x.opt_in_status = 'opted_out' or (x.blocked_at is not null and x.deleted_at is null))
            )`;

export const ATTEND_UN_HUMAIN_SQL = `c.control_owner = 'app_human'
            and ${ATTEND_UN_MESSAGE_SQL}
            and c.archived_at is null
            and c.release_mba_apres_message is null
            and ${CONTACT_JOIGNABLE_SQL}`;

/** Une conversation qui attend, telle que la base la rend. */
export interface LigneATraiter {
  conversationId: string;
  nom: string | null;
  /**
   * Le numéro du client : celui de sa fiche (même quand le `wa_id` est un BSUID : la fiche a le numéro), sinon le `wa_id`
   * quand c'en est un.
   */
  numero: string | null;
  apercu: string | null;
  attendDepuis: string;
  motif: 'escalade' | 'message';
  fenetreOuverte: boolean;
  finFenetre: string | null;
  affecteA: string | null;
  /** Le groupe qui garde la conversation (0334), `null` = aucun. */
  groupe?: string | null;
  urgente: boolean;
}

/** L'aperçu d'une ligne : une phrase, pas un message entier. */
export const APERCU_MAX = 140;

/** Le premier message du client depuis notre dernier sortant, pour la conversation `id` ; `encore` : ce qu'on exige de plus de lui (`m`). */
export const premierSansReponse = (id: string, encore = '') => `(select min(m.created_at) from conversation_messages m
   where m.conversation_id = ${id} and m.direction = 'in'${encore}
     and m.created_at > coalesce((select max(o.created_at) from conversation_messages o
                                   where o.conversation_id = ${id} and o.direction = 'out'), '-infinity'::timestamptz))`;

/** Le dernier message WhatsApp du contact : la fenêtre de 24 h en part (la règle de `getConversationContext`). */
const dernierEntrant = (id: string) => `(select max(m.created_at) from conversation_messages m
   where m.conversation_id = ${id} and m.direction = 'in' and m.channel = 'whatsapp')`;

export class PgATraiterHubspot {
  constructor(private readonly pool: Pool, private readonly now: () => number = () => Date.now()) {}

  /** Les `limite` premières dans l'ordre de la décision B, et le total de celles qui attendent. */
  async lister(tenantId: string, limite: number): Promise<{ total: number; lignes: LigneATraiter[] }> {
    const res = await this.pool.query<{
      id: string; wa_id: string; profile_name: string | null; phone_e164: string | null; last_preview: string | null;
      attend_depuis: Date; escaladee: boolean; dernier_entrant: Date | null; assigned_to: string | null; assigned_group: string | null; urgente: boolean;
      total: string;
    }>(
      `with retenues as (
         select c.id, c.wa_id, c.last_preview, c.assigned_to, c.assigned_group, c.escaladee_le, c.last_message_at,
                (c.urgente_le is not null) as urgente, ct.profile_name, ct.phone_e164
           from conversations c
           left join contacts ct on ct.id = c.contact_id
          where c.tenant_id = $1
            and ${ATTEND_UN_HUMAIN_SQL}
       ), datees as (
         select r.*, coalesce(r.escaladee_le, ${premierSansReponse('r.id')}, r.last_message_at) as attend_depuis
           from retenues r
       )
       select d.id, d.wa_id, d.profile_name, d.phone_e164, d.last_preview, d.attend_depuis, (d.escaladee_le is not null) as escaladee,
              ${dernierEntrant('d.id')} as dernier_entrant,
              d.assigned_to, d.assigned_group, d.urgente, count(*) over () as total
         from datees d
        order by d.urgente desc, d.attend_depuis asc, d.id asc
        limit $2`,
      [tenantId, limite],
    );
    const maintenant = this.now();
    return {
      total: res.rows.length > 0 ? Number(res.rows[0]!.total) : 0,
      lignes: res.rows.map((r) => {
        const fin = r.dernier_entrant ? new Date(r.dernier_entrant.getTime() + FENETRE_SERVICE_MS) : null;
        return {
          conversationId: r.id,
          nom: r.profile_name,
          numero: r.phone_e164 ?? (/^\d{6,15}$/.test(r.wa_id) ? `+${r.wa_id}` : null),
          // Par caractère et non par unité UTF-16 : un emoji n'est jamais coupé en deux.
          apercu: r.last_preview === null ? null : Array.from(r.last_preview).slice(0, APERCU_MAX).join(''),
          attendDepuis: r.attend_depuis.toISOString(),
          motif: r.escaladee ? 'escalade' : 'message',
          // Le chat du site n'a pas de fenêtre : comme la carte (`getConversationContext`), la page propose toujours de répondre.
          fenetreOuverte: estAdresseDeVisiteur(r.wa_id) || (fin !== null && fin.getTime() > maintenant),
          finFenetre: fin ? fin.toISOString() : null,
          affecteA: r.assigned_to,
          // Le groupe qui la garde (0334) : la règle d'écriture en dépend (`peutEcrire`), la carte n'en affiche rien.
          groupe: r.assigned_group,
          urgente: r.urgente === true,
        };
      }),
    };
  }
}
