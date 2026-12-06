import { describe, it, expect, beforeAll } from 'vitest';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import type { IntegrationGoogleSheetsRouteDeps } from '../src/http/integration-google-sheets';
import type { ConnexionGoogle, SheetGoogle } from '../src/google/connexions.pg';
import { DROIT_DRIVE_FILE, creerJetonsGoogle, type ConfigOauthGoogle } from '../src/google/oauth';
import type { CorpsGoogle, HttpGoogle } from '../src/google/http';

/**
 * Les routes de Tools > Intégrations > Google Sheets (tâche 3 du plan `2026-12-04-integration-google-sheets.md`), montées
 * par le VRAI serveur devant un faux Google et un magasin en mémoire : gardes, étape d'espace, rôle admin.
 */
const SECRET = 'test-secret';
let admin = '';
let autreAdmin = '';
let agent = '';
beforeAll(async () => {
  admin = await signSession({ userId: 'u1', tenantId: 't1', role: 'admin' }, SECRET);
  autreAdmin = await signSession({ userId: 'u3', tenantId: 't1', role: 'admin' }, SECRET);
  agent = await signSession({ userId: 'u2', tenantId: 't1', role: 'agent' }, SECRET);
});
const noUsers: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
const en = (jeton: string) => ({ headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` } });
const URL_T1 = '/tenants/t1/integrations/google-sheets';
const SHEET = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
const AUTRE_SHEET = '1ZzZzZzZzZzZzZzZzZzZzZzZzZz9876543210';

function magasinEnMemoire() {
  const connexions = new Map<string, ConnexionGoogle>();
  const sheets = new Map<string, Map<string, SheetGoogle>>();
  const magasin: IntegrationGoogleSheetsRouteDeps['magasin'] = {
    vue: async (t) => {
      const c = connexions.get(t);
      return c ? {
        email: c.email, connectePar: c.connectePar, connecteParEmail: c.connectePar ? `${c.connectePar}@ecole.fr` : null, etat: c.etat,
        connecteLe: c.connecteLe, refuseLe: c.refuseLe,
      } : null;
    },
    connexion: async (t) => connexions.get(t) ?? null,
    ranger: async (t, d) => {
      const avant = connexions.get(t);
      connexions.set(t, { tenantId: t, email: d.email, connectePar: d.connectePar, jetonChiffre: d.jetonChiffre, etat: 'valide', connecteLe: '2026-12-05T08:00:00.000Z', refuseLe: null });
      let sheetsRetirees = 0;
      if (avant && avant.email !== d.email) { sheetsRetirees = sheets.get(t)?.size ?? 0; sheets.delete(t); }
      return { sheetsRetirees };
    },
    refuser: async (t, jeton) => {
      const c = connexions.get(t);
      if (!c || c.jetonChiffre !== jeton || c.etat !== 'valide') return false;
      connexions.set(t, { ...c, etat: 'refuse', refuseLe: '2026-12-05T09:00:00.000Z' });
      return true;
    },
    supprimer: async (t) => {
      const c = connexions.get(t);
      if (!c) return null;
      connexions.delete(t);
      sheets.delete(t);
      return { jetonChiffre: c.jetonChiffre, email: c.email };
    },
    autresEspacesDuCompte: async (t, email) => [...connexions.values()].filter((c) => c.tenantId !== t && c.email === email).length,
    jetonDuMemeCompte: async (t, email) => [...connexions.values()].find((c) => c.tenantId !== t && c.email.toLowerCase() === email.toLowerCase() && c.etat === 'valide')?.jetonChiffre ?? null,
    sheets: async (t) => [...(sheets.get(t)?.values() ?? [])],
    sheet: async (t, id) => sheets.get(t)?.get(id) ?? null,
    choisirSheet: async (t, id, nom) => {
      const s = sheets.get(t) ?? new Map<string, SheetGoogle>();
      s.set(id, { spreadsheetId: id, nom, choisieLe: '2026-12-05T08:05:00.000Z' });
      sheets.set(t, s);
    },
    retirerSheet: async (t, id) => sheets.get(t)?.delete(id) ?? false,
  };
  return { magasin, connexions, sheets };
}

/** Un faux Google : les jetons, la révocation, et une Sheet accessible (SHEET) à deux onglets. */
function fauxGoogle(o: { email?: string; refus?: boolean; codeRefuse?: boolean; postmessageRefuse?: boolean; sansRafraichissement?: boolean } = {}) {
  const appels: Array<{ url: string; form: Record<string, string> }> = [];
  const compte = { email: o.email ?? 'ecole@exemple.fr' };
  let n = 0;
  const http: HttpGoogle = {
    async requete(_methode, url, _entetes, corps?: CorpsGoogle) {
      const form = corps && 'form' in corps ? corps.form : {};
      appels.push({ url, form });
      const json = (status: number, j: unknown) => ({ status, json: j, headers: {} });
      if (url === 'https://oauth2.googleapis.com/token' && form.grant_type === 'authorization_code') {
        if (o.codeRefuse) return json(400, { error: 'invalid_grant' });
        if (o.postmessageRefuse && form.redirect_uri === 'postmessage') return json(400, { error: 'redirect_uri_mismatch' });
        n += 1;
        return json(200, {
          access_token: `acces-${n}`, expires_in: 3600, scope: `openid email ${DROIT_DRIVE_FILE}`, id_token: compte.email,
          ...(o.sansRafraichissement ? {} : { refresh_token: `rafraichissement-${n}` }),
        });
      }
      if (url === 'https://oauth2.googleapis.com/token') {
        return o.refus ? json(400, { error: 'invalid_grant' }) : json(200, { access_token: `acces-de-${form.refresh_token}`, expires_in: 3600 });
      }
      if (url === 'https://oauth2.googleapis.com/revoke') return json(200, {});
      if (url.includes(`/spreadsheets/${SHEET}?`)) {
        return json(200, { properties: { title: 'Leads Eduservices' }, sheets: [{ properties: { title: 'Sans réponse' } }, { properties: { title: 'Pas intéressés' } }] });
      }
      if (url.includes(`/spreadsheets/${SHEET}/values:batchGet`)) {
        return json(200, { valueRanges: [{ values: [['Téléphone', 'Nom', 'Résumé']] }, { values: [['Téléphone', 'Motif']] }] });
      }
      return json(404, {});
    },
  };
  return { http, appels, compte, revocations: () => appels.filter((a) => a.url.endsWith('/revoke')).length };
}

function monter(o: { secret?: string; google?: ReturnType<typeof fauxGoogle>; boitesGmail?: string[] } = {}) {
  const google = o.google ?? fauxGoogle();
  const mem = magasinEnMemoire();
  const audit: { action: string; cible: unknown; detail: unknown }[] = [];
  const oauth: ConfigOauthGoogle = {
    clientId: '123-abc.apps.googleusercontent.com', clientSecret: o.secret ?? 'secret-de-test', http: google.http,
    retry: { maxRetries: 0, sleep: async () => undefined },
    // Le faux jeton d'identité porte l'adresse : « vérifiée » pour toute adresse.
    verifierIdentite: async (idToken) => ({ email: idToken, name: null, emailVerified: true, sub: idToken }),
  };
  const deps: IntegrationGoogleSheetsRouteDeps = {
    magasin: mem.magasin, oauth, jetons: creerJetonsGoogle(oauth), http: google.http,
    chiffrer: (c) => `chiffre:${c}`, dechiffrer: (c) => c.replace(/^chiffre:/, ''), chiffrementPret: true,
    selecteur: { cleApi: 'cle-du-selecteur', numeroProjet: '123456789012' },
    originesConsole: ['https://console.messagingme.app'],
    boitesGmailDuCompte: async (email) => (o.boitesGmail ?? []).filter((b) => b.toLowerCase() === email.toLowerCase()).length,
    audit: async (_t, _acteur, action, cible, detail) => { audit.push({ action, cible, detail }); },
  };
  const app = buildServer({ queue: new FakeQueue(), auth: { users: noUsers, secret: SECRET }, integrationGoogleSheets: deps });
  return { app, audit, google, mem };
}

const connecter = (app: ReturnType<typeof monter>['app'], jeton = admin) =>
  app.inject({ method: 'POST', url: `${URL_T1}/connexion`, ...en(jeton), payload: { code: 'code-de-la-fenetre' } });

describe('Tools > Intégrations > Google Sheets', () => {
  it('🔴 réservé aux admins, lecture comprise ; la configuration publique du sélecteur, jamais le secret', async () => {
    const { app } = monter();
    expect((await app.inject({ method: 'GET', url: URL_T1, ...en(agent) })).statusCode).toBe(403);
    const r = await app.inject({ method: 'GET', url: URL_T1, ...en(admin) });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({
      disponible: true, connexion: null, sheets: [],
      selecteur: { clientId: '123-abc.apps.googleusercontent.com', cleApi: 'cle-du-selecteur', numeroProjet: '123456789012', droit: DROIT_DRIVE_FILE },
    });
    expect(r.body).not.toContain('secret-de-test');
  });

  it('🔴 connecter : le compte et qui l’a connecté ; le jeton de rafraîchissement ne revient jamais, ni au journal', async () => {
    const { app, audit } = monter();
    const r = await connecter(app);
    expect(r.statusCode).toBe(200);
    expect(r.json().connexion).toMatchObject({ email: 'ecole@exemple.fr', connectePar: 'u1', connecteParEmail: 'u1@ecole.fr', etat: 'valide', estMoi: true });
    expect(r.body).not.toContain('rafraichissement');
    const autre = await app.inject({ method: 'GET', url: URL_T1, ...en(autreAdmin) });
    expect(autre.json().connexion.estMoi).toBe(false);
    expect(audit).toEqual([{ action: 'integration.modifiee', cible: { kind: 'integration', id: 'google-sheets' }, detail: { quoi: 'compte_google_connecte', sheetsRetirees: 0 } }]);
    expect(JSON.stringify(audit)).not.toContain('rafraichissement');
  });

  it('un code refusé par Google : 400 nommé ; sans secret : 503 et Google n’est pas appelé ; un corps mal formé : 400', async () => {
    const refuse = monter({ google: fauxGoogle({ codeRefuse: true }) });
    const r = await connecter(refuse.app);
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toMatch(/recommencez/);
    const sans = monter({ secret: '' });
    expect((await connecter(sans.app)).statusCode).toBe(503);
    expect(sans.google.appels).toHaveLength(0);
    expect((await sans.app.inject({ method: 'GET', url: URL_T1, ...en(admin) })).json()).toMatchObject({ disponible: false, selecteur: null });
    expect((await refuse.app.inject({ method: 'POST', url: `${URL_T1}/connexion`, ...en(admin), payload: { code: 'c', autre: 1 } })).statusCode).toBe(400);
  });

  it('🔴 l’origine d’un échange n’est reprise que si c’est une page de la console', async () => {
    // Google refuse postmessage : seule une origine de la console donne un second essai.
    const { app, google } = monter({ google: fauxGoogle({ postmessageRefuse: true }) });
    const etrangere = await app.inject({ method: 'POST', url: `${URL_T1}/connexion`, ...en(admin), payload: { code: 'c', origine: 'https://attaquant.exemple' } });
    expect(etrangere.statusCode).toBe(400);
    const console_ = await app.inject({ method: 'POST', url: `${URL_T1}/connexion`, ...en(admin), payload: { code: 'c', origine: 'https://console.messagingme.app' } });
    expect(console_.statusCode).toBe(200);
    expect(google.appels.filter((a) => a.form.grant_type === 'authorization_code').map((a) => a.form.redirect_uri))
      .toEqual(['postmessage', 'postmessage', 'https://console.messagingme.app']);
    expect(JSON.stringify(google.appels)).not.toContain('attaquant');
  });

  it('🔴 le jeton du sélecteur : au seul membre qui a connecté le compte', async () => {
    const { app } = monter();
    expect((await app.inject({ method: 'GET', url: `${URL_T1}/jeton-selecteur`, ...en(admin) })).statusCode).toBe(409);
    await connecter(app);
    const moi = await app.inject({ method: 'GET', url: `${URL_T1}/jeton-selecteur`, ...en(admin) });
    expect(moi.statusCode).toBe(200);
    expect(moi.json()).toEqual({ jeton: 'acces-de-rafraichissement-1' });
    expect((await app.inject({ method: 'GET', url: `${URL_T1}/jeton-selecteur`, ...en(autreAdmin) })).statusCode).toBe(403);
  });

  it('🔴 une Sheet : relue chez Google avant d’être rangée ; inaccessible, mal formée ou d’un autre espace : refusée', async () => {
    const { app } = monter();
    await connecter(app);
    const ok = await app.inject({ method: 'POST', url: `${URL_T1}/sheets`, ...en(admin), payload: { spreadsheetId: SHEET } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().sheets).toEqual([{ spreadsheetId: SHEET, nom: 'Leads Eduservices', choisieLe: '2026-12-05T08:05:00.000Z' }]);
    const inaccessible = await app.inject({ method: 'POST', url: `${URL_T1}/sheets`, ...en(admin), payload: { spreadsheetId: AUTRE_SHEET } });
    expect(inaccessible.statusCode).toBe(404);
    expect(inaccessible.json().error).toMatch(/sélecteur/);
    expect((await app.inject({ method: 'POST', url: `${URL_T1}/sheets`, ...en(admin), payload: { spreadsheetId: '../x' } })).statusCode).toBe(400);
    const onglets = await app.inject({ method: 'GET', url: `${URL_T1}/sheets/${SHEET}/onglets`, ...en(admin) });
    expect(onglets.json()).toEqual({ onglets: [
      { onglet: 'Sans réponse', entetes: ['Téléphone', 'Nom', 'Résumé'] }, { onglet: 'Pas intéressés', entetes: ['Téléphone', 'Motif'] },
    ] });
    // Une Sheet que CET espace n'a pas choisie ne se lit pas, même si Google l'ouvrirait.
    expect((await app.inject({ method: 'GET', url: `${URL_T1}/sheets/${AUTRE_SHEET}/onglets`, ...en(admin) })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `${URL_T1}/sheets/${SHEET}`, ...en(admin) })).json().sheets).toEqual([]);
    expect((await app.inject({ method: 'DELETE', url: `${URL_T1}/sheets/${SHEET}`, ...en(admin) })).statusCode).toBe(404);
  });

  it('🔴 Google retire l’accès : la connexion passe refusée, et la carte le dit', async () => {
    const { app } = monter({ google: fauxGoogle({ refus: true }) });
    await connecter(app);
    const r = await app.inject({ method: 'POST', url: `${URL_T1}/sheets`, ...en(admin), payload: { spreadsheetId: SHEET } });
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toMatch(/reconnectez/);
    expect((await app.inject({ method: 'GET', url: URL_T1, ...en(admin) })).json().connexion.etat).toBe('refuse');
  });

  it('🔴 déconnecter révoque chez Google, SAUF si un autre espace se sert du même compte (ses écritures casseraient)', async () => {
    const seul = monter();
    await connecter(seul.app);
    const r = await seul.app.inject({ method: 'DELETE', url: `${URL_T1}/connexion`, ...en(admin) });
    expect(r.json().connexion).toBeNull();
    expect(seul.google.revocations()).toBe(1);
    expect(seul.audit.at(-1)).toEqual({ action: 'integration.debranchee', cible: { kind: 'integration', id: 'google-sheets' }, detail: { quoi: 'compte_google_deconnecte', revoque: true } });
    const partage = monter();
    await connecter(partage.app);
    await partage.mem.magasin.ranger('t2', { email: 'ecole@exemple.fr', connectePar: 'u9', jetonChiffre: 'chiffre:autre' });
    await partage.app.inject({ method: 'DELETE', url: `${URL_T1}/connexion`, ...en(admin) });
    expect(partage.google.revocations()).toBe(0);
    expect(partage.audit.at(-1)?.detail).toEqual({ quoi: 'compte_google_deconnecte', revoque: false });
  });

  it('🔴 déconnecter ne révoque pas un compte qui envoie encore les mails d’une boîte Gmail (Tools > SMTP email)', async () => {
    const { app, google, audit } = monter({ boitesGmail: ['Ecole@Exemple.fr'] });
    await connecter(app);
    await app.inject({ method: 'DELETE', url: `${URL_T1}/connexion`, ...en(admin) });
    expect(google.revocations()).toBe(0);
    expect(audit.at(-1)?.detail).toEqual({ quoi: 'compte_google_deconnecte', revoque: false });
  });

  it('🔴 le même compte Google dans un deuxième espace : Google ne rend plus de jeton, l’espace qui l’a déjà prête le sien', async () => {
    const { app, audit, mem } = monter({ google: fauxGoogle({ sansRafraichissement: true }) });
    // Le campus 1 (t2) a connecté ce compte le premier : son jeton est valide.
    await mem.magasin.ranger('t2', { email: 'Ecole@Exemple.fr', connectePar: 'u9', jetonChiffre: 'chiffre:jeton-du-campus-1' });
    const r = await connecter(app);
    expect(r.statusCode).toBe(200);
    expect(r.json().connexion).toMatchObject({ email: 'ecole@exemple.fr', etat: 'valide', estMoi: true });
    expect(mem.connexions.get('t1')?.jetonChiffre).toBe('chiffre:jeton-du-campus-1');
    expect(r.body).not.toContain('jeton-du-campus-1');
    expect(audit.at(-1)?.detail).toEqual({ quoi: 'compte_google_connecte', sheetsRetirees: 0, jetonPartage: true });
  });

  it('🔴 sans jeton rendu ni prêté (aucun autre espace, ou son accès refusé) : 400 nommé, rien n’est rangé', async () => {
    const seul = monter({ google: fauxGoogle({ sansRafraichissement: true }) });
    const r = await connecter(seul.app);
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toMatch(/accès durable/);
    expect(seul.mem.connexions.size).toBe(0);
    // Un autre espace dont Google a retiré l'accès ne prête rien : son jeton ne vaut plus.
    const refuse = monter({ google: fauxGoogle({ sansRafraichissement: true }) });
    await refuse.mem.magasin.ranger('t2', { email: 'ecole@exemple.fr', connectePar: 'u9', jetonChiffre: 'chiffre:retire' });
    await refuse.mem.magasin.refuser('t2', 'chiffre:retire');
    expect((await connecter(refuse.app)).statusCode).toBe(400);
    expect(refuse.mem.connexions.has('t1')).toBe(false);
  });

  it('reconnecter un AUTRE compte Google retire les Sheets du premier (il ne les ouvre pas), et le journal les compte', async () => {
    const { app, audit, google } = monter();
    await connecter(app);
    await app.inject({ method: 'POST', url: `${URL_T1}/sheets`, ...en(admin), payload: { spreadsheetId: SHEET } });
    // Le même compte qui se reconnecte garde ses Sheets.
    expect((await connecter(app)).json().sheets).toHaveLength(1);
    google.compte.email = 'autre@exemple.fr';
    const r = await connecter(app);
    expect(r.json().connexion.email).toBe('autre@exemple.fr');
    expect(r.json().sheets).toEqual([]);
    expect(audit.at(-1)?.detail).toEqual({ quoi: 'compte_google_connecte', sheetsRetirees: 1 });
  });
});
