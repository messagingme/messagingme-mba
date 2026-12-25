import type { AuditAction } from './actions-journal';

/**
 * L'HISTORIQUE DU COMPTE D'UNE AGENCE (page Facturation) : ce qui change ce qu'elle paie, et ce qui s'est passé chez ses clients.
 * Lu par la requête (`src/agences/historique.pg.ts`) et par l'écran, qui dit chaque ligne en une phrase.
 */

/** Au journal de l'espace de l'agence. */
export const ACTIONS_DE_L_AGENCE = [
  'agence.ouverte', 'agence.carte_enregistree', 'agence.abonnement_pris', 'agence.abonnement_change', 'agence.resiliation_prevue', 'agence.resiliation_retiree',
  'agence.abonnement_fini', 'agence.facture_payee', 'agence.paiement_refuse', 'agence.suspendue', 'agence.rouverte',
  'agence.option_prise', 'agence.option_arretee', 'agence.ligne_prise', 'agence.ligne_arretee', 'agence.client_cree', 'agence.client_invite', 'agence.formule_changee', 'agence.ia_reglee',
  'agence.marque_publiee', 'agence.domaine_ouvert', 'agence.domaine_retire', 'ops.agence_reglee', 'ops.marque_retiree',
] as const satisfies readonly AuditAction[];

/** Au journal de l'espace d'un client : son numéro. Une agence paie un client dont le numéro est relié. */
export const ACTIONS_DU_CLIENT = [
  'numero.connecte', 'numero.delie', 'numero.relie', 'numero.deconnecte',
] as const satisfies readonly AuditAction[];

/** Les entrées de Crédit IA : un paiement, un ajout de notre équipe. */
export const ACTIONS_DU_CREDIT = ['credit.achat', 'credit.recharge', 'credit.offert'] as const;

/** Les recharges de la ligne de crédit d'un client, payées par l'agence ou ajoutées par notre équipe. Jamais ce que ses messages en débitent. */
export const ACTIONS_DE_LA_LIGNE = ['ligne.achat', 'ligne.recharge'] as const;

export type ActionHistoriqueAgence = (typeof ACTIONS_DE_L_AGENCE)[number] | (typeof ACTIONS_DU_CLIENT)[number] | (typeof ACTIONS_DU_CREDIT)[number]
  | (typeof ACTIONS_DE_LA_LIGNE)[number];

export interface LigneHistoriqueAgence {
  id: string;
  /** ISO UTC. */
  at: string;
  /** Une action plus récente que l'écran se lit par son libellé du journal, ou telle quelle. */
  action: string;
  client: { id: string; nom: string | null } | null;
  detail: Record<string, unknown>;
  /** Un ajout de Crédit IA, ou une recharge de la ligne d'un client, en millionièmes d'euro. */
  microEur: number | null;
  /** L'adresse de qui a agi ; `null` : le système, ou notre équipe. */
  par: string | null;
}

export interface PageHistoriqueAgence { entries: LigneHistoriqueAgence[]; suite: { at: string; id: string } | null }

/** Une page lue ; l'écran les enchaîne (`lireToutLeJournal`) pour montrer et exporter toute la période. */
export const PAGE_HISTORIQUE_AGENCE = 500;
