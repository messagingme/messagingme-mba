/**
 * CE QUE LES CLIENTS D'UNE AGENCE LUI ONT COÛTÉ sur une période (page Facturation, `get_agency_billing`) : une ligne par client et par
 * dépense. Lu par la requête (`src/agences/couts.pg.ts`), nommé et cherché par l'écran (`web/lib/couts-agence.ts`).
 */
export type FamilleCout =
  /** Une formule, une ligne de crédit, une option : débitée au mois. */
  | 'mois'
  /** L'IA, au fil des réponses. */
  | 'ia'
  /** Les messages envoyés sur la ligne de crédit d'un client : payés par SON solde, que l'agence recharge. */
  | 'messages';

export interface LigneCoutAgence {
  /** `null` : l'agence elle-même. `nom` à `null` : un ancien client. */
  client: { id: string; nom: string | null } | null;
  famille: FamilleCout;
  /** `mois` : `solo`, `pro`, `ligne`, ou une option. `ia` : une nature (`src/agent/natures-credit.ts`). `messages` : `messages`. */
  poste: string;
  /** Hors taxe, en millionièmes d'euro : une réponse d'IA coûte moins d'un centime. */
  microEur: number;
}
