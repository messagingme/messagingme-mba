import { minutesDuDelai, cleDeLaConfig, dejaRappele, rappelePourLaDate, type ConfigAvantDate } from './avant-date';
import { parseInstant } from '../workflow/conditions';
import { normaliserDate } from '../crm/date-iso';

/**
 * LES ÉCHÉANCES QU'UN OUI DÉPLACE (pilote Calendly du CSM, lot B ; brief, étape 3 : « après activation, montre quelles
 * échéances seront déplacées »). Une automation « avant ou après une date » touchée par le clic : ce que sa nouvelle règle
 * fait des rappels, au moment de la préparation. Pur : les dates du champ et ce qui a déjà tiré sont lus ailleurs.
 *
 * Rien n'est « préparé » : le balayage recalcule chaque minute depuis le réglage, et le marqueur d'occurrence porte la DATE
 * et le DERNIER RÉGLAGE (`automation_fires.fired_for`, lot D, `avant-date.ts`). Un contact déjà rappelé pour sa date sous
 * un autre réglage l'est donc de nouveau, à la nouvelle heure ; sous le même réglage (ou avant le lot D), non : la page dit
 * les deux. Ce compte bouge avec l'heure : il n'entre JAMAIS dans l'empreinte du oui (sinon le clic serait toujours
 * « modifié »).
 */

export interface DateDuChamp {
  /** La valeur du champ, telle qu'elle est stockée. */
  valeur: string;
  /** Le marqueur déjà posé pour ce contact par cette automation (sa date et son réglage, ou la date seule avant le lot D). */
  dejaTirePour: string | null;
}

/**
 * Les dates lues au plus pour une page : au-delà, les nombres sont des minimums (« au moins ») et la lecture, qui n'est pas
 * triée, ne nomme plus « le prochain ». Borné aussi pour la boucle de l'API : une date sans fuseau coûte deux formats.
 */
export const ECHEANCES_MAX = 2000;
/**
 * La lecture du magasin écarte, après sa limite SQL, les fiches sans numéro ni identifiant WhatsApp : une lecture tronquée
 * peut rendre un peu moins que la limite. On la tient pour plafonnée dès cette marge, ce qui ne dit jamais « exactement »
 * à tort (au pire un « au moins » prudent).
 */
const MARGE_DU_PLAFOND = 50;
export const estPlafonnee = (lues: number): boolean => lues >= ECHEANCES_MAX - MARGE_DU_PLAFOND;

/**
 * La plus petite date du champ qui compte encore : celle dont le rappel, sous l'une ou l'autre règle, tombe dans la
 * tolérance ou plus tard, élargie d'un jour (le tri du magasin se fait sur du texte, chronologique à fuseau égal
 * seulement). Aucune borne haute : un rendez-vous dans six mois a son rappel à venir.
 */
export function borneBasseDesDates(now: number, regles: ReadonlyArray<ConfigAvantDate>, toleranceMinutes: number): string {
  const decalage = (c: ConfigAvantDate): number => minutesDuDelai(c.delai, c.unite) * 60_000 * (c.sens === 'apres' ? 1 : -1);
  // La date dont le rappel tombe à `now - tolérance` : instant = rappel - décalage signé ; la plus petite des règles.
  const plusTot = Math.min(...regles.map((c) => now - toleranceMinutes * 60_000 - decalage(c)));
  return new Date(plusTot - 24 * 3600_000).toISOString();
}

/** La borne haute de la lecture : toute date à venir (le texte ISO d'une date tient sous elle). */
export const BORNE_HAUTE_DES_DATES = '9999-12-31T23:59:59';

/** L'heure du rappel d'une date pour une règle : `avant` recule, `apres` avance. */
function heureDuRappel(instant: number, cfg: ConfigAvantDate): number {
  const decalage = minutesDuDelai(cfg.delai, cfg.unite) * 60_000;
  return cfg.sens === 'apres' ? instant + decalage : instant - decalage;
}

/** L'instant d'une date du champ, comme le balayage le lit (`estDu`), ou null si elle ne se lit pas. */
function instantDe(d: DateDuChamp, timeZone: string): number | null {
  if (!normaliserDate(d.valeur, 'datetime').ok) return null;
  const instant = parseInstant(d.valeur, timeZone).getTime();
  return Number.isNaN(instant) ? null : instant;
}

/** Déjà rappelé pour sa date SOUS CETTE RÈGLE (ou avant le lot D, ce qui vaut pour toute règle) : elle ne le rappelle pas. */
const dejaTireSous = (d: DateDuChamp, regle: ConfigAvantDate): boolean =>
  dejaRappele(d.dejaTirePour, d.valeur, cleDeLaConfig(regle));

export interface EntreeEcheances {
  dates: readonly DateDuChamp[];
  /** La règle d'avant le clic, si l'automation est allumée sur le MÊME champ ; sinon null (un allumage, un autre champ). */
  avant: ConfigAvantDate | null;
  apres: ConfigAvantDate;
  now: number;
  toleranceMinutes: number;
  timeZone: string;
}

export interface Echeances {
  /** Les rappels qui partiront plus tard (nouvelle heure à venir), pas encore donnés pour cette date. */
  aVenir: number;
  /** Parmi eux, ceux dont l'heure change ALORS QUE l'ancien rappel était encore dû (sinon c'est un rappel nouveau). */
  deplaces: number;
  /** Le plus proche des rappels à venir : son heure, et celle d'avant si c'est un rappel déplacé. */
  prochain: { apres: Date; avant: Date | null } | null;
  /** Ceux qui partiraient aussitôt le clic : leur nouvelle heure est passée depuis moins que la tolérance. */
  aussitot: number;
  /** Ceux qui ne partiront plus : leur nouvelle heure est passée au-delà de la tolérance, alors que l'ancienne était à venir. */
  perdus: number;
  /**
   * Les contacts déjà rappelés pour leur date SOUS LA NOUVELLE RÈGLE (ou avant le lot D), qu'elle aurait rappelés : ils ne
   * le seront pas de nouveau.
   */
  dejaRappeles: number;
  /**
   * Parmi les rappels à venir et ceux qui partiraient aussitôt le clic : ceux qui vont à des contacts déjà rappelés pour leur
   * date sous un AUTRE réglage, qui le seront donc de nouveau (lot D, décision de Julien du 2026-12-07).
   */
  secondsRappels: number;
}

export function echeancesDuOui(e: EntreeEcheances): Echeances {
  const tol = e.toleranceMinutes * 60_000;
  const out: Echeances = { aVenir: 0, deplaces: 0, prochain: null, aussitot: 0, perdus: 0, dejaRappeles: 0, secondsRappels: 0 };
  for (const d of e.dates) {
    const instant = instantDe(d, e.timeZone);
    if (instant === null) continue;
    const apres = heureDuRappel(instant, e.apres);
    if (dejaTireSous(d, e.apres)) {
      // Déjà rappelé pour cette date sous cette règle : compté seulement si elle l'aurait rappelé (son heure n'est pas passée).
      if (apres >= e.now - tol) out.dejaRappeles += 1;
      continue;
    }
    // Déjà rappelé pour cette date sous un autre réglage : la nouvelle règle le rappelle de nouveau (lot D).
    const second = rappelePourLaDate(d.dejaTirePour, d.valeur);
    // L'heure de l'ancienne règle, si elle devait encore rappeler ce contact (pas déjà rappelé sous elle).
    const avant = e.avant !== null && !dejaTireSous(d, e.avant) ? heureDuRappel(instant, e.avant) : null;
    // L'ancien rappel était-il encore dû (à venir, ou dans la tolérance) ? Passé sans partir (un rendez-vous pris moins
    // longtemps avant que le délai), il n'est pas « déplacé » : la nouvelle règle donne un rappel neuf.
    const ancienDu = avant !== null && avant >= e.now - tol;
    if (apres > e.now) {
      out.aVenir += 1;
      if (second) out.secondsRappels += 1;
      const deplace = ancienDu && avant !== apres;
      if (deplace) out.deplaces += 1;
      if (out.prochain === null || apres < out.prochain.apres.getTime()) {
        out.prochain = { apres: new Date(apres), avant: deplace ? new Date(avant!) : null };
      }
    } else if (apres >= e.now - tol) {
      out.aussitot += 1;
      if (second) out.secondsRappels += 1;
    } else if (avant !== null && avant > e.now) {
      out.perdus += 1;
    }
  }
  return out;
}

/**
 * Les rappels encore à venir d'une règle (pas encore donnés, heure future) : ce qu'une automation perd quand le clic la
 * fait quitter « avant ou après une date », ou changer de champ.
 */
export function rappelsAVenir(dates: readonly DateDuChamp[], regle: ConfigAvantDate, now: number, timeZone: string): number {
  let n = 0;
  for (const d of dates) {
    const instant = instantDe(d, timeZone);
    if (instant !== null && !dejaTireSous(d, regle) && heureDuRappel(instant, regle) > now) n += 1;
  }
  return n;
}

/** Une heure de rappel en mots, dans le fuseau de l'espace (« lundi 7 décembre à 14:00 »). */
export function heureEnMots(d: Date, timeZone: string): string {
  const jour = new Intl.DateTimeFormat('fr-FR', { timeZone, weekday: 'long', day: 'numeric', month: 'long' }).format(d);
  const heure = new Intl.DateTimeFormat('fr-FR', { timeZone, hour: '2-digit', minute: '2-digit' }).format(d);
  return `${jour} à ${heure}`;
}

const nombre = (n: number, un: string, plusieurs: string): string => (n === 1 ? `1 ${un}` : `${n} ${plusieurs}`);
const majuscule = (l: string): string => l.charAt(0).toUpperCase() + l.slice(1);

/** L'en-tête des lignes d'échéances : elles valent pour l'heure de la préparation, pas pour celle du clic. */
export const enteteEcheances = (now: number, timeZone: string): string =>
  `Les rappels de cette automation, comptés à la préparation (${heureEnMots(new Date(now), timeZone)}) :`;

/**
 * Les lignes de la page du oui, sous leur en-tête. `plafonne` : la lecture des dates s'est arrêtée à sa limite, les
 * nombres sont des minimums et « le prochain » ne se nomme pas (la lecture n'est pas triée).
 */
export function lignesEcheances(
  ech: Echeances, timeZone: string, changement: boolean, plafonne: boolean, now: number,
): string[] {
  const au = plafonne ? 'au moins ' : '';
  if (ech.aVenir + ech.aussitot + ech.perdus + ech.dejaRappeles === 0) {
    return [enteteEcheances(now, timeZone), 'aucun rappel n’est prévu sur ce champ.'].map(majuscule);
  }
  const lignes: string[] = [enteteEcheances(now, timeZone)];
  if (ech.aVenir > 0) {
    const prochain = ech.prochain !== null && !plafonne
      ? ` : le prochain partira le ${heureEnMots(ech.prochain.apres, timeZone)}`
        + (ech.prochain.avant !== null ? ` au lieu du ${heureEnMots(ech.prochain.avant, timeZone)}` : '')
      : '';
    lignes.push(changement && ech.deplaces > 0
      ? `${au}${nombre(ech.aVenir, 'rappel est à venir', 'rappels sont à venir')}, dont ${nombre(ech.deplaces, 'qui change', 'qui changent')} d’heure${prochain}.`
      : `${au}${nombre(ech.aVenir, 'rappel est à venir', 'rappels sont à venir')}${prochain}.`);
  }
  if (ech.aussitot > 0) {
    lignes.push(`${au}${nombre(ech.aussitot, 'rappel partirait', 'rappels partiraient')} aussitôt le clic : ${ech.aussitot === 1 ? 'sa' : 'leur'} nouvelle heure est déjà passée, depuis peu.`);
  }
  if (ech.secondsRappels > 0) {
    // Un rappel par date ET par réglage (lot D, décision de Julien du 2026-12-07) : un message de plus pour chacun d'eux.
    const un = ech.secondsRappels === 1;
    lignes.push(`parmi ces rappels, ${au}${nombre(ech.secondsRappels, 'va à un contact déjà rappelé', 'vont à des contacts déjà rappelés')} pour ${un ? 'sa' : 'leur'} date sous un autre réglage : ${un ? 'il le sera' : 'ils le seront'} de nouveau.`);
  }
  if (ech.perdus > 0) {
    lignes.push(`${au}${nombre(ech.perdus, 'rappel ne partira', 'rappels ne partiront')} pas : ${ech.perdus === 1 ? 'sa' : 'leur'} nouvelle heure est déjà passée, alors que l’ancienne était à venir.`);
  }
  if (ech.dejaRappeles > 0) {
    // Sous ce même réglage, ou avant le lot D (un marqueur sans réglage vaut pour tous) : la ligne le dit, sans quoi elle
    // contredirait celle des contacts rappelés de nouveau.
    const un = ech.dejaRappeles === 1;
    lignes.push(`${au}${nombre(ech.dejaRappeles, 'contact déjà rappelé', 'contacts déjà rappelés')} pour ${un ? 'sa' : 'leur'} date sous ce même réglage (ou avant que les rappels ne suivent leur réglage) ne le ${un ? 'sera' : 'seront'} pas de nouveau.`);
  }
  return lignes.map(majuscule);
}

/** La ligne d'une règle quittée (autre déclencheur, autre champ) : ses rappels à venir ne partiront plus. */
export function ligneRegleQuittee(perdus: number, plafonne: boolean): string {
  const au = plafonne ? 'au moins ' : '';
  return majuscule(`${au}${nombre(perdus, 'rappel à venir de l’ancienne règle ne partira', 'rappels à venir de l’ancienne règle ne partiront')} plus.`);
}
