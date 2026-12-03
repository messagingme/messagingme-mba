import type { Conversation } from './api/inbox';

/**
 * À QUI EST LA CONVERSATION OUVERTE : ce que dit son badge, et l'état qu'elle prend juste après une affectation (lot 1
 * du plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`). Pur, testé par `inbox-affectation.test.ts`.
 */
type Traduire = (fr: string, en?: string) => string;

/**
 * Le texte du badge d'affectation, à côté de celui du statut : le nom de la personne, « Groupe <nom> » pour une
 * conversation qu'un groupe garde (lot 3 des groupes), ou « Non affectée ».
 *
 * Le nom vient du serveur (`name` du membre, sinon son adresse) : une adresse est ramenée à sa partie locale, la
 * convention des messages envoyés (`senderName`). Un identifiant sans nom est un membre retiré de l'espace depuis :
 * la conversation lui reste confiée, et dire « Non affectée » laisserait croire qu'on peut y répondre.
 */
export function libelleAffectation(c: Pick<Conversation, 'assignedTo' | 'assignedToName' | 'assignedGroup' | 'assignedGroupName'>, t: Traduire): string {
  if ((c.assignedTo ?? null) === null) {
    if ((c.assignedGroup ?? null) === null) return t('Non affectée', 'Unassigned');
    const groupe = (c.assignedGroupName ?? '').trim();
    return groupe === '' ? t('Groupe', 'Group') : t(`Groupe ${groupe}`, `Group ${groupe}`);
  }
  const nom = (c.assignedToName ?? '').trim();
  if (nom === '') return t('Membre retiré', 'Removed member');
  return nom.includes('@') ? (nom.split('@')[0] || nom) : nom;
}

/**
 * 🔴 L'ÉTAT DE LA CONVERSATION OUVERTE JUSTE APRÈS UNE AFFECTATION RÉUSSIE. Elle était resynchronisée depuis la liste
 * rechargée seulement : affectée depuis le dossier « Non affecté », elle en sortait, et l'écran gardait « Non
 * affectée ». « Pour moi » ne se devine pas ici (la session du navigateur ne porte pas d'identifiant) : il retombe à
 * faux, et la liste rechargée dit la vérité.
 */
export function apresAffectation(
  c: Conversation, r: { assignee: string | null; nom: string | null; groupe?: { id: string; nom: string } | null; moi?: boolean },
): Conversation {
  /**
   * Une personne OU un groupe, jamais les deux (0334). Les drapeaux calculés par le serveur pour l'ANCIEN état sont
   * retirés : l'écran retombe sur la règle par le rôle jusqu'à la liste rechargée, plutôt que d'offrir un geste qui
   * ne vaut plus (répondre à une conversation qu'on vient de confier à un autre).
   */
  const groupe = r.assignee === null ? (r.groupe ?? null) : null;
  return {
    ...c,
    assignedTo: r.assignee, assignedToName: r.assignee === null ? null : r.nom,
    assignedGroup: groupe?.id ?? null, assignedGroupName: groupe?.nom ?? null,
    // « À moi » seulement quand l'écran le SAIT (la prise) : la session ne porte pas l'identifiant du membre.
    assignedToMe: r.assignee !== null && r.moi === true, peutAffecter: undefined, peutPrendre: undefined, peutEcrire: undefined,
  };
}

/**
 * LA CONVERSATION OUVERTE APRÈS UN RECHARGEMENT DE LA LISTE : celle de la liste si elle y est, sinon elle-même (on ne
 * ferme pas ce qu'on lit).
 *
 * 🔴 SAUF SI UN GESTE A EU LIEU PENDANT LA DEMANDE (relecture du lot 1, 2026-12-02). Le sondage de la liste part toutes
 * les 15 s : une réponse demandée AVANT une affectation, et rendue après, porte l'ancien état, et l'écrasait. Si la
 * conversation quittait ensuite le dossier, plus aucun rechargement ne la rendait, et l'écran gardait « Non affectée » :
 * le bug d'origine, dans une fenêtre étroite. Le rechargement qui suit le geste, demandé après lui, fait foi.
 */
export function ouverteApresRechargement(
  prev: Conversation | null,
  liste: readonly Conversation[],
  gesteDepuisLaDemande: boolean,
): Conversation | null {
  if (prev === null || gesteDepuisLaDemande) return prev;
  return liste.find((c) => c.id === prev.id) ?? prev;
}
