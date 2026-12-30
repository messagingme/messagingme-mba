import { BASE, ApiError, messageDErreur, langue, request } from '../http';
import type { Devise } from '../partage/devises';
import type { DestinationNumeroFourni } from '../partage/parcours-numero';
import type { SignalEtape } from '../partage/parcours-connexion';
import type { DemandeSupportConnexion } from '../support-connexion';
import {
  obtenirNumeroFourni, lireNumeroFourni, remplacerNumeroFourni, abandonnerNumeroFourni, getEsConfig, completeEmbeddedSignup,
  type EsConfig, type EsCompleteResult, type NumeroFourniEtat,
} from './integrations';

/**
 * CE DONT LE PARCOURS DE CONNEXION DU NUMÉRO A BESOIN (lot 3c), sous deux autorités : la session de la console
 * (`/connecter-whatsapp`, l'Accueil) ou le jeton du lien que donne Claude Code (`/brancher`). Le parcours ne sait pas
 * laquelle : un seul code pour les deux pages.
 */
export interface ApiConnexionNumero {
  config(): Promise<EsConfig>;
  /**
   * `parLaLigne` : la fenêtre ouverte avec la solution du partenaire (lot E du Crédit WhatsApp), que le serveur relit.
   * `historique` : la personne a répondu « Oui » à la reprise de ses anciennes conversations.
   */
  completer(input: { code: string; wabaId?: string; phoneNumberId?: string; evenement?: string; parLaLigne?: boolean; historique?: boolean }): Promise<EsCompleteResult>;
  /**
   * La fenêtre de Meta a rendu sans code et sans annonce (`issueSansCode`) : le serveur le journalise et alerte Julien
   * (`POST /embedded-signup/contact-perdu`, 2026-12-15). Rien n'en dépend chez le client : l'appelant avale l'erreur.
   */
  signalerContactPerdu(): Promise<unknown>;
  /** Une étape de la fenêtre de Meta (`POST /embedded-signup/etape`, le parcours disséqué) : au mieux, l'appelant avale l'erreur. */
  signalerEtape(signal: SignalEtape): Promise<unknown>;
  /**
   * L'adresse de Meta pour un départ par redirection (téléphone, 2026-12-21, `GET /embedded-signup/lien`) : Meta renvoie le
   * client sur la page d'où il part, `/connecter-whatsapp` ou `/brancher`.
   */
  lienRedirection(o: DepartRedirection): Promise<{ url: string }>;
  obtenir(): Promise<{ numero: string }>;
  lire(): Promise<NumeroFourniEtat>;
  remplacer(): Promise<{ numero: string }>;
  /** `finProgrammee` (lot 4, B) : la fin de l'abonnement est programmée chez Stripe ; absent sur une API plus ancienne. */
  abandonner(): Promise<{ rendu: boolean; finProgrammee?: boolean }>;
  /** Où en est la connexion du numéro, abonnement compris (`GET /tenants/:tenantId/connexion-numero`). */
  etat(): Promise<{ etat: EtatConnexion; empreinte: string; lien?: string }>;
  /** Ouvrir le paiement de l'abonnement du numéro (lot 3c) : l'adresse de la page de Stripe. */
  payer(retour: 'brancher' | 'console'): Promise<{ url: string }>;
  /**
   * Le portail client de Stripe (carte, factures, résiliation) : la session de la console SEULE. Le lien de Claude
   * Code ne l'a pas (le serveur le refuse) : Claude a son outil, `manage_number_subscription`.
   */
  portail?(): Promise<{ url: string }>;
  /**
   * La voie choisie dans l'arbre (lot 3 du 2026-11-17) : la fenêtre de Meta ou l'application, retenue par le serveur pour
   * montrer le code de l'application. Appelée par les questions seules, donc jamais par un lien qui porte son mode : le
   * serveur a retenu sa voie en le signant.
   */
  retenirDestination?(destination: DestinationNumeroFourni): Promise<unknown>;
  /**
   * « Écrivez-nous » pendant la connexion (lot 4 du tunnel, `POST /tenants/:tenantId/support/connexion`) : la session de
   * la console SEULE. Le serveur répond à l'adresse du compte, que le lien de Claude n'a pas : Claude a `contact_support`.
   */
  ecrireAuSupport?(demande: DemandeSupportConnexion): Promise<{ ok: boolean; reponseA?: string | null }>;
  /** La filière application (2026-10-22) : ouvrir la session du compte, qui produit le QR code. */
  relierApplication(): Promise<{ ok: true }>;
  /** Le QR code en image (`data:`), jusqu'à « relié ». */
  qrApplication(): Promise<QrApplication>;
}

interface DepartRedirection { coexistence: boolean; historique: boolean }
/** La même demande pour les deux autorités : le serveur sait par elles sur quelle page revenir. */
const demandeDeDepart = (o: DepartRedirection): string =>
  `/embedded-signup/lien?coexistence=${o.coexistence ? '1' : '0'}${o.historique ? '&historique=1' : ''}`;

/** Ce que rend `GET /tenants/:tenantId/application/qr`. */
export interface QrApplication {
  statut: 'en_attente' | 'relie' | 'sommeil' | 'banni' | 'deconnecte' | 'retire' | null;
  qr: string | null;
  relie: boolean;
}

/** La session de la console : les appels d'hier, inchangés. */
export function apiDeLaSession(tenantId: string): ApiConnexionNumero {
  return {
    config: () => getEsConfig(tenantId),
    completer: (input) => completeEmbeddedSignup(tenantId, input),
    signalerContactPerdu: () => request(`/tenants/${tenantId}/embedded-signup/contact-perdu`, { method: 'POST', body: '{}' }),
    // `keepalive` : la page quittée fenêtre ouverte (`fenetre_quittee`) part au déchargement ; une étape pèse quelques octets.
    signalerEtape: (signal) => request(`/tenants/${tenantId}/embedded-signup/etape`, { method: 'POST', body: JSON.stringify(signal), keepalive: true }),
    lienRedirection: (o) => request(`/tenants/${tenantId}${demandeDeDepart(o)}`),
    obtenir: () => obtenirNumeroFourni(tenantId),
    lire: () => lireNumeroFourni(tenantId),
    remplacer: () => remplacerNumeroFourni(tenantId),
    abandonner: () => abandonnerNumeroFourni(tenantId),
    etat: () => request(`/tenants/${tenantId}/connexion-numero`),
    payer: (retour) => request(`/tenants/${tenantId}/numero-fourni/abonnement`, { method: 'POST', body: JSON.stringify({ retour }) }),
    portail: () => request(`/tenants/${tenantId}/numero-fourni/portail`, { method: 'POST', body: '{}' }),
    retenirDestination: (destination) => request(`/tenants/${tenantId}/numero-fourni/destination`, { method: 'POST', body: JSON.stringify({ destination }) }),
    ecrireAuSupport: (demande) => request(`/tenants/${tenantId}/support/connexion`, { method: 'POST', body: JSON.stringify(demande) }),
    relierApplication: () => request(`/tenants/${tenantId}/application/relier`, { method: 'POST', body: '{}' }),
    qrApplication: () => request(`/tenants/${tenantId}/application/qr`),
  };
}

/** Où en est la connexion du numéro (`GET /tenants/:tenantId/connexion-numero`), la même lecture que Claude Code. */
export interface EtatConnexion {
  fourni: string | null;
  code: { code: string; recuLe: string } | null;
  /** Un code a été capté depuis l'attribution et la voie retenue ; dit seulement quand c'est vrai. */
  codeDejaCapte?: true;
  /** Où va le numéro fourni, retenu par le serveur ; absent quand rien ne l'est. */
  destination?: DestinationNumeroFourni;
  /**
   * `aActiver` : relié, mais Meta ne l'a pas encore activé ; il n'est pas « connecté ». `coexistence` : il reste dans
   * l'application WhatsApp Business ; `coupee` : Meta a coupé cette liaison, seule une nouvelle coexistence la refait.
   */
  connecte: { chiffres: string; aActiver: boolean; coexistence?: true; coupee?: true } | null;
  /** L'abonnement du numéro fourni (lot 3c) : `actif`, `en_retard` ou `resilie`, `null` sans abonnement. */
  abonnement: { statut: 'actif' | 'en_retard' | 'resilie'; periodeFin: string | null } | null;
  /** Un Pro vivant inclut le numéro (lot 6, B2b) : il s'obtient sans payer. Absent sur une API plus ancienne. */
  inclusDansLePro?: boolean;
  /** Le Pro de l'espace est en essai : le numéro se paie, et se déduit du premier mois de Pro (lot 2 du 2026-11-17). */
  essaiPro?: boolean;
  /** La devise où l'espace paie ce numéro ; absente d'une API d'avant les devises : l'euro. */
  devise?: Devise;
  /** Le compte de l'application WhatsApp Business (filière application) ; absent sans compte. */
  application?: { statut: QrApplication['statut']; numero: string };
  /** Meta a annoncé que tout est fait chez elle, et rien n'est relié ici : l'heure de l'annonce. Absent d'une API plus ancienne. */
  finiChezMeta?: string;
}

/**
 * Le serveur a refusé le lien : 401 (expiré, révoqué, forgé) ou 403 (son auteur n'est plus admin, l'espace est suspendu).
 * La page dit de le redemander à son IA, plutôt que de laisser un bouton grisé sans un mot.
 */
export class LienRefuse extends Error {}

/** Où repart, chez Meta, la page du lien revenue sans son jeton : une adresse que le navigateur suit, pas un appel. */
export const adresseDeReprise = (etat: string): string => `${BASE}/embedded-signup/reprendre?state=${encodeURIComponent(etat)}`;

/**
 * Le jeton du lien. 🔴 Il ne lit JAMAIS la session de la console : un navigateur qui porte les deux (un admin qui teste)
 * enverrait sinon la session, et la page ne prouverait rien du lien. Un 401 n'efface aucune session non plus.
 *
 * La lecture de l'état prolonge le lien : le jeton neuf sert aux appels suivants, et `garder` le range pour le retour de Meta.
 */
export function apiDuLien(tenantId: string, jetonDuLien: string, garder?: (jeton: string) => void): ApiConnexionNumero {
  let jeton = jetonDuLien;
  async function appel<T>(chemin: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set('content-type', 'application/json');
    headers.set('authorization', `Bearer ${jeton}`);
    const res = await fetch(`${BASE}/tenants/${encodeURIComponent(tenantId)}${chemin}`, { ...init, headers });
    const corps = (await res.json().catch(() => null)) as unknown;
    if (res.status === 401 || res.status === 403) throw new LienRefuse(messageDErreur(res.status, corps, langue()));
    if (!res.ok) throw new ApiError(res.status, messageDErreur(res.status, corps, langue()), corps);
    return corps as T;
  }
  const poster = <T>(chemin: string, corps: unknown = {}) => appel<T>(chemin, { method: 'POST', body: JSON.stringify(corps) });
  return {
    config: () => appel('/embedded-signup/config'),
    completer: (input) => poster('/embedded-signup/complete', input),
    signalerContactPerdu: () => poster('/embedded-signup/contact-perdu'),
    signalerEtape: (signal) => appel('/embedded-signup/etape', { method: 'POST', body: JSON.stringify(signal), keepalive: true }),
    lienRedirection: (o) => appel(demandeDeDepart(o)),
    obtenir: () => poster('/numero-fourni'),
    lire: () => appel('/numero-fourni'),
    remplacer: () => poster('/numero-fourni/remplacer'),
    abandonner: () => poster('/numero-fourni/abandonner'),
    etat: async () => {
      const lu = await appel<Awaited<ReturnType<ApiConnexionNumero['etat']>>>('/connexion-numero');
      if (lu.lien) { jeton = lu.lien; garder?.(lu.lien); }
      return lu;
    },
    payer: (retour) => poster('/numero-fourni/abonnement', { retour }),
    retenirDestination: (destination) => poster('/numero-fourni/destination', { destination }),
    relierApplication: () => poster('/application/relier'),
    qrApplication: () => appel('/application/qr'),
  };
}
