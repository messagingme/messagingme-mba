import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { DepsMcp, OutilMcp, ProprieteEntree } from './outils';
import { RefusOutil } from './saisie';
import { journaliser } from '../lib/journal';
import { LISTES } from './ecran';
import { valeurOuRefus } from './saisie';
import { personneRequise } from './outils-agent';
import { boutonDuOui } from './bouton-du-oui';
import { proposer } from '../mise-en-ligne/mise-en-ligne';
import { journaliserDistantChannelsMe } from '../channels-me/journal';
import {
  REFUS_IDENTIFIANTS_CHAINE, REFUS_IDENTIFIANTS_REFUSES, basculerLienChaine, creerLienChaine, demanderActivationChaine,
  essayerIdentifiantsChaine, identifiantsChaine, lireConnexionChaine, lirePostChaine, listerLiensChaine, listerPostsChaine,
  type ChannelsMeRouteDeps, type RefusChaine,
} from '../http/channels-me';
import type { ConnexionPublique, MessageChannel, Organisation } from '../channels-me/types';
import { ChannelsMeApiError } from '../channels-me/client';
import { estUuid } from '../http/scope';

/**
 * LA CHAÎNE WHATSAPP DEPUIS CLAUDE (lot 7 du CSM virtuel, livraison 7.11, plan `docs/superpowers/plans/2026-12-08-csm-lot7-chaine.md`) :
 * le menu Chaîne de la console, piloté par Channels Me. Les MÊMES fonctions que ses routes (`src/http/channels-me.ts`) et
 * le MÊME objet (`depsChannelsMe`), sous les noms anglais du catalogue ; au nom d'une personne, comme les autres
 * intégrations. Décisions de Julien du 2026-12-08 : un post part AU OUI (`prepare_channel_post`, geste
 * `publication_chaine`), le bouton d'un lien s'allume et s'éteint EN DIRECT (`set_channel_link`).
 */
export type DepsChaineMcp = ChannelsMeRouteDeps;

const LIEN_ID: ProprieteEntree = { type: 'string', format: 'uuid', description: 'The id of a channel link (list_channel_links).' };

/** Un refus d'une fonction de la chaîne, avec la famille de son statut. */
function refusDeChaine(r: RefusChaine): RefusOutil {
  const code = r.statut === 404 ? 'not_found'
    : r.statut === 429 ? 'rate_limited'
      : r.statut === 409 ? 'conflict'
        : r.statut === 424 || r.statut === 422 ? 'unavailable'
          : 'invalid_args';
  return new RefusOutil(r.error, code, r.statut === 429 ? { reessayerDansS: 60 } : {});
}

/** La connexion, l'organisation et les chaînes, sous les noms de l'outil ; jamais un secret. */
function vueConnexion(connection: ConnexionPublique | null, organisation: Organisation | null, channels: readonly MessageChannel[]) {
  return {
    connected: connection !== null,
    connection: connection === null ? null : {
      organisation_id: connection.orgId, channel_id: connection.channelId, verified_at: connection.verifiedAt ?? null,
    },
    organisation: organisation === null ? null : { id: organisation.id ?? null, name: organisation.name ?? null },
    channels: channels.map((c) => ({ id: c.id ?? null, name: c.name ?? null, messages: c.messages_count ?? null })),
  };
}

/** Un texte facultatif d'un argument, refusé s'il n'en a pas la forme. */
function texteFacultatif(args: Record<string, unknown>, cle: string, maxi: number): string | undefined {
  const v = args[cle];
  if (v === undefined) return undefined;
  if (typeof v !== 'string' || v.length > maxi) throw new RefusOutil(`paramètre « ${cle} » : un texte de ${maxi} caractères au plus`, 'invalid_args');
  return v;
}

export const OUTILS_CHAINE: OutilMcp[] = [
  {
    ...ficheOutilMcp('get_channel_state'),
    fonction: 'chaines',
    description:
      'Reads the WhatsApp channel of the workspace, as the console Channel menu shows it: connected (Channels Me '
      + 'credentials are saved; they are never returned), the connection (organisation_id, channel_id, verified_at: when the '
      + 'credentials last worked), and, read live at Channels Me, the organisation and its channels (id, name, messages). '
      + 'remote says how that live read went: ok, not_configured, or unreachable (Channels Me did not answer: the saved '
      + 'connection is still shown, do not ask for the credentials again). A channel is set up by Messaging Me: without '
      + 'credentials, request_channel_activation asks for it.',
    annotations: { title: 'Read the WhatsApp channel', readOnlyHint: true, openWorldHint: true },
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps: DepsMcp, tenantId) {
      const r = await lireConnexionChaine(deps.chaine, tenantId);
      const DISTANT = { ok: 'ok', non_configuree: 'not_configured', injoignable: 'unreachable' } as const;
      return { ...vueConnexion(r.connection, r.organisation, r.channels), remote: DISTANT[r.distant] };
    },
  },
  {
    ...ficheOutilMcp('connect_channel'),
    fonction: 'chaines',
    description:
      'Saves the Channels Me credentials of the workspace\'s WhatsApp channel, as the console Channel menu does: '
      + 'organisation_id, channel_id, api_key and secret, all four (changing one means giving the four again). They are '
      + 'tried first with two reads at Channels Me, and kept only if they work, encrypted, then marked verified; a refusal '
      + 'saves nothing. They are never returned. A key pasted in the conversation stays in its history: say it once to '
      + 'the user. Returns the connection, the organisation and its channels.',
    annotations: { title: 'Connect the WhatsApp channel', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    entree: {
      type: 'object',
      properties: {
        organisation_id: { type: 'string', minLength: 1, maxLength: 200, description: 'The Channels Me organisation id.' },
        channel_id: { type: 'string', minLength: 1, maxLength: 200, description: 'The Channels Me channel id.' },
        api_key: { type: 'string', minLength: 1, maxLength: 500, description: 'The Channels Me API key.' },
        secret: { type: 'string', minLength: 1, maxLength: 500, description: 'The Channels Me secret.' },
      },
      required: ['organisation_id', 'channel_id', 'api_key', 'secret'],
      additionalProperties: false,
    },
    ecran: () => LISTES.chaine,
    async executer(deps: DepsMcp, tenantId, args, personne) {
      const cx = identifiantsChaine({ orgId: args.organisation_id, channelId: args.channel_id, apiKey: args.api_key, secret: args.secret });
      if (cx === null) throw new RefusOutil(REFUS_IDENTIFIANTS_CHAINE, 'invalid_args');
      let lu: Awaited<ReturnType<typeof essayerIdentifiantsChaine>>;
      try {
        lu = await essayerIdentifiantsChaine(deps.chaine.client, cx);
      } catch (err) {
        // Message fixe : le corps de la réponse du tiers ne se relaie jamais. Un fournisseur muet (réseau, 5xx) n'est pas
        // un refus des identifiants : Claude ne doit pas en redemander de justes.
        journaliserDistantChannelsMe(tenantId, 'connection_test', err);
        if (err instanceof ChannelsMeApiError && (err.status === 0 || err.status >= 500)) {
          throw new RefusOutil('Channels Me n’a pas répondu : rien n’est enregistré, réessayez dans un instant.', 'unavailable', { reessayerDansS: 30 });
        }
        throw new RefusOutil(REFUS_IDENTIFIANTS_REFUSES, 'invalid_args');
      }
      await deps.chaine.connexions.upsert(tenantId, cx);
      await deps.chaine.connexions.markVerified(tenantId);
      journaliser('info', 'mcp_chaine_reliee', { tenantId, userId: personne?.userId ?? null });
      return vueConnexion(await deps.chaine.connexions.get(tenantId), lu.organisation, lu.channels);
    },
  },
  {
    ...ficheOutilMcp('disconnect_channel'),
    fonction: 'chaines',
    description:
      'Disconnects the WhatsApp channel, as the Channel switch of the console Home does: the Channels Me credentials are '
      + 'forgotten, nothing else. The links and the posts already out keep their buttons, which go through the workspace\'s '
      + 'number and their automation, not through the channel. Posting again needs connect_channel. Replayable: already '
      + 'disconnected says disconnected false.',
    annotations: { title: 'Disconnect the WhatsApp channel', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    entree: { type: 'object', properties: {}, additionalProperties: false },
    ecran: () => LISTES.chaine,
    async executer(deps: DepsMcp, tenantId, _args, personne) {
      const supprimee = await deps.chaine.connexions.supprimer(tenantId);
      journaliser('info', 'mcp_chaine_debranchee', { tenantId, userId: personne?.userId ?? null, supprimee });
      return { disconnected: supprimee };
    },
  },
  {
    ...ficheOutilMcp('list_channel_links'),
    fonction: 'chaines',
    description:
      'The links of the WhatsApp channel, as the console Channel menu lists them. A link pairs a phrase with a scenario: '
      + 'the "Chat" button of a post opens WhatsApp with that phrase already written (prefilled_text, wa_me_url), and '
      + 'sending it starts the scenario (scenario_id, from start_block_id when set). button_on: the link\'s automation is on '
      + '(it is turned on when a post carrying it is published, at the administrator\'s click, or by set_channel_link). '
      + 'senders: how many people sent the '
      + 'button\'s message, all posts of the link together (null when it could not be measured; senders_partial true: '
      + 'counted on part of the messages only). A tap itself is never counted: it does not reach our servers.',
    annotations: { title: 'List the channel links', readOnlyHint: true, openWorldHint: false },
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps: DepsMcp, tenantId) {
      const [{ links, phone }, mesure] = await Promise.all([
        listerLiensChaine(deps.chaine, tenantId), deps.chaine.liens.conversationsParLien(tenantId),
      ]);
      const parLien = new Map(mesure.parLien.map((c) => [c.linkId, c.contacts]));
      return {
        phone,
        links: links.map((l) => ({
          id: l.id, phrase: l.phrase, prefilled_text: l.texteRempli, wa_me_url: l.waMeUrl, scenario_id: l.workflowId,
          start_block_id: l.startNodeId, button_on: l.enabled, max_per_hour: l.maxParHeure, created_at: l.createdAt,
          senders: parLien.get(l.id) ?? null,
        })),
        senders_partial: mesure.partiel,
      };
    },
  },
  {
    ...ficheOutilMcp('create_channel_link'),
    fonction: 'chaines',
    description:
      'Creates a link of the WhatsApp channel, as the console Channel menu does: a phrase paired with a scenario, whose '
      + 'button stays OFF until a post carrying it is published (prepare_channel_post with link_id, then the administrator\'s '
      + 'click; preparing alone turns nothing on) or set_channel_link turns it on. '
      + 'The phrase is what the subscriber sends by tapping "Chat": it must be readable, must not start with a stop word '
      + '(stop, arret, desabonner: every tap would unsubscribe), must not be a scenario test word, must neither contain '
      + 'nor be contained in the phrase of another link or of a WhatsApp widget, and must not already appear in received '
      + 'messages (it would start the scenario on ordinary conversations); each refusal says which. The workspace needs '
      + 'a WhatsApp number. max_per_hour caps how many times the scenario starts per hour.',
    annotations: { title: 'Create a channel link', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    entree: {
      type: 'object',
      properties: {
        scenario_id: { type: 'string', format: 'uuid', description: 'The scenario the button starts (list_scenarios).' },
        start_block_id: { type: 'string', minLength: 1, maxLength: 200, description: 'The block the scenario starts from (get_scenario); absent: its start.' },
        phrase: { type: 'string', minLength: 1, maxLength: 300, description: 'The phrase the subscriber sends by tapping the button, 300 characters.' },
        max_per_hour: { type: 'integer', minimum: 1, maximum: 100000, description: 'At most this many starts of the scenario per hour.' },
      },
      required: ['scenario_id', 'phrase'],
      additionalProperties: false,
    },
    ecran: () => LISTES.chaine,
    async executer(deps: DepsMcp, tenantId, args, personne) {
      const r = await creerLienChaine(deps.chaine, tenantId, {
        workflowId: args.scenario_id, startNodeId: args.start_block_id, phrase: args.phrase, maxParHeure: args.max_per_hour,
      });
      if (!r.ok) throw refusDeChaine(r);
      journaliser('info', 'mcp_chaine_lien_cree', { tenantId, userId: personne?.userId ?? null });
      const l = r.lien;
      return {
        link: {
          id: l.id, phrase: l.phrase, prefilled_text: l.texteRempli, wa_me_url: l.waMeUrl, scenario_id: l.workflowId,
          start_block_id: l.startNodeId, button_on: l.enabled, max_per_hour: l.maxParHeure,
        },
        next_step: 'prepare_channel_post with this link_id: the first post turns the button on',
      };
    },
  },
  {
    ...ficheOutilMcp('set_channel_link'),
    fonction: 'chaines',
    description:
      'Turns the "Chat" button of a channel link on or off, as the console Channel menu does: its automation, which starts '
      + 'the scenario when a subscriber sends the phrase. Off is reversible and preferred to anything else: a post already '
      + 'out circulates forever, and its button then starts nothing. On repairs a button left off after a post. Applies at '
      + 'once.',
    annotations: { title: 'Turn a channel link on or off', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    entree: {
      type: 'object',
      properties: {
        link_id: LIEN_ID,
        active: { type: 'boolean', description: 'true turns the button on, false turns it off.' },
      },
      required: ['link_id', 'active'],
      additionalProperties: false,
    },
    ecran: () => LISTES.chaine,
    async executer(deps: DepsMcp, tenantId, args, personne) {
      const id = args.link_id;
      if (typeof id !== 'string' || !estUuid(id)) throw new RefusOutil('paramètre « link_id » : l’identifiant d’un lien de chaîne (list_channel_links)', 'invalid_args');
      if (typeof args.active !== 'boolean') throw new RefusOutil('paramètre « active » requis : true ou false', 'invalid_args');
      const r = await basculerLienChaine(deps.chaine, tenantId, id, args.active);
      if (!r.ok) throw refusDeChaine(r);
      journaliser('info', 'mcp_chaine_lien_bascule', { tenantId, userId: personne?.userId ?? null, active: args.active });
      return { link_id: id, button_on: args.active };
    },
  },
  {
    ...ficheOutilMcp('list_channel_posts'),
    fonction: 'chaines',
    description:
      'The posts published on the WhatsApp channel from the workspace, most recent first, as the console Channel menu '
      + 'lists them: the link of their button (link_id) and, read live at Channels Me, their text, status and publication '
      + 'date (null when it could not be read). remote: ok, not_configured or unreachable.',
    annotations: { title: 'List the channel posts', readOnlyHint: true, openWorldHint: true },
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps: DepsMcp, tenantId) {
      const r = await listerPostsChaine(deps.chaine, tenantId);
      const DISTANT = { ok: 'ok', non_configuree: 'not_configured', injoignable: 'unreachable' } as const;
      return {
        posts: r.posts.map((p) => ({
          id: p.id, message_id: p.cmMessageId, link_id: p.linkId, created_at: p.createdAt,
          text: p.message?.text ?? null, status: p.message?.status ?? null, published_at: p.message?.published_at ?? null,
        })),
        remote: DISTANT[r.distant],
      };
    },
  },
  {
    ...ficheOutilMcp('prepare_channel_post'),
    fonction: 'chaines',
    description:
      'Prepares a post for the WhatsApp channel, as the console Channel menu writes it: text (4096 characters; WhatsApp '
      + 'formatting *bold*, _italic_, ~strikethrough~ is sent as is), image_url (a public https address, optional) and '
      + 'link_id (optional: its "Chat" button, whose wa.me link is added under the text; the link\'s scenario must have a '
      + 'published version). The post goes to EVERY subscriber of the channel and cannot be taken back: nothing leaves '
      + 'before an administrator clicks the button of go_live in the console (the person clicks it, never you). Show the summary '
      + '(the exact text that will go out), then give the link. At the click, the post is published and its link\'s '
      + 'button turned on. A click resumed after an outage first re-reads the channel: a post already there is not posted '
      + 'again (its button and its trace are repaired). If Channels Me did not answer in time, nothing is retried: check '
      + 'the channel itself (in WhatsApp, or at Channels Me) before preparing again. Preparing the same post again, before '
      + 'the click, gives the same button.',
    annotations: { title: 'Prepare a channel post', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    entree: {
      type: 'object',
      properties: {
        text: { type: 'string', minLength: 1, maxLength: 4096, description: 'The text of the post.' },
        image_url: { type: 'string', maxLength: 2000, description: 'A public https address of the image, optional.' },
        link_id: LIEN_ID,
      },
      required: ['text'],
      additionalProperties: false,
    },
    ecran: () => LISTES.chaine,
    async executer(deps: DepsMcp, tenantId, args, personne) {
      const p = personneRequise(personne);
      const lu = lirePostChaine({ text: args.text, mediaUrl: args.image_url, linkId: args.link_id });
      if (!lu.ok) throw refusDeChaine(lu);
      const { text, mediaUrl, linkId } = lu.post;
      const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, p, [{
        type: 'publication_chaine', texte: text, media: mediaUrl ?? null, lien: linkId ?? null,
      }]));
      return { recapitulatif: oui.recapitulatif, go_live: boutonDuOui(oui) };
    },
  },
  {
    ...ficheOutilMcp('request_channel_activation'),
    fonction: 'chaines',
    description:
      'Asks the Messaging Me team to set up the WhatsApp channel of the workspace, as the console Channel menu does: the '
      + 'team is notified with the optional message (2000 characters), and comes back to the user. Three requests per '
      + 'minute at most, the console included.',
    annotations: { title: 'Request a WhatsApp channel', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    entree: {
      type: 'object',
      properties: { message: { type: 'string', maxLength: 2000, description: 'A message for the team, optional.' } },
      additionalProperties: false,
    },
    ecran: () => LISTES.chaine,
    async executer(deps: DepsMcp, tenantId, args, personne) {
      const p = personneRequise(personne);
      const message = texteFacultatif(args, 'message', 2000);
      const r = await demanderActivationChaine(deps.chaine, tenantId, p.userId, p.userId, message === undefined ? {} : { message });
      if (!r.ok) throw refusDeChaine(r);
      journaliser('info', 'mcp_chaine_activation_demandee', { tenantId, userId: p.userId });
      return { requested: true };
    },
  },
];
