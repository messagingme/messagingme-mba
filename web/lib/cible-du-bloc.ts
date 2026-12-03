import type { NomOffre } from './offre';

/**
 * LA CIBLE DU BLOC « Assigner à un groupe/agent » (lot 3 des groupes, plan
 * `docs/superpowers/plans/2026-12-02-groupes-affectation.md`) : un membre (`assigneA`), un groupe (`groupeA`) ou personne
 * (le pot commun), exclusifs. Le moteur fait gagner le groupe si un graphe portait les deux (`walk`) ; l'éditeur ne les
 * pose jamais ensemble, parce que chaque choix réécrit les quatre clés.
 *
 * Le sélecteur mêle groupes et membres dans une seule liste : un groupe y porte le préfixe `groupe:`, un membre son
 * identifiant nu, comme avant les groupes.
 */
export const PREFIXE_GROUPE = 'groupe:';

export interface MembreDuBloc { id: string; name: string | null; email: string }
export interface GroupeDuBloc { id: string; nom: string }

/**
 * Les groupes que l'éditeur propose : leur liste (Business et Entreprise), ou l'offre qui les ouvre (fermés) ; `null` tant
 * qu'on ne sait pas (lecture en cours ou en échec, API qui ne les connaît pas encore) : rien n'est alors affirmé.
 */
export type GroupesDuBloc = { etat: 'ouverts'; liste: GroupeDuBloc[] } | { etat: 'fermes'; offre: NomOffre } | null;

const texte = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** La valeur que le sélecteur montre pour les données du bloc. */
export function valeurDuSelecteur(d: Record<string, unknown>): string {
  const g = texte(d.groupeA);
  return g !== '' ? `${PREFIXE_GROUPE}${g}` : texte(d.assigneA);
}

/**
 * Ce qu'un choix du sélecteur écrit dans le bloc : les quatre clés, toujours. Le NOM est copié à côté de l'identifiant
 * (comme le bloc agent copie ses sorties) : l'écran dit « Support » sans relire la liste, et un groupe supprimé ou un
 * membre parti ne laisse pas un identifiant nu. Un choix inconnu ramène au pot commun.
 */
export function patchDuChoix(valeur: string, membres: readonly MembreDuBloc[], groupes: readonly GroupeDuBloc[]): Record<string, string> {
  const vide = { assigneA: '', assigneNom: '', groupeA: '', groupeNom: '' };
  if (valeur.startsWith(PREFIXE_GROUPE)) {
    const g = groupes.find((x) => x.id === valeur.slice(PREFIXE_GROUPE.length));
    return g ? { ...vide, groupeA: g.id, groupeNom: g.nom } : vide;
  }
  const m = membres.find((x) => x.id === valeur);
  return m ? { ...vide, assigneA: m.id, assigneNom: m.name ?? m.email } : vide;
}

/**
 * Les groupes à proposer : la liste quand elle est connue ; sinon (fermés, ou pas encore lus) le seul groupe que le bloc
 * porte déjà, sous son nom copié, pour que le sélecteur montre ce que le moteur fera au lieu de retomber sur le pot
 * commun. Un groupe absent d'une liste CONNUE a été supprimé : il n'est pas proposé (`cibleDisparue` le dit).
 */
export function groupesProposes(d: Record<string, unknown>, groupes: GroupesDuBloc): GroupeDuBloc[] {
  if (groupes?.etat === 'ouverts') return groupes.liste;
  const g = texte(d.groupeA);
  return g !== '' ? [{ id: g, nom: texte(d.groupeNom) || g }] : [];
}

/**
 * La cible du bloc qui n'existe plus (un membre parti, un groupe supprimé) : la conversation ira au pot commun. `null`
 * quand rien ne manque, ou quand la liste n'est pas connue (l'affirmer serait un mensonge).
 */
export function cibleDisparue(
  d: Record<string, unknown>, membres: readonly MembreDuBloc[] | null | undefined, groupes: GroupesDuBloc,
): { genre: 'membre' | 'groupe'; nom: string } | null {
  const g = texte(d.groupeA);
  if (g !== '') {
    return groupes?.etat === 'ouverts' && !groupes.liste.some((x) => x.id === g) ? { genre: 'groupe', nom: texte(d.groupeNom) || g } : null;
  }
  const a = texte(d.assigneA);
  return a !== '' && membres != null && !membres.some((m) => m.id === a) ? { genre: 'membre', nom: texte(d.assigneNom) || a } : null;
}
