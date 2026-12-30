import type { Pool, PoolClient } from 'pg';
import { COMPTE_DE_SQL, ESPACES_COMPTES_SQL } from '../comptes/sql';
import { randomUUID } from 'node:crypto';
import { prefixeE164 } from './phone';
import { enTransaction } from '../db/transaction';
import { faireSuivre, type Suivante } from '../db/suivre';
import { PEREMPTION_WHATSAPP_MS } from '../../web/lib/partage/joignabilite';
import { CLE_VISITEUR } from '../../web/lib/partage/champs';
import type { ContactFilters, BulkTarget } from '../../web/lib/partage/contact-filters';
export { CONTACT_FIELD_OPS, isContactFieldOp } from '../../web/lib/partage/contact-filters';
export type { ContactFieldOp, ContactFieldFilter, ContactFilters, BulkTarget } from '../../web/lib/partage/contact-filters';
import type { NiveauRisque, RaisonRisque } from '../engagement/risque';
import type { ContactStore, ContactUpsert, ContactDeLot, LotContacts } from './import';
import { classifyWaId, estAdresseDeVisiteur, estVisiteurSql, waIdOf } from './identity';
import { messageDe } from '../lib/erreur';
import { journaliser } from '../lib/journal';
import type { LigneDeLaListe } from '../mba/liste';
import type { CleFicheFixe } from './champs-fiche';
import { clauseFiltreFiche, estCleFiltrable, estOperateurFicheSeul } from './filtre-fiche';
import { clauseSegment, collectionsDesFiltres, etiquettesShopifyDesFiltres, segmentsKlaviyoDesFiltres, segmentsShopifyDesFiltres, type SuiviSegments } from './segments';
import { estCleSegment, type ProduitVuVue } from '../../web/lib/partage/segments';
import { FiltreContactInvalide } from './contact-filters';
import { refusDesCollections } from '../shopify/collections.pg';
import { refusDesEtiquettesShopify, refusDesSegmentsShopify } from '../shopify/etiquettes-garde';
import { refusDesSegmentsKlaviyo } from '../klaviyo/garde';
import { COLONNES_ANALYSE_FICHE, analyseDeLaLigne, type AnalyseDeFiche, type LigneAnalyseFiche } from '../analysis/fiche';
import { LimiteOffreError } from '../offres/refus';
import { droitsDe, estOffre, OFFRES_CONTACTS_INACTIFS, offreRemplaceLesAnciens, type LimiteContacts, type Offre } from '../offres/offres';
import { PACKS_BUSINESS_VIVANTS_SQL } from '../offres/packs-business.pg';
import {
  affectationsDUpsert, ecritureDuConsentement, issueDeLaTransition, type AutoriteParWaId, type CompteDeLEcriture,
  type FicheDeLEcriture, type StatutConsentement,
} from './transition-consentement';
import { empreinteRefus, empreintesDeLaFiche, SOURCE_LISTE_DE_REFUS } from './refus-effaces';
import type { ChampsFiche } from '../campaign/build';
import { filDeLaFicheSql } from './contact-history.pg';
import { lienConversationConsole } from '../lib/lien-conversation';

/**
 * 🔴 LA LISTE DE REFUS À LA CRÉATION D'UNE FICHE (`src/crm/refus-effaces.ts`). Un CTE qui CONSOMME les entrées des
 * identifiants de la fiche, mais seulement si aucune fiche ne porte déjà l'un d'eux : sinon la requête retombe dans son
 * `on conflict` et ne crée rien, et l'entrée doit attendre une vraie création. Rend UNE ligne `refus(whatsapp_le,
 * rcs_le)`, à `null` sans entrée. Les quatre insertions de fiches le composent (`tests/refus-effaces.test.ts` les compte).
 */
function cteRefus(p: { espace: string; empreintes: string; tel: string; bsuid: string }): string {
  return `refus_lus as (
         delete from refus_effaces
          where tenant_id = ${p.espace} and empreinte = any(${p.empreintes}::text[])
            and not exists (select 1 from contacts c where c.tenant_id = ${p.espace}
                              and (c.phone_e164 = ${p.tel}::text or c.bsuid = ${p.bsuid}::text))
          returning whatsapp_le, rcs_le
       ), refus as (select max(whatsapp_le) as whatsapp_le, max(rcs_le) as rcs_le from refus_lus)`;
}

/**
 * Les colonnes de consentement d'une fiche NEUVE, lues sur son entrée de refus (`r`, à `null` sans entrée) : comme si
 * elle n'avait jamais été effacée, elle naît en STOP avec la date d'origine, sauf si la création lève un STOP (`leve`,
 * calculé par `issueDeLaTransition`). Le STOP RCS revient tel quel : aucune création ne le lève.
 */
function colonnesNeuves(r: string, voulu: string, source: string, leve: string): { statut: string; source: string; optOutAt: string; rcsOptoutAt: string } {
  const enStop = `(${r}.whatsapp_le is not null and not ${leve}::boolean)`;
  return {
    statut: `case when ${enStop} then 'opted_out' else ${voulu} end`,
    source: `case when ${enStop} then '${SOURCE_LISTE_DE_REFUS}' else ${source} end`,
    optOutAt: `case when ${enStop} then ${r}.whatsapp_le end`,
    rcsOptoutAt: `${r}.rcs_le`,
  };
}

export interface ContactRow {
  id: string;
  phoneE164: string | null;
  /** Identité BSUID (business-scoped user id) quand le contact n'a pas de numéro. */
  bsuid: string | null;
  /** L'identifiant d'un visiteur du chat du site, et lui seul : la clé manque chez tous les autres. */
  visiteurId?: string;
  /**
   * L'identifiant de l'outil du client, posé par l'API publique ; `null` = aucun. Il sert à retrouver la fiche et
   * à réécrire dans l'outil qui l'a donné, jamais d'adresse d'envoi.
   */
  externalId: string | null;
  profileName: string | null;
  optInStatus: string;
  fields: Record<string, unknown>;
  tags: string[];
  createdAt: string;
  /** Date de blocage (modération). `null` = non bloqué. Bloqué : plus aucun envoi, conversation masquée. */
  blockedAt: string | null;
  /**
   * Joignabilité WhatsApp mesurée, et sa date : les deux voyagent toujours ensemble. Une valeur sans date ne
   * pourrait pas se périmer : la fiche lit donc `verdictWhatsApp`, qui rend alors `inconnu`, jamais la valeur seule.
   */
  whatsappJoignable: boolean | null;
  whatsappJoignableLe: string | null;
  /**
   * Le risque de désengagement, écrit par le seul balayage de nuit. `null` = jamais calculé : la console affiche
   * alors « pas encore calculé ». Voir `RisqueContact`.
   */
  risque: RisqueContact | null;
}

/**
 * Le risque de désengagement d'une fiche, tel que la console le lit (fiche du mini-CRM). La forme publique de
 * la même donnée est `EngagementRisk` (`src/api/contacts-v1.ts`), en anglais : c'est un contrat d'API, celle-ci
 * ne sort pas de la console.
 */
export interface RisqueContact {
  niveau: NiveauRisque;
  /** `null` pour `inconnu`, et seulement pour lui (CHECK en base). */
  score: number | null;
  /** Les trois raisons les plus lourdes, en codes (`RAISONS_RISQUE`) : la console les traduit. */
  raisons: RaisonRisque[];
  /**
   * La date à laquelle la fiche est passée à ce niveau (« depuis le »). Une fiche dont le niveau ne change pas
   * garde sa date ; son score et ses raisons, eux, sont recalculés chaque nuit (`PgRisqueStore.ecrire`).
   */
  calculeLe: string;
}

/** Ce qu'il faut d'une fiche pour savoir quelles clés elle porte (`resoudreFiche`, `src/api/fiche.ts`). */
export interface FicheIdentite {
  id: string;
  externalId: string | null;
  phoneE164: string | null;
  bsuid: string | null;
}

/** Les clés d'une fiche, normalisées (numéro en E.164). L'appelant en donne au moins une. */
export interface ClesNormalisees {
  contactId?: string;
  externalId?: string;
  phoneE164?: string;
  bsuid?: string;
}

/** Une fiche créée ou retrouvée par l'index du numéro ou du BSUID, ou le refus d'un index d'unicité. */
export type CreationFiche = (FicheIdentite & { created: boolean }) | 'conflit';

/**
 * L'origine d'une fiche qu'un envoi vient d'INSÉRER (`contacts.nee_de`, migration 0309, segments Shopify enrichis, lot 2a),
 * ou que le rattrapage des commandes Shopify a créée (lot 5b, `LotContacts.neeDe`). Le premier accusé 131026 ne supprime
 * que les fiches nées de Shopify et jamais écrites ; `woocommerce` (intégration WooCommerce, lot 2, migration 0348) marque
 * une fiche née d'un message de commande WooCommerce, que ce ménage ne vise pas.
 */
export type NeeDe = 'shopify' | 'woocommerce' | 'whatsapp_historique';

/** Ce que rend une purge (`purgeMany`) ; `listeAgent` : les lignes de la liste de l'agent de Meta, à retirer chez Meta. */
export interface BilanPurge {
  purges: number; conversations: number; messages: number; analyses: number; listeAgent: LigneDeLaListe[];
  /**
   * Le NUMÉRO D'EFFACEMENT de la purge (certificat d'effacement, migration 0355) : écrit à côté de l'empreinte de chaque
   * numéro effacé, l'appelant l'inscrit dans sa ligne du journal (`detail.effacement`). `null` quand rien n'était visé.
   */
  effacement: string | null;
}

/**
 * Le chemin d'une création qui a fait remplacer des contacts (lot 2 du 2026-11-24) : la trace le signe, sans jamais le
 * numéro ni le nom. `api` couvre l'API publique, Claude (MCP) et les connecteurs, qui partagent la même création de fiche.
 */
export type CheminCreation = 'entrant' | 'import' | 'console' | 'api';

/** Ce qu'un remplacement a purgé, rendu APRÈS le `commit` au câblage : la trace d'audit, puis le retrait chez Meta. */
export interface RemplacementFait {
  tenantId: string;
  /** Les identifiants internes des fiches purgées : jamais leur numéro ni leur nom, sinon la trace défait la purge. */
  contactIds: string[];
  chemin: CheminCreation;
  listeAgent: LigneDeLaListe[];
  /** Le numéro d'effacement de la purge (`BilanPurge.effacement`), inscrit dans la trace. */
  effacement: string | null;
}

/** Les fiches qu'une création vise : par numéro (les gardes de création) ou par `wa_id` (la porte de l'entrant). */
type CiblesDePlace = { numeros: readonly string[] } | { waIds: readonly string[] };

/** Un remplacement à la fois par espace (`faireDeLaPlace`), le temps de sa transaction. */
const VERROU_PLACE_SQL = `select pg_advisory_xact_lock(hashtext('contacts-place:' || $1::text))`;

/** L'option, relue en base dans la requête qui compte (jamais du cache de l'offre : un clic dans Réglages vaut tout de suite). */
const REMPLACER_SQL = '(select s.contacts_remplacer_anciens from tenant_settings s where s.tenant_id = $1) as remplacer';

/** Tout ce que `GET /v1/contacts/{contactId}` rend, lu en une requête. Dates en ISO. */
export interface FicheApiLigne {
  id: string;
  externalId: string | null;
  phoneE164: string | null;
  bsuid: string | null;
  profileName: string | null;
  fields: Record<string, unknown>;
  tags: string[];
  optInStatus: string;
  optInSource: string | null;
  optOutAt: string | null;
  rcsOptoutAt: string | null;
  blockedAt: string | null;
  whatsappJoignable: boolean | null;
  whatsappJoignableLe: string | null;
  /** Le risque de désengagement, écrit par le seul balayage. `null` = jamais calculé. */
  risqueNiveau: NiveauRisque | null;
  risqueScore: number | null;
  risqueRaisons: RaisonRisque[];
  risqueCalculeLe: string | null;
  /** La dernière analyse recopiée sur la fiche (0196), `null` si elle n'a jamais été analysée. Sans résumé. */
  analyse: AnalyseDeFiche | null;
  createdAt: string;
}

/**
 * La dernière analyse d'une fiche et le résumé de la MÊME analyse (celui de la conversation que la copie désigne,
 * `analyse_conversation_id`). `resume` à `null` : pas de copie, conversation effacée, ou analyse sans résumé. Sert
 * le MCP et l'outil « Lire la fiche » de l'agent IA ; jamais l'API publique (décision 15 : le résumé porte les
 * propos du client).
 */
export interface AnalyseEtResume {
  analyse: AnalyseDeFiche | null;
  resume: string | null;
}

/** Les colonnes de la copie, qualifiées, plus le résumé de sa conversation : un seul `select` pour les deux lecteurs. */
const SELECT_ANALYSE_ET_RESUME = `${COLONNES_ANALYSE_FICHE.map((k) => `c.${k}`).join(', ')}, a.summary as resume`;
/** 🔴 L'espace sur les DEUX tables : la conversation d'une copie appartient à la même fiche, mais le filtre ne le suppose pas. */
const JOINTURE_RESUME = 'left join conversation_analysis a on a.conversation_id = c.analyse_conversation_id and a.tenant_id = $1';

/**
 * Ce que l'API publique écrit sur une fiche déjà résolue (`editerFicheApi`). `profileName` : `undefined` = on
 * n'y touche pas, `null` = vider.
 */
export interface EditionFicheApi {
  fields: Record<string, string>;
  removeFields: string[];
  addTags: string[];
  removeTags: string[];
  profileName?: string | null;
}

/** Une fiche que désigne une suppression en masse (`selectionAEffacer`) : de quoi la montrer avant de l'effacer. */
export interface FicheASupprimer {
  id: string;
  profileName: string | null;
  phoneE164: string | null;
  bsuid: string | null;
  /** En ISO. */
  createdAt: string;
}

/** Une fiche telle que l'export CSV la lit (`lignesAExporter`) : `champs` ne porte que les clés demandées. */
export interface LigneAExporter {
  phoneE164: string | null;
  bsuid: string | null;
  externalId: string | null;
  profileName: string | null;
  optInStatus: string;
  /** En ISO. */
  createdAt: string;
  champs: Record<string, unknown>;
  /** L'adresse du fil (`lien_conversation`), lue seulement si la colonne est demandée ; `null` sans fil. */
  lienConversation: string | null;
}

/** Une violation d'index unique : un refus de saisie, pas une panne. */
const estUnicite = (err: unknown): boolean => (err as { code?: string }).code === '23505';

/**
 * Une fiche active (alias donné) : ni supprimée, ni anonymisée. Un numéro qu'elle porte n'est pas une création. 🔴 C'est
 * aussi ce que compte la limite de contacts, dans toutes les offres et quelle que soit l'origine de la fiche (décision de
 * Julien du 2026-11-25) : les gardes de ce magasin et l'usage de la vue de l'offre (`PgOffresStore.usage`) l'importent.
 */
export function ficheActive(alias: string): string {
  return `${alias}.deleted_at is null and ${alias}.anonymized_at is null`;
}
const FICHE_ACTIVE = ficheActive('x');

/**
 * 🔴 LES FICHES QUE COMPTE LA LIMITE DE CONTACTS (lot 2 des comptes) : les fiches actives des numéros servis du compte de
 * l'espace `$1`, et les siennes s'il est gelé (`ESPACES_COMPTES_SQL`). La limite est celle du compte : un numéro plein de
 * fiches remplit le mur de tous les autres. Pour un espace seul, ce sont ses fiches, par le même index qu'avant
 * (`tenant_id = any(...)`, mesuré le 2026-12-30). « Connu » et « nouveau », eux, se lisent dans le numéro : une personne
 * connue de deux numéros compte deux fois (décision de Julien du 2026-12-29).
 */
const FICHES_DU_COMPTE_SQL = `(select count(*) from contacts x where x.tenant_id = any(${ESPACES_COMPTES_SQL('$1::uuid')}) and ${FICHE_ACTIVE})`;

/**
 * 🔴 LES CONTACTS SANS MESSAGE DEPUIS X JOURS (décision de Julien du 2026-12-07, plan
 * `docs/superpowers/plans/2026-12-07-contacts-inactifs.md`) : les fiches actives de l'espace `$1`, créées il y a plus de X
 * jours, dont aucune conversation n'a de message (reçu ou envoyé : une campagne écrit dans la conversation) depuis X jours.
 * X vient du CTE `reglage` (une colonne `jours`) : le réglage de l'espace pour la purge, la saisie pour l'aperçu ; sans
 * ligne, rien n'est choisi. Les conversations récentes se lisent UNE fois, puis s'excluent par égalité : les chiffres du
 * numéro et le BSUID, la décomposition de `matchWaIdPredicat` (sa forme `'+' || wa_id` est comprise dans celle des
 * chiffres). Elle laisse Postgres faire une jointure par hachage, au lieu d'évaluer le prédicat pour chaque couple
 * contact et conversation récente. L'identifiant de visiteur y est la troisième égalité, pour la même raison.
 * 🔴 Et la fiche garde sa propre date d'activité (`derniere_activite_le`, dernier message reçu ou clic, 0273), qui survit
 * à la purge des conversations : un contact qui a écrit depuis X jours reste, même quand sa conversation est partie plus
 * tôt (une conservation plus courte avant, celle du Pro d'un espace passé en Business ; relecture du lot).
 */
function contactsInactifsSql(reglage: string, colonnes: string): string {
  return `with reglage as materialized (${reglage}),
    recentes as materialized (
      select distinct v.wa_id from conversations v cross join reglage g
       where v.tenant_id = $1 and v.last_message_at >= now() - make_interval(days => g.jours)
    )
    select ${colonnes} from contacts x cross join reglage g
     where x.tenant_id = $1 and ${FICHE_ACTIVE}
       and x.created_at < now() - make_interval(days => g.jours)
       and (x.derniere_activite_le is null or x.derniere_activite_le < now() - make_interval(days => g.jours))
       and not exists (select 1 from recentes r where r.wa_id = regexp_replace(x.phone_e164, '[^0-9]', '', 'g'))
       and not exists (select 1 from recentes r where r.wa_id = x.bsuid)
       and not exists (select 1 from recentes r where r.wa_id = x.visiteur_id)`;
}

/**
 * Le certificat d'effacement d'un numéro dans un espace (`PgContactStore.certificatEffacement`). `efface` : une purge a
 * effacé une fiche qui portait ce numéro (depuis la migration 0317, le 2026-11-24, et dans la limite de sa rétention).
 * `effacement` : le numéro d'effacement de la dernière purge, `null` pour une purge d'avant la migration 0355.
 * `presences` : les lignes qui portent encore ce numéro, par table ; non nul quand la personne est revenue depuis.
 */
export interface CertificatEffacement {
  efface: boolean;
  effaceLe: Date | null;
  effacement: string | null;
  journal: { id: string; at: Date; action: string; contacts: number } | null;
  presences: { table: string; lignes: number }[];
  stopGarde: boolean;
}

/** Ce qu'un lot de la règle des contacts sans message a purgé, rendu APRÈS le `commit` (`purgerInactifs`). */
export interface InactifsPurges {
  /** Les identifiants internes des fiches purgées : jamais leur numéro ni leur nom. */
  ids: string[];
  listeAgent: LigneDeLaListe[];
  /** X, tel qu'il était réglé au moment du lot ; `null` quand rien n'a été purgé. */
  jours: number | null;
  /** Le numéro d'effacement du lot (`BilanPurge.effacement`) ; `null` quand rien n'a été purgé. */
  effacement: string | null;
}

/**
 * Résolution d'un contact à partir d'un `wa_id` : E.164 exact (`'+' || wa_id`), sinon chiffres nus, sinon BSUID, sinon
 * identifiant de visiteur du site ; un seul contact, préférence à la correspondance exacte. Attend `$1` = tenant, `$2` =
 * wa_id, derrière un `where tenant_id = $1`. Règle de routage des messages entrants : une seule écriture, sinon les copies
 * divergent.
 * 🔴 Chacune des quatre branches a SON index sur l'espace (0001, 0096, 0376) : Postgres les combine. Une seule sans index, et
 * chaque message balaie `contacts` (`tests/integration/schema-indexes.integration.test.ts` lit le plan d'exécution).
 */
export function matchWaIdPredicat(contact: string, waId: string): string {
  return `(${contact}phone_e164 = '+' || ${waId} or regexp_replace(${contact}phone_e164, '[^0-9]', '', 'g') = ${waId} or ${contact}bsuid = ${waId} or ${contact}visiteur_id = ${waId})`;
}

export const MATCH_BY_WAID_SQL = `and ${matchWaIdPredicat('', '$2')}
       order by (phone_e164 = '+' || $2) desc limit 1`;

/**
 * Cette adresse s'annonce-t-elle à un système tiers (le STOP poussé chez le client, HubSpot) ? 🔴 Jamais un visiteur du site :
 * personne d'autre ne connaît son identifiant, et aucun envoi ne peut l'atteindre.
 */
const sAnnonce = (w: string | null): w is string => typeof w === 'string' && w.trim() !== '' && !estAdresseDeVisiteur(w);

/**
 * Ce qui désigne une fiche par `contact_id` et suit la personne, quand sa fiche de visiteur se fond dans celle de son numéro
 * (`recevoirLeVisiteur`). `tests/integration/chat-site-suites.integration.test.ts` DÉRIVE du schéma les tables qui portent cette colonne.
 */
export const SUIVENT_LA_FICHE = {
  conversations: {}, workflow_runs: {}, calendly_rdv: {}, calendly_relances: {}, envois_evenements: {}, tracked_link_clicks: {}, ventes_attribuees: {},
  pieces_question: { cle: ['cle_champ'] },
} as const satisfies Record<string, Suivante>;

/** Mutation d'une action en masse. Valeur de champ déjà validée et canonicalisée en amont (route). */
export interface BulkEdits {
  addTags?: string[];
  removeTags?: string[];
  setField?: { key: string; value: string };
  /**
   * Bascule du consentement marketing depuis le mini-CRM, en masse. 🔴 Elle ne lève pas un STOP (autorité
   * `action_en_masse`, `src/crm/transition-consentement.ts`). L'upsert d'import ne fait jamais régresser un statut :
   * un refus s'écrit par une méthode dédiée (celle-ci, `applyEdits`, `setOptInByWaId`, `ecrireConsentementParId`),
   * liste dérivée par `tests/optout-poussee.test.ts`.
   */
  setOptIn?: 'opted_in' | 'opted_out';
}

/** Ce que rend une action en masse : les fiches écrites, et celles dont le STOP a été gardé (bascule en opt-in). */
export interface IssueActionEnMasse {
  affected: number;
  stopsGardes: number;
}

/**
 * Store Postgres des contacts. Upsert par (tenant, téléphone) avec fusion jsonb des champs perso (jamais
 * d'écrasement des clés absentes du CSV) et un opt-in qui ne régresse jamais (unknown -> opted_in seulement).
 */
export class PgContactStore implements ContactStore {
  /**
   * @param annoncerDesabonnement appelée après chaque écriture qui fait PASSER des fiches à `opted_out`, avec leurs
   *   `wa_id` ; une fiche déjà désabonnée n'est pas réannoncée (`src/crm/transition-consentement.ts`).
   *   🔴 Ici et pas chez les appelants : l'invariant « un refus se pousse vers le système du client » couvre ainsi
   *   par construction toutes les méthodes qui écrivent `opted_out` (liste dérivée par `tests/optout-poussee.test.ts`).
   *   Appelée après le `commit`, et ce qu'elle lève est absorbé : elle ne peut pas faire échouer l'écriture.
   *   Absente : personne n'est prévenu (scripts et tests). `messageDuStop` : l'identifiant du message STOP, qui
   *   rend l'identifiant du signal stable d'une redélivrance à l'autre.
   */
  constructor(
    private readonly pool: Pool,
    private readonly annoncerDesabonnement?: (tenantId: string, waIds: string[], messageDuStop?: string) => Promise<void>,
    /**
     * La limite de contacts de l'offre de l'espace (lot 6, `limiteContactsDe`), `null` = sans limite, et l'offre qui dit si
     * l'espace plein remplace ses plus anciens. Elle compte les fiches actives, quelle que soit leur origine (`ficheActive`,
     * décision de Julien du 2026-11-25). Les trois chemins de création (`upsertByPhoneReturningId`,
     * `upsertManyByPhone`, `creerFicheApi`) la vérifient, donc la console, le webhook entrant, l'API, l'import et le
     * scénario aussi. L'entrant n'est jamais refusé ICI (`upsertFromInbound`) : dans un espace plein, la réception l'écarte
     * avant (`inconnusRefuses`, `src/webhooks/espace-plein.ts`). Absente : sans limite (scripts et tests).
     */
    private readonly limiteContacts?: (tenantId: string) => Promise<LimiteContacts | null>,
    /**
     * Le pendant de `annoncerDesabonnement` pour un STOP LEVÉ (réabonnement), avec la même garantie : après le `commit`,
     * ce qu'elle lève est absorbé. Seules les écritures d'une autorité de `LEVE_UN_STOP` l'appellent (la fiche, la
     * personne ou un scénario, l'import CSV coché ; liste dérivée par `tests/optout-poussee.test.ts`). Elle prévient
     * HubSpot, pour que la case du désabonnement se décoche (plan `2026-11-12-stop-vers-hubspot.md`).
     */
    private readonly annoncerReabonnement?: (tenantId: string, waIds: string[]) => Promise<void>,
    /**
     * Ce qui suit un remplacement des plus anciens (lot 2 du 2026-11-24), APRÈS son `commit` : la trace d'audit de l'espace
     * (`contacts.remplaces`) et le retrait chez Meta des lignes de la liste de l'agent. Ce qu'elle lève est absorbé et
     * journalisé : la purge est faite, la création suit. Absente : aucune trace (scripts et tests).
     */
    private readonly apresRemplacement?: (r: RemplacementFait) => Promise<void>,
  ) {}

  /**
   * Refuse (`LimiteOffreError`) si ces numéros, plus `sansNumero` fiches à créer sans numéro, feraient dépasser la limite
   * de contacts de l'offre. Un numéro déjà porté par une fiche active n'est pas une création. Sans limite : rien n'est lu.
   * ⚠️ Lecture puis écriture, sans verrou : deux créations simultanées à la dernière place peuvent passer toutes les
   * deux. Une limite commerciale tolère ce dépassement d'une ou deux fiches.
   * 🔴 L'OPTION « LE PLUS ANCIEN LAISSE SA PLACE » (lot 2 du 2026-11-24) : un Business ou une Entreprise qui l'a cochée ne
   * refuse pas, il purge les plus anciens (`faireDeLaPlace`), puis l'appelant crée. Le chemin (`chemin`) signe la trace.
   * `q` : le client d'une transaction de l'appelant (le rattrapage Shopify, lot 5b), qui voit ses propres écritures. Il
   * n'y a alors JAMAIS de remplacement : la purge se ferait dans une autre transaction, retirée chez Meta et tracée même si
   * celle de l'appelant était annulée. Le rattrapage compte ces commandes « au-delà du plafond », comme avant.
   */
  async verifierPlaceContacts(
    tenantId: string, numeros: readonly string[], sansNumero = 0,
    { q = this.pool, chemin = 'api' }: { q?: Pick<PoolClient, 'query'>; chemin?: CheminCreation } = {},
  ): Promise<void> {
    if (!this.limiteContacts) return;
    const limite = await this.limiteContacts(tenantId);
    if (limite === null) return;
    const r = await q.query<{ crees: number; nouveaux: number; remplacer: boolean | null }>(
      `select ${FICHES_DU_COMPTE_SQL}::int as crees,
              (select count(*) from unnest($2::text[]) as p(numero)
                where not exists (select 1 from contacts x
                                  where x.tenant_id = $1 and x.phone_e164 = p.numero and ${FICHE_ACTIVE}))::int as nouveaux,
              ${REMPLACER_SQL}`,
      [tenantId, [...new Set(numeros)]],
    );
    const { crees, nouveaux, remplacer } = r.rows[0] ?? { crees: 0, nouveaux: 0, remplacer: false };
    if (nouveaux + sansNumero > 0 && crees + nouveaux + sansNumero > limite.max) {
      if (remplacer === true && offreRemplaceLesAnciens(limite.offre) && q === this.pool) {
        await this.faireDeLaPlace(tenantId, limite, { numeros }, sansNumero, chemin);
        return;
      }
      throw new LimiteOffreError(tenantId, 'contacts', limite.max, { offre: limite.offre });
    }
  }

  /**
   * Ce que `verifierPlaceContacts` mesure, rendu au lieu d'être tranché : la limite de l'offre (`null` sans limite), les
   * fiches qu'elle compte, et ceux de ces numéros déjà portés par une fiche active. L'import des clients Shopify (lot 3)
   * le dit AVANT d'écrire, pour que le marchand choisisse ; les MÊMES prédicats, pour que l'annonce et le refus
   * comptent pareil. Plein, l'espace refuse aussi un inconnu qui écrit le premier (`inconnusRefuses`) : l'aperçu du
   * rattrapage (lot 5b) le dit avant de le remplir. `remplacer` (lot 2 du 2026-11-24) : plein, l'espace fait de la place au lieu de refuser (`verifierPlaceContacts`) ; les
   * aperçus des imports annoncent alors combien des plus anciens seront effacés.
   */
  async placesContacts(tenantId: string, numeros: readonly string[]): Promise<{
    limite: number | null; comptees: number; presents: Set<string>; remplacer: boolean;
  }> {
    const limite = this.limiteContacts ? await this.limiteContacts(tenantId) : null;
    const r = await this.pool.query<{ comptees: number; presents: string[] | null; remplacer: boolean | null }>(
      `select ${FICHES_DU_COMPTE_SQL}::int as comptees,
              (select array_agg(x.phone_e164) from contacts x
                where x.tenant_id = $1 and x.phone_e164 = any($2::text[]) and ${FICHE_ACTIVE}) as presents,
              ${REMPLACER_SQL}`,
      [tenantId, [...new Set(numeros)]],
    );
    const ligne = r.rows[0];
    return {
      limite: limite?.max ?? null, comptees: ligne?.comptees ?? 0, presents: new Set(ligne?.presents ?? []),
      remplacer: limite !== null && ligne?.remplacer === true && offreRemplaceLesAnciens(limite.offre),
    };
  }

  /**
   * 🔴 LA PORTE D'UN ESPACE PLEIN (décisions de Julien du 2026-10-25, du 2026-11-13 et du 2026-11-25, toutes les offres) :
   * parmi ces `wa_id` qui écrivent à l'espace, ceux qui n'y entrent pas, et la limite qui les refuse ; `null` quand aucun ne
   * l'est. Refusé : les fiches actives remplissent la limite, et aucune fiche active ne porte ce `wa_id` (numéro ou BSUID,
   * `matchWaIdPredicat`). Sous la limite, les places qui restent vont aux premiers inconnus du lot, dans l'ordre reçu. Sans
   * limite (une Entreprise sans limite posée dans `/ops`), rien n'est lu. Lu par la réception (`src/webhooks/espace-plein.ts`),
   * AVANT `upsertFromInbound`, qui ne refuse jamais rien. ⚠️ Sans verrou, comme `verifierPlaceContacts` : deux inconnus
   * simultanés à la dernière place peuvent entrer tous les deux.
   * 🔴 UN BUSINESS OU UNE ENTREPRISE QUI A COCHÉ « LE PLUS ANCIEN LAISSE SA PLACE » (lot 2 du 2026-11-24) ne refuse personne : il purge
   * autant des plus anciens que d'inconnus refusés (`faireDeLaPlace`), et tous entrent. Un échec du remplacement les laisse
   * entrer aussi : une limite commerciale ne coupe jamais la réception.
   * 🔴 AU COMPTE (lot 2 des comptes) : les fiches comptées sont celles du compte (`FICHES_DU_COMPTE_SQL`), l'option et ses
   * purges restent au numéro qui reçoit. Quand ce numéro n'a pas assez de fiches à céder, l'inconnu est refusé.
   */
  async inconnusRefuses(tenantId: string, waIds: readonly string[]): Promise<{ waIds: ReadonlySet<string>; limite: number } | null> {
    const plein = await this.inconnusSansPlace(tenantId, waIds);
    if (plein === null) return null;
    const { refuses, max, offre, remplace } = plein;
    if (remplace) {
      try {
        await this.faireDeLaPlace(tenantId, { max, offre }, { waIds: [...new Set(waIds)] }, 0, 'entrant');
      } catch (err) {
        // Ce numéro n'a pas assez de fiches à céder (lot 2 des comptes : le compte est plein par ses AUTRES numéros, et
        // l'option ne purge que dans le numéro qui reçoit) : l'inconnu est refusé, comme dans un compte sans l'option.
        if (err instanceof LimiteOffreError) return { waIds: new Set(refuses), limite: max };
        journaliser('error', 'contacts_remplacement_entrant_impossible', { tenantId, inconnus: refuses.length, erreur: messageDe(err) });
      }
      return null;
    }
    return { waIds: new Set(refuses), limite: max };
  }

  /**
   * Parmi ces `wa_id`, ceux qu'aucune fiche active de l'espace ne porte (numéro ou BSUID, `matchWaIdPredicat`) : les inconnus
   * de la porte d'un espace GELÉ, qui n'en prend aucun quelle que soit sa place (`creerRefusDesEntrants`,
   * `src/webhooks/espace-plein.ts`). Dans l'ordre reçu, sans doublon.
   */
  async sansFicheActive(tenantId: string, waIds: readonly string[]): Promise<string[]> {
    const uniques = [...new Set(waIds)];
    if (uniques.length === 0) return [];
    const r = await this.pool.query<{ wa_id: string }>(
      `select w.wa_id from unnest($2::text[]) with ordinality as w(wa_id, rang)
        where not exists (select 1 from contacts x
                           where x.tenant_id = $1 and ${FICHE_ACTIVE} and ${matchWaIdPredicat('x.', 'w.wa_id')})
        order by w.rang`,
      [tenantId, uniques],
    );
    return r.rows.map((l) => l.wa_id);
  }

  /**
   * Un inconnu de plus entrerait-il ? La même lecture que la porte, SANS son geste : elle n'efface jamais personne. Le chat du
   * site la pose avant de répondre à un visiteur, qui est devant son écran (`src/http/chat-site.ts`).
   */
  async aUnePlace(tenantId: string, waId: string): Promise<boolean> {
    const plein = await this.inconnusSansPlace(tenantId, [waId]);
    if (plein === null) return true;
    if (!plein.remplace) return false;
    // « Le plus ancien laisse sa place » ne joue que dans CE numéro : dans un compte rempli par un autre numéro, celui qui
    // n'a aucune fiche à céder refusera l'entrant (`inconnusRefuses`). Un espace seul et plein en a toujours une.
    const r = await this.pool.query(`select 1 from contacts x where x.tenant_id = $1 and ${FICHE_ACTIVE} limit 1`, [tenantId]);
    return (r.rowCount ?? 0) > 0;
  }

  /** Les inconnus pour qui il ne reste pas de place, et la limite ; null : tous entrent. `remplace` : le plus ancien peut laisser la sienne. */
  private async inconnusSansPlace(
    tenantId: string, waIds: readonly string[],
  ): Promise<{ refuses: string[]; max: number; offre: Offre; remplace: boolean } | null> {
    if (!this.limiteContacts || waIds.length === 0) return null;
    const limite = await this.limiteContacts(tenantId);
    if (limite === null) return null;
    const uniques = [...new Set(waIds)];
    const r = await this.pool.query<{
      offre: string | null; packs: number | null; packs_business: number | null; business_contacts: number | null;
      entreprise_contacts: number | null; comptees: number; connus: string[] | null; remplacer: boolean | null;
    }>(
      `select offre_de_l_espace($1::uuid) as offre,
              ${REMPLACER_SQL},
              (select a.packs_contacts from abonnements_offre a where a.tenant_id = ${COMPTE_DE_SQL('$1::uuid')} and a.fini_le is null) as packs,
              ${PACKS_BUSINESS_VIVANTS_SQL(COMPTE_DE_SQL('$1::uuid'))} as packs_business,
              (select t.business_contacts from tenants t where t.id = ${COMPTE_DE_SQL('$1::uuid')}) as business_contacts,
              (select t.entreprise_contacts from tenants t where t.id = ${COMPTE_DE_SQL('$1::uuid')}) as entreprise_contacts,
              ${FICHES_DU_COMPTE_SQL}::int as comptees,
              (select array_agg(w.wa_id) from unnest($2::text[]) as w(wa_id)
                where exists (select 1 from contacts x
                               where x.tenant_id = $1 and ${FICHE_ACTIVE} and ${matchWaIdPredicat('x.', 'w.wa_id')})) as connus`,
      [tenantId, uniques],
    );
    const ligne = r.rows[0];
    // Les contacts achetés en plus et les réglages de `/ops` se lisent sur le PRINCIPAL du compte (lot 2 des comptes), comme l'offre.
    // 🔴 L'offre relue EN BASE, dans la même requête (relecture du lot) : celle du cache peut retarder de 30 s sur un
    // paiement du Pro, le début d'un essai ou un passage en Business, et le client qui écrirait pendant ce temps serait
    // perdu pour de bon. Le cache ne sert qu'à ne rien lire d'une Entreprise sans limite ; une offre inconnue se lit comme
    // la Base, comme dans `offreDe`.
    const offreLue = estOffre(ligne?.offre) ? ligne.offre : 'base';
    // 🔴 ET LA LIMITE DE CETTE OFFRE-LÀ (2026-11-13) : garder celle du cache ferait refuser à 100 un espace qui vient de
    // passer en Pro. Une offre changée prend sa limite par `droitsDe` sur ce que la MÊME requête a relu : la grille, ou la
    // limite posée dans `/ops` pour le Business et l'Entreprise (2026-11-25). Le Pro et le Business relisent toujours leurs
    // packs (2026-11-24 et 2026-11-26), chacun les siens : un pack acheté sur une copie de l'API vaut tout de suite à la
    // réception. Une autre offre inchangée garde la limite du cache.
    const max = offreLue === limite.offre && offreLue !== 'pro' && offreLue !== 'business'
      ? limite.max
      : droitsDe(offreLue, {
        utilisateurs: null, conservationJours: null,
        contacts: offreLue === 'entreprise' ? ligne?.entreprise_contacts ?? null : ligne?.business_contacts ?? null,
      }, 0, (offreLue === 'business' ? ligne?.packs_business : ligne?.packs) ?? 0).limites.contacts;
    if (max === null) return null;
    const connus = new Set(ligne?.connus ?? []);
    const refuses = uniques.filter((w) => !connus.has(w)).slice(Math.max(0, max - (ligne?.comptees ?? 0)));
    if (refuses.length === 0) return null;
    // Le Business et l'Entreprise : le Pro et la Free n'ont pas l'option.
    return { refuses, max, offre: offreLue, remplace: ligne?.remplacer === true && offreRemplaceLesAnciens(offreLue) };
  }

  /**
   * Annonce sans jamais lever : le refus est déjà enregistré, et une exception ferait rendre 500 à la route qui
   * vient de l'écrire.
   */
  private async annoncer(tenantId: string, waIds: Array<string | null>, messageDuStop?: string): Promise<void> {
    if (!this.annoncerDesabonnement) return;
    const propres = waIds.filter(sAnnonce);
    if (propres.length === 0) return;
    try {
      await this.annoncerDesabonnement(tenantId, propres, messageDuStop);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`contacts: annonce d opt-out impossible pour ${tenantId}:`, messageDe(err));
    }
  }

  /** Annonce un réabonnement (un STOP levé), sans jamais lever non plus : le consentement est déjà enregistré. */
  private async annoncerLeve(tenantId: string, waIds: Array<string | null>): Promise<void> {
    if (!this.annoncerReabonnement) return;
    const propres = waIds.filter(sAnnonce);
    if (propres.length === 0) return;
    try {
      await this.annoncerReabonnement(tenantId, propres);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`contacts: annonce de reabonnement impossible pour ${tenantId}:`, messageDe(err));
    }
  }

  /**
   * Upsert d'un contact par son numéro, qui rend son id : webhook entrant et création à la main dans la console.
   * L'API publique passe par `resoudreFiche` et `creerFicheApi`.
   */
  async upsertByPhoneReturningId(c: ContactUpsert): Promise<{ id: string; created: boolean }> {
    await this.verifierPlaceContacts(c.tenantId, [c.phoneE164], 0, { chemin: c.chemin ?? 'api' });
    const leve = issueDeLaTransition('opted_out', c.optInStatus, 'webhook_ou_saisie') === 'ecrit';
    const neuf = colonnesNeuves('refus', '$5::text', '$6::text', '$10');
    // Index unique partiel contacts_tenant_phone_uidx (where phone_e164 is not null) : le ON CONFLICT doit répéter
    // le prédicat pour cibler cet index.
    const res = await this.pool.query<{ id: string; created: boolean }>(
      `with ${cteRefus({ espace: '$1::uuid', empreintes: '$9', tel: '$2', bsuid: '$8' })}
       insert into contacts (tenant_id, phone_e164, profile_name, fields, opt_in_status, opt_in_source, tags, bsuid,
                             opt_out_at, rcs_optout_at)
       select $1::uuid, $2::text, $3::text, $4::jsonb, ${neuf.statut}, ${neuf.source}, $7::text[], $8::text,
              ${neuf.optOutAt}, ${neuf.rcsOptoutAt}
         from refus
       on conflict (tenant_id, phone_e164) where phone_e164 is not null
       do update set
         fields = contacts.fields || excluded.fields,
         profile_name = coalesce(excluded.profile_name, contacts.profile_name),
         -- coalesce, et pas une affectation seche : un upsert SANS bsuid (webhook entrant, création à la main dans la console) ne doit pas
         -- effacer l'identifiant d'un contact arrivé par l'inbound sans numéro partagé.
         bsuid = coalesce(excluded.bsuid, contacts.bsuid),
         -- UN STOP NE SE LEVE PAS ICI (2026-09-26) : le webhook entrant (un outil tiers) et la creation a la main
         -- dans la console reabonnaient quelqu un qui avait dit STOP. Le nom, les champs et les tags se mettent a
         -- jour quand meme.
         ${affectationsDUpsert('webhook_ou_saisie', { voulu: '$5::text', source: '$6::text' })},
         -- Union dédupliquée : les nouveaux tags s'ajoutent, jamais d'écrasement.
         tags = (select coalesce(array_agg(distinct t), '{}') from unnest(contacts.tags || excluded.tags) t),
         -- Ré-ajouter un contact (webhook entrant, création à la main dans la console) le RESSUSCITE : re-poser le numéro
         -- efface la suppression douce. Sur un contact déjà actif, no-op (deleted_at était déjà null).
         deleted_at = null,
         updated_at = now()
       returning id, (xmax = 0) as created`,
      [
        c.tenantId,
        c.phoneE164,
        c.profileName,
        JSON.stringify(c.fields),
        c.optInStatus,
        c.optInSource ?? null,
        c.tags ?? [],
        c.bsuid ?? null,
        empreintesDeLaFiche(c.tenantId, { phoneE164: c.phoneE164, bsuid: c.bsuid }),
        leve,
      ],
    );
    const row = res.rows[0]!;
    return { id: row.id, created: row.created };
  }

  /**
   * Upsert d'un lot en une requête, avec les règles d'écriture de `upsertByPhoneReturningId` : fusion jsonb des
   * champs, nom conservé faute de nouveau, opt-in qui ne régresse jamais, STOP gardé, union des tags, résurrection
   * d'un contact supprimé. Seule différence : un lot d'autorité `import_csv_coche` (import CSV case cochée) lève un STOP.
   * Le lot voyage en un seul paramètre JSON (`jsonb_to_recordset`) : un tableau de fragments JSON devrait être
   * échappé comme littéral de tableau Postgres, piège à la moindre accolade ou virgule.
   * Déduplication obligatoire : Postgres refuse qu'un `on conflict do update` touche deux fois la même ligne dans
   * une commande. Les occurrences d'un même numéro fusionnent avant l'écriture (la suivante écrase les mêmes clés,
   * un nom non vide gagne).
   * `q` (segments Shopify enrichis, lot 5b) : le client de la transaction du rattrapage, qui crée les fiches des acheteurs
   * par CE chemin, puis y rattache leurs commandes dans la même transaction. Le lot y porte `neeDe` : la marque se pose sur
   * les fiches que CETTE écriture a insérées, jamais sur une fiche retrouvée, et dans la même transaction (une panne
   * annule la création avec elle : une fiche du rattrapage n'existe jamais sans sa marque).
   */
  async upsertManyByPhone(lot: LotContacts, q: Pick<PoolClient, 'query'> = this.pool): Promise<Array<'created' | 'updated'>> {
    if (lot.contacts.length === 0) return [];
    // Le filet du lot ; l'import vérifie TOUT le fichier avant son premier lot (`importContacts`).
    await this.verifierPlaceContacts(lot.tenantId, lot.contacts.map((c) => c.phoneE164), 0, { q, chemin: 'import' });

    const fusion = new Map<string, ContactDeLot>();
    const premiereApparition = new Map<string, number>();
    lot.contacts.forEach((c, i) => {
      const deja = fusion.get(c.phoneE164);
      if (!deja) {
        fusion.set(c.phoneE164, { ...c, fields: { ...c.fields } });
        premiereApparition.set(c.phoneE164, i);
        return;
      }
      Object.assign(deja.fields, c.fields);
      if (c.profileName !== null) deja.profileName = c.profileName;
    });

    const lignes = [...fusion.values()].map((c) => ({
      phone: c.phoneE164,
      nom: c.profileName,
      champs: c.fields,
      // Un import ne porte jamais de BSUID : le numéro est la seule clé de sa liste de refus.
      empreinte: empreinteRefus(lot.tenantId, { tel: c.phoneE164 }),
    }));
    const leve = issueDeLaTransition('opted_out', lot.optInStatus, lot.autorite) === 'ecrit';
    // Le réabonnement s'annonce APRÈS la validation : dans la transaction d'un appelant, il partirait avant elle. Le
    // rattrapage (autorité `import`) ne lève jamais un STOP ; un lot qui le lèverait n'a rien à faire là.
    if (leve && q !== this.pool) throw new Error('upsertManyByPhone : un lot qui lève un STOP ne s’écrit pas dans la transaction d’un appelant');
    const neuf = colonnesNeuves('f', '$2::text', '$3::text', '$6');
    // Un lot qui LÈVE un STOP (l'import CSV coché) : les numéros de ce lot encore désabonnés, lus AVANT l'écriture, sont
    // ceux qu'il réabonne, annoncés après elle (la case HubSpot se décoche) ; comme une fiche effacée en STOP que l'import
    // recrée abonnée depuis la liste de refus. Lus hors verrou : l'annonce n'est qu'un signal, et ce qu'elle déclenche
    // relit l'état enregistré (un numéro de trop repousse le même état, il ne fausse rien).
    const aReabonner = leve ? await this.desabonnesDuLot(lot.tenantId, lignes, q) : [];

    const res = await q.query<{ phone_e164: string; created: boolean }>(
      `with refus_lus as (
         -- La liste de refus, par ligne (voir cteRefus) : consommée seulement pour un numéro qu'aucune fiche ne porte.
         delete from refus_effaces r
          using jsonb_to_recordset($5::jsonb) as x(phone text, empreinte text)
          where r.tenant_id = $1::uuid and r.empreinte = x.empreinte
            and not exists (select 1 from contacts c where c.tenant_id = $1::uuid and c.phone_e164 = x.phone)
          returning r.empreinte, r.whatsapp_le, r.rcs_le
       )
       insert into contacts (tenant_id, phone_e164, profile_name, fields, opt_in_status, opt_in_source, tags,
                             opt_out_at, rcs_optout_at)
       -- Chaque paramètre est CASTÉ explicitement : dans un « insert ... select », Postgres ne déduit pas
       -- toujours le type d'un paramètre depuis la colonne visée, et refuse alors la requête entière.
       -- Alias « l » et non « t » : la clause de conflit plus bas utilise déjà « t » pour son unnest.
       select $1::uuid, l.phone, l.nom, coalesce(l.champs, '{}'::jsonb), ${neuf.statut}, ${neuf.source}, $4::text[],
              ${neuf.optOutAt}, ${neuf.rcsOptoutAt}
       from jsonb_to_recordset($5::jsonb) as l(phone text, nom text, champs jsonb, empreinte text)
       left join refus_lus f on f.empreinte = l.empreinte
       on conflict (tenant_id, phone_e164) where phone_e164 is not null
       ${lot.creerSeulement ? 'do nothing' : `do update set
         fields = contacts.fields || excluded.fields,
         profile_name = coalesce(excluded.profile_name, contacts.profile_name),
         -- UN STOP NE SE LEVE PAS PAR IMPORT, SAUF LA CASE COCHEE D UN CSV (autorite du lot, decision de Julien du
         -- 2026-09-26) : une liste HubSpot qui contenait quelqu un qui avait dit STOP le reabonnait. Le nom, les
         -- champs et les tags se mettent a jour quand meme.
         ${affectationsDUpsert(lot.autorite, { voulu: '$2::text', source: '$3::text' })},
         tags = (select coalesce(array_agg(distinct t), '{}') from unnest(contacts.tags || excluded.tags) t),
         deleted_at = null,
         updated_at = now()`}
       returning phone_e164, (xmax = 0) as created`,
      // `bsuid` n'est pas écrit : un import n'en porte jamais, et ne pas toucher la colonne préserve l'identifiant d'un
      // contact arrivé sans numéro partagé.
      [lot.tenantId, lot.optInStatus, lot.optInSource ?? null, lot.tags ?? [], JSON.stringify(lignes), leve],
    );

    const creePar = new Map(res.rows.map((r) => [r.phone_e164, r.created] as const));
    // La marque de naissance (lot 5b), sur les seules fiches INSÉRÉES ici (`xmax = 0`), une fois (`nee_de is null`).
    const inserees = [...creePar].filter(([, cree]) => cree).map(([tel]) => tel);
    if (lot.neeDe && inserees.length > 0) {
      await q.query(
        'update contacts set nee_de = $3 where tenant_id = $1 and phone_e164 = any($2::text[]) and nee_de is null',
        [lot.tenantId, inserees, lot.neeDe],
      );
    }

    // Après l'écriture (une instruction, donc validée), jamais avant.
    if (aReabonner.length > 0) await this.annoncerLeve(lot.tenantId, aReabonner.map((p) => waIdOf(p, null, null)));

    // Un numéro en double n'est « créé » qu'à sa première apparition, les suivantes sont des mises à jour : sinon
    // un fichier qui répète cinq fois un contact annoncerait cinq créations.
    return lot.contacts.map((c, i) =>
      creePar.get(c.phoneE164) === true && premiereApparition.get(c.phoneE164) === i ? 'created' : 'updated',
    );
  }

  /**
   * Les numéros d'un lot d'import encore désabonnés de WhatsApp : une fiche `opted_out`, ou, sans fiche, un refus
   * WhatsApp gardé dans la liste de refus (une fiche effacée en STOP). Lu par `upsertManyByPhone` pour un lot qui lève
   * un STOP, avant son écriture.
   */
  private async desabonnesDuLot(
    tenantId: string, lignes: ReadonlyArray<{ phone: string; empreinte: string }>, q: Pick<PoolClient, 'query'>,
  ): Promise<string[]> {
    const res = await q.query<{ phone: string }>(
      `select x.phone from jsonb_to_recordset($2::jsonb) as x(phone text, empreinte text)
        where exists (select 1 from contacts c
                       where c.tenant_id = $1::uuid and c.phone_e164 = x.phone and c.opt_in_status = 'opted_out')
           or (not exists (select 1 from contacts c where c.tenant_id = $1::uuid and c.phone_e164 = x.phone)
               and exists (select 1 from refus_effaces r
                            where r.tenant_id = $1::uuid and r.empreinte = x.empreinte and r.whatsapp_le is not null))`,
      [tenantId, JSON.stringify(lignes.map((l) => ({ phone: l.phone, empreinte: l.empreinte })))],
    );
    return res.rows.map((r) => r.phone);
  }

  /** Contact actif par téléphone E.164 exact (tenant scopé), ou null s'il est absent ou supprimé : un contact
   *  supprimé est introuvable pour le serveur MCP (`contactParTelephone`). Jamais destinataire d'un envoi. */
  async findByPhone(tenantId: string, phoneE164: string): Promise<ContactRow | null> {
    const res = await this.pool.query(
      `select id, phone_e164, bsuid, visiteur_id, external_id, profile_name, opt_in_status, fields, tags, created_at, blocked_at,
              whatsapp_joignable, whatsapp_joignable_le, ${PgContactStore.COLONNES_RISQUE}
       from contacts where tenant_id = $1 and phone_e164 = $2 and deleted_at is null limit 1`,
      [tenantId, phoneE164],
    );
    const r = res.rows[0];
    return r ? PgContactStore.rowToContact(r) : null;
  }

  /**
   * Les fiches ACTIVES de ces numéros E.164, dans l'espace : numéro vers identifiant. Le rattrapage des commandes Shopify
   * (segments, lot 5) y rattache une page de commandes en une lecture, jamais une par commande : à la fiche que le webhook
   * choisirait (`findByPhone`), une anonymisée en moins. Depuis le lot 5b, il crée celle d'un acheteur qui n'en a pas : une
   * fiche supprimée n'a plus son numéro (la purge l'anonymise, seul chemin qui supprime une fiche depuis fbc58d04b), c'est
   * la trace des numéros effacés (`effacementsDesNumeros`) qui la garde de la recréation. `q` : la transaction du
   * rattrapage, qui relit les fiches qu'elle vient d'écrire.
   */
  async fichesParNumeros(tenantId: string, numeros: readonly string[], q: Pick<PoolClient, 'query'> = this.pool): Promise<Map<string, string>> {
    if (numeros.length === 0) return new Map();
    const res = await q.query<{ phone_e164: string; id: string }>(
      `select x.phone_e164, x.id from contacts x
        where x.tenant_id = $1 and x.phone_e164 = any($2::text[]) and ${FICHE_ACTIVE}`,
      [tenantId, numeros],
    );
    return new Map(res.rows.map((r) => [r.phone_e164, r.id]));
  }

  /**
   * 🔴 LES NUMÉROS DONT UNE FICHE EFFACÉE A DIT STOP (la liste de refus, `refus_effaces`, par leur empreinte dans CET
   * espace) : le rattrapage Shopify (lot 5b) ne les recrée pas. Une fiche recréée y naîtrait en STOP, sans que personne
   * l'ait demandé : une place prise dans la limite de l'offre pour un numéro qu'on ne peut pas écrire, et une personne
   * effacée qui revient. L'entrée n'est pas consommée : elle attend une vraie création (un message de la personne).
   */
  async numerosEnRefus(tenantId: string, numeros: readonly string[]): Promise<Set<string>> {
    if (numeros.length === 0) return new Set();
    const parEmpreinte = new Map(numeros.map((n) => [empreinteRefus(tenantId, { tel: n }), n] as const));
    const res = await this.pool.query<{ empreinte: string }>(
      `select empreinte from refus_effaces
        where tenant_id = $1 and empreinte = any($2::text[]) and whatsapp_le is not null`,
      [tenantId, [...parEmpreinte.keys()]],
    );
    return new Set(res.rows.map((r) => parEmpreinte.get(r.empreinte)).filter((n): n is string => n !== undefined));
  }

  /**
   * 🔴 LA DATE D'EFFACEMENT DE CES NUMÉROS DANS L'ESPACE (`numeros_effaces`, migration 0317, par leur empreinte) : numéro
   * vers la date de la dernière purge d'une fiche qui le portait. Le rattrapage Shopify (lot 5b) ne crée jamais la fiche
   * d'une commande payée avant cette date (décision de Julien du 2026-11-24). Jamais le numéro en clair en base.
   * `q` : le client de la transaction de l'appelant, quand la réponse doit valoir jusqu'à son écriture.
   */
  async effacementsDesNumeros(
    tenantId: string, numeros: readonly string[], q: Pick<PoolClient, 'query'> = this.pool,
  ): Promise<Map<string, Date>> {
    if (numeros.length === 0) return new Map();
    const parEmpreinte = new Map(numeros.map((n) => [empreinteRefus(tenantId, { tel: n }), n] as const));
    const res = await q.query<{ empreinte: string; efface_le: Date }>(
      `select empreinte, efface_le from numeros_effaces where tenant_id = $1 and empreinte = any($2::text[])`,
      [tenantId, [...parEmpreinte.keys()]],
    );
    return new Map(res.rows.flatMap((r) => {
      const n = parEmpreinte.get(r.empreinte);
      return n === undefined ? [] : [[n, r.efface_le] as const];
    }));
  }

  /**
   * Fusion jsonb des valeurs saisies dans un WhatsApp Flow sur le contact du `wa_id` (`MATCH_BY_WAID_SQL`) : les
   * clés fournies écrasent, les autres restent. Ne crée pas de fiche pour un numéro hors base. Rend le nombre de
   * contacts touchés (0 = inconnu).
   */
  async mergeFieldsByPhone(tenantId: string, waId: string, values: Record<string, unknown>): Promise<number> {
    if (Object.keys(values).length === 0) return 0;
    const res = await this.pool.query(
      `update contacts set fields = fields || $3::jsonb, updated_at = now()
       where id = (
         select id from contacts where tenant_id = $1
         ${MATCH_BY_WAID_SQL}
       )`,
      [tenantId, waId, JSON.stringify(values)],
    );
    return res.rowCount ?? 0;
  }

  /**
   * Consentement marketing explicite capté par un WhatsApp Flow (OptIn coché) : passe le contact en `opted_in`,
   * même sur un `opted_out` antérieur (une action fraîche du contact dans WhatsApp est une preuve forte). Ne crée
   * pas de fiche. Rend l'identifiant du contact touché, ou `null` : seul l'identifiant peut aller au journal
   * d'audit, le numéro ruinerait la purge.
   */
  async markOptedIn(tenantId: string, waId: string, source: string): Promise<string | null> {
    return this.setOptInByWaId(tenantId, waId, 'opted_in', 'personne', source);
  }

  /**
   * Écrit le consentement d'un contact désigné par son `wa_id`, dans les deux sens : bloc « Action » d'un scénario
   * (autorité `scenario`), mot-clé STOP et consentement d'un Flow (`personne`, `markOptedIn`). Une seule écriture et
   * une seule copie de `MATCH_BY_WAID_SQL`. Rend l'identifiant du contact, écrit ou non, `null` s'il est inconnu ; ne
   * crée aucune fiche. `messageDuStop` : l'identifiant du message STOP, pour que le signal reste stable si Meta le
   * redélivre.
   *
   * 🔴 Rien n'est écrit ni annoncé quand le statut ne change pas : le premier geste garde sa source et sa date, et un
   * seul STOP ne s'annonce qu'une fois, même deux STOP simultanés (`ecritureDuConsentement`, ancien statut lu sous
   * verrou).
   */
  async setOptInByWaId(
    tenantId: string,
    waId: string,
    statut: 'opted_in' | 'opted_out',
    autorite: AutoriteParWaId,
    source: string,
    messageDuStop?: string,
  ): Promise<string | null> {
    const res = await this.pool.query<Pick<FicheDeLEcriture, 'id' | 'passe' | 'leve'>>(
      ecritureDuConsentement({
        cible: `where tenant_id = $1 ${MATCH_BY_WAID_SQL}`, espace: '$1',
        voulu: '$3::text', source: '$4::text', autorite, rendu: 'par_fiche',
      }),
      [tenantId, waId, statut, source],
    );
    const r = res.rows[0];
    // L'annonce vient après l'écriture (une instruction, donc validée), et seulement pour un vrai passage à
    // `opted_out` : ni personne inconnue poussée chez le client, ni deux événements pour un seul STOP.
    if (r?.passe) await this.annoncer(tenantId, [waId], messageDuStop);
    // Et un STOP vraiment levé (la personne, ou le bloc « Action » d'un scénario) s'annonce de même.
    if (r?.leve) await this.annoncerLeve(tenantId, [waId]);
    return r?.id ?? null;
  }

  /**
   * Le consentement posé par l'API publique sur une fiche désignée par son identifiant (`appliquerConsentement`),
   * autorité `api`. N'écrit que si le statut change : un outil qui renvoie le même consentement ne repousse pas la
   * date d'un désabonnement, ne remplace pas la source d'origine et n'annonce pas dix fois le même refus.
   * 🔴 Un STOP ne se lève pas par machine (une synchronisation périmée réabonnerait quelqu'un qui a dit stop) : rend
   * `refuse`. La garde est dans l'instruction, sous verrou, pour tenir un STOP arrivé entre la vérification du service
   * et l'écriture. Une fiche absente, d'un autre espace ou supprimée rend `absente`.
   */
  async ecrireConsentementParId(
    tenantId: string,
    contactId: string,
    statut: 'opted_in' | 'opted_out',
    source: string,
  ): Promise<'change' | 'inchange' | 'refuse' | 'absente'> {
    const res = await this.pool.query<FicheDeLEcriture>(
      ecritureDuConsentement({
        cible: 'where tenant_id = $1 and id = $2 and deleted_at is null', espace: '$1',
        voulu: '$3::text', source: '$4::text', autorite: 'api', rendu: 'par_fiche',
      }),
      [tenantId, contactId, statut, source],
    );
    const r = res.rows[0];
    if (!r) return 'absente';
    if (r.garde) return 'refuse';
    if (!r.ecrite) return 'inchange';
    // Après l'écriture, jamais avant : ce qui part vers le système du client décrit ce qui est enregistré.
    if (r.passe) await this.annoncer(tenantId, [waIdOf(r.phone_e164, r.bsuid, null)]);
    return 'change';
  }

  /**
   * Écrit le nom (profile_name) du contact d'un numéro, pour le champ de base « Nom » d'un WhatsApp Flow (un
   * attribut, pas une clé de `contacts.fields`). Ne crée pas de fiche ; nom vide -> rien. Rend le nombre touché.
   */
  async setProfileNameByPhone(tenantId: string, waId: string, name: string): Promise<number> {
    const n = name.trim();
    if (n === '') return 0;
    const res = await this.pool.query(
      `update contacts set profile_name = $3, updated_at = now()
       where id = (
         select id from contacts where tenant_id = $1
         ${MATCH_BY_WAID_SQL}
       )`,
      [tenantId, waId, n],
    );
    return res.rowCount ?? 0;
  }

  /**
   * Ajoute des tags au contact d'un numéro et dit lesquels étaient réellement nouveaux : « tag ajouté » déclenche
   * un scénario, donc un envoi facturé, et le `rowCount` vaut 1 même quand rien ne change. `RETURNING` l'état
   * d'avant (par une sous-requête) donne le delta sans aller-retour de plus.
   */
  async addTagsByPhoneReturningNew(tenantId: string, waId: string, tags: string[]): Promise<{ touched: number; added: string[] }> {
    const clean = [...new Set(tags.map((t) => t.trim()).filter((t) => t !== ''))];
    if (clean.length === 0) return { touched: 0, added: [] };
    const res = await this.pool.query<{ avant: string[] | null }>(
      `update contacts c set tags = (select coalesce(array_agg(distinct t), '{}') from unnest(c.tags || $3::text[]) t), updated_at = now()
       from (
         select id, tags from contacts where tenant_id = $1
         ${MATCH_BY_WAID_SQL}
       ) src
       where c.id = src.id
       returning src.tags as avant`,
      [tenantId, waId, clean],
    );
    const avant = new Set(res.rows[0]?.avant ?? []);
    return { touched: res.rowCount ?? 0, added: (res.rowCount ?? 0) === 0 ? [] : clean.filter((t) => !avant.has(t)) };
  }

  /** Retire des tags du contact d'un numéro (bloc Action « retirer un tag »), sans créer de fiche. Rend le nb touché. */
  async removeTagsByPhone(tenantId: string, waId: string, tags: string[]): Promise<number> {
    const clean = [...new Set(tags.map((t) => t.trim()).filter((t) => t !== ''))];
    if (clean.length === 0) return 0;
    const res = await this.pool.query(
      `update contacts set tags = (select coalesce(array_agg(t), '{}') from unnest(tags) t where t <> all($3::text[])), updated_at = now()
       where id = (
         select id from contacts where tenant_id = $1
         ${MATCH_BY_WAID_SQL}
       )`,
      [tenantId, waId, clean],
    );
    return res.rowCount ?? 0;
  }

  /** Vide des champs (clés de `contacts.fields`) du contact d'un numéro (bloc Action « vider un champ »), sans
   *  créer de fiche. Rend le nb de contacts touchés. */
  async clearFieldsByPhone(tenantId: string, waId: string, keys: string[]): Promise<number> {
    const clean = [...new Set(keys.map((k) => k.trim()).filter((k) => k !== ''))];
    if (clean.length === 0) return 0;
    const res = await this.pool.query(
      `update contacts set fields = fields - $3::text[], updated_at = now()
       where id = (
         select id from contacts where tenant_id = $1
         ${MATCH_BY_WAID_SQL}
       )`,
      [tenantId, waId, clean],
    );
    return res.rowCount ?? 0;
  }

  /**
   * Crée ou rafraîchit une fiche depuis un message entrant, le `wa_id` classé en numéro, BSUID ou visiteur (`classifyWaId`).
   * Ne fait jamais régresser l'opt-in (`unknown` à la création, source 'inbound', sauf une personne effacée en STOP :
   * la liste de refus la fait naître `opted_out`) et ne met à jour que le nom de profil (jamais écrasé par null).
   * Best-effort, à appeler isolé : ne doit pas casser l'inbox. Ne vérifie aucune limite : l'inconnu qu'un espace plein
   * refuse est écarté AVANT par la réception (`inconnusRefuses`), et son seul STOP passe encore par ici.
   */
  async upsertFromInbound(tenantId: string, waId: string, profileName: string | null): Promise<'created' | 'updated' | 'skipped'> {
    const { phoneE164, bsuid, visiteurId } = classifyWaId(waId);
    if (!phoneE164 && !bsuid && !visiteurId) return 'skipped';
    // Trois index uniques partiels distincts (phone / bsuid / visiteur) -> le ON CONFLICT doit cibler le bon.
    const cle = phoneE164 ? 'phone_e164' : bsuid ? 'bsuid' : 'visiteur_id';
    const conflict = `on conflict (tenant_id, ${cle}) where ${cle} is not null`;
    // Écrire ne lève pas un STOP : la personne qui revient naît en STOP si elle l'avait dit avant d'être effacée.
    const neuf = colonnesNeuves('refus', `'unknown'`, `'inbound'`, 'false');
    const res = await this.pool.query<{ created: boolean }>(
      `with ${cteRefus({ espace: '$1::uuid', empreintes: '$5', tel: '$2', bsuid: '$3' })}
       insert into contacts (tenant_id, phone_e164, bsuid, profile_name, opt_in_status, opt_in_source, ne_entrant,
                             opt_out_at, rcs_optout_at, visiteur_id)
       select $1::uuid, $2::text, $3::text, $4::text, ${neuf.statut}, ${neuf.source}, true, ${neuf.optOutAt}, ${neuf.rcsOptoutAt},
              $6::text
         from refus
       ${conflict}
       do update set profile_name = coalesce(excluded.profile_name, contacts.profile_name), updated_at = now()
       returning (xmax = 0) as created`,
      [tenantId, phoneE164 ?? null, bsuid ?? null, profileName, empreintesDeLaFiche(tenantId, { phoneE164, bsuid }), visiteurId ?? null],
    );
    return res.rows[0]?.created ? 'created' : 'updated';
  }

  /**
   * LA FICHE D'UN VISITEUR DU SITE QUI ÉCRIT DEPUIS SON NUMÉRO, dans la transaction de l'appelant (`PgSuites.relier`). Numéro inconnu : sa
   * fiche le reçoit, et rien d'autre ne change. Numéro connu : la fiche qui le porte gagne, reçoit ses étiquettes et ce qui lui manque ;
   * celle du visiteur disparaît, ce qui la désignait passant à l'autre. Les mesures calculées sur elle (analyse, risque) se referont.
   * 🔴 Un STOP dit d'un côté ou de l'autre tient, et une personne effacée en STOP le retrouve (la liste de refus). Celui du site n'avait été
   * annoncé à personne, faute de numéro : `annoncer`, à appeler APRÈS le `commit`, le dit maintenant.
   * `id` : la fiche de la personne, `null` si elle n'en a aucune (celle du visiteur a été effacée, et le numéro est inconnu).
   */
  async recevoirLeVisiteur(
    q: Pick<PoolClient, 'query'>, tenantId: string, visiteurId: string, waId: string,
  ): Promise<{ id: string | null; annoncer: () => Promise<void> }> {
    const lues = await q.query<{ id: string; visiteur_id: string | null; opt_in_status: StatutConsentement; opt_in_source: string | null; opt_out_at: Date | null }>(
      `select id, visiteur_id, opt_in_status, opt_in_source, opt_out_at from contacts
        where tenant_id = $1 and (visiteur_id = $2 or ${matchWaIdPredicat('', '$3')})
        order by (phone_e164 = '+' || $3) desc nulls last
          for update`,
      [tenantId, visiteurId, waId],
    );
    const visiteur = lues.rows.find((r) => r.visiteur_id === visiteurId);
    const connue = lues.rows.find((r) => r !== visiteur);
    if (!visiteur) return { id: connue?.id ?? null, annoncer: async () => {} };

    let dit = { statut: visiteur.opt_in_status, source: visiteur.opt_in_source, le: visiteur.opt_out_at };
    if (connue) {
      await faireSuivre(q, tenantId, 'contact_id', SUIVENT_LA_FICHE, visiteur.id, connue.id);
      // La fiche du visiteur part dans la même instruction : son identifiant externe et son jeton public sont uniques.
      await q.query(
        `with v as (delete from contacts where tenant_id = $1 and id = $2 returning *)
         update contacts c set
           fields = c.fields || v.fields || (select coalesce(jsonb_object_agg(cle, valeur), '{}') from jsonb_each(c.fields) as f(cle, valeur)
                                              where valeur not in ('null'::jsonb, '""'::jsonb)),
           tags = (select coalesce(array_agg(distinct t), '{}') from unnest(c.tags || v.tags) t),
           profile_name = coalesce(c.profile_name, v.profile_name),
           external_id = coalesce(c.external_id, v.external_id),
           jeton_public = coalesce(c.jeton_public, v.jeton_public),
           langue_detectee = coalesce(c.langue_detectee, v.langue_detectee),
           langue_detectee_le = case when c.langue_detectee is null then v.langue_detectee_le else c.langue_detectee_le end,
           blocked_at = coalesce(c.blocked_at, v.blocked_at),
           blocked_by = case when c.blocked_at is null then v.blocked_by else c.blocked_by end,
           created_at = least(c.created_at, v.created_at),
           derniere_activite_le = greatest(c.derniere_activite_le, v.derniere_activite_le),
           derniere_reponse_le = greatest(c.derniere_reponse_le, v.derniere_reponse_le),
           dernier_clic_le = greatest(c.dernier_clic_le, v.dernier_clic_le),
           repondeur_scenario_le = greatest(c.repondeur_scenario_le, v.repondeur_scenario_le),
           updated_at = now()
          from v where c.tenant_id = $1 and c.id = $3`,
        [tenantId, visiteur.id, connue.id],
      );
    } else {
      const { phoneE164 = null, bsuid = null } = classifyWaId(waId);
      const refus = (await q.query<{ whatsapp_le: Date | null; rcs_le: Date | null }>(
        `with ${cteRefus({ espace: '$1::uuid', empreintes: '$2', tel: '$3', bsuid: '$4' })} select whatsapp_le, rcs_le from refus`,
        [tenantId, empreintesDeLaFiche(tenantId, { phoneE164, bsuid }), phoneE164, bsuid],
      )).rows[0];
      if (refus?.whatsapp_le) dit = { statut: 'opted_out', source: SOURCE_LISTE_DE_REFUS, le: refus.whatsapp_le };
      await q.query(
        `update contacts set phone_e164 = $3, bsuid = $4, visiteur_id = null, rcs_optout_at = coalesce(rcs_optout_at, $5), updated_at = now()
          where tenant_id = $1 and id = $2`,
        [tenantId, visiteur.id, phoneE164, bsuid, refus?.rcs_le ?? null],
      );
    }
    const id = connue?.id ?? visiteur.id;
    await q.query(
      ecritureDuConsentement({
        cible: 'where tenant_id = $1 and id = $2', espace: '$1', voulu: '$3::text', source: '$4::text', le: '$5::timestamptz', autorite: 'reunion', rendu: 'par_fiche',
      }),
      [tenantId, id, dit.statut, dit.source, dit.le],
    );
    const stop = visiteur.opt_in_status === 'opted_out' && connue?.opt_in_status !== 'opted_out';
    return { id, annoncer: async () => { if (stop) await this.annoncer(tenantId, [waId]); } };
  }

  /**
   * Résout un contact par wa_id pour remplir les variables d'un template envoyé par un scénario
   * (`MATCH_BY_WAID_SQL`). null si hors base : l'appelant retombe sur les exemples du template. `bsuid` inclus pour
   * que les sources `bsuid` et `wa_id` se résolvent aussi sur cette voie.
   */
  async getResolvableByPhone(
    tenantId: string,
    waId: string,
  ): Promise<{ phone_e164: string | null; bsuid: string | null; profile_name: string | null; fields: Record<string, unknown>; lien_conversation?: string | null } | null> {
    // Le fil se lit par le MÊME wa_id : c'est sa clé (`unique (tenant_id, wa_id)`), pas besoin du rattachement de la fiche.
    const res = await this.pool.query<{ phone_e164: string | null; bsuid: string | null; profile_name: string | null; fields: Record<string, unknown> | null; conversation_id: string | null }>(
      `select phone_e164, bsuid, profile_name, fields,
              (select cv.id from conversations cv where cv.tenant_id = $1 and cv.wa_id = $2) as conversation_id
         from contacts where tenant_id = $1
         ${MATCH_BY_WAID_SQL}`,
      [tenantId, waId],
    );
    const r = res.rows[0];
    return r ? {
      phone_e164: r.phone_e164, bsuid: r.bsuid, profile_name: r.profile_name, fields: r.fields ?? {},
      lien_conversation: r.conversation_id ? lienConversationConsole(tenantId, r.conversation_id) : null,
    } : null;
  }

  /**
   * La fiche d'un contact projetée pour ce qui sort de chez nous (connecteur, poussée d'un opt-out, relais de
   * l'agent de Meta) ou pour un modèle (`mba_lire_contact`) ; `null` hors base.
   * 🔴 Projection, jamais la ligne brute : numéro, BSUID et statut d'opt-in ne partent pas vers un tiers ; le nom,
   * les tags et les champs suffisent. Relue à chaque appel, pour voir un champ qu'un bloc vient d'écrire.
   */
  async projectionPourTiers(
    tenantId: string,
    waId: string,
  ): Promise<{ nom: string; tags: string[]; champs: Record<string, unknown> } | null> {
    const etat = await this.getContactStateByWaId(tenantId, waId);
    return etat ? { nom: etat.name ?? '', tags: etat.tags, champs: etat.fields } : null;
  }

  /**
   * Les valeurs des champs FIXES de la fiche (`src/crm/champs-fiche.ts`), pour l'origine `fiche` d'une donnée de
   * connecteur ; `null` hors base. Une seule lecture par appel, faite seulement si une donnée la réclame.
   * `wa_id` n'y est pas : il vient du tour, authentifié par la signature du webhook Meta, jamais de la base.
   * Les dates partent en ISO 8601 ; une note ou « résolue » à `null` veut dire « pas de mesure », jamais 0 ni non.
   * Le risque de départ est le NIVEAU (les codes de `NIVEAUX_RISQUE`), comme avant ce lot.
   */
  async ficheDuContact(tenantId: string, waId: string): Promise<Partial<Record<CleFicheFixe, string | number | boolean | null>> | null> {
    const res = await this.pool.query<{
      profile_name: string | null; external_id: string | null; created_at: Date;
      analyse_intention: string | null; analyse_sentiment: string | null; analyse_satisfaction: number | null;
      analyse_urgence: number | null; analyse_resolue: boolean | null; analyse_sujet: string | null;
      analyse_traitee_par: string | null; analyse_action: string | null; analyse_le: Date | null; risque_niveau: string | null;
    }>(
      `select profile_name, external_id, created_at, analyse_intention, analyse_sentiment, analyse_satisfaction,
              analyse_urgence, analyse_resolue, analyse_sujet, analyse_traitee_par, analyse_action, analyse_le, risque_niveau
         from contacts
        where tenant_id = $1 and deleted_at is null
        ${MATCH_BY_WAID_SQL}`,
      [tenantId, waId],
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      nom: r.profile_name,
      external_id: r.external_id,
      created_at: r.created_at.toISOString(),
      analyse_intention: r.analyse_intention,
      analyse_sentiment: r.analyse_sentiment,
      analyse_satisfaction: r.analyse_satisfaction,
      analyse_urgence: r.analyse_urgence,
      analyse_resolue: r.analyse_resolue,
      analyse_sujet: r.analyse_sujet,
      analyse_traitee_par: r.analyse_traitee_par,
      analyse_action: r.analyse_action,
      analyse_le: r.analyse_le ? r.analyse_le.toISOString() : null,
      risque_depart: r.risque_niveau,
    };
  }

  /**
   * État d'un contact par wa_id pour évaluer une condition de scénario (bloc « Si ») : champs, tags, opt-in et
   * attributs. `null` si hors base : l'appelant prend la branche 'false'. Forme alignée sur `EvalContext`.
   */
  async getContactStateByWaId(
    tenantId: string,
    waId: string,
  ): Promise<{ fields: Record<string, unknown>; tags: string[]; optIn: string; name: string | null; phone: string | null; bsuid: string | null; visiteurId?: string | null; analyse: AnalyseDeFiche | null } | null> {
    const res = await this.pool.query<{ phone_e164: string | null; bsuid: string | null; visiteur_id: string | null; profile_name: string | null; opt_in_status: string; fields: Record<string, unknown> | null; tags: string[] | null } & LigneAnalyseFiche>(
      `select phone_e164, bsuid, visiteur_id, profile_name, opt_in_status, fields, tags, ${COLONNES_ANALYSE_FICHE.join(', ')}
         from contacts where tenant_id = $1
         ${MATCH_BY_WAID_SQL}`,
      [tenantId, waId],
    );
    const r = res.rows[0];
    // La dernière analyse voyage À CÔTÉ des champs, jamais dedans : la fonction JS d'un scénario reçoit `fields`.
    return r
      ? { fields: r.fields ?? {}, tags: r.tags ?? [], optIn: r.opt_in_status, name: r.profile_name, phone: r.phone_e164, bsuid: r.bsuid, visiteurId: r.visiteur_id, analyse: analyseDeLaLigne(r) }
      : null;
  }

  /**
   * La langue APPRISE du contact (`langue_detectee`, migration 0137), ou `null` : le champ système « langue détectée »
   * du bloc Condition (RC5). Lue à part, et seulement quand un bloc la teste, plutôt qu'ajoutée à
   * `getContactStateByWaId` : le même contact (même prédicat, sans filtre sur `deleted_at`, comme lui).
   */
  async langueDetecteeParWaId(tenantId: string, waId: string): Promise<string | null> {
    const res = await this.pool.query<{ langue_detectee: string | null }>(
      `select langue_detectee from contacts where tenant_id = $1 ${MATCH_BY_WAID_SQL}`,
      [tenantId, waId],
    );
    return res.rows[0]?.langue_detectee ?? null;
  }

  /**
   * 🔴 Ce contact a-t-il demandé à ne plus être contacté ? Méthode la plus étroite possible, sur le chemin de
   * chaque envoi automatique (ne pas ramener le jsonb des champs pour lire un mot). Un contact inconnu n'est pas
   * désabonné : c'est le cas ordinaire d'un premier contact.
   * 🔴 Un visiteur du site ne l'est JAMAIS : un STOP arrête ce qu'on enverrait sur un téléphone, et rien ne part vers lui. Se
   * taire laisserait sans réponse quelqu'un qui écrit devant son écran. Le blocage, lui, vaut (`machineSeTaitParWaId`).
   */
  async estDesabonneParWaId(tenantId: string, waId: string): Promise<boolean> {
    if (estAdresseDeVisiteur(waId)) return false;
    const res = await this.pool.query<{ opt_in_status: string }>(
      `select opt_in_status from contacts where tenant_id = $1 ${MATCH_BY_WAID_SQL}`,
      [tenantId, waId],
    );
    return res.rows[0]?.opt_in_status === 'opted_out';
  }

  /**
   * Le consentement WhatsApp d'un contact, tel que HubSpot le reçoit (plan `2026-11-12-stop-vers-hubspot.md`) : son
   * numéro (nul pour un contact connu par son seul BSUID), s'il est désabonné, et depuis quand (ISO UTC, nul si la date
   * manque, avant 0138). Même fiche que `estDesabonneParWaId`. `null` : contact inconnu.
   */
  async consentementParWaId(tenantId: string, waId: string): Promise<{ phoneE164: string | null; desabonne: boolean; optOutAt: string | null } | null> {
    const res = await this.pool.query<{ phone_e164: string | null; opt_in_status: string; opt_out_at: string | null }>(
      `select phone_e164, opt_in_status,
              to_char(opt_out_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as opt_out_at
         from contacts where tenant_id = $1 ${MATCH_BY_WAID_SQL}`,
      [tenantId, waId],
    );
    const r = res.rows[0];
    return r ? { phoneE164: r.phone_e164, desabonne: r.opt_in_status === 'opted_out', optOutAt: r.opt_out_at } : null;
  }

  /**
   * 🔴 Ce contact a-t-il donné son accord marketing (`opted_in`) ? La garde marketing d'un parcours d'automation
   * (`WorkflowExecutorDeps.aAccordMarketing`), lue à chaque liste d'effets qui porte un modèle Marketing : aussi étroite
   * que `estDesabonneParWaId`. Un contact inconnu ou supprimé n'a pas l'accord.
   */
  async aAccordMarketingParWaId(tenantId: string, waId: string): Promise<boolean> {
    const res = await this.pool.query<{ opt_in_status: string }>(
      `select opt_in_status from contacts where tenant_id = $1 and deleted_at is null ${MATCH_BY_WAID_SQL}`,
      [tenantId, waId],
    );
    return res.rows[0]?.opt_in_status === 'opted_in';
  }

  /**
   * Ce contact a-t-il consenti, ou nous a-t-il déjà écrit ? La garde d'un RCS libre envoyé par une machine : un
   * message simple ne fonde pas une relation. « A écrit » = au moins un entrant dans son fil, tout canal. Un
   * contact inconnu rend `false`. Le `exists` s'arrête au premier entrant, par l'index (conversation_id, created_at).
   */
  async aConsentiOuEcritParWaId(tenantId: string, waId: string): Promise<boolean> {
    const res = await this.pool.query<{ ok: boolean }>(
      `select (opt_in_status = 'opted_in')
              or exists (
                select 1
                  from conversations v
                  join conversation_messages m on m.conversation_id = v.id
                 where v.tenant_id = $1 and v.wa_id = $2 and m.direction = 'in'
              ) as ok
         from contacts
        where tenant_id = $1 and deleted_at is null
        ${MATCH_BY_WAID_SQL}`,
      [tenantId, waId],
    );
    return res.rows[0]?.ok === true;
  }

  /** Ce qu'un envoi simple doit savoir d'une fiche : son numéro, et si elle est bloquée. `null` = introuvable
   *  dans cet espace, ou supprimée. Sert `POST /v1/messages/rcs`. */
  async etatPourEnvoi(tenantId: string, contactId: string): Promise<{ phoneE164: string | null; bloque: boolean } | null> {
    const res = await this.pool.query<{ phone_e164: string | null; bloque: boolean }>(
      `select phone_e164, (blocked_at is not null) as bloque
         from contacts
        where tenant_id = $1 and id = $2::uuid and deleted_at is null`,
      [tenantId, contactId],
    );
    const r = res.rows[0];
    return r ? { phoneE164: r.phone_e164, bloque: r.bloque } : null;
  }

  /**
   * Bloque ou débloque un contact (modération) : plus aucun envoi vers lui, et sa conversation disparaît de
   * l'inbox. Ses messages restent enregistrés : filtrer à la réception ferait disparaître une résiliation ou une
   * menace juridique. `false` = contact inconnu pour ce tenant (404 chez l'appelant).
   */
  async setBlocked(tenantId: string, contactId: string, bloque: boolean, parUserId: string | null): Promise<boolean> {
    const res = await this.pool.query(
      `update contacts
          set blocked_at = case when $3 then now() else null end,
              blocked_by = case when $3 then $4::uuid else null end
        where id = $1 and tenant_id = $2 and deleted_at is null`,
      [contactId, tenantId, bloque, parUserId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * Ce contact est-il bloqué ? Interrogé par `wa_id`, comme raisonnent les automations et l'inbox. Contact inconnu
   * -> `false` : on ne bloque que ce qui a été explicitement bloqué.
   */
  async isBlockedByWaId(tenantId: string, waId: string): Promise<boolean> {
    const res = await this.pool.query<{ bloque: boolean }>(
      `select (blocked_at is not null) as bloque from contacts
        where tenant_id = $1 and deleted_at is null
          ${MATCH_BY_WAID_SQL}`,
      [tenantId, waId],
    );
    return res.rows[0]?.bloque === true;
  }

  /**
   * 🔴 Une machine doit-elle se taire devant ce contact ? Il a dit STOP, ou il a été bloqué : la garde que relisent les
   * robots juste avant d'écrire (la réponse d'un agent IA, les envois d'un parcours, les gestes d'envoi de l'agent).
   * Le blocage n'était relu qu'à l'ENTRÉE d'un robot : un contact bloqué pendant une session d'agent recevait encore ses
   * réponses jusqu'à la fin de la session (essai réel du 2026-10-23). Les deux lectures d'origine, telles quelles.
   */
  async machineSeTaitParWaId(tenantId: string, waId: string): Promise<boolean> {
    return (await this.estDesabonneParWaId(tenantId, waId)) || (await this.isBlockedByWaId(tenantId, waId));
  }

  /**
   * La réclamation du départ du scénario répondeur pour ce contact (RC6, `src/repondeur/scenario.ts`) : pose
   * `repondeur_scenario_le` à maintenant SI le dernier départ date d'au moins `delaiS` secondes (ou n'a jamais eu lieu),
   * et dit si elle l'a fait. 🔴 UNE seule instruction gardée, et c'est toute la garde de la course : deux entrants
   * simultanés écrivent la même ligne, le second attend le verrou de ligne du premier, puis relit la ligne neuve (Read
   * Committed) et n'y trouve plus un départ assez vieux. Un seul départ. Scopée espace ; contact inconnu : `false`.
   */
  async reclamerDepartRepondeur(tenantId: string, waId: string, delaiS: number): Promise<boolean> {
    const res = await this.pool.query(
      `update contacts set repondeur_scenario_le = now()
        where tenant_id = $1
          and id = (select id from contacts where tenant_id = $1 and deleted_at is null ${MATCH_BY_WAID_SQL})
          and (repondeur_scenario_le is null or repondeur_scenario_le <= now() - make_interval(secs => $3::integer))`,
      [tenantId, waId, delaiS],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /** Contacts bloqués du tenant, du plus récemment bloqué au plus ancien (écran des paramètres). */
  async listBlocked(tenantId: string): Promise<Array<{ id: string; profileName: string | null; phoneE164: string | null; visiteurId?: string; blockedAt: string }>> {
    const res = await this.pool.query<{ id: string; profile_name: string | null; phone_e164: string | null; visiteur_id: string | null; blocked_at: Date }>(
      `select id, profile_name, phone_e164, visiteur_id, blocked_at from contacts
        where tenant_id = $1 and deleted_at is null and blocked_at is not null
        order by blocked_at desc`,
      [tenantId],
    );
    return res.rows.map((r) => ({
      id: r.id, profileName: r.profile_name, phoneE164: r.phone_e164, ...(r.visiteur_id ? { visiteurId: r.visiteur_id } : {}),
      blockedAt: r.blocked_at.toISOString(),
    }));
  }

  /**
   * Les contacts qui ont demandé à ne plus être contactés, du plus récent au plus ancien. `desabonneLe` peut être
   * `null` (refus antérieurs à la colonne) et l'écran le dit : la reconstituer depuis `updated_at` serait faux.
   * `source` dit d'où vient le refus ('crm', 'scenario', 'flow', 'webhook:<nom>'), seul moyen de distinguer un refus
   * de la personne d'un statut posé par l'équipe. Servi par l'index partiel `contacts_opted_out_idx`, dont le
   * prédicat reprend exactement le `where` : l'élargir seul retomberait sur un balayage complet, sans erreur.
   */
  async listeDesabonnes(
    tenantId: string,
    limite = 500,
  ): Promise<Array<{ id: string; profileName: string | null; phoneE164: string | null; desabonneLe: string | null; source: string | null }>> {
    const res = await this.pool.query<{
      id: string; profile_name: string | null; phone_e164: string | null; opt_out_at: Date | null; opt_in_source: string | null;
    }>(
      `select id, profile_name, phone_e164, opt_out_at, opt_in_source
         from contacts
        where tenant_id = $1 and opt_in_status = 'opted_out' and deleted_at is null
        order by opt_out_at desc nulls last, updated_at desc
        limit $2`,
      [tenantId, Math.min(Math.max(1, limite), 2000)],
    );
    return res.rows.map((r) => ({
      id: r.id,
      profileName: r.profile_name,
      phoneE164: r.phone_e164,
      desabonneLe: r.opt_out_at ? r.opt_out_at.toISOString() : null,
      source: r.opt_in_source,
    }));
  }

  /**
   * Les messages entrants récents de contacts pas encore désabonnés, pour que la règle élargie les relise. La règle
   * n'est pas appliquée ici : elle vit dans `src/crm/consentement.ts`, et une seconde version en SQL divergerait.
   * Le plafond compte les messages scannés, pas les résultats : l'appelant doit dire quand il mord, sans quoi des
   * refus plus anciens manqueraient à une liste qui paraît complète. Un message sans fiche contact est gardé ; celui d'un
   * visiteur du site, non : aucune campagne ne peut l'atteindre, il n'a rien à arrêter.
   */
  async messagesARelire(
    tenantId: string,
    jours = 30,
    limite = 2000,
  ): Promise<{
    scannes: number;
    messages: Array<{ messageId: string; conversationId: string; contactId: string | null; waId: string; profileName: string | null; body: string; recuLe: string }>;
  }> {
    const res = await this.pool.query<{
      id: string; conversation_id: string; contact_id: string | null; wa_id: string;
      profile_name: string | null; body: string; created_at: Date;
    }>(
      `select m.id, m.conversation_id, ct.id as contact_id, cv.wa_id, ct.profile_name, m.body, m.created_at
         from conversation_messages m
         join conversations cv on cv.id = m.conversation_id
         left join contacts ct on ct.id = cv.contact_id and ct.tenant_id = cv.tenant_id
        where cv.tenant_id = $1
          and m.direction = 'in'
          and m.body is not null and btrim(m.body) <> ''
          and m.created_at >= now() - make_interval(days => $2::int)
          and (ct.id is null or (ct.opt_in_status <> 'opted_out' and ct.deleted_at is null))
          and not ${estVisiteurSql('cv.wa_id')}
        order by m.created_at desc
        limit $3`,
      [tenantId, Math.min(Math.max(1, jours), 365), Math.min(Math.max(1, limite), 5000)],
    );
    return {
      scannes: res.rows.length,
      messages: res.rows.map((r) => ({
        messageId: r.id,
        conversationId: r.conversation_id,
        contactId: r.contact_id,
        waId: r.wa_id,
        profileName: r.profile_name,
        body: r.body,
        recuLe: r.created_at.toISOString(),
      })),
    };
  }

  /**
   * Id du contact actif d'un wa_id (`MATCH_BY_WAID_SQL`), pour relier à sa fiche un run de scénario déclenché par
   * une automation. null = aucune fiche, rien à relier.
   */
  async findIdByWaId(tenantId: string, waId: string): Promise<string | null> {
    const res = await this.pool.query<{ id: string }>(
      `select id from contacts where tenant_id = $1 and deleted_at is null
         ${MATCH_BY_WAID_SQL}`,
      [tenantId, waId],
    );
    return res.rows[0]?.id ?? null;
  }

  /**
   * Écrit des champs de fiche HORS transaction : retire, puis pose (une valeur vide reçue RETIRE le champ). La même
   * écriture que `ecrireChampsFiche` du store des campagnes, qui exige la transaction de la campagne ; ici, les champs
   * HubSpot importés au changement d'étape d'un deal, avant l'enfilement (`POST /hubspot/deal-stage`, lot 3a). N'émet
   * aucun événement d'automation.
   */
  async ecrireChampsFiche(tenantId: string, contactId: string, champs: ChampsFiche): Promise<void> {
    await this.pool.query(
      `update contacts set fields = (fields - $4::text[]) || $3::jsonb, updated_at = now()
       where tenant_id = $1 and id = $2 and deleted_at is null`,
      [tenantId, contactId, JSON.stringify(champs.poser), [...champs.retirer]],
    );
  }

  /**
   * `wa_id` d'un contact (numéro en chiffres nus, sinon BSUID, sinon visiteur), réciproque de `findIdByWaId`, quand un
   * événement part d'une fiche. null = contact absent, ou sans identité joignable.
   */
  async waIdOfContact(tenantId: string, contactId: string): Promise<string | null> {
    const res = await this.pool.query<{ phone_e164: string | null; bsuid: string | null; visiteur_id: string | null }>(
      `select phone_e164, bsuid, visiteur_id from contacts where id = $1 and tenant_id = $2 and deleted_at is null`,
      [contactId, tenantId],
    );
    const r = res.rows[0];
    if (!r) return null;
    // Règle de routage = `waIdOf` (crm/identity), la définition de référence : une copie divergerait.
    return waIdOf(r.phone_e164, r.bsuid, r.visiteur_id);
  }

  /**
   * Les fiches actives que désigne chacune des clés données, en une requête (API publique, `resoudreFiche`).
   * Chaque clé est unique par espace, donc au plus quatre lignes ; c'est `resoudreFiche` qui juge si elles
   * désignent la même personne. `contactId` doit avoir la forme d'un UUID (sinon `22P02`) ; le numéro est en E.164.
   */
  async chercherParCles(tenantId: string, cles: ClesNormalisees): Promise<FicheIdentite[]> {
    if (!cles.contactId && !cles.externalId && !cles.phoneE164 && !cles.bsuid) return [];
    const res = await this.pool.query<{ id: string; external_id: string | null; phone_e164: string | null; bsuid: string | null }>(
      `select id, external_id, phone_e164, bsuid from contacts
        where tenant_id = $1 and deleted_at is null
          and (id = $2::uuid or external_id = $3 or phone_e164 = $4 or bsuid = $5)
        limit 4`,
      // `|| null` et pas `?? null` : une chaîne vide vaut absence, sinon un `contactId` vide lèverait `22P02` et une
      // clé vide chercherait `''`.
      [tenantId, cles.contactId || null, cles.externalId || null, cles.phoneE164 || null, cles.bsuid || null],
    );
    return res.rows.map((r) => ({ id: r.id, externalId: r.external_id, phoneE164: r.phone_e164, bsuid: r.bsuid }));
  }

  /**
   * Crée une fiche nue pour l'API publique, par son numéro ou à défaut son BSUID. `on conflict ... do update` et
   * non `do nothing` : une fiche supprimée qui porte encore ce numéro est ressuscitée, ses clés gardées
   * (`coalesce`). Mais seulement si les clés demandées tiennent : le `where` du `do update` refuse une fiche qui
   * porte un autre identifiant externe ou BSUID, et c'est « conflit », sans rien avoir écrit. Une violation d'un
   * autre index unique rend « conflit » aussi ; `resoudreFiche` relit alors la base.
   */
  async creerFicheApi(
    tenantId: string,
    cles: { phoneE164?: string; bsuid?: string; externalId?: string },
    { neeDe }: { neeDe?: NeeDe } = {},
  ): Promise<CreationFiche> {
    if (!cles.phoneE164 && !cles.bsuid) throw new Error('creerFicheApi : un numéro ou un BSUID est requis');
    // Sans numéro (un BSUID seul), la fiche compte comme une création : `resoudreFiche` n'appelle ceci qu'après n'avoir
    // trouvé aucune fiche.
    await this.verifierPlaceContacts(tenantId, cles.phoneE164 ? [cles.phoneE164] : [], cles.phoneE164 ? 0 : 1);
    const conflit = cles.phoneE164
      ? 'on conflict (tenant_id, phone_e164) where phone_e164 is not null'
      : 'on conflict (tenant_id, bsuid) where bsuid is not null';
    try {
      // La fiche naît `unknown` ; le consentement s'écrit ensuite (`ecrireConsentementParId`, autorité `api`, qui ne lève
      // jamais un STOP). La liste de refus la fait naître en STOP.
      const neuf = colonnesNeuves('refus', `'unknown'`, 'null::text', 'false');
      const res = await this.pool.query<{ id: string; created: boolean; external_id: string | null; phone_e164: string | null; bsuid: string | null }>(
        `with ${cteRefus({ espace: '$1::uuid', empreintes: '$5', tel: '$2', bsuid: '$3' })}
         insert into contacts (tenant_id, phone_e164, bsuid, external_id, opt_in_status, opt_in_source, opt_out_at, rcs_optout_at)
         select $1::uuid, $2::text, $3::text, $4::text, ${neuf.statut}, ${neuf.source}, ${neuf.optOutAt}, ${neuf.rcsOptoutAt}
           from refus
         ${conflit}
         do update set
           external_id = coalesce(contacts.external_id, excluded.external_id),
           bsuid = coalesce(contacts.bsuid, excluded.bsuid),
           deleted_at = null,
           updated_at = now()
         where (contacts.external_id is null or excluded.external_id is null or contacts.external_id = excluded.external_id)
           and (contacts.bsuid is null or excluded.bsuid is null or contacts.bsuid = excluded.bsuid)
         returning id, (xmax = 0) as created, external_id, phone_e164, bsuid`,
        // `|| null` : une chaîne vide vaut absence ; sinon `{ phoneE164: '' }` insérerait un numéro vide qui occuperait
        // ensuite l'index du numéro.
        [tenantId, cles.phoneE164 || null, cles.bsuid || null, cles.externalId || null,
          empreintesDeLaFiche(tenantId, { phoneE164: cles.phoneE164 || null, bsuid: cles.bsuid || null })],
      );
      const r = res.rows[0];
      // Aucune ligne : la fiche de ce numéro (ou BSUID) porte une autre clé, le `where` a tout refusé.
      if (!r) return 'conflit';
      if (neeDe && r.created) await this.noterNaissance(tenantId, r.id, neeDe);
      return { id: r.id, created: r.created, externalId: r.external_id, phoneE164: r.phone_e164, bsuid: r.bsuid };
    } catch (err) {
      if (estUnicite(err)) return 'conflit';
      throw err;
    }
  }

  /**
   * La marque d'une fiche que cet appel vient d'INSÉRER (`created`, jamais une fiche retrouvée ni ressuscitée), posée une
   * fois (`nee_de is null`). 🔴 AU MIEUX, DANS UNE ÉCRITURE À PART : la nommer dans l'`insert` ferait de 0309 une
   * migration bloquante pour tout envoi qui crée une fiche. Une panne (colonne pas encore là, base qui hoquette) laisse
   * la fiche sans marque, donc gardée au premier 131026 : le comportement d'avant le lot, jamais un envoi refusé.
   */
  private async noterNaissance(tenantId: string, contactId: string, neeDe: NeeDe): Promise<void> {
    try {
      await this.pool.query(
        'update contacts set nee_de = $3 where tenant_id = $1 and id = $2 and nee_de is null',
        [tenantId, contactId, neeDe],
      );
    } catch (err) {
      journaliser('warn', 'fiche_naissance_non_notee', { tenantId, neeDe, erreur: messageDe(err) });
    }
  }

  /**
   * Rattache à une fiche les clés qu'elle ne porte pas encore, sans jamais remplacer une clé portée. Tout ou rien,
   * tenu par le `where` : si une seule clé est portée autrement (y compris par une écriture concurrente), rien
   * n'est touché et c'est « conflit ». Aucune ligne rendue : on relit pour distinguer une fiche absente du conflit.
   * Rattacher un numéro à une fiche qui n'avait qu'un BSUID change son adresse WhatsApp (`waIdOf` préfère le numéro).
   */
  async rattacherCles(
    tenantId: string,
    contactId: string,
    cles: { externalId?: string; phoneE164?: string; bsuid?: string },
  ): Promise<'ok' | 'conflit' | 'absente'> {
    // Une chaîne vide vaut absence : sinon `coalesce` poserait `''`, qui bloquerait ensuite cette valeur pour toute
    // autre fiche de l'espace.
    const voulu = {
      externalId: cles.externalId || undefined,
      phoneE164: cles.phoneE164 || undefined,
      bsuid: cles.bsuid || undefined,
    };
    try {
      const res = await this.pool.query<{ external_id: string | null; phone_e164: string | null; bsuid: string | null }>(
        `update contacts
            set external_id = coalesce(external_id, $3),
                phone_e164 = coalesce(phone_e164, $4),
                bsuid = coalesce(bsuid, $5),
                updated_at = now()
          where tenant_id = $1 and id = $2 and deleted_at is null
            and ($3::text is null or external_id is null or external_id = $3)
            and ($4::text is null or phone_e164 is null or phone_e164 = $4)
            and ($5::text is null or bsuid is null or bsuid = $5)
          returning external_id, phone_e164, bsuid`,
        [tenantId, contactId, voulu.externalId ?? null, voulu.phoneE164 ?? null, voulu.bsuid ?? null],
      );
      const r = res.rows[0];
      if (!r) {
        const existe = await this.pool.query(
          'select 1 from contacts where tenant_id = $1 and id = $2 and deleted_at is null',
          [tenantId, contactId],
        );
        return (existe.rowCount ?? 0) > 0 ? 'conflit' : 'absente';
      }
      const tient = (v: string | undefined, porte: string | null): boolean => v === undefined || v === porte;
      return tient(voulu.externalId, r.external_id) && tient(voulu.phoneE164, r.phone_e164) && tient(voulu.bsuid, r.bsuid) ? 'ok' : 'conflit';
    } catch (err) {
      if (estUnicite(err)) return 'conflit';
      throw err;
    }
  }

  /** Pose ou remplace l'identifiant externe (`PATCH /v1/contacts/{contactId}`). Porté ailleurs : « conflit ». */
  async poserExternalId(tenantId: string, contactId: string, externalId: string): Promise<'ok' | 'conflit' | 'absente'> {
    try {
      const res = await this.pool.query(
        `update contacts set external_id = $3, updated_at = now()
          where tenant_id = $1 and id = $2 and deleted_at is null`,
        [tenantId, contactId, externalId],
      );
      return (res.rowCount ?? 0) > 0 ? 'ok' : 'absente';
    } catch (err) {
      if (estUnicite(err)) return 'conflit';
      throw err;
    }
  }

  /**
   * Écrit ce que l'API publique demande sur une fiche déjà résolue, en une requête : fusion des champs, retrait
   * des clés vidées, union puis retrait des étiquettes, nom (même ordre que `applyEdits`).
   * 🔴 `deleted_at is null` dans le `where` : une purge passée entre `resoudreFiche` et l'écriture ne doit pas
   * réécrire une fiche anonymisée (rend `false`, donc `unknown_contact`). Une seule requête sans transaction :
   * `/v1/contacts/batch` en lance plusieurs à la fois sur un pool partagé avec l'Inbox. N'émet aucun événement
   * d'automation (aucun chemin de masse n'émet).
   */
  async editerFicheApi(tenantId: string, contactId: string, e: EditionFicheApi): Promise<boolean> {
    const res = await this.pool.query(
      `update contacts
          set fields = (coalesce(fields, '{}'::jsonb) || $3::jsonb) - $4::text[],
              -- Sans etiquette a ajouter ni a retirer, la liste n est pas reecrite (ni triee, ni dedoublonnee),
              -- comme applyEdits qui n y touche pas dans ce cas.
              tags = case when cardinality($5::text[]) + cardinality($6::text[]) = 0 then tags
                          else (select coalesce(array_agg(distinct t), '{}')
                                  from unnest(coalesce(tags, '{}') || $5::text[]) t
                                 where t <> all($6::text[]))
                     end,
              profile_name = case when $7::boolean then $8::text else profile_name end,
              updated_at = now()
        where tenant_id = $1 and id = $2 and deleted_at is null`,
      [
        tenantId, contactId, JSON.stringify(e.fields), e.removeFields, e.addTags, e.removeTags,
        e.profileName !== undefined, e.profileName ?? null,
      ],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * Parmi `noms`, les étiquettes que l'espace ne connaît pas (ni déclarées, ni portées), selon la définition de
   * `PgTagStore.listDistinct` : l'API refuse ce que la console ne montre pas. `tags @> array[n]` est servi par
   * `contacts_tags_gin`.
   */
  async etiquettesInconnues(tenantId: string, noms: string[]): Promise<string[]> {
    if (noms.length === 0) return [];
    const res = await this.pool.query<{ nom: string }>(
      `select n as nom from unnest($2::text[]) n
        where not exists (select 1 from tags where tenant_id = $1 and name = n)
          and not exists (select 1 from contacts where tenant_id = $1 and tags @> array[n])`,
      [tenantId, noms],
    );
    return res.rows.map((r) => r.nom);
  }

  /** Tout ce que l'API rend d'une fiche, en une requête. Une fiche supprimée n'existe plus : `null`, donc 404.
   *  `contactId` doit avoir la forme d'un UUID (l'appelant le vérifie). */
  async lireFicheApi(tenantId: string, contactId: string): Promise<FicheApiLigne | null> {
    const res = await this.pool.query<{
      id: string; external_id: string | null; phone_e164: string | null; bsuid: string | null; profile_name: string | null;
      fields: Record<string, unknown> | null; tags: string[] | null; opt_in_status: string; opt_in_source: string | null;
      opt_out_at: Date | null; rcs_optout_at: Date | null; blocked_at: Date | null;
      whatsapp_joignable: boolean | null; whatsapp_joignable_le: Date | null; created_at: Date;
      risque_niveau: NiveauRisque | null; risque_score: number | null; risque_raisons: RaisonRisque[] | null; risque_calcule_le: Date | null;
    } & LigneAnalyseFiche>(
      // Colonnes du risque et de l'analyse nommées : leurs migrations passent avant ce code, sinon 42703.
      `select id, external_id, phone_e164, bsuid, profile_name, fields, tags, opt_in_status, opt_in_source,
              opt_out_at, rcs_optout_at, blocked_at, whatsapp_joignable, whatsapp_joignable_le, created_at,
              risque_niveau, risque_score, risque_raisons, risque_calcule_le, ${COLONNES_ANALYSE_FICHE.join(', ')}
         from contacts
        where tenant_id = $1 and id = $2 and deleted_at is null`,
      [tenantId, contactId],
    );
    const r = res.rows[0];
    if (!r) return null;
    const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);
    return {
      id: r.id, externalId: r.external_id, phoneE164: r.phone_e164, bsuid: r.bsuid, profileName: r.profile_name,
      fields: r.fields ?? {}, tags: r.tags ?? [], optInStatus: r.opt_in_status, optInSource: r.opt_in_source,
      optOutAt: iso(r.opt_out_at), rcsOptoutAt: iso(r.rcs_optout_at), blockedAt: iso(r.blocked_at),
      whatsappJoignable: r.whatsapp_joignable, whatsappJoignableLe: iso(r.whatsapp_joignable_le),
      risqueNiveau: r.risque_niveau ?? null, risqueScore: r.risque_score ?? null, risqueRaisons: r.risque_raisons ?? [],
      risqueCalculeLe: iso(r.risque_calcule_le ?? null),
      analyse: analyseDeLaLigne(r),
      createdAt: r.created_at.toISOString(),
    };
  }

  /**
   * La dernière analyse et son résumé pour une PAGE de fiches, en UNE requête (le MCP liste jusqu'à 100 contacts :
   * une lecture par fiche ferait cent allers-retours). Une fiche absente de la carte est inconnue de l'espace.
   */
  async analysesEtResumes(tenantId: string, contactIds: readonly string[]): Promise<Map<string, AnalyseEtResume>> {
    const ids = [...new Set(contactIds)];
    if (ids.length === 0) return new Map();
    const res = await this.pool.query<{ id: string; resume: string | null } & LigneAnalyseFiche>(
      `select c.id, ${SELECT_ANALYSE_ET_RESUME}
         from contacts c ${JOINTURE_RESUME}
        where c.tenant_id = $1 and c.id = any($2::uuid[]) and c.deleted_at is null`,
      [tenantId, ids],
    );
    return new Map(res.rows.map((r) => [r.id, { analyse: analyseDeLaLigne(r), resume: r.resume }]));
  }

  /**
   * Le fil de chaque contact d'une page, en UNE requête : c'est lui que désigne le champ `lien_conversation` de la fiche
   * (plan `docs/superpowers/plans/2026-12-01-lien-conversation.md`). Un contact absent de la carte n'a pas de fil.
   * 🔴 Le rattachement est `CONVERSATION_DU_CONTACT_SQL`, cité et jamais réécrit : un fil créé AVANT la fiche garde
   * `contact_id` nul et se retrouve par son `wa_id`. Deux fils (numéro et BSUID) : le plus récent.
   */
  async filsDesContacts(tenantId: string, contactIds: readonly string[]): Promise<Map<string, string>> {
    const ids = [...new Set(contactIds)];
    if (ids.length === 0) return new Map();
    const res = await this.pool.query<{ contact_id: string; conversation_id: string | null }>(
      `select f.id as contact_id, ${filDeLaFicheSql('f')} as conversation_id
         from contacts f where f.tenant_id = $1 and f.id = any($2::uuid[]) and f.deleted_at is null`,
      [tenantId, ids],
    );
    return new Map(res.rows.flatMap((r) => (r.conversation_id === null ? [] : [[r.contact_id, r.conversation_id] as [string, string]])));
  }

  /**
   * La même lecture pour UN contact désigné par son `wa_id` (l'outil « Lire la fiche » de l'agent IA, qui ne
   * connaît que le fil du tour). `null` = contact inconnu de l'espace. Résolution par le fragment partagé.
   */
  async analyseEtResumeParWaId(tenantId: string, waId: string): Promise<AnalyseEtResume | null> {
    const res = await this.pool.query<{ resume: string | null } & LigneAnalyseFiche>(
      `select ${SELECT_ANALYSE_ET_RESUME}
         from contacts c ${JOINTURE_RESUME}
        where c.tenant_id = $1 and c.deleted_at is null and ${matchWaIdPredicat('c.', '$2')}
        order by (c.phone_e164 = '+' || $2) desc limit 1`,
      [tenantId, waId],
    );
    const r = res.rows[0];
    return r ? { analyse: analyseDeLaLigne(r), resume: r.resume } : null;
  }

  /**
   * Les colonnes du risque, nommées par les trois `select` qui alimentent `rowToContact` : un `select` qui les
   * oublierait rendrait « pas encore calculé » sur une fiche calculée, sans erreur. Leur migration passe avant ce code.
   */
  private static readonly COLONNES_RISQUE = 'risque_niveau, risque_score, risque_raisons, risque_calcule_le';

  /** Le risque d'une ligne ; un niveau sans date de calcul rend `null` plutôt qu'une date inventée. */
  private static risqueDeLaLigne(r: {
    risque_niveau?: NiveauRisque | null; risque_score?: number | null; risque_raisons?: RaisonRisque[] | null; risque_calcule_le?: Date | null;
  }): RisqueContact | null {
    if (!r.risque_niveau || !r.risque_calcule_le) return null;
    return {
      niveau: r.risque_niveau,
      score: r.risque_niveau === 'inconnu' ? null : (r.risque_score ?? null),
      raisons: r.risque_raisons ?? [],
      calculeLe: r.risque_calcule_le.toISOString(),
    };
  }

  private static rowToContact(r: {
    id: string; external_id?: string | null; phone_e164: string | null; bsuid: string | null; visiteur_id?: string | null; profile_name: string | null;
    opt_in_status: string; fields: Record<string, unknown>; tags: string[] | null; created_at: Date; blocked_at?: Date | null;
    whatsapp_joignable?: boolean | null; whatsapp_joignable_le?: Date | null;
    risque_niveau?: NiveauRisque | null; risque_score?: number | null; risque_raisons?: RaisonRisque[] | null; risque_calcule_le?: Date | null;
  }): ContactRow {
    return {
      id: r.id,
      // `?? null`, pour la même raison que `whatsappJoignable` juste en dessous.
      externalId: r.external_id ?? null,
      phoneE164: r.phone_e164, bsuid: r.bsuid, ...(r.visiteur_id ? { visiteurId: r.visiteur_id } : {}),
      profileName: r.profile_name, optInStatus: r.opt_in_status,
      fields: r.fields, tags: r.tags ?? [], createdAt: r.created_at.toISOString(),
      blockedAt: r.blocked_at ? r.blocked_at.toISOString() : null,
      // `?? null`, jamais `undefined` : un `undefined` disparaîtrait du corps JSON, et l'écran lirait une clé absente
      // là où il attend « jamais mesuré ». Garde pour un objet construit sans ces clés (un faux de test).
      whatsappJoignable: r.whatsapp_joignable ?? null,
      whatsappJoignableLe: r.whatsapp_joignable_le ? r.whatsapp_joignable_le.toISOString() : null,
      risque: PgContactStore.risqueDeLaLigne(r),
    };
  }
  private static readonly SELECT_ONE =
    `select id, phone_e164, bsuid, visiteur_id, external_id, profile_name, opt_in_status, fields, tags, created_at, blocked_at,
            whatsapp_joignable, whatsapp_joignable_le, ${PgContactStore.COLONNES_RISQUE}
       from contacts where id = $1 and tenant_id = $2 and deleted_at is null`;

  /** Un contact par id, scopé tenant. null si absent, supprimé ou d'un autre tenant. */
  async getById(tenantId: string, contactId: string): Promise<ContactRow | null> {
    const res = await this.pool.query(PgContactStore.SELECT_ONE, [contactId, tenantId]);
    const r = res.rows[0];
    return r ? PgContactStore.rowToContact(r) : null;
  }

  /**
   * Édite un contact (fiche) en une transaction, ligne verrouillée : fusion des champs (seules les clés fournies),
   * ajout et retrait de tags. Rend le contact à jour, ou null s'il n'existe pas dans le tenant ou s'il est
   * supprimé (404). `consentementChange` : le statut demandé a réellement été écrit (faux s'il était déjà en place, ou
   * sans `optInStatus`) ; la route ne journalise le consentement que dans ce cas.
   */
  async applyEdits(
    tenantId: string,
    contactId: string,
    edits: {
      fields: Record<string, string>; removeFields?: string[]; addTags: string[]; removeTags: string[];
      profileName?: string | null;
      /** Consentement posé à la main depuis la fiche (voir l'écriture plus bas). */
      optInStatus?: 'opted_in' | 'opted_out';
    },
  ): Promise<{ contact: ContactRow; addedTags: string[]; consentementChange: boolean } | null> {
    const ecrit = await enTransaction(this.pool, async (client) => {
      // Les tags d'avant, lus sous le verrou : seul moyen de savoir lesquels sont réellement nouveaux, et « tag
      // ajouté » relance un scénario.
      // 🔴 `deleted_at is null` ICI, sous le verrou, et pas seulement dans la relecture : les écritures qui suivent
      // n'ont que `id` et `tenant_id`. Une fiche purgée garde son identifiant (lignes de campagne, journal), et
      // la réécrire y rattacherait de nouveau un nom, des champs, des étiquettes, ou lèverait le refus que la purge
      // garde exprès. Face à une purge concurrente : validée avant, la ligne est invisible ici ; écrite mais pas
      // validée, on attend son verrou puis Postgres réévalue ce `where` ; verrouillée ici d'abord, la purge attend.
      const exists = await client.query<{ tags: string[] | null }>('select tags from contacts where id = $1 and tenant_id = $2 and deleted_at is null for update', [contactId, tenantId]);
      if ((exists.rowCount ?? 0) === 0) return null;
      if (Object.keys(edits.fields).length > 0) {
        // Fusion : n'écrase que les clés fournies.
        await client.query('update contacts set fields = fields || $3::jsonb, updated_at = now() where id = $1 and tenant_id = $2', [contactId, tenantId, JSON.stringify(edits.fields)]);
      }
      if (edits.removeFields && edits.removeFields.length > 0) {
        // Retire les clés jsonb (`- text[]`) : purge la valeur du champ sur ce contact, pas la définition.
        await client.query('update contacts set fields = fields - $3::text[], updated_at = now() where id = $1 and tenant_id = $2', [contactId, tenantId, edits.removeFields]);
      }
      if (edits.profileName !== undefined) {
        // Nom (profile_name) éditable ; null = vider. Le téléphone et le BSUID (clés d'identité/routage) restent hors édition.
        await client.query('update contacts set profile_name = $3, updated_at = now() where id = $1 and tenant_id = $2', [contactId, tenantId, edits.profileName]);
      }
      // Une décision d'opérateur devant la fiche (autorité `fiche`, qui lève un STOP). La source 'crm' distingue un
      // `opted_out` posé ici d'un statut jamais renseigné. Un statut déjà en place ne réécrit ni sa date, ni sa source,
      // et ne s'annonce pas (`src/crm/transition-consentement.ts`).
      let passe = false;
      let leve = false;
      let consentementChange = false;
      if (edits.optInStatus !== undefined) {
        const r = await client.query<Pick<FicheDeLEcriture, 'ecrite' | 'passe' | 'leve'>>(
          ecritureDuConsentement({
            cible: 'where id = $1 and tenant_id = $2', espace: '$2',
            voulu: '$3::text', source: '$4::text', autorite: 'fiche', rendu: 'par_fiche',
          }),
          [contactId, tenantId, edits.optInStatus, 'crm'],
        );
        passe = r.rows[0]?.passe === true;
        leve = r.rows[0]?.leve === true;
        // Sans autre affectation, `ecrite` veut dire « le statut a changé » : c'est ce que la route journalise.
        consentementChange = r.rows[0]?.ecrite === true;
      }
      if (edits.addTags.length > 0) {
        await client.query(`update contacts set tags = (select coalesce(array_agg(distinct t), '{}') from unnest(tags || $3::text[]) t), updated_at = now() where id = $1 and tenant_id = $2`, [contactId, tenantId, edits.addTags]);
      }
      if (edits.removeTags.length > 0) {
        await client.query(`update contacts set tags = (select coalesce(array_agg(t), '{}') from unnest(tags) t where t <> all($3::text[])), updated_at = now() where id = $1 and tenant_id = $2`, [contactId, tenantId, edits.removeTags]);
      }
      const res = await client.query(PgContactStore.SELECT_ONE, [contactId, tenantId]);
      return { avant: exists.rows[0]?.tags ?? [], r: res.rows[0], passe, leve, consentementChange };
    });
    if (ecrit === null || !ecrit.r) return null;
    const avant = new Set(ecrit.avant);
    // Le retrait s'applique après l'ajout : un tag présent dans addTags et removeTags n'est pas sur le contact à la
    // fin. On se fie donc à l'état final écrit, pas au snapshot d'avant.
    const apres = new Set(PgContactStore.rowToContact(ecrit.r).tags);
    const contact = PgContactStore.rowToContact(ecrit.r);
    // Après le `commit`, jamais dans la transaction : on n'annonce que ce qui est enregistré, pas un refus qu'un
    // `rollback` viendrait d'annuler. Et seulement un vrai passage à `opted_out`.
    if (ecrit.passe) {
      await this.annoncer(tenantId, [waIdOf(contact.phoneE164, contact.bsuid, null)]);
    }
    // Un STOP levé depuis la fiche s'annonce de même, après le `commit`.
    if (ecrit.leve) await this.annoncerLeve(tenantId, [waIdOf(contact.phoneE164, contact.bsuid, null)]);
    return {
      contact,
      addedTags: edits.addTags.filter((t) => !avant.has(t) && apres.has(t)),
      consentementChange: ecrit.consentementChange,
    };
  }

  /**
   * 🔴 LE SEUL PASSAGE DES LECTURES PAR FILTRES VERS `buildContactWhere` (et `selecteurDeMasse` vers `buildBulkSelector`) :
   * le critère « a acheté dans la collection » (segments Shopify enrichis, lot 6a) y est REFUSÉ, jamais « personne »,
   * quand aucune lecture des collections n'a abouti pour l'espace ou qu'une collection demandée n'est pas connue
   * (`refusDesCollections`) ; de même le critère d'étiquette Shopify (lot 6b) tant qu'aucune synchronisation des étiquettes
   * n'a abouti (`refusDesEtiquettesShopify`), et le critère de segment Shopify (lot 6c) tant qu'un segment visé n'est pas
   * suivi et lu (`refusDesSegmentsShopify`), et le critère de segment Klaviyo (lot B2 de Klaviyo) de même
   * (`refusDesSegmentsKlaviyo`). Le refus est un `FiltreContactInvalide` : 400 aux routes, refus de l'outil au
   * MCP. Sans ces critères, rien n'est lu. `tests/collections-refus.test.ts` et `tests/etiquettes-refus.test.ts` exigent
   * qu'aucune lecture de ce magasin ne l'esquive.
   */
  private async ouFiltres(tenantId: string, filters: ContactFilters): Promise<{ where: string; params: unknown[] }> {
    await this.exigerSegmentsShopifyLus(tenantId, filters);
    return buildContactWhere(tenantId, filters);
  }

  private async selecteurDeMasse(tenantId: string, target: BulkTarget): Promise<{ where: string; params: unknown[] }> {
    if ('filters' in target) await this.exigerSegmentsShopifyLus(tenantId, target.filters);
    return buildBulkSelector(tenantId, target);
  }

  private async exigerSegmentsShopifyLus(tenantId: string, filters: ContactFilters): Promise<void> {
    const refus = await refusDesCollections(this.pool, tenantId, collectionsDesFiltres(filters.fieldFilters))
      ?? await refusDesEtiquettesShopify(this.pool, tenantId, etiquettesShopifyDesFiltres(filters.fieldFilters))
      ?? await refusDesSegmentsShopify(this.pool, tenantId, segmentsShopifyDesFiltres(filters.fieldFilters))
      ?? await refusDesSegmentsKlaviyo(this.pool, tenantId, segmentsKlaviyoDesFiltres(filters.fieldFilters));
    if (refus !== null) throw new FiltreContactInvalide(refus);
  }

  /**
   * Requête filtrée et paginée (« Liste de contacts » de campagne, mini-CRM), scopée tenant, `deleted_at is null`
   * toujours posé. 🔴 L'ordre est TOTAL (`created_at`, puis `id`) : un import pose la même date sur tout un lot, et sans
   * départage deux pages de la liste pouvaient montrer la même fiche et en perdre une autre.
   */
  async query(tenantId: string, filters: ContactFilters, limit = 100, offset = 0): Promise<ContactRow[]> {
    const capped = Math.min(Math.max(limit, 1), 500);
    const { where, params } = await this.ouFiltres(tenantId, filters);
    const limitRef = `$${params.length + 1}`;
    const offsetRef = `$${params.length + 2}`;
    const res = await this.pool.query<{
      id: string; phone_e164: string | null; bsuid: string | null; profile_name: string | null;
      opt_in_status: string; fields: Record<string, unknown>; tags: string[] | null; created_at: Date;
    }>(
      `select id, phone_e164, bsuid, visiteur_id, external_id, profile_name, opt_in_status, fields, tags, created_at, blocked_at,
              whatsapp_joignable, whatsapp_joignable_le, ${PgContactStore.COLONNES_RISQUE}
       from contacts where ${where}
       order by created_at desc, id desc limit ${limitRef} offset ${offsetRef}`,
      [...params, capped, Math.max(offset, 0)],
    );
    return res.rows.map(PgContactStore.rowToContact);
  }

  /**
   * Combien de fiches ont chaque champ rempli, et combien de fiches existent en tout, pour que le sélecteur montre
   * qu'un champ voisin est vide. Une seule passe sur les contacts (`jsonb_each_text`), même population que le reste
   * du CRM ; une valeur vide compte comme absente, comme pour le résolveur de variables à l'envoi.
   */
  async fieldUsage(tenantId: string): Promise<{ total: number; parChamp: Record<string, number> }> {
    const [remplis, total] = await Promise.all([
      this.pool.query<{ cle: string; n: string }>(
        `select e.k as cle, count(*)::text as n
           from contacts c, lateral jsonb_each_text(coalesce(c.fields, '{}'::jsonb)) as e(k, v)
          where c.tenant_id = $1 and c.deleted_at is null and btrim(e.v) <> ''
          group by e.k`,
        [tenantId],
      ),
      this.pool.query<{ n: string }>(
        `select count(*)::text as n from contacts where tenant_id = $1 and deleted_at is null`,
        [tenantId],
      ),
    ]);
    const parChamp: Record<string, number> = {};
    for (const r of remplis.rows) parChamp[r.cle] = Number(r.n);
    return { total: Number(total.rows[0]?.n ?? 0), parChamp };
  }

  /** Nombre de contacts correspondant aux filtres (« N contacts » avant de fixer le débit). */
  async count(tenantId: string, filters: ContactFilters): Promise<number> {
    const { where, params } = await this.ouFiltres(tenantId, filters);
    const res = await this.pool.query<{ n: string }>(`select count(*)::text as n from contacts where ${where}`, params);
    return Number(res.rows[0]?.n ?? 0);
  }

  /**
   * Ce que l'espace permet de cibler en commandes (`SuiviSegments`) : sa boutique, branchée ou coupée, ou rien. Shopify,
   * sinon WooCommerce (lot 3) : un espace n'a qu'une plateforme. Une boutique WooCommerce n'a ni collections ni étiquettes
   * lues ; son rattrapage est celui du moteur commun.
   */
  async suiviSegments(tenantId: string): Promise<SuiviSegments> {
    const res = await this.pool.query<{ devise: string | null; commandes_depuis: Date; coupee_le: Date | null; etat: string }>(
      `select devise, commandes_depuis, coupee_le, etat from shopify_boutiques where tenant_id = $1`,
      [tenantId],
    );
    const b = res.rows[0];
    if (!b) {
      const w = (await this.pool.query<{ devise: string | null; commandes_depuis: Date; coupee_le: Date | null; etat: string }>(
        `select devise, commandes_depuis, coupee_le, etat from woocommerce_boutiques where tenant_id = $1`,
        [tenantId],
      )).rows[0];
      if (!w) return { boutique: null };
      const rattrapage = await this.dernierRattrapage(tenantId, w.commandes_depuis);
      return {
        boutique: {
          plateforme: 'woocommerce', devise: w.devise, commandesDepuis: w.commandes_depuis, coupeeLe: w.etat === 'coupee' ? w.coupee_le : null,
          ...(rattrapage ? { rattrapage } : {}),
        },
      };
    }
    const [rattrapage, collectionsLuesLe, etiquettesSynchroLe] = await Promise.all([
      this.dernierRattrapage(tenantId, b.commandes_depuis), this.collectionsLuesLe(tenantId), this.etiquettesSynchroLe(tenantId),
    ]);
    // `coupee_le` ne vaut que pour une boutique coupée : un rebranchement la remet à nul, mais rien ne coûte de le redire.
    return {
      boutique: {
        plateforme: 'shopify', devise: b.devise, commandesDepuis: b.commandes_depuis, coupeeLe: b.etat === 'coupee' ? b.coupee_le : null,
        ...(rattrapage ? { rattrapage } : {}),
        ...(collectionsLuesLe ? { collectionsLuesLe } : {}),
        ...(etiquettesSynchroLe ? { etiquettesSynchroLe } : {}),
      },
    };
  }

  /**
   * La dernière synchronisation ABOUTIE des étiquettes Shopify (segments Shopify enrichis, lot 6b, migration 0319). AU
   * MIEUX, comme les collections : une lecture en panne la tait, elle ne fait jamais échouer le suivi.
   */
  private async etiquettesSynchroLe(tenantId: string): Promise<Date | null> {
    try {
      const res = await this.pool.query<{ synchro_le: Date | null }>(`select synchro_le from shopify_etiquettes_synchro where tenant_id = $1`, [tenantId]);
      return res.rows[0]?.synchro_le ?? null;
    } catch (err) {
      journaliser('warn', 'suivi_etiquettes_illisible', { tenantId, erreur: messageDe(err) });
      return null;
    }
  }

  /**
   * La dernière lecture ABOUTIE des collections des produits achetés (segments Shopify enrichis, lot 6a, migration 0314).
   * AU MIEUX, comme le rattrapage : une lecture en panne la tait, elle ne fait jamais échouer le suivi.
   */
  private async collectionsLuesLe(tenantId: string): Promise<Date | null> {
    try {
      const res = await this.pool.query<{ lue_le: Date | null }>(`select lue_le from shopify_collections_lecture where tenant_id = $1`, [tenantId]);
      return res.rows[0]?.lue_le ?? null;
    } catch (err) {
      journaliser('warn', 'suivi_collections_illisible', { tenantId, erreur: messageDe(err) });
      return null;
    }
  }

  /**
   * Le dernier rattrapage TERMINÉ des commandes (segments Shopify enrichis, lot 5, migration 0313) : la fenêtre relue et
   * sa fin. 🔴 Seulement s'il a fini APRÈS le début du suivi courant (`commandes_depuis`) : le rattrapage a lu jusqu'à sa
   * fin, le suivi reprend au branchement, donc rien ne manque entre les deux. Un rattrapage d'avant une coupure, un
   * effacement ou une autre boutique laisserait un trou : il n'est plus dit. AU MIEUX : une lecture en panne (la table pas
   * encore créée) le tait, elle ne fait jamais échouer le suivi, que la liste des contacts et `find_contacts` lisent.
   */
  private async dernierRattrapage(tenantId: string, commandesDepuis: Date): Promise<{ depuis: Date; le: Date } | null> {
    try {
      const res = await this.pool.query<{ fenetre_debut: Date; fini_le: Date }>(
        `select fenetre_debut, fini_le from shopify_reprises
          where tenant_id = $1 and genre = 'commandes' and statut = 'termine' and fini_le >= $2
          order by fini_le desc limit 1`,
        [tenantId, commandesDepuis],
      );
      const r = res.rows[0];
      return r ? { depuis: r.fenetre_debut, le: r.fini_le } : null;
    } catch (err) {
      journaliser('warn', 'suivi_rattrapage_illisible', { tenantId, erreur: messageDe(err) });
      return null;
    }
  }

  /**
   * LES PRODUITS DÉJÀ VUS dans les commandes de l'espace (segments Shopify enrichis, lot 3), pour choisir un critère :
   * jamais le catalogue, seulement ce que des commandes payées ont porté, les plus achetés d'abord. Une entrée par
   * produit et SKU (une variante), hors cartes cadeaux, que les critères n'acceptent pas. `recherche` cherche dans le
   * titre et le SKU, sans la casse, ses `%` et `_` pris à la lettre.
   */
  async produitsVus(tenantId: string, recherche: string | undefined, limite: number): Promise<ProduitVuVue[]> {
    const motif = recherche === undefined || recherche.trim() === '' ? null : `%${recherche.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const res = await this.pool.query<{ produit_id: string | null; sku: string | null; titre: string; variante_titre: string | null; commandes: number }>(
      `select l.produit_id, l.sku, min(l.titre) as titre, min(l.variante_titre) as variante_titre,
              count(distinct l.commande_id)::int as commandes
         from shopify_commande_lignes l
        where l.tenant_id = $1 and not l.carte_cadeau and (l.produit_id is not null or l.sku is not null)
          and ($2::text is null or l.titre ilike $2 or l.sku ilike $2 or l.variante_titre ilike $2)
        group by l.produit_id, l.sku
        order by commandes desc, titre, l.produit_id, l.sku
        limit $3`,
      [tenantId, motif, limite],
    );
    return res.rows.map((r) => ({ produitId: r.produit_id, sku: r.sku, titre: r.titre, varianteTitre: r.variante_titre, commandes: r.commandes }));
  }

  /** Liste paginée des contacts d'un tenant (les plus récents d'abord), éventuellement filtrée sur un tag. */
  async list(tenantId: string, limit = 100, offset = 0, tag?: string): Promise<ContactRow[]> {
    const t = tag?.trim();
    return this.query(tenantId, t ? { tags: [t] } : {}, limit, offset);
  }

  /**
   * Action en masse du mini-CRM sur la cible (ids ou filtres re-résolus, avec exclusions) : tags, un champ perso,
   * consentement. Une seule instruction ensembliste, scopée `tenant_id` et `deleted_at is null`. La valeur de champ
   * arrive validée et canonicalisée par la route. Rend le nombre de fiches écrites (aucune mutation -> 0) et celui des
   * fiches dont le STOP a été gardé : 🔴 l'action en masse ne lève pas un STOP (autorité `action_en_masse`), et une
   * bascule de consentement seule n'écrit que les fiches dont le statut change.
   */
  async applyEditsMany(tenantId: string, target: BulkTarget, edits: BulkEdits): Promise<IssueActionEnMasse> {
    const addTags = [...new Set((edits.addTags ?? []).map((t) => t.trim()).filter((t) => t !== ''))];
    const removeTags = [...new Set((edits.removeTags ?? []).map((t) => t.trim()).filter((t) => t !== ''))];
    const hasSet = edits.setField !== undefined && edits.setField.key.trim() !== '';
    const optIn = edits.setOptIn === 'opted_in' || edits.setOptIn === 'opted_out' ? edits.setOptIn : undefined;
    if (addTags.length === 0 && removeTags.length === 0 && !hasSet && optIn === undefined) return { affected: 0, stopsGardes: 0 };

    const sel = await this.selecteurDeMasse(tenantId, target);
    const params = [...sel.params];
    const add = (v: unknown): `$${number}` => { params.push(v); return `$${params.length}`; };
    const sets: string[] = [];
    if (addTags.length > 0 || removeTags.length > 0) {
      // Une seule assignation `tags =` (Postgres en refuse deux sur une colonne) : union dédupliquée puis retrait, en
      // un sous-select. Un `remove` vide donne `t <> all('{}')`, vrai partout, donc rien retiré.
      const addRef = add(addTags);
      const remRef = add(removeTags);
      sets.push(`tags = (select coalesce(array_agg(distinct t), '{}') from unnest(tags || ${addRef}::text[]) t where t <> all(${remRef}::text[]))`);
    }
    if (hasSet) {
      // Fusion jsonb : n'écrase que la clé posée.
      sets.push(`fields = fields || ${add(JSON.stringify({ [edits.setField!.key]: edits.setField!.value }))}::jsonb`);
    }
    if (optIn === undefined) {
      // Sans consentement, aucune ligne ne remonte : un `returning` remonterait une ligne par fiche pour toute action
      // en masse, un coût d'egress invisible.
      const res = await this.pool.query(`update contacts set ${sets.join(', ')}, updated_at = now() where ${sel.where}`, params);
      return { affected: res.rowCount ?? 0, stopsGardes: 0 };
    }
    /**
     * Le consentement, source 'crm' : une décision d'opérateur. Le rendu `compte` remonte UNE ligne : les deux nombres,
     * et les identités des seules fiches passées à `opted_out`, lues dans l'instruction (une relecture après coup
     * pourrait viser d'autres contacts, la cible étant des filtres). L'espace part dans un paramètre à lui : le
     * sélecteur ne garantit pas `$1` (une cible vide n'a aucun paramètre).
     */
    const res = await this.pool.query<CompteDeLEcriture>(
      ecritureDuConsentement({
        cible: `where ${sel.where}`, espace: add(tenantId), voulu: `${add(optIn)}::text`,
        source: `${add('crm')}::text`, autorite: 'action_en_masse', autres: sets, rendu: 'compte',
      }),
      params,
    );
    const compte = res.rows[0];
    if (compte && compte.passes.length > 0) {
      await this.annoncer(tenantId, compte.passes.map((p) => waIdOf(p.phone_e164, p.bsuid, null)));
    }
    return { affected: compte?.ecrites ?? 0, stopsGardes: compte?.gardes ?? 0 };
  }

  /**
   * Résout une cible de masse (identifiants ou filtres) en liste d'identifiants. `limite` borne la sélection par
   * filtres ; l'appelant passe `plafond + 1` pour distinguer « pile au plafond » de « au-dessus ». La branche par
   * identifiants explicites n'est pas bornée : la tronquer enverrait une campagne à un sous-ensemble silencieux.
   */
  async contactIdsForTarget(tenantId: string, target: BulkTarget, limite?: number): Promise<string[]> {
    if ('ids' in target) {
      if (target.ids.length === 0) return [];
      const res = await this.pool.query<{ id: string }>(
        `select id from contacts where tenant_id = $1 and id = any($2::uuid[])`,
        [tenantId, target.ids],
      );
      return res.rows.map((r) => r.id);
    }
    /**
     * Les exclusions sont dans le `WHERE`, donc avant le `LIMIT` : retirées en mémoire après la troncature, elles
     * feraient sous-envoyer une campagne en silence (les éligibles au-delà de la fenêtre jamais atteints).
     */
    const sel = await this.selecteurDeMasse(tenantId, target);
    /**
     * Pas de borne haute sur une limite demandée : le plafond de campagne se relève en configuration, et un
     * `Math.min` écraserait en silence une limite plus grande (sous-envoi que l'écran ne montrerait pas). Les
     * 100 000 ne bornent que l'appel sans limite (la purge), qui refuse de matérialiser la table entière.
     */
    const cap = limite === undefined ? 100_000 : Math.max(1, Math.round(limite));
    const res = await this.pool.query<{ id: string }>(
      `select id from contacts where ${sel.where} order by created_at desc limit $${sel.params.length + 1}`,
      [...sel.params, cap],
    );
    return res.rows.map((r) => r.id);
  }

  /**
   * L'export CSV d'une sélection du mini-CRM (`web/lib/partage/export-contacts.ts`) : les fiches VIVANTES de la cible, par
   * le sélecteur de l'action en masse (`tenant_id` et `deleted_at is null`), les plus récentes d'abord, au plus `limite`.
   * 🔴 Des champs de la fiche ne remontent que les clés `cles` : un champ que personne n'a coché ne quitte pas la base,
   * et un champ `json` de 16 Ko non demandé ne pèse rien sur la réponse.
   */
  async lignesAExporter(
    tenantId: string, target: BulkTarget, cles: readonly string[], limite: number, opts: { avecLien?: boolean } = {},
  ): Promise<LigneAExporter[]> {
    const sel = await this.selecteurDeMasse(tenantId, target);
    const clesRef = `$${sel.params.length + 1}`;
    const plafond = `$${sel.params.length + 2}`;
    const res = await this.pool.query<{
      phone_e164: string | null; bsuid: string | null; external_id: string | null; profile_name: string | null;
      opt_in_status: string; created_at: Date; champs: Record<string, unknown> | null; conversation_id: string | null;
    }>(
      // Le fil n'est cherché que si la colonne est cochée : jusqu'à 50 000 fiches, une sous-requête chacune.
      `select phone_e164, bsuid, external_id, profile_name, opt_in_status, created_at,
              (select jsonb_object_agg(e.key, e.value) from jsonb_each(coalesce(contacts.fields, '{}'::jsonb)) e
                where e.key = any(${clesRef}::text[])) as champs,
              ${opts.avecLien === true ? filDeLaFicheSql('contacts') : 'null::uuid'} as conversation_id
         from contacts where ${sel.where} order by created_at desc, id desc limit ${plafond}`,
      [...sel.params, [...cles], Math.max(1, Math.round(limite))],
    );
    return res.rows.map((r) => ({
      phoneE164: r.phone_e164, bsuid: r.bsuid, externalId: r.external_id, profileName: r.profile_name,
      optInStatus: r.opt_in_status, createdAt: r.created_at.toISOString(), champs: r.champs ?? {},
      lienConversation: r.conversation_id === null ? null : lienConversationConsole(tenantId, r.conversation_id),
    }));
  }

  /**
   * 🔴 LA SÉLECTION D'UNE SUPPRESSION EN MASSE DEPUIS CLAUDE (`prepare_contacts_deletion` et `delete_contacts`, plan
   * `docs/superpowers/plans/2026-10-26-free-au-dela-de-100-contacts.md`) : les fiches VIVANTES d'une cible, par le
   * sélecteur de l'action en masse (`buildBulkSelector`, donc `tenant_id` et `deleted_at is null` : une fiche supprimée
   * ou d'un autre espace n'est jamais rendue, même nommée par son identifiant), les plus anciennes d'abord, au plus
   * `limite`. ⚠️ Aucun critère d'inactivité : les fils, seuls à dater un dernier message, partent avec la conservation et
   * la déconnexion du numéro (`src/mcp/outils-suppression.ts`).
   * 🔴 L'ORDRE EST TOTAL (`created_at`, puis `id`) : l'aperçu et la suppression doivent désigner les MÊMES fiches, et des
   * fiches importées ensemble peuvent partager leur `created_at`.
   */
  async selectionAEffacer(tenantId: string, target: BulkTarget, limite: number): Promise<FicheASupprimer[]> {
    const sel = await this.selecteurDeMasse(tenantId, target);
    const plafond = `$${sel.params.length + 1}`;
    const res = await this.pool.query<{ id: string; profile_name: string | null; phone_e164: string | null; bsuid: string | null; created_at: Date }>(
      `select id, profile_name, phone_e164, bsuid, created_at from contacts where ${sel.where} order by created_at asc, id asc limit ${plafond}`,
      [...sel.params, Math.max(1, Math.round(limite))],
    );
    return res.rows.map((r) => ({
      id: r.id, profileName: r.profile_name, phoneE164: r.phone_e164, bsuid: r.bsuid, createdAt: r.created_at.toISOString(),
    }));
  }

  /**
   * Le consentement des fiches désignées, VIVANTES et DANS l'espace (le sélecteur de l'action en masse : `tenant_id` et
   * `deleted_at is null`, une fiche effacée ou d'un autre espace n'est jamais rendue). Le oui de `set_contacts_consent`
   * (B10, livraison 7g-4) le lit à la préparation, au clic et à l'exécution : ce qui change se compte par la règle de
   * `issueDeLaTransition`, jamais par une seconde copie.
   */
  async consentementsDesFiches(tenantId: string, ids: readonly string[]): Promise<Array<{ id: string; statut: StatutConsentement }>> {
    const sel = await this.selecteurDeMasse(tenantId, { ids: [...ids] });
    const res = await this.pool.query<{ id: string; opt_in_status: StatutConsentement }>(
      `select id, opt_in_status from contacts where ${sel.where} order by id`,
      sel.params,
    );
    return res.rows.map((r) => ({ id: r.id, statut: r.opt_in_status }));
  }

  /**
   * La liste de refus au-delà de sa durée (`RETENTION_REFUS_ANS`), comptée depuis le STOP le plus récent de l'entrée
   * (`greatest` ignore le canal sans STOP). Rend le nombre d'entrées effacées.
   */
  async purgerRefusEffaces(ans: number): Promise<number> {
    const res = await this.pool.query(
      `delete from refus_effaces where greatest(whatsapp_le, rcs_le) < now() - make_interval(years => $1::int)`,
      [ans],
    );
    return res.rowCount ?? 0;
  }

  /**
   * La trace des numéros effacés au-delà de sa durée (`RETENTION_NUMEROS_EFFACES_JOURS`), comptée depuis la DERNIÈRE purge
   * du numéro (`efface_le`, toujours renseignée : aucun `greatest` de colonnes nulles ne peut la garder à vie). TOUS ESPACES,
   * l'exception au filtre d'espace, comme la liste de refus. Rend le nombre d'entrées effacées.
   */
  async purgerNumerosEffaces(jours: number): Promise<number> {
    const res = await this.pool.query(
      `delete from numeros_effaces where efface_le < now() - make_interval(days => $1::int)`,
      [jours],
    );
    return res.rowCount ?? 0;
  }

  /**
   * 🔴 Purge : efface réellement les données d'une personne, en gardant les compteurs. `listeAgent` : les lignes
   * de la liste de l'agent de Meta supprimées ici, à retirer chez Meta après la transaction (la route s'en charge).
   * Effacé : le fil, ses messages, son analyse (texte libre tiré de la conversation), et les traces techniques
   * qui portent le numéro (parcours, déclenchements d'automation, cache RCS, journaux d'échec des messages libres
   * et des scénarios). Anonymisé : la fiche et ses lignes de campagne restent, colonnes identifiantes remplacées,
   * pour que les totaux restent justes.
   * L'identifiant de remplacement est aléatoire, pas une empreinte du numéro (réversible en quelques minutes).
   * Transactionnel : une purge à moitié faite laisserait du contenu sans moyen de le retrouver.
   */
  async purgeMany(tenantId: string, ids: readonly string[]): Promise<BilanPurge> {
    if (ids.length === 0) return { purges: 0, conversations: 0, messages: 0, analyses: 0, listeAgent: [], effacement: null };
    return enTransaction(this.pool, (client) => this.purgerDans(client, tenantId, ids));
  }

  /**
   * La purge, dans la transaction de l'appelant : `purgeMany`, et le remplacement des plus anciens (`faireDeLaPlace`,
   * 2026-11-24), qui choisit les fiches et les purge sous le même verrou, avec le même client.
   */
  private async purgerDans(client: PoolClient, tenantId: string, ids: readonly string[]): Promise<BilanPurge> {
    const effacement = randomUUID();
    const purger = async (): Promise<BilanPurge> => {
      // Numéros des contacts visés, lus avant l'anonymisation : le cache RCS est indexé en E.164 (`+33…`), pas en wa_id.
      const cibles = await client.query<{
        phone_e164: string | null; bsuid: string | null; visiteur_id: string | null; opt_in_status: string; opt_out_at: Date | null; rcs_optout_at: Date | null;
      }>(
        // `for update` : un STOP qui arrive pendant la purge attend qu'elle finisse, ou bien il est lu ici. Sans verrou, la
        // purge lisait l'état d'avant, le STOP s'écrivait sur la fiche, puis l'anonymisation l'emportait sans entrée de refus.
        `select phone_e164, bsuid, visiteur_id, opt_in_status, opt_out_at, rcs_optout_at from contacts where tenant_id = $1 and id = any($2::uuid[])
          for update`,
        [tenantId, ids],
      );
      const e164 = cibles.rows.map((r) => r.phone_e164).filter((p): p is string => p !== null && !p.startsWith('anon:'));

      // 🔴 LA LISTE DE REFUS (`src/crm/refus-effaces.ts`) : une fiche en STOP (WhatsApp ou RCS) laisse l'empreinte de
      // chacun de ses identifiants, AVANT que l'anonymisation ne les efface. Une fiche recréée avec l'un d'eux naîtra en
      // STOP. Dans la transaction : une purge annulée ne laisse aucune entrée, une purge validée n'en oublie aucune.
      const refus = new Map<string, { empreinte: string; stop_whatsapp: boolean; whatsapp_le: Date | null; rcs_le: Date | null }>();
      for (const r of cibles.rows) {
        const stopWhatsapp = r.opt_in_status === 'opted_out';
        if (!stopWhatsapp && r.rcs_optout_at === null) continue;
        for (const empreinte of empreintesDeLaFiche(tenantId, { phoneE164: r.phone_e164, bsuid: r.bsuid })) {
          refus.set(empreinte, { empreinte, stop_whatsapp: stopWhatsapp, whatsapp_le: r.opt_out_at, rcs_le: r.rcs_optout_at });
        }
      }
      if (refus.size > 0) {
        // Un STOP sans date (antérieur à 0138) compte depuis la purge : la durée de la liste ne part pas d'une date inventée
        // dans le passé. Une entrée déjà là garde le plus récent des deux STOP de chaque canal.
        await client.query(
          `insert into refus_effaces (tenant_id, empreinte, whatsapp_le, rcs_le)
           select $1::uuid, x.empreinte, case when x.stop_whatsapp then coalesce(x.whatsapp_le, now()) end, x.rcs_le
             from jsonb_to_recordset($2::jsonb) as x(empreinte text, stop_whatsapp boolean, whatsapp_le timestamptz, rcs_le timestamptz)
           on conflict (tenant_id, empreinte) do update set
             whatsapp_le = greatest(refus_effaces.whatsapp_le, excluded.whatsapp_le),
             rcs_le = greatest(refus_effaces.rcs_le, excluded.rcs_le)`,
          [tenantId, JSON.stringify([...refus.values()])],
        );
      }
      // 🔴 LA TRACE DES NUMÉROS EFFACÉS (migration 0317, lot 5b des segments Shopify) : TOUTE fiche qui avait un numéro,
      // STOP ou non, laisse l'empreinte de ce numéro et la date de l'effacement, pour que le rattrapage des commandes ne la
      // recrée jamais (décision de Julien du 2026-11-24). Dans la transaction, comme la liste de refus : une purge annulée
      // ne laisse aucune trace, une purge validée n'en oublie aucune. 🔴 BLOQUANTE : sans la table, toute purge échoue.
      // Et le NUMÉRO D'EFFACEMENT de cette purge (migration 0355, certificat d'effacement du 2026-12-09) : le même dans la
      // ligne du journal d'audit que l'appelant écrit, ce qui relie un numéro à l'opération qui l'a effacé. Un numéro
      // effacé une seconde fois prend le numéro de la purge la plus récente, comme sa date.
      const effaces = [...new Set(e164)].map((tel) => empreinteRefus(tenantId, { tel }));
      if (effaces.length > 0) {
        await client.query(
          `insert into numeros_effaces (tenant_id, empreinte, efface_le, lot)
           select $1::uuid, e, now(), $3::uuid from unnest($2::text[]) as e
           on conflict (tenant_id, empreinte) do update set
             lot = case when excluded.efface_le >= numeros_effaces.efface_le then excluded.lot else numeros_effaces.lot end,
             efface_le = greatest(numeros_effaces.efface_le, excluded.efface_le)`,
          [tenantId, effaces, effacement],
        );
      }
      // Les tables par `wa_id` portent les chiffres nus du numéro : on les dérive de la fiche, en plus des `wa_id` des
      // fils, une personne pouvant y avoir des lignes sans conversation.
      const waIdsDuNumero = e164.map((p) => p.replace(/[^0-9]/g, '')).filter((d) => d !== '');

      // Les fils visés, par la règle partagée contact <-> wa_id. Une égalité `conversations.wa_id =
      // contacts.phone_e164` ne serait jamais vraie (`33612345678` contre `+33612345678`) : le fil survivrait à la purge.
      const fils = await client.query<{ id: string; wa_id: string }>(
        `select v.id, v.wa_id from conversations v
          where v.tenant_id = $1 and exists (
            select 1 from contacts c
             where c.tenant_id = $1 and c.id = any($2::uuid[]) and ${matchWaIdPredicat('c.', 'v.wa_id')}
          )`,
        [tenantId, ids],
      );
      const convIds = fils.rows.map((r) => r.id);
      const waIds = fils.rows.map((r) => r.wa_id);
      // 🔴 TOUS LES IDENTIFIANTS DE LA PERSONNE, par lesquels chaque table qui porte un `wa_id` est visée plus bas : les
      // numéros de ses fils, les chiffres de sa fiche, son BSUID ET son identifiant de visiteur, tout ce que
      // `matchWaIdPredicat` rattache à une fiche. La rétention efface les fils et garde la fiche : un jeu tiré des seuls fils
      // laissait, à une demande d'effacement tardive, le numéro (revue finale du widget, 2026-10-03) ou le BSUID (2026-11-06).
      const autresAdresses = cibles.rows.flatMap((r) => [r.bsuid, r.visiteur_id]).filter((a): a is string => typeof a === 'string');
      const waIdsDeLaPersonne = [...new Set([...waIds, ...waIdsDuNumero, ...autresAdresses])];

      // Les ventes attribuées (migration 0261) : le numéro de commande retrouve la personne chez Shopify, il part ; le
      // montant, la devise et la source restent, pour qu'un chiffre déjà lu ne change pas.
      await client.query(
        `update ventes_attribuees set commande_id = null where tenant_id = $1 and contact_id = any($2::uuid[])`,
        [tenantId, ids],
      );
      // Les pièces reçues par un bloc Question (migration 0269) : la mention et le message de Meta qui ouvrait le
      // fichier, une pièce d'identité par exemple. La fiche est anonymisée, pas supprimée : leur cascade ne joue pas ici.
      await client.query(`delete from pieces_question where tenant_id = $1 and contact_id = any($2::uuid[])`, [tenantId, ids]);

      let messages = 0;
      let analyses = 0;
      if (convIds.length > 0) {
        analyses = (await client.query(`delete from conversation_analysis where conversation_id = any($1::uuid[])`, [convIds])).rowCount ?? 0;
        messages = (await client.query(`delete from conversation_messages where conversation_id = any($1::uuid[])`, [convIds])).rowCount ?? 0;
        await client.query(`delete from conversations where tenant_id = $1 and id = any($2::uuid[])`, [tenantId, convIds]);
      }
      if (waIdsDeLaPersonne.length > 0) {
        // `workflow_runs` porte le `waId` de l'exécuteur. Effacer un parcours emporte en cascade ses sessions d'agent IA et
        // leurs appels d'outils (migration 0086).
        await client.query(`delete from workflow_runs where tenant_id = $1 and wa_id = any($2::text[])`, [tenantId, waIdsDeLaPersonne]);
        // `automation_fires` a pour clé (automation_id, wa_id), sans tenant_id : le cloisonnement passe par l'automation.
        await client.query(
          `delete from automation_fires f using automations a
            where a.id = f.automation_id and a.tenant_id = $1 and f.wa_id = any($2::text[])`,
          [tenantId, waIdsDeLaPersonne],
        );
        // Le pendant d'`automation_fires` pour le scénario d'un widget (migration 0201), qui porte, lui, son espace, et
        // n'expire pas.
        await client.query(`delete from widget_tirs where tenant_id = $1 and wa_id = any($2::text[])`, [tenantId, waIdsDeLaPersonne]);
        // Les premiers messages de la filière application (migration 0252) : le numéro et le texte, envoyés ou encore en
        // file. 🔴 Une ligne en file partirait sinon à une personne effacée : le STOP relu par son `wa_id` ne trouve plus
        // de fiche. Par les mêmes numéros, dans le même espace.
        await client.query(
          `delete from application_premiers_messages where tenant_id = $1 and wa_id = any($2::text[])`,
          [tenantId, waIdsDeLaPersonne],
        );
      }
      // Cache RCS : clé (agent_id, phone_e164). Effacé même sans fil, sinon le numéro resterait dans la table de
      // joignabilité.
      if (e164.length > 0) {
        await client.query(`delete from rcs_capabilities_cache where phone_e164 = any($1::text[])`, [e164]);
      }

      // Mesures par bloc : anonymisées, pas supprimées, pour que les tableaux gardent des compteurs justes.
      if (waIdsDeLaPersonne.length > 0) {
        await client.query(
          `update workflow_node_events set wa_id = 'anonyme' where tenant_id = $1 and wa_id = any($2::text[])`,
          [tenantId, waIdsDeLaPersonne],
        );
      }

      // `webhook_events` garde le payload brut de chaque événement Meta, texte et numéro compris. La personne est visée
      // par `from` (entrant) ou `recipient_id` (statut). 🔴 Scopé au tenant par le numéro destinataire : la même
      // personne peut écrire à deux de nos clients, et purger chez l'un ne touche pas le journal de l'autre. Hors
      // d'atteinte, couverts par la rétention : les lignes sans `phone_number_id` (toutes celles écrites avant le
      // 2026-10-08, le handler perdait le numéro), les échos (la personne y est dans `message.to`, le texte de
      // l'agent de Meta compris) et les `messaging_handovers` (dans `sender.phone_number`, sans texte).
      if (waIdsDeLaPersonne.length > 0) {
        await client.query(
          `delete from webhook_events
            where (payload->>'from' = any($2::text[]) or payload->>'recipient_id' = any($2::text[]))
              and phone_number_id in (select id from phone_numbers where tenant_id = $1)`,
          [tenantId, waIdsDeLaPersonne],
        );
      }

      // La liste de l'agent de Meta (migration 0195) : la ligne part ici, et elle est RENDUE, parce que l'entrée chez
      // Meta ne peut se retirer qu'avec l'identifiant qu'elle porte. La route la retire chez Meta après la validation :
      // un appel à un tiers ne se fait pas dans une transaction qu'il retiendrait ouverte. Un BSUID n'entre jamais dans
      // la liste : le jeu le porte, et n'y trouve rien.
      const listeAgent = waIdsDeLaPersonne.length === 0 ? [] : (await client.query<{ wa_id: string; phone_number_id: string; entree_id: string }>(
        `delete from mba_liste where tenant_id = $1 and wa_id = any($2::text[]) returning wa_id, phone_number_id, entree_id`,
        [tenantId, waIdsDeLaPersonne],
      )).rows.map((r) => ({ waId: r.wa_id, phoneNumberId: r.phone_number_id, entreeId: r.entree_id }));

      // L'échec d'un message libre garde le numéro et le motif : effacé, pas anonymisé (journal d'exploitation, sans
      // quantitatif). Un échec survit à son fil, et peut précéder le message. Le journal des échecs de scénario (migration
      // 0108), lu comme lui dans Sécurité > Journal des erreurs, est de même nature : le numéro et la raison.
      if (waIdsDeLaPersonne.length > 0) {
        await client.query(
          `delete from echecs_messages where tenant_id = $1 and wa_id = any($2::text[])`,
          [tenantId, waIdsDeLaPersonne],
        );
        await client.query(
          `delete from workflow_advance_failures where tenant_id = $1 and wa_id = any($2::text[])`,
          [tenantId, waIdsDeLaPersonne],
        );
        // Les PDF recopiés de HubSpot (migration 0291) : un devis nominatif. MARQUÉS ici (numéro et nom effacés), leurs
        // objets effacés par le balayage de rétention (`PgDocumentsContact.purgerEchus`) : la transaction n'appelle pas
        // le bucket, et une purge annulée ne laisse aucun objet effacé sans sa ligne.
        await client.query(
          `update documents_contact set wa_id = null, nom = null, a_effacer_le = now()
            where tenant_id = $1 and wa_id = any($2::text[])`,
          [tenantId, waIdsDeLaPersonne],
        );
      }

      // Les webhooks sortants (lot 12, migration 0223) : le corps figé d'un envoi porte le numéro, le nom et les messages
      // du contact. La ligne part entière : c'est un journal d'exploitation, et l'application du client a déjà reçu (ou
      // ne recevra plus) l'événement. Un envoi encore en cours devient périmé, son job ne trouvera plus rien.
      await client.query(`delete from envois_evenements where tenant_id = $1 and contact_id = any($2::uuid[])`, [tenantId, ids]);

      // Shopify (migration 0246) : le lien commande, client Shopify et fiche, et les paniers en attente de son numéro.
      // 🔴 Par requête explicite : la purge anonymise la fiche sans la supprimer, la cascade sur `contacts` ne joue pas.
      await client.query(`delete from shopify_commandes where tenant_id = $1 and contact_id = any($2::uuid[])`, [tenantId, ids]);
      if (e164.length > 0) {
        await client.query(`delete from shopify_paniers where tenant_id = $1 and telephone = any($2::text[])`, [tenantId, e164]);
      }
      // Les étiquettes Shopify (segments Shopify enrichis, lot 6b, migration 0319) : les étiquettes lues, les liens aux
      // clients Shopify, la marque de la recherche par téléphone. Les fiches sont déjà verrouillées (`for update`) : une
      // synchronisation qui écrirait sur elles attend (`for key share`, `src/shopify/etiquettes.pg.ts`), l'ordre de ces
      // trois effacements ne compte donc pas pour les verrous ; les étiquettes passent avant leurs liens pour que la cascade
      // de la 0326 ne les efface pas une à une.
      await client.query(`delete from shopify_etiquettes where tenant_id = $1 and contact_id = any($2::uuid[])`, [tenantId, ids]);
      await client.query(`delete from shopify_clients where tenant_id = $1 and contact_id = any($2::uuid[])`, [tenantId, ids]);
      await client.query(`delete from shopify_fiches_cherchees where tenant_id = $1 and contact_id = any($2::uuid[])`, [tenantId, ids]);
      // Les segments Shopify (lot 6c, migration 0327) : les appartenances de la fiche, jamais le segment lui-même.
      await client.query(`delete from shopify_segment_membres where tenant_id = $1 and contact_id = any($2::uuid[])`, [tenantId, ids]);
      // Klaviyo (lot B, migration 0342) : les appartenances de la fiche aux segments Klaviyo, et le lien de son profil
      // Klaviyo (le lot C ne remonte un signal que vers un profil connu ici). Jamais le segment lui-même.
      await client.query(`delete from klaviyo_segment_membres where tenant_id = $1 and contact_id = any($2::uuid[])`, [tenantId, ids]);
      await client.query(`delete from klaviyo_profils where tenant_id = $1 and contact_id = any($2::uuid[])`, [tenantId, ids]);
      // Les RDV Calendly de la fiche (migration 0343) : l'heure, le conseiller et l'identifiant de chaque réservation.
      await client.query(`delete from calendly_rdv where tenant_id = $1 and contact_id = any($2::uuid[])`, [tenantId, ids]);
      // Les relances Calendly de la fiche (migration 0350) : quand elle a été invitée, et ce que la relance en a décidé.
      await client.query(`delete from calendly_relances where tenant_id = $1 and contact_id = any($2::uuid[])`, [tenantId, ids]);

      // La ligne de campagne reste (statut, horodatage, livraison) ; son numéro et ses variables partent :
      // `resolved_params` porte les valeurs injectées (typiquement le prénom), `variables` ce que l'intégrateur a
      // passé pour ce destinataire. `null` et pas '{}' : « n'en porte pas ». Le code de son PDF (0364) part aussi : le
      // document vient d'être marqué à effacer, la ligne ne doit plus le nommer.
      await client.query(
        `update campaign_recipients set to_e164 = 'anonyme', resolved_params = '{}'::jsonb, variables = null, document_code = null
          where contact_id = any($1::uuid[])`,
        [ids],
      );

      // L'arrivée publicitaire : `ctwa_clid` identifie le clic, que Meta sait relier à la personne. La ligne reste pour
      // le compte des leads, l'identifiant part. La cascade de la fiche ne joue pas ici : la purge l'anonymise.
      await client.query(
        `update arrivees_pub set ctwa_clid = null where tenant_id = $1 and contact_id = any($2::uuid[])`,
        [tenantId, ids],
      );

      const res = await client.query(
        `update contacts
            set phone_e164 = 'anon:' || gen_random_uuid(), bsuid = null, visiteur_id = null, profile_name = null,
                fields = '{}'::jsonb, deleted_at = coalesce(deleted_at, now()), anonymized_at = now(),
                -- Le JETON PUBLIC part avec le reste (migration 0106) : il designe cette personne dans des
                -- URL qui circulent encore. Le garder laisserait un identifiant vivant apres l effacement,
                -- et ses clics futurs continueraient de lui etre attribues.
                jeton_public = null,
                -- L IDENTIFIANT EXTERNE part aussi : il designe cette personne dans l outil du client, et il
                -- bloquerait la recreation d une fiche avec le meme identifiant (index unique par espace).
                external_id = null,
                -- Les ETIQUETTES partent (0011) : texte libre pose par l equipe, un import ou un scenario, qui
                -- peut porter un jugement (reclamation, mauvais payeur) ou le nom d une liste. Gardees, elles
                -- restaient comptees sur la page des etiquettes, pour une liste vide au clic.
                tags = '{}',
                -- Le RISQUE part (0178) : un jugement calcule sur la personne, a partir de faits que cette purge
                -- efface. Le balayage de nuit ignore les fiches supprimees : garde, il restait fige pour toujours.
                -- Tout a null, comme une fiche jamais calculee (la contrainte de coherence l accepte).
                risque_niveau = null, risque_score = null, risque_raisons = '{}', risque_calcule_le = null,
                -- La LANGUE DETECTEE part (0137) : tiree des messages effaces ici, elle dit une origine probable.
                langue_detectee = null, langue_detectee_le = null,
                -- La JOIGNABILITE WHATSAPP part (0133) : un fait sur un numero qui n est plus sur la fiche.
                whatsapp_joignable = null, whatsapp_joignable_le = null,
                -- La SOURCE du consentement part : l API publique y ecrit un texte libre de l integrateur, et
                -- un webhook le nom que l equipe lui a donne. Aucun lecteur ne l atteint apres la purge.
                opt_in_source = null,
                -- QUI a bloque part (0071) : un membre de l equipe, que personne ne relit.
                blocked_by = null,
                -- LA DERNIERE ANALYSE part entiere (0196) : des jugements sur la personne (reclamation,
                -- mecontentement, urgence), qui survivent sinon a l effacement de ses conversations, puisque
                -- c est precisement leur objet. Entiere, a cause de sa contrainte de coherence.
                analyse_intention = null, analyse_sentiment = null, analyse_satisfaction = null, analyse_urgence = null,
                analyse_resolue = null, analyse_sujet = null, analyse_traitee_par = null, analyse_action = null,
                analyse_le = null, analyse_fenetre_fin = null, analyse_conversation_id = null, derniere_activite_le = null,
                -- La DERNIERE REPONSE et le DERNIER CLIC partent (0312), comme la derniere activite qu ils detaillent.
                derniere_reponse_le = null, dernier_clic_le = null,
                -- RESTENT, deliberement : le statut d opt-in et sa date (0138), la date du blocage, le STOP RCS
                -- (0057). Sans numero, un refus n identifie personne, et l effacer est la seule des deux erreurs
                -- qui ne se rattrape pas. Ce ne sont plus eux qui protegent un run de campagne en cours (il tient
                -- le VRAI numero en memoire) : claim relit cette fiche par sa cle primaire juste avant d envoyer,
                -- et ecarte d abord une fiche purgee, par anonymized_at, avant de regarder le STOP et le blocage.
                updated_at = now()
          where tenant_id = $1 and id = any($2::uuid[]) and anonymized_at is null`,
        [tenantId, ids],
      );
      return { purges: res.rowCount ?? 0, conversations: convIds.length, messages, analyses, listeAgent, effacement };
    };
    return purger();
  }

  /**
   * 🔴 LE PLUS ANCIEN LAISSE SA PLACE (décision de Julien du 2026-11-24, plan
   * `docs/superpowers/plans/2026-11-24-contacts-packs-et-remplacement.md`, lot 2). Un Business ou une Entreprise qui a
   * coché l'option, plein : chaque nouveau contact compté fait purger le contact compté le premier créé (`created_at`, puis
   * `id`), autant de fois qu'il faut, par la purge existante, irréversible. Aucun contact n'est protégé.
   *
   * Sous un verrou d'avis PAR ESPACE et dans UNE transaction, avec toutes les requêtes passées par le client qui tient le
   * verrou : recompter (le compte d'avant le verrou peut être périmé), choisir les plus anciens, les purger. Deux créations
   * simultanées à la dernière place ne purgent donc pas deux fois : la seconde recompte après la purge de la première. Elle
   * peut encore créer en même temps qu'elle, et l'espace dépasser d'une fiche, comme sans l'option ; la création suivante
   * purge alors une fiche de plus. Les fiches visées par la création (`cibles`) ne sont jamais choisies : un import qui
   * met à jour un vieux contact ne le purge pas pour le recréer. Ce qui ne tient même pas une fois tout purgé est refusé.
   * Dans un compte à plusieurs numéros, le compte se lit ensemble mais la purge ne touche que les fiches de CE numéro, et
   * jamais pour le dépassement des autres : le verrou reste donc par espace.
   * Après le `commit`, la trace et le retrait chez Meta (`apresRemplacement`), sans jamais lever.
   */
  private async faireDeLaPlace(
    tenantId: string, limite: LimiteContacts, cibles: CiblesDePlace, sansNumero: number, chemin: CheminCreation,
  ): Promise<number> {
    const uniques = [...new Set('numeros' in cibles ? cibles.numeros : cibles.waIds)];
    const nouveaux = 'numeros' in cibles
      ? `(select count(*) from unnest($2::text[]) as p(numero)
           where not exists (select 1 from contacts x where x.tenant_id = $1 and x.phone_e164 = p.numero and ${FICHE_ACTIVE}))::int`
      : `(select count(*) from unnest($2::text[]) as w(wa_id)
           where not exists (select 1 from contacts x where x.tenant_id = $1 and ${FICHE_ACTIVE} and ${matchWaIdPredicat('x.', 'w.wa_id')}))::int`;
    const horsCibles = 'numeros' in cibles
      ? 'not (x.phone_e164 is not null and x.phone_e164 = any($2::text[]))'
      : `not exists (select 1 from unnest($2::text[]) as w(wa_id) where ${matchWaIdPredicat('x.', 'w.wa_id')})`;
    const fait = await enTransaction(this.pool, async (client) => {
      await client.query(VERROU_PLACE_SQL, [tenantId]);
      const r = await client.query<{ comptees: number; du_numero: number; nouveaux: number }>(
        `select ${FICHES_DU_COMPTE_SQL}::int as comptees,
                (select count(*) from contacts x where x.tenant_id = $1 and ${FICHE_ACTIVE})::int as du_numero,
                ${nouveaux} as nouveaux`,
        [tenantId, uniques],
      );
      const { comptees, du_numero: duNumero, nouveaux: n } = r.rows[0] ?? { comptees: 0, du_numero: 0, nouveaux: 0 };
      const entrants = n + sansNumero;
      if (comptees + entrants <= limite.max) return { ids: [] as string[], listeAgent: [] as LigneDeLaListe[], effacement: null };
      if (entrants > limite.max) throw new LimiteOffreError(tenantId, 'contacts', limite.max, { offre: limite.offre });
      // 🔴 UN NUMÉRO NE PURGE JAMAIS POUR LE DÉPASSEMENT DES AUTRES NUMÉROS DE SON COMPTE (relecture du lot 2 des comptes).
      // Le compte se compte ensemble, la purge ne joue que dans ce numéro : sans cette borne, un compte au-dessus de sa limite
      // par la somme de ses numéros ferait purger tout l'écart dans le premier numéro qui reçoit un message. Ce numéro cède
      // donc une fiche par entrant, ou ce qu'il céderait s'il était seul quand il dépasse à lui seul. Pour un espace seul,
      // les deux comptes sont le même : la règle d'avant, au chiffre près.
      const exces = Math.max(Math.min(comptees + entrants - limite.max, entrants), duNumero + entrants - limite.max);
      if (exces <= 0) return { ids: [] as string[], listeAgent: [] as LigneDeLaListe[], effacement: null };
      const choisies = await client.query<{ id: string }>(
        `select x.id from contacts x
          where x.tenant_id = $1 and ${FICHE_ACTIVE} and ${horsCibles}
          order by x.created_at, x.id
          limit $3`,
        [tenantId, uniques, exces],
      );
      const ids = choisies.rows.map((l) => l.id);
      if (ids.length < exces) throw new LimiteOffreError(tenantId, 'contacts', limite.max, { offre: limite.offre });
      const { listeAgent, effacement } = await this.purgerDans(client, tenantId, ids);
      return { ids, listeAgent, effacement };
    });
    if (fait.ids.length > 0 && this.apresRemplacement) {
      try {
        await this.apresRemplacement({ tenantId, contactIds: fait.ids, chemin, listeAgent: fait.listeAgent, effacement: fait.effacement });
      } catch (err) {
        journaliser('error', 'contacts_remplaces_suite_impossible', { tenantId, nombre: fait.ids.length, chemin, erreur: messageDe(err) });
      }
    }
    return fait.ids.length;
  }

  /**
   * Les espaces où la règle des contacts sans message joue : réglée, et l'offre Business ou Entreprise
   * (`OFFRES_CONTACTS_INACTIFS`). TOUS ESPACES, l'exception au filtre d'espace des purges : le balayage les parcourt.
   */
  async espacesAContactsInactifs(): Promise<string[]> {
    const r = await this.pool.query<{ tenant_id: string }>(
      `select s.tenant_id from tenant_settings s
        where s.contacts_inactifs_jours is not null and offre_de_l_espace(s.tenant_id) = any($1::text[])
        order by s.tenant_id`,
      [OFFRES_CONTACTS_INACTIFS],
    );
    return r.rows.map((l) => l.tenant_id);
  }

  /** Combien de contacts la règle effacerait avec ce X (`contactsInactifsSql`) : la confirmation de Paramètres l'annonce. */
  async compterInactifs(tenantId: string, jours: number): Promise<number> {
    const r = await this.pool.query<{ n: number }>(
      contactsInactifsSql('select $2::int as jours', 'count(*)::int as n'), [tenantId, Math.floor(jours)],
    );
    return r.rows[0]?.n ?? 0;
  }

  /**
   * 🔴 UN LOT DE LA RÈGLE DES CONTACTS SANS MESSAGE (2026-12-07) : au plus `max` fiches, les plus anciennes d'abord, purgées
   * par la purge existante, irréversible. Le réglage et l'offre se relisent DANS la requête qui choisit : une règle éteinte
   * ou un espace redescendu en Pro ne purge plus rien, dès le lot suivant. Sous le verrou d'avis de `faireDeLaPlace`
   * (`contacts-place:<espace>`) et dans une transaction : le remplacement des plus anciens et ce lot ne choisissent jamais
   * la même fiche, et le choix se fait sur des fiches encore actives, verrouillées dès qu'elles sont choisies (une fiche
   * qu'un message vient de toucher est relue à jour). Le retrait chez Meta et la trace sont à l'appelant, après le `commit`
   * (`src/crm/contacts-inactifs.ts`).
   * 🔴 `conservation` : celle des conversations de l'espace (`PgInboxStore.conservationJours`, `0` = jamais). Un X plus long
   * ne purge RIEN (relecture du lot) : la conversation partie avant X jours, un contact qui n'a fait que recevoir serait
   * effacé avant d'avoir passé X jours sans message. Paramètres le dit (« suspendue ») ; la règle reprend quand X redescend.
   */
  async purgerInactifs(tenantId: string, max: number, conservation: number): Promise<InactifsPurges> {
    return enTransaction(this.pool, async (client) => {
      await client.query(VERROU_PLACE_SQL, [tenantId]);
      const choisies = await client.query<{ id: string; jours: number }>(
        `${contactsInactifsSql(
          `select s.contacts_inactifs_jours as jours from tenant_settings s
            where s.tenant_id = $1 and s.contacts_inactifs_jours is not null and offre_de_l_espace($1::uuid) = any($3::text[])
              and ($4::int = 0 or s.contacts_inactifs_jours <= $4::int)`,
          'x.id, g.jours',
        )}
         order by x.created_at, x.id
         limit $2
         for update of x`,
        [tenantId, Math.max(1, Math.floor(max)), OFFRES_CONTACTS_INACTIFS, Math.max(0, Math.floor(conservation))],
      );
      const ids = choisies.rows.map((l) => l.id);
      if (ids.length === 0) return { ids, listeAgent: [], jours: null, effacement: null };
      const { listeAgent, effacement } = await this.purgerDans(client, tenantId, ids);
      return { ids, listeAgent, jours: choisies.rows[0]?.jours ?? null, effacement };
    });
  }

  /**
   * 🔴 LE CERTIFICAT D'EFFACEMENT D'UN NUMÉRO (décision de Julien du 2026-12-09, plan
   * `docs/superpowers/plans/2026-12-09-certificat-effacement.md`) : ce que la base peut prouver, dans l'espace, pour un
   * numéro qu'on nous donne. La date et le numéro d'effacement viennent de `numeros_effaces` (par l'empreinte, jamais le
   * numéro en clair), la ligne du journal qui porte le même numéro d'effacement, et la recherche du numéro dans les
   * tables que la purge vide (`purgerDans`) : toutes à zéro tant que personne ne l'a recréé. Lecture seule.
   * Les tables comptées ici sont celles qu'un numéro désigne directement ; une table ajoutée à la purge s'ajoute ici.
   */
  async certificatEffacement(tenantId: string, numeroE164: string): Promise<CertificatEffacement> {
    const empreinte = empreinteRefus(tenantId, { tel: numeroE164 });
    const chiffres = numeroE164.replace(/[^0-9]/g, '');
    const trace = (await this.pool.query<{ efface_le: Date; lot: string | null }>(
      `select efface_le, lot from numeros_effaces where tenant_id = $1 and empreinte = $2`, [tenantId, empreinte],
    )).rows[0] ?? null;
    let journal: CertificatEffacement['journal'] = null;
    if (trace?.lot) {
      const l = (await this.pool.query<{ id: string; at: Date; action: string; lignes: number; nombre: number | null }>(
        `select (array_agg(id order by at, id))[1]::text as id, min(at) as at, min(action) as action, count(*)::int as lignes,
                max((detail->>'nombre')::int) as nombre
           from audit_log where tenant_id = $1 and detail->>'effacement' = $2`,
        [tenantId, trace.lot],
      )).rows[0];
      if (l && l.lignes > 0) journal = { id: l.id, at: l.at, action: l.action, contacts: l.nombre ?? l.lignes };
    }
    const presences = (await this.pool.query<{ table: string; lignes: number }>(
      `select 'contacts' as table, count(*)::int as lignes from contacts where tenant_id = $1 and phone_e164 = $2
       union all select 'conversations', count(*)::int from conversations where tenant_id = $1 and wa_id = $3
       union all select 'parcours', count(*)::int from workflow_runs where tenant_id = $1 and wa_id = $3
       union all select 'evenements_meta', count(*)::int from webhook_events
          where (payload->>'from' = $3 or payload->>'recipient_id' = $3)
            and phone_number_id in (select id from phone_numbers where tenant_id = $1)
       union all select 'echecs', count(*)::int from echecs_messages where tenant_id = $1 and wa_id = $3
       union all select 'campagnes', count(*)::int from campaign_recipients r
          where r.to_e164 = $2 and r.campaign_id in (select id from campaigns where tenant_id = $1)
       union all select 'liste_agent_meta', count(*)::int from mba_liste where tenant_id = $1 and wa_id = $3
       union all select 'paniers_shopify', count(*)::int from shopify_paniers where tenant_id = $1 and telephone = $2`,
      [tenantId, numeroE164, chiffres],
    )).rows.map((r) => ({ table: r.table, lignes: r.lignes }));
    const refus = (await this.pool.query<{ whatsapp_le: Date | null; rcs_le: Date | null }>(
      `select whatsapp_le, rcs_le from refus_effaces where tenant_id = $1 and empreinte = $2`, [tenantId, empreinte],
    )).rows[0] ?? null;
    return {
      efface: trace !== null,
      effaceLe: trace?.efface_le ?? null,
      effacement: trace?.lot ?? null,
      journal,
      presences,
      stopGarde: refus !== null && (refus.whatsapp_le !== null || refus.rcs_le !== null),
    };
  }

}

/**
 * Une saisie cherchée TELLE QUELLE dans un `like` : `%`, `_` et `\` (le caractère d'échappement par défaut de Postgres)
 * y sont échappés. Sans quoi « % » viserait tout le monde et « ne contient pas _ » personne, dans la liste des contacts
 * comme dans la cible d'une campagne (B10, livraison 5b).
 */
function motifLike(saisie: string): string {
  return saisie.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * Construit un WHERE paramétré pour requêter les contacts (« Liste de contacts » de campagne, mini-CRM). Fonction
 * pure. 🔴 `tenant_id = $1` et `deleted_at is null` toujours présents. Les valeurs de champ perso sont des
 * chaînes dans le jsonb : comparaison textuelle.
 */
export function buildContactWhere(tenantId: string, f: ContactFilters): { where: string; params: unknown[] } {
  const clauses: string[] = ['tenant_id = $1', 'deleted_at is null'];
  const params: unknown[] = [tenantId];
  const add = (v: unknown): string => { params.push(v); return `$${params.length}`; };

  const tags = (f.tags ?? []).map((t) => t.trim()).filter((t) => t !== '');
  if (tags.length > 0) {
    // AND = contient tous les tags (@>) ; OR = en partage au moins un (&&).
    const op = f.tagMode === 'or' ? '&&' : '@>';
    clauses.push(`tags ${op} ${add(tags)}::text[]`);
  }
  const tagsExclude = (f.tagsExclude ?? []).map((t) => t.trim()).filter((t) => t !== '');
  if (tagsExclude.length > 0) {
    // « Ne possède pas » : `tags` est non-null (défaut '{}'), donc un contact sans tag est inclus.
    clauses.push(`not (tags && ${add(tagsExclude)}::text[])`);
  }
  if (f.optIn === 'opted_in' || f.optIn === 'opted_out' || f.optIn === 'unknown') {
    clauses.push(`opt_in_status = ${add(f.optIn)}`);
  }
  if (f.phonePrefix && f.phonePrefix.trim() !== '') {
    // Préfixe ancré, servi par `contacts_tenant_phone_prefix_idx` (`text_pattern_ops`) : un btree ordinaire suit la
    // collation et ne sait pas borner un préfixe. La saisie est ramenée au format stocké (`06` devient `+336`,
    // `prefixeE164`), un joker échappé.
    clauses.push(`phone_e164 like ${add(motifLike(prefixeE164(f.phonePrefix)) + '%')}`);
  }
  if (f.phoneContains && f.phoneContains.replace(/\D/g, '') !== '') {
    // Contenu : on compare les chiffres nus des deux côtés (le stocké est en E.164).
    clauses.push(`regexp_replace(coalesce(phone_e164,''), '[^0-9]', '', 'g') like '%' || ${add(f.phoneContains.replace(/\D/g, ''))} || '%'`);
  }
  if (f.nameSearch && f.nameSearch.trim() !== '') {
    clauses.push(`profile_name ilike '%' || ${add(motifLike(f.nameSearch.trim()))} || '%'`);
  }
  if (f.joignabiliteWhatsApp === 'connu_injoignable') {
    // Les trois termes transposent exactement `verdictWhatsApp`, dans son ordre : `null` est inconnu (gardé), une
    // valeur sans date aussi, et une mesure périmée redevient inconnue. En retirer un ferait diverger la liste de la
    // fiche. Le seuil vient de `PEREMPTION_WHATSAPP_MS`, jamais écrit en dur.
    clauses.push(
      `(whatsapp_joignable is not false or whatsapp_joignable_le is null` +
      ` or whatsapp_joignable_le < now() - (${add(PEREMPTION_WHATSAPP_MS)}::bigint * interval '1 millisecond'))`,
    );
  }
  if (f.risque !== undefined) {
    // Égalité nue sur la colonne : un contrat avec l'index `contacts_tenant_risque_idx` (`(tenant_id, risque_niveau)
    // where deleted_at is null`). Un `coalesce` ou un `in (...)` sur une expression sortirait de l'index sans erreur.
    // `tests/contact-where.test.ts` relit la migration.
    clauses.push(`risque_niveau = ${add(f.risque)}`);
  }
  for (const ff of f.fieldFilters ?? []) {
    const key = String(ff.key ?? '').trim();
    if (key === '') continue;
    // Commandes, dépense, dernière commande, activité, pays (`src/crm/segments.ts`) : chaque sous-requête porte
    // `tenant_id = $1`. Avant le jsonb : une clé réservée n'est jamais un champ perso.
    if (estCleSegment(key)) { clauses.push(clauseSegment(key, String(ff.value ?? ''), add)); continue; }
    // « Est un visiteur du site » : une colonne aussi. Un opérateur sans sens ici ne vise personne, jamais tout le monde.
    if (key === CLE_VISITEUR) {
      const id = String(ff.value ?? '').trim();
      clauses.push(ff.op === 'not_empty' ? 'visiteur_id is not null' : ff.op === 'empty' ? 'visiteur_id is null'
        : ff.op === 'eq' && id !== '' ? `visiteur_id = ${add(id)}` : 'false');
      continue;
    }
    // Une clé de la dernière analyse va à SA colonne, par la carte fermée de `filtre-fiche` : jamais au jsonb, où un
    // champ perso homonyme ne peut plus naître (clés réservées) mais pourrait exister d'avant.
    if (estCleFiltrable(key)) { clauses.push(clauseFiltreFiche(key, ff.op, ff.value, add)); continue; }
    // Un opérateur de colonne sur un champ perso n'a pas de sens : personne, jamais « pas de filtre ».
    if (estOperateurFicheSeul(ff.op)) { clauses.push('false'); continue; }
    // `fields ->> $key` : la clé jsonb est paramétrée, et son placeholder réutilisé. Ne pousser le param de clé
    // qu'une fois la clause décidée, sinon un filtre sauté laisserait un param orphelin qui décalerait la numérotation.
    if (ff.op === 'empty') { const kr = add(key); clauses.push(`(fields ->> ${kr} is null or fields ->> ${kr} = '')`); continue; }
    if (ff.op === 'not_empty') { const kr = add(key); clauses.push(`(fields ->> ${kr} is not null and fields ->> ${kr} <> '')`); continue; }
    // eq, contains, not_contains : exigent une valeur non vide, sinon le filtre n'est pas posé.
    const val = String(ff.value ?? '');
    if (val === '') continue;
    const kr = add(key);
    // Un joker saisi est cherché tel quel (`motifLike`) : « contient % » ne vise pas tout le monde.
    if (ff.op === 'contains') clauses.push(`coalesce(fields ->> ${kr}, '') ilike '%' || ${add(motifLike(val))} || '%'`);
    else if (ff.op === 'not_contains') clauses.push(`coalesce(fields ->> ${kr}, '') not ilike '%' || ${add(motifLike(val))} || '%'`);
    else clauses.push(`fields ->> ${kr} = ${add(val)}`);
  }
  return { where: clauses.join(' and '), params };
}

/**
 * Construit le WHERE d'une action en masse. Ids explicites -> `id = any($ids)`, scopé tenant et actif ; filtres
 * -> `buildContactWhere`, puis exclusion des ids décochés. Fonction pure.
 */
export function buildBulkSelector(tenantId: string, target: BulkTarget): { where: string; params: unknown[] } {
  if ('ids' in target) {
    const ids = [...new Set(target.ids.filter((id) => typeof id === 'string' && id.trim() !== ''))];
    // Cible vide -> WHERE impossible (`false`) : aucune ligne touchée (jamais un UPDATE global par erreur).
    if (ids.length === 0) return { where: 'false', params: [] };
    return { where: 'tenant_id = $1 and deleted_at is null and id = any($2::uuid[])', params: [tenantId, ids] };
  }
  const { where, params } = buildContactWhere(tenantId, target.filters);
  const excludeIds = [...new Set((target.excludeIds ?? []).filter((id) => typeof id === 'string' && id.trim() !== ''))];
  if (excludeIds.length === 0) return { where, params };
  const p = [...params];
  p.push(excludeIds);
  return { where: `${where} and not (id = any($${p.length}::uuid[]))`, params: p };
}
