import type { BusinessHours } from '../workflow/conditions';
import type { DateRange } from './range';
import { centile, cleDe, comparerQui, type DepsPerformance, type Qui } from './performance';
import { horairesExploitables, mesureurDeTempsOuvre } from '../lib/heures-ouvrees';

/**
 * QUANTITATIF > TEAM PERFORMANCE : comment chaque personne traite les conversations qu'on lui affecte (cadrage du
 * 2026-12-31, `docs/superpowers/specs/2026-12-31-team-performance-en-attente-design.md`).
 *
 * UNE PRISE EN CHARGE est la part d'une DEMANDE (`src/stats/performance.ts`) pendant laquelle la conversation est
 * affectée à une personne. Elle s'ouvre quand une demande ouverte lui est affectée (`affectee`), ou quand une demande
 * s'ouvre sur une conversation déjà à elle (`revenue`). 🔴 Adossée aux demandes, et pas à toute affectation : le journal
 * ne dit pas qui tenait le fil, et chronométrer une affectation faite pendant qu'un agent IA répond mettrait le travail
 * du robot dans le temps de la personne.
 *
 * 🔴 SON CHRONO PART QUAND LE CLIENT L'ATTEND, ELLE. C'est la règle du début d'une demande, appliquée à l'instant où la
 * personne reçoit la conversation : cet instant si le client a la parole en dernier, sinon son prochain message.
 * Réaffectée après la réponse d'un collègue, la conversation ne fait donc rien courir tant que le client n'a pas
 * réécrit. La base rend ce début (`PgEquipeStore`) ; sans lui, il n'y a pas de prise en charge.
 *
 * SA RÉPONSE : le premier message de la personne ELLE-MÊME. Celle d'un collègue ne compte pas pour elle.
 * SA CLÔTURE : « Traité » ou l'archivage pendant qu'elle a la conversation, quel que soit l'auteur du clic.
 * ⚠️ Close SANS réponse de la personne : comptée à part, hors du temps de clôture, comme Performance ; elle n'y a pas
 * travaillé. FINIE SANS CLÔTURE (réaffectée, libérée, passée à un groupe, rendue à un robot) : comptée, jamais mesurée.
 *
 * 🔴 LE TEMPS DE CLÔTURE EST RENDU DEUX FOIS, attente comprise et attente déduite : l'écran choisit sans second appel.
 * L'attente se mesure comme le reste, en heures d'ouverture : retirer une nuit entière d'un temps ouvré le rendrait
 * négatif.
 *
 * ⚠️ « EN COURS » ET « EN ATTENTE » PORTENT SUR MAINTENANT, toutes dates ; le reste, sur la période. « AFFECTÉES » est un
 * compte à part (les affectations reçues, que le client attende ou non) : il ne se recoupe pas avec les prises en charge.
 */

/** Ce qui met fin à une prise en charge : la fin de la demande, ou la conversation qui change de mains. */
export type GenreDeFin = 'traitee' | 'archivee' | 'reaffectee' | 'liberee' | 'groupe' | 'rendue';

/** Une prise en charge telle que la base la rend : des instants, aucune durée. */
export interface PriseEnChargeBrute {
  conversationId: string;
  /** La personne affectée : un collaborateur, ou `ancien` s'il a été supprimé depuis. Jamais `automatique`. */
  personne: Qui;
  origine: 'affectee' | 'revenue';
  /** L'instant où le client s'est mis à attendre cette personne (en-tête de ce fichier). */
  debutLe: Date;
  /** Le début tombe-t-il dans la période ? La base rend aussi, hors période, les prises en charge encore ouvertes. */
  dansLaPeriode: boolean;
  /** La première réponse de la personne elle-même, `null` = aucune. */
  reponduLe: Date | null;
  /** `null` = encore ouverte. */
  fin: { le: Date; genre: GenreDeFin } | null;
  /** Les passages « En attente » qui la recoupent, dans l'ordre ; `au` nul = l'attente dure encore. */
  attentes: Array<{ du: Date; au: Date | null }>;
}

export interface LectureEquipe {
  /** Le « mesuré depuis » de Performance, `null` = inconnu. Rien d'antérieur n'est compté. */
  mesureDepuis: Date | null;
  prises: PriseEnChargeBrute[];
  /** Les affectations reçues dans la période, par personne. */
  affectations: Array<{ personne: Qui; n: number }>;
  /** Les conversations « En attente » en ce moment, par personne affectée. */
  enAttente: Array<{ personne: Qui; n: number }>;
}

/** En millisecondes ; `null` = aucune mesure, que l'écran dit « non disponible ». */
export interface Mesure {
  moyenne: number | null;
  mediane: number | null;
  /** Le nombre de mesures derrière ces deux chiffres. */
  n: number;
}

export interface ChiffresEquipe {
  /** Les affectations reçues dans la période. */
  affectees: number;
  /** Les prises en charge commencées dans la période : closes, closes sans réponse, sans clôture et encore en cours. */
  prises: number;
  /** Parmi elles, les demandes ouvertes sur une conversation déjà à la personne. */
  revenues: number;
  closes: number;
  closesSansReponse: number;
  sansCloture: number;
  enCoursDeLaPeriode: number;
  /** En ce moment, toutes dates : les prises en charge ouvertes, sauf celles qui sont « En attente ». */
  enCours: number;
  /** En ce moment, toutes dates : les conversations « En attente ». */
  enAttente: number;
  /** Du début à la réponse de la personne. */
  reponse: Mesure;
  /** Du début à la clôture, attente comprise. */
  clotureBrute: Mesure;
  /** Du début à la clôture, attente déduite. */
  clotureHorsAttente: Mesure;
}

export type LigneEquipe = ChiffresEquipe & { qui: Qui };

export interface PerformanceEquipe {
  mesureDepuis: string | null;
  /** `ouvre` : durées en heures d'ouverture de l'espace ; `brut` : il n'en a aucune d'exploitable, et l'écran le dit. */
  mode: 'ouvre' | 'brut';
  fuseau: string;
  total: ChiffresEquipe;
  parPersonne: LigneEquipe[];
}

function mesure(valeurs: readonly number[]): Mesure {
  const n = valeurs.length;
  return { moyenne: n === 0 ? null : Math.round(valeurs.reduce((s, v) => s + v, 0) / n), mediane: centile(valeurs, 0.5), n };
}

/** Ce qui s'accumule pour une personne, et pour l'équipe : les durées restent en liste, une médiane ne s'additionne pas. */
function compteur() {
  return {
    affectees: 0, prises: 0, revenues: 0, closes: 0, closesSansReponse: 0, sansCloture: 0, enCoursDeLaPeriode: 0,
    enCours: 0, enAttente: 0, reponses: [] as number[], brutes: [] as number[], horsAttente: [] as number[],
  };
}

function chiffres({ reponses, brutes, horsAttente, ...comptes }: ReturnType<typeof compteur>): ChiffresEquipe {
  return { ...comptes, reponse: mesure(reponses), clotureBrute: mesure(brutes), clotureHorsAttente: mesure(horsAttente) };
}

/** Les chiffres d'une période, pour l'équipe et par personne. Pure : le fuseau et les horaires sont ceux de l'espace. */
export function calculerEquipe(
  lecture: LectureEquipe,
  ctx: { fuseau: string; horaires: BusinessHours | null; maintenant: Date },
): PerformanceEquipe {
  const mesurer = mesureurDeTempsOuvre(ctx.fuseau, ctx.horaires);
  const total = compteur();
  const parQui = new Map<string, { qui: Qui; c: ReturnType<typeof compteur> }>();
  /** Le compteur de la personne et celui de l'équipe : tout ce qui se compte va aux deux. */
  const comptes = (qui: Qui) => {
    const cle = cleDe(qui);
    let l = parQui.get(cle);
    if (!l) { l = { qui, c: compteur() }; parQui.set(cle, l); }
    return [l.c, total];
  };

  for (const { personne, n } of lecture.affectations) for (const c of comptes(personne)) c.affectees += n;
  for (const { personne, n } of lecture.enAttente) for (const c of comptes(personne)) c.enAttente += n;

  for (const p of lecture.prises) {
    const { fin } = p;
    const attend = p.attentes.some((a) => a.au === null || a.au > ctx.maintenant);
    const reponse = p.reponduLe === null ? null : mesurer(p.debutLe, p.reponduLe);
    const close = fin !== null && (fin.genre === 'traitee' || fin.genre === 'archivee');
    const brute = fin !== null && close && p.reponduLe !== null ? mesurer(p.debutLe, fin.le) : null;
    // Seule la part de l'attente qui tombe DANS la prise en charge se déduit : une attente peut avoir commencé chez la
    // personne d'avant, et la clôture l'interrompt.
    const attente = fin === null ? 0 : p.attentes.reduce((somme, a) => somme + mesurer(
      a.du > p.debutLe ? a.du : p.debutLe,
      a.au !== null && a.au < fin.le ? a.au : fin.le,
    ), 0);

    for (const c of comptes(p.personne)) {
      if (fin === null && !attend) c.enCours += 1;
      if (!p.dansLaPeriode) continue;
      c.prises += 1;
      if (p.origine === 'revenue') c.revenues += 1;
      if (reponse !== null) c.reponses.push(reponse);
      if (fin === null) c.enCoursDeLaPeriode += 1;
      else if (!close) c.sansCloture += 1;
      else if (brute === null) c.closesSansReponse += 1;
      else {
        c.closes += 1;
        c.brutes.push(brute);
        c.horsAttente.push(brute - attente);
      }
    }
  }

  return {
    mesureDepuis: lecture.mesureDepuis?.toISOString() ?? null,
    mode: horairesExploitables(ctx.fuseau, ctx.horaires) ? 'ouvre' : 'brut',
    fuseau: ctx.fuseau,
    total: chiffres(total),
    parPersonne: [...parQui.values()].sort((a, b) => comparerQui(a.qui, b.qui)).map((l) => ({ qui: l.qui, ...chiffres(l.c) })),
  };
}

/** Les chiffres d'un espace sur une période : la lecture de la base, puis le calcul. Les horaires sont ceux de Performance. */
export async function lireEquipe(
  deps: { prises(tenantId: string, range: DateRange): Promise<LectureEquipe>; reglages: DepsPerformance['reglages'] },
  tenantId: string,
  range: DateRange,
): Promise<PerformanceEquipe> {
  const [lecture, reglages] = await Promise.all([deps.prises(tenantId, range), deps.reglages(tenantId)]);
  return calculerEquipe(lecture, { fuseau: reglages.timezone, horaires: reglages.businessHours, maintenant: new Date() });
}
