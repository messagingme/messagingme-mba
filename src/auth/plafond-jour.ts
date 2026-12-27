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

/** Le préfixe des clés des appels (`FAMILLES.appel`, `plafond-espace.ts`) : celui que lit qui montre le compte du jour. */
export const PREFIXE_APPELS = 'api.';

/**
 * Le comptage du jour d'un espace, sous un préfixe de famille (`api.` pour les appels, `api.protocole.` pour le protocole),
 * et la fin de sa fenêtre : le minuit de Paris suivant. La clé porte le jour, chaque jour a donc sa ligne.
 *
 * 🔴 `max: null` : le compteur COMPTE sans refuser, et c'est `PlafondEspace.consommer` qui compare le compte au plafond.
 * Un appel refusé par le jour reste ainsi compté dans la minute et dans l'heure : une boucle qui bute sur son plafond du
 * jour retombe sous le plafond par minute, au lieu de frapper sans frein. Le compte du jour peut donc dépasser le plafond :
 * qui l'affiche le borne (`Math.min`).
 */
export function comptageDuJour(prefixe: string, tenantId: string, instantMs: number): { comptage: Comptage; finMs: number } {
  const { jour, debutMs, finMs } = jourEtBornes(instantMs);
  return { comptage: { cle: `${prefixe}jour|${tenantId}|${jour}`, dureeMs: finMs - debutMs, origineMs: debutMs, max: null }, finMs };
}

/**
 * Les appels comptés aujourd'hui pour un espace, lus dans le compteur partagé sous la clé que le plafond écrit. Lit, ne
 * décide rien. Lève si le compteur ne répond pas : à l'appelant de dire « inconnu » plutôt que zéro.
 */
export async function appelsDuJour(compteur: Pick<CompteurDebit, 'lister'>, tenantId: string, instantMs: number): Promise<number> {
  const { comptage } = comptageDuJour(PREFIXE_APPELS, tenantId, instantMs);
  // Une heure de marge sur la fenêtre : `lister` la compare à l'horloge de la base, pas à celle de la copie.
  const lignes = await compteur.lister(comptage.cle, comptage.dureeMs + 3_600_000);
  // `lister` cherche par PRÉFIXE : on ne garde que la clé exacte.
  return lignes.filter((l) => l.cle === comptage.cle).reduce((s, l) => s + l.n, 0);
}

/**
 * Le compte du jour tel que le montrent la vue de l'offre et le balayage des e-mails de limite : `null` tant que le plafond
 * ne s'applique pas encore (rien n'est compté avant sa date).
 */
export async function appelsDuJourEnVigueur(compteur: Pick<CompteurDebit, 'lister'>, tenantId: string, instantMs: number): Promise<number | null> {
  return plafondDuJourEnVigueur(instantMs) ? appelsDuJour(compteur, tenantId, instantMs) : null;
}

/**
 * L'état du plafond du jour d'un espace au moment d'un appel, tel que `PlafondEspace.consommer` le remet à qui le suit
 * (`SuiviDuJour`) : la route `/mcp` en tire le refus en résultat d'outil, et la ligne que trois outils redisent.
 */
export interface EtatDuJour {
  /** Le plafond d'appels du jour de la formule de l'espace. */
  readonly max: number;
  /** Les appels comptés aujourd'hui, celui-ci compris ; `null` tant que le plafond ne s'applique pas encore. */
  readonly consomme: number | null;
  /** Le jour de Paris (`AAAA-MM-JJ`) à partir duquel il s'applique, tant qu'il ne s'applique pas encore ; `null` ensuite. */
  readonly desLe: string | null;
  /** Cet appel est refusé par le plafond du jour. */
  readonly refuse: boolean;
  /** L'attente jusqu'à la remise à zéro, en secondes (au moins 1) ; `null` tant que le plafond ne s'applique pas encore. */
  readonly attenteS: number | null;
}
