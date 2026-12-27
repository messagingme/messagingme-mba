'use client';

/**
 * Le compte : profil, statut WhatsApp, import HubSpot, exploitation /ops, support, admin.
 *
 * Sorti de `lib/api.ts` le 2026-09-01 (lot 5 du programme II), qui pesait 1 874 lignes. Le socle HTTP
 * (`./http`) etait deja extrait : ce decoupage-ci ne separe que des surfaces d'appel, sans etat partage.
 * `lib/api.ts` reste le point d'entree et reexporte tout, donc AUCUN des 67 importeurs ne change.
 */

import { request, ApiError, BASE, type Refus401 } from '../http';
import { fileToDataUrl } from '../image';
import { typeDeBlobSur } from '../piece-jointe';
import type { Langue } from '../partage/langues';
import type { EspaceParcours, EtapeParcours, JoursParcours } from '../partage/parcours-connexion';
import type { LoginResult, EtapeSecondFacteur } from './auth';
import type { ImportReport } from './contacts';
// La grille de prix : le TYPE vit avec les autres types de stats, les deux appels d'exploitation ici.
import type { DailyPoint, GrillePrix } from './stats';
import type { CohorteJours, VueActivation, VueFil } from '../partage/activation';
import type { VueAppels } from '../partage/appels';
import type { VueAdressesSansSuite } from '../partage/inscription';

// --- Accueil : profil courant + statut compte WhatsApp ---

export interface MeResponse {
  email: string;
  name: string | null;
  role: string;
  /** L'adresse ouvre l'exploitation (`/ops`) : seulement le lien du menu, la garde est côté serveur. Absent = non. */
  exploitation?: true;
  /** La fenêtre de bienvenue est encore à montrer à ce compte (plan 2026-11-19-accueil-pro). Absent = non. */
  accueilAFaire?: true;
}
export function getMe(tenantId: string): Promise<MeResponse> {
  return request<MeResponse>(`/tenants/${tenantId}/me`);
}
/** Où en est l'espace dans « Bien démarrer » (plan 2026-11-24-guide-demarrage) : cinq oui/non, lus par la checklist. */
export interface EtatDemarrage { numero: boolean; outil: boolean; scenarioOuCampagne: boolean; agent: boolean; bulle: boolean }
/**
 * `null` quand la route manque (une API plus ancienne) ou échoue : la checklist s'affiche alors sans coche, jamais en
 * erreur. Une réponse dont un champ n'est pas un booléen vaut `false` pour ce champ.
 */
export async function getDemarrage(tenantId: string): Promise<EtatDemarrage | null> {
  try {
    const r = await request<Record<string, unknown>>(`/tenants/${tenantId}/demarrage`);
    const oui = (k: string) => r[k] === true;
    return { numero: oui('numero'), outil: oui('outil'), scenarioOuCampagne: oui('scenarioOuCampagne'), agent: oui('agent'), bulle: oui('bulle') };
  } catch {
    return null;
  }
}
/** Le compte a fait son choix dans la fenêtre de bienvenue : elle ne revient plus. */
export async function marquerAccueil(tenantId: string): Promise<void> {
  await request<void>(`/tenants/${tenantId}/moi/accueil`, { method: 'POST', body: JSON.stringify({}) });
}

// --- Changer d'espace sans se déconnecter (menu du compte) ---

/**
 * Un espace de l'identité de la session. `actuel` : celui de la session. `tenantCode` : le code d'espace à lire et à
 * donner au support (2026-11-19), absent d'une API d'avant le champ.
 */
export interface EspaceDuCompte { tenantId: string; tenantName: string; tenantCode?: string; role: string; actuel: boolean }
/**
 * Les espaces que l'adresse connectée peut ouvrir. Une réponse sans liste (API d'avant la route, corps inattendu)
 * vaut aucune : le menu n'affiche alors simplement pas l'entrée.
 */
export async function getEspaces(tenantId: string): Promise<EspaceDuCompte[]> {
  const r = await request<{ espaces?: unknown }>(`/tenants/${tenantId}/espaces`);
  return Array.isArray(r.espaces) ? (r.espaces as EspaceDuCompte[]) : [];
}
/** Une session sur l'espace `cible`, de la même forme qu'une connexion, et qui expire quand l'actuelle expire. */
export function changerEspace(tenantId: string, cible: string): Promise<LoginResult> {
  return request<LoginResult>(`/tenants/${tenantId}/changer-espace`, { method: 'POST', body: JSON.stringify({ tenantId: cible }) });
}

export type AccountDot = 'green' | 'amber' | 'red' | 'grey';
export interface AccountStatusResponse {
  hasNumber: boolean;
  /** Id Meta du numéro principal (requis pour le PATCH du toggle HubSpot). */
  phoneNumberId: string | null;
  number: string | null;
  tier: string | null;
  quality: 'GREEN' | 'YELLOW' | 'RED' | 'UNKNOWN';
  numberStatus: string | null;
  nameStatus: string | null;
  codeVerificationStatus: string | null;
  throughputLevel: string | null;
  verifiedName: string | null;
  wabaHealthStatus: string | null;
  /** Bloqué chez Meta pour le moyen de paiement ; absent tant que l'API ne le rend pas. */
  paiementMetaBloque?: boolean | null;
  accountReviewStatus: string | null;
  businessVerificationStatus: string | null;
  /** Onboarding API MM Lite (marketing_messages_lite_api_status). null = non communiqué par Meta. */
  marketingMessagesLiteApiStatus: string | null;
  /** Business propriétaire du WABA (owner_business_info.name). null = inconnu. */
  ownerBusinessName: string | null;
  /**
   * Photo de profil WhatsApp du numero (la pastille du Business Manager). `null` = aucune photo posee, ou
   * lecture impossible. Optionnel a la lecture : une API plus ancienne que ce champ ne l'envoie pas.
   *
   * ⚠️ L'URL est SIGNEE et EXPIRE : elle vient du serveur a chaque affichage, elle ne se met pas en cache
   * cote navigateur au-dela de la page.
   */
  photoProfilUrl?: string | null;
  hubspotConnected: boolean;
  /** Instant de pause de la synchro (F3-a). null = jamais activé OU actif ; non-null + hubspotConnected=false = en pause. */
  hubspotPausedAt: string | null;
  /** Portail HubSpot lié au tenant, lu par le connecteur. connected=false -> proposer « Connecter HubSpot ».
   *  listsScopeGranted -> le portail a accordé crm.lists.read (import de listes sans re-consentement). */
  /** `reveil` : le connecteur se réveillait (une quinzaine de secondes), `connected` n'en sait rien : « connexion en cours ». */
  hubspotPortal: { connected: boolean; hubId?: string; hubDomain?: string | null; listsScopeGranted?: boolean; routingMode?: 'mm_routing' | 'hubspot_native'; reveil?: boolean };
  /**
   * Instant où le numéro a été DÉLIÉ de l'espace (migration 0180, ISO). `null` = relié. OPTIONNEL à la lecture :
   * une API plus ancienne ne l'envoie pas, et l'absence veut dire « relié », ce qu'il était forcément.
   */
  delieLe?: string | null;
  /**
   * Instant où Meta a COUPÉ la coexistence du numéro (ISO, `account_update`). `null` ou absent (API plus ancienne) = pas
   * coupée. Coupé, le numéro est aussi délié, mais « Relier » le refuse : la coexistence se refait par « Connecter WhatsApp ».
   */
  coexistenceCoupeeLe?: string | null;
  /** Pourquoi Meta l'a coupée, dans les deux langues. Absent (API plus ancienne) : rien n'est dit de la cause. */
  coexistenceCoupureCause?: { fr: string; en: string } | null;
  /** Le numéro est relié en coexistence. Absent (API plus ancienne) : lu comme non, l'ancien comportement. */
  coexistence?: boolean;
  /** La reprise des anciennes conversations, demandée à la connexion. `null` ou absent (API plus ancienne) : pas demandée. */
  historiqueWhatsapp?: EtatHistorique | null;
  /** `en` : les mêmes textes en anglais. Absent (API plus ancienne) : la console anglaise garde le français. */
  status: { dot: AccountDot; label: string; reason: string; en?: { label: string; reason: string } };
}
/** `horsPlace` : les conversations laissées de côté, la limite de contacts de la formule étant presque atteinte. */
export interface EtatHistorique {
  etat: 'en_cours' | 'finie' | 'refusee' | 'echouee';
  conversations: number;
  horsPlace: number;
}
export function getAccountStatus(tenantId: string): Promise<AccountStatusResponse> {
  return request<AccountStatusResponse>(`/tenants/${tenantId}/account-status`);
}
/** Active/coupe/pause la synchro HubSpot d'un numéro (toggle admin). `catchupTriggered` = true si on vient de
 *  reprendre après une pause (le rattrapage des analyses accumulées est en cours côté worker). */
export function setHubspotConnected(tenantId: string, phoneNumberId: string, connected: boolean): Promise<{ phoneNumberId: string; hubspotConnected: boolean; catchupTriggered: boolean }> {
  return request(`/tenants/${tenantId}/phone-numbers/${encodeURIComponent(phoneNumberId)}/hubspot`, {
    method: 'PATCH',
    body: JSON.stringify({ connected }),
  });
}
/** Déconnexion COMPLÈTE (candidat 2) : délie le portail HubSpot du tenant (le connecteur révoque le token si dernier
 *  tenant) et coupe la synchro de TOUS les numéros du tenant. `disconnected:false` = déjà délié (succès idempotent). */
export function disconnectHubspot(tenantId: string, phoneNumberId: string): Promise<{ phoneNumberId: string; hubspotConnected: boolean; disconnected: boolean }> {
  return request(`/tenants/${tenantId}/phone-numbers/${encodeURIComponent(phoneNumberId)}/hubspot`, {
    method: 'PATCH',
    body: JSON.stringify({ connected: false, action: 'disconnect' }),
  });
}
/**
 * Déconnexion COMPLÈTE d'un espace SANS numéro (interrupteur HubSpot, migration 0179). Même geste que
 * `disconnectHubspot`, sans le numéro que cette porte-là exige : un espace neuf peut relier un portail avant
 * d'avoir un numéro, et doit pouvoir le délier.
 */
export function deconnecterHubspotEspace(tenantId: string): Promise<{ hubspotConnected: boolean; disconnected: boolean }> {
  return request(`/tenants/${tenantId}/hubspot/deconnexion`, { method: 'POST', body: JSON.stringify({}) });
}

// --- Import de listes HubSpot (3e source de campagne) ---

export interface HubspotList { listId: string; name: string; size: number | null; processingType: string }
/**
 * Réponse du GET /hubspot/lists : `available:false` si le toggle est OFF (sans reason) OU si la synchro est en pause
 * (`reason:'paused'`, F3-b) ; sinon lists (ou re-consentement requis).
 */
export interface HubspotListsResult {
  available: boolean;
  reason?: 'reconsent_required' | 'paused';
  reconsentUrl?: string;
  lists?: HubspotList[];
}
export function listHubspotLists(tenantId: string, query?: string): Promise<HubspotListsResult> {
  const qs = query ? `?query=${encodeURIComponent(query)}` : '';
  return request<HubspotListsResult>(`/tenants/${tenantId}/hubspot/lists${qs}`);
}
/** Une étape de deal du portail. `closed` = étape de fin (gagné/perdu), signalée à l'écran. */
export interface HubspotDealStage { id: string; label: string; closed: boolean }
export interface HubspotDealPipeline { id: string; label: string; stages: HubspotDealStage[] }
/**
 * Pipelines du portail avec les libellés de leurs étapes, pour régler une automation « étape de deal » sans
 * aller recopier un identifiant opaque dans HubSpot. `connected:false` = aucun portail lié (pas une erreur).
 */
export function listHubspotDealStages(tenantId: string): Promise<{ connected: boolean; pipelines: HubspotDealPipeline[] }> {
  return request(`/tenants/${tenantId}/hubspot/deal-stages`);
}

/**
 * Crée UN contact à la main (le mini-CRM ne savait le faire que par import CSV). `status` dit si le contact a
 * été créé ou si un contact portant ce numéro EXISTAIT déjà et a été mis à jour : l'écran ne doit pas annoncer
 * une création dans le second cas.
 */
export function createContact(
  tenantId: string,
  input: { phone: string; name?: string; fields?: Record<string, string>; tags?: string[]; optIn?: boolean; bsuid?: string },
): Promise<{ status: 'created' | 'updated'; contactId?: string }> {
  return request(`/tenants/${tenantId}/contacts`, { method: 'POST', body: JSON.stringify(input) });
}

/** Importe une liste HubSpot comme contacts (opt-in jamais activé, tag « HubSpot: <nom> »). `tags` = tag(s)
 *  réellement posé(s) par le serveur (source de vérité pour filtrer les contacts importés). */
export function importHubspotList(tenantId: string, listId: string, listName: string): Promise<ImportReport & { truncated: boolean; skippedNoPhone: number; tags: string[] }> {
  return request(`/tenants/${tenantId}/hubspot/import`, { method: 'POST', body: JSON.stringify({ listId, listName }) });
}

// --- Surface d'exploitation cross-tenant (/ops) : la session d'EXPLOITATION, jamais la session d'espace ---

export interface TenantOverviewRow {
  id: string;
  name: string;
  /** Le code d'espace (filtre et affichage de `/ops`) ; absent d'une API d'avant le 2026-11-19. */
  code?: string;
  createdAt: string;
  /** L'offre de l'espace (`base` est la Free), essai en cours compris ; absente d'une API d'avant le 2026-12-27. */
  offre?: string;
  mbaEnabled: boolean;
  users: number;
  contacts: number;
  messages: number;
  templatesUsed: number;
  lastSendAt: string | null;
  phone: string | null;
  phoneStatus: string | null;
  quality: string | null;
  /** Les membres actifs, administrateurs d'abord (bouton « e-mail ») ; absent d'une API d'avant le 2026-11-17. */
  emails?: string[];
}
/**
 * Le plus vieux job en attente d'UN GROUPE de file.
 *
 * ⚠️ Ce que `groupe` designe DEPEND de la file : l'ESPACE client pour `campaign-run` (c'est la que se lit
 * l'equite entre clients), le CONTACT pour `webhook` (« quel contact attend le plus »). Les autres files
 * n'ont pas de groupe et n'apparaissent pas.
 */
export interface QueueGroupLoadRow {
  queue: string;
  groupe: string;
  backlog: number;
  ageMaxSecondes: number;
}

export interface QueueLoadRow {
  queue: string;
  backlog: number;
  /**
   * Age, en secondes, du plus vieux job PRET a partir et pas encore pris. `0` = aucun en attente.
   *
   * 🔴 C'est la mesure qui dit si on tient la cadence : la profondeur, seule, ne le dit pas. Mille jobs
   * avales en trois secondes vont bien, dix jobs qui attendent depuis un quart d'heure vont mal.
   * Optionnel a la lecture : une API plus ancienne ne l'envoie pas, et l'ecran doit alors se taire plutot
   * que d'afficher un zero qui passerait pour « tout va bien ».
   */
  ageMaxSecondes?: number;
  active: number;
  failed: number;
}
/** Signal de vie du worker (item 4.9). null = aucun battement (worker jamais démarré, ou table absente avant
 *  migration 0044). `ageSeconds` élevé = worker probablement mort (crash-loop invisible côté mba-api). */
export interface WorkerHeartbeat {
  /** Le rôle du worker (`principal`, `analyse`, `all`). Absent d’une API d’avant le 2026-10-03. */
  role?: string;
  beatAt: string;
  bootedAt: string | null;
  instance: string | null;
  ageSeconds: number;
}
export interface OpsOverview {
  tenants: TenantOverviewRow[];
  /** La révision de l'API qui a répondu (« inconnue » si l'image a été construite sans elle) ; absente d'une API d'avant. */
  revision?: string;
  daily: DailyPoint[];
  queues: QueueLoadRow[];
  /**
   * Les GROUPES qui attendent le plus (equite). Vide quand rien n'attend, ce qui est l'etat normal : cette
   * liste n'existe que pour rendre visible ce qu'une moyenne cache, un espace affame derriere un espace
   * bavard. Optionnelle a la lecture : une API d'avant ne l'envoie pas.
   */
  queuesParGroupe?: QueueGroupLoadRow[];
  /** UN battement PAR RÔLE (2026-10-03). Absent d’une API d’avant : la page retombe alors sur `worker`. */
  workers?: WorkerHeartbeat[];
  /** L’ancienne forme, une ligne unique. Gardée en lecture le temps que Vercel publie la console AVANT l’API. */
  worker?: WorkerHeartbeat | null;
  /**
   * L'état du pool de connexions DE L'API, lu en mémoire. Le worker a le SIEN, invisible d'ici : il ne se lit
   * que dans la courbe agrégée ci-dessous. Optionnel : une API d'avant le lot 7 ne l'envoie pas.
   */
  poolInstantane?: PoolInstantane | null;
  /** La courbe par minute, tous process confondus. Vide tant que la migration 0109 n'est pas passée. */
  attentesPool?: PoolAttentePoint[];
  /**
   * La latence REELLE par file sur 24 h. Optionnelle : une API d'avant ne l'envoie pas.
   *
   * 🔴 A ne pas confondre avec `ageMaxSecondes`, qui est une PHOTO de ce qui attend maintenant. Le document
   * de SLO prenait la photo pour un p95 (« plus severe : s'il tient, le p95 tient ») : c'est faux dans les
   * deux sens, elle ne voit rien d'une lenteur passee et resorbee, et elle ne voyait pas un job coince en
   * traitement. Un objectif de service se verifie sur une DUREE.
   */
  latences?: QueueLatenceRow[];
  /** La latence HTTP par route normalisée et code de retour, sur 24 h, toutes copies. Absente d'une API d'avant. */
  latencesHttp?: LatenceHttpRow[];
  /** La durée et les lignes des tâches de fond des workers, sur 24 h (migration 0207). Absente d'une API d'avant. */
  tachesFond?: TacheFondRow[];
}

/**
 * Une tâche de fond d'un worker sur la fenêtre. `lignes` et `maxLignes` valent `null` pour une tâche qui ne compte
 * rien : null n'est pas zéro. `derniere` est le début de la dernière heure où elle a tourné.
 */
export interface TacheFondRow {
  process: string;
  tache: string;
  passes: number;
  echecs: number;
  /** Tours sautés parce que la passe précédente tournait encore : la trace d'une passe bloquée. */
  sautees: number;
  sommeMs: number;
  maxMs: number;
  lignes: number | null;
  maxLignes: number | null;
  derniere: string;
}

/** Les octets en base, fichiers compris (`GET /ops/stockage`). */
export interface MesureStockage {
  baseOctets: number;
  familles: Array<{ famille: 'rcs' | 'pubs' | 'flows'; elements: number; octets: number; disqueOctets: number }>;
  tables: Array<{ table: string; octets: number }>;
  mesureLe: string;
}

/**
 * Une route sur la fenêtre. `p50Ms` et `p95Ms` sont des MAJORANTS (la borne haute de la tranche où tombe le
 * centile, plafonnée par le maximum) : « p95 ≤ 500 ms », jamais une précision inventée. `null` sans requête.
 */
export interface LatenceHttpRow {
  methode: string;
  route: string;
  code: number;
  groupe: 'webhooks' | 'inbox' | 'v1' | 'autres';
  requetes: number;
  p50Ms: number | null;
  p95Ms: number | null;
  maxMs: number;
  moyenneMs: number;
}

/**
 * La latence d'une file sur une fenetre, calculee sur les jobs terminés.
 *
 * `echantillons` se lit EN PREMIER : un p95 sur trois jobs ne veut rien dire, et la retention de pg-boss
 * decide de ce qui reste lisible. Un p95 sans son effectif est un chiffre qui trompe.
 */
export interface QueueLatenceRow {
  queue: string;
  echantillons: number;
  /** Temps ou PERSONNE ne s'occupait du job : cadence de sondage, ou concurrence saturee. */
  attenteP50Secondes: number;
  attenteP95Secondes: number;
  /** Attente PLUS traitement : ce que l'utilisateur ressent. */
  boutEnBoutP95Secondes: number;
  boutEnBoutMaxSecondes: number;
  /** Le seuil d'alerte de CETTE file, dérivé de sa cadence côté serveur ; absent d'une API plus ancienne. */
  seuilSecondes?: number;
}

export interface PoolInstantane {
  process: string;
  total: number;
  libres: number;
  /** 🔴 Le seul chiffre qui alarme : non nul, le pool est saturé À CET INSTANT et quelqu'un attend. */
  enAttente: number;
  max: number;
  maxMsDepuisDemarrage: number;
}

/** Une minute d'attente du pool, pour UN process. `attentes` ne compte que les acquisitions faites sur un pool
 *  SATURÉ : ouvrir une connexion neuve coûte quelques millisecondes et n'a rien d'anormal. */
export interface PoolAttentePoint {
  process: string;
  minute: string;
  echantillons: number;
  attentes: number;
  /** Maximum de TOUTES les acquisitions, y compris l'ouverture normale d'une connexion neuve. N'alarme PAS. */
  maxMs: number;
  /** 🔴 Maximum des seules acquisitions faites sur un pool SATURÉ. C'est LUI le signal, et lui seul colore. */
  maxAttenteMs: number;
  moyenneMs: number;
}

/**
 * Appel dédié à /ops, avec la session d'EXPLOITATION (`lib/session.ts`, `getSessionOps`).
 *
 * `fetch` direct et non `request` : `request` y attacherait la session d'ESPACE, que le serveur refuse sur
 * `/ops`, et un 401 y viderait la session de la console. Un 401 ici ne concerne que l'exploitation : l'écran
 * efface sa propre session et propose de se reconnecter.
 */
export async function appelOps<T>(sessionOps: string, chemin: string, init: { method?: string; corps?: unknown } = {}): Promise<T> {
  return (await reponseOps(sessionOps, chemin, init)).json() as Promise<T>;
}

/** Un fichier de `/ops` à télécharger, lu avec la session, qu'un lien n'enverrait pas. Retypé comme `requestBlob` (`typeDeBlobSur`). */
export async function fichierOps(sessionOps: string, chemin: string): Promise<Blob> {
  const brut = await (await reponseOps(sessionOps, chemin)).blob();
  return new Blob([brut], { type: typeDeBlobSur(brut.type) });
}

/**
 * Une image de `/ops` à montrer, SVG compris. 🔴 En `data:`, jamais en `blob:` : une adresse `blob:` vit dans l'origine de la
 * console, et le SVG d'un autre site, ouvert dans un onglet, y exécuterait son script et lirait la session (mesuré le 2026-12-22).
 */
export async function imageOps(sessionOps: string, chemin: string): Promise<string> {
  return fileToDataUrl(await (await reponseOps(sessionOps, chemin)).blob());
}

async function reponseOps(sessionOps: string, chemin: string, init: { method?: string; corps?: unknown } = {}): Promise<Response> {
  const res = await fetch(`${BASE}${chemin}`, {
    method: init.method ?? 'GET',
    headers: {
      authorization: `Bearer ${sessionOps}`,
      ...(init.corps === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(init.corps === undefined ? {} : { body: JSON.stringify(init.corps) }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    // Le corps suit l'erreur : un arrêt de la duplication chez Meta y nomme ce qui a déjà été créé (lot 3).
    throw new ApiError(res.status, body?.error ?? `Erreur ${res.status}`, body ?? undefined);
  }
  return res;
}

/**
 * Ouvre une session d'OBSERVATION dans l'espace d'un client (surface d'exploitation).
 *
 * Rend un jeton de session en LECTURE SEULE, valable une heure, qui porte l'adresse de l'exploitant. Il ne peut
 * rien écrire et ne marque rien comme lu : c'est le SERVEUR qui l'impose, pas l'écran.
 */
export function observerTenant(sessionOps: string, tenantId: string): Promise<{ token: string; tenantId: string; tenantName: string }> {
  return appelOps(sessionOps, '/ops/observe', { method: 'POST', corps: { tenantId } });
}

/**
 * LA GRILLE DE PRIX, UNE POUR TOUS LES ESPACES (lot 8, migration 0168).
 *
 * ⚠️ LES BORNES VIENNENT DU SERVEUR, l'écran ne les redéclare pas : deux jeux de bornes pour une même
 * valeur, c'est un 500 au lieu d'un message.
 */
export function lireGrillePrixOps(sessionOps: string): Promise<{ prix: GrillePrix; bornes: Record<string, { min: number; max: number }> }> {
  return appelOps(sessionOps, '/ops/prix');
}

/**
 * CHANGER LA GRILLE. `note` est OBLIGATOIRE côté serveur : elle dit pourquoi. Qui, le serveur le lit dans la
 * session et le garde avec la grille.
 */
export function ecrireGrillePrixOps(sessionOps: string, prix: GrillePrix, note: string): Promise<{ prix: GrillePrix }> {
  return appelOps(sessionOps, '/ops/prix', { method: 'PATCH', corps: { ...prix, note } });
}

/** La grille de Meta en vigueur pour le Crédit WhatsApp (`ResumeGrille`, `src/credit-whatsapp/reglages.pg.ts`). */
export interface ResumeGrilleMeta {
  id: string;
  enVigueurLe: string;
  chargeeLe: string;
  chargeePar: string;
  note: string | null;
  tarifs: number;
  perimee: boolean;
  prochaine: { enVigueurLe: string } | null;
}

/** Les réglages du Crédit WhatsApp : la grille de Meta en vigueur (ou aucune) et la commission des messages. */
export function lireReglagesCreditWhatsappOps(sessionOps: string): Promise<{ grille: ResumeGrilleMeta | null; commissionPct: number }> {
  return appelOps(sessionOps, '/ops/credit-whatsapp/reglages');
}

/** Un numéro arrivé par la fenêtre du partenaire qui attend sa ligne (`NumeroEnAttente`, `src/credit-whatsapp/lignes.pg.ts`). */
export interface NumeroEnAttenteOps {
  tenantId: string;
  /** Le nom de l'espace. */
  espace: string;
  phoneNumberId: string;
  /** Le numéro tel que Meta l'affiche ; `null` s'il ne l'a pas rendu. */
  numero: string | null;
  /** Le moment de la connexion par la fenêtre. */
  depuis: string;
}

/**
 * Les numéros arrivés par la fenêtre du partenaire qui attendent leur ligne, tous espaces (relecture du lot E5, jaune 3) :
 * le geste à faire ne dépend plus d'une alerte Telegram. Une API d'avant la route rend 404.
 */
export function lireNumerosEnAttenteOps(sessionOps: string): Promise<{ numeros: NumeroEnAttenteOps[] }> {
  return appelOps(sessionOps, '/ops/credit-whatsapp/en-attente');
}

/**
 * « Ne pas poser » (relecture du lot E6, jaune 5) : la ligne attendue ne viendra pas (le partenaire n'attache pas, le
 * client renonce), ou l'attache est vérifiée sur un compte déjà couvert. Sur un compte déjà couvert SANS attache, ce
 * n'est pas le geste : notre ligne resterait, et le client paierait deux fois ou Meta refuserait ses envois ; la retirer
 * plutôt (relecture du lot V9, jaune 1). Le serveur efface l'attente et rend la liste relue ; `note` dit pourquoi. 409
 * tant qu'une ligne d'un autre espace, ou une ligne arrêtée de l'espace, couvre le compte : son message nomme la ligne
 * qui bloque. Le serveur rend aussi `code` et `ligne`, que ce client ne remonte pas : `appelOps` ne garde que le statut
 * et le message (relecture du lot V10, jaune 2). 404 si le numéro n'attend plus, ou sur une API d'avant la route.
 */
export function abandonnerAttenteOps(
  sessionOps: string, tenantId: string, phoneNumberId: string, note: string,
): Promise<{ numeros: NumeroEnAttenteOps[] }> {
  return appelOps(sessionOps, `/ops/credit-whatsapp/en-attente/${encodeURIComponent(tenantId)}`, {
    method: 'POST', corps: { phoneNumberId, note },
  });
}

/**
 * CHARGER LA GRILLE DE META : le fichier en euros que Meta publie, tel quel. Le serveur le lit, refuse un fichier faux
 * et nomme la ligne fautive ; `note` dit d'où vient le fichier.
 */
export function chargerGrilleMetaOps(sessionOps: string, csv: string, enVigueurLe: string, note: string): Promise<{ grille: ResumeGrilleMeta | null }> {
  return appelOps(sessionOps, '/ops/credit-whatsapp/grille', { method: 'PUT', corps: { csv, enVigueurLe, note } });
}

/** La commission des messages du Crédit WhatsApp, un entier de 0 à 100 ; `note` dit pourquoi. */
export function reglerCommissionMessagesOps(sessionOps: string, commissionPct: number, note: string): Promise<{ commissionPct: number }> {
  return appelOps(sessionOps, '/ops/credit-whatsapp/commission', { method: 'PUT', corps: { commissionPct, note } });
}

/** Un numéro sur la ligne du Crédit WhatsApp (`LigneCredit`, `src/credit-whatsapp/lignes.pg.ts`). */
export interface LigneCreditOps {
  id: string;
  phoneNumberId: string;
  origine: 'ops' | 'option';
  depuis: string;
  /** L'option a pris fin : les envois du numéro sont arrêtés, la ligne reste en cours. */
  arreteeLe: string | null;
}

/** Un envoi du Crédit WhatsApp tel que `/ops` l'exporte (`ProvisionVue`, `src/credit-whatsapp/credit.ts`), au prix de la grille. */
export interface ProvisionCreditOps {
  id: string;
  creeLe: string;
  phoneNumberId: string;
  wamid: string | null;
  pays: string | null;
  categorie: string;
  montantMicroEur: number;
  /** `rendu` : échec ou message que Meta ne facture pas ; `ajuste` : catégorie corrigée à l'accusé. */
  etat: 'provisionne' | 'rendu' | 'ajuste';
  livreLe: string | null;
  /** Illimitée (Entreprise) : le solde ne l'a pas payée, elle va au montant à facturer. Absent d'une API plus ancienne. */
  illimite?: boolean;
}

/** Les envois facturables d'un jour de Paris (`EnvoisDuJour`, `src/credit-whatsapp/credit.ts`). */
export interface EnvoisDuJourOps {
  jour: string;
  messages: number;
  montantMicroEur: number;
  parCategorie: Partial<Record<TarifGrilleOps['categorie'], number>>;
}

/** Une page de l'export d'un mois ; `suivant` est `null` sur la dernière. */
export interface PageEnvoisOps {
  envois: ProvisionCreditOps[];
  suivant: { cle: string; id: string } | null;
}

/**
 * Un numéro de l'espace dans la fenêtre de l'offre : couvert par sa propre ligne, par celle de son compte WhatsApp (Meta
 * attache la ligne au compte), ou pas ; et pourquoi il ne peut pas être posé, le cas échéant.
 */
export interface NumeroCreditOps {
  phoneNumberId: string;
  /** Le numéro tel que Meta l'affiche ; `null` s'il ne l'a pas rendu. */
  numero: string | null;
  nom: string | null;
  /** `autre_espace` : son compte WhatsApp est sur la ligne d'un autre espace, la garde refuse ses envois. */
  couverture: 'ligne' | 'compte' | 'autre_espace' | null;
  /** La ligne qui le couvre a ses envois arrêtés (absent sur une API plus ancienne). */
  arretee?: boolean;
  refus: 'coexistence' | 'delie' | null;
}

/**
 * Ce que `/ops` montre du Crédit WhatsApp d'un espace. Le solde, les envois par jour, les numéros et la consommation du
 * mois sont absents sur une API plus ancienne.
 */
export interface VueCreditOps {
  lignes: LigneCreditOps[];
  numeros?: NumeroCreditOps[];
  soldeMicroEur?: number;
  /** Ce qu'une Entreprise a envoyé ce mois, au prix client : son solde ne bouge pas, ce montant est à facturer. */
  consommationDuMoisMicroEur?: number;
  /** Les envois par jour de Paris depuis le 1er du mois précédent, les plus récents d'abord. */
  envoisParJour?: EnvoisDuJourOps[];
  /** Les places de l'option (lot 4a) : payées chez Stripe, et les numéros que ses lignes couvrent. Absent avant lui. */
  places?: { payees: number; couverts: number };
}

/** Un tarif de la grille de Meta en vigueur, et le prix client à la commission globale (`prixClient` côté serveur). */
export interface TarifGrilleOps {
  marche: string;
  categorie: 'marketing' | 'utility' | 'authentication' | 'authentication_international' | 'service';
  /** 0 = le tarif de base ; sinon le seuil bas d'un palier de volume. */
  palier: number;
  metaMicroEur: number;
  clientMicroEur: number;
}

/** La grille de Meta en vigueur, prix par prix, et ses marchés avec leurs pays (`GET /ops/credit-whatsapp/grille`). */
export interface GrilleMetaOps {
  grille: { id: string; enVigueurLe: string } | null;
  commissionPct: number;
  marches: Array<{ cle: string; nom: string; pays: string[] }>;
  tarifs: TarifGrilleOps[];
}

export function lireGrilleMetaOps(sessionOps: string): Promise<GrilleMetaOps> {
  return appelOps(sessionOps, '/ops/credit-whatsapp/grille');
}

/** Les numéros d'un espace sur la ligne du Crédit WhatsApp, son solde et ses envois par jour. */
export function lireLignesCreditOps(sessionOps: string, tenantId: string): Promise<VueCreditOps> {
  return appelOps(sessionOps, `/ops/credit-whatsapp/ligne/${encodeURIComponent(tenantId)}`);
}

/** Une page des envois d'un mois de Paris ('AAAA-MM'), à enchaîner par `suivant` jusqu'à `null`. */
export function lireEnvoisDuMoisOps(sessionOps: string, tenantId: string, mois: string, apres: PageEnvoisOps['suivant']): Promise<PageEnvoisOps> {
  const q = new URLSearchParams({ mois, ...(apres === null ? {} : { apres: apres.cle, id: apres.id }) });
  return appelOps(sessionOps, `/ops/credit-whatsapp/envois/${encodeURIComponent(tenantId)}?${q.toString()}`);
}

/**
 * Pose un numéro de l'espace sur la ligne, ou l'en retire. Le serveur refuse un numéro d'un autre espace (404), un numéro
 * en coexistence ou délié (409) ; `note` dit pourquoi. Hors Entreprise, une pose consomme les places payées de
 * l'option (409 `places_manquantes` sinon), sauf `forcer` : un essai, signé, hors des places. `forcer` ne part que coché,
 * le corps d'une pose ordinaire restant celui d'avant l'option.
 */
export function poserLigneCreditOps(
  sessionOps: string, tenantId: string, phoneNumberId: string, poser: boolean, note: string, forcer = false,
): Promise<VueCreditOps> {
  return appelOps(sessionOps, `/ops/credit-whatsapp/ligne/${encodeURIComponent(tenantId)}`, {
    method: 'POST', corps: { phoneNumberId, poser, note, ...(poser && forcer ? { forcer: true } : {}) },
  });
}

export function getOpsOverview(sessionOps: string): Promise<OpsOverview> {
  return appelOps(sessionOps, '/ops/overview');
}

/** Un seuil de la refonte de `/ops` (lot 1) : orange, puis rouge, dans l'unité de son signal. */
export interface SeuilOps { orange: number; rouge: number }
/** Les trois derniers seuils viennent avec Cockpit (lot 2) : absents d'une API d'avant lui. */
export interface SeuilsSanteOps {
  accuses: SeuilOps; entrants: SeuilOps; connexions: SeuilOps; erreurs: SeuilOps; battement: SeuilOps;
  processeurBase?: SeuilOps; processeurMachine?: SeuilOps; memoireWorker?: SeuilOps;
  /** Lot 4 : la 2e copie d'API sur 7 jours, orange en montées, rouge en minutes cumulées. */
  secondeCopie?: SeuilOps;
}
/** Une alerte de Santé envoyée sur Telegram (lot 4). */
export interface AlerteSanteOps { signal: string; etat: 'vert' | 'orange' | 'rouge'; mesure: number | null; envoyeLe: string }
export type CleBriqueOps = 'api' | 'workers' | 'memoire-workers' | 'machine' | 'base' | 'processeur-base' | 'entrants' | 'accuses' | 'hubspot';
export type SignalJaugeOps = 'base' | 'entrants' | 'accuses' | 'processeur-base' | 'machine' | 'memoire-workers';
/** Une pastille de l'onglet Santé, jugée par le serveur (`src/ops/sante.ts`) ; l'écran ne fait que la mettre en mots. */
export interface BriqueSanteOps {
  cle: CleBriqueOps;
  etat: 'vert' | 'orange' | 'rouge';
  /** Dans l'unité du seuil de la brique ; `null` = rien à mesurer (aucun trafic, ou trop peu pour l'API). */
  mesure: number | null;
  detail?: string;
  /** La lecture a échoué : la brique est orange, jamais verte. Absent d'une API d'avant ce champ. */
  indisponible?: true;
}
export interface SanteOps {
  briques: BriqueSanteOps[];
  /** `partielle` : une lecture de capacité a échoué (absent d'une API d'avant ce champ). */
  jauge: { margePourcent: number; signal: SignalJaugeOps; partielle?: boolean };
  /** Absente d'une API d'avant ce champ. */
  revision?: string;
  connexions: { utilisees: number; max: number } | null;
  meta: { dernierMessage: string | null; dernierAccuse: string | null };
  /** `alertes` : absente d'une API d'avant le lot 4 ; `null` quand leur lecture a échoué (pas « aucune »). */
  incidents: { erreurs5xx: number; tachesEnEchec: number; fileEchec: number; demarrages: Array<{ role: string; demarreLe: string }>; alertes?: AlerteSanteOps[] | null };
  seuils: SeuilsSanteOps;
}

export function getOpsSante(sessionOps: string): Promise<SanteOps> {
  return appelOps(sessionOps, '/ops/sante');
}

export interface PointCapaciteHeureOps {
  heure: string;
  copiesMax: number;
  minutesDeuxCopiesOuPlus: number;
  attentesApi: number;
  attentesWorkers: number;
  maxAttenteMs: number;
}
export interface PointFileHeureOps {
  file: string;
  heure: string;
  echantillons: number;
  attenteP95Secondes: number;
  boutEnBoutP95Secondes: number;
  boutEnBoutMaxSecondes: number;
}
/** La mémoire d'un worker, le pire de l'heure (lot 2). */
export interface PointMemoireHeureOps { role: string; heure: string; maxOctets: number; limiteOctets: number | null }
export interface PointCockpitOps { heure: string; valeur: number }
export type SignalHistoriqueOps = 'baseProcesseur' | 'baseMemoire' | 'baseDisque' | 'baseConnexions' | 'machineProcesseur' | 'machineMemoire' | 'apiMemoire';
/** `series: null` : Cockpit n'a rien rendu ; une série `null` : elle seule est illisible. */
export type CockpitCapaciteOps = { configure: false } | { configure: true; series: Partial<Record<SignalHistoriqueOps, PointCockpitOps[] | null>> | null };
export interface CapaciteOps {
  jours: number;
  heures: PointCapaciteHeureOps[];
  files: PointFileHeureOps[];
  seuils: SeuilsSanteOps;
  /** Absents d'une API d'avant le lot 2 : leurs courbes ne s'affichent pas. */
  memoires?: PointMemoireHeureOps[];
  cockpit?: CockpitCapaciteOps;
}

export function getOpsCapacite(sessionOps: string, jours = 30): Promise<CapaciteOps> {
  return appelOps(sessionOps, `/ops/capacite?jours=${jours}`);
}

/** Le coût Scaleway du mois (lot 3), hors taxes et avant remise ; `cout: null` = lecture en échec. */
export interface CoutScalewayOps {
  periode: string;
  totalHt: number;
  remiseHt: number;
  projectionHt: number | null;
  joursEcoules: number;
  joursDuMois: number;
  postes: Array<{ categorie: string; montantHt: number }>;
  lignes: Array<{ produit: string; categorie: string; montantHt: number }>;
  majLe: string | null;
}
export type CoutOps = { configure: false } | { configure: true; cout: CoutScalewayOps | null };

export function getOpsCout(sessionOps: string): Promise<CoutOps> {
  return appelOps(sessionOps, '/ops/cout');
}

/** Les seuils de capacité réglables (lot 4) : tous les signaux, chacun avec son orange et son rouge. */
export type SeuilsCapaciteOps = Record<string, SeuilOps>;
export interface SeuilsLusOps {
  seuils: SeuilsCapaciteOps;
  defauts: SeuilsCapaciteOps;
  bornes: Record<string, { min: number; max: number }>;
  modifieLe: string | null;
  modifiePar: string | null;
}

export function lireSeuilsOps(sessionOps: string): Promise<SeuilsLusOps> {
  return appelOps(sessionOps, '/ops/seuils');
}

/** Changer les seuils : `note` OBLIGATOIRE (elle dit pourquoi), signée de son auteur par le serveur. */
export function ecrireSeuilsOps(
  sessionOps: string, seuils: SeuilsCapaciteOps, note: string,
): Promise<{ seuils: SeuilsCapaciteOps; modifieLe?: string; modifiePar?: string }> {
  return appelOps(sessionOps, '/ops/seuils', { method: 'PATCH', corps: { seuils, note } });
}

/**
 * La jauge du budget d'équipe Vercel (lot 14), en dollars. `configure: false` = jeton de compte non configuré ;
 * `limiteDollars: null` = aucun budget d'équipe chez Vercel. Les autres champs suivent `configure: true`.
 */
export interface JaugeVercel {
  configure: boolean;
  limiteDollars?: number | null;
  depenseEquipeDollars?: number;
  depenseClesMensuellesDollars?: number;
  depenseRetenueDollars?: number;
  part?: number | null;
}

/** Lue chez Vercel à chaque appel : une fois, à l'ouverture de l'écran. */
export function getOpsVercel(sessionOps: string): Promise<JaugeVercel> {
  return appelOps(sessionOps, '/ops/vercel');
}

/** Un mois de Paris et le précédent, en micro-euros (la vue « Crédits » de `/ops`, lot C). */
export interface DeuxMoisOps {
  moisMicroEur: number;
  moisPrecedentMicroEur: number;
}

/** Un espace de la vue « Crédits » (`PgCreditsOpsStore`, `src/ops/credits.pg.ts`). */
export interface LigneCreditsOps {
  tenantId: string;
  nom: string;
  /** `base` (la Free), `pro`, `business` ou `entreprise`. */
  offre: string;
  ia: {
    illimite: boolean;
    soldeMicroEur: number;
    consommation: DeuxMoisOps;
    /** Le plafond de sécurité du mois d'une Entreprise ; `null` hors Entreprise. */
    plafondMicroEur: number | null;
    plafondAtteint: boolean;
    cle: boolean;
  };
  whatsapp: { surLaLigne: boolean; soldeMicroEur: number; consommation: DeuxMoisOps };
  /** Ce qui se facture au contrat (IA et WhatsApp illimités) ; `null` pour un prépayé qui n'en a pas. */
  aFacturer: DeuxMoisOps | null;
}

export interface VueCreditsOps {
  espaces: LigneCreditsOps[];
  plafondIaParDefautMicroEur: number;
  plafondsEntreprisesAvecCleMicroEur: number;
  /** La même somme en dollars, à comparer au budget d'équipe de Vercel. */
  plafondsEntreprisesAvecCleDollars: number;
}

/** Lue à l'ouverture de l'onglet « Crédits » ; 404 sur une API plus ancienne (la console part avant l'API). */
export function getOpsCredits(sessionOps: string): Promise<VueCreditsOps> {
  return appelOps(sessionOps, '/ops/credits');
}

/** Lue à l'ouverture de l'onglet « Activation » (lot 0 du CSM virtuel) ; 404 sur une API plus ancienne. */
export function getOpsActivation(sessionOps: string, jours: CohorteJours): Promise<VueActivation> {
  return appelOps(sessionOps, `/ops/activation?jours=${jours}`);
}

/** Lue à l'ouverture de l'onglet « Appels » (2026-12-27) ; 404 sur une API plus ancienne (la console part avant l'API). */
export function getOpsAppels(sessionOps: string): Promise<VueAppels> {
  return appelOps(sessionOps, '/ops/appels');
}

/** Les espaces où l'exploitant connecté a un compte ; 404 sur une API plus ancienne : les onglets cachent alors le choix. */
export function getMesEspacesOps(sessionOps: string): Promise<{ adresse: string; espaces: string[] }> {
  return appelOps(sessionOps, '/ops/mes-espaces');
}

/** Les adresses laissées à l'inscription sans suite (onglet « Activation ») ; 404 sur une API plus ancienne. */
export function getOpsInscriptionsSansSuite(sessionOps: string): Promise<VueAdressesSansSuite> {
  return appelOps(sessionOps, '/ops/inscriptions-sans-suite');
}

/** Le fil d'un espace (onglet « Activation ») : ses actions et ses e-mails du produit, dans l'ordre. */
export function getOpsFil(sessionOps: string, code: string): Promise<VueFil> {
  return appelOps(sessionOps, `/ops/activation/${encodeURIComponent(code)}/fil`);
}

/** Lue à l'ouverture de l'onglet « Connexions » (le parcours disséqué) ; 404 sur une API plus ancienne. */
export function getOpsParcours(sessionOps: string, jours: JoursParcours): Promise<{ espaces: EspaceParcours[]; tronquee: boolean }> {
  return appelOps(sessionOps, `/ops/parcours-connexion?jours=${jours}`);
}

/** La frise d'un espace dans l'onglet « Connexions ». */
export function getOpsFrise(sessionOps: string, tenantId: string): Promise<{ etapes: EtapeParcours[]; tronquee: boolean }> {
  return appelOps(sessionOps, `/ops/parcours-connexion/${encodeURIComponent(tenantId)}`);
}

/** Un espace de l'onglet « Dupliquer » : sans WABA, il ne peut pas recevoir de copie. */
export interface EspaceDuplicationOps { id: string; nom: string; waba: boolean }

/** Les trois choix de l'onglet « Dupliquer ». */
export interface ChoixDuplicationOps { source: string; scenarioId: string; destination: string }

export type RaisonDebrancheOps = 'aller_a' | 'assignation' | 'agent' | 'appel_api' | 'email' | 'flow' | 'template' | 'google_sheets';
export type RaisonRetraitOps = 'mot_cle_pris' | 'nouveau_contact_existe' | 'lie_a_la_source';

/** Le récapitulatif d'une duplication (`POST /ops/duplication/apercu`), calculé sans rien écrire. */
export interface ApercuDuplicationOps {
  nomCopie: string;
  debranches: Array<{ nodeId: string; nom: string; type: string; raison: RaisonDebrancheOps }>;
  templates: Array<{ nom: string; langue: string }>;
  champsACreer: Array<{ key: string; label: string; type: string }>;
  champsEnConflit: Array<{ cle: string; typeSource: string; typeDestination: string }>;
  champsInconnus: string[];
  templatesAbsents: Array<{ nom: string; langue: string }>;
  templatesNonApprouves: Array<{ nom: string; langue: string; statut: string }>;
  declencheursCopies: Array<{ nom: string; type: string }>;
  declencheursRetires: Array<{ nom: string; raison: RaisonRetraitOps }>;
  motsRetires: Array<{ nom: string; mots: string[] }>;
  /** Ce que le scénario désigne et qui peut partir avec lui, case à cocher (lot 2). */
  dependances: DependancesApercuOps;
  /** Les dépendances bloc par bloc : l'écran en tire les blocs qu'une case rebranche (lot 3). Absent d'une API d'avant. */
  references?: Array<{ nodeId: string; sorte: 'agent' | 'requete' | 'modele_email' | 'flow'; id: string }>;
  /** Chaque template et chaque Flow du scénario, son sort et sa case (lot 3). Absent d'une API d'avant. */
  meta?: ApercuMetaOps;
  signaux: string[];
  blocages: string[];
  /** Renvoyée telle quelle à la duplication : l'API refuse (409) si l'état a changé depuis. */
  empreinte: string;
}

export type RaisonNonRecreableOps = 'lecture' | 'introuvable' | 'categorie' | 'boutons' | 'entete' | 'media' | 'liens' | 'flow';
export interface ApercuMetaOps {
  templates: Array<{
    nom: string; langue: string; etat: 'reutilise' | 'a_recreer' | 'non_recreable'; statut: string | null;
    raison: RaisonNonRecreableOps | null; flows: string[]; champs: string[]; blocs: Array<{ nodeId: string; nom: string }>;
  }>;
  flows: Array<{ id: string; nom: string; nomCopie: string; publie: boolean; recreable: boolean; champs: string[]; blocs: Array<{ nodeId: string; nom: string }> }>;
}

/** Ce qu'une duplication a créé chez Meta (lot 3) : rendu par le succès, et par un arrêt (où cela reste chez Meta). */
export type CreationMetaOps =
  | { sorte: 'flow'; nom: string; id: string; publie: boolean }
  | { sorte: 'template'; nom: string; langue: string; statut: string; categorie: string };

export type RaisonOutilNonCopieOps = 'mcp' | 'autre_scenario' | 'cible_illisible';
export interface DependancesApercuOps {
  agents: Array<{
    id: string; nom: string; nomCopie: string; fiches: number;
    outilsCopies: Array<{ nom: string; nomCopie: string }>;
    outilsNonCopies: Array<{ nom: string; raison: RaisonOutilNonCopieOps }>;
    /** Les requêtes qu'appellent ses outils copiés : elles partent avec lui. Absent d'une API d'avant le lot 3. */
    requetes?: string[];
    /** Les champs que sa copie créerait dans la destination. Absent d'une API d'avant le lot 3. */
    champs?: string[];
  }>;
  requetes: Array<{
    id: string; nom: string; nomCopie: string; source: { nom: string; nomCopie: string; secret: boolean };
    /** Un bloc la désigne : elle a sa case. Sinon elle ne part qu'avec l'agent qui l'appelle. Absent avant le lot 3. */
    parUnBloc?: boolean;
    champs?: string[];
  }>;
  modelesEmail: Array<{ id: string; nom: string; nomCopie: string; champs?: string[] }>;
}

/** Les cases cochées : ce qui part avec le scénario ; les templates et les Flows se recréent chez Meta (lot 3). */
export interface CasesDuplicationOps {
  agents: string[]; requetes: string[]; modelesEmail: string[];
  templates: Array<{ nom: string; langue: string }>; flows: string[];
}

export interface ResultatDuplicationOps {
  scenarioId: string;
  nom: string;
  champsCrees: string[];
  declencheursCopies: number;
  debranches: ApercuDuplicationOps['debranches'];
  declencheursRetires: ApercuDuplicationOps['declencheursRetires'];
  motsRetires: ApercuDuplicationOps['motsRetires'];
  /** Absent d'une API du lot 1. */
  dependancesCopiees?: { agents: string[]; requetes: string[]; modelesEmail: string[]; sourcesAvecSecret: string[] };
  /** Ce qui a été recréé chez Meta (lot 3) ; absent d'une API d'avant. */
  crees?: CreationMetaOps[];
}

export function lireEspacesDuplicationOps(sessionOps: string): Promise<{ espaces: EspaceDuplicationOps[] }> {
  return appelOps(sessionOps, '/ops/duplication/espaces');
}

export function lireScenariosOps(sessionOps: string, tenantId: string): Promise<{ scenarios: Array<{ id: string; nom: string }> }> {
  return appelOps(sessionOps, `/ops/duplication/espaces/${encodeURIComponent(tenantId)}/scenarios`);
}

export function apercuDuplicationOps(sessionOps: string, choix: ChoixDuplicationOps): Promise<{ apercu: ApercuDuplicationOps }> {
  return appelOps(sessionOps, '/ops/duplication/apercu', { method: 'POST', corps: choix });
}

export function dupliquerScenarioOps(
  sessionOps: string, choix: ChoixDuplicationOps & { empreinte: string; dupliquer: CasesDuplicationOps },
): Promise<ResultatDuplicationOps> {
  return appelOps(sessionOps, '/ops/duplication', { method: 'POST', corps: choix });
}

/** Coûteux côté base : lu une fois à l'ouverture de l'écran, jamais avec la vue d'ensemble. */
export function getOpsStockage(sessionOps: string): Promise<MesureStockage> {
  return appelOps(sessionOps, '/ops/stockage');
}

/** Un numéro de la réserve des numéros fournis (lot 3a), avec le dernier appel que le pont du code a capté dessus. */
export interface NumeroFourniOps {
  id: string;
  /** Chiffres seuls, au format `wa_id`. */
  numero: string;
  didwwDidId: string;
  statut: 'libre' | 'attribue' | 'resilie' | 'bloque';
  tenantId: string | null;
  attribueLe: string | null;
  creeLe: string;
  dernierCode: {
    appelId: string;
    recuLe: string;
    /** `null` = aucun code certain : `cause` dit pourquoi. */
    code: string | null;
    transcription: string;
    cause: 'transcription_indisponible' | 'code_introuvable' | null;
  } | null;
  /**
   * Un numéro libre dont quelqu'un se sert déjà (une application WhatsApp Business reliée chez nous, ou le numéro API
   * d'un espace) : l'attribution ne le donne jamais, et `libres` ne le compte pas. Absent d'une API d'avant (la console
   * est publiée avant l'API).
   */
  ailleurs?: 'application' | 'api' | null;
}

export interface ReserveNumerosOps {
  /** `false` = la clé DIDWW ou le trunk manquent sur le serveur : déclarer rend 503. */
  configure: boolean;
  libres: number;
  numeros: NumeroFourniOps[];
}

export function lireNumerosFournis(sessionOps: string): Promise<ReserveNumerosOps> {
  return appelOps(sessionOps, '/ops/numeros-fournis');
}

/**
 * Une fenêtre du plafond ou d'un quota d'un espace : son réglage, le défaut de l'espace (son offre, sinon la
 * configuration), et ce qui s'applique (`null` = aucun).
 */
export interface FenetrePlafondOps { reglage: number | null; defaut: number; effectif: number | null }

/**
 * Le plafond d'appels et les quotas du jour d'un espace, avec sa consommation (`GET /ops/plafond-api/:tenantId`). Les
 * modèles et les réponses ont chacun leur quota depuis la spec offres v2 ; une API d'avant rend encore `envoisJour` et
 * `envois` (la console est publiée avant l'API) : chaque ligne est donc facultative.
 */
export interface PlafondApiOps {
  tenantId: string;
  /** `null` = le compteur n'a pas répondu : consommation inconnue, surtout pas zéro. Absent d'une API d'avant. */
  aujourdhui?: { jour: string; modeles?: number; reponses?: number; envois?: number; fiches: number; remiseAZero: string } | null;
  minute: FenetrePlafondOps;
  heure: FenetrePlafondOps;
  modelesJour?: FenetrePlafondOps;
  reponsesJour?: FenetrePlafondOps;
  envoisJour?: FenetrePlafondOps;
  fichesJour: FenetrePlafondOps;
}

export function lirePlafondApiOps(sessionOps: string, tenantId: string): Promise<PlafondApiOps> {
  return appelOps(sessionOps, `/ops/plafond-api/${encodeURIComponent(tenantId)}`);
}

/**
 * L'Entreprise d'un espace telle que l'exploitation l'a posée (`GET /ops/offre/:tenantId`, lot 6). `utilisateurs` : la
 * limite, `null` = sans limite. `conservationJours` : `null` = le défaut de l'instance, 0 = jamais purgée.
 */
export interface OffreEntrepriseOps {
  tenantId: string;
  entreprise: boolean;
  utilisateurs: number | null;
  conservationJours: number | null;
  /**
   * Les contacts (ceux qui écrivent compris) et la commission réglés sur devis (spec offres v2) : `null` = le défaut (sans
   * limite, 10 %).
   * Absents sur une API plus ancienne (la console est publiée avant l'API) : lus comme `null`.
   */
  contacts?: number | null;
  commissionPct?: number | null;
  /** La limite que l'écran propose quand on pose l'Entreprise (10). */
  utilisateursProposes: number;
  /**
   * Le Business posé à la main (spec Business) et sa limite d'utilisateurs (`null` = les cinq de la grille). Absents sur une
   * API d'avant lui : lus comme faux et `null`.
   */
  business?: boolean;
  utilisateursBusiness?: number | null;
  /** La limite de contacts du Business (2026-11-25) : `null` = les 5 000 de la grille ; absente sur une API d'avant elle. */
  contactsBusiness?: number | null;
  /**
   * L'essai du Business (révision du Crédit WhatsApp, 2026-11-04) : sa fin (ISO) tant qu'il n'est pas confirmé, `null` une
   * fois confirmé. Absent sur une API d'avant lui : lu comme `null`.
   */
  businessEssaiFinLe?: string | null;
  /**
   * La commission des messages WhatsApp négociée par une Entreprise (`null` = la globale ; absente sur une API d'avant
   * elle : lue comme `null`). Son Crédit WhatsApp est illimité, sans réglage (décision du 2026-11-02).
   */
  commissionMessagesPct?: number | null;
  /**
   * Le plafond de sécurité de l'IA d'une Entreprise, en euros par mois (`null` = le défaut de l'instance ; absent sur une
   * API d'avant lui : lu comme `null`). Son Crédit IA est illimité, l'IA s'arrête à ce plafond (Entreprise illimitée, lot B).
   */
  plafondIaMoisEuros?: number | null;
  /** L'option « le plus ancien laisse sa place » (lot 2 du 2026-11-24) ; absente sur une API d'avant elle : lue décochée. */
  remplacerAnciens?: boolean;
  /** X des contacts sans message (0352, 2026-12-07), `null` = éteinte ; absent sur une API d'avant elle : lu éteint. */
  contactsInactifsJours?: number | null;
  /**
   * Ce que l'exploitant doit savoir avant de poser ou de retirer une offre à la main. Absent sur une API plus ancienne ;
   * `ligneCreditWhatsappSansCredit` aussi sur une API d'avant l'Entreprise illimitée.
   */
  alertes?: {
    proPayeVivant: boolean; numeroSeulVivant: boolean; numeroFourniSansCouverture: boolean; ligneCreditWhatsappSansCredit?: boolean;
    /** L'option du Crédit WhatsApp sans Pro : retirer l'offre posée à la main la résilie (absent sur une API d'avant le lot 4a). */
    optionCreditWhatsappSansDroit?: boolean;
    /** Une option du Crédit WhatsApp vivante : poser l'Entreprise la rend inutile sans la résilier (absent avant le lot 4a). */
    optionCreditWhatsappVivante?: boolean;
  };
  /** Ce que le PUT a fait après l'écriture : le crédit offert (micro-euros), la fin du numéro, les gestes échoués. */
  gestes?: { creditOffert: number | null; finDuNumero: string | null; echecs: string[] };
}

export function lireOffreOps(sessionOps: string, tenantId: string): Promise<OffreEntrepriseOps> {
  return appelOps(sessionOps, `/ops/offre/${encodeURIComponent(tenantId)}`);
}

/**
 * Pose ou retire l'Entreprise. 🔴 `conservationJours` ABSENT = inchangée : la route ne réécrit la conservation que si on
 * la donne, parce qu'une valeur plus basse lance la purge irréversible des conversations plus anciennes.
 */
export function ecrireOffreOps(sessionOps: string, tenantId: string, corps: {
  entreprise: boolean; utilisateurs: number | null; conservationJours?: number | null;
  contacts?: number | null; commissionPct?: number | null; note: string;
  /** Absent = inchangé (spec Business) ; vrai avec `entreprise` vrai : refusé par le serveur (400). */
  business?: boolean; utilisateursBusiness?: number | null;
  /** Absente = inchangée, `null` = les 5 000 de la grille. Une API d'avant le 2026-11-25 la refuse (400). */
  contactsBusiness?: number | null;
  /** L'essai du Business : une date ISO = en essai jusqu'à elle, `null` = confirmé, absente = inchangée (400 hors Business). */
  businessEssaiFinLe?: string | null;
  /** Absente = inchangée ; sans effet hors Entreprise. */
  commissionMessagesPct?: number | null;
  /** Absent = inchangé, `null` = le défaut de l'instance ; sans effet hors Entreprise. */
  plafondIaMoisEuros?: number | null;
  /** Le plus ancien laisse sa place (lot 2 du 2026-11-24) : absent = inchangé ; coché hors Business et Entreprise : 400. */
  remplacerAnciens?: boolean;
  /** Les contacts sans message depuis X jours : absent = inchangé, `null` = éteinte ; un X hors Business et Entreprise : 400. */
  contactsInactifsJours?: number | null;
}): Promise<OffreEntrepriseOps> {
  return appelOps(sessionOps, `/ops/offre/${encodeURIComponent(tenantId)}`, { method: 'PUT', corps });
}

/** Retrouve le numéro chez DIDWW, le branche sur le trunk de l'Asterisk, puis l'inscrit dans la réserve. */
export function declarerNumeroFourni(sessionOps: string, numero: string, note: string): Promise<{ cree: boolean }> {
  return appelOps(sessionOps, '/ops/numeros-fournis', { method: 'POST', corps: { numero, note } });
}

/** Sort un numéro libre de la réserve : il ne sera plus jamais attribué (404 sur une API d'avant). */
export function sortirNumeroDeLaReserve(sessionOps: string, id: string, note: string): Promise<{ numero: string }> {
  return appelOps(sessionOps, `/ops/numeros-fournis/${encodeURIComponent(id)}/sortir`, { method: 'POST', corps: { note } });
}

/** Les étapes de la suppression d'un espace (RC8), dans l'ordre où le serveur les joue. */
export type EtapeSuppressionNom =
  | 'verrou' | 'cle_vercel' | 'mba_eteint' | 'mba_liste' | 'waba_desabonne' | 'salesforce' | 'hubspot' | 'numero_fourni' | 'fichiers' | 'purge';

/** Un objet Stripe, avec le lien du tableau de bord (dans le bon mode) : Julien y résilie à la main. */
export interface AbonnementStripeOps {
  id: string; produit: 'numero' | 'offre' | 'option_credit_whatsapp' | 'packs_contacts_business' | 'agence'; statut: string; livemode: boolean; vivant: boolean; lien: string;
  /** La formule d'un abonnement d'offre, Solo ou Pro ; absente des autres produits et d'une API d'avant le 2026-12-27. */
  formule?: 'solo' | 'pro';
}
export interface ClientStripeOps { customerId: string; livemode: boolean; lien: string }

/** Ce que la cascade emportera, lu AVANT la suppression (`GET /ops/espaces/:tenantId/suppression`). */
export interface BilanSuppressionOps {
  tenantId: string;
  nom: string;
  creeLe: string;
  statut: string;
  comptes: { utilisateurs: number; contacts: number; conversations: number; scenarios: number };
  soldeMicroEur: number;
  stripe: { clients: ClientStripeOps[]; abonnements: AbonnementStripeOps[] };
  numeroFourni: { numero: string; vuDeMeta: boolean } | null;
  meta: { phoneNumberId: string | null; wabaId: string | null; partage: boolean; mbaAllume: boolean; contactsSurLaListe: number };
  salesforce: boolean;
  cleVercel: boolean;
  adresses: { effacees: string[]; gardees: string[] };
}

export interface EtapePrevueOps { etape: EtapeSuppressionNom; etat: 'a_faire' | 'sautee' | 'impossible'; detail: string | null }
export interface EtapeJoueeOps { etape: EtapeSuppressionNom; etat: 'fait' | 'sautee' | 'echec'; detail: string | null }

/** Ce que rend la suppression : son déroulé, qu'elle ait abouti ou qu'une étape l'ait arrêtée, et les liens Stripe. */
export interface SuppressionEspaceOps {
  tenantId: string;
  nom: string;
  supprime: boolean;
  etapes: EtapeJoueeOps[];
  comptes: Record<string, number> | null;
  stripe: BilanSuppressionOps['stripe'];
}

export function lireSuppressionOps(sessionOps: string, tenantId: string): Promise<{ bilan: BilanSuppressionOps; etapes: EtapePrevueOps[] }> {
  return appelOps(sessionOps, `/ops/espaces/${encodeURIComponent(tenantId)}/suppression`);
}

/** Définitif. Le serveur refuse si `nom` n'est pas exactement celui de l'espace. */
export function supprimerEspaceOps(sessionOps: string, tenantId: string, nom: string): Promise<SuppressionEspaceOps> {
  return appelOps(sessionOps, `/ops/espaces/${encodeURIComponent(tenantId)}`, { method: 'DELETE', corps: { nom } });
}

// --- Support (formulaire de contact -> email Resend) ---

/** Le reply-to n'est PAS envoye par le client : le serveur le resout depuis le compte authentifie. */
export function sendSupportMessage(tenantId: string, input: { subject: string; message: string }): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>(`/tenants/${tenantId}/support`, { method: 'POST', body: JSON.stringify(input) });
}

/** Le numéro WhatsApp de notre assistant, prêt à lire ; `null` quand il ne se montre pas (ou sur une API d'avant). */
export async function lireNumeroAssistant(tenantId: string): Promise<string | null> {
  const { numero } = await request<{ numero?: string | null }>(`/tenants/${tenantId}/support/whatsapp`);
  return typeof numero === 'string' && numero !== '' ? numero : null;
}

// --- Admin (gestion des comptes) ---

export type UserRole = 'admin' | 'manager' | 'agent';
export interface AdminUser {
  id: string;
  email: string;
  name: string | null;
  role: UserRole;
  /** Code public « usr_<client>_<ulid> » (schéma A). Absent tant que le backfill n'a pas tourné. */
  code?: string | null;
  /** true = compte révoqué (login bloqué). */
  disabled: boolean;
  /** true = invitation en attente (mot de passe pas encore choisi). */
  pending: boolean;
  /** true = un compte de l'agence qui tient cet espace (0367) : il se gère chez elle. Absent d'une API plus ancienne. */
  agence?: boolean;
  createdAt: string;
  /** Dernière connexion réussie (ISO). null = jamais connecté depuis la mise en place du suivi (migration
   *  0037) : on affiche « jamais », on ne retombe PAS sur `createdAt` qui mentirait. */
  lastLoginAt: string | null;
}
export function listUsers(tenantId: string): Promise<{ users: AdminUser[] }> {
  return request<{ users: AdminUser[] }>(`/tenants/${tenantId}/users`);
}
/** Invite un membre (crée un compte en attente + envoie un lien pour choisir son mot de passe). */
export function inviteMember(tenantId: string, email: string, role: UserRole, name?: string): Promise<{ user: AdminUser; emailSent: boolean }> {
  // ⚠️ Le nom est posé DÈS L'INVITATION quand il est saisi : sans lui, le nouveau membre apparaît sous son
  // adresse e-mail dans toute l'Inbox jusqu'à ce que quelqu'un pense à le renommer.
  return request(`/tenants/${tenantId}/invitations`, { method: 'POST', body: JSON.stringify({ email, role, ...(name ? { name } : {}) }) });
}

/**
 * Le NOM AFFICHÉ d'un membre. Vide = on efface, et le produit retombe sur l'adresse e-mail.
 *
 * 🔴 C'EST CE QUE L'INBOX MONTRE : « suivi par… », le sélecteur d'affectation et la charge par membre font
 * tous `name ?? email`. Tant que personne ne posait ce nom, l'équipe entière s'y affichait en adresses.
 */
export function renommerMembre(tenantId: string, userId: string, name: string): Promise<{ id: string; name: string | null }> {
  return request(`/tenants/${tenantId}/users/${userId}/name`, { method: 'PATCH', body: JSON.stringify({ name }) });
}
/**
 * Le nom de l'espace (`tenants.name`), carte « Espace » de Compte & équipe. Admin seulement.
 * `etape` : la page de consentement de Claude le lit sans jamais vider la session de la console (`lib/oauth.ts`).
 */
export function lireNomEspace(tenantId: string, refus401: Refus401 = 'session'): Promise<{ nom: string }> {
  return request(`/tenants/${tenantId}/nom`, {}, refus401);
}
/** Renomme l'espace. Le serveur rend le nom EFFECTIF (rogné), c'est lui que l'écran affiche. */
export function renommerEspace(tenantId: string, nom: string): Promise<{ nom: string }> {
  return request(`/tenants/${tenantId}/nom`, { method: 'PATCH', body: JSON.stringify({ nom }) });
}
/** L'espace exige-t-il la double authentification de ses administrateurs (migration 0230) ? Réservé aux admins. */
export function lireSecondFacteurEspace(tenantId: string): Promise<{ exigePourLesAdmins: boolean }> {
  return request(`/tenants/${tenantId}/second-facteur`);
}
/**
 * Pose ce réglage ; le serveur rend l'état effectif. Décocher (`false`) exige le mot de passe de l'admin (403 sans lui,
 * ou faux ; 409 pour un compte sans mot de passe). Cocher ne demande rien.
 */
export function poserSecondFacteurEspace(tenantId: string, exigePourLesAdmins: boolean, motDePasse?: string): Promise<{ exigePourLesAdmins: boolean }> {
  return request(`/tenants/${tenantId}/second-facteur`, {
    method: 'PUT',
    body: JSON.stringify(motDePasse === undefined ? { exigePourLesAdmins } : { exigePourLesAdmins, motDePasse }),
  });
}
/**
 * Accepte une invitation par mot de passe, puis la même porte que la connexion : une session directe pour un membre
 * sans second facteur, une étape (code ou enrôlement) sinon. L'adresse qui a déjà un mot de passe donne l'ACTUEL (403
 * `mot_de_passe_incorrect` s'il est faux, l'invitation reste valable) ; celle qui n'en a pas en choisit un (lot identité C).
 */
export function acceptInvitation(token: string, password: string): Promise<LoginResult | EtapeSecondFacteur> {
  return request('/auth/invitations/accept', { method: 'POST', body: JSON.stringify({ token, password }) }, 'etape');
}
export function setUserRole(tenantId: string, userId: string, role: UserRole): Promise<{ id: string; role: UserRole }> {
  return request(`/tenants/${tenantId}/users/${userId}/role`, { method: 'PATCH', body: JSON.stringify({ role }) });
}
export function setUserDisabled(tenantId: string, userId: string, disabled: boolean): Promise<{ id: string; disabled: boolean }> {
  return request(`/tenants/${tenantId}/users/${userId}/disabled`, { method: 'PATCH', body: JSON.stringify({ disabled }) });
}
export function deleteUser(tenantId: string, userId: string): Promise<{ id: string; deleted: boolean }> {
  return request(`/tenants/${tenantId}/users/${userId}`, { method: 'DELETE' });
}
/**
 * Un lien NEUF pour une invitation en attente, à faire passer autrement que par l'e-mail (2026-11-19). Il annule les
 * liens précédents ; 404 si le membre a déjà accepté.
 */
export function lienInvitation(tenantId: string, userId: string): Promise<{ lien: string }> {
  return request(`/tenants/${tenantId}/users/${userId}/lien-invitation`, { method: 'POST' });
}
/**
 * Retire le second facteur d'un membre (téléphone perdu, codes épuisés). 409 si la personne a un compte dans un
 * autre espace : ce cas passe par le support.
 */
/** Le mot de passe de l'admin qui le fait est exigé (403 sans lui, ou faux ; 409 pour un compte sans mot de passe). */
export function reinitialiserSecondFacteur(tenantId: string, userId: string, motDePasse: string): Promise<{ id: string; mfaReinitialise: boolean }> {
  return request(`/tenants/${tenantId}/users/${userId}/mfa`, { method: 'DELETE', body: JSON.stringify({ motDePasse }) });
}

// ------------------------------------------------------------------------------------------------------------------
// Les e-mails du produit (lot 7)
// ------------------------------------------------------------------------------------------------------------------

/** La langue des e-mails de la personne connectée, et ses deux abonnements (`/tenants/:tenantId/moi/emails`). */
export interface PreferencesEmails {
  langue: Langue;
  /** Les e-mails d'information de Messaging Me (bienvenue, conseils, récapitulatif, offres). */
  commerciaux: boolean;
  /** Les e-mails « une conversation attend votre équipe ». */
  transferts: boolean;
}

export function lirePreferencesEmails(tenantId: string): Promise<PreferencesEmails> {
  return request<PreferencesEmails>(`/tenants/${tenantId}/moi/emails`);
}

export function ecrirePreferencesEmails(tenantId: string, maj: Partial<PreferencesEmails>): Promise<PreferencesEmails> {
  return request<PreferencesEmails>(`/tenants/${tenantId}/moi/emails`, { method: 'PUT', body: JSON.stringify(maj) });
}

/** L'accord publicitaire de la personne connectée (pixel Meta, lot 3) : `depuis` en ISO, `null` sans accord. */
export interface PartageMeta {
  accord: boolean;
  depuis: string | null;
}

export function lirePartageMeta(tenantId: string): Promise<PartageMeta> {
  return request<PartageMeta>(`/tenants/${tenantId}/moi/partage-meta`);
}

/** Accorder ou retirer. Retirer efface aussitôt l'accord et ce qui attendait encore d'être envoyé. */
export function ecrirePartageMeta(tenantId: string, accord: boolean): Promise<PartageMeta> {
  return request<PartageMeta>(`/tenants/${tenantId}/moi/partage-meta`, { method: 'PUT', body: JSON.stringify({ accord }) });
}

/** Un texte d'e-mail : un sujet, des paragraphes séparés par une ligne vide, un bouton facultatif. */
export interface TexteEmailOps {
  sujet: string;
  corps: string;
  bouton: { libelle: string; lien: string } | null;
}

export interface ChiffresEmailOps {
  emis: number;
  envoyes: number;
  echecs: number;
  ignores: number;
  livres: number;
  ouverts: number;
  cliques: number;
  rebonds: number;
  plaintes: number;
}

export interface TextesEmailOps { origine: TexteEmailOps; modifie: (TexteEmailOps & { par: string; le: string }) | null }

/** Un modèle d'e-mail du produit, tel que la section « E-mails » de `/ops` le lit. */
export interface ModeleEmailOps {
  cle: string;
  categorie: 'service' | 'transfert' | 'commercial';
  nom: string;
  quand: string;
  variables: Array<{ nom: string; description: string; forme: 'texte' | 'date' | 'date_heure' | 'lien' | 'euros' | 'cause_coupure' }>;
  actif: boolean;
  interrupteur: { par: string; le: string } | null;
  /** Les autres langues se lisent et s'essaient ; absentes tant que l'API ne les rend pas. */
  textes: Record<'fr' | 'en', TextesEmailOps> & Partial<Record<Langue, TextesEmailOps>>;
  chiffres: ChiffresEmailOps;
}

/**
 * Les pages internes de `/ops` (2026-12-15) : la ville Scaleway et la poste des e-mails. Elles vivent en base, jamais dans
 * la console, parce que le dépôt est public ; seule une session d'exploitation les lit et les charge.
 */
export interface PageOps {
  cle: string;
  titre: string;
  resume: string;
  chargee: boolean;
  octets?: number;
  par?: string;
  le?: string;
  note?: string;
}

export function lirePagesOps(sessionOps: string): Promise<{ pages: PageOps[]; octetsMax: number }> {
  return appelOps(sessionOps, '/ops/pages');
}

export function lirePageOps(sessionOps: string, cle: string): Promise<{ cle: string; html: string }> {
  return appelOps(sessionOps, `/ops/pages/${encodeURIComponent(cle)}`);
}

/** Charger une version d'une page. `note` est OBLIGATOIRE : elle dit pourquoi, le serveur signe de l'adresse de l'exploitant. */
export function chargerPageOps(sessionOps: string, cle: string, html: string, note: string): Promise<{ ok: true; octets: number }> {
  return appelOps(sessionOps, `/ops/pages/${encodeURIComponent(cle)}`, { method: 'PUT', corps: { html, note } });
}

export function lireEmailsOps(sessionOps: string): Promise<{ modeles: ModeleEmailOps[]; essaiPossible: boolean }> {
  return appelOps(sessionOps, '/ops/emails');
}

/** Enregistrer un texte. `note` est OBLIGATOIRE : elle dit pourquoi, le serveur signe de l'adresse de l'exploitant. */
export function ecrireTexteEmailOps(sessionOps: string, cle: string, langue: 'fr' | 'en', texte: TexteEmailOps, note: string): Promise<{ ok: true }> {
  return appelOps(sessionOps, `/ops/emails/${encodeURIComponent(cle)}/${langue}`, { method: 'PUT', corps: { ...texte, note } });
}

export function retablirTexteEmailOps(sessionOps: string, cle: string, langue: 'fr' | 'en', note: string): Promise<{ ok: true; etait: boolean }> {
  return appelOps(sessionOps, `/ops/emails/${encodeURIComponent(cle)}/${langue}/retablir`, { method: 'POST', corps: { note } });
}

export function poserInterrupteurEmailOps(sessionOps: string, cle: string, actif: boolean, note: string): Promise<{ ok: true; actif: boolean }> {
  return appelOps(sessionOps, `/ops/emails/${encodeURIComponent(cle)}/actif`, { method: 'PUT', corps: { actif, note } });
}

/** L'aperçu d'un brouillon (ou du texte en vigueur sans `texte`), rendu avec les valeurs d'exemple. N'écrit rien. */
export function apercuEmailOps(sessionOps: string, cle: string, langue: Langue, texte?: TexteEmailOps): Promise<{ sujet: string; text: string; html: string }> {
  return appelOps(sessionOps, `/ops/emails/${encodeURIComponent(cle)}/apercu`, { method: 'POST', corps: { langue, ...(texte ? { texte } : {}) } });
}

/** L'essai, envoyé à l'adresse de l'exploitant connecté et à elle seule. */
export function essaiEmailOps(sessionOps: string, cle: string, langue: Langue, texte?: TexteEmailOps): Promise<{ ok: true; a: string }> {
  return appelOps(sessionOps, `/ops/emails/${encodeURIComponent(cle)}/essai`, { method: 'POST', corps: { langue, ...(texte ? { texte } : {}) } });
}
