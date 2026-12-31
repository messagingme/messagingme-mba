import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import { LANGUES, estLangue } from '../../web/lib/partage/langues';
import type { AnnotationsMcp, OutilMcp } from './outils';
import { BlocsMcp, RefusOutil, booleen, dateAvecFuseau, texteObligatoire, valeurOuRefus } from './saisie';
import { ecriture, LOURDE, personneRequise, plafondCouteux, signataire } from './outils-agent';
import { proposer } from '../mise-en-ligne/mise-en-ligne';
import { boutonDuOui } from './outils-mise-en-ligne';
import { transcrireVocal, type InboxDep, type InboxRouteDeps } from '../http/inbox';
import { MAX_REPRISE_S, reglerReprise, type ReglagesDep } from '../http/settings';
import { estUuid } from '../http/scope';
import { parCause } from '../inbox/evenements';
import { poserEnAttente } from '../inbox/en-attente';
import type { RefusEnAttente } from '../inbox/store.pg';
import { MediaExpire, MIMES_AFFICHABLES, typeNu } from '../inbox/media-entrant';
import { signatureImage } from '../agent/setup/piece-jointe';
import { MediaTropGros } from '../meta/media';
import { corpsRefusFonction } from '../offres/refus';
import type { ReglesAffectation, VisibiliteAgents, VisibiliteManagers } from '../inbox/assignment';
import { journaliser } from '../lib/journal';
import type { V1ConversationsRouteDeps } from '../http/v1-conversations';
import { adresseEcran, ECRANS, LISTES } from './ecran';

/**
 * L'INBOX DEPUIS CLAUDE (lot 1 du CSM virtuel, B10, livraison 2a, plan
 * `docs/superpowers/plans/2026-11-26-csm-lot1-i-reste-du-lot.md`). 🔴 Aucune logique propre : les marques d'une
 * conversation sont les MÊMES écritures que ses boutons (`archiverConversation`, `signalerConversation`, `marquerUrgente`,
 * `marquerTraitee`, `poserEnAttente`, `marquerLue`), signées de qui les demande ; la transcription est celle du bouton (`transcrireVocal`,
 * payée sur le crédit IA, idempotente) ; les réglages de prise et de reprise passent par les MÊMES écritures que l'écran
 * (`setAgentsPeuventPrendre`, `reglerReprise`). Les compteurs de la console, en cache court par copie de l'API, suivent au
 * renouvellement suivant, comme entre deux copies. 🔴 Effacer les messages d'une conversation (livraison 2b) part sur le
 * OUI d'un admin, comme le bouton « Effacer le contenu » lui est réservé : rien ne les rattrape (l'action
 * `effacement_messages` du oui de mise en ligne, `src/mise-en-ligne/envois.ts`). Le fichier qu'un contact a envoyé
 * (livraison 2c) se lit par la MÊME lecture que l'Inbox et l'API (`lireMediaRecu`), plafonnée pour un client MCP : une
 * image, reconnue à ses OCTETS, revient en bloc image.
 */
export interface DepsInboxMcp {
  /** Les marques d'une conversation : le MÊME dépôt que les boutons (`PgInboxStore`, passé entier). */
  marquesConversation: Pick<InboxDep, 'archiverConversation' | 'signalerConversation' | 'marquerUrgente' | 'marquerTraitee' | 'mettreEnAttente' | 'avantMiseEnAttente'>;
  /** La conversation ouverte comme l'Inbox l'ouvre, dans l'espace : la marquer lue, transcrire un vocal. */
  ouvrirConversation: InboxRouteDeps['ouvrirConversation'];
  /** Les réglages de la prise et de la reprise : le MÊME magasin que l'écran (`PgSettingsStore`, passé entier). */
  reglagesInbox: Pick<ReglagesDep, 'get' | 'setAgentsPeuventPrendre' | 'setControlHandbackSeconds'>;
  /**
   * La lecture d'une image reçue pour Claude : `lireMediaRecu`, la MÊME que l'Inbox et l'API, mais plafonnée à
   * `TAILLE_MAX_IMAGE_MCP` (`lireImageRecue`, `src/index.ts`) : une image trop lourde est refusée sur la taille que Meta
   * annonce, AVANT d'être téléchargée. Par l'identifiant INTERNE.
   */
  lireImageRecue: V1ConversationsRouteDeps['lireMediaMessage'];
}

/**
 * 750 Ko : en base64 (un tiers de plus), l'image reste sous le 1 Mo qu'acceptent les clients MCP (Claude Desktop et
 * claude.ai refusent un résultat d'outil plus gros ; un modèle accepte 5 Mo). Une photo WhatsApp, compressée à l'envoi,
 * y tient ; une photo « HD » ou plus lourde s'ouvre dans la console.
 */
export const TAILLE_MAX_IMAGE_MCP = 750_000;

const lecture = (title: string): AnnotationsMcp => ({ title, readOnlyHint: true, openWorldHint: false });
const CONVERSATION = { type: 'string' as const, minLength: 1, maxLength: 100, description: 'The conversation id (list_conversations).' };
const INCONNUE = 'conversation inconnue dans cet espace';
/** Pourquoi `pending: true` est refusé, dit à Claude : ce qu'il doit faire ensuite. */
const REFUS_PENDING: Record<'prise_refusee' | RefusEnAttente, readonly [string, 'unavailable' | 'conflict']> = {
  prise_refusee: ['la conversation n’a pas pu être mise en attente : un robot la tient encore et peut répondre au contact. '
    + 'Réessayez dans un instant.', 'unavailable'],
  archivee: ['cette conversation est archivée, et archiver lève « En attente » : ajoutez archived: false pour la sortir des '
    + 'archives en même temps.', 'conflict'],
  client_a_ecrit: ['le contact a écrit depuis seen_until : relisez la conversation (get_messages) avant de la mettre en '
    + 'attente.', 'conflict'],
};

/**
 * LES RÈGLES DES GROUPES POUR CLAUDE (lots 3 et 4) : les six règles de l'espace sous des noms anglais, et leurs valeurs de
 * visibilité traduites dans les deux sens. Une valeur inconnue est refusée par le schéma de l'outil (`enum`) ; celle-ci
 * ne la voit donc jamais.
 */
const VUE_AGENTS: Record<string, VisibiliteAgents> = { own: 'siennes', groups: 'groupes', colleagues: 'collegues', company: 'entreprise' };
const VUE_MANAGERS: Record<string, VisibiliteManagers> = { groups: 'groupes', company: 'entreprise' };
const CLES_DES_REGLES = ['agentsPeuventReaffecter', 'managersHorsGroupes', 'visibiliteAgents', 'visibiliteAgentsNonAffectees',
  'visibiliteManagers', 'visibiliteManagersNonAffectees'] as const satisfies ReadonlyArray<keyof ReglesAffectation>;
const enAnglais = (table: Record<string, string>, v: string): string => Object.entries(table).find(([, x]) => x === v)?.[0] ?? v;

function reglesPourClaude(r: ReglesAffectation) {
  return {
    agents_can_reassign: r.agentsPeuventReaffecter, managers_outside_groups: r.managersHorsGroupes,
    agents_see: enAnglais(VUE_AGENTS, r.visibiliteAgents), agents_see_unassigned: r.visibiliteAgentsNonAffectees,
    managers_see: enAnglais(VUE_MANAGERS, r.visibiliteManagers), managers_see_unassigned: r.visibiliteManagersNonAffectees,
  };
}

/** Les règles données à `update_inbox_settings`, traduites ; une valeur de visibilité hors de sa liste est refusée. */
function reglesDeClaude(args: Record<string, unknown>): Partial<ReglesAffectation> {
  const vue = <T>(cle: string, table: Record<string, T>): T | undefined => {
    const v = args[cle];
    if (v === undefined) return undefined;
    if (typeof v !== 'string' || !Object.hasOwn(table, v)) {
      throw new RefusOutil(`${cle} : ${Object.keys(table).join(', ')}`, 'invalid_args');
    }
    return table[v];
  };
  const patch: Partial<ReglesAffectation> = {};
  const reaffecter = booleen(args, 'agents_can_reassign');
  const horsGroupes = booleen(args, 'managers_outside_groups');
  const agents = vue('agents_see', VUE_AGENTS);
  const agentsPot = booleen(args, 'agents_see_unassigned');
  const managers = vue('managers_see', VUE_MANAGERS);
  const managersPot = booleen(args, 'managers_see_unassigned');
  if (reaffecter !== undefined) patch.agentsPeuventReaffecter = reaffecter;
  if (horsGroupes !== undefined) patch.managersHorsGroupes = horsGroupes;
  if (agents !== undefined) patch.visibiliteAgents = agents;
  if (agentsPot !== undefined) patch.visibiliteAgentsNonAffectees = agentsPot;
  if (managers !== undefined) patch.visibiliteManagers = managers;
  if (managersPot !== undefined) patch.visibiliteManagersNonAffectees = managersPot;
  return patch;
}

export const OUTILS_INBOX: OutilMcp[] = [
  {
    ...ficheOutilMcp('update_conversation'),
    fonction: 'inbox',
    description: 'Marks a conversation as the buttons of the conversation screen do: archived (out of the active lists, or '
      + 'back), flagged (for a teammate to look at), urgent (first in the conversations to handle), done (handled; false '
      + 'takes the mark off and the conversation goes back where its last message ranks it; the next message of the '
      + 'contact reopens it anyway), pending (the team answered and waits for the contact: the conversation leaves the ones '
      + 'to handle, no bot answers in it, and the next message of the contact brings it back to the team; setting it takes the '
      + 'conversation over for the team first; with it, seen_until tells up to when you read the conversation, and the call is '
      + 'refused if the contact wrote since), and read: true (its unread badge goes out; there is no unread back). Done and '
      + 'archived take the urgency and pending off, so neither urgent: true nor pending: true can come with them; '
      + 'an archived conversation cannot be pending, add archived: false. Only the fields provided change, what is omitted is '
      + 'not touched. Returns the marks set.',
    annotations: ecriture('Update a conversation', true, true),
    entree: {
      type: 'object',
      properties: {
        conversation_id: CONVERSATION,
        archived: { type: 'boolean', description: 'true archives, false brings back.' },
        flagged: { type: 'boolean', description: 'true flags, false removes the flag.' },
        urgent: { type: 'boolean', description: 'true marks urgent, false removes the urgency.' },
        done: { type: 'boolean', description: 'true marks it handled, false takes the mark off.' },
        pending: { type: 'boolean', description: 'true: the team waits for the contact; false takes the mark off.' },
        seen_until: {
          type: 'string', format: 'date-time',
          description: 'With pending: true. The last_message_at of the conversation when you read it (list_conversations), or the time of the last message read, ISO 8601 with its time zone.',
        },
        read: { type: 'boolean', enum: [true], description: 'true marks it read.' },
      },
      required: ['conversation_id'],
      additionalProperties: false,
    },
    ecran: (args) => ECRANS.conversation(args.conversation_id),
    async executer(deps, tenantId, args, personne) {
      const id = texteObligatoire(args, 'conversation_id', 100);
      const archived = booleen(args, 'archived');
      const flagged = booleen(args, 'flagged');
      const urgent = booleen(args, 'urgent');
      const done = booleen(args, 'done');
      const pending = booleen(args, 'pending');
      const vuJusqua = dateAvecFuseau(args, 'seen_until');
      const read = booleen(args, 'read');
      if (read === false) throw new RefusOutil('read : true seulement (une conversation ne redevient pas non lue)', 'invalid_args');
      if (archived === undefined && flagged === undefined && urgent === undefined && done === undefined
        && pending === undefined && read === undefined) {
        throw new RefusOutil('rien à changer : archived, flagged, urgent, done, pending ou read', 'invalid_args');
      }
      // Traité et Archivé lèvent l'urgence (`basculerRangement`) : la poser avec eux la lèverait aussitôt, ou la laisserait
      // sur une conversation rangée, qui remonterait en tête au prochain message pour une raison périmée (décision 0216).
      if (urgent === true && (done === true || archived === true)) {
        throw new RefusOutil('urgent : Traité et Archivé lèvent l’urgence, elle ne se pose pas avec eux', 'invalid_args');
      }
      if (vuJusqua !== undefined && pending !== true) {
        throw new RefusOutil('seen_until : seulement avec pending: true', 'invalid_args');
      }
      if (pending === true && (done === true || archived === true)) {
        throw new RefusOutil('pending : Traité et Archivé lèvent « En attente », elle ne se pose pas avec eux', 'invalid_args');
      }
      // `estUuid` avant la base, comme les routes : un identifiant mal formé ferait lever Postgres.
      if (!estUuid(id)) throw new RefusOutil(INCONNUE, 'not_found');
      // L'auteur, comme `assign_conversation` : la personne du jeton, ou la cause pour une clé (un agent tiers).
      const par = personne ? { collaborateur: personne.userId } : parCause('agent tiers (MCP)');
      const m = deps.marquesConversation;
      const ecrire = async (ok: Promise<boolean>): Promise<void> => {
        if (!(await ok)) throw new RefusOutil(INCONNUE, 'not_found');
      };
      // Avant `pending`, qu'une conversation archivée refuse.
      if (archived === false) await ecrire(m.archiverConversation(tenantId, id, false, par));
      // Puis `pending`, la seule marque qui peut être refusée : les suivantes ne sont alors pas écrites.
      if (pending === true) {
        const issue = await poserEnAttente({ conversations: m, fil: deps.fil }, tenantId, id, par, vuJusqua?.toISOString());
        if (issue === 'inconnue') throw new RefusOutil(INCONNUE, 'not_found');
        if (issue !== 'fait') throw new RefusOutil(...REFUS_PENDING[issue]);
      }
      if (pending === false) await ecrire(m.mettreEnAttente(tenantId, id, false, par).then((i) => i !== 'inconnue'));
      if (archived === true) await ecrire(m.archiverConversation(tenantId, id, true, par));
      if (flagged !== undefined) await ecrire(m.signalerConversation(tenantId, id, flagged, par));
      if (urgent !== undefined) await ecrire(m.marquerUrgente(tenantId, id, urgent, par));
      if (done !== undefined) await ecrire(m.marquerTraitee(tenantId, id, done, par));
      if (read === true) {
        const conversation = await deps.ouvrirConversation(tenantId, id);
        if (!conversation) throw new RefusOutil(INCONNUE, 'not_found');
        await conversation.marquerLue();
      }
      return {
        conversation_id: id,
        ...(archived === undefined ? {} : { archived }), ...(flagged === undefined ? {} : { flagged }),
        ...(urgent === undefined ? {} : { urgent }), ...(done === undefined ? {} : { done }),
        ...(pending === undefined ? {} : { pending }), ...(read === true ? { read } : {}),
      };
    },
  },
  {
    ...ficheOutilMcp('transcribe_message'),
    fonction: 'inbox',
    description: 'Transcribes the voice message of a message (its message_id from get_messages), as the button of the conversation '
      + 'screen does, and translates it into one of the console languages if asked. Paid from the workspace AI credit, like in the '
      + 'console: the transcript once, asked again it is not paid twice; a translation into another language than the last '
      + 'one is paid again. ' + LOURDE,
    annotations: ecriture('Transcribe a voice message', true, true),
    entree: {
      type: 'object',
      properties: {
        conversation_id: CONVERSATION,
        message_id: { type: 'string', minLength: 1, maxLength: 200, description: 'The message id from get_messages: wamid... or msg_....' },
        translate_to: { type: 'string', enum: [...LANGUES], description: 'Translate the transcript into this language.' },
      },
      required: ['conversation_id', 'message_id'],
      additionalProperties: false,
    },
    ecran: (args) => ECRANS.conversation(args.conversation_id),
    async executer(deps, tenantId, args) {
      const id = texteObligatoire(args, 'conversation_id', 100);
      const message = texteObligatoire(args, 'message_id', 200);
      // `estUuid` avant la base : un identifiant de conversation mal formé ferait lever Postgres, donc un échec interne.
      if (!estUuid(id)) throw new RefusOutil(INCONNUE, 'not_found');
      // Le serveur ne valide pas les énumérations : une autre langue ferait payer sans rien traduire, sans le dire.
      const langue = args.translate_to;
      if (langue !== undefined && !estLangue(langue)) throw new RefusOutil(`translate_to : ${LANGUES.join(', ')}`, 'invalid_args');
      // L'identifiant que rend get_messages est PUBLIC (celui de Meta, ou msg_<uuid>) ; la transcription lit l'identifiant
      // interne. Le même dépôt que get_message_status le traduit, dans l'espace, et le message doit être de CETTE
      // conversation (comme la route, qui le relit dans la conversation de son adresse).
      const lu = await deps.messagesApi.message(tenantId, message);
      if (!lu || lu.conversationId !== id) throw new RefusOutil('message inconnu dans cette conversation, ou d’un contact bloqué (get_messages)', 'not_found');
      await plafondCouteux(deps, tenantId);
      const r = await transcrireVocal(deps, tenantId, id, lu.idInterne, langue);
      if (!r.ok) throw new RefusOutil(typeof r.corps.error === 'string' ? r.corps.error : 'transcription refusée', r.famille);
      return r.valeur;
    },
  },
  {
    ...ficheOutilMcp('erase_conversation_messages'),
    fonction: 'inbox',
    description: 'Prepares the erasure of all the messages of a conversation, received and sent, for good: nothing brings '
      + 'them back. Nothing is erased until an administrator clicks the button of the go_live link in the console, after '
      + 'reading how many messages go. The conversation stays in the inbox, empty; with no message from the contact left, '
      + 'the 24-hour window closes until they write again. The click reads again that the conversation still has the same '
      + 'number of messages. get_go_live with go_live_id then tells what was done.',
    annotations: ecriture('Erase the messages of a conversation', false, false),
    entree: {
      type: 'object',
      properties: { conversation_id: CONVERSATION },
      required: ['conversation_id'],
      additionalProperties: false,
    },
    ecran: (args) => ECRANS.conversation(args.conversation_id),
    async executer(deps, tenantId, args, personne) {
      signataire(personne);
      const id = texteObligatoire(args, 'conversation_id', 100);
      // 🔴 Au oui : rien ne rattrape un effacement. L'outil prépare (le relevé refuse un identifiant mal formé avant la
      // base), l'admin clique.
      const oui = valeurOuRefus(await proposer(
        deps.misesEnLigne, tenantId, personneRequise(personne), [{ type: 'effacement_messages', conversation: id }],
      ));
      return {
        go_live: boutonDuOui(oui),
        a_savoir: `Rien n’est effacé : un administrateur clique « ${oui.libelle} » dans la console, après avoir lu ce qui part. `
          + 'Après le clic, get_go_live avec go_live_id dit ce qui a été fait.',
      };
    },
  },
  {
    ...ficheOutilMcp('get_message_media'),
    fonction: 'inbox',
    description: 'Shows the file a contact sent in a message (its message_id from get_messages): a photo or a sticker comes '
      + 'back as an image to look at. A voice message is read by transcribe_message; any other file (a video, a document) '
      + 'opens in the conversation screen of the console, whose address the refusal gives. Meta keeps a received file 7 '
      + 'days.',
    annotations: lecture('Show the file of a message'),
    entree: {
      type: 'object',
      properties: {
        conversation_id: CONVERSATION,
        message_id: { type: 'string', minLength: 1, maxLength: 200, description: 'The message id from get_messages: wamid... or msg_....' },
      },
      required: ['conversation_id', 'message_id'],
      additionalProperties: false,
    },
    async executer(deps, tenantId, args) {
      const id = texteObligatoire(args, 'conversation_id', 100);
      const message = texteObligatoire(args, 'message_id', 200);
      if (!estUuid(id)) throw new RefusOutil(INCONNUE, 'not_found');
      // L'identifiant public de get_messages, traduit dans l'espace par le dépôt de get_message_status ; le message doit
      // être de CETTE conversation.
      const lu = await deps.messagesApi.message(tenantId, message);
      if (!lu || lu.conversationId !== id) throw new RefusOutil('message inconnu dans cette conversation, ou d’un contact bloqué (get_messages)', 'not_found');
      if (lu.media === null) throw new RefusOutil('ce message ne porte aucun fichier reçu', 'not_found');
      if (lu.media.expired) throw new RefusOutil('un fichier reçu ne se garde que 7 jours : celui-ci n’existe plus', 'not_found');
      const pageConsole = adresseEcran(ECRANS.conversation(id));
      const dansLaConsole = `ce fichier s’ouvre dans la conversation de la console : ${pageConsole}`;
      // Avant de rien télécharger : un vocal a son outil, et un fichier annoncé autrement qu'en image ne se montre pas ici.
      if (lu.media.mimeType?.startsWith('audio/')) {
        throw new RefusOutil('un vocal se lit par transcribe_message (avec une connexion de personne, pas une clé d’API)', 'unsupported');
      }
      if (!MIMES_AFFICHABLES.has(typeNu(lu.media.mimeType) ?? '')) throw new RefusOutil(dansLaConsole, 'unsupported', { action: pageConsole });
      let f: Awaited<ReturnType<DepsInboxMcp['lireImageRecue']>>;
      try {
        f = await deps.lireImageRecue(tenantId, lu.idInterne, id);
      } catch (err) {
        if (err instanceof MediaExpire) throw new RefusOutil(err.message, 'not_found');
        if (err instanceof MediaTropGros) throw new RefusOutil(`image trop lourde pour être montrée ici : ${dansLaConsole}`, 'too_large', { action: pageConsole });
        journaliser('error', 'mcp_media_illisible', { err, tenantId, messageId: lu.idInterne });
        throw new RefusOutil('ce fichier n’a pas pu être lu : réessayez dans un instant', 'unavailable');
      }
      if (!f) throw new RefusOutil('ce message ne porte aucun fichier reçu', 'not_found');
      // 🔴 Le type des OCTETS fait foi, jamais celui qu'annonce l'expéditeur (`lireMediaRecu` rend celui du message) : un
      // « .png » fait de HTML, rendu en bloc image, ferait refuser chaque tour suivant de la session de l'opérateur.
      const image = signatureImage(f.bytes);
      if (image === null || !MIMES_AFFICHABLES.has(image)) throw new RefusOutil(dansLaConsole, 'unsupported', { action: pageConsole });
      if (f.bytes.length > TAILLE_MAX_IMAGE_MCP) throw new RefusOutil(`image trop lourde pour être montrée ici : ${dansLaConsole}`, 'too_large', { action: pageConsole });
      return new BlocsMcp([{ type: 'image', data: f.bytes.toString('base64'), mimeType: image }]);
    },
  },
  {
    ...ficheOutilMcp('get_inbox_settings'),
    fonction: 'inbox',
    description: 'Who can take a conversation from the shared pool (agents_can_take: an agent can assign themself a '
      + 'conversation nobody has; never reassign one), and the handback delay (handback_seconds: how long scenarios and '
      + 'Meta\'s agent stay silent after a person takes over; 0: never automatically, null: the server default). The '
      + 'delay is shown in the console with the settings of Meta\'s agent (Business and Enterprise), not in a Pro workspace. '
      + 'With groups (Business and Enterprise): agents_can_reassign (an agent can hand a conversation assigned to them to '
      + 'the members and groups of their groups, or to anyone when in no group), managers_outside_groups (a manager can '
      + 'assign outside their groups), and what each role sees in the Inbox: agents_see (own: theirs; groups: theirs and '
      + 'their groups\'; colleagues: also their group colleagues\'; company: all) with agents_see_unassigned, managers_see '
      + '(groups: their groups and their colleagues\'; company: all) with managers_see_unassigned. Admins see everything. '
      + 'In Pro every member is an admin: they change nothing.',
    annotations: lecture('Read the inbox settings'),
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps, tenantId) {
      const [r, regles] = await Promise.all([deps.reglagesInbox.get(tenantId), deps.compte.equipe.groupes.reglesAffectation(tenantId)]);
      return { agents_can_take: r.agentsPeuventPrendre, handback_seconds: r.controlHandbackSeconds, ...reglesPourClaude(regles) };
    },
  },
  {
    ...ficheOutilMcp('update_inbox_settings'),
    fonction: 'inbox',
    description: 'Sets who can take a conversation from the shared pool (agents_can_take) and the handback delay '
      + '(handback_seconds: 0 to 604800, 0 for never automatically, null for the server default), as the settings screens '
      + 'do; and, with groups (Business and Enterprise only, refused in Pro), agents_can_reassign, managers_outside_groups, '
      + 'agents_see, agents_see_unassigned, managers_see and managers_see_unassigned (get_inbox_settings says what they '
      + 'mean). Only the fields provided change, what is omitted is not touched. Returns all the settings.',
    annotations: ecriture('Update the inbox settings', true, false),
    entree: {
      type: 'object',
      properties: {
        agents_can_take: { type: 'boolean', description: 'true: an agent can take a conversation nobody has.' },
        handback_seconds: { type: ['integer', 'null'], minimum: 0, maximum: MAX_REPRISE_S, description: 'Seconds; 0: never automatically; null: the server default.' },
        agents_can_reassign: { type: 'boolean', description: 'true: an agent can reassign a conversation assigned to them (Business and Enterprise).' },
        managers_outside_groups: { type: 'boolean', description: 'true: a manager can assign outside their groups (Business and Enterprise).' },
        agents_see: { type: 'string', enum: Object.keys(VUE_AGENTS), description: 'What agents see in the Inbox (Business and Enterprise).' },
        agents_see_unassigned: { type: 'boolean', description: 'true: agents also see the conversations assigned to nobody.' },
        managers_see: { type: 'string', enum: Object.keys(VUE_MANAGERS), description: 'What managers see in the Inbox (Business and Enterprise).' },
        managers_see_unassigned: { type: 'boolean', description: 'true: managers also see the conversations assigned to nobody.' },
      },
      additionalProperties: false,
    },
    ecran: () => LISTES.parametres,
    async executer(deps, tenantId, args, personne) {
      signataire(personne);
      const prendre = booleen(args, 'agents_can_take');
      const patch = reglesDeClaude(args);
      if (prendre === undefined && args.handback_seconds === undefined && Object.keys(patch).length === 0) {
        throw new RefusOutil('rien à changer : agents_can_take, handback_seconds, ou une règle des groupes (agents_can_reassign, '
          + 'managers_outside_groups, agents_see, agents_see_unassigned, managers_see, managers_see_unassigned)', 'invalid_args');
      }
      // Les règles des groupes n'ont de sens qu'avec eux : en Pro, le refus de l'offre, AVANT toute écriture.
      if (Object.keys(patch).length > 0 && !(await deps.offres.offreDe(tenantId)).droits.fonctions.has('groupes')) {
        const r = corpsRefusFonction('groupes');
        throw new RefusOutil(r.error, 'plan_required', { cause: r.code, action: r.upgradeUrl });
      }
      if (args.handback_seconds !== undefined) {
        const r = await reglerReprise(deps.reglagesInbox, tenantId, args.handback_seconds);
        if (!r.ok) throw new RefusOutil(r.erreur, 'invalid_args');
      }
      if (prendre !== undefined) await deps.reglagesInbox.setAgentsPeuventPrendre(tenantId, prendre);
      if (Object.keys(patch).length > 0) {
        const avant = await deps.compte.equipe.groupes.reglesAffectation(tenantId);
        const posees = await deps.compte.equipe.groupes.poserReglesAffectation(tenantId, patch);
        // La même trace que la route de la console (`settings.regles_affectation`, avant et après), en plus de celle de
        // toute écriture de Claude (`mcp.ecriture`) qui ne dit que l'outil : qui a ouvert la réaffectation ou la vue se retrouve.
        if (CLES_DES_REGLES.some((k) => avant[k] !== posees[k])) {
          await deps.journal(tenantId, { userId: personne?.userId ?? null, email: null }, 'settings.regles_affectation',
            { kind: 'tenant', id: tenantId }, { avant, apres: posees, via: 'mcp' });
        }
      }
      const [apres, regles] = await Promise.all([deps.reglagesInbox.get(tenantId), deps.compte.equipe.groupes.reglesAffectation(tenantId)]);
      return { agents_can_take: apres.agentsPeuventPrendre, handback_seconds: apres.controlHandbackSeconds, ...reglesPourClaude(regles) };
    },
  },
];
