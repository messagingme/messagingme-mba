/**
 * L'ONGLET « APPELS » DE `/ops` (demande de Julien du 2026-12-27, plan
 * `docs/superpowers/plans/2026-12-27-plafond-appels-jour.md`) : par espace, les appels à l'API et au MCP d'aujourd'hui, leur
 * moyenne par jour, leur pic sur une heure, et les jours et les heures où l'espace a atteint son plafond. Le serveur lit
 * les lignes que le plafond écrit (`src/ops/appels.ts`), la console les montre : les deux parlent de la même vue, écrite ici.
 */

/** Sur combien de jours PLEINS (de Paris) portent la moyenne, le pic et les dépassements, aujourd'hui en plus. */
export const JOURS_PLEINS_APPELS = 7;

export interface LigneAppels {
  /** Le code public de l'espace, et son nom. */
  code: string;
  nom: string;
  /** L'offre telle que la base la nomme : `base` (la Free), `solo`, `pro`, `business` ou `entreprise`. */
  offre: string;
  /** Les plafonds d'appels que le limiteur applique à l'espace à cet instant ; `null` = aucun plafond. */
  plafondHeure: number | null;
  plafondJour: number | null;
  /** Le plafond du mois, et les appels comptés ce mois-ci (mois de Paris). Absents : une API d'avant le plafond du mois. */
  plafondMois?: number | null;
  ceMois?: number | null;
  /** Les appels comptés aujourd'hui (jour civil de Paris). */
  aujourdhui: number;
  /**
   * La moyenne par jour sur les jours pleins de la fenêtre, arrondie à l'unité. Un jour sans appel y compte pour zéro, mais
   * seulement depuis le premier jour où l'espace a une ligne au compteur : un espace neuf n'est pas écrasé par des jours
   * où il n'existait pas. `null` : aucun jour plein encore (un espace qui a commencé aujourd'hui).
   */
  moyenneJour: number | null;
  /** Sur combien de jours pleins porte la moyenne, de 0 à `JOURS_PLEINS_APPELS`. */
  joursComptes: number;
  /** Le plus gros compte sur une heure de la fenêtre, aujourd'hui compris, et le début de cette heure (ISO 8601). */
  picHeure: number;
  picHeureLe: string | null;
  /**
   * Sur la fenêtre, aujourd'hui compris : les jours et les heures où le compte a atteint le plafond qui s'appliquait ALORS.
   * Avant la date d'application, et pendant les 24 premières heures d'un espace, la Free et le Solo avaient 500 appels par
   * heure et aucun plafond par jour : ces moments-là ne comptent que contre ces valeurs. Le compte d'un jour continue de
   * monter sur les appels que son plafond refuse ; celui d'une heure s'arrête à son plafond.
   */
  joursAuPlafond: number;
  heuresAuPlafond: number;
}

export interface VueAppels {
  genereLe: string;
  /** Aujourd'hui, jour civil de Paris (`AAAA-MM-JJ`), puis le premier et le dernier jour plein de la fenêtre. */
  jour: string;
  depuis: string;
  jusqua: string;
  /**
   * Le jour de Paris à partir duquel les plafonds de la Free et du Solo s'appliquent, tant qu'ils ne s'appliquent pas
   * encore ; `null` ensuite.
   */
  plafondsDesLe: string | null;
  /** Le levier d'urgence est tiré : plus aucun appel ne se compte, les chiffres s'arrêtent là. */
  suiviEteint: boolean;
  /** Du plus gros au plus petit : la moyenne par jour, sinon les appels d'aujourd'hui pour un espace sans jour plein. */
  espaces: LigneAppels[];
}

/** Le mois en cours a-t-il atteint son plafond ? Les appels de l'espace sont alors refusés jusqu'au 1er. */
export const moisAuPlafond = (l: Pick<LigneAppels, 'plafondMois' | 'ceMois'>): boolean => l.plafondMois != null && l.ceMois != null && l.ceMois >= l.plafondMois;

/** L'espace a-t-il atteint un de ses plafonds, sur la fenêtre ou ce mois-ci ? La ligne que l'écran fait ressortir. */
export const aAtteintUnPlafond = (l: Pick<LigneAppels, 'joursAuPlafond' | 'heuresAuPlafond' | 'plafondMois' | 'ceMois'>): boolean => (
  l.joursAuPlafond > 0 || l.heuresAuPlafond > 0 || moisAuPlafond(l));
