import type { CodeApi } from '../api/erreurs';
import { STATUT_PAR_CODE } from '../api/erreurs';
import { EN_VALIDATION_CHEZ_META, modeleLuDe, verdictModele } from '../api/modele-envoi';
import { parseParamHints } from '../crm/template';
import { champDEntete, enteteParDestinataire } from '../documents/entete';
import { genreParAdresse } from '../medias/fichier';
import type { IndiceDuTemplate } from '../crm/template-hints.pg';
import type { TemplateSummary } from '../meta/templates';
import type { Fonction } from '../offres/offres';
import { corpsRefusFonction, STATUT_REFUS_OFFRE } from '../offres/refus';
import { parseGraph, type WorkflowGraph } from './graph';
import { mintNodeCodes } from './node-codes';
import { RAISON_RIEN_NE_PART, ouvertureApi, type OuvertureApi } from './ouverture-api';
import { NOM_SCENARIO_MAX, empreinteRecette, lireRecette, referencesDe, type Etape, type Lu, type Recette } from './recette';
import { cleTemplateRecette, compilerRecette, decompilerGraphe, type ReferencesResolues, type TemplateResolu } from './recette-graphe';
import type { LigneApi } from './store.pg';
import { vueDuGraphe, type VueDuGraphe } from './vue-du-graphe';
import { entreeDuGraphe } from '../../web/lib/partage/ouverture-scenario';
import { SOCLE_FIELDS } from '../../web/lib/partage/champs';

/**
 * CRÉER, RELIRE, REMPLACER ET SUPPRIMER UN SCÉNARIO PAR L'API OU LE MCP (spec
 * `docs/superpowers/specs/2026-11-02-scenarios-api-design.md`). Le seul chemin : `POST|GET|PUT|DELETE /v1/scenarios`
 * et les outils `create_scenario`, `get_scenario`, `update_scenario`, `delete_scenario` appellent ces fonctions et n'ont
 * aucune logique à eux ; `rename_scenario` (Claude seul, lot « parité du lot 1 ») appelle `renommerScenario`. Une route et un outil qui jugeraient différemment la même recette seraient le défaut
 * corrigé par `ouvertureApi`. Deux écarts voulus de Claude (B10, livraison 7g-6) : `get_scenario` lit par
 * `lireScenarioEnLecture`, la même lecture qui rend en vue ce que la recette ne dit pas au lieu de le refuser (et
 * `update_scenario` en brouillon, que seul Claude demande, rend cette lecture après son écriture) ; et
 * `delete_scenario` supprime un scénario de la console au oui d'un admin, par la suppression de la console
 * (`supprimerScenarioDeLaConsole`), jamais par `supprimerScenario`, qui le refuse toujours.
 *
 * Sans option, TOUTE ÉCRITURE PUBLIE (décision de Julien pour l'API). Avec `brouillon` (lot 1 du CSM virtuel, B4), seule
 * la version de travail s'écrit, y compris sur un scénario de la console : rien ne la lance, et la mise en ligne
 * d'un admin la publie (`src/mise-en-ligne/`). Un template qui n'est pas approuvé fait refuser l'appel entier, rien
 * n'est enregistré ; sauf en brouillon, où un template encore en validation chez Meta s'écrit, et c'est sa mise en
 * ligne au oui qui attend l'approbation (décision de Julien du 2026-12-08, `templateResolu`).
 */

export type { LigneApi };

export interface MagasinScenariosApi {
  creerPublieParApi(tenantId: string, nom: string, graphe: WorkflowGraph): Promise<{ id: string; code: string } | { nomPris: string }>;
  lireParApi(tenantId: string, ref: string): Promise<LigneApi | null>;
  remplacerPublieParApi<R>(id: string, tenantId: string, nom: string, graphe: WorkflowGraph, controle: (l: LigneApi) => R | null):
    Promise<'ok' | 'inconnu' | { nomPris: string } | { refus: R }>;
  creerBrouillonParApi(tenantId: string, nom: string, graphe: WorkflowGraph): Promise<{ id: string; code: string } | { nomPris: string }>;
  remplacerBrouillonParApi<R>(id: string, tenantId: string, nom: string, graphe: WorkflowGraph, controle: (l: LigneApi) => R | null):
    Promise<'ok' | 'inconnu' | { nomPris: string } | { refus: R }>;
  supprimerParApi(id: string, tenantId: string): Promise<'ok' | 'inconnu' | 'console' | { utilise: string[] }>;
  /** Le nom seul, d'un scénario du Builder de toute origine (lot « parité du lot 1 », point 4). */
  renommerParApi(id: string, tenantId: string, nom: string): Promise<{ ancien: string } | 'inconnu' | { nomPris: string }>;
}

export interface DepsScenariosApi {
  scenarios: MagasinScenariosApi;
  offres: { offreDe(tenantId: string): Promise<{ droits: { fonctions: ReadonlySet<Fonction> } }> };
  /** Les templates du WABA, tels que Meta les rend (`[]` sans WABA). */
  templates(tenantId: string): Promise<readonly TemplateSummary[]>;
  /** Les associations « variable vers champ » posées dans la console. */
  indices: { listerParEspace(tenantId: string): Promise<readonly IndiceDuTemplate[]> };
  agents(tenantId: string): Promise<ReadonlyArray<{ id: string; label: string; actif: boolean; sorties: ReadonlyArray<{ code: string; label: string }> }>>;
  /**
   * Les champs de l'espace, leur clé et leur type : un « Extraire du JSON » lit un champ de type `json`, et un champ
   * rempli par la date ou une saisie n'en est jamais un (7g-7, les listes du panneau de la console).
   */
  champs(tenantId: string): Promise<ReadonlyArray<{ key: string; type: string }>>;
  /**
   * Les formulaires PUBLIÉS de l'espace, leur id et leur nom (`PgFlowStore.listPublies`, sans leur contenu) : un bloc
   * Formulaire n'envoie qu'un formulaire publié (7g-7).
   */
  formulaires(tenantId: string): Promise<ReadonlyArray<{ id: string; nom: string }>>;
  /** Le fuseau de l'espace : une Attente datée se juge contre lui (`compilerAttente`). */
  fuseau(tenantId: string): Promise<string>;
  /** Les boîtes d'envoi de l'espace (`PgEmailAccountStore.list`) : un bloc E-mail en désigne une (7g-8). */
  boitesEmail(tenantId: string): Promise<ReadonlyArray<{ id: string }>>;
  /** Les modèles d'e-mail de l'espace (`PgEmailTemplateStore.list`) : un bloc E-mail en désigne un (7g-8). */
  modelesEmail(tenantId: string): Promise<ReadonlyArray<{ id: string }>>;
  /** Les appels déclarés dans Connecteurs API, leur identifiant et leur libellé, que le bloc recopie (7g-8). */
  appels(tenantId: string): Promise<ReadonlyArray<{ id: string; label: string }>>;
  /** Les membres actifs de l'espace et ses groupes, cibles du bloc « Assigner » : les mêmes que son menu d'affectation. */
  membres(tenantId: string): Promise<ReadonlyArray<{ id: string; nom: string }>>;
  groupes(tenantId: string): Promise<ReadonlyArray<{ id: string; nom: string }>>;
  /** Les Sheets choisies dans l'espace (Tools > Intégrations > Google Sheets), où une Action peut écrire, et leur nom. */
  sheetsGoogle(tenantId: string): Promise<ReadonlyArray<{ spreadsheetId: string; nom: string }>>;
  /** Le type du fichier, ou la raison de son refus : `lireFichierDuBloc`, le chemin de l'envoi. */
  verifierFichier(tenantId: string, url: string): Promise<{ type: 'image' | 'video' | 'document' } | { refus: string }>;
  /**
   * Les places de téléchargement de la copie (`placesDeTelechargement`, les mêmes que la création d'un modèle) : chaque
   * fichier peut peser 16 Mo en mémoire. Absentes : aucune limite (tests).
   */
  places?: { prendre(): (() => void) | null };
  /** L'horloge du délai total de vérification ; absente : `Date.now`. */
  maintenant?: () => number;
  tenantCode(tenantId: string): Promise<string>;
  journal(tenantId: string, action: 'workflow.published' | 'workflow.deleted' | 'workflow.renomme', workflowId: string, details: Record<string, unknown>, auteur: Auteur): Promise<void>;
}

export type Origine = 'api' | 'mcp';
/**
 * Qui a écrit : la personne derrière un jeton OAuth (`userId`), et ce qui a ouvert l'appel (`cle:<id>` ou `oauth:<id>`,
 * jamais le secret). Une écriture qui publie un parcours envoyant de vrais messages se signe au journal.
 */
export interface Auteur { userId: string | null; acces: string | null }
const ANONYME: Auteur = { userId: null, acces: null };

/** `brouillon` : n'écrire que la version de travail (CSM, B4). Absent : l'écriture publie, comme avant. */
export interface OptionsEcriture { brouillon?: boolean }

const VIDE: WorkflowGraph = { nodes: [], edges: [] };
/** Deux noms de scénario désignent le même quand ils ne diffèrent que par la casse et les espaces aux bords (`nomPrisSousVerrou`). */
const memeNom = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();
/** Ce qu'un brouillon remplace : le brouillon en cours s'il y en a un, sinon la version publiée. */
const versionDeTravail = (l: Pick<LigneApi, 'graph' | 'draftGraph'>): WorkflowGraph =>
  (l.draftGraph && l.draftGraph.nodes.length > 0 ? l.draftGraph : l.graph);

/** Ce que rendent la création, la lecture et le remplacement. */
export interface VueScenario {
  id: string;
  code: string;
  nom: string;
  origine: 'console' | 'api';
  /** Il a une version publiée ; sinon il n'existe qu'en brouillon, et rien ne peut le lancer. */
  publie: boolean;
  /** Le code `nod_` du bloc d'entrée publié : `/v1/sends` le vise pour un scénario qui ouvre par un message. */
  entreeCode: string | null;
  /** La recette PUBLIÉE ; `null` pour un scénario qui n'existe qu'en brouillon. */
  recette: Recette | null;
  /** À renvoyer au remplacement (`If-Match`) : il est refusé si la recette a changé entre-temps. */
  empreinte: string | null;
  ouverture: OuvertureApi | null;
  /**
   * Le brouillon en attente de publication (CSM, B4) : sa recette et son empreinte, celle qu'un remplacement en brouillon
   * renvoie ; `null` sans brouillon. `brouillonNonDecrit` : un brouillon de la console que la recette ne sait pas dire.
   */
  brouillon: { recette: Recette; empreinte: string } | null;
  brouillonNonDecrit: boolean;
}

/**
 * CE QUE CLAUDE LIT D'UN SCÉNARIO (lot 1 du CSM virtuel, B10, livraison 7g-6) : la vue de l'API, plus, EN LECTURE
 * (`vueDuGraphe`), chaque version que la recette ne sait pas dire, au lieu du refus `scenario_not_describable` : `graph` la
 * version publiée, `draft_graph` le brouillon ; `null` quand la recette les dit, ou qu'ils n'existent pas. Une version
 * vue n'a ni recette ni empreinte : seule la console la réécrit. 🔴 `/v1/scenarios` ne passe pas par ici, son contrat ne
 * change pas (son GET refuse toujours un scénario que la recette ne dit pas).
 */
export interface LectureDuScenario extends VueScenario {
  graph: VueDuGraphe | null;
  draft_graph: VueDuGraphe | null;
}

export type ResultatScenario<T> =
  | { ok: true; valeur: T }
  | { ok: false; statut: number; code: CodeApi; message: string; details?: Record<string, unknown> };

const echec = (code: CodeApi, message: string, details?: Record<string, unknown>): ResultatScenario<never> =>
  ({ ok: false, statut: STATUT_PAR_CODE[code] ?? 400, code, message, ...(details ? { details } : {}) });

/**
 * Le délai total de la vérification des fichiers d'une recette : au-delà, l'appel est refusé au lieu de traîner jusqu'à
 * la coupure de Cloudflare (100 s), qui laisserait l'appelant sans réponse.
 */
export const DELAI_FICHIERS_MS = 60_000;

const introuvable = (): ResultatScenario<never> => echec('scenario_not_found', 'scénario introuvable dans cet espace');

async function horsOffre(deps: DepsScenariosApi, tenantId: string, fonction: Fonction = 'scenarios'): Promise<ResultatScenario<never> | null> {
  if ((await deps.offres.offreDe(tenantId)).droits.fonctions.has(fonction)) return null;
  const corps = corpsRefusFonction(fonction);
  return { ok: false, statut: STATUT_REFUS_OFFRE, code: corps.code, message: corps.error, details: { upgradeUrl: corps.upgradeUrl } };
}

/**
 * Pourquoi un template n'envoie pas le PDF choisi dans son bloc, ou `null` : l'ordre de l'envoi (`visuelsPourEnvoi`,
 * `src/workflow/envois-bloc.ts`), où le document propre à chaque contact passe devant, et où un autre en-tête l'ignore.
 */
function refusDuDocument(enTete: string | null, indices: readonly IndiceDuTemplate[]): string | null {
  if (enTete !== 'DOCUMENT') return 'son en-tête n’est pas un document (create_template en fait un avec un en-tête document)';
  if (!enteteParDestinataire(indices)) return null;
  const champ = champDEntete(indices);
  return champ !== null ? `il envoie déjà à chaque contact le document de sa fiche (champ « ${champ} »)`
    : 'il attend le document de chaque destinataire, donné à l’envoi : un scénario n’en a pas à lui donner';
}

/**
 * Le template tel que la recette le juge : la lecture partagée de `/v1/sends` (`verdictModele`), jamais une règle voisine.
 * 🔴 EN BROUILLON, UN TEMPLATE EN VALIDATION CHEZ META S'ÉCRIT (décision de Julien du 2026-12-08) : sa forme se juge comme
 * s'il était approuvé, et la mise en ligne au oui attend son approbation (`relever`, `src/mise-en-ligne/mise-en-ligne.ts`).
 * Une écriture qui publie le refuse toujours : rien ne la garderait ensuite.
 */
function templateResolu(t: TemplateSummary | undefined, indices: readonly IndiceDuTemplate[], brouillon: boolean): TemplateResolu {
  if (!t) return { etat: 'absent' };
  const enValidation = brouillon && EN_VALIDATION_CHEZ_META.has(t.status.trim().toUpperCase());
  if (t.status !== 'APPROVED' && !enValidation) return { etat: 'non_approuve', statut: t.status };
  // Les réponses rapides d'un carrousel vivent dans ses cartes (`card:<i>:btn:<j>`), qu'une recette ne relie pas : un
  // clic n'aurait aucune suite et la conversation partirait à l'équipe sans rien recevoir.
  if (t.isCarousel) return { etat: 'non_envoyable', raison: 'c’est un carrousel, que les scénarios de l’API ne savent pas encore relier' };
  const v = verdictModele(modeleLuDe(enValidation ? { ...t, status: 'APPROVED' } : t), t.language);
  if (v.statut === 'approuve') {
    const siens = indices.filter((i) => i.name === t.name && i.language === t.language);
    const lus = siens.flatMap((i) => parseParamHints([{ position: i.position, source: i.source }]) ?? []);
    return {
      etat: 'approuve', boutons: (t.buttons ?? []).map((b) => ({ ...b })), variables: v.variables, indices: lus,
      refusDocument: refusDuDocument(t.headerFormat, siens),
    };
  }
  if (v.statut === 'non_envoyable') return { etat: 'non_envoyable', raison: v.raison };
  if (v.statut === 'categorie_non_admise') return { etat: 'non_envoyable', raison: `sa catégorie (${v.categorie}) ne part pas d’un scénario` };
  return { etat: 'non_envoyable', raison: 'sa catégorie est illisible chez Meta' };
}

/**
 * Lit la recette, va chercher ce qu'elle nomme, vérifie ses fichiers et la compile. Rien n'est écrit. `publieSansClic` :
 * l'écriture est de Claude et publie aussitôt, sans le clic d'un admin. `brouillon` : seule la version de travail
 * s'écrira, et sa mise en ligne passera par le oui (un template en validation chez Meta y est accepté).
 */
async function preparer(
  deps: DepsScenariosApi, tenantId: string, corps: unknown, precedent: WorkflowGraph | null,
  ecriture: { publieSansClic: boolean; brouillon: boolean },
): Promise<ResultatScenario<{ recette: Recette; graphe: WorkflowGraph }>> {
  const { publieSansClic } = ecriture;
  const lu = lireRecette(corps);
  if (!lu.ok) return echec(lu.code, lu.message, { chemin: lu.chemin });
  const recette = lu.valeur;
  const noms = referencesDe(recette.entree);
  /**
   * 🔴 CE QUI PART VERS UN TIERS SE DIT AVANT LE CLIC (7g-8). Écrite par Claude, une recette qui envoie un e-mail ou joue
   * un appel API ne se publie qu'au clic d'un admin, sur la page de mise en ligne qui les nomme (`propose_go_live`) : sans
   * brouillon, elle partirait sans que personne les ait vus. Une clé d'API (l'application de l'intégrateur) publie comme avant.
   */
  if (publieSansClic && (noms.boites.length > 0 || noms.appels.length > 0)) {
    return echec('invalid_body', 'ce scénario fait partir un e-mail ou un appel API vers un tiers : écrivez-le en brouillon (brouillon: true), sa mise en ligne (propose_go_live) les montre avant le clic d’un admin', { chemin: 'brouillon' });
  }
  // Chaque bloc a la fonction de ce qu'il désigne : les boîtes et les modèles vivent sous `email`, la bibliothèque des appels
  // sous `console` (`list_connector_calls`, relecture de la 7g-8).
  if (noms.boites.length > 0) {
    const offre = await horsOffre(deps, tenantId, 'email');
    if (offre) return offre;
  }
  if (noms.appels.length > 0) {
    const offre = await horsOffre(deps, tenantId, 'console');
    if (offre) return offre;
  }
  // Une écriture dans Google Sheets, comme son action dans la console et ses routes : Pro et au-delà. Elle publie sans le
  // clic d'un admin, à la différence d'un e-mail ou d'un appel API : elle ne vise qu'une Sheet qu'un admin a choisie
  // lui-même dans la console pour cet usage (`refs.sheets`), jamais une adresse que la recette apporterait.
  if (noms.sheets.length > 0) {
    const offre = await horsOffre(deps, tenantId, 'console');
    if (offre) return offre;
  }
  // Un groupe se vise en Business et Entreprise, comme dans le panneau du bloc et `assign_conversation`.
  if (noms.groupes.length > 0) {
    const offre = await horsOffre(deps, tenantId, 'groupes');
    if (offre) return offre;
  }
  // Un bloc « Message RCS » : la fonction `rcs` (Entreprise), comme le canal, la bibliothèque et leurs outils (7.6).
  if (noms.rcs) {
    const offre = await horsOffre(deps, tenantId, 'rcs');
    if (offre) return offre;
  }
  const maintenant = deps.maintenant ?? Date.now;
  const [templates, indices, agents, champs, formulaires, fuseau, boites, modelesEmail, appels, membres, groupes, sheets] = await Promise.all([
    noms.templates.length > 0 ? deps.templates(tenantId) : Promise.resolve([]),
    noms.templates.length > 0 ? deps.indices.listerParEspace(tenantId) : Promise.resolve([]),
    noms.agents.length > 0 ? deps.agents(tenantId) : Promise.resolve([]),
    noms.champs.length > 0 ? deps.champs(tenantId) : Promise.resolve([]),
    noms.formulaires.length > 0 ? deps.formulaires(tenantId) : Promise.resolve([]),
    noms.attenteDatee ? deps.fuseau(tenantId) : Promise.resolve(null),
    noms.boites.length > 0 ? deps.boitesEmail(tenantId) : Promise.resolve([]),
    noms.modelesEmail.length > 0 ? deps.modelesEmail(tenantId) : Promise.resolve([]),
    noms.appels.length > 0 ? deps.appels(tenantId) : Promise.resolve([]),
    noms.membres.length > 0 ? deps.membres(tenantId) : Promise.resolve([]),
    noms.groupes.length > 0 ? deps.groupes(tenantId) : Promise.resolve([]),
    noms.sheets.length > 0 ? deps.sheetsGoogle(tenantId) : Promise.resolve([]),
  ]);
  const refs: ReferencesResolues = {
    templates: new Map(noms.templates.map(({ nom, langue }) => [
      cleTemplateRecette(nom, langue),
      templateResolu(templates.find((t) => t.name === nom && t.language === langue), indices, ecriture.brouillon),
    ])),
    agents: new Map(agents.map((a) => [a.id, { actif: a.actif, label: a.label, sorties: a.sorties }])),
    // Les champs de base en plus de ceux de l'espace : ils n'entrent dans `user_fields` qu'à leur première écriture.
    champs: new Set([...champs.map((c) => c.key), ...SOCLE_FIELDS.map((s) => s.key)]),
    champsJson: new Set(champs.filter((c) => c.type === 'json').map((c) => c.key)),
    // Le type de chaque champ (7g-9) : les opérateurs d'une Condition en dépendent, comme dans son panneau ; un champ du
    // socle pas encore écrit est un texte (`clauseDuMoteur`).
    typesChamps: new Map(champs.map((c) => [c.key, c.type])),
    formulaires: new Map(formulaires.map((f) => [f.id, { nom: f.nom }])),
    ...(fuseau !== null ? { horloge: { maintenant: maintenant(), fuseau } } : {}),
    boitesEmail: new Set(boites.map((b) => b.id)),
    modelesEmail: new Set(modelesEmail.map((m) => m.id)),
    appels: new Map(appels.map((a) => [a.id, { label: a.label }])),
    membres: new Map(membres.map((m) => [m.id, m.nom])),
    groupes: new Map(groupes.map((g) => [g.id, g.nom])),
    ...(noms.sheets.length > 0 ? { sheets: new Map(sheets.map((s) => [s.spreadsheetId, s.nom])) } : {}),
  };
  const compile = compilerRecette(recette.entree, refs, precedent);
  if (!compile.ok) return echec(compile.code, compile.message, { chemin: compile.chemin });
  // Les fichiers en dernier : un téléchargement par adresse, seulement pour une recette qui tient debout.
  const debut = maintenant();
  for (const url of noms.fichiers) {
    if (noms.documents.includes(url) && genreParAdresse(url) !== 'document') {
      // L'envoi juge le format attendu sur l'adresse : sans `.pdf`, il lirait une image, et le PDF ne partirait jamais.
      return echec('file_refused', `le fichier ${url} est refusé : l’en-tête d’un template attend un PDF, dont l’adresse finit par .pdf (la médiathèque en donne une)`, { url });
    }
    if (maintenant() - debut > DELAI_FICHIERS_MS) {
      return echec('file_refused', `la vérification des fichiers est trop longue : le fichier ${url} n’a pas été lu. Donnez des adresses qui répondent vite`, { url });
    }
    const rendre = deps.places ? deps.places.prendre() : () => {};
    if (rendre === null) {
      return echec('file_refused', 'toutes les places de téléchargement sont prises : réessayez dans un instant', { url });
    }
    let lu: Awaited<ReturnType<DepsScenariosApi['verifierFichier']>>;
    try {
      lu = await deps.verifierFichier(tenantId, url);
    } finally {
      rendre();
    }
    if ('refus' in lu) return echec('file_refused', `le fichier ${url} est refusé : ${lu.refus}`, { url });
    if (lu.type !== 'document' && noms.documents.includes(url)) {
      return echec('file_refused', `le fichier ${url} est refusé : l’en-tête d’un template attend un PDF`, { url });
    }
  }
  const graphe = parseGraph(mintNodeCodes(compile.valeur, await deps.tenantCode(tenantId)));
  if (graphe === null) return echec('invalid_body', 'le scénario compilé est invalide');
  // Ce que l'envoi refuserait est refusé à l'écriture : la même règle que `/v1/sends` et la console. Sauf un scénario de
  // PASSAGE DE MAIN (lot « parité du lot 1 », point 7) : rien n'en part au lancement, mais il confie le fil à l'agent de Meta
  // ou à l'équipe, et la console le publie pour une automation à mot-clé ou le répondeur de l'espace. Il s'écrit, son
  // ouverture nulle ; un envoi le refuse toujours (`/v1/sends`, `send_scenario_to_contact`, une campagne), par `ouvertureApi`.
  // 🔴 Le parcours partagé de l'ouverture ne change PAS : il reclasserait des scénarios déjà figés dans des campagnes en
  // cours (`ouverture_figee`, migration 0339), dont chaque contact suivant serait refusé.
  const ouverture = ouvertureApi(graphe);
  if (ouverture.ouverture === null && !passeLaMain(graphe, ouverture.raison)) {
    return echec('unsendable_target', `ce scénario ne pourrait pas partir : ${ouverture.raison}`);
  }
  return { ok: true, valeur: { recette, graphe } };
}

/** Un scénario dont rien ne part, mais qui passe la main : « Envoyer au MBA » (`vers_mba`) ou l'équipe (`inbox`). */
function passeLaMain(g: WorkflowGraph, raison: string): boolean {
  return raison === RAISON_RIEN_NE_PART && g.nodes.some((n) => n.type === 'vers_mba' || n.type === 'inbox');
}

type LigneLue = Pick<LigneApi, 'id' | 'code' | 'name' | 'origine' | 'graph' | 'draftGraph'>;

/**
 * La lecture d'une ligne : la vue de l'API, et ce que la recette relit de la version publiée (`enLigne`, `null` sans
 * version publiée) et du brouillon (`travail`, `null` sans brouillon). Une seule lecture pour `vueDe` (l'API, qui refuse
 * une version publiée que la recette ne dit pas) et `lireScenarioEnLecture` (Claude, qui la lit en vue, 7g-6).
 */
function lectureDe(l: LigneLue): { vue: VueScenario; enLigne: Lu<Etape> | null; travail: Lu<Etape> | null } {
  const publie = l.graph.nodes.length > 0;
  const enLigne = publie ? decompilerGraphe(l.graph) : null;
  const travail = l.draftGraph && l.draftGraph.nodes.length > 0 ? decompilerGraphe(l.draftGraph) : null;
  return {
    vue: {
      id: l.id, code: l.code ?? '', nom: l.name, origine: l.origine, publie,
      entreeCode: publie ? ((entreeDuGraphe(l.graph)?.data.code as string | undefined) ?? null) : null,
      recette: enLigne?.ok ? { nom: l.name, entree: enLigne.valeur } : null,
      empreinte: enLigne?.ok ? empreinteRecette(enLigne.valeur) : null,
      ouverture: publie ? ouvertureApi(l.graph).ouverture : null,
      brouillon: travail?.ok ? { recette: { nom: l.name, entree: travail.valeur }, empreinte: empreinteRecette(travail.valeur) } : null,
      brouillonNonDecrit: travail !== null && !travail.ok,
    },
    enLigne,
    travail,
  };
}

/** La vue rendue à l'appelant, relue depuis les graphes enregistrés : ce qu'il lit est ce qui tourne, et ce qui attend. */
function vueDe(l: LigneLue): ResultatScenario<VueScenario> {
  const { vue, enLigne } = lectureDe(l);
  if (enLigne !== null && !enLigne.ok) return echec(enLigne.code, enLigne.message);
  return { ok: true, valeur: vue };
}

export async function creerScenario(
  deps: DepsScenariosApi, tenantId: string, corps: unknown, origine: Origine, auteur: Auteur = ANONYME, options: OptionsEcriture = {},
): Promise<ResultatScenario<VueScenario>> {
  const offre = await horsOffre(deps, tenantId);
  if (offre) return offre;
  const enBrouillon = options.brouillon === true;
  const p = await preparer(deps, tenantId, corps, null, { publieSansClic: origine === 'mcp' && !enBrouillon, brouillon: enBrouillon });
  if (!p.ok) return p;
  if (enBrouillon) {
    const brouillon = await deps.scenarios.creerBrouillonParApi(tenantId, p.valeur.recette.nom, p.valeur.graphe);
    if ('nomPris' in brouillon) return echec('scenario_name_taken', `un scénario de l’espace s’appelle déjà « ${p.valeur.recette.nom} »`, { id: brouillon.nomPris });
    // Rien n'est publié : aucune ligne au journal (l'enregistrement d'un brouillon de la console n'en écrit pas non plus).
    return vueDe({ id: brouillon.id, code: brouillon.code, name: p.valeur.recette.nom, origine: 'api', graph: VIDE, draftGraph: p.valeur.graphe });
  }
  const cree = await deps.scenarios.creerPublieParApi(tenantId, p.valeur.recette.nom, p.valeur.graphe);
  if ('nomPris' in cree) return echec('scenario_name_taken', `un scénario de l’espace s’appelle déjà « ${p.valeur.recette.nom} »`, { id: cree.nomPris });
  await deps.journal(tenantId, 'workflow.published', cree.id, { origine, blocs: p.valeur.graphe.nodes.length }, auteur);
  return vueDe({ id: cree.id, code: cree.code, name: p.valeur.recette.nom, origine: 'api', graph: p.valeur.graphe, draftGraph: null });
}

export async function lireScenario(deps: DepsScenariosApi, tenantId: string, ref: string): Promise<ResultatScenario<VueScenario>> {
  const offre = await horsOffre(deps, tenantId);
  if (offre) return offre;
  const l = await deps.scenarios.lireParApi(tenantId, ref);
  return l ? vueDe(l) : introuvable();
}

/**
 * La lecture de Claude d'une ligne (7g-6) : la vue de l'API, plus ce que la recette ne dit pas, en vue. `get_scenario` la
 * rend, et le remplacement d'un brouillon aussi, après son écriture (relecture de la 7g-6 : une version publiée que la
 * recette ne dit pas faisait refuser la réponse d'une écriture faite).
 */
function enLecture(l: LigneApi): LectureDuScenario {
  const { vue, enLigne, travail } = lectureDe(l);
  return {
    ...vue,
    graph: enLigne !== null && !enLigne.ok ? vueDuGraphe(l.graph, enLigne.message) : null,
    draft_graph: travail !== null && !travail.ok && l.draftGraph ? vueDuGraphe(l.draftGraph, travail.message) : null,
  };
}

/**
 * Lire TOUT scénario du Builder (B10, livraison 7g-6, `get_scenario`) : par la même lecture que `lireScenario` (l'offre,
 * la ligne, la recette), sans refuser ce que la recette ne dit pas, qui se rend en vue (`LectureDuScenario`).
 */
export async function lireScenarioEnLecture(deps: DepsScenariosApi, tenantId: string, ref: string): Promise<ResultatScenario<LectureDuScenario>> {
  const offre = await horsOffre(deps, tenantId);
  if (offre) return offre;
  const l = await deps.scenarios.lireParApi(tenantId, ref);
  return l ? { ok: true, valeur: enLecture(l) } : introuvable();
}

/** L'empreinte de ce qu'une ligne décrit ; `null` si elle ne se décrit plus. */
const empreinteDe = (g: WorkflowGraph): string | null => {
  const d = decompilerGraphe(g);
  return d.ok ? empreinteRecette(d.valeur) : null;
};

export async function remplacerScenario(
  deps: DepsScenariosApi, tenantId: string, ref: string, corps: unknown, empreinte: string | undefined, origine: Origine,
  auteur: Auteur = ANONYME, options: OptionsEcriture = {},
): Promise<ResultatScenario<VueScenario>> {
  const offre = await horsOffre(deps, tenantId);
  if (offre) return offre;
  if (empreinte === undefined || empreinte.trim() === '') {
    return echec('precondition_required', 'l’empreinte lue manque : passez celle de GET /v1/scenarios/{id} dans If-Match ou dans « empreinte »');
  }
  if (options.brouillon === true) return remplacerLeBrouillon(deps, tenantId, ref, corps, empreinte.trim());
  const avant = await deps.scenarios.lireParApi(tenantId, ref);
  if (!avant) return introuvable();
  if (avant.origine !== 'api') return echec('scenario_managed_in_console', 'ce scénario a été créé dans la console : seule la console le publie (une IA connectée peut en écrire le brouillon)');
  const p = await preparer(deps, tenantId, corps, avant.graph, { publieSansClic: origine === 'mcp', brouillon: false });
  if (!p.ok) return p;

  // Le contrôle tourne SOUS LE VERROU de la ligne (`remplacerPublieParApi`) : entre la lecture d'avant et l'écriture, la
  // console a pu publier ou enregistrer un brouillon.
  type Refus = ResultatScenario<never>;
  const controle = (l: LigneApi): Refus | null => {
    if (l.origine !== 'api') return echec('scenario_managed_in_console', 'ce scénario a été créé dans la console : seule la console le publie (une IA connectée peut en écrire le brouillon)');
    const publie = empreinteDe(l.graph);
    if (publie === null) {
      // Un scénario écrit en brouillon par Claude (CSM, B4) n'a pas encore de version publiée : il ne se remplace qu'en
      // brouillon, puis se publie par une mise en ligne.
      return echec('scenario_not_describable', l.graph.nodes.length === 0
        ? 'ce scénario n’existe qu’en brouillon : il se modifie en brouillon et se publie par une mise en ligne, jamais par un remplacement direct'
        : 'modifié dans la console, ce scénario ne se décrit plus par une recette : seule la console le modifie');
    }
    if (publie !== empreinte.trim()) return echec('scenario_changed', 'le scénario a changé depuis votre lecture : relisez-le et renvoyez sa nouvelle empreinte');
    // Un brouillon de la console qui décrit autre chose serait effacé par la publication : refusé. Un brouillon qui
    // n'a bougé que des blocs (l'éditeur réenregistre à l'ouverture) ne bloque rien.
    if (l.draftGraph && l.draftGraph.nodes.length > 0 && empreinteDe(l.draftGraph) !== publie) {
      return echec('scenario_changed', 'un brouillon attend d’être publié sur ce scénario (fait dans la console, ou par une IA connectée) : publiez-le ou abandonnez-le dans la console, puis relisez-le');
    }
    return null;
  };
  const r = await deps.scenarios.remplacerPublieParApi(avant.id, tenantId, p.valeur.recette.nom, p.valeur.graphe, controle);
  if (r === 'inconnu') return introuvable();
  if (r !== 'ok' && 'nomPris' in r) return echec('scenario_name_taken', `un autre scénario de l’espace s’appelle déjà « ${p.valeur.recette.nom} »`, { id: r.nomPris });
  if (r !== 'ok') return r.refus;
  await deps.journal(tenantId, 'workflow.published', avant.id, { origine, blocs: p.valeur.graphe.nodes.length }, auteur);
  return vueDe({ id: avant.id, code: avant.code ?? '', name: p.valeur.recette.nom, origine: 'api', graph: p.valeur.graphe, draftGraph: null });
}

/**
 * Remplace le BROUILLON seul (CSM, B4), sur un scénario de l'API ou de la console : la version publiée ne bouge pas. Le
 * contrôle tourne sous le verrou de la ligne : l'empreinte est celle du brouillon en cours, ou de la version publiée
 * sans brouillon, et un état que la recette ne décrit pas (vide, ou retouché dans la console au-delà) est refusé.
 */
async function remplacerLeBrouillon(
  deps: DepsScenariosApi, tenantId: string, ref: string, corps: unknown, empreinte: string,
): Promise<ResultatScenario<VueScenario>> {
  const avant = await deps.scenarios.lireParApi(tenantId, ref);
  if (!avant) return introuvable();
  const p = await preparer(deps, tenantId, corps, versionDeTravail(avant), { publieSansClic: false, brouillon: true });
  if (!p.ok) return p;
  const controle = (l: LigneApi): ResultatScenario<never> | null => {
    const travail = versionDeTravail(l);
    const actuelle = travail.nodes.length > 0 ? empreinteDe(travail) : null;
    if (actuelle === null) {
      return echec('scenario_not_describable', 'ce scénario ne se décrit pas par une recette (vide, ou retouché dans la console au-delà de ce qu’une recette dit) : seule la console le modifie');
    }
    if (actuelle !== empreinte) {
      return echec('scenario_changed', 'le scénario a changé depuis votre lecture : relisez-le et renvoyez l’empreinte de son brouillon, ou de sa version publiée s’il n’en a pas');
    }
    // 🔴 Le nom n'a pas de brouillon : l'écrire renommerait le scénario EN LIGNE, sans clic, et un envoi qui le vise par son
    // nom (`/v1/sends`, Make, Zapier) tomberait en 404 (relecture du lot D). Libre tant que rien n'est publié.
    if (l.graph.nodes.length > 0 && !memeNom(l.name, p.valeur.recette.nom)) {
      return echec('invalid_body', `en brouillon, le nom d’un scénario en ligne ne change pas : gardez « ${l.name} » (un nouveau nom se donne seul : rename_scenario depuis une IA connectée, ou la console)`, { chemin: 'nom' });
    }
    return null;
  };
  const r = await deps.scenarios.remplacerBrouillonParApi(avant.id, tenantId, p.valeur.recette.nom, p.valeur.graphe, controle);
  if (r === 'inconnu') return introuvable();
  if (r !== 'ok' && 'nomPris' in r) return echec('scenario_name_taken', `un autre scénario de l’espace s’appelle déjà « ${p.valeur.recette.nom} »`, { id: r.nomPris });
  if (r !== 'ok') return r.refus;
  const apres = await deps.scenarios.lireParApi(tenantId, avant.id);
  // 🔴 Le brouillon est ÉCRIT : la réponse le relit en lecture de Claude, jamais par `vueDe`, qui refuserait une version
  // publiée que la recette ne dit pas (relecture de la 7g-6 : Claude annonçait un échec, et un nouvel essai tombait en
  // `scenario_changed`). `/v1/scenarios` ne passe jamais `brouillon` : sa réponse ne change pas.
  return apres ? { ok: true, valeur: enLecture(apres) } : introuvable();
}

/**
 * RENOMMER UN SCÉNARIO (lot « parité du lot 1 », point 4) : la console renomme tout scénario d'un `PATCH`, et l'API le
 * refusait pour un scénario de la console (`scenario_managed_in_console`) ou en brouillon d'un scénario en ligne. Le nom
 * seul, tout de suite comme dans la console, sous la règle de la recette (rogné, non vide, `NOM_SCENARIO_MAX`) et l'unicité
 * des écritures de l'API. 🔴 Une application qui l'envoie par son NOM (`/v1/sends`, cible `scenario`) ne le trouve plus :
 * l'outil le dit, et le journal garde l'ancien nom.
 */
export async function renommerScenario(
  deps: DepsScenariosApi, tenantId: string, ref: string, nomBrut: unknown, origine: Origine, auteur: Auteur = ANONYME,
): Promise<ResultatScenario<{ id: string; code: string; nom: string; ancienNom: string }>> {
  const offre = await horsOffre(deps, tenantId);
  if (offre) return offre;
  const nom = typeof nomBrut === 'string' ? nomBrut.trim() : '';
  if (nom === '') return echec('invalid_body', 'nom : vide', { chemin: 'nom' });
  if (nom.length > NOM_SCENARIO_MAX) return echec('invalid_body', `nom : ${NOM_SCENARIO_MAX} caractères au plus`, { chemin: 'nom' });
  const l = await deps.scenarios.lireParApi(tenantId, ref);
  if (!l) return introuvable();
  const r = await deps.scenarios.renommerParApi(l.id, tenantId, nom);
  if (r === 'inconnu') return introuvable();
  if ('nomPris' in r) return echec('scenario_name_taken', `un autre scénario de l’espace s’appelle déjà « ${nom} »`, { id: r.nomPris });
  if (r.ancien !== nom) await deps.journal(tenantId, 'workflow.renomme', l.id, { origine, ancien: r.ancien, nom }, auteur);
  return { ok: true, valeur: { id: l.id, code: l.code ?? '', nom, ancienNom: r.ancien } };
}

export async function supprimerScenario(
  deps: DepsScenariosApi, tenantId: string, ref: string, origine: Origine, auteur: Auteur = ANONYME,
): Promise<ResultatScenario<{ id: string; supprime: true }>> {
  const offre = await horsOffre(deps, tenantId);
  if (offre) return offre;
  const l = await deps.scenarios.lireParApi(tenantId, ref);
  if (!l) return introuvable();
  const r = await deps.scenarios.supprimerParApi(l.id, tenantId);
  if (r === 'inconnu') return introuvable();
  if (r === 'console') return echec('scenario_managed_in_console', 'ce scénario a été créé dans la console : seule la console le supprime');
  if (r !== 'ok') return echec('scenario_in_use', `ce scénario sert encore : ${r.utilise.join(', ')}. Retirez-le d’abord de là, puis réessayez`, { utilise: r.utilise });
  await deps.journal(tenantId, 'workflow.deleted', l.id, { origine }, auteur);
  return { ok: true, valeur: { id: l.id, supprime: true } };
}

