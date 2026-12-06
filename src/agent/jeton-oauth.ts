import { createHash } from 'node:crypto';
import { enTetesAuthSource } from './http-cible';
import { estOAuth, type SourceAppel } from './sources';
import { transportConnecteurHttp, type TransportConnecteurHttp } from './transport-connecteur-http';

/**
 * LES EN-TÊTES D'AUTHENTIFICATION D'UNE SOURCE, jeton OAuth compris (plan 2026-11-25, essai Everial ; plan
 * 2026-12-04, le client et son secret).
 *
 * Une source OAuth ne porte pas de jeton : elle porte de quoi le demander au serveur d'autorisation du client, puis il
 * expire. En `oauth_password`, un identifiant et un mot de passe (`grant_type=password`) ; en `oauth_client`, un client
 * et son secret (`grant_type=client_credentials` : Salesforce, Zoho CRM, Sellsy). Ce module le demande, le garde EN
 * MÉMOIRE jusqu'à son échéance (moins une marge), et le pose dans `Authorization`, derrière `Bearer` ou le préfixe de la
 * connexion (`Zoho-oauthtoken`). Les autres modes passent par `enTetesAuthSource`, inchangé : un seul point d'entrée
 * pour le résolveur et l'épreuve de source.
 *
 * 🔴 Le jeton et le secret (mot de passe ou secret du client) ne sortent jamais d'ici : ni journal, ni erreur, ni base.
 * Une erreur ne dit que sa catégorie (`auth`, `indispo`, `interne`, `illisible`), que l'appelant traduit en message sûr.
 * 🔴 La demande passe par le transport des connecteurs : adresse publique vérifiée à la résolution ET à la connexion,
 * redirection refusée, lecture bornée. Le secret ne part donc jamais vers l'intérieur du réseau, et jamais dans l'adresse :
 * celle-ci ne porte que ce que la personne y a écrit (le `soid` de Zoho). Le mot de passe part dans le corps (RFC 6749,
 * 4.3.2). Le secret du client part en en-tête `Basic` (RFC 6749, 2.3.1 : tout serveur DOIT l'accepter), jamais dans le
 * corps : Zoho ne l'y lit pas (mesuré le 2026-12-04 à l'essai réel, `invalid_client_secret` dans le corps, accepté en
 * Basic), et Salesforce accepte les deux.
 *
 * Le cache est par copie de l'API (pas en base) : au pire, chaque copie demande son propre jeton. Il est rangé par
 * source et invalidé par l'EMPREINTE de la configuration (mode, adresse de base, adresse du jeton, client, identifiant,
 * scope, secret) : un secret changé à l'écran ne réutilise pas le jeton de l'ancien, et 🔴 un jeton obtenu pour un système
 * ne part pas vers une autre adresse de base, changée depuis, avant son échéance (lot « parité du lot 1 », point 6).
 */

export type RefusJeton = 'auth' | 'indispo' | 'interne' | 'illisible';

export type EnTetesSource =
  | { ok: true; entetes: Record<string, string> }
  | { ok: false; erreur: RefusJeton };

export interface FournisseurJetons {
  /** Les en-têtes d'authentification de la source, quel que soit son mode. */
  entetes(source: SourceAppel): Promise<EnTetesSource>;
  /** Le système du client a refusé le jeton (401, 403) : le prochain appel en redemande un. */
  oublier(sourceId: string): void;
}

/** Retirée de la durée annoncée : un jeton qui expire pendant l'appel ferait répondre 401 pour rien. */
export const MARGE_JETON_MS = 30_000;
/** Quand le serveur ne dit pas combien de temps vaut le jeton. */
export const DUREE_JETON_DEFAUT_MS = 60_000;
/** Délai de la demande de jeton, indépendant de celui de l'appel qui l'attend (la demande est partagée). */
export const DELAI_JETON_MS = 10_000;
/** Une réponse de jeton tient en quelques kilo-octets ; au-delà, ce n'est pas un serveur d'autorisation. */
const MAX_OCTETS_JETON = 64 * 1024;
/**
 * Un identifiant ou un mot de passe refusé n'est pas redemandé avant ce délai : chaque contact d'un scénario
 * redemanderait sinon un jeton, et un serveur Keycloak verrouille le compte après quelques échecs (relecture du lot).
 */
export const PAUSE_APRES_REFUS_MS = 60_000;
/** Plafond du cache par copie : au-delà, il repart de zéro (chaque source redemande un jeton, rien de plus). */
const MAX_JETONS = 1000;

export interface DepsJetons {
  transport?: TransportConnecteurHttp;
  maintenant?: () => number;
}

function empreinte(source: SourceAppel): string {
  const o = source.oauth;
  return createHash('sha256')
    .update(JSON.stringify([source.authKind, source.baseUrl, o?.tokenUrl, o?.clientId, o?.username, o?.scope, source.authSecret]))
    .digest('hex');
}

/**
 * La demande du jeton, selon le mode : son formulaire et ses en-têtes. Le mot de passe part dans le formulaire avec
 * l'identifiant et le client_id ; le client et son secret partent en en-tête `Basic` (client_id:secret, en base64), le
 * formulaire ne portant que le type de demande et le scope. Chaque mode n'envoie que ce que sa norme prévoit.
 */
function demandeDuJeton(source: SourceAppel): { corps: string; entetes: Record<string, string> } {
  const o = source.oauth!;
  const entetes: Record<string, string> = { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' };
  const formulaire = source.authKind === 'oauth_client'
    ? new URLSearchParams({ grant_type: 'client_credentials' })
    : new URLSearchParams({ grant_type: 'password', client_id: o.clientId, username: o.username, password: source.authSecret ?? '' });
  if (o.scope !== '') formulaire.set('scope', o.scope);
  if (source.authKind === 'oauth_client') {
    entetes.authorization = `Basic ${Buffer.from(`${o.clientId}:${source.authSecret ?? ''}`, 'utf8').toString('base64')}`;
  }
  return { corps: formulaire.toString(), entetes };
}

export function creerFournisseurJetons(deps: DepsJetons = {}): FournisseurJetons {
  const transport = deps.transport ?? transportConnecteurHttp;
  const maintenant = deps.maintenant ?? Date.now;
  const caches = new Map<string, { empreinte: string; jeton: string; expireA: number }>();
  const refus = new Map<string, { empreinte: string; jusqua: number }>();
  const enVol = new Map<string, { empreinte: string; promesse: Promise<{ ok: true; jeton: string } | { ok: false; erreur: RefusJeton }> }>();

  async function demander(source: SourceAppel, cle: string): Promise<{ ok: true; jeton: string } | { ok: false; erreur: RefusJeton }> {
    const demande = demandeDuJeton(source);
    const r = await transport.executer({
      url: source.oauth!.tokenUrl,
      methode: 'POST',
      entetes: demande.entetes,
      corps: demande.corps,
      signal: AbortSignal.timeout(DELAI_JETON_MS),
      lecture: { nature: 'texte', maxOctets: MAX_OCTETS_JETON },
    });
    if (r.nature === 'adresse_refusee') return { ok: false, erreur: 'interne' };
    if (r.nature !== 'reponse') return { ok: false, erreur: r.nature === 'corps_trop_gros' || r.nature === 'corps_interrompu' ? 'illisible' : 'indispo' };
    // Keycloak rend 401 sur un mauvais mot de passe et 400 (`invalid_grant`, `unauthorized_client`) sur un compte ou un
    // client refusé, Salesforce et Zoho 400 (`invalid_client`) sur un secret faux : dans tous les cas, ce sont les
    // identifiants du connecteur qui sont en cause.
    if (r.httpStatus === 400 || r.httpStatus === 401 || r.httpStatus === 403) {
      if (refus.size >= MAX_JETONS) refus.clear();
      refus.set(cle, { empreinte: empreinte(source), jusqua: maintenant() + PAUSE_APRES_REFUS_MS });
      return { ok: false, erreur: 'auth' };
    }
    if (r.httpStatus < 200 || r.httpStatus >= 300) return { ok: false, erreur: 'indispo' };
    let corps: unknown;
    try { corps = JSON.parse(r.texte ?? ''); } catch { return { ok: false, erreur: 'illisible' }; }
    const c = (corps ?? {}) as { access_token?: unknown; expires_in?: unknown; error?: unknown };
    // Zoho répond 200 avec `{"error":"invalid_client"}` sur un secret faux : c'est un refus des identifiants, pas une
    // réponse illisible, et il prend la même pause, sinon chaque appel d'un agent redemanderait un jeton refusé.
    if (typeof c.error === 'string' && c.access_token === undefined) {
      if (refus.size >= MAX_JETONS) refus.clear();
      refus.set(cle, { empreinte: empreinte(source), jusqua: maintenant() + PAUSE_APRES_REFUS_MS });
      return { ok: false, erreur: 'auth' };
    }
    // Le jeton part dans un en-tête : un retour à la ligne y fabriquerait un second en-tête.
    if (typeof c.access_token !== 'string' || c.access_token === '' || /[^\x21-\x7e]/.test(c.access_token)) {
      return { ok: false, erreur: 'illisible' };
    }
    const dureeMs = typeof c.expires_in === 'number' && Number.isFinite(c.expires_in) && c.expires_in > 0
      ? c.expires_in * 1000 : DUREE_JETON_DEFAUT_MS;
    if (caches.size >= MAX_JETONS) caches.clear();
    // Un jeton plus court que la marge sert quand même à l'appel qui l'a demandé, sans être gardé.
    if (dureeMs > MARGE_JETON_MS) caches.set(cle, { empreinte: empreinte(source), jeton: c.access_token, expireA: maintenant() + dureeMs - MARGE_JETON_MS });
    return { ok: true, jeton: c.access_token };
  }

  return {
    async entetes(source) {
      if (!estOAuth(source.authKind)) return { ok: true, entetes: enTetesAuthSource(source) };
      if (!source.oauth || !source.authSecret) return { ok: false, erreur: 'auth' };
      const cle = source.id;
      const e = empreinte(source);
      const refuse = refus.get(cle);
      // Une configuration changée (mot de passe corrigé à l'écran) lève la pause aussitôt.
      if (refuse && refuse.empreinte === e && refuse.jusqua > maintenant()) return { ok: false, erreur: 'auth' };
      const garde = caches.get(cle);
      let jeton: string;
      if (garde && garde.empreinte === e && garde.expireA > maintenant()) {
        jeton = garde.jeton;
      } else {
        // Une seule demande en vol par source : un scénario lancé sur cent contacts ne demande pas cent jetons.
        let vol = enVol.get(cle);
        if (!vol || vol.empreinte !== e) {
          const promesse = demander(source, cle).finally(() => { if (enVol.get(cle)?.promesse === promesse) enVol.delete(cle); });
          vol = { empreinte: e, promesse };
          enVol.set(cle, vol);
        }
        const r = await vol.promesse;
        if (!r.ok) return r;
        jeton = r.jeton;
      }
      // Le préfixe a été relu en base contre son motif (`lireOAuth`) : un mot seul, jamais une espace ni un retour à la ligne.
      return { ok: true, entetes: { accept: 'application/json', authorization: `${source.oauth.prefixe ?? 'Bearer'} ${jeton}` } };
    },
    oublier(sourceId) {
      caches.delete(sourceId);
    },
  };
}

/** Le fournisseur de production, partagé par le résolveur et l'épreuve de source. */
export const jetonsOAuth = creerFournisseurJetons();
