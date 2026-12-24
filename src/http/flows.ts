import { randomUUID } from 'node:crypto';
import { journaliser } from '../lib/journal';
import type { FastifyInstance } from 'fastify';
import { fieldsOfScreens, isFlowFieldType, isChoiceFieldType, MAX_SCREENS, titreDEcran } from '../meta/flow-json';
import type { FlowElementInput, FlowField, FlowScreenInput, FlowScreenDef, FlowFieldElInput, VisibleIfInput } from '../meta/flow-json';
import type { MetaFlowClient } from '../meta/flows';
import { FlowJsonInvalidError, type ErreurDeFlowJson } from '../meta/flows';
import { appelleUnEndpoint, porteUnRefInterne, sansRefInterne, sortiesDuFlowJson, type SortieFormulaire } from '../meta/flow-sorties';
import { messageDe } from '../lib/erreur';
import type { FlowRow } from '../flow/store.pg';
import type { UserFieldDef } from '../crm/types';
import { preparerFormulaire } from '../flow/preparation';
import type { FormulaireALire } from '../flow/preparation';
import { creerFormulaire, mettreAJourFormulaire, porterFormulaire } from '../flow/lifecycle';
import type { FormulaireLocal, PersistanceFormulaire } from '../flow/lifecycle';
import type { Guard } from '../auth/middleware';
import { espaceVerifie, nonEmpty } from './scope';
import { corpsDuRefus, refus, type Issue } from '../lib/issue';
import { couperSansDemi } from '../lib/couper';
import { idChezMeta, neSansMeta, nouvelIdDeFormulaire } from '../../web/lib/partage/formulaire-chez-meta';

/** Ce que les routes lisent et écrivent des flows enregistrés en local. */
export interface FlowsDep {
  list(tenantId: string): Promise<FlowRow[]>;
  belongsTo(flowId: string, tenantId: string): Promise<boolean>;
  markPublished(flowId: string, tenantId: string): Promise<boolean>;
  /** Un flow par id, scopé tenant (édition/duplication : lire status + screens). null si absent. */
  getById(flowId: string, tenantId: string): Promise<FlowRow | null>;
  /** Retire le flow du store local (après suppression/dépréciation Meta). true si supprimé. */
  remove(flowId: string, tenantId: string): Promise<boolean>;
  /** Réconciliation : aligne nom + statut d'un flow local sur Meta. true si la ligne a vraiment changé. */
  alignFromMeta(flowId: string, tenantId: string, patch: { name: string; status: 'DRAFT' | 'PUBLISHED' }): Promise<boolean>;
  /** Un formulaire né sans WhatsApp est désormais publié chez Meta, sous cet identifiant. false : inconnu, ou déjà porté. */
  poserMetaId(flowId: string, tenantId: string, metaId: string): Promise<boolean>;
}

export interface FlowRouteDeps {
  meta: {
    /** Client flows Meta résolu par espace (token de l'espace, repli global en sommeil). */
    flowClientForTenant(tenantId: string): Promise<MetaFlowClient>;
  };
  repo: { getTenantWabaId(tenantId: string): Promise<string | null> };
  flows: FlowsDep;
  /** La ligne du formulaire et les champs CRM requis sont écrits atomiquement après acceptation par Meta. */
  persistance: PersistanceFormulaire;
  champs: {
    /** Définitions des user fields du tenant : valider qu'une cible de consentement choisie est bien booléenne. */
    list(tenantId: string): Promise<UserFieldDef[]>;
  };
  /** Réconciliation : enregistre un flow vu chez Meta et absent en local (structure inconnue). true si créé. */
  insertExternalFlow(tenantId: string, flow: { id: string; name: string; status: 'DRAFT' | 'PUBLISHED' }): Promise<boolean>;
  /**
   * Les titres des messages interactifs de l'agent de Meta qui ouvrent ce formulaire (`messagesInteractifsDuFormulaire`,
   * `src/mba/messages-interactifs.ts`) : `[]` pour un espace sans agent, lève si Meta est en panne.
   */
  messagesInteractifsDuFormulaire(tenantId: string, flowId: string): Promise<string[]>;
  /** Le chat du site est-il ouvert à cet espace (`CHAT_SITE_ESPACES`) ? Ses formulaires naissent alors sans WhatsApp. Absent : fermé. */
  chatDuSite?(tenantId: string): boolean;
}

const IMG_MAX = 400 * 1024; // base64 borné (~300 Ko binaire) : l'image Flow s'embarque dans le flow_json
const stripDataUrl = (s: string): string => s.replace(/^data:image\/[a-z]+;base64,/i, '');

/** Forme (pas la sémantique) d'un visibleIf : { field: libellé source, op eq/neq, value string|boolean }.
 *  La résolution/validation sémantique (source existante, avant, même écran, valeur ∈ options) vit dans
 *  deriveScreens. undefined si absent, null si malformé. */
function parseVisibleIf(raw: unknown): VisibleIfInput | undefined | null {
  if (raw === undefined || raw === null) return undefined;
  const v = raw as { field?: unknown; op?: unknown; value?: unknown };
  if (!nonEmpty(v.field)) return null;
  if (v.op !== 'eq' && v.op !== 'neq') return null;
  if (typeof v.value !== 'string' && typeof v.value !== 'boolean') return null;
  return { field: v.field.trim(), op: v.op, value: v.value };
}

/** Valide une liste d'éléments (un écran). Renvoie null si invalide ; les saveTo sont poussés dans
*  l'accumulateur global (alignés sur l'ordre global des champs, écran par écran). */
function parseElements(v: unknown, saveTos: Array<string | undefined>): { elements: FlowElementInput[]; fieldCount: number } | null {
  if (!Array.isArray(v) || v.length === 0) return null;
  const elements: FlowElementInput[] = [];
  let fieldCount = 0;
  for (const raw of v) {
    if (raw === null || typeof raw !== 'object') return null;
    const el = raw as { kind?: unknown; text?: unknown; src?: unknown; label?: unknown; type?: unknown; required?: unknown; saveTo?: unknown; visibleIf?: unknown };
    const visibleIf = parseVisibleIf(el.visibleIf);
    if (visibleIf === null) return null;
    const vi = visibleIf ? { visibleIf } : {};
    if (el.kind === 'heading' || el.kind === 'subheading' || el.kind === 'body' || el.kind === 'caption') {
      if (!nonEmpty(el.text)) return null;
      elements.push({ kind: el.kind, text: el.text.trim(), ...vi });
    } else if (el.kind === 'image') {
      if (!nonEmpty(el.src)) return null;
      const src = stripDataUrl(el.src);
      if (src.length === 0 || src.length > IMG_MAX) return null;
      elements.push({ kind: 'image', src, ...vi });
    } else if (el.kind === 'field') {
      if (!nonEmpty(el.label) || !isFlowFieldType(el.type)) return null;
      const field: FlowFieldElInput = { kind: 'field', label: el.label.trim(), type: el.type, required: el.required === true, ...vi };
      if (isChoiceFieldType(el.type)) {
        // Un champ de choix (dropdown/radio/checkbox) exige >= 2 options distinctes non vides.
        const raw = (el as { options?: unknown }).options;
        const opts = Array.isArray(raw) ? [...new Set(raw.map((o) => String(o).trim()).filter((o) => o !== ''))] : [];
        if (opts.length < 2) return null;
        field.options = opts;
      }
      elements.push(field);
      // saveTo = champ cible explicite (facultatif). Pour un consentement (optin), la cible doit être un
      // champ booléen (validé dans deriveAndMap) ; sans cible, défaut = whatsapp_optin (créé à la volée).
      saveTos.push(nonEmpty(el.saveTo) ? el.saveTo.trim() : undefined);
      fieldCount += 1;
    } else {
      return null;
    }
  }
  return { elements, fieldCount };
}

/**
 * Valide le corps riche, multi-écrans. Deux formes : `screens: [{ title?, cta?, elements }]` (1 à MAX_SCREENS
 * écrans, chacun avec au moins un élément, au moins un champ au total), ou `elements: [...]` (forme mono-écran,
 * enveloppée en un écran). Rend les écrans et les saveTo alignés sur l'ordre global des champs, null si invalide.
 */
function parseFlowBody(body: { screens?: unknown; elements?: unknown }): FormulaireALire | null {
  const saveTos: Array<string | undefined> = [];
  if (body.screens !== undefined) {
    if (!Array.isArray(body.screens) || body.screens.length === 0 || body.screens.length > MAX_SCREENS) return null;
    const screens: FlowScreenInput[] = [];
    let totalFields = 0;
    for (const raw of body.screens) {
      if (raw === null || typeof raw !== 'object') return null;
      const s = raw as { title?: unknown; cta?: unknown; elements?: unknown };
      const parsed = parseElements(s.elements, saveTos);
      if (parsed === null) return null;
      totalFields += parsed.fieldCount;
      screens.push({
        ...(nonEmpty(s.title) ? { title: couperSansDemi(s.title.trim(), 30) } : {}),
        ...(nonEmpty(s.cta) ? { cta: couperSansDemi(s.cta.trim(), 30) } : {}),
        elements: parsed.elements,
      });
    }
    return totalFields > 0 ? { screens, saveTos } : null;
  }
  const parsed = parseElements(body.elements, saveTos);
  if (parsed === null || parsed.fieldCount === 0) return null;
  return { screens: [{ elements: parsed.elements }], saveTos };
}

const INVALID_ELEMENTS = 'screens/elements invalide (1 à 10 écrans, chacun >= 1 élément ; au moins 1 champ au global ; texte non vide ; image base64 <= 300KB ; type de champ valide ; visibleIf {field, op eq/neq, value})';

/** Ce qu'un formulaire inconnu de l'espace répond, partout : les routes, les outils de Claude et le oui. */
export const FORMULAIRE_INCONNU = 'flow inconnu';
const SANS_WABA = 'aucun WABA pour ce tenant';

/** Ce que la création, la modification et la duplication rendent : le formulaire et ses champs, dans l'ordre. Un
 *  formulaire écrit en JSON n'a pas de champs en base : `outputs` dit alors ce que sa réponse portera. */
export interface FormulaireEcrit { id: string; status: string; name: string; fields: FlowField[]; outputs?: SortieFormulaire[] }

/** Les éléments qu'un formulaire renvoie et le champ de la fiche où chacun s'écrit (`source` : d'où vient la lecture). */
export interface SortiesLues { source: 'messagingme' | 'meta'; sorties: Array<{ cle: string; libelle: string; cible: string }> }

type DepsEcriture = Pick<FlowRouteDeps, 'meta' | 'repo' | 'persistance' | 'champs' | 'chatDuSite'>;

/** L'identifiant d'un formulaire qui naît sans WhatsApp, là où le chat du site est ouvert ; ailleurs, null. */
const idSansWhatsApp = (deps: Pick<FlowRouteDeps, 'chatDuSite'>, tenant: string): string | null =>
  (deps.chatDuSite?.(tenant) === true ? nouvelIdDeFormulaire(randomUUID().replaceAll('-', '')) : null);

/** Le nom, les écrans lus et le bouton final d'un corps de création ou de modification, ou le refus qui dit ce qui manque. */
function lireCorps(saisie: unknown): Issue<{ name: string; parsed: FormulaireALire; cta: string | undefined }> {
  const b = (saisie ?? {}) as { name?: unknown; screens?: unknown; elements?: unknown; cta?: unknown };
  if (!nonEmpty(b.name)) return refus(400, 'name requis');
  const parsed = parseFlowBody(b);
  if (parsed === null) return refus(400, INVALID_ELEMENTS);
  return { ok: true, valeur: { name: b.name.trim(), parsed, cta: nonEmpty(b.cta) ? b.cta.trim() : undefined } };
}

/*
 * LES GESTES DE L'ÉCRAN FORMULAIRES (lot 1 du CSM virtuel, B10, livraison 7c) : les routes ET les outils de Claude
 * (`src/mcp/outils-formulaires.ts`) ET le oui (`src/mise-en-ligne/envois.ts`) passent par ces fonctions. Un refus
 * explicable est une `Issue` ; une erreur de Meta (`MetaApiError`, `FlowJsonInvalidError`) LÈVE : le gestionnaire des
 * routes en fait un 422 lisible, l'outil et le oui la traduisent.
 */

/** Crée un formulaire : un brouillon chez Meta, puis sa ligne et les champs de la fiche qu'il range. Les clés se dérivent,
 *  un `ref` neuf discrimine son retour. Sans compte WhatsApp, mais avec le chat du site : la ligne seule. */
export async function creerFormulaireDepuisSaisie(deps: DepsEcriture, tenant: string, saisie: unknown): Promise<Issue<FormulaireEcrit>> {
  const corps = lireCorps(saisie);
  if (!corps.ok) return corps;
  const { name, parsed, cta } = corps.valeur;

  const wabaId = await deps.repo.getTenantWabaId(tenant);
  const idIci = wabaId ? null : idSansWhatsApp(deps, tenant);
  if (!wabaId && idIci === null) return refus(400, SANS_WABA);

  const prepare = await preparerFormulaire(deps.champs, tenant, parsed); // lecture seule avant tout appel Meta
  if ('error' in prepare) return refus(400, prepare.error);
  const formulaire = prepare.formulaire;

  const ref = randomUUID();
  const local = { tenantId: tenant, name, screens: formulaire.screens, ref, mapping: formulaire.mapping, ...(cta ? { cta } : {}), champsAAssurer: formulaire.champsAAssurer };
  const { id, status } = await creerIciOuChezMeta(deps, wabaId, idIci, local);
  return { ok: true, valeur: { id, status, name, fields: formulaire.fields } };
}

/** Remplace un brouillon : son flow_json chez Meta (/assets) puis sa ligne, sous le même `ref`. Un formulaire publié est
 *  immuable (409). Né sans WhatsApp : sa ligne seule. */
export async function modifierBrouillon(
  deps: DepsEcriture & { flows: Pick<FlowsDep, 'getById'> }, tenant: string, flowId: string, saisie: unknown,
): Promise<Issue<FormulaireEcrit>> {
  const corps = lireCorps(saisie);
  if (!corps.ok) return corps;
  const { name, parsed, cta } = corps.valeur;

  const existing = await deps.flows.getById(flowId, tenant);
  if (!existing) return refus(404, FORMULAIRE_INCONNU);
  if (existing.status === 'PUBLISHED') return refus(409, 'flow publié : immuable. Utilisez « Dupliquer pour modifier ».');
  // Legacy (screens null) : le builder repartirait d'un formulaire vide et écraserait le contenu d'origine.
  // Symétrique au garde-fou de la duplication (422).
  if (!existing.screens) return refus(422, 'flow antérieur au modèle riche : à recréer plutôt qu\'à éditer');

  const ici = neSansMeta(existing.id);
  if (!ici && !(await deps.repo.getTenantWabaId(tenant))) return refus(400, SANS_WABA);

  const prepare = await preparerFormulaire(deps.champs, tenant, parsed);
  if ('error' in prepare) return refus(400, prepare.error);
  const formulaire = prepare.formulaire;

  // On garde le même ref (le flow Meta est le même id ; findByRef du webhook ne doit pas être orphelin).
  const ref = existing.ref ?? randomUUID();
  const local = { tenantId: tenant, id: flowId, name, screens: formulaire.screens, ref, mapping: formulaire.mapping, ...(cta ? { cta } : {}), champsAAssurer: formulaire.champsAAssurer };
  if (ici) {
    if (!(await deps.persistance.update(local))) return refus(409, 'ce formulaire vient d’être publié ou supprimé : rien n’a été modifié');
  } else {
    const meta = await deps.meta.flowClientForTenant(tenant);
    await mettreAJourFormulaire({ meta, local: deps.persistance }, local, { name, screens: formulaire.screens, ref, ...(cta ? { cta } : {}) });
  }
  return { ok: true, valeur: { id: flowId, status: 'DRAFT', name, fields: formulaire.fields } };
}

/** « Dupliquer pour modifier » : clone un formulaire en un nouveau brouillon (ref frais). Meta avant le store. */
export async function dupliquerFormulaire(
  deps: Pick<FlowRouteDeps, 'meta' | 'repo' | 'persistance' | 'insertExternalFlow' | 'chatDuSite'> & { flows: Pick<FlowsDep, 'getById' | 'list'> }, tenant: string, flowId: string,
): Promise<Issue<FormulaireEcrit>> {
  const source = await deps.flows.getById(flowId, tenant);
  if (!source) return refus(404, FORMULAIRE_INCONNU);
  if (!source.screens && source.ref !== null) return refus(422, 'flow sans elements : duplication indisponible (flow antérieur au modèle riche)');

  const wabaId = await deps.repo.getTenantWabaId(tenant);
  // Sans structure ici, il faut Meta pour le lire : la copie ne peut pas naître sans WhatsApp.
  const idIci = wabaId || !source.screens ? null : idSansWhatsApp(deps, tenant);
  if (!wabaId && idIci === null) return refus(400, SANS_WABA);

  // Nom de flow unique par WABA (Meta l'exige) : « X (copie) », puis « X (copie 2) »... si déjà pris.
  const taken = new Set((await deps.flows.list(tenant)).map((f) => f.name));
  let name = `${source.name} (copie)`;
  for (let n = 2; taken.has(name); n += 1) name = `${source.name} (copie ${n})`;

  // Sans structure ici (écrit en JSON, ou dans le Business Manager) : la copie est son JSON, lu chez Meta. C'est la
  // seule façon de faire évoluer un formulaire JSON publié.
  if (wabaId && !source.screens) {
    const meta = await deps.meta.flowClientForTenant(tenant);
    let json: unknown;
    try {
      json = sansRefInterne(await meta.flowJson(flowId));
    } catch (err) {
      journaliser('warn', 'formulaire_json_illisible', { tenantId: tenant, flowId, err });
      return refus(422, 'Impossible de lire ce formulaire chez Meta. Réessayez dans un instant.');
    }
    try {
      return await enregistrerBrouillonJson(deps, meta, wabaId, tenant, name, JSON.stringify(json, null, 2), json);
    } catch (err) {
      if (err instanceof FlowJsonInvalidError) return refusDuJson(err);
      throw err;
    }
  }

  const ref = randomUUID(); // index unique sur ref -> jamais réutiliser celui de la source
  const mapping = source.mapping ?? {};
  const cta = source.cta ?? undefined;
  const screens = source.screens ?? [];
  const { id, status } = await creerIciOuChezMeta(deps, wabaId, idIci, { tenantId: tenant, name, screens, ref, mapping, ...(cta ? { cta } : {}), champsAAssurer: [] });
  return { ok: true, valeur: { id, status, name, fields: fieldsOfScreens(screens) } };
}

/** Le brouillon d'un nouveau formulaire : chez Meta puis ici, ou ici seulement, sous `idIci`, dans un espace sans WhatsApp. */
async function creerIciOuChezMeta(
  deps: Pick<FlowRouteDeps, 'meta' | 'persistance'>, wabaId: string | null, idIci: string | null, local: Omit<FormulaireLocal, 'id'>,
): Promise<{ id: string; status: string }> {
  if (!wabaId) {
    if (idIci === null) throw new Error('formulaire sans compte WhatsApp ni chat du site');
    await deps.persistance.create({ ...local, id: idIci });
    return { id: idIci, status: 'DRAFT' };
  }
  const meta = await deps.meta.flowClientForTenant(local.tenantId);
  const { name, screens, ref, cta } = local;
  return creerFormulaire({ meta, local: deps.persistance }, wabaId, local, { name, screens, ref, ...(cta ? { cta } : {}) });
}

/*
 * LE FORMULAIRE ÉCRIT EN JSON (Julien, 2026-12-04) : un Flow JSON de Meta, écrit à la main dans la console ou par Claude,
 * qui part tel quel chez Meta. Il devient un formulaire SANS structure en base (`ref` nul), exactement comme un formulaire
 * du Business Manager : la liste, la publication, la suppression, la lecture de ses sorties et leur rangement par le bloc
 * Formulaire d'un scénario existent déjà pour eux. Ce qu'il ne peut pas : appeler un serveur (Messaging Me n'en fournit
 * pas), et se modifier s'il vient du constructeur (sa structure en base divergerait de ce que Meta garde).
 */

/** Plafond d'un flow_json saisi : une image fait jusqu'à 400 Ko en base64, et la route accepte 7 Mo de corps. */
export const FLOW_JSON_MAX_OCTETS = 4 * 1024 * 1024;

/** Ce que la lecture d'un flow_json saisi rend : le texte envoyé à Meta et sa lecture. */
interface FlowJsonLu { texte: string; objet: Record<string, unknown> }

/**
 * Un flow_json saisi : un texte, gardé TEL QUEL (les lignes des erreurs de Meta désignent alors ce que la personne a
 * écrit), ou un objet, mis en forme. Refusé avant Meta : illisible, trop gros, sans `version` ni `screens`, ou qui
 * appelle un serveur.
 */
export function lireFlowJsonSaisi(brut: unknown): Issue<FlowJsonLu> {
  let texte: string;
  let objet: unknown;
  if (typeof brut === 'string') {
    texte = brut;
    if (Buffer.byteLength(texte, 'utf8') > FLOW_JSON_MAX_OCTETS) return refus(413, 'flow_json trop gros : 4 Mo au plus');
    try {
      objet = JSON.parse(texte);
    } catch (err) {
      return refus(400, `JSON illisible : ${messageDe(err)}`);
    }
  } else if (brut !== null && typeof brut === 'object' && !Array.isArray(brut)) {
    objet = brut;
    texte = JSON.stringify(brut, null, 2);
    if (Buffer.byteLength(texte, 'utf8') > FLOW_JSON_MAX_OCTETS) return refus(413, 'flow_json trop gros : 4 Mo au plus');
  } else {
    return refus(400, 'flow_json requis : le Flow JSON de Meta, en texte ou en objet');
  }
  const o = objet as { version?: unknown; screens?: unknown } | null;
  if (o === null || typeof o !== 'object' || Array.isArray(o) || typeof o.version !== 'string' || !Array.isArray(o.screens) || o.screens.length === 0) {
    return refus(400, 'flow_json doit être un objet avec "version" (texte) et "screens" (au moins un écran)');
  }
  if (porteUnRefInterne(o)) {
    return refus(400, '« _ref » est une clé interne des formulaires du constructeur : retirez-la du payload de complete.');
  }
  if (appelleUnEndpoint(o)) {
    return refus(400, 'Ce formulaire appelle un serveur (data_exchange ou data_api_version) : Messaging Me ne fournit pas d’endpoint. Passez par navigate, update_data et complete.');
  }
  return { ok: true, valeur: { texte, objet: o as Record<string, unknown> } };
}

/**
 * Le refus de Meta sur un JSON écrit à la main : 422, et chaque erreur avec sa ligne quand Meta la donne. `suite` : ce
 * que la modification d'un brouillon ajoute (Meta peut garder le JSON refusé comme brouillon, à vérifier).
 */
function refusDuJson(err: FlowJsonInvalidError, suite = '') {
  const n = err.details.length;
  const premiere = err.details[0];
  const ou = premiere?.ligne !== undefined ? ` (ligne ${premiere.ligne})` : '';
  return refus(422, `Meta refuse ce JSON${n > 1 ? ` (${n} erreurs)` : ''} : ${premiere?.message ?? 'erreur'}${ou}${suite}`, { erreurs: err.details satisfies ErreurDeFlowJson[] });
}

/**
 * Crée le brouillon chez Meta puis sa ligne, sans structure. Meta d'abord, comme la création du constructeur : une ligne
 * qui ne s'écrit pas laisserait un brouillon que personne ne voit, il est retiré et la panne remonte. `false` peut venir
 * d'un « Rafraîchir » du même espace qui a importé l'id entre les deux (relecture du 2026-12-04) : la ligne est alors la
 * nôtre, et c'est un succès. Lève `FlowJsonInvalidError` sur un refus de Meta.
 */
async function enregistrerBrouillonJson(
  deps: Pick<FlowRouteDeps, 'insertExternalFlow'> & { flows: Pick<FlowsDep, 'getById'> }, meta: MetaFlowClient,
  wabaId: string, tenant: string, name: string, texte: string, objet: unknown,
): Promise<Issue<FormulaireEcrit>> {
  const { id } = await meta.createRaw(wabaId, name, texte);
  let ecrit = false;
  try {
    ecrit = (await deps.insertExternalFlow(tenant, { id, name, status: 'DRAFT' })) || (await deps.flows.getById(id, tenant)) !== null;
  } finally {
    if (!ecrit) await meta.delete(id).catch(() => undefined);
  }
  if (!ecrit) throw new Error(`formulaire ${id} créé chez Meta mais pas enregistré ici : retiré chez Meta`);
  return { ok: true, valeur: { id, status: 'DRAFT', name, fields: [], outputs: sortiesDuFlowJson(objet) } };
}

/** Le corps porte-t-il un flow_json ? C'est lui qui choisit le chemin JSON, à la création comme à la modification. */
export const porteUnFlowJson = (saisie: unknown): boolean =>
  saisie !== null && typeof saisie === 'object' && (saisie as { flow_json?: unknown }).flow_json !== undefined;

/** Crée un formulaire à partir d'un Flow JSON : un brouillon chez Meta, puis sa ligne, sans structure en base. */
export async function creerFormulaireEnJson(
  deps: Pick<FlowRouteDeps, 'meta' | 'repo' | 'insertExternalFlow'> & { flows: Pick<FlowsDep, 'getById'> }, tenant: string, saisie: unknown,
): Promise<Issue<FormulaireEcrit>> {
  const b = (saisie ?? {}) as { name?: unknown; flow_json?: unknown; screens?: unknown; elements?: unknown };
  if (!nonEmpty(b.name)) return refus(400, 'name requis');
  if (b.screens !== undefined || b.elements !== undefined) return refus(400, 'flow_json OU screens, pas les deux');
  const lu = lireFlowJsonSaisi(b.flow_json);
  if (!lu.ok) return lu;
  const name = b.name.trim();

  const wabaId = await deps.repo.getTenantWabaId(tenant);
  if (!wabaId) return refus(400, SANS_WABA);

  const meta = await deps.meta.flowClientForTenant(tenant);
  try {
    return await enregistrerBrouillonJson(deps, meta, wabaId, tenant, name, lu.valeur.texte, lu.valeur.objet);
  } catch (err) {
    if (err instanceof FlowJsonInvalidError) return refusDuJson(err);
    throw err;
  }
}

/** Remplace le Flow JSON d'un brouillon sans structure en base (écrit en JSON, ou créé dans le Business Manager). */
export async function modifierFormulaireEnJson(
  deps: Pick<FlowRouteDeps, 'meta'> & { flows: Pick<FlowsDep, 'getById'> }, tenant: string, flowId: string, saisie: unknown,
): Promise<Issue<FormulaireEcrit>> {
  const b = (saisie ?? {}) as { flow_json?: unknown; screens?: unknown; elements?: unknown };
  if (b.screens !== undefined || b.elements !== undefined) return refus(400, 'flow_json OU screens, pas les deux');
  const lu = lireFlowJsonSaisi(b.flow_json);
  if (!lu.ok) return lu;

  const existing = await deps.flows.getById(flowId, tenant);
  if (!existing) return refus(404, FORMULAIRE_INCONNU);
  if (existing.status === 'PUBLISHED') return refus(409, 'flow publié : immuable. Utilisez « Dupliquer pour modifier ».');
  if (existing.ref !== null) {
    return refus(409, 'formulaire du constructeur : il se modifie dans le constructeur. Pour le reprendre en JSON, créez-en une copie en JSON.');
  }

  try {
    await (await deps.meta.flowClientForTenant(tenant)).updateDraftRaw(flowId, lu.valeur.texte);
  } catch (err) {
    if (err instanceof FlowJsonInvalidError) return refusDuJson(err, '. Le brouillon chez Meta peut garder cette version : corrigez puis enregistrez de nouveau.');
    throw err;
  }
  return { ok: true, valeur: { id: flowId, status: 'DRAFT', name: existing.name, fields: [], outputs: sortiesDuFlowJson(lu.valeur.objet) } };
}

/**
 * Le Flow JSON d'un formulaire, tel que Meta le garde, mis en forme : l'éditeur JSON de la console et `get_whatsapp_form`.
 * `modifiable` : un brouillon sans structure en base, le seul qu'on remplace en JSON. Lecture refusée : 422 (voir
 * `lireSortiesDuFormulaire`).
 */
export async function lireJsonDuFormulaire(
  deps: Pick<FlowRouteDeps, 'meta'> & { flows: Pick<FlowsDep, 'getById'> }, tenant: string, flowId: string,
): Promise<Issue<{ id: string; name: string; status: FlowRow['status']; flow_json: string; modifiable: boolean }>> {
  const flow = await deps.flows.getById(flowId, tenant);
  if (!flow) return refus(404, FORMULAIRE_INCONNU);
  const chezMeta = idChezMeta(flow);
  if (chezMeta === null) return refus(409, 'Ce formulaire n’est que sur votre site : son JSON se lit une fois ajouté à WhatsApp.');
  let json: unknown;
  try {
    json = await (await deps.meta.flowClientForTenant(tenant)).flowJson(chezMeta);
  } catch (err) {
    journaliser('warn', 'formulaire_json_illisible', { tenantId: tenant, flowId, err });
    return refus(422, 'Impossible de lire ce formulaire chez Meta. Réessayez dans un instant.');
  }
  return {
    ok: true,
    valeur: {
      id: flow.id, name: flow.name, status: flow.status,
      // Sans `_ref` : le JSON d'un formulaire du constructeur ne sert ici qu'à en créer un autre (`porteUnRefInterne`).
      flow_json: JSON.stringify(sansRefInterne(json), null, 2),
      modifiable: flow.status === 'DRAFT' && flow.ref === null,
    },
  };
}

/**
 * « Rafraîchir » : réconcilie la liste locale (servie par notre base, Meta ne rendant pas la structure d'un
 * flow) avec les formulaires du compte WhatsApp Manager.
 *  - importe les flows connus de Meta et absents en local (structure inconnue : leurs réponses n'alimentent pas
 *    les fiches) ; aligne nom et passage à PUBLISHED des flows connus ;
 *  - `ignores` : statuts hors de notre modèle (DEPRECATED, BLOCKED, THROTTLED) et id déjà pris par un autre espace ;
 *  - `absents` : compte les flows que Meta ne liste plus, sans rien supprimer (on perdrait le mapping d'un retour
 *    de formulaire encore en vol) : la suppression reste le bouton « Supprimer ».
 */
export async function rafraichirFormulaires(
  deps: Pick<FlowRouteDeps, 'meta' | 'repo' | 'insertExternalFlow'> & { flows: Pick<FlowsDep, 'list' | 'alignFromMeta'> }, tenant: string,
): Promise<Issue<{ importes: number; majs: number; ignores: number; absents: number }>> {
  const wabaId = await deps.repo.getTenantWabaId(tenant);
  if (!wabaId) return refus(400, SANS_WABA);

  const distants = await (await deps.meta.flowClientForTenant(tenant)).list(wabaId);
  // Par leur identifiant chez Meta : un formulaire né sans WhatsApp et jamais ajouté n'a rien à faire dans cette comparaison.
  const locaux = new Map((await deps.flows.list(tenant)).flatMap((f) => { const la = idChezMeta(f); return la === null ? [] : [[la, f.id] as const]; }));
  const vus = new Set<string>();
  let importes = 0;
  let majs = 0;
  let ignores = 0;

  for (const d of distants) {
    if (!d.id) continue; // ligne Meta inexploitable : rien à rattacher
    vus.add(d.id);
    const statut = d.status === 'DRAFT' || d.status === 'PUBLISHED' ? d.status : null;
    if (statut === null) {
      ignores += 1;
      continue;
    }
    const nom = d.name.trim() || d.id; // un nom vide rendrait la carte inidentifiable
    const ici = locaux.get(d.id);
    if (ici !== undefined) {
      if (await deps.flows.alignFromMeta(ici, tenant, { name: nom, status: statut })) majs += 1;
    } else if (await deps.insertExternalFlow(tenant, { id: d.id, name: nom, status: statut })) {
      importes += 1;
    } else {
      ignores += 1; // id déjà pris par un autre tenant (WABA partagé) : surtout ne pas le lui prendre
    }
  }

  const absents = [...locaux.keys()].filter((id) => !vus.has(id)).length;
  return { ok: true, valeur: { importes, majs, ignores, absents } };
}

/**
 * Les éléments qu'un formulaire renvoie et le champ où chacun s'enregistre : le panneau du bloc Formulaire d'un
 * scénario (Julien, 2026-11-10), où le rangement se change pour ce scénario (`web/lib/partage/rangement-formulaire.ts`).
 *  - formulaire construit dans Messaging Me : sa structure et son rangement sont en base, aucun appel à Meta ;
 *  - formulaire créé dans le Business Manager (aucun `ref`) : ses éléments se lisent dans son flow_json chez Meta, et
 *    son champ est vide, puisque rien ne le range.
 * Lecture refusée par Meta : 422 et pas 5xx (Cloudflare remplace le corps d'un 5xx, et la raison serait perdue).
 */
export async function lireSortiesDuFormulaire(
  deps: Pick<FlowRouteDeps, 'meta'> & { flows: Pick<FlowsDep, 'getById'> }, tenant: string, flowId: string,
): Promise<Issue<SortiesLues>> {
  const flow = await deps.flows.getById(flowId, tenant);
  if (!flow) return refus(404, FORMULAIRE_INCONNU);
  if (flow.ref !== null && Array.isArray(flow.fields) && (flow.fields.length > 0 || neSansMeta(flow.id))) {
    const mapping = flow.mapping ?? {};
    return {
      ok: true,
      valeur: { source: 'messagingme', sorties: flow.fields.map((f) => ({ cle: f.key, libelle: f.label, cible: mapping[f.key] ?? '' })) },
    };
  }
  try {
    const sorties = await (await deps.meta.flowClientForTenant(tenant)).sortiesDuFormulaire(flowId);
    return { ok: true, valeur: { source: 'meta', sorties: sorties.map((s) => ({ ...s, cible: '' })) } };
  } catch (err) {
    journaliser('warn', 'formulaire_sorties_illisibles', { tenantId: tenant, flowId, err });
    return refus(422, 'Impossible de lire ce formulaire chez Meta. Réessayez dans un instant.');
  }
}

/** Publie un formulaire chez Meta (irréversible : un formulaire publié ne se modifie plus), puis le marque publié. Né sans WhatsApp : ici seulement. */
export async function publierFormulaire(
  deps: Pick<FlowRouteDeps, 'meta'> & { flows: Pick<FlowsDep, 'belongsTo' | 'markPublished'> }, tenant: string, flowId: string,
): Promise<Issue<{ id: string; status: 'PUBLISHED' }>> {
  if (!(await deps.flows.belongsTo(flowId, tenant))) return refus(404, FORMULAIRE_INCONNU);
  if (!neSansMeta(flowId)) await (await deps.meta.flowClientForTenant(tenant)).publish(flowId);
  await deps.flows.markPublished(flowId, tenant);
  return { ok: true, valeur: { id: flowId, status: 'PUBLISHED' } };
}

/**
 * « Ajouter à WhatsApp » : un formulaire publié né sans WhatsApp est créé et publié chez Meta sous le MÊME `ref`, donc ses réponses se rangent
 * au même endroit (`porterFormulaire`). Déjà là-bas : rien à refaire, son identifiant est rendu. Un refus de Meta lève, avec sa raison.
 * Un nom déjà pris là-bas, qui le veut unique par compte, y prend le suivant, « X (2) » : publié, ce formulaire ne se renomme plus ici.
 */
export async function porterChezMeta(
  deps: Pick<FlowRouteDeps, 'meta' | 'repo'> & { flows: Pick<FlowsDep, 'getById' | 'list' | 'poserMetaId'> }, tenant: string, flowId: string,
): Promise<Issue<{ id: string; metaId: string }>> {
  const flow = await deps.flows.getById(flowId, tenant);
  if (!flow) return refus(404, FORMULAIRE_INCONNU);
  const deja = idChezMeta(flow);
  if (deja !== null) return { ok: true, valeur: { id: flow.id, metaId: deja } };
  if (flow.status !== 'PUBLISHED' || !flow.screens || flow.ref === null) return refus(409, 'Publiez d’abord ce formulaire : un brouillon ne part pas sur WhatsApp.');
  const wabaId = await deps.repo.getTenantWabaId(tenant);
  if (!wabaId) return refus(400, SANS_WABA);
  const { id, ref, cta } = flow;
  const pris = new Set((await deps.flows.list(tenant)).filter((f) => idChezMeta(f) !== null).map((f) => f.name));
  let name = flow.name;
  for (let n = 2; pris.has(name); n += 1) name = `${flow.name} (${n})`;
  // Un écran sans titre prend le nom du formulaire : il garde celui que les visiteurs du site connaissent.
  const screens = flow.screens.map((e) => ({ ...e, title: titreDEcran(flow.name, e.title) }));
  const metaId = await porterFormulaire(
    await deps.meta.flowClientForTenant(tenant), wabaId, { name, screens, ref, ...(cta ? { cta } : {}) }, (la) => deps.flows.poserMetaId(id, tenant, la),
  );
  if (metaId !== null) return { ok: true, valeur: { id, metaId } };
  // Un autre clic l'a porté entre-temps, ou l'a supprimé.
  const apres = await deps.flows.getById(id, tenant);
  const la = apres && idChezMeta(apres);
  return la ? { ok: true, valeur: { id, metaId: la } } : refus(404, FORMULAIRE_INCONNU);
}

/**
 * Un brouillon se supprime, un formulaire publié se déprécie. Meta avant le store : si Meta refuse (flow rattaché à un
 * template approuvé), son message remonte et la base n'est pas touchée (pas d'orphelin vivant chez Meta). 🔴 `statutAttendu`
 * (l'outil de Claude, qui ne supprime directement qu'un brouillon) : le statut sur lequel il a jugé ; changé depuis (un
 * brouillon publié entre-temps), rien n'est fait, sinon un retrait irréversible partirait sans le oui (relecture de la
 * livraison 7c). La console n'en passe pas, et le oui non plus : un formulaire publié ne redevient jamais brouillon.
 */
export async function supprimerFormulaire(
  deps: Pick<FlowRouteDeps, 'meta' | 'messagesInteractifsDuFormulaire'> & { flows: Pick<FlowsDep, 'getById' | 'remove'> }, tenant: string, flowId: string,
  statutAttendu?: FlowRow['status'],
): Promise<Issue<{ id: string; deleted: true }>> {
  const flow = await deps.flows.getById(flowId, tenant);
  if (!flow) return refus(404, FORMULAIRE_INCONNU);
  if (statutAttendu !== undefined && flow.status !== statutAttendu) {
    return refus(409, flow.status === 'PUBLISHED'
      ? 'ce formulaire vient d’être publié : son retrait passe par le oui d’un administrateur, rien n’a été supprimé'
      : 'ce formulaire n’est plus publié : rien n’a été retiré');
  }
  // 🔴 Un message interactif de l'agent de Meta qui ouvre ce formulaire l'enverrait encore après sa suppression : on
  // refuse en le nommant. Une panne de Meta refuse aussi, en 422 et pas en 503 : Cloudflare remplace le corps d'un 5xx
  // par sa propre page, et le message qui dit de réessayer serait perdu. Absent de Meta, son agent ne peut pas l'ouvrir.
  const chezMeta = idChezMeta(flow);
  let utilisateurs: string[] = [];
  try {
    if (chezMeta !== null) utilisateurs = await deps.messagesInteractifsDuFormulaire(tenant, chezMeta);
  } catch (err) {
    journaliser('warn', 'formulaire_suppression_verification_impossible', { tenantId: tenant, flowId, err });
    return refus(422, 'Impossible de vérifier si l’agent de Meta utilise ce formulaire. Réessayez dans un instant.');
  }
  if (utilisateurs.length > 0) {
    return refus(
      409,
      `Ce formulaire est utilisé par ${utilisateurs.length === 1 ? 'un message interactif' : `${utilisateurs.length} messages interactifs`} de l’agent de Meta (${utilisateurs.join(', ')}). Supprimez-les d’abord.`,
      { messages: utilisateurs },
    );
  }
  if (chezMeta !== null) {
    if (flow.status === 'PUBLISHED') await (await deps.meta.flowClientForTenant(tenant)).deprecate(chezMeta);
    else await (await deps.meta.flowClientForTenant(tenant)).delete(chezMeta);
  }
  await deps.flows.remove(flow.id, tenant);
  return { ok: true, valeur: { id: flowId, deleted: true } };
}

/**
 * Routes Flows (constructeur de formulaire), admin via `garde`, espace du JWT : chacune traduit le geste de son écran
 * (ci-dessus) en statut HTTP. Création : un brouillon chez Meta. Édition (DRAFT seulement) : réécrit le flow_json via
 * /assets et le store, même ref. Duplication : un nouveau DRAFT avec un ref frais.
 */
export function registerFlows(app: FastifyInstance, deps: FlowRouteDeps, garde: Guard): void {
  // bodyLimit relevé (défaut global = 1 Mo) : un flow riche peut embarquer plusieurs images base64
  // (~400 Ko chacune) dans le body. Aligné sur la route media. S'applique aussi à GET/publish (sans effet).
  const opts = { preHandler: garde, bodyLimit: 7 * 1024 * 1024 };
  const params = (req: { params: unknown }): string => (req.params as { flowId: string }).flowId;

  app.post('/tenants/:tenantId/flows', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const r = porteUnFlowJson(req.body) ? await creerFormulaireEnJson(deps, tenant, req.body) : await creerFormulaireDepuisSaisie(deps, tenant, req.body);
    return r.ok ? reply.code(201).send(r.valeur) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  // Édition d'un flow DRAFT : réécrit le flow_json (/assets multipart) + le store. PUBLISHED -> 409 (immuable).
  app.patch('/tenants/:tenantId/flows/:flowId', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const r = porteUnFlowJson(req.body)
      ? await modifierFormulaireEnJson(deps, tenant, params(req), req.body)
      : await modifierBrouillon(deps, tenant, params(req), req.body);
    return r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  // « Dupliquer pour modifier » : clone un flow en un nouveau DRAFT (ref frais). Meta avant le store.
  app.post('/tenants/:tenantId/flows/:flowId/duplicate', opts, async (req, reply) => {
    const r = await dupliquerFormulaire(deps, espaceVerifie(req), params(req));
    return r.ok ? reply.code(201).send(r.valeur) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  app.get('/tenants/:tenantId/flows', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    return reply.code(200).send({ flows: await deps.flows.list(tenant) });
  });

  app.post('/tenants/:tenantId/flows/refresh', opts, async (req, reply) => {
    const r = await rafraichirFormulaires(deps, espaceVerifie(req));
    return r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  app.get('/tenants/:tenantId/flows/:flowId/sorties', opts, async (req, reply) => {
    const r = await lireSortiesDuFormulaire(deps, espaceVerifie(req), params(req));
    return r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  // Le Flow JSON d'un formulaire, lu chez Meta : l'éditeur JSON (modifier un brouillon sans structure, ou partir d'un
  // formulaire existant pour en créer un autre).
  app.get('/tenants/:tenantId/flows/:flowId/json', opts, async (req, reply) => {
    const r = await lireJsonDuFormulaire(deps, espaceVerifie(req), params(req));
    return r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  app.post('/tenants/:tenantId/flows/:flowId/publish', opts, async (req, reply) => {
    const r = await publierFormulaire(deps, espaceVerifie(req), params(req));
    return r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  // Porter sur WhatsApp un formulaire né sans lui (un espace qui n'avait que le chat de son site).
  app.post('/tenants/:tenantId/flows/:flowId/whatsapp', opts, async (req, reply) => {
    const r = await porterChezMeta(deps, espaceVerifie(req), params(req));
    return r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  app.delete('/tenants/:tenantId/flows/:flowId', opts, async (req, reply) => {
    const r = await supprimerFormulaire(deps, espaceVerifie(req), params(req));
    return r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send(corpsDuRefus(r));
  });
}
