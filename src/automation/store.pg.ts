import type { Pool } from 'pg';
import { coerceConditionGroup } from '../workflow/conditions';
import { isAutomationTriggerKind } from './match';
import type { AutomationRow, AutomationTriggerKind } from './match';
import { automationComptee, verifierPlaceAutomation } from '../offres/automations';
import { ESPACES_COMPTES_SQL } from '../comptes/sql';
import { estRayon, type Rayon } from '../workflow/rayon';

/** Ce qu'une route peut créer ou modifier. `enabled` par défaut false : une automation ne part jamais sans un
 *  oui explicite. */
export interface AutomationInput {
  name: string;
  triggerKind: AutomationTriggerKind;
  triggerConfig: Record<string, unknown>;
  conditionGroup: unknown;
  workflowId: string;
  startNodeId: string | null;
  cooldownSeconds: number | null;
  enabled: boolean;
  /** Le rayon (`AutomationRow.rayon`), REQUIS : chaque fabrique le nomme. Il ne se modifie plus après la création. */
  rayon: Rayon;
  /**
   * Propriétaire de cette automation quand elle en a un ('channelsme_link' pour un lien de chaîne) ; null =
   * automation ordinaire. Jamais lu du corps d'une requête HTTP (`parseBody` recopie une liste fermée) : un
   * client qui le poserait se fabriquerait une automation que son propre écran ne liste plus.
   */
  possedePar?: string | null;
  /**
   * Plafond horaire de déclenchements propre à cette automation ; null = plafond global
   * (`AUTOMATION_MAX_FIRES_PER_HOUR`). Pas réglable depuis l'écran : il desserrerait la garde qui borne des
   * envois facturés.
   */
  maxFiresPerHour?: number | null;
  /**
   * L'attestation de l'accord marketing : `{ par }` atteste au nom de ce compte (`null` sans session), `null` efface,
   * absent ne touche rien. Posée par la route depuis la session, JAMAIS recopiée du corps (qui ne porte qu'un booléen).
   * L'adresse et la date sont posées par la base ; une automation déjà attestée garde son tampon d'origine.
   */
  accordMarketing?: { par: string | null } | null;
}

interface Raw {
  id: string; tenant_id: string; name: string; enabled: boolean;
  trigger_kind: string; trigger_config: unknown; condition_group: unknown;
  workflow_id: string; start_node_id: string | null; cooldown_seconds: number | null;
  max_fires_per_hour: number | null; possede_par: string | null; rayon: string;
  accord_marketing_par: string | null; accord_marketing_email: string | null; accord_marketing_le: Date | null;
}

/**
 * Ligne d'automation depuis la base. Les jsonb sont coercés défensivement, jamais castés ; un `trigger_kind`
 * inconnu rend null et l'automation est ignorée plutôt que de faire planter le chemin chaud du webhook.
 */
function toRow(r: Raw): AutomationRow | null {
  // Un rayon que le CHECK interdit rend l'automation inerte, comme un type inconnu : jamais un rayon deviné.
  if (!isAutomationTriggerKind(r.trigger_kind) || !estRayon(r.rayon)) return null;
  const cfg = r.trigger_config && typeof r.trigger_config === 'object' && !Array.isArray(r.trigger_config)
    ? (r.trigger_config as Record<string, unknown>)
    : {};
  // `condition_group` coercé par le même code que le bloc « Si » : une clause malformée devient inoffensive.
  const group = r.condition_group === null || r.condition_group === undefined
    ? null
    : coerceConditionGroup(r.condition_group);
  return {
    id: r.id,
    tenantId: r.tenant_id,
    name: r.name,
    enabled: r.enabled,
    triggerKind: r.trigger_kind,
    triggerConfig: cfg,
    conditionGroup: group && group.clauses.length > 0 ? group : null,
    workflowId: r.workflow_id,
    startNodeId: r.start_node_id,
    cooldownSeconds: r.cooldown_seconds,
    maxFiresPerHour: r.max_fires_per_hour,
    // Lu par le chemin chaud : un déclenchement né d'un geste explicite du contact (bouton de chaîne, clic sur
    // une publicité ; le widget, lui, n'est pas en base) reprend la main sur le fil (`typeDeLancementDe`).
    possedePar: r.possede_par,
    rayon: r.rayon,
    // Lu par le chemin chaud aussi : une automation attestée écrit l'accord sur la fiche à chaque déclenchement. La date
    // dit l'attestation (le CHECK de 0271 refuse un « qui » sans « quand »).
    accordMarketing: r.accord_marketing_le === null
      ? null
      : { par: r.accord_marketing_par, email: r.accord_marketing_email, le: r.accord_marketing_le },
  };
}

// Liste tenue à la main : une colonne ajoutée ici doit l'être aussi dans `Raw` et `toRow`, sinon elle se
// perd en silence dans le mapping.
const COLS = 'id, tenant_id, name, enabled, trigger_kind, trigger_config, condition_group, workflow_id, start_node_id, cooldown_seconds, max_fires_per_hour, possede_par, accord_marketing_par, accord_marketing_email, accord_marketing_le, rayon';

/**
 * L'adresse de l'attestant, résolue dans l'écriture même (comme `reglages_historique`) : dénormalisée pour qu'un départ
 * ne rende pas l'attestation anonyme. Le sous-select porte `tenant_id = $2` : un compte d'un autre espace ne se lit pas.
 */
const EMAIL_DE = (par: string, tenant: string) => `(select email from users where id = ${par}::uuid and tenant_id = ${tenant})`;

/**
 * Met hors de portée de ce store (donc de l'écran Automation) les automations possédées par autre chose, sauf
 * `toutesPourLaDuplication`, lecture seule réservée à la duplication entre espaces qui doit aussi les voir :
 * `trigger_kind = 'webhook'` (gérées par `PgWebhookStore`) et `possede_par is not null` (lien de chaîne,
 * publicité). Sans le second terme, un PATCH ou un DELETE ici ferait cesser en silence le bouton d'un post
 * déjà publié, qui circule pour toujours.
 *
 * `listEnabled` (chemin chaud) ne le porte pas et ne doit jamais le porter, `create` non plus. La valeur de
 * `possede_par` est lue par le chemin chaud (dans `COLS`) : la retirer rendrait `possedePar` nul partout, et
 * les boutons de chaîne ne démarreraient plus dès qu'un fil est tenu.
 */
const HORS_WEBHOOK = "and trigger_kind <> 'webhook' and possede_par is null";

/** Automations d'un tenant et garde-fou anti-rebond. 🔴 Toute requête sur un espace filtre par `tenant_id`. */
export class PgAutomationStore {
  /**
   * @param limiteAutomations la limite d'automations allumées de l'offre de l'espace (lot 6, `null` = sans limite),
   *   vérifiée à la création d'une automation allumée et au rallumage (`src/offres/automations.ts`). Absente : sans
   *   limite (scripts et tests).
   * @param pool un pool, ou le client d'une transaction en cours : aucune méthode n'ouvre de connexion elle-même, et la
   *   duplication entre espaces (`src/ops/duplication/store.pg.ts`) écrit ses automations dans SA transaction.
   */
  constructor(
    private readonly pool: Pick<Pool, 'query'>,
    private readonly limiteAutomations?: (tenantId: string) => Promise<number | null>,
  ) {}

  /**
   * TOUTES les automations du tenant, celles possédées par un webhook, un lien ou une publicité comprises. Pour la
   * duplication entre espaces seulement, en lecture : elle doit voir les déclencheurs du scénario qu'elle ne copie pas
   * (pour les dire), et ceux de la destination avec lesquels une copie entrerait en conflit. Jamais pour un écran.
   */
  async toutesPourLaDuplication(tenantId: string): Promise<AutomationRow[]> {
    // `created_at, id` : les automations écrites dans une même transaction partagent le même `now()`, et l'empreinte de
    // la duplication hache cet ordre (relecture du lot 1).
    const res = await this.pool.query<Raw>(`select ${COLS} from automations where tenant_id = $1 order by created_at, id`, [tenantId]);
    return res.rows.map(toRow).filter((a): a is AutomationRow => a !== null);
  }

  /**
   * Automations du tenant (écran Automation), les plus récentes d'abord. Celles possédées par un webhook, un
   * lien ou une publicité sont exclues (`HORS_WEBHOOK`) : les montrer offrirait un second endroit pour les
   * modifier.
   */
  async list(tenantId: string, rayon: Rayon): Promise<AutomationRow[]> {
    const res = await this.pool.query<Raw>(
      `select ${COLS} from automations
        where tenant_id = $1 ${HORS_WEBHOOK} and rayon = $2 order by created_at desc limit 200`,
      [tenantId, rayon],
    );
    return res.rows.map(toRow).filter((a): a is AutomationRow => a !== null);
  }

  /**
   * Chemin chaud (chaque message entrant, et le balayage des dates du worker) : les automations actives du tenant pour ces
   * types. Sert l'index partiel `automations_tenant_kind_enabled_idx`. Liste de types vide : aucune requête.
   *
   * 🔴 Le rayon GÉNÉRAL seulement (menu « Scénario », lot 6) : le runner ne lance que des scénarios du Builder, et les
   * lignes HubSpot ont leur propre circuit. Relue ici, une ligne HubSpot serait refusée par `lancer`, et son tir effacé
   * (`clearFired`), le marqueur d'un rendez-vous avec.
   */
  async listEnabled(tenantId: string, kinds: readonly AutomationTriggerKind[]): Promise<AutomationRow[]> {
    if (kinds.length === 0) return [];
    const res = await this.pool.query<Raw>(
      `select ${COLS} from automations
       where tenant_id = $1 and enabled and trigger_kind = any($2::text[]) and rayon = 'general'`,
      [tenantId, [...kinds]],
    );
    return res.rows.map(toRow).filter((a): a is AutomationRow => a !== null);
  }

  /**
   * Les `n` automations du client les plus anciennes (lot 6 des offres, B2a) : la population que compte la limite de l'offre
   * (`automationComptee` : allumées, sans propriétaire, du rayon général, webhooks entrants compris), par date de création
   * puis identifiant. Sous une limite, seules elles tirent encore (le gel au retour en Base, `runAutomations`).
   * Les plus anciennes DU COMPTE (lot 2 des comptes, `ESPACES_COMPTES_SQL`) : la limite est celle du compte, donc son gel aussi.
   */
  async plusAnciennes(tenantId: string, n: number): Promise<ReadonlySet<string>> {
    const res = await this.pool.query<{ id: string }>(
      `select id from automations where tenant_id = any(${ESPACES_COMPTES_SQL('$1::uuid')}) and ${automationComptee()}
        order by created_at, id limit $2`,
      [tenantId, n],
    );
    return new Set(res.rows.map((r) => r.id));
  }

  /**
   * Une automation par id, scopée tenant, du rayon demandé (lot 6) : l'écran « Autres » ne relit jamais une ligne HubSpot
   * par son identifiant.
   */
  async getById(id: string, tenantId: string, rayon: Rayon): Promise<AutomationRow | null> {
    const res = await this.pool.query<Raw>(
      `select ${COLS} from automations where id = $1 and tenant_id = $2 and rayon = $3 ${HORS_WEBHOOK}`,
      [id, tenantId, rayon],
    );
    const r = res.rows[0];
    return r ? toRow(r) : null;
  }

  async create(tenantId: string, input: AutomationInput): Promise<{ id: string }> {
    // Une automation possédée (lien, publicité, widget) ne compte pas dans la limite de l'offre ; une éteinte non plus ; une
    // ligne HubSpot non plus (lot 6, décision 36 : son plafond est par ligne).
    if (input.enabled && !input.possedePar && input.rayon === 'general' && this.limiteAutomations) {
      await verifierPlaceAutomation(this.pool, tenantId, await this.limiteAutomations(tenantId), null);
    }
    const accord = input.accordMarketing ?? null;
    const res = await this.pool.query<{ id: string }>(
      `insert into automations (tenant_id, name, enabled, trigger_kind, trigger_config, condition_group, workflow_id, start_node_id, cooldown_seconds, possede_par, max_fires_per_hour,
                                accord_marketing_par, accord_marketing_email, accord_marketing_le, rayon)
       values ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, $9, $10, $11,
               $12::uuid, ${EMAIL_DE('$12', '$1')}, case when $13::boolean then now() end, $14) returning id`,
      [
        tenantId, input.name, input.enabled, input.triggerKind,
        JSON.stringify(input.triggerConfig),
        input.conditionGroup === null ? null : JSON.stringify(input.conditionGroup),
        input.workflowId, input.startNodeId, input.cooldownSeconds,
        input.possedePar ?? null, input.maxFiresPerHour ?? null,
        accord?.par ?? null, accord !== null, input.rayon,
      ],
    );
    return { id: res.rows[0]!.id };
  }

  /**
   * Mise à jour partielle (l'écran ne bascule souvent que `enabled`). false si l'id n'est pas au tenant, ou pas du rayon
   * demandé (lot 6). Le rayon choisit la ligne, il ne s'écrit jamais.
   */
  async update(id: string, tenantId: string, rayon: Rayon, patch: Partial<Omit<AutomationInput, 'rayon'>>): Promise<boolean> {
    // Rallumer compte dans la limite de l'offre (l'écran ne touche que les automations du client : `HORS_WEBHOOK`), sauf une
    // ligne HubSpot (lot 6, décision 36).
    if (patch.enabled === true && rayon === 'general' && this.limiteAutomations) {
      await verifierPlaceAutomation(this.pool, tenantId, await this.limiteAutomations(tenantId), id);
    }
    const sets: string[] = [];
    const vals: unknown[] = [id, tenantId, rayon];
    const push = (sql: string, v: unknown) => { vals.push(v); sets.push(`${sql} = $${vals.length}`); };
    if (patch.name !== undefined) push('name', patch.name);
    if (patch.enabled !== undefined) push('enabled', patch.enabled);
    if (patch.triggerKind !== undefined) push('trigger_kind', patch.triggerKind);
    if (patch.triggerConfig !== undefined) push('trigger_config', JSON.stringify(patch.triggerConfig));
    if (patch.conditionGroup !== undefined) push('condition_group', patch.conditionGroup === null ? null : JSON.stringify(patch.conditionGroup));
    if (patch.workflowId !== undefined) push('workflow_id', patch.workflowId);
    if (patch.startNodeId !== undefined) push('start_node_id', patch.startNodeId);
    if (patch.cooldownSeconds !== undefined) push('cooldown_seconds', patch.cooldownSeconds);
    if (patch.accordMarketing === null) {
      sets.push('accord_marketing_par = null', 'accord_marketing_email = null', 'accord_marketing_le = null');
    } else if (patch.accordMarketing !== undefined) {
      // 🔴 Une automation déjà attestée garde son tampon d'origine : chaque terme lit la ligne AVANT l'écriture, donc la
      // date d'origine décide pour les trois. Recocher en éditant le nom ne fait pas de l'éditeur l'attestant.
      vals.push(patch.accordMarketing.par);
      const p = `$${vals.length}`;
      sets.push(
        `accord_marketing_par = case when accord_marketing_le is null then ${p}::uuid else accord_marketing_par end`,
        `accord_marketing_email = case when accord_marketing_le is null then ${EMAIL_DE(p, '$2')} else accord_marketing_email end`,
        'accord_marketing_le = coalesce(accord_marketing_le, now())',
      );
    }
    if (sets.length === 0) return false;
    const res = await this.pool.query(
      `update automations set ${sets.join(', ')}, updated_at = now()
        where id = $1 and tenant_id = $2 and rayon = $3 ${HORS_WEBHOOK}`,
      vals,
    );
    return (res.rowCount ?? 0) > 0;
  }

  /** false si l'id n'est pas au tenant, ou pas du rayon demandé (lot 6). */
  async remove(id: string, tenantId: string, rayon: Rayon): Promise<boolean> {
    const res = await this.pool.query(
      `delete from automations where id = $1 and tenant_id = $2 and rayon = $3 ${HORS_WEBHOOK}`,
      [id, tenantId, rayon],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /** Dernier déclenchement de cette automation pour ce contact (anti-rebond). null = jamais déclenché. */
  async lastFiredAt(automationId: string, waId: string): Promise<Date | null> {
    const res = await this.pool.query<{ fired_at: Date }>(
      `select fired_at from automation_fires where automation_id = $1 and wa_id = $2`,
      [automationId, waId],
    );
    return res.rows[0]?.fired_at ?? null;
  }

  /**
   * Enregistre le déclenchement (une ligne par couple automation/contact, écrasée à chaque tir).
   *
   * 🔴 Avec un `marqueur` (seul `avant_date` : la valeur pour laquelle on tire), l'écriture est un claim
   * conditionnel : `false` si ce marqueur est déjà stocké, pour qu'un événement republié avant d'être consommé
   * ne donne pas deux rappels facturés. Sans marqueur, elle reste inconditionnelle et rend `true` :
   * conditionnelle, `null is distinct from null` étant faux, plus aucun déclenchement répété ne passerait.
   *
   * 🔴 Un marqueur de rappel porte sa date ET son réglage (`<date>|<réglage>`, lot D, `avant-date.ts`). Un marqueur
   * stocké d'avant le lot ne porte que la date : il vaut pour tout réglage, donc il refuse le claim d'un rappel de la MÊME
   * date (une échéance publiée par l'ancien balayage, consommée après le déploiement, ne repart pas) : c'est la seconde
   * comparaison, à la date du nouveau marqueur (`split_part` ne contient jamais `|`, donc seul un marqueur d'avant le lot
   * peut l'égaler). `is distinct from` : un tir sans marqueur (`fired_for` null, d'un autre déclencheur avant un changement
   * de type) ne refuse rien. ⚠️ Un retour arrière vers une image d'avant le lot relit ces marqueurs comme « pas tiré » :
   * `DEPLOY.md` donne la requête à jouer avant.
   */
  async markFired(automationId: string, waId: string, marqueur?: string): Promise<boolean> {
    const res = await this.pool.query(
      `insert into automation_fires (automation_id, wa_id, fired_at, fired_for) values ($1, $2, now(), $3)
       on conflict (automation_id, wa_id) do update set fired_at = now(), fired_for = excluded.fired_for
       where $3::text is null
          or (automation_fires.fired_for is distinct from excluded.fired_for
              and automation_fires.fired_for is distinct from split_part(excluded.fired_for, '|', 1))`,
      [automationId, waId, marqueur ?? null],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * Contacts d'une automation `avant_date` dont la date tombe dans une fenêtre grossière autour de l'échéance,
   * avec la valeur pour laquelle on a déjà tiré. Le tri se fait sur du texte ISO, chronologique seulement à
   * fuseau égal : la fenêtre est élargie d'un jour, et la décision fine revient à `estDu`.
   */
  async contactsDusPourDate(
    tenantId: string,
    automationId: string,
    fieldKey: string,
    borneBasse: string,
    borneHaute: string,
    cap = 500,
  ): Promise<Array<{ waId: string; valeur: string; dejaTirePour: string | null }>> {
    const res = await this.pool.query<{ wa_id: string; valeur: string; fired_for: string | null }>(
      `select coalesce(regexp_replace(c.phone_e164, '[^0-9]', '', 'g'), c.bsuid, c.visiteur_id) as wa_id,
              c.fields->>$3 as valeur,
              f.fired_for
         from contacts c
         left join automation_fires f
           on f.automation_id = $2
          and f.wa_id = coalesce(regexp_replace(c.phone_e164, '[^0-9]', '', 'g'), c.bsuid, c.visiteur_id)
        where c.tenant_id = $1
          and c.deleted_at is null
          and c.blocked_at is null
          and c.fields->>$3 is not null
          and c.fields->>$3 <> ''
          and c.fields->>$3 >= $4
          and c.fields->>$3 <= $5
        limit $6`,
      [tenantId, automationId, fieldKey, borneBasse, borneHaute, cap],
    );
    return res.rows
      .filter((r) => r.wa_id !== null && r.wa_id !== '')
      .map((r) => ({ waId: r.wa_id, valeur: r.valeur, dejaTirePour: r.fired_for }));
  }

  /**
   * Espaces ayant au moins une automation `avant_date` active du rayon général, pour ne pas balayer tout le monde : le
   * balayage du worker ne sert que lui (`listEnabled`), un rendez-vous HubSpot a son circuit (lot 6).
   */
  async tenantsAvecDeclencheurDate(): Promise<string[]> {
    const res = await this.pool.query<{ tenant_id: string }>(
      `select distinct tenant_id from automations where enabled and trigger_kind = 'avant_date' and rayon = 'general'`,
    );
    return res.rows.map((r) => r.tenant_id);
  }

  /**
   * Déclenchements de cette automation depuis `since`, pour le plafond horaire. L'anti-rebond est par
   * (automation, contact) et ne borne rien à l'échelle d'une population : un seul acte d'exploitation peut
   * produire des milliers d'événements, donc autant de messages facturés.
   */
  async firedSince(automationId: string, since: Date): Promise<number> {
    const res = await this.pool.query<{ n: string }>(
      `select count(*)::int as n from automation_fires where automation_id = $1 and fired_at >= $2`,
      [automationId, since],
    );
    return Number(res.rows[0]?.n ?? 0);
  }

  /** Annule un déclenchement enregistré (le scénario n'a finalement pas démarré, donc rien n'est parti). */
  async clearFired(automationId: string, waId: string): Promise<void> {
    await this.pool.query(`delete from automation_fires where automation_id = $1 and wa_id = $2`, [automationId, waId]);
  }
}
