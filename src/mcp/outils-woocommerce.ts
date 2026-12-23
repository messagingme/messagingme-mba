import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { DepsMcp, OutilMcp } from './outils';
import { origineDuVia } from './via';
import { RefusOutil, refusDuCoeur, refusDuPlafond } from './saisie';
import { journaliser } from '../lib/journal';
import { LISTES } from './ecran';
import { attesterWoo, couperWoo, demanderBranchement, etatWoo, type DepsGestionWoo, type EtatWoo } from '../woocommerce/gestion';
import { apresAttestationWoo, etatDesLignesWoo, reglerLigneWoo, type DepsLignesWoo, type EtatLigneWoo } from '../woocommerce/lignes-gestion';
import type { PgWooStore } from '../woocommerce/store.pg';
import {
  apercuRepriseWoo, etatRepriseWoo, lancerRepriseWoo, PHRASE_ATTESTATION_RATTRAPAGE_WOO_CLAUDE, type DepsRepriseWoo,
} from '../woocommerce/reprise';
import type { IssueRattrapage } from '../shopify/reprise';
import type { RepriseShopifyVue } from '../../web/lib/partage/reprise-shopify';
import { AUTOMATIONS_WOO, DONNEES_WOO, estAutomationWoo } from '../../web/lib/partage/woocommerce-messages';

/**
 * L'INTÉGRATION WOOCOMMERCE DEPUIS CLAUDE (lot 2, temps 2b) : les MÊMES fonctions que Tools > Intégrations > WooCommerce et
 * Scénario > Automation > WooCommerce (`src/woocommerce/gestion.ts`, `src/woocommerce/lignes-gestion.ts`), sous les noms
 * anglais du catalogue. Toutes les offres, comme Shopify ; au nom d'une personne. Le serveur MCP écrit l'audit de chaque
 * écriture réussie.
 *
 * 🔴 AUCUNE CLÉ NE PASSE PAR CLAUDE : le branchement rend le lien de l'écran « Approuver » de WordPress, que le marchand ouvre
 * connecté en administrateur ; WooCommerce envoie les clés à notre API, jamais à Claude.
 * 🔴 L'ATTESTATION (`customers_consent_attested`) ne se donne que si le marchand l'a confirmée lui-même dans la conversation.
 */

export interface DepsWooMcp {
  gestion: DepsGestionWoo;
  lignes: DepsLignesWoo;
  /** Les issues des derniers jours (`compteurs`), le magasin ENTIER. */
  store: Pick<PgWooStore, 'compteurs'>;
  /** Le rattrapage des commandes passées (lot 3) : le MÊME câblage que la carte de la console. */
  reprise: DepsRepriseWoo;
}

/**
 * Le refus d'un rattrapage, dans la voix de Claude quand l'attestation manque (la console dit, elle, où cocher). Une
 * attestation absente devient la phrase qui dit de la demander au marchand, jamais d'y répondre pour lui.
 */
function valeurDuRattrapageWoo<T>(r: IssueRattrapage<T>): T {
  if (r.ok) return r.valeur;
  if (r.cause === 'attestation_absente') throw new RefusOutil(PHRASE_ATTESTATION_RATTRAPAGE_WOO_CLAUDE, 'conflict');
  throw refusDuCoeur(r);
}

/** Un rattrapage des commandes, tel que le lancement et l'état le rendent (les noms de Shopify, le même moteur). */
const versRattrapageWoo = (v: RepriseShopifyVue) => ({
  status: v.statut, interrupted: v.interrompue, window_start: v.fenetreDebut, started_at: v.commenceLe, finished_at: v.finiLe,
  counts: {
    paid_orders_read: v.comptes.lues, attached: v.comptes.rattachees, records_created: v.comptes.fichesCreees ?? 0,
    over_plan_limit: v.comptes.horsPlafond ?? 0, already_known: v.comptes.deja,
    without_record: v.comptes.sansFiche, without_usable_phone: v.comptes.sansNumero,
  },
  error: v.erreur,
});

/** Les noms anglais des automations, ceux de l'entrée de `set_woocommerce_automation`. */
const NOM_ANGLAIS = { commande_payee: 'order_paid', commande_expediee: 'order_completed' } as const;

/** Les issues sous des noms anglais (ceux que la description annonce) ; une issue inconnue garde son code. */
const ISSUES_ANGLAISES: Readonly<Record<string, string>> = {
  envoye: 'sent', trop_ancienne: 'too_old', sans_telephone: 'without_phone', donnee_manquante: 'missing_data',
  premier_message_absent: 'no_first_message', desabonne: 'unsubscribed', sans_consentement: 'without_consent', bloque: 'blocked',
  limite_contacts: 'contact_limit', limite_modeles: 'template_limit', modele_refuse: 'template_refused',
  numero_indisponible: 'number_unavailable', filiere_differente: 'qr_code_number', refuse: 'refused',
};
const issuesAnglaises = (issues: Record<string, number>): Record<string, number> =>
  Object.fromEntries(Object.entries(issues).map(([k, n]) => [ISSUES_ANGLAISES[k] ?? k, n]));

const versAutomation = (l: EtatLigneWoo) => ({
  automation: NOM_ANGLAIS[l.evenement], active: l.actif, scenario_id: l.workflowId, template: l.modele, language: l.langue,
  template_status: l.etatChezMeta, new_version_awaiting_meta: l.versionProgrammee,
});

function versEtat(v: EtatWoo, lignes: readonly EtatLigneWoo[], issues: Record<string, number>) {
  const b = v.boutique;
  return {
    can_connect: v.branchable,
    store: b === null ? null : {
      url: b.adresse, name: b.nom, currency: b.devise, state: b.etat === 'connectee' ? 'connected' : 'disconnected',
      disconnect_reason: b.motifCoupure, connected_at: b.brancheeLe, webhooks_ok: b.webhooksOk,
    },
    pending_request: v.demande === null ? null : { url: v.demande.adresse, in_progress: v.demande.enCours, failure: v.demande.echec },
    // L'attestation ne vaut que pour l'adresse de la boutique branchée (celle d'une autre boutique est à redonner).
    consent_attested: v.attestation === null || !v.attestation.coche || (b !== null && v.attestation.adresse !== b.adresse)
      ? null : { at: v.attestation.le, by: v.attestation.email },
    automations: AUTOMATIONS_WOO.map((a) => {
      const l = lignes.find((x) => x.evenement === a);
      return l ? versAutomation(l) : { automation: NOM_ANGLAIS[a], active: false, scenario_id: null, template: null, language: null, template_status: null, new_version_awaiting_meta: false };
    }),
    data: DONNEES_WOO,
    outcomes_last_7_days: issuesAnglaises(issues),
  };
}

/** Ce qui reste à faire, dit à Claude d'après l'état. */
function suite(v: EtatWoo, lignes: readonly EtatLigneWoo[]): string | null {
  if (v.boutique === null || v.boutique.etat === 'coupee') {
    if (!v.branchable) return null;
    return v.demande?.enCours ? 'the merchant has to click Approve on the WordPress screen (approval_link of connect_woocommerce)' : 'connect_woocommerce with the store URL';
  }
  if (v.attestation === null || !v.attestation.coche || v.attestation.adresse !== v.boutique.adresse) {
    return 'set_woocommerce_automation with customers_consent_attested true, once the merchant confirmed the consent of their customers';
  }
  if (!lignes.some((l) => l.actif)) return 'set_woocommerce_automation with active true, once its template is approved (template_status APPROVED)';
  return null;
}

async function lireEtat(deps: DepsMcp, tenantId: string) {
  const [v, lignes, issues] = await Promise.all([
    etatWoo(deps.woocommerce.gestion, tenantId), etatDesLignesWoo(deps.woocommerce.lignes, tenantId), deps.woocommerce.store.compteurs(tenantId, 7),
  ]);
  return { ...versEtat(v, lignes, issues), next_step: suite(v, lignes) };
}

export const OUTILS_WOOCOMMERCE: OutilMcp[] = [
  {
    ...ficheOutilMcp('get_woocommerce_state'),
    fonction: null,
    description:
      'Tells whether a WooCommerce store is connected to the workspace (never its keys): its URL, name, currency, state '
      + '(connected, or disconnected with the reason), whether our two order webhooks are recorded (webhooks_ok; WooCommerce '
      + 'disables a webhook after five failed deliveries, and Messaging Me restores it within 15 minutes), a connection request in '
      + 'progress, who attested the consent of the customers and when, and the two automations (order_paid: a paid order, '
      + 'status Processing or Completed; order_completed: an order moved to Completed): on or off, their scenario, the '
      + 'template of the first step and its status at Meta. data lists the WooCommerce data a template can show '
      + '({{woocommerce.<name>}} in a text of the scenario). outcomes_last_7_days counts what happened to the orders (sent, '
      + 'too_old, without_phone...). next_step says what is left to do.',
    annotations: { title: 'Read the WooCommerce store', readOnlyHint: true, openWorldHint: false },
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps: DepsMcp, tenantId) {
      return lireEtat(deps, tenantId);
    },
  },
  {
    ...ficheOutilMcp('connect_woocommerce'),
    fonction: null,
    description:
      'Starts connecting the merchant\'s WooCommerce store: store_url is the address of their WordPress site (https; with its '
      + 'folder if WordPress is installed in one). The store is checked first (WordPress answers, WooCommerce is active). '
      + 'Returns approval_link: the merchant opens it while logged in as a WordPress administrator, and clicks Approve on '
      + 'the screen that names this workspace. WooCommerce then sends read and write keys to Messaging Me directly, never to '
      + 'you; get_woocommerce_state tells when the store is connected (a few seconds after Approve). The link expires after '
      + '30 minutes (expires_at). Connecting adds two webhooks to the store (order created, order updated) and nothing else. '
      + 'A workspace has a single store platform: one with a Shopify store is refused. Counts toward the workspace\'s heavy '
      + 'operations.',
    annotations: { title: 'Connect a WooCommerce store', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    entree: {
      type: 'object',
      properties: {
        store_url: { type: 'string', minLength: 1, maxLength: 400, description: 'The address of the WordPress site of the store, for example https://mystore.com.' },
      },
      required: ['store_url'],
      additionalProperties: false,
    },
    ecran: () => LISTES.integrations,
    async executer(deps: DepsMcp, tenantId, args, personne) {
      const c = await deps.couteux.consommer(tenantId);
      if (!c.accepte) throw refusDuPlafond(c.attenteMs);
      const r = await demanderBranchement(deps.woocommerce.gestion, tenantId, { adresse: args.store_url }, personne?.userId ?? null, 'claude_code');
      if (!r.ok) throw refusDuCoeur(r);
      journaliser('info', 'mcp_woocommerce_demande', { tenantId, userId: personne?.userId ?? null });
      return {
        approval_link: r.valeur.lien, expires_at: r.valeur.expireLe, store_url: r.valeur.adresse,
        next_step: 'give approval_link to the merchant: open it logged in as a WordPress administrator, then click Approve',
      };
    },
  },
  {
    ...ficheOutilMcp('set_woocommerce_automation'),
    fonction: null,
    description:
      'Turns a WooCommerce automation on or off: order_paid (a WhatsApp message when an order is paid) or order_completed '
      + '(when an order moves to Completed). The first message of each automation is a Utility template proposed by '
      + 'Messaging Me (first name, order number, and the amount for a paid order) and sent to Meta for approval when the '
      + 'consent is attested; its text '
      + 'and the rest of its scenario are changed in the console (Scenario > Automation > WooCommerce). Turning on is refused '
      + 'without the attestation, and on a number linked by QR code. customers_consent_attested true, ONLY once the merchant '
      + 'has confirmed themself in this conversation that the customers of their store agreed to receive their WhatsApp '
      + 'messages, offers included: it records their attestation (who, when, the exact wording) and proposes the two '
      + 'standard messages; false withdraws it and turns both automations off. Never answer for the merchant. An order paid '
      + 'before the store was connected sends nothing, nor a payment or a completion more than 6 hours old.',
    annotations: { title: 'Set a WooCommerce automation', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    entree: {
      type: 'object',
      properties: {
        automation: { type: 'string', enum: ['order_paid', 'order_completed'], description: 'order_paid or order_completed.' },
        active: { type: 'boolean', description: 'true to turn it on, false to turn it off. Absent: unchanged.' },
        customers_consent_attested: {
          type: 'boolean',
          description: 'true ONLY once the merchant has confirmed themself in this conversation the consent of their customers; false withdraws it.',
        },
      },
      required: ['automation'],
      additionalProperties: false,
    },
    ecran: () => LISTES.automationsWoocommerce,
    async executer(deps: DepsMcp, tenantId, args, personne, via) {
      const automation = args.automation === 'order_paid' ? 'commande_payee' : args.automation === 'order_completed' ? 'commande_expediee' : null;
      if (automation === null || !estAutomationWoo(automation)) throw new RefusOutil('paramètre « automation » : order_paid ou order_completed', 'invalid_args');
      if (args.active !== undefined && typeof args.active !== 'boolean') throw new RefusOutil('paramètre « active » : true ou false', 'invalid_args');
      if (args.customers_consent_attested !== undefined && typeof args.customers_consent_attested !== 'boolean') {
        throw new RefusOutil('paramètre « customers_consent_attested » : true ou false', 'invalid_args');
      }
      const par = personne?.userId ?? null;
      if (typeof args.customers_consent_attested === 'boolean') {
        const a = await attesterWoo(deps.woocommerce.gestion, tenantId, { coche: args.customers_consent_attested, langue: 'fr', origine: origineDuVia(via) }, par);
        if (!a.ok) throw refusDuCoeur(a);
        await apresAttestationWoo(deps.woocommerce.lignes, tenantId, args.customers_consent_attested, par);
      }
      if (typeof args.active === 'boolean') {
        const r = await reglerLigneWoo(deps.woocommerce.lignes, tenantId, automation, args.active, par);
        if (!r.ok) throw refusDuCoeur(r);
      }
      journaliser('info', 'mcp_woocommerce_automation', { tenantId, userId: par, automation, active: args.active ?? null });
      return lireEtat(deps, tenantId);
    },
  },
  {
    ...ficheOutilMcp('preview_woocommerce_order_history'),
    fonction: null,
    description:
      'Counts, before any catch-up, the paid orders (Processing, Completed or Refunded) created in the window of the '
      + 'connected WooCommerce store: the last 24 months on a paid plan (Pro and above), the last 60 days on Free '
      + '(window_start, longer_window). It says how many are already known (received live), how many would join a record '
      + '(attachable: the record of the order\'s phone, billing then shipping, or the buyer record the catch-up creates), '
      + 'how many buyer records it would create (records_to_create, one per billing phone, within the free places of the '
      + 'plan: free_places, null when unlimited; fills_free_places is true when they would take the last places of the plan, '
      + 'after which a new customer writing first could no longer get in: say it to the user before the catch-up), how many '
      + 'orders the plan\'s contact limit would leave out (over_plan_limit), how many have a usable phone whose record is not '
      + 'created (without_record: a contact deleted from the workspace after the order was paid, a phone that said STOP, or '
      + 'a phone only on the shipping address, a gift recipient who never gets a record) or no usable mobile phone '
      + '(without_usable_phone): counted, never kept, and how many were left out (never paid or unreadable). Writes nothing. '
      + 'complete is false when the 25 seconds of the preview were not enough to read every order: the counts are then '
      + 'partial, never a total. Refused without the merchant\'s consent attestation (consent_attested in '
      + 'get_woocommerce_state: the created records are opted in on its strength; ask the merchant, then pass it with '
      + 'import_woocommerce_order_history). Counts toward the workspace\'s heavy operations.',
    annotations: { title: 'Count the WooCommerce orders to catch up', readOnlyHint: true, openWorldHint: true },
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps: DepsMcp, tenantId) {
      const c = await deps.couteux.consommer(tenantId);
      if (!c.accepte) throw refusDuPlafond(c.attenteMs);
      const a = valeurDuRattrapageWoo(await apercuRepriseWoo(deps.woocommerce.reprise, tenantId));
      return {
        window_start: a.fenetreDebut, window: a.fenetre?.longue ? '24 months' : '60 days',
        longer_window: a.fenetre?.longue ? null : 'a paid plan (Pro and above): the catch-up then reads 24 months',
        paid_orders_read: a.lues, already_known: a.deja, attachable: a.rattachables,
        records_to_create: a.fichesACreer ?? 0, over_plan_limit: a.horsPlafond ?? 0, free_places: a.placesLibres ?? null,
        fills_free_places: a.remplitLesPlaces ?? false,
        without_record: a.sansFiche, without_usable_phone: a.sansNumero, left_out: a.ecartees, complete: a.complet,
      };
    },
  },
  {
    ...ficheOutilMcp('import_woocommerce_order_history'),
    fonction: null,
    description:
      'Starts the catch-up of the paid orders created in the window of the connected WooCommerce store (24 months on a paid '
      + 'plan, 60 days on Free: the same window as the preview), after preview_woocommerce_order_history and the user\'s yes. '
      + 'An order already known keeps its record; an unknown order joins the active record of its phone (billing, then '
      + 'shipping), with its amount and products, as a live order would have, or else the record of its buyer. When neither '
      + 'has a record, the catch-up creates the BUYER\'s record (the billing phone, never the shipping one: a gift recipient '
      + 'never gets in), one per phone, within the free places of the plan: opted in on the strength of the merchant\'s '
      + 'consent attestation (its source names it), tagged WooCommerce, and the order joins it. No record is created '
      + 'without a usable billing mobile phone, for a contact deleted from the workspace after the order was paid (a deleted '
      + 'contact is never recreated by the catch-up), or for a phone that said STOP; beyond the plan\'s contact limit the '
      + 'order is counted, never kept. It sends no message and attributes no revenue: find_contacts (orders, products, '
      + 'amount spent) then sees these orders. It runs in the background, a few minutes for most stores and over an hour '
      + 'for the largest: get_woocommerce_order_history follows it. Refused while another catch-up of the workspace is '
      + 'running, or without the merchant\'s consent attestation (customers_consent_attested: ask the merchant, never answer '
      + 'for them). Counts toward the workspace\'s heavy operations.',
    annotations: { title: 'Catch up the WooCommerce orders', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    entree: {
      type: 'object',
      properties: {
        customers_consent_attested: {
          type: 'boolean',
          description: 'true ONLY once the merchant has confirmed themself, in this conversation, that the customers of their store '
            + 'agreed to receive their WhatsApp messages, offers included: it records their attestation (who, when, the exact '
            + 'wording) before the catch-up starts. Never answer for the merchant. Required once: the buyer records the '
            + 'catch-up creates are opted in on its strength. As with set_woocommerce_automation, attesting also proposes the '
            + 'two standard order messages to Meta (Utility templates, both automations staying off); false changes nothing here.',
        },
      },
      additionalProperties: false,
    },
    ecran: () => LISTES.integrations,
    async executer(deps: DepsMcp, tenantId, args, personne, via) {
      if (args.customers_consent_attested !== undefined && typeof args.customers_consent_attested !== 'boolean') {
        throw new RefusOutil('paramètre « customers_consent_attested » : true ou false', 'invalid_args');
      }
      const c = await deps.couteux.consommer(tenantId);
      if (!c.accepte) throw refusDuPlafond(c.attenteMs);
      const par = personne?.userId ?? null;
      // L'attestation du marchand d'abord : sans elle, le rattrapage ne crée aucune fiche et se refuse.
      if (args.customers_consent_attested === true) {
        const a = await attesterWoo(deps.woocommerce.gestion, tenantId, { coche: true, langue: 'fr', origine: origineDuVia(via) }, par);
        if (!a.ok) throw refusDuCoeur(a);
        await apresAttestationWoo(deps.woocommerce.lignes, tenantId, true, par);
      }
      const r = valeurDuRattrapageWoo(await lancerRepriseWoo(deps.woocommerce.reprise, tenantId, par));
      journaliser('info', 'mcp_woocommerce_rattrapage', { tenantId, userId: par, reprise: r.id });
      return { ...versRattrapageWoo(r), next_step: 'get_woocommerce_order_history follows it: a few minutes for most stores, over an hour for the largest' };
    },
  },
  {
    ...ficheOutilMcp('get_woocommerce_order_history'),
    fonction: null,
    description:
      'The last catch-up of the WooCommerce orders of the workspace: its status (en_attente, en_cours, termine, refuse, '
      + 'erreur), interrupted when nothing moved for 15 minutes (import_woocommerce_order_history closes it and starts again), '
      + 'the window read, when it started and finished, its counts (paid orders read, attached to a record, buyer records '
      + 'created, left out over the plan\'s contact limit, already known, without a record, without a usable phone) and the '
      + 'reason it stopped. started is false when none was ever started for the connected store.',
    annotations: { title: 'Get the WooCommerce orders catch-up', readOnlyHint: true, openWorldHint: false },
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps: DepsMcp, tenantId) {
      const r = await etatRepriseWoo(deps.woocommerce.reprise, tenantId);
      if (!r) return { started: false, next_step: 'preview_woocommerce_order_history, then import_woocommerce_order_history once the user agrees' };
      return { started: true, ...versRattrapageWoo(r) };
    },
  },
  {
    ...ficheOutilMcp('disconnect_woocommerce'),
    fonction: null,
    description:
      'Disconnects the WooCommerce store: our webhooks are removed from the store (when it answers), its keys are erased, '
      + 'both automations turn off, and no message goes out anymore. Records and orders stay. WooCommerce has no API to '
      + 'delete the REST key: key_to_revoke is its name, which the merchant deletes in WooCommerce > Settings > Advanced > '
      + 'REST API (WooCommerce adds the date to it). connect_woocommerce connects it again.',
    annotations: { title: 'Disconnect the WooCommerce store', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    entree: { type: 'object', properties: {}, additionalProperties: false },
    ecran: () => LISTES.integrations,
    async executer(deps: DepsMcp, tenantId, _args, personne) {
      const r = await couperWoo(deps.woocommerce.gestion, tenantId);
      if (!r.ok) throw refusDuCoeur(r);
      journaliser('info', 'mcp_woocommerce_debranchee', { tenantId, userId: personne?.userId ?? null });
      return { disconnected: true, was_connected: !r.valeur.dejaCoupee, key_to_revoke: r.valeur.cleARevoquer };
    },
  },
];
