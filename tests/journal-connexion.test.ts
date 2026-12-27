import { describe, it, expect } from 'vitest';
import { hashPasswordSync } from '../src/auth/password';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import type { AuthUser } from '../src/auth/store';
import type { ActionCompte } from '../src/auth/comptes';
import { contexteRequete, type ContexteRequete } from '../src/lib/contexte-requete';
import { MfaEnMemoire, UtilisateursFaux, comptesDe, connecter } from './mfa';
import { signChoice } from '../src/auth/token';

/**
 * LES CONNEXIONS RÉUSSIES ET LES GESTES SUR LE MOT DE PASSE ENTRENT AU JOURNAL (lot J1 du plan 2026-12-07), sur le
 * VRAI serveur : le crochet de contexte de `buildServer`, les routes de connexion, le point unique `marquerConnexion`.
 * Le faux `journalCompte` note aussi le contexte vu au moment de l'appel : c'est ce que le store écrira (IP, navigateur,
 * canal), et c'est ce qui manquerait si le crochet n'était plus posé.
 */
const SECRET = 'test-secret-please-change';
const json = { 'content-type': 'application/json' };
const ORIGINE = { 'cf-connecting-ip': '203.0.113.9', 'user-agent': 'Navigateur/1.0' };
const VUE = { ip: '203.0.113.9', agentUtilisateur: 'Navigateur/1.0', canal: 'console' };

interface Appel { userId: string; action: ActionCompte; detail: Record<string, unknown>; portee: string; contexte: ContexteRequete }

function serveur(users: AuthUser[], extra: Record<string, unknown> = {}) {
  const appels: Appel[] = [];
  const mfa = new MfaEnMemoire(comptesDe(users));
  const journalCompte = async (userId: string, action: ActionCompte, detail: Record<string, unknown>, portee: string) => {
    appels.push({ userId, action, detail, portee, contexte: contexteRequete() });
  };
  const app = buildServer({
    queue: new FakeQueue(),
    auth: { users: new UtilisateursFaux(users, mfa), secret: SECRET, mfa, journalCompte, ...extra },
  });
  return { app, mfa, appels };
}

const agent: AuthUser = { id: 'u1', tenantId: 't1', email: 'a@b.co', role: 'agent', passwordHash: hashPasswordSync('pw') };
const connexions = (appels: Appel[]) => appels.filter((a) => a.action === 'connexion.reussie');

describe('la connexion réussie entre au journal, avec son origine', () => {
  it('🔴 par mot de passe : une ligne dans l’espace ouvert, l’IP de Cloudflare, le navigateur, la console', async () => {
    const { app, appels } = serveur([agent]);
    const res = await app.inject({ method: 'POST', url: '/auth/login', headers: { ...json, ...ORIGINE }, payload: { email: 'a@b.co', password: 'pw' } });
    expect(res.statusCode).toBe(200);
    expect(connexions(appels)).toEqual([
      { userId: 'u1', action: 'connexion.reussie', detail: { methode: 'mot_de_passe' }, portee: 'compte', contexte: VUE },
    ]);
    await app.close();
  });

  it('un mot de passe faux n’écrit aucune connexion réussie', async () => {
    const { app, appels } = serveur([agent]);
    const res = await app.inject({ method: 'POST', url: '/auth/login', headers: json, payload: { email: 'a@b.co', password: 'non' } });
    expect(res.statusCode).toBe(401);
    expect(connexions(appels)).toEqual([]);
    await app.close();
  });

  it('🔴 après le second facteur, la ligne le dit', async () => {
    const { app, mfa, appels } = serveur([agent]);
    mfa.poserFacteur('a@b.co');
    const res = await connecter(app, mfa, 'a@b.co', 'pw');
    expect(res.statusCode).toBe(200);
    expect(connexions(appels).map((a) => a.detail)).toEqual([{ methode: 'mot_de_passe', secondFacteur: true }]);
    await app.close();
  });

  it('🔴 à plusieurs espaces : rien avant le choix, puis une ligne dans l’espace choisi', async () => {
    const { app, appels } = serveur([
      { id: 'u1', tenantId: 't-alpha', email: 'a@b.co', role: 'agent', passwordHash: hashPasswordSync('pw') },
      { id: 'u2', tenantId: 't-beta', email: 'a@b.co', role: 'agent', passwordHash: hashPasswordSync('pw') },
    ]);
    const choix = await app.inject({ method: 'POST', url: '/auth/login', headers: json, payload: { email: 'a@b.co', password: 'pw' } });
    const { choiceToken } = choix.json<{ choiceToken: string }>();
    expect(connexions(appels)).toEqual([]);
    await app.inject({ method: 'POST', url: '/auth/choose-workspace', headers: { ...json, ...ORIGINE }, payload: { choiceToken, tenantId: 't-beta' } });
    // La méthode qui a prouvé l'adresse voyage dans le jeton de choix (lot J2) : la ligne dit « mot de passe ».
    expect(connexions(appels)).toEqual([
      { userId: 'u2', action: 'connexion.reussie', detail: { methode: 'mot_de_passe', choixEspace: true }, portee: 'compte', contexte: VUE },
    ]);
    await app.close();
  });

  it('🔴 à plusieurs espaces APRÈS le second facteur : la ligne écrite au choix le dit encore (lot J2)', async () => {
    const { app, mfa, appels } = serveur([
      { id: 'u1', tenantId: 't-alpha', email: 'a@b.co', role: 'agent', passwordHash: hashPasswordSync('pw') },
      { id: 'u2', tenantId: 't-beta', email: 'a@b.co', role: 'agent', passwordHash: hashPasswordSync('pw') },
    ]);
    mfa.poserFacteur('a@b.co');
    const apresCode = await connecter(app, mfa, 'a@b.co', 'pw');
    const { choiceToken } = apresCode.json<{ choiceToken: string }>();
    expect(typeof choiceToken).toBe('string');
    await app.inject({ method: 'POST', url: '/auth/choose-workspace', headers: json, payload: { choiceToken, tenantId: 't-alpha' } });
    expect(connexions(appels).map((a) => a.detail)).toEqual([{ methode: 'mot_de_passe', secondFacteur: true, choixEspace: true }]);
    await app.close();
  });

  it('🔴 à plusieurs espaces APRÈS Google : la ligne écrite au choix dit « google » (lot J2, testé avec J3)', async () => {
    const { app, appels } = serveur([agent], {
      googleClientId: 'client',
      verifyGoogle: async () => ({ email: 'a@b.co', name: null, emailVerified: true, sub: 'g1' }),
      comptes: {
        retirerMotDePasseNonProuve: async () => false,
        getByEmail: async () => [
          { id: 'u1', tenantId: 't-alpha', tenantName: 'Alpha', role: 'agent', disabled: false },
          { id: 'u2', tenantId: 't-beta', tenantName: 'Beta', role: 'agent', disabled: false },
        ],
        createTenantWithAdmin: async () => { throw new Error('aucune création attendue'); },
      },
    });
    const g = await app.inject({ method: 'POST', url: '/auth/google', headers: json, payload: { idToken: 'X' } });
    const { choiceToken } = g.json<{ choiceToken: string }>();
    expect(typeof choiceToken).toBe('string');
    expect(connexions(appels)).toEqual([]);
    await app.inject({ method: 'POST', url: '/auth/choose-workspace', headers: json, payload: { choiceToken, tenantId: 't-beta' } });
    expect(connexions(appels).map((a) => [a.userId, a.detail])).toEqual([['u2', { methode: 'google', choixEspace: true }]]);
    await app.close();
  });

  it('un jeton de choix signé avant le lot J2 (sans méthode) : la ligne dit « choix_espace », jamais un second facteur inventé', async () => {
    const { app, appels } = serveur([
      { id: 'u1', tenantId: 't-alpha', email: 'a@b.co', role: 'agent', passwordHash: hashPasswordSync('pw') },
    ]);
    const ancien = await signChoice({ email: 'a@b.co', comptes: [{ userId: 'u1', tenantId: 't-alpha', role: 'agent' }] }, SECRET);
    await app.inject({ method: 'POST', url: '/auth/choose-workspace', headers: json, payload: { choiceToken: ancien, tenantId: 't-alpha' } });
    expect(connexions(appels).map((a) => a.detail)).toEqual([{ methode: 'choix_espace', choixEspace: true }]);
    await app.close();
  });
});

describe('les gestes sur le mot de passe entrent au journal, dans chaque espace de l’identité', () => {
  it('🔴 un lien demandé pour une adresse connue s’écrit ; une adresse inconnue n’écrit rien, et la réponse est la même', async () => {
    const { app, appels } = serveur([agent], {
      tokens: { create: async () => 'jeton' },
      sendEmail: async () => {},
      appUrl: 'https://console.test',
      comptes: { compteAReinitialiser: async (email: string) => (email === 'a@b.co' ? { id: 'u1', langue: 'fr' as const, espaces: ['t1'] } : null) },
    });
    const connue = await app.inject({ method: 'POST', url: '/auth/forgot-password', headers: { ...json, ...ORIGINE }, payload: { email: 'a@b.co' } });
    const inconnue = await app.inject({ method: 'POST', url: '/auth/forgot-password', headers: json, payload: { email: 'x@y.co' } });
    expect(connue.body).toBe(inconnue.body);
    expect(appels).toEqual([{ userId: 'u1', action: 'mot_de_passe.lien_demande', detail: {}, portee: 'identite', contexte: VUE }]);
    await app.close();
  });

  it('🔴 un mot de passe réinitialisé par lien s’écrit', async () => {
    const { app, appels } = serveur([agent], {
      tokens: { consume: async () => 'u1' },
      comptes: { setPassword: async () => true },
    });
    const res = await app.inject({ method: 'POST', url: '/auth/reset-password', headers: json, payload: { token: 'jeton', password: 'nouveau-mot-de-passe' } });
    expect(res.statusCode).toBe(200);
    expect(appels.map((a) => [a.userId, a.action, a.portee])).toEqual([['u1', 'mot_de_passe.reinitialise', 'identite']]);
    await app.close();
  });

  it('🔴 un mot de passe changé s’écrit ; un mot de passe actuel faux, non', async () => {
    const { app, appels } = serveur([agent], {
      comptes: { getPasswordHash: async () => hashPasswordSync('pw'), setPassword: async () => true },
    });
    const login = await app.inject({ method: 'POST', url: '/auth/login', headers: json, payload: { email: 'a@b.co', password: 'pw' } });
    const { token } = login.json<{ token: string }>();
    const changer = (actuel: string) => app.inject({
      method: 'POST', url: '/auth/change-password', headers: { ...json, authorization: `Bearer ${token}` },
      payload: { currentPassword: actuel, newPassword: 'nouveau-mot-de-passe' },
    });
    expect((await changer('faux')).statusCode).toBe(401);
    expect((await changer('pw')).statusCode).toBe(200);
    expect(appels.filter((a) => a.action !== 'connexion.reussie').map((a) => [a.userId, a.action, a.portee])).toEqual([
      ['u1', 'mot_de_passe.change', 'identite'],
    ]);
    await app.close();
  });
});
