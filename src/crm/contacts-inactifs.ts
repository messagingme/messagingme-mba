import { journaliser } from '../lib/journal';
import { messageDe } from '../lib/erreur';
import type { InactifsPurges } from './contact-store.pg';

/**
 * 🔴 LE BALAYAGE DES CONTACTS SANS MESSAGE DEPUIS X JOURS (décision de Julien du 2026-12-07, plan
 * `docs/superpowers/plans/2026-12-07-contacts-inactifs.md`). En Business et en Entreprise, un espace qui a réglé X voit
 * effacer, à chaque passage, chaque contact dont aucune conversation n'a de message depuis X jours (un contact sans
 * conversation : X jours après sa création), avec sa conversation, ses messages et son analyse. Personne n'est épargné :
 * c'est la purge existante, qui garde le STOP par la liste de refus.
 *
 * Espace par espace, des lots enchaînés tant qu'ils sont pleins, dans un budget par passe : le passage suivant reprend où
 * celui-ci s'est arrêté. Après chaque lot validé, la suite (`apres` : le retrait chez Meta des lignes de la liste de
 * l'agent, puis la trace de l'espace), dont l'échec est journalisé sans arrêter la purge, déjà faite. Un espace en échec
 * n'arrête pas les autres ; le premier échec remonte à la tâche, qui alerte.
 */
export interface DepsContactsInactifs {
  /** Les espaces où la règle joue (`PgContactStore.espacesAContactsInactifs`). */
  espaces(): Promise<string[]>;
  /** Un lot d'au plus `max` fiches (`PgContactStore.purgerInactifs`), réglage et offre relus dans la requête. */
  purger(tenantId: string, max: number): Promise<InactifsPurges>;
  /** Ce qui suit un lot validé, quand il a purgé au moins une fiche. */
  apres(tenantId: string, fait: InactifsPurges): Promise<void>;
}

/**
 * Un lot, sous le verrou de l'espace. Mesuré en production le 2026-12-07 : dans `purgerDans`, la lecture des fils évalue
 * le prédicat de `matchWaIdPredicat` pour chaque couple fiche et conversation de l'espace, 3,3 s pour 200 fiches sur
 * 10 027 conversations. 50 garde le verrou sous la seconde sur cet espace ; le coût total, lui, ne dépend pas du lot.
 */
export const PURGE_CONTACTS_INACTIFS_PAR_LOT = 50;
/** Le budget d'une passe horaire, celui de la purge des conversations. */
export const BUDGET_PURGE_CONTACTS_INACTIFS_MS = 2 * 60_000;

/** Le plus grand X, quand la conservation est « jamais » : la borne du CHECK de 0352. */
export const JOURS_INACTIFS_MAX = 3650;

/**
 * Le plus grand X qu'un administrateur peut régler (décision du 2026-12-07) : la conservation des conversations de
 * l'espace (`PgInboxStore.conservationJours`, `0` = jamais). Au-delà, la conversation part avant la fiche, et la règle
 * effacerait plus tôt que le X annoncé.
 */
export function joursInactifsMax(conservation: number): number {
  return conservation > 0 ? Math.min(Math.floor(conservation), JOURS_INACTIFS_MAX) : JOURS_INACTIFS_MAX;
}

/** Rend le nombre de contacts effacés dans ce passage. */
export async function purgerLesContactsInactifs(
  deps: DepsContactsInactifs,
  o: { taille: number; budgetMs: number; maintenant?: () => number },
): Promise<number> {
  const maintenant = o.maintenant ?? (() => Date.now());
  const debut = maintenant();
  const budgetEpuise = (): boolean => maintenant() - debut >= o.budgetMs;
  let total = 0;
  let premierEchec: unknown = null;
  for (const tenantId of await deps.espaces()) {
    if (budgetEpuise()) break;
    try {
      for (;;) {
        const fait = await deps.purger(tenantId, o.taille);
        total += fait.ids.length;
        if (fait.ids.length > 0) {
          try {
            await deps.apres(tenantId, fait);
          } catch (err) {
            journaliser('error', 'contacts_inactifs_suite_impossible', { tenantId, nombre: fait.ids.length, erreur: messageDe(err) });
          }
        }
        if (fait.ids.length < o.taille || budgetEpuise()) break;
      }
    } catch (err) {
      journaliser('error', 'contacts_inactifs_purge_impossible', { tenantId, erreur: messageDe(err) });
      premierEchec ??= err;
    }
  }
  if (premierEchec !== null) throw premierEchec;
  return total;
}
