/** Amène un bloc à l'écran, sans animation si la personne l'a demandé. */
export function amenerALEcran(bloc: HTMLElement | null, block: ScrollLogicalPosition = 'nearest'): void {
  const sansAnimation = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  bloc?.scrollIntoView({ behavior: sansAnimation ? 'auto' : 'smooth', block });
}
