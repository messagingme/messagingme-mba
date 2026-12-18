import type { ActionGardee } from '../../mise-en-ligne/mise-en-ligne';
import { CODES_META_NORMAUX, estUnRefusNormal, estUnRefusNormalDuJournal } from './motifs-echec';
import { texteDe } from '../../lib/erreur';
export {
  CODES_META_NORMAUX, DEBUT_LIMITE_OFFRE, DEBUT_MBA_NON_CONFIE, REFUS_SANS_NUMERO,
  REFUS_NORMAUX, PANNES_PASSAGERES, estUnRefusNormal,
} from './motifs-echec';

/**
 * LE CONTRÔLE DU SUIVI APRÈS SÉANCE (CSM virtuel, lot 6, livraison 6.1 ; plan
 * `docs/superpowers/plans/2026-12-16-csm-lot6-suivi-apres-seance.md`, décisions de Julien des 15 et 16 décembre 2026). À J+1
 * puis à J+7 d'une mise en ligne faite par la page du oui, ce qu'elle a mis en ligne a-t-il un défaut ? Sans IA : des faits
 * consignés depuis la mise en ligne, sur ses objets. Les lectures sont injectées : la décision se teste sans base.
 *
 * 🔴 Un défaut est ce que la personne ou le CSM peut corriger dans ce qui a été mis en ligne. N'en sont PAS : un réglage de
 * l'espace ou de son offre (ligne de crédit, budget, numéro délié, limite d'offre), la vie normale d'un envoi ou du compte
 * chez Meta, nos pannes passagères et celles de Meta, un scénario sans passage (décision 6 de Julien), et un échec qui ne
 * revient pas (`estUnDefaut`) : la correction coûte une séance au client (décision 4). Le STOP et l'accord marketing absent
 * ne sont consignés comme échecs que dans le texte commun du bloc « Envoyer au MBA », écarté pour cela (`REFUS_NORMAUX`).
 *
 * 🔴 Aucune donnée de contact dans un défaut. Les journaux lus nomment des blocs, des modèles et des appels ; leur texte est
 * quand même passé par `sansDonneeDeContact`, et le texte d'erreur d'un appel de connecteur (une réponse de tiers) n'est
 * jamais repris.
 */

export type Jalon = 'j1' | 'j7';

const JOUR_MS = 24 * 3600_000;

/** Quand chaque jalon tombe après la fin de la mise en ligne. */
export const DELAI_DU_JALON_MS: Readonly<Record<Jalon, number>> = { j1: JOUR_MS, j7: 7 * JOUR_MS };

/**
 * Un jalon se contrôle au plus deux jours après sa date : un worker arrêté plus longtemps, ou le premier déploiement sur
 * des mises en ligne anciennes, ne fait pas partir un « J+1 » une semaine après.
 */
export const RATTRAPAGE_MS = 2 * JOUR_MS;

/** Le pas du balayage : un jalon tombe au plus une fois par jour, un quart d'heure de retard ne change rien. */
export const SUIVI_INTERVALLE_MS = 15 * 60_000;

/** Les mises en ligne contrôlées au plus par passe : la passe reste courte, la suite attend la suivante. */
export const SUIVIS_PAR_PASSE = 100;

/** Les défauts gardés au plus par suivi : de quoi corriger, pas un journal. */
export const DEFAUTS_MAX = 20;

/** La longueur gardée du texte d'un défaut. */
export const QUOI_MAX = 300;

/** Un groupe d'échecs devient un défaut à partir de ce nombre, s'il pèse au moins `PART_MIN` du total (`estUnDefaut`). */
export const SEUIL_ECHECS = 2;
export const PART_MIN = 0.1;

/** Ce qu'une mise en ligne a mis en ligne et qui peut faillir. */
export type ObjetSuivi =
  | { type: 'scenario'; id: string; nom: string }
  | { type: 'campagne'; id: string; nom: string }
  | { type: 'agent'; id: string; nom: string }
  | { type: 'relance_calendly'; id: string; nom: string };

/** Un défaut constaté, tel que le suivi le garde (sans donnée de contact). */
export interface Defaut {
  source: 'envoi' | 'campagne' | 'connecteur' | 'agent' | 'relance_calendly';
  objet: ObjetSuivi;
  /** Ce qui s'est passé, en clair. */
  quoi: string;
  /** Les échecs de ce groupe, et les réussites de la même source sur la même période. */
  nombre: number;
  reussites: number;
  /** ISO 8601. */
  dernierLe: string;
}

/**
 * Le constat d'un jalon : `non_controle` quand le contrôle a échoué. Il est terminal comme les deux autres : un contrôle
 * qui échoue n'est pas rejoué à chaque passe pendant tout le rattrapage (une alerte par passe), il est dit une fois.
 */
export type EtatDuConstat = 'sans_defaut' | 'a_corriger' | 'non_controle';
export interface Constat { etat: EtatDuConstat; defauts: readonly Defaut[] }

/**
 * Les objets à surveiller d'une mise en ligne, sans doublon : les gestes qui mettent quelque chose en ligne. Les autres
 * n'ont rien à surveiller ici, ou rien de consigné à lire (le plan en tient la liste).
 */
export function objetsDeLaMiseEnLigne(actions: readonly ActionGardee[]): ObjetSuivi[] {
  const vus = new Map<string, ObjetSuivi>();
  const ajouter = (o: ObjetSuivi): void => {
    const cle = `${o.type}:${o.id.toLowerCase()}`;
    if (!vus.has(cle)) vus.set(cle, o);
  };
  for (const a of actions) {
    if (a.type === 'publier' || a.type === 'restaurer' || a.type === 'repondeur') {
      ajouter({ type: 'scenario', id: a.scenario, nom: a.nom });
    } else if (a.type === 'configuration_automation') {
      ajouter({ type: 'scenario', id: a.reglage.workflowId, nom: a.scenarioNom });
      if (a.reglage.triggerKind === 'calendly_sans_rdv') ajouter({ type: 'relance_calendly', id: a.automation, nom: a.automationNom });
    } else if (a.type === 'configuration_repondeur') {
      if (a.choix.mode === 'scenario') ajouter({ type: 'scenario', id: a.choix.workflowId, nom: a.nom });
      else if (a.choix.mode === 'agent') ajouter({ type: 'agent', id: a.choix.agentId, nom: a.nom });
    } else if (a.type === 'campagne') {
      ajouter({ type: 'campagne', id: a.campagne, nom: a.nom });
    }
  }
  return [...vus.values()];
}

/**
 * Un texte de journal sans adresse e-mail ni numéro de téléphone : neuf chiffres et plus, séparés au plus par une espace,
 * un point ou un tiret (un code de Meta en a six, une date huit).
 */
export function sansDonneeDeContact(t: string): string {
  return t
    .replace(/[^\s@<>()«»"',;:]+@[^\s@<>()«»"',;:]+\.[a-z]{2,}/giu, '[adresse]')
    .replace(/\+?\d(?:[ .-]?\d){8,}/gu, '[numéro]');
}

/**
 * La règle unique : un groupe d'échecs est un défaut quand il revient (au moins `SEUIL_ECHECS`) et pèse au moins
 * `PART_MIN` de ce qui a été tenté. Un échec seul, même sans aucune réussite à côté (un scénario peu fréquenté le jour
 * d'une panne), n'en est pas un.
 */
export function estUnDefaut(echecs: number, reussites: number): boolean {
  return echecs >= SEUIL_ECHECS && echecs / (echecs + Math.max(0, reussites)) >= PART_MIN;
}

const borne = (t: string): string => (t.length > QUOI_MAX ? `${t.slice(0, QUOI_MAX - 1)}…` : t);

/** Des échecs regroupés par ce qui s'est passé, puis jugés par `estUnDefaut` contre les réussites de la même source. */
function defautsDuGroupe(
  source: Defaut['source'], objet: ObjetSuivi, reussites: number,
  echecs: ReadonlyArray<{ quoi: string; nombre: number; le: Date }>,
): Defaut[] {
  const parQuoi = new Map<string, Defaut>();
  for (const e of echecs) {
    const quoi = borne(sansDonneeDeContact(e.quoi));
    const le = e.le.toISOString();
    const deja = parQuoi.get(quoi);
    if (deja) {
      deja.nombre += e.nombre;
      if (le > deja.dernierLe) deja.dernierLe = le;
    } else {
      parQuoi.set(quoi, { source, objet, quoi, nombre: e.nombre, reussites, dernierLe: le });
    }
  }
  return [...parQuoi.values()]
    .filter((d) => estUnDefaut(d.nombre, reussites))
    .sort((a, b) => b.nombre - a.nombre || (a.dernierLe < b.dernierLe ? 1 : -1));
}

/** Les appels (d'un bloc « Appel API » ou d'un outil d'agent) qui ont échoué, par appel. */
export interface AppelsEnEchec { appel: string; statuts: string[]; echecs: number; reussites: number; le: Date }

/** Ce que le contrôle lit, depuis une date, sur un objet d'un espace. Chaque lecture filtre l'espace. */
export interface LecturesDuControle {
  /**
   * Les échecs consignés du scénario (`workflow_advance_failures`) par texte, comptés, et les contacts à qui il a envoyé
   * au moins un message : un bloc qui échoue à chaque passage pèse ainsi la moitié, quel que soit le nombre de messages
   * du scénario.
   */
  echecsDuScenario(tenantId: string, workflowId: string, depuis: Date): Promise<{
    echecs: Array<{ erreur: string; motif?: string | null; nombre: number; le: Date }>; contactsServis: number;
  }>;
  /** Les blocs « Appel API » du scénario publié : leurs appels, par libellé (jamais le texte de la réponse). */
  appelsDuScenario(tenantId: string, workflowId: string, depuis: Date): Promise<AppelsEnEchec[]>;
  echecsDeCampagne(tenantId: string, campagneId: string, depuis: Date): Promise<{
    echecs: Array<{ code: number | null; erreur: string | null; nombre: number; le: Date }>; envois: number;
  }>;
  appelsDeLAgent(tenantId: string, agentId: string, depuis: Date): Promise<AppelsEnEchec[]>;
  relancesCalendly(tenantId: string, automationId: string, depuis: Date): Promise<{
    echecs: Array<{ etat: string; motif: string | null; nombre: number; le: Date }>; relancees: number;
  }>;
}

/**
 * Les statuts d'un appel qui comptent comme un échec. Pas `refuse` : le journal l'écrit à l'OUVERTURE de chaque appel
 * (`PgJournalAppels.ouvrir`), donc un appel en cours ou jamais clos le porte, et les gardes de l'agent (un contact inconnu,
 * un geste irréversible en autonomie) refusent à dessein. Pas `budget` : la ligne de crédit.
 */
export const STATUTS_EN_ECHEC = ['erreur_outil', 'timeout', 'erreur_protocole'] as const;

const STATUT_DIT: Readonly<Record<(typeof STATUTS_EN_ECHEC)[number], string>> = {
  erreur_outil: 'en erreur',
  timeout: 'sans réponse à temps',
  erreur_protocole: 'en erreur de protocole',
};
const statutsDits = (s: readonly string[]): string =>
  s.map((x) => STATUT_DIT[x as keyof typeof STATUT_DIT] ?? x).join(', ');

/**
 * Les causes d'une relance Calendly suspendue ou abandonnée que le client corrige (reconnecter Calendly). Les autres sont
 * passagères (Calendly injoignable, livraisons en retard, rattrapage en cours) ou de l'offre ; une relance `non_partie`
 * est le filtrage normal du lanceur (anti-rebond, condition, plafond, conversation tenue, migration 0350).
 */
export const MOTIFS_DE_RELANCE_A_CORRIGER: ReadonlySet<string> = new Set(['jeton_refuse', 'abonnement_inactif', 'aucun_compte']);

const ETAT_DE_RELANCE: Readonly<Record<string, string>> = { suspendue: 'suspendue', abandonnee: 'abandonnée' };

const unAppel = (a: AppelsEnEchec, qui: string): { quoi: string; nombre: number; le: Date } => ({
  quoi: `${qui} « ${a.appel} » a échoué (${statutsDits(a.statuts)})`, nombre: a.echecs, le: a.le,
});

/** Les défauts d'un objet depuis une date. */
export async function defautsDeLObjet(lectures: LecturesDuControle, tenantId: string, o: ObjetSuivi, depuis: Date): Promise<Defaut[]> {
  if (o.type === 'scenario') {
    const s = await lectures.echecsDuScenario(tenantId, o.id, depuis);
    const envois = defautsDuGroupe('envoi', o, s.contactsServis, s.echecs
      .filter((e) => !estUnRefusNormalDuJournal(e.motif ?? null, e.erreur))
      .map((e) => ({ quoi: e.erreur, nombre: e.nombre, le: e.le })));
    // Chaque appel se juge contre ses propres réussites.
    const appels = (await lectures.appelsDuScenario(tenantId, o.id, depuis))
      .flatMap((a) => defautsDuGroupe('connecteur', o, a.reussites, [unAppel(a, 'l’appel')]));
    return [...envois, ...appels];
  }
  if (o.type === 'campagne') {
    const c = await lectures.echecsDeCampagne(tenantId, o.id, depuis);
    return defautsDuGroupe('campagne', o, c.envois, c.echecs
      .filter((e) => !(e.code !== null && CODES_META_NORMAUX.has(e.code)) && !(e.erreur !== null && estUnRefusNormal(e.erreur)))
      .map((e) => ({
        quoi: e.code !== null ? `envoi refusé par Meta (code ${e.code})${e.erreur ? ` : ${e.erreur}` : ''}` : (e.erreur ?? 'envoi en échec'),
        nombre: e.nombre,
        le: e.le,
      })));
  }
  if (o.type === 'agent') {
    return (await lectures.appelsDeLAgent(tenantId, o.id, depuis))
      .flatMap((a) => defautsDuGroupe('agent', o, a.reussites, [unAppel(a, 'l’outil')]));
  }
  const r = await lectures.relancesCalendly(tenantId, o.id, depuis);
  return defautsDuGroupe('relance_calendly', o, r.relancees, r.echecs
    .filter((e) => (e.etat === 'suspendue' || e.etat === 'abandonnee') && e.motif !== null && MOTIFS_DE_RELANCE_A_CORRIGER.has(e.motif))
    .map((e) => ({ quoi: `relance ${ETAT_DE_RELANCE[e.etat] ?? e.etat} (${e.motif ?? ''})`, nombre: e.nombre, le: e.le })));
}

/**
 * Depuis quand un jalon regarde : J+1 depuis la fin de la mise en ligne, J+7 depuis le J+1 (ce que le J+1 a déjà vu ne
 * se recompte pas ; un défaut qui dure se redit).
 */
export function depuisDuJalon(termineeLe: Date, jalon: Jalon): Date {
  return jalon === 'j1' ? termineeLe : new Date(termineeLe.getTime() + DELAI_DU_JALON_MS.j1);
}

/** Les défauts de toute une mise en ligne, pour un jalon, au plus `DEFAUTS_MAX`. Une lecture après l'autre. */
export async function defautsDeLaMiseEnLigne(
  lectures: LecturesDuControle, tenantId: string, actions: readonly ActionGardee[], termineeLe: Date, jalon: Jalon,
): Promise<Defaut[]> {
  const depuis = depuisDuJalon(termineeLe, jalon);
  const defauts: Defaut[] = [];
  for (const o of objetsDeLaMiseEnLigne(actions)) defauts.push(...await defautsDeLObjet(lectures, tenantId, o, depuis));
  return defauts.slice(0, DEFAUTS_MAX);
}

/** Le magasin des suivis (`PgSuivisCsm`, passé entier : ses méthodes lisent `this`). */
export interface MagasinDesSuivis extends LecturesDuControle {
  /** Les jalons dus, tous espaces confondus : des identifiants seulement, les plus anciennes mises en ligne d'abord. */
  aControler(maintenant: Date, limite: number): Promise<Array<{ tenantId: string; miseEnLigneId: string; jalon: Jalon }>>;
  /** Écrit le constat ; `false` si une autre passe l'a déjà écrit (la clé unique est la réclamation). */
  ecrire(tenantId: string, miseEnLigneId: string, jalon: Jalon, constat: Constat): Promise<boolean>;
}

export interface DepsSuivi {
  magasin: MagasinDesSuivis;
  /** La mise en ligne, dans son espace : ses gestes et sa fin. `null` si elle n'y est plus. */
  miseEnLigne(tenantId: string, id: string): Promise<{ actions: ActionGardee[]; termineeLe: string | null } | null>;
  now?: () => number;
  log?: (m: string) => void;
}

export interface BilanSuivi { controles: number; aCorriger: number }

/**
 * Une passe. Isolation par mise en ligne : un contrôle qui échoue est écrit `non_controle` (dit une fois, jamais rejoué),
 * les autres continuent, puis la passe LÈVE (le worker alerte). Rien n'est envoyé ni proposé ici : la correction (6.2) et
 * l'e-mail (6.3) liront ce qui est écrit.
 */
export async function runSuiviSweep(deps: DepsSuivi): Promise<BilanSuivi> {
  const maintenant = new Date((deps.now ?? Date.now)());
  const journal = deps.log ?? (() => {});
  const bilan: BilanSuivi = { controles: 0, aCorriger: 0 };
  const echecs: string[] = [];
  for (const d of await deps.magasin.aControler(maintenant, SUIVIS_PAR_PASSE)) {
    try {
      const m = await deps.miseEnLigne(d.tenantId, d.miseEnLigneId);
      if (!m || m.termineeLe === null) continue;
      const defauts = await defautsDeLaMiseEnLigne(deps.magasin, d.tenantId, m.actions, new Date(m.termineeLe), d.jalon);
      const constat: Constat = { etat: defauts.length > 0 ? 'a_corriger' : 'sans_defaut', defauts };
      if (!(await deps.magasin.ecrire(d.tenantId, d.miseEnLigneId, d.jalon, constat))) continue;
      bilan.controles += 1;
      if (defauts.length > 0) bilan.aCorriger += 1;
    } catch (err) {
      echecs.push(d.miseEnLigneId);
      journal(`csm-suivis : mise en ligne ${d.miseEnLigneId} (${d.jalon}) non contrôlée : ${texteDe(err)}`);
      // Terminal : sans lui, la même mise en ligne échouerait à chaque passe jusqu'à la fin du rattrapage.
      await deps.magasin.ecrire(d.tenantId, d.miseEnLigneId, d.jalon, { etat: 'non_controle', defauts: [] }).catch((e: unknown) => {
        journal(`csm-suivis : constat « non contrôlé » non écrit pour ${d.miseEnLigneId} (${d.jalon}) : ${texteDe(e)}`);
      });
    }
  }
  if (echecs.length > 0) throw new Error(`${echecs.length} suivi(s) en échec (${echecs.join(', ')})`);
  return bilan;
}
