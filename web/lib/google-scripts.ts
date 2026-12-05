'use client';

/**
 * LES SCRIPTS DE GOOGLE DE L'INTÉGRATION GOOGLE SHEETS (tâche 7 du plan `2026-12-04-integration-google-sheets.md`) : le
 * client d'autorisation (GIS, `accounts.google.com/gsi/client`, déjà chargé pour « Se connecter avec Google ») pour le flux
 * « code », et l'API du sélecteur de fichiers (`apis.google.com/js/api.js`). Chargés une fois, à la demande : la console
 * ne les tire que quand un admin connecte un compte ou ouvre le sélecteur.
 *
 * Les types sont minimaux et lus par des gardes : le global `google` est aussi typé par `GoogleButton` (connexion), et ses
 * deux moitiés ne se déclarent pas deux fois.
 */

const GIS = 'https://accounts.google.com/gsi/client';
const GAPI = 'https://apis.google.com/js/api.js';

function chargerScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existant = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (existant?.dataset.charge === 'oui') return resolve();
    const s = existant ?? document.createElement('script');
    s.addEventListener('load', () => { s.dataset.charge = 'oui'; resolve(); });
    s.addEventListener('error', () => reject(new Error('Le script de Google n’a pas pu se charger.')));
    if (!existant) {
      s.src = src;
      s.async = true;
      s.defer = true;
      document.head.appendChild(s);
    }
  });
}

interface ClientDeCode { requestCode(): void }
interface Oauth2 {
  initCodeClient(cfg: {
    client_id: string; scope: string; ux_mode: 'popup'; select_account?: boolean;
    callback: (r: { code?: string; error?: string }) => void;
    error_callback?: (e: { type?: string }) => void;
  }): ClientDeCode;
}
interface Picker {
  PickerBuilder: new () => {
    addView(v: unknown): unknown;
    setOAuthToken(t: string): unknown; setDeveloperKey(k: string): unknown; setAppId(a: string): unknown;
    setLocale(l: string): unknown; setCallback(f: (d: { action?: string; docs?: Array<{ id?: string; name?: string }> }) => void): unknown;
    build(): { setVisible(v: boolean): void };
  };
  DocsView: new (vue: string) => { setMimeTypes(m: string): unknown; setIncludeFolders(b: boolean): unknown };
  ViewId: { SPREADSHEETS: string };
  Action: { PICKED: string; CANCEL: string };
}

const globalGoogle = (): { accounts?: { oauth2?: Oauth2 }; picker?: Picker } | undefined =>
  (window as unknown as { google?: { accounts?: { oauth2?: Oauth2 }; picker?: Picker } }).google;
const globalGapi = (): { load(nom: string, cb: () => void): void } | undefined =>
  (window as unknown as { gapi?: { load(nom: string, cb: () => void): void } }).gapi;

/**
 * Ouvre la fenêtre de connexion de Google (flux « code ») et rend le code, à échanger par le serveur. Le droit demandé est
 * celui de l'intégration (`drive.file`) avec l'adresse du compte (`openid email`), et le choix du compte est montré :
 * l'admin connecte le compte de son choix, pas forcément celui de sa session Google.
 */
export async function demanderCodeGoogle(clientId: string, droit: string): Promise<string> {
  await chargerScript(GIS);
  const oauth2 = globalGoogle()?.accounts?.oauth2;
  if (!oauth2) throw new Error('Le client de Google n’est pas disponible.');
  return new Promise((resolve, reject) => {
    const client = oauth2.initCodeClient({
      client_id: clientId, scope: `openid email ${droit}`, ux_mode: 'popup', select_account: true,
      callback: (r) => (r.code ? resolve(r.code) : reject(new Error(r.error === 'access_denied' ? 'Connexion annulée.' : 'Google n’a pas donné d’accès.'))),
      error_callback: (e) => reject(new Error(e.type === 'popup_closed' ? 'Connexion annulée.' : 'La fenêtre de Google n’a pas pu s’ouvrir.')),
    });
    client.requestCode();
  });
}

/**
 * Ouvre le sélecteur de fichiers de Google sur les Sheets du Drive du membre, et rend l'identifiant de la Sheet choisie
 * (`null` s'il ferme sans choisir). Choisir une Sheet ici est ce qui donne à l'app l'accès à ce fichier (`drive.file`).
 */
export async function choisirUneSheet(o: { jeton: string; cleApi: string; numeroProjet: string; locale: string }): Promise<{ id: string; nom: string } | null> {
  await chargerScript(GAPI);
  const gapi = globalGapi();
  if (!gapi) throw new Error('Le sélecteur de Google n’est pas disponible.');
  await new Promise<void>((resolve) => gapi.load('picker', () => resolve()));
  const picker = globalGoogle()?.picker;
  if (!picker) throw new Error('Le sélecteur de Google n’est pas disponible.');
  return new Promise((resolve) => {
    const vue = new picker.DocsView(picker.ViewId.SPREADSHEETS);
    vue.setMimeTypes('application/vnd.google-apps.spreadsheet');
    vue.setIncludeFolders(true);
    const constructeur = new picker.PickerBuilder();
    constructeur.addView(vue);
    constructeur.setOAuthToken(o.jeton);
    constructeur.setDeveloperKey(o.cleApi);
    constructeur.setAppId(o.numeroProjet);
    constructeur.setLocale(o.locale);
    constructeur.setCallback((d) => {
      if (d.action === picker.Action.PICKED) {
        const doc = d.docs?.[0];
        resolve(doc?.id ? { id: doc.id, nom: doc.name ?? doc.id } : null);
      } else if (d.action === picker.Action.CANCEL) {
        resolve(null);
      }
    });
    constructeur.build().setVisible(true);
  });
}
