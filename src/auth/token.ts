import { SignJWT, errors, jwtVerify } from 'jose';
import { z } from 'zod';
import { nomDIa } from '../../web/lib/partage/nom-ia';
import { MODES_NUMERO } from '../../web/lib/partage/parcours-numero';

export interface Session {
  userId: string;
  tenantId: string;
  role: string;
  /**
   * 🔴 Session d'emprunt, émise depuis `/ops` pour entrer dans l'espace d'un client : aucune écriture permise
   * (garde globale), état du porteur non relu en base (il n'a pas de compte ici), rien marqué comme lu.
   * Absent = session normale ; le champ n'existe que sur un jeton émis par `/ops`, sous une session d'exploitation.
   */
  impersonated?: true;
  /** L'adresse de l'exploitant qui observe. N'existe que sur une session d'emprunt : c'est elle qui dit qui regardait. */
  observateur?: string;
  /**
   * Posé par la seule garde `adminOuLien` quand l'autorité vient du lien de connexion du numéro (lot 3c), jamais par
   * un jeton : une trace d'audit dit ainsi que l'écriture vient du lien que Claude Code a donné.
   */
  viaLien?: true;
  /** Posé par `adminOuLien` avec `viaLien` quand le lien est celui de la filière application (2026-10-22). */
  filiere?: 'application';
  /** Posé par `adminOuLien` avec `viaLien` : le jeton qui prolonge ce lien (`prolongerLienNumero`), à rendre à sa page. */
  lienProlonge?: string;
  /**
   * L'instant d'émission (`iat`, en secondes), rendu par `verifySession` et jamais signé à partir de ce champ : la garde
   * le compare à l'époque des sessions de l'identité (`identities.sessions_depuis`, migration 0277).
   */
  emisLe?: number;
}

function key(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

/**
 * Signe un JWT de session HS256 (sub = userId, claims tenantId + role).
 * `expiresIn` : une durée (`'12h'`), ou un INSTANT absolu en secondes depuis l'epoch, celui d'une session qu'on
 * remplace (le changement d'espace, `src/http/espaces.ts`) : la remplaçante ne vit pas plus longtemps que sa preuve.
 */
export async function signSession(s: Session, secret: string, expiresIn: string | number = '12h'): Promise<string> {
  const emprunt = s.impersonated ? { impersonated: true, ...(s.observateur ? { observateur: s.observateur } : {}) } : {};
  return new SignJWT({ tenantId: s.tenantId, role: s.role, ...emprunt })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(s.userId)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(key(secret));
}

/** Vérifie un JWT de session. Retourne la session ou null (invalide/expiré/malformé). */
export async function verifySession(token: string, secret: string): Promise<Session | null> {
  try {
    const { payload } = await jwtVerify(token, key(secret), { algorithms: ['HS256'] });
    if (typeof payload.sub !== 'string' || typeof payload.tenantId !== 'string' || typeof payload.role !== 'string') {
      return null;
    }
    // 🔴 Un jeton qui porte un `kind` n'est jamais une session (choix d'espace, second facteur, enrôlement, exploitation) :
    // ils n'ont ni `tenantId` ni `role` à la racine, et ce test tient le jour où quelqu'un les y ajouterait.
    if (payload.kind !== undefined) return null;
    // `=== true` strict : un emprunt ne se déduit jamais d'une valeur approximative.
    const emprunt = payload.impersonated === true
      ? { impersonated: true as const, ...(typeof payload.observateur === 'string' ? { observateur: payload.observateur } : {}) }
      : {};
    const emisLe = typeof payload.iat === 'number' ? { emisLe: payload.iat } : {};
    return { userId: payload.sub, tenantId: payload.tenantId, role: payload.role, ...emprunt, ...emisLe };
  } catch {
    return null;
  }
}

/**
 * L'échéance d'un jeton de session (`exp`, en secondes depuis l'epoch), signature vérifiée. `null` si le jeton est
 * invalide, expiré, ou porte un `kind` (ce n'est pas une session). Sert au changement d'espace, dont la session neuve
 * garde cette échéance.
 */
export async function echeanceSession(token: string, secret: string): Promise<number | null> {
  try {
    const { payload } = await jwtVerify(token, key(secret), { algorithms: ['HS256'] });
    return payload.kind === undefined && typeof payload.exp === 'number' ? payload.exp : null;
  } catch {
    return null;
  }
}

/**
 * Jeton de choix d'espace : le temps intermédiaire d'une connexion quand une adresse ouvre plusieurs espaces.
 * Ce n'est pas une session : sans `tenantId` ni `role` à la racine, `verifySession` le rejette. 🔴 Il porte
 * la liste signée des espaces autorisés, sans laquelle un jeton légitime ouvrirait n'importe quel espace. Il
 * vit 5 minutes.
 */
export interface ChoiceToken {
  email: string;
  comptes: Array<{ userId: string; tenantId: string; role: string }>;
  /**
   * Comment l'adresse a été prouvée avant le choix, et si le second facteur a été passé : la ligne `connexion.reussie`
   * écrite au choix les reprend (lot J2 du journal d'audit). Facultatifs : un jeton signé par le code d'avant n'en a pas,
   * et sa ligne dit alors `choix_espace`.
   */
  methode?: 'mot_de_passe' | 'google';
  secondFacteur?: true;
  /** L'émission (`iat`), rendue par la vérification : un choix d'avant l'époque des sessions n'ouvre plus rien. */
  emisLe?: number;
}

export async function signChoice(c: ChoiceToken, secret: string, expiresIn = '5m'): Promise<string> {
  return new SignJWT({
    kind: 'choice', email: c.email, comptes: c.comptes,
    ...(c.methode ? { methode: c.methode } : {}), ...(c.secondFacteur ? { secondFacteur: true } : {}),
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(key(secret));
}

/** Vérifie un jeton de choix. `null` si invalide, expiré, ou si ce n'est pas un jeton de choix. */
export async function verifyChoice(token: string, secret: string): Promise<ChoiceToken | null> {
  try {
    const { payload } = await jwtVerify(token, key(secret), { algorithms: ['HS256'] });
    // `kind` vérifié : un jeton de session ne sert pas de jeton de choix, ni l'inverse.
    if (payload.kind !== 'choice' || typeof payload.email !== 'string' || !Array.isArray(payload.comptes)) return null;
    const comptes = payload.comptes.filter(
      (c): c is { userId: string; tenantId: string; role: string } =>
        !!c && typeof c === 'object'
        && typeof (c as { userId?: unknown }).userId === 'string'
        && typeof (c as { tenantId?: unknown }).tenantId === 'string'
        && typeof (c as { role?: unknown }).role === 'string',
    );
    if (comptes.length === 0) return null;
    const methode = payload.methode === 'mot_de_passe' || payload.methode === 'google' ? payload.methode : undefined;
    return {
      email: payload.email, comptes, ...(typeof payload.iat === 'number' ? { emisLe: payload.iat } : {}),
      ...(methode ? { methode } : {}), ...(payload.secondFacteur === true ? { secondFacteur: true as const } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Les deux étapes d'une connexion qui attend le second facteur : `mfa` (un facteur actif, il faut son code)
 * et `enrolement` (admin sans facteur, qui doit en poser un avant d'entrer). Pas des sessions, comme le jeton
 * de choix : ils portent la liste signée des comptes, la suite prévue de la connexion, et rien ne s'ouvre
 * avant le code. 🔴 Un `kind` par étape, chaque vérification refusant l'autre : un jeton d'enrôlement présenté
 * à la place d'un jeton de code permettrait de remplacer un facteur actif, donc de le contourner.
 */
export interface EtapeConnexion {
  identityId: string;
  email: string;
  /**
   * Les comptes que le mot de passe ouvre. Pas les noms d'espaces : le jeton se lit en base64, et le seul mot de
   * passe ne doit pas révéler chez qui il ouvre avant le second facteur. Les noms se relisent après le code.
   */
  comptes: Array<{ userId: string; tenantId: string; role: string }>;
  /**
   * Une connexion à l'exploitation : au bout du second facteur, une session d'exploitation et jamais une session
   * d'espace. Signé avec le reste : un jeton d'étape ordinaire ne devient pas une entrée dans `/ops`, ni l'inverse.
   */
  ops?: true;
  /** L'émission (`iat`), rendue par la vérification : une étape d'avant l'époque des sessions n'ouvre plus rien. */
  emisLe?: number;
}

type KindEtape = 'mfa' | 'enrolement';

async function signEtape(kind: KindEtape, e: EtapeConnexion, secret: string, expiresIn: string): Promise<string> {
  return new SignJWT({ kind, identityId: e.identityId, email: e.email, comptes: e.comptes, ...(e.ops ? { ops: true } : {}) })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(key(secret));
}

async function verifyEtape(kind: KindEtape, token: string, secret: string): Promise<EtapeConnexion | null> {
  try {
    const { payload } = await jwtVerify(token, key(secret), { algorithms: ['HS256'] });
    if (payload.kind !== kind || typeof payload.identityId !== 'string' || typeof payload.email !== 'string' || !Array.isArray(payload.comptes)) {
      return null;
    }
    const comptes = payload.comptes.filter(
      (c): c is EtapeConnexion['comptes'][number] =>
        !!c && typeof c === 'object'
        && typeof (c as { userId?: unknown }).userId === 'string'
        && typeof (c as { tenantId?: unknown }).tenantId === 'string'
        && typeof (c as { role?: unknown }).role === 'string',
    ).map((c) => ({ userId: c.userId, tenantId: c.tenantId, role: c.role }));
    if (comptes.length === 0) return null;
    return {
      identityId: payload.identityId, email: payload.email, comptes,
      ...(payload.ops === true ? { ops: true as const } : {}), ...(typeof payload.iat === 'number' ? { emisLe: payload.iat } : {}),
    };
  } catch {
    return null;
  }
}

/** Le jeton de l'étape « code » : 5 minutes, le temps d'ouvrir l'application. */
export function signMfa(e: EtapeConnexion, secret: string): Promise<string> {
  return signEtape('mfa', e, secret, '5m');
}
export function verifyMfa(token: string, secret: string): Promise<EtapeConnexion | null> {
  return verifyEtape('mfa', token, secret);
}

/** Le jeton de l'étape « enrôlement » : 10 minutes, le temps d'installer une application et de scanner. */
export function signEnrolement(e: EtapeConnexion, secret: string): Promise<string> {
  return signEtape('enrolement', e, secret, '10m');
}
export function verifyEnrolement(token: string, secret: string): Promise<EtapeConnexion | null> {
  return verifyEtape('enrolement', token, secret);
}

/** Le moyen qui a prouvé le second facteur : le code de l'application, ou un code de secours. */
export type MoyenFacteur = 'totp' | 'secours';

/**
 * La session d'exploitation : l'autorité de `/ops`, nominative. Elle porte l'identité (et son adresse), et le
 * moyen qui a prouvé le second facteur.
 * 🔴 Portée distincte des sessions d'espace, dans les deux sens : son `kind` fait que `verifySession` la refuse
 * (aucune route d'espace ne s'ouvre avec), et `verifySessionOps` refuse tout jeton qui n'a pas ce `kind` (une
 * session d'espace, même d'admin, n'ouvre pas `/ops`). Elle ne se signe qu'au bout d'un second facteur vérifié
 * (`suiteDeConnexion`, `src/auth/routes.ts`), et la garde de `/ops` relit la liste et le facteur à chaque requête.
 */
export interface SessionOps {
  identityId: string;
  email: string;
  facteur: MoyenFacteur;
  /** L'instant d'émission (`iat`), rendu par `verifySessionOps` : comparé à l'époque des sessions de l'identité. */
  emisLe?: number;
}

/** 12 heures, comme une session d'admin (décision du plan `2026-09-28-ops-nominatif.md`). */
export async function signSessionOps(s: SessionOps, secret: string): Promise<string> {
  return new SignJWT({ kind: 'ops', email: s.email, facteur: s.facteur })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(s.identityId)
    .setIssuedAt()
    .setExpirationTime('12h')
    .sign(key(secret));
}

export async function verifySessionOps(token: string, secret: string): Promise<SessionOps | null> {
  try {
    const { payload } = await jwtVerify(token, key(secret), { algorithms: ['HS256'] });
    if (payload.kind !== 'ops' || typeof payload.sub !== 'string' || typeof payload.email !== 'string') return null;
    // Sans la preuve du facteur, ce n'est pas une session d'exploitation.
    if (payload.facteur !== 'totp' && payload.facteur !== 'secours') return null;
    return {
      identityId: payload.sub, email: payload.email, facteur: payload.facteur,
      ...(typeof payload.iat === 'number' ? { emisLe: payload.iat } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * LES DEUX JETONS SIGNÉS DE L'OAUTH (migration 0204). Pas des sessions : leur `kind` fait que `verifySession` les
 * refuse, et chaque vérification refuse le `kind` de l'autre. Le contenu relu passe par Zod (`safeParse`) : la
 * signature prouve d'où il vient, pas qu'il a la forme attendue.
 */
async function signerKind(kind: string, corps: Record<string, unknown>, secret: string, expiresIn: string): Promise<string> {
  return new SignJWT({ kind, ...corps })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(key(secret));
}

async function verifierKind<T>(kind: string, schema: z.ZodType<T>, token: string, secret: string): Promise<T | null> {
  try {
    const { payload } = await jwtVerify(token, key(secret), { algorithms: ['HS256'] });
    if (payload.kind !== kind) return null;
    const lu = schema.safeParse(payload);
    return lu.success ? lu.data : null;
  } catch {
    return null;
  }
}

/**
 * La demande d'autorisation vérifiée par `/oauth/authorize`, portée jusqu'à la page de consentement de la console
 * dans son adresse : aucune table de demandes en attente. 10 minutes, le temps de se connecter et de choisir.
 */
const demandeOauth = z.object({
  clientId: z.string(),
  redirectUri: z.string(),
  codeChallenge: z.string(),
  scopes: z.array(z.string()).min(1),
  state: z.string(),
  resource: z.string(),
  /**
   * Lot 15 : ce que le consentement montre d'un client NON épinglé, scellé par `/oauth/authorize` (aucune seconde
   * récupération de sa fiche). Absent pour Claude et Claude Code, et dans une demande signée avant le lot 15.
   */
  client: z.object({
    nom: z.string(),
    marque: z.enum(['domaine', 'declaree']),
    domaine: z.string().optional(),
  }).optional(),
});
export type DemandeOauth = z.infer<typeof demandeOauth>;

export function signDemandeOauth(d: DemandeOauth, secret: string): Promise<string> {
  return signerKind('oauth_demande', {
    clientId: d.clientId, redirectUri: d.redirectUri, codeChallenge: d.codeChallenge, scopes: d.scopes, state: d.state,
    resource: d.resource, ...(d.client ? { client: d.client } : {}),
  }, secret, '10m');
}
export function verifyDemandeOauth(token: string, secret: string): Promise<DemandeOauth | null> {
  return verifierKind('oauth_demande', demandeOauth, token, secret);
}

/**
 * La demande que portait un jeton ÉCHU : signature bonne, délai passé ; `null` pour tout autre jeton, valide compris.
 * 🔴 Pour DIRE quel client est arrivé trop tard (`src/oauth/traces-refus.ts`), jamais pour autoriser : une demande échue
 * reste refusée par `verifyDemandeOauth`, seule lecture des routes. La bibliothèque ne juge le délai qu'une fois la
 * signature vérifiée, et rend alors le contenu avec son erreur.
 */
export async function demandeOauthEchue(token: string, secret: string): Promise<DemandeOauth | null> {
  try {
    await jwtVerify(token, key(secret), { algorithms: ['HS256'] });
    return null;
  } catch (err) {
    if (!(err instanceof errors.JWTExpired) || err.payload.kind !== 'oauth_demande') return null;
    const lu = demandeOauth.safeParse(err.payload);
    return lu.success ? lu.data : null;
  }
}

/**
 * La preuve qu'une personne s'est authentifiée par Google sur la page de consentement : son adresse vérifiée, et
 * l'empreinte du jeton de demande auquel elle répond (`demande`), pour qu'elle ne serve pas à une autre demande.
 * 🔴 Ni rôle ni espace : le rôle se relit en base au moment d'émettre le code. 5 minutes, comme le choix d'espace.
 */
const choixOauth = z.object({
  email: z.string().min(1),
  demande: z.string().min(1),
});
export type ChoixOauth = z.infer<typeof choixOauth>;

export function signChoixOauth(c: ChoixOauth, secret: string): Promise<string> {
  return signerKind('oauth_choix', { email: c.email, demande: c.demande }, secret, '5m');
}
export function verifyChoixOauth(token: string, secret: string): Promise<ChoixOauth | null> {
  return verifierKind('oauth_choix', choixOauth, token, secret);
}

/**
 * LE LIEN DE CONNEXION DU NUMÉRO (lot 3c, livraison A). L'IA du client le lui donne : il ouvre la page
 * « Connecter WhatsApp » d'UN espace sans passer par la console. 🔴 Ce n'est pas une session : son `kind` fait que
 * `verifySession` le refuse, donc aucune route d'espace ne s'ouvre avec lui. Seule la garde `adminOuLien`
 * (`src/auth/middleware.ts`) le lit, sur les seules routes de la page, et relit l'utilisateur en base à chaque appel.
 * Une heure, rouvrable : le temps de payer, de faire la fenêtre de Meta et d'attendre l'appel (décision de Julien).
 * Sa page ouverte le prolonge (`prolongerLienNumero`).
 */
export const DUREE_LIEN_NUMERO_MS = 3_600_000;
/** Au-delà, depuis la CRÉATION du lien, il ne se prolonge plus : le dernier jeton finit son heure. */
export const PROLONGATION_LIEN_MAX_MS = 3 * 3_600_000;
/** Un jeton plus jeune ne se remplace pas : la page relit son état toutes les trois secondes. */
const PROLONGER_APRES_S = 60;
const lienNumero = z.object({
  tenantId: z.string().min(1),
  userId: z.string().min(1),
  /**
   * L'étape où la page s'ouvre. ABSENT : la page pose ses questions, le cas ordinaire. Présent : une reprise que le serveur
   * connaît (`lienDuServeur`, `src/mcp/connexion-numero.ts`), ou le lien que la console fabrique, questions déjà posées.
   * `coexistence` (plan 2026-10-24) : le numéro de l'application WhatsApp Business de la personne, gardé dans
   * l'application ; la page ouvre la fenêtre de Meta en coexistence.
   * `fourni_application` (plan 2026-10-31) : un numéro fourni, mis DANS l'application WhatsApp Business (son code sur la
   * page), puis relié en coexistence par la même fenêtre.
   */
  mode: z.enum(MODES_NUMERO).optional(),
  /**
   * La filière application WhatsApp Business (2026-10-22) : la page montre le QR code au lieu de la fenêtre de Meta.
   * Absente : la filière API, et le jeton est exactement celui d'avant.
   */
  filiere: z.literal('application').optional(),
  /**
   * Le nom de l'IA qui a demandé le lien, que la page affiche. Absent : inconnu. 🔴 Déclaré par l'IA, donc accepté seulement
   * dans la forme que `nomDIa` rend : la borne est la sienne, en caractères, là où un `.max()` compte des unités UTF-16.
   */
  ia: z.string().refine((v) => nomDIa(v) === v).optional(),
  /** La page ne propose pas notre numéro payant : un client d'OpenAI, l'espace d'une agence ou de son marchand. */
  sansVente: z.literal(true).optional(),
});
export type LienNumero = z.infer<typeof lienNumero>;

/** `debut` : la création du lien, en secondes, sur un jeton qui en prolonge un autre. */
export function signLienNumero(l: LienNumero, secret: string, debut?: number): Promise<string> {
  return signerKind('lien_numero', {
    tenantId: l.tenantId, userId: l.userId, ...(l.mode ? { mode: l.mode } : {}), ...(l.filiere ? { filiere: l.filiere } : {}),
    ...(l.ia !== undefined ? { ia: l.ia } : {}), ...(l.sansVente ? { sansVente: true } : {}), ...(debut !== undefined ? { debut } : {}),
  }, secret, `${DUREE_LIEN_NUMERO_MS / 1000}s`);
}
/**
 * UN LIEN EN COURS D'USAGE SE PROLONGE (2026-12-30) : son heure courait depuis que l'IA l'avait donné, et la page disait « ce
 * lien a expiré » à une personne dont le numéro venait d'être relié. Le jeton neuf vaut une heure de plus, avec la même charge ;
 * qui part chez Meta pendant ces trois heures a donc presque une heure devant lui. `null` : trop jeune, ou au bout de `PROLONGATION_LIEN_MAX_MS`.
 * 🔴 Appelée par `adminOuLien` seule, APRÈS ses refus : un lien révoqué ne se prolonge pas.
 */
export async function prolongerLienNumero(token: string, secret: string): Promise<string | null> {
  const lu = await verifierKind('lien_numero', lienNumero.extend({ iat: z.number(), debut: z.number().optional() }), token, secret);
  if (!lu) return null;
  const { iat, debut = iat, ...lien } = lu;
  const maintenant = Date.now() / 1000;
  if (maintenant - iat < PROLONGER_APRES_S || maintenant - debut >= PROLONGATION_LIEN_MAX_MS / 1000) return null;
  return signLienNumero(lien, secret, debut);
}
/**
 * `emisLe` : la CRÉATION du lien, en secondes (lot identité B, jaune de la relecture du lot A), jamais sa dernière
 * prolongation. La garde `adminOuLien` refuse un lien émis avant l'époque des sessions de l'identité, comme une session : une
 * réinitialisation du mot de passe coupe aussi le lien qu'un tiers aurait gardé. 🔴 Jugé sur l'`iat` d'un jeton prolongé, un
 * lien interrogé en boucle passait la coupure et continuait de se prolonger.
 */
export async function verifyLienNumero(token: string, secret: string): Promise<(LienNumero & { emisLe?: number }) | null> {
  const lu = await verifierKind('lien_numero', lienNumero.extend({ iat: z.number().optional(), debut: z.number().optional() }), token, secret);
  if (!lu) return null;
  const { iat, debut = iat, ...lien } = lu;
  return { ...lien, ...(debut !== undefined ? { emisLe: debut } : {}) };
}

/**
 * L'ACCÈS À UNE PAGE DE PROPOSITION (2026-12-22) : ce que reçoit le client qui a donné le bon mot de passe. 🔴 Ce n'est pas
 * une session : son `kind` fait que ni un espace ni `/ops` ne s'ouvrent avec lui, et il n'ouvre qu'UNE page. `empreinte`
 * change avec le mot de passe (`src/propositions/service.ts`), et la page se relit à chaque appel : changer le mot de passe ou
 * archiver la page coupe ce jeton. Douze heures, la journée de travail d'une réunion.
 */
const accesPage = z.object({ page: z.uuid(), empreinte: z.string().min(1) });
export type AccesPage = z.infer<typeof accesPage>;

export function signAccesPage(a: AccesPage, secret: string): Promise<string> {
  return signerKind('proposition', { page: a.page, empreinte: a.empreinte }, secret, '12h');
}
export function verifyAccesPage(token: string, secret: string): Promise<AccesPage | null> {
  return verifierKind('proposition', accesPage, token, secret);
}
