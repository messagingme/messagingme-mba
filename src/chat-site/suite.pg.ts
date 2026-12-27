import type { Pool, PoolClient } from 'pg';
import type { PgContactStore } from '../crm/contact-store.pg';
import { faireSuivre, type Suivante } from '../db/suivre';
import { enTransaction } from '../db/transaction';
import type { PgInboxStore } from '../inbox/store.pg';
import type { PgWorkflowRunStore } from '../workflow/run-store.pg';
import { nouveauCodeDeSuite } from './suite';

/** Un code neuf vaut un jour ; on n'en distribue pas un auquel il reste moins de la moitié. */
const VIE_DU_CODE = `interval '24 hours'`;
const RESTE_MINIMAL = `interval '12 hours'`;

/** Un verrou mutuel, ou une fiche ou une conversation du même numéro née entre-temps : rien n'est écrit, la réunion se rejoue. */
const CROISEMENTS = new Set(['40P01', '23505']);
const ESSAIS = 3;

/** Ce qui désigne une personne par son adresse (`wa_id`) et la suit du site à WhatsApp. `conversations` et `workflow_runs` ont leur propre écriture. */
export const SUIVENT_L_ADRESSE = {
  agent_sessions: {}, documents_contact: {}, echecs_messages: {}, workflow_advance_failures: {}, workflow_node_events: {},
  agent_actions: { cle: ['tool_id', 'jour'] }, widget_tirs: { cle: ['widget_id'] },
  automation_fires: { cle: ['automation_id'], espace: 'x.automation_id in (select id from automations where tenant_id = $1)' },
} as const satisfies Record<string, Suivante>;

const PAR_LE_NUMERO = 'reliée par le numéro, qu’un visiteur du site n’a pas';
/** Les tables qui désignent une fiche, une conversation ou une adresse, et que la réunion ne touche pas ; la raison en face (test dérivé du schéma). */
export const HORS_DE_LA_REUNION: Readonly<Record<string, string>> = {
  arrivees_pub: 'un clic sur une publicité arrive par WhatsApp',
  campaign_recipients: 'une campagne ne vise qu’un numéro', campaign_envois: 'une campagne ne vise qu’un numéro',
  klaviyo_profils: PAR_LE_NUMERO, klaviyo_segment_membres: PAR_LE_NUMERO, shopify_clients: PAR_LE_NUMERO, shopify_commandes: PAR_LE_NUMERO,
  shopify_etiquettes: PAR_LE_NUMERO, shopify_fiches_cherchees: PAR_LE_NUMERO, shopify_segment_membres: PAR_LE_NUMERO,
  conversation_analysis: 'l’analyse se refait sur la conversation réunie',
  inbox_hubspot_entrees: 'un visiteur du site n’entre pas dans HubSpot', passages_hubspot: 'un visiteur du site n’entre pas dans HubSpot',
  messages_repris: 'l’historique repris de WhatsApp', mba_test_runs: 'un essai de l’agent de Meta écrit à un numéro',
  aides_connexion: 'un numéro WhatsApp', application_premiers_messages: 'un numéro WhatsApp', mba_liste: 'un numéro WhatsApp',
  workflow_runs: 'son écriture est dans `relier`',
  // Les e-mails d'une conversation (migration 0394, poussée seule) : leur code arrive dans le commit suivant, qui les fait suivre le fil.
  email_fils: 'aucune ligne avant le code de l’e-mail aller-retour', conversation_emails: 'aucune ligne avant le code de l’e-mail aller-retour',
};

/** Ce qu'un message WhatsApp porteur d'un code a réuni : le visiteur, son parcours en cours sur le site, et si l'équipe tient la conversation. */
export interface SuiteReliee {
  visiteurId: string;
  runId: string | null;
  equipe: boolean;
}

/**
 * LA CONVERSATION D'UN VISITEUR DU SITE QUI CONTINUE SUR WHATSAPP (table `chat_site_suites`, une ligne par visiteur) : son code,
 * puis la réunion de sa fiche et de sa conversation avec celles du numéro qui l'envoie.
 */
export class PgSuites {
  constructor(
    private readonly pool: Pool,
    private readonly depots: {
      contacts: Pick<PgContactStore, 'recevoirLeVisiteur'>; inbox: Pick<PgInboxStore, 'reunirLesFils'>; runs: Pick<PgWorkflowRunStore, 'closeOrdinairesByWaId'>;
    },
  ) {}

  /** Le code de ce visiteur ; `null` s'il n'a rien écrit. Le même d'un appel à l'autre, tant qu'il lui reste de la vie. */
  async codeDe(tenantId: string, visiteurId: string): Promise<string | null> {
    const garde = `s.expire_le > now() + ${RESTE_MINIMAL}`;
    const res = await this.pool.query<{ code: string }>(
      `insert into chat_site_suites as s (tenant_id, visiteur_id, conversation_id, code, expire_le)
       select c.tenant_id, c.wa_id, c.id, $3, now() + ${VIE_DU_CODE} from conversations c where c.tenant_id = $1 and c.wa_id = $2
       on conflict (tenant_id, visiteur_id) do update
         set code = case when ${garde} then s.code else excluded.code end,
             expire_le = case when ${garde} then s.expire_le else excluded.expire_le end
         where s.utilise_le is null
       returning code`,
      [tenantId, visiteurId, nouveauCodeDeSuite()],
    );
    return res.rows[0]?.code ?? null;
  }

  /** L'adresse WhatsApp où la conversation de ce visiteur continue ; `null` tant qu'elle est sur le site. */
  async suivie(tenantId: string, visiteurId: string): Promise<string | null> {
    const res = await this.pool.query<{ wa_id: string }>(
      `select c.wa_id from chat_site_suites s join conversations c on c.id = s.conversation_id
        where s.tenant_id = $1 and s.visiteur_id = $2 and s.utilise_le is not null`,
      [tenantId, visiteurId],
    );
    return res.rows[0]?.wa_id ?? null;
  }

  /**
   * RÉUNIT LE VISITEUR ET LE NUMÉRO QUI ENVOIE SON CODE : une fiche, une conversation, le parcours du site qui continue sur WhatsApp. `null` :
   * le code n'existe pas, a expiré, ou a servi à un autre message, et rien n'a changé. Le même message redélivré retrouve ce qu'il a fait.
   * 🔴 Tout ou rien : une seule transaction, qui verrouille la ligne du code puis les deux fiches et les deux conversations.
   */
  async relier(tenantId: string, code: string, entrant: { waId: string; messageId: string }): Promise<SuiteReliee | null> {
    for (let essai = 1; ; essai += 1) {
      try {
        const annoncer = await enTransaction(this.pool, (q) => this.reunir(q, tenantId, code, entrant));
        await annoncer();
        break;
      } catch (err) {
        if (essai === ESSAIS || !CROISEMENTS.has((err as { code?: string }).code ?? '')) throw err;
      }
    }
    const faite = await this.pool.query<SuiteReliee>(
      `select s.visiteur_id as "visiteurId", s.run_id as "runId", c.control_owner = 'app_human' as equipe
         from chat_site_suites s join conversations c on c.id = s.conversation_id
        where s.tenant_id = $1 and s.code = $2 and s.message_id = $3`,
      [tenantId, code, entrant.messageId],
    );
    return faite.rows[0] ?? null;
  }

  /** La réunion, dans sa transaction ; rend ce qui s'annonce APRÈS le `commit` (un STOP que personne n'avait appris). */
  private async reunir(q: PoolClient, tenantId: string, code: string, { waId, messageId }: { waId: string; messageId: string }): Promise<() => Promise<void>> {
    const visiteurId = (await q.query<{ visiteur_id: string }>(
      `select visiteur_id from chat_site_suites where tenant_id = $1 and code = $2 and utilise_le is null and expire_le > now() for update`, [tenantId, code],
    )).rows[0]?.visiteur_id;
    if (visiteurId === undefined) return async () => {};

    const fiche = await this.depots.contacts.recevoirLeVisiteur(q, tenantId, visiteurId, waId);
    await this.depots.inbox.reunirLesFils(q, tenantId, visiteurId, waId, fiche.id);
    const runId = await this.reunirLesParcours(q, tenantId, visiteurId, waId);
    await faireSuivre(q, tenantId, 'wa_id', SUIVENT_L_ADRESSE, visiteurId, waId);
    await q.query(
      `update chat_site_suites set utilise_le = now(), message_id = $3, run_id = $4 where tenant_id = $1 and visiteur_id = $2`, [tenantId, visiteurId, messageId, runId]);
    return fiche.annoncer;
  }

  /**
   * De deux parcours en cours, celui du site continue, sur WhatsApp : le visiteur vient de choisir d'y poursuivre CETTE conversation. Celui qui
   * attendait à son numéro se ferme avec sa session d'agent, sauf un parcours d'événement (une commande), qui reste à côté. Sans parcours en
   * cours sur le site, rien ne se ferme.
   * Le jeton d'avance s'efface : une avance encore en vol pour le site n'écrira plus sur ce parcours.
   */
  private async reunirLesParcours(q: PoolClient, tenantId: string, visiteurId: string, waId: string): Promise<string | null> {
    const enCours = (await q.query<{ id: string }>(
      `select id from workflow_runs where tenant_id = $1 and wa_id = $2 and status in ('waiting', 'sleeping') order by (status = 'waiting') desc, created_at desc limit 1`,
      [tenantId, visiteurId],
    )).rows[0]?.id ?? null;
    if (enCours !== null) {
      const clos = await this.depots.runs.closeOrdinairesByWaId(tenantId, waId, q);
      await q.query(
        `update agent_sessions set status = 'erreur', derniere_activite = now(), tour_commence_le = null where tenant_id = $1 and run_id = any($2::uuid[]) and status = 'en_cours'`,
        [tenantId, clos]);
    }
    await q.query(
      `update workflow_runs set wa_id = $3, avance_token = null, avance_jusqu_a = null,
              channel = case when status in ('waiting', 'sleeping') then 'whatsapp' else channel end,
              updated_at = case when status in ('waiting', 'sleeping') then now() else updated_at end
        where tenant_id = $1 and wa_id = $2`,
      [tenantId, visiteurId, waId]);
    return enCours;
  }
}
