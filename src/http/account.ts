import { causeDeCoupure, type CauseCoupure } from '../meta/raison-coupure';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Guard } from '../auth/middleware';
import { computeAccountStatus, normalizeQuality, type AccountSignals, type QualityRating } from '../account/service';
import type { PullResult, PhoneStatusPatch } from '../account/pull';
import type { PhoneNumberRecord, HubspotPortalLink } from '../account/types';
import { espaceVerifie } from './scope';
import { ConnecteurEnReveil } from '../crm/hubspot-service';
import { messageDe } from '../lib/erreur';
import { journaliser } from '../lib/journal';
import type { EtatHistorique } from '../historique-whatsapp/store.pg';
import type { Fournisseur } from '../meta/credentials';
import { makeJournal, type AuditSink } from '../audit/journal';

// Ré-exportés : le serveur et les tests les importent par cette route.
export type { PhoneNumberRecord, HubspotPortalLink } from '../account/types';

export interface AccountRouteDeps {
  numeros: NumerosDep;
  /**
   * La photo de profil WhatsApp du numéro, relue à l'affichage (l'URL de Meta est signée et expire). Son échec ne
   * fait jamais échouer la route : une pastille absente n'empêche personne de travailler.
   */
  photoNumero(tenantId: string, phoneNumberId: string): Promise<string | null>;
  /** Pull Graph live du statut (numéro + santé WABA du tenant). null = pas de tentative (pas de token). Ne throw jamais. */
  pullStatus(phoneNumberId: string, tenantId: string): Promise<PullResult | null>;
  /** Enfile le rattrapage HubSpot (best-effort) à la reprise après pause. No-op si le pipeline analyse/push est inerte. */
  enqueueHubspotCatchup(tenantId: string): Promise<void>;
  /**
   * Le portail HubSpot relié à l'espace, lu par le connecteur (`lireHubspotPortal`). Une panne lève : cette route
   * l'affiche « non connecté », ce qui n'est qu'un affichage ; un connecteur qui se réveille (`ConnecteurEnReveil`),
   * elle le rend avec `reveil`, pour que l'écran dise « connexion en cours » et relise.
   */
  hubspotPortal(tenantId: string): Promise<HubspotPortalLink>;
  /** L'import des anciennes conversations du numéro (`PgHistoriqueWhatsAppStore.etatDe`) ; `null` : pas demandé. */
  etatHistorique(tenantId: string): Promise<EtatHistorique | null>;
  /** Déconnexion complète : délie le portail HubSpot côté connecteur (mm-hubspot révoque le token si dernier tenant).
  *  Optionnel : absent si le canal service n'est pas configuré -> la route répond 503. À appeler avant le reset local. */
  disconnectHubspot?(tenantId: string): Promise<{ disconnected: boolean; revoked: boolean }>;
  /** Le journal d'audit (lot J2) : la déconnexion complète de HubSpot, par l'une ou l'autre de ses deux portes. */
  audit: AuditSink;
}

/** Ce que les routes lisent et écrivent du statut des numéros. */
export interface NumerosDep {
  /** Numéro principal du tenant (avec statut persisté). null si le tenant n'a aucun numéro. */
  getPhoneNumber(tenantId: string): Promise<PhoneNumberRecord | null>;
  /** Persiste le statut fraîchement pull (coalesce : n'écrase pas un connu par un undefined). */
  saveStatus(phoneNumberId: string, patch: PhoneStatusPatch): Promise<void>;
  /** Active/coupe/pause la synchro HubSpot d'un numéro (scopé tenant). `updated=false` si le numéro n'appartient pas
  *  au tenant ; `resumedFrom` non-null = on vient de reprendre depuis une pause -> déclencher le rattrapage. */
  setHubspotConnected(phoneNumberId: string, tenantId: string, connected: boolean): Promise<{ updated: boolean; resumedFrom: string | null }>;
  /** Reflet local de la déconnexion : coupe hubspot_connected de tous les numéros du tenant (après succès connecteur). */
  disconnectHubspotTenant(tenantId: string): Promise<{ updated: boolean }>;
}

/**
 * La pastille d'un compte relié par 360dialog : on ne lit ni sa qualité ni son statut chez Meta. Une clé refusée (un 401
 * à l'envoi l'a invalidée) se dit en rouge, avec le geste qui la répare ; sinon « connecté », gris, jamais un faux vert.
 */
export function statut360dialog(cleRefusee: boolean): ReturnType<typeof computeAccountStatus> {
  return cleRefusee
    ? { dot: 'red', label: 'Clé 360dialog refusée', reason: 'La clé d’API du numéro a été refusée par 360dialog : collez la nouvelle clé depuis l’Accueil.', en: { label: '360dialog key refused', reason: '360dialog refused the number’s API key: paste the new key from the Home page.' } }
    : { dot: 'grey', label: 'Compte connecté', reason: 'Numéro relié par 360dialog : sa qualité ne se lit pas depuis la console.', en: { label: 'Account connected', reason: 'Number linked through 360dialog: its quality cannot be read from the console.' } };
}

export interface AccountStatusResponse {
  hasNumber: boolean;
  /** Id Meta du numéro principal (requis côté front pour le PATCH du toggle HubSpot). null si aucun numéro. */
  phoneNumberId: string | null;
  number: string | null;
  tier: string | null;
  quality: QualityRating;
  numberStatus: string | null;
  /** Statut de vérification du nom (name_status). null = inconnu. */
  nameStatus: string | null;
  /** Vérification du numéro (code_verification_status). null = inconnu. */
  codeVerificationStatus: string | null;
  /** Débit d'envoi (throughput level). null = inconnu. */
  throughputLevel: string | null;
  /** Nom d'affichage vérifié (verified_name). null = inconnu. */
  verifiedName: string | null;
  /** Santé WABA (health_status.can_send_message). null = inconnu. */
  wabaHealthStatus: string | null;
  /**
   * Le compte WhatsApp est bloqué chez Meta pour son moyen de paiement (erreur 141006 de `health_status`) : l'Accueil
   * dit d'ajouter la carte. null = inconnu.
   */
  paiementMetaBloque: boolean | null;
  /** Revue du compte WABA (account_review_status). null = inconnu. */
  accountReviewStatus: string | null;
  /** Vérification d'entreprise (business_verification_status). null = inconnu. */
  businessVerificationStatus: string | null;
  /** Onboarding API MM Lite (marketing_messages_lite_api_status : "ONBOARDED" / autre). null = inconnu / non communiqué. */
  marketingMessagesLiteApiStatus: string | null;
  /** Nom du business propriétaire du WABA (owner_business_info.name). null = inconnu. */
  ownerBusinessName: string | null;
  /**
   * Photo de profil WhatsApp du numéro (la pastille que voient les destinataires). `null` = aucune photo ou lecture
   * impossible, cas courant. L'URL est signée et expire : jamais stockée, elle se relit.
   */
  photoProfilUrl: string | null;
  /** Synchro HubSpot active pour le numéro principal (pastille + toggle). */
  hubspotConnected: boolean;
  /** Instant de pause : non-null + hubspotConnected=false -> « en pause » (vs « jamais activé » si null). */
  hubspotPausedAt: string | null;
  /** Portail HubSpot lié au tenant, lu par le connecteur. Sert à afficher le portail branché ou le CTA « Connecter HubSpot ». */
  hubspotPortal: HubspotPortalLink;
  /**
   * Instant où le numéro a été délié de l'espace (ISO). `null` = relié, ou aucun numéro.
   * Délié, le numéro reste affiché : c'est ce qui permet de le relier d'un clic depuis l'Accueil.
   */
  delieLe: string | null;
  /**
   * Instant où Meta a coupé la coexistence du numéro (ISO, `account_update`). `null` = pas coupée, ou aucun numéro. Le numéro
   * est alors aussi délié, mais « Relier » le refuse : l'Accueil mène à « Connecter WhatsApp », où la coexistence se refait.
   */
  coexistenceCoupeeLe: string | null;
  /** Pourquoi, dans les deux langues (`causeDeCoupure`). `null` = pas coupée. */
  coexistenceCoupureCause: CauseCoupure | null;
  /**
   * Le numéro est relié en coexistence, gardé dans l'application WhatsApp Business (migration 0253). « Renouveler la
   * connexion Meta » rouvre alors la fenêtre qui GARDE l'application : la fenêtre ordinaire l'en ferait sortir.
   */
  coexistence: boolean;
  /** Par où passe le compte : `meta` (Embedded Signup) ou `360dialog`. `null` sans numéro. La console masque ce qui ne peut pas marcher. */
  fournisseur: Fournisseur | null;
  /**
   * L'import des anciennes conversations WhatsApp, demandé à la connexion du numéro. `null` : pas demandé (ou illisible).
   * `horsPlace` : les conversations laissées de côté, la limite de contacts de l'offre étant presque atteinte.
   */
  historiqueWhatsapp: EtatHistorique | null;
  status: ReturnType<typeof computeAccountStatus>;
}

/** Ce que lit la lecture de l'Accueil : une partie des dépendances de sa route, les mêmes objets. */
export type DepsEtatDuCompte = Pick<AccountRouteDeps, 'numeros' | 'photoNumero' | 'pullStatus' | 'hubspotPortal' | 'etatHistorique'>;

/**
 * Statut du compte WhatsApp (page Accueil) : numéro + pastille vert/ambre/rouge/gris + champs Meta enrichis
 * + drapeau HubSpot. Pull Graph live à chaque appel, persiste le résultat (rafraîchit en base), puis compose.
 * Un échec de pull ne fait jamais échouer la lecture (statut gris/rouge). Partagée par la route `GET /account-status`
 * et l'outil MCP `get_account_status` (lot 1 du CSM virtuel, B7) : une seule source, la console et Claude lisent le
 * même état.
 */
export async function lireEtatDuCompte(deps: DepsEtatDuCompte, tenant: string): Promise<AccountStatusResponse> {

  // Portail HubSpot du tenant, lu par le connecteur. Au mieux : un échec (connecteur injoignable) ne fait jamais
  // échouer la route -> on retombe sur « non connecté », comme le pull. Ce n'est qu'un affichage. Lu EN MÊME TEMPS
  // que le numéro : l'attente du connecteur ne s'ajoute pas à celle de la base.
  const [hubspotPortal, pn, historiqueWhatsapp] = await Promise.all([
    deps.hubspotPortal(tenant).catch((err: unknown): HubspotPortalLink =>
      err instanceof ConnecteurEnReveil ? { connected: false, reveil: true } : { connected: false }),
    deps.numeros.getPhoneNumber(tenant),
    deps.etatHistorique(tenant).catch((err: unknown) => {
      journaliser('error', 'historique_whatsapp_etat_illisible', { tenantId: tenant, err });
      return null;
    }),
  ]);
  if (!pn) {
    const body: AccountStatusResponse = {
      hasNumber: false,
      phoneNumberId: null,
      number: null,
      tier: null,
      quality: 'UNKNOWN',
      numberStatus: null,
      nameStatus: null,
      codeVerificationStatus: null,
      throughputLevel: null,
      verifiedName: null,
      wabaHealthStatus: null,
      paiementMetaBloque: null,
      accountReviewStatus: null,
      businessVerificationStatus: null,
      marketingMessagesLiteApiStatus: null,
      ownerBusinessName: null,
      photoProfilUrl: null,
      hubspotConnected: false,
      hubspotPausedAt: null,
      hubspotPortal,
      delieLe: null,
      coexistenceCoupeeLe: null,
      coexistenceCoupureCause: null,
      coexistence: false,
      fournisseur: null,
      historiqueWhatsapp: null,
      status: { dot: 'grey', label: 'Aucun numéro', reason: "Aucun numéro WhatsApp n'est rattaché à ce compte.", en: { label: 'No number', reason: 'No WhatsApp number is linked to this account.' } },
    };
    return body;
  }

  const fournisseur = pn.fournisseur ?? 'meta';
  // La pastille, en même temps que le pull (deux appels Meta indépendants, on ne les met pas en file).
  // `catch(() => null)` : voir la dépendance, une photo manquante ne vaut pas un Accueil en erreur.
  // Un compte 360dialog n'interroge pas Meta (sa clé n'y part jamais) : ni pull ni photo.
  const [pull, photo] = fournisseur === '360dialog'
    ? [null, null]
    : await Promise.all([
      deps.pullStatus(pn.id, tenant),
      deps.photoNumero(tenant, pn.id).catch(() => null),
    ]);
  // Le pull frais est enregistré (en coalesce), sauf le numéro d'affichage, qui ne se réécrit pas d'ici.
  const frais = pull && pull.ok ? pull : undefined;
  if (frais) {
    const { ok: _ok, displayPhoneNumber: _affiche, ...patch } = frais;
    await deps.numeros.saveStatus(pn.id, patch);
  }
  // Valeurs affichées : le pull frais prime, sinon on retombe sur le dernier connu (persisté).
  const quality = normalizeQuality(frais?.qualityRating ?? pn.qualityRating);
  const numberStatus = frais?.status ?? pn.status ?? undefined;
  let signals: AccountSignals;
  if (frais) {
    signals = { reachable: true, quality, numberStatus };
  } else if (pull && !pull.ok) {
    signals = { reachable: false, authError: pull.authError, quality, numberStatus };
  } else {
    // pull === null : pas de tentative live (token absent) -> statut sur le dernier connu, marqué indisponible.
    signals = { reachable: false, quality, numberStatus };
  }

  const cause = causeDeCoupure(pn.coexistenceCoupureRaison);
  const body: AccountStatusResponse = {
    hasNumber: true,
    phoneNumberId: pn.id,
    number: frais?.displayPhoneNumber ?? pn.displayPhoneNumber ?? null,
    tier: frais?.messagingLimitTier ?? pn.messagingLimitTier ?? null,
    quality,
    numberStatus: numberStatus ?? null,
    nameStatus: frais?.nameStatus ?? pn.nameStatus ?? null,
    codeVerificationStatus: frais?.codeVerificationStatus ?? pn.codeVerificationStatus ?? null,
    throughputLevel: frais?.throughputLevel ?? pn.throughputLevel ?? null,
    verifiedName: frais?.verifiedName ?? pn.verifiedName ?? null,
    wabaHealthStatus: frais?.wabaHealthStatus ?? pn.wabaHealthStatus ?? null,
    paiementMetaBloque: frais?.wabaPaiementBloque ?? pn.wabaPaiementBloque ?? null,
    accountReviewStatus: frais?.accountReviewStatus ?? pn.accountReviewStatus ?? null,
    businessVerificationStatus: frais?.businessVerificationStatus ?? pn.businessVerificationStatus ?? null,
    marketingMessagesLiteApiStatus: frais?.marketingMessagesLiteApiStatus ?? pn.marketingMessagesLiteApiStatus ?? null,
    ownerBusinessName: frais?.ownerBusinessName ?? pn.ownerBusinessName ?? null,
    photoProfilUrl: photo,
    hubspotConnected: pn.hubspotConnected,
    hubspotPausedAt: pn.hubspotPausedAt,
    hubspotPortal,
    delieLe: pn.delieLe,
    coexistenceCoupeeLe: pn.coexistenceCoupeeLe ?? null,
    coexistenceCoupureCause: pn.coexistenceCoupeeLe ? cause : null,
    coexistence: pn.coexistence === true,
    fournisseur,
    historiqueWhatsapp,
    // Délié, la pastille le dit, au lieu d'un « opérationnel » vrai chez Meta et faux chez nous : cet espace
    // n'envoie ni ne reçoit plus rien par ce numéro. Coupé par Meta, elle dit pourquoi et ce qui le rétablit.
    status: pn.coexistenceCoupeeLe
      ? {
        dot: 'grey', label: 'Liaison coupée par Meta',
        reason: `Meta a coupé la liaison de ce numéro avec l’application WhatsApp Business : aucun message WhatsApp ne part. ${cause.fr} Ouvrez l’application sur votre téléphone, puis gardez-la de nouveau depuis « Connecter WhatsApp ».`,
        en: { label: 'Link cut by Meta', reason: `Meta cut the link between this number and the WhatsApp Business app: no WhatsApp message goes out. ${cause.en} Open the app on your phone, then keep it again from “Connect WhatsApp”.` },
      }
      : pn.delieLe
      ? {
        dot: 'grey', label: 'Numéro délié', reason: 'Numéro délié de cet espace : aucun message WhatsApp ne part, et les messages reçus ne sont pas enregistrés.',
        en: { label: 'Number unlinked', reason: 'Number unlinked from this workspace: no WhatsApp message goes out, and incoming messages are not recorded.' },
      }
      : fournisseur === '360dialog' ? statut360dialog(pn.identifiantRefuse === true) : computeAccountStatus(signals),
  };
  return body;
}

/**
 * Déconnexion complète du portail, partagée par ses deux portes (celle d'un numéro, celle de l'espace) et par l'outil
 * `disconnect_hubspot` (lot 7 du CSM, livraison 7.8). On délie le portail côté connecteur (qui révoque le token si dernier
 * espace), puis on coupe en base seulement si l'appel a réussi : l'inverse laisserait mba « coupé » pendant que le portail
 * pousse encore. Tous les numéros de l'espace passent coupés. Le journal d'audit reste à la porte, qui le signe.
 */
export async function deconnecterPortailHubspot(
  deps: Pick<AccountRouteDeps, 'disconnectHubspot' | 'numeros'>, tenant: string,
): Promise<{ ok: true; disconnected: boolean } | { ok: false; code: 502 | 503; error: string }> {
  if (!deps.disconnectHubspot) return { ok: false, code: 503, error: 'canal de déconnexion HubSpot indisponible' };
  let result: { disconnected: boolean; revoked: boolean };
  try {
    result = await deps.disconnectHubspot(tenant);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('disconnectHubspot (connecteur) échoué, reset local NON appliqué (anti-drift):', messageDe(err));
    // 502 gardé : c'est notre panne (le connecteur est un service à nous, déjà rejoué par `withRetry`), et l'écran
    // ne lit pas ce corps (il annule sa bascule optimiste). Le jour où il affichera `error`, ce code passe en 422.
    return { ok: false, code: 502, error: 'échec de la déconnexion côté connecteur HubSpot' };
  }
  await deps.numeros.disconnectHubspotTenant(tenant);
  return { ok: true, disconnected: result.disconnected };
}

/**
 * La synchro HubSpot d'un numéro, coupée (pause) ou reprise, partagée par la route et par `set_hubspot_sync` (livraison
 * 7.8). 🔴 Scopée espace en SQL : un admin ne peut pas basculer le numéro d'un autre client. Une reprise après pause
 * déclenche le rattrapage, au mieux : un échec d'enfilement ne fait jamais échouer la bascule (les marques pending_catchup
 * restent, un futur resume les rejouera, et le balayage du worker aussi).
 */
export async function basculerSynchroHubspot(
  deps: Pick<AccountRouteDeps, 'numeros' | 'enqueueHubspotCatchup'>, tenant: string, phoneNumberId: string, connected: boolean,
): Promise<{ updated: false } | { updated: true; catchupTriggered: boolean }> {
  const { updated, resumedFrom } = await deps.numeros.setHubspotConnected(phoneNumberId, tenant, connected);
  if (!updated) return { updated: false };
  let catchupTriggered = false;
  if (resumedFrom !== null) {
    catchupTriggered = await deps.enqueueHubspotCatchup(tenant).then(() => true).catch((err) => {
      // Journalisé (pas silencieux) : le filet de sécurité (sweep worker) rejouera les marques restées, donc pas
      // de perte même si cet enqueue immédiat échoue.
      // eslint-disable-next-line no-console
      console.error('enqueueHubspotCatchup échoué (best-effort ; le sweep rattrapera):', messageDe(err));
      return false;
    });
  }
  return { updated: true, catchupTriggered };
}

/**
 * Le corps de la bascule HubSpot d'un numéro : `connected`, et `action` facultative. Lu par ce schéma depuis la livraison
 * 7.8 (la parité des champs le compare à l'outil), avec les MÊMES refus qu'à la main ; un champ en trop reste ignoré.
 */
export const corpsSynchroHubspot = z.object({ connected: z.boolean(), action: z.enum(['pause', 'disconnect']).optional() });

export function registerAccount(app: FastifyInstance, deps: AccountRouteDeps, garde: Guard): void {
  const opts = { preHandler: garde };
  const journal = makeJournal(deps.audit);

  /**
   * Déconnexion complète d'un espace sans numéro : un espace peut relier un portail sans numéro, et l'interrupteur
   * refuse de s'éteindre tant qu'un portail est relié ; sans cette porte, il l'enfermerait. Même geste que la porte
   * d'un numéro : `deconnecterPortail`.
   */
  app.post('/tenants/:tenantId/hubspot/deconnexion', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const r = await deconnecterPortailHubspot(deps, tenant);
    if (!r.ok) return reply.code(r.code).send({ error: r.error });
    await journal(tenant, req, 'hubspot.deconnecte', { kind: 'tenant', id: tenant }, { porte: 'espace', delie: r.disconnected });
    return reply.code(200).send({ hubspotConnected: false, disconnected: r.disconnected });
  });

  // Le statut du compte WhatsApp (page Accueil). Route admin-only (garde de groupe) ; l'outil MCP qui la partage exige
  // une personne, un admin relu à chaque appel.
  app.get('/tenants/:tenantId/account-status', opts, async (req, reply) => {
    return reply.code(200).send(await lireEtatDuCompte(deps, espaceVerifie(req)));
  });

  // Toggle HubSpot par numéro (admin) : coupe ou active vraiment la synchro (le worker gate le push d'analyse
  // sur ce drapeau). 🔴 Scopé espace en SQL : un admin ne peut pas basculer le numéro d'un autre client.
  app.patch('/tenants/:tenantId/phone-numbers/:phoneNumberId/hubspot', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { phoneNumberId } = req.params as { phoneNumberId: string };
    const lu = corpsSynchroHubspot.safeParse(req.body ?? {});
    if (!lu.success) {
      // Les refus d'avant le schéma, dans le même ordre : `connected` d'abord (Zod suit l'ordre des clés), puis `action`.
      const champ = lu.error.issues[0]?.path[0];
      return reply.code(400).send({ error: champ === 'action' ? "action invalide ('pause' ou 'disconnect')" : 'connected requis (booléen)' });
    }
    const body = lu.data;
    // Déconnexion complète, uniquement en coupant : voir `deconnecterPortailHubspot`.
    if (body.action === 'disconnect') {
      if (body.connected !== false) return reply.code(400).send({ error: 'disconnect impose connected:false' });
      const r = await deconnecterPortailHubspot(deps, tenant);
      if (!r.ok) return reply.code(r.code).send({ error: r.error });
      await journal(tenant, req, 'hubspot.deconnecte', { kind: 'tenant', id: tenant }, { porte: 'numero', delie: r.disconnected });
      return reply.code(200).send({ phoneNumberId, hubspotConnected: false, disconnected: r.disconnected });
    }
    const r = await basculerSynchroHubspot(deps, tenant, phoneNumberId, body.connected);
    if (!r.updated) return reply.code(404).send({ error: 'numéro inconnu pour ce tenant' });
    return reply.code(200).send({ phoneNumberId, hubspotConnected: body.connected, catchupTriggered: r.catchupTriggered });
  });
}
