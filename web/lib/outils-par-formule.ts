import { FORMULE_DES_OUTILS, FORMULE_DES_POINTS_API } from './formule-des-outils';
import type { FormuleChoisie } from './questions-numero';

/** Les formules, de la plus petite à la plus grande : chacune ouvre tout ce qu'ouvre la précédente. */
export const FORMULES = ['free', 'solo', 'pro', 'business', 'entreprise'] as const satisfies readonly FormuleChoisie[];

/** Combien de ces outils `formule` ouvre, d'après la plus petite formule qui ouvre chacun. */
export const compter = (petites: readonly FormuleChoisie[], formule: FormuleChoisie): number =>
  petites.filter((p) => FORMULES.indexOf(p) <= FORMULES.indexOf(formule)).length;

export const nombreOutilsMcp = (formule: FormuleChoisie): number => compter(Object.values(FORMULE_DES_OUTILS), formule);
export const nombrePointsApi = (formule: FormuleChoisie): number => compter(Object.values(FORMULE_DES_POINTS_API), formule);
