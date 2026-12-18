import type { Pool } from 'pg';
import {
  DELAI_DU_JALON_MS, RATTRAPAGE_MS, STATUTS_EN_ECHEC,
  type AppelsEnEchec, type Constat, type Jalon, type MagasinDesSuivis,
} from './controle';

/**
 * Le magasin du suivi après séance (CSM virtuel, lot 6, migration 0359) : les jalons dus, le constat de chacun, et les
 * lectures du contrôle (`controle.ts`). 🔴 Chaque lecture filtre l'espace ; seule `aControler` balaie tous les espaces, et
 * ne rend que des identifiants. Aucune lecture ne sort de donnée de contact : ni numéro, ni nom, ni texte de réponse d'un
 * tiers. Chaque lecture d'une table chargée reste dans une plage d'index (le contrôle passe tous les quarts d'heure).
 */

/** Les textes d'échec distincts relus par scénario, les plus fréquents d'abord : de quoi corriger, pas un export. */
const TEXTES_LUS = 50;

const ECHEC = STATUTS_EN_ECHEC as readonly string[];

const lignesDAppels = (rows: Array<{ appel: string; statuts: string[] | null; echecs: number; reussites: number; le: Date }>): AppelsEnEchec[] =>
  rows.map((r) => ({ appel: r.appel, statuts: r.statuts ?? [], echecs: r.echecs, reussites: r.reussites, le: r.le }));

export class PgSuivisCsm implements MagasinDesSuivis {
  constructor(private readonly pool: Pool) {}

  /**
   * Les jalons dus : une mise en ligne faite dont le jalon est tombé depuis moins de `RATTRAPAGE_MS`, sans constat. Deux
   * branches, une par jalon, chacune une plage de l'index partiel `mises_en_ligne_faites`.
   * 🔴 Une mise en ligne qui est elle-même une correction (6.2, `csm_suivis.correction_id`) n'est pas suivie : aucune
   * correction automatique d'une correction (index partiel `csm_suivis_corrections`, migration 0362).
   */
  async aControler(maintenant: Date, limite: number): Promise<Array<{ tenantId: string; miseEnLigneId: string; jalon: Jalon }>> {
    const t = maintenant.getTime();
    const plage = (j: Jalon): [Date, Date] => [new Date(t - DELAI_DU_JALON_MS[j] - RATTRAPAGE_MS), new Date(t - DELAI_DU_JALON_MS[j])];
    const [j1De, j1A] = plage('j1');
    const [j7De, j7A] = plage('j7');
    const r = await this.pool.query<{ tenant_id: string; id: string; jalon: Jalon }>(
      `select d.tenant_id, d.id, d.jalon from (
         select m.tenant_id, m.id, 'j1'::text as jalon, m.terminee_le
           from mises_en_ligne m
          where m.etat = 'faite' and m.terminee_le > $1 and m.terminee_le <= $2
            and not exists (select 1 from csm_suivis s where s.mise_en_ligne_id = m.id and s.jalon = 'j1')
            and not exists (select 1 from csm_suivis c where c.correction_id = m.id)
         union all
         select m.tenant_id, m.id, 'j7'::text, m.terminee_le
           from mises_en_ligne m
          where m.etat = 'faite' and m.terminee_le > $3 and m.terminee_le <= $4
            and not exists (select 1 from csm_suivis s where s.mise_en_ligne_id = m.id and s.jalon = 'j7')
            and not exists (select 1 from csm_suivis c where c.correction_id = m.id)
       ) d
       order by d.terminee_le, d.jalon
       limit $5`,
      [j1De, j1A, j7De, j7A, limite],
    );
    return r.rows.map((x) => ({ tenantId: x.tenant_id, miseEnLigneId: x.id, jalon: x.jalon }));
  }

  /**
   * Le constat d'un jalon, écrit une fois : la clé unique (`csm_suivis_un_par_jalon`) est la réclamation. La mise en ligne
   * est relue dans son espace : un identifiant d'un autre espace n'écrit rien.
   */
  async ecrire(tenantId: string, miseEnLigneId: string, jalon: Jalon, constat: Constat): Promise<boolean> {
    const r = await this.pool.query(
      `insert into csm_suivis (tenant_id, mise_en_ligne_id, jalon, etat, defauts)
       select m.tenant_id, m.id, $3, $4, $5::jsonb
         from mises_en_ligne m
        where m.tenant_id = $1 and m.id = $2
       on conflict (mise_en_ligne_id, jalon) do nothing
       returning id`,
      [tenantId, miseEnLigneId, jalon, constat.etat, JSON.stringify(constat.defauts)],
    );
    return (r.rowCount ?? 0) > 0;
  }

  /**
   * Les échecs consignés du scénario, comptés par texte (le plafond porte sur les textes, jamais sur le compte), et les
   * contacts à qui il a envoyé au moins un message sur la période. Une ancienne ligne sans motif et une nouvelle de
   * même texte restent dans le même groupe : sinon deux échecs deviendraient deux groupes d'un seul et échapperaient
   * au seuil du suivi. Des motifs contradictoires pour un même texte retombent sur la classification historique.
   */
  async echecsDuScenario(tenantId: string, workflowId: string, depuis: Date): Promise<{
    echecs: Array<{ erreur: string; motif: string | null; nombre: number; le: Date }>; contactsServis: number;
  }> {
    const echecs = await this.pool.query<{ erreur: string; motif: string | null; nombre: number; le: Date }>(
      `select erreur,
              case when count(distinct motif) = 1 then min(motif) else null end as motif,
              count(*)::int as nombre, max(at) as le from workflow_advance_failures
        where tenant_id = $1 and workflow_id = $2 and at >= $3
        group by erreur
        order by count(*) desc, max(at) desc
        limit ${TEXTES_LUS}`,
      [tenantId, workflowId, depuis],
    );
    const servis = await this.pool.query<{ n: number }>(
      `select count(distinct wa_id)::int as n from workflow_node_events
        where tenant_id = $1 and workflow_id = $2 and kind = 'sent' and at >= $3`,
      [tenantId, workflowId, depuis],
    );
    return { echecs: echecs.rows, contactsServis: servis.rows[0]?.n ?? 0 };
  }

  /**
   * Les appels des blocs « Appel API » du scénario PUBLIÉ (`workflows.graph`, jamais le brouillon), reconnus à leur ligne
   * de journal (`source = 'scenario'`), qui porte le libellé de la requête, ou son identifiant quand le libellé n'a pas pu
   * être lu (`appel-http.ts`). Une requête partagée par deux scénarios compte pour les deux. Un appel de scénario n'a
   * jamais de session : `session_id is null` tient la lecture dans une plage de `agent_tool_calls_session_idx`.
   */
  async appelsDuScenario(tenantId: string, workflowId: string, depuis: Date): Promise<AppelsEnEchec[]> {
    const r = await this.pool.query<{ appel: string; statuts: string[] | null; echecs: number; reussites: number; le: Date }>(
      `with requetes as (
         select distinct btrim(n->'data'->>'requestId') as id
           from workflows w
           cross join lateral jsonb_array_elements(
             case when jsonb_typeof(w.graph->'nodes') = 'array' then w.graph->'nodes' else '[]'::jsonb end) n
          where w.tenant_id = $1 and w.id = $2 and n->>'type' = 'http'
       ), noms as (
         select id as nom from requetes where id <> ''
         union
         select q.label from requetes r join connector_requests q on q.tenant_id = $1 and q.id::text = r.id
       )
       select c.tool_name as appel,
              array_agg(distinct c.status) filter (where c.status = any($4::text[])) as statuts,
              (count(*) filter (where c.status = any($4::text[])))::int as echecs,
              (count(*) filter (where c.status = 'ok'))::int as reussites,
              max(c.at) filter (where c.status = any($4::text[])) as le
         from agent_tool_calls c
        where c.tenant_id = $1 and c.session_id is null and c.source = 'scenario' and c.at >= $3
          and c.tool_name in (select nom from noms)
        group by c.tool_name
       having count(*) filter (where c.status = any($4::text[])) > 0
        order by c.tool_name`,
      [tenantId, workflowId, depuis, ECHEC],
    );
    return lignesDAppels(r.rows);
  }

  /** Les échecs d'une campagne (à l'envoi ou à la livraison), par code et texte, et ses envois arrivés. */
  async echecsDeCampagne(tenantId: string, campagneId: string, depuis: Date): Promise<{
    echecs: Array<{ code: number | null; erreur: string | null; nombre: number; le: Date }>; envois: number;
  }> {
    const r = await this.pool.query<{ code: number | null; erreur: string | null; nombre: number; envois: number; le: Date | null }>(
      `select r.error_code as code, r.error as erreur,
              (count(*) filter (where r.status = 'failed' or r.delivery_status = 'failed'))::int as nombre,
              (count(*) filter (where r.status = 'sent' and r.delivery_status is distinct from 'failed'))::int as envois,
              max(coalesce(r.delivery_updated_at, r.sent_at, r.claimed_at)) filter (where r.status = 'failed' or r.delivery_status = 'failed') as le
         from campaign_recipients r
         join campaigns c on c.id = r.campaign_id
        where c.tenant_id = $1 and c.id = $2
          and coalesce(r.delivery_updated_at, r.sent_at, r.claimed_at) >= $3
        group by r.error_code, r.error`,
      [tenantId, campagneId, depuis],
    );
    return {
      echecs: r.rows.flatMap((x) => (x.nombre > 0 && x.le !== null ? [{ code: x.code, erreur: x.erreur, nombre: x.nombre, le: x.le }] : [])),
      envois: r.rows.reduce((n, x) => n + x.envois, 0),
    };
  }

  /**
   * Les outils de l'agent, par nom, sur ses sessions : les échecs et les réussites de chacun. La lecture part des sessions
   * de l'agent actives sur la période (`agent_sessions_tenant_idx`, une heure de marge pour un tour en cours au bord), puis
   * leurs appels par la plage `(tenant_id, session_id, at)`.
   */
  async appelsDeLAgent(tenantId: string, agentId: string, depuis: Date): Promise<AppelsEnEchec[]> {
    const r = await this.pool.query<{ appel: string; statuts: string[] | null; echecs: number; reussites: number; le: Date }>(
      `select c.tool_name as appel,
              array_agg(distinct c.status) filter (where c.status = any($4::text[])) as statuts,
              (count(*) filter (where c.status = any($4::text[])))::int as echecs,
              (count(*) filter (where c.status = 'ok'))::int as reussites,
              max(c.at) filter (where c.status = any($4::text[])) as le
         from agent_sessions s
         join agent_tool_calls c on c.tenant_id = $1 and c.session_id = s.id and c.at >= $3 and c.source = 'agent'
        where s.tenant_id = $1 and s.agent_id = $2 and s.derniere_activite >= $3::timestamptz - interval '1 hour'
        group by c.tool_name
       having count(*) filter (where c.status = any($4::text[])) > 0
        order by c.tool_name`,
      [tenantId, agentId, depuis, ECHEC],
    );
    return lignesDAppels(r.rows);
  }

  /** Les relances Calendly de l'automation : celles qui n'ont pas abouti, par état et motif, et celles qui sont parties. */
  async relancesCalendly(tenantId: string, automationId: string, depuis: Date): Promise<{
    echecs: Array<{ etat: string; motif: string | null; nombre: number; le: Date }>; relancees: number;
  }> {
    const r = await this.pool.query<{ etat: string; motif: string | null; nombre: number; le: Date }>(
      `select etat, motif, count(*)::int as nombre, max(decide_le) as le
         from calendly_relances
        where tenant_id = $1 and automation_id = $2 and decide_le >= $3
          and etat in ('relancee', 'non_partie', 'suspendue', 'abandonnee')
        group by etat, motif`,
      [tenantId, automationId, depuis],
    );
    return {
      echecs: r.rows.filter((x) => x.etat !== 'relancee'),
      relancees: r.rows.filter((x) => x.etat === 'relancee').reduce((n, x) => n + x.nombre, 0),
    };
  }
}
