/**
 * « LE PLUS ANCIEN LAISSE SA PLACE » (lot 2 du 2026-11-24) : combien des plus anciens contacts un import effacerait. UN SEUL
 * calcul pour l'import d'un CSV (son aperçu dans la console, l'outil `import_contacts`) et pour celui d'une liste HubSpot
 * (l'outil `import_hubspot_list`, livraison 7.10 du CSM) : les numéros neufs (aucune fiche active ne les porte) au-delà des
 * places libres. Rien sans l'option, ni sans limite : l'import refuse alors, ou n'a rien à effacer.
 */
export interface PlacesContactsDep {
  /** `PgContactStore.placesContacts` : la limite de l'offre, les fiches qu'elle compte, les numéros déjà portés, l'option. */
  placesContacts(tenantId: string, numeros: readonly string[]): Promise<{
    limite: number | null; comptees: number; presents: ReadonlySet<string>; remplacer: boolean;
  }>;
}

/**
 * Les numéros neufs et les places libres d'un import, quand l'espace fait de la place ; `undefined` sinon. Les numéros ne
 * sont lus (un CSV analysé, par exemple) qu'une fois l'option constatée.
 */
export async function remplacementPour(
  contacts: PlacesContactsDep, tenantId: string, numeros: () => Promise<readonly string[]>,
): Promise<{ nouveaux: number; placesLibres: number } | undefined> {
  const vide = await contacts.placesContacts(tenantId, []);
  if (!vide.remplacer || vide.limite === null) return undefined;
  const uniques = [...new Set(await numeros())];
  const p = await contacts.placesContacts(tenantId, uniques);
  if (p.limite === null) return undefined;
  return { nouveaux: uniques.filter((n) => !p.presents.has(n)).length, placesLibres: p.limite - p.comptees };
}

/** Les effacements d'un remplacement : les numéros neufs au-delà des places libres, 0 sans remplacement. */
export const effacementsDu = (r: { nouveaux: number; placesLibres: number } | undefined): number =>
  (r ? Math.max(0, r.nouveaux - r.placesLibres) : 0);
