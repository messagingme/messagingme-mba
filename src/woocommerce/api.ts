import { z } from 'zod';
import { lireCorpsBorne } from '../lib/corps-borne';
import { texteDe } from '../lib/erreur';
import { estRefusAdresseInterne, fetchPublic } from '../lib/connexion-publique';
import { adresseBoutique } from './adresse';

/**
 * LE CLIENT DE L'API REST D'UNE BOUTIQUE WOOCOMMERCE (plan 2026-12-05, lot 1, tâche 2).
 *
 * 🔴 L'adresse vient du client : chaque appel passe par `fetchPublic` (inventaire de `tests/lib-adresse-privee.test.ts`),
 * qui refuse un hôte interne à la connexion, ne suit aucune redirection d'office (`redirect: 'manual'`), et lit chaque
 * corps par `lireCorpsBorne`. Aucune fonction ne lève : un refus rend `RefusWoo`, avec la cause et la phrase qui dit au
 * marchand quoi faire.
 *
 * Authentification : basique, en HTTPS, avec la clé et le secret REST que WooCommerce a créés au clic « Approuver ».
 * Certains hébergeurs retirent l'en-tête `Authorization` ; WooCommerce répond alors 401 SANS dire la clé fausse
 * (`woocommerce_rest_cannot_view` au lieu de `woocommerce_rest_authentication_error`), et accepte la clé en paramètres de
 * requête : un second essai les y met.
 */

export interface ClesWoo { cle: string; secret: string }

export type CauseRefusWoo = 'permaliens' | 'absente' | 'cles' | 'droits' | 'interdite' | 'panne';
export type RefusWoo = { ok: false; cause: CauseRefusWoo; message: string };

const DELAI_MS = 10_000;
/** Une réponse de l'API au-delà est refusée sans être lue en entier (une liste de 100 webhooks tient en 200 Ko). */
export const CORPS_MAX = 1_000_000;
/**
 * L'index `/wp-json/` est demandé réduit à son nom et à ses espaces (`_fields`) : complet, il décrit chaque route de
 * WordPress et de WooCommerce et dépasse souvent 1 Mo (relecture du lot 1). Une boutique qui ignore `_fields` (un
 * WordPress ancien) le rend entier : la borne de la sonde est donc plus large.
 */
export const INDEX_MAX = 8_000_000;
const ERREUR_CLE = 'woocommerce_rest_authentication_error';

function refus(cause: CauseRefusWoo, message: string): RefusWoo {
  return { ok: false, cause, message };
}

const REFUS_CLES = refus('cles', 'WooCommerce refuse la clé de Messaging Me : elle a été révoquée ou supprimée. Rebranchez la boutique.');
const REFUS_DROITS = refus('droits', 'La clé de Messaging Me n’a pas le droit de lire et d’écrire : rebranchez la boutique en approuvant l’accès « Lecture/Écriture ».');
const REFUS_ABSENTE = refus('absente', 'WordPress répond, mais l’API de WooCommerce n’est pas active à cette adresse : vérifiez que l’extension WooCommerce est activée.');
const REFUS_INTERDITE = refus('interdite', 'Cette adresse mène à un réseau interne : elle ne peut pas être appelée.');

type Lecture = { ok: true; statut: number; corps: unknown; location: string | null } | RefusWoo;

/** Le corps JSON d'une réponse, borné ; `undefined` s'il est trop gros, coupé ou illisible. */
async function json(res: Response, max = CORPS_MAX): Promise<unknown> {
  const corps = await lireCorpsBorne(res, max);
  if (corps.trop_gros || corps.casse) return undefined;
  try {
    return JSON.parse(corps.texte);
  } catch {
    return undefined;
  }
}

const schemaErreur = z.object({ code: z.string() });

/** Un appel à `<adresse>/wp-json<chemin>`, avec la clé si elle est donnée, et le second essai en paramètres. */
async function appel(
  appeler: typeof fetch, adresse: string, chemin: string, cles: ClesWoo | null, init: { method?: string; body?: unknown; max?: number } = {},
): Promise<Lecture> {
  const essayer = async (enParametres: boolean): Promise<Response> => {
    const url = new URL(`${adresse}/wp-json${chemin}`);
    const headers: Record<string, string> = { accept: 'application/json' };
    if (init.body !== undefined) headers['content-type'] = 'application/json';
    if (cles && enParametres) {
      url.searchParams.set('consumer_key', cles.cle);
      url.searchParams.set('consumer_secret', cles.secret);
    } else if (cles) {
      headers.authorization = `Basic ${Buffer.from(`${cles.cle}:${cles.secret}`).toString('base64')}`;
    }
    return appeler(url.toString(), {
      method: init.method ?? 'GET',
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      redirect: 'manual',
      signal: AbortSignal.timeout(DELAI_MS),
    });
  };
  try {
    let res = await essayer(false);
    let corps = await json(res, init.max);
    if (res.status === 401 && cles) {
      const e = schemaErreur.safeParse(corps);
      if (!e.success || e.data.code !== ERREUR_CLE) {
        res = await essayer(true);
        corps = await json(res, init.max);
      }
    }
    return { ok: true, statut: res.status, corps, location: res.headers.get('location') };
  } catch (err) {
    if (estRefusAdresseInterne(err)) return REFUS_INTERDITE;
    return refus('panne', `La boutique n’a pas répondu (${texteDe(err)}) : réessayez dans un instant.`);
  }
}

/** Le refus qui correspond au statut d'une réponse qui n'est pas un succès. */
function refusDuStatut(statut: number): RefusWoo {
  if (statut === 401) return REFUS_CLES;
  if (statut === 403) return REFUS_DROITS;
  if (statut === 404) return REFUS_ABSENTE;
  if (statut >= 300 && statut < 400) return refus('absente', 'La boutique renvoie son API vers une autre adresse : rebranchez-la avec son adresse exacte.');
  return refus('panne', `La boutique a répondu par une erreur (statut ${statut}) : réessayez dans un instant.`);
}

const schemaIndex = z.object({ name: z.string().nullish(), namespaces: z.array(z.string()) });

/**
 * WordPress répond-il à cette adresse, avec l'API de WooCommerce ? Une redirection (vers `www.`, une autre casse…) est
 * suivie UNE fois, l'adresse d'arrivée revérifiée : c'est elle qui est rendue, et gardée.
 */
export async function sonderBoutique(
  adresse: string, appeler: typeof fetch = fetchPublic, sauts = 0,
): Promise<{ ok: true; adresse: string; nom: string | null } | RefusWoo> {
  const l = await appel(appeler, adresse, '/?_fields=name,namespaces', null, { max: INDEX_MAX });
  if (!l.ok) return l;
  if (l.statut >= 300 && l.statut < 400 && l.location && sauts === 0) {
    let vers: string | null = null;
    try {
      vers = adresseBoutique(new URL(l.location, `${adresse}/`).toString());
    } catch {
      vers = null;
    }
    if (vers !== null && vers !== adresse) return sonderBoutique(vers, appeler, sauts + 1);
  }
  if (l.statut === 404) {
    return refus('permaliens', 'Aucune API WordPress ne répond à cette adresse : vérifiez l’adresse de la boutique, et que les permaliens ne sont pas réglés sur « Simple » (Réglages > Permaliens).');
  }
  if (l.statut === 401 || l.statut === 403) {
    // Aucune clé n'existe encore : c'est l'API qui refuse les visiteurs (une extension de sécurité, un pare-feu).
    return refus('permaliens', 'L’API de WordPress refuse les visiteurs à cette adresse (une extension de sécurité ou un pare-feu la ferme) : autorisez l’adresse /wp-json/, puis réessayez.');
  }
  if (l.statut !== 200) return refusDuStatut(l.statut);
  const index = schemaIndex.safeParse(l.corps);
  if (!index.success) return refus('permaliens', 'Cette adresse ne répond pas comme un site WordPress : vérifiez l’adresse de la boutique.');
  if (!index.data.namespaces.includes('wc/v3')) return REFUS_ABSENTE;
  const nom = index.data.name?.trim() ? index.data.name.trim().slice(0, 255) : null;
  return { ok: true, adresse, nom };
}

const schemaReglage = z.object({ value: z.string() });

/**
 * La devise et l'adresse e-mail de la boutique, lues dans ses réglages. La première lecture éprouve AUSSI la clé : c'est
 * la preuve qu'elle ouvre CETTE boutique (plan, tâche 4). L'e-mail est facultatif : son absence n'est pas un refus.
 */
export async function lireReglages(
  adresse: string, cles: ClesWoo, appeler: typeof fetch = fetchPublic,
): Promise<{ ok: true; devise: string | null; email: string | null } | RefusWoo> {
  const d = await appel(appeler, adresse, '/wc/v3/settings/general/woocommerce_currency', cles);
  if (!d.ok) return d;
  if (d.statut !== 200) return refusDuStatut(d.statut);
  const devise = schemaReglage.safeParse(d.corps);
  if (!devise.success) return refus('panne', 'La boutique a rendu des réglages illisibles : réessayez dans un instant.');
  const e = await appel(appeler, adresse, '/wc/v3/settings/email/woocommerce_email_from_address', cles);
  const email = e.ok && e.statut === 200 ? schemaReglage.safeParse(e.corps) : null;
  const adresseEmail = email?.success ? email.data.value.trim() : '';
  return {
    ok: true,
    devise: /^[A-Z]{3}$/.test(devise.data.value) ? devise.data.value : null,
    email: adresseEmail.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adresseEmail) ? adresseEmail : null,
  };
}

export interface WebhookWoo { id: number; topic: string; status: string }

const schemaWebhook = z.object({ id: z.number().int().positive(), topic: z.string(), status: z.string(), delivery_url: z.string() });

/** Nos webhooks chez la boutique : ceux qui livrent à `url`, la seule adresse qui est à nous. */
export async function listerNosWebhooks(
  adresse: string, cles: ClesWoo, url: string, appeler: typeof fetch = fetchPublic,
): Promise<{ ok: true; webhooks: WebhookWoo[] } | RefusWoo> {
  const l = await appel(appeler, adresse, '/wc/v3/webhooks?per_page=100', cles);
  if (!l.ok) return l;
  if (l.statut !== 200) return refusDuStatut(l.statut);
  const liste = z.array(z.unknown()).safeParse(l.corps);
  if (!liste.success) return refus('panne', 'La boutique a rendu une liste de webhooks illisible : réessayez dans un instant.');
  const nos: WebhookWoo[] = [];
  for (const brut of liste.data) {
    const w = schemaWebhook.safeParse(brut);
    if (w.success && w.data.delivery_url === url) nos.push({ id: w.data.id, topic: w.data.topic, status: w.data.status });
  }
  return { ok: true, webhooks: nos };
}

/** Crée un webhook actif ; à sa création, WooCommerce envoie un ping à `url`, qui doit répondre 2xx. */
export async function creerWebhook(
  adresse: string, cles: ClesWoo, w: { nom: string; topic: string; url: string; secret: string }, appeler: typeof fetch = fetchPublic,
): Promise<{ ok: true; id: number } | RefusWoo> {
  const l = await appel(appeler, adresse, '/wc/v3/webhooks', cles, {
    method: 'POST', body: { name: w.nom, topic: w.topic, delivery_url: w.url, secret: w.secret, status: 'active' },
  });
  if (!l.ok) return l;
  if (l.statut !== 200 && l.statut !== 201) return refusDuStatut(l.statut);
  const cree = z.object({ id: z.number().int().positive() }).safeParse(l.corps);
  if (!cree.success) return refus('panne', 'La boutique n’a pas rendu l’identifiant du webhook créé : réessayez dans un instant.');
  return { ok: true, id: cree.data.id };
}

/** Réactive un de nos webhooks que WooCommerce a désactivé (cinq échecs de livraison de suite). */
export async function reactiverWebhook(
  adresse: string, cles: ClesWoo, id: number, appeler: typeof fetch = fetchPublic,
): Promise<{ ok: true } | RefusWoo> {
  const l = await appel(appeler, adresse, `/wc/v3/webhooks/${id}`, cles, { method: 'PUT', body: { status: 'active' } });
  if (!l.ok) return l;
  return l.statut === 200 ? { ok: true } : refusDuStatut(l.statut);
}

/** Une page de la relecture : 50 commandes au plus (une commande pèse quelques kilo-octets). */
export const COMMANDES_PAR_PAGE = 50;
const CORPS_COMMANDES_MAX = 4_000_000;

/**
 * Les commandes modifiées APRÈS `depuis` (lot 2, la relecture de sûreté), de la plus anciennement modifiée à la plus
 * récente, page par page : `modified_after` lu en GMT (`dates_are_gmt`), trié par `modified` (paramètres mesurés sur la
 * boutique d'essai, WooCommerce 11.3). `derniere` : cette page est la dernière.
 */
export async function commandesModifiees(
  adresse: string, cles: ClesWoo, depuis: Date, page: number, appeler: typeof fetch = fetchPublic,
): Promise<{ ok: true; commandes: unknown[]; derniere: boolean } | RefusWoo> {
  const q = new URLSearchParams({
    modified_after: depuis.toISOString().slice(0, 19), dates_are_gmt: 'true', orderby: 'modified', order: 'asc',
    per_page: String(COMMANDES_PAR_PAGE), page: String(page),
  });
  const l = await appel(appeler, adresse, `/wc/v3/orders?${q.toString()}`, cles, { max: CORPS_COMMANDES_MAX });
  if (!l.ok) return l;
  if (l.statut !== 200) return refusDuStatut(l.statut);
  const liste = z.array(z.unknown()).safeParse(l.corps);
  if (!liste.success) return refus('panne', 'La boutique a rendu une liste de commandes illisible : réessayez dans un instant.');
  return { ok: true, commandes: liste.data, derniere: liste.data.length < COMMANDES_PAR_PAGE };
}

/**
 * Les commandes PAYÉES créées depuis `depuis` (lot 3, le rattrapage) : « En cours », « Terminée » et « Remboursée » (une
 * vente a eu lieu, comme les statuts payés de Shopify), de la plus ancienne à la plus récente, page par page. `after` se
 * lit en GMT (`dates_are_gmt`) et `status` se donne en liste : mesurés sur la boutique d'essai (WooCommerce 11.3) le
 * 2026-12-07. Les pages font toujours `COMMANDES_PAR_PAGE` : le curseur du rattrapage est leur numéro.
 */
export async function commandesPayeesDepuis(
  adresse: string, cles: ClesWoo, depuis: Date, page: number, appeler: typeof fetch = fetchPublic,
): Promise<{ ok: true; commandes: unknown[]; derniere: boolean } | RefusWoo> {
  const q = new URLSearchParams({
    status: 'processing,completed,refunded', after: depuis.toISOString().slice(0, 19), dates_are_gmt: 'true',
    orderby: 'date', order: 'asc', per_page: String(COMMANDES_PAR_PAGE), page: String(page),
  });
  const l = await appel(appeler, adresse, `/wc/v3/orders?${q.toString()}`, cles, { max: CORPS_COMMANDES_MAX });
  if (!l.ok) return l;
  if (l.statut !== 200) return refusDuStatut(l.statut);
  const liste = z.array(z.unknown()).safeParse(l.corps);
  if (!liste.success) return refus('panne', 'La boutique a rendu une liste de commandes illisible : réessayez dans un instant.');
  return { ok: true, commandes: liste.data, derniere: liste.data.length < COMMANDES_PAR_PAGE };
}

/** Supprime un de nos webhooks ; déjà parti (404), c'est fait. */
export async function supprimerWebhook(
  adresse: string, cles: ClesWoo, id: number, appeler: typeof fetch = fetchPublic,
): Promise<{ ok: true } | RefusWoo> {
  const l = await appel(appeler, adresse, `/wc/v3/webhooks/${id}?force=true`, cles, { method: 'DELETE' });
  if (!l.ok) return l;
  if (l.statut === 200 || l.statut === 404) return { ok: true };
  return refusDuStatut(l.statut);
}

/**
 * Le lien de l'écran « Approuver » de WordPress (`/wc-auth/v1/authorize`). `jeton` part en `user_id` : WooCommerce le
 * renvoie tel quel avec les clés, à `rappel`, et c'est lui qui dit à quel espace et à quelle adresse elles reviennent.
 */
export function lienAutorisation(p: { adresse: string; nomApp: string; jeton: string; retour: string; rappel: string }): string {
  const q = new URLSearchParams({
    app_name: p.nomApp, scope: 'read_write', user_id: p.jeton, return_url: p.retour, callback_url: p.rappel,
  });
  return `${p.adresse}/wc-auth/v1/authorize?${q.toString()}`;
}
