import type { CompteurDebit } from '../../db/debit';
import { journaliser } from '../../lib/journal';
import { PlafondModeleAtteint } from '../../llm/errors';
import type { GatewayChatClient } from './chat-client';

/**
 * L'ALERTE AU PREMIER REFUS DE LA CLÉ MAISON (CSM virtuel, lot 6, livraison 6.3 ; décision de Julien du 2026-12-17, qui garde
 * le plafond de la clé à 30 $). `gatewayAide` paie sur NOTRE clé (`AI_GATEWAY_API_KEY`) le CSM de la console et sa correction
 * du suivi, l'aide et les deux assistants : son plafond atteint chez Vercel, ils se taisent pour tous les clients à la fois.
 * La veille horaire du worker prévient avant, à 80 et 95 % (`creerVeilleVercel`) ; ce client enveloppé prévient au premier
 * refus.
 *
 * 🔴 L'ERREUR REPART TELLE QUELLE : ceux qui appellent `completer` la traitent comme avant (`direPanneModele`, l'arrêt d'une
 * séance). Ni le compteur ni l'alerte ne la remplacent, même quand ils lèvent.
 * 🔴 AU PLUS UNE ALERTE PAR DEMI-HEURE POUR TOUTES LES COPIES : le compteur partagé (`compteurs_debit`, plafond 1 sur la
 * fenêtre). À sec, chaque question du bot d'aide et chaque pas du CSM lèvent : sans lui, une alerte par appel.
 */

/** Une alerte au plus par fenêtre d'une demi-heure, pour toutes les copies de l'API. */
export const RETENUE_ALERTE_CLE_MAISON_MS = 30 * 60_000;

const CLE_DU_COMPTEUR = 'passerelle.cle_maison.plafond';

export const TEXTE_ALERTE_CLE_MAISON = 'la clé maison de la passerelle d’IA est à sec (plafond atteint chez Vercel) : le CSM, '
  + 'l’aide et les assistants de tous les clients sont coupés. Relever le budget de la clé chez Vercel (AI Gateway, Budgets & '
  + 'Spend), ou celui de l’équipe s’il est atteint.';

export interface DepsAlerteCleMaison {
  /** Le compteur PARTAGÉ par les copies de l'API (`PgCompteurDebit`). */
  compteur: CompteurDebit;
  /** Le canal des alertes de l'API (Telegram, préfixe `[mba-<copie>]`). */
  alerter: (texte: string) => void;
}

/** Le client de la clé maison, enveloppé : un plafond atteint alerte (une fois par demi-heure), puis l'erreur repart. */
export function alerterAuPlafondDeLaCleMaison(
  client: Pick<GatewayChatClient, 'completer'>, deps: DepsAlerteCleMaison,
): Pick<GatewayChatClient, 'completer'> {
  const prevenir = async (): Promise<void> => {
    try {
      const v = await deps.compteur.compter([{ cle: CLE_DU_COMPTEUR, dureeMs: RETENUE_ALERTE_CLE_MAISON_MS, max: 1 }]);
      if (v.accepte) deps.alerter(TEXTE_ALERTE_CLE_MAISON);
    } catch (err) {
      // Un compteur muet ou une alerte qui lève : dit au journal, jamais à la place de l'erreur de la passerelle.
      journaliser('error', 'cle_maison_alerte_impossible', { err });
    }
  };
  return {
    // Le client appelé sur son objet : `completer` lit `this` (CLAUDE.md, une méthode s'appelle sur son objet).
    completer: async (input) => {
      try {
        return await client.completer(input);
      } catch (err) {
        if (err instanceof PlafondModeleAtteint) await prevenir();
        throw err;
      }
    },
  };
}
