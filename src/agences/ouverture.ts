import { refus, type Refus } from '../lib/issue';
import type { Offre } from '../offres/offres';

export const AGENCE_INDISPONIBLE = refus(503, 'L’offre agence n’est pas encore en vente.', { code: 'agence_indisponible' });
export const ESPACE_MARCHAND = refus(409, 'Cet espace est celui d’un client d’agence.', { code: 'espace_marchand' });
/** Un compte à plusieurs numéros et une agence sont deux offres distinctes (spec du 2026-12-29). */
export const ESPACE_EN_COMPTE = refus(409, 'Cet espace fait partie d’un compte à plusieurs numéros : il ne peut pas devenir une agence.', { code: 'espace_en_compte' });

export interface DepsDevenirAgence {
  /** L'offre relue SANS cache, et ce que l'espace est pour une agence. */
  offreDe(tenantId: string): Promise<{ offre: Offre; agence: { role: 'agence' | 'marchand' } | null }>;
  /** L'espace a-t-il déjà son WhatsApp à lui, relié à l'API ou à l'application ? */
  aUnNumero(tenantId: string): Promise<boolean>;
  suspendue(tenantId: string): Promise<boolean>;
}

/**
 * Pourquoi cet espace ne peut pas être une agence, ou `null` : la page le dit avant de proposer de l'ouvrir. Une offre sur mesure
 * n'en est jamais une : l'IA de ses clients serait celle de son contrat.
 * 🔴 Un espace qui a DÉJÀ son numéro ou sa formule ne le devient pas : l'espace d'une agence n'achète aucune formule
 * (`refusDAchat`), et rien ne défait une agence. Son WhatsApp y resterait bloqué en Free à la fin de son essai.
 */
export async function refusDevenirAgence(d: DepsDevenirAgence, tenantId: string): Promise<Refus | null> {
  const { offre, agence } = await d.offreDe(tenantId);
  if (agence?.role === 'marchand') return ESPACE_MARCHAND;
  if (await d.suspendue(tenantId)) return refus(409, 'Votre compte agence est suspendu : écrivez-nous.', { code: 'agence_suspendue' });
  if (offre === 'entreprise' || offre === 'business') {
    return refus(409, 'Cet espace a une offre sur mesure. Créez un nouvel espace pour votre agence, avec la même adresse e-mail.', { code: 'offre_manuelle' });
  }
  if (agence === null && (offre !== 'base' || await d.aUnNumero(tenantId))) {
    return refus(409, 'Cet espace a déjà son numéro WhatsApp ou sa formule. Créez un nouvel espace pour votre agence, avec la même adresse e-mail : vous gardez celui-ci.', { code: 'espace_occupe' });
  }
  return null;
}
