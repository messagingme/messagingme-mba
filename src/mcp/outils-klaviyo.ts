import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { DepsMcp, OutilMcp } from './outils';
import { RefusOutil, refusDuCoeur, refusDuPlafond } from './saisie';
import { journaliser } from '../lib/journal';
import { BORNES_SEGMENTS, MOTIF_ID_KLAVIYO } from '../../web/lib/partage/segments';
import {
  brancherKlaviyo, debrancherKlaviyo, lireKlaviyo, suivreSegmentsKlaviyo, synchroniserKlaviyo, type IntegrationKlaviyoVue,
} from '../klaviyo/synchro';
import { LISTES } from './ecran';

/**
 * L'INTÉGRATION KLAVIYO DEPUIS CLAUDE (lot B, livraison B2) : les MÊMES fonctions que Tools > Intégrations > Klaviyo
 * (`src/klaviyo/synchro.ts`, `src/http/klaviyo.ts`), sous les noms anglais du catalogue. Pro et au-delà (fonction
 * `console`), comme les routes ; au nom d'une personne, comme le connecteur Shopify. Le serveur MCP écrit l'audit de
 * chaque écriture réussie.
 *
 * 🔴 LA CLÉ PRIVÉE ne revient jamais dans une réponse ni dans un journal ; essayée chez Klaviyo avant d'être gardée, chiffrée.
 * 🔴 L'ATTESTATION (`profiles_consent_attested`) ne se donne que si le marchand l'a confirmée lui-même dans la conversation :
 * sans elle, le branchement est refusé (la synchronisation crée des fiches consentantes sur sa foi).
 */

/** La vue sous les noms de l'outil ; la clé n'y est jamais. */
export function versEtatKlaviyo(v: IntegrationKlaviyoVue) {
  return {
    connected: v.branchee,
    key_refused: v.etat === 'cle_refusee',
    connected_at: v.brancheeLe,
    consent_attested: v.attestation === null ? null : { at: v.attestation.le, by: v.attestation.email },
    sync: {
      synced_at: v.synchro.synchroLe,
      syncing: v.synchro.enCours,
      refused: v.synchro.refus === null ? null : { reason: v.synchro.refus.code, message: v.synchro.refus.message },
      profiles_read: v.synchro.profilsLus,
      records_created: v.synchro.fichesCreees,
    },
    segments: {
      max_followed: v.segmentsMax,
      list: v.segments.map((s) => ({
        id: s.segmentId, name: s.nom, followed: s.suivi, gone: s.absent, read_at: s.luLe, partial: s.partiel,
        profiles: s.membres, records: s.fiches, without_mobile: s.sansMobile, beyond_plan_limit: s.horsLimite,
      })),
    },
  };
}

/** Ce qui reste à faire, dit à Claude d'après l'état. */
function suite(v: IntegrationKlaviyoVue): string | null {
  if (!v.branchee) return 'connect_klaviyo with the merchant\'s private key, once they confirmed the consent of their profiles';
  if (v.etat === 'cle_refusee') return 'connect_klaviyo with a new private key (Segments and Profiles read access)';
  if (!v.segments.some((s) => s.suivi && !s.absent)) return 'sync_klaviyo_segments with segments, the ids to follow';
  return null;
}

export const OUTILS_KLAVIYO: OutilMcp[] = [
  {
    ...ficheOutilMcp('get_klaviyo_state'),
    fonction: 'console',
    description:
      'Tells whether Klaviyo is connected to the workspace (never the key), whether Klaviyo refused the key, who attested the '
      + 'consent of the profiles and when, the state of the last sync (date, running, refusal, profiles read, records '
      + 'created), and the segments of the Klaviyo account: id, name, followed, gone (deleted in Klaviyo), the last complete '
      + 'reading of a followed segment (read_at; partial: a reading is running or was cut, the members from before stay and '
      + 'the profiles already read are added), its profiles, the records that are its members, and the profiles counted but never kept (without a '
      + 'usable mobile, beyond the contact limit of the plan). Target a read segment with klaviyo_segments in find_contacts, '
      + 'tag_contacts or prepare_campaign. next_step says what is left to do.',
    annotations: { title: 'Read the Klaviyo connection', readOnlyHint: true, openWorldHint: false },
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps: DepsMcp, tenantId) {
      const v = await lireKlaviyo(deps.klaviyo, tenantId);
      return { ...versEtatKlaviyo(v), next_step: suite(v) };
    },
  },
  {
    ...ficheOutilMcp('connect_klaviyo'),
    fonction: 'console',
    description:
      'Connects the merchant\'s Klaviyo account, or replaces its key, with a PRIVATE API key the merchant creates in Klaviyo '
      + '(Settings > API keys > Create Private API Key, with Segments and Profiles read access, and Events full access to also '
      + 'send WhatsApp events; it starts with pk_). The key '
      + 'is tried with Klaviyo before it is kept, encrypted, and is never returned; a refusal says why (wrong key, missing '
      + 'access). profiles_consent_attested true is REQUIRED, and only once the merchant has confirmed themself, in this '
      + 'conversation, that the profiles of the segments they will follow agreed to receive their WhatsApp messages, offers '
      + 'included: it records their attestation (who, when, the exact wording), and the records the sync creates are opted in '
      + 'on its faith. Never answer for the merchant. A first sync then lists the segments (get_klaviyo_state); '
      + 'sync_klaviyo_segments chooses those to follow. Reading segments writes nothing in Klaviyo; WhatsApp events go to '
      + 'known Klaviyo profiles only once the merchant turns them on, on the Klaviyo card of the console (never a new '
      + 'profile). Counts toward the workspace\'s heavy operations.',
    annotations: { title: 'Connect Klaviyo', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    entree: {
      type: 'object',
      properties: {
        private_key: { type: 'string', minLength: 9, maxLength: 203, pattern: '^pk_[A-Za-z0-9_-]{6,200}$', description: 'The Klaviyo private API key (pk_...).' },
        profiles_consent_attested: {
          type: 'boolean', enum: [true],
          description: 'true, ONLY once the merchant has confirmed themself in this conversation that the profiles of the '
            + 'segments they follow agreed to receive their WhatsApp messages, offers included.',
        },
      },
      required: ['private_key', 'profiles_consent_attested'],
      additionalProperties: false,
    },
    ecran: () => LISTES.integrations,
    async executer(deps: DepsMcp, tenantId, args, personne) {
      if (args.profiles_consent_attested !== true) {
        throw new RefusOutil('paramètre « profiles_consent_attested » : true, une fois que le marchand a confirmé lui-même le '
          + 'consentement des profils de ses segments', 'invalid_args');
      }
      if (typeof args.private_key !== 'string') throw new RefusOutil('paramètre « private_key » : la clé privée Klaviyo (pk_…)', 'invalid_args');
      const c = await deps.couteux.consommer(tenantId);
      if (!c.accepte) throw refusDuPlafond(c.attenteMs);
      const r = await brancherKlaviyo(deps.klaviyo, tenantId, {
        cle: args.private_key, attestation: true, langue: 'fr', par: personne?.userId ?? null, origine: 'claude_code',
      });
      if (!r.ok) throw refusDuCoeur(r);
      journaliser('info', 'mcp_klaviyo_branche', { tenantId, userId: personne?.userId ?? null });
      return { ...versEtatKlaviyo(r.valeur), next_step: suite(r.valeur) };
    },
  },
  {
    ...ficheOutilMcp('disconnect_klaviyo'),
    fonction: 'console',
    description:
      'Disconnects Klaviyo from the workspace: the key, the followed segments and their members are erased, and no sync runs '
      + 'anymore. The records already created stay in the workspace, with their consent and their Klaviyo tag; the '
      + 'attestations stay in the history. connect_klaviyo connects it again (the segments are read again).',
    annotations: { title: 'Disconnect Klaviyo', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    entree: { type: 'object', properties: {}, additionalProperties: false },
    ecran: () => LISTES.integrations,
    async executer(deps: DepsMcp, tenantId, _args, personne) {
      const etait = await debrancherKlaviyo(deps.klaviyo, tenantId);
      journaliser('info', 'mcp_klaviyo_debranche', { tenantId, userId: personne?.userId ?? null, etait });
      return { disconnected: true, was_connected: etait };
    },
  },
  {
    ...ficheOutilMcp('sync_klaviyo_segments'),
    fonction: 'console',
    description:
      'Reads the Klaviyo segments now, in the background (a few minutes; get_klaviyo_state follows it), and with segments, '
      + `chooses first which ones are followed: exactly these ids, ${BORNES_SEGMENTS.segmentsKlaviyoMax} at most, among the segments `
      + 'listed (get_klaviyo_state segments.list); [] stops following them all and a segment left out loses its members. Each '
      + 'profile of a followed segment with a usable mobile is matched to the record of its number, or creates one, opted in '
      + 'on the merchant\'s attestation and tagged Klaviyo, within the contact limit of the plan; a number deleted from the '
      + 'workspace is never created again, nor one that said STOP. The members of a segment are replaced only when its '
      + 'reading is complete. On the Pro plan and above the followed segments are also read again every day. A sync already '
      + 'running is not started twice (sync_started false). Counts toward the workspace\'s heavy operations.',
    annotations: { title: 'Sync the Klaviyo segments', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    entree: {
      type: 'object',
      properties: {
        segments: {
          type: 'array', maxItems: BORNES_SEGMENTS.segmentsKlaviyoMax, items: { type: 'string', pattern: MOTIF_ID_KLAVIYO },
          description: `The Klaviyo segments to follow, by id (id in get_klaviyo_state segments.list), ${BORNES_SEGMENTS.segmentsKlaviyoMax} `
            + 'at most: exactly these afterwards. [] stops following them all. Omitted: the followed segments stay, and they are read now.',
        },
      },
      additionalProperties: false,
    },
    ecran: () => LISTES.integrations,
    async executer(deps: DepsMcp, tenantId, args, personne) {
      const segments = args.segments;
      if (segments !== undefined) {
        const motif = new RegExp(MOTIF_ID_KLAVIYO);
        if (!Array.isArray(segments) || segments.length > BORNES_SEGMENTS.segmentsKlaviyoMax || !segments.every((x) => typeof x === 'string' && motif.test(x))) {
          throw new RefusOutil(`paramètre « segments » : ${BORNES_SEGMENTS.segmentsKlaviyoMax} identifiants de segment Klaviyo au plus, des lettres et des chiffres`, 'invalid_args');
        }
      }
      const c = await deps.couteux.consommer(tenantId);
      if (!c.accepte) throw refusDuPlafond(c.attenteMs);
      const r = Array.isArray(segments)
        ? await suivreSegmentsKlaviyo(deps.klaviyo, tenantId, segments as string[])
        : await synchroniserKlaviyo(deps.klaviyo, tenantId);
      if (!r.ok) throw refusDuCoeur(r);
      journaliser('info', 'mcp_klaviyo_synchro', {
        tenantId, userId: personne?.userId ?? null, lancee: r.valeur.lancee, ...(Array.isArray(segments) ? { segments: segments.length } : {}),
      });
      return { ...versEtatKlaviyo(r.valeur), sync_started: r.valeur.lancee, next_step: suite(r.valeur) };
    },
  },
];
