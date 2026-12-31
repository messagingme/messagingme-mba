import { z } from 'zod';
import { NIVEAUX_RISQUE, RAISONS_RISQUE } from '../../engagement/risque';
import type { TypeEvenement } from '../../evenements/types';
import type { EvenementOpenapi } from './document';

/**
 * CE QUE NOS WEBHOOKS SORTANTS ENVOIENT, en Zod, pour la section `webhooks` du contrat OpenAPI (lot 16). Le serveur
 * construit ces données en `Record<string, unknown>` (`donneesDuSignal`, `donneesStatutModele`, `besoin-reponse.ts`) :
 * il n'y a pas de type à comparer au typage, donc `tests/openapi.test.ts` fait passer dans chaque schéma ce que les
 * VRAIS constructeurs produisent, et tient ses clés égales à `CHAMPS_DU_TYPE`.
 */

const date = z.string().describe('ISO 8601 date-time');

/** L'enveloppe (`Enveloppe`, `src/evenements/types.ts`) ; `type` et `data` sont précisés par événement. */
export const enveloppeEvenement = z.object({
  id: z.string().describe('evt_ followed by 32 hex characters; stable across retries and replays. Also sent in webhook-id.'),
  type: z.string(),
  created_at: date,
  workspace_id: z.string().describe('The workspace (tenant) ID.'),
  data: z.record(z.string(), z.unknown()),
});

const contactPublic = z.object({
  id: z.string(),
  phone: z.string().nullable(),
  name: z.string().nullable(),
  external_id: z.string().nullable(),
  opted_out: z.object({ whatsapp: z.boolean(), rcs: z.boolean() }),
  /** Ouvre l'Inbox de la console sur la conversation du contact, dans cet espace ; `null` sans conversation. */
  conversation_url: z.string().nullable(),
});
const canal = z.enum(['whatsapp', 'rcs']);
const niveau = z.enum(NIVEAUX_RISQUE);
const statutMessage = z.object({
  contact: contactPublic, channel: canal, message_id: z.string().nullable(), origin: z.string().nullable(), send_id: z.string().nullable(),
});

/** Le contenu de chaque type, et sa phrase. `Record<TypeEvenement, …>` : un type ajouté au serveur ne compile pas ici. */
const DONNEES: Readonly<Record<TypeEvenement, { resume: string; donnees: z.ZodObject; destinataires?: string }>> = {
  'message.received': {
    resume: 'A contact sent a message (WhatsApp or RCS).',
    donnees: z.object({
      contact: contactPublic, channel: canal, message_id: z.string().nullable(), message_type: z.string().nullable(),
      text: z.string().nullable(), transcription: z.string().nullable(), button: z.string().nullable(),
      referral: z.object({
        source_id: z.string().describe('The Meta ID of the ad or post.'),
        source_type: z.string().nullable().describe('ad or post.'),
        source_url: z.string().nullable(),
        headline: z.string().nullable(),
        ctwa_clid: z.string().nullable().describe('Meta’s click ID, null when Meta does not send it.'),
      }).nullable().describe('The Click-to-WhatsApp ad this message comes from, on the first message after the click only. From the Solo plan; always null on Free.'),
    }),
  },
  'message.sent_from_phone': {
    resume: 'Someone on your side replied from the WhatsApp Business app on their phone (numbers kept in the app, also called coexistence). The app’s automatic greeting and away messages come in the same form. From the Solo plan; subscribe to it explicitly.',
    donnees: z.object({
      contact: contactPublic, conversation_id: z.string().nullable(), channel: z.literal('whatsapp'), message_id: z.string(),
      message_type: z.string().describe('Meta’s message type: text, image, audio, document…'),
      text: z.string().nullable().describe('The text, or the caption of a media; null otherwise. The media itself is not sent.'),
    }),
  },
  'message.delivered': { resume: 'A message we sent was delivered.', donnees: statutMessage },
  'message.read': { resume: 'A message we sent was read.', donnees: statutMessage },
  'message.failed': {
    resume: 'A message we sent failed.',
    donnees: statutMessage.extend({ reason: z.string().nullable(), meta_code: z.number().nullable() }),
  },
  'link.clicked': {
    resume: 'A contact clicked a tracked link.',
    donnees: z.object({ contact: contactPublic, link: z.string(), template: z.string().nullable(), destination: z.string().nullable() }),
  },
  'contact.opted_out': {
    resume: 'A contact opted out (STOP).',
    donnees: z.object({ contact: contactPublic, channel: canal.nullable(), source: z.string().nullable() }),
  },
  'conversation.analyzed': {
    resume: 'A conversation was analyzed (intent, sentiment, satisfaction, urgency).',
    donnees: z.object({
      contact: contactPublic, conversation_id: z.string().nullable(), intent: z.string(), sentiment: z.string(),
      satisfaction: z.number().nullable(), urgency: z.number().nullable(), resolved: z.boolean(), topic: z.string(),
      action_suggestion: z.string(), handled_by: z.string(), exchanges_count: z.number(), summary: z.string().nullable(),
    }),
  },
  'contact.risk_changed': {
    resume: 'A contact’s disengagement risk level changed.',
    donnees: z.object({
      contact: contactPublic, level: niveau, previous_level: niveau.nullable(), score: z.number().nullable(),
      reasons: z.array(z.enum(RAISONS_RISQUE)),
    }),
  },
  'template.status_changed': {
    resume: 'Meta approved, rejected, paused or disabled one of your templates.',
    donnees: z.object({
      template: z.object({ id: z.string(), name: z.string(), language: z.string() }),
      status: z.string().describe('Meta’s event, lowercase: approved, rejected, paused, disabled…'),
      reason: z.string().nullable(),
    }),
  },
  'agent.action': {
    resume: 'An AI agent triggered one of your actions during a conversation (once a day per contact and action).',
    donnees: z.object({
      contact: contactPublic.nullable(),
      conversation_id: z.string(),
      agent: z.object({ id: z.string() }),
      action: z.object({ id: z.string().describe('The action’s ID: stable when the action is renamed.'), name: z.string() }),
      fields: z.record(z.string(), z.union([z.string(), z.number()]))
        .describe('The fields the agent collected, by code; a field the contact did not give is absent. Dates are YYYY-MM-DD.'),
      channel: z.literal('whatsapp'),
    }),
  },
  'conversation.needs_reply': {
    resume: 'Your application should reply.',
    destinataires: 'Sent only to the endpoint designated as the responder (the workspace answers through your application), whether or not it subscribed to this type.',
    donnees: z.object({
      contact: contactPublic.nullable(), conversation_id: z.string().nullable(), channel: z.literal('whatsapp'),
      message_id: z.string().nullable(), message_type: z.string().nullable(), text: z.string().nullable(),
      transcription: z.string().nullable(),
      form_response: z.record(z.string(), z.unknown()).nullable().describe('The answers of a WhatsApp Flow the contact just submitted (the payload of its final action), or null for any other message. Read from the stored reply, capped at 2,000 characters: a longer reply comes back null. Typed by the contact: validate it before use.'),
      reply_with: z.object({ method: z.literal('POST'), path: z.literal('/v1/messages/whatsapp') }),
    }),
  },
  test: {
    resume: 'A test event.',
    destinataires: 'Sent only by POST /v1/webhooks/{webhookId}/test, to that endpoint.',
    donnees: z.object({ message: z.string() }),
  },
};

export const EVENEMENTS_OPENAPI: readonly EvenementOpenapi[] = (Object.keys(DONNEES) as TypeEvenement[])
  .map((type) => {
    const d = DONNEES[type];
    return { type, resume: d.resume, donnees: d.donnees, ...(d.destinataires !== undefined ? { destinataires: d.destinataires } : {}) };
  });

/** Le schéma des données d'un type, pour les tests. */
export function donneesDe(type: TypeEvenement): z.ZodObject {
  return DONNEES[type].donnees;
}
