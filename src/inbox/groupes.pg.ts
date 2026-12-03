import type { Pool } from 'pg';
import {
  REGLES_PAR_DEFAUT, VISIBILITES_AGENTS, VISIBILITES_MANAGERS,
  type ReglesAffectation, type VisibiliteAgents, type VisibiliteManagers,
} from './assignment';

/**
 * LES GROUPES DE L'INBOX (plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`, lot 2, migration 0334) : des
 * membres réunis par un admin, qui reçoivent les conversations et les distribuent selon la règle du groupe. Business et
 * Entreprise (fonction d'offre `groupes`).
 *
 * 🔴 L'ISOLATION ENTRE ESPACES EST ICI : chaque requête porte `tenant_id = $espace`, et un membre n'entre dans un groupe
 * que si le groupe ET le membre sont de l'espace, vérifiés dans la MÊME requête que l'écriture. Le rôle de l'application
 * possède les tables, la RLS ne protège rien.
 */

/** La règle d'un groupe : le manager répartit, tirage au hasard pondéré, ou chacun son tour. */
export type RegleGroupe = 'aucune' | 'hasard' | 'tour_de_role';
export const REGLES_GROUPE: readonly RegleGroupe[] = ['aucune', 'hasard', 'tour_de_role'];

/** Les bornes que la migration 0334 applique (CHECK) : les routes et les outils les annoncent. */
export const NOM_GROUPE_MAX = 60;
export const POIDS_MAX = 100;
export const POIDS_DEFAUT = 100;

/** Les six colonnes des règles de l'espace (0334), lues sous leurs noms courts. */
const COLONNES_REGLES = 'agents_peuvent_reaffecter as a, managers_hors_groupes as m, visibilite_agents as va, '
  + 'visibilite_agents_non_affectees as vna, visibilite_managers as vm, visibilite_managers_non_affectees as vmna';
interface LigneRegles { a: boolean; m: boolean; va: string; vna: boolean; vm: string; vmna: boolean }

/** Une ligne de réglages, ou son absence (les défauts) ; une valeur de visibilité inconnue retombe sur son défaut. */
function reglesDeLaLigne(l: LigneRegles | undefined): ReglesAffectation {
  const d = REGLES_PAR_DEFAUT;
  if (!l) return { ...d };
  return {
    agentsPeuventReaffecter: l.a, managersHorsGroupes: l.m,
    visibiliteAgents: (VISIBILITES_AGENTS as readonly string[]).includes(l.va) ? l.va as VisibiliteAgents : d.visibiliteAgents,
    visibiliteAgentsNonAffectees: l.vna,
    visibiliteManagers: (VISIBILITES_MANAGERS as readonly string[]).includes(l.vm) ? l.vm as VisibiliteManagers : d.visibiliteManagers,
    visibiliteManagersNonAffectees: l.vmna,
  };
}

export interface MembreDeGroupe {
  userId: string;
  /** Le nom du membre, sinon son adresse : la convention des listes de membres. */
  nom: string;
  /** Le rôle ENREGISTRÉ : les groupes n'ouvrent qu'en Business et Entreprise, où il est aussi le rôle effectif. */
  role: string;
  /** Le poids du tirage au hasard (0 à 100). Ne compte que pour un agent. */
  poids: number;
  /** Compte désactivé : il reste membre du groupe, la distribution ne lui donne rien. */
  desactive: boolean;
}

export interface Groupe {
  id: string;
  nom: string;
  regle: RegleGroupe;
  /** Les conversations laissées au niveau du groupe : elles reviennent au pot commun si le groupe est supprimé. */
  conversations: number;
  membres: MembreDeGroupe[];
}

/** Ce que rend une création ou un renommage quand un autre groupe de l'espace porte déjà ce nom (casse et blancs près). */
export type NomPris = 'nom_pris';

const estNomPris = (err: unknown): boolean =>
  typeof err === 'object' && err !== null && (err as { code?: unknown }).code === '23505'
  && (err as { constraint?: unknown }).constraint === 'groupes_nom_unique';

export class PgGroupesStore {
  constructor(private readonly pool: Pool) {}

  /** Les groupes de l'espace, par nom, chacun avec ses membres (par nom) et ses conversations au niveau du groupe. */
  async lister(tenantId: string): Promise<Groupe[]> {
    return this.lire(tenantId, null);
  }

  /** Un groupe de l'espace, ou `null` (inconnu, ou d'un autre espace : les deux se confondent, exprès). */
  async un(tenantId: string, groupeId: string): Promise<Groupe | null> {
    return (await this.lire(tenantId, groupeId))[0] ?? null;
  }

  private async lire(tenantId: string, groupeId: string | null): Promise<Groupe[]> {
    const res = await this.pool.query<{ id: string; nom: string; regle: RegleGroupe; conversations: number; membres: MembreDeGroupe[] }>(
      // Le compte des conversations est servi par l'index partiel `conversations_assigned_group_idx` (0337) : `= g.id`
      // implique `assigned_group is not null`, son prédicat.
      `select g.id, g.nom, g.regle,
              (select count(*) from conversations c where c.tenant_id = g.tenant_id and c.assigned_group = g.id)::int as conversations,
              coalesce(
                json_agg(json_build_object(
                  'userId', u.id, 'nom', coalesce(nullif(u.name, ''), u.email), 'role', u.role, 'poids', m.poids,
                  'desactive', u.disabled_at is not null
                ) order by lower(coalesce(nullif(u.name, ''), u.email)), u.id) filter (where u.id is not null),
                '[]'::json
              ) as membres
         from groupes g
         left join groupe_membres m on m.groupe_id = g.id and m.tenant_id = g.tenant_id
         left join users u on u.id = m.user_id and u.tenant_id = g.tenant_id
        where g.tenant_id = $1 and ($2::uuid is null or g.id = $2::uuid)
        group by g.id
        order by lower(g.nom), g.id`,
      [tenantId, groupeId],
    );
    return res.rows.map((r) => ({ id: r.id, nom: r.nom, regle: r.regle, conversations: r.conversations, membres: r.membres }));
  }

  /** Crée un groupe vide, règle `aucune`. */
  async creer(tenantId: string, nom: string): Promise<Groupe | NomPris> {
    let id: string;
    try {
      id = (await this.pool.query<{ id: string }>(
        `insert into groupes (tenant_id, nom) values ($1, $2) returning id`,
        [tenantId, nom.trim()],
      )).rows[0]!.id;
    } catch (err) {
      if (estNomPris(err)) return 'nom_pris';
      throw err;
    }
    return (await this.un(tenantId, id))!;
  }

  /** Renomme un groupe ou change sa règle. Ce qui n'est pas donné ne bouge pas. `null` = groupe inconnu de l'espace. */
  async modifier(tenantId: string, groupeId: string, patch: { nom?: string; regle?: RegleGroupe }): Promise<Groupe | NomPris | null> {
    let trouve: boolean;
    try {
      const res = await this.pool.query(
        `update groupes set nom = coalesce($3, nom), regle = coalesce($4, regle), updated_at = now()
          where id = $1 and tenant_id = $2`,
        [groupeId, tenantId, patch.nom?.trim() ?? null, patch.regle ?? null],
      );
      trouve = (res.rowCount ?? 0) > 0;
    } catch (err) {
      if (estNomPris(err)) return 'nom_pris';
      throw err;
    }
    return trouve ? this.un(tenantId, groupeId) : null;
  }

  /**
   * Supprime un groupe. Ses conversations reviennent au pot commun (`on delete set null`, 0334) et ses membres le
   * quittent ; leurs propres conversations leur restent. Rend le nombre de conversations revenues, `null` = inconnu.
   */
  async supprimer(tenantId: string, groupeId: string): Promise<{ rendues: number } | null> {
    const res = await this.pool.query<{ rendues: number; supprimes: number }>(
      // Toutes les parties d'une même requête voient le même instantané : le compte est pris AVANT la suppression.
      `with g as (select id from groupes where id = $1 and tenant_id = $2),
            n as (select count(*)::int as rendues from conversations c where c.tenant_id = $2 and c.assigned_group in (select id from g)),
            d as (delete from groupes where id in (select id from g) returning id)
       select (select rendues from n) as rendues, (select count(*) from d)::int as supprimes`,
      [groupeId, tenantId],
    );
    const r = res.rows[0];
    return r && r.supprimes > 0 ? { rendues: r.rendues } : null;
  }

  /**
   * Met un membre dans le groupe, ou change son poids s'il y est déjà (`poids` absent : 100 à l'entrée, inchangé
   * ensuite). `false` = le groupe ou le membre n'est pas de cet espace : rien n'est écrit.
   */
  async poserMembre(tenantId: string, groupeId: string, userId: string, poids?: number): Promise<boolean> {
    const res = await this.pool.query(
      `insert into groupe_membres (groupe_id, user_id, tenant_id, poids)
       select g.id, u.id, g.tenant_id, coalesce($4::smallint, ${POIDS_DEFAUT})
         from groupes g
         join users u on u.id = $3 and u.tenant_id = g.tenant_id
        where g.id = $1 and g.tenant_id = $2
       on conflict (groupe_id, user_id) do update set poids = coalesce($4::smallint, groupe_membres.poids)`,
      [groupeId, tenantId, userId, poids ?? null],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /** Retire un membre du groupe. Ses conversations lui restent. `false` = il n'y était pas (ou rien de cet espace). */
  async retirerMembre(tenantId: string, groupeId: string, userId: string): Promise<boolean> {
    const res = await this.pool.query(
      `delete from groupe_membres where groupe_id = $1 and user_id = $2 and tenant_id = $3`,
      [groupeId, userId, tenantId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * LES RÈGLES D'AFFECTATION ET DE VISIBILITÉ DE L'ESPACE (lots 3 et 4, Paramètres > Général) : qui réaffecte (agents,
   * managers hors de leurs groupes) et ce que voient les agents et les managers. Lues avec leurs défauts (ceux de 0334,
   * `REGLES_PAR_DEFAUT`, le comportement d'avant) tant que l'espace n'a pas de ligne de réglages ; une valeur de visibilité
   * inconnue retombe sur son défaut, comme dans la portée d'un acteur (`PgInboxStore.porteeDe`), qui les relit elle-même.
   */
  async reglesAffectation(tenantId: string): Promise<ReglesAffectation> {
    const r = await this.pool.query<LigneRegles>(`select ${COLONNES_REGLES} from tenant_settings where tenant_id = $1`, [tenantId]);
    return reglesDeLaLigne(r.rows[0]);
  }

  /** Pose les seules règles données, sans toucher aux autres réglages de l'espace, et rend l'état après. */
  async poserReglesAffectation(tenantId: string, patch: Partial<ReglesAffectation>): Promise<ReglesAffectation> {
    // La ligne de l'espace d'abord, avec les défauts de la migration, puis les seules règles nommées (`coalesce`).
    await this.pool.query(`insert into tenant_settings (tenant_id) values ($1) on conflict (tenant_id) do nothing`, [tenantId]);
    const r = await this.pool.query<LigneRegles>(
      `update tenant_settings
          set agents_peuvent_reaffecter = coalesce($2, agents_peuvent_reaffecter),
              managers_hors_groupes = coalesce($3, managers_hors_groupes),
              visibilite_agents = coalesce($4, visibilite_agents),
              visibilite_agents_non_affectees = coalesce($5, visibilite_agents_non_affectees),
              visibilite_managers = coalesce($6, visibilite_managers),
              visibilite_managers_non_affectees = coalesce($7, visibilite_managers_non_affectees),
              updated_at = now()
        where tenant_id = $1
        returning ${COLONNES_REGLES}`,
      [
        tenantId, patch.agentsPeuventReaffecter ?? null, patch.managersHorsGroupes ?? null,
        patch.visibiliteAgents ?? null, patch.visibiliteAgentsNonAffectees ?? null,
        patch.visibiliteManagers ?? null, patch.visibiliteManagersNonAffectees ?? null,
      ],
    );
    return reglesDeLaLigne(r.rows[0]);
  }
}
