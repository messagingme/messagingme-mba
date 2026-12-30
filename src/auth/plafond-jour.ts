import type { Comptage, CompteurDebit } from '../db/debit';
import { bornesDuJour, jourDeParis } from '../api/quotas';

/**
 * LE PLAFOND D'APPELS PAR JOUR DE L'API ET DU MCP (décision de Julien du 2026-12-27, plan
 * `docs/superpowers/plans/2026-12-27-plafond-appels-jour.md`) : 1 000 appels par jour en Free, 5 000 en Solo, aucun plafond
 * par jour au-delà (`Limites.appelsJour`). Il compte tout appel, `/v1` et les appels d'outils de `/mcp` confondus, comme le
 * plafond par minute et par heure (`src/auth/plafond-espace.ts`), qui le compte dans la même instruction.
 *
 * Le jour est le jour CIVIL de Paris, comme celui des quotas (`src/api/quotas.ts`) : remise à zéro à minuit, heure de
 * Paris, changement d'heure compris.
 *
 * Ce fichier porte ce que le plafond partage avec ceux qui le montrent (la vue de l'offre, le balayage des e-mails de
 * limite, l'annonce) : sa date d'application, la fabrique de sa clé, et la lecture du compte du jour. 🔴 Une seule
 * fabrique de clé : qui lirait une autre clé que celle que le plafond écrit afficherait zéro sans erreur.
 */

/**
 * Le premier jour (de Paris) où le plafond s'applique. Avant lui, rien n'est compté ni refusé : les espaces qui le
 * dépassent ont été prévenus par e-mail la veille, et les outils disent la date (`lignePlafondDuJour`).
 */
export const PLAFOND_JOUR_DES_LE = '2026-12-29';

/**
 * Le jour de Paris d'un instant et ses bornes, gardés tant que l'instant reste dans ce jour. 🔴 Sur le chemin de CHAQUE appel
 * à l'API : les calculer à chaque fois coûterait trois lectures de fuseau par appel, pour une valeur qui change une fois
 * par jour.
 */
let dernierJour: { jour: string; debutMs: number; finMs: number } | null = null;
function jourEtBornes(instantMs: number): { jour: string; debutMs: number; finMs: number } {
  if (dernierJour === null || instantMs < dernierJour.debutMs || instantMs >= dernierJour.finMs) {
    const jour = jourDeParis(instantMs);
    dernierJour = { jour, ...bornesDuJour(jour) };
  }
  return dernierJour;
}

/** Le plafond du jour s'applique-t-il à cet instant ? Les dates `AAAA-MM-JJ` se comparent comme des textes. */
export function plafondDuJourEnVigueur(instantMs: number): boolean {
  return jourEtBornes(instantMs).jour >= PLAFOND_JOUR_DES_LE;
}

/**
 * LE PLAFOND PAR HEURE QUI SE VEND AVEC LUI (décision de Julien du 2026-12-27) : 100 appels par heure en Free, 250 en Solo
 * (`Limites.appelsHeure`), dont le refus nomme la formule suivante, comme celui du jour.
 *
 * Un espace de MOINS DE 24 HEURES garde 500 appels par heure, en Free comme en Solo : mesuré sur la production, un espace
 * neuf sur quatre dépassait 100 appels par heure pendant que son IA l'installait. Le plafond du jour, lui, vaut dès la
 * première minute. La création de l'espace se lit avec son offre, dans le cache des offres (`OffreEspace.creeLe`).
 */
export const APPELS_HEURE_PREMIER_JOUR = 500;
export const PREMIER_JOUR_MS = 24 * 3_600_000;

/**
 * ⚠️ TRANSITION, À RETIRER après le 2026-12-29 (`todo.md`) : avant `PLAFOND_JOUR_DES_LE`, la Free et le Solo gardent les
 * 500 appels par heure qu'ils avaient. Passé ce jour, cette constante, `plafondDuJourEnVigueur` et les branches « avant
 * la date » de `PlafondEspace.consommer` ne servent plus.
 */
export const APPELS_HEURE_AVANT_LA_DATE = 500;

/**
 * Le plancher du plafond par heure d'un espace à cet instant : celui d'avant la date d'application, celui de son premier
 * jour, ou aucun (0). Il ne RELÈVE que les formules dont la grille est plus basse : un Pro garde ses 1 000.
 *
 * `eteint` : le levier d'urgence (`API_PLAFOND_JOUR=0`) rend AUSSI l'heure d'avant à la Free et au Solo. Le retour
 * arrière du lot tient ainsi dans une variable : sans lui, éteindre le jour laisserait l'heure à 100, à défaire par un
 * déploiement de code pendant que des intégrations sont refusées.
 */
export function plancherDeLHeure(instantMs: number, creeLe: Date | null | undefined, eteint = false): number {
  if (eteint) return APPELS_HEURE_PREMIER_JOUR;
  if (!plafondDuJourEnVigueur(instantMs)) return APPELS_HEURE_AVANT_LA_DATE;
  return creeLe != null && instantMs - creeLe.getTime() < PREMIER_JOUR_MS ? APPELS_HEURE_PREMIER_JOUR : 0;
}

/** Le préfixe des clés des appels (`FAMILLES.appel`, `plafond-espace.ts`) : celui que lit qui montre le compte du jour. */
export const PREFIXE_APPELS = 'api.';

/**
 * LE SUIVI DES APPELS (décision de Julien du 2026-12-27) : le jour et l'heure de CHAQUE espace se comptent sur chaque appel
 * à l'API et au MCP (la famille des appels, pas le protocole), quelle que soit sa formule et dès avant la date
 * d'application. Là où aucun plafond ne s'applique, le compteur compte sans plafond (`max: null`). Leurs lignes se gardent
 * après la fin de leur fenêtre pour que l'exploitation lise, par espace, la moyenne par jour et le pic sur une heure : 35
 * jours pour le jour, 8 jours pour l'heure. Le levier d'urgence (`API_PLAFOND_JOUR=0`) éteint aussi ce comptage.
 *
 * 🔴 Qui lit ces lignes les cherche sous CES préfixes (`lister`), ceux des clés que `PlafondEspace.consommer` écrit
 * (`api.jour|<espace>|<AAAA-MM-JJ>`, `api.heure|<espace>`) : `tests/plafond-jour.test.ts` tient les deux ensemble.
 * Une ligne compte les appels acceptés, plus ceux que le plafond du jour a refusés ; un appel refusé par la minute, par
 * l'heure ou par la plateforme n'y entre pas (le compteur compte dans toutes les fenêtres ou dans aucune).
 */
export const PREFIXE_JOURS_D_APPELS = `${PREFIXE_APPELS}jour|`;
export const PREFIXE_HEURES_D_APPELS = `${PREFIXE_APPELS}heure|`;
export const GARDER_JOUR_MS = 35 * 86_400_000;
export const GARDER_HEURE_MS = 8 * 86_400_000;

const UUID_D_ESPACE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Une ligne du JOUR relue sous son préfixe (`api.jour|<espace>|<AAAA-MM-JJ>`) : l'espace et le jour de Paris. `null`
 * pour toute autre clé. 🔴 Le seul lecteur de ces clés, à côté de leur fabrique : l'onglet « Appels » de `/ops` et le
 * balayage des e-mails de limite relisent par ici ce que `PlafondEspace.consommer` écrit.
 */
export function lireCleDuJour(l: { cle: string; n: number }): { tenantId: string; jour: string; n: number } | null {
  if (!l.cle.startsWith(PREFIXE_JOURS_D_APPELS)) return null;
  const [id, jour, ...reste] = l.cle.slice(PREFIXE_JOURS_D_APPELS.length).split('|');
  return id !== undefined && jour !== undefined && reste.length === 0 && UUID_D_ESPACE.test(id) && /^\d{4}-\d{2}-\d{2}$/.test(jour)
    ? { tenantId: id.toLowerCase(), jour, n: l.n } : null;
}

/** Une ligne de l'HEURE relue sous son préfixe (`api.heure|<espace>`) : l'espace, et sa fenêtre, qui dit l'heure. */
export function lireCleDeLHeure(l: { cle: string; debutMs: number; n: number }): { tenantId: string; debutMs: number; n: number } | null {
  if (!l.cle.startsWith(PREFIXE_HEURES_D_APPELS)) return null;
  const id = l.cle.slice(PREFIXE_HEURES_D_APPELS.length);
  return UUID_D_ESPACE.test(id) ? { tenantId: id.toLowerCase(), debutMs: l.debutMs, n: l.n } : null;
}

/**
 * Le comptage du jour d'un espace, sous un préfixe de famille (`api.` pour les appels, `api.protocole.` pour le protocole),
 * et la fin de sa fenêtre : le minuit de Paris suivant. La clé porte le jour, chaque jour a donc sa ligne.
 * 🔴 `compte` est le PRINCIPAL du compte (lot 2 des comptes, `LimitesApiOffre.compte`) : les numéros d'un compte partagent
 * la ligne, et qui la relit (`lireCleDuJour`, `lireCleDeLHeure`, `appelsDuJour`) y trouve le principal.
 *
 * 🔴 `max: null` : le compteur COMPTE sans refuser, et c'est `PlafondEspace.consommer` qui compare le compte au plafond.
 * Un appel refusé par le jour reste ainsi compté dans la minute et dans l'heure : une boucle qui bute sur son plafond du
 * jour retombe sous le plafond par minute, au lieu de frapper sans frein. Le compte du jour peut donc dépasser le plafond :
 * qui l'affiche le borne (`Math.min`).
 */
export function comptageDuJour(prefixe: string, compte: string, instantMs: number): { comptage: Comptage; finMs: number } {
  const { jour, debutMs, finMs } = jourEtBornes(instantMs);
  // Le jour des APPELS se garde pour le suivi (`GARDER_JOUR_MS`) ; celui du protocole s'efface avec sa fenêtre.
  const garde = prefixe === PREFIXE_APPELS ? { garderMs: GARDER_JOUR_MS } : {};
  return { comptage: { cle: `${prefixe}jour|${compte}|${jour}`, dureeMs: finMs - debutMs, origineMs: debutMs, max: null, ...garde }, finMs };
}

/**
 * Les appels comptés aujourd'hui pour un COMPTE (son principal), lus dans le compteur partagé sous la clé que le plafond écrit. Lit, ne
 * décide rien. Lève si le compteur ne répond pas : à l'appelant de dire « inconnu » plutôt que zéro.
 */
export async function appelsDuJour(compteur: Pick<CompteurDebit, 'lister'>, compte: string, instantMs: number): Promise<number> {
  const { comptage } = comptageDuJour(PREFIXE_APPELS, compte, instantMs);
  // Une heure de marge sur la fenêtre : `lister` la compare à l'horloge de la base, pas à celle de la copie.
  const lignes = await compteur.lister(comptage.cle, comptage.dureeMs + 3_600_000);
  // `lister` cherche par PRÉFIXE : on ne garde que la clé exacte.
  return lignes.filter((l) => l.cle === comptage.cle).reduce((s, l) => s + l.n, 0);
}

/**
 * Le compte du jour tel que le montrent la vue de l'offre et le balayage des e-mails de limite : `null` tant que le plafond
 * ne s'applique pas encore (rien n'est compté avant sa date).
 */
export async function appelsDuJourEnVigueur(compteur: Pick<CompteurDebit, 'lister'>, compte: string, instantMs: number): Promise<number | null> {
  return plafondDuJourEnVigueur(instantMs) ? appelsDuJour(compteur, compte, instantMs) : null;
}

/**
 * L'état du plafond du jour d'un espace au moment d'un appel, tel que `PlafondEspace.consommer` le remet à qui le suit
 * (`SuiviDuJour`) : la route `/mcp` en tire le refus en résultat d'outil, et la ligne que chaque appel réussi porte.
 */
export interface EtatDuJour {
  /** Le plafond d'appels du jour de la formule de l'espace. */
  readonly max: number;
  /** Les appels comptés aujourd'hui, celui-ci compris ; `null` tant que le plafond ne s'applique pas encore. */
  readonly consomme: number | null;
  /** Le jour de Paris (`AAAA-MM-JJ`) à partir duquel il s'applique, tant qu'il ne s'applique pas encore ; `null` ensuite. */
  readonly desLe: string | null;
  /**
   * Le plafond par heure de la formule (la grille : 100 en Free, 250 en Solo), que la ligne des outils dit avec celui du
   * jour. Pendant ses 24 premières heures, l'espace en a davantage : la ligne dit la limite de sa formule.
   */
  readonly maxHeure: number | null;
  /**
   * Les appels comptés dans l'heure en cours, celui-ci compris, quand c'est bien `maxHeure` qui borne cette heure ; `null`
   * sinon (un réglage de `/ops`, les 24 premières heures, un compte inconnu, un refus). La ligne des outils prévient dessus.
   */
  readonly consommeHeure: number | null;
  /**
   * Le plafond du MOIS de la formule (`./plafond-mois.ts`) et les appels comptés ce mois-ci, celui-ci compris. Absent ou
   * `null` : il ne s'applique pas encore, ou l'appel a été refusé avant lui (par le jour ou l'heure), ou son compte est inconnu.
   */
  readonly maxMois?: number | null;
  readonly consommeMois?: number | null;
  /** Ce qui refuse cet appel : le plafond du mois, celui du jour, celui de l'heure, ou rien (`null`). */
  readonly refuse: 'mois' | 'jour' | 'heure' | null;
  /**
   * L'attente en secondes (au moins 1) : jusqu'à la fin de l'heure pour un refus de l'heure, jusqu'au 1er pour un refus du
   * mois, sinon jusqu'à la remise à zéro du jour ; `null` tant que le plafond ne s'applique pas encore.
   */
  readonly attenteS: number | null;
}
