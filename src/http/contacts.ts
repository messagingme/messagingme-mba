import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { forbidNonAdmin, gardeEtendue } from '../auth/middleware';
import type { Guard, PreHandler } from '../auth/middleware';
import type { ContactRow, ContactFilters, BulkTarget, BulkEdits, IssueActionEnMasse, LigneAExporter, CertificatEffacement } from '../crm/contact-store.pg';
import { e164DepuisSaisie } from '../crm/phone';
import { estAdresseDeVisiteur } from '../crm/identity';
import type { UserFieldDef } from '../crm/types';
import type { ContactHistory, ContactSend, ResumeContact } from '../crm/contact-history.pg';
import type { CoutContact, NiveauEngagement } from '../stats/cost';
import { validateFieldValue, canonicalizeFieldValue, defPourEcriture, refusSaisieJson } from '../crm/fields';
import { classerDemandeArret } from '../crm/consentement';
import { nettoyerEtiquettes, type PoseEtiquette } from '../crm/poser-etiquette';
import { espaceVerifie, estUuid } from './scope';
import { objetOuNull } from '../webhooks/json';
import type { AchatsShopifyVue } from '../../web/lib/partage/achats-shopify';
import { FiltreContactInvalide, buildContactFilters, normalizeFieldFilters } from '../crm/contact-filters';
import { makeJournal, type AuditSink } from '../audit/journal';
import { limiteDuJournal, type AuditEntry, type CurseurJournal, type OptionsLectureJournal } from '../audit/store.pg';
import type { ListeDeLAgent, LigneDeLaListe } from '../mba/liste';
import type { TravauxEnVol } from '../lib/en-vol';
import { LimiteOffreError, STATUT_REFUS_OFFRE, corpsRefusLimite } from '../offres/refus';
import { effacerContacts } from '../crm/effacement';
import { creerEditionFicheOperateur, type ContactsEditionOperateur } from '../crm/editer-fiche-operateur';
import { clesDesChamps, corpsExport, valeurExportee } from '../crm/export-contacts';
import { colonnesExportables, EXPORT_CONTACTS_MAX } from '../../web/lib/partage/export-contacts';
import { CLE_LIEN_CONVERSATION } from '../../web/lib/partage/champs';

/** Ce que les routes lisent et écrivent des fiches de contact. */
export interface ContactsDep extends ContactsEditionOperateur {
  /**
   * Modération : bloque ou débloque un contact. Bloqué = plus aucun envoi, et sa conversation disparaît de
   * l'Inbox.
   */
  setBlocked(tenantId: string, contactId: string, bloque: boolean, parUserId: string | null): Promise<boolean>;
  listBlocked(tenantId: string): Promise<Array<{ id: string; profileName: string | null; phoneE164: string | null; visiteurId?: string; blockedAt: string }>>;
  /**
   * Les contacts qui ont demandé à ne plus être contactés. Requise : « aucun désabonné » et « la liste n'est pas
   * branchée » sont deux situations opposées, et le compilateur interdit la seconde.
   */
  listeDesabonnes(tenantId: string): Promise<Array<{
    id: string; profileName: string | null; phoneE164: string | null; desabonneLe: string | null; source: string | null;
  }>>;
  /** Les messages entrants récents à relire avec la règle élargie. Cf. `PgContactStore.messagesARelire`. */
  messagesARelire(tenantId: string): Promise<{
    scannes: number;
    messages: Array<{ messageId: string; conversationId: string; contactId: string | null; waId: string; profileName: string | null; body: string; recuLe: string }>;
  }>;
  /**
   * Action en masse (tags +/-, poser un champ, consentement) sur une cible (ids ou filtres). Rend le nombre de fiches
   * écrites, et celui des fiches dont le STOP a été gardé : l'action en masse ne lève pas un STOP.
   */
  applyEditsMany(tenantId: string, target: BulkTarget, edits: BulkEdits): Promise<IssueActionEnMasse>;
  /**
   * 🔴 Suppression : efface le contenu (fil, messages, analyse qualitative) et anonymise ce qui porte les
   * compteurs. Irréversible. `listeAgent` : les entrées de la liste de l'agent de Meta dont la ligne vient de
   * partir, à retirer chez Meta après la transaction. Jamais renvoyé au navigateur.
   */
  purgeMany(tenantId: string, ids: readonly string[]): Promise<{
    purges: number; conversations: number; messages: number; analyses: number; listeAgent: LigneDeLaListe[];
    effacement: string | null;
  }>;
  /** Le certificat d'effacement d'un numéro dans l'espace (`PgContactStore.certificatEffacement`). Lecture seule. */
  certificatEffacement(tenantId: string, numeroE164: string): Promise<CertificatEffacement>;
  /** Résout une cible (ids ou filtres) en identifiants. Nécessaire à la purge, qui travaille par identifiants. */
  contactIdsForTarget(tenantId: string, target: BulkTarget): Promise<string[]>;
  /**
   * L'export CSV : les fiches vivantes de la cible, au plus `limite`, avec les seules clés `cles` de leurs champs
   * (`PgContactStore.lignesAExporter`).
   */
  lignesAExporter(
    tenantId: string, target: BulkTarget, cles: readonly string[], limite: number, opts?: { avecLien?: boolean },
  ): Promise<LigneAExporter[]>;
  /** Une fiche vivante de l'espace, par son identifiant, ou `null` (`PgContactStore.getById`). Lecture seule. */
  getById(tenantId: string, contactId: string): Promise<ContactRow | null>;
}

export interface ContactsRouteDeps {
  contacts: ContactsDep;
  /**
   * Les suppressions de contacts du jour de l'offre (lot 6, `QuotaSuppressions`) : une purge qui ferait dépasser la
   * limite est refusée en entier (402), avant toute écriture. Requise : les fixtures disent leur hypothèse (sans limite).
   */
  suppressionsDuJour: { consommer(tenantId: string, n: number): Promise<{ ok: true } | { ok: false; max: number }> };
  /**
   * Journal d'audit (les fixtures qui ne l'observent pas passent `journalMuet`). Au mieux à l'appel : un journal
   * en échec ne fait jamais échouer l'action métier qu'il observe.
   */
  audit: AuditSink;
  journal: {
    /**
     * Lecture du journal. Séparée de l'écriture : le store est en ajout seul, et rien ici ne doit laisser croire
     * qu'une entrée se modifie.
     */
    list(tenantId: string, opts: OptionsLectureJournal): Promise<AuditEntry[]>;
  };
  /**
   * 🔴 Le journal des erreurs de livraison, séparé du journal d'actions : celui-ci porte les numéros (sans eux il
   * ne répond à rien), celui-là n'en porte jamais (y écrire un numéro annulerait une purge).
   */
  erreurs: {
    lister(tenantId: string, filtre: { limit?: number; q?: string; telephone?: string; code?: number }): Promise<unknown[]>;
    /** La moitié système : les appels vers les systèmes du client qui n'ont pas abouti. */
    listerEchecsSysteme(tenantId: string, limit?: number): Promise<unknown[]>;
  };
  champs: {
    /** Définitions des user fields du tenant (pour valider clé + type d'une valeur saisie). */
    list(tenantId: string): Promise<UserFieldDef[]>;
  };
  /**
   * Matérialise un champ socle (`prenom`/`email`) absent de la base. Idempotent. Les fixtures qui ne la
   * regardent pas passent `socleJamaisCree`, qui garde le refus « champ inconnu ».
   */
  ensureSocleField(tenantId: string, key: string, label: string, type: UserFieldDef['type']): Promise<void>;
  /**
   * Crée (ou met à jour) un contact saisi à la main. Délègue au même upsert que le webhook entrant, dont la
   * préparation des champs est aussi celle de l'API publique : un second chemin divergerait sur la
   * normalisation du numéro, l'opt-in ou les champs.
   */
  createOneContact(
    tenantId: string,
    input: { phone: string; name?: string; fields?: Record<string, string>; tags?: string[]; optIn?: boolean; bsuid?: string },
  ): Promise<{ status: 'created' | 'updated' | 'error'; contactId?: string; reason?: string; limite?: number }>;
  contactHistory: {
    /** Envois reçus + conversations tenues par ce contact. null si le contact n'est pas dans le tenant. */
    getContactHistory(tenantId: string, contactId: string): Promise<ContactHistory | null>;
    /**
     * Le résumé de la dernière conversation analysée : la ligne « champ de base » de la fiche. Rien n'est
     * recopié dans la fiche, donc rien ne survit à la purge des conversations. null si le contact n'est pas
     * dans l'espace.
     */
    resumeContact(tenantId: string, contactId: string): Promise<ResumeContact | null>;
    /** Envois du contact pour l'export CSV (non capé). null si le contact n'est pas dans le tenant. */
    listSendsForExport(tenantId: string, contactId: string): Promise<ContactSend[] | null>;
  };
  /**
   * Ce qu'un contact a coûté, et jusqu'où il est allé. Elle appelle Meta pour les tarifs : son échec ne doit pas
   * empêcher la fiche contact de s'ouvrir, qui appelle cette route à part.
   */
  getBilanContact(tenantId: string, contactId: string): Promise<{ cout: CoutContact; entonnoir: NiveauEngagement[] } | null>;
  /**
   * L'onglet « Shopify » de la fiche (plan 2026-11-16) : la boutique, les commandes et leur attribution, les paniers.
   * `null` si le contact n'est pas dans l'espace. Lecture seule (`PgVentesStore.achatsDuContact`).
   */
  achatsShopify(tenantId: string, contactId: string): Promise<AchatsShopifyVue | null>;
  /**
   * La suite de la pose d'étiquettes d'UNE fiche (`src/crm/poser-etiquette.ts`), après l'écriture réussie : les
   * déclarer dans le référentiel de l'espace, et publier « tag ajouté » pour les nouvelles, ce que la fiche DEMANDE.
   * Au mieux : l'édition a déjà réussi. 🔴 Absente de l'action en masse et de l'import : un tag posé sur des
   * milliers de contacts déclencherait autant de scénarios, donc autant de messages facturés.
   */
  etiquettes: Pick<PoseEtiquette, 'apresPose'>;
  /**
   * 🔴 Retire chez Meta les contacts purgés qui étaient sur la liste de l'agent (`ListeDeLAgent.oublierChezMeta`) :
   * le numéro d'un contact effacé n'a rien à faire chez Meta. Requise : optionnelle, un câblage qui l'oublierait
   * laisserait ces numéros chez Meta sans rien dire. Au mieux, après la purge : ne lève jamais.
   */
  listeDeLAgent: Pick<ListeDeLAgent, 'oublierChezMeta'>;
  /**
   * Les travaux que la réponse laisse derrière elle (`src/lib/en-vol.ts`) : le retrait chez Meta des contacts purgés
   * part APRÈS la réponse, et l'arrêt de la copie doit l'attendre. Requis : oublié, un arrêt laisserait chez Meta
   * des numéros dont notre table a déjà perdu la trace, donc plus jamais retirés.
   */
  enVol: Pick<TravauxEnVol, 'suivre'>;
}

/** Borne les listes d'ids d'une action en masse (dédup, non vides). Au-delà du plafond, on tronque
 *  (le front vise plutôt `{filters, excludeIds}` que d'envoyer 100k ids). */
const asIdArray = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.map(String).map((s) => s.trim()).filter((s) => s !== ''))].slice(0, 100_000) : [];

/** Normalise un ContactFilters depuis un corps JSON (donnée cliente). Le corps porte des tableaux là où les
*  query params portent des chaînes CSV : seul ce décodage est local, les règles viennent de crm/contact-filters.
*  Exportée : la création d'une audience Meta depuis un segment (`src/http/pubs.ts`) désigne ses contacts de la même
*  façon, et un second analyseur ferait pousser dans l'audience autre chose que ce que le mini-CRM montrait. */
export function normalizeContactFilters(raw: unknown): ContactFilters {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>;
  const liste = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
  return buildContactFilters({
    tags: liste(r.tags),
    tagMode: r.tagMode,
    tagsExclude: liste(r.tagsExclude),
    optIn: r.optIn,
    phonePrefix: r.phonePrefix,
    phoneContains: r.phoneContains,
    nameSearch: r.nameSearch,
    joignabilite: r.joignabiliteWhatsApp,
    // Hors des quatre niveaux : 400 (`FiltreContactInvalide`), y compris pour la cible d'une campagne.
    risque: r.risque,
    fieldFilters: Array.isArray(r.fieldFilters) ? normalizeFieldFilters(r.fieldFilters) : [],
  });
}

/**
 * Cible d'une action en masse depuis le corps : `ids` non vides -> par ids ; sinon `filters` (+ `excludeIds`).
 * null si aucune cible exploitable (-> 400, jamais un UPDATE global par erreur). Exportée : la création de
 * campagne désigne ses destinataires de la même façon, et un second analyseur ferait viser à une campagne autre
 * chose que ce que montrait le mini-CRM.
 */
export function parseBulkTarget(raw: unknown): BulkTarget | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const t = raw as { ids?: unknown; filters?: unknown; excludeIds?: unknown };
  if (Array.isArray(t.ids) && t.ids.length > 0) {
    const ids = asIdArray(t.ids);
    return ids.length > 0 ? { ids } : null;
  }
  if (t.filters !== undefined) {
    return { filters: normalizeContactFilters(t.filters), excludeIds: asIdArray(t.excludeIds) };
  }
  return null;
}

/** Une liste d'étiquettes reçue du navigateur, nettoyée comme toute pose (`nettoyerEtiquettes`) et bornée à 50. */
const asStringArray = (v: unknown): string[] =>
  Array.isArray(v) ? nettoyerEtiquettes(v.map(String), 50) : [];

/** Combien de jours les sauvegardes de la base gardent une donnée effacée (instantanés quotidiens de Scaleway, DEPLOY.md). */
export const JOURS_SAUVEGARDES = 7;

/** La phrase d'une cible que `parseBulkTarget` ne sait pas lire. */
const CIBLE_INVALIDE = 'cible invalide (target: { ids } ou { filters, excludeIds })';

/**
 * LA CIBLE D'UNE ACTION EN MASSE OU D'UNE PURGE, LUE PAR SON SCHÉMA (B10, livraison 8c-3), exportée pour la parité des
 * champs. Le schéma applique l'analyseur partagé (`parseBulkTarget`) tel quel : il refuse ce que la route refusait, avec sa
 * phrase (une cible illisible, ou un filtre que `normalizeContactFilters` refuse : la phrase que le gestionnaire d'erreurs
 * rendait de `FiltreContactInvalide`), et rend ce qu'elle visait (des identifiants, ou des filtres et leurs exclusions).
 * Aucune autre exception n'est convertie : elle remonte comme avant. La parité ne la compare pas champ par champ : chaque
 * critère de la console et son argument MCP sont tenus par la parité des critères (`tests/parite/criteres.ts`).
 */
export const cibleEnMasse = z.unknown().optional().transform((brute, ctx): BulkTarget => {
  let cible: BulkTarget | null;
  try {
    cible = parseBulkTarget(brute);
  } catch (err) {
    if (!(err instanceof FiltreContactInvalide)) throw err;
    ctx.addIssue({ code: 'custom', message: err.message });
    return z.NEVER;
  }
  if (cible === null) {
    ctx.addIssue({ code: 'custom', message: CIBLE_INVALIDE });
    return z.NEVER;
  }
  return cible;
});

/** Le corps de « Bloquer » et « Débloquer » (B10, livraison 8c-3, lu par son schéma, exporté pour la parité des champs). */
export const corpsBlocage = z.object({ blocked: z.boolean() });

const ETIQUETTES_REQUISES = 'tag(s) requis';
const CHAMP_REQUIS = 'champ requis (key)';

/** Les étiquettes d'une action en masse : une liste, nettoyée comme toute pose (`asStringArray`), dont il reste au moins une. */
const etiquettesEnMasse = z.array(z.unknown(), { error: ETIQUETTES_REQUISES }).transform((brutes, ctx) => {
  const tags = asStringArray(brutes);
  if (tags.length === 0) {
    ctx.addIssue({ code: 'custom', message: ETIQUETTES_REQUISES });
    return z.NEVER;
  }
  return tags;
});

/**
 * LE CORPS DE L'ACTION EN MASSE DU MINI-CRM (`POST .../contacts/bulk`), LU PAR SON SCHÉMA (B10, livraison 8c-3), exporté pour
 * la parité des champs. La cible, puis l'action : poser ou retirer des étiquettes, poser un champ, basculer le consentement.
 * Chaque refus garde sa phrase, et le schéma la dit. La valeur d'un champ n'a ni type ni borne ici : la route la lit par sa
 * forme texte (absente ou `null` : une valeur vide) APRÈS avoir trouvé le champ, puis la juge à son type, comme avant.
 * ⚠️ La route lit la cible, puis l'action, un champ après l'autre (`corpsEnMasse.shape`) : une conversion d'étiquette qui
 * lèverait ne passe jamais devant le refus d'une cible, comme dans la lecture d'avant.
 */
export const corpsEnMasse = z.object({
  target: cibleEnMasse,
  action: z.discriminatedUnion('type', [
    z.object({ type: z.literal('add_tag'), tags: etiquettesEnMasse }),
    z.object({ type: z.literal('remove_tag'), tags: etiquettesEnMasse }),
    z.object({
      type: z.literal('set_field'),
      key: z.string({ error: CHAMP_REQUIS }).trim().min(1, { error: CHAMP_REQUIS }),
      value: z.unknown().optional(),
    }),
    z.object({ type: z.literal('set_optin'), value: z.enum(['opted_in', 'opted_out'], { error: 'valeur requise (opted_in | opted_out)' }) }),
  ], { error: 'action inconnue (add_tag | remove_tag | set_field | set_optin)' }),
});

/**
 * Le corps de la suppression (`POST .../contacts/purge`), lu par son schéma (B10, livraison 8c-3), exporté pour la parité
 * des champs : la confirmation explicite, puis la cible. 🔴 La route les lit dans cet ordre, un à un : une suppression non
 * confirmée est refusée avant que sa cible soit seulement lue, comme avant.
 */
export const corpsPurge = z.object({
  confirm: z.literal('SUPPRIMER'),
  target: cibleEnMasse,
});

/**
 * LA SAISIE D'UN CONTACT CRÉÉ À LA MAIN (B10, livraison 8c-3), exportée pour la parité des champs : `creerContactALaMain`
 * la lit ENTIÈRE, pour ses deux appelants (le corps de `POST /contacts`, ce que donne `create_contact`). Seuls le numéro,
 * puis l'accord se refusent. Le reste garde les tolérances de la lecture d'avant : un nom ou un BSUID qui n'est pas un
 * texte non vide compte pour absent, et se coupe (120 et 200 caractères) plutôt que d'être refusé ; des champs qui ne sont
 * pas un objet ne posent rien, et chaque valeur se lit par sa forme texte, après le numéro (`creerContactALaMain`) ; des
 * étiquettes qui ne sont pas une liste n'en posent aucune. L'accord, absent, vaut oui ; donné, c'est un booléen et rien
 * d'autre (relecture de la 8d de B10 : la décision de Julien du 2026-12-02 sur l'import, appliquée à sa route sœur, où
 * `"false"`, `null` ou `0` valaient oui). ⚠️ Aucune conversion qui puisse lever ici : les valeurs des champs et les
 * étiquettes se convertissent là où la lecture d'avant le faisait, après le numéro.
 */
export const saisieDeContact = z.object({
  phone: z.string().trim().min(1),
  name: z.string().trim().min(1).optional().catch(undefined).transform((nom) => nom?.slice(0, 120)),
  fields: z.record(z.string(), z.unknown()).catch({}),
  tags: z.array(z.unknown()).catch([]),
  // 🔴 Opt-in par défaut : saisir un numéro à la main suppose qu'on l'a obtenu de la personne.
  optIn: z.boolean().optional().transform((accord) => accord !== false),
  // L'identifiant d'un visiteur du site n'est pas un BSUID : ignoré, comme une valeur illisible.
  bsuid: z.string().trim().min(1).refine((v) => !estAdresseDeVisiteur(v)).optional().catch(undefined).transform((bsuid) => bsuid?.slice(0, 200)),
});

/**
 * Le refus d'un accord qui n'est pas un booléen, à la création d'un contact comme à l'import (`importerCsv`) : une seule
 * phrase (B10, livraison 8d et sa relecture).
 */
export const ACCORD_INVALIDE = 'optIn invalide (booléen true ou false, ou absent)';

/** L'issue d'une création : le statut et le corps que la route rend, ou que l'outil traduit. */
export type IssueCreationContact =
  | { ok: true; statut: 200 | 201; corps: { status: 'created' | 'updated'; contactId: string | undefined } }
  | { ok: false; statut: 400 | 402; corps: Record<string, unknown> };

/**
 * Crée (ou met à jour) un contact saisi à la main, partagée par `POST /contacts` et l'outil `create_contact` (lot 1 du
 * CSM virtuel, B10) : les champs validés contre les définitions de l'espace, l'opt-in par défaut, l'upsert partagé, la
 * limite de contacts de l'offre, et la ligne `contact.created` au nom de l'auteur. La saisie se lit entière par son
 * schéma (`saisieDeContact`, B10, livraison 8c-3) : un champ ajouté demain au corps n'échappe pas à la parité.
 */
export async function creerContactALaMain(
  deps: Pick<ContactsRouteDeps, 'champs' | 'ensureSocleField' | 'createOneContact' | 'audit'>,
  tenant: string, saisie: unknown, auteur: { auth?: { userId: string } },
): Promise<IssueCreationContact> {
  const lu = saisieDeContact.safeParse(objetOuNull(saisie) ?? {});
  if (!lu.success) {
    // Deux parts seulement refusent : le numéro, toujours le premier dit, comme avant ; sinon l'accord (relecture de la 8d),
    // avant les champs, que la saisie lue d'un bloc ne laisse pas juger sans lui.
    const accordSeul = lu.error.issues.every((i) => i.path[0] === 'optIn');
    return { ok: false, statut: 400, corps: { error: accordSeul ? ACCORD_INVALIDE : 'téléphone requis' } };
  }
  const { phone, name, fields: rawFields, optIn, bsuid } = lu.data;

  // Les champs sont validés ici contre les définitions de l'espace, alors que l'upsert partagé auto-créerait
  // toute clé inconnue : une saisie à la main ne doit pas inventer un champ. Un champ socle absent est matérialisé.
  const fields: Record<string, string> = {};
  for (const [key, raw] of Object.entries(rawFields)) {
    const val = String(raw ?? '').trim();
    if (val === '') continue;
    const def = await defPourEcriture(deps, tenant, key);
    if (!def) return { ok: false, statut: 400, corps: { error: `champ inconnu : ${key}` } };
    const refusJson = refusSaisieJson(def.type, def.label);
    if (refusJson !== null) return { ok: false, statut: 400, corps: { error: refusJson } };
    if (!validateFieldValue(def.type, val)) return { ok: false, statut: 400, corps: { error: `valeur invalide pour « ${def.label} » (${def.type})` } };
    fields[key] = canonicalizeFieldValue(def.type, val);
  }

  // 🔴 L'opt-in (par défaut, `saisieDeContact`) : saisir un numéro à la main suppose qu'on l'a obtenu de la personne ;
  // muet, le contact serait écarté du marketing sans que l'écran le dise. La valeur sert à créer et à journaliser.
  const res = await deps.createOneContact(tenant, {
    phone,
    ...(name ? { name } : {}),
    ...(Object.keys(fields).length > 0 ? { fields } : {}),
    tags: asStringArray(lu.data.tags),
    optIn,
    // Facultatif, et surtout pas une seconde identité obligatoire : le numéro reste la clé de ce chemin.
    ...(bsuid !== undefined ? { bsuid } : {}),
  });
  // La limite de contacts de l'offre (lot 6) : 402, la phrase et le lien vers l'offre, jamais un 400 de saisie.
  // La phrase est celle du magasin, qui connaît l'offre (le pack de contacts d'un Pro, 2026-11-24) : une limite hors
  // grille, celle d'un Pro qui a des packs, ne se devine pas ici.
  if (res.status === 'error' && res.limite !== undefined) {
    const corps = corpsRefusLimite(new LimiteOffreError(tenant, 'contacts', res.limite));
    return { ok: false, statut: STATUT_REFUS_OFFRE, corps: res.reason ? { ...corps, error: res.reason } : corps };
  }
  if (res.status === 'error') return { ok: false, statut: 400, corps: { error: res.reason ?? 'contact invalide' } };
  // Le détail dit `updated` quand le numéro était déjà connu : sans ça, l'historique laisserait croire à une
  // création alors que la fiche existait. L'opt-in figure ici plutôt que sur une ligne `contact.optin` à part,
  // parce qu'il n'y a eu qu'une action de l'opérateur.
  await makeJournal(deps.audit)(tenant, auteur, 'contact.created', { kind: 'contact', id: res.contactId ?? 'inconnu' }, { status: res.status, optIn });
  return { ok: true, statut: res.status === 'created' ? 201 : 200, corps: { status: res.status, contactId: res.contactId } };
}

/**
 * Les refus possibles à confirmer : ce que la règle élargie aurait attrapé, sans l'appliquer. Partagée par
 * `GET .../contacts/refus-possibles` et l'outil `list_possible_refusals` (lot 1 du CSM virtuel, B10). N'écrit rien et
 * ne désabonne personne. Le nombre de messages lus remonte (`scannes`) : une liste vide après n'avoir rien lu ne dit pas
 * la même chose qu'après avoir tout lu. La règle vit dans `src/crm/consentement.ts`, avec ses tests.
 */
export async function refusPossibles(contacts: Pick<ContactsDep, 'messagesARelire'>, tenant: string) {
  const { scannes, messages } = await contacts.messagesARelire(tenant);
  return { scannes, refus: messages.filter((m) => classerDemandeArret(m.body) === 'peut_etre') };
}

/**
 * L'export RGPD de l'historique d'une fiche : ses envois, non capés. Partagée par `GET .../history/export` et l'outil
 * `export_contact_history` (B10). `null` : aucune fiche de ce nom dans l'espace.
 * 🔴 Une extraction de données personnelles laisse une trace au nom de son auteur : c'est le geste qu'un DPO veut
 * retracer. Le nombre, pas le contenu : écrire les lignes recopierait dans une table jamais purgée ce que l'export montre.
 * `complement` : ce que l'appelant ajoute au détail (l'outil y dit `via: 'mcp'` : l'historique est parti dans une
 * conversation avec un modèle, ce qu'un DPO doit pouvoir distinguer d'un export de la console).
 */
export async function exporterHistorique(
  deps: Pick<ContactsRouteDeps, 'audit'> & { contactHistory: Pick<ContactsRouteDeps['contactHistory'], 'listSendsForExport'> },
  tenant: string, contactId: string, auteur: { auth?: { userId: string } }, complement: Record<string, unknown> = {},
): Promise<{ sends: ContactSend[] } | null> {
  const sends = await deps.contactHistory.listSendsForExport(tenant, contactId);
  if (!sends) return null;
  await makeJournal(deps.audit)(tenant, auteur, 'contact.exporte', { kind: 'contact', id: contactId }, { envois: sends.length, ...complement });
  return { sends };
}

/** Le consentement qu'une action en masse pose : jamais `unknown`, qui n'est jamais une destination. */
export type ConsentementEnMasse = 'opted_in' | 'opted_out';

/**
 * Le consentement posé en masse, partagé par l'action en masse de la console (`POST .../contacts/bulk`, `set_optin`) et le
 * oui de `set_contacts_consent` (B10, livraison 7g-4) : l'écriture du mini-CRM (`applyEditsMany`, autorité
 * `action_en_masse` : 🔴 un STOP n'y est jamais levé, et chaque fiche qui passe à `opted_out` part à l'appel prévenu), puis
 * la trace `contact.optin` ou `contact.optout` au nom de l'auteur, avec les deux nombres. `complement` : ce que l'appelant
 * ajoute au détail (le oui y dit `via: 'mise_en_ligne'`, comme la purge qu'il porte, et son identifiant : le geste a été
 * préparé par Claude, puis cliqué par l'admin).
 */
export async function basculerConsentementEnMasse(
  deps: { contacts: Pick<ContactsDep, 'applyEditsMany'>; audit: AuditSink },
  tenant: string, target: BulkTarget, valeur: ConsentementEnMasse, auteur: { auth?: { userId: string } },
  complement: Record<string, unknown> = {},
): Promise<IssueActionEnMasse> {
  const { affected, stopsGardes } = await deps.contacts.applyEditsMany(tenant, target, { setOptIn: valeur });
  await makeJournal(deps.audit)(
    tenant, auteur, valeur === 'opted_in' ? 'contact.optin' : 'contact.optout', { kind: 'contact', id: 'lot' }, { affected, stopsGardes, ...complement },
  );
  return { affected, stopsGardes };
}

/**
 * La longueur d'un filtre du journal d'audit, au plus : la route coupe au-delà, l'outil MCP `get_audit_log` refuse (B10,
 * livraison 7f-1).
 */
export const FILTRE_JOURNAL_MAX = 120;

/** Les filtres du journal d'audit, tels que la route les reçoit dans sa requête : non fiables. */
export interface FiltreDuJournal { limit?: unknown; targetId?: unknown; q?: unknown; acteur?: unknown; telephone?: unknown }

/** La période et la page d'une lecture du journal (lot J3), telles que la route les reçoit : non fiables. */
export interface PeriodeDuJournal { depuis?: unknown; jusqua?: unknown; avantAt?: unknown; avantId?: unknown }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Lit la période et le curseur d'une lecture du journal. Une date illisible est un REFUS, jamais ignorée : l'export
 * d'une période qui rendrait tout le journal faute d'avoir lu « depuis » se présenterait comme l'export demandé.
 */
export function lirePeriodeDuJournal(p: PeriodeDuJournal):
  { ok: true; valeur: { depuis?: Date; jusqua?: Date; avant?: CurseurJournal } } | { ok: false; erreur: string } {
  const date = (v: unknown): Date | null | undefined => {
    if (v === undefined || v === '') return undefined;
    // ISO 8601 strict (date, puis heure facultative) : `new Date` accepterait aussi « 1 » ou « December 1 ».
    if (typeof v !== 'string' || v.length > 40 || !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})?)?$/.test(v)) return null;
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  };
  const depuis = date(p.depuis);
  const jusqua = date(p.jusqua);
  const avantAt = date(p.avantAt);
  if (depuis === null || jusqua === null || avantAt === null) return { ok: false, erreur: 'date illisible (ISO 8601 attendu)' };
  if ((avantAt === undefined) !== (p.avantId === undefined || p.avantId === '')) return { ok: false, erreur: 'avantAt et avantId vont ensemble' };
  if (avantAt !== undefined && (typeof p.avantId !== 'string' || !UUID.test(p.avantId))) return { ok: false, erreur: 'avantId illisible' };
  return {
    ok: true,
    valeur: {
      ...(depuis ? { depuis } : {}),
      ...(jusqua ? { jusqua } : {}),
      ...(avantAt ? { avant: { at: avantAt.toISOString(), id: String(p.avantId) } } : {}),
    },
  };
}

/**
 * Le journal d'audit de l'espace, du plus récent au plus ancien, lu comme l'écran Sécurité > Audit trails. Partagée par
 * `GET .../audit` et l'outil `get_audit_log` (B10, livraison 7f-1). Un filtre vide n'est pas transmis : une chaîne vide
 * chercherait « contient rien », donc tout.
 */
export function lireJournalAudit(
  journal: ContactsRouteDeps['journal'], tenant: string, q: FiltreDuJournal,
  periode: { depuis?: Date; jusqua?: Date; avant?: CurseurJournal } = {},
): Promise<AuditEntry[]> {
  const limit = Number.isFinite(Number(q.limit)) ? Number(q.limit) : undefined;
  const texte = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v.trim().slice(0, FILTRE_JOURNAL_MAX) : undefined);
  const targetId = texte(q.targetId);
  return journal.list(tenant, {
    ...(limit !== undefined ? { limit } : {}),
    ...(targetId ? { targetId } : {}),
    ...(texte(q.q) ? { q: texte(q.q)! } : {}),
    ...(texte(q.acteur) ? { acteur: texte(q.acteur)! } : {}),
    ...(texte(q.telephone) ? { telephone: texte(q.telephone)! } : {}),
    ...periode,
  });
}

export function registerContacts(app: FastifyInstance, deps: ContactsRouteDeps, garde: Guard, gardeEncadrement: Guard, limiteCouteuse?: PreHandler): void {
  const opts = { preHandler: garde };
  /**
   * L'encadrement (`admin` et `manager`), pour les lectures de conformité seulement : désabonnés, refus possibles,
   * journal des actions et les deux moitiés du journal des erreurs. Consulter n'est pas décider : brancher un
   * connecteur sur le consentement, purger ou bloquer restent `forbidNonAdmin`. `web/lib/nav.ts` porte la liste
   * des écrans ouverts.
   */
  // La garde d'encadrement seule, pas empilée sur `garde` : `garde` est `g.admin`, dont le contrôle de rôle
  // refuserait le manager avant que l'encadrement soit lu.
  const optsEncadrement = { preHandler: gardeEncadrement };
  // Garde des routes coûteuses : la garde habituelle plus le plafond par espace (chaîne aplatie).
  const couteux = gardeEtendue(garde, limiteCouteuse);
  const journal = makeJournal(deps.audit);
  const editionFiche = creerEditionFicheOperateur(deps);

  /**
   * Les contacts désabonnés : la liste du centre de Sécurité & compliance, réservée à l'encadrement (elle nomme
   * des personnes avec leur numéro). 🔴 `tenant_id = $1` dans la requête en plus de `scopeTenant` : le pooler est
   * superuser, la RLS est contournée, le filtrage en code est le seul contrôle.
   */
  app.get('/tenants/:tenantId/contacts/desabonnes', optsEncadrement, async (req, reply) => {
    const tenant = espaceVerifie(req);
    return reply.code(200).send({ contacts: await deps.contacts.listeDesabonnes(tenant) });
  });

  /**
   * Les refus possibles à confirmer : ce que la règle élargie aurait attrapé, sans l'appliquer. Cette route
   * n'écrit rien et n'a désabonné personne : c'est l'instrument avant de décider. Le nombre de messages scannés
   * remonte (`scannes`) : une liste vide après n'avoir rien lu ne dit pas la même chose qu'après avoir tout lu.
   */
  app.get('/tenants/:tenantId/contacts/refus-possibles', optsEncadrement, async (req, reply) => {
    return reply.code(200).send(await refusPossibles(deps.contacts, espaceVerifie(req)));
  });

  app.get('/tenants/:tenantId/contacts/blocked', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    return reply.code(200).send({ contacts: await deps.contacts.listBlocked(tenant) });
  });

  /**
   * Bloque ou débloque un contact. Admin seulement : c'est une décision qui coupe la relation avec un client,
   * et qui doit rester traçable à une personne.
   */
  app.patch('/tenants/:tenantId/contacts/:contactId/blocked', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    if (forbidNonAdmin(req, reply)) return;
    const lu = corpsBlocage.safeParse(objetOuNull(req.body) ?? {});
    if (!lu.success) return reply.code(400).send({ error: 'blocked (booléen) requis' });
    const bloque = lu.data.blocked;
    const { contactId } = req.params as { contactId: string };
    const ok = await deps.contacts.setBlocked(tenant, contactId, bloque, req.auth?.userId ?? null);
    if (!ok) return reply.code(404).send({ error: 'contact inconnu' });
    // Le journal d'audit (lot J2) : la fiche pour cible, aucun détail (jamais le numéro).
    await journal(tenant, req, bloque ? 'contact.bloque' : 'contact.debloque', { kind: 'contact', id: contactId });
    return reply.code(200).send({ contactId, blocked: bloque });
  });

  app.patch('/tenants/:tenantId/contacts/:contactId', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    if (forbidNonAdmin(req, reply)) return;
    const { contactId } = req.params as { contactId: string };
    const issue = await editionFiche.editer({
      tenantId: tenant,
      contactId,
      acteur: { userId: req.auth?.userId ?? null, email: null },
      entree: req.body,
    });
    if (issue.statut === 'invalide') return reply.code(400).send({ error: issue.erreur });
    if (issue.statut === 'inconnue') return reply.code(404).send({ error: 'contact inconnu' });
    return reply.code(200).send({ contact: issue.contact });
  });

  /**
   * Historique d'un contact : campagnes reçues et conversations tenues. Lecture seule, admin. Le segment
   * `/history` évite une ambiguïté de routage avec `/contacts/count` et `/contacts/ids` (`src/http/import.ts`).
   */
  app.get('/tenants/:tenantId/contacts/:contactId/history', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { contactId } = req.params as { contactId: string };
    const history = await deps.contactHistory.getContactHistory(tenant, contactId);
    if (!history) return reply.code(404).send({ error: 'contact inconnu' });
    return reply.code(200).send(history);
  });

  /**
   * Une fiche par son identifiant (parité des deux CSM, lot 7) : la page des contacts l'ouvre quand le CSM de la console
   * vient de l'écrire (`?contact=`), même hors de la page de la liste affichée. La MÊME ligne que la liste (`getById`,
   * filtrée sur l'espace, une fiche supprimée exclue), sous la même garde. Le segment `/fiche` évite toute ambiguïté de
   * routage avec `/contacts/count`, `/contacts/ids` et les autres lectures nommées.
   */
  app.get('/tenants/:tenantId/contacts/:contactId/fiche', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { contactId } = req.params as { contactId: string };
    // Un identifiant qui n'est pas un uuid finirait en cast SQL : inconnu, avant toute lecture.
    const contact = estUuid(contactId) ? await deps.contacts.getById(tenant, contactId) : null;
    if (!contact) return reply.code(404).send({ error: 'contact inconnu' });
    return reply.code(200).send({ contact });
  });

  /**
   * Le résumé de la dernière conversation analysée, ligne « champ de base » de la fiche. Route à part de
   * `/history` pour être rapide : elle part à l'ouverture de la fiche, l'historique seulement au clic. Admin : ce
   * texte a la substance du fil lui-même.
   */
  app.get('/tenants/:tenantId/contacts/:contactId/resume', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { contactId } = req.params as { contactId: string };
    const resume = await deps.contactHistory.resumeContact(tenant, contactId);
    if (!resume) return reply.code(404).send({ error: 'contact inconnu' });
    return reply.code(200).send(resume);
  });

  /**
   * Ce que la boutique Shopify sait de ce contact (plan 2026-11-16). Route à part, appelée au clic sur l'onglet seulement :
   * la fiche n'en dépend pas, et une API plus ancienne (404) ne l'empêche pas de s'ouvrir.
   */
  app.get('/tenants/:tenantId/contacts/:contactId/shopify', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { contactId } = req.params as { contactId: string };
    const achats = estUuid(contactId) ? await deps.achatsShopify(tenant, contactId) : null;
    if (!achats) return reply.code(404).send({ error: 'contact inconnu' });
    return reply.code(200).send(achats);
  });

  /**
   * Le bilan d'un contact : ce qu'il a coûté, et son entonnoir d'engagement. Route à part de `/history` parce
   * qu'elle appelle Meta pour les tarifs : l'historique reste une lecture locale, les deux partent en parallèle.
   */
  app.get('/tenants/:tenantId/contacts/:contactId/bilan', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { contactId } = req.params as { contactId: string };
    const bilan = await deps.getBilanContact(tenant, contactId);
    if (!bilan) return reply.code(404).send({ error: 'contact inconnu' });
    return reply.code(200).send(bilan);
  });

  /**
   * Envois du contact pour l'export CSV, non capé. Renvoie du JSON `{ sends: [...] }` (le front construit et
   * télécharge le CSV : le wrapper `request()` fait toujours res.json(), donc pas de CSV brut côté serveur). Admin-only.
   */
  app.get('/tenants/:tenantId/contacts/:contactId/history/export', couteux, async (req, reply) => {
    const { contactId } = req.params as { contactId: string };
    const r = await exporterHistorique(deps, espaceVerifie(req), contactId, req);
    return r ? reply.code(200).send(r) : reply.code(404).send({ error: 'contact inconnu' });
  });

  /**
   * Crée un contact à la main (admin, espace du JWT). Délègue à l'upsert partagé : le numéro est normalisé comme
   * ailleurs, et un numéro déjà connu met le contact à jour ; la réponse dit lequel des deux (`status`).
   */
  app.post('/tenants/:tenantId/contacts', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    if (forbidNonAdmin(req, reply)) return;
    const r = await creerContactALaMain(deps, tenant, req.body, req);
    return reply.code(r.statut).send(r.corps);
  });

  app.post('/tenants/:tenantId/contacts/bulk', couteux, async (req, reply) => {
    const tenant = espaceVerifie(req);
    if (forbidNonAdmin(req, reply)) return;

    // Le corps se lit par son schéma (`corpsEnMasse`, B10, 8c-3), la cible puis l'action, dans l'ordre des refus d'avant.
    const corps = objetOuNull(req.body) ?? {};
    const cible = corpsEnMasse.shape.target.safeParse(corps.target);
    if (!cible.success) return reply.code(400).send({ error: cible.error.issues[0]?.message });
    const target = cible.data;
    const lue = corpsEnMasse.shape.action.safeParse(corps.action);
    if (!lue.success) return reply.code(400).send({ error: lue.error.issues[0]?.message });
    const action = lue.data;

    if (action.type === 'add_tag' || action.type === 'remove_tag') {
      const edits: BulkEdits = action.type === 'add_tag' ? { addTags: action.tags } : { removeTags: action.tags };
      const { affected } = await deps.contacts.applyEditsMany(tenant, target, edits);
      return reply.code(200).send({ affected });
    }

    if (action.type === 'set_field') {
      const { key } = action;
      const def = await defPourEcriture(deps, tenant, key);
      if (!def) return reply.code(400).send({ error: `champ inconnu : ${key}` });
      const refusJson = refusSaisieJson(def.type, def.label);
      if (refusJson !== null) return reply.code(400).send({ error: refusJson });
      const val = String(action.value ?? '');
      if (!validateFieldValue(def.type, val)) return reply.code(400).send({ error: `valeur invalide pour « ${def.label} » (${def.type})` });
      const { affected } = await deps.contacts.applyEditsMany(tenant, target, { setField: { key, value: canonicalizeFieldValue(def.type, val) } });
      return reply.code(200).send({ affected });
    }

    // L'import ne fait jamais régresser un statut. `opted_out` se pose ici (action en masse), sur la fiche,
    // par le mot-clé entrant ou par l'API publique (`consent`) : la liste qui fait foi est dérivée par
    // `tests/optout-poussee.test.ts`. 🔴 L'action en masse ne lève pas un STOP : `stopsGardes` dit combien de
    // fiches l'ont gardé, et l'écran le montre (il tolère une réponse sans ce nombre, celle d'une API plus ancienne).
    const { affected, stopsGardes } = await basculerConsentementEnMasse(deps, tenant, target, action.value, req);
    return reply.code(200).send({ affected, stopsGardes });
  });

  /**
   * L'export CSV d'une sélection (action en masse du mini-CRM, 2026-11-24). Rend du JSON `{ colonnes, lignes }` : la
   * console construit le fichier, comme pour l'historique d'un contact (`request()` lit toujours du JSON). Admin, et le
   * plafond des routes coûteuses.
   * 🔴 Chaque colonne est choisie par l'admin, et seules celles de `colonnesExportables` passent : une étiquette, un champ
   * HubSpot ou Shopify, une colonne inconnue, c'est 400, jamais une colonne vide en silence. Au-delà de
   * `EXPORT_CONTACTS_MAX` fiches, refus : on affine la sélection par les filtres.
   */
  app.post('/tenants/:tenantId/contacts/export', couteux, async (req, reply) => {
    const tenant = espaceVerifie(req);
    if (forbidNonAdmin(req, reply)) return;
    const b = (req.body ?? {}) as { target?: unknown; colonnes?: unknown };
    const lu = parseBulkTarget(b.target);
    if (lu === null) return reply.code(400).send({ error: 'cible invalide (target: { ids } ou { filters, excludeIds })' });
    const corps = corpsExport.safeParse({ colonnes: b.colonnes });
    if (!corps.success) return reply.code(400).send({ error: 'colonnes requises : au moins une, choisie dans la liste' });
    // Un identifiant qui n'est pas un UUID ne désigne aucune fiche : retiré ici, il ferait échouer le cast en base (500).
    const target: BulkTarget = 'ids' in lu
      ? { ids: lu.ids.filter(estUuid) }
      : { filters: lu.filters, excludeIds: (lu.excludeIds ?? []).filter(estUuid) };
    const colonnes = [...new Set(corps.data.colonnes)];
    const permises = new Set(colonnesExportables(await deps.champs.list(tenant)).map((c) => c.cle));
    const refusee = colonnes.find((c) => !permises.has(c));
    if (refusee !== undefined) return reply.code(400).send({ error: `colonne non exportable : ${refusee}` });
    const lignes = await deps.contacts.lignesAExporter(
      tenant, target, clesDesChamps(colonnes), EXPORT_CONTACTS_MAX + 1, { avecLien: colonnes.includes(CLE_LIEN_CONVERSATION) },
    );
    if (lignes.length > EXPORT_CONTACTS_MAX) {
      return reply.code(400).send({ error: `plus de ${EXPORT_CONTACTS_MAX} contacts : affinez la sélection avec les filtres` });
    }
    // 🔴 Une extraction de données personnelles laisse une trace : le nombre et les colonnes, jamais les valeurs.
    await journal(tenant, req, 'contacts.exportes', { kind: 'contact', id: 'lot' }, { contacts: lignes.length, colonnes });
    return reply.code(200).send({ colonnes, lignes: lignes.map((l) => colonnes.map((c) => valeurExportee(l, c))) });
  });

  /**
   * Historique d'audit de l'espace, du plus récent au plus ancien. Lecture seule, encadrement. `targetId` filtre
   * sur un contact précis (fiche).
   */
  app.get('/tenants/:tenantId/audit', optsEncadrement, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const requete = (req.query ?? {}) as FiltreDuJournal & PeriodeDuJournal;
    // La période et la page suivante (lot J3) : l'export d'une période relit le journal page après page, au-delà des
    // 1 000 lignes d'une page, en suivant `suite` jusqu'à ce qu'elle soit nulle.
    const periode = lirePeriodeDuJournal(requete);
    if (!periode.ok) return reply.code(400).send({ error: periode.erreur });
    const entries = await lireJournalAudit(deps.journal, tenant, requete, periode.valeur);
    const limite = limiteDuJournal(Number.isFinite(Number(requete.limit)) ? Number(requete.limit) : undefined);
    const derniere = entries.length === limite ? entries[entries.length - 1] : undefined;
    return reply.code(200).send({ entries, suite: derniere ? { at: derniere.at, id: derniere.id } : null });
  });

  /**
   * 🔴 LE CERTIFICAT D'EFFACEMENT (décision de Julien du 2026-12-09) : pour un numéro qu'une personne nous donne, la date
   * de l'effacement de sa fiche, son numéro d'effacement, la ligne du journal qui le porte, et la recherche du numéro dans
   * les tables que la purge vide. Encadrement, comme le journal. Le numéro saisi ne s'écrit nulle part : la lecture passe
   * par son empreinte, et la consultation ne laisse aucune ligne qui le porterait.
   */
  app.get('/tenants/:tenantId/contacts/effacement', optsEncadrement, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const brut = (req.query as { numero?: unknown } | undefined)?.numero;
    const numero = typeof brut === 'string' && brut.length <= 40 ? e164DepuisSaisie(brut) : null;
    if (numero === null) return reply.code(400).send({ error: 'numéro de téléphone illisible' });
    const c = await deps.contacts.certificatEffacement(tenant, numero);
    // Les sauvegardes de la base gardent une fiche effacée 7 jours (DEPLOY.md) : le certificat le dit au lieu de le taire.
    const sauvegardesJusquau = c.effaceLe ? new Date(c.effaceLe.getTime() + JOURS_SAUVEGARDES * 86_400_000) : null;
    return reply.code(200).send({ numero, ...c, sauvegardesJusquau });
  });

  /**
   * Le journal des erreurs de livraison : ce que Meta a répondu quand un message n'est pas parti ou pas arrivé.
   * Lecture seule. Il porte les numéros, contrairement au journal des actions (« quel message » sans « à qui » ne
   * répond à rien) ; il se lit depuis les destinataires de campagne, les échecs de scénario et de messages libres,
   * et disparaît avec le contact purgé. Les appels en échec vers les systèmes du client : `/erreurs-systeme`.
   */
  app.get('/tenants/:tenantId/erreurs-livraison', optsEncadrement, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const q = (req.query ?? {}) as { limit?: unknown; q?: unknown; telephone?: unknown; code?: unknown };
    const limit = Number.isFinite(Number(q.limit)) ? Number(q.limit) : undefined;
    const texte = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v.trim().slice(0, 120) : undefined);
    // Un code non numérique est ignoré plutôt que refusé : il vient d'un champ de recherche, où l'on tape ce
    // qu'on a sous la main. `q` couvre déjà la recherche libre.
    const code = Number.isInteger(Number(q.code)) && String(q.code).trim() !== '' ? Number(q.code) : undefined;
    const erreurs = await deps.erreurs.lister(tenant, {
      ...(limit !== undefined ? { limit } : {}),
      ...(texte(q.q) ? { q: texte(q.q)! } : {}),
      ...(texte(q.telephone) ? { telephone: texte(q.telephone)! } : {}),
      ...(code !== undefined ? { code } : {}),
    });
    return reply.code(200).send({ erreurs });
  });

  /**
   * La moitié système du journal : les appels vers les systèmes du client qui n'ont pas abouti. Route à part :
   * les deux moitiés n'ont ni la même nature ni les mêmes colonnes. Elle nomme les systèmes internes d'un client
   * et leurs réponses.
   */
  app.get('/tenants/:tenantId/erreurs-systeme', optsEncadrement, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const q = (req.query ?? {}) as { limit?: unknown };
    const limit = Number.isFinite(Number(q.limit)) ? Number(q.limit) : undefined;
    return reply.code(200).send({ erreurs: await deps.erreurs.listerEchecsSysteme(tenant, limit) });
  });

  /**
   * 🔴 Suppression d'un contact : la seule, et elle efface pour de vrai. Irréversible, et elle peut viser des
   * milliers de fiches par filtres : le corps doit porter `confirm: 'SUPPRIMER'`. Le journal enregistre
   * l'identifiant, jamais le numéro (qui réinscrirait la personne dans une table jamais modifiée).
   */
  app.post('/tenants/:tenantId/contacts/purge', couteux, async (req, reply) => {
    const tenant = espaceVerifie(req);
    if (forbidNonAdmin(req, reply)) return;
    // Le corps se lit par son schéma (`corpsPurge`, B10, 8c-3) : la confirmation, puis la cible, dans cet ordre.
    const corps = objetOuNull(req.body) ?? {};
    if (!corpsPurge.shape.confirm.safeParse(corps.confirm).success) {
      return reply.code(400).send({ error: "suppression irréversible : envoyer confirm: 'SUPPRIMER' pour confirmer" });
    }
    const cible = corpsPurge.shape.target.safeParse(corps.target);
    if (!cible.success) return reply.code(400).send({ error: cible.error.issues[0]?.message });
    const ids = await deps.contacts.contactIdsForTarget(tenant, cible.data);
    if (ids.length === 0) return reply.code(200).send({ purges: 0, conversations: 0, messages: 0, analyses: 0 });
    // L'effacement partagé avec `DELETE /v1/contacts/{id}` (`src/crm/effacement.ts`) : la limite du jour de l'offre,
    // tout ou rien, avant la moindre écriture, puis la purge.
    const e = await effacerContacts(deps, tenant, ids);
    if (!e.ok) return reply.code(STATUT_REFUS_OFFRE).send(corpsRefusLimite(new LimiteOffreError(tenant, 'suppressionsJour', e.max)));
    for (const id of ids) await journal(tenant, req, 'contact.purged', { kind: 'contact', id }, { lot: ids.length, effacement: e.bilan.effacement });
    // La réponse part d'abord, le retrait chez Meta ensuite, au mieux (voir `effacerContacts`).
    reply.code(200).send(e.bilan);
    e.retirerChezMeta();
    return reply;
  });
}
