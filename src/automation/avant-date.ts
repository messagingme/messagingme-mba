import { parseInstant } from '../workflow/conditions';
import { normaliserDate } from '../crm/date-iso';

/**
 * Déclencheur « X avant (ou après) la date stockée dans un champ » : la partie pure, qui décide pour un
 * contact s'il est dû maintenant (pas encore, trop tard, déjà tiré se testent sans base).
 *
 * Un moment déjà passé n'envoie rien (un rappel « 48 h avant » qui part 12 h avant dit quelque chose de
 * faux) ; si la date change, le rappel repart sur la nouvelle.
 */

export type UniteDelai = 'minutes' | 'heures' | 'jours';
export const UNITES_DELAI: readonly UniteDelai[] = ['minutes', 'heures', 'jours'];
export function estUniteDelai(v: unknown): v is UniteDelai {
  return typeof v === 'string' && (UNITES_DELAI as readonly string[]).includes(v);
}

/** 90 jours : au-delà, ce n'est plus un rappel, c'est une erreur de saisie. */
export const DELAI_MAX_MINUTES = 90 * 24 * 60;

export function minutesDuDelai(delai: number, unite: UniteDelai): number {
  if (unite === 'jours') return delai * 24 * 60;
  if (unite === 'heures') return delai * 60;
  return delai;
}

/**
 * De quel côté de la date le déclenchement tombe. `avant` est le défaut : les automations sans ce champ dans
 * leur `trigger_config` doivent continuer à faire ce qu'elles faisaient. La clé reste `avant_date` en base :
 * la renommer obligerait à réécrire toutes les lignes et leurs lecteurs.
 */
export type SensDate = 'avant' | 'apres';
export function estSensDate(v: unknown): v is SensDate {
  return v === 'avant' || v === 'apres';
}

/** Config du déclencheur, telle qu'elle vit dans `trigger_config`. */
export interface ConfigAvantDate {
  /** Clé du champ contact qui porte la date. */
  fieldKey: string;
  delai: number;
  unite: UniteDelai;
  /** Absent des configs anciennes : elles valent `avant`. */
  sens: SensDate;
}

/**
 * Coerce le jsonb opaque. null = config inexploitable : l'automation n'attrape rien plutôt que de partir
 * n'importe quand. Un délai de 0 est refusé : issu d'un champ vide, il enverrait au moment du rendez-vous.
 */
export function coerceConfigAvantDate(cfg: Record<string, unknown>): ConfigAvantDate | null {
  const fieldKey = typeof cfg.fieldKey === 'string' ? cfg.fieldKey.trim() : '';
  if (fieldKey === '') return null;
  const delai = typeof cfg.delai === 'number' ? cfg.delai : Number.NaN;
  if (!Number.isInteger(delai) || delai <= 0) return null;
  if (!estUniteDelai(cfg.unite)) return null;
  if (minutesDuDelai(delai, cfg.unite) > DELAI_MAX_MINUTES) return null;
  // Un sens aberrant retombe sur `avant` au lieu de rendre la config inexploitable, ce qui ferait taire une
  // automation qui marchait.
  return { fieldKey, delai, unite: cfg.unite, sens: estSensDate(cfg.sens) ? cfg.sens : 'avant' };
}

/**
 * 🔴 UN RAPPEL PAR DATE ET PAR RÉGLAGE (pilote Calendly du CSM, lot D ; décision de Julien du 2026-12-07). Le marqueur
 * d'occurrence (`automation_fires.fired_for`) s'écrit `<date>|<réglage>` : tant que le réglage ne change pas, une date ne
 * rappelle qu'une fois ; un autre délai, sens ou champ rappelle de nouveau, à sa nouvelle heure. Le marqueur ne garde que
 * le DERNIER réglage : revenir à un réglage précédent rappelle aussi, comme tout changement. Un marqueur d'avant ce lot ne
 * porte que la date : il vaut pour TOUT réglage, ici comme dans le claim (`markFired`), pour qu'aucun rappel déjà parti ne
 * reparte au déploiement. Une date tirée ne contient jamais `|` (une valeur illisible n'est jamais tirée).
 */
const SEPARATEUR = '|';

/** La clé d'un réglage : le sens, le délai en minutes (24 heures et 1 jour sont le même réglage) et le champ. */
export function cleDuReglage(sens: SensDate, offsetMinutes: number, fieldKey: string): string {
  return `${sens}:${offsetMinutes}:${fieldKey}`;
}

/** La clé du réglage d'une automation « avant ou après une date ». */
export function cleDeLaConfig(cfg: ConfigAvantDate): string {
  return cleDuReglage(cfg.sens, minutesDuDelai(cfg.delai, cfg.unite), cfg.fieldKey);
}

/** Le marqueur qu'un rappel pose : sa date et son réglage. */
export function marqueurDuRappel(valeur: string, reglage: string): string {
  return `${valeur}${SEPARATEUR}${reglage}`;
}

/**
 * Le marqueur que le runner pose pour un rappel : la date et le réglage de l'automation, lus sur sa config au moment du
 * tir. Une config devenue illisible (le balayage ne publie plus pour elle) retombe sur la date seule.
 */
export function marqueurAvantDate(triggerConfig: Record<string, unknown>, valeur: string): string {
  const cfg = coerceConfigAvantDate(triggerConfig);
  return cfg ? marqueurDuRappel(valeur, cleDeLaConfig(cfg)) : valeur;
}

/** Ce contact a-t-il été rappelé pour cette date, sous n'importe quel réglage ? */
export function rappelePourLaDate(marqueur: string | null, valeur: string): boolean {
  if (marqueur === null) return false;
  const i = marqueur.indexOf(SEPARATEUR);
  return (i < 0 ? marqueur : marqueur.slice(0, i)) === valeur;
}

/**
 * Ce contact a-t-il déjà été rappelé pour cette date SOUS CE RÉGLAGE ? Un marqueur sans réglage (d'avant le lot D, ou posé
 * par le circuit des rendez-vous HubSpot) vaut pour tout réglage. `reglage` null : par date seule (rendez-vous HubSpot).
 */
export function dejaRappele(marqueur: string | null, valeur: string, reglage: string | null): boolean {
  if (marqueur === null || !rappelePourLaDate(marqueur, valeur)) return false;
  const i = marqueur.indexOf(SEPARATEUR);
  return i < 0 || reglage === null || marqueur.slice(i + 1) === reglage;
}

/** Pourquoi un contact n'est pas dû. Sert au journal : un déclencheur muet sans trace est indébogable. */
export type RaisonNonDu = 'deja_tire' | 'pas_encore' | 'trop_tard' | 'date_illisible';

export interface EntreeDu {
  /** Valeur brute du champ, telle qu'elle est stockée. */
  valeur: string;
  offsetMinutes: number;
  /** `avant` (défaut historique) recule le moment, `apres` l'avance. */
  sens?: SensDate;
  now: number;
  /** Fenêtre de rattrapage après le moment prévu : pour un redémarrage du worker, pas pour un retard réel. */
  toleranceMinutes: number;
  /** Fuseau de l'espace : une date sans fuseau est une heure murale, elle ne devient un instant qu'ici. */
  timeZone: string;
  /** Le marqueur déjà posé pour ce contact sur cette automation (`marqueurDuRappel`, ou la date seule). null = jamais. */
  dejaTirePour: string | null;
  /**
   * La clé du réglage en cours (`cleDeLaConfig`) : un contact rappelé pour cette date sous un AUTRE réglage l'est de
   * nouveau. null : par date seule, ce que garde le circuit des rendez-vous HubSpot.
   */
  reglage: string | null;
}

export type ResultatDu =
  | { du: true; moment: Date }
  | { du: false; raison: RaisonNonDu };

/**
 * Ce contact doit-il partir maintenant ? « Déjà tiré » compare la valeur de la date et le réglage, pas un booléen : un
 * rendez-vous reporté redonne un rappel, un délai changé aussi (lot D).
 */
export function estDu(e: EntreeDu): ResultatDu {
  // Comparaison sur la valeur stockée (canonicalisée à l'écriture) : deux formes de la même date ne font pas
  // deux occurrences.
  if (dejaRappele(e.dejaTirePour, e.valeur, e.reglage)) return { du: false, raison: 'deja_tire' };

  // La valeur a pu être écrite avant que la normalisation existe, ou à la main : on ne suppose pas.
  if (!normaliserDate(e.valeur, 'datetime').ok) return { du: false, raison: 'date_illisible' };

  const instant = parseInstant(e.valeur, e.timeZone);
  if (Number.isNaN(instant.getTime())) return { du: false, raison: 'date_illisible' };

  // Le seul endroit où le sens agit : « après » est le même déclencheur avec un signe.
  // 🔴 « Trop tard » vaut aussi pour « après » : activer « 3 jours après la date » ne rattrape rien, sinon
  // l'activation ferait partir d'un coup tous les contacts dont la date est passée (envoi de masse facturé).
  const signe = e.sens === 'apres' ? 1 : -1;
  const moment = new Date(instant.getTime() + signe * e.offsetMinutes * 60_000);
  if (e.now < moment.getTime()) return { du: false, raison: 'pas_encore' };
  if (e.now > moment.getTime() + e.toleranceMinutes * 60_000) return { du: false, raison: 'trop_tard' };
  return { du: true, moment };
}
