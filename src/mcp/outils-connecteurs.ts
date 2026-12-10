import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { OutilMcp, ProprieteEntree } from './outils';
import { RefusOutil, familleDuRefus, texteObligatoire, valeurOuRefus } from './saisie';
import { ecriture, lecture, personneRequise, signataire } from './outils-agent';
import {
  connecteurHttp, creerSystemeHttp, eprouverSystemeHttp, modifierSystemeHttp, patchSchema, supprimerSystemeHttp, systemesHttp,
  type AgentSourcesRouteDeps,
} from '../http/agent-sources';
import type { Issue } from '../lib/issue';
import { MOTIF_PREFIXE_JETON, type SourceVue } from '../agent/sources';
import { preparerPatchSource } from '../agent/source-configuration';
import { estUuid } from '../http/scope';
import { proposer } from '../mise-en-ligne/mise-en-ligne';
import { boutonDuOui } from './outils-mise-en-ligne';
import { adresseEcran, LISTES } from './ecran';

/**
 * LES SYSTÈMES CONNECTÉS DES AGENTS DEPUIS CLAUDE (lot 1 du CSM virtuel, B10, livraison 4a, plan
 * `docs/superpowers/plans/2026-11-26-csm-lot1-i-reste-du-lot.md`). 🔴 Aucune logique propre : chaque outil passe par la
 * fonction de sa route (`src/http/agent-sources.ts`), sa trace d'audit comprise. Trois règles de plus, parce qu'un
 * connecteur est la sortie de l'espace vers un tiers, et que Claude lit des conversations de clients :
 *  1. 🔴 la clé ne passe jamais par Claude : aucun outil ne la prend (une clé proposée est refusée, `phraseCle`, jusque
 *     dans la connexion OAuth) ; un système se déclare sans elle, en brouillon, et la personne la colle sur la page
 *     Connecteurs API de la console, sous l'adresse vers laquelle elle partira, puis l'active (0331 : la base refuse un
 *     système actif sans sa clé) ;
 *  2. 🔴 l'adresse d'un système, et celle de son jeton OAuth, ne changent depuis Claude qu'au CLIC d'un administrateur
 *     (lot « parité du lot 1 », point 6, décision de Julien du 2026-12-05), sur la page de son oui qui nomme l'ancienne et
 *     la nouvelle, ce qui y partira et les agents qui s'en servent : une consigne glissée dans une conversation lue ne
 *     suffit pas à détourner la clé, ou les données que les agents y envoient. Le reste de la connexion OAuth (client_id,
 *     identifiant, scope, préfixe) change sur-le-champ, fusionné avec l'existant ;
 *  3. retirer la clé d'un système (passer en `none`) se fait dans la console : elle serait détruite sans retour.
 * Fonction `console`, comme leurs routes (le module n'est pas ouvert à la Free) : la Free n'a pas la page où la clé se
 * colle, et un système qu'elle déclarerait ne s'activerait jamais.
 */
export interface DepsConnecteursMcp {
  /** Les systèmes connectés : les MÊMES dépendances que leurs routes (`PgSourceStore`, l'épreuve, le journal d'audit). */
  systemesApi: AgentSourcesRouteDeps;
}

const SYSTEME_ID: ProprieteEntree = {
  type: 'string', format: 'uuid', minLength: 1, maxLength: 100, description: 'The connected system id (list_connector_systems).',
};
const LABEL: ProprieteEntree = { type: 'string', minLength: 1, maxLength: 80, description: 'Its name in the workspace, unique.' };
const BASE_URL: ProprieteEntree = {
  type: 'string', minLength: 1, maxLength: 500,
  description: 'The base address of its API, public and in HTTPS; each saved call adds its path to it. A later change goes '
    + 'through an administrator\'s click (update_connector_system).',
};
const AUTH: ProprieteEntree = {
  type: 'string', enum: ['none', 'bearer', 'header', 'oauth_password', 'oauth_client'],
  description: 'How it authenticates: none; bearer (an Authorization: Bearer key); header (the key in the header named by '
    + 'auth_header_name); oauth_password (a token asked with a username and a password); oauth_client (a token asked '
    + 'with a client_id and its client secret, the OAuth client credentials grant: Salesforce, Zoho CRM, Sellsy).',
};
const ENTETE: ProprieteEntree = {
  type: 'string', pattern: '^[A-Za-z0-9-]{1,64}$', description: 'For auth header: the header that carries the key (X-Api-Key).',
};
/** Les champs de la connexion OAuth qu'un outil accepte : jamais le mot de passe ni le secret du client. */
const CHAMPS_OAUTH = ['token_url', 'client_id', 'username', 'scope', 'prefix'] as const;
const CHAMPS_OAUTH_ENTREE: Record<string, ProprieteEntree> = {
    token_url: {
      type: 'string', minLength: 1, maxLength: 500,
      description: 'The address that gives the token, public and in HTTPS, sent as written: a parameter the system asks '
        + 'for goes in it (Zoho: ...?soid=ZohoCRM.<org id>).',
    },
    client_id: { type: 'string', minLength: 1, maxLength: 200, description: 'The client_id.' },
    username: { type: 'string', maxLength: 200, description: 'The username: required for oauth_password, none for oauth_client.' },
    scope: { type: 'string', maxLength: 200, description: 'The scope, when the system asks for one (Zoho does, Salesforce refuses one).' },
    prefix: {
      type: 'string', pattern: MOTIF_PREFIXE_JETON.source, maxLength: 40,
      description: 'The word before the token in the Authorization header, when the system wants another than Bearer '
        + '(Zoho: Zoho-oauthtoken). Absent: Bearer.',
    },
};
const OAUTH: ProprieteEntree = {
  type: 'object',
  description: 'For auth oauth_password or oauth_client: the connection, without its password or client secret (pasted on '
    + 'the console page, like a key). A later change of its token address goes through an administrator\'s click.',
  properties: CHAMPS_OAUTH_ENTREE,
  required: ['token_url', 'client_id'],
  additionalProperties: false,
};
/**
 * La connexion OAuth d'une modification (lot « parité du lot 1 », point 6) : ses champs donnés changent, les autres restent
 * (`oauthFusionne`). Aucun n'est requis : un scope seul se change seul.
 */
const OAUTH_MODIFIEE: ProprieteEntree = {
  type: 'object',
  description: 'The OAuth connection fields to change, without its password or client secret: only those given change, the '
    + 'others stay (prefix Bearer gets the default back). A new token_url goes through an administrator\'s click, like a new '
    + 'base_url; switching auth to an OAuth mode needs token_url and client_id here.',
  properties: CHAMPS_OAUTH_ENTREE,
  additionalProperties: false,
};

const page = (): string => adresseEcran(LISTES.connecteurs);

/** Une clé proposée à Claude : refusée, avec ce qu'il faut faire à la place. */
const PHRASE_CLE = 'une clé, un jeton, un mot de passe ou un secret de client ne passe jamais par Claude : la personne le '
  + 'colle sur la page Connecteurs API de la console (le système déplié, « Nouveau jeton », « Nouveau mot de passe » ou '
  + '« Nouveau secret client », puis « Enregistrer la clé », ou « Remplacer » si une clé l’était déjà)';
const phraseCle = (inconnues: readonly string[]): string | undefined =>
  (inconnues.some((k) => /secret|key|cle|token|jeton|password|mot_de_passe/i.test(k)) ? PHRASE_CLE : undefined);

/**
 * La connexion OAuth sous les noms de la route. 🔴 Un champ de plus (un `password`, un `client_secret`) est REFUSÉ, pas
 * jeté : le serveur ne vérifie que le premier niveau des arguments. Une forme fausse passe, et le schéma de la route la refuse.
 */
function oauthDeLaRoute(o: unknown): unknown {
  if (o === null || typeof o !== 'object' || Array.isArray(o)) return o;
  const c = new Map<string, unknown>(Object.entries(o));
  const inconnues = [...c.keys()].filter((k) => !(CHAMPS_OAUTH as readonly string[]).includes(k));
  if (inconnues.length > 0) {
    throw new RefusOutil(phraseCle(inconnues) ?? `oauth : champ(s) inconnu(s) : ${inconnues.join(', ')}`, 'invalid_args');
  }
  return Object.fromEntries([
    ['tokenUrl', c.get('token_url')], ['clientId', c.get('client_id')], ['username', c.get('username')], ['scope', c.get('scope')],
    ['prefixe', c.get('prefix')],
  ].filter(([, v]) => v !== undefined));
}

/** Le nom de chaque argument dans la route (`creationSchema`, `patchSchema`). */
const NOMS_DE_LA_ROUTE = {
  label: 'label', base_url: 'baseUrl', auth: 'authKind', auth_header_name: 'authHeaderName', oauth: 'oauth', status: 'status',
} as const;

/**
 * Les arguments PERMIS à cet outil, sous les noms de la route, seulement ceux qui sont donnés (B0d). 🔴 Ce qui n'est pas
 * permis ne part pas : jamais une clé, et jamais une adresse depuis `update_connector_system`.
 */
function corpsDeLaRoute(args: Record<string, unknown>, permis: ReadonlyArray<keyof typeof NOMS_DE_LA_ROUTE>): Record<string, unknown> {
  const corps: Record<string, unknown> = {};
  for (const champ of permis) {
    if (args[champ] !== undefined) corps[NOMS_DE_LA_ROUTE[champ]] = champ === 'oauth' ? oauthDeLaRoute(args.oauth) : args[champ];
  }
  return corps;
}

/**
 * La connexion OAuth d'une modification, fusionnée avec celle du système (lot « parité du lot 1 », point 6) : ses champs
 * donnés remplacent les siens, les autres restent. Sans cela, un objet partiel aurait effacé le scope ou l'identifiant
 * (la route remplace la connexion entière, et ses défauts valent « vide »).
 */
function oauthFusionne(actuel: SourceVue, donne: unknown): unknown {
  const lu = oauthDeLaRoute(donne);
  if (lu === null || typeof lu !== 'object' || Array.isArray(lu)) return lu;
  return { ...(actuel.oauth ?? {}), ...(lu as Record<string, unknown>) };
}

/** Un refus de la fonction de la route, avec la page où la personne règle ce que Claude ne fait pas (la clé, l'adresse). */
function ouRefus<T>(r: Issue<T>): T {
  if (r.ok) return r.valeur;
  throw new RefusOutil(r.erreur, familleDuRefus(r.statut), { action: page() });
}

/** Ce que Claude dit de la clé d'un système : rien à coller, ou la page et le geste exact de la personne. */
function cleDe(s: SourceVue): { a_coller: false } | { a_coller: true; page: string; consigne: string } {
  if (s.authKind === 'none' || s.aAuthentification) return { a_coller: false };
  const champ = s.authKind === 'oauth_password' ? '« Nouveau mot de passe »'
    : s.authKind === 'oauth_client' ? '« Nouveau secret client »'
      : s.authKind === 'bearer' ? '« Nouveau jeton »' : '« Nouveau secret pour l’en-tête »';
  return {
    a_coller: true, page: page(),
    consigne: `Écris ce lien EN ENTIER à la personne, seul sur sa ligne : ${page()} . Sur la page Connecteurs API, elle clique le `
      + `système « ${s.label} » pour le déplier, vérifie l'adresse affichée sous le champ (c'est là que la clé partira), colle `
      + `sa clé dans ${champ} et clique « Enregistrer la clé » (le bouton ne dit « Remplacer » qu'une fois une clé enregistrée). `
      + 'Relis-la ensuite (list_connector_systems, aAuthentification), puis active toi-même le système s’il est en brouillon '
      + '(update_connector_system, status active) : aucun agent ne l’appelle avant. Un système désactivé ne se réactive qu’à '
      + 'sa demande. La clé ne passe jamais par Claude.',
  };
}

export const OUTILS_CONNECTEURS: OutilMcp[] = [
  {
    ...ficheOutilMcp('list_connector_systems'),
    fonction: 'console',
    description: 'The systems the AI agents of the workspace call (a CRM, an ERP, a booking tool), as the API connectors page '
      + 'shows them: base address, authentication mode, whether its key is stored (aAuthentification), status (draft, '
      + 'active, disabled), the last test, the active tools that depend on it. A key is never read back.',
    annotations: lecture('List the connected systems'),
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps, tenantId) {
      return { systemes: await systemesHttp(deps.systemesApi, tenantId) };
    },
  },
  {
    ...ficheOutilMcp('create_connector_system'),
    fonction: 'console',
    description: 'Declares a system that AI agents will call (its API): its name, its base address, how it authenticates. '
      + 'Its key never goes through Claude: the system is created as a draft, and when its mode needs a key the result '
      + 'gives the console page and the exact gesture of the person, who checks the address shown there and pastes the key, '
      + 'then activates the system. No agent calls it before. A later change of its address, or of its token address, goes '
      + 'through an administrator\'s click (update_connector_system). test_connector_system then checks that it answers.',
    annotations: ecriture('Declare a connected system', false, false),
    entree: {
      type: 'object',
      properties: { label: LABEL, base_url: BASE_URL, auth: AUTH, auth_header_name: ENTETE, oauth: OAUTH },
      required: ['label', 'base_url', 'auth'],
      additionalProperties: false,
    },
    phraseClesInconnues: phraseCle,
    ecran: () => LISTES.connecteurs,
    async executer(deps, tenantId, args, personne) {
      const userId = signataire(personne);
      const corps = corpsDeLaRoute(args, ['label', 'base_url', 'auth', 'auth_header_name', 'oauth']);
      const systeme = ouRefus(await creerSystemeHttp(deps.systemesApi, tenantId, corps, { auth: { userId } }));
      return { systeme, cle: cleDe(systeme) };
    },
  },
  {
    ...ficheOutilMcp('update_connector_system'),
    fonction: 'console',
    description: 'Changes a connected system, as the API connectors page does. Only the fields provided change, what is '
      + 'omitted is not touched (auth_header_name null removes it; in oauth, only the fields given change). status active '
      + 'puts it into service, refused while its key is missing (the person pastes it on the console page first); disabled '
      + 'stops it. 🔴 A new address, base_url or oauth.token_url (where its key, token or secret, and the data its tools send, '
      + 'will go), is not written here: the tool prepares the whole change for an administrator\'s click and returns its '
      + 'summary (recapitulatif) and go_live, the button of its yes: the link of the console page that shows the old and the '
      + 'new address, what will be sent there and the agents that use the system (Claude cannot click); get_go_live with '
      + 'go_live_id then tells what was done. auth none on a system that holds a key is refused (the key would be deleted: '
      + 'done in the console). Its key never goes through Claude.',
    // Un changement d'adresse prépare un nouveau oui à chaque appel : pas idempotente.
    annotations: ecriture('Update a connected system', false, false),
    entree: {
      type: 'object',
      properties: {
        system_id: SYSTEME_ID, label: LABEL,
        base_url: {
          ...BASE_URL,
          description: 'A new base address, public and in HTTPS: prepared for an administrator\'s click, never written directly.',
        },
        auth: AUTH,
        auth_header_name: { ...ENTETE, type: ['string', 'null'], description: 'For auth header: the header that carries the key; null removes it.' },
        oauth: OAUTH_MODIFIEE,
        status: { type: 'string', enum: ['draft', 'active', 'disabled'], description: 'active puts it into service (its key is required), disabled stops it.' },
      },
      required: ['system_id'],
      additionalProperties: false,
    },
    phraseClesInconnues: phraseCle,
    ecran: () => LISTES.connecteurs,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const id = texteObligatoire(args, 'system_id', 100);
      const corps = corpsDeLaRoute(args, ['label', 'base_url', 'auth', 'auth_header_name', 'status']);
      const actuel = estUuid(id) ? await connecteurHttp(deps.systemesApi, tenantId, id) : null;
      if (!actuel) throw new RefusOutil('système introuvable dans cet espace (list_connector_systems)', 'not_found', { action: page() });
      if (args.oauth !== undefined) corps.oauth = oauthFusionne(actuel, args.oauth);
      if (Object.keys(corps).length === 0) {
        throw new RefusOutil('rien à changer : label, base_url, auth, auth_header_name, oauth ou status', 'invalid_args');
      }
      // 🔴 Une adresse qui change (la sienne, ou celle de son jeton) : le changement ENTIER au oui d'un administrateur, jamais
      // directement. Jugé par la MÊME règle que la page du oui (`preparerPatchSource`) ; un corps invalide passe par la route,
      // qui le refuse sans rien écrire.
      const lu = patchSchema.safeParse(corps);
      const prep = lu.success ? preparerPatchSource(actuel, lu.data) : null;
      if (prep !== null && prep.ok && (prep.adresseChangee || prep.adresseDuJetonChangee)) {
        const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, p, [{ type: 'configuration_connecteur', systeme: id, changements: corps }]));
        return { system_id: id, recapitulatif: oui.recapitulatif, go_live: boutonDuOui(oui) };
      }
      // 🔴 Et la route le rejuge sur ce qu'elle relit (`adresseGardee`) : une adresse ne s'écrit jamais ici, même en course.
      const systeme = ouRefus(await modifierSystemeHttp(
        deps.systemesApi, tenantId, id, corps, { auth: { userId: p.userId } }, { cleGardee: true, adresseGardee: true },
      ));
      return { systeme, cle: cleDe(systeme) };
    },
  },
  {
    ...ficheOutilMcp('delete_connector_system'),
    fonction: 'console',
    description: 'Deletes a connected system, for good, with its key. Refused while active tools of an agent depend on it '
      + '(disable them first) or while calls are saved on it (delete them first, on the API connectors page).',
    annotations: ecriture('Delete a connected system', true, false),
    entree: { type: 'object', properties: { system_id: SYSTEME_ID }, required: ['system_id'], additionalProperties: false },
    ecran: () => LISTES.connecteurs,
    async executer(deps, tenantId, args, personne) {
      const userId = signataire(personne);
      return ouRefus(await supprimerSystemeHttp(deps.systemesApi, tenantId, texteObligatoire(args, 'system_id', 100), { auth: { userId } }));
    },
  },
  {
    ...ficheOutilMcp('test_connector_system'),
    fonction: 'console',
    description: 'Tests a connected system for real, as the Test button of the page: a GET on its address followed by path '
      + '(/ by default), with its key, and the result written on the system (ok, HTTP status, error). Nothing of its answer '
      + 'is returned. A system that does not answer is a result, not a failure of the tool; a system whose key is not '
      + 'pasted yet is not called, and the result says so.',
    annotations: ecriture('Test a connected system', true, true),
    entree: {
      type: 'object',
      properties: {
        system_id: SYSTEME_ID,
        path: { type: 'string', minLength: 1, maxLength: 500, description: 'The path to call under its address, / by default.' },
      },
      required: ['system_id'],
      additionalProperties: false,
    },
    ecran: () => LISTES.connecteurs,
    async executer(deps, tenantId, args, personne) {
      signataire(personne);
      const id = texteObligatoire(args, 'system_id', 100);
      return ouRefus(await eprouverSystemeHttp(deps.systemesApi, tenantId, id, args.path === undefined ? {} : { chemin: args.path }));
    },
  },
];
