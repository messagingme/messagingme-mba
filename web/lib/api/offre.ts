import { ApiError, request } from '../http';
import { lireVueOffre, type VueOffre } from '../offre';

/**
 * L'OFFRE DE L'ESPACE (lot 6), `GET /tenants/:tenantId/offre`, lisible par tout membre.
 *
 * `null` = offre inconnue, donc TOUT RESTE OUVERT : une API plus ancienne n'a pas la route (404 ; Vercel publie la
 * console au push, avant le déploiement de l'API), ou la réponse est illisible. Toute autre erreur remonte : la coquille
 * la traite aussi comme une offre inconnue, sans la garder en mémoire.
 */
export async function lireOffre(tenantId: string): Promise<VueOffre | null> {
  try {
    return lireVueOffre(await request<unknown>(`/tenants/${tenantId}/offre`));
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

/**
 * Ouvre le paiement du Pro (lot 6, B1) et rend l'adresse de Stripe où la console redirige ; `portail: true` pour un espace
 * déjà Pro (l'adresse est alors celle du portail). Le corps ne porte que la périodicité, jamais un prix.
 */
export function payerPro(
  tenantId: string, periodicite: 'mois' | 'an', formule: 'pro' | 'solo' = 'pro',
): Promise<{ url: string; portail: boolean; montee?: { enAttente: boolean }; descenteLe?: string }> {
  // La formule (spec Solo) : `pro` n'est pas envoyée, pour qu'une API d'avant le Solo (corps strict) l'accepte encore.
  const corps = formule === 'pro' ? { periodicite } : { periodicite, formule };
  return request(`/tenants/${tenantId}/offre/paiement`, { method: 'POST', body: JSON.stringify(corps) });
}

/**
 * Ouvre l'essai gratuit sans carte d'une formule (2026-12-17) : rien à payer, aucune page de Stripe. 409 quand l'espace a
 * déjà eu son essai ou une formule payée ; la console ne l'appelle que sur une API qui le sert (`essaiOffert`).
 */
export function demarrerEssai(tenantId: string, formule: 'pro' | 'solo'): Promise<{ formule: 'pro' | 'solo'; finLe: string | null; nouveau: boolean }> {
  return request(`/tenants/${tenantId}/offre/essai`, { method: 'POST', body: JSON.stringify({ formule }) });
}

/**
 * Le retour en Free dans le tunnel (2026-12-18) : l'essai EN ATTENTE du numéro s'efface, sans être consommé. 409
 * `essai_demarre` une fois le numéro connecté.
 */
export function abandonnerEssai(tenantId: string): Promise<{ abandonne: boolean }> {
  return request(`/tenants/${tenantId}/offre/essai`, { method: 'DELETE' });
}

/** Le portail de Stripe de l'espace : carte, factures, passage du mensuel à l'annuel, résiliation. */
export function portailPro(tenantId: string): Promise<{ url: string }> {
  return request(`/tenants/${tenantId}/offre/portail`, { method: 'POST', body: '{}' });
}

/**
 * Porte les sièges du Pro de `depuis` (ce que l'écran a lu) à `cible`, un siège à la fois (spec offres v2, livraison 7) : un
 * ajout facture le prorata sur la carte du Pro et ne s'applique que s'il est payé (sinon un 402 `paiement_siege_incomplet`
 * avec la facture à régler) ; un retrait ne rembourse rien ; une vue périmée est refusée (409 `sieges_changes`). Rend les
 * sièges que Stripe a appliqués. ⚠️ L'écran oublie ensuite l'offre mémorisée (`oublierOffre`) : la limite a changé, et
 * l'importer ici ferait une boucle (`use-offre` importe ce module).
 */
export function changerSieges(tenantId: string, depuis: number, cible: number): Promise<{ sieges: number }> {
  return request(`/tenants/${tenantId}/offre/sieges`, { method: 'POST', body: JSON.stringify({ depuis, cible }) });
}

/**
 * Porte les packs de contacts du Pro ou du Business de `depuis` (ce que l'écran a lu) à `cible`, un pack à la fois
 * (2026-11-24, 2026-11-26) : un ajout facture le prorata sur la carte de l'abonnement et ne s'applique que s'il est payé
 * (sinon un 402 `paiement_pack_contacts_incomplet` avec la facture à régler) ; un retrait ne rembourse rien et est refusé
 * tant que les contacts comptés ne tiennent pas (409 `contacts_en_trop`). Rend les packs que Stripe a appliqués, ou, pour le
 * premier pack d'un Business, l'adresse de la page de paiement de Stripe (`url`).
 */
export function changerPacksContacts(tenantId: string, depuis: number, cible: number): Promise<{ packs: number } | { url: string }> {
  return request(`/tenants/${tenantId}/offre/packs-contacts`, { method: 'POST', body: JSON.stringify({ depuis, cible }) });
}

/**
 * L'option « le plus ancien laisse sa place » (lot 2 du 2026-11-24) : sa valeur, et si l'offre de l'espace la permet
 * (Business et Entreprise). Une API qui ne connaît pas la route rend 404 : la section ne s'affiche pas.
 */
export function lireRemplacementContacts(tenantId: string): Promise<{ actif: boolean; possible: boolean }> {
  return request(`/tenants/${tenantId}/settings/contacts-remplacer-anciens`);
}
export function reglerRemplacementContacts(tenantId: string, actif: boolean): Promise<{ actif: boolean }> {
  return request(`/tenants/${tenantId}/settings/contacts-remplacer-anciens`, { method: 'PATCH', body: JSON.stringify({ actif }) });
}

/**
 * La règle « effacer les contacts sans message depuis X jours » (2026-12-07) : X (`null` = éteinte), si l'offre de l'espace
 * la permet (Business et Entreprise) et son plus grand X, la conservation des conversations. Avec `jours`, `aEffacer` : le
 * nombre de contacts qui partiraient au passage suivant. Une API qui ne connaît pas la route rend 404 : la section ne
 * s'affiche pas.
 */
export interface EtatContactsInactifs { jours: number | null; possible: boolean; max: number; aEffacer?: number }
export function lireContactsInactifs(tenantId: string, jours?: number): Promise<EtatContactsInactifs> {
  return request(`/tenants/${tenantId}/settings/contacts-inactifs${jours === undefined ? '' : `?jours=${jours}`}`);
}
export function reglerContactsInactifs(tenantId: string, jours: number | null): Promise<{ jours: number | null }> {
  return request(`/tenants/${tenantId}/settings/contacts-inactifs`, { method: 'PATCH', body: JSON.stringify({ jours }) });
}

/** Rendre le numéro fourni à la fin du Pro, ou revenir sur ce choix (lot 6, B2b). */
export function rendreNumero(tenantId: string, rendre: boolean): Promise<{ rendreNumero: boolean }> {
  return request(`/tenants/${tenantId}/offre/numero`, { method: 'PUT', body: JSON.stringify({ rendre }) });
}

/**
 * Résilier le Pro à la fin de sa période (ou de son essai), ou annuler cette résiliation (2026-10-26). Rend la fin prévue
 * que Stripe dit après le changement ; l'écran relit ensuite la vue (`relireOffre`).
 */
export function resilierPro(tenantId: string, resilier: boolean): Promise<{ finPrevueLe: string | null }> {
  return request(`/tenants/${tenantId}/offre/resiliation`, { method: 'POST', body: JSON.stringify({ resilier }) });
}

/**
 * Démarrer la formule Pro avant la fin de l'essai (révision du Crédit WhatsApp, 2026-11-04, décision 6) : Stripe prélève
 * tout de suite la carte prise au début de l'essai. `paye` : la facture relue payée ; faux pour un prélèvement différé
 * (SEPA), que l'écran n'annonce pas comme fait. Une API d'avant ce champ ne l'envoie pas : lu vrai, elle n'annonçait que
 * les paiements faits. Un refus (carte refusée 402, résiliation programmée 409) remonte avec le message du serveur.
 */
export async function demarrerPro(tenantId: string): Promise<{ paye: boolean }> {
  const r = await request<{ paye?: unknown } | null>(`/tenants/${tenantId}/offre/pro/demarrer`, { method: 'POST', body: '{}' });
  return { paye: r?.paye !== false };
}

export type StatutFacture = 'payee' | 'a_regler' | 'impayee' | 'annulee';
/** Ce que la facture vend ; une valeur inconnue (API plus récente) se lit `autre`, avec le libellé de Stripe. */
export type ObjetFacture = 'pro' | 'numero' | 'option_ligne_credit' | 'recharge_ligne_credit' | 'recharge_credit_ia' | 'agence' | 'autre';
const OBJETS_FACTURE: readonly string[] = ['pro', 'numero', 'option_ligne_credit', 'recharge_ligne_credit', 'recharge_credit_ia', 'agence'];

/** Une facture de l'espace, telle que le serveur la rend (`src/stripe/gestion-pro.ts`). Les adresses sont `https`. */
export interface FactureEspace {
  id: string;
  numero: string | null;
  le: string;
  objet: ObjetFacture;
  /** Une agence : ce que cette facture paie, et pour quel client. */
  vente: { objet: string; formule: string | null; client: string | null } | null;
  libelle: string | null;
  totalCentimes: number;
  /** Hors taxe ; `null` : une API plus ancienne, ou Stripe ne le dit pas. */
  totalHtCentimes: number | null;
  devise: string;
  statut: StatutFacture;
  urlPage: string | null;
  urlPdf: string | null;
}

const STATUTS_FACTURE: readonly string[] = ['payee', 'a_regler', 'impayee', 'annulee'];
const httpsOuNul = (v: unknown): string | null => (typeof v === 'string' && v.startsWith('https://') ? v : null);

/**
 * Les factures de l'espace (2026-10-26). `null` : une API plus ancienne (404) ou Stripe pas configuré (503), rien à
 * montrer. Une facture illisible est écartée ; une adresse qui n'est pas `https` n'est jamais gardée (l'écran y enverrait
 * un onglet). Toute autre erreur remonte, avec le message du serveur.
 */
export async function lireFactures(tenantId: string): Promise<{ factures: FactureEspace[]; plusSurStripe: boolean } | null> {
  let r: { factures?: unknown; plusSurStripe?: unknown };
  try {
    r = await request<{ factures?: unknown; plusSurStripe?: unknown }>(`/tenants/${tenantId}/offre/factures`);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 503)) return null;
    throw err;
  }
  if (!Array.isArray(r.factures)) return null;
  const factures = r.factures.flatMap((f: unknown): FactureEspace[] => {
    if (typeof f !== 'object' || f === null) return [];
    const o = f as Record<string, unknown>;
    if (typeof o.id !== 'string' || typeof o.le !== 'string' || typeof o.totalCentimes !== 'number' || typeof o.devise !== 'string') return [];
    if (typeof o.statut !== 'string' || !STATUTS_FACTURE.includes(o.statut)) return [];
    const objet = typeof o.objet === 'string' && OBJETS_FACTURE.includes(o.objet) ? o.objet as ObjetFacture : 'autre';
    const v = typeof o.vente === 'object' && o.vente !== null ? o.vente as Record<string, unknown> : null;
    const texte = (x: unknown): string | null => (typeof x === 'string' ? x : null);
    return [{
      id: o.id, numero: typeof o.numero === 'string' ? o.numero : null, le: o.le, objet,
      vente: v !== null && typeof v.objet === 'string' ? { objet: v.objet, formule: texte(v.formule), client: texte(v.client) } : null,
      libelle: typeof o.libelle === 'string' ? o.libelle : null, totalCentimes: o.totalCentimes,
      totalHtCentimes: typeof o.totalHtCentimes === 'number' ? o.totalHtCentimes : null, devise: o.devise,
      statut: o.statut as StatutFacture, urlPage: httpsOuNul(o.urlPage), urlPdf: httpsOuNul(o.urlPdf),
    }];
  });
  return { factures, plusSurStripe: r.plusSurStripe === true };
}

/** Le tarif réel du Pro, lu sur son abonnement chez Stripe (`src/stripe/gestion-pro.ts`, `tarifDuPro`). */
export interface TarifPro {
  proHtCentimes: number | null;
  siegeHtCentimes: number | null;
  remise: boolean;
}

const entierOuNul = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);

/**
 * Le tarif réel du Pro de l'espace (2026-10-26). `null` pour toute réponse qui n'en est pas un (API plus ancienne, pas de
 * Pro en cours, Stripe pas configuré) : la carte garde alors le prix de la grille. Une autre erreur remonte.
 */
export async function lireTarifPro(tenantId: string): Promise<TarifPro | null> {
  let r: Record<string, unknown>;
  try {
    r = await request<Record<string, unknown>>(`/tenants/${tenantId}/offre/tarif`);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 409 || err.status === 503)) return null;
    throw err;
  }
  if (typeof r !== 'object' || r === null || typeof r.remise !== 'boolean') return null;
  return { proHtCentimes: entierOuNul(r.proHtCentimes), siegeHtCentimes: entierOuNul(r.siegeHtCentimes), remise: r.remise };
}
