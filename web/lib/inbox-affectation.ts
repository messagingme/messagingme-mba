import type { Conversation } from './api/inbox';

/**
 * À QUI EST LA CONVERSATION OUVERTE : ce que dit son badge, et l'état qu'elle prend juste après une affectation (lot 1
 * du plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`). Pur, testé par `inbox-affectation.test.ts`.
 */
type Traduire = (fr: string, en?: string) => string;

/**
 * Le texte du badge d'affectation, à côté de celui du statut : le nom de la personne, ou « Non affectée ».
 *
 * Le nom vient du serveur (`name` du membre, sinon son adresse) : une adresse est ramenée à sa partie locale, la
 * convention des messages envoyés (`senderName`). Un identifiant sans nom est un membre retiré de l'espace depuis :
 * la conversation lui reste confiée, et dire « Non affectée » laisserait croire qu'on peut y répondre.
 */
export function libelleAffectation(c: Pick<Conversation, 'assignedTo' | 'assignedToName'>, t: Traduire): string {
  if ((c.assignedTo ?? null) === null) return t('Non affectée', 'Unassigned');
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
export function apresAffectation(c: Conversation, r: { assignee: string | null; nom: string | null }): Conversation {
  return { ...c, assignedTo: r.assignee, assignedToName: r.assignee === null ? null : r.nom, assignedToMe: false };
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
