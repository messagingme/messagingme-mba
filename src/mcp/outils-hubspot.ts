import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { DepsMcp, OutilMcp } from './outils';
import { RefusOutil, refusDuCoeur } from './saisie';
import { journaliser } from '../lib/journal';
import { makeJournal } from '../audit/journal';
import { LISTES } from './ecran';
import { ConnecteurEnReveil } from '../crm/hubspot-service';
import {
  REFUS_HUBSPOT_REVEIL, choisirFonctionsHubspot, type CorpsChoixHubspot, type HubspotChoixRouteDeps,
} from '../http/hubspot-choix';
import { brancherInboxHubspot, lireInboxHubspot, type HubspotInboxRouteDeps } from '../http/hubspot-inbox';
import { basculerSynchroHubspot, deconnecterPortailHubspot, type AccountRouteDeps } from '../http/account';
import {
  GRANTS_HUBSPOT, REFUS_LIEN_HUBSPOT, estGrantHubspot, lienInstallationHubspot, type HubspotInstallRouteDeps,
} from '../http/hubspot-install';
import type { HubspotPortalLink } from '../account/types';

/**
 * HUBSPOT DEPUIS CLAUDE (lot 7 du CSM virtuel, livraison 7.8, plan `docs/superpowers/plans/2026-12-08-csm-lot7-hubspot.md`) :
 * relier le portail, lire et régler ses fonctions, brancher l'Inbox, mettre la synchro en pause et la reprendre, déconnecter.
 * Les MÊMES fonctions que Tools > Intégrations > HubSpot et l'Accueil (`src/http/hubspot-choix.ts`, `hubspot-inbox.ts`,
 * `hubspot-install.ts`, `account.ts`), sous les noms anglais du catalogue ; au nom d'une personne, comme Shopify,
 * WooCommerce, Klaviyo et le RCS. Le serveur MCP écrit l'audit de chaque écriture réussie.
 *
 * Décisions de Julien du 2026-12-08 : chaque fonction s'allume EN DIRECT (pas de page du oui), et « Créer des tâches », qui
 * vaut pour tout le portail, se règle ici avec l'avertissement de sa description. La déconnexion part en direct, comme le
 * bouton de l'Accueil.
 */
export interface DepsHubspotMcp {
  /** Le choix des fonctions et l'Inbox : les MÊMES objets que leurs routes (`depsHubspotConnecteur`), null sans connecteur. */
  connecteur: { choix: HubspotChoixRouteDeps; inbox: HubspotInboxRouteDeps } | null;
  /** Le lien d'installation : le MÊME objet que sa route (`depsHubspotInstall`). */
  installation: HubspotInstallRouteDeps;
  /** La déconnexion et la synchro des numéros : le MÊME objet que les routes du compte (`depsAccount`). */
  compte: Pick<AccountRouteDeps, 'numeros' | 'disconnectHubspot' | 'enqueueHubspotCatchup' | 'audit'>;
}

/** Le délai annoncé quand le connecteur se réveille (environ 16 s, `ConnecteurEnReveil`). */
const REVEIL_S = 20;
const SANS_CONNECTEUR = 'HubSpot n’est pas branché sur cette instance de Messaging Me : rien à lire ni à régler.';
const NON_RELIE = 'Aucun portail HubSpot n’est relié à cet espace : connect_hubspot donne le lien d’installation.';

function connecteurDe(deps: DepsMcp): { choix: HubspotChoixRouteDeps; inbox: HubspotInboxRouteDeps } {
  if (deps.hubspot.connecteur === null) throw new RefusOutil(SANS_CONNECTEUR, 'unavailable');
  return deps.hubspot.connecteur;
}

/** Le portail relié ; un connecteur qui se réveille est un refus à retenter, toute autre panne LÈVE. */
async function lirePortail(choix: HubspotChoixRouteDeps, tenantId: string): Promise<HubspotPortalLink> {
  try {
    return await choix.portail(tenantId);
  } catch (err) {
    if (err instanceof ConnecteurEnReveil) throw new RefusOutil(REFUS_HUBSPOT_REVEIL, 'unavailable', { reessayerDansS: REVEIL_S });
    throw err;
  }
}

/** Un booléen facultatif d'un argument, refusé s'il est d'une autre forme. */
function booleenFacultatif(args: Record<string, unknown>, cle: string): boolean | undefined {
  const v = args[cle];
  if (v === undefined) return undefined;
  if (typeof v !== 'boolean') throw new RefusOutil(`paramètre « ${cle} » : true ou false`, 'invalid_args');
  return v;
}

/** Les fonctions, sous les noms de l'outil (ceux de `set_hubspot_features`). */
const FONCTIONS = [
  ['analysis', 'analyse'], ['handover', 'passage'], ['unreachable', 'injoignable'], ['reply', 'reponse'], ['templates', 'modeles'],
  ['workflows', 'workflows'], ['automations', 'automations'], ['stop', 'stop'], ['lists', 'listes'],
] as const;

const DESCRIPTION_FONCTIONS = 'analysis (each conversation\'s contact record and analysis pushed to HubSpot; Enterprise plan), handover '
  + '(a HubSpot task as soon as a customer asks for a human), unreachable (the contact flagged when WhatsApp cannot reach '
  + 'them), reply (people of the HubSpot portal answer customers from the contact card; Pro plan and above), templates '
  + '(from the card, templates when the 24-hour window is closed, billed by Meta; only with reply), workflows (the '
  + 'HubSpot workflow action that sends a template or starts a scenario; Enterprise), automations (the deal-stage and '
  + 'meeting automations of the workspace; Enterprise), stop (a WhatsApp STOP ticks the WhatsApp unsubscribed box of '
  + 'the HubSpot record, a resubscription unticks it) and lists (HubSpot lists as a campaign audience; Enterprise)';

export const OUTILS_HUBSPOT: OutilMcp[] = [
  {
    ...ficheOutilMcp('get_hubspot_state'),
    fonction: 'console',
    description:
      'Reads the HubSpot integration of the workspace, as Tools > Integrations > HubSpot shows it: connected (a HubSpot '
      + 'portal is linked), the portal (hub_id, domain, lists_scope_granted: the portal granted the reading of its lists, '
      + 'create_tasks: whether the portal creates HubSpot tasks, a setting of the WHOLE portal), the features turned on '
      + `(${DESCRIPTION_FONCTIONS}; validated_at null: the choice was never validated, and set_hubspot_features with features `
      + 'validates it), the HubSpot sync of the main WhatsApp number (active, paused_at), and the HubSpot Inbox: the '
      + 'inbox the WhatsApp line is plugged into (inbox_id), the inboxes of the portal to choose from, and why they cannot '
      + 'be read (no_number, inbox_scopes_missing: the portal must authorize again, hubspot_not_linked, connector_unavailable). '
      + 'next_step says what is left to do. Refused when the HubSpot connector is waking up: try again after retry_after_s.',
    annotations: { title: 'Read the HubSpot integration', readOnlyHint: true, openWorldHint: true },
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps: DepsMcp, tenantId) {
      const c = connecteurDe(deps);
      const portail = await lirePortail(c.choix, tenantId);
      const [choix, numero, inbox] = await Promise.all([
        c.choix.choixEnVigueur(tenantId), c.choix.numeroPrincipal(tenantId), lireInboxHubspot(c.inbox, tenantId),
      ]);
      const RAISONS = {
        sans_numero: 'no_number', portees_inbox_manquantes: 'inbox_scopes_missing', hubspot_non_relie: 'hubspot_not_linked',
        connecteur_indisponible: 'connector_unavailable',
      } as const;
      const next = !portail.connected
        ? 'connect_hubspot, then give its link to an administrator of the HubSpot portal'
        : choix.valideLe === null
          ? 'set_hubspot_features with the features the merchant wants: it validates the choice and turns the sync of the main number on'
          : null;
      return {
        connected: portail.connected,
        portal: portail.connected
          ? {
              hub_id: portail.hubId ?? null, domain: portail.hubDomain ?? null, lists_scope_granted: portail.listsScopeGranted ?? null,
              create_tasks: portail.routingMode === undefined ? null : portail.routingMode === 'mm_routing',
            }
          : null,
        features: {
          validated_at: choix.valideLe ? choix.valideLe.toISOString() : null,
          ...Object.fromEntries(FONCTIONS.map(([nom, cle]) => [nom, choix[cle]])),
        },
        sync: numero === null ? null : { phone_number_id: numero.id, active: numero.hubspotConnected, paused_at: numero.hubspotPausedAt },
        inbox: {
          inbox_id: inbox.boite, line: inbox.ligne,
          inboxes: inbox.boites === null ? null : inbox.boites.map((b) => ({ id: b.id, name: b.nom, type: b.type })),
          assignment_granted: inbox.affectation, unreadable: inbox.raison === null ? null : RAISONS[inbox.raison],
        },
        next_step: next,
      };
    },
  },
  {
    ...ficheOutilMcp('connect_hubspot'),
    fonction: 'crm',
    description:
      'Gives the link that connects the merchant\'s HubSpot portal to the workspace, or makes it authorize again (missing '
      + 'scopes, inbox_scopes_missing in get_hubspot_state). An administrator of the HubSpot portal opens it logged in to '
      + 'HubSpot and approves; the link is signed for this workspace and short-lived, so create it right before giving it. '
      + 'grant asks one optional permission more: lists (read the HubSpot lists, to import them as an audience), agenda (the '
      + 'booking pages of the advisors, for the workflow action) or devis (the quotes of a deal, for their computed fields); '
      + 'each consent asks every optional permission again. get_hubspot_state then says connected; set_hubspot_features '
      + 'chooses what is synced.',
    annotations: { title: 'Connect HubSpot', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    entree: {
      type: 'object',
      properties: {
        grant: { type: 'string', enum: [...GRANTS_HUBSPOT], description: 'An optional permission to ask: lists, agenda or devis.' },
      },
      additionalProperties: false,
    },
    ecran: () => LISTES.integrations,
    async executer(deps: DepsMcp, tenantId, args, personne) {
      const grant = args.grant;
      if (grant !== undefined && !estGrantHubspot(grant)) {
        throw new RefusOutil(`paramètre « grant » : ${GRANTS_HUBSPOT.join(', ')}`, 'invalid_args');
      }
      const lien = await lienInstallationHubspot(deps.hubspot.installation, tenantId, grant, { auth: personne ? { userId: personne.userId } : undefined });
      if (lien === null) throw new RefusOutil(REFUS_LIEN_HUBSPOT, 'unavailable');
      journaliser('info', 'mcp_hubspot_lien', { tenantId, userId: personne?.userId ?? null, grant: grant ?? null });
      return {
        install_url: lien,
        next_step: 'give install_url to an administrator of the HubSpot portal: they open it logged in to HubSpot and approve; then get_hubspot_state',
      };
    },
  },
  {
    ...ficheOutilMcp('set_hubspot_features'),
    fonction: 'console',
    description:
      `Turns HubSpot features on or off, as the switches of Tools > Integrations > HubSpot: ${DESCRIPTION_FONCTIONS}. A feature `
      + 'not given keeps its value; at least one is required. Turning one on needs the plan that opens it (refused with the '
      + 'plan link), turning off is never refused. templates only counts with reply on: turning reply off turns it off. '
      + 'Each change applies at once. A change to a choice never validated validates it (validated_at) and turns the HubSpot '
      + 'sync of the main number on, unless it is paused; create_tasks alone is refused there. create_tasks sets whether the '
      + 'portal creates HubSpot tasks (true) or only writes properties (false): it is a setting of the WHOLE HubSpot portal, '
      + 'which also changes it for the other workspaces linked to the same portal, a decision for the merchant; it is sent '
      + 'only when given. tasks_applied '
      + 'false says the connector refused it (the rest is saved). Refused without a linked portal (connect_hubspot), or while '
      + 'the connector wakes up (try again after retry_after_s, nothing was saved).',
    annotations: { title: 'Set the HubSpot features', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    entree: {
      type: 'object',
      properties: {
        analysis: { type: 'boolean', description: 'Push each conversation\'s contact record and analysis to HubSpot (Enterprise).' },
        handover: { type: 'boolean', description: 'A HubSpot task as soon as a customer asks for a human.' },
        unreachable: { type: 'boolean', description: 'Flag the contact in HubSpot when WhatsApp cannot reach them.' },
        reply: { type: 'boolean', description: 'People of the portal answer customers from the HubSpot card (Pro and above).' },
        templates: { type: 'boolean', description: 'From the card, templates when the window is closed (billed by Meta); only with reply.' },
        workflows: { type: 'boolean', description: 'The HubSpot workflow action that sends a template or starts a scenario (Enterprise).' },
        automations: { type: 'boolean', description: 'The deal-stage and meeting automations of the workspace (Enterprise).' },
        stop: { type: 'boolean', description: 'A WhatsApp STOP ticks the unsubscribed box of the HubSpot record.' },
        lists: { type: 'boolean', description: 'HubSpot lists as a campaign audience (Enterprise).' },
        create_tasks: { type: 'boolean', description: 'A setting of the WHOLE portal, which also changes it for the other workspaces linked to it: true creates HubSpot tasks, false only writes properties. Sent only when given.' },
      },
      additionalProperties: false,
    },
    ecran: () => LISTES.integrations,
    async executer(deps: DepsMcp, tenantId, args, personne) {
      const c = connecteurDe(deps);
      const voulu = {
        analysis: booleenFacultatif(args, 'analysis'), handover: booleenFacultatif(args, 'handover'),
        unreachable: booleenFacultatif(args, 'unreachable'), reply: booleenFacultatif(args, 'reply'),
        templates: booleenFacultatif(args, 'templates'), workflows: booleenFacultatif(args, 'workflows'),
        automations: booleenFacultatif(args, 'automations'), stop: booleenFacultatif(args, 'stop'), lists: booleenFacultatif(args, 'lists'),
      };
      const taches = booleenFacultatif(args, 'create_tasks');
      if (Object.values(voulu).every((v) => v === undefined) && taches === undefined) {
        throw new RefusOutil('donnez au moins une fonction à allumer ou à éteindre (true ou false)', 'invalid_args');
      }
      // Un champ omis garde sa valeur EN VIGUEUR : les cinq que la route exige viennent de la lecture, les facultatifs restent
      // absents (la route les garde alors elle-même), `taches` seulement s'il est donné (il vaut pour tout le portail).
      const avant = await c.choix.choixEnVigueur(tenantId);
      // La PREMIÈRE validation écrit tout le choix et allume la synchro : elle part des fonctions voulues, jamais de
      // « Créer des tâches » seul (relecture de la 7.8).
      if (avant.valideLe === null && Object.values(voulu).every((v) => v === undefined)) {
        throw new RefusOutil('le choix des fonctions n’a jamais été validé : donnez d’abord les fonctions voulues (la première validation allume aussi la synchro du numéro)', 'invalid_args');
      }
      const corps: CorpsChoixHubspot = {
        analyse: voulu.analysis ?? avant.analyse, passage: voulu.handover ?? avant.passage, injoignable: voulu.unreachable ?? avant.injoignable,
        reponse: voulu.reply ?? avant.reponse, listes: voulu.lists ?? avant.listes,
        ...(voulu.templates !== undefined ? { modeles: voulu.templates } : {}),
        ...(voulu.workflows !== undefined ? { workflows: voulu.workflows } : {}),
        ...(voulu.automations !== undefined ? { automations: voulu.automations } : {}),
        ...(voulu.stop !== undefined ? { stop: voulu.stop } : {}),
        ...(taches !== undefined ? { taches } : {}),
      };
      // Un connecteur qui se réveille rend un 503 de la fonction partagée, jamais une exception : rien n'est alors écrit.
      const r = await choisirFonctionsHubspot(c.choix, tenantId, corps);
      if (!r.ok) {
        if (r.statut === 402) throw refusDuCoeur({ statut: 402, code: r.corps.code, message: r.corps.error, upgradeUrl: r.corps.upgradeUrl });
        if (r.statut === 503) throw new RefusOutil(r.corps.error, 'unavailable', { reessayerDansS: REVEIL_S });
        throw new RefusOutil(NON_RELIE, 'conflict', { cause: r.corps.error });
      }
      const v = r.valeur;
      journaliser('info', 'mcp_hubspot_fonctions', { tenantId, userId: personne?.userId ?? null });
      return {
        features: {
          validated_at: v.hubspotChoixValideLe, analysis: v.hubspotAnalyse, handover: v.hubspotPassage, unreachable: v.hubspotInjoignable,
          reply: v.hubspotReponse, templates: v.hubspotModeles, workflows: v.hubspotWorkflows, automations: v.hubspotAutomations,
          stop: v.hubspotStop, lists: v.hubspotListsEnabled,
        },
        first_validation: v.premiereValidation,
        ...(taches !== undefined ? { create_tasks: v.routingMode === null ? null : v.routingMode === 'mm_routing', tasks_applied: v.tachesAppliquees } : {}),
      };
    },
  },
  {
    ...ficheOutilMcp('set_hubspot_inbox'),
    fonction: 'console',
    description:
      'Plugs the WhatsApp line of the workspace into a HubSpot Inbox (inbox_id, one of the inboxes get_hubspot_state lists), '
      + 'or unplugs it (null), as Tools > Integrations > HubSpot does. Plugged, a "WhatsApp <line>" channel account is '
      + 'created in the portal: the conversations waiting for a human are pushed there with their last 24 hours (20 '
      + 'messages at most) and their next messages, the advisor assigned; a thread closed in HubSpot hands the '
      + 'conversation back to the responder and files it as Handled. Plugging needs the Pro plan or above; changing inbox '
      + 'unplugs the old one first; unplugging is never refused. Refused without a WhatsApp number (no_number), when the '
      + 'portal must authorize again (inbox_scopes_missing: connect_hubspot), without a linked portal, or when the '
      + 'connector does not answer (connector_unavailable, try again).',
    annotations: { title: 'Plug the HubSpot Inbox', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    entree: {
      type: 'object',
      properties: {
        inbox_id: {
          type: ['string', 'null'], pattern: '^\\d{1,20}$',
          description: 'The id of a HubSpot inbox (digits, from get_hubspot_state), or null to unplug.',
        },
      },
      required: ['inbox_id'],
      additionalProperties: false,
    },
    ecran: () => LISTES.integrations,
    async executer(deps: DepsMcp, tenantId, args, personne) {
      const c = connecteurDe(deps);
      const id = args.inbox_id;
      if (id !== null && (typeof id !== 'string' || !/^\d{1,20}$/.test(id))) {
        throw new RefusOutil('paramètre « inbox_id » : l’identifiant numérique d’une boîte (get_hubspot_state), ou null', 'invalid_args');
      }
      const r = await brancherInboxHubspot(c.inbox, tenantId, id);
      if (!r.ok) {
        if (r.statut === 402) throw refusDuCoeur({ statut: 402, code: r.corps.code, message: r.corps.error, upgradeUrl: r.corps.upgradeUrl });
        const PHRASES = {
          sans_numero: 'Cet espace n’a pas de numéro WhatsApp : il n’y a pas de ligne à brancher.',
          portees_inbox_manquantes: 'Le portail doit autoriser l’Inbox de nouveau : connect_hubspot donne le lien, qu’un administrateur du portail approuve.',
          hubspot_non_relie: NON_RELIE,
          connecteur_indisponible: 'Le connecteur HubSpot n’a pas répondu : rien n’a changé, réessayez dans un instant.',
        } as const;
        throw new RefusOutil(PHRASES[r.corps.error], r.statut === 502 ? 'unavailable' : 'conflict', { cause: r.corps.error });
      }
      journaliser('info', 'mcp_hubspot_inbox', { tenantId, userId: personne?.userId ?? null, branchee: r.boite !== null });
      return { inbox_id: r.boite };
    },
  },
  {
    ...ficheOutilMcp('set_hubspot_sync'),
    fonction: 'console',
    description:
      'Pauses (active false) or resumes (active true) the HubSpot sync of a WhatsApp number, as the HubSpot switch of the '
      + 'console Home does: the main number, or phone_number_id. Resuming needs a linked portal. Paused: no analysis is pushed, no conversation goes to '
      + 'the HubSpot Inbox (none is caught up later), the HubSpot workflow action is refused, and HubSpot lists can no '
      + 'longer be read or imported; the deal-stage and meeting automations and the replies from the HubSpot card keep '
      + 'working. Resumed: the analyses missed during the pause are pushed again (catchup_triggered). Not a disconnection: '
      + 'disconnect_hubspot unlinks the portal.',
    annotations: { title: 'Pause or resume the HubSpot sync', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    entree: {
      type: 'object',
      properties: {
        active: { type: 'boolean', description: 'false pauses the sync, true resumes it.' },
        phone_number_id: { type: 'string', minLength: 1, maxLength: 64, description: 'The number (sync.phone_number_id in get_hubspot_state). Absent: the main number.' },
      },
      required: ['active'],
      additionalProperties: false,
    },
    ecran: () => LISTES.integrations,
    async executer(deps: DepsMcp, tenantId, args, personne) {
      const c = connecteurDe(deps);
      if (typeof args.active !== 'boolean') throw new RefusOutil('paramètre « active » requis : true ou false', 'invalid_args');
      const donne = args.phone_number_id;
      if (donne !== undefined && (typeof donne !== 'string' || donne.trim() === '' || donne.length > 64)) {
        throw new RefusOutil('paramètre « phone_number_id » : l’identifiant d’un numéro de l’espace (get_hubspot_state)', 'invalid_args');
      }
      let numero: string;
      if (typeof donne === 'string') numero = donne.trim();
      else {
        const principal = await c.choix.numeroPrincipal(tenantId);
        if (principal === null) throw new RefusOutil('Cet espace n’a pas de numéro WhatsApp : il n’y a pas de synchro à régler.', 'conflict');
        numero = principal.id;
      }
      // Reprendre exige un portail relié, comme l'écran qui ne montre l'interrupteur qu'avec lui (relecture de la 7.8) :
      // sinon des analyses partiraient vers un portail absent. Mettre en pause passe toujours.
      if (args.active && !(await lirePortail(c.choix, tenantId)).connected) throw new RefusOutil(NON_RELIE, 'conflict', { cause: 'hubspot_non_relie' });
      const r = await basculerSynchroHubspot(deps.hubspot.compte, tenantId, numero, args.active);
      if (!r.updated) throw new RefusOutil('numéro inconnu dans cet espace (get_hubspot_state donne le sien)', 'not_found');
      journaliser('info', 'mcp_hubspot_synchro', { tenantId, userId: personne?.userId ?? null, active: args.active });
      return { phone_number_id: numero, active: args.active, catchup_triggered: r.catchupTriggered };
    },
  },
  {
    ...ficheOutilMcp('disconnect_hubspot'),
    fonction: 'console',
    description:
      'Disconnects HubSpot from the workspace, as "Full disconnection" on the console Home: the workspace is unlinked from '
      + 'the portal, and if it was the last workspace linked to it, the HubSpot token is revoked and the portal\'s data is '
      + 'purged at the connector; every WhatsApp number of the workspace stops syncing. It cannot be undone here: '
      + 'connecting again (connect_hubspot) asks the HubSpot consent again. To stop for a while, set_hubspot_sync pauses '
      + 'instead. Refused, with nothing cut, when the connector does not answer.',
    annotations: { title: 'Disconnect HubSpot', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    entree: { type: 'object', properties: {}, additionalProperties: false },
    ecran: () => LISTES.integrations,
    async executer(deps: DepsMcp, tenantId, _args, personne) {
      const r = await deconnecterPortailHubspot(deps.hubspot.compte, tenantId);
      if (!r.ok) {
        throw new RefusOutil(
          r.code === 503 ? SANS_CONNECTEUR : 'La déconnexion a échoué chez le connecteur HubSpot : rien n’a été coupé, réessayez dans un instant.',
          'unavailable',
        );
      }
      await makeJournal(deps.hubspot.compte.audit)(tenantId, { auth: personne ? { userId: personne.userId } : undefined }, 'hubspot.deconnecte', { kind: 'tenant', id: tenantId }, { porte: 'claude', delie: r.disconnected });
      journaliser('info', 'mcp_hubspot_deconnecte', { tenantId, userId: personne?.userId ?? null, delie: r.disconnected });
      return { connected: false, unlinked: r.disconnected };
    },
  },
];
