import type { ComponentPropsWithRef } from 'react';

/**
 * LE BOUTON DE LA CONSOLE. Le bouton principal existait en 66 variantes (fond 500 ou 600, quatre graisses,
 * des hauteurs de `py-0.5` à `py-2.5`, un « désactivé » à 30, 40, 50 ou 60 %) : deux pages voisines ne
 * montraient pas le même bouton pour le même geste.
 *
 * - `principal` : LE geste de l'écran (enregistrer, créer, lancer). Fond `brand-600` et non 500 : le texte
 *   blanc n'atteint 4,5:1 que sur la 600.
 * - `secondaire` : un geste possible à côté du principal (annuler, importer, filtrer).
 * - `discret` : une action de ligne ou d'appoint, sans cadre.
 * - `choix` : une réponse d'un parcours de questions pas encore choisie (Julien, 2026-12-17 : « on voit pas bien les
 *   boutons, on a l'impression qu'on peut pas cliquer dessus ») : un bord de la couleur de la marque, le texte en gras ;
 *   la réponse choisie passe en `principal`.
 * - `teinte` : le geste d'une carte qui a sa couleur (les formules, Julien, 2026-12-23) ; elle vient de l'appelant.
 *
 * ⚠️ AUCUN `type` PAR DÉFAUT, et c'est délibéré : un `<button>` sans `type` vaut `submit` dans un formulaire.
 * Le poser ici changerait ce que fait chaque bouton converti. `type`, `disabled`, `aria-*` et `data-testid`
 * passent tels quels.
 *
 * `enCours` : le geste est parti et on attend la réponse. Le bouton garde sa couleur pleine et prend le
 * curseur d'attente, au lieu de pâlir comme un bouton simplement indisponible. Il ne désactive RIEN : c'est
 * toujours `disabled` qui décide.
 */
export type VarianteBouton = 'principal' | 'secondaire' | 'discret' | 'choix' | 'teinte' | 'attente' | 'echec';
export type TailleBouton = 'normale' | 'petite' | 'grande';

// `bouton` n'est pas une classe Tailwind : c'est la marque que `globals.css` lit pour ne pas ajouter son retour
// de clic générique (une opacité) à celui du composant (sa couleur de fond qui fonce).
const BASE =
  'bouton inline-flex items-center justify-center gap-1.5 rounded-controle font-medium transition-colors duration-150 ' +
  'disabled:cursor-not-allowed';

/**
 * Le « désactivé » pâlit le bouton, SAUF pendant un envoi. ⚠️ Posé à part et non annulé par un
 * `disabled:opacity-100` : deux classes de même variante se départagent par leur ordre dans le CSS compilé,
 * pas dans l'attribut, et `disabled:opacity-100` y sortait AVANT `disabled:opacity-50`. Le bouton en cours
 * pâlissait donc quand même (relecture de la passe 1).
 */
const PALE = 'disabled:opacity-50';

const VARIANTES: Record<VarianteBouton, string> = {
  principal: 'bg-brand-600 text-white hover:bg-brand-700 active:bg-brand-800 disabled:hover:bg-brand-600',
  secondaire: 'border border-ink-200 bg-white text-ink-900 hover:bg-ink-50 active:bg-ink-100 disabled:hover:bg-white',
  discret: 'text-brand-600 hover:bg-brand-50 active:bg-brand-100 disabled:hover:bg-transparent',
  choix: 'border-2 border-brand-600 bg-white font-semibold text-brand-700 hover:bg-brand-50 active:bg-brand-100 disabled:hover:bg-white',
  teinte: 'font-semibold',
  // La fenêtre de Meta ouverte, puis à reprendre (lot 3 du tunnel) : l'état se lit à la couleur, comme un voyant.
  // Le texte foncé sur l'or : en blanc, il ne se lirait pas (contraste sous 2,5).
  attente: 'bg-alerte-500 text-ink-900 hover:bg-alerte-400 active:bg-alerte-600 disabled:hover:bg-alerte-500',
  echec: 'bg-danger-600 text-white hover:bg-danger-700 active:bg-danger-800 disabled:hover:bg-danger-600',
};

const TAILLES: Record<TailleBouton, string> = {
  normale: 'px-4 py-2 text-sm',
  petite: 'px-3 py-1.5 text-xs',
  // Le geste d'une étape entière, qu'on ne doit pas chercher (la fenêtre de Meta qui garde l'application, 2026-12-17).
  grande: 'px-6 py-3 text-base',
};

const EN_COURS = 'cursor-progress disabled:cursor-progress';

/** Les classes du bouton, pour un `<Link>` ou un `<label>` qui doit en avoir l'air sans en être un. */
export function classesBouton(variante: VarianteBouton, taille: TailleBouton = 'normale', enPlus = '', enCours = false): string {
  return `${BASE} ${enCours ? EN_COURS : PALE} ${VARIANTES[variante]} ${TAILLES[taille]}${enPlus ? ` ${enPlus}` : ''}`;
}

export function Bouton({
  variante = 'principal',
  taille = 'normale',
  enCours = false,
  className = '',
  ...props
}: ComponentPropsWithRef<'button'> & { variante?: VarianteBouton; taille?: TailleBouton; enCours?: boolean }) {
  return <button {...props} className={classesBouton(variante, taille, className, enCours)} />;
}
