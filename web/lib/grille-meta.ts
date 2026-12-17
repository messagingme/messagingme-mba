/**
 * LES PRIX DE META DITS PAR LA CONSOLE (lot 2 du tunnel du numéro, 2026-12-17) : « Pourquoi un moyen de paiement ? »
 * montre les prix de la France de la grille que la vitrine copie chaque trimestre (`grille-meta-france.ts`, écrit par
 * `npm run vitrine:grille`), avec sa date. Jamais un prix écrit à la main.
 */
export { GRILLE_META_FRANCE } from './partage/grille-meta-france';

type Langue = 'fr' | 'en';

/** Un prix en micro-euros, en euros à quatre décimales : « 0,0712 € » ou « €0.0712 ». */
export function prixEnEuros(microEur: number, langue: Langue): string {
  const n = (microEur / 1_000_000).toFixed(4);
  return langue === 'fr' ? `${n.replace('.', ',')}\u00a0€` : `€${n}`;
}

const MOIS: Record<Langue, readonly string[]> = {
  fr: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};

/** La date d'entrée en vigueur d'une grille (`AAAA-MM-JJ`), en clair. */
export function dateDeLaGrille(iso: string, langue: Langue): string {
  const [a, m, j] = iso.split('-').map(Number) as [number, number, number];
  const mois = MOIS[langue][m - 1] ?? '';
  return langue === 'fr' ? `${j === 1 ? '1er' : j} ${mois} ${a}` : `${mois} ${j}, ${a}`;
}
