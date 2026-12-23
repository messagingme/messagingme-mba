import { journaliser } from '../lib/journal';
import { ResendError, type SendEmailInput } from '../support/resend';
import { jetonArretRelance, lienDesinscription } from '../emails-produit/desinscription';
import { DUREE_LIEN_RELANCE_MS } from '../../web/lib/partage/inscription';
import type { PgInscriptionsSansSuite } from '../user/inscriptions-sans-suite.pg';
import { emailRelance, lienInscription } from './email-inscription';

/**
 * LA RELANCE DES INSCRIPTIONS SANS SUITE (plan docs/superpowers/plans/2026-12-23-relance-des-inscriptions.md) : une adresse
 * laissée sur `/signup` dont le lien n'a pas été ouvert reçoit deux rappels, chacun avec un lien neuf.
 *
 * 🔴 UNE RELANCE PART AU PLUS UNE FOIS. Elle est réservée en base AVANT l'envoi, et la réservation n'est rendue que sur un
 * refus que Resend a DIT (4xx) : une panne réseau ou un 5xx peut avoir laissé partir l'e-mail, la rendre l'enverrait deux fois.
 * 🔴 Le premier refus arrête la passe : ce compte d'envoi porte aussi les mots de passe oubliés, on n'insiste pas.
 */
export interface DepsRelanceInscriptions {
  demandes: Pick<PgInscriptionsSansSuite, 'aRelancer' | 'reserver' | 'liberer'>;
  envoyer(m: Omit<SendEmailInput, 'from'>): Promise<unknown>;
  parJour: number;
  /** L'adresse de la console (le lien) et celle de l'API (l'arrêt des relances). */
  console: string;
  baseApi: string;
  secret: string;
}

/** Resend refuse CETTE adresse ou ce message : réessayer ne changerait rien, et les suivantes peuvent partir. */
const refusDeLAdresse = (err: unknown): boolean => err instanceof ResendError && (err.status === 400 || err.status === 422);

/** La passe. Rend le nombre de relances parties. */
export async function relancerInscriptions(d: DepsRelanceInscriptions): Promise<number> {
  let parties = 0;
  for (const { demandeId, relance } of await d.demandes.aRelancer(d.parJour)) {
    const r = await d.demandes.reserver(demandeId, relance, DUREE_LIEN_RELANCE_MS);
    if (r === null) continue;
    const arret = lienDesinscription(d.baseApi, jetonArretRelance(r.id, d.secret));
    try {
      await d.envoyer({ to: r.email, ...emailRelance(r.langue, relance, lienInscription(d.console, r.jeton, r.langue), arret) });
      parties += 1;
    } catch (err) {
      // Le journal ne porte ni l'adresse ni le jeton.
      journaliser('warn', 'inscription_relance_echec', { err, relance });
      if (refusDeLAdresse(err)) continue;
      if (err instanceof ResendError && err.status < 500) await d.demandes.liberer(r.id);
      break;
    }
  }
  return parties;
}
