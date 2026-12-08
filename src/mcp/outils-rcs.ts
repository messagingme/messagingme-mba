import { z } from 'zod';
import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import { RCS_TEXTE_MAX } from '../../web/lib/partage/rcs';
import { makeJournal } from '../audit/journal';
import { activerCanalRcs, type RcsChannelRouteDeps } from '../http/rcs-channel';
import type { RcsMessageRouteDeps } from '../http/rcs-messages';
import { journaliser } from '../lib/journal';
import type { RcsMessage } from '../rcs/message-store.pg';
import { rcsOutboundSchema } from '../rcs/schema';
import { LISTES } from './ecran';
import type { AnnotationsMcp, DepsMcp, OutilMcp, ProprieteEntree } from './outils';
import { RefusOutil } from './saisie';

/**
 * LE RCS DEPUIS CLAUDE (lot 7 du CSM virtuel, livraison 7.6, plan `docs/superpowers/plans/2026-12-08-csm-lot7-rcs.md`) :
 * le canal de l'espace et sa bibliothèque de messages, par les MÊMES objets que l'Accueil et la page Messages RCS
 * (`src/http/rcs-channel.ts`, `src/http/rcs-messages.ts`), sous les noms anglais du catalogue. L'Entreprise seule
 * (fonction `rcs`), comme les routes.
 *
 * 🔴 LA CLÉ DU FOURNISSEUR (smsmode) suit la règle de `connect_klaviyo` : essayée avant d'être gardée, chiffrée, jamais
 * rendue ni écrite dans un journal. 🔴 La déconnexion part directement, comme le bouton de la console : le oui d'un admin
 * garde ce qui publie et ce qui envoie, et couper un canal n'est ni l'un ni l'autre.
 * Supprimer un message de la bibliothèque ne casse aucun parcours : le bloc RCS d'un scénario garde sa propre copie
 * (`rcsOutboundOf`, `src/workflow/executor.ts`), et aucune campagne n'y pointe.
 */

/** Ce que l'outil reçoit des routes : les MÊMES objets, passés entiers (leurs méthodes lisent `this`). */
export interface DepsRcsMcp {
  canal: RcsChannelRouteDeps;
  messages: RcsMessageRouteDeps;
}

const lecture = (title: string): AnnotationsMcp => ({ title, readOnlyHint: true, openWorldHint: false });

/** Le nom d'un message de la bibliothèque, comme la route le lit (`lireNom`) : non vide, 120 caractères. */
export const NOM_MESSAGE_RCS_MAX = 120;
const MOTIF_UUID = (z.toJSONSchema(z.string().uuid()) as { pattern?: string }).pattern;
const ID_MESSAGE: ProprieteEntree = {
  type: 'string', format: 'uuid', ...(MOTIF_UUID ? { pattern: MOTIF_UUID } : {}),
  description: 'The id of a message of the library (list_rcs_messages).',
};

/*
 * 🔴 LE CONTENU ANNONCÉ porte chaque borne que `rcsOutboundSchema` applique (`tests/mcp-rcs.test.ts` les compare par
 * `z.toJSONSchema`, comme le format des modèles) ; la règle d'une carte (un titre ou une image) se dit en mots.
 */
const LIBELLE: ProprieteEntree = { type: 'string', minLength: 1, maxLength: 25, description: 'The button label, 25 characters.' };
const POSTBACK: ProprieteEntree = {
  type: 'string', minLength: 1,
  description: 'Any non-empty text (the label itself will do): a reply button is renumbered at sending, so a click follows its branch.',
};
const forme = (kind: string, description: string): ProprieteEntree => ({ type: 'string', enum: [kind], description });
/** Une date de bouton Agenda : `DATE_BOUTON_RE`, ou une variable `{{champ}}` résolue par contact. */
const DATE_AGENDA: ProprieteEntree = {
  type: 'string', minLength: 1,
  description: 'A local date and time, 2026-09-01T10:00 or 2026-09-01T10:00:00 (no time zone), or a contact field {{field_key}} '
    + 'read for each contact (a button whose value is not a date is dropped at sending).',
};
const BOUTON: Omit<ProprieteEntree, 'description'> = {
  type: 'object',
  oneOf: [
    { type: 'object', required: ['kind', 'text', 'postbackData'], additionalProperties: false, properties: {
      kind: forme('reply', 'reply: a quick reply, whose click the conversation receives.'), text: LIBELLE, postbackData: POSTBACK,
    } },
    { type: 'object', required: ['kind', 'text', 'url', 'postbackData'], additionalProperties: false, properties: {
      kind: forme('openUrl', 'openUrl: opens a web address.'), text: LIBELLE,
      url: { type: 'string', format: 'uri', description: 'The address it opens, written in full (https://...).' }, postbackData: POSTBACK,
    } },
    { type: 'object', required: ['kind', 'text', 'phoneNumber', 'postbackData'], additionalProperties: false, properties: {
      kind: forme('dial', 'dial: calls a number.'), text: LIBELLE,
      phoneNumber: { type: 'string', minLength: 1, description: 'The number it calls, international format (+33...).' }, postbackData: POSTBACK,
    } },
    { type: 'object', required: ['kind', 'text', 'postbackData', 'title', 'startAt', 'endAt'], additionalProperties: false, properties: {
      kind: forme('calendar', 'calendar: adds an event to the contact\'s calendar.'), text: LIBELLE, postbackData: POSTBACK,
      title: { type: 'string', minLength: 1, maxLength: 100, description: 'The event title, 100 characters.' },
      description: { type: 'string', maxLength: 500, description: 'The event description, 500 characters.' },
      startAt: DATE_AGENDA, endAt: DATE_AGENDA,
    } },
    { type: 'object', required: ['kind', 'text', 'postbackData', 'latitude', 'longitude'], additionalProperties: false, properties: {
      kind: forme('showLocation', 'showLocation: shows a place on a map.'), text: LIBELLE, postbackData: POSTBACK,
      latitude: { type: 'number', minimum: -90, maximum: 90, description: 'Its latitude.' },
      longitude: { type: 'number', minimum: -180, maximum: 180, description: 'Its longitude.' },
      label: { type: 'string', maxLength: 100, description: 'The name of the place, 100 characters.' },
    } },
    { type: 'object', required: ['kind', 'text', 'postbackData'], additionalProperties: false, properties: {
      kind: forme('requestLocation', 'requestLocation: asks the contact to share their location.'), text: LIBELLE, postbackData: POSTBACK,
    } },
  ],
};
const boutons = (max: number, ou: string): ProprieteEntree => ({ type: 'array', maxItems: max, items: BOUTON, description: `${ou}, ${max} at most.` });
const CARTE: Omit<ProprieteEntree, 'description'> = {
  type: 'object', additionalProperties: false,
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 200, description: 'The card title, 200 characters. A card has a title or an image, or both.' },
    description: { type: 'string', maxLength: 2000, description: 'The card text, 2000 characters.' },
    mediaUrl: { type: 'string', format: 'uri', maxLength: 255, description: 'The address of its image (https://..., 255 characters).' },
    mediaHeight: { type: 'string', enum: ['SHORT', 'MEDIUM', 'TALL'], description: 'The image height: SHORT, MEDIUM (2:1, the default) or TALL (16:9).' },
    suggestions: boutons(4, 'Full-width buttons that stay in the card'),
  },
};
export const CONTENU_RCS: ProprieteEntree = {
  type: 'object',
  description: 'The RCS message, in one of three forms named by kind. A text: { "kind": "text", "text", "suggestions"? }; a card '
    + '(image and/or title, with its text and buttons): { "kind": "card", "card", "suggestions"? }; a carousel of 2 to 10 cards: '
    + '{ "kind": "carousel", "cards" }. "suggestions" under a text or a card are chips that disappear once the conversation moves on.',
  oneOf: [
    { type: 'object', required: ['kind', 'text'], additionalProperties: false, properties: {
      kind: forme('text', 'text: a text message.'),
      text: { type: 'string', minLength: 1, maxLength: RCS_TEXTE_MAX, description: `The text, ${RCS_TEXTE_MAX} characters.` },
      suggestions: boutons(11, 'Chips under the message'),
    } },
    { type: 'object', required: ['kind', 'card'], additionalProperties: false, properties: {
      kind: forme('card', 'card: a rich card.'),
      card: { ...CARTE, description: 'The card: a title or an image (mediaUrl) at least.' },
      suggestions: boutons(11, 'Chips under the card'),
    } },
    { type: 'object', required: ['kind', 'cards'], additionalProperties: false, properties: {
      kind: forme('carousel', 'carousel: cards side by side.'),
      cards: { type: 'array', minItems: 2, maxItems: 10, items: CARTE, description: 'The cards, 2 to 10, each with a title or an image.' },
    } },
  ],
};

const NOM: ProprieteEntree = {
  type: 'string', minLength: 1, maxLength: NOM_MESSAGE_RCS_MAX, description: `The name of the message in the library, ${NOM_MESSAGE_RCS_MAX} characters.`,
};

/** Le nom lu comme la route le lit : rogné, non vide, borné. */
function lireNom(brut: unknown): string {
  const nom = typeof brut === 'string' ? brut.trim() : '';
  if (nom === '' || nom.length > NOM_MESSAGE_RCS_MAX) {
    throw new RefusOutil(`paramètre « name » : un nom non vide, ${NOM_MESSAGE_RCS_MAX} caractères au plus`, 'invalid_args');
  }
  return nom;
}

/** Le contenu jugé par le schéma de la bibliothèque ; la première faute dite avec son chemin. */
function lireContenu(brut: unknown) {
  const lu = rcsOutboundSchema.safeParse(brut);
  if (lu.success) return lu.data;
  const faute = lu.error.issues[0];
  const chemin = ['content', ...(faute?.path ?? []).map(String)].join('.');
  throw new RefusOutil(`paramètre « ${chemin} » : ${faute?.message ?? 'forme refusée'}`, 'invalid_args');
}

function lireId(brut: unknown): string {
  if (typeof brut !== 'string' || !MOTIF_UUID || !new RegExp(MOTIF_UUID).test(brut)) {
    throw new RefusOutil('paramètre « id » : l’identifiant d’un message de la bibliothèque (list_rcs_messages)', 'invalid_args');
  }
  return brut;
}

/** Un message de la bibliothèque, sous les noms de l'outil ; un contenu devenu illisible le dit au lieu de passer pour bon. */
const versMessage = (m: RcsMessage) => ({
  id: m.id, name: m.name, content: m.content, ...(m.content === null ? { content_unreadable: true } : {}),
  created_at: m.createdAt, updated_at: m.updatedAt,
});

const INTROUVABLE = 'message RCS introuvable dans la bibliothèque de cet espace (list_rcs_messages)';

/**
 * Un nom déjà pris dans la bibliothèque (`rcs_messages_tenant_name`, unique parmi les messages vivants de l'espace) : un
 * refus lisible, jamais « échec interne », que Claude réessaierait en boucle (relecture de la 7.6).
 */
async function sansDoublon<R>(nom: string, ecrire: () => Promise<R>): Promise<R> {
  try {
    return await ecrire();
  } catch (err) {
    if ((err as { code?: string } | null)?.code === '23505') {
      throw new RefusOutil(`un message de la bibliothèque s’appelle déjà « ${nom} » : choisissez un autre nom (list_rcs_messages)`, 'conflict');
    }
    throw err;
  }
}

export const OUTILS_RCS: OutilMcp[] = [
  {
    ...ficheOutilMcp('get_rcs_channel'),
    fonction: 'rcs',
    description:
      'Whether the RCS channel of the workspace is connected (never its key), and when connected: the agent the recipients '
      + 'see (display_name, brand_name), its id at the provider, its status and when it was last checked. The channel is '
      + 'connected with connect_rcs_channel, on the Enterprise plan.',
    annotations: lecture('Read the RCS channel'),
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps: DepsMcp, tenantId) {
      const etat = await deps.rcs.canal.agents.etatPour(tenantId);
      return {
        connected: etat !== null,
        channel: etat === null ? null : {
          agent_id: etat.agentId, brand_name: etat.brandName, display_name: etat.displayName, status: etat.status, checked_at: etat.checkedAt,
        },
      };
    },
  },
  {
    ...ficheOutilMcp('connect_rcs_channel'),
    fonction: 'rcs',
    description:
      'Connects the RCS channel of the workspace, or replaces its key, with the API key of the RCS channel the person got '
      + 'from the RCS provider (smsmode: one key per channel; the key of an SMS channel is refused). The key is tried with '
      + 'the provider before it is kept, encrypted, and is never returned; a refusal says why (key refused, no RCS channel '
      + 'behind it, provider unreachable) and changes nothing. Returns what the key opens: the channel name, the agent name '
      + 'the recipients see, its flow and its daily and monthly limits. RCS sends (campaigns, the RCS block of a scenario, '
      + 'the Inbox) then go through it.',
    annotations: { title: 'Connect the RCS channel', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    entree: {
      type: 'object',
      properties: {
        api_key: { type: 'string', minLength: 1, maxLength: 500, description: 'The API key of the RCS channel, as the provider gives it.' },
      },
      required: ['api_key'],
      additionalProperties: false,
    },
    ecran: () => LISTES.accueil,
    async executer(deps: DepsMcp, tenantId, args, personne) {
      if (typeof args.api_key !== 'string' || args.api_key.trim() === '' || args.api_key.length > 500) {
        throw new RefusOutil('paramètre « api_key » : la clé d’API du canal RCS, telle que le fournisseur la donne', 'invalid_args');
      }
      const r = await activerCanalRcs(deps.rcs.canal, tenantId, args.api_key);
      if (!r.ok) {
        journaliser('warn', 'mcp_rcs_cle_refusee', { tenantId, raison: r.reason });
        throw new RefusOutil(`clé refusée : ${r.detail}`, r.reason === 'unreachable' ? 'unavailable' : 'invalid_args', { cause: r.reason });
      }
      await makeJournal(deps.rcs.canal.audit)(tenantId, { auth: personne ? { userId: personne.userId } : undefined }, 'rcs.canal_active', { kind: 'canal_rcs', id: tenantId });
      journaliser('info', 'mcp_rcs_canal_active', { tenantId, userId: personne?.userId ?? null });
      const c = r.channel;
      return {
        connected: true,
        channel: {
          name: c.name, agent_name: c.agentName, flow: c.flow,
          daily_limit: c.dailyLimit, daily_used: c.dailyUsed, monthly_limit: c.monthlyLimit, monthly_used: c.monthlyUsed,
        },
      };
    },
  },
  {
    ...ficheOutilMcp('disconnect_rcs_channel'),
    fonction: 'rcs',
    description:
      'Disconnects the RCS channel of the workspace, at once, as the button of the console: its key is forgotten and no RCS '
      + 'message goes out anymore (an RCS campaign, the RCS block of a scenario, which then takes its "unreachable" branch, '
      + 'the Inbox). The saved messages stay in the library. connect_rcs_channel connects it again.',
    annotations: { title: 'Disconnect the RCS channel', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    entree: { type: 'object', properties: {}, additionalProperties: false },
    ecran: () => LISTES.accueil,
    async executer(deps: DepsMcp, tenantId, _args, personne) {
      const etait = await deps.rcs.canal.agents.desactiver(tenantId);
      if (etait) {
        await makeJournal(deps.rcs.canal.audit)(tenantId, { auth: personne ? { userId: personne.userId } : undefined }, 'rcs.canal_desactive', { kind: 'canal_rcs', id: tenantId });
      }
      journaliser('info', 'mcp_rcs_canal_desactive', { tenantId, userId: personne?.userId ?? null, etait });
      return { disconnected: true, was_connected: etait };
    },
  },
  {
    ...ficheOutilMcp('list_rcs_messages'),
    fonction: 'rcs',
    description:
      'The RCS messages saved in the library of the workspace (the console Messages RCS page): id, name, content (a text, a '
      + 'card or a carousel, as create_rcs_message takes it) and dates. content_unreadable true: a stored content whose form '
      + 'is no longer accepted, to write again. Campaigns and the Inbox pick their RCS message here.',
    annotations: lecture('List the saved RCS messages'),
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps: DepsMcp, tenantId) {
      const messages = await deps.rcs.messages.list(tenantId);
      return { messages: messages.map(versMessage) };
    },
  },
  {
    ...ficheOutilMcp('create_rcs_message'),
    fonction: 'rcs',
    description:
      'Saves an RCS message in the library of the workspace, as the console Messages RCS page: a text, a rich card or a '
      + 'carousel, with buttons. Nothing is sent: campaigns and the Inbox pick it afterwards. Returns it with its id.',
    annotations: { title: 'Save an RCS message', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    entree: { type: 'object', properties: { name: NOM, content: CONTENU_RCS }, required: ['name', 'content'], additionalProperties: false },
    ecran: () => LISTES.messagesRcs,
    async executer(deps: DepsMcp, tenantId, args) {
      const nom = lireNom(args.name);
      const contenu = lireContenu(args.content);
      return { message: versMessage(await sansDoublon(nom, () => deps.rcs.messages.create(tenantId, nom, contenu))) };
    },
  },
  {
    ...ficheOutilMcp('update_rcs_message'),
    fonction: 'rcs',
    description:
      'Replaces the name and the content of an RCS message of the library, both given in full. A scenario keeps its own copy '
      + 'of a message: it does not change.',
    annotations: { title: 'Update an RCS message', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    entree: { type: 'object', properties: { id: ID_MESSAGE, name: NOM, content: CONTENU_RCS }, required: ['id', 'name', 'content'], additionalProperties: false },
    ecran: () => LISTES.messagesRcs,
    async executer(deps: DepsMcp, tenantId, args) {
      const id = lireId(args.id);
      const nom = lireNom(args.name);
      const contenu = lireContenu(args.content);
      if (!(await sansDoublon(nom, () => deps.rcs.messages.update(tenantId, id, nom, contenu)))) throw new RefusOutil(INTROUVABLE, 'not_found');
      return { updated: true, id };
    },
  },
  {
    ...ficheOutilMcp('delete_rcs_message'),
    fonction: 'rcs',
    description:
      'Deletes an RCS message from the library. A scenario keeps its own copy of a message, and no campaign points to the '
      + 'library: nothing already set up stops.',
    annotations: { title: 'Delete an RCS message', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    entree: { type: 'object', properties: { id: ID_MESSAGE }, required: ['id'], additionalProperties: false },
    ecran: () => LISTES.messagesRcs,
    async executer(deps: DepsMcp, tenantId, args) {
      const id = lireId(args.id);
      if (!(await deps.rcs.messages.remove(tenantId, id))) throw new RefusOutil(INTROUVABLE, 'not_found');
      return { deleted: true, id };
    },
  },
];
