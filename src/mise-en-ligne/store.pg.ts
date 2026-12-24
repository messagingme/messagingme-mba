import type { Pool } from 'pg';
import { roleAdminEffectifSql } from '../offres/membres';
import { DELAI_DE_REPRISE_INDIVIDUELLE_MS, RECAPITULATIF_EFFACE, nomSur } from './envois';
import type { ActionGardee, ResultatAction } from './mise-en-ligne';

/**
 * LES MISES EN LIGNE EN BASE (`mises_en_ligne`, migration 0316 ; lot 1 du CSM virtuel, B2). 🔴 Chaque requête filtre
 * `tenant_id` : c'est le seul contrôle d'isolation. Chaque transition est UNE requête conditionnelle, jamais une
 * transaction qui tiendrait un verrou pendant d'autres lectures : deux clics simultanés, une seule acceptation ; deux
 * exécutions, un seul bail.
 */

export const ETATS_MISE_EN_LIGNE = ['proposee', 'acceptee', 'faite', 'echouee'] as const;
export type EtatEnBase = (typeof ETATS_MISE_EN_LIGNE)[number];

export interface LigneMiseEnLigne {
  id: string;
  libelle: string;
  recapitulatif: string[];
  actions: ActionGardee[];
  empreinte: string;
  etat: EtatEnBase;
  /** ISO 8601. */
  expireLe: string;
  /** Proposée et échue : le bouton ne sert plus. */
  expiree: boolean;
  /**
   * Proposée et remplacée par une demande plus récente sur la même automation, ou sur le répondeur (son expiration ramenée à
   * sa création).
   */
  remplacee: boolean;
  /** Acceptée et son bail court : une exécution est en cours. */
  enCours: boolean;
  proposeePar: string;
  accepteePar: string | null;
  accepteeLe: string | null;
  resultat: ResultatAction[];
  termineeLe: string | null;
}

export type IssueAcceptation = 'ok' | 'inconnue' | 'expiree' | 'deja' | 'modifiee';

/** Ce que l'exécution reçoit en prenant le bail : quoi faire, ce qui est déjà fait, et si les accès tiennent encore. */
export interface Reclamation {
  actions: ActionGardee[];
  resultat: ResultatAction[];
  accepteePar: string;
  /** ISO 8601 : l'heure du clic, d'où un envoi à une personne ne se reprend plus au-delà de son délai. */
  accepteeLe: string;
  /** L'admin qui a cliqué l'est encore (actif, administrateur de l'espace). */
  clicValide: boolean;
  /** La personne qui a préparé l'est encore, et l'accès par lequel elle l'a fait n'est pas révoqué. */
  accesValide: boolean;
}

interface Ligne {
  id: string;
  libelle: string;
  recapitulatif: string[];
  actions: ActionGardee[];
  empreinte: string;
  etat: EtatEnBase;
  expire_le: Date;
  expiree: boolean;
  remplacee: boolean;
  en_cours: boolean;
  proposee_par: string;
  acceptee_par: string | null;
  acceptee_le: Date | null;
  resultat: ResultatAction[];
  terminee_le: Date | null;
}

/**
 * 🔴 UN ENVOI À UNE PERSONNE (B8, livraison 2) GARDE SON NUMÉRO, SES VALEURS ET LE NUMÉRO MASQUÉ MONTRÉ LE TEMPS DU CLIC
 * SEULEMENT, un geste de l'équipe (B10, livraison 6c) l'adresse et le nom du membre visé, et un geste du numéro
 * (livraison 6d) le numéro affiché (`destinataire`), et un modèle envoyé par Claude le code et le nom du PDF propre à la
 * personne (`document`, lot C du plan du 2026-12-18). Ils s'effacent de ses actions, avec le récapitulatif qui les montrait et l'empreinte qui les condense, quand
 * le oui se ferme (`terminer`) et, au balayage horaire du worker, quand le bouton a expiré ou que le clic est trop ancien
 * pour reprendre (`expurgerEchues`). Le reste demeure : le modèle ou le scénario, la fiche visée, le résultat.
 */
const PORTE_UN_CONTACT = `((actions @> '[{"type": "modele"}]' or actions @> '[{"type": "envoi_scenario"}]'
  or actions @> '[{"type": "invitation_membre"}]' or actions @> '[{"type": "promotion_admin"}]'
  or actions @> '[{"type": "reactivation_membre"}]' or actions @> '[{"type": "retrait_membre"}]'
  or actions @> '[{"type": "delier_numero"}]' or actions @> '[{"type": "relier_numero"}]'
  or actions @> '[{"type": "deconnexion_numero"}]') and empreinte <> 'expurgee')`;
const ACTIONS_SANS_CONTACT = `(select jsonb_agg(a - 'telephone' - 'valeurs' - 'destinataire' - 'document' order by n)
  from jsonb_array_elements(actions) with ordinality as t(a, n))`;

const COLONNES = `id, libelle, recapitulatif, actions, empreinte, etat, expire_le,
  (etat = 'proposee' and expire_le <= now()) as expiree,
  (etat = 'proposee' and expire_le = cree_le) as remplacee,
  (etat = 'acceptee' and execution_bail is not null and execution_bail > now()) as en_cours,
  proposee_par, acceptee_par, acceptee_le, resultat, terminee_le`;

/**
 * Un administrateur actif de l'espace de la ligne `m` : la règle du jeton OAuth (`src/oauth/store.pg.ts`). La correction du
 * suivi après séance (`src/csm/suivi/corrections.pg.ts`) la relit pour l'administrateur qui avait cliqué.
 */
export const ADMIN_ACTIF = (colonne: string): string => `exists (select 1 from users u
  where u.id = ${colonne} and u.tenant_id = m.tenant_id and u.disabled_at is null and not u.invitation_en_attente
    and ${roleAdminEffectifSql('u')})`;

/**
 * Ce que changeait une proposition remplacée, en mots : le nouveau bouton ne le reprend pas, et l'outil qui prépare le dit
 * (`changeait`). Les champs changés d'une automation ; le répondeur, et les publications d'une mise en ligne qui le portait.
 */
export function ceQueChangeait(actions: readonly ActionGardee[]): string[] {
  return actions.flatMap((a) => {
    switch (a.type) {
      case 'configuration_automation': return a.change;
      case 'configuration_repondeur': return [`qui répond au client : ${a.nom}`];
      case 'repondeur': return [`qui répond au client : le scénario ${nomSur(a.nom)}`];
      case 'publier': return [`la publication du scénario ${nomSur(a.nom)}`];
      case 'restaurer': return [`le retour du scénario ${nomSur(a.nom)} à sa version ${a.version}`];
      default: return [];
    }
  });
}

const vue = (l: Ligne): LigneMiseEnLigne => ({
  id: l.id,
  libelle: l.libelle,
  recapitulatif: l.recapitulatif,
  actions: l.actions,
  empreinte: l.empreinte,
  etat: l.etat,
  expireLe: l.expire_le.toISOString(),
  expiree: l.expiree,
  remplacee: l.remplacee,
  enCours: l.en_cours,
  proposeePar: l.proposee_par,
  accepteePar: l.acceptee_par,
  accepteeLe: l.acceptee_le?.toISOString() ?? null,
  resultat: l.resultat,
  termineeLe: l.terminee_le?.toISOString() ?? null,
});

export class PgMisesEnLigne {
  constructor(private readonly pool: Pool) {}

  async inserer(tenantId: string, m: {
    proposeePar: string; autorisationId: string | null; libelle: string; recapitulatif: string[];
    actions: ActionGardee[]; empreinte: string; expireLe: Date;
  }): Promise<{ id: string }> {
    const r = await this.pool.query<{ id: string }>(
      `insert into mises_en_ligne (tenant_id, proposee_par, autorisation_id, libelle, recapitulatif, actions, empreinte, expire_le)
       values ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8)
       returning id`,
      [tenantId, m.proposeePar, m.autorisationId, m.libelle, JSON.stringify(m.recapitulatif), JSON.stringify(m.actions), m.empreinte, m.expireLe],
    );
    return { id: r.rows[0]!.id };
  }

  /**
   * Une mise en ligne PROPOSÉE et vivante de cette personne, sur cette empreinte, ou `null` (B8, livraison 2) : un envoi à
   * une personne préparé deux fois rend le même bouton. ⚠️ Deux préparations simultanées peuvent encore en créer deux.
   */
  async trouverProposee(tenantId: string, proposeePar: string, empreinte: string): Promise<string | null> {
    const r = await this.pool.query<{ id: string }>(
      `select id from mises_en_ligne
        where tenant_id = $1 and proposee_par = $2 and empreinte = $3 and etat = 'proposee' and expire_le > now()
        order by cree_le desc limit 1`,
      [tenantId, proposeePar, empreinte],
    );
    return r.rows[0]?.id ?? null;
  }

  /**
   * 🔴 UNE CORRECTION REND CADUQUE LA PROPOSITION PRÉCÉDENTE (pilote Calendly du CSM, lot B). Les propositions ENCORE
   * OUVERTES de l'espace (proposées, pas échues), autres que `nouvelle`, qui règlent l'une de ces automations, ou le
   * répondeur de l'espace quand `repondeur` (lot 2 du CSM virtuel, B1 : le robot de `set_default_responder`, ou l'action
   * `repondeur` d'une publication ; l'espace n'en a qu'un), expirent : leur expiration est ramenée à leur création, ce qui
   * les dit remplacées (`remplacee`), sans colonne neuve. Une automation allumée et le répondeur ne changent qu'au oui :
   * sans cela, deux boutons (12 heures, puis la correction à 2 heures ; un agent, puis un autre) restaient cliquables, et
   * l'ancien pouvait régler ce que le client avait corrigé. Rend les remplacées.
   */
  async remplacerProposees(
    tenantId: string, nouvelle: string, cibles: { automations: readonly string[]; repondeur: boolean },
  ): Promise<Array<{ id: string; libelle: string; change: string[] }>> {
    if (cibles.automations.length === 0 && !cibles.repondeur) return [];
    // Seulement les PLUS ANCIENNES que `nouvelle` (création, puis identifiant) : deux préparations simultanées ne se
    // rendent pas caduques l'une l'autre, la dernière insérée reste valable.
    const r = await this.pool.query<{ id: string; libelle: string; actions: ActionGardee[] }>(
      `update mises_en_ligne m set expire_le = m.cree_le
        where m.tenant_id = $1 and m.id <> $2 and m.etat = 'proposee' and m.expire_le > now()
          and (m.cree_le, m.id) < (select n.cree_le, n.id from mises_en_ligne n where n.id = $2 and n.tenant_id = $1)
          and exists (
            select 1 from jsonb_array_elements(m.actions) a
             where (a->>'type' = 'configuration_automation' and a->>'automation' = any($3::text[]))
                or ($4::boolean and a->>'type' in ('configuration_repondeur', 'repondeur'))
          )
        returning m.id, m.libelle, m.actions`,
      [tenantId, nouvelle, [...cibles.automations], cibles.repondeur],
    );
    return r.rows.map((l) => ({ id: l.id, libelle: l.libelle, change: ceQueChangeait(l.actions) }));
  }

  /**
   * Les pages du oui ENCORE OUVERTES de l'espace (`get_setup_state`, plan `2026-12-07-boutons-en-attente.md`) : proposées,
   * ni échues ni remplacées (une remplacée a son expiration ramenée à sa création), la plus récente d'abord, `limite` au
   * plus. Le libellé seul, jamais le récapitulatif ni les actions : ils peuvent nommer une personne.
   */
  async ouvertes(tenantId: string, limite: number): Promise<Array<{ id: string; libelle: string; expireLe: string }>> {
    const r = await this.pool.query<{ id: string; libelle: string; expire_le: Date }>(
      `select id, libelle, expire_le from mises_en_ligne
        where tenant_id = $1 and etat = 'proposee' and expire_le > now()
        order by cree_le desc, id desc limit $2`,
      [tenantId, limite],
    );
    return r.rows.map((l) => ({ id: l.id, libelle: l.libelle, expireLe: l.expire_le.toISOString() }));
  }

  /** Une mise en ligne de l'espace, ou `null` (inconnue, ou d'un autre espace). L'appelant a vérifié la forme de l'id. */
  async lire(tenantId: string, id: string): Promise<LigneMiseEnLigne | null> {
    const r = await this.pool.query<Ligne>(`select ${COLONNES} from mises_en_ligne where id = $1 and tenant_id = $2`, [id, tenantId]);
    const l = r.rows[0];
    return l ? vue(l) : null;
  }

  /**
   * 🔴 Le clic, en UNE requête : proposée, pas échue, et sur l'empreinte recalculée par l'appelant. Deux clics simultanés :
   * le second attend le verrou de la ligne, la relit acceptée, et ne passe pas. Sinon, la cause, relue.
   */
  async accepter(tenantId: string, id: string, par: string, empreinte: string): Promise<IssueAcceptation> {
    const r = await this.pool.query(
      `update mises_en_ligne set etat = 'acceptee', acceptee_par = $3, acceptee_le = now()
        where id = $1 and tenant_id = $2 and etat = 'proposee' and expire_le > now() and empreinte = $4`,
      [id, tenantId, par, empreinte],
    );
    if ((r.rowCount ?? 0) > 0) return 'ok';
    const l = await this.lire(tenantId, id);
    if (l === null) return 'inconnue';
    if (l.etat !== 'proposee') return 'deja';
    if (l.expiree) return 'expiree';
    return 'modifiee';
  }

  /**
   * Prend le bail de l'exécution d'une mise en ligne acceptée, si personne ne le tient (jamais pris, ou échu). `null` :
   * une exécution vivante le tient, ou il n'y a rien à exécuter. Les accès se relisent ICI, dans la même requête : un
   * admin retiré ou un accès révoqué avant l'exécution la bloque.
   */
  async reclamer(tenantId: string, id: string, jeton: string, bailS: number): Promise<Reclamation | null> {
    const r = await this.pool.query<{
      actions: ActionGardee[]; resultat: ResultatAction[]; acceptee_par: string; acceptee_le: Date; clic_valide: boolean; acces_valide: boolean;
    }>(
      `update mises_en_ligne m set execution_jeton = $3, execution_bail = now() + make_interval(secs => $4)
        where m.id = $1 and m.tenant_id = $2 and m.etat = 'acceptee'
          and (m.execution_bail is null or m.execution_bail <= now())
        returning m.actions, m.resultat, m.acceptee_par, m.acceptee_le,
          ${ADMIN_ACTIF('m.acceptee_par')} as clic_valide,
          (${ADMIN_ACTIF('m.proposee_par')}
            and (m.autorisation_id is null or exists (select 1 from oauth_autorisations a
                  where a.id = m.autorisation_id and a.revoque_le is null
                    -- Proposée par l'agence de cet espace, l'autorisation est celle de l'espace de l'agence (src/mcp/agence.ts).
                    and (a.tenant_id = m.tenant_id or a.tenant_id = (
                      select g.tenant_id from tenants t join agences g on g.id = t.agence_id where t.id = m.tenant_id))))) as acces_valide`,
      [id, tenantId, jeton, Math.max(1, Math.ceil(bailS))],
    );
    const l = r.rows[0];
    if (!l) return null;
    return {
      actions: l.actions, resultat: l.resultat, accepteePar: l.acceptee_par, accepteeLe: l.acceptee_le.toISOString(),
      clicValide: l.clic_valide, accesValide: l.acces_valide,
    };
  }

  /** Ajoute le résultat de l'action suivante et repousse le bail. `false` : on ne tient plus le bail, il faut s'arrêter. */
  async noterResultat(tenantId: string, id: string, jeton: string, resultat: ResultatAction, bailS: number): Promise<boolean> {
    const r = await this.pool.query(
      `update mises_en_ligne set resultat = resultat || jsonb_build_array($4::jsonb), execution_bail = now() + make_interval(secs => $5)
        where id = $1 and tenant_id = $2 and etat = 'acceptee' and execution_jeton = $3`,
      [id, tenantId, jeton, JSON.stringify(resultat), Math.max(1, Math.ceil(bailS))],
    );
    return (r.rowCount ?? 0) > 0;
  }

  /**
   * Repousse le bail au milieu d'une action longue, sans rien noter (lot 7 du CSM, livraison 7.5 : une publication chez
   * Meta enchaîne ses gestes plus longtemps que le bail). `false` : on ne tient plus le bail, il faut s'arrêter.
   */
  async prolonger(tenantId: string, id: string, jeton: string, bailS: number): Promise<boolean> {
    const r = await this.pool.query(
      `update mises_en_ligne set execution_bail = now() + make_interval(secs => $4)
        where id = $1 and tenant_id = $2 and etat = 'acceptee' and execution_jeton = $3`,
      [id, tenantId, jeton, Math.max(1, Math.ceil(bailS))],
    );
    return (r.rowCount ?? 0) > 0;
  }

  /** Rend le bail sans rien conclure (une panne) : la mise en ligne reste acceptée, et se reprend tout de suite. */
  async relacher(tenantId: string, id: string, jeton: string): Promise<void> {
    await this.pool.query(
      `update mises_en_ligne set execution_jeton = null, execution_bail = null
        where id = $1 and tenant_id = $2 and etat = 'acceptee' and execution_jeton = $3`,
      [id, tenantId, jeton],
    );
  }

  /**
   * Clôt l'exécution (sous le jeton) : `faite` ou `echouee`. `false` : le bail était perdu, un autre a la main. Un envoi à
   * une personne perd au même instant ce qu'il gardait de son destinataire (`PORTE_UN_CONTACT`) : à droite d'un `set`, les
   * colonnes valent leur ancienne valeur, donc les trois tests voient la même ligne.
   */
  async terminer(tenantId: string, id: string, jeton: string, etat: 'faite' | 'echouee'): Promise<boolean> {
    const r = await this.pool.query(
      `update mises_en_ligne set etat = $4, terminee_le = now(), execution_jeton = null, execution_bail = null,
          actions = case when ${PORTE_UN_CONTACT} then ${ACTIONS_SANS_CONTACT} else actions end,
          recapitulatif = case when ${PORTE_UN_CONTACT} then jsonb_build_array($5::text) else recapitulatif end,
          empreinte = case when ${PORTE_UN_CONTACT} then 'expurgee' else empreinte end
        where id = $1 and tenant_id = $2 and etat = 'acceptee' and execution_jeton = $3`,
      [id, tenantId, jeton, etat, RECAPITULATIF_EFFACE],
    );
    return (r.rowCount ?? 0) > 0;
  }

  /**
   * 🔴 LE BALAYAGE HORAIRE DU WORKER, DANS TOUS LES ESPACES (une purge, comme celle des clés d'idempotence) : efface ce
   * qu'un envoi à une personne gardait de son destinataire quand son bouton a expiré sans clic, quand son clic est trop
   * ancien pour reprendre (`DELAI_DE_REPRISE_INDIVIDUELLE_MS`, et aucune exécution en cours), et pour un oui fermé que
   * `terminer` aurait manqué. Rend le nombre de lignes effacées.
   */
  async expurgerEchues(): Promise<number> {
    const r = await this.pool.query(
      `update mises_en_ligne set actions = ${ACTIONS_SANS_CONTACT}, recapitulatif = jsonb_build_array($1::text), empreinte = 'expurgee'
        where ${PORTE_UN_CONTACT}
          and ((etat = 'proposee' and expire_le <= now())
            or (etat = 'acceptee' and acceptee_le <= now() - make_interval(secs => $2)
                and (execution_bail is null or execution_bail <= now()))
            or etat in ('faite', 'echouee'))`,
      [RECAPITULATIF_EFFACE, Math.ceil(DELAI_DE_REPRISE_INDIVIDUELLE_MS / 1000)],
    );
    return r.rowCount ?? 0;
  }
}
