import { randomUUID } from 'node:crypto';
import { creerClientStripe, creerSessionAbonnement, creerSessionPortail, programmerFinAbonnement, StripeError } from './client';
import { ecartDePrix } from './prix';
import type { DepsPaiement, StripeConfigure } from './paiement';
import { journaliser } from '../lib/journal';
import { refus, type Issue } from '../lib/issue';
import { TARIFS_HT, type Devise } from '../../web/lib/partage/devises';

/**
 * OUVRIR L'ABONNEMENT DU NUMÉRO FOURNI, ET SON PORTAIL (lot 3c, livraison B, spec
 * `docs/superpowers/specs/2026-10-06-lien-attente-abonnement-design.md`). Comme la recharge (`./paiement`), une route
 * de la console et un outil MCP n'en rendent qu'une ADRESSE : le paiement reste un geste humain sur la page de Stripe,
 * et seul le webhook signé enregistre l'abonnement et attribue le numéro.
 */

/** 3,50 € HT par mois (décision de Julien du 2026-10-06), taxe en sus. Les autres devises : `TARIFS_HT`. */
export const PRIX_NUMERO_HT_CENTIMES = TARIFS_HT.eur.numero.mois;

/** Les mêmes objets que la recharge, plus le prix du numéro et l'adresse de la console où Stripe renvoie. */
export interface DepsAbonnement extends DepsPaiement {
  /** L'identifiant Stripe du prix mensuel du numéro (`STRIPE_PRIX_NUMERO`). Vide = pas encore en vente. */
  prixNumero: string;
  /** L'adresse de la console (`APP_URL`). */
  urlConsole: string;
  /**
   * La devise où l'espace paie ses abonnements (`PgDevisesStore.lire`). Requise : un câblage qui l'oublierait prélèverait en
   * euros un client qui a lu son prix en livres.
   */
  deviseDe(tenantId: string): Promise<Devise>;
}

/**
 * D'où l'on vient, donc où Stripe renvoie : la page du lien de Claude Code, celle de la console, ou (lot 4, un
 * réabonnement demandé à Claude) une page publique qui dit « paiement reçu, retournez dans Claude ».
 */
export type RetourAbonnement = 'brancher' | 'console' | 'claude' | 'offre';
const PAGE: Readonly<Record<RetourAbonnement, string>> = { brancher: '/brancher', console: '/connecter-whatsapp', claude: '/paiement-recu', offre: '/offre' };

/** Ce que le portail et le client de l'espace lisent : le numéro (`DepsAbonnement`) et le Pro (`DepsPro`) le partagent. */
export type DepsPortail = Pick<DepsAbonnement, 'stripe' | 'clients' | 'payeurAutorise' | 'urlConsole' | 'deviseDe'>;

export const ABONNEMENT_INDISPONIBLE = refus(503, 'abonnement du numéro pas encore disponible', { code: 'abonnement_indisponible' });

export const page = (d: DepsPortail, retour: RetourAbonnement): string => `${d.urlConsole.trim().replace(/\/+$/, '')}${PAGE[retour]}`;

/** Le client Stripe de l'espace, créé à la première fois (le même que celui de la recharge, gardé par mode). */
export async function clientDeLEspace(d: DepsPortail, s: StripeConfigure, tenantId: string): Promise<string> {
  const existant = await d.clients.clientDe(tenantId, s.livemode);
  if (existant !== null) return existant;
  return d.clients.retenirClient(tenantId, s.livemode, await creerClientStripe(s.transport, { cle: s.cle, tenantId }));
}

/** Un refus de Stripe : son message au journal (il parle de NOTRE compte), un 422 lisible à l'appelant, jamais un 5xx. */
export function refusDeStripe(err: StripeError, tenantId: string, geste: string) {
  journaliser('error', 'stripe_abonnement_impossible', {
    tenantId, geste, operation: err.operation, status: err.status, type: err.type, code: err.code, err: err.message,
  });
  return refus(422, 'Le paiement n’a pas pu être préparé. Réessayez dans un instant ; si cela persiste, contactez-nous.',
    { code: 'paiement_impossible' });
}

/**
 * Ouvre la session Checkout de l'abonnement du numéro. `payeur` est l'utilisateur de la session, celui du lien, ou la
 * personne du jeton OAuth, jamais une valeur du corps. 🔴 Le prix configuré est relu chez Stripe AVANT tout : il doit
 * valoir celui de la grille dans la devise de l'espace, sinon rien n'est créé chez Stripe et le journal le dit.
 */
export async function ouvrirAbonnement(
  d: DepsAbonnement, tenantId: string, retour: RetourAbonnement, payeur: string,
): Promise<Issue<{ url: string }>> {
  const s = d.stripe;
  if (s === null || d.prixNumero === '') return ABONNEMENT_INDISPONIBLE;
  if (!(await d.payeurAutorise(payeur))) return ABONNEMENT_INDISPONIBLE;
  try {
    const devise = await d.deviseDe(tenantId);
    const ecart = await ecartDePrix(s, { prix: d.prixNumero, article: 'numero', periodicite: 'mois', devise });
    if (ecart !== null) {
      journaliser('error', 'stripe_prix_numero_incoherent', { tenantId, ...ecart });
      return refus(422,
        'L’abonnement du numéro est momentanément indisponible : son tarif est en cours de correction. Réessayez plus tard, ou contactez-nous.',
        { code: 'prix_incoherent' });
    }
    const session = await creerSessionAbonnement(s.transport, {
      cle: s.cle,
      tenantId,
      prix: d.prixNumero,
      devise,
      customerId: await clientDeLEspace(d, s, tenantId),
      urlSucces: `${page(d, retour)}?abonnement=recu`,
      urlAbandon: `${page(d, retour)}?abonnement=abandon`,
      idempotence: `abonnement-${tenantId}-${randomUUID()}`,
      produit: 'numero',
    });
    return { ok: true, valeur: { url: session.url } };
  } catch (err) {
    if (!(err instanceof StripeError)) throw err;
    return refusDeStripe(err, tenantId, 'abonnement');
  }
}

/** Le portail client de Stripe pour l'espace (carte, factures, résiliation). Sans client Stripe : rien à gérer. */
export async function ouvrirPortail(
  d: DepsPortail, tenantId: string, retour: RetourAbonnement, payeur: string,
): Promise<Issue<{ url: string }>> {
  const s = d.stripe;
  if (s === null) return ABONNEMENT_INDISPONIBLE;
  if (!(await d.payeurAutorise(payeur))) return ABONNEMENT_INDISPONIBLE;
  const client = await d.clients.clientDe(tenantId, s.livemode);
  if (client === null) return refus(409, 'Cet espace n’a aucun abonnement à gérer.', { code: 'aucun_abonnement' });
  try {
    return { ok: true, valeur: await creerSessionPortail(s.transport, { cle: s.cle, customerId: client, urlRetour: page(d, retour) }) };
  } catch (err) {
    if (!(err instanceof StripeError)) throw err;
    return refusDeStripe(err, tenantId, 'portail');
  }
}

/**
 * « Abandonner » d'un abonné (lot 4, livraison B) : la fin de l'abonnement programmée à la fin de la période payée.
 * Un refus (clé sans le droit d'écrire les abonnements, abonnement inconnu) est rendu, jamais levé : l'abandon se fait
 * quand même, et la route prévient Julien pour résilier à la main.
 */
export async function programmerFinDuNumero(d: DepsAbonnement, abonnementId: string): Promise<Issue<true>> {
  const s = d.stripe;
  if (s === null) return ABONNEMENT_INDISPONIBLE;
  try {
    await programmerFinAbonnement(s.transport, { cle: s.cle, abonnementId });
    return { ok: true, valeur: true };
  } catch (err) {
    if (!(err instanceof StripeError)) throw err;
    journaliser('error', 'stripe_fin_abonnement_impossible', {
      abonnementId, operation: err.operation, status: err.status, type: err.type, code: err.code, err: err.message,
    });
    return refus(422, 'La fin de l’abonnement n’a pas pu être programmée chez Stripe.', { code: 'fin_impossible' });
  }
}
