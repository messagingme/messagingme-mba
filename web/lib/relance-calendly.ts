import { dire, type Locale } from './locale';
import type { WorkflowGraph } from './api';
import { blocsDuScenario } from './mesures-scenario';
import { RELANCE_DELAI_MAX_MINUTES, RELANCE_DELAI_MIN_MINUTES } from './partage/relance-calendly';
import { estLienCalendly } from './partage/lien-calendly';

/**
 * LA RELANCE DES INVITÉS QUI N'ONT PAS RÉSERVÉ, DANS LA CONSOLE (pilote Calendly du CSM, lot E ; le moteur :
 * `src/calendly/relance.ts`). La partie pure du formulaire de l'écran Automation et de la carte Calendly : les blocs qu'on
 * peut désigner comme invitation, le délai et ses bornes, le réglage envoyé et relu, les décisions dites en clair. La
 * route juge le même réglage (`validateTriggerConfig`) : l'écran ne fait que l'annoncer plus tôt.
 */

export type UniteRelance = 'minutes' | 'heures' | 'jours';
const MINUTES_PAR_UNITE: Readonly<Record<UniteRelance, number>> = { minutes: 1, heures: 60, jours: 24 * 60 };

/**
 * Les blocs qui peuvent inviter : un modèle (son bouton de lien suivi) et un message rapide (son bouton de lien). Ce sont
 * les deux seuls dont le lien Calendly reçoit la marque du contact (`src/calendly/marque.ts`) : une réservation faite
 * depuis un autre bloc ne se rattacherait à aucune fiche, et la relance partirait quand même.
 */
export const TYPES_BLOC_INVITATION: ReadonlySet<string> = new Set(['template', 'quick_message']);

export interface BlocDInvitation {
  id: string;
  /** Le nom donné au bloc (« Nom du bloc »), sinon son contenu ; deux blocs au même titre se distinguent par leur code. */
  titre: string;
  /** Présent dans le seul brouillon : l'invitation ne part qu'une fois le scénario publié. */
  brouillon: boolean;
  /**
   * Un message rapide dont le bouton de lien ouvre une page Calendly. `null` pour un modèle : son bouton vit chez Meta,
   * l'écran ne le lit pas.
   */
  calendly: boolean | null;
}

type BlocLu = Omit<BlocDInvitation, 'brouillon'> & { code: string };

/** Les blocs d'invitation d'un graphe, dans l'ordre du parcours ; rien pour un graphe absent ou illisible. */
function blocsDuGraphe(g: WorkflowGraph | null | undefined, locale: Locale): BlocLu[] {
  if (!g || !Array.isArray(g.nodes)) return [];
  const nodes = g.nodes.map((n) => ({ id: n.id, type: n.type, data: n.data as Record<string, unknown> | undefined }));
  const donnees = new Map(nodes.map((n) => [n.id, n.data ?? {}]));
  const texte = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
  return blocsDuScenario({ nodes, edges: Array.isArray(g.edges) ? g.edges : [] }, locale)
    .filter((b) => TYPES_BLOC_INVITATION.has(b.type))
    .map((b) => {
      const d = donnees.get(b.id) ?? {};
      return {
        id: b.id,
        titre: texte(d.name) || b.titre,
        code: texte(d.code),
        calendly: b.type === 'quick_message' ? estLienCalendly(texte(d.lienUrl)) : null,
      };
    });
}

/** Les identifiants de tous les blocs du scénario, publiés ou du brouillon, de tout type. */
export function idsDuScenario(publie: WorkflowGraph | null | undefined, brouillon: WorkflowGraph | null | undefined): string[] {
  const ids = (g: WorkflowGraph | null | undefined): string[] => (g && Array.isArray(g.nodes) ? g.nodes.map((n) => n.id) : []);
  return [...new Set([...ids(publie), ...ids(brouillon)])];
}

/**
 * Les blocs d'invitation d'un scénario : ceux de sa version publiée, puis ceux du seul brouillon. Le CSM prépare
 * l'invitation en brouillon avant de la mettre en ligne, et la route accepte un bloc de l'une ou de l'autre. Un titre
 * porté par plusieurs blocs (le même modèle envoyé deux fois) prend le code du bloc, ou son rang, pour qu'on ne choisisse
 * pas l'un pour l'autre.
 */
export function blocsDInvitation(
  publie: WorkflowGraph | null | undefined, brouillon: WorkflowGraph | null | undefined, locale: Locale,
): BlocDInvitation[] {
  const enLigne = blocsDuGraphe(publie, locale);
  const ids = new Set(enLigne.map((b) => b.id));
  const tous = [
    ...enLigne.map((b) => ({ ...b, brouillon: false })),
    ...blocsDuGraphe(brouillon, locale).filter((b) => !ids.has(b.id)).map((b) => ({ ...b, brouillon: true })),
  ];
  const parTitre = new Map<string, number>();
  for (const b of tous) parTitre.set(b.titre, (parTitre.get(b.titre) ?? 0) + 1);
  const rangs = new Map<string, number>();
  return tous.map(({ code, ...b }) => {
    if ((parTitre.get(b.titre) ?? 0) < 2) return b;
    const rang = (rangs.get(b.titre) ?? 0) + 1;
    rangs.set(b.titre, rang);
    return { ...b, titre: `${b.titre} · ${code !== '' ? code : rang}` };
  });
}

/** Le délai en minutes. */
export const minutesDeRelance = (delai: number, unite: UniteRelance): number => delai * MINUTES_PAR_UNITE[unite];

/** Le délai tel que le serveur l'accepte : un entier positif, de 5 minutes à 30 jours. */
export function delaiDeRelanceValide(delai: number, unite: UniteRelance): boolean {
  if (!Number.isInteger(delai) || delai <= 0) return false;
  const minutes = minutesDeRelance(delai, unite);
  return minutes >= RELANCE_DELAI_MIN_MINUTES && minutes <= RELANCE_DELAI_MAX_MINUTES;
}

export interface ReglageRelance {
  invitationWorkflowId: string;
  invitationNodeId: string;
  delai: number;
  unite: UniteRelance;
}

/** Le réglage d'une relance neuve : 24 heures, le délai de la demande type du pilote. */
export const RELANCE_PAR_DEFAUT: ReglageRelance = { invitationWorkflowId: '', invitationNodeId: '', delai: 24, unite: 'heures' };

/** Le réglage relu d'une automation existante ; ce qui manque ou ne convient pas prend sa valeur par défaut. */
export function reglageDeRelance(c: Record<string, unknown>): ReglageRelance {
  const texte = (v: unknown): string => (typeof v === 'string' ? v : '');
  return {
    invitationWorkflowId: texte(c.invitationWorkflowId),
    invitationNodeId: texte(c.invitationNodeId),
    delai: typeof c.delai === 'number' && Number.isInteger(c.delai) && c.delai > 0 ? c.delai : RELANCE_PAR_DEFAUT.delai,
    unite: c.unite === 'minutes' || c.unite === 'heures' || c.unite === 'jours' ? c.unite : RELANCE_PAR_DEFAUT.unite,
  };
}

/** La configuration envoyée à la route : les quatre clés que `raisonConfigRelance` lit, rien d'autre. */
export const configDeRelance = (r: ReglageRelance): Record<string, unknown> => ({
  invitationWorkflowId: r.invitationWorkflowId, invitationNodeId: r.invitationNodeId, delai: r.delai, unite: r.unite,
});

/**
 * Deux réglages qui relancent les mêmes invitations au même moment (« 24 heures » vaut « 1 jour ») : sinon, sur une
 * relance allumée, les invitations en attente prennent une autre échéance, et l'écran le dit.
 */
export const memeRelance = (a: ReglageRelance, b: ReglageRelance): boolean =>
  a.invitationWorkflowId.toLowerCase() === b.invitationWorkflowId.toLowerCase()
  && a.invitationNodeId.trim() === b.invitationNodeId.trim()
  && minutesDeRelance(a.delai, a.unite) === minutesDeRelance(b.delai, b.unite);

/* ------------------------------------------------------------------------------------------------------------------ */
/* Les décisions, dites en clair sur la carte Calendly (les états et les causes de `src/calendly/relance.ts`).          */
/* ------------------------------------------------------------------------------------------------------------------ */

const ETATS: Readonly<Record<string, { fr: readonly [string, string]; en: readonly [string, string] }>> = {
  publiee: { fr: ['en cours d’envoi', 'en cours d’envoi'], en: ['being sent', 'being sent'] },
  relancee: { fr: ['relancée', 'relancées'], en: ['followed up', 'followed up'] },
  non_partie: { fr: ['non partie', 'non parties'], en: ['not started', 'not started'] },
  ignoree: { fr: ['écartée', 'écartées'], en: ['skipped', 'skipped'] },
  suspendue: { fr: ['suspendue', 'suspendues'], en: ['suspended', 'suspended'] },
  abandonnee: { fr: ['abandonnée', 'abandonnées'], en: ['abandoned', 'abandoned'] },
};

const CAUSES: Readonly<Record<string, readonly [string, string]>> = {
  // Écartée : ce que la fiche dit du contact.
  fiche_inconnue: ['aucune fiche pour ce numéro', 'no contact for this number'],
  contact_bloque: ['contact bloqué', 'blocked contact'],
  desabonne: ['a répondu STOP', 'replied STOP'],
  a_reserve: ['a réservé depuis l’invitation', 'booked since the invitation'],
  rdv_en_cours: ['a un rendez-vous à venir', 'has an upcoming meeting'],
  deja_relance: ['déjà relancé', 'already followed up'],
  // Suspendue, puis abandonnée : ce qui rendait l'agenda douteux.
  hors_offre: ['l’offre de l’espace n’inclut plus Calendly', 'the workspace plan no longer includes Calendly'],
  aucun_compte: ['aucun compte Calendly branché', 'no Calendly account connected'],
  jeton_refuse: ['Calendly refuse le jeton', 'Calendly rejects the token'],
  abonnement_inactif: ['l’abonnement aux réservations est coupé', 'the booking subscription is off'],
  rattrapage_en_cours: ['l’historique se relit', 'the history is being read again'],
  livraisons_en_retard: ['des livraisons de Calendly attendent un nouvel essai', 'Calendly is retrying deliveries'],
  calendly_injoignable: ['Calendly ne répond pas', 'Calendly is not responding'],
};

/** La cause en clair ; une cause inconnue (une API plus récente que l'écran) se dit telle quelle. */
export function causeDeRelance(motif: string | null, locale: Locale): string | null {
  if (motif === null || motif === '') return null;
  const c = CAUSES[motif];
  return c ? dire(locale, c[0], c[1]) : motif;
}

/** Une ligne du résumé : « 2 relancées », « 1 suspendue (Calendly refuse le jeton) » ; `null` pour un état inconnu. */
export function decisionLisible(l: { etat: string; motif: string | null; nombre: number }, locale: Locale): string | null {
  const e = ETATS[l.etat];
  if (!e) return null;
  const i = l.nombre > 1 ? 1 : 0;
  const cause = causeDeRelance(l.motif, locale);
  return `${l.nombre} ${dire(locale, e.fr[i], e.en[i])}${cause ? ` (${cause})` : ''}`;
}

/** Ce qui arrive à une relance à regarder, en clair : son état et sa cause, ou ce qui manque à une relance sans issue. */
export function etatARegarder(etat: string, motif: string | null, locale: Locale): string {
  const cause = causeDeRelance(motif, locale);
  if (etat === 'suspendue') return dire(locale, `suspendue : ${cause ?? 'cause inconnue'}`, `suspended: ${cause ?? dire(locale, 'cause inconnue', 'unknown cause')}`);
  if (etat === 'abandonnee') return dire(locale, `abandonnée : ${cause ?? 'cause inconnue'}`, `abandoned: ${cause ?? dire(locale, 'cause inconnue', 'unknown cause')}`);
  if (etat === 'non_partie') {
    return dire(locale, 'non partie : le scénario de relance n’a pas démarré (par exemple : automation éteinte ou en pause, condition non remplie, plafond par heure atteint, conversation tenue par l’équipe ou par l’agent de Meta, scénario de relance non publié)', 'not started: the follow-up scenario did not start (for example: automation off or paused, condition not met, hourly cap reached, conversation held by the team or by Meta’s agent, follow-up scenario not published)');
  }
  if (etat === 'publiee') return dire(locale, 'confiée à la file depuis plus d’un quart d’heure, toujours sans issue', 'sent to the queue over fifteen minutes ago, still without an outcome');
  return ETATS[etat] ? dire(locale, ETATS[etat]!.fr[0], ETATS[etat]!.en[0]) : etat;
}
