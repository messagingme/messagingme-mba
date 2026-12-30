import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { DuplicateEmailError, EspaceAjouteError } from '../user/store.pg';
import type { UserRow, UserMutation } from '../user/store.pg';
import type { Signature } from '../agences/signature';
import { gardeEtendue, type Guard, type PreHandler } from '../auth/middleware';
import { verifyPassword } from '../auth/password';
import { RateLimiter } from '../auth/rate-limit';
import { emailInvitation } from '../auth/emails-compte';
import { langueOuFrancais, type Langue } from '../../web/lib/partage/langues';
import { espaceVerifie, estUuid } from './scope';
import type { IssueReinitialisation } from '../auth/mfa-store.pg';
import type { AdresseParEspace } from '../agences/adresses';
import { refusDuPlafond, type PlaceDuJour } from '../agences/plafond-invitations';
import { makeJournal, type AuditSink } from '../audit/journal';
import { nomEspace, MESSAGE_NOM_ESPACE_INVALIDE } from '../user/nom-espace';
import { corpsDuRefus, refus, type Issue } from '../lib/issue';

export interface UsersRouteDeps {
  /**
   * Journal d'audit des accès (les fixtures qui ne l'observent pas passent `journalMuet`).
   * 🔴 Le `detail` ne porte jamais d'email ni de nom, seulement le rôle avant et après : cette table n'est pas
   * purgée avec les contacts, une donnée personnelle y deviendrait ineffaçable. `actor_email` est la seule
   * exception, dénormalisée pour rester lisible après le départ du collaborateur.
   */
  audit: AuditSink;
  users: MembresDep;
  /** Génère un token d'invitation à usage unique pour ce compte, renvoie le token en clair. */
  createInviteToken(userId: string): Promise<string>;
  /**
   * Un lien neuf pour une invitation en attente de l'espace, qui annule les précédents et se marque `partage`
   * (`PgAuthTokenStore.remplacerInvitation`). `null` : le compte n'est pas une invitation en attente de cet espace.
   */
  lienInvitation(tenantId: string, userId: string): Promise<string | null | { refus: 'compte_agence' | 'acces_du_compte' }>;
  /** Envoi de l'email d'invitation (Resend). Absent -> l'invitation est créée mais aucun email n'est envoyé. */
  sendEmail?(input: { to: string; subject: string; text: string; html?: string; signature?: Signature | null }): Promise<void>;
  /** Au nom de qui part l'invitation : l'agence qui tient l'espace, ou `null`. Une lecture ratée retient l'e-mail, pas l'invitation. */
  signatureDe(tenantId: string): Promise<Signature | null>;
  /**
   * Le plafond par jour des invitations qui partent au nom d'une agence (`src/agences/plafond-invitations.ts`) : prend une
   * place pour cet espace, ou rend le plafond atteint. 🔴 REQUISE : absente, l'invitation partirait sans être comptée. Une
   * fixture qui ne l'observe pas passe `sansPlafondDuJour` (`tests/invitations.ts`).
   */
  placeDuJour: PlaceDuJour;
  mfa: {
    /**
     * Réinitialise le second facteur d'un membre (téléphone perdu, codes de secours épuisés). `autres_espaces` =
     * la personne a un compte dans un autre espace, `exploitation` = son adresse est dans `opsEmails` : refusés ici, ces
     * cas passent par l'exploitation. `compte_agence` = un compte tenu par l'agence de l'espace, qui n'y touche pas.
     */
    reinitialiserDansEspace(tenantId: string, userId: string, opsEmails: readonly string[]): Promise<IssueReinitialisation>;
  };
  /**
   * `OPS_EMAILS`. REQUIS : sans la liste, un admin d'espace effacerait le facteur d'un exploitant dont le seul compte est
   * chez lui, et l'entrée dans `/ops` retomberait au seul premier facteur (audit du 2026-11-04).
   */
  opsEmails: readonly string[];
  /** La console de l'espace, où mène le lien d'invitation : la nôtre, ou l'adresse de son agence. `''` : aucun lien. */
  consoleDe: AdresseParEspace;
}

/** Ce que les routes lisent et écrivent des membres et de l'espace. */
export interface MembresDep {
  list(tenantId: string): Promise<UserRow[]>;
  /** 'ok' | 'last_admin' (refusé : dernier admin actif) | 'not_found' (inconnu/hors tenant). */
  setRole(tenantId: string, userId: string, role: string): Promise<UserMutation | 'roles_en_business'>;
  /** Révoque (true) ou réactive (false) un compte. Mêmes garde-fous que le rôle. */
  setDisabled(tenantId: string, userId: string, disabled: boolean): Promise<UserMutation>;
  /** Supprime définitivement un compte. Refusé si dernier admin actif. */
  deleteUser(tenantId: string, userId: string): Promise<UserMutation>;
  /**
   * Invitation : crée un compte en attente (sans mdp), qui n'ouvre rien avant l'acceptation sur sa page. `invitePar` : le
   * compte qui invite, que la page affiche (lot identité C).
   */
  createPending(tenantId: string, email: string, role: string, name?: string, invitePar?: string | null): Promise<UserRow>;
  /** Le nom et l'adresse d'un compte : l'invitant, que l'e-mail d'invitation nomme. `null` = compte inconnu. */
  /** `langue` : celle de la personne, donc de ses e-mails. */
  getById(userId: string): Promise<{ email: string; name: string | null; role: string; langue?: Langue } | null>;
  /**
   * Pose le nom affiché d'un membre. `not_found` = id inconnu ou autre espace. Même type de retour que les autres
   * mutations de membre (`last_admin` n'arrive pas ici).
   */
  setName(tenantId: string, userId: string, name: string): Promise<UserMutation>;
  /**
   * Nom de l'espace de travail (tenant). Sert à personnaliser l'email d'invitation (null -> phrase
   * générique), et à la carte « Espace » de Compte & équipe (null -> 404).
   */
  getTenantName(tenantId: string): Promise<string | null>;
  /** Renomme l'espace (`tenants.name`). `false` = espace inconnu. */
  setTenantName(tenantId: string, nom: string): Promise<boolean>;
  /** L'espace exige-t-il le second facteur de ses admins ? `null` = espace inconnu. */
  getSecondFacteurAdmins(tenantId: string): Promise<boolean | null>;
  /** Pose ce réglage. `false` = espace inconnu. */
  setSecondFacteurAdmins(tenantId: string, exige: boolean): Promise<boolean>;
  /** Le hash du mot de passe d'un compte (celui de son identité), `null` s'il n'en a pas (compte Google seul). */
  getPasswordHash(userId: string): Promise<string | null>;
}

/**
 * Rôles attribuables à un membre. `manager` est un statut, pas encore un jeu de droits : côté serveur, tout ce qui
 * n'est pas `admin` reste fermé, donc un manager a les accès d'un agent. Ouvrir une route à ce rôle se décide
 * écriture par écriture.
 */
const ROLES = new Set(['admin', 'manager', 'agent']);

/**
 * Borne du nom affiché d'un membre : un libellé d'écran (liste des membres, affectation de l'Inbox, « suivi
 * par… »), pas un champ libre.
 */
const MAX_NOM = 60;
// Validation d'email minimale (un @, pas d'espace) : le vrai contrôle d'unicité est en base.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Le nom d'un espace, tel qu'il se choisit dans Compte & équipe. La règle est celle de `src/user/nom-espace.ts`,
 * partagée avec l'inscription : les deux écrivains publics de `tenants.name` refusent la même chose.
 */
export const nomEspaceSchema = z.object({ nom: nomEspace });

/** Ce qu'une invitation demande : le dépôt des membres, le lien, l'e-mail, l'adresse de la console, le journal. */
export type DepsInvitation = Pick<UsersRouteDeps, 'createInviteToken' | 'sendEmail' | 'consoleDe' | 'signatureDe' | 'placeDuJour'> & {
  users: Pick<MembresDep, 'createPending' | 'getById' | 'getTenantName'>; audit: AuditSink | undefined;
  /** L'agence invite elle-même : son mot part avec l'e-mail. Absent : un membre de l'espace en invite un autre, le mot n'est pas le sien. */
  motDeLAgence?: true;
};
/** Un compte tenu par l'agence de l'espace (0367) : le même refus pour chaque geste de Compte & équipe et de Claude. */
export const REFUS_COMPTE_AGENCE = refus(409, 'Ce compte est celui de l’agence qui gère cet espace : elle seule peut le modifier.', { code: 'compte_agence' });
/**
 * Un accès tenu par le compte dans un numéro ajouté (0396), et toute invitation depuis ce numéro : l'équipe d'un compte
 * est celle de son premier numéro. Le même refus pour chaque geste de Compte & équipe et de Claude, qui dit où le faire.
 */
export const REFUS_ACCES_DU_COMPTE = refus(409, 'Ce compte se gère depuis l’espace de votre premier numéro.', { code: 'acces_du_compte' });
/** Le refus d'un compte que l'espace ne tient pas, selon qui le tient. */
const refusDuTenu = (par: 'compte_agence' | 'acces_du_compte') => (par === 'compte_agence' ? REFUS_COMPTE_AGENCE : REFUS_ACCES_DU_COMPTE);

export interface SaisieInvitation { email: string; role: string; nom: string }

/**
 * Le même compte, à la casse près : Postgres compare les uuid sans elle, un contrôle de chaînes doit faire de même, sinon
 * un identifiant en majuscules contournerait « pas sur soi-même » (relecture de B10, livraison 6c).
 */
const memeCompte = (a: string | undefined, b: string): boolean => a !== undefined && a.toLowerCase() === b.toLowerCase();

/** Une invitation lue comme Compte & équipe la lit (B10, livraison 6c : la même pour le oui de Claude). */
export function lireInvitation(corps: unknown): Issue<SaisieInvitation> {
  const b = (corps ?? {}) as Partial<{ email: unknown; role: unknown; name: unknown }>;
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  if (!EMAIL_RE.test(email)) return refus(400, 'email invalide');
  if (typeof b.role !== 'string' || !ROLES.has(b.role)) return refus(400, 'role invalide (admin|manager|agent)');
  if (b.name !== undefined && (typeof b.name !== 'string' || b.name.length > MAX_NOM)) {
    return refus(400, `nom invalide (${MAX_NOM} caractères maximum)`);
  }
  return { ok: true, valeur: { email, role: b.role, nom: typeof b.name === 'string' ? b.name.trim() : '' } };
}

/**
 * Inviter un membre : crée un compte en attente (sans mot de passe) et envoie un lien pour qu'il choisisse le sien. La
 * MÊME règle pour Compte & équipe et pour le oui d'une invitation préparée par Claude (B10, livraison 6c), où l'auteur est
 * l'administrateur qui clique. Une limite de l'offre LÈVE (`LimiteOffreError`), comme `createPending`.
 *
 * 🔴 La place du jour se prend D'ABORD (`placeDuJour`) : dans l'espace d'un marchand, l'e-mail part au nom de son agence, et
 * elle en a un nombre par jour. Plein, rien n'est créé et rien ne part.
 */
export async function inviterMembre(
  deps: DepsInvitation, tenant: string, saisie: SaisieInvitation, auteur: { auth?: { userId: string } },
): Promise<Issue<{ user: UserRow; emailSent: boolean }>> {
  const { email, role, nom } = saisie;
  const plein = await deps.placeDuJour(tenant);
  if (plein !== null) return refusDuPlafond(plein, deps.motDeLAgence === true);
  try {
    // Le compte qui invite, que la page de l'invitation affiche (lot identité C). Une session d'observation (`/ops`)
    // n'a pas d'identifiant de compte, et n'écrit de toute façon rien.
    const invitePar = auteur.auth?.userId && estUuid(auteur.auth.userId) ? auteur.auth.userId : null;
    const user = await deps.users.createPending(tenant, email, role, nom, invitePar);
    const raw = await deps.createInviteToken(user.id);
    let emailSent = false;
    // Une adresse illisible n'annule pas l'invitation : le lien se copie ensuite depuis l'écran.
    const laConsole = await deps.consoleDe(tenant).catch(() => '');
    const signature = await deps.signatureDe(tenant).catch(() => undefined);
    if (deps.sendEmail && laConsole && signature !== undefined) {
      // Personnalisation au mieux : le nom et l'adresse de l'invitant, l'espace, et la langue de la personne invitée. Une
      // panne de lecture ne bloque jamais l'invitation : formulation générique, en français.
      const [inviteur, workspaceName, invite] = await Promise.all([
        auteur.auth?.userId ? deps.users.getById(auteur.auth.userId).catch(() => null) : null,
        deps.users.getTenantName(tenant).catch(() => null),
        deps.users.getById(user.id).catch(() => null),
      ]);
      const mail = emailInvitation(langueOuFrancais(invite?.langue), {
        inviterName: inviteur?.name, inviterEmail: inviteur?.email, workspaceName, acceptUrl: `${laConsole}/invite/${raw}`,
        // Le rôle ENREGISTRÉ (`user.role`) : en Pro, le store inscrit un administrateur quel que soit le rôle demandé.
        role: user.role,
      }, signature && !deps.motDeLAgence ? { ...signature, invitation: null } : signature);
      try {
        await deps.sendEmail({ to: email, ...mail, signature });
        emailSent = true;
      } catch {
        // L'invitation (compte + lien) est déjà créée ; l'admin pourra ré-inviter si l'email a échoué.
      }
    }
    /**
     * Le rôle invité, pas l'adresse : l'email est une donnée personnelle que cette table ne purge jamais,
     * l'identifiant interne suffit à retrouver qui. `emailSent` est journalisé : une invitation créée mais non
     * envoyée est un état réel.
     */
    await makeJournal(deps.audit)(tenant, auteur, 'utilisateur.invite', { kind: 'user', id: user.id }, { role: user.role, emailSent });
    return { ok: true, valeur: { user, emailSent } };
  } catch (err) {
    if (err instanceof DuplicateEmailError) return refus(409, 'email déjà utilisé');
    if (err instanceof EspaceAjouteError) return REFUS_ACCES_DU_COMPTE;
    throw err;
  }
}

/**
 * Le nom affiché d'un membre (tous les écrans font `name ?? email`), pour Compte & équipe et `rename_member` (B10,
 * livraison 6c). Pas de self-block, contrairement au rôle : se renommer n'a aucune conséquence sur les droits. Le nom
 * effectif est rendu : vide -> `null`, que l'écran affiche comme « pas de nom ».
 */
export async function renommerMembre(
  users: Pick<MembresDep, 'setName'>, tenant: string, userId: string, corps: unknown,
): Promise<Issue<{ id: string; name: string | null }>> {
  const nom = (corps as { name?: unknown } | null)?.name;
  if (typeof nom !== 'string' || nom.length > MAX_NOM) return refus(400, `nom invalide (${MAX_NOM} caractères maximum)`);
  const result = await users.setName(tenant, userId, nom);
  if (result === 'compte_agence' || result === 'acces_du_compte') return refusDuTenu(result);
  if (result === 'not_found') return refus(404, 'utilisateur inconnu');
  return { ok: true, valeur: { id: userId, name: nom.trim() === '' ? null : nom.trim() } };
}

/**
 * Changer le rôle d'un membre, pour Compte & équipe et `set_member_role` (B10, livraison 6c). Self-block : un admin ne
 * peut pas changer son propre rôle (auto-lockout en pleine session). L'invariant « au moins un admin par espace » est
 * garanti en base par setUserRole (refus 'last_admin'). Le rôle vit dans le JWT (TTL du token) : une rétrogradation prend
 * pleinement effet au plus tard à l'expiration ou à la reconnexion.
 */
export async function changerRoleMembre(
  deps: { users: Pick<MembresDep, 'setRole' | 'getById'>; audit: AuditSink | undefined }, tenant: string, userId: string, corps: unknown,
  auteur: { auth?: { userId: string } },
): Promise<Issue<{ id: string; role: string }>> {
  const role = (corps as { role?: unknown } | null)?.role;
  if (typeof role !== 'string' || !ROLES.has(role)) return refus(400, 'role invalide (admin|manager|agent)');
  if (memeCompte(auteur.auth?.userId, userId)) return refus(400, 'vous ne pouvez pas changer votre propre rôle');
  // L'ancien rôle, pour le journal (lot J2), lu AVANT l'écriture et au mieux : une lecture en panne laisse la ligne sans
  // lui, jamais le changement refusé. `getById` n'est pas scopée à l'espace : sa valeur ne sert qu'après le succès de
  // `setRole`, qui, lui, l'est (un compte d'un autre espace rend `not_found` et rien n'est écrit).
  let avant: { role: string } | null = null;
  try { avant = await deps.users.getById(userId); } catch { avant = null; }
  const result = await deps.users.setRole(tenant, userId, role);
  if (result === 'compte_agence' || result === 'acces_du_compte') return refusDuTenu(result);
  if (result === 'not_found') return refus(404, 'utilisateur inconnu');
  if (result === 'last_admin') return refus(409, 'au moins un administrateur est requis');
  if (result === 'roles_en_business') {
    return refus(409, 'En Pro, tous les membres sont administrateurs : les rôles se règlent en Business.', { code: 'roles_en_business' });
  }
  // Après le succès, jamais avant : une intention refusée (404, 409) ferait du journal un registre de tentatives.
  await makeJournal(deps.audit)(tenant, auteur, 'utilisateur.role_change', { kind: 'user', id: userId }, { role, roleAvant: avant?.role ?? null });
  return { ok: true, valeur: { id: userId, role } };
}

/**
 * Révoquer (disabled=true) ou réactiver (false) un compte, pour Compte & équipe et `set_member_disabled` (B10, livraison
 * 6c) : login bloqué sans supprimer la ligne. Self-block : ne pas se révoquer soi-même (auto-lockout).
 */
export async function changerEtatMembre(
  deps: { users: Pick<MembresDep, 'setDisabled'>; audit: AuditSink | undefined }, tenant: string, userId: string, corps: unknown,
  auteur: { auth?: { userId: string } },
): Promise<Issue<{ id: string; disabled: boolean }>> {
  const disabled = (corps as { disabled?: unknown } | null)?.disabled;
  if (typeof disabled !== 'boolean') return refus(400, 'disabled (booléen) requis');
  if (memeCompte(auteur.auth?.userId, userId)) return refus(400, 'vous ne pouvez pas désactiver votre propre compte');
  const result = await deps.users.setDisabled(tenant, userId, disabled);
  if (result === 'compte_agence' || result === 'acces_du_compte') return refusDuTenu(result);
  if (result === 'not_found') return refus(404, 'utilisateur inconnu');
  if (result === 'last_admin') return refus(409, 'au moins un administrateur actif est requis');
  await makeJournal(deps.audit)(tenant, auteur, 'utilisateur.desactive', { kind: 'user', id: userId }, { disabled });
  return { ok: true, valeur: { id: userId, disabled } };
}

/**
 * Supprimer définitivement un compte (irréversible), pour Compte & équipe et le oui d'un retrait préparé par Claude (B10,
 * livraison 6c). Mêmes garde-fous que la révocation : pas soi-même, un administrateur actif au moins.
 */
export async function retirerMembre(
  deps: { users: Pick<MembresDep, 'deleteUser'>; audit: AuditSink | undefined }, tenant: string, userId: string,
  auteur: { auth?: { userId: string } },
): Promise<Issue<{ id: string; deleted: true }>> {
  if (memeCompte(auteur.auth?.userId, userId)) return refus(400, 'vous ne pouvez pas supprimer votre propre compte');
  const result = await deps.users.deleteUser(tenant, userId);
  if (result === 'compte_agence' || result === 'acces_du_compte') return refusDuTenu(result);
  if (result === 'not_found') return refus(404, 'utilisateur inconnu');
  if (result === 'last_admin') return refus(409, 'au moins un administrateur actif est requis');
  await makeJournal(deps.audit)(tenant, auteur, 'utilisateur.retire', { kind: 'user', id: userId });
  return { ok: true, valeur: { id: userId, deleted: true } };
}

/**
 * Renommer l'espace : la MÊME règle et le MÊME journal pour Compte & équipe et pour `rename_workspace` (B10, livraison
 * 6b). L'ancien nom est lu avant l'écriture : il dit si l'espace existe, et si le nom change vraiment ; rien n'a changé,
 * ni écriture ni ligne de journal, qui est un registre de changements.
 */
export async function renommerEspace(
  // Le journal est une clé REQUISE, que chaque appelant nomme : un oubli ne renommerait pas un espace en silence.
  deps: { users: Pick<UsersRouteDeps['users'], 'getTenantName' | 'setTenantName'>; audit: AuditSink | undefined },
  tenant: string, corps: unknown, auteur: { auth?: { userId: string } },
): Promise<Issue<{ nom: string }>> {
  const lu = nomEspaceSchema.safeParse(corps ?? {});
  if (!lu.success) return refus(400, MESSAGE_NOM_ESPACE_INVALIDE);
  const nom = lu.data.nom;
  const ancien = await deps.users.getTenantName(tenant);
  if (ancien === null) return refus(404, 'espace inconnu');
  if (ancien === nom) return { ok: true, valeur: { nom } };
  if (!(await deps.users.setTenantName(tenant, nom))) return refus(404, 'espace inconnu');
  /**
   * 🔴 Le journal dit qui a renommé et quand, jamais les deux noms : un nom d'espace peut porter le nom complet
   * d'une personne (inscription par Google) ou un numéro, et `audit_log`, gardé deux ans, le rendrait ineffaçable.
   */
  await makeJournal(deps.audit)(tenant, auteur, 'espace.renomme', { kind: 'tenant', id: tenant });
  return { ok: true, valeur: { nom } };
}
const secondFacteurSchema = z.object({ exigePourLesAdmins: z.boolean(), motDePasse: z.string().max(1024).optional() }).strict();

/**
 * Gestion des comptes (onglet Admin). Le groupe est réservé aux admins via `garde`
 * (`[garde, makeRequireRole(['admin'])]`) : pas de garde de rôle en plus ici, la barrière
 * est au preHandler. On ne renvoie jamais le hash ; les mots de passe ne sont jamais journalisés.
 */
export function registerUsers(app: FastifyInstance, deps: UsersRouteDeps, garde: Guard, limiteCouteuse?: PreHandler): void {
  const journal = makeJournal(deps.audit);
  const opts = { preHandler: garde };

  /**
   * 🔴 AFFAIBLIR LA SÉCURITÉ DE L'ESPACE REDEMANDE LE MOT DE PASSE DE L'ADMIN (décision de Julien du 2026-10-13) :
   * décocher l'exigence du second facteur, et réinitialiser celui d'un autre membre. Une session volée (un poste
   * resté ouvert) ne fait ni l'un ni l'autre en un clic. Même règle que Mon compte (`/auth/mfa/moi/enroler`) : un
   * compte sans mot de passe (Google seul) en pose un d'abord, et un mot de passe faux rend 403, jamais 401, qui
   * ferait perdre la session à la console. Cinq essais par minute et par compte : sans plafond, la session volée
   * pourrait deviner le mot de passe, qui vaut plus qu'elle. Rend `true` si la suite peut continuer.
   */
  const essaisMotDePasse = new RateLimiter(5, 60_000);
  async function motDePasseConfirme(req: FastifyRequest, reply: FastifyReply): Promise<boolean> {
    const userId = req.auth?.userId;
    if (!userId) { reply.code(401).send({ error: 'authentification requise' }); return false; }
    if (!essaisMotDePasse.take(userId)) { reply.code(429).send({ error: 'Trop d’essais : réessayez dans une minute.' }); return false; }
    const hash = await deps.users.getPasswordHash(userId);
    if (hash === null) { reply.code(409).send({ error: 'Posez d’abord un mot de passe sur votre compte.' }); return false; }
    const saisi = (req.body as { motDePasse?: unknown } | null | undefined)?.motDePasse;
    if (typeof saisi !== 'string' || saisi === '' || !(await verifyPassword(saisi, hash))) {
      reply.code(403).send({ error: 'Mot de passe incorrect.' });
      return false;
    }
    return true;
  }

  app.get('/tenants/:tenantId/users', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    return reply.code(200).send({ users: await deps.users.list(tenant) });
  });

  // Inviter un membre : crée un compte en attente (sans mot de passe) + envoie un lien pour qu'il choisisse le sien.
  // Plafonnée : chaque appel envoie un e-mail de notre domaine, et l'équipe d'une agence n'a pas de limite (0384).
  app.post('/tenants/:tenantId/invitations', gardeEtendue(garde, limiteCouteuse), async (req, reply) => {
    const tenant = espaceVerifie(req);
    const saisie = lireInvitation(req.body);
    if (!saisie.ok) return reply.code(saisie.statut).send(corpsDuRefus(saisie));
    const r = await inviterMembre(deps, tenant, saisie.valeur, req);
    return r.ok ? reply.code(201).send(r.valeur) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  /**
   * LE LIEN D'UNE INVITATION, À FAIRE PASSER AUTREMENT (2026-11-19) : l'e-mail n'arrive pas (filtre d'entreprise, boîte
   * pleine), l'admin copie le lien et l'envoie par un autre canal. Un lien NEUF : l'ancien n'existe qu'en empreinte. Il
   * annule les précédents, vaut le même délai, et ne choisit pas le mot de passe d'une adresse qui a un autre compte
   * (garde dans `accepterInvitation`). Le journal dit qui l'a tiré, jamais le lien.
   */
  app.post('/tenants/:tenantId/users/:userId/lien-invitation', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { userId } = req.params as { userId: string };
    const laConsole = await deps.consoleDe(tenant);
    if (!laConsole) return reply.code(503).send({ error: 'adresse de la console non configurée' });
    // Un identifiant mal formé partirait dans un `where id = $1` sur une colonne `uuid` : 22P02, donc un 500.
    if (!estUuid(userId)) return reply.code(404).send({ error: 'invitation introuvable' });
    const raw = await deps.lienInvitation(tenant, userId);
    if (raw === null) return reply.code(404).send({ error: 'invitation introuvable : le membre l’a peut-être déjà acceptée' });
    if (typeof raw === 'object') return reply.code(409).send(corpsDuRefus(refusDuTenu(raw.refus)));
    await journal(tenant, req, 'utilisateur.lien_invitation', { kind: 'user', id: userId });
    return reply.code(200).header('cache-control', 'no-store').send({ lien: `${laConsole}/invite/${raw}` });
  });

  app.patch('/tenants/:tenantId/users/:userId/name', opts, async (req, reply) => {
    const { userId } = req.params as { userId: string };
    const r = await renommerMembre(deps.users, espaceVerifie(req), userId, req.body);
    return r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  app.patch('/tenants/:tenantId/users/:userId/role', opts, async (req, reply) => {
    const { userId } = req.params as { userId: string };
    const r = await changerRoleMembre(deps, espaceVerifie(req), userId, req.body, req);
    return r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  app.patch('/tenants/:tenantId/users/:userId/disabled', opts, async (req, reply) => {
    const { userId } = req.params as { userId: string };
    const r = await changerEtatMembre(deps, espaceVerifie(req), userId, req.body, req);
    return r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  app.delete('/tenants/:tenantId/users/:userId', opts, async (req, reply) => {
    const { userId } = req.params as { userId: string };
    const r = await retirerMembre(deps, espaceVerifie(req), userId, req);
    return r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  /**
   * Réinitialiser le second facteur d'un membre (téléphone perdu, codes épuisés) : il repassera par l'enrôlement
   * s'il est admin d'un espace qui l'exige, et se connectera sans code sinon. Le mot de passe de l'admin qui le fait
   * est redemandé (`motDePasseConfirme`).
   * 🔴 Refusé (409) si la personne a un compte dans un autre espace : le facteur appartient à l'identité, le retirer
   * d'ici l'affaiblirait chez un autre client ; ce cas passe par l'exploitation (`POST /ops/mfa/reinitialiser`).
   * Pas sur soi-même : une session volée ne doit pas pouvoir retirer le facteur de son porteur.
   */
  app.delete('/tenants/:tenantId/users/:userId/mfa', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { userId } = req.params as { userId: string };
    if (req.auth?.userId === userId) {
      return reply.code(400).send({ error: 'Vous ne pouvez pas réinitialiser votre propre double authentification.' });
    }
    // Un identifiant mal formé partirait dans un `where id = $1` sur une colonne `uuid` : 22P02, donc un 500.
    if (!estUuid(userId)) return reply.code(404).send({ error: 'Utilisateur inconnu.' });
    if (!(await motDePasseConfirme(req, reply))) return reply;
    const issue = await deps.mfa.reinitialiserDansEspace(tenant, userId, deps.opsEmails);
    if (issue === 'not_found') return reply.code(404).send({ error: 'Utilisateur inconnu.' });
    if (issue === 'compte_agence' || issue === 'acces_du_compte') return reply.code(409).send(corpsDuRefus(refusDuTenu(issue)));
    if (issue === 'autres_espaces') {
      return reply.code(409).send({
        error: 'Ce membre a aussi un compte dans un autre espace : sa double authentification se réinitialise par le support.',
      });
    }
    if (issue === 'exploitation') {
      return reply.code(409).send({ error: 'La double authentification de ce membre se réinitialise par le support.' });
    }
    await journal(tenant, req, 'mfa.reinitialise', { kind: 'user', id: userId });
    return reply.code(200).send({ id: userId, mfaReinitialise: true });
  });

  /**
   * Le nom de l'espace (`tenants.name`, affiché au choix de l'espace et dans /ops). Réservé aux admins par la garde
   * du groupe (`g.admin` au montage), comme toutes les écritures de Compte & équipe.
   */
  app.get('/tenants/:tenantId/nom', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const nom = await deps.users.getTenantName(tenant);
    if (nom === null) return reply.code(404).send({ error: 'espace inconnu' });
    return reply.code(200).send({ nom });
  });

  app.patch('/tenants/:tenantId/nom', opts, async (req, reply) => {
    const r = await renommerEspace({ users: deps.users, audit: deps.audit }, espaceVerifie(req), req.body, req);
    return r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send({ error: r.erreur });
  });

  /**
   * LE SECOND FACTEUR DES ADMINS, AU CHOIX DE L'ESPACE (migration 0230, décision de Julien du 2026-10-13). Réservé aux
   * admins par la garde du groupe, comme le nom de l'espace. Activé, chaque admin de l'espace sans facteur en pose un
   * à sa prochaine connexion par mot de passe (`facteurExigeSql`) ; les sessions déjà ouvertes vont à leur terme, et
   * une connexion Google n'en demande pas (choix de Julien du même jour). Désactivé, plus rien n'est imposé : qui a
   * un facteur continue de donner son code, et peut le retirer depuis Mon compte.
   */
  app.get('/tenants/:tenantId/second-facteur', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const exige = await deps.users.getSecondFacteurAdmins(tenant);
    if (exige === null) return reply.code(404).send({ error: 'espace inconnu' });
    return reply.code(200).send({ exigePourLesAdmins: exige });
  });

  app.put('/tenants/:tenantId/second-facteur', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const corps = secondFacteurSchema.safeParse(req.body ?? {});
    if (!corps.success) return reply.code(400).send({ error: 'exigePourLesAdmins (booléen) requis' });
    const exige = corps.data.exigePourLesAdmins;
    const avant = await deps.users.getSecondFacteurAdmins(tenant);
    if (avant === null) return reply.code(404).send({ error: 'espace inconnu' });
    // Rien n'a changé : ni écriture ni ligne de journal, qui est un registre de changements.
    if (avant === exige) return reply.code(200).send({ exigePourLesAdmins: exige });
    // Décocher affaiblit l'espace : le mot de passe d'abord. Cocher le renforce, et ne demande rien.
    if (!exige && !(await motDePasseConfirme(req, reply))) return reply;
    if (!(await deps.users.setSecondFacteurAdmins(tenant, exige))) return reply.code(404).send({ error: 'espace inconnu' });
    await journal(tenant, req, exige ? 'espace.second_facteur_exige' : 'espace.second_facteur_libre', { kind: 'tenant', id: tenant });
    return reply.code(200).send({ exigePourLesAdmins: exige });
  });
}
