/**
 * RANGER une conversation dans un dossier : les destinations proposées, et leurs libellés.
 *
 * Module PUR : aucune IO, aucune dépendance React/navigateur, aucun alias `@/` (types structuraux locaux,
 * comme `campaign-eligibility.ts`) -> testable depuis la suite racine (tests/web-inbox-rangement.test.ts).
 * Importer `./api` ici tirerait `session.ts` (et `window`) dans la compilation racine : à ne pas faire.
 *
 * 🔴 POURQUOI CE FICHIER EXISTE PLUTÔT QUE DEUX MENUS CÔTE À CÔTE. L'Inbox propose le même geste à DEUX
 * endroits : sur la conversation ouverte, et sur une sélection de lignes cochées. Les deux ne décident pas
 * des mêmes options (voir plus bas), mais ils partagent les LIBELLÉS et le vocabulaire des actions. Deux
 * tables de libellés dériveraient au premier renommage, et l'écran proposerait « Archivé » d'un côté,
 * « Archiver » de l'autre, pour la même chose.
 */

/**
 * Le geste de rangement, en valeurs FERMÉES.
 *
 * ⚠️ Une chaîne libre avait un défaut silencieux : le menu de la conversation ouverte terminait par
 * `archiverConversation(..., action === 'archiver')`, donc TOUTE valeur inattendue DÉSARCHIVAIT. Un jeu
 * fermé plus `estActionRangement` ferme ce chemin au lieu de compter sur le fait que le `<select>` ne
 * produit jamais autre chose.
 */
export type ActionRangement =
  | 'a-traiter' | 'attente' | 'ne-plus-attendre' | 'traiter' | 'ne-plus-traiter' | 'urgent' | 'ne-plus-urgent' | 'signaler' | 'ne-plus-signaler'
  | 'archiver' | 'desarchiver';

const ACTIONS: readonly ActionRangement[] = [
  'a-traiter', 'attente', 'ne-plus-attendre', 'traiter', 'ne-plus-traiter', 'urgent', 'ne-plus-urgent', 'signaler', 'ne-plus-signaler',
  'archiver', 'desarchiver',
];

/** La valeur lue sur un `<select>` est-elle un geste connu ? Le libellé-titre (chaîne vide) rend `false`. */
export function estActionRangement(v: string): v is ActionRangement {
  return (ACTIONS as readonly string[]).includes(v);
}

/**
 * Le dossier ouvert, en type STRUCTURAL local (`DossierInbox` vit dans un composant client, l'importer
 * tirerait React dans la compilation racine).
 *
 * 🔴 C'EST AUSSI LA GARDE : le site d'appel passe un `DossierInbox`, donc ajouter un dossier là-bas sans le
 * déclarer ici casse la COMPILATION. Sans ça, un dossier neuf hériterait en silence des destinations du cas
 * par défaut, qui n'ont aucune raison de lui convenir.
 */
export type DossierLike = 'toutes' | 'repondues' | 'aTraiter' | 'urgentes' | 'enAttente' | 'traitees' | 'signalees' | 'archivees' | 'nonAffectees' | { membre: string } | { groupe: string };

/** Le libellé d'un geste, écrit UNE fois pour les deux menus. */
export function libelleRangement(a: ActionRangement, t: (fr: string, en?: string) => string): string {
  switch (a) {
    case 'a-traiter': return t('À traiter', 'To handle');
    case 'attente': return t('En attente', 'Pending');
    // Un retrait, pas une destination : la conversation retourne au dossier que son dernier message désigne.
    case 'ne-plus-attendre': return t('Ne plus mettre en attente', 'No longer pending');
    case 'traiter': return t('Traité', 'Done');
    // « Ne plus marquer », et surtout pas « Remettre à traiter » : retirer le statut rend la conversation
    // au dossier que son DERNIER MESSAGE désigne, et si c'est nous qui avons écrit en dernier, elle ne
    // revient PAS dans « À traiter ». Le libellé promettrait un effet qui n'a pas lieu.
    case 'ne-plus-traiter': return t('Ne plus marquer traité', 'Unmark as done');
    // Les libellés du plan RC2 : un GESTE et non un dossier, parce que l'urgence ne range pas la conversation
    // ailleurs, elle la fait passer devant (« Urgent » et en tête de « À traiter »).
    case 'urgent': return t('Marquer urgent', 'Mark as urgent');
    case 'ne-plus-urgent': return t('Plus urgent', 'No longer urgent');
    case 'signaler': return t('Signalé', 'Flagged');
    case 'ne-plus-signaler': return t('Ne plus signaler', 'Unflag');
    case 'archiver': return t('Archivé', 'Archived');
    case 'desarchiver': return t('Désarchiver', 'Unarchive');
  }
}

/** Les statuts qu'une conversation affiche, en type STRUCTURAL local (même raison que `DossierLike`). */
export interface StatutsConversation {
  traitee?: boolean;
  /**
   * « En attente » : l'équipe attend une réponse du client (0398). 🔴 ABSENT = UNE API D'AVANT CE STATUT, et pas « non » :
   * elle n'a pas la route, donc le geste ne se propose que sur une valeur connue (`attenteDeLaSelection`).
   */
  enAttente?: boolean;
  urgente?: boolean;
  signaleeMain?: boolean;
  /** Absent d'un serveur antérieur au 2026-12-01 : le dossier « Archivé » le dit alors. L'écran le pose aussi après un geste. */
  archivee?: boolean;
  /** Dans « À traiter », par la règle du serveur. */
  aTraiter?: boolean;
  /** Dans « Signalé » : à la main OU par l'analyse. */
  signalee?: boolean;
}

/**
 * L'état d'une conversation JUSTE APRÈS un geste réussi, tel que le serveur l'a écrit.
 *
 * 🔴 Demandé par Julien le 2026-11-10 : « quand on met Traité, il faut qu'on voie un badge, sinon on a l'impression
 * qu'il ne s'est rien passé ». La conversation ouverte suivait la liste RECHARGÉE (`setSelected`, page Inbox) : depuis
 * « À traiter », un « Traité » la fait QUITTER la liste, et l'écran gardait sa copie d'avant, sans pastille et avec
 * « Traité » encore proposé. Le geste réussi pose donc lui-même le nouvel état.
 *
 * Les effets de bord du serveur sont repris : « Traité » et « Archivé » lèvent l'urgence et « En attente » ; « En
 * attente » retire « Traité » et garde l'urgence. « À traiter » ne change aucun statut (il prend le fil, ce que
 * l'écran suit à part).
 */
export function apresRangement<T extends StatutsConversation>(c: T, a: ActionRangement): T {
  // Levée seulement si le champ est connu : le poser à faux sur une API d'avant ferait proposer un geste qu'elle n'a pas.
  const attenteLevee = c.enAttente === undefined ? {} : { enAttente: false };
  switch (a) {
    case 'a-traiter': return c;
    case 'attente': return { ...c, enAttente: true, traitee: false, aTraiter: false };
    case 'ne-plus-attendre': return { ...c, enAttente: false };
    case 'traiter': return { ...c, ...attenteLevee, traitee: true, urgente: false, aTraiter: false };
    case 'ne-plus-traiter': return { ...c, traitee: false };
    case 'urgent': return { ...c, urgente: true };
    case 'ne-plus-urgent': return { ...c, urgente: false };
    case 'signaler': return { ...c, signaleeMain: true };
    // Le constat de l'analyse, lui, reste : `signalee` ne retombe que s'il ne venait que de la main.
    case 'ne-plus-signaler': return { ...c, signaleeMain: false, signalee: c.signaleeMain === true ? false : c.signalee };
    case 'archiver': return { ...c, ...attenteLevee, archivee: true, urgente: false, aTraiter: false };
    case 'desarchiver': return { ...c, archivee: false };
  }
}

/**
 * L'état de la conversation OUVERTE quand son fil reçoit ces messages, tel que le serveur l'a écrit avec eux : un message
 * du client lève « En attente » et « Traité ». La liste rechargée ne le dirait pas : la conversation vient de quitter le
 * dossier « En attente » d'où on la lit, et l'en-tête garderait sa pastille et son menu.
 *
 * Ni une réaction ni un message supprimé ne lèvent rien (`recordInbound`). « En attente » veut dire que l'équipe tient le
 * fil, donc la conversation revient dans « À traiter » ; « Traité » ne le dit pas, un robot peut le tenir. Rien à
 * lever : la même référence, et l'écran ne bouge pas.
 */
export function apresMessageDuClient<T extends StatutsConversation>(c: T, recus: readonly { direction: string; type: string | null }[]): T {
  const enAttente = c.enAttente === true;
  if (!enAttente && c.traitee !== true) return c;
  if (!recus.some((m) => m.direction === 'in' && m.type !== 'reaction' && m.type !== 'revoke')) return c;
  return { ...c, traitee: false, ...(enAttente ? { enAttente: false, aTraiter: true } : {}) };
}

/**
 * Les pastilles de statut, dans un ordre fixe : celles de l'EN-TÊTE de la conversation ouverte ET celles de chaque
 * ligne de la liste (demande de Julien, 2026-12-01 : chaque vignette dit dans quel dossier elle est, « Tout »
 * excepté, qui n'est pas un statut). Une seule règle pour les deux, sinon la ligne et l'en-tête se contrediraient.
 * `archivee` absent se lit sur le dossier. « Signalé » vaut pour le signalement à la main comme pour celui de
 * l'analyse (`signalee`, rendu par le serveur), comme le dossier.
 */
export type PastilleStatut = 'aTraiter' | 'enAttente' | 'traitee' | 'urgente' | 'signalee' | 'archivee';
export function pastillesStatut(c: StatutsConversation, dossier: DossierLike): PastilleStatut[] {
  const p: PastilleStatut[] = [];
  if (c.archivee ?? dossier === 'archivees') p.push('archivee');
  if (c.aTraiter === true) p.push('aTraiter');
  if (c.enAttente === true) p.push('enAttente');
  if (c.traitee === true) p.push('traitee');
  if (c.urgente === true) p.push('urgente');
  if (c.signaleeMain === true || c.signalee === true) p.push('signalee');
  return p;
}

/** Ce que « En attente » demande de savoir d'une sélection (`attenteDeLaSelection`). */
export interface AttenteSelection {
  /** Au moins une ligne EST en attente. */
  avec: boolean;
  /** Au moins une ligne ne l'est PAS, et on le sait. */
  sans: boolean;
  /** Au moins une ligne n'est ni traitée ni en attente : la seule que « À traiter » fait entrer dans son dossier. */
  aPrendre: boolean;
}

/** Sur une API d'avant ce statut, le champ manque partout : ni `avec` ni `sans`, donc aucun des deux gestes. */
export function attenteDeLaSelection(lignes: readonly StatutsConversation[]): AttenteSelection {
  return {
    avec: lignes.some((c) => c.enAttente === true),
    sans: lignes.some((c) => c.enAttente === false),
    aPrendre: lignes.some((c) => c.traitee !== true && c.enAttente !== true),
  };
}

/**
 * Les destinations proposées à une SÉLECTION de conversations.
 *
 * 🔴 ELLES SE DÉDUISENT DU DOSSIER, PAS DE L'ÉTAT DE CHAQUE LIGNE, et c'est la différence de fond avec le
 * menu de la conversation ouverte. Une sélection est HÉTÉROGÈNE : elle peut mêler un fil tenu par le
 * scénario et un fil déjà repris, une conversation signalée et une autre non. Un libellé qui bascule
 * (« Signalé » / « Ne plus signaler ») n'a alors aucun sens : il faudrait qu'il soit vrai des dix lignes à
 * la fois. Le dossier, lui, est le même pour toute la sélection.
 *
 * 🔴 ON NE PROPOSE QUE CE QUI SE VOIT. Chaque destination écartée ci-dessous l'est parce que le geste
 * réussirait sans que RIEN ne change à l'écran, et l'opérateur conclurait que la console est cassée :
 *   - depuis « Archivé », seul « Désarchiver » a un effet visible. Marquer « Signalé » ou « À traiter » une
 *     conversation archivée écrit bien en base, mais les deux dossiers concernés EXCLUENT les archivées :
 *     la conversation ne réapparaît nulle part ;
 *   - depuis « À traiter », « À traiter » est un aller vers l'endroit où l'on est déjà ;
 *   - depuis « Signalé », « Signalé » de même ;
 *   - depuis « Traité », « Traité » de même, et « À traiter » aussi : prendre le fil d'une conversation
 *     traitée ne la fait pas entrer dans « À traiter », que le statut exclut. C'est « Ne plus marquer
 *     traité » qui l'y rend, et seulement si le contact a écrit en dernier.
 * C'est la même règle que sur la conversation ouverte, où « À traiter » n'apparaît jamais en même temps que
 * le bouton « Rendre la main » : un menu ne propose pas deux fois le même choix, ni un choix sans effet.
 *
 * ⚠️ `avecSignalementManuel` dit si AU MOINS UNE ligne cochée porte un signalement HUMAIN. Sans lui,
 * « Ne plus signaler » apparaîtrait sur une sélection entièrement signalée par le MODÈLE, où il ne peut rien
 * faire : le constat de l'analyse n'est pas effaçable à la main, et les lignes resteraient dans le dossier.
 *
 * ⚠️ `avecTraitee` suit la même logique pour « Traité » (migration 0160) : hors du dossier « Traité »,
 * « Ne plus marquer traité » n'est proposé que si AU MOINS UNE ligne cochée l'est. « Traité », lui, est
 * proposé partout ailleurs : sur une ligne déjà traitée il ne change rien, mais il reste vrai de la
 * sélection entière, ce qui est la règle d'un menu de lot.
 *
 * ⚠️ `avecNonTraitee` dit si AU MOINS UNE ligne cochée N'EST PAS traitée. « À traiter » ne s'applique qu'à
 * celles-là (prendre le fil d'une conversation traitée ne la ferait pas entrer dans un dossier qui l'exclut),
 * et « Traité » n'a d'effet que sur elles : sur une sélection entièrement traitée, proposer l'un ou l'autre
 * serait offrir un geste inerte (revue du 2026-09-19).
 *
 * ⚠️ `attente` suit la même logique pour « En attente » (0398), que « À traiter » exclut comme il exclut « Traité » :
 * depuis « En attente », ni lui ni « À traiter », mais son contraire ; ailleurs, chacun seulement si une ligne peut en
 * changer. Une ligne traitée et une ligne en attente cochées ensemble : « À traiter » ne pourrait rien sur aucune des
 * deux, ce que `avecNonTraitee` ne dit pas, d'où `aPrendre`. Absent, le menu est celui d'avant ce statut.
 *
 * ⚠️ L'URGENCE N'EST PAS PROPOSÉE EN LOT, délibérément (RC2) : c'est un jugement porté sur UNE conversation, posé
 * depuis celle qu'on lit (menu de la conversation ouverte). Depuis le dossier « Urgent », la sélection se range comme
 * depuis un dossier ordinaire ; « Traité » et « Archivé » y lèvent l'urgence, côté serveur.
 */
export function destinationsEnLot(
  dossier: DossierLike, avecSignalementManuel: boolean, avecTraitee: boolean, avecNonTraitee: boolean,
  attente: AttenteSelection = { avec: false, sans: false, aPrendre: avecNonTraitee },
): ActionRangement[] {
  if (dossier === 'archivees') return ['desarchiver'];
  const dest: ActionRangement[] = [];
  if (dossier !== 'aTraiter' && dossier !== 'traitees' && dossier !== 'enAttente' && attente.aPrendre) dest.push('a-traiter');
  if (dossier === 'enAttente') {
    dest.push('ne-plus-attendre');
  } else {
    if (attente.sans) dest.push('attente');
    if (attente.avec) dest.push('ne-plus-attendre');
  }
  if (dossier === 'traitees') {
    dest.push('ne-plus-traiter');
  } else {
    if (avecNonTraitee) dest.push('traiter');
    if (avecTraitee) dest.push('ne-plus-traiter');
  }
  if (dossier === 'signalees') {
    if (avecSignalementManuel) dest.push('ne-plus-signaler');
  } else {
    dest.push('signaler');
  }
  dest.push('archiver');
  return dest;
}
