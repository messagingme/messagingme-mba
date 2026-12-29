import { journaliser } from '../lib/journal';
import { jourDeParis } from '../api/quotas';
import { DROITS } from '../offres/offres';
import type { EmetteurEmails } from './emission';
import type { PgEmailsProduitStore } from './store.pg';

/**
 * L'E-MAIL QUI PRÉVIENT QUE DES CONVERSATIONS S'EFFACENT (demande de Julien du 2026-12-29) : un espace Free dont des
 * conversations disparaissent dans la semaine l'apprend avant, avec la formule qui les garde.
 *
 * 🔴 Il propose le PRO, jamais le Solo : le Solo garde les conversations aussi longtemps que la Free. Et il ne compte que ce
 * que le Pro garderait (`effacementsProches`, qui juge par la règle même de la purge).
 *
 * Au plus un e-mail par espace tous les `SILENCE_JOURS` jours : un espace actif perd des conversations chaque semaine, et le
 * lui redire chaque semaine le lasserait. Le journal des envois tient ce silence ; l'occasion (le jour) départage deux copies.
 */

const CLE = 'conversations_bientot_effacees';
/** Une semaine d'avance : le temps de lire l'e-mail et de changer de formule. */
export const HORIZON_JOURS = 7;
export const SILENCE_JOURS = 30;
/** Sous ce nombre, rien ne part : une ou deux conversations ne font changer de formule à personne. */
export const MINIMUM_CONVERSATIONS = 5;

export interface DepsEffacements {
  proches: PgEmailsProduitStore['effacementsProches'];
  /** La conservation par défaut de l'instance (`CONVERSATION_RETENTION_DAYS`) ; 0 : la purge est éteinte, rien ne part. */
  instance: number;
  emettre: EmetteurEmails['emettre'];
  pageOffre: string;
  maintenant?: () => number;
}

/** Un tour du balayage. Rend le nombre d'émissions tentées. Un espace en échec n'arrête pas les autres. */
export async function balayerEffacements(d: DepsEffacements): Promise<number> {
  const proches = await d.proches({ cle: CLE, instance: d.instance, horizonJours: HORIZON_JOURS, silenceJours: SILENCE_JOURS, minimum: MINIMUM_CONVERSATIONS });
  const jour = jourDeParis((d.maintenant ?? Date.now)());
  let emissions = 0;
  for (const { tenantId, conversations } of proches) {
    try {
      await d.emettre({
        cle: CLE, tenantId, occasion: `jour:${jour}`, a: 'admins',
        valeurs: {
          conversations: conversations.toLocaleString('fr-FR'), horizon: String(HORIZON_JOURS),
          conservation: String(DROITS.base.limites.conservationJours), conservation_pro: String(DROITS.pro.limites.conservationJours),
          lien_offre: d.pageOffre,
        },
      });
      emissions += 1;
    } catch (err) {
      journaliser('error', 'email_produit_effacement_impossible', { err, tenantId });
    }
  }
  return emissions;
}
