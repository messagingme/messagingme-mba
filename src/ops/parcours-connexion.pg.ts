import type { Pool } from 'pg';
import { enTransaction } from '../db/transaction';
import {
  ACTIONS_ECHEC, ACTIONS_PARCOURS, appareilDe, ETAPES_FENETRE, NE_D_UN_OUTIL, OUTIL_AUTORISE, OUTILS_PARCOURS, passageDe,
  regrouper, SANS_REPONSE_APRES_MS,
  type EspaceParcours, type EtapeParcours, type JoursParcours, type Passage,
} from '../../web/lib/partage/parcours-connexion';

/**
 * LA LECTURE DU PARCOURS DE CONNEXION (lot 2 du plan `docs/superpowers/plans/2026-12-15-parcours-connexion-disseque.md`,
 * onglet « Connexions » de `/ops`) : les espaces qui ont commencé à connecter leur numéro ou qui sont nés d'un outil d'IA,
 * puis la frise de l'un d'eux, relus au journal des espaces (`audit_log`) et, pour la naissance, dans `tenants`.
 *
 * 🔴 LECTURE SEULE ET BORNÉE, comme l'activation (`src/ops/activation.pg.ts`) : une transaction en lecture seule, un délai
 * de 20 s en `set local`, au plus `LIMITE_ESPACES_PARCOURS` espaces et `LIMITE_ETAPES_PARCOURS` étapes. La liste balaie
 * la fenêtre par l'index `audit_log_purge_idx` (`at`), la frise par `idx_audit_log_tenant_at`.
 */
export const LIMITE_ESPACES_PARCOURS = 200;
export const LIMITE_ETAPES_PARCOURS = 600;
/** La frise d'un espace remonte au plus à ce nombre de jours. */
export const JOURS_FRISE = 30;

/**
 * Une déconnexion FAITE : un essai qui échoue s'écrit sous la même action, avec `fait: false`, et le numéro est toujours là.
 * `is distinct from` : une ligne sans ce détail compte, là où `<>` rendrait nul.
 */
const DECONNEXION_FAITE = (l: string): string => `(${l}.action = 'numero.deconnecte' and ${l}.detail->>'fait' is distinct from 'false')`;

/** Le filtre commun : les actions du parcours (une déconnexion, seulement faite), et les outils de Claude qui en font partie. */
const FILTRE = `((a.action = any($2::text[]) and (a.action <> 'numero.deconnecte' or ${DECONNEXION_FAITE('a')}))
                 or (a.action = 'mcp.ecriture' and a.target_id = any($3::text[])))`;

/** La naissance d'un espace par un outil d'IA, en ligne de parcours : mêmes colonnes que `audit_log`, sans agent. */
const NAISSANCES = `select t.id as tenant_id, t.created_at as at, '${NE_D_UN_OUTIL}' as action, null::text as target_id, 'mcp' as canal,
                           '{}'::jsonb as detail, null::text as agent_utilisateur
                      from tenants t where t.origine <> 'console'`;

interface LigneEspace {
  tenant_id: string;
  name: string;
  debut: Date;
  dernier: Date;
  derniere_action: string;
  derniere_cible: string | null;
  connecte_le: Date | null;
  a_un_numero: boolean;
  deconnecte_le: Date | null;
  echecs: number;
  passages: Array<{ canal: string | null; via: string | null }>;
  ne_d_un_outil: boolean;
  outil: string | null;
}

interface LigneEtape {
  at: Date;
  action: string;
  target_id: string | null;
  canal: string | null;
  detail: Record<string, unknown> | null;
  agent_utilisateur: string | null;
}

/**
 * LA DERNIÈRE FENÊTRE RESTÉE SANS RÉPONSE (2026-12-21, l'espace azw1y0 : une fenêtre ouverte sur iPhone, puis plus rien) :
 * quand la dernière étape de fenêtre (`ETAPES_FENETRE`) est une ouverture vieille de `SANS_REPONSE_APRES_MS`, elle est
 * marquée. Les précédentes n'en ont pas besoin : le serveur écrit `numero.fenetre_sans_issue` à la réouverture.
 */
export function marquerSansReponse(etapes: readonly EtapeParcours[], maintenant: number): EtapeParcours[] {
  const fenetre = new Set<string>(ETAPES_FENETRE);
  let derniere = -1;
  for (let i = etapes.length - 1; i >= 0; i -= 1) {
    if (fenetre.has(etapes[i]!.action)) { derniere = i; break; }
  }
  const e = etapes[derniere];
  if (e === undefined || e.action !== 'numero.fenetre_ouverte' || maintenant - Date.parse(e.at) < SANS_REPONSE_APRES_MS) return [...etapes];
  return etapes.map((x, i) => (i === derniere ? { ...x, sansReponse: true as const } : x));
}

const nomEtape = (action: string, cible: string | null): string => (action === 'mcp.ecriture' && cible !== null ? `mcp.${cible}` : action);

export class PgParcoursConnexionStore {
  constructor(private readonly pool: Pool) {}

  /**
   * Les espaces dont le parcours a bougé dans les `jours` derniers jours : ceux qui ne sont pas encore connectés en tête,
   * puis les plus récents. `tronquee` : la limite est atteinte, la vue le dit.
   */
  async espaces(jours: JoursParcours): Promise<{ espaces: EspaceParcours[]; tronquee: boolean }> {
    const lignes = await this.lire<LigneEspace>(
      `with a as (
         select a.tenant_id, a.at, a.action, a.target_id, a.canal, a.detail
           from audit_log a
          where a.at > now() - make_interval(days => $1) and ${FILTRE}
         union all
         select n.tenant_id, n.at, n.action, n.target_id, n.canal, n.detail
           from (${NAISSANCES}) n
          where n.at > now() - make_interval(days => $1)
       ), p as (
         select a.tenant_id, min(a.at) as debut, max(a.at) as dernier,
                (array_agg(a.action order by a.at desc))[1] as derniere_action,
                (array_agg(a.target_id order by a.at desc))[1] as derniere_cible,
                (count(*) filter (where a.action = any($4::text[])))::int as echecs,
                jsonb_agg(distinct jsonb_build_object('canal', a.canal, 'via', a.detail->>'via')) as passages
           from a
          group by a.tenant_id
       )
       select * from (
         select p.*, t.name, t.origine <> 'console' as ne_d_un_outil,
                case when t.origine <> 'console' then
                  (select o.detail->>'client' from audit_log o
                    where o.tenant_id = p.tenant_id and o.action = '${OUTIL_AUTORISE}' order by o.at limit 1) end as outil,
                -- Sur TOUT le journal de l'espace (relecture du lot 2) : un numéro connecté avant la fenêtre reste connecté.
                (select max(c.at) from audit_log c where c.tenant_id = p.tenant_id and c.action = 'numero.connecte') as connecte_le,
                -- La présence du numéro se lit sur lui, jamais au journal : toutes ses sorties n'y écrivent pas.
                exists (select 1 from phone_numbers n where n.tenant_id = p.tenant_id) as a_un_numero,
                (select max(d.at) from audit_log d where d.tenant_id = p.tenant_id and ${DECONNEXION_FAITE('d')}) as deconnecte_le
           from p
           join tenants t on t.id = p.tenant_id
       ) x
        order by x.connecte_le is not null, x.dernier desc
        limit $5`,
      [jours, [...ACTIONS_PARCOURS], [...OUTILS_PARCOURS], [...ACTIONS_ECHEC], LIMITE_ESPACES_PARCOURS + 1],
    );
    return {
      tronquee: lignes.length > LIMITE_ESPACES_PARCOURS,
      espaces: lignes.slice(0, LIMITE_ESPACES_PARCOURS).map((l) => ({
        tenantId: l.tenant_id,
        nom: l.name,
        debutLe: l.debut.toISOString(),
        dernierLe: l.dernier.toISOString(),
        derniere: nomEtape(l.derniere_action, l.derniere_cible),
        connecteLe: l.connecte_le ? l.connecte_le.toISOString() : null,
        ...(l.connecte_le && !l.a_un_numero
          // Une déconnexion d'avant la dernière connexion n'est pas celle de ce numéro.
          ? { numeroParti: { le: l.deconnecte_le && l.deconnecte_le >= l.connecte_le ? l.deconnecte_le.toISOString() : null } }
          : {}),
        echecs: l.echecs,
        passages: [...new Set(l.passages.map((p): Passage => passageDe(p.canal, p.via === null ? {} : { via: p.via })))],
        ...(l.ne_d_un_outil ? { outil: { nom: l.outil } } : {}),
      })),
    };
  }

  /**
   * La frise d'un espace sur `JOURS_FRISE` jours, dans l'ordre du temps, les appels d'attente de Claude et les ouvertures
   * de la page regroupés. Sans les connexions à la console : le passage de chaque étape dit déjà la console, et celles
   * d'une équipe nombreuse auraient rempli la frise (relecture du lot 2). `tronquee` : la limite est atteinte (les plus
   * anciennes sont alors coupées).
   */
  async frise(tenantId: string): Promise<{ etapes: EtapeParcours[]; tronquee: boolean }> {
    const lignes = await this.lire<LigneEtape>(
      `select * from (
         select a.at, a.action, a.target_id, a.canal, a.detail, a.agent_utilisateur
           from audit_log a
          where a.tenant_id = $1 and a.at > now() - make_interval(days => $4)
            and (${FILTRE} or a.action = '${OUTIL_AUTORISE}')
         union all
         select n.at, n.action, n.target_id, n.canal, n.detail, n.agent_utilisateur
           from (${NAISSANCES}) n
          where n.tenant_id = $1 and n.at > now() - make_interval(days => $4)
          order by at desc
          limit $5
       ) d order by d.at asc`,
      [tenantId, [...ACTIONS_PARCOURS], [...OUTILS_PARCOURS], JOURS_FRISE, LIMITE_ETAPES_PARCOURS + 1],
    );
    const tronquee = lignes.length > LIMITE_ETAPES_PARCOURS;
    const gardees = tronquee ? lignes.slice(1) : lignes;
    const etapes = gardees.map((l): EtapeParcours => {
      const detail = l.detail ?? {};
      const appareil = appareilDe(l.agent_utilisateur);
      return {
        at: l.at.toISOString(), action: nomEtape(l.action, l.target_id), detail,
        // L'autorisation se clique sur une page du site, que le journal note « console » : la personne vient de son outil.
        passage: l.action === OUTIL_AUTORISE ? 'claude' : passageDe(l.canal, detail),
        ...(appareil !== null ? { appareil } : {}),
      };
    });
    return { tronquee, etapes: regrouper(marquerSansReponse(etapes, Date.now())) };
  }

  private async lire<T>(sql: string, params: unknown[]): Promise<T[]> {
    return enTransaction(this.pool, async (client) => {
      await client.query('set transaction read only');
      await client.query(`set local statement_timeout = '20s'`);
      return (await client.query<T & Record<string, unknown>>(sql, params)).rows as T[];
    });
  }
}
