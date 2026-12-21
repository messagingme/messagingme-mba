'use client';

/**
 * LE SDK JS DE FACEBOOK, CHARGÉ À LA DEMANDE ET UNE SEULE FOIS.
 *
 * 🔴 EXTRAIT ICI PARCE QUE `fbSdkLoading` EST UN SINGLETON DE MODULE (2026-09-23). Deux écrans ouvrent
 * désormais une fenêtre Meta : l'inscription WhatsApp (accueil) et la connexion publicitaire. Recopier ce
 * chargeur aurait donné DEUX promesses de chargement et DEUX `FB.init` sur la même page, ce qui n'est pas
 * un défaut de style mais une course : le second `init` écrase la configuration du premier.
 *
 * ⚠️ `FB.init` prend l'app ID et la version, pas la CONFIGURATION : c'est `FB.login` qui reçoit le
 * `config_id`. Les deux écrans partagent donc la même app et ne divergent qu'au moment du login.
 */

declare global {
  interface Window {
    FB?: {
      init(opts: { appId: string; autoLogAppEvents?: boolean; xfbml?: boolean; version: string }): void;
      login(cb: (resp: FbLoginResponse) => void, opts: Record<string, unknown>): void;
    };
  }
}

export interface FbLoginResponse {
  authResponse?: { code?: string } | null;
  status?: string;
}

/**
 * LE SDK DE FACEBOOK N'A PAS PU SE CHARGER (2026-12-21, l'espace nbgpp1 sous Firefox : trois clics en huit secondes, la
 * fenêtre de Meta jamais ouverte, et rien au journal pour le dire). `raison` : le script refusé (`sdk_bloque`, un bloqueur
 * de pub ou la protection anti-pistage du navigateur), ou chargé sans `FB` (`sdk_absent`). La page de connexion la signale
 * (`fenetre_non_ouverte`).
 */
export class SdkFacebookIndisponible extends Error {
  constructor(message: string, readonly raison: 'sdk_bloque' | 'sdk_absent') {
    super(message);
    this.name = 'SdkFacebookIndisponible';
  }
}

let fbSdkLoading: Promise<void> | null = null;

export function loadFbSdk(appId: string, version: string, t: (fr: string, en?: string) => string): Promise<void> {
  if (window.FB) return Promise.resolve();
  if (fbSdkLoading) return fbSdkLoading;
  fbSdkLoading = new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://connect.facebook.net/en_US/sdk.js';
    s.async = true;
    s.defer = true;
    s.onload = () => {
      if (!window.FB) { fbSdkLoading = null; reject(new SdkFacebookIndisponible(t('SDK Facebook indisponible', 'Facebook SDK unavailable'), 'sdk_absent')); return; }
      window.FB.init({ appId, autoLogAppEvents: false, xfbml: false, version });
      resolve();
    };
    s.onerror = () => {
      fbSdkLoading = null;
      reject(new SdkFacebookIndisponible(t('chargement du SDK Facebook impossible (bloqueur de pub ?)', 'could not load the Facebook SDK (ad blocker?)'), 'sdk_bloque'));
    };
    document.head.appendChild(s);
  });
  return fbSdkLoading;
}

/**
 * Charge le SDK dès que la page sait qu'elle aura une fenêtre de Meta, pour que le clic n'ait plus rien à attendre
 * (`ouvrirFenetreMeta`). Silencieux : un échec (bloqueur de pub) remet le chargeur à zéro, et le clic retente puis dit
 * l'erreur.
 */
export function prechargerFbSdk(appId: string, version: string, t: (fr: string, en?: string) => string): void {
  loadFbSdk(appId, version, t).catch(() => {});
}

/**
 * 🔴 OUVRE LA FENÊTRE DE META DANS LE GESTE DU CLIC (2026-11-08). Safari n'ouvre une fenêtre qu'immédiatement après un
 * clic : un `await` du chargement du SDK avant `FB.login` la faisait bloquer en silence, et le bouton restait sur
 * « Fenêtre de Meta ouverte… » (vécu sur Mac). SDK déjà là (`prechargerFbSdk`) : `ouvrir` est appelé tout de suite,
 * sans aucune attente. Sinon, le chargement d'abord, en secours (Chrome laisse quelques secondes après le clic).
 */
export function ouvrirFenetreMeta(
  appId: string,
  version: string,
  t: (fr: string, en?: string) => string,
  ouvrir: () => void,
): Promise<void> {
  if (window.FB) { ouvrir(); return Promise.resolve(); }
  return loadFbSdk(appId, version, t).then(ouvrir);
}
