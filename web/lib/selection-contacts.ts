import type { BulkTarget, ContactFilters } from './contact-filters';

/**
 * Une sélection explicite de lignes, ou tous les contacts correspondant aux filtres moins les exclusions.
 * `toutFiltre` exprime une intention serveur : la page affichée peut être plafonnée à 500 lignes. Dans ce
 * mode, seul `exclus` décide des cases décochées ; dans l'autre, seul `selected` décide des cases cochées.
 */
export interface SelectionContacts {
  toutFiltre: boolean;
  selected: Set<string>;
  exclus: Set<string>;
}

export function selectionTout(): SelectionContacts {
  return { toutFiltre: true, selected: new Set(), exclus: new Set() };
}

export function selectionVide(): SelectionContacts {
  return { toutFiltre: false, selected: new Set(), exclus: new Set() };
}

export function estRetenu(selection: SelectionContacts, id: string): boolean {
  return selection.toutFiltre ? !selection.exclus.has(id) : selection.selected.has(id);
}

export function nbRetenus(selection: SelectionContacts, total: number | null): number {
  return selection.toutFiltre ? Math.max(0, (total ?? 0) - selection.exclus.size) : selection.selected.size;
}

/** Bascule la seule case active dans le mode courant, sans muter l'état précédent. */
export function basculerContact(selection: SelectionContacts, id: string): SelectionContacts {
  const ids = new Set(selection.toutFiltre ? selection.exclus : selection.selected);
  if (ids.has(id)) ids.delete(id); else ids.add(id);
  return selection.toutFiltre ? { ...selection, exclus: ids } : { ...selection, selected: ids };
}

/**
 * L'en-tête coche les lignes affichées, ou les décoche si elles le sont déjà. 🔴 Les lignes cochées sur une AUTRE page du
 * mini-CRM restent cochées (2026-11-24, la liste passe par pages) : remplacer la sélection par la page courante faisait
 * exporter ou supprimer un autre jeu que celui que l'opérateur avait coché.
 *
 * 🔴 ET EN MODE « TOUT CE QUI CORRESPOND », ELLE N'EXCLUT QUE CETTE PAGE (2026-11-30, l'audience passe aux pages à son
 * tour). Elle vidait TOUTE la sélection, ce qui était sans conséquence tant que les lignes affichées étaient
 * l'ensemble entier ; avec des pages, c'est le défaut que la règle du dessus vient de fermer, vu de l'autre mode :
 * décocher la page 2 rendait les pages déjà réglées à la cible. Le mode, lui, RESTE : les autres pages sont
 * toujours visées, et c'est ce que dit le bandeau au-dessus de la liste.
 */
export function basculerLignesAffichees(selection: SelectionContacts, ids: string[]): SelectionContacts {
  const toutesCochees = ids.length > 0 && ids.every((id) => estRetenu(selection, id));
  // Le registre du mode : les EXCLUS quand tout est visé, les COCHÉS sinon. Décocher la page l'ajoute au premier
  // et la retire du second, cocher fait l'inverse : deux écritures opposées sur deux registres opposés.
  const registre = new Set(selection.toutFiltre ? selection.exclus : selection.selected);
  const ajouter = selection.toutFiltre ? toutesCochees : !toutesCochees;
  for (const id of ids) { if (ajouter) registre.add(id); else registre.delete(id); }
  return selection.toutFiltre ? { ...selection, exclus: registre } : { ...selection, selected: registre };
}

/** Contrat commun des actions CRM et de la création de campagne. */
export function cibleContacts(selection: SelectionContacts, filtres: ContactFilters): BulkTarget {
  return selection.toutFiltre
    ? { filters: filtres, excludeIds: [...selection.exclus] }
    : { ids: [...selection.selected] };
}
