import type { CompteurDebit } from '../db/debit';
import { journaliser } from '../lib/journal';

/**
 * Les vocaux d'un contact, transcrits AVANT un tour d'agent IA (Eduservices, 2026-12-10). L'agent ne sait pas écouter :
 * sa mémoire lit la transcription d'un vocal à la place de `[audio]` (`entreeDeMemoire`, `src/agent/memoire.ts`), et
 * cette passe la fabrique quand elle manque.
 *
 * 🔴 BORNÉE, parce que chaque transcription se paie sur le crédit IA du client : les vocaux reçus depuis
 * `FENETRE_VOCAUX_MS` seulement (un tour répond à ce qui vient d'arriver, pas à un historique), et `MAX_VOCAUX_PAR_TOUR`
 * au plus, les plus récents. Un vocal déjà transcrit (par le bouton de l'Inbox, ou par un tour précédent) n'est pas
 * relu : la requête l'écarte, et `transcrireMessage` ne repaie jamais un message déjà transcrit.
 *
 * 🔴 ELLE NE LÈVE JAMAIS, ET ELLE EST BORNÉE DANS LE TEMPS : média expiré chez Meta, fichier trop gros, panne ou lenteur
 * du fournisseur, le vocal garde `[audio]` et l'agent répond quand même (il peut demander de l'écrire). Une panne se
 * journalise et passe au vocal suivant. Le crédit épuisé, lui, arrête le tour AVANT la passe (`runTurn`).
 */

export const FENETRE_VOCAUX_MS = 24 * 3_600_000;
export const MAX_VOCAUX_PAR_TOUR = 3;
/**
 * 🔴 Le budget de la passe : aucune transcription ne COMMENCE au-delà (relecture du 2026-12-10). Chacune est bornée par
 * son transport (`DELAI_TRANSCRIPTION_AGENT_MS`, le câblage du worker) : un tour ne paie pas trois vocaux longs avant
 * de répondre. Un vocal non transcrit garde `[audio]`.
 */
export const BUDGET_VOCAUX_MS = 25_000;
/** Le délai d'UNE transcription sur le chemin de l'agent (l'Inbox, elle, garde 120 s : un opérateur attend). */
export const DELAI_TRANSCRIPTION_AGENT_MS = 25_000;
const ESSAIS_PAR_VOCAL = 2;

export interface DepsVocauxAgent {
  /** Les vocaux reçus sans transcription depuis `depuis` (ISO), les plus récents d'abord (`vocauxSansTranscription`). */
  vocauxSansTranscription(tenantId: string, waId: string, depuis: string, limite: number): Promise<string[]>;
  /** Transcrit un message et range sa transcription (`transcrireMessage`, `src/inbox/transcrire.ts`). */
  transcrire(tenantId: string, messageId: string): Promise<unknown>;
}

/**
 * 🔴 Un vocal se tente deux fois, sur le compteur commun aux copies. Un essai coupé à `DELAI_TRANSCRIPTION_AGENT_MS` se paie sur NOTRE
 * clé et ne laisse rien sur le message : sans borne, chaque message du contact le relancerait pendant `FENETRE_VOCAUX_MS`.
 */
export function deuxEssaisParVocal(compteur: Pick<CompteurDebit, 'compter'>, transcrire: DepsVocauxAgent['transcrire']): DepsVocauxAgent['transcrire'] {
  return async (tenantId, messageId) => {
    const { accepte } = await compteur.compter([{ cle: `vocal.agent|${messageId}`, dureeMs: FENETRE_VOCAUX_MS, max: ESSAIS_PAR_VOCAL }]);
    return accepte ? transcrire(tenantId, messageId) : undefined;
  };
}

export async function transcrireVocauxPourAgent(
  deps: DepsVocauxAgent, tenantId: string, waId: string, maintenant: number, horloge: () => number = Date.now,
): Promise<void> {
  const debut = horloge();
  let ids: string[];
  try {
    ids = await deps.vocauxSansTranscription(tenantId, waId, new Date(maintenant - FENETRE_VOCAUX_MS).toISOString(), MAX_VOCAUX_PAR_TOUR);
  } catch (err) {
    journaliser('error', 'agent_vocaux_lecture_impossible', { err, tenantId });
    return;
  }
  for (const id of ids) {
    if (horloge() - debut >= BUDGET_VOCAUX_MS) {
      journaliser('warn', 'agent_vocaux_budget_epuise', { tenantId, restants: ids.length - ids.indexOf(id) });
      return;
    }
    try {
      await deps.transcrire(tenantId, id);
    } catch (err) {
      journaliser('warn', 'agent_vocal_non_transcrit', { err, tenantId, messageId: id });
    }
  }
}
