import { journaliser } from '../lib/journal';
import { messageDe } from '../lib/erreur';
import type { IssueFinDeDroitOption } from '../stripe/option-credit-whatsapp';

/**
 * LA LIGNE DE CRÉDIT D'UN ESSAI PRO TERMINÉ SANS PAIEMENT (2026-12-18, relecture du lot A de l'essai sans carte). La
 * ligne de crédit se prend pendant l'essai de la formule Pro (décision de Julien du 2026-12-17) ; l'essai fini sans
 * paiement, l'espace est en formule Free et plus aucune offre n'y donne droit. Aucun événement de Stripe ne le dit :
 * l'essai sans carte vit chez nous, rien ne finit chez lui. L'API cherche donc ces espaces et leur applique LA fin de droit
 * ordinaire (`finDeDroitOption`, cas `fin_de_droit`) : l'option résiliée chez Stripe sans remboursement du mois entamé,
 * ses lignes arrêtées, l'alerte. Dans l'API et pas dans le worker : c'est elle qui a Stripe et la fin de droit.
 *
 * Rejouable sans garde de plus : la fin de droit écrit la fin de l'option même quand Stripe ne confirme pas (elle alerte
 * alors, « à résilier à la main »), donc un espace traité ne revient pas au passage suivant.
 */
export interface DepsFinEssaiOption {
  /** `PgEssaisStore.finisAvecOption` : les espaces sortis d'un essai Pro sans carte, sans droit, leur option encore vivante. */
  lister(max: number): Promise<string[]>;
  /** `finDeDroitOption(…, tenantId, 'fin_de_droit')`. */
  finDeDroit(tenantId: string): Promise<IssueFinDeDroitOption>;
}

export type BilanFinEssaiOption = Record<IssueFinDeDroitOption | 'echec', number>;

/** Un passage : au plus `max` espaces. Une fin de droit qui lève se compte et se journalise, les suivantes passent. */
export async function finirLesOptionsDesEssais(d: DepsFinEssaiOption, max = 20): Promise<BilanFinEssaiOption> {
  const bilan: BilanFinEssaiOption = { resiliee: 0, a_verifier: 0, garde_son_droit: 0, sans_option: 0, en_cours: 0, echec: 0 };
  for (const tenantId of await d.lister(max)) {
    try {
      const issue = await d.finDeDroit(tenantId);
      bilan[issue] += 1;
      journaliser('info', 'essai_option_fin_de_droit', { tenantId, issue });
    } catch (err) {
      bilan.echec += 1;
      journaliser('error', 'essai_option_fin_de_droit_echec', { tenantId, err: messageDe(err) });
    }
  }
  return bilan;
}
