/** Un écran tactile et étroit : un téléphone, ou une petite tablette (`ConseilOrdinateur`). Lu après le rendu, jamais côté serveur. */
export function estTelephone(w: Pick<Window, 'matchMedia' | 'innerWidth'>): boolean {
  return w.matchMedia('(pointer: coarse)').matches && w.innerWidth < 1024;
}
