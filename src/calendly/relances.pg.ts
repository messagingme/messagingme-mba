import type { Pool } from 'pg';
import { MATCH_BY_WAID_SQL } from '../crm/contact-store.pg';
import { enTransaction } from '../db/transaction';
import type { ExecuteurSql } from '../queue/queue';
import type { CompteAFiabiliser, ConfigRelance, Decision, FaitsDuContact, Invitation, MotifIgnore, Suspendue } from './relance';
import type { ComptesRelance, SeuilsRelance } from './echeances-relance';

/**
 * LES RELANCES CALENDLY EN BASE (`calendly_relances`, migration 0350 ; pilote Calendly du CSM, lot A). 🔴 Chaque requête
 * filtre `tenant_id` : le rôle de l'application contourne la RLS, ce filtre est le seul contrôle d'isolation.
 *
 * La clé `(automation_id, invitation_id)` est le claim : une décision s'écrit une fois, une ligne SUSPENDUE évolue quand sa
 * décision change, un état final ne bouge plus. Deux passes simultanées ne publient donc qu'une fois, et la relance
 * s'enfile dans la transaction de sa décision : ni perdue entre les deux, ni publiée sans ligne.
 */

/** Les états d'une relance, tels que la base les garde (CHECK de la 0350). */
export const ETATS_RELANCE = ['publiee', 'relancee', 'non_partie', 'ignoree', 'suspendue', 'abandonnee'] as const;
export type EtatRelance = (typeof ETATS_RELANCE)[number];

/** Un compte à fiabiliser, avec le jeton chiffré de CET espace pour relire son abonnement. */
export interface CompteAvecJeton extends CompteAFiabiliser { jetonChiffre: string }

/** Une décision à regarder : suspendue, abandonnée, non partie, ou trop tard. */
export interface RelanceARegarder {
  automationId: string;
  automationNom: string;
  contactId: string | null;
  contactNom: string | null;
  /** Son numéro, pour le retrouver dans Contacts quand il n'a pas de nom (la carte Calendly l'affiche). */
  contactNumero: string | null;
  invitationLe: string;
  echeanceLe: string;
  etat: EtatRelance;
  motif: string | null;
  tentatives: number;
  decideLe: string;
}

/**
 * La fenêtre du résumé : les décisions des sept derniers jours. La carte Calendly de la console et `get_calendly_state`
 * la partagent, pour dire les mêmes chiffres.
 */
export const FENETRE_RESUME_MS = 7 * 86_400_000;

export interface ResumeRelances {
  /** Les décisions des sept derniers jours, par état et par motif. */
  parEtat: Array<{ etat: EtatRelance; motif: string | null; nombre: number }>;
  /**
   * Les vingt plus récentes à regarder, décidées dans la même fenêtre : bornée par date, la lecture parcourt l'index
   * `(tenant_id, decide_le)` sur la fenêtre seule, et non tout l'historique de l'espace (elle tourne à chaque ouverture de
   * la carte et de l'écran Automation, lot E). Une suspendue n'a jamais plus d'un jour : elle est abandonnée au-delà.
   */
  aRegarder: RelanceARegarder[];
}

export class PgRelancesCalendlyStore {
  constructor(private readonly pool: Pool) {}

  async tenantsAvecRelance(): Promise<string[]> {
    const r = await this.pool.query<{ tenant_id: string }>(
      `select distinct tenant_id from automations where enabled and trigger_kind = 'calendly_sans_rdv'`,
    );
    return r.rows.map((l) => l.tenant_id);
  }

  /**
   * Les envois du bloc d'invitation dans `[depuis, jusqua]`, jamais antérieurs à la création de l'automation (l'allumer ne
   * rattrape pas le passé), sans décision, les plus anciens d'abord. Index `idx_wf_node_events_rapport` (tenant, scénario,
   * heure). Une mesure anonymisée (rétention, purge) n'est plus une invitation.
   */
  async invitationsAEcheance(
    tenantId: string, automationId: string, cfg: ConfigRelance, depuis: Date, jusqua: Date, limite: number,
  ): Promise<Invitation[]> {
    const r = await this.pool.query<{ id: string; wa_id: string; at: Date }>(
      `select e.id, e.wa_id, e.at
         from workflow_node_events e
         join automations a on a.id = $6 and a.tenant_id = $1
        where e.tenant_id = $1 and e.workflow_id = $2 and e.node_id = $3 and e.kind = 'sent'
          and e.wa_id <> 'anonyme'
          and e.at >= greatest($4::timestamptz, a.created_at) and e.at <= $5
          and not exists (select 1 from calendly_relances r where r.automation_id = $6 and r.invitation_id = e.id)
        order by e.at
        limit $7`,
      [tenantId, cfg.invitationWorkflowId, cfg.invitationNodeId, depuis, jusqua, automationId, limite],
    );
    return r.rows.map((l) => ({ id: l.id, waId: l.wa_id, le: l.at }));
  }

  /**
   * Ce que deviennent les invitations du bloc encore sans décision, envoyées depuis `seuils.depuis` et jamais avant la
   * création de l'automation (lot C) : comptées EN BASE, catégorie par catégorie, SANS plafond (une lecture bornée taisait
   * la rafale du clic). Les mêmes conditions que `invitationsAEcheance`, le même index ; les seuils et leurs bornes sont
   * ceux de `compterEnMemoire`, que la parité du banc compare. Sans règle d'avant (`ancienneDueDepuis` nul), `e.at >= null`
   * n'est jamais vrai : rien n'est « dû » sous elle.
   */
  async compterRelances(
    tenantId: string, automationId: string, bloc: Pick<ConfigRelance, 'invitationWorkflowId' | 'invitationNodeId'>,
    seuils: SeuilsRelance,
  ): Promise<ComptesRelance> {
    const r = await this.pool.query<{ a_venir: number; a_venir_dues: number; aussitot: number; perdues: number; premiere: Date | null }>(
      `select count(*) filter (where e.at > $6)::int as a_venir,
              count(*) filter (where e.at > $6 and e.at >= $8)::int as a_venir_dues,
              count(*) filter (where e.at <= $6 and e.at >= $7)::int as aussitot,
              count(*) filter (where e.at < $7 and e.at >= $8)::int as perdues,
              min(e.at) filter (where e.at > $6) as premiere
         from workflow_node_events e
         join automations a on a.id = $5 and a.tenant_id = $1
        where e.tenant_id = $1 and e.workflow_id = $2 and e.node_id = $3 and e.kind = 'sent'
          and e.wa_id <> 'anonyme'
          and e.at >= greatest($4::timestamptz, a.created_at)
          and not exists (select 1 from calendly_relances r where r.automation_id = $5 and r.invitation_id = e.id)`,
      [tenantId, bloc.invitationWorkflowId, bloc.invitationNodeId, seuils.depuis, automationId, seuils.aVenirApres,
        seuils.aussitotDepuis, seuils.ancienneDueDepuis],
    );
    const l = r.rows[0]!;
    return { aVenir: l.a_venir, aVenirDues: l.a_venir_dues, aussitot: l.aussitot, perdues: l.perdues, premiereAVenir: l.premiere };
  }

  /**
   * Les relances suspendues de l'automation, l'échéance la plus ancienne d'abord. Le numéro se relit sur la mesure de
   * l'invitation : disparue (scénario supprimé) ou anonymisée, il vaut « anonyme », et la relance s'écarte (fiche
   * inconnue) au lieu de rester suspendue pour toujours.
   */
  async suspendues(tenantId: string, automationId: string, limite: number): Promise<Suspendue[]> {
    const r = await this.pool.query<{ invitation_id: string; wa_id: string; invitation_le: Date; echeance_le: Date; motif: string | null }>(
      `select r.invitation_id, coalesce(e.wa_id, 'anonyme') as wa_id, r.invitation_le, r.echeance_le, r.motif
         from calendly_relances r
         left join workflow_node_events e on e.id = r.invitation_id and e.tenant_id = r.tenant_id
        where r.tenant_id = $1 and r.automation_id = $2 and r.etat = 'suspendue'
        order by r.echeance_le
        limit $3`,
      [tenantId, automationId, limite],
    );
    return r.rows.map((l) => ({ id: l.invitation_id, waId: l.wa_id, le: l.invitation_le, echeance: l.echeance_le, motif: l.motif ?? 'inconnu' }));
  }

  /**
   * La fiche du numéro (vivante), son blocage, son STOP, et ses RDV : reçus depuis l'invitation (`recu_le`, la PREMIÈRE
   * réception, qu'un rejeu ne bouge pas), ou actifs et à venir (Calendly ne clôt jamais un invité : un RDV passé non annulé
   * reste `actif`, et ne doit pas priver de relance un client réinvité des mois plus tard). `null` : aucune fiche.
   */
  async faitsDuContact(tenantId: string, waId: string, invitationLe: Date): Promise<FaitsDuContact | null> {
    const r = await this.pool.query<{ id: string; bloque: boolean; desabonne: boolean; depuis: boolean; actif: boolean }>(
      `select id, (blocked_at is not null) as bloque, (opt_in_status = 'opted_out') as desabonne,
              exists (select 1 from calendly_rdv r where r.tenant_id = $1 and r.contact_id = contacts.id and r.recu_le >= $3) as depuis,
              exists (select 1 from calendly_rdv r where r.tenant_id = $1 and r.contact_id = contacts.id and r.actif and r.debut >= now()) as actif
         from contacts
        where tenant_id = $1 and deleted_at is null
          ${MATCH_BY_WAID_SQL}`,
      [tenantId, waId, invitationLe],
    );
    const l = r.rows[0];
    return l ? { contactId: l.id, bloque: l.bloque, desabonne: l.desabonne, rdvDepuisInvitation: l.depuis, rdvActif: l.actif } : null;
  }

  /**
   * 🔴 Cette automation a-t-elle déjà relancé cette fiche (publiée ou partie), sans qu'aucun RDV ait été reçu depuis ? Une
   * relance par contact et par automation tant qu'il n'a pas réservé : une relance qui renvoie le bloc d'invitation, ou deux
   * automations qui se renvoient l'une à l'autre, ne relancent plus chaque jour sans fin (le rouge de la relecture du lot).
   */
  async dejaRelance(tenantId: string, automationId: string, contactId: string): Promise<boolean> {
    const r = await this.pool.query<{ deja: boolean }>(
      `select exists (
         select 1 from calendly_relances r
          where r.contact_id = $3 and r.tenant_id = $1 and r.automation_id = $2 and r.etat in ('publiee', 'relancee')
            and not exists (
              select 1 from calendly_rdv d where d.tenant_id = $1 and d.contact_id = $3 and d.recu_le >= r.decide_le
            )
       ) as deja`,
      [tenantId, automationId, contactId],
    );
    return r.rows[0]?.deja === true;
  }

  /**
   * Écrit la décision : une ligne neuve, ou l'évolution d'une ligne SUSPENDUE (sa tentative suivante). `false` : la ligne
   * existe dans un autre état, une autre passe l'a prise, et rien ne doit être publié. Un état final ne bouge jamais.
   */
  async ecrireDecision(
    tenantId: string, automationId: string, inv: Invitation, echeance: Date, contactId: string | null, d: Decision,
    publier?: (transaction: ExecuteurSql) => Promise<void>,
  ): Promise<boolean> {
    const motif = d.etat === 'publiee' ? null : d.motif;
    // Une suspension au même motif ne se réécrit pas : pendant une panne de Calendly, chaque passe réécrirait sinon
    // chaque suspendue, chaque minute.
    return enTransaction(this.pool, async (client) => {
      const r = await client.query(
      `insert into calendly_relances (automation_id, invitation_id, tenant_id, contact_id, invitation_le, echeance_le, etat, motif)
       values ($1, $2, $3, $4, $5, $6, $7, $8)
       on conflict (automation_id, invitation_id) do update
          set etat = excluded.etat, motif = excluded.motif,
              contact_id = coalesce(excluded.contact_id, calendly_relances.contact_id),
              tentatives = calendly_relances.tentatives + 1, decide_le = now()
        where calendly_relances.etat = 'suspendue' and calendly_relances.tenant_id = excluded.tenant_id
          and (excluded.etat <> 'suspendue' or excluded.motif is distinct from calendly_relances.motif)`,
        [automationId, inv.id, tenantId, contactId, inv.le, echeance, d.etat, motif],
      );
      const prise = (r.rowCount ?? 0) > 0;
      // L'enfilement dans la MÊME transaction : s'il échoue, la décision s'annule, et la passe suivante la reprend.
      if (prise && d.etat === 'publiee' && publier) await publier({ executeSql: (text, values) => client.query(text, values) });
      return prise;
    });
  }

  /** La ligne d'une relance, pour le job qui la lance (`lancerRelance`) : l'heure de l'invitation et l'état. */
  async relance(tenantId: string, automationId: string, invitationId: string): Promise<{ invitationLe: Date; etat: string } | null> {
    const r = await this.pool.query<{ invitation_le: Date; etat: string }>(
      `select invitation_le, etat from calendly_relances where tenant_id = $1 and automation_id = $2 and invitation_id = $3`,
      [tenantId, automationId, invitationId],
    );
    const l = r.rows[0];
    return l ? { invitationLe: l.invitation_le, etat: l.etat } : null;
  }

  /** Une relance publiée que la relecture du job écarte (le contact a réservé entre-temps...) : `ignoree`, avec le motif. */
  async ecarter(tenantId: string, automationId: string, invitationId: string, motif: MotifIgnore): Promise<void> {
    await this.pool.query(
      `update calendly_relances set etat = 'ignoree', motif = $4, decide_le = now()
        where tenant_id = $1 and automation_id = $2 and invitation_id = $3 and etat = 'publiee'`,
      [tenantId, automationId, invitationId, motif],
    );
  }

  /** L'issue du lancement commun (`runAutomations`), écrite par le job de la file : seulement sur une relance publiée. */
  async noterIssue(tenantId: string, automationId: string, invitationId: string, issue: 'relancee' | 'non_partie'): Promise<void> {
    await this.pool.query(
      `update calendly_relances set etat = $4, decide_le = now()
        where tenant_id = $1 and automation_id = $2 and invitation_id = $3 and etat = 'publiee'`,
      [tenantId, automationId, invitationId, issue],
    );
  }

  /** Les comptes Calendly branchés dans l'espace, leur état chez nous, et le jeton de CET espace. */
  async comptesAFiabiliser(tenantId: string): Promise<CompteAvecJeton[]> {
    const r = await this.pool.query<{
      id: string; abonnement_etat: 'aucun' | 'actif' | 'desactive'; abonnement_uri: string | null; rattrapage: boolean;
      jeton_refuse: boolean; jeton_chiffre: string;
    }>(
      `select c.id, c.abonnement_etat, c.abonnement_uri, (c.rattrapage_depuis is not null) as rattrapage,
              (b.jeton_refuse_le is not null) as jeton_refuse, b.jeton_chiffre
         from calendly_branchements b
         join calendly_comptes c on c.id = b.compte_id
        where b.tenant_id = $1
        order by c.id`,
      [tenantId],
    );
    return r.rows.map((l) => ({
      compteId: l.id, abonnementEtat: l.abonnement_etat, abonnementUri: l.abonnement_uri, rattrapageEnAttente: l.rattrapage,
      jetonRefuse: l.jeton_refuse, jetonChiffre: l.jeton_chiffre,
    }));
  }

  /**
   * Le résumé de l'outil d'état : les décisions des sept derniers jours par état et par motif, et les vingt dernières à
   * regarder (suspendue, abandonnée, non partie, et publiée restée sans issue depuis un quart d'heure : son job a échoué).
   * Une relance écartée parce que le contact a réservé est le cas ordinaire : elle se compte, elle ne se liste pas.
   */
  async resume(tenantId: string, depuis: Date): Promise<ResumeRelances> {
    const parEtat = await this.pool.query<{ etat: EtatRelance; motif: string | null; nombre: number }>(
      `select etat, motif, count(*)::int as nombre
         from calendly_relances
        where tenant_id = $1 and decide_le >= $2
        group by etat, motif
        order by etat, motif nulls first`,
      [tenantId, depuis],
    );
    const aRegarder = await this.pool.query<{
      automation_id: string; automation_nom: string; contact_id: string | null; contact_nom: string | null; contact_numero: string | null;
      invitation_le: Date;
      echeance_le: Date; etat: EtatRelance; motif: string | null; tentatives: number; decide_le: Date;
    }>(
      `select r.automation_id, a.name as automation_nom, r.contact_id, c.profile_name as contact_nom, c.phone_e164 as contact_numero,
              r.invitation_le,
              r.echeance_le, r.etat, r.motif, r.tentatives, r.decide_le
         from calendly_relances r
         join automations a on a.id = r.automation_id and a.tenant_id = r.tenant_id
         left join contacts c on c.id = r.contact_id and c.tenant_id = r.tenant_id and c.deleted_at is null
        where r.tenant_id = $1 and r.decide_le >= $2
          and (r.etat in ('suspendue', 'abandonnee', 'non_partie') or (r.etat = 'publiee' and r.decide_le < now() - interval '15 minutes'))
        order by r.decide_le desc
        limit 20`,
      [tenantId, depuis],
    );
    return {
      parEtat: parEtat.rows,
      aRegarder: aRegarder.rows.map((l) => ({
        automationId: l.automation_id, automationNom: l.automation_nom, contactId: l.contact_id, contactNom: l.contact_nom,
        contactNumero: l.contact_numero,
        invitationLe: l.invitation_le.toISOString(), echeanceLe: l.echeance_le.toISOString(), etat: l.etat, motif: l.motif,
        tentatives: l.tentatives, decideLe: l.decide_le.toISOString(),
      })),
    };
  }
}
