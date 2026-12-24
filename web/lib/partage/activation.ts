/**
 * L'ACTIVATION DES ESPACES (lot 0 du CSM virtuel, plan `docs/superpowers/plans/2026-12-04-csm-lot0-activation.md`) : où
 * les espaces s'arrêtent dans la mise en service, et combien d'essais Pro passent au payant. Le serveur lit les lignes
 * (`src/ops/activation.pg.ts`), la console calcule l'entonnoir sur celles qu'elle affiche (onglet « Activation » de
 * `/ops`) : les deux parlent des mêmes étapes et du même état d'essai, écrits ici une fois.
 */

/**
 * Les étapes que la base sait dater, dans l'ordre du parcours. Le « premier modèle approuvé » ne se lit pas en base
 * (les modèles vivent chez Meta) : le premier modèle ENVOYÉ le remplace. Le chat ouvert, l'agent activé et l'automation
 * allumée n'ont pas de date propre : la création de l'objet en tient lieu, une borne basse (`borneBasse`).
 */
export const ETAPES_ACTIVATION = [
  { cle: 'numero', fr: 'Numéro relié', en: 'Number connected', borneBasse: false },
  { cle: 'chat', fr: 'Chat du site ouvert', en: 'Site chat open', borneBasse: true },
  { cle: 'agent', fr: 'Agent IA actif', en: 'AI agent active', borneBasse: true },
  { cle: 'scenario', fr: 'Scénario publié', en: 'Scenario published', borneBasse: false },
  { cle: 'automation', fr: 'Automation allumée', en: 'Automation on', borneBasse: true },
  { cle: 'bulle', fr: 'Bulle posée', en: 'Chat bubble placed', borneBasse: false },
  { cle: 'modele', fr: 'Modèle envoyé', en: 'Template sent', borneBasse: false },
  { cle: 'conversation', fr: 'Conversation entrante', en: 'Incoming conversation', borneBasse: false },
] as const;
export type EtapeActivation = (typeof ETAPES_ACTIVATION)[number]['cle'];

/** Les fenêtres de la cohorte, en jours depuis la création de l'espace, et celle de l'écran à son ouverture. */
export const COHORTES_JOURS = [30, 90, 365] as const;
export type CohorteJours = (typeof COHORTES_JOURS)[number];
export const COHORTE_PAR_DEFAUT: CohorteJours = 90;
export const estCohorteJours = (n: number): n is CohorteJours => (COHORTES_JOURS as readonly number[]).includes(n);

/** Au plus autant d'espaces par lecture ; au-delà, la vue le dit (`tronquee`), jamais en silence. */
export const LIMITE_ESPACES_ACTIVATION = 500;

export type OffreDeLEspace = 'base' | 'solo' | 'pro' | 'business' | 'entreprise';

/** Un abonnement Pro réel (`livemode`) de l'espace, tel que la base le garde (`abonnements_offre`), dates en ISO. */
export interface AbonnementLu {
  creeLe: string;
  essaiFinLe: string | null;
  /**
   * La fin de la période payée : la fin de l'essai tant que rien n'est payé, repoussée d'une période par chaque facture
   * payée (`majStatut`, `greatest`), jamais par un échec. C'est elle qui dit « a payé » (`aPaye`).
   */
  periodeFin: string | null;
  /** La résiliation programmée (à la fin de la période en cours) ; `null` sans résiliation. */
  finPrevueLe: string | null;
  finiLe: string | null;
  statut: 'actif' | 'en_retard' | 'resilie';
}

/**
 * L'état de l'essai Pro d'un espace :
 * - `en_cours` : la fin d'essai est à venir et l'abonnement vit ;
 * - `converti` : un abonnement de l'espace a payé (voir `aPaye`) ;
 * - `impaye` : l'essai est fini, l'abonnement vit sans avoir rien payé : sa première facture n'est pas encore tranchée ;
 * - `perdu` : l'essai est fini sans paiement ;
 * - `paye_sans_essai` : un Pro payé dès le départ ;
 * - `aucun` : jamais de Pro.
 */
export const ETATS_ESSAI = ['en_cours', 'converti', 'impaye', 'perdu', 'paye_sans_essai', 'aucun'] as const;
export type EtatEssai = (typeof ETATS_ESSAI)[number];

const UN_JOUR_MS = 86_400_000;

/**
 * A-t-il payé au moins une période ? Sa période payée dépasse de plus d'un jour la fin de son essai (ou sa création,
 * sans essai). 🔴 Jamais sa date de FIN : un essai dont la première facture échoue vit encore des jours pendant que
 * Stripe réessaie, et finit bien après son essai sans avoir rien payé (relecture du lot 0). Un essai écourté pour payer
 * tout de suite (`trial_end=now`) a sa fin ramenée à ce moment, et sa première facture payée pousse la période d'un mois.
 */
export function aPaye(a: AbonnementLu): boolean {
  if (a.periodeFin === null) return false;
  return Date.parse(a.periodeFin) > Date.parse(a.essaiFinLe ?? a.creeLe) + UN_JOUR_MS;
}

/** L'état de l'essai, et sa fin (celle du premier abonnement qui en avait un, les abonnements triés par création). */
export function etatDeLEssai(abonnements: readonly AbonnementLu[], maintenant: Date): { etat: EtatEssai; finLe: string | null } {
  const ms = maintenant.getTime();
  const paye = abonnements.some(aPaye);
  const essai = abonnements.find((a) => a.essaiFinLe !== null);
  if (!essai || essai.essaiFinLe === null) return { etat: paye ? 'paye_sans_essai' : 'aucun', finLe: null };
  const finLe = essai.essaiFinLe;
  if (paye) return { etat: 'converti', finLe };
  if (essai.finiLe === null && Date.parse(finLe) > ms) return { etat: 'en_cours', finLe };
  // L'essai est passé sans rien payer. Vivant et sans résiliation échue, sa première facture se joue encore (en attente
  // ou en retard pendant que Stripe réessaie) ; fini, ou résilié à une date passée (le webhook de fin peut tarder), il
  // est perdu.
  const resilieEchu = essai.finPrevueLe !== null && Date.parse(essai.finPrevueLe) <= ms;
  if (essai.finiLe === null && !resilieEchu) return { etat: 'impaye', finLe };
  return { etat: 'perdu', finLe };
}

/** Un espace de la cohorte : chaque étape porte la date où elle a été atteinte la première fois, `null` sinon. */
export interface LigneActivation {
  id: string;
  code: string;
  nom: string;
  creeLe: string;
  offre: OffreDeLEspace;
  /**
   * L'un des nôtres : un membre actif a une adresse `DOMAINE_INTERNE`. Calculé en base : les adresses des membres ne
   * quittent pas le serveur (relecture du lot 0).
   */
  notre: boolean;
  /** Le statut du premier numéro chez Meta, tel que la base le garde ; `null` sans numéro. */
  numeroStatut: string | null;
  /** D'où vient l'inscription (« source | page d'entrée ») ; `null` ou absente (API d'avant) : inconnue. */
  provenance?: string | null;
  essai: { etat: EtatEssai; finLe: string | null };
  /** `chat` manque à une API d'avant le 2026-12-24 : lu comme pas atteint. */
  etapes: Record<Exclude<EtapeActivation, 'chat'>, string | null> & { chat?: string | null };
}

export interface VueActivation {
  jours: CohorteJours;
  genereLe: string;
  /** La limite d'espaces a été atteinte : la cohorte est plus grande que ce qui est montré. */
  tronquee: boolean;
  espaces: LigneActivation[];
}

/** Le domaine de nos adresses : un espace dont un membre actif l'a est l'un des nôtres (essais, démonstrations). */
export const DOMAINE_INTERNE = '@messagingme.fr';

/** L'entonnoir : combien d'espaces ont atteint chaque étape, l'inscription en tête (tous). */
export function entonnoir(lignes: readonly Pick<LigneActivation, 'etapes'>[]): { cle: 'inscription' | EtapeActivation; nombre: number }[] {
  return [
    { cle: 'inscription', nombre: lignes.length },
    ...ETAPES_ACTIVATION.map((e) => ({ cle: e.cle, nombre: lignes.filter((l) => (l.etapes[e.cle] ?? null) !== null).length })),
  ];
}

/**
 * Les essais par état, et le taux de passage au payant : convertis sur essais tranchés (convertis et perdus) ; `null`
 * tant qu'aucun essai n'est tranché. Les impayés attendent leur issue, ils ne comptent ni pour ni contre.
 */
export function bilanDesEssais(lignes: readonly Pick<LigneActivation, 'essai'>[]): { parEtat: Record<EtatEssai, number>; taux: number | null } {
  const parEtat = Object.fromEntries(ETATS_ESSAI.map((e) => [e, 0])) as Record<EtatEssai, number>;
  for (const l of lignes) parEtat[l.essai.etat] += 1;
  const tranches = parEtat.converti + parEtat.perdu;
  return { parEtat, taux: tranches === 0 ? null : parEtat.converti / tranches };
}

/** Jours entiers écoulés entre deux instants ISO (J+0 le jour même) ; sert à dire « numéro relié à J+3 ». */
export const joursEntre = (depuis: string, jusqua: string): number =>
  Math.max(0, Math.floor((Date.parse(jusqua) - Date.parse(depuis)) / UN_JOUR_MS));

/**
 * LE FIL D'UN ESPACE (plan `docs/superpowers/plans/2026-12-18-fil-d-un-espace-ops.md`) : dans l'ordre, ce que l'espace a
 * fait (`audit_log`) et les e-mails du produit qu'on lui a envoyés, avec leur état. Lu par `PgActivationStore.fil`,
 * montré dans l'onglet « Activation ». ⚠️ Une ouverture est un INDICE (Apple Mail la compte à la réception, d'autres
 * messageries bloquent l'image), un clic est la preuve ; et Resend ne compte l'une et l'autre que depuis que leur suivi
 * est allumé sur le domaine d'envoi.
 */
export const LIMITE_FIL_ACTIONS = 300;
export const LIMITE_FIL_EMAILS = 100;
/** Un code public (6 caractères) ou un identifiant d'espace : tout le reste est refusé avant la base. */
export const CODE_FIL_RE = /^[a-z0-9-]{4,64}$/i;

export type GenreEvenementFil =
  | 'espace' | 'action' | 'email' | 'email_ouvert' | 'email_clique' | 'email_rebond' | 'email_plainte';

export interface EtatEmailFil {
  statut: string;
  livreLe: string | null;
  ouvertLe: string | null;
  cliqueLe: string | null;
  rebondLe: string | null;
  plainteLe: string | null;
}

export interface EvenementFil {
  le: string;
  genre: GenreEvenementFil;
  /** L'action (`numero.contact_perdu`) ou le modèle de l'e-mail (`bienvenue`). */
  quoi: string;
  /** `genre:identifiant` de la cible d'une action ; `null` ailleurs. */
  cible: string | null;
  /** console, api, mcp ; `null` quand la ligne ne le dit pas. */
  canal: string | null;
  /** Le détail NON identifiant de l'action, ou l'occasion de l'e-mail. */
  detail: Record<string, unknown> | null;
  /** L'état de l'e-mail, sur sa ligne d'envoi seulement. */
  email: EtatEmailFil | null;
}

export interface VueFil {
  code: string;
  nom: string;
  creeLe: string;
  origine: string | null;
  genereLe: string;
  /** Une des deux limites a été atteinte : les plus anciennes lignes manquent. */
  tronque: boolean;
  /** Du plus récent au plus ancien. */
  evenements: EvenementFil[];
}
