import type { BulkTarget } from '../crm/contact-store.pg';
import { filtersActive, filtresQuiSelectionnent, type ContactFilters } from '../../web/lib/partage/contact-filters';
import { parseBulkTarget } from '../http/contacts';
import { estUuid } from '../http/scope';
import { CLES_FILTRABLES, estCleFiltrable, operateursDuChamp } from '../crm/filtre-fiche';
import { champFiche } from '../crm/champs-fiche';
import { FiltreContactInvalide, MAX_FIELD_FILTERS, MAX_FIELD_KEY, MAX_FIELD_VALUE, MAX_TAGS, lireSegment } from '../crm/contact-filters';
import { canonicalizeFieldValue } from '../crm/fields';
import type { UserFieldType } from '../crm/types';
import { LONGUEUR_MAX_ETIQUETTE } from '../crm/poser-etiquette';
import { prefixeE164 } from '../crm/phone';
import { MAX_NOM_SEGMENT, type SegmentEnregistre } from '../crm/segments-enregistres.pg';
import { relireFiltres } from '../http/segments-enregistres';
import { CONTACT_FIELD_OPS, OPERATEURS_FICHE_SEULS } from '../../web/lib/partage/contact-filters';
import { NIVEAUX_RISQUE } from '../../web/lib/partage/risque';
import { SOCLE_FIELDS } from '../../web/lib/partage/champs';
import { corpsRefusFonction } from '../offres/refus';
import type { Fonction } from '../offres/offres';
import type { ProprieteEntree } from './outils';
import { RefusOutil } from './saisie';
import { BORNES_SEGMENTS, CLES_SEGMENT, MOTIF_ID_COLLECTION, MOTIF_ID_KLAVIYO, OP_SEGMENT, type CleSegment, RAPPORTS_ANALYSE_COMMANDE, estCleSegment,
  type AchatsVises, type CollectionsVisees, type EtiquettesShopifyVisees, type PlageSurJours, type ProduitVise, type Reassort,
  type SegmentsKlaviyoVises, type SegmentsShopifyVises,
} from '../../web/lib/partage/segments';
import type { SuiviSegments } from '../crm/segments';

/**
 * LA CIBLE D'UN OUTIL DE CAMPAGNE (plan « Campagnes depuis Claude », tâche 4) : les contacts que l'assistant désigne,
 * par étiquettes, consentement, critères de segment (commandes Shopify, dépense, dernière commande, activité, pays :
 * `lireSegmentsMcp`, spec du 2026-10-31) et, en Entreprise, champs de la dernière analyse ; ou par identifiants de
 * contacts ou de conversations. 🔴 Elle passe par `parseBulkTarget`, l'analyseur du mini-CRM et de la création de campagne : un second
 * analyseur ferait viser à l'assistant autre chose que ce que la console montre. Ce module n'ajoute que ce qui précède
 * cet analyseur, et le durcit sur trois points qu'un modèle rencontre et pas un écran :
 * - une cible sans critère est REFUSÉE (la console appelle « tous les contacts » une cible vide, et une campagne
 *   construite dessus partirait à tout l'espace) ;
 * - ce qui dépasse un plafond est refusé, jamais tronqué (un filtre jeté élargit l'audience) ;
 * - l'analyse exige la fonction `analyse_avancee` (l'Entreprise), avec le lien de l'offre.
 * Les critères de base du mini-CRM (B10, livraison 5b) : l'exclusion d'étiquettes, le préfixe et les chiffres du numéro,
 * le nom, les injoignables, le risque et les champs personnalisés. 🔴 Là où `buildContactFilters` JETTE une valeur mal
 * formée (une étiquette vide, une joignabilité inconnue, un opérateur de champ inconnu qui retombe sur `eq`), la cible la
 * REFUSE : une exclusion jetée élargit l'audience. Une exclusion SEULE est refusée aussi (elle viserait presque tout
 * l'espace, comme « n'a pas acheté » seul), une étiquette d'exclusion doit exister dans l'espace (mal orthographiée, elle
 * n'exclurait personne), et un champ aussi (sur une clé inconnue, « vide » viserait tout le monde).
 * Un segment enregistré (B10, livraison 7g-5) : `saved_segment`, seul, relu par la route (`relireFiltres`), ses critères
 * rejoués par cette même lecture, entière (`criteresDesFiltres`, le chemin inverse), pour ses seuls refus ; s'appliquent
 * ensuite ses filtres stockés, comme dans la console.
 */

/** Identifiants par appel : de quoi étiqueter les contacts de quelques centaines de conversations par passage (spec, choix 7). */
export const MAX_IDENTIFIANTS_CIBLE = 500;
/**
 * Fiches décochées par appel (lot « parité du lot 1 », point 1) : la console envoie `{ filters, excludeIds }` quand on coche
 * tout ce qui correspond puis qu'on en décoche quelques-unes. Cinq mille identifiants pèsent environ 200 Ko, loin du plafond
 * d'un appel MCP ; au-delà, c'est une autre audience, qui se dit par critères.
 */
export const MAX_EXCLUSIONS_CIBLE = 5_000;

export interface DepsCibleMcp {
  inbox: {
    /** Les fiches des conversations désignées, DANS l'espace : une conversation d'un autre espace ne rend rien. */
    contactIdsDesConversations(tenantId: string, conversationIds: string[]): Promise<string[]>;
  };
  contacts: {
    /** Les identifiants d'une cible, DANS l'espace : un contact d'un autre espace ne rend rien. */
    contactIdsForTarget(tenantId: string, target: BulkTarget, limite?: number): Promise<string[]>;
    /** La boutique de l'espace : sans elle, un critère de commande est refusé. */
    suiviSegments(tenantId: string): Promise<SuiviSegments>;
    /** Parmi ces étiquettes, celles que l'espace ne connaît pas (ni déclarées, ni portées) : une exclusion inconnue est refusée. */
    etiquettesInconnues(tenantId: string, noms: string[]): Promise<string[]>;
  };
  /** Les champs personnalisés déclarés (B10, livraison 5b) : un filtre `fields` sur une clé inconnue est refusé, et la valeur
   *  comparée prend la forme du stockage de son type. */
  champs: { list(tenantId: string): Promise<ReadonlyArray<{ key: string; type: UserFieldType }>> };
  /** Les segments enregistrés de l'espace (B10, livraison 7g-5) : le MÊME dépôt que leur route, pour `saved_segment`. */
  segmentsEnregistres: { lister(tenantId: string): Promise<SegmentEnregistre[]> };
}

/** Les critères qui ne font qu'exclure : seuls, ils viseraient presque tout l'espace (B10, livraison 5b). Un filtre de
 *  `fields` en `not_contains` exclut aussi : il est retiré de la sélection de la même façon. `empty` sélectionne, lui :
 *  « les contacts sans ville » est une cible, que le compte montre avant toute campagne. */
const EXCLUSIONS = ['tags_exclude', 'exclude_unreachable'] as const;
/** Les opérateurs d'un champ personnalisé qui comparent une valeur : sans elle, `contains` viserait tout le monde. */
const OPERATEURS_A_VALEUR: ReadonlySet<string> = new Set(['eq', 'contains', 'not_contains']);

const OPERATEURS_ANALYSE = [...OPERATEURS_FICHE_SEULS, 'empty', 'not_empty'];

/** Ce que chaque champ d'analyse accepte, DÉRIVÉ des champs de la fiche : jamais une liste recopiée. */
const AIDE_ANALYSE = CLES_FILTRABLES.map((cle) => {
  const champ = champFiche(cle)!;
  const valeurs = champ.type.nature === 'choix' ? ` (values: ${champ.type.valeurs.join(', ')})` : champ.type.nature === 'note' ? ' (value 0 to 10)' : champ.type.nature === 'date' ? ' (value: a number of days)' : '';
  return `${cle}: ${operateursDuChamp(champ).join('/')}${valeurs}`;
}).join('; ');

const {
  joursMax, commandesMax, depenseMax, paysMax, produitsMax, skuMax, collectionsMax, etiquettesShopifyMax, etiquetteShopifyMax, segmentsShopifyMax,
} = BORNES_SEGMENTS;
const JOURS = { type: 'integer', minimum: 1, maximum: joursMax } as const;

/** Un produit visé (lot 3) : son identifiant Shopify OU un SKU, jamais les deux (refusé par `lireSegment`). */
const PRODUIT_ANNONCE = {
  product_id: { type: 'string', pattern: '^\\d{1,30}$', description: 'The Shopify product id, in digits: every variant of the product.' },
  sku: { type: 'string', minLength: 1, maxLength: skuMax, description: `One variant, by its SKU (1 to ${skuMax} characters).` },
} as const;

/** « A acheté » ou « n'a pas acheté » : 1 à `produitsMax` produits et, au choix, une fenêtre en jours. */
function achatsAnnonces(description: string): ProprieteEntree {
  return {
    type: 'object',
    properties: {
      products: {
        type: 'array', minItems: 1, maxItems: produitsMax,
        items: { type: 'object', properties: PRODUIT_ANNONCE, additionalProperties: false },
        description: `1 to ${produitsMax} products, each {"product_id"} or {"sku"}, never both.`,
      },
      within_days: { ...JOURS, description: `Bought over the last N days (1 to ${joursMax}); without it, every recorded order (orders_recorded_since, and orders_backfilled_since after a catch-up).` },
    },
    required: ['products'],
    additionalProperties: false,
    description,
  };
}

/** Une plage `{ min, max }`, et `within_days` pour le nombre et la somme des commandes. */
function plageAnnoncee(o: { borne: 'integer' | 'number'; max: number; avecJours: boolean; unite: string; description: string }): ProprieteEntree {
  return {
    type: 'object',
    properties: {
      min: { type: o.borne, minimum: 0, maximum: o.max, description: `At least this ${o.unite}.` },
      max: { type: o.borne, minimum: 0, maximum: o.max, description: `At most this ${o.unite}.` },
      ...(o.avecJours ? { within_days: { ...JOURS, description: `Counted over the last N days (1 to ${joursMax}); without it, every recorded order (orders_recorded_since, and orders_backfilled_since after a catch-up).` } } : {}),
    },
    additionalProperties: false,
    description: o.description,
  };
}

/**
 * Les critères de segment (spec du 2026-10-31), annoncés avec chacune des bornes que `buildContactFilters` applique.
 * Pro et au-dessus, comme les autres filtres : aucune fonction de plus.
 */
export const CHAMPS_CIBLE_SEGMENTS: Record<string, ProprieteEntree> = {
  orders: plageAnnoncee({
    borne: 'integer', max: commandesMax, avecJours: true, unite: 'number of orders',
    description: 'Paid orders of the workspace store, Shopify or WooCommerce (test orders included, refunds not deducted), '
      + 'e.g. {"min":2,"within_days":90} for two orders in 90 days, {"max":0} for no order. Needs the workspace store. '
      + '"min":0 alone restricts nothing and is refused.',
  }),
  spent: plageAnnoncee({
    borne: 'number', max: depenseMax, avecJours: true, unite: 'amount',
    description: 'Total of those paid orders, in the store currency (orders in another currency are left out), e.g. '
      + '{"min":200,"within_days":365}. Needs the store (Shopify or WooCommerce). "min":0 alone is refused.',
  }),
  days_since_last_order: plageAnnoncee({
    borne: 'integer', max: joursMax, avecJours: false, unite: 'number of days',
    description: 'Days since the last paid order; requires at least one order. {"min":180} for "nothing for 6 months", '
      + '{"max":30} for "ordered this month". Needs the store (Shopify or WooCommerce).',
  }),
  bought: achatsAnnonces('Contacts whose paid orders include ALL these products, e.g. {"products":[{"product_id":"8801"}],'
    + '"within_days":90}. Gift cards never match. Product ids and SKUs come from get_shopify_state (products_seen), or, for '
    + 'a WooCommerce store, from WooCommerce (its product id, or the SKU). Needs the store (Shopify or WooCommerce).'),
  not_bought: achatsAnnonces('Contacts whose paid orders include NONE of these products. Only together with "bought": '
    + 'alone it would target almost the whole workspace, and it is refused.'),
  days_since_product: {
    type: 'object',
    properties: {
      ...PRODUIT_ANNONCE,
      min: { type: 'integer', minimum: 0, maximum: joursMax, description: 'Last purchase of this product at least N days ago.' },
      max: { type: 'integer', minimum: 0, maximum: joursMax, description: 'Last purchase of this product at most N days ago.' },
    },
    additionalProperties: false,
    description: 'Restock: the last paid purchase of ONE product ({"product_id"} or {"sku"}) between min and max days ago, '
      + 'e.g. {"sku":"SER-30","min":60,"max":120}; requires a known purchase of it, at least one bound. Needs the store (Shopify or WooCommerce).',
  },
  collections: {
    type: 'object',
    properties: {
      ids: {
        type: 'array', minItems: 1, maxItems: collectionsMax, items: { type: 'string', pattern: MOTIF_ID_COLLECTION },
        description: `1 to ${collectionsMax} Shopify collection ids, in digits (collection_id in get_shopify_state collections.list).`,
      },
      within_days: { ...JOURS, description: `Bought over the last N days (1 to ${joursMax}); without it, every recorded order.` },
    },
    required: ['ids'],
    additionalProperties: false,
    description: 'Contacts whose paid orders include at least one product of EACH of these Shopify collections, e.g. '
      + '{"ids":["4401"],"within_days":90}. The collections are as they are in the store at the last reading (its date: '
      + 'collections.read_at in get_shopify_state, and collections_read_at in the answer of find_contacts; wait until '
      + 'get_shopify_state says reading: false before targeting), not as they were on the day of the '
      + 'order: an automated collection moves without any order changing. Gift cards never match. Refused until a reading '
      + 'of the store collections has succeeded (get_shopify_state starts it; it needs the read_products scope on the '
      + 'store app), and for a collection not known at the last reading. Needs the Shopify store.',
  },
  shopify_tags: {
    type: 'object',
    properties: {
      tags: {
        type: 'array', minItems: 1, maxItems: etiquettesShopifyMax,
        items: { type: 'string', minLength: 1, maxLength: etiquetteShopifyMax, pattern: '\\S' },
        description: `1 to ${etiquettesShopifyMax} Shopify customer tags (tag in get_shopify_state shopify_tags.list), compared `
          + `without case, each 1 to ${etiquetteShopifyMax} characters (the Shopify limit).`,
      },
      mode: { type: 'string', enum: ['all', 'any'], description: '"all" (default): every tag; "any": at least one.' },
    },
    required: ['tags'],
    additionalProperties: false,
    description: 'Contacts one of whose Shopify customers carries these tags (a record carries the tags of every Shopify '
      + 'customer who has its number; with "all", the tags may come from different customers of the record), as read by the '
      + 'last sync of the Shopify tags (its date: '
      + 'shopify_tags.synced_at in get_shopify_state, and shopify_tags_synced_at in the answer of find_contacts). These are '
      + 'the tags put on customers IN SHOPIFY, NOT the Messaging Me tags of the tags parameter: the same word on both sides '
      + 'is two different criteria. Refused until a sync of the Shopify tags has succeeded (sync_shopify_customer_tags '
      + 'turns it on); after that it applies, even to a tag no record carries. To freeze the target of a campaign, tag its '
      + 'contacts first (tag_contacts with this criterion), then target that Messaging Me tag. Needs the Shopify store.',
  },
  shopify_segments: {
    type: 'object',
    properties: {
      ids: {
        type: 'array', minItems: 1, maxItems: segmentsShopifyMax, items: { type: 'string', pattern: MOTIF_ID_COLLECTION },
        description: `1 to ${segmentsShopifyMax} Shopify segment ids, in digits (id in get_shopify_state shopify_segments.list).`,
      },
      mode: { type: 'string', enum: ['all', 'any'], description: '"all" (default): in every segment; "any": in at least one.' },
    },
    required: ['ids'],
    additionalProperties: false,
    description: 'Contacts in these customer segments built by the merchant IN SHOPIFY (e.g. "Customers who have purchased '
      + 'at least once"), with the members Shopify gave at the last reading of each segment (its date: read_at in '
      + 'get_shopify_state shopify_segments.list); a Shopify customer in the segment brings every record that has one of its '
      + 'numbers. Not the Messaging Me tags, nor the Shopify tags. Refused for a segment that is not followed '
      + `(sync_shopify_customer_tags with segments follows up to ${segmentsShopifyMax}), not read yet, or gone from the store. `
      + 'To freeze the target of a campaign, tag its contacts first (tag_contacts with this criterion), then target that '
      + 'Messaging Me tag. Needs the Shopify store.',
  },
  klaviyo_segments: {
    type: 'object',
    properties: {
      ids: {
        type: 'array', minItems: 1, maxItems: BORNES_SEGMENTS.segmentsKlaviyoMax, items: { type: 'string', pattern: MOTIF_ID_KLAVIYO },
        description: `1 to ${BORNES_SEGMENTS.segmentsKlaviyoMax} Klaviyo segment ids, letters and digits (id in get_klaviyo_state segments.list).`,
      },
      mode: { type: 'string', enum: ['all', 'any'], description: '"all" (default): in every segment; "any": in at least one.' },
    },
    required: ['ids'],
    additionalProperties: false,
    description: 'Contacts in these segments built by the merchant IN KLAVIYO, with the profiles read from Klaviyo for each '
      + 'segment (the last complete reading: read_at in get_klaviyo_state segments.list; a reading never removes anyone '
      + 'before its end, while it runs or after it was cut the profiles already read are added); a profile with a usable '
      + 'mobile is matched to the record of that number. Not the Messaging Me tags, nor anything from Shopify. Refused for a '
      + `segment that is not followed (sync_klaviyo_segments with segments follows up to ${BORNES_SEGMENTS.segmentsKlaviyoMax}), `
      + 'not read yet, or deleted in Klaviyo. To freeze the target of a campaign, tag its contacts first (tag_contacts with '
      + 'this criterion), then target that Messaging Me tag. Needs Klaviyo connected (connect_klaviyo).',
  },
  wrote_without_order: {
    type: 'boolean', enum: [true],
    description: 'One-click segment, the console button "Wrote without ordering": contacts who sent at least one message '
      + 'still known (a reaction or a button tap counts) and have no order recorded (live, or by a catch-up). true '
      + 'only, no period; omit it otherwise. Needs the store (Shopify or WooCommerce).',
  },
  clicked_without_order: {
    type: 'boolean', enum: [true],
    description: 'One-click segment, the console button "Clicked without ordering": contacts who clicked a tracked link at '
      + 'least once and have no order recorded. Both buttons can match the same contact. true only, no period; omit it '
      + 'otherwise. Needs the store (Shopify or WooCommerce).',
  },
  order_vs_analysis: {
    type: 'string', enum: [...RAPPORTS_ANALYSE_COMMANDE],
    description: 'Enterprise plan only. Paid orders against the contact\'s LATEST conversation analyzed by the AI, dated by '
      + 'its last message (a contact keeps only its latest analysis). aucune_apres = no order since that conversation (never '
      + 'ordered, or only before it); commande_apres = an order since that conversation (they wrote, then bought); '
      + 'analyse_apres_commande = the conversation came after their latest order (they had bought, then wrote: after-sales, '
      + 'a complaint). A contact never analyzed is in none. In the console: "Order and latest conversation". Combine it with '
      + 'analysis and the order criteria: "a VIP unhappy about their purchase" is spent min, analysis sentiment negatif and '
      + 'analyse_apres_commande; "asked about delivery without ordering" has no intent of its own: the closest is analysis '
      + 'intent information or achat with aucune_apres. Needs the store (Shopify or WooCommerce).',
  },
  active_within_days: {
    ...JOURS,
    description: `Contacts who wrote to the workspace or clicked a tracked link in the last N days (1 to ${joursMax}).`,
  },
  inactive_for_days: {
    ...JOURS,
    description: `No message and no click for N days (1 to ${joursMax}), contacts never active included.`,
  },
  // Lot 7c (spec, chantier 7, « Pro, léger ») : la réponse et le clic séparés, sans boutique.
  replied_within_days: {
    ...JOURS,
    description: `Contacts who sent a message (a button tap counts) in the last N days (1 to ${joursMax}). In the console: `
      + '"Wrote in the last N days". No Shopify store needed.',
  },
  clicked_within_days: {
    ...JOURS,
    description: `Contacts who clicked a tracked link in the last N days (1 to ${joursMax}). A click is not a reply. `
      + 'No Shopify store needed.',
  },
  clicked_without_reply_days: {
    ...JOURS,
    description: `Contacts who clicked a tracked link in the last N days (1 to ${joursMax}) and NEVER sent a message: `
      + 'not "no message in N days", someone who wrote a year ago is excluded. Never means no message known: every message '
      + 'is recorded since reply_complete_since (in the answer of find_contacts), before that only the messages still kept '
      + 'by the workspace. No Shopify store needed.',
  },
  countries: {
    type: 'array', minItems: 1, maxItems: paysMax, items: { type: 'string', pattern: '^[A-Za-z]{2}$' },
    description: `Countries by ISO code (FR, BE, GB...), ${paysMax} at most, matched by the phone number calling code. A `
      + 'calling code shared by several countries is targeted only by its main country, which matches them all: US for +1 '
      + '(the United States, Canada and about twenty Caribbean and Pacific countries), GB for +44, RU for +7; CA, PR, KZ '
      + 'or JE are refused.',
  },
};

/** Les paramètres de cible, annoncés par chaque outil qui en prend une. Toute borne appliquée ici y figure. */
export const CHAMPS_CIBLE_FILTRES: Record<string, ProprieteEntree> = {
  // Un segment enregistré (B10, livraison 7g-5) : la cible entière, seule, relue puis rejouée par `lireCibleMcp`.
  saved_segment: {
    type: 'string', minLength: 1, maxLength: MAX_NOM_SEGMENT, pattern: '\\S',
    description: 'A saved segment of the workspace, by its id or its name, case ignored (list_saved_segments): its criteria, '
      + 'applied now, so the contacts who match them at this moment, never a frozen list. It combines with no other '
      + 'criterion of the target, only with exclude_contact_ids where the tool takes it. Refused when the segment is unreadable, or when one of its criteria no longer passes as '
      + 'if given directly: an excluded tag or a field gone from the workspace, the latest analysis off the plan, orders '
      + 'without a Shopify store.',
  },
  tags: {
    type: 'array', minItems: 1, maxItems: MAX_TAGS, items: { type: 'string', minLength: 1, maxLength: LONGUEUR_MAX_ETIQUETTE },
    description: 'Contacts carrying these Messaging Me tags (list_tags). A tag freezes the contacts it was put on (tag_contacts); '
      + 'a saved segment (saved_segment) keeps criteria instead, applied again at each use.',
  },
  tag_mode: { type: 'string', enum: ['all', 'any'], description: '"all" (default): every tag; "any": at least one.' },
  opt_in: {
    type: 'string', enum: ['opted_in', 'opted_out', 'unknown'],
    description: 'Marketing consent. A marketing template only ever reaches opted_in contacts, whatever the target.',
  },
  analysis: {
    type: 'array', minItems: 1, maxItems: MAX_FIELD_FILTERS,
    items: {
      type: 'object',
      properties: {
        field: { type: 'string', enum: [...CLES_FILTRABLES], description: 'A field of the latest conversation analysis.' },
        op: { type: 'string', enum: OPERATEURS_ANALYSE, description: 'The operator, among those of the field.' },
        value: { type: 'string', maxLength: 500, description: 'Comma-separated values for "in"; empty for empty, not_empty, is_true, is_false.' },
      },
      required: ['field', 'op'],
      additionalProperties: false,
    },
    description: `Enterprise plan only. Filters on each contact's latest conversation analysis: ${AIDE_ANALYSE}. `
      + `${MAX_FIELD_FILTERS} filters at most in all, the orders, spent, days_since_last_order, bought, not_bought, `
      + 'days_since_product, collections, shopify_tags, shopify_segments, klaviyo_segments, wrote_without_order, clicked_without_order, order_vs_analysis, '
      + 'active_within_days, inactive_for_days, replied_within_days, clicked_within_days, clicked_without_reply_days and '
      + 'countries criteria and the fields filters included.',
  },
  // Les critères de base du mini-CRM (B10, livraison 5b), annoncés avec les bornes que `lireCibleMcp` applique.
  tags_exclude: {
    type: 'array', minItems: 1, maxItems: MAX_TAGS, items: { type: 'string', minLength: 1, maxLength: LONGUEUR_MAX_ETIQUETTE, pattern: '\\S' },
    description: 'Contacts carrying AT LEAST ONE of these Messaging Me tags are left out. Each tag must exist in the workspace '
      + '(list_tags): a misspelled one would leave out nobody, so it is refused. An exclusion never targets alone: '
      + 'combined with at least one criterion that selects (tags, opt_in, a segment, phone_prefix, risk, fields...).',
  },
  phone_prefix: {
    type: 'string', pattern: '^\\+[1-9][0-9]{0,14}$',
    description: 'Contacts whose number starts with this international prefix, with its +: any prefix, where countries takes '
      + 'a whole country. One prefix per target: +336 reaches the French mobiles in 06 only, those in 07 are +337.',
  },
  phone_contains: {
    type: 'string', pattern: '^[0-9]{2,15}$',
    description: 'Contacts whose number contains these digits, combined with the other criteria (search_contacts looks them up alone).',
  },
  name_search: {
    type: 'string', minLength: 1, maxLength: 100, pattern: '\\S',
    description: 'Contacts whose WhatsApp profile name contains this text, combined with the other criteria (search_contacts '
      + 'looks it up alone). Not the prenom and nom_de_famille fields of the record: filter them with fields. % and _ are '
      + 'searched as such, never as wildcards.',
  },
  exclude_unreachable: {
    type: 'boolean',
    description: 'true leaves out the contacts known as unreachable on WhatsApp (a send already failed for lack of WhatsApp); '
      + 'the unknown ones stay. An exclusion never targets alone, like tags_exclude.',
  },
  risk: {
    type: 'string', enum: [...NIVEAUX_RISQUE],
    description: 'The disengagement risk, computed each night, as the Contacts page filters it: faible, moyen or eleve; inconnu '
      + 'is a computation that could observe nothing (nothing delivered in 90 days). A contact never computed is in no level.',
  },
  fields: {
    type: 'array', minItems: 1, maxItems: MAX_FIELD_FILTERS,
    items: {
      type: 'object',
      properties: {
        field: {
          type: 'string', minLength: 1, maxLength: MAX_FIELD_KEY, pattern: '\\S',
          description: `The key of a field of the contact record: a custom field of the workspace (list_fields), or ${SOCLE_FIELDS.map((s) => s.key).join(', ')}.`,
        },
        op: {
          type: 'string', enum: [...CONTACT_FIELD_OPS],
          description: 'eq, contains, not_contains (they compare a value), empty or not_empty. not_contains only leaves out: never alone, like tags_exclude.',
        },
        value: {
          type: 'string', minLength: 1, maxLength: MAX_FIELD_VALUE, pattern: '\\S',
          description: 'For eq, contains and not_contains: the text compared, not empty, % and _ searched as such. A yes/no field '
            + 'takes true or false (oui and non are read); a date field compares its stored form, 2026-11-28 or a part of it.',
        },
      },
      required: ['field', 'op'],
      additionalProperties: false,
    },
    description: 'Filters on the fields of the contact record (custom fields: list_fields), as the Contacts page does. '
      + `${MAX_FIELD_FILTERS} filters at most with analysis and the segments. A field the workspace does not know is refused.`,
  },
  ...CHAMPS_CIBLE_SEGMENTS,
};
export const CHAMPS_CIBLE_IDENTIFIANTS: Record<string, ProprieteEntree> = {
  contact_ids: {
    type: 'array', minItems: 1, maxItems: MAX_IDENTIFIANTS_CIBLE, items: { type: 'string', format: 'uuid' },
    description: `Contacts by id (contact_id of list_conversations or find_contacts), ${MAX_IDENTIFIANTS_CIBLE} at most. Not combined with filters.`,
  },
  conversation_ids: {
    type: 'array', minItems: 1, maxItems: MAX_IDENTIFIANTS_CIBLE, items: { type: 'string', format: 'uuid' },
    description: `The contacts of these conversations, ${MAX_IDENTIFIANTS_CIBLE} at most. Not combined with filters.`,
  },
};

/**
 * LES FICHES DÉCOCHÉES (lot « parité du lot 1 », point 1) : à part, parce que seuls les outils qui AGISSENT sur leur cible
 * les prennent (une campagne, des étiquettes, un champ, le consentement), comme l'action en masse et la campagne de la
 * console. Pas `find_contacts`, qui compte par les filtres seuls (son total mentirait), ni un segment enregistré, qui ne
 * garde que des critères, ni la suppression, qui a sa propre cible.
 */
export const CHAMPS_CIBLE_EXCLUSIONS: Record<string, ProprieteEntree> = {
  exclude_contact_ids: {
    type: 'array', minItems: 1, maxItems: MAX_EXCLUSIONS_CIBLE, items: { type: 'string', format: 'uuid' },
    description: `Contacts left out of the target, one by one, by id (contact_id of find_contacts), ${MAX_EXCLUSIONS_CIBLE} at most: `
      + 'like unchecking a few contacts after selecting everything that matches in the console. With criteria or a '
      + 'saved_segment, never with contact_ids or conversation_ids (take them out of the list instead), and never alone. '
      + 'Each must be a contact of the workspace: an unknown one is refused, since it would leave out nobody. prepare_campaign '
      + 'says how many the target lost, and which were not in it (they left out nobody: check them).',
  },
};

const present = (v: unknown): boolean => v !== undefined && v !== null;

/** Les fiches décochées d'un appel, lues sans base : une liste d'uuid, dédoublonnée, bornée. Vide si l'argument manque. */
function exclusionsLues(v: unknown): string[] {
  if (!present(v)) return [];
  if (!Array.isArray(v) || v.length === 0) throw new RefusOutil('paramètre « exclude_contact_ids » : une liste d’identifiants non vide est attendue', 'invalid_args');
  if (v.length > MAX_EXCLUSIONS_CIBLE) throw new RefusOutil(`paramètre « exclude_contact_ids » : ${MAX_EXCLUSIONS_CIBLE} identifiants au plus par appel`, 'invalid_args');
  if (!v.every(estUuid)) throw new RefusOutil('paramètre « exclude_contact_ids » : identifiant mal formé', 'invalid_args');
  // La base rend un uuid en minuscules : un identifiant en majuscules désigne la même fiche (relecture de P1).
  return [...new Set((v as string[]).map((id) => id.toLowerCase()))];
}

/**
 * 🔴 Une fiche décochée qui n'est pas dans l'espace ne retire personne : l'audience serait plus large que voulu, sans que
 * rien ne le dise. Refusée, comme une étiquette d'exclusion inconnue. Une fiche supprimée reste connue : la décocher ne
 * change rien, puisque la cible ne vise que les fiches vivantes.
 */
async function exigerExclusionsConnues(deps: DepsCibleMcp, tenantId: string, exclusions: readonly string[]): Promise<void> {
  if (exclusions.length === 0) return;
  const connues = new Set(await deps.contacts.contactIdsForTarget(tenantId, { ids: [...exclusions] }));
  const inconnues = exclusions.filter((id) => !connues.has(id));
  if (inconnues.length > 0) {
    throw new RefusOutil(`exclude_contact_ids : ${inconnues.length} contact(s) introuvable(s) dans cet espace, ils ne retireraient `
      + `personne (${inconnues.slice(0, 5).join(', ')}${inconnues.length > 5 ? '…' : ''})`, 'not_found');
  }
}

function identifiants(v: unknown, cle: string): string[] {
  if (!Array.isArray(v) || v.length === 0) throw new RefusOutil(`paramètre « ${cle} » : une liste d'identifiants non vide est attendue`, 'invalid_args');
  if (v.length > MAX_IDENTIFIANTS_CIBLE) throw new RefusOutil(`paramètre « ${cle} » : ${MAX_IDENTIFIANTS_CIBLE} identifiants au plus par appel`, 'invalid_args');
  if (!v.every(estUuid)) throw new RefusOutil(`paramètre « ${cle} » : identifiant mal formé`, 'invalid_args');
  return [...new Set(v)];
}

/**
 * Lit la cible d'un outil. `identifiants` : l'outil accepte-t-il une liste d'identifiants (`tag_contacts`, la cible
 * d'une campagne) ou seulement des filtres (`find_contacts`, qui les compte) ? Lève `RefusOutil` sur tout ce qui ne se
 * lit pas, AVANT toute lecture en base.
 */
export async function lireCibleMcp(
  args: Record<string, unknown>, fonctions: ReadonlySet<Fonction>, deps: DepsCibleMcp, tenantId: string, opts: { identifiants: boolean },
): Promise<BulkTarget> {
  // Les fiches décochées (lot « parité du lot 1 », point 1), lues d'abord : leur forme se refuse sans base.
  const exclusions = exclusionsLues(args.exclude_contact_ids);
  // Un segment enregistré (B10, livraison 7g-5) : seul, relu, puis ses critères rejoués par cette même lecture.
  if (present(args.saved_segment)) return cibleDuSegment(args, fonctions, deps, tenantId, exclusions);
  const parContacts = present(args.contact_ids);
  const parConversations = present(args.conversation_ids);
  const parFiltres = ['tags', 'tag_mode', 'opt_in', 'analysis', ...CLES_SEGMENTS, ...CLES_DE_BASE].some((k) => present(args[k]));

  if (parContacts || parConversations) {
    if (!opts.identifiants) throw new RefusOutil('cet outil cible par étiquettes, consentement ou analyse, pas par identifiants', 'invalid_args');
    if (parContacts && parConversations) throw new RefusOutil('contact_ids ou conversation_ids, pas les deux', 'invalid_args');
    if (parFiltres) throw new RefusOutil('une liste d’identifiants ne se combine pas avec des filtres : l’un ou l’autre', 'invalid_args');
    if (exclusions.length > 0) {
      throw new RefusOutil('exclude_contact_ids accompagne des critères ou un segment enregistré : avec une liste d’identifiants, '
        + 'retirez-les de la liste', 'invalid_args');
    }
    // Résolus DANS l'espace, aux deux portes : un identifiant d'ailleurs ne désigne personne, et une liste qui ne désigne
    // personne est refusée plutôt que de répondre « 0 » (relecture du lot des campagnes, constat 2).
    const ids = parContacts
      ? await deps.contacts.contactIdsForTarget(tenantId, { ids: identifiants(args.contact_ids, 'contact_ids') })
      : await deps.inbox.contactIdsDesConversations(tenantId, identifiants(args.conversation_ids, 'conversation_ids'));
    const cible = parseBulkTarget({ ids });
    if (cible === null) {
      throw new RefusOutil(parContacts
        ? 'aucun de ces contacts n’existe dans cet espace'
        : 'aucune de ces conversations n’a de contact dans cet espace', 'not_found');
    }
    return cible;
  }

  const tags = args.tags;
  if (present(tags) && (!Array.isArray(tags) || !tags.every((t) => typeof t === 'string'))) throw new RefusOutil('paramètre « tags » : une liste de textes est attendue', 'invalid_args');
  if (Array.isArray(tags) && tags.length > MAX_TAGS) throw new RefusOutil(`paramètre « tags » : ${MAX_TAGS} étiquettes au plus`, 'invalid_args');
  if (present(args.tag_mode) && args.tag_mode !== 'all' && args.tag_mode !== 'any') throw new RefusOutil('paramètre « tag_mode » : "all" ou "any"', 'invalid_args');
  if (present(args.opt_in) && !['opted_in', 'opted_out', 'unknown'].includes(args.opt_in as string)) {
    throw new RefusOutil('paramètre « opt_in » : opted_in, opted_out ou unknown', 'invalid_args');
  }
  const analyse = args.analysis;
  if (present(analyse) && !Array.isArray(analyse)) throw new RefusOutil('paramètre « analysis » : une liste de filtres est attendue', 'invalid_args');
  const filtresAnalyse = Array.isArray(analyse) ? analyse : [];
  if (filtresAnalyse.length > MAX_FIELD_FILTERS) throw new RefusOutil(`paramètre « analysis » : ${MAX_FIELD_FILTERS} filtres au plus`, 'invalid_args');
  // Le rapport à la dernière analyse (lot 7b) lit l'analyse : la même fonction que les filtres d'analyse.
  if ((filtresAnalyse.length > 0 || present(args.order_vs_analysis)) && !fonctions.has('analyse_avancee')) throw new RefusOutil(corpsRefusFonction('analyse_avancee').error, 'plan_required', { cause: 'plan_feature_unavailable', action: corpsRefusFonction('analyse_avancee').upgradeUrl });
  const fieldFilters = filtresAnalyse.map((f: unknown) => {
    const { field, op, value } = (f !== null && typeof f === 'object' ? f : {}) as { field?: unknown; op?: unknown; value?: unknown };
    // Seuls les champs de la dernière analyse : un champ personnalisé n'est pas annoncé, donc pas accepté.
    if (!estCleFiltrable(field)) throw new RefusOutil(`filtre d’analyse : champ inconnu (${CLES_FILTRABLES.join(', ')})`, 'invalid_args');
    return { key: field, op, value: typeof value === 'string' ? value : '' };
  });

  const segments = await lireSegmentsMcp(args, deps, tenantId);
  const base = await lireCriteresDeBase(args, deps, tenantId);
  // Jamais tronqué : un filtre jeté élargirait l'audience.
  if (fieldFilters.length + segments.length + base.champs.length > MAX_FIELD_FILTERS) {
    throw new RefusOutil(`${MAX_FIELD_FILTERS} filtres au plus, analyse, champs personnalisés et critères d’achats, d’activité et de pays compris`, 'invalid_args');
  }
  let cible: BulkTarget | null;
  try {
    cible = parseBulkTarget({
      filters: {
        tags: Array.isArray(tags) ? tags : [], tagMode: args.tag_mode === 'any' ? 'or' : 'and', optIn: args.opt_in,
        ...base.filtres,
        fieldFilters: [...fieldFilters, ...segments, ...base.champs],
      },
      // Les fiches décochées, par le même analyseur que la console (`{ filters, excludeIds }`).
      excludeIds: exclusions,
    });
  } catch (e) {
    // Un opérateur ou une valeur que le champ ne connaît pas : la phrase du mini-CRM, telle quelle.
    if (e instanceof FiltreContactInvalide) throw new RefusOutil(e.message, 'invalid_args');
    throw e;
  }
  // 🔴 Une cible sans critère n'est JAMAIS « tout le monde » ici, contrairement au « tout sélectionner » de la console ; et
  // une exclusion seule (« tous sauf » : des étiquettes, les injoignables, un champ qui « ne contient pas », des fiches
  // décochées) non plus : elle viserait presque tout l'espace (B10, livraison 5b).
  if (cible === null || !('filters' in cible) || !filtersActive(cible.filters) || !filtresQuiSelectionnent(cible.filters)) {
    const exclusion = EXCLUSIONS.some((k) => present(args[k])) || exclusions.length > 0 || base.champs.some((c) => c.op === 'not_contains');
    throw new RefusOutil(`${exclusion ? 'une exclusion seule viserait presque tout l’espace : ' : ''}précisez au moins un critère qui sélectionne : tags, opt_in, analysis, `
      + `${[...CLES_SEGMENTS, ...CLES_DE_BASE.filter((k) => !(EXCLUSIONS as readonly string[]).includes(k))].join(', ')}, ou une liste de contact_ids ou de conversation_ids`, 'invalid_args');
  }
  await exigerExclusionsConnues(deps, tenantId, exclusions);
  return cible;
}

/**
 * UN SEGMENT ENREGISTRÉ COMME CIBLE (B10, livraison 7g-5) : `saved_segment`, seul au premier temps. 🔴 Un segment
 * illisible ne s'applique JAMAIS : refusé avec la raison de `relireFiltres`, la relecture de sa route, ou celle du chemin
 * inverse (`criteresDesFiltres`). Un segment lisible n'a passé que `normalizeContactFilters` à l'enregistrement : ses
 * critères REPASSENT par cette lecture entière, comme s'ils étaient donnés en direct, donc une étiquette d'exclusion ou un
 * champ que l'espace ne connaît plus, l'analyse hors de l'offre (un segment fait en Entreprise, après un passage en Pro)
 * et un critère de commande sans boutique sont refusés, la phrase précédée du nom du segment.
 * 🔴 CE REJEU NE SERT QU'À REFUSER (relecture de la 7g-5) : ce qui s'applique, ce sont les filtres STOCKÉS, tels que la
 * console les applique. Le rejeu rogne et met dans la forme de son type la valeur d'un champ, quand la console compare la
 * valeur brute : appliqué, il visait plus large qu'elle (« contient `Paris ` », un oui/non « égal à `oui` »), et un critère
 * que le chemin inverse ne traduirait pas y serait perdu en silence. Le `06` et les séparateurs d'un numéro, le SQL les lit
 * déjà comme le rejeu (`buildContactWhere`, `prefixeE164`).
 */
async function cibleDuSegment(
  args: Record<string, unknown>, fonctions: ReadonlySet<Fonction>, deps: DepsCibleMcp, tenantId: string, exclusions: readonly string[],
): Promise<BulkTarget> {
  const autres = [...Object.keys(CHAMPS_CIBLE_FILTRES), ...Object.keys(CHAMPS_CIBLE_IDENTIFIANTS)]
    .filter((k) => k !== 'saved_segment' && present(args[k]));
  if (autres.length > 0) {
    throw new RefusOutil(`saved_segment ne se combine avec aucun autre critère (${autres.join(', ')}) : le segment seul, ou ses `
      + 'critères donnés en direct (list_saved_segments les rend)', 'invalid_args');
  }
  const segment = await segmentDesigne(deps, tenantId, args.saved_segment);
  const illisible = (raison: string): RefusOutil => new RefusOutil(`le segment enregistré « ${segment.nom} » est illisible (${raison}) : `
    + 'il ne s’applique pas ; update_saved_segment lui donne d’autres critères', 'conflict');
  const lu = relireFiltres(segment.filtres);
  if (!lu.ok) throw illisible(lu.raison);
  let criteres: Record<string, unknown>;
  try { criteres = criteresDesFiltres(lu.filtres); } catch (e) {
    if (e instanceof RefusOutil) throw illisible(e.message);
    throw e;
  }
  try {
    await lireCibleMcp(criteres, fonctions, deps, tenantId, { identifiants: false });
  } catch (e) {
    if (e instanceof RefusOutil) throw new RefusOutil(`segment enregistré « ${segment.nom} » : ${e.message}`, e.code, e.precisions);
    throw e;
  }
  // Les fiches décochées (lot « parité du lot 1 », point 1) : le segment, moins elles, comme dans la console.
  await exigerExclusionsConnues(deps, tenantId, exclusions);
  return { filters: lu.filtres, excludeIds: [...exclusions] };
}

/**
 * Le segment enregistré qu'un argument désigne, DANS l'espace : par son identifiant, ou par son nom sans tenir compte de
 * la casse (unique ainsi, `segments_enregistres_nom_idx`). Pour la cible, et pour les outils qui en modifient ou en
 * suppriment un.
 */
export async function segmentDesigne(deps: Pick<DepsCibleMcp, 'segmentsEnregistres'>, tenantId: string, v: unknown): Promise<SegmentEnregistre> {
  const designe = typeof v === 'string' ? v.trim() : '';
  if (designe === '' || [...designe].length > MAX_NOM_SEGMENT) {
    throw new RefusOutil(`paramètre « saved_segment » : l’identifiant ou le nom d’un segment enregistré, ${MAX_NOM_SEGMENT} caractères au plus`, 'invalid_args');
  }
  const segments = await deps.segmentsEnregistres.lister(tenantId);
  const nom = designe.toLowerCase();
  const s = segments.find((x) => x.id === designe) ?? segments.find((x) => x.nom.toLowerCase() === nom);
  if (s === undefined) throw new RefusOutil(`aucun segment enregistré « ${designe} » dans cet espace : list_saved_segments les donne`, 'not_found');
  return s;
}

/** Un produit de la console (`produit` ou `sku`) sous le nom de l'outil (`product_id` ou `sku`). */
const produitOutil = (p: ProduitVise): Record<string, string> => ('produit' in p ? { product_id: p.produit } : { sku: p.sku });
/** Une plage de la console, `jours` sous le nom de l'outil (`within_days`). */
const plageOutil = ({ jours, ...bornes }: PlageSurJours): Record<string, number> => ({ ...bornes, ...(jours !== undefined ? { within_days: jours } : {}) });
const avecJours = (jours: number | undefined): Record<string, number> => (jours !== undefined ? { within_days: jours } : {});

/**
 * Chaque critère de segment, de sa valeur canonique (`lireSegment`) vers son argument : l'inverse de `lireSegmentsMcp`.
 * Indexée par TOUTES les clés de segment : un critère ajouté à la console sans son chemin inverse ne compile pas.
 */
const ARGUMENT_DU_SEGMENT: { readonly [K in CleSegment]: (v: never) => readonly [string, unknown] } = {
  [CLES_SEGMENT.commandes]: (v: PlageSurJours) => ['orders', plageOutil(v)],
  [CLES_SEGMENT.depense]: (v: PlageSurJours) => ['spent', plageOutil(v)],
  [CLES_SEGMENT.derniereCommande]: (v: PlageSurJours) => ['days_since_last_order', plageOutil(v)],
  [CLES_SEGMENT.achete]: (v: AchatsVises) => ['bought', { products: v.produits.map(produitOutil), ...avecJours(v.jours) }],
  [CLES_SEGMENT.pasAchete]: (v: AchatsVises) => ['not_bought', { products: v.produits.map(produitOutil), ...avecJours(v.jours) }],
  [CLES_SEGMENT.reassort]: ({ min, max, ...p }: Reassort) => ['days_since_product', {
    ...produitOutil(p as ProduitVise), ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}),
  }],
  [CLES_SEGMENT.collection]: (v: CollectionsVisees) => ['collections', { ids: v.collections, ...avecJours(v.jours) }],
  [CLES_SEGMENT.etiquetteShopify]: (v: EtiquettesShopifyVisees) => ['shopify_tags', { tags: v.etiquettes, ...(v.mode === 'une' ? { mode: 'any' } : {}) }],
  [CLES_SEGMENT.segmentShopify]: (v: SegmentsShopifyVises) => ['shopify_segments', { ids: v.segments, ...(v.mode === 'une' ? { mode: 'any' } : {}) }],
  [CLES_SEGMENT.segmentKlaviyo]: (v: SegmentsKlaviyoVises) => ['klaviyo_segments', { ids: v.segments, ...(v.mode === 'une' ? { mode: 'any' } : {}) }],
  [CLES_SEGMENT.ecritSansCommande]: () => ['wrote_without_order', true],
  [CLES_SEGMENT.clicSansCommande]: () => ['clicked_without_order', true],
  [CLES_SEGMENT.commandeVsAnalyse]: (v: string) => ['order_vs_analysis', v],
  [CLES_SEGMENT.actif]: (v: number) => ['active_within_days', v],
  [CLES_SEGMENT.inactif]: (v: number) => ['inactive_for_days', v],
  [CLES_SEGMENT.reponse]: (v: number) => ['replied_within_days', v],
  [CLES_SEGMENT.clic]: (v: number) => ['clicked_within_days', v],
  [CLES_SEGMENT.clicSansReponse]: (v: number) => ['clicked_without_reply_days', v],
  [CLES_SEGMENT.pays]: (v: string[]) => ['countries', v],
};

/**
 * LE CHEMIN INVERSE DE LA CIBLE (B10, livraison 7g-5) : des filtres du mini-CRM, tels qu'un segment enregistré les garde,
 * en arguments de la cible (ceux de `find_contacts`). Deux usages, jamais l'application : ce que `list_saved_segments`
 * montre à Claude, et le rejeu de `lireCibleMcp` qui REFUSE un segment dont un critère ne passe plus (`cibleDuSegment`
 * applique ensuite les filtres stockés). Deux formes de la console se ramènent à celle de l'outil comme le SQL les lit
 * (`buildContactWhere`) : le préfixe national (`06` devient `+336`, `prefixeE164`) et un numéro saisi avec ses séparateurs
 * (ses chiffres seuls) ; un filtre de champ que le SQL saute (clé vide, valeur vide d'un opérateur qui compare) ne pose
 * rien et n'est pas rendu. Toute autre valeur passe telle quelle : la cible la juge. 🔴 Un critère de segment posé deux
 * fois n'a qu'un argument : refusé (le segment est alors illisible pour Claude), jamais réduit à l'un des deux, l'autre
 * restreignait aussi.
 */
export function criteresDesFiltres(f: ContactFilters): Record<string, unknown> {
  const c: Record<string, unknown> = {};
  if (f.tags !== undefined && f.tags.length > 0) c.tags = f.tags;
  if (f.tagMode === 'or') c.tag_mode = 'any';
  if (f.optIn !== undefined) c.opt_in = f.optIn;
  if (f.tagsExclude !== undefined && f.tagsExclude.length > 0) c.tags_exclude = f.tagsExclude;
  if (f.phonePrefix !== undefined) c.phone_prefix = prefixeE164(f.phonePrefix);
  if (f.phoneContains !== undefined) c.phone_contains = f.phoneContains.replace(/\D/g, '');
  if (f.nameSearch !== undefined) c.name_search = f.nameSearch;
  if (f.joignabiliteWhatsApp === 'connu_injoignable') c.exclude_unreachable = true;
  if (f.risque !== undefined) c.risk = f.risque;
  const analyse: Array<Record<string, string>> = [];
  const champs: Array<Record<string, string>> = [];
  for (const ff of f.fieldFilters ?? []) {
    const cle = ff.key.trim();
    if (estCleSegment(cle)) {
      let valeur: unknown;
      try { valeur = lireSegment(cle, ff.value); } catch (e) {
        if (e instanceof FiltreContactInvalide) throw new RefusOutil(e.message, 'invalid_args');
        throw e;
      }
      const [arg, v] = ARGUMENT_DU_SEGMENT[cle](valeur as never);
      if (arg in c) throw new RefusOutil(`critère « ${arg} » posé deux fois : la cible ne le prend qu’une fois`, 'invalid_args');
      c[arg] = v;
    } else if (estCleFiltrable(cle)) {
      analyse.push({ field: cle, op: ff.op, value: ff.value });
    } else if (cle !== '' && !(OPERATEURS_A_VALEUR.has(ff.op) && ff.value === '')) {
      champs.push({ field: cle, op: ff.op, ...(OPERATEURS_A_VALEUR.has(ff.op) ? { value: ff.value } : {}) });
    }
  }
  if (analyse.length > 0) c.analysis = analyse;
  if (champs.length > 0) c.fields = champs;
  return c;
}

/** Les critères de base du mini-CRM (B10, livraison 5b), sous leur nom d'argument. */
const CLES_DE_BASE = ['tags_exclude', 'phone_prefix', 'phone_contains', 'name_search', 'exclude_unreachable', 'risk', 'fields'] as const;

/**
 * Les critères de base, lus et refusés à la porte (B10, livraison 5b). 🔴 `buildContactFilters` jetterait une valeur mal
 * formée, et une exclusion jetée élargit l'audience : ici, rien n'est jeté. La FORME se lit d'abord, ce que l'espace
 * connaît ensuite (rien n'est lu en base pour un argument mal formé) : une étiquette d'exclusion existe (mal orthographiée,
 * elle n'exclurait personne), un champ aussi (sur une clé inconnue, « vide » viserait tout le monde), jamais un champ de
 * l'analyse ni un critère de segment, qui ont leurs arguments ; un opérateur qui compare porte une valeur, dans la forme du
 * stockage de son type.
 */
async function lireCriteresDeBase(
  args: Record<string, unknown>, deps: DepsCibleMcp, tenantId: string,
): Promise<{ filtres: Record<string, unknown>; champs: Array<{ key: string; op: string; value: string }> }> {
  const refus = (cle: string, raison: string): never => { throw new RefusOutil(`paramètre « ${cle} » : ${raison}`, 'invalid_args'); };
  const filtres: Record<string, unknown> = {};
  let exclues: string[] = [];
  if (present(args.tags_exclude)) {
    if (!Array.isArray(args.tags_exclude) || args.tags_exclude.length === 0) refus('tags_exclude', 'une liste d’étiquettes est attendue');
    const liste = args.tags_exclude as unknown[];
    if (liste.length > MAX_TAGS) refus('tags_exclude', `${MAX_TAGS} étiquettes au plus`);
    if (!liste.every((t) => typeof t === 'string' && t.trim() !== '' && t.trim().length <= LONGUEUR_MAX_ETIQUETTE)) {
      refus('tags_exclude', `des étiquettes non vides, de ${LONGUEUR_MAX_ETIQUETTE} caractères au plus (une étiquette jetée élargirait l’audience)`);
    }
    exclues = [...new Set(liste.map((t) => (t as string).trim()))];
    filtres.tagsExclude = exclues;
  }
  if (present(args.phone_prefix)) {
    const p = typeof args.phone_prefix === 'string' ? args.phone_prefix.trim() : '';
    if (!/^\+[1-9][0-9]{0,14}$/.test(p)) refus('phone_prefix', 'un préfixe international avec son +, en chiffres (+336)');
    filtres.phonePrefix = p;
  }
  if (present(args.phone_contains)) {
    const c = typeof args.phone_contains === 'string' ? args.phone_contains.trim() : '';
    if (!/^[0-9]{2,15}$/.test(c)) refus('phone_contains', 'de 2 à 15 chiffres');
    filtres.phoneContains = c;
  }
  if (present(args.name_search)) {
    const n = typeof args.name_search === 'string' ? args.name_search.trim() : '';
    if (n === '' || n.length > 100) refus('name_search', 'un texte de 1 à 100 caractères');
    filtres.nameSearch = n;
  }
  if (present(args.exclude_unreachable)) {
    if (typeof args.exclude_unreachable !== 'boolean') refus('exclude_unreachable', 'true ou false');
    // Sous le nom du modèle commun (`joignabiliteWhatsApp`) : celui que lit le décodage d'un corps (`normalizeContactFilters`).
    if (args.exclude_unreachable === true) filtres.joignabiliteWhatsApp = 'connu_injoignable';
  }
  if (present(args.risk)) {
    if (!(NIVEAUX_RISQUE as readonly unknown[]).includes(args.risk)) refus('risk', `${NIVEAUX_RISQUE.join(', ')}, et rien d’autre`);
    filtres.risque = args.risk;
  }
  const lus: Array<{ cle: string; op: string; texte: string }> = [];
  if (present(args.fields)) {
    if (!Array.isArray(args.fields) || args.fields.length === 0) refus('fields', 'une liste de filtres est attendue');
    for (const f of args.fields as unknown[]) {
      const { field, op, value } = (f !== null && typeof f === 'object' ? f : {}) as { field?: unknown; op?: unknown; value?: unknown };
      if (typeof field !== 'string' || field.trim() === '') refus('fields', 'chaque filtre désigne un champ (field)');
      const cle = (field as string).trim();
      // 🔴 Au-delà, `normalizeFieldFilters` couperait la clé APRÈS le contrôle d'existence : le filtre viserait une autre clé,
      // que personne ne remplit, et « vide » ou « ne contient pas » garderaient tout le monde.
      if (cle.length > MAX_FIELD_KEY) refus('fields', `une clé de champ de ${MAX_FIELD_KEY} caractères au plus`);
      if (estCleFiltrable(cle) || estCleSegment(cle)) refus('fields', `« ${cle} » n’est pas un champ personnalisé : un champ de l’analyse se filtre par analysis, un critère d’achats ou d’activité par son argument`);
      if (typeof op !== 'string' || !(CONTACT_FIELD_OPS as readonly string[]).includes(op)) refus('fields', `opérateur de « ${cle} » : ${CONTACT_FIELD_OPS.join(', ')}`);
      const texte = typeof value === 'string' ? value.trim() : '';
      if (OPERATEURS_A_VALEUR.has(op as string) && (texte === '' || texte.length > MAX_FIELD_VALUE)) refus('fields', `« ${cle} » ${op as string} compare une valeur : un texte non vide de ${MAX_FIELD_VALUE} caractères au plus`);
      lus.push({ cle, op: op as string, texte });
    }
  }
  // Ce que l'espace connaît, une fois toute la forme lue.
  if (exclues.length > 0) {
    const inconnues = await deps.contacts.etiquettesInconnues(tenantId, exclues);
    if (inconnues.length > 0) refus('tags_exclude', `étiquette inconnue dans cet espace : ${inconnues.join(', ')} (list_tags les donne) ; mal orthographiée, elle n’exclurait personne`);
  }
  const champs: Array<{ key: string; op: string; value: string }> = [];
  if (lus.length > 0) {
    // Les champs de base (prénom, nom, e-mail) existent avant d'avoir servi, comme pour les variables d'une campagne (B0d).
    const types = new Map([...SOCLE_FIELDS, ...(await deps.champs.list(tenantId))].map((c): [string, UserFieldType] => [c.key, c.type]));
    for (const { cle, op, texte } of lus) {
      const type = types.get(cle);
      if (type === undefined) { refus('fields', `champ inconnu dans cet espace : ${cle} (list_fields donne les champs de l’espace)`); continue; }
      // La valeur dans la forme du stockage (`canonicalizeFieldValue`, celle de l'écriture) : « oui » y est `true`, une date
      // `2026-11-28`. Sans quoi l'égalité ne trouverait personne, et « ne contient pas » garderait tout le monde.
      const valeur = OPERATEURS_A_VALEUR.has(op) ? canonicalizeFieldValue(type, texte) : '';
      if (type === 'boolean' && valeur !== '' && valeur !== 'true' && valeur !== 'false') refus('fields', `« ${cle} » est un champ oui/non : true ou false`);
      // Une date se stocke en chiffres, tirets, `T`, deux-points (ISO) : un « 28/11/1990 » n'y figure jamais.
      if ((type === 'date' || type === 'datetime') && valeur !== '' && !/^[0-9TZ:.+-]+$/.test(valeur)) {
        refus('fields', `« ${cle} » est une date, stockée sous la forme 2026-11-28 : comparez cette forme, ou une partie d’elle`);
      }
      champs.push({ key: cle, op, value: valeur });
    }
  }
  return { filtres, champs };
}

const CLES_SEGMENTS = [
  'orders', 'spent', 'days_since_last_order', 'bought', 'not_bought', 'days_since_product', 'collections', 'shopify_tags', 'shopify_segments',
  'klaviyo_segments',
  'wrote_without_order', 'clicked_without_order', 'order_vs_analysis', 'active_within_days', 'inactive_for_days',
  'replied_within_days', 'clicked_within_days', 'clicked_without_reply_days', 'countries',
] as const;
/** Les critères qui demandent une boutique : ceux des commandes, les étiquettes Shopify (lot 6b) et ses segments (lot 6c). */
const CLES_COMMANDES_MCP = [
  'orders', 'spent', 'days_since_last_order', 'bought', 'not_bought', 'days_since_product', 'collections', 'shopify_tags', 'shopify_segments',
  'wrote_without_order', 'clicked_without_order', 'order_vs_analysis',
] as const;

/**
 * Les critères de segment de l'outil, dans la forme du fil : des `fieldFilters` sous clé réservée, opérateur `segment`
 * (`web/lib/partage/segments.ts` dit pourquoi). Seule la FORME se lit ici (les clés d'une plage) ; les bornes, les pays
 * et la plage vide sont refusés par `lireSegment`, la règle de la console. 🔴 Un critère de commande sans boutique est
 * refusé : « au plus 0 commande » y viserait tout l'espace.
 */
async function lireSegmentsMcp(
  args: Record<string, unknown>, deps: DepsCibleMcp, tenantId: string,
): Promise<Array<{ key: CleSegment; op: typeof OP_SEGMENT; value: string }>> {
  const entree = (key: CleSegment, valeur: unknown) => ({ key, op: OP_SEGMENT, value: JSON.stringify(valeur) });
  const plage = (cle: string, avecJours: boolean): unknown => {
    const v = args[cle];
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return v;
    const brut = v as Record<string, unknown>;
    const permises = avecJours ? ['min', 'max', 'within_days'] : ['min', 'max'];
    const inconnues = Object.keys(brut).filter((k) => !permises.includes(k));
    if (inconnues.length > 0) throw new RefusOutil(`paramètre « ${cle} » : clé inconnue (${inconnues.join(', ')}) ; seules ${permises.join(', ')}`, 'invalid_args');
    return { min: brut.min, max: brut.max, ...(avecJours ? { jours: brut.within_days } : {}) };
  };
  /** Les clés annoncées d'un objet, et elles seules : une clé inconnue est refusée en la nommant. */
  const seules = (cle: string, brut: Record<string, unknown>, permises: readonly string[]): void => {
    const inconnues = Object.keys(brut).filter((k) => !permises.includes(k));
    if (inconnues.length > 0) throw new RefusOutil(`paramètre « ${cle} » : clé inconnue (${inconnues.join(', ')}) ; seules ${permises.join(', ')}`, 'invalid_args');
  };
  /** Un produit de l'outil (`product_id` ou `sku`) dans la forme de la console (`produit` ou `sku`) ; les deux restent les deux. */
  const produit = (cle: string, p: unknown): unknown => {
    if (typeof p !== 'object' || p === null || Array.isArray(p)) return p;
    const brut = p as Record<string, unknown>;
    seules(cle, brut, ['product_id', 'sku', 'min', 'max']);
    return { ...('product_id' in brut ? { produit: brut.product_id } : {}), ...('sku' in brut ? { sku: brut.sku } : {}) };
  };
  const achats = (cle: string): unknown => {
    const v = args[cle];
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return v;
    const brut = v as Record<string, unknown>;
    seules(cle, brut, ['products', 'within_days']);
    if (Array.isArray(brut.products)) {
      for (const p of brut.products) if (typeof p === 'object' && p !== null) seules(cle, p as Record<string, unknown>, ['product_id', 'sku']);
    }
    return { produits: Array.isArray(brut.products) ? brut.products.map((p) => produit(cle, p)) : brut.products, jours: brut.within_days };
  };
  const reassort = (): unknown => {
    const v = args.days_since_product;
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return v;
    const brut = v as Record<string, unknown>;
    return { ...(produit('days_since_product', brut) as object), min: brut.min, max: brut.max };
  };
  /**
   * « A acheté dans la collection » (lot 6a) : `ids` et `within_days` dans la forme de la console (`collections`, `jours`).
   * Qu'une lecture ait abouti et que chaque collection soit connue se juge en base, à la lecture des contacts
   * (`PgContactStore`), dont le refus devient celui de l'outil (`src/mcp/serveur.ts`).
   */
  const collections = (): unknown => {
    const v = args.collections;
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return v;
    const brut = v as Record<string, unknown>;
    seules('collections', brut, ['ids', 'within_days']);
    return { collections: brut.ids, jours: brut.within_days };
  };
  /**
   * « A l'étiquette Shopify » (lot 6b) : `tags` et `mode` dans la forme de la console (`etiquettes`, `mode` : `toutes` ou
   * `une`). Qu'une synchronisation ait abouti se juge en base, à la lecture des contacts (`PgContactStore`), dont le refus
   * devient celui de l'outil.
   */
  const etiquettesShopify = (): unknown => {
    const v = args.shopify_tags;
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return v;
    const brut = v as Record<string, unknown>;
    seules('shopify_tags', brut, ['tags', 'mode']);
    if (present(brut.mode) && brut.mode !== 'all' && brut.mode !== 'any') throw new RefusOutil('paramètre « shopify_tags » : mode "all" ou "any"', 'invalid_args');
    return { etiquettes: brut.tags, mode: brut.mode === 'any' ? 'une' : 'toutes' };
  };
  /**
   * « Est dans le segment Shopify » (lot 6c) : `ids` et `mode` dans la forme de la console (`segments`, `mode`). Que
   * chaque segment soit suivi, lu et encore chez Shopify se juge en base, à la lecture des contacts (`PgContactStore`).
   */
  const segmentsShopify = (): unknown => {
    const v = args.shopify_segments;
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return v;
    const brut = v as Record<string, unknown>;
    seules('shopify_segments', brut, ['ids', 'mode']);
    if (present(brut.mode) && brut.mode !== 'all' && brut.mode !== 'any') throw new RefusOutil('paramètre « shopify_segments » : mode "all" ou "any"', 'invalid_args');
    return { segments: brut.ids, mode: brut.mode === 'any' ? 'une' : 'toutes' };
  };
  /**
   * « Est dans le segment Klaviyo » (lot B2 de Klaviyo) : `ids` et `mode` dans la forme de la console (`segments`, `mode`).
   * Que chaque segment soit suivi, lu et encore chez Klaviyo se juge en base, à la lecture des contacts (`PgContactStore`).
   * Pas une boutique : aucune exigence de Shopify.
   */
  const segmentsKlaviyo = (): unknown => {
    const v = args.klaviyo_segments;
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return v;
    const brut = v as Record<string, unknown>;
    seules('klaviyo_segments', brut, ['ids', 'mode']);
    if (present(brut.mode) && brut.mode !== 'all' && brut.mode !== 'any') throw new RefusOutil('paramètre « klaviyo_segments » : mode "all" ou "any"', 'invalid_args');
    return { segments: brut.ids, mode: brut.mode === 'any' ? 'une' : 'toutes' };
  };
  if (CLES_COMMANDES_MCP.some((k) => present(args[k])) && (await deps.contacts.suiviSegments(tenantId)).boutique === null) {
    throw new RefusOutil('aucune boutique Shopify dans cet espace : les critères de commande (orders, spent, days_since_last_order, '
      + 'bought, not_bought, days_since_product, collections, wrote_without_order, clicked_without_order, order_vs_analysis) et les étiquettes '
      + 'Shopify (shopify_tags) et ses segments (shopify_segments) n’ont rien à lire. get_shopify_state dit comment la brancher', 'conflict');
  }
  const pays = args.countries;
  if (present(pays) && (!Array.isArray(pays) || pays.length === 0)) throw new RefusOutil('paramètre « countries » : une liste non vide de codes ISO est attendue', 'invalid_args');
  return [
    ...(present(args.orders) ? [entree(CLES_SEGMENT.commandes, plage('orders', true))] : []),
    ...(present(args.spent) ? [entree(CLES_SEGMENT.depense, plage('spent', true))] : []),
    ...(present(args.days_since_last_order) ? [entree(CLES_SEGMENT.derniereCommande, plage('days_since_last_order', false))] : []),
    ...(present(args.bought) ? [entree(CLES_SEGMENT.achete, achats('bought'))] : []),
    ...(present(args.not_bought) ? [entree(CLES_SEGMENT.pasAchete, achats('not_bought'))] : []),
    ...(present(args.days_since_product) ? [entree(CLES_SEGMENT.reassort, reassort())] : []),
    ...(present(args.collections) ? [entree(CLES_SEGMENT.collection, collections())] : []),
    ...(present(args.shopify_tags) ? [entree(CLES_SEGMENT.etiquetteShopify, etiquettesShopify())] : []),
    ...(present(args.shopify_segments) ? [entree(CLES_SEGMENT.segmentShopify, segmentsShopify())] : []),
    ...(present(args.klaviyo_segments) ? [entree(CLES_SEGMENT.segmentKlaviyo, segmentsKlaviyo())] : []),
    // Les boutons prêts passent tels quels : `lireSegment` refuse tout ce qui n'est pas `true`, en le nommant.
    ...(present(args.wrote_without_order) ? [entree(CLES_SEGMENT.ecritSansCommande, args.wrote_without_order)] : []),
    ...(present(args.clicked_without_order) ? [entree(CLES_SEGMENT.clicSansCommande, args.clicked_without_order)] : []),
    // Lot 7b : la valeur passe telle quelle ; `lireSegment` refuse tout ce qui n'est pas l'une des trois, en le nommant.
    ...(present(args.order_vs_analysis) ? [entree(CLES_SEGMENT.commandeVsAnalyse, args.order_vs_analysis)] : []),
    ...(present(args.active_within_days) ? [entree(CLES_SEGMENT.actif, args.active_within_days)] : []),
    ...(present(args.inactive_for_days) ? [entree(CLES_SEGMENT.inactif, args.inactive_for_days)] : []),
    // Lot 7c : le nombre passe tel quel ; `lireSegment` refuse tout ce qui n'est pas un entier de jours, en le nommant.
    ...(present(args.replied_within_days) ? [entree(CLES_SEGMENT.reponse, args.replied_within_days)] : []),
    ...(present(args.clicked_within_days) ? [entree(CLES_SEGMENT.clic, args.clicked_within_days)] : []),
    ...(present(args.clicked_without_reply_days) ? [entree(CLES_SEGMENT.clicSansReponse, args.clicked_without_reply_days)] : []),
    ...(present(pays) ? [entree(CLES_SEGMENT.pays, pays)] : []),
  ];
}
