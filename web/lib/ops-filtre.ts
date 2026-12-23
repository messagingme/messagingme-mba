/**
 * Le filtre de la liste des espaces de `/ops` (2026-11-19) : sur le nom ou le code d'espace, sans casse, côté client
 * sur la liste déjà chargée. 🔴 Le code reste un repère : aucune route ne le reçoit en paramètre.
 */
export function filtrerEspaces<T extends { name: string; code?: string }>(lignes: T[], q: string): T[] {
  const cherche = q.trim().toLowerCase();
  if (cherche === '') return lignes;
  return lignes.filter((l) => l.name.toLowerCase().includes(cherche) || (l.code ?? '').toLowerCase().includes(cherche));
}

/** Les espaces de la boîte mail de l'exploitant connecté (`GET /ops/mes-espaces`) ; `null` tant qu'ils ne sont pas lus. */
export type MesEspaces = { adresse: string; ids: ReadonlySet<string> } | null;

export const CHOIX_ESPACES = ['tous', 'miens', 'autres'] as const;
export type ChoixEspaces = (typeof CHOIX_ESPACES)[number];

export const estAMoi = (miens: MesEspaces, id: string): boolean => miens?.ids.has(id) ?? false;

/** Sans la liste des miens, « les miens » ne se juge pas : tout reste affiché. */
export function garderEspace(choix: ChoixEspaces, miens: MesEspaces, id: string): boolean {
  return choix === 'tous' || miens === null || (choix === 'miens') === estAMoi(miens, id);
}
