import { z } from 'zod';
import { LIGNES_MAX, telephoneE164, valeurDeVariable, type LigneDeCommande, type LignesDeCommande } from '../shopify/donnees';
import type { DetailsCommande } from '../shopify/store.pg';
import { DONNEES_WOO, type AutomationWoo, type DonneeWoo } from '../../web/lib/partage/woocommerce-messages';

/**
 * UNE COMMANDE WOOCOMMERCE, LUE (plan 2026-12-06, lot 2, tâche 2) : le corps d'un webhook `order.created` ou
 * `order.updated`, ou une commande de la relecture (`GET /wc/v3/orders`), qui portent la même forme.
 *
 * 🔴 UN CORPS NON FIABLE : `safeParse`, et un champ secondaire illisible (une adresse, une ligne) est lu comme absent, jamais
 * la commande entière refusée. Seuls l'identifiant, le statut et le montant la rendent illisible.
 */

const texte = z.string().nullish().catch(null);
const objetOuAbsent = <T extends z.ZodType>(s: T) => z.preprocess((v) => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v : null), s);
const adresse = objetOuAbsent(z.object({ first_name: texte, last_name: texte, phone: texte, country: texte }).nullable());
const entier = z.number().int().nonnegative();

export const schemaCommandeWoo = z.object({
  id: z.number().int().positive(),
  // Un texte chez WooCommerce ; une extension de numérotation peut y mettre des lettres (« WC-123 »).
  number: z.union([z.string(), z.number()]).transform(String).nullish().catch(null),
  status: z.string().min(1).max(40),
  // La date de création : celle d'une commande « En cours » sans date de paiement (le paiement à la livraison).
  date_created_gmt: texte,
  date_paid_gmt: texte,
  date_completed_gmt: texte,
  // La marque de la relecture de sûreté : elle avance jusqu'à la dernière commande lue.
  date_modified_gmt: texte,
  total: z.string(),
  currency: texte,
  customer_id: entier.nullish().catch(null),
  billing: adresse,
  shipping: adresse,
  line_items: z.array(z.unknown()).nullish().catch(null),
  // La source de la commande (lot 3, la preuve par UTM) : WooCommerce 8.5 et au-delà la note ici.
  meta_data: z.array(z.unknown()).nullish().catch(null),
});
export type CommandeWoo = z.infer<typeof schemaCommandeWoo>;

export function lireCommandeWoo(corps: unknown): CommandeWoo | null {
  const c = schemaCommandeWoo.safeParse(corps);
  return c.success ? c.data : null;
}

/** Les statuts d'une commande PAYÉE : « En cours » et « Terminée ». « En attente » (virement, chèque) ne l'est pas encore. */
const STATUTS_PAYES: ReadonlySet<string> = new Set(['processing', 'completed']);

/**
 * Une date « GMT » de WooCommerce (`2026-12-06T14:00:00`, sans fuseau) en millisecondes, ou `null`. Lue en UTC : sans le
 * `Z`, `Date.parse` la lirait à l'heure du serveur.
 */
export function dateWoo(v: string | null | undefined): number | null {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(v)) return null;
  const t = Date.parse(`${v}Z`);
  return Number.isNaN(t) ? null : t;
}

/**
 * 🔴 LA DATE DE PAIEMENT D'UNE COMMANDE PAYÉE, ou `null` : `date_paid`, sinon, pour une commande « En cours » ou
 * « Terminée » qui n'en porte pas, sa date de CRÉATION. Mesuré à l'essai réel du lot 3 (2026-12-07, WooCommerce 11.3.1) :
 * une commande au paiement à la livraison passe « En cours » sans `date_paid`, que WooCommerce ne pose qu'au paiement
 * réel. Sans ce repli, elle ne recevait aucune confirmation, ce que la fiche d'aide promettait pour toute commande « En
 * cours ». La création, et jamais la dernière modification : une vieille commande retouchée ne paraît jamais fraîche.
 */
export function datePaiementWoo(c: CommandeWoo): number | null {
  return dateWoo(c.date_paid_gmt) ?? (STATUTS_PAYES.has(c.status) ? dateWoo(c.date_created_gmt) : null);
}

/**
 * Les automations que cette commande déclenche, avec l'instant de leur fait : payée (statut « En cours » ou « Terminée »,
 * datée par `datePaiementWoo`), expédiée (statut « Terminée », daté par sa date de fin, à défaut par son paiement). Un
 * produit numérique, payé et terminé au même instant, déclenche les deux.
 */
export function automationsDues(c: CommandeWoo): Array<{ automation: AutomationWoo; le: number }> {
  const dues: Array<{ automation: AutomationWoo; le: number }> = [];
  const payee = datePaiementWoo(c);
  if (payee !== null && STATUTS_PAYES.has(c.status)) dues.push({ automation: 'commande_payee', le: payee });
  const terminee = dateWoo(c.date_completed_gmt) ?? payee;
  if (c.status === 'completed' && terminee !== null) dues.push({ automation: 'commande_expediee', le: terminee });
  return dues;
}

/**
 * Le téléphone de la commande en E.164, ou `null` : la facturation (l'acheteur), puis la livraison, chacune au pays de SON
 * adresse ; un fixe est sauté (WhatsApp ne le porte pas, il échouerait en 131026).
 */
export function telephoneDeCommandeWoo(c: CommandeWoo): string | null {
  return telephoneE164([
    { brut: c.billing?.phone, pays: c.billing?.country },
    { brut: c.shipping?.phone, pays: c.shipping?.country },
  ], null, { sauterFixes: true });
}

/** Le numéro affiché : « #123 », comme le montre WooCommerce. */
const numeroAffiche = (c: CommandeWoo): string => `#${valeurDeVariable(c.number) ?? String(c.id)}`;

/** Le montant dans la devise de la commande, mis en forme dans la langue du message. */
export function montantWoo(c: CommandeWoo, langue: string): string | null {
  if (!/^\d+(\.\d+)?$/.test(c.total)) return null;
  const devise = typeof c.currency === 'string' && /^[A-Z]{3}$/.test(c.currency) ? c.currency : null;
  if (devise === null) return c.total;
  const locale = langue.toLowerCase().startsWith('fr') ? 'fr-FR' : 'en-GB';
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: devise }).format(Number(c.total));
  } catch {
    return `${c.total} ${devise}`;
  }
}

/** Les données de la commande, absentes quand elles ne se lisent pas (le prénom prend alors son mot de secours). */
export function valeursDeLaCommande(c: CommandeWoo, langue: string): Partial<Record<DonneeWoo, string>> {
  const brut: Record<DonneeWoo, string | null> = {
    first_name: valeurDeVariable(c.billing?.first_name) ?? valeurDeVariable(c.shipping?.first_name),
    order_number: numeroAffiche(c),
    order_total: montantWoo(c, langue),
  };
  const out: Partial<Record<DonneeWoo, string>> = {};
  for (const cle of DONNEES_WOO) {
    const v = valeurDeVariable(brut[cle]);
    if (v !== null) out[cle] = v;
  }
  return out;
}

const PREFIXE_UTM = '_wc_order_attribution_utm_';
const metaWoo = z.object({ key: z.string().max(200), value: z.unknown() });

/**
 * Les UTM de la visite qui a mené à la commande, tels que WooCommerce les note (lot 3, la preuve par UTM) : ses
 * métadonnées `_wc_order_attribution_utm_source`, `_medium` et `_campaign`, que l'API REST rend dans `meta_data` (mesuré
 * le 2026-12-07 sur WooCommerce 11.3.1). `null` sans aucune : une boutique d'avant la 8.5, ou qui n'en note pas. Une
 * entrée illisible est sautée ; c'est `modeleDesUtm` qui dit ensuite si ce sont les NÔTRES.
 */
export function utmDeCommandeWoo(c: CommandeWoo): { source: string | null; medium: string | null; campaign: string | null } | null {
  const lus = new Map<string, string>();
  for (const brute of c.meta_data ?? []) {
    const m = metaWoo.safeParse(brute);
    if (!m.success || !m.data.key.startsWith(PREFIXE_UTM) || typeof m.data.value !== 'string') continue;
    lus.set(m.data.key.slice(PREFIXE_UTM.length), m.data.value.slice(0, 512));
  }
  if (lus.size === 0) return null;
  return { source: lus.get('source') ?? null, medium: lus.get('medium') ?? null, campaign: lus.get('campaign') ?? null };
}

/** L'identifiant de la commande dans les tables communes (`shopify_commandes`) : préfixé, jamais confondu avec Shopify. */
export const idCommandeWoo = (c: Pick<CommandeWoo, 'id'>): string => `wc:${c.id}`;

const ligneWoo = z.object({
  id: z.number().int().positive(),
  product_id: entier.nullish().catch(null),
  variation_id: entier.nullish().catch(null),
  sku: texte,
  name: texte,
  quantity: z.number().int().min(1).max(100_000),
});

/** Les lignes de la commande, dans l'ordre, `LIGNES_MAX` au plus ; une ligne illisible est écartée, jamais la commande. */
export function lignesDeCommandeWoo(c: CommandeWoo): LignesDeCommande {
  const brutes = c.line_items ?? [];
  const vues = new Set<number>();
  const lignes: LigneDeCommande[] = [];
  for (const brute of brutes.slice(0, LIGNES_MAX)) {
    const l = ligneWoo.safeParse(brute);
    const titre = l.success ? l.data.name?.trim().slice(0, 200) ?? '' : '';
    if (!l.success || titre === '' || vues.has(l.data.id)) continue;
    vues.add(l.data.id);
    const id = (n: number | null | undefined): string | null => (typeof n === 'number' && n > 0 ? String(n) : null);
    lignes.push({
      ligneId: String(l.data.id), produitId: id(l.data.product_id), varianteId: id(l.data.variation_id),
      sku: l.data.sku?.trim().slice(0, 255) || null, titre, varianteTitre: null, quantite: l.data.quantity, carteCadeau: false,
    });
  }
  return { lignes, tronquees: brutes.length > LIGNES_MAX };
}

/** Le détail écrit avec la commande sur la fiche : sa date de paiement, son montant, ses lignes. */
export function detailsDeCommandeWoo(c: CommandeWoo, maintenant: number): DetailsCommande {
  const montant = /^\d+(\.\d+)?$/.test(c.total) ? c.total : null;
  return {
    payeeLe: new Date(datePaiementWoo(c) ?? maintenant),
    montant, devise: typeof c.currency === 'string' && /^[A-Z]{3}$/.test(c.currency) ? c.currency : null,
    test: false, lignes: lignesDeCommandeWoo(c),
  };
}
