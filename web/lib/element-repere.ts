import { elementsDuRepere } from './partage/cibles-console';

/** L'élément d'un `data-testid`, présent dans la page, affiché ou non. */
export const present = (testid: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-testid="${CSS.escape(testid)}"]`);

/**
 * L'élément, s'il est AFFICHÉ. ⚠️ Pas sur la seule taille : Chromium mesure le contenu d'un volet replié comme s'il était
 * affiché (mesuré à l'e2e, 566 × 80 sous un volet fermé), et le cadre se posait sur du vide.
 */
function affiche(testid: string): HTMLElement | null {
  const el = present(testid);
  if (!el || (typeof el.checkVisibility === 'function' && !el.checkVisibility())) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? el : null;
}

/**
 * Ce qu'un repère du CSM entoure, et que sa flèche vise : la même réponse pour les deux (`CadreRepere`, `FlecheRepere`). La
 * carte d'un outil pas encore branché rend l'encadré qui le branche (`elementsDuRepere`).
 */
export function elementDuRepere(testid: string): HTMLElement | null {
  for (const t of elementsDuRepere(testid)) {
    const el = affiche(t);
    if (el !== null) return el;
  }
  return null;
}
