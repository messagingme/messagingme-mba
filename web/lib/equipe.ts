/**
 * QUANTITATIF > TEAM PERFORMANCE (cadrage du 2026-12-31) : la forme de ce que rend `GET /tenants/:tenantId/stats/equipe`
 * et sa validation. Ce que chaque chiffre veut dire : `src/stats/equipe.ts` (le serveur), dont ceci est le miroir, que la
 * console ne peut pas importer. La forme est tenue par `tests/web-equipe-parite.test.ts`.
 *
 * Toutes les durées sont en millisecondes, et `null` veut dire « on ne sait pas » : l'écran l'écrit « non disponible ».
 */
import { duree, entier, estObjet, lireQui, texteOuNul, type Performance, type Qui } from './performance';

export interface Mesure {
  moyenne: number | null;
  mediane: number | null;
  n: number;
}

export interface ChiffresEquipe {
  /** Les affectations reçues dans la période : un compte à part, qui ne se recoupe pas avec `prises`. */
  affectees: number;
  /** Les prises en charge de la période : `closes` + `closesSansReponse` + `sansCloture` + `enCoursDeLaPeriode`. */
  prises: number;
  revenues: number;
  closes: number;
  closesSansReponse: number;
  sansCloture: number;
  enCoursDeLaPeriode: number;
  /** EN CE MOMENT, toutes dates, comme `enAttente` : pas un sous-total de `prises`. */
  enCours: number;
  enAttente: number;
  reponse: Mesure;
  /** Attente comprise. */
  clotureBrute: Mesure;
  /** Attente déduite. */
  clotureHorsAttente: Mesure;
}

export type LigneEquipe = ChiffresEquipe & { qui: Qui };

export interface PerformanceEquipe {
  mesureDepuis: string | null;
  mode: Performance['mode'];
  fuseau: string;
  total: ChiffresEquipe;
  parPersonne: LigneEquipe[];
}

function lireMesure(v: unknown): Mesure | null {
  if (!estObjet(v) || !entier(v.n)) return null;
  const moyenne = duree(v.moyenne);
  const mediane = duree(v.mediane);
  return moyenne === undefined || mediane === undefined ? null : { moyenne, mediane, n: v.n };
}

function lireChiffres(v: unknown): ChiffresEquipe | null {
  if (!estObjet(v)) return null;
  const { affectees, prises, revenues, closes, closesSansReponse, sansCloture, enCoursDeLaPeriode, enCours, enAttente } = v;
  if (!entier(affectees) || !entier(prises) || !entier(revenues) || !entier(closes) || !entier(closesSansReponse)) return null;
  if (!entier(sansCloture) || !entier(enCoursDeLaPeriode) || !entier(enCours) || !entier(enAttente)) return null;
  const reponse = lireMesure(v.reponse);
  const clotureBrute = lireMesure(v.clotureBrute);
  const clotureHorsAttente = lireMesure(v.clotureHorsAttente);
  if (reponse === null || clotureBrute === null || clotureHorsAttente === null) return null;
  return {
    affectees, prises, revenues, closes, closesSansReponse, sansCloture, enCoursDeLaPeriode, enCours, enAttente,
    reponse, clotureBrute, clotureHorsAttente,
  };
}

function lireLigne(v: unknown): LigneEquipe | null {
  const chiffres = lireChiffres(v);
  const qui = estObjet(v) ? lireQui(v.qui) : null;
  return chiffres === null || qui === null ? null : { qui, ...chiffres };
}

/**
 * La réponse du serveur, VÉRIFIÉE et non castée, comme `lirePerformance` : `null` quand la forme générale n'y est pas (l'écran
 * le dit au lieu d'afficher des zéros), et une ligne mal formée est écartée seule.
 */
export function lireEquipe(brut: unknown): PerformanceEquipe | null {
  if (!estObjet(brut)) return null;
  const total = lireChiffres(brut.total);
  if (total === null || (brut.mode !== 'ouvre' && brut.mode !== 'brut')) return null;
  if (typeof brut.fuseau !== 'string' || !texteOuNul(brut.mesureDepuis) || !Array.isArray(brut.parPersonne)) return null;
  return {
    mesureDepuis: brut.mesureDepuis,
    mode: brut.mode,
    fuseau: brut.fuseau,
    total,
    parPersonne: brut.parPersonne.map(lireLigne).filter((l): l is LigneEquipe => l !== null),
  };
}
