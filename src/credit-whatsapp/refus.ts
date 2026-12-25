/**
 * LE REFUS D'UN ENVOI SUR LA LIGNE DE CRÉDIT, levé par la fabrique d'envoi AVANT tout appel à Meta (garde du Crédit
 * WhatsApp, `src/credit-whatsapp/garde.ts`).
 *
 * 🔴 Une classe à part, et pas un troisième motif de `NumeroBloqueError` : toutes les traductions de celle-ci sont
 * binaires (délié, sinon suspendu), un motif de plus y deviendrait « numéro suspendu » ou une pause jamais écrite.
 * Chaque chemin qui attrape `NumeroBloqueError` attrape aussi celle-ci (inventaire `tests/credit-whatsapp-inventaire.test.ts`).
 *
 * - `solde` (402) : le Crédit WhatsApp ne couvre pas ce message ; `manqueMicroEur` dit combien il manque.
 * - `ligne_inactive` (409) : le numéro est sur la ligne mais n'y est plus payé (option arrêtée), ou rien ne permet de
 *   chiffrer le message (aucune grille de Meta en vigueur) ; recharger n'y changerait rien. Le détail `place_manquante`
 *   (un numéro du compte au-delà des places payées de l'option, décision de Julien du 2026-11-03) garde ce motif et son
 *   code, et dit sa raison : une place de plus le libère.
 * - `budget` (402) : le budget mensuel des messages WhatsApp d'un numéro payé par carte chez Meta ne couvre pas ce message
 *   (plan docs/superpowers/plans/2026-12-15-budget-messages-meta.md). Ce n'est PAS une pause : une campagne s'arrête là,
 *   ses destinataires restants ne sont pas servis. Le détail `grille_absente` : aucune grille de Meta pour le chiffrer.
 *
 * Le message ne porte aucun identifiant : il s'inscrit sur le destinataire d'une campagne ou dans un journal.
 */
import type { CodeApi } from '../api/erreurs';

export type MotifRefusCredit = 'solde' | 'ligne_inactive' | 'budget';

/** Le code de l'API publique (`STATUT_PAR_CODE`), de Claude et de la console, une fois pour tous les chemins. */
export const CODE_REFUS_CREDIT = {
  solde: 'whatsapp_credit_exhausted',
  ligne_inactive: 'whatsapp_credit_line_inactive',
  budget: 'whatsapp_budget_reached',
} as const satisfies Record<MotifRefusCredit, CodeApi>;

export const MESSAGE_REFUS_CREDIT: Record<MotifRefusCredit, string> = {
  solde: 'Ligne de crédit épuisée : ce message n’est pas parti. Un administrateur peut recharger la ligne de crédit depuis Paramètres > Offre.',
  // Révision du 2026-11-04 (décision 4) : à l'arrêt de l'option, tout se gèle ; les deux façons de repartir.
  ligne_inactive: 'La ligne de crédit n’est pas active sur ce numéro : ce message n’est pas parti. Si votre option Ligne de crédit est arrêtée, reprenez-la depuis Paramètres > Offre, ou connectez votre numéro avec votre carte chez Meta.',
  budget: 'Budget mensuel des messages WhatsApp atteint : ce message n’est pas parti. Un administrateur peut relever le budget en le demandant à votre IA, sinon les envois reprennent le 1er du mois.',
};

/** Le statut HTTP de chaque motif : ce qui se règle en payant (recharger, relever son budget) est un 402. */
const STATUT_REFUS_CREDIT: Record<MotifRefusCredit, 402 | 409> = { solde: 402, ligne_inactive: 409, budget: 402 };

/** La raison d'un refus qu'un administrateur peut lever lui-même, ou qui ne se dit pas par son seul motif. */
export type DetailRefusCredit = 'place_manquante' | 'grille_absente';

export const MESSAGE_PLACE_MANQUANTE =
  'Ce numéro n’a pas de place dans l’option Ligne de crédit : ce message n’est pas parti. Un administrateur peut ajouter un numéro à l’option depuis Paramètres > Offre.';

export const MESSAGE_GRILLE_ABSENTE =
  'Messaging Me ne peut pas chiffrer ce message (les tarifs de Meta ne sont pas chargés) : il n’est pas parti, puisque votre budget mensuel des messages WhatsApp est actif. Écrivez au support.';

const MESSAGE_DU_DETAIL: Record<DetailRefusCredit, string> = {
  place_manquante: MESSAGE_PLACE_MANQUANTE,
  grille_absente: MESSAGE_GRILLE_ABSENTE,
};

export class CreditWhatsappRefus extends Error {
  readonly statusCode: 402 | 409;

  /**
   * `manqueMicroEur` : ce qui manque pour ce message ; `prixMicroEur` : son prix, commission comprise (la pause d'une
   * campagne ne s'écrit que si le solde est encore sous ce prix, `pauserCampagneCredit`). `detail` : la raison d'un refus
   * de la ligne quand elle se dit (une place manquante), le motif et le code restant les mêmes.
   */
  constructor(
    readonly motif: MotifRefusCredit,
    readonly manqueMicroEur: number | null = null,
    readonly prixMicroEur: number | null = null,
    readonly detail: DetailRefusCredit | null = null,
  ) {
    super(detail === null ? MESSAGE_REFUS_CREDIT[motif] : MESSAGE_DU_DETAIL[detail]);
    this.name = 'CreditWhatsappRefus';
    this.statusCode = STATUT_REFUS_CREDIT[motif];
  }

  get code(): CodeApi {
    return CODE_REFUS_CREDIT[this.motif];
  }
}

/**
 * Le refus du crédit levé au DÉMARRAGE d'un parcours (`runFrom`) APRÈS un effet du bloc (un e-mail, un appel d'API), alors
 * qu'aucun message WhatsApp n'est parti : il porte le refus d'origine. Une chaîne ferait croire à l'appelant que rien
 * n'est parti (la campagne passerait au destinataire suivant, effets compris, jusqu'à la porte de qualité), et le refus
 * ordinaire lui ferait rendre le contact à sa file, ou effacer son déclenchement, donc refaire ces effets à la reprise. La
 * campagne résout ce destinataire en échec et se met en pause (sur le budget, elle continue en écartant ses destinataires
 * WhatsApp) ; l'automation garde son tir.
 */
export class CreditWhatsappRefusApresEffets extends CreditWhatsappRefus {
  constructor(origine: CreditWhatsappRefus) {
    super(origine.motif, origine.manqueMicroEur, origine.prixMicroEur, origine.detail);
    this.name = 'CreditWhatsappRefusApresEffets';
  }
}
