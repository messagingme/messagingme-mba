import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import { LANGUES, estLangue } from '../../web/lib/partage/langues';
import type { OutilMcp } from './outils';
import { RefusOutil, booleen, entierBorne, valeurOuRefus } from './saisie';
import { ecriture, lecture, personneRequise, signataire } from './outils-agent';
import { estUuid } from '../http/scope';
import type { ApiKeyRow } from '../auth/api-key-store.pg';
import type { AutorisationListee } from '../oauth/store.pg';
import { clientDeLAutorisation } from '../oauth/clients';
import { preferencesEmails, reglerPreferencesEmails, type DepotEmailsMoi } from '../http/emails-moi';
import { renommerEspace, type UsersRouteDeps } from '../http/users';
import { FILTRE_JOURNAL_MAX, lireJournalAudit, type ContactsRouteDeps } from '../http/contacts';
import type { AuditSink } from '../audit/journal';
import { NOM_ESPACE_MAX } from '../user/nom-espace';
import type { DepsEquipeMcp } from './outils-equipe';
import type { DepsGestesNumeroMcp } from './outils-numero-gestes';
import { proposer } from '../mise-en-ligne/mise-en-ligne';
import { boutonDuOui } from './outils-mise-en-ligne';
import { adresseEcran, LISTES } from './ecran';

/**
 * LE COMPTE DEPUIS CLAUDE (lot 1 du CSM virtuel, B10, livraison 6b) : les clés d'API et les applications autorisées
 * (lire, et révoquer au oui d'un admin : une intégration s'arrête, rien ne la rattrape), les préférences d'e-mails de la
 * personne connectée, et le nom de l'espace. Les MÊMES dépôts et les MÊMES règles que les pages Clés d'API, Applications
 * autorisées, Mon compte et Compte & équipe (`renommerEspace`, `reglerPreferencesEmails`). Chaque outil est réservé à une
 * personne : la console les réserve à un administrateur (une connexion de Claude en est un), et les préférences
 * appartiennent à la personne. 🔴 Le journal d'audit aussi (B10, livraison 7f-1, rouge de la relecture) : ses détails
 * gardent l'adresse entière d'un webhook sortant (`evenements.adresse_creee`, le jeton d'un Make ou d'un Zapier est dans
 * son chemin), les clés d'API et leurs droits, les applications autorisées, les refus de connexion et de second facteur
 * des administrateurs, les adresses d'anciens membres et des exploitants : ce que `list_webhook_endpoints`,
 * `list_api_keys` et `list_authorized_apps` réservent à une personne. Le lire avec une clé contournerait ces trois-là.
 */
export interface DepsCompteMcp {
  /** Les clés de l'espace, le MÊME dépôt que la page Clés d'API (`PgApiKeyStore`, passé entier). */
  cles: { listByTenant(tenantId: string): Promise<ApiKeyRow[]> };
  /** Les applications autorisées, le MÊME dépôt que la page Applications autorisées (`PgOauthStore`, passé entier). */
  autorisations: { lister(tenantId: string): Promise<AutorisationListee[]> };
  /** Les préférences d'e-mails, le MÊME dépôt que la page Mon compte (`PgEmailsProduitStore`, passé entier). */
  emails: DepotEmailsMoi;
  /** Le nom de l'espace, le MÊME dépôt et le MÊME journal que Compte & équipe. */
  espace: { users: Pick<UsersRouteDeps['users'], 'getTenantName' | 'setTenantName'>; audit: AuditSink };
  /** L'équipe (B10, livraison 6c) : le MÊME dépôt et le MÊME journal que Compte & équipe, pour ses écritures directes. */
  equipe: DepsEquipeMcp;
  /** Le numéro (B10, livraison 6d) : ce que sa déconnexion coupera, la MÊME lecture que la confirmation de l'Accueil. */
  numero: DepsGestesNumeroMcp;
  /** Le journal d'audit (B10, livraison 7f-1) : le MÊME dépôt que Sécurité > Audit trails (`PgAuditStore`, passé entier). */
  journal: ContactsRouteDeps['journal'];
}

/** Un identifiant attendu en uuid : mal formé, refusé avant toute lecture (`22P02` sinon). */
function identifiant(args: Record<string, unknown>, cle: string): string {
  const v = args[cle];
  if (typeof v !== 'string' || !estUuid(v)) throw new RefusOutil(`paramètre « ${cle} » : un identifiant est attendu`, 'invalid_args');
  return v;
}

const QUE_PREPARE = 'Nothing changes before an administrator clicks the button of go_live in the console (Claude cannot '
  + 'click it): show the summary, then give the link. Returns the summary and go_live.';

/** Ce que la marque d'un nom d'application veut dire, dit pareil par les deux lectures. */
const MARQUE = 'marque says how its name is known: epingle, a client Messaging Me knows (Claude, Claude Code); domaine, '
  + 'a name proven by the domain of its identity page; declaree, a name the application gave itself and nobody verified '
  + '(a registered client can call itself Claude Code), which the console shows as unverified. hote: where it receives '
  + 'its code, if it is not a known client.';

/** Les préférences dans les noms des paramètres de `set_email_preferences` : la lecture et l'écriture parlent pareil. */
function prefsDeLOutil(p: { langue: string; commerciaux: boolean; transferts: boolean }) {
  return { language: p.langue, information_emails: p.commerciaux, team_alerts: p.transferts };
}

/** L'identité de la personne connectée dans l'espace : ses préférences d'e-mails sont les siennes, dans tous ses espaces. */
async function identiteDe(deps: DepsCompteMcp, tenantId: string, userId: string): Promise<string> {
  const id = await deps.emails.identiteDuCompte(tenantId, userId);
  if (id === null) throw new RefusOutil('compte sans identité', 'not_found');
  return id;
}

/**
 * Un filtre facultatif du journal d'audit : un texte de `FILTRE_JOURNAL_MAX` caractères au plus une fois nettoyé, refusé
 * au-delà (la route, elle, le coupe). Vide, il ne filtre pas, comme sur l'écran (`lireJournalAudit`).
 */
function filtreDuJournal(args: Record<string, unknown>, cle: string): string | undefined {
  const v = args[cle];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string' || v.trim().length > FILTRE_JOURNAL_MAX) {
    throw new RefusOutil(`paramètre « ${cle} » : un texte de ${FILTRE_JOURNAL_MAX} caractères au plus`, 'invalid_args');
  }
  return v;
}

/**
 * Une liste du détail d'une entrée au-delà de laquelle l'outil n'en rend que le nombre : `contacts.remplaces` peut nommer
 * cinq mille fiches, que le budget d'un client MCP ne tient pas (relecture de 7f-1).
 */
const LISTE_DU_DETAIL_MAX = 20;

/** Le détail d'une entrée, chaque liste de plus de `LISTE_DU_DETAIL_MAX` valeurs remplacée par son nombre. */
function detailBorne(detail: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(detail).map(([cle, v]) => [cle, Array.isArray(v) && v.length > LISTE_DU_DETAIL_MAX ? v.length : v]));
}

export const OUTILS_COMPTE: OutilMcp[] = [
  {
    ...ficheOutilMcp('list_api_keys'),
    fonction: null,
    description:
      'The API keys of the workspace, as the console API keys page lists them, most recent first: name, scopes, creation '
      + 'and last use, revoked_at (null while the key works), and the connected application that created it with '
      + 'create_api_key, if one did (application: nom, marque, hote; ' + MARQUE + ') A key itself is never shown again '
      + 'after its creation. revoke_api_key prepares revoking one.',
    annotations: lecture('Read the API keys'),
    entree: { type: 'object', properties: {} },
    async executer(deps, tenantId, _args, personne) {
      signataire(personne);
      const cles = await deps.compte.cles.listByTenant(tenantId);
      return {
        cles: cles.map((k) => ({
          id: k.id, name: k.name, scopes: k.scopes, created_at: k.createdAt, last_used_at: k.lastUsedAt, revoked_at: k.revokedAt,
          application: k.application ? { nom: k.application.nom, marque: k.application.marque, hote: k.application.hote } : null,
        })),
      };
    },
  },
  {
    ...ficheOutilMcp('revoke_api_key'),
    fonction: null,
    description:
      'Prepares revoking an API key of the workspace (its id: list_api_keys), as the console API keys page does: at the '
      + 'click, the application that uses it can no longer call the API, and a revoked key is never restored (a new one '
      + 'is created, create_api_key or the console, and put in that application). ' + QUE_PREPARE,
    annotations: ecriture('Prepare revoking an API key', false, false),
    entree: {
      type: 'object',
      properties: { key_id: { type: 'string', format: 'uuid', minLength: 1, maxLength: 100, description: 'The key id (list_api_keys).' } },
      required: ['key_id'],
    },
    ecran: () => LISTES.cles,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const cle = identifiant(args, 'key_id');
      const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, p, [{ type: 'revocation_cle', cle }]));
      return { key_id: cle, recapitulatif: oui.recapitulatif, go_live: boutonDuOui(oui) };
    },
  },
  {
    ...ficheOutilMcp('list_authorized_apps'),
    fonction: null,
    description:
      'The applications authorized to act in the workspace, as the console Authorized applications page lists them: each '
      + 'with its id, its name (client), marque and hote (' + MARQUE + '), who authorized it and when, its last use, its scopes, '
      + 'whether its access still lives (connectee: false for an application that ended its access but whose creations '
      + 'still live), what it created that still lives (API keys, webhook addresses), and courante: true for the '
      + 'connection Claude uses now. revoke_authorized_app prepares revoking one.',
    annotations: lecture('Read the authorized applications'),
    entree: { type: 'object', properties: {} },
    async executer(deps, tenantId, _args, personne) {
      const p = personneRequise(personne);
      const liste = await deps.compte.autorisations.lister(tenantId);
      return {
        applications: liste.map((a) => {
          const c = clientDeLAutorisation(a);
          return {
            id: a.id, client: c.nom, marque: c.marque, hote: c.hote, autorisee_par: a.nom ?? a.email, autorisee_le: a.creeLe,
            dernier_usage_le: a.dernierUsageLe, scopes: a.scopes, connectee: a.connectee,
            creations: { cles: a.creations.cles, adresses: a.creations.adresses },
            courante: a.id === p.autorisationId,
          };
        }),
      };
    },
  },
  {
    ...ficheOutilMcp('revoke_authorized_app'),
    fonction: null,
    description:
      'Prepares revoking an application authorized in the workspace (its id: list_authorized_apps), as the console '
      + 'Authorized applications page does: at the click, its next call is refused and it must ask for a new authorization, '
      + 'and what it created is cut with it (its API keys, its webhook addresses). Revoking the connection Claude uses '
      + 'now (courante) cuts Claude off: it must then be reconnected. ' + QUE_PREPARE,
    annotations: ecriture('Prepare revoking an authorized application', false, false),
    entree: {
      type: 'object',
      properties: {
        authorization_id: { type: 'string', format: 'uuid', minLength: 1, maxLength: 100, description: 'The application id (list_authorized_apps).' },
      },
      required: ['authorization_id'],
    },
    // La liste des applications autorisées vit sur la page des clés d'API.
    ecran: () => LISTES.cles,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const autorisation = identifiant(args, 'authorization_id');
      const courante = autorisation === p.autorisationId;
      const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, p, [{ type: 'revocation_application', autorisation, courante }]));
      return { authorization_id: autorisation, courante, recapitulatif: oui.recapitulatif, go_live: boutonDuOui(oui) };
    },
  },
  {
    ...ficheOutilMcp('get_email_preferences'),
    fonction: null,
    description:
      'The e-mail preferences of the person connected, as their My account page shows them; they are the person\'s, in '
      + 'every workspace of their address: the language of the e-mails (language: fr, en, es, pt, de, it or tr), the information e-mails '
      + '(information_emails: welcome, tips, recap, offers) and the e-mails warning that a conversation waits for the team '
      + '(team_alerts). The service e-mails (security, invoices) are always sent.',
    annotations: lecture('Read my e-mail preferences'),
    entree: { type: 'object', properties: {} },
    async executer(deps, tenantId, _args, personne) {
      const p = personneRequise(personne);
      const prefs = await preferencesEmails(deps.compte.emails, await identiteDe(deps.compte, tenantId, p.userId));
      if (prefs === null) throw new RefusOutil('compte sans identité', 'not_found');
      return prefsDeLOutil(prefs);
    },
  },
  {
    ...ficheOutilMcp('set_email_preferences'),
    fonction: null,
    description:
      'Sets the e-mail preferences of the person connected, as their My account page does (they are the person\'s, in '
      + 'every workspace of their address): language (fr, en, es, pt, de, it or tr), information_emails (false stops the welcome, tips, '
      + 'recap and offers e-mails; receiving them again is a consent the person gives on their My account page, never '
      + 'from here) and team_alerts (the e-mails warning that a conversation waits for the team), each optional, at least '
      + 'one given; what is omitted stays. Returns the preferences read again.',
    annotations: ecriture('Set my e-mail preferences', true, false),
    ecran: () => LISTES.compte,
    entree: {
      type: 'object',
      properties: {
        language: { type: 'string', enum: [...LANGUES], description: 'The language of the e-mails; pt is Brazilian Portuguese.' },
        information_emails: { type: 'boolean', enum: [false], description: 'false stops the information e-mails; receiving them again is done by the person on their My account page.' },
        team_alerts: { type: 'boolean', description: 'true receives the e-mails warning that a conversation waits for the team.' },
      },
    },
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      // Les refus dans les noms de l'outil, avant la règle de la page Mon compte, qui parle les siens.
      if (args.language !== undefined && !estLangue(args.language)) {
        throw new RefusOutil(`language : ${LANGUES.join(', ')}`, 'invalid_args');
      }
      const commerciaux = booleen(args, 'information_emails');
      const transferts = booleen(args, 'team_alerts');
      // 🔴 Recevoir de nouveau les e-mails d'information est un consentement : la personne le donne sur sa page Mon
      // compte, jamais par Claude, qu'une consigne glissée dans un message lu pourrait y pousser. Les couper, oui.
      if (commerciaux === true) {
        throw new RefusOutil('information_emails : false seulement. Recevoir de nouveau les e-mails d’information est un '
          + 'consentement, que la personne donne sur sa page Mon compte.', 'invalid_args', { action: adresseEcran(LISTES.compte) });
      }
      const corps = {
        ...(args.language === undefined ? {} : { langue: args.language }),
        ...(commerciaux === undefined ? {} : { commerciaux }),
        ...(transferts === undefined ? {} : { transferts }),
      };
      if (Object.keys(corps).length === 0) throw new RefusOutil('donnez au moins language, information_emails ou team_alerts', 'invalid_args');
      return prefsDeLOutil(valeurOuRefus(await reglerPreferencesEmails(deps.compte.emails, await identiteDe(deps.compte, tenantId, p.userId), corps)));
    },
  },
  {
    ...ficheOutilMcp('rename_workspace'),
    fonction: null,
    description:
      'Renames the workspace, as the console Account & team page does: the name shown in the console, in its e-mails and '
      + `in the invitations. 1 to ${NOM_ESPACE_MAX} characters, with at least one letter or digit, without control or `
      + 'invisible characters. The same name again changes nothing. Returns the name.',
    annotations: ecriture('Rename the workspace', true, false),
    ecran: () => LISTES.equipe,
    entree: {
      type: 'object',
      properties: { name: { type: 'string', minLength: 1, maxLength: NOM_ESPACE_MAX, pattern: '\\S', description: 'The new name of the workspace, with at least one letter or digit.' } },
      required: ['name'],
    },
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      return valeurOuRefus(await renommerEspace(deps.compte.espace, tenantId, { nom: args.name }, { auth: { userId: p.userId } }));
    },
  },
  {
    ...ficheOutilMcp('get_audit_log'),
    // La fonction effective de `GET /audit` : le centre de Sécurité, ouvert aux offres qui ont la console.
    fonction: 'console',
    description:
      'The audit log of the workspace, most recent first, as the console Security > Audit trails page shows it: who did '
      + 'what and when. Each entry: its time (at), the address of the member who acted (actorEmail; null for the system or '
      + 'an API key), the action (contact.purged, mcp.ecriture...), the kind and id of its target, the channel it came '
      + 'through (canal: console, api, mcp, ops for Messaging Me, systeme; null on entries written before it was recorded), and '
      + 'its details, which '
      + `never hold a contact's phone number or name; a list of more than ${LISTE_DU_DETAIL_MAX} values in the details is `
      + 'replaced by its count. limit: the 50 most recent by default, 100 at most; narrow with target_id (a contact id or '
      + 'another target), q (text searched in the action, the address and the target id), actor (part of the address of '
      + 'who acted) or telephone (the entries about the contacts whose number contains it; a contact erased since is no '
      + 'longer found by its number).',
    annotations: lecture('Read the audit log'),
    entree: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'How many entries, most recent first (1 to 100, default 50).' },
        target_id: { type: 'string', maxLength: FILTRE_JOURNAL_MAX, description: 'The id of a target: a contact (get_contact), a campaign, a key...' },
        q: { type: 'string', maxLength: FILTRE_JOURNAL_MAX, description: 'Text searched in the action, the address of who acted and the target id.' },
        actor: { type: 'string', maxLength: FILTRE_JOURNAL_MAX, description: 'Part of the address of the member who acted.' },
        telephone: { type: 'string', maxLength: FILTRE_JOURNAL_MAX, description: 'A number, or part of it: the entries about the contacts it designates.' },
      },
      additionalProperties: false,
    },
    async executer(deps, tenantId, args, personne) {
      signataire(personne);
      const entries = await lireJournalAudit(deps.compte.journal, tenantId, {
        limit: entierBorne(args, 'limit', 50, 1, 100),
        targetId: filtreDuJournal(args, 'target_id'),
        q: filtreDuJournal(args, 'q'),
        acteur: filtreDuJournal(args, 'actor'),
        telephone: filtreDuJournal(args, 'telephone'),
      });
      // Le canal part, l'adresse IP et le navigateur restent à l'écran de la console (lot J2) : la réponse d'un outil
      // part chez le fournisseur du modèle, et l'IP d'un membre de l'équipe est une donnée personnelle dont Claude n'a pas
      // besoin pour dire qui a fait quoi.
      return {
        entries: entries.map(({ ip: _ip, agentUtilisateur: _agent, ...e }) => ({ ...e, detail: detailBorne(e.detail) })),
      };
    },
  },
];
