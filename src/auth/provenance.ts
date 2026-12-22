/**
 * D'OÙ VIENT UNE INSCRIPTION (migration 0369) : « source | page d'entrée », que la vitrine compose et que la console passe
 * avec la création du compte. Texte non fiable, montré dans `/ops` et sur Telegram : lettres, chiffres et ponctuation
 * d'adresse seulement, 200 caractères. Toute autre valeur est ignorée, jamais refusée : elle ne bloque pas une inscription.
 */
const PROVENANCE = /^[\p{L}\p{N} .,_|/%+=~:()-]{1,200}$/u;

export function lireProvenance(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const propre = v.trim();
  return PROVENANCE.test(propre) ? propre : null;
}
