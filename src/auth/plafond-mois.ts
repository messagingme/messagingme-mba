import type { Comptage, CompteurDebit } from '../db/debit';
import { bornesDuMois, moisDeParis } from '../offres/compteurs';
import { PREFIXE_APPELS } from './plafond-jour';

/**
 * LE PLAFOND D'APPELS PAR MOIS (décision de Julien du 2026-12-30, plan `docs/superpowers/plans/2026-12-30-plafond-appels-mois.md`) :
 * 10 000 appels par mois en Free, 50 000 en Solo, aucun au-delà (`Limites.appelsMois`). Le mois est le mois CIVIL de Paris,
 * comme celui des envois de modèles (`src/offres/compteurs.ts`) : remise à zéro le 1er à minuit.
 *
 * 🔴 IL NE COMPTE QUE LES APPELS QUI PASSENT. Le compte du JOUR monte aussi sur les appels que le jour refuse
 * (`comptageDuJour`) ; si le mois faisait de même, une boucle bloquée chaque jour viderait son mois en une semaine sans
 * avoir rien obtenu. Il se compte donc APRÈS le verdict du jour, dans sa propre instruction (`PlafondEspace.consommer`) :
 * une écriture de plus par appel, pour les seules formules qui ont un plafond du mois. Et il se compte AVEC son plafond, à la
 * différence du jour : un appel que le mois refuse n'y entre pas non plus. Sans quoi une Free bloquée qui passe en Solo
 * retrouverait ses refus comptés comme des appels faits, et son plafond du Solo entamé d'autant (relecture du 2026-12-30).
 *
 * Il n'est compté que pour un espace plafonné : un espace qui redescend du Pro commence son mois à zéro. Le levier
 * d'urgence du jour (`API_PLAFOND_JOUR=0`) l'éteint avec lui.
 */

/** Le premier jour (de Paris) où il s'applique, le début d'un mois. Avant lui, rien n'est compté ni refusé. */
export const PLAFOND_MOIS_DES_LE = '2027-01-01';

/** Le préfixe de ses lignes : `api.mois|<compte>|<AAAA-MM>`. Gardées un mois de plus, pour relire le mois clos. */
export const PREFIXE_MOIS_D_APPELS = `${PREFIXE_APPELS}mois|`;
export const GARDER_MOIS_MS = 35 * 86_400_000;

/** Le mois de Paris d'un instant et ses bornes, gardés tant que l'instant y reste : ils se lisent à chaque appel. */
let dernierMois: { mois: string; debutMs: number; finMs: number } | null = null;
function moisEtBornes(instantMs: number): { mois: string; debutMs: number; finMs: number } {
  if (dernierMois === null || instantMs < dernierMois.debutMs || instantMs >= dernierMois.finMs) {
    const mois = moisDeParis(instantMs);
    dernierMois = { mois, ...bornesDuMois(mois) };
  }
  return dernierMois;
}

/** Le plafond du mois s'applique-t-il à cet instant ? */
export function plafondDuMoisEnVigueur(instantMs: number): boolean {
  return `${moisEtBornes(instantMs).mois}-01` >= PLAFOND_MOIS_DES_LE;
}

/** Le comptage du mois d'un COMPTE (son principal, comme le jour), sous son plafond `max` : plein, le compteur n'ajoute plus rien. */
export function comptageDuMois(compte: string, instantMs: number, max: number | null = null): Comptage {
  const { mois, debutMs, finMs } = moisEtBornes(instantMs);
  return { cle: `${PREFIXE_APPELS}mois|${compte}|${mois}`, dureeMs: finMs - debutMs, origineMs: debutMs, max, garderMs: GARDER_MOIS_MS };
}

/** Une ligne du mois relue sous son préfixe : l'espace et le mois. `null` pour toute autre clé. */
export function lireCleDuMois(l: { cle: string; n: number }): { tenantId: string; mois: string; n: number } | null {
  const m = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\|(\d{4}-\d{2})$/i.exec(l.cle.startsWith(PREFIXE_MOIS_D_APPELS) ? l.cle.slice(PREFIXE_MOIS_D_APPELS.length) : '');
  return m === null ? null : { tenantId: m[1]!.toLowerCase(), mois: m[2]!, n: l.n };
}

/**
 * Les appels du mois d'un COMPTE, tels que la vue de l'offre les montre : `null` tant que le plafond ne s'applique pas
 * encore. Lève si le compteur ne répond pas : à l'appelant de dire « inconnu » plutôt que zéro.
 */
export async function appelsDuMoisEnVigueur(compteur: Pick<CompteurDebit, 'lister'>, compte: string, instantMs: number): Promise<number | null> {
  if (!plafondDuMoisEnVigueur(instantMs)) return null;
  const { cle, dureeMs } = comptageDuMois(compte, instantMs);
  // Une heure de marge : `lister` compare à l'horloge de la base. Il cherche par PRÉFIXE, on ne garde que la clé exacte.
  const lignes = await compteur.lister(cle, dureeMs + 3_600_000);
  return lignes.filter((l) => l.cle === cle).reduce((s, l) => s + l.n, 0);
}
