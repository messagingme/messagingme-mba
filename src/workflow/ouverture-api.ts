import { z } from 'zod';
import type { WorkflowGraph } from './graph';
import { actionOf, scanOpening } from './engine';
import type { ParamHint } from '../crm/template-hints.pg';

/**
 * Ce qu'un envoi par l'API fait partir en premier, depuis l'entrée d'un scénario ou depuis un bloc.
 *
 * Une seule fonction juge le scénario et le bloc, sur ce qui part réellement et pas sur le type du bloc visé :
 * une condition qui mène à un message rapide exige la fenêtre de 24 h, sinon le message part vers des gens qui
 * n'ont pas écrit (Meta 131047).
 *
 * Elle repose sur `scanOpening`, le même examen que la console (`canalDOuverture`) ; parité gardée par
 * `tests/ouverture-api.test.ts`. Une exception : un bloc RCS suivi d'une attente, que la console refuse
 * (`waitBeforeTemplate`) et que l'API envoie en `rcs`, puisque le RCS part bien au lancement.
 *
 * Si une seule branche peut envoyer un message de session, c'est `whatsapp_session` et la fenêtre est exigée de
 * tous les destinataires : on ne sait pas d'avance quelle branche un contact prendra.
 *
 * Un graphe vide est un scénario jamais publié (un envoi joue `workflows.graph`, le publié). `published_at` n'en
 * décide pas : il vaut null sur les scénarios publiés avant l'arrivée du bouton « Publier ».
 */
const OUVERTURES_API = ['whatsapp_template', 'whatsapp_session', 'rcs'] as const;
export type OuvertureApi = (typeof OUVERTURES_API)[number];

export type VerdictOuverture = { ouverture: OuvertureApi } | { ouverture: null; raison: string };

/** Un parcours dont rien ne part au lancement : ni modèle, ni RCS, ni message de session avant sa fin. */
export const RAISON_RIEN_NE_PART = 'rien ne part : ni template, ni bloc RCS, ni message avant la fin du parcours';

export function ouvertureApi(graph: WorkflowGraph, depuis?: string): VerdictOuverture {
  if (graph.nodes.length === 0) {
    return { ouverture: null, raison: 'le scénario n’a aucun bloc publié : publiez-le avant de l’envoyer' };
  }
  if (depuis !== undefined && !graph.nodes.some((n) => n.id === depuis)) {
    return { ouverture: null, raison: 'le bloc de départ n’existe pas dans le scénario publié' };
  }
  const scan = scanOpening(graph, depuis);
  // Une attente vue après un bloc RCS qui ouvre n'empêche rien : le RCS part au lancement. `scanOpening` ne
  // pose `rcsOpen` que si aucune attente n'a été vue avant lui.
  if (scan.waitBeforeTemplate && !scan.rcsOpen) {
    return { ouverture: null, raison: 'une attente précède le premier envoi : rien ne partirait au lancement' };
  }
  if (scan.ambiguousTemplate) {
    return { ouverture: null, raison: 'plusieurs templates différents peuvent ouvrir : impossible de savoir lequel part' };
  }
  if (scan.unnamedOpeningTemplate) {
    return { ouverture: null, raison: 'un template d’ouverture n’a pas encore de modèle choisi' };
  }
  // Un « Aller à » vers un autre scénario avant tout envoi (RC5) : ce qui part se joue ailleurs, et un envoi qui
  // promettrait une ouverture sans l'avoir lue pourrait partir hors fenêtre.
  if (scan.sautsHorsScenario.length > 0) {
    return { ouverture: null, raison: 'un bloc « Aller à » vers un autre scénario précède le premier envoi : visez directement le bloc d’arrivée' };
  }
  if (scan.sessionOpen) return { ouverture: 'whatsapp_session' };
  if (scan.rcsOpen) return { ouverture: 'rcs' };
  if (scan.firstTemplate && String(scan.firstTemplate.data.templateName ?? '').trim() !== '') {
    return { ouverture: 'whatsapp_template' };
  }
  return { ouverture: null, raison: RAISON_RIEN_NE_PART };
}

/**
 * Le template qui ouvre ce graphe, lu comme l'exécuteur le lira (`actionOf`, langue `fr` par défaut).
 *
 * Point de passage unique pour `POST /v1/sends` (le template que `params` paramètre, et la catégorie Meta
 * jugée pour la cible `node`) et `GET /v1/scenarios` (ce qu'on annonce à l'intégrateur) : écrite deux fois,
 * l'une annoncerait un template que l'autre ne paramètre pas. N'a de sens que pour une ouverture
 * `whatsapp_template` : sur un scénario qui ouvre en RCS, le premier template trouvé est un repli.
 * `depuis` : le bloc de départ (cible `node`), avec le même examen que `ouvertureApi(graph, depuis)`.
 */
export function modeleDOuverture(
  graph: WorkflowGraph, depuis?: string,
): { templateName: string; language: string; sources?: ParamHint[] } | null {
  const premier = scanOpening(graph, depuis).firstTemplate;
  const a = premier ? actionOf(premier) : null;
  // `sources` : les champs choisis dans le bloc, qui priment sur ceux du template (`sourcesDuBloc`).
  return a?.kind === 'sendTemplate'
    ? { templateName: a.templateName, language: a.language, ...(a.sources ? { sources: a.sources } : {}) }
    : null;
}

/**
 * 🔴 L'OUVERTURE SUR LAQUELLE UNE CAMPAGNE DE SCÉNARIO EST FIGÉE (B10, livraison 9d, décision de Julien du 2026-12-03).
 * Ses variables résolues et sa catégorie sont posées à sa création, sur le modèle d'ouverture d'alors, alors que le moteur
 * relit le graphe publié au départ de chaque contact : republié avec un autre modèle d'ouverture, ce modèle partirait avec
 * ces variables (132000 pour tous si leur nombre diffère, un contenu jamais montré sinon) et sans vérifier l'accord (le
 * premier modèle d'un départ en est exempté, `ouvertureExemptee`). L'ouverture se pose donc à la création
 * (`campaigns.ouverture_figee`, migration 0339) et se compare, au départ de CHAQUE contact, à celle du graphe qui va jouer
 * (`ecartDOuverture`, dans `lancements.lancer`) : la même lecture aux deux bouts, sinon une différence de lecture passerait
 * pour un changement, ou l'inverse.
 * - `ouverture` : par quoi le scénario ouvre (`ouvertureApi`, la règle de `POST /v1/sends`) ; `null` quand une campagne ne
 *   peut pas l'ouvrir (une attente, plusieurs modèles, un modèle non choisi, un « Aller à », rien à envoyer).
 * - `modele`, `langue` : le premier modèle de l'ouverture (`modeleDOuverture`), celui que reçoivent les variables de la
 *   campagne (`firstTemplateParams`) ; pour une ouverture RCS, celui qui part à sa place quand le RCS ne joint pas le
 *   contact, et lui seul (`modeleALaPlaceDuRcs`). `null` sans modèle.
 * Un même nom et une même langue, c'est le même modèle, comme pour une campagne de modèle : un modèle que Meta reclasse
 * (utility devenu marketing) ne change pas l'ouverture, et part par la règle de toute campagne de modèle.
 */
export interface OuvertureFigee {
  ouverture: OuvertureApi | null;
  modele: string | null;
  langue: string | null;
}

export function ouvertureFigee(graph: WorkflowGraph): OuvertureFigee {
  const ouverture = ouvertureApi(graph).ouverture;
  const m = ouverture === 'rcs' ? modeleALaPlaceDuRcs(graph) : modeleDOuverture(graph);
  return { ouverture, modele: m?.templateName ?? null, langue: m?.language ?? null };
}

/**
 * 🔴 Le modèle qui part À LA PLACE d'un RCS d'ouverture (relecture de la 9d) : celui de la sortie « non joignable » de ses
 * blocs RCS, jamais une relance de leur sortie « envoyé », qu'une attente peut précéder (l'API l'accepte derrière un RCS) et
 * qui n'ouvre rien : figée, la changer pendant un envoi lent refuserait chaque contact restant avec une raison fausse. Le
 * même examen que `modeleDOuverture`, sur le graphe privé des sorties « envoyé » de ses blocs RCS ; `null` sans modèle.
 */
function modeleALaPlaceDuRcs(graph: WorkflowGraph): ReturnType<typeof modeleDOuverture> {
  const rcs = new Set(graph.nodes.filter((n) => n.type === 'rcs_message').map((n) => n.id));
  return modeleDOuverture({ ...graph, edges: graph.edges.filter((e) => !(rcs.has(e.source) && e.sourceHandle === 'sent')) });
}

/** L'ouverture en mots, pour la raison d'un refus : le modèle par son nom et sa langue. */
function ouvertureEnMots(o: OuvertureFigee): string {
  const modele = o.modele === null ? null : `le modèle « ${o.modele} » (${o.langue ?? '?'})`;
  switch (o.ouverture) {
    case 'whatsapp_template': return modele ?? 'un modèle sans nom';
    case 'rcs': return modele === null ? 'un message RCS' : `un message RCS, avec ${modele} à sa place quand le RCS ne joint pas le contact`;
    case 'whatsapp_session': return 'un message de session (un message rapide, une question, un formulaire ou un agent IA)';
    case null: return 'une ouverture qu’une campagne ne peut pas envoyer';
  }
}

/**
 * Ce qui sépare l'ouverture du graphe de celle sur laquelle la campagne est figée, en mots, ou `null` si c'est la même. 🔴
 * UNE règle, trois lecteurs : le départ de chaque contact (`lancements.lancer`), la préparation du oui d'une campagne et sa
 * page (`src/mise-en-ligne/envois.ts`).
 */
export function ecartDOuverture(figee: OuvertureFigee, graph: WorkflowGraph): string | null {
  const enLigne = ouvertureFigee(graph);
  if (enLigne.ouverture === figee.ouverture && enLigne.modele === figee.modele && enLigne.langue === figee.langue) return null;
  return `la campagne est figée sur ${ouvertureEnMots(figee)}, et le scénario ouvre maintenant par ${ouvertureEnMots(enLigne)}`;
}

/**
 * 🔴 Le refus du départ d'un contact (`lancements.lancer`) quand l'ouverture du scénario a changé : LEVÉ, et non rendu en
 * chaîne comme les autres refus d'un départ, parce qu'il est DÉFINITIF (relecture de la 9d). Le moteur des campagnes
 * l'écrit sur son destinataire avec le code interne `CODE_REFUS_DEFINITIF`, que ni la bascule d'une chaîne de repli ni un
 * réessai ne reprennent (`decider`) : la décision dit « rien ne part », et un repli partirait à sa place. Un étage RCS
 * « message et scénario » l'attrape comme tout refus de son scénario, son message étant déjà parti.
 */
export class OuvertureChangee extends Error {
  constructor(ecart: string) {
    super(`le scénario a été republié avec un autre modèle d’ouverture depuis la création de la campagne : ${ecart}`);
    this.name = 'OuvertureChangee';
  }
}

const schemaOuvertureFigee = z.object({
  ouverture: z.enum(OUVERTURES_API).nullable(),
  modele: z.string().nullable(),
  langue: z.string().nullable(),
});

/**
 * Relit `campaigns.ouverture_figee`, une entrée non fiable : `safeParse`. `null` : une campagne de modèle, une campagne de
 * bloc, ou une campagne de scénario créée avant la livraison 9d, qui part comme avant (sans comparaison). Illisible, elle se
 * lit `null` aussi, comme un parcours d'événement illisible (`lireParcoursEvenement`), et le refus se journalise.
 */
export function lireOuvertureFigee(brut: unknown, campaignId: string): OuvertureFigee | null {
  if (brut === null || brut === undefined) return null;
  const lu = schemaOuvertureFigee.safeParse(brut);
  if (!lu.success) {
    // eslint-disable-next-line no-console
    console.error(`campagne ${campaignId}: ouverture_figee illisible, l'ouverture de son scénario n'est pas comparée`);
    return null;
  }
  return lu.data;
}
