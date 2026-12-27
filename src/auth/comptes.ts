import type { OrigineEspace } from '../user/store.pg';
import type { ConfirmationInscription, DemandeInscription, EspaceAConfirmer } from '../user/inscriptions';
import type { AcceptationInvitation, ApercuInvitation } from '../user/invitations';
import type { Langue } from '../../web/lib/partage/langues';

/** Un compte rattaché à une adresse, actif ou révoqué. */
export interface CompteParAdresse {
  id: string;
  tenantId: string;
  tenantName: string;
  /**
   * `tenants.public_code`, tel que le store le lit (2026-11-19) : peut manquer (faux de test, espace d'avant 0031).
   * Un affichage passe par `codeDEspace`, jamais par ce champ seul. 🔴 Un repère, jamais une clé.
   */
  tenantCode?: string | null;
  role: string;
  disabled: boolean;
}

/** Ce que l'authentification lit et écrit des comptes. Chaque méthode absente rend sa route 503. */
export interface ComptesAuthDep {
  /**
   * Inscription libre : crée un espace et son admin. `passwordHash` null = compte Google seul. `langue` : celle de
   * l'écran, celle des e-mails d'une identité qui naît ici (une identité existante garde la sienne).
   */
  createTenantWithAdmin?(
    workspaceName: string,
    admin: { email: string; name: string | null; passwordHash: string | null; langue?: Langue },
    origine: OrigineEspace,
    provenance: string | null,
  ): Promise<{ tenantId: string; userId: string; /** L'identité est née ici ; absent vaut non (`apresEntree`). */ identiteNeuve?: boolean }>;
  /** Pose (écrase) le hash de mot de passe d'un compte. `boiteProuvee` : par un lien reçu à son adresse (reset), pas un changement. */
  setPassword?(userId: string, hash: string, boiteProuvee: boolean): Promise<boolean>;
  /** Google a prouvé l'adresse : retire le mot de passe choisi par un lien d'invitation copié, et coupe les sessions (0372). */
  retirerMotDePasseNonProuve?(adresse: string): Promise<boolean>;
  /** Hash de mot de passe courant d'un compte (vérification au changement). null si absent/sans mdp. */
  getPasswordHash?(userId: string): Promise<string | null>;
  /** Le mot de passe de l'identité d'une adresse : `undefined` = inconnue, `null` = sans mot de passe. */
  motDePasseDeLAdresse?(email: string): Promise<string | null | undefined>;
  /** Compte par id : sert à émettre une session après invitation ou à retrouver l'adresse de la session. */
  getSessionUser?(userId: string): Promise<{ tenantId: string; role: string; email: string } | null>;
  /**
   * Les comptes OUVERTS d'une adresse, révoqués compris. Vide = adresse inconnue, ou qui n'a que des invitations en
   * attente : elles ne s'ouvrent que par leur page (lot identité C).
   */
  getByEmail?(email: string): Promise<CompteParAdresse[]>;
  /**
   * Le compte auquel rattacher un lien de réinitialisation, invitation en attente comprise : la réinitialisation prouve
   * l'adresse et n'ouvre rien. `langue` : celle de ses e-mails. `null` = adresse inconnue, sans mot de passe, ou tout révoqué. Absente : aucun lien.
   */
  compteAReinitialiser?(email: string): Promise<{ id: string; langue: Langue; espaces: readonly string[] } | null>;
  /** Ce que la page d'une invitation affiche avant tout geste. `null` = compte inconnu. */
  apercuInvitation?(userId: string): Promise<ApercuInvitation | null>;
  /**
   * L'acceptation d'une invitation, en une transaction : jeton consommé, identité verrouillée, mot de passe posé s'il est
   * fourni (seulement si l'adresse n'en a pas), drapeau levé.
   */
  accepterInvitation?(jeton: string, nouveauHash: string | null): Promise<AcceptationInvitation>;
  /** Horodate la dernière connexion réussie (page Équipe). */
  touchLastLogin?(userId: string): Promise<void>;
  /** Inscription d'une adresse inconnue, en attente du clic (lot identité B) : rend le jeton du lien, en clair. */
  demanderInscription?(demande: DemandeInscription, ttlMs: number): Promise<string>;
  /** Efface la demande d'un lien qui n'est pas parti. */
  oublierDemande?(jeton: string): Promise<void>;
  /** Le jeton désigne-t-il une demande vivante ? Lu avant le hachage du mot de passe : un jeton inventé ne coûte rien. */
  inscriptionVivante?(jeton: string): Promise<boolean>;
  /** Le clic : crée l'espace, l'identité prouvée et le compte admin, ou dit pourquoi rien n'est créé. */
  confirmerInscription?(jeton: string, espace: EspaceAConfirmer): Promise<ConfirmationInscription>;
}

/** Les lignes du journal d'audit écrites au nom d'un compte (`PgAuditStore.recordPourCompte`). */
export type ActionCompte = 'connexion.reussie' | 'mot_de_passe.lien_demande' | 'mot_de_passe.reinitialise' | 'mot_de_passe.change';

/**
 * Écrit une ligne au nom d'un compte : dans son espace (`compte`), ou dans chaque espace de son identité (`identite`),
 * pour un geste qui vaut pour toute l'identité (le mot de passe).
 */
export type JournalCompte = (userId: string, action: ActionCompte, detail: Record<string, unknown>, portee: 'compte' | 'identite') => Promise<void>;

/** Comment la session s'est ouverte : la colonne « détail » de la ligne `connexion.reussie`. */
export type MethodeConnexion = 'mot_de_passe' | 'google' | 'choix_espace' | 'changement_espace' | 'invitation';

/**
 * Marque une connexion réussie sans bloquer sa réponse : l'heure de dernière connexion (page Équipe) et la ligne
 * `connexion.reussie` du journal d'audit, dans l'espace ouvert. 🔴 Le point UNIQUE de toute session d'espace qui
 * s'ouvre (`tests/journal-connexion.test.ts`). Une écriture de suivi ne doit pas transformer une connexion valide en
 * refus quand la base est momentanément saturée.
 */
export function marquerConnexion(
  deps: { comptes?: Pick<ComptesAuthDep, 'touchLastLogin'>; journalCompte?: JournalCompte },
  userId: string,
  methode: MethodeConnexion,
  options: { secondFacteur?: boolean; choixEspace?: boolean } = {},
): void {
  void deps.comptes?.touchLastLogin?.(userId)?.catch(() => {});
  const detail = {
    methode,
    ...(options.secondFacteur ? { secondFacteur: true } : {}),
    // L'espace choisi parmi plusieurs après la preuve de l'adresse (`/auth/choose-workspace`).
    ...(options.choixEspace ? { choixEspace: true } : {}),
  };
  void deps.journalCompte?.(userId, 'connexion.reussie', detail, 'compte')?.catch(() => {});
}

/** Une ligne sur le mot de passe, dans chaque espace de l'identité, sans bloquer la réponse. */
export function journaliserMotDePasse(
  deps: { journalCompte?: JournalCompte },
  userId: string,
  action: Exclude<ActionCompte, 'connexion.reussie'>,
): void {
  void deps.journalCompte?.(userId, action, {}, 'identite')?.catch(() => {});
}
