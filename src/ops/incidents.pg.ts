import type { Pool } from 'pg';
import type { Instantane, IncidentsStore } from './incidents';
import { BASE_QUEUES } from '../queue/names';
import { FENETRE_HTTP_SANTE_HEURES } from './sante-lecture';
import type { Rapport } from '../http/incidents-rapport';
import type { Decision } from '../http/incidents-decision';

/**
 * Les lectures de l'instantané d'un incident et le stockage des incidents (plan 2026-11-21, lot 1). Tout est en lecture
 * seule, sur le dernier quart d'heure. ⚠️ Jamais de `group_id` de pg-boss quand il nomme un contact (pour `webhook`,
 * c'est le numéro et le wa_id) ni de texte de requête de `pg_stat_activity` (il peut porter un message) : des noms, des
 * durées, des comptes, et l'identifiant d'un ESPACE (`prets_par_groupe`), qui n'est pas une donnée personnelle.
 */

/** Une expression SQL qui vaut son argument s'il a la forme d'un identifiant d'espace, sinon `null`. */
const SI_UUID = (x: string): string => `case when ${x} ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then ${x} end`;

/**
 * 🔴 LES JOBS PRÊTS EN RETARD, PAR GROUPE (incident 8, 2026-12-01). L'instantané disait « 5 prêts, le plus vieux à
 * 325 s » sans dire de QUI : impossible de trancher entre un réveil manqué (tous les espaces attendent) et un groupe
 * que le worker croit occupé (un espace attend, les autres passent). Pour chaque groupe dont un job prêt attend depuis
 * plus de `RETARD_GROUPE_S` : son espace (jamais l'identifiant d'un contact, `groupe` dit seulement « contact »), ses
 * jobs en cours EN BASE, son dernier départ, et combien de jobs d'AUTRES groupes de la même file sont partis depuis que
 * le plus vieux attend. « Autres partis > 0, en cours 0 » : la file tournait, ce groupe était tenu hors des lectures.
 */
export const RETARD_GROUPE_S = 60;
const LIMITE_GROUPES = 20;

const QUART = `now() - interval '15 minutes'`;

/** Le plafond de chaque lecture : une capture ne doit jamais aggraver la base qu'elle photographie. */
export const DELAI_LECTURE_INSTANTANE_MS = 3_000;

export class PgIncidentsStore implements IncidentsStore {
  constructor(private readonly pool: Pool, private readonly schemaPgBoss: string) {}

  async ouvrir(i: Parameters<IncidentsStore['ouvrir']>[0]): Promise<number> {
    const res = await this.pool.query<{ id: string }>(
      `insert into incidents (source, signal, etat, texte, instantane) values ($1, $2, $3, $4, $5) returning id`,
      [i.source, i.signal.slice(0, 200), i.etat, i.texte, i.instantane === null ? null : JSON.stringify(i.instantane)],
    );
    return Number(res.rows[0]!.id);
  }

  async clore(signal: string, instantane: Instantane | null): Promise<void> {
    // Sert `incidents_ouverts_idx` : son prédicat est `clos_le is null`, mot pour mot.
    await this.pool.query(
      `update incidents set clos_le = now(), instantane_fin = $2
        where id = (select id from incidents where signal = $1 and clos_le is null order by ouvert_le desc limit 1)`,
      [signal, instantane === null ? null : JSON.stringify(instantane)],
    );
  }

  /** Inscrit le rapport de la tâche cloud, une seule fois par incident (`rapport_le is null`). */
  async rapporter(id: number, r: Rapport): Promise<{ signal: string } | null> {
    const res = await this.pool.query<{ signal: string }>(
      `update incidents set categorie = $2, issue = $3, rapport = $4, action = $5, fichier = $6, rapport_le = now()
        where id = $1 and rapport_le is null returning signal`,
      [id, r.categorie, r.issue, r.rapport, r.action ?? null, r.fichier ?? null],
    );
    return res.rows[0] ?? null;
  }

  /** Retire la marque « rendu » : Telegram n'a pas pris le rapport, la tâche le renverra (le contenu reste, il sera écrasé). */
  async annulerRapport(id: number): Promise<void> {
    await this.pool.query(`update incidents set rapport_le = null where id = $1`, [id]);
  }

  /** Inscrit la décision de Julien, une seule fois, et seulement sur un incident qui la demandait (issue 2). */
  async decider(id: number, decision: Decision): Promise<boolean> {
    const res = await this.pool.query(
      `update incidents set decision = $2, decide_le = now() where id = $1 and issue = 2 and decision is null`,
      [id, decision],
    );
    return (res.rowCount ?? 0) === 1;
  }

  /** L'état du système maintenant. Une lecture qui échoue est notée dans l'instantané, sans faire échouer les autres. */
  async lireInstantane(): Promise<Instantane> {
    const s = this.schemaPgBoss;
    const lectures: Record<string, string> = {
      files: `
        select name as file,
               count(*) filter (where created_on > ${QUART})::int as crees_15min,
               count(*) filter (where state in ('created', 'retry') and start_after <= now())::int as prets,
               count(*) filter (where state = 'active')::int as en_cours,
               round(max(extract(epoch from (now() - start_after))) filter (where state in ('created', 'retry') and start_after <= now()))::int as plus_vieux_pret_s,
               round((percentile_cont(0.95) within group (order by extract(epoch from (started_on - start_after)))
                 filter (where state = 'completed' and completed_on > ${QUART}))::numeric, 1) as attente_p95_s,
               round((percentile_cont(0.95) within group (order by extract(epoch from (completed_on - started_on)))
                 filter (where state = 'completed' and completed_on > ${QUART}))::numeric, 1) as traitement_p95_s,
               count(*) filter (where state = 'failed' and completed_on > ${QUART})::int as echecs_15min
          from ${s}.job
         where name = any($1) and created_on > now() - interval '2 hours' and (state <> 'completed' or completed_on > ${QUART})
         group by name
        having count(*) filter (where created_on > ${QUART} or state in ('created', 'retry', 'active')) > 0
         order by name`,
      jobs_lents: `
        select name as file, state as etat,
               round(extract(epoch from (coalesce(completed_on, now()) - started_on))::numeric, 1) as traitement_s,
               round(extract(epoch from (started_on - start_after))::numeric, 1) as attente_s,
               to_char(started_on at time zone 'Europe/Paris', 'HH24:MI:SS') as debut
          from ${s}.job
         where name = any($1) and created_on > now() - interval '2 hours' and started_on is not null
           and (completed_on > ${QUART} or state = 'active')
         order by coalesce(completed_on, now()) - started_on desc
         limit 15`,
      prets_par_groupe: `
        with prets as (
          select name, group_id, count(*)::int as n, min(start_after) as depuis,
                 max(${SI_UUID("data->>'tenantId'")}) as tenant
            from ${s}.job
           where name = any($1) and state in ('created', 'retry') and start_after <= now()
             and created_on > now() - interval '2 hours'
           group by name, group_id
          having min(start_after) < now() - interval '${RETARD_GROUPE_S} seconds'
           order by min(start_after)
           limit ${LIMITE_GROUPES}
        )
        select p.name as file,
               coalesce(p.tenant, ${SI_UUID('p.group_id')}) as espace,
               case when p.group_id is null then 'aucun'
                    when p.group_id = coalesce(p.tenant, ${SI_UUID('p.group_id')}) then 'espace'
                    else 'contact' end as groupe,
               p.n as prets,
               round(extract(epoch from (now() - p.depuis)))::int as plus_vieux_pret_s,
               (select count(*) from ${s}.job a
                 where a.name = p.name and a.group_id is not distinct from p.group_id and a.state = 'active')::int as en_cours_meme_groupe,
               (select round(extract(epoch from (now() - max(b.started_on))))::int from ${s}.job b
                 where b.name = p.name and b.group_id is not distinct from p.group_id
                   and b.created_on > now() - interval '2 hours' and b.started_on is not null) as dernier_depart_meme_groupe_s,
               (select count(*) from ${s}.job c
                 where c.name = p.name and c.created_on > now() - interval '2 hours'
                   and c.started_on > p.depuis and c.group_id is distinct from p.group_id)::int as autres_partis_depuis
          from prets p
         order by p.depuis`,
      base: `
        select coalesce(nullif(application_name, ''), '?') as application, coalesce(state, '?') as etat,
               coalesce(wait_event_type, '-') as attente, count(*)::int as n,
               round(max(extract(epoch from (now() - query_start)))::numeric, 1) as plus_longue_s
          from pg_stat_activity
         where datname = current_database() and pid <> pg_backend_pid()
         group by 1, 2, 3 order by n desc limit 20`,
      verrous_en_attente: `select count(*)::int as n from pg_locks where not granted`,
      pool: `
        select process, to_char(minute at time zone 'Europe/Paris', 'HH24:MI') as minute, echantillons, attentes, max_ms
          from pool_attentes where minute > ${QUART} and attentes > 0 order by minute`,
      http_lent: `
        select process, methode, route, code, max_ms
          from http_latences where fenetre > ${QUART} and max_ms > 2000 order by max_ms desc limit 10`,
      // 🔴 LES 5xx, PAR ROUTE (incident 22, 2026-12-09) : la veille jugeait 1,3 % d'erreurs sur l'heure et l'instantané
      // ne disait pas lesquelles, `http_lent` ne voyant que les requêtes de plus de 2 s (une 5xx rapide n'y entre
      // jamais). Même fenêtre et même périmètre que le jugement (`partErreurs`, `src/ops/sante.ts` : l'heure, hors
      // `/live` et `/ops`), le nombre de requêtes étant la somme des tranches, comme partout ailleurs.
      http_erreurs: `
        select process, methode, route, code, sum((select sum(n) from unnest(seaux) n))::int as requetes, max(max_ms) as max_ms,
               to_char(min(fenetre) at time zone 'Europe/Paris', 'HH24:MI') as premiere, to_char(max(fenetre) at time zone 'Europe/Paris', 'HH24:MI') as derniere
          from http_latences
         where fenetre > now() - make_interval(hours => ${FENETRE_HTTP_SANTE_HEURES}) and code >= 500
           and route <> '/live' and route <> '/ops' and route not like '/ops/%'
         group by process, methode, route, code
         order by requetes desc, route limit 10`,
      // QUI appelait (incident 12) : les espaces qui ont le plus chargé l'API ces quinze minutes, par durée cumulée,
      // toutes copies confondues, avec leur nom (l'identifiant seul ne dit rien sur un téléphone).
      http_par_espace: `
        select h.espace, coalesce(t.name, '?') as nom, sum(h.requetes)::int as requetes,
               round(sum(h.somme_ms) / 1000.0, 1) as cumul_s, max(h.max_ms) as max_ms,
               (array_agg(h.route_max order by h.max_ms desc))[1] as route_max,
               string_agg(distinct h.process, ' ') as copies
          from http_espaces h left join tenants t on t.id::text = h.espace
         where h.fenetre > ${QUART}
         group by h.espace, t.name
         order by sum(h.somme_ms) desc limit 8`,
      taches: `
        select process, tache, passes, echecs, sautees, round(somme_ms::numeric / nullif(passes, 0)) as moy_ms
          from taches_mesures where fenetre > now() - interval '1 hour' order by somme_ms desc limit 10`,
    };
    const instantane: Instantane = { pris_le: new Date().toISOString() };
    // 🔴 UNE connexion, en transaction en lecture seule, chaque lecture plafonnée à 3 s, l'une après l'autre : l'alerte
    // part souvent quand la base sature, et la capture ne doit pas lui prendre plus d'une connexion ni la faire ramer
    // davantage (relecture du lot 1). `set local` ne vit que le temps de la transaction : rien ne reste sur la
    // connexion rendue au pool. Une lecture qui dépasse est notée « illisible », grâce à un point de sauvegarde qui
    // garde la transaction utilisable pour les suivantes.
    const client = await this.pool.connect();
    try {
      await client.query('begin read only');
      await client.query(`set local statement_timeout = ${DELAI_LECTURE_INSTANTANE_MS}`);
      for (const [cle, sql] of Object.entries(lectures)) {
        await client.query('savepoint lecture');
        try {
          instantane[cle] = (await client.query(sql, sql.includes('$1') ? [[...BASE_QUEUES]] : [])).rows;
          await client.query('release savepoint lecture');
        } catch (err) {
          await client.query('rollback to savepoint lecture');
          instantane[cle] = { illisible: err instanceof Error ? err.message.replace(/\u0000/g, '').slice(0, 200) : 'erreur' };
        }
      }
      await client.query('rollback');
    } finally {
      client.release();
    }
    return instantane;
  }
}
