import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { DepsMcp, OutilMcp, ProprieteEntree } from './outils';
import { RefusOutil, refusDuCoeur } from './saisie';
import { journaliser } from '../lib/journal';
import { makeJournal } from '../audit/journal';
import { LISTES } from './ecran';
import { ConnecteurEnReveil, HubspotServiceError, type HubspotDealPipeline } from '../crm/hubspot-service';
import {
  REFUS_LIGNE_INCONNUE, TEXTE_FIXE_MAX, creerLigne, etatDesLignes, poserPremierMessage, reglerLigne, supprimerLigne,
  type DepsLignesHubspot, type SourcePremierMessage,
} from '../hubspot/lignes-gestion';
import { DELAI_RDV_MAX_MINUTES, type LigneHubspotVue } from '../hubspot/lignes';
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
  /** Les automations HubSpot (livraison 7.9) : le MÊME objet que l'écran Automation > HubSpot (`depsLignesHubspot`). */
  lignes: DepsLignesHubspot;
  /** Les étapes de vente du portail : la MÊME lecture que sa route (`depsHubspotPipelines`), null sans connecteur. */
  etapes: { fetchDealStages(tenantId: string): Promise<HubspotDealPipeline[]> } | null;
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

/**
 * Une date de la base en ISO (essai 363 : `paused_at` sortait au format texte de Postgres, `2026-12-08 18:59:30.459149+00`) ;
 * une valeur illisible reste telle quelle plutôt que de faire échouer la lecture.
 */
function enIso(x: string | null): string | null {
  if (x === null) return null;
  const d = new Date(x);
  return Number.isNaN(d.getTime()) ? x : d.toISOString();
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
        sync: numero === null ? null : { phone_number_id: numero.id, active: numero.hubspotConnected, paused_at: enIso(numero.hubspotPausedAt) },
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

/** Les familles d'une ligne, sous les noms de l'outil. */
const FAMILLE_EN = { etape: 'deal_stage', rdv: 'meeting', workflow: 'workflow' } as const;
const FAMILLE_FR = { deal_stage: 'etape', meeting: 'rdv', workflow: 'workflow' } as const;
const MOTIF_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const estFamilleEn = (x: unknown): x is keyof typeof FAMILLE_FR => typeof x === 'string' && Object.hasOwn(FAMILLE_FR, x);
const LIGNE_ID: ProprieteEntree = { type: 'string', format: 'uuid', description: 'The id of a HubSpot automation (list_hubspot_lines).' };

function lignesDe(deps: DepsMcp): DepsLignesHubspot { return deps.hubspot.lignes; }

/** Une ligne, sous les noms de l'outil. */
function versLigne(v: LigneHubspotVue) {
  const c = v.config;
  const reglage = 'stageId' in c && typeof c.stageId === 'string'
    ? { pipeline_id: c.pipelineId, stage_id: c.stageId, stage_label: c.stageLabel ?? null }
    : 'fieldKey' in c && typeof c.fieldKey === 'string'
      ? { field: c.fieldKey, when: c.sens === 'avant' ? 'before' : 'after', delay_minutes: c.delaiMinutes }
      : {};
  return {
    id: v.id, family: FAMILLE_EN[v.famille], ...reglage, active: v.actif, scenario_id: v.workflowId, scenario: v.scenario,
    template: v.modele, language: v.langue, template_status: v.etatChezMeta, blocks: v.blocs, scheduled_version: v.versionProgrammee,
  };
}

/** L'identifiant d'une ligne, refusé avant tout appel s'il n'en a pas la forme. */
function ligneId(args: Record<string, unknown>): string {
  const id = args.line_id;
  if (typeof id !== 'string' || !MOTIF_UUID.test(id)) throw new RefusOutil('paramètre « line_id » : l’identifiant d’une automation HubSpot (list_hubspot_lines)', 'invalid_args');
  return id;
}

/** Un refus de la gestion des lignes, avec sa phrase et sa cause. */
const refusDeLigne = (r: { statut: number; message: string; code?: string }) =>
  refusDuCoeur({ statut: r.statut, message: r.message, ...(r.code !== undefined ? { code: r.code } : {}) });

/** Une source de variable reçue, lue sans conversion ; refusée avec sa position. */
function sourceDe(brut: unknown, i: number): SourcePremierMessage {
  const ici = `variables[${i}]`;
  if (brut === null || typeof brut !== 'object' || Array.isArray(brut)) throw new RefusOutil(`${ici} : un objet { field }, { attribute }, { text } ou { now: true }`, 'invalid_args');
  const o = Object.fromEntries(Object.entries(brut));
  const cles = Object.keys(o);
  if (cles.length !== 1) throw new RefusOutil(`${ici} : exactement une clé parmi field, attribute, text et now`, 'invalid_args');
  if (typeof o.field === 'string' && o.field.trim() !== '' && o.field.length <= 64) return { type: 'field', key: o.field.trim() };
  if (o.attribute === 'name' || o.attribute === 'phone') return { type: 'attribute', key: o.attribute };
  if (typeof o.text === 'string') return { type: 'literal', value: o.text };
  if (o.now === true) return { type: 'now' };
  throw new RefusOutil(`${ici} : field (une clé de champ, 64 caractères), attribute (name ou phone), text ou now: true`, 'invalid_args');
}

export const OUTILS_HUBSPOT_LIGNES: OutilMcp[] = [
  {
    ...ficheOutilMcp('list_hubspot_lines'),
    fonction: 'crm',
    description:
      'Reads the HubSpot automations of the workspace, as Scenario > Automation > HubSpot shows them: connected (the number '
      + 'syncs with a linked portal), automations_off and workflows_off (the automations and workflows switches of '
      + 'set_hubspot_features are off: nothing goes out), and each line: family (deal_stage: a deal reaching a stage of a '
      + 'pipeline; meeting: before or after a HubSpot date-and-time property of the contact; workflow: a scenario that the '
      + 'HubSpot workflow action can start), its settings (pipeline_id, stage_id, stage_label; or field, when, '
      + 'delay_minutes), active, its scenario (scenario_id, scenario), its first template (template, language, '
      + 'template_status at Meta; null: still to set with set_hubspot_line, and the line cannot be turned on), blocks and '
      + 'scheduled_version (a version waiting for Meta\'s approval).',
    annotations: { title: 'List the HubSpot automations', readOnlyHint: true, openWorldHint: true },
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps: DepsMcp, tenantId) {
      const e = await etatDesLignes(lignesDe(deps), tenantId);
      return { connected: e.connecte, automations_off: e.automationsCoupees, workflows_off: e.workflowsCoupes, lines: e.lignes.map(versLigne) };
    },
  },
  {
    ...ficheOutilMcp('get_hubspot_deal_stages'),
    fonction: 'crm',
    description:
      'The deal pipelines of the linked HubSpot portal and their stages (id, label, closed), to choose the stage of a '
      + 'deal_stage automation (create_hubspot_line). connected false: no portal is linked (connect_hubspot).',
    annotations: { title: 'Read the HubSpot deal stages', readOnlyHint: true, openWorldHint: true },
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps: DepsMcp, tenantId) {
      if (deps.hubspot.etapes === null) throw new RefusOutil(SANS_CONNECTEUR, 'unavailable');
      try {
        const pipelines = await deps.hubspot.etapes.fetchDealStages(tenantId);
        return {
          connected: true,
          pipelines: pipelines.map((p) => ({ id: p.id, label: p.label, stages: p.stages.map((s) => ({ id: s.id, label: s.label, closed: s.closed })) })),
        };
      } catch (err) {
        // Le connecteur répond 404 quand aucun portail n'est lié : ce n'est pas une panne (la route le lit pareil).
        if (err instanceof HubspotServiceError && err.status === 404) return { connected: false, pipelines: [] };
        throw err;
      }
    },
  },
  {
    ...ficheOutilMcp('create_hubspot_line'),
    fonction: 'crm',
    description:
      'Creates a HubSpot automation, OFF, as Scenario > Automation > HubSpot does: its scenario is created and published at '
      + 'once, with its first template still to set (set_hubspot_line). family deal_stage: a deal reaching a stage '
      + '(pipeline_id and stage_id from get_hubspot_deal_stages, stage_label to name it; one line per stage, a stage '
      + 'already set is refused). meeting: before or after a HubSpot date-and-time property of the contact (field: a hs_ '
      + 'field imported in the workspace, when: before or after, delay_minutes: 1 to 43200, 30 days). workflow: nothing to '
      + 'set, the HubSpot workflow action can then start its scenario. name: the scenario name (120 characters), by '
      + 'default from the settings.',
    annotations: { title: 'Create a HubSpot automation', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    entree: {
      type: 'object',
      properties: {
        family: { type: 'string', enum: ['deal_stage', 'meeting', 'workflow'], description: 'deal_stage, meeting or workflow.' },
        pipeline_id: { type: 'string', pattern: '^[A-Za-z0-9_.-]{1,100}$', description: 'deal_stage only: the pipeline (get_hubspot_deal_stages).' },
        stage_id: { type: 'string', pattern: '^[A-Za-z0-9_.-]{1,100}$', description: 'deal_stage only: the stage (get_hubspot_deal_stages).' },
        stage_label: { type: 'string', maxLength: 200, description: 'deal_stage only: the stage label, to name the line.' },
        field: { type: 'string', minLength: 1, maxLength: 100, pattern: '^hs_', description: 'meeting only: a HubSpot date-and-time field imported in the workspace (hs_...).' },
        when: { type: 'string', enum: ['before', 'after'], description: 'meeting only: the message goes before or after the date.' },
        delay_minutes: { type: 'integer', minimum: 1, maximum: DELAI_RDV_MAX_MINUTES, description: `meeting only: minutes before or after the date, 1 to ${DELAI_RDV_MAX_MINUTES}.` },
        name: { type: 'string', maxLength: 120, description: 'The scenario name, 120 characters.' },
      },
      required: ['family'],
      additionalProperties: false,
    },
    ecran: () => LISTES.automationsHubspot,
    async executer(deps: DepsMcp, tenantId, args, personne) {
      const famille = estFamilleEn(args.family) ? FAMILLE_FR[args.family] : null;
      if (famille === null) throw new RefusOutil('paramètre « family » : deal_stage, meeting ou workflow', 'invalid_args');
      const ETAPE = ['pipeline_id', 'stage_id', 'stage_label'];
      const RDV = ['field', 'when', 'delay_minutes'];
      const permis = famille === 'etape' ? ETAPE : famille === 'rdv' ? RDV : [];
      const etranger = [...ETAPE, ...RDV].find((k) => args[k] !== undefined && !permis.includes(k));
      if (etranger !== undefined) throw new RefusOutil(`paramètre « ${etranger} » : il ne règle pas une ligne ${args.family}`, 'invalid_args');
      if (args.name !== undefined && (typeof args.name !== 'string' || args.name.length > 120)) throw new RefusOutil('paramètre « name » : 120 caractères au plus', 'invalid_args');
      // La configuration sous les noms de la console ; \`lireConfig\` (dans \`creerLigne\`) la juge, comme pour la route.
      const config = famille === 'etape'
        ? { pipelineId: args.pipeline_id, stageId: args.stage_id, ...(args.stage_label !== undefined ? { stageLabel: args.stage_label } : {}) }
        : famille === 'rdv'
          ? { fieldKey: args.field, sens: args.when === 'before' ? 'avant' : args.when === 'after' ? 'apres' : args.when, delaiMinutes: args.delay_minutes }
          : {};
      const r = await creerLigne(lignesDe(deps), tenantId, { famille, config, ...(typeof args.name === 'string' ? { nom: args.name } : {}) });
      if (!r.ok) throw refusDeLigne(r);
      journaliser('info', 'mcp_hubspot_ligne_creee', { tenantId, userId: personne?.userId ?? null, famille });
      return { line: versLigne(r.valeur), next_step: 'set_hubspot_line with its first template, then active: true' };
    },
  },
  {
    ...ficheOutilMcp('set_hubspot_line'),
    fonction: 'crm',
    description:
      'Sets the first message of a HubSpot automation and/or turns it on or off, as Scenario > Automation > HubSpot and its '
      + 'scenario builder do. template and language: an APPROVED template (create_template, then get_template_status); a '
      + 'deal_stage or meeting line sends only a Utility template (it has no marketing consent), a workflow line may send '
      + 'a Marketing one when the HubSpot workflow ticks its marketing box (10 variables at most there). A carousel template is '
      + 'refused. variables: one source per variable of the '
      + 'template, in order ({{1}}, {{2}}...): { field: a field key of the workspace, e.g. the hs_ properties imported from '
      + 'HubSpot }, { attribute: name or phone }, { text: a fixed text, no line break, no tab, at most four spaces in a row, '
      + `${TEXTE_FIXE_MAX} characters } or { now: true } (the current date); absent, the associations set in the console must `
      + 'cover every variable. The first template goes into the first block of the line\'s scenario (the template that opens '
      + 'it, for a workflow line); the following steps are kept, and a template whose quick replies no longer lead to the '
      + 'same branches is refused (change it in the builder). The published scenario changes at once: a version scheduled '
      + 'for Meta\'s approval is cancelled. active true turns the line on (refused while its first template is not set), '
      + 'false turns it off and stops its journeys; given with a template, the template is set first. On: each deal '
      + 'reaching the stage, each contact whose date comes due, or each start by a HubSpot workflow receives the template, '
      + 'within the hourly cap of the line.',
    annotations: { title: 'Set a HubSpot automation', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    entree: {
      type: 'object',
      properties: {
        line_id: LIGNE_ID,
        template: { type: 'string', minLength: 1, maxLength: 512, pattern: '^[a-z0-9_]+$', description: 'The first template of the line (required with variables or language).' },
        language: { type: 'string', minLength: 2, maxLength: 20, description: 'The template language (fr, en_US...), required with template.' },
        variables: {
          type: 'array', maxItems: 100,
          items: {
            type: 'object',
            oneOf: [
              { type: 'object', properties: { field: { type: 'string', minLength: 1, maxLength: 64, description: 'A field key of the workspace.' } }, required: ['field'], additionalProperties: false },
              { type: 'object', properties: { attribute: { type: 'string', enum: ['name', 'phone'], description: 'The record\'s name or phone.' } }, required: ['attribute'], additionalProperties: false },
              { type: 'object', properties: { text: { type: 'string', minLength: 1, maxLength: TEXTE_FIXE_MAX, description: 'A fixed text.' } }, required: ['text'], additionalProperties: false },
              { type: 'object', properties: { now: { type: 'boolean', enum: [true], description: 'The current date.' } }, required: ['now'], additionalProperties: false },
            ],
          },
          description: 'One source per variable of the template, in order. Absent: the associations set in the console.',
        },
        active: { type: 'boolean', description: 'true turns the line on, false turns it off and stops its journeys.' },
      },
      required: ['line_id'],
      additionalProperties: false,
    },
    ecran: () => LISTES.automationsHubspot,
    async executer(deps: DepsMcp, tenantId, args, personne) {
      const id = ligneId(args);
      const { template, language, variables, active } = args;
      if (template === undefined && active === undefined) throw new RefusOutil('donnez template (et language), active, ou les deux', 'invalid_args');
      if (active !== undefined && typeof active !== 'boolean') throw new RefusOutil('paramètre « active » : true ou false', 'invalid_args');
      if (template === undefined && (language !== undefined || variables !== undefined)) {
        throw new RefusOutil('language et variables vont avec template : donnez le template', 'invalid_args');
      }
      let annulee = false;
      let vue: LigneHubspotVue | null = null;
      if (template !== undefined) {
        if (typeof template !== 'string' || !/^[a-z0-9_]{1,512}$/.test(template)) throw new RefusOutil('paramètre « template » : le nom d’un template (minuscules, chiffres et _)', 'invalid_args');
        if (typeof language !== 'string' || language.trim().length < 2 || language.length > 20) throw new RefusOutil('paramètre « language » requis avec template (fr, en_US...)', 'invalid_args');
        if (variables !== undefined && (!Array.isArray(variables) || variables.length > 100)) throw new RefusOutil('paramètre « variables » : une liste de sources, une par variable', 'invalid_args');
        const sources = Array.isArray(variables) ? variables.map(sourceDe) : undefined;
        const r = await poserPremierMessage(lignesDe(deps), tenantId, id, { modele: template, langue: language.trim(), ...(sources !== undefined ? { variables: sources } : {}) });
        if (!r.ok) throw refusDeLigne(r);
        annulee = r.valeur.programmationAnnulee;
        vue = r.valeur.ligne;
      }
      if (typeof active === 'boolean') {
        const r = await reglerLigne(lignesDe(deps), tenantId, id, active);
        if (!r.ok) throw refusDeLigne(template === undefined ? r : { ...r, message: `Le template est posé et en ligne, mais la ligne n’a pas changé d’état : ${r.message}` });
        vue = r.valeur;
      }
      if (vue === null) throw new RefusOutil(REFUS_LIGNE_INCONNUE, 'not_found');
      journaliser('info', 'mcp_hubspot_ligne_reglee', { tenantId, userId: personne?.userId ?? null, modele: template !== undefined, active: active ?? null });
      return {
        line: versLigne(vue),
        ...(annulee ? { scheduled_version_cancelled: 'A version of this scenario was scheduled for Meta\'s approval: it is cancelled, the new first template is live now.' } : {}),
      };
    },
  },
  {
    ...ficheOutilMcp('delete_hubspot_line'),
    fonction: 'crm',
    description:
      'Deletes a HubSpot automation, as Scenario > Automation > HubSpot does: the line is gone and its journeys stop; its '
      + 'scenario stays, out of every list. To pause it instead, set_hubspot_line with active false.',
    annotations: { title: 'Delete a HubSpot automation', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    entree: { type: 'object', properties: { line_id: LIGNE_ID }, required: ['line_id'], additionalProperties: false },
    ecran: () => LISTES.automationsHubspot,
    async executer(deps: DepsMcp, tenantId, args, personne) {
      const r = await supprimerLigne(lignesDe(deps), tenantId, ligneId(args));
      if (!r.ok) throw refusDeLigne(r);
      journaliser('info', 'mcp_hubspot_ligne_supprimee', { tenantId, userId: personne?.userId ?? null });
      return { deleted: true };
    },
  },
];
