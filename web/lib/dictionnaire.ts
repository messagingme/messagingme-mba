/**
 * LA TRADUCTION D'UN TEXTE DE LA CONSOLE DANS UNE LANGUE NEUVE (plan 2026-12-22-console-six-langues), à partir de son
 * anglais. Logique pure ; les traductions vivent dans `lib/langues/<langue>.json`, relevées par `npm run console:langues`.
 *
 * 🔴 UN TEXTE SANS TRADUCTION REND L'ANGLAIS, jamais une clé ni un vide : un lot qui ajoute un texte n'attend personne.
 */
export type Dictionnaire = Readonly<Record<string, string>>;

/** Un même anglais pour deux français (« Open » : « Ouvrir » ou « Ouvert ») : le français départage. */
export const cleHomonyme = (en: string, fr: string): string => `${en} ¦ ${fr}`;

/** Au-delà, la mémoire des textes à trous repart de zéro : une session longue y verrait passer chaque nom de contact. */
const MEMOIRE_MAX = 2000;

const echapper = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * La fonction qui traduit. Un texte à trous arrive ici déjà rempli (« 2 of 5 steps ») : à défaut du texte exact, on cherche
 * le motif (« {0} of {1} steps ») qui le reconnaît, le plus précis d'abord, et on reporte ses valeurs dans la traduction.
 */
export function creerTraducteur(dico: Dictionnaire): (fr: string, en: string) => string {
  const motifs = Object.keys(dico).filter((k) => /\{\d+\}/.test(k))
    .map((cle) => {
      const morceaux = cle.split(/\{\d+\}/);
      return { re: new RegExp(`^${morceaux.map(echapper).join('([\\s\\S]*?)')}$`), traduction: dico[cle]!, poids: morceaux.join('').length };
    })
    .sort((a, b) => b.poids - a.poids);
  const memoire = new Map<string, string>();
  return (fr, en) => {
    // `hasOwn` : un texte nommé « constructor » rendrait sinon la fonction de l'objet.
    const exact = Object.hasOwn(dico, en) ? dico[en] : dico[cleHomonyme(en, fr)];
    if (exact !== undefined) return exact;
    const deja = memoire.get(en);
    if (deja !== undefined) return deja;
    let rendu = en;
    for (const m of motifs) {
      const valeurs = m.re.exec(en);
      if (valeurs) { rendu = m.traduction.replace(/\{(\d+)\}/g, (_, i: string) => valeurs[Number(i) + 1] ?? ''); break; }
    }
    if (memoire.size >= MEMOIRE_MAX) memoire.clear();
    memoire.set(en, rendu);
    return rendu;
  };
}
