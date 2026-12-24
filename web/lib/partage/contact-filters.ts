import { CLE_VISITEUR } from './champs';
import type { NiveauRisque } from './risque';

/** Contrat des critères partagé par la console et le serveur. Les lectures SQL et les validations d'entrées
 * restent dans le CRM ; ce module pur porte leur vocabulaire commun et le format de l'adresse. */
export const CONTACT_FIELD_OPS = ['eq', 'contains', 'not_contains', 'empty', 'not_empty'] as const;
export type ContactFieldOp = (typeof CONTACT_FIELD_OPS)[number];

export function isContactFieldOp(v: unknown): v is ContactFieldOp {
  return typeof v === 'string' && (CONTACT_FIELD_OPS as readonly string[]).includes(v);
}

export const OPERATEURS_FICHE_SEULS = ['in', 'gte', 'lte', 'is_true', 'is_false', 'newer_than_days'] as const;
export type OperateurFicheSeul = (typeof OPERATEURS_FICHE_SEULS)[number];

/**
 * « EST UN VISITEUR DU SITE » : l'identifiant du visiteur (`CLE_VISITEUR`) rempli (seulement eux), vide (sauf eux), ou égal
 * (la fiche ouverte depuis une conversation du site). 🔴 Sous une clé réservée, comme les segments et pour la même raison : un
 * serveur plus ancien la chercherait dans les champs perso et ne trouverait personne, là où il jetterait un membre neuf et
 * viserait tout l'espace.
 */
export const OPERATEURS_VISITEUR = ['not_empty', 'empty', 'eq'] as const satisfies readonly ContactFieldOp[];

/**
 * Les mêmes critères, sans les visiteurs du site : l'audience d'une campagne. Sans numéro ni compte WhatsApp, aucune ne leur
 * écrit (`buildRecipients` les écarte) ; comptés, ils feraient annoncer plus de destinataires qu'il n'en partira.
 */
export const horsVisiteurs = (f: ContactFilters): ContactFilters => ({
  ...f, fieldFilters: [{ key: CLE_VISITEUR, op: 'empty', value: '' }, ...(f.fieldFilters ?? [])],
});

/**
 * `segment` : un critère de segment (commandes, activité, pays), sous une clé réservée et sa valeur en JSON
 * (`./segments`). Il voyage ici et pas dans un membre neuf, pour qu'un serveur plus ancien ne trouve personne au lieu
 * de tout le monde.
 */
export interface ContactFieldFilter { key: string; op: ContactFieldOp | OperateurFicheSeul | 'segment'; value: string }

/** Critères composables du mini-CRM et des audiences de campagne. Tous optionnels. */
export interface ContactFilters {
  tags?: string[];
  /** 'and' (défaut) = tous les tags ; 'or' = au moins un. */
  tagMode?: 'and' | 'or';
  /** Exclut tout contact qui porte au moins un de ces tags. */
  tagsExclude?: string[];
  optIn?: 'opted_in' | 'opted_out' | 'unknown';
  /** Préfixe E.164 ancré. */
  phonePrefix?: string;
  /** Sous-chaîne de chiffres du numéro. */
  phoneContains?: string;
  nameSearch?: string;
  /** Écarte les contacts connus comme injoignables ; les inconnus restent dans l'audience. */
  joignabiliteWhatsApp?: 'connu_injoignable';
  /** Valeur hors des niveaux reconnus : refus 400 côté serveur, jamais abandon silencieux du filtre. */
  risque?: NiveauRisque;
  fieldFilters?: ContactFieldFilter[];
}

/**
 * Des filtres qui SÉLECTIONNENT quelqu'un : un critère posé, autre qu'une exclusion. Une exclusion seule (« tous sauf » :
 * des étiquettes, les injoignables connus, les visiteurs du site, un champ qui « ne contient pas ») viserait presque tout l'espace. Une règle,
 * deux portes : la cible d'un outil MCP (`src/mcp/cible.ts`) et l'enregistrement d'un segment (`src/http/segments-enregistres.ts`).
 * Un préfixe ou des chiffres de numéro qui ne portent AUCUN chiffre ne sélectionnent rien de précis non plus (relecture de
 * la livraison 7g-5) : le SQL ignore des chiffres sans chiffre (tout l'espace) et lit le préfixe `+` comme « tous les
 * numéros » (`buildContactWhere`). `filtersActive` ne change pas : la console y lit si un filtre est posé, pour son
 * affichage et le choix de sa route.
 */
export function filtresQuiSelectionnent(f: ContactFilters): boolean {
  const avecUnChiffre = (v: string | undefined): string | undefined => (v !== undefined && /\d/.test(v) ? v : undefined);
  return filtersActive({
    ...f, tagsExclude: undefined, joignabiliteWhatsApp: undefined,
    phonePrefix: avecUnChiffre(f.phonePrefix), phoneContains: avecUnChiffre(f.phoneContains),
    fieldFilters: f.fieldFilters?.filter((x) => x.op !== 'not_contains' && !(x.key.trim() === CLE_VISITEUR && x.op === 'empty')),
  });
}

/** Une sélection explicite ou un jeu de filtres re-résolu côté serveur, avec exclusions éventuelles. */
export type BulkTarget = { ids: string[] } | { filters: ContactFilters; excludeIds?: string[] };

/** Les noms des critères sur le fil GET. Deux noms historiques diffèrent du modèle : `joignabilite`, `fields`. */
export const CONTACT_FILTER_QUERY_KEYS = {
  tags: 'tags', tagMode: 'tagMode', tagsExclude: 'tagsExclude', optIn: 'optIn',
  phonePrefix: 'phonePrefix', phoneContains: 'phoneContains', nameSearch: 'nameSearch',
  joignabiliteWhatsApp: 'joignabilite', risque: 'risque', fieldFilters: 'fields',
} as const satisfies Record<keyof ContactFilters, string>;

/** Un critère réellement posé, pour la console et le choix de route du GET serveur. */
export function filtersActive(f: ContactFilters): boolean {
  return Boolean(
    f.tags?.length || f.tagsExclude?.length || f.optIn || f.phonePrefix || f.phoneContains || f.nameSearch ||
    f.joignabiliteWhatsApp || f.risque ||
    f.fieldFilters?.some((ff) => ff.key.trim() !== '' &&
      (ff.op === 'empty' || ff.op === 'not_empty' || ff.op === 'is_true' || ff.op === 'is_false' || ff.value.trim() !== '')),
  );
}
