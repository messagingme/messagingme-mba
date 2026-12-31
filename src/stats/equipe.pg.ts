import type { Pool } from 'pg';
import { BOUNDS_CTE, STATS_TZ, type DateRange } from './range';
import { TYPES_FIN, TYPES_OUVERTURE, type Qui } from './performance';
import { ENTRANT_SQL, MESSAGE_SIGNIFICATIF_SQL, MIGRATION_DES_DEMANDES } from './performance.pg';
import { REPONSE_DE_L_EQUIPE_SQL } from '../inbox/origine';
import type { TypeEvenement } from '../inbox/evenements';
import type { GenreDeFin, LectureEquipe } from './equipe';

/** Ce qui dit à qui est la conversation : chacun de ces événements ferme l'intervalle d'affectation d'avant. */
const TYPES_AFFECTATION = ['assignee', 'desassignee', 'affectee_groupe'] as const satisfies readonly TypeEvenement[];
const TYPES_ATTENTE = ['mise_en_attente', 'attente_levee'] as const satisfies readonly TypeEvenement[];

/** L'événement qui met fin à une prise en charge, et ce qu'il en dit. Un `assignee` n'y arrive que vers quelqu'un d'autre. */
const GENRE_DE_FIN: Record<(typeof TYPES_FIN)[number] | (typeof TYPES_AFFECTATION)[number], GenreDeFin> = {
  traitee: 'traitee', archivee: 'archivee', rendue_mba: 'rendue', rendue_scenario: 'rendue',
  assignee: 'reaffectee', desassignee: 'liberee', affectee_groupe: 'groupe',
};

interface LignePrise {
  conversation_id: string;
  personne_id: string | null;
  personne_nom: string | null;
  revenue: boolean;
  debut_le: Date;
  dans_la_periode: boolean;
  repondu_le: Date | null;
  fin_le: Date | null;
  fin_type: keyof typeof GENRE_DE_FIN | null;
  attentes_du: Date[] | null;
  attentes_au: Array<Date | null> | null;
}
interface LigneCompte { personne_id: string | null; personne_nom: string | null; n: number }

/** La personne affectée : un membre de l'espace, sinon un collaborateur supprimé depuis (`cible_id` passé à null, 0192). */
function personneDe(r: { personne_id: string | null; personne_nom: string | null }): Qui {
  return r.personne_id !== null ? { genre: 'collaborateur', userId: r.personne_id, nom: r.personne_nom ?? '' } : { genre: 'ancien' };
}

/** La lecture des prises en charge (Quantitatif > Team performance). Le calcul des durées : `src/stats/equipe.ts`. */
export class PgEquipeStore {
  constructor(private readonly pool: Pool) {}

  /**
   * Les prises en charge commencées dans la période, plus toutes celles encore ouvertes ; les affectations reçues dans
   * la période ; les conversations « En attente » en ce moment.
   *
   * 🔴 `tenant_id = $1` sur le journal, les conversations et les membres relus ; les messages se lisent par une
   * conversation déjà bornée à l'espace (la table n'a pas de `tenant_id`). Les conversations de TEST sont exclues.
   *
   * `ev` et `demandes` ouvrent et ferment une demande comme `PgPerformanceStore.lire` (la règle, `lag` compris, y est
   * expliquée) : une lecture voisine et non partagée, parce qu'il lui faut le TYPE de la fin et pas le début de la
   * demande. `tests/stats-equipe.test.ts` vérifie que les deux définissent une ouverture mot pour mot pareil.
   *
   * ⚠️ L'INTERVALLE D'AFFECTATION, LUI, N'EST PAS BORNÉ PAR LE DÉBUT DE LA MESURE : une conversation affectée avant est
   * toujours à la personne quand la demande s'ouvre. Il va de son `assignee` à l'événement d'affectation suivant ; un
   * second `assignee` à la même personne ne le coupe pas (`affectations`, `coalesce` : un `cible_id` nul est un
   * collaborateur supprimé, et deux supprimés ne se confondent pas).
   *
   * 🔴 LES BORNES SE COMPARENT PAR `(at, id)` : deux événements du même instant (une seule transaction) suivent l'ordre
   * où ils ont été écrits.
   *
   * 🔴 UN MEMBRE SUPPRIMÉ N'A PLUS RIEN EN COURS. `deleteUser` écrit le `desassignee` ; les suppressions d'avant ne l'ont
   * pas fait, et leur intervalle reste ouvert, cible nulle. Une prise en charge encore ouverte n'a, par construction, aucun
   * événement d'affectation après elle : la conversation n'est alors plus à personne, et la prise est écartée. ⚠️ Close
   * depuis, elle reste comptée aux anciens : rien ne dit si c'était avant ou après la suppression.
   *
   * ⚠️ La réponse compare l'auteur par `is not distinct from` : le compte d'un collaborateur supprimé est nul dans le
   * journal ET dans ses messages. Sans cela, toutes ses clôtures passeraient en « sans réponse ».
   */
  async lire(tenantId: string, range: DateRange): Promise<LectureEquipe> {
    // Aucune donnée d'espace ici : la date d'application d'une migration, la même pour tous (`PgPerformanceStore`).
    const depuis = await this.pool.query<{ applied_at: Date }>(
      'select applied_at from public.schema_migrations where name = $1',
      [MIGRATION_DES_DEMANDES],
    );
    const mesureDepuis = depuis.rows[0]?.applied_at ?? null;

    const prises = await this.pool.query<LignePrise>(
      `with ${BOUNDS_CTE},
       ev as (
         select e.id, e.conversation_id, e.type, e.at,
                lag(e.type) over (partition by e.conversation_id order by e.at, e.id) as precedent
           from conversation_evenements e
           join conversations c on c.id = e.conversation_id and c.tenant_id = $1
          where e.tenant_id = $1 and not c.is_test
            and (e.type = any($5::text[]) or e.type = any($6::text[]))
            and ($7::timestamptz is null or e.at >= $7::timestamptz)
       ),
       demandes as (
         select o.id, o.conversation_id, o.at, f.id as fin_id, f.at as fin_le, f.type as fin_type
           from ev o
           cross join bounds b
           left join lateral (
             select fe.id, fe.at, fe.type
               from conversation_evenements fe
              where fe.tenant_id = $1 and fe.conversation_id = o.conversation_id
                and fe.type = any($6::text[]) and (fe.at, fe.id) > (o.at, o.id)
              order by fe.at, fe.id
              limit 1
           ) f on true
          where o.type = any($5::text[])
            and (o.precedent is null or o.precedent = any($6::text[]))
            and (f.at is null or (f.at >= b.start_ts and o.at < b.end_ts))
       ),
       affectations as (
         select e.id, e.conversation_id, e.type, e.at, e.cible_id,
                coalesce(e.type = 'assignee' and e.cible_id = lag(case when e.type = 'assignee' then e.cible_id end)
                  over (partition by e.conversation_id order by e.at, e.id), false) as redite
           from conversation_evenements e
          where e.tenant_id = $1 and e.type = any($8::text[])
            and e.conversation_id in (select d.conversation_id from demandes d)
       ),
       intervalles as (
         select a.*, lead(a.id) over suite as suite_id, lead(a.at) over suite as suite_le, lead(a.type) over suite as suite_type
           from affectations a
          where not a.redite
         window suite as (partition by a.conversation_id order by a.at, a.id)
       ),
       recouvrements as (
         select d.conversation_id, i.cible_id, i.id as affectation_id, (i.at, i.id) < (d.at, d.id) as revenue,
                greatest(i.at, d.at) as recue_le,
                case when s.coupe then i.suite_le else d.fin_le end as fin_le,
                case when s.coupe then i.suite_type else d.fin_type end as fin_type
           from demandes d
           join intervalles i on i.conversation_id = d.conversation_id and i.type = 'assignee'
            and (d.fin_id is null or (i.at, i.id) < (d.fin_le, d.fin_id))
            and (i.suite_id is null or (i.suite_le, i.suite_id) > (d.at, d.id))
           cross join lateral (
             select i.suite_id is not null and (d.fin_id is null or (i.suite_le, i.suite_id) < (d.fin_le, d.fin_id)) as coupe
           ) s
       ),
       prises as (
         select r.*,
                case when (select m.direction
                             from conversation_messages m
                            where m.conversation_id = r.conversation_id and m.created_at <= r.recue_le
                              and ${MESSAGE_SIGNIFICATIF_SQL}
                            order by m.created_at desc
                            limit 1) = 'in'
                     then r.recue_le
                     else (select min(m.created_at)
                             from conversation_messages m
                            where m.conversation_id = r.conversation_id and ${ENTRANT_SQL}
                              and m.created_at > r.recue_le and (r.fin_le is null or m.created_at < r.fin_le))
                end as debut_le
           from recouvrements r
           cross join bounds b
          where (r.fin_le is null and r.cible_id is not null) or (r.fin_le >= b.start_ts and r.recue_le < b.end_ts)
       )
       select p.conversation_id, u.id as personne_id, coalesce(nullif(u.name, ''), u.email) as personne_nom, p.revenue, p.debut_le,
              (p.debut_le >= b.start_ts and p.debut_le < b.end_ts) as dans_la_periode,
              (select min(m.created_at)
                 from conversation_messages m
                where m.conversation_id = p.conversation_id
                  and m.direction = 'out' and ${REPONSE_DE_L_EQUIPE_SQL}
                  and m.sender_user_id is not distinct from p.cible_id
                  and m.created_at >= p.debut_le and (p.fin_le is null or m.created_at <= p.fin_le)) as repondu_le,
              p.fin_le, p.fin_type, att.du as attentes_du, att.au as attentes_au
         from prises p
         cross join bounds b
         left join users u on u.id = p.cible_id and u.tenant_id = $1
         left join lateral (
           select array_agg(x.at order by x.at, x.id) as du, array_agg(x.suivant order by x.at, x.id) as au
             from (select e.id, e.type, e.at, lead(e.at) over (order by e.at, e.id) as suivant
                     from conversation_evenements e
                    where e.tenant_id = $1 and e.conversation_id = p.conversation_id and e.type = any($9::text[])) x
            where x.type = 'mise_en_attente'
              and (p.fin_le is null or x.at < p.fin_le) and (x.suivant is null or x.suivant > p.debut_le)
         ) att on true
        where p.debut_le is not null
          and ((p.debut_le >= b.start_ts and p.debut_le < b.end_ts) or p.fin_le is null)
        order by p.debut_le, p.affectation_id`,
      [tenantId, range.from, range.to, STATS_TZ, [...TYPES_OUVERTURE], [...TYPES_FIN], mesureDepuis, [...TYPES_AFFECTATION], [...TYPES_ATTENTE]],
    );

    const affectations = await this.pool.query<LigneCompte>(
      `with ${BOUNDS_CTE}
       select u.id as personne_id, coalesce(nullif(u.name, ''), u.email) as personne_nom, count(*)::int as n
         from conversation_evenements e
         cross join bounds b
         join conversations c on c.id = e.conversation_id and c.tenant_id = $1
         left join users u on u.id = e.cible_id and u.tenant_id = $1
        where e.tenant_id = $1 and not c.is_test and e.type = 'assignee'
          and e.at >= b.start_ts and e.at < b.end_ts
          and ($5::timestamptz is null or e.at >= $5::timestamptz)
        group by u.id`,
      [tenantId, range.from, range.to, STATS_TZ, mesureDepuis],
    );

    const enAttente = await this.pool.query<LigneCompte>(
      `select u.id as personne_id, coalesce(nullif(u.name, ''), u.email) as personne_nom, count(*)::int as n
         from conversations c
         join users u on u.id = c.assigned_to and u.tenant_id = $1
        where c.tenant_id = $1 and not c.is_test and c.en_attente_le is not null and c.archived_at is null
        group by u.id`,
      [tenantId],
    );

    const compte = (r: LigneCompte) => ({ personne: personneDe(r), n: r.n });
    return {
      mesureDepuis,
      prises: prises.rows.map((r) => ({
        conversationId: r.conversation_id,
        personne: personneDe(r),
        origine: r.revenue ? 'revenue' : 'affectee',
        debutLe: r.debut_le,
        dansLaPeriode: r.dans_la_periode,
        reponduLe: r.repondu_le,
        fin: r.fin_le !== null && r.fin_type !== null ? { le: r.fin_le, genre: GENRE_DE_FIN[r.fin_type] } : null,
        attentes: (r.attentes_du ?? []).map((du, i) => ({ du, au: r.attentes_au?.[i] ?? null })),
      })),
      affectations: affectations.rows.map(compte),
      enAttente: enAttente.rows.map(compte),
    };
  }
}
