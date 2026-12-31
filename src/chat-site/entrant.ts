import type { Pool } from 'pg';
import { z } from 'zod';
import { runAutomations, type AutomationRunnerDeps } from '../automation/runner';
import { estAdresseDeVisiteur } from '../crm/identity';
import type { PoseEtiquette } from '../crm/poser-etiquette';
import type { PgInboxStore } from '../inbox/store.pg';
import { horodatageIso } from '../lib/horodatage-iso';
import { tenter } from '../lib/tenter';
import { FLOW_REF_KEY } from '../meta/flow-json';
import { messagesEcartes, type EspacesPleins } from '../webhooks/espace-plein';
import { appliquerFormulaires } from '../webhooks/flow-mapping';
import type { FlowMappingDeps } from '../webhooks/handler';
import { contentOf, processInbound, type DepsEntrants, type InboundContactUpsert, type InboundMessage, type Reouvertures } from '../webhooks/inbound';
import { rangerParLesParcours } from '../webhooks/rangement-par-le-parcours';
import { processRemiseMbaEntrant, type RemiseMbaEntrantDeps } from '../webhooks/remise-mba-entrant';
import { processTriggers, type TriggerDeps } from '../webhooks/triggers';
import { processWorkflowAdvance, type WorkflowAdvanceDeps } from '../webhooks/workflow-advance';
import { demarrageParLeRunner, etiquetteDuWidget, type DepsArriveeParWidget } from '../widgets/arrivee';
import { PgWidgetStore, type WidgetRow } from '../widgets/store.pg';
import { PgWidgetTirsStore } from '../widgets/tirs.pg';
import { jetonDeFormulaire } from '../../web/lib/partage/rangement-formulaire';
import { PgLectureDuSite } from './lecture.pg';
import { codeDePiece } from './pieces';

/**
 * CE QU'UN VISITEUR ÉCRIT DANS LE PANNEAU, traité par le worker comme un message WhatsApp : la porte d'un espace plein, la fiche et
 * l'écriture (`processInbound`), le formulaire rempli, les automations, le parcours en attente, la remise à qui répond. Mêmes fonctions, même ordre que
 * `handleWebhookJob` ; n'est pas appelé ce qui n'existe pas sur un site (publicités, liens de chaîne, jetons de test).
 *
 * Le widget remplace la phrase de WhatsApp : rien à reconnaître dans le texte, on sait par quelle bulle le visiteur est entré. Son
 * scénario part à chaque VISITE nouvelle : aucun parcours ne l'attend, rien ne s'est écrit depuis `SILENCE_D_UNE_VISITE_MS`, et il
 * ne répond pas à un ancien message (un vieux bouton reprend sa branche, un formulaire se range, comme sur WhatsApp).
 *
 * ⚠️ Aucun signal de réponse (`signalReponse`) : le dictionnaire public des signaux ne connaît que WhatsApp et le RCS (lot 6).
 */

/** La file des messages du panneau, versée par la porte publique. Groupe = le visiteur. */
export const FILE_ENTRANT_SITE = 'chat-site-entrant';

/** Combien de temps un fil reste muet avant qu'un message y soit une nouvelle visite : la durée de la fenêtre de WhatsApp. */
export const SILENCE_D_UNE_VISITE_MS = 24 * 60 * 60 * 1000;

const forme = z.object({
  tenantId: z.string().uuid(),
  /** Le code public du widget. Il rend l'espace, que le job porte aussi : un widget supprimé entre-temps ne perd pas le message. */
  code: z.string().min(1).max(40),
  visiteurId: z.string().refine(estAdresseDeVisiteur),
  messageId: z.string().min(1).max(200),
  texte: z.string().min(1).max(4096),
  /** La réponse touchée, déjà retrouvée par la porte dans ce qu'on a montré. `message` nul : sur l'ouverture, pas encore envoyée. */
  appui: z.object({ id: z.string().min(1).max(300), message: z.string().min(1).max(200).nullable() }).nullable(),
  /** Le formulaire rempli : ses réponses, déjà jugées par la porte (`validerReponse`), et le `ref` qui dit où les ranger (`null` : un ancien, sans réglage). */
  formulaire: z.object({ id: z.string().min(1).max(60), ref: z.string().min(1).nullable(), valeurs: z.record(z.string(), z.unknown()) }).optional(),
  /** Ce qu'il a joint, déjà rangé par la porte (`PgDocumentsContact`) sous le type de ses octets ; `texte` en est le libellé. */
  piece: z.object({
    id: z.string().refine((id) => codeDePiece(id) !== null), type: z.enum(['image', 'video', 'document', 'audio']), mime: z.string().min(1).max(100), nom: z.string().min(1).max(200),
  }).optional(),
  /** Le panneau montrait déjà le premier message du scénario du widget : ce geste y répond. */
  ouvertureVue: z.boolean(),
  recuLe: horodatageIso(),
});

/** Un message du panneau tel qu'il voyage dans la file `chat-site-entrant`. */
export type JobEntrantDuSite = z.infer<typeof forme>;

/** Le job tel que la file le rend, ou `null` s'il est mal formé (jamais deviné). */
export function lireJobEntrantDuSite(data: unknown): JobEntrantDuSite | null {
  const r = forme.safeParse(data);
  return r.success ? r.data : null;
}

/**
 * Le message du panneau en message entrant. Une réponse touchée est un choix (`interactive`), comme chez Meta, jamais un texte. Un
 * formulaire rempli passe par le lecteur de WhatsApp : sa réponse, son jeton (que lit le bloc qui l'a envoyé) et sa coupe sont les siens.
 * Une pièce jointe est un média ; comme sur WhatsApp, seul un document garde son nom. `waId` : le visiteur, ou le numéro où il continue.
 */
function versInboundMessage(j: JobEntrantDuSite, waId: string): InboundMessage {
  const { formulaire: f, piece } = j;
  const contenu = f
    ? contentOf({ type: 'interactive', interactive: { nfm_reply: { body: j.texte, response_json: JSON.stringify({
      ...f.valeurs, ...(f.ref === null ? {} : { [FLOW_REF_KEY]: f.ref }), flow_token: jetonDeFormulaire(j.visiteurId, f.id, Date.parse(j.recuLe)),
    }) } } })
    : { body: j.texte, buttonPayload: j.appui?.id ?? null };
  return {
    phoneNumberId: '',
    waId,
    messageId: j.messageId,
    type: piece?.type ?? (j.appui || f ? 'interactive' : 'text'),
    ...contenu,
    ...(piece ? { media: { id: piece.id, mime: piece.mime, ...(piece.type === 'document' ? { nom: piece.nom } : {}) } } : {}),
    profileName: null,
    field: 'messages',
    envoyeLe: new Date(j.recuLe),
    ...(j.appui?.message ? { messageCite: j.appui.message } : {}),
  };
}

export interface DepsEntrantDuSite {
  /** Ce message est-il déjà enregistré dans l'espace ? Un message renvoyé par le navigateur, ou un job rejoué, ne refait rien. */
  dejaRecu(tenantId: string, messageId: string): Promise<boolean>;
  /** Le numéro où la conversation de ce visiteur continue (`PgSuites.suivie`) ; `null` : sur le site. */
  suivie(tenantId: string, visiteurId: string): Promise<string | null>;
  /** 🔴 La porte d'un espace plein, la même que la réception de WhatsApp. */
  espacesPleins: EspacesPleins;
  inbox: Pick<PgInboxStore, 'recordInbound'>;
  entrants: Pick<DepsEntrants, 'optOut' | 'detenteur'> & { upsertContact: InboundContactUpsert };
  /** Le widget d'un code public, sans espace : c'est lui qui le rend (`PgWidgetStore.parCode`). */
  widgetDuCode(code: string): Promise<WidgetRow | null>;
  /** Quand quelque chose s'est écrit pour la dernière fois dans ce fil, de lui ou de nous ; `null` : jamais. */
  dernierEchange(tenantId: string, visiteurId: string): Promise<Date | null>;
  /** Un parcours attend-il ce visiteur (`findWaitingByWaId`) ? */
  parcoursEnAttente(tenantId: string, visiteurId: string): Promise<boolean>;
  poserEtiquette: DepsArriveeParWidget['poserEtiquette'];
  demarrerScenario: DepsArriveeParWidget['demarrerScenario'];
  /** Où se range un formulaire rempli : ce que le bloc en attente range lui-même, puis le réglage du formulaire. */
  formulaires: FlowMappingDeps;
  lancerAutomations: TriggerDeps['run'];
  avance: WorkflowAdvanceDeps;
  remise: RemiseMbaEntrantDeps;
}

/**
 * Un message du panneau. L'enregistrement est la dernière étape qui puisse lever : avant lui, un job rejoué retrouve ce qui est
 * fait (la fiche, le parcours qui attend) ; après lui, tout est isolé, et « déjà reçu » arrête le rejeu, un formulaire une fois rangé.
 */
export async function traiterEntrantDuSite(j: JobEntrantDuSite, deps: DepsEntrantDuSite): Promise<void> {
  const { tenantId, visiteurId } = j;
  const suivie = await deps.suivie(tenantId, visiteurId);
  const m = versInboundMessage(j, suivie ?? visiteurId);
  const entrants = [{ message: m, tenantId }];
  /** Ses réponses : ce que range le bloc qui l'a envoyé, puis le réglage du formulaire. Aucun des deux ne lève. */
  const rangerLeFormulaire = async (): Promise<void> => {
    if (!j.formulaire) return;
    const { parcours, lookup, writer, audit } = deps.formulaires;
    const parLeBloc = await rangerParLesParcours(entrants, parcours);
    const { ref, valeurs: values } = j.formulaire;
    if (ref !== null) await appliquerFormulaires([{ waId: m.waId, messageId: m.messageId, ref, values }], lookup, writer, parLeBloc, audit);
  };
  if (await deps.dejaRecu(tenantId, j.messageId)) {
    // Un worker coupé juste après l'écriture du message les aurait perdues ; comme sur WhatsApp, un rejeu range les mêmes au même endroit.
    await rangerLeFormulaire();
    return;
  }
  // Parti du site avant que sa conversation ne passe sur WhatsApp, traité après : il y prend sa place, et rien n'y répond ici.
  if (suivie !== null) {
    await deps.inbox.recordInbound(tenantId, m, 'site');
    await rangerLeFormulaire();
    return;
  }
  if ((await messagesEcartes(entrants, deps.espacesPleins, deps.entrants)).has(m.messageId)) return;

  // Lu AVANT d'écrire : ensuite, le fil n'est plus jamais muet.
  const widget = await widgetDeCetteVisite(j, deps);
  const workflowId = widget?.devenir === 'scenario' ? widget.workflowId : null;
  /** L'étiquette de source, puis le scénario du widget, par le runner des automations et toutes ses gardes. */
  const arriver = async (messageDeclencheur: string): Promise<boolean> => {
    if (widget === null) return false;
    await tenter('Live Chat : étiquette de source non posée:', () => deps.poserEtiquette(tenantId, visiteurId, etiquetteDuWidget(widget.code)));
    if (workflowId === null) return false;
    let partis = 0;
    await tenter('Live Chat : scénario du widget non démarré:', async () => {
      // Le mot-clé de l'automation du widget est SA phrase : c'est elle qu'on lui donne, pas ce que le visiteur a écrit.
      partis = await deps.demarrerScenario(tenantId, widget, workflowId, { ...m, messageId: messageDeclencheur, body: widget.phrase });
    });
    return partis > 0;
  };

  let nouveau = false;
  const upsertContact: InboundContactUpsert = async (t, x) => {
    const r = await deps.entrants.upsertContact(t, x);
    if (r === 'created') nouveau = true;
    return r;
  };
  const enregistrer = (): Promise<Reouvertures> => processInbound(entrants, deps.inbox, { ...deps.entrants, upsertContact });

  let reouvertures: Reouvertures;
  let pris: ReadonlySet<string> = new Set();
  if (j.ouvertureVue && workflowId !== null) {
    // Le premier message du scénario est déjà sous les yeux du visiteur : on l'écrit AVANT le sien, qui devient sa réponse. Il
    // n'est alors plus le premier message d'un inconnu, comme sur WhatsApp la réponse qui suit la phrase du widget.
    await upsertContact(tenantId, m);
    if (await arriver(`${m.messageId}:ouverture`)) nouveau = false;
    reouvertures = await enregistrer();
  } else {
    reouvertures = await enregistrer();
    // Parti sur ce message, il l'a pris : ni une automation par-dessus, ni une réponse à sa propre première question.
    if (await arriver(m.messageId)) pris = new Set([m.messageId]);
  }

  // AVANT l'avance, qui quitte le bloc.
  await rangerLeFormulaire();

  const parAutomation = await processTriggers(entrants, { isNewContact: async () => nouveau, run: deps.lancerAutomations }, pris);
  pris = new Set([...pris, ...parAutomation]);
  const parParcours = await processWorkflowAdvance(entrants, deps.avance, pris, { ...reouvertures, dejaVus: new Set() });
  await processRemiseMbaEntrant(entrants, deps.remise, new Set([...pris, ...parParcours]), reouvertures);
}

/**
 * L'assemblage de production, appelé par le worker et par le test d'intégration. `runner` DOIT être l'objet des automations du
 * worker, pas une copie : il porte les gardes et les valeurs de l'instance (`arriveeParWidget`, même règle).
 */
export function depsEntrantDuSite(
  pool: Pool,
  d: Pick<DepsEntrantDuSite, 'dejaRecu' | 'suivie' | 'espacesPleins' | 'inbox' | 'entrants' | 'parcoursEnAttente' | 'formulaires' | 'avance' | 'remise'>
    & { etiquettes: Pick<PoseEtiquette, 'poser'>; runner: AutomationRunnerDeps },
): DepsEntrantDuSite {
  const { etiquettes, runner, ...communs } = d;
  const widgets = new PgWidgetStore(pool);
  const lecture = new PgLectureDuSite(pool);
  const tirs = new PgWidgetTirsStore(pool);
  return {
    ...communs,
    widgetDuCode: (code) => widgets.parCode(code),
    dernierEchange: (t, v) => lecture.dernierEchange(t, v),
    // 🔴 SANS publier, comme l'étiquette d'un widget sur WhatsApp : une automation « tag ajouté » démarrerait un second scénario.
    poserEtiquette: async (t, v, etiquette) => { await etiquettes.poser(t, v, [etiquette], { publier: false }); },
    demarrerScenario: demarrageParLeRunner(runner, (t) => tirs.pour(t)),
    lancerAutomations: (t, ev, opts) => runAutomations(t, ev, runner, opts),
  };
}

/** Le widget par lequel commence une nouvelle visite ; `null` : la conversation continue, ou le widget n'est plus. */
async function widgetDeCetteVisite(j: JobEntrantDuSite, deps: DepsEntrantDuSite): Promise<WidgetRow | null> {
  if (j.appui?.message || j.formulaire) return null;
  const [enAttente, dernier] = await Promise.all([
    deps.parcoursEnAttente(j.tenantId, j.visiteurId), deps.dernierEchange(j.tenantId, j.visiteurId),
  ]);
  if (enAttente || (dernier !== null && Date.now() - dernier.getTime() <= SILENCE_D_UNE_VISITE_MS)) return null;
  const widget = await deps.widgetDuCode(j.code);
  // 🔴 Un widget d'un autre espace n'est pas le sien : son scénario partirait chez un inconnu.
  return widget !== null && widget.tenantId === j.tenantId && widget.actif ? widget : null;
}
