import type { CampaignCategory, QualityRating, GuardrailThresholds } from './types';

export interface OptInContact {
  optInStatus: 'opted_in' | 'opted_out' | 'unknown';
}

/**
 * Un opt-out explicite bloque tout (marketing comme utility). Sinon : marketing exige un
 * opt-in explicite ; utility passe (fenêtre de service).
 */
export function optInAllows(category: CampaignCategory, contact: OptInContact): boolean {
  if (contact.optInStatus === 'opted_out') return false;
  if (category === 'utility') return true;
  return contact.optInStatus === 'opted_in';
}

/**
 * Le motif d'un envoi automatique refusé à quelqu'un qui a dit STOP : un seul texte pour le scénario et la
 * campagne, l'opérateur lit le même refus d'où qu'il vienne.
 */
export const MOTIF_DESABONNE = 'contact désabonné : il a demandé à ne plus recevoir de messages';

/**
 * Le motif d'un modèle Marketing que la garde d'un parcours d'automation n'envoie pas (décision A du cadrage mm-hubspot du
 * 2026-11-02, `PolitiqueDeLancement.marketing`) : le modèle est Marketing et la fiche n'a pas l'accord marketing
 * (`opted_in`). Une règle, pas une panne : le journal des automations non parties ne l'écrit pas.
 */
export const MOTIF_SANS_ACCORD_MARKETING = 'sans accord marketing : ce contact n’a pas donné son accord, le modèle Marketing ne part pas';

/**
 * Le motif d'un modèle dont la catégorie est illisible chez Meta (supprimé, renommé, WhatsApp injoignable) et que la garde
 * traite donc comme un Marketing, chez une fiche sans accord (plan `2026-12-16-modele-illisible-sa-raison.md`). Le même
 * parcours qu'un Marketing refusé (`estUnRefusDAccordMarketing`), mais une autre raison : ce n'est pas une règle, c'est
 * peut-être un modèle disparu, et le journal des erreurs comme le suivi après séance doivent le voir. 🔴 Le texte dit le bon
 * geste (choisir un modèle existant) et jamais l'accord : cocher l'attestation de l'automation inscrirait chaque contact
 * comme consentant, et le modèle échouerait quand même.
 */
export const MOTIF_MODELE_ILLISIBLE =
  'modèle introuvable ou illisible chez Meta (supprimé, renommé, ou WhatsApp injoignable) : il ne part pas, choisissez un modèle existant dans le bloc';

/** La raison d'un modèle illisible refusé, avec son nom : celle que la garde rend. */
export const refusDeModeleIllisible = (nom: string): string => `template « ${nom} » : ${MOTIF_MODELE_ILLISIBLE}`;

/**
 * Ce refus vient-il de la garde marketing (un Marketing sans accord, ou un modèle illisible traité comme tel) ? Le parcours
 * qui suit est le même pour les deux : clos sans passer à l'équipe, la main rendue à l'agent de Meta.
 */
export function estUnRefusDAccordMarketing(raison: string | null): boolean {
  return raison === MOTIF_SANS_ACCORD_MARKETING || (raison !== null && raison.endsWith(MOTIF_MODELE_ILLISIBLE));
}

/**
 * Décide de mettre la campagne en pause selon la santé du numéro :
 * quality rating RED, ou taux d'échec au-delà du seuil (après un minimum d'envois).
 */
export function qualityGate(
  state: { rating: QualityRating; sent: number; failed: number },
  t: GuardrailThresholds,
): { pause: boolean; reason?: string } {
  if (state.rating === 'RED') return { pause: true, reason: 'quality rating RED' };
  const total = state.sent + state.failed;
  if (total >= t.minSendsForFailureCheck) {
    const rate = state.failed / total;
    if (rate > t.maxFailureRate) {
      return { pause: true, reason: `taux d'échec ${Math.round(rate * 100)}% > seuil` };
    }
  }
  return { pause: false };
}
