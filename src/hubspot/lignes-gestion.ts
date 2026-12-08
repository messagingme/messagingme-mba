import { journaliser } from '../lib/journal';
import { messageDe } from '../lib/erreur';
import type { TemplateSummary } from '../meta/templates';
import type { UserFieldDef } from '../crm/types';
import type { WorkflowGraph, WorkflowNode } from '../workflow/graph';
import type { PgWorkflowStore } from '../workflow/store.pg';
import type { WorkflowExecutor } from '../workflow/executor';
import { modeleDOuverture } from '../workflow/ouverture-api';
import type { EtatLigneHubspot } from '../http/hubspot-conversation';
import { avecLePremierBloc, grapheDUneLigne, suiteDeplacee } from '../shopify/lignes-gestion';
import { programmerMenage, type DepsMenage } from '../workflow/modeles-de-bloc';
import { VALEUR_ACCEPTEE, modeleLuDe, verdictModele } from '../api/modele-envoi';
import { LONGUEUR_TEXTE_VARIABLE_MAX } from '../workflow/recette';
import { entreeDuGraphe } from '../../web/lib/partage/ouverture-scenario';
import { SOCLE_FIELDS } from '../../web/lib/partage/champs';
import { VARIABLES_WORKFLOW_MAX } from '../http/hubspot-workflow';
import { blocVerrouille, premierBloc, type LecturesPremierBloc } from '../shopify/premier-bloc';
import { prefixeHubspot } from './origine';
import type { PgLignesHubspot } from './lignes.pg';
import {
  lireConfig, nomParDefaut,
  type ConfigEtape, type ConfigRdv, type FamilleLigneHubspot, type LigneHubspot, type LigneHubspotVue,
} from './lignes';

/**
 * LES LIGNES HUBSPOT, CÔTÉ GESTION (menu « Scénario », lot 6b, tâche 4) : la porte des routes de l'écran Automation >
 * HubSpot, au modèle des lignes Shopify (`src/shopify/lignes-gestion.ts`).
 *
 * 🔴 UNE LIGNE NAÎT ÉTEINTE, AVEC SON SCÉNARIO DU RAYON `hubspot`, PUBLIÉ TOUT DE SUITE. Étape et rendez-vous : un seul
 * bloc, le template VERROUILLÉ (marqué par le serveur, décisions 13 et 23), que leur circuit envoie. Lancé par un workflow :
 * un bloc template NON marqué, le scénario partant comme aujourd'hui (`{ scenario }`, décision 41). Elle ne s'allume qu'avec
 * son premier template publié (`a_completer`). Éteindre ou supprimer une ligne d'étape ou de rendez-vous arrête ses
 * parcours, par le préfixe de son origine, au mieux.
 */

export interface DepsLignesHubspot {
  /** Le magasin des lignes, ENTIER (ses méthodes lisent `this`). */
  lignes: Pick<PgLignesHubspot, 'lister' | 'lire' | 'creer' | 'etapeReglee' | 'allumer' | 'supprimer'>;
  /** Le magasin des scénarios, ENTIER. */
  workflows: Pick<PgWorkflowStore, 'insert' | 'publish' | 'getById' | 'publicationProgrammee' | 'update'>;
  /** Le ménage des templates remplacés au premier message d'une ligne (`programmerMenage`), le MÊME que Shopify. */
  menage: DepsMenage;
  /** Les indices des templates (`template_param_hints`), ENTIERS : ce que lit le premier bloc. */
  indices: LecturesPremierBloc['indices'];
  /** L'exécuteur des parcours, ENTIER. */
  parcours: Pick<WorkflowExecutor, 'arreterParcours'>;
  /** Les templates de l'espace chez Meta (`listerModeles`) : le statut du premier template. */
  modeles(tenantId: string): Promise<readonly TemplateSummary[]>;
  /** Les champs déclarés dans l'espace : un rendez-vous ne lit qu'une propriété date et heure importée de HubSpot. */
  champs(tenantId: string): Promise<ReadonlyArray<Pick<UserFieldDef, 'key' | 'type'>>>;
  /** Les interrupteurs de Tools > Intégrations > HubSpot (`lireChoixHubspot`), relus à chaque lecture. */
  choix(tenantId: string): Promise<{ automations: boolean; workflows: boolean }>;
  /** La synchro HubSpot du numéro de l'espace (`etatLigneHubspot`). */
  ligneHubspot(tenantId: string): Promise<EtatLigneHubspot>;
}

export type Refus = { ok: false; statut: 400 | 404 | 409 | 422 | 503; message: string; code?: string };
export type Issue<T> = { ok: true; valeur: T } | Refus;
const refus = (statut: Refus['statut'], message: string, code?: string): Refus => ({ ok: false, statut, message, ...(code ? { code } : {}) });

export const REFUS_LIGNE_INCONNUE = 'Cette ligne n’existe plus : rechargez la page.';
export const REFUS_A_COMPLETER = 'Écrivez d’abord le premier message de ce scénario (un template), publiez-le, puis allumez la ligne.';
export const REFUS_A_COMPLETER_WORKFLOW = 'Publiez d’abord ce scénario, ouvert par un template, puis allumez la ligne.';

/** Le graphe d'un scénario lancé par un workflow : un bloc template à écrire, NON marqué (décision 41). */
function grapheLibre(): WorkflowGraph {
  return { nodes: [{ id: 'depart', type: 'template', position: { x: 0, y: 0 }, data: {} }], edges: [] };
}

/** Les templates de l'espace chez Meta, ou `null` quand la liste ne se lit pas (journalisé, jamais levé). */
async function lireModeles(deps: DepsLignesHubspot, tenantId: string): Promise<readonly TemplateSummary[] | null> {
  try {
    return await deps.modeles(tenantId);
  } catch (err) {
    journaliser('warn', 'hubspot_liste_modeles_illisible', { tenantId, erreur: messageDe(err) });
    return null;
  }
}

/** Le premier template d'un graphe PUBLIÉ : le bloc verrouillé, ou le modèle d'ouverture d'un scénario de workflow. */
function premierModele(famille: FamilleLigneHubspot, graphe: WorkflowGraph): { nom: string; langue: string } | null {
  if (famille === 'workflow') {
    const o = modeleDOuverture(graphe);
    return o !== null && o.templateName.trim() !== '' ? { nom: o.templateName.trim(), langue: o.language } : null;
  }
  const bloc = blocVerrouille(graphe);
  const nom = typeof bloc?.data.templateName === 'string' ? bloc.data.templateName.trim() : '';
  return nom === '' ? null : { nom, langue: String(bloc?.data.language ?? 'fr') };
}

async function vueDe(deps: DepsLignesHubspot, tenantId: string, l: LigneHubspot, modeles: readonly TemplateSummary[]): Promise<LigneHubspotVue> {
  const wf = await deps.workflows.getById(l.workflowId, tenantId);
  // `getById` ignore le rayon : un scénario d'un autre rayon sous cet identifiant n'est pas celui de la ligne.
  const duRayon = wf !== null && wf.rayon === 'hubspot' ? wf : null;
  const ouvre = duRayon === null ? null : premierModele(l.famille, duRayon.graph);
  const tpl = ouvre === null ? undefined : modeles.find((t) => t.name === ouvre.nom && t.language === ouvre.langue);
  return {
    id: l.id, famille: l.famille, config: l.config, actif: l.actif, workflowId: l.workflowId,
    scenario: duRayon?.name ?? null, modele: ouvre?.nom ?? null, langue: ouvre?.langue ?? null, etatChezMeta: tpl?.status ?? null,
    blocs: duRayon?.graph.nodes.length ?? 0,
    versionProgrammee: duRayon !== null && (await deps.workflows.publicationProgrammee(duRayon.id, tenantId)) !== null,
  };
}

/** Les parcours d'une ligne s'arrêtent par le préfixe de leur origine, au mieux : une panne se journalise, le geste passe. */
async function arreterLesParcours(deps: DepsLignesHubspot, tenantId: string, l: LigneHubspot, motif: string): Promise<void> {
  if (l.famille === 'workflow') return;
  try {
    await deps.parcours.arreterParcours(tenantId, { prefixe: prefixeHubspot(l.famille, l.id) }, motif);
  } catch (err) {
    journaliser('error', 'hubspot_arret_parcours_en_echec', { tenantId, motif, erreur: messageDe(err) });
  }
}

export interface EtatDesLignes {
  connecte: boolean;
  /** L'interrupteur « Automations HubSpot » est éteint : ni étape ni rendez-vous ne part. */
  automationsCoupees: boolean;
  /** L'interrupteur « Workflows » est éteint : l'action d'un workflow ne lance rien. */
  workflowsCoupes: boolean;
  lignes: LigneHubspotVue[];
}

export async function etatDesLignes(deps: DepsLignesHubspot, tenantId: string): Promise<EtatDesLignes> {
  const [lignes, choix, ligne] = await Promise.all([deps.lignes.lister(tenantId), deps.choix(tenantId), deps.ligneHubspot(tenantId)]);
  // Illisible chez Meta : les lignes se lisent quand même, sans l'état de leur template.
  const modeles = lignes.length === 0 ? [] : ((await lireModeles(deps, tenantId)) ?? []);
  const vues: LigneHubspotVue[] = [];
  for (const l of lignes) vues.push(await vueDe(deps, tenantId, l, modeles));
  return { connecte: ligne === 'reliee', automationsCoupees: !choix.automations, workflowsCoupes: !choix.workflows, lignes: vues };
}

/**
 * Une ligne neuve et son scénario, ÉTEINTE. Une étape déjà réglée (même paire pipeline et étape) est refusée ; un rendez-vous
 * ne lit qu'une propriété date et heure importée de HubSpot.
 */
export async function creerLigne(
  deps: DepsLignesHubspot, tenantId: string, d: { famille: FamilleLigneHubspot; config: unknown; nom?: string },
): Promise<Issue<LigneHubspotVue>> {
  const lu = lireConfig(d.famille, d.config);
  if (!lu.ok) return refus(400, lu.message);
  if (d.famille === 'rdv') {
    const cle = (lu.config as ConfigRdv).fieldKey;
    const champ = (await deps.champs(tenantId)).find((f) => f.key === cle);
    if (champ?.type !== 'datetime') {
      return refus(400, `La propriété « ${cle} » n’est pas une date et heure importée dans cet espace : importez-la dans Tools > Intégrations > HubSpot, puis choisissez-la ici.`);
    }
  }
  if (d.famille === 'etape') {
    const e = lu.config as ConfigEtape;
    if (await deps.lignes.etapeReglee(tenantId, e.pipelineId, e.stageId)) {
      return refus(409, `L’étape « ${e.stageLabel?.trim() || e.stageId} » a déjà sa ligne : ouvrez-la dans la liste plutôt que d’en créer une seconde.`, 'etape_deja_reglee');
    }
  }
  const nom = d.nom?.trim() || nomParDefaut(d.famille, lu.config);
  const { id: workflowId } = await deps.workflows.insert(tenantId, nom, d.famille === 'workflow' ? grapheLibre() : grapheDUneLigne(), 'hubspot');
  await deps.workflows.publish(workflowId, tenantId);
  const { id } = await deps.lignes.creer(tenantId, { famille: d.famille, config: lu.config, workflowId, nom });
  const ligne = await deps.lignes.lire(tenantId, id);
  if (ligne === null) return refus(404, REFUS_LIGNE_INCONNUE);
  // Un scénario neuf n'a pas encore de template : rien à lire chez Meta.
  return { ok: true, valeur: await vueDe(deps, tenantId, ligne, []) };
}

/** Le premier template de la ligne est-il publié ? Sans lui, la ligne ne s'allume pas. */
async function premierTemplatePublie(deps: DepsLignesHubspot, tenantId: string, l: LigneHubspot): Promise<boolean> {
  if (l.famille === 'workflow') {
    const wf = await deps.workflows.getById(l.workflowId, tenantId);
    return wf !== null && wf.rayon === 'hubspot' && premierModele('workflow', wf.graph) !== null;
  }
  return (await premierBloc({ workflows: deps.workflows, indices: deps.indices }, tenantId, l.workflowId, 'hubspot')).etat === 'pret';
}

/** L'interrupteur d'une ligne. Allumer exige le premier template publié ; éteindre arrête les parcours de la ligne. */
export async function reglerLigne(deps: DepsLignesHubspot, tenantId: string, id: string, actif: boolean): Promise<Issue<LigneHubspotVue>> {
  const l = await deps.lignes.lire(tenantId, id);
  if (l === null) return refus(404, REFUS_LIGNE_INCONNUE);
  if (actif) {
    if (!(await premierTemplatePublie(deps, tenantId, l))) {
      return refus(409, l.famille === 'workflow' ? REFUS_A_COMPLETER_WORKFLOW : REFUS_A_COMPLETER, 'a_completer');
    }
    await deps.lignes.allumer(tenantId, id, true);
  } else {
    await deps.lignes.allumer(tenantId, id, false);
    if (l.actif) await arreterLesParcours(deps, tenantId, l, 'ligne HubSpot éteinte');
  }
  const relue = await deps.lignes.lire(tenantId, id);
  if (relue === null) return refus(404, REFUS_LIGNE_INCONNUE);
  return { ok: true, valeur: await vueDe(deps, tenantId, relue, (await lireModeles(deps, tenantId)) ?? []) };
}

/** La ligne disparaît et ses parcours s'arrêtent ; son scénario reste, hors de toute liste. */
export async function supprimerLigne(deps: DepsLignesHubspot, tenantId: string, id: string): Promise<Issue<null>> {
  const l = await deps.lignes.lire(tenantId, id);
  if (l === null || !(await deps.lignes.supprimer(tenantId, id))) return refus(404, REFUS_LIGNE_INCONNUE);
  await arreterLesParcours(deps, tenantId, l, 'ligne HubSpot supprimée');
  return { ok: true, valeur: null };
}

/**
 * Une source de variable du premier message d'une ligne : ce qu'une ligne HubSpot sait remplir depuis la FICHE (décision 38 :
 * la route y a écrit les champs `hs_*` avant). Jamais une donnée d'événement (`variable`), que ces lignes n'ont pas : le
 * circuit refuserait chaque envoi (`donnee_manquante`).
 */
export type SourcePremierMessage =
  | { type: 'field'; key: string }
  | { type: 'attribute'; key: 'name' | 'phone' }
  | { type: 'literal'; value: string }
  | { type: 'now' };

/** Un texte fixe : ce que Meta accepte à chaque envoi (`VALEUR_ACCEPTEE`), la borne de la recette. */
export const TEXTE_FIXE_MAX = LONGUEUR_TEXTE_VARIABLE_MAX;

export interface PremierMessagePose {
  ligne: LigneHubspotVue;
  /** Une version programmée du scénario attendait Meta : cette publication l'a annulée. */
  programmationAnnulee: boolean;
}

/** Le bloc template qui ouvre le scénario d'une ligne de workflow (sans marque, décision 41), ou null. */
function blocDOuverture(graphe: WorkflowGraph): WorkflowNode | null {
  const e = entreeDuGraphe(graphe);
  return e !== null && e.type === 'template' ? e : null;
}

/** Le bloc qui reçoit le premier message : le bloc verrouillé (étape, rendez-vous), ou le template d'ouverture (workflow). */
const blocDuPremierMessage = (famille: FamilleLigneHubspot, graphe: WorkflowGraph): WorkflowNode | null =>
  (famille === 'workflow' ? blocDOuverture(graphe) : blocVerrouille(graphe));

/**
 * Le brouillon reçoit-il le même bloc ? Le bloc verrouillé ne bouge pas (sa marque le tient). Celui d'une ligne de workflow, si
 * le brouillon s'ouvre encore par le MÊME bloc et que ses branches suivent : un brouillon restructuré est laissé tel quel
 * (relecture de la 7.9).
 */
function brouillonSuit(famille: FamilleLigneHubspot, brouillon: WorkflowGraph, blocPublie: string, boutons: ReadonlyArray<{ type: string; text: string }>): boolean {
  if (famille !== 'workflow') return true;
  const b = blocDOuverture(brouillon);
  return b !== null && b.id === blocPublie && !suiteDeplacee(brouillon, b, boutons);
}

/** Le graphe dont ce bloc reçoit ces données, à sa place (la marque d'un bloc verrouillé reste posée par `avecLePremierBloc`). */
function avecLePremierMessage(famille: FamilleLigneHubspot, graphe: WorkflowGraph, data: Record<string, unknown>): WorkflowGraph | null {
  if (famille !== 'workflow') return avecLePremierBloc(graphe, data);
  const bloc = blocDOuverture(graphe);
  if (bloc === null) return null;
  return { nodes: graphe.nodes.map((n) => (n.id === bloc.id ? { ...n, data: { ...n.data, ...data } } : n)), edges: graphe.edges };
}

/**
 * LE PREMIER MESSAGE D'UNE LIGNE (lot 7 du CSM, livraison 7.9) : la mécanique de Shopify (`brancherLePremierBloc`) sur le
 * rayon `hubspot`, pour l'outil `set_hubspot_line`. Une ligne d'étape ou de rendez-vous reçoit le template dans son bloc
 * verrouillé, une ligne de workflow dans le template qui ouvre son scénario. Trois gardes :
 * - le template est APPROUVÉ chez Meta, et Service pour une étape ou un rendez-vous (le circuit refuse un Marketing à chaque
 *   envoi : ces lignes n'ont aucun accord marketing) ;
 * - chaque variable a sa source, une fois, dans l'ordre ; sans `variables`, les associations de la console (les indices du
 *   template) doivent les couvrir toutes ;
 * - 🔴 la suite du scénario est gardée : un template dont les réponses rapides ne mènent plus aux mêmes branches est refusé.
 * Le publié change aussitôt (une version programmée est annulée et le dit), le brouillon reçoit le même bloc, et le ménage
 * des templates remplacés est programmé, comme pour Shopify. Rien n'est écrit sur un refus.
 */
export async function poserPremierMessage(
  deps: DepsLignesHubspot, tenantId: string, id: string,
  m: { modele: string; langue: string; variables?: readonly SourcePremierMessage[] },
): Promise<Issue<PremierMessagePose>> {
  const l = await deps.lignes.lire(tenantId, id);
  if (l === null) return refus(404, REFUS_LIGNE_INCONNUE);
  // La liste chez Meta d'abord : illisible, le geste est refusé AVANT toute écriture.
  const liste = await lireModeles(deps, tenantId);
  if (liste === null) return refus(503, 'La liste des templates n’a pas pu être lue chez Meta : réessayez dans un instant.');
  const tpl = liste.find((t) => t.name === m.modele && t.language === m.langue);
  if (tpl === undefined) return refus(422, `Le template « ${m.modele} » (${m.langue}) n’existe pas chez Meta pour cet espace.`);
  const v = verdictModele(modeleLuDe(tpl), m.langue);
  if (v.statut !== 'approuve') {
    const pourquoi = v.statut === 'non_envoyable' ? v.raison
      : v.statut === 'categorie_non_admise' ? `sa catégorie (${v.categorie}) ne part pas d’une ligne`
        : `il n’est pas approuvé chez Meta (statut ${tpl.status})`;
    return refus(409, `Le template « ${m.modele} » ne peut pas ouvrir cette ligne : ${pourquoi}.`);
  }
  if (tpl.isCarousel) return refus(422, `« ${m.modele} » est un carrousel : ses cartes se règlent dans le builder, pas ici.`);
  if (l.famille === 'workflow' && v.variables > VARIABLES_WORKFLOW_MAX) {
    return refus(422, `« ${m.modele} » a ${v.variables} variables : l'action de workflow HubSpot en envoie ${VARIABLES_WORKFLOW_MAX} au plus.`);
  }
  if (l.famille !== 'workflow' && v.categorie !== 'utility') {
    return refus(422, `Une ligne d’étape ou de rendez-vous n’envoie qu’un template Service (Utility) : « ${m.modele} » est ${v.categorie}, et ces lignes n’ont aucun accord marketing.`);
  }
  // Les variables : une source par position, ou les associations de la console qui les couvrent toutes.
  if (m.variables !== undefined) {
    if (m.variables.length !== v.variables) {
      return refus(400, `Le template « ${m.modele} » a ${v.variables} variable(s) : donnez une source pour chacune, dans l’ordre.`);
    }
    // Les champs de l'espace PLUS les champs de base (prénom, nom, e-mail), qui n'entrent dans `user_fields` qu'à leur
    // première écriture : la même liste que la recette (`scenarios-api.ts`) et la cible (relecture de la 7.9).
    const champs = m.variables.some((s) => s.type === 'field')
      ? new Set([...(await deps.champs(tenantId)).map((c) => c.key), ...SOCLE_FIELDS.map((s) => s.key)]) : new Set<string>();
    for (const [i, s] of m.variables.entries()) {
      if (s.type === 'field' && !champs.has(s.key)) return refus(400, `Variable {{${i + 1}}} : le champ « ${s.key} » n’existe pas dans cet espace.`);
      if (s.type === 'literal' && (s.value.trim() === '' || s.value.length > TEXTE_FIXE_MAX || !VALEUR_ACCEPTEE.test(s.value))) {
        return refus(400, `Variable {{${i + 1}}} : un texte fixe non vide, sans retour à la ligne, sans tabulation ni plus de quatre espaces de suite (${TEXTE_FIXE_MAX} caractères au plus).`);
      }
    }
  } else if (v.variables > 0) {
    const indices = await deps.indices.get(tenantId, m.modele, m.langue);
    const couvertes = new Set(indices.map((x) => x.position));
    for (let p = 1; p <= v.variables; p += 1) {
      if (!couvertes.has(p)) return refus(400, `Le template « ${m.modele} » a ${v.variables} variable(s) et la console n’associe rien à {{${p}}} : donnez les variables.`);
    }
  }
  const wf = await deps.workflows.getById(l.workflowId, tenantId);
  if (wf === null || wf.rayon !== 'hubspot') return refus(409, 'Le scénario de cette ligne est introuvable.');
  const bloc = blocDuPremierMessage(l.famille, wf.graph);
  if (bloc === null || bloc.type !== 'template') {
    return refus(409, l.famille === 'workflow'
      ? 'Le scénario de cette ligne ne commence pas par un template : modifiez-le dans le builder.'
      : 'Le scénario de cette ligne n’a plus son premier bloc.');
  }
  const boutons = (tpl.buttons ?? []).map((x) => ({ type: x.type, text: x.text }));
  if (suiteDeplacee(wf.graph, bloc, boutons)) {
    return refus(409, `Les réponses rapides de « ${m.modele} » ne sont plus celles d’où part la suite du scénario : modifiez-le dans le builder.`);
  }
  const data = {
    // Les cartes d'un carrousel suivent le template, comme au choix dans le constructeur : celles de l'ancien ne valent plus.
    templateName: m.modele, language: m.langue, templateButtons: boutons, templateCards: [],
    variables: (m.variables ?? []).map((source, i) => ({ position: i + 1, source })),
  };
  const publie = avecLePremierMessage(l.famille, wf.graph, data);
  if (publie === null) return refus(409, 'Le scénario de cette ligne n’a plus son premier bloc.');
  const programmee = await deps.workflows.publicationProgrammee(wf.id, tenantId);
  await deps.workflows.publish(wf.id, tenantId, publie);
  await programmerMenage(deps.menage, tenantId, 'hubspot', wf.graph, publie);
  const brouillon = wf.draftGraph && brouillonSuit(l.famille, wf.draftGraph, bloc.id, boutons) ? avecLePremierMessage(l.famille, wf.draftGraph, data) : null;
  if (brouillon !== null) await deps.workflows.update(wf.id, tenantId, { graph: brouillon });
  const relue = await deps.lignes.lire(tenantId, id);
  if (relue === null) return refus(404, REFUS_LIGNE_INCONNUE);
  return { ok: true, valeur: { ligne: await vueDe(deps, tenantId, relue, liste), programmationAnnulee: programmee !== null } };
}
