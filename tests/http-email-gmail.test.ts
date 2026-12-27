import { describe, it, expect, beforeAll } from 'vitest';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import type { EmailAccountsDep, EmailRoutesDeps, EmailTemplatesDep } from '../src/http/email';
import { EmailAccountResolver } from '../src/email/resolver';
import { DROIT_GMAIL_SEND, type ConfigOauthGoogle } from '../src/google/oauth';
import { lireEtatGmail, signerEtatGmail, DUREE_ETAT_GMAIL_MS } from '../src/google/gmail-autorisation';
import type { CorpsGoogle, HttpGoogle } from '../src/google/http';
import type { DecryptedEmailAccount, EmailAccount } from '../src/email/types';

/**
 * LES ROUTES DES BOÎTES GMAIL (plan 2026-12-06-gmail-smtp-email.md, tâche 5) : « Connecter Gmail » (l'adresse de Google et
 * son état signé), le retour (création ou reconnexion), l'édition bornée, la suppression qui ne révoque qu'un compte que plus
 * rien n'utilise, et le test d'une boîte à l'accès retiré. `buildServer` réel, dépôt et Google factices.
 */

const SECRET = 'secret-de-test-gmail';
const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';
const U1 = 'aaaaaaaa-1111-4111-8111-111111111111';
const U2 = 'bbbbbbbb-2222-4222-8222-222222222222';
const ORIGINE = 'https://console.messagingme.app';
let admin = '';
let autreAdmin = '';
let agent = '';
beforeAll(async () => {
  admin = await signSession({ userId: U1, tenantId: T1, role: 'admin' }, SECRET);
  autreAdmin = await signSession({ userId: U2, tenantId: T1, role: 'admin' }, SECRET);
  agent = await signSession({ userId: U2, tenantId: T1, role: 'agent' }, SECRET);
});
const noUsers: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
const en = (t: string) => ({ headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` } });
const doublon = () => Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' });

/** Le dépôt des boîtes en mémoire, Gmail compris (même contrat que `PgEmailAccountStore`). */
function depot() {
  const lignes = new Map<string, DecryptedEmailAccount>();
  let n = 0;
  const sans = ({ password: _p, ...a }: DecryptedEmailAccount): EmailAccount => a;
  const pris = (t: string, label: string, id?: string) => [...lignes.values()].some((l) => l.tenantId === t && l.label === label && l.id !== id);
  const dep: EmailAccountsDep = {
    list: async (t) => [...lignes.values()].filter((l) => l.tenantId === t).map(sans),
    getById: async (t, id) => { const l = lignes.get(id); return l && l.tenantId === t ? sans(l) : null; },
    getDecrypted: async (t, id) => {
      const l = lignes.get(id);
      if (l?.password === 'indechiffrable') throw new Error('ENCRYPTION_KEY : déchiffrement impossible');
      return l && l.tenantId === t ? { ...l } : null;
    },
    create: async () => { throw new Error('création SMTP non attendue'); },
    creerGmail: async (t, e) => {
      if (pris(t, e.label)) throw doublon();
      const id = `cccccccc-0000-4000-8000-00000000000${++n}`;
      const l: DecryptedEmailAccount = {
        id, tenantId: t, fournisseur: 'gmail', accesRetireLe: null, label: e.label, host: 'gmail.googleapis.com', port: 443, secure: true,
        username: e.email, password: e.jeton, fromAddress: e.email, fromName: null, replyTo: null, reponsesDansInbox: e.reponsesDansInbox, verifiedAt: null, createdAt: '2026-12-06T10:00:00.000Z',
      };
      lignes.set(id, l);
      return sans(l);
    },
    renouvelerJetonGmail: async (t, id, e) => {
      const l = lignes.get(id);
      if (!l || l.tenantId !== t || l.fournisseur !== 'gmail') return 'introuvable';
      if (l.fromAddress.toLowerCase() !== e.email.toLowerCase()) return 'autre_adresse';
      l.password = e.jeton;
      l.accesRetireLe = null;
      return 'ok';
    },
    update: async (t, id, patch) => {
      const l = lignes.get(id);
      if (!l || l.tenantId !== t) return null;
      Object.assign(l, patch);
      return sans(l);
    },
    softDelete: async (t, id) => { const l = lignes.get(id); if (!l || l.tenantId !== t) return false; lignes.delete(id); return true; },
    markVerified: async () => {}, langueDe: async () => 'fr' as const,
  };
  return { dep, lignes };
}

const modeles: EmailTemplatesDep = {
  list: async () => [], create: async () => { throw new Error('x'); }, update: async () => null, softDelete: async () => false,
};

/** Google : l'échange du code (un compte par code), la révocation, l'envoi Gmail. */
function google(comptes: Record<string, string> = { 'code-ventes': 'Ventes@Exemple.fr', 'code-autre': 'autre@exemple.fr' }) {
  const appels: Array<{ url: string; form: Record<string, string> }> = [];
  let n = 0;
  let revocationEnPanne = false;
  const http: HttpGoogle = {
    async requete(_m, url, _e, corps?: CorpsGoogle) {
      const form = corps && 'form' in corps ? corps.form : {};
      appels.push({ url, form });
      const j = (status: number, json: unknown) => ({ status, json, headers: {} });
      if (url === 'https://oauth2.googleapis.com/token' && form.grant_type === 'authorization_code') {
        const email = form.code ? comptes[form.code] : undefined;
        if (!email) return j(400, { error: 'invalid_grant' });
        n += 1;
        return j(200, { access_token: `a-${n}`, expires_in: 3599, refresh_token: `rafraichissement-${n}`, scope: `openid email ${DROIT_GMAIL_SEND}`, id_token: email });
      }
      if (url === 'https://oauth2.googleapis.com/revoke') return revocationEnPanne ? j(503, {}) : j(200, {});
      return j(404, {});
    },
  };
  return { http, appels, revocations: () => appels.filter((a) => a.url.endsWith('/revoke')).length, panneDeRevocation: () => { revocationEnPanne = true; } };
}

function monter(o: { disponible?: boolean; usages?: number; maintenant?: () => number } = {}) {
  const d = depot();
  const g = google();
  const audits: Array<{ action: string; cible: unknown; detail: Record<string, unknown> | undefined }> = [];
  const invalides: string[] = [];
  const oauth: ConfigOauthGoogle = {
    clientId: 'cid.apps.googleusercontent.com', clientSecret: 'cs', http: g.http, retry: { maxRetries: 0, sleep: async () => undefined },
    verifierIdentite: async (idToken) => ({ email: idToken, name: null, emailVerified: true, sub: idToken }),
  };
  const resolver = new EmailAccountResolver({
    comptes: d.dep, buildTransport: () => { throw new Error('aucun transport SMTP'); },
    gmail: { jetons: { jetonAcces: async () => 'a', oublier: () => {} }, http: g.http, marquerAccesRetire: async () => true },
  });
  const deps: EmailRoutesDeps = {
    accounts: d.dep, templates: modeles, reponses: { pretes: true, comprises: async (t) => t === T1 },
    resolver: { prepareSend: (t, id) => resolver.prepareSend(t, id), invalidate: (id) => { invalides.push(id); resolver.invalidate(id); } },
    audit: async (_t, _a, action, cible, detail) => { audits.push({ action, cible, detail }); },
    gmail: {
      oauth, secretEtat: SECRET, originesConsole: [ORIGINE], disponible: o.disponible ?? true,
      revocation: { revoquer: async (jeton) => (await g.http.requete('POST', 'https://oauth2.googleapis.com/revoke', {}, { form: { token: jeton } })).status === 200, usages: async () => o.usages ?? 0 },
      ...(o.maintenant ? { maintenant: o.maintenant } : {}),
    },
  };
  const app = buildServer({ queue: new FakeQueue(), auth: { users: noUsers, secret: SECRET }, email: deps });
  return { app, d, g, audits, invalides };
}

const URL_T1 = `/tenants/${T1}/email`;
const etatPour = (o: { tenantId?: string; userId?: string; boiteId?: string | null; expireA?: number } = {}) =>
  signerEtatGmail({ tenantId: o.tenantId ?? T1, userId: o.userId ?? U1, boiteId: o.boiteId ?? null, expireA: o.expireA ?? Date.now() + DUREE_ETAT_GMAIL_MS }, SECRET);
const connecter = (app: ReturnType<typeof monter>['app'], o: { code?: string; etat?: string; origine?: string; jeton?: string } = {}) =>
  app.inject({ method: 'POST', url: `${URL_T1}/gmail/connexion`, ...en(o.jeton ?? admin), payload: { code: o.code ?? 'code-ventes', etat: o.etat ?? etatPour(), origine: o.origine ?? ORIGINE } });

describe('Connecter Gmail : l’adresse de Google', () => {
  it('rend une adresse de Google dont l’état se relit pour cet espace et ce membre, retour sur la console', async () => {
    const { app } = monter();
    const r = await app.inject({ method: 'POST', url: `${URL_T1}/gmail/autorisation`, ...en(admin), payload: { origine: ORIGINE } });
    expect(r.statusCode).toBe(200);
    const u = new URL(r.json().adresse as string);
    expect(u.hostname).toBe('accounts.google.com');
    expect(u.searchParams.get('redirect_uri')).toBe(`${ORIGINE}/settings/email/gmail`);
    expect(lireEtatGmail(u.searchParams.get('state') ?? '', SECRET, Date.now())).toMatchObject({ tenantId: T1, userId: U1, boiteId: null });
  });

  it('refuse une origine hors de la console (400), un agent (403), et répond 503 sans client OAuth', async () => {
    const { app } = monter();
    expect((await app.inject({ method: 'POST', url: `${URL_T1}/gmail/autorisation`, ...en(admin), payload: { origine: 'https://ailleurs.example' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: `${URL_T1}/gmail/autorisation`, ...en(agent), payload: { origine: ORIGINE } })).statusCode).toBe(403);
    const sans = monter({ disponible: false });
    expect((await sans.app.inject({ method: 'POST', url: `${URL_T1}/gmail/autorisation`, ...en(admin), payload: { origine: ORIGINE } })).statusCode).toBe(503);
    expect((await sans.app.inject({ method: 'GET', url: `${URL_T1}/accounts`, ...en(admin) })).json().gmailDisponible).toBe(false);
    expect((await app.inject({ method: 'GET', url: `${URL_T1}/accounts`, ...en(admin) })).json().gmailDisponible).toBe(true);
  });

  it('pour une reconnexion, présélectionne le compte de la boîte ; une boîte inconnue rend 404', async () => {
    const { app } = monter();
    const id = (await connecter(app)).json().id as string;
    const r = await app.inject({ method: 'POST', url: `${URL_T1}/gmail/autorisation`, ...en(admin), payload: { origine: ORIGINE, boiteId: id } });
    expect(new URL(r.json().adresse as string).searchParams.get('login_hint')).toBe('ventes@exemple.fr');
    expect((await app.inject({ method: 'POST', url: `${URL_T1}/gmail/autorisation`, ...en(admin), payload: { origine: ORIGINE, boiteId: 'dddddddd-0000-4000-8000-000000000000' } })).statusCode).toBe(404);
  });
});

describe('Connecter Gmail : le retour', () => {
  it('crée une boîte gmail, libellé = adresse ; une seconde du même compte reçoit un suffixe ; journal sans jeton ni adresse', async () => {
    const { app, d, audits } = monter();
    const r = await connecter(app);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ fournisseur: 'gmail', label: 'ventes@exemple.fr', fromAddress: 'ventes@exemple.fr' });
    expect(r.body).not.toContain('rafraichissement');
    expect((await connecter(app)).json().label).toBe('ventes@exemple.fr (2)');
    expect(d.lignes.size).toBe(2);
    expect(audits[0]).toEqual({ action: 'email.boite_ajoutee', cible: { kind: 'boite_email', id: r.json().id }, detail: { fournisseur: 'gmail' } });
    expect(JSON.stringify(audits)).not.toMatch(/rafraichissement|ventes@/);
  });

  it('🔴 un état émis pour un autre espace : 409, rien n’est créé', async () => {
    const { app, d } = monter();
    const r = await connecter(app, { etat: etatPour({ tenantId: T2 }) });
    expect(r.statusCode).toBe(409);
    expect(d.lignes.size).toBe(0);
  });

  it('un état d’un autre membre (403), expiré ou falsifié (400), une origine hors liste (400) : rien n’est créé', async () => {
    const { app, d } = monter();
    expect((await connecter(app, { jeton: autreAdmin })).statusCode).toBe(403);
    expect((await connecter(app, { etat: etatPour({ expireA: Date.now() - 1 }) })).statusCode).toBe(400);
    expect((await connecter(app, { etat: `${etatPour()}x` })).statusCode).toBe(400);
    expect((await connecter(app, { origine: 'https://ailleurs.example' })).statusCode).toBe(400);
    expect(d.lignes.size).toBe(0);
  });

  it('🔴 un code déjà servi (page de retour rechargée) : 400 nommé, aucune boîte en double', async () => {
    const { app, d } = monter();
    const r = await connecter(app, { code: 'code-servi' });
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toContain('recommencez');
    expect(d.lignes.size).toBe(0);
  });

  it('🔴 reconnexion du même compte : le jeton change, l’id reste, l’accès retiré est levé, le cache est vidé', async () => {
    const { app, d, invalides, audits } = monter();
    const id = (await connecter(app)).json().id as string;
    d.lignes.get(id)!.accesRetireLe = '2026-12-06T09:00:00.000Z';
    const r = await connecter(app, { etat: etatPour({ boiteId: id }) });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ id, accesRetireLe: null });
    expect(d.lignes.size).toBe(1);
    expect(d.lignes.get(id)!.password).toBe('rafraichissement-2');
    expect(invalides).toContain(id);
    expect(audits.at(-1)).toEqual({ action: 'email.boite_modifiee', cible: { kind: 'boite_email', id }, detail: { fournisseur: 'gmail', jetonRenouvele: true } });
  });

  it('🔴 reconnexion avec un autre compte Google : 409 qui nomme le bon compte, la boîte ne change pas', async () => {
    const { app, d } = monter();
    const id = (await connecter(app)).json().id as string;
    const r = await connecter(app, { code: 'code-autre', etat: etatPour({ boiteId: id }) });
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toContain('ventes@exemple.fr');
    expect(d.lignes.get(id)!.password).toBe('rafraichissement-1');
  });
});

describe('une boîte Gmail : édition, test, suppression', () => {
  it('🔴 PATCH refuse le serveur, le port, le chiffrement, l’identifiant, le mot de passe et l’adresse d’envoi ; accepte libellé, nom et réponse à', async () => {
    const { app } = monter();
    const id = (await connecter(app)).json().id as string;
    for (const champ of [{ host: 'smtp.x.fr' }, { port: 587 }, { secure: false }, { username: 'x' }, { password: 'p' }, { fromAddress: 'autre@exemple.fr' }]) {
      const r = await app.inject({ method: 'PATCH', url: `${URL_T1}/accounts/${id}`, ...en(admin), payload: champ });
      expect(r.statusCode, JSON.stringify(champ)).toBe(400);
    }
    const ok = await app.inject({ method: 'PATCH', url: `${URL_T1}/accounts/${id}`, ...en(admin), payload: { label: 'Ventes', fromName: 'Équipe', replyTo: 'rep@exemple.fr' } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ label: 'Ventes', fromName: 'Équipe', replyTo: 'rep@exemple.fr', host: 'gmail.googleapis.com' });
  });

  it('le test d’une boîte à l’accès retiré : 422 avec le message qui dit de la reconnecter', async () => {
    const { app, d } = monter();
    const id = (await connecter(app)).json().id as string;
    d.lignes.get(id)!.accesRetireLe = '2026-12-06T09:00:00.000Z';
    const r = await app.inject({ method: 'POST', url: `${URL_T1}/accounts/${id}/test`, ...en(admin), payload: { to: 'x@exemple.fr' } });
    expect(r.statusCode).toBe(422);
    expect(r.json().error).toContain('reconnectez');
  });

  it('🔴 supprimer révoque chez Google quand plus rien n’utilise le compte', async () => {
    const { app, g, audits } = monter({ usages: 0 });
    const id = (await connecter(app)).json().id as string;
    expect((await app.inject({ method: 'DELETE', url: `${URL_T1}/accounts/${id}`, ...en(admin) })).statusCode).toBe(200);
    expect(g.revocations()).toBe(1);
    expect(audits.at(-1)?.detail).toEqual({ fournisseur: 'gmail', revoque: true });
  });

  it('🔴 supprimer ne révoque pas si une autre boîte ou une connexion Sheets se sert du compte', async () => {
    const { app, g, audits } = monter({ usages: 1 });
    const id = (await connecter(app)).json().id as string;
    await app.inject({ method: 'DELETE', url: `${URL_T1}/accounts/${id}`, ...en(admin) });
    expect(g.revocations()).toBe(0);
    expect(audits.at(-1)?.detail).toEqual({ fournisseur: 'gmail', revoque: false });
  });

  it('une boîte SMTP au mot de passe illisible se supprime quand même (rien ne se déchiffre pour elle)', async () => {
    const { app, d, g } = monter();
    d.lignes.set('eeeeeeee-0000-4000-8000-000000000001', {
      id: 'eeeeeeee-0000-4000-8000-000000000001', tenantId: T1, fournisseur: 'smtp', accesRetireLe: null, label: 'Support', host: 'ssl0.ovh.net',
      port: 465, secure: true, username: 'support@exemple.fr', password: 'indechiffrable', fromAddress: 'support@exemple.fr', fromName: null,
      replyTo: null, reponsesDansInbox: false, verifiedAt: null, createdAt: '2026-12-06T10:00:00.000Z',
    });
    expect((await app.inject({ method: 'DELETE', url: `${URL_T1}/accounts/eeeeeeee-0000-4000-8000-000000000001`, ...en(admin) })).statusCode).toBe(200);
    expect(g.revocations()).toBe(0);
  });

  it('une révocation en panne n’empêche pas la suppression', async () => {
    const { app, g, d } = monter({ usages: 0 });
    const id = (await connecter(app)).json().id as string;
    g.panneDeRevocation();
    expect((await app.inject({ method: 'DELETE', url: `${URL_T1}/accounts/${id}`, ...en(admin) })).statusCode).toBe(200);
    expect(d.lignes.size).toBe(0);
  });
});
