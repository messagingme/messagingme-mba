import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { creerClientStripe, creerSessionCheckout, lirePrixStripe, StripeError, type TransportStripe } from './client';
import { definitionOffre, OFFRES_RECHARGE, type OffreRecharge } from './offres';
import { journaliser } from '../lib/journal';
import { refus, type Issue } from '../lib/issue';

/**
 * OUVRIR LE PAIEMENT D'UNE RECHARGE DU CRÉDIT IA (lot 8a, `docs/superpowers/plans/2026-10-03-mcp-agent-ia.md`).
 *
 * 🔴 UNE SEULE VÉRITÉ, DEUX PORTES. La route de la console (`POST /credit/paiement`, `src/http/credit-stripe.ts`) et
 * l'outil MCP `buy_credit` appellent `ouvrirPaiement` : mêmes offres fermées, même prix relu chez Stripe, même règle du
 * mode test. L'une comme l'autre ne rendent qu'une ADRESSE : le paiement reste un geste humain sur la page de Stripe,
 * et seul le webhook signé crédite.
 */

/** Stripe configuré sur cette instance. `null` = recharge pas encore disponible (503). */
export interface StripeConfigure {
  /** La clé secrète (restreinte). Jamais journalisée, jamais rendue. */
  cle: string;
  /** Le mode de la clé : le client Stripe d'un espace est gardé par mode (migration 0191). */
  livemode: boolean;
  /** L'identifiant Stripe du prix de chaque offre. Vide = cette offre n'est pas encore en vente. */
  prix: Readonly<Record<OffreRecharge, string>>;
  transport: TransportStripe;
  /** L'adresse de la page Crédit IA de la console, où Stripe renvoie un paiement ouvert depuis la console. */
  pageCredit: string;
  /** La page Facturation d'une agence, où revient sa recharge. */
  pageAgence: string;
  /**
   * L'adresse de la page publique « paiement reçu » (`/paiement-recu`), où Stripe renvoie un paiement ouvert depuis Claude
   * (`buy_credit`) : la page Crédit IA est fermée à la Free (spec offres v2), qui ne paie que par là.
   */
  pageClaude: string;
}

/** D'où le paiement est ouvert : il revient au même endroit. */
export type RetourPaiement = 'console' | 'claude';

/** Le câblage passe les MÊMES objets à la console et au MCP. */
export interface DepsPaiement {
  stripe: StripeConfigure | null;
  clients: {
    clientDe(tenantId: string, livemode: boolean): Promise<string | null>;
    retenirClient(tenantId: string, livemode: boolean, customerId: string): Promise<string>;
  };
  /**
   * Ce compte peut-il ouvrir un paiement ? Toujours oui en live. 🔴 En mode test, seul un exploitant : une carte de
   * test créditerait sinon de vrais euros de modèle à n'importe quel client, le temps des essais. La même règle
   * ouvre les factures.
   */
  payeurAutorise(userId: string): Promise<boolean>;
}

/** L'achat du Crédit IA : le paiement, plus la question qu'il est seul à poser. */
export interface DepsAchatCreditIa extends DepsPaiement {
  /**
   * L'espace est-il une Entreprise, dont le Crédit IA est illimité et facturé au contrat (décision du 2026-11-02,
   * `PgAccesCreditIaStore.illimite`) ? Elle n'a rien à acheter. Requis : oublié, une Entreprise paierait un crédit
   * qu'elle n'use jamais (son solde ne bouge pas).
   */
  creditIllimite(tenantId: string): Promise<boolean>;
  /**
   * L'espace est-il une agence ? Son crédit paie ses clients (0389) : elle le charge du montant qu'elle veut. 🔴 Aucun code promo chez
   * elle : un crédit offert y paierait de vraies formules.
   */
  estAgence(tenantId: string): Promise<boolean>;
}

/** Une Entreprise n'achète pas de Crédit IA : il est illimité, facturé selon son contrat. */
export const CREDIT_IA_ILLIMITE = refus(409,
  'Votre offre Entreprise comprend un Crédit IA illimité, facturé selon votre contrat : il n’y a rien à acheter.',
  { code: 'credit_ia_illimite' });

/** Le corps ne porte qu'une offre, jamais un montant ni un prix. Exporté : l'outil MCP annonce les offres d'ici. */
export const saisieDePaiement = z.object({ offre: z.enum(OFFRES_RECHARGE) });

/** Le montant libre d'une agence, en euros HT, par tranches de la plus petite offre : le prix encaissé reste celui de Stripe. */
const TRANCHE = 'refill_5';
const TRANCHE_EUROS = definitionOffre(TRANCHE).htCentimes / 100;
export const RECHARGE_AGENCE_MAX_EUROS = 5_000;
const saisieLibre = z.object({ euros: z.number().int().positive().max(RECHARGE_AGENCE_MAX_EUROS).multipleOf(TRANCHE_EUROS) });

/** Le même refus pour « pas configuré » et « pas encore ouvert à ce compte » : l'écran dit la même chose. */
export const RECHARGE_INDISPONIBLE = refus(503, 'recharge pas encore disponible', { code: 'recharge_indisponible' });

/**
 * Ce qu'une ouverture rend : l'adresse de la session Checkout, et le montant HORS TAXE de l'offre. ⚠️ Pas de TTC : la
 * taxe est calculée par Stripe Tax sur la page de paiement, selon le pays et le numéro de TVA que le payeur y saisit
 * (autoliquidation possible), donc aucun montant TTC n'est connu avant qu'il paie.
 */
export interface PaiementOuvert {
  url: string;
  htCentimes: number;
}

/**
 * Ouvre une session Checkout pour une offre. `payeur` est l'utilisateur de la session (console) ou la personne du
 * jeton (MCP), jamais une valeur du corps ; vide, il n'est autorisé qu'en live. Toute erreur de Stripe devient un
 * refus 422 : son message part au journal, pas à l'appelant (il parle de NOTRE compte, et peut citer la fin de la clé).
 */
export async function ouvrirPaiement(
  deps: DepsAchatCreditIa, tenantId: string, corps: unknown, payeur: string, retour: RetourPaiement,
): Promise<Issue<PaiementOuvert>> {
  const agence = await deps.estAgence(tenantId);
  const libre = agence ? saisieLibre.safeParse(corps ?? {}) : null;
  const lu = saisieDePaiement.safeParse(corps ?? {});
  if (libre?.success !== true && !lu.success) {
    return agence ? refus(400, `Choisissez un montant par tranches de ${TRANCHE_EUROS} €, ${RECHARGE_AGENCE_MAX_EUROS.toLocaleString('fr-FR')} € au plus.`, { code: 'montant_invalide' })
      : refus(400, `offre inconnue (${OFFRES_RECHARGE.join(', ')})`);
  }
  const offre = lu.success ? lu.data.offre : TRANCHE;
  const quantite = libre?.success === true ? libre.data.euros / TRANCHE_EUROS : undefined;
  // Avant Stripe : une Entreprise n'a rien à acheter, aucune session ne s'ouvre pour elle.
  if (await deps.creditIllimite(tenantId)) return CREDIT_IA_ILLIMITE;
  const s = deps.stripe;
  if (s === null || s.prix[offre] === '') return RECHARGE_INDISPONIBLE;
  if (!(await deps.payeurAutorise(payeur))) return RECHARGE_INDISPONIBLE;

  try {
    // 🔴 LE PRIX CONFIGURÉ EST RELU CHEZ STRIPE, AVANT TOUT (relecture du 2026-09-29). Le webhook ne crédite un
    // paiement que s'il a encaissé, en euros, le HT de l'offre : un prix mal configuré (un identifiant interverti
    // entre les deux offres, un prix en dollars, un montant faux) laissait payer le client, puis refusait de le
    // créditer. On refuse donc AVANT le paiement, sans rien créer chez Stripe, et on le dit au journal.
    // Le prix doit aussi être HORS TAXE (`exclusive`) : taxe incluse ou non précisée, la TVA serait prise dans le prix,
    // et le crédit, dérivé du HT, dépasserait ce qui a été encaissé hors taxe (relecture du 2026-10-22).
    const attendu = definitionOffre(offre).htCentimes;
    const prix = await lirePrixStripe(s.transport, { cle: s.cle, prix: s.prix[offre] });
    if (prix.montantCentimes !== attendu || prix.devise !== 'eur' || prix.taxe !== 'exclusive') {
      journaliser('error', 'stripe_prix_incoherent', {
        tenantId, offre, prix: s.prix[offre], attenduCentimes: attendu, luCentimes: prix.montantCentimes, devise: prix.devise, taxe: prix.taxe,
      });
      return refus(422,
        'La recharge est momentanément indisponible : son tarif est en cours de correction. Réessayez plus tard, ou contactez-nous.',
        { code: 'prix_incoherent' });
    }

    let client = await deps.clients.clientDe(tenantId, s.livemode);
    if (client === null) {
      const cree = await creerClientStripe(s.transport, { cle: s.cle, tenantId });
      client = await deps.clients.retenirClient(tenantId, s.livemode, cree);
    }
    const session = await creerSessionCheckout(s.transport, {
      cle: s.cle,
      tenantId,
      offre,
      prix: s.prix[offre],
      customerId: client,
      urlSucces: retour === 'claude' ? `${s.pageClaude}?produit=credit` : `${agence ? s.pageAgence : s.pageCredit}?paiement=recu`,
      urlAbandon: retour === 'claude' ? `${s.pageClaude}?produit=credit&abonnement=abandon` : `${agence ? s.pageAgence : s.pageCredit}?paiement=abandon`,
      ...(quantite === undefined ? {} : { quantite }),
      ...(agence ? { codesPromo: false, description: 'Crédit prépayé de votre agence : les formules de vos clients, vos options et l’IA.' } : {}),
      idempotence: `session-${tenantId}-${randomUUID()}`,
    });
    return { ok: true, valeur: { url: session.url, htCentimes: attendu * (quantite ?? 1) } };
  } catch (err) {
    if (!(err instanceof StripeError)) throw err;
    // 🔴 4xx et jamais 5xx : Cloudflare remplacerait le corps. Le message de Stripe (Stripe Tax pas activé, prix
    // archivé...) part dans le journal et pas à l'appelant : il parle de NOTRE compte, et un message d'erreur
    // d'authentification de Stripe cite la fin de la clé.
    journaliser('error', 'stripe_paiement_impossible', {
      tenantId, offre, operation: err.operation, status: err.status, type: err.type, code: err.code, err: err.message,
    });
    return refus(422, 'Le paiement n’a pas pu être préparé. Réessayez dans un instant ; si cela persiste, contactez-nous.',
      { code: 'paiement_impossible' });
  }
}
