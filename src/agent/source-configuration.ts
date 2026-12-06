import { construireCible } from './http-cible';
import { estOAuth, type AuthSource, type ConfigOAuth, type PatchSource, type SourceVue } from './sources';

/**
 * Configuration commune aux sources d'outils HTTP et MCP.
 *
 * Les routes restent des adaptateurs : elles valident la forme JSON avec Zod et traduisent le verdict en HTTP.
 * Ce module porte la règle métier partagée : une adresse publique en HTTPS et une authentification complète.
 */

type MotifRefusConfigurationSource =
  | 'adresse_refusee'
  | 'adresse_identifiant'
  | 'secret_requis'
  | 'entete_requis'
  | 'oauth_requis'
  | 'oauth_client_requis'
  | 'oauth_adresse_refusee'
  | 'secret_a_ressaisir';

interface RefusConfigurationSource {
  ok: false;
  motif: MotifRefusConfigurationSource;
  erreur: string;
}

interface AdresseSourceValide {
  ok: true;
  hote: string | null;
}

type VerdictAdresseSource = AdresseSourceValide | RefusConfigurationSource;

type PreparationCreationSource = AdresseSourceValide | RefusConfigurationSource;

type PreparationPatchSource = RefusConfigurationSource | {
  ok: true;
  authKind: AuthSource;
  adresseChangee: boolean;
  /** Présent seulement quand le patch propose une nouvelle adresse. */
  hote?: string | null;
  /**
   * L'adresse du jeton change, ou un mode OAuth en gagne une (lot « parité du lot 1 », point 6) : c'est l'autre sortie d'un
   * connecteur OAuth, celle où part son secret.
   */
  adresseDuJetonChangee: boolean;
  /** Présent seulement quand l'adresse du jeton change : son hôte, jamais l'adresse entière. */
  hoteDuJeton?: string | null;
};

const ERREURS: Record<MotifRefusConfigurationSource, string> = {
  adresse_refusee: 'adresse refusée : elle doit être publique et en HTTPS',
  adresse_identifiant: 'adresse refusée : rien avant le nom du serveur (ni identifiant ni mot de passe suivi de « @ ») ; '
    + 'l’authentification se règle à part',
  secret_requis: 'un secret est requis pour ce mode d’authentification',
  entete_requis: 'le nom de l’en-tête est requis',
  oauth_requis: 'l’adresse du jeton, le client_id et l’identifiant sont requis',
  oauth_client_requis: 'l’adresse du jeton et le client_id sont requis',
  oauth_adresse_refusee: 'adresse du jeton refusée : elle doit être publique, en HTTPS, sans rien avant le nom du serveur',
  // Changer le rôle du secret le réutiliserait ailleurs : un mot de passe ou un secret de client qui partirait comme
  // jeton Bearer, ou une clé qui servirait de mot de passe.
  secret_a_ressaisir: 'ce changement de mode donne un autre rôle au secret (clé, mot de passe ou secret du client) : '
    + 'saisissez-le à nouveau',
};

/** Le rôle du secret selon le mode : une clé (Bearer ou en-tête), un mot de passe, ou le secret d'un client OAuth. */
function roleDuSecret(authKind: AuthSource): 'aucun' | 'cle' | 'mot_de_passe' | 'secret_client' {
  if (authKind === 'none') return 'aucun';
  if (authKind === 'oauth_password') return 'mot_de_passe';
  if (authKind === 'oauth_client') return 'secret_client';
  return 'cle';
}

function refuser(motif: MotifRefusConfigurationSource): RefusConfigurationSource {
  return { ok: false, motif, erreur: ERREURS[motif] };
}

/** Un identifiant ou un mot de passe avant le nom du serveur (`user:pass@`) ; une adresse illisible n'en porte pas. */
function porteUnIdentifiant(url: string): boolean {
  try {
    const u = new URL(url);
    return u.username !== '' || u.password !== '';
  } catch {
    return false;
  }
}

function hoteDe(url: string): string | null {
  try { return new URL(url).host; } catch { return null; }
}

/**
 * Vérifie une adresse avec la même primitive que l'appel sortant. Cette fonction reste publique pour permettre au
 * PATCH de refuser une mauvaise adresse avant même de lire la source, comme le contrat HTTP historique le promet.
 */
export function verifierAdresseSource(baseUrl: string): VerdictAdresseSource {
  // 🔴 « https://api.client.fr:443@ailleurs.example/ » se lit comme la première adresse et appelle la seconde (l'appel part de
  // l'origine, qui ne garde que l'hôte après le « @ ») : refusée à l'écriture (relecture de P3, lot « parité du lot 1 »).
  if (porteUnIdentifiant(baseUrl)) return refuser('adresse_identifiant');
  const cible = construireCible({ baseUrl, binding: { methode: 'GET', chemin: '/' }, args: {} });
  return cible.ok ? { ok: true, hote: hoteDe(baseUrl) } : refuser('adresse_refusee');
}

function verifierAuthentification(
  authKind: AuthSource,
  aSecret: boolean,
  authHeaderName: string | null | undefined,
  oauth: ConfigOAuth | null | undefined,
  cleExigee: boolean,
): RefusConfigurationSource | null {
  if (authKind === 'none') return null;
  // La clé peut attendre tant que le système n'est pas actif (B10, livraison 4a) : déclaré depuis Claude, qui ne la voit
  // jamais, il reste en brouillon jusqu'à ce que la personne la colle sur la page Connecteurs. La structure, elle (le nom
  // de l'en-tête, la configuration OAuth), ne s'attend pas.
  if (!aSecret && cleExigee) return refuser('secret_requis');
  if (authKind === 'header' && !authHeaderName) return refuser('entete_requis');
  if (authKind === 'oauth_password' && (!oauth || !oauth.tokenUrl || !oauth.clientId || !oauth.username)) return refuser('oauth_requis');
  // Le client et son secret n'ont pas d'identifiant de compte : seuls l'adresse et le client_id sont exigés.
  if (authKind === 'oauth_client' && (!oauth || !oauth.tokenUrl || !oauth.clientId)) return refuser('oauth_client_requis');
  // La même garde que l'adresse de base : le jeton se demande depuis notre infrastructure, avec le secret.
  if (estOAuth(authKind) && oauth && !verifierAdresseSource(oauth.tokenUrl).ok) return refuser('oauth_adresse_refusee');
  return null;
}

export function preparerCreationSource(input: {
  baseUrl: string;
  authKind: AuthSource;
  authHeaderName?: string | null;
  oauth?: ConfigOAuth | null;
  authSecret?: string;
}, options: {
  /**
   * La source naît en brouillon (un connecteur HTTP, défaut de 0088) et ne s'active qu'avec sa clé (`preparerPatchSource`) :
   * elle peut se déclarer sans elle. Un serveur MCP la garde exigée (sa route ne passe pas l'option).
   */
  readonly cleDifferee?: boolean;
} = {}): PreparationCreationSource {
  const adresse = verifierAdresseSource(input.baseUrl);
  if (!adresse.ok) return adresse;
  const refusAuth = verifierAuthentification(
    input.authKind, Boolean(input.authSecret), input.authHeaderName, input.oauth, options.cleDifferee !== true,
  );
  return refusAuth ?? adresse;
}

/**
 * Calcule la configuration EFFECTIVE après un PATCH. Le secret absent reste inchangé : une route ne le relit jamais
 * et ne doit donc ni l'effacer ni refuser un changement de mode si la source en possède déjà un.
 */
export function preparerPatchSource(
  actuelle: Pick<SourceVue, 'baseUrl' | 'authKind' | 'authHeaderName' | 'aAuthentification' | 'oauth' | 'status'>,
  patch: Pick<PatchSource, 'baseUrl' | 'authKind' | 'authHeaderName' | 'authSecret' | 'oauth' | 'status'>,
): PreparationPatchSource {
  let hote: string | null | undefined;
  if (patch.baseUrl !== undefined) {
    const adresse = verifierAdresseSource(patch.baseUrl);
    if (!adresse.ok) return adresse;
    hote = adresse.hote;
  }

  const authKind = patch.authKind ?? actuelle.authKind;
  const authHeaderName = patch.authHeaderName !== undefined ? patch.authHeaderName : actuelle.authHeaderName;
  const aSecret = patch.authSecret !== undefined ? Boolean(patch.authSecret) : actuelle.aAuthentification;
  // Le rôle que le secret ENREGISTRÉ tenait : depuis `none`, il n'en tenait aucun, rien ne change de rôle.
  const roleAvant = roleDuSecret(actuelle.authKind);
  const changeDeRole = roleAvant !== 'aucun' && roleDuSecret(authKind) !== roleAvant;
  // Sans secret enregistré (un brouillon déclaré sans sa clé), aucun ne changerait de rôle : rien à ressaisir. Entre
  // Bearer et en-tête, le secret reste une clé : il suit.
  if (changeDeRole && authKind !== 'none' && !patch.authSecret && actuelle.aAuthentification) return refuser('secret_a_ressaisir');
  const oauth = patch.oauth !== undefined ? patch.oauth : (authKind === actuelle.authKind ? actuelle.oauth : null);
  // 🔴 La clé n'est exigée que d'un système ACTIF, sur son statut effectif après écriture : un brouillon déclaré sans elle
  // se renomme ou se corrige, il ne s'active pas avant qu'elle soit collée.
  const refusAuth = verifierAuthentification(authKind, aSecret, authHeaderName, oauth, (patch.status ?? actuelle.status) === 'active');
  if (refusAuth) return refusAuth;

  const jetonAvant = estOAuth(actuelle.authKind) ? actuelle.oauth?.tokenUrl ?? null : null;
  const jetonApres = estOAuth(authKind) ? oauth?.tokenUrl ?? null : null;
  const adresseDuJetonChangee = jetonApres !== null && jetonApres !== jetonAvant;
  return {
    ok: true,
    authKind,
    adresseChangee: patch.baseUrl !== undefined && patch.baseUrl !== actuelle.baseUrl,
    ...(patch.baseUrl !== undefined ? { hote } : {}),
    adresseDuJetonChangee,
    ...(adresseDuJetonChangee && jetonApres !== null ? { hoteDuJeton: hoteDe(jetonApres) } : {}),
  };
}
