import { describe, it, expect } from 'vitest';
import {
  CHEMIN_RETOUR_GMAIL, DUREE_ETAT_GMAIL_MS, adresseAutorisationGmail, lireEtatGmail, signerEtatGmail, type EtatGmail,
} from '../src/google/gmail-autorisation';
import { DROIT_GMAIL_SEND, echangerCodeGmail, type ConfigOauthGoogle } from '../src/google/oauth';
import type { CorpsGoogle, HttpGoogle, ReponseGoogle } from '../src/google/http';

/**
 * LA CONNEXION D'UNE BOÎTE GMAIL (plan 2026-12-06-gmail-smtp-email.md, tâche 4) : l'état signé qui voyage par Google,
 * l'adresse de Google, et l'échange du code qui exige le droit d'envoyer et un jeton durable.
 */

const SECRET = ['secret', 'de', 'test', 'auth'].join('-');
const T = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const MAINTENANT = 1_800_000_000_000;
const etat = (o: Partial<EtatGmail> = {}): EtatGmail => ({ tenantId: T, userId: 'u-1', boiteId: null, expireA: MAINTENANT + DUREE_ETAT_GMAIL_MS, ...o });

describe('l’état signé', () => {
  it('se relit tel quel', () => {
    const e = etat({ boiteId: B });
    expect(lireEtatGmail(signerEtatGmail(e, SECRET), SECRET, MAINTENANT)).toEqual(e);
  });

  it('🔴 modifié d’un caractère, il est refusé', () => {
    const s = signerEtatGmail(etat(), SECRET);
    const [charge, sig] = s.split('.') as [string, string];
    const autre = Buffer.from(JSON.stringify(etat({ tenantId: '33333333-3333-4333-8333-333333333333' }))).toString('base64url');
    expect(lireEtatGmail(`${autre}.${sig}`, SECRET, MAINTENANT)).toBeNull();
    const bascule = sig.startsWith('A') ? `B${sig.slice(1)}` : `A${sig.slice(1)}`;
    expect(lireEtatGmail(`${charge}.${bascule}`, SECRET, MAINTENANT)).toBeNull();
  });

  it('expiré, il est refusé', () => {
    expect(lireEtatGmail(signerEtatGmail(etat({ expireA: MAINTENANT }), SECRET), SECRET, MAINTENANT)).toBeNull();
  });

  it('signé avec un autre secret, il est refusé ; sans secret, rien ne se signe ni ne se lit', () => {
    const s = signerEtatGmail(etat(), SECRET);
    expect(lireEtatGmail(s, 'un-autre-secret', MAINTENANT)).toBeNull();
    expect(lireEtatGmail(s, '', MAINTENANT)).toBeNull();
    expect(() => signerEtatGmail(etat(), '')).toThrow();
  });

  it('trop long ou mal formé, il est refusé sans calcul', () => {
    expect(lireEtatGmail('a'.repeat(2001), SECRET, MAINTENANT)).toBeNull();
    expect(lireEtatGmail('sans-point', SECRET, MAINTENANT)).toBeNull();
    expect(lireEtatGmail('a.b.c', SECRET, MAINTENANT)).toBeNull();
  });
});

describe('l’adresse de Google', () => {
  it('porte les droits, offline, consent et select_account, l’état et l’adresse de retour', () => {
    const u = new URL(adresseAutorisationGmail({ clientId: 'cid', redirectUri: `https://console.exemple.fr${CHEMIN_RETOUR_GMAIL}`, etat: 'e.s' }));
    expect(`${u.origin}${u.pathname}`).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    const p = Object.fromEntries(u.searchParams);
    expect(p).toEqual({
      client_id: 'cid', redirect_uri: 'https://console.exemple.fr/settings/email/gmail', response_type: 'code',
      scope: 'openid email https://www.googleapis.com/auth/gmail.send', access_type: 'offline', prompt: 'consent select_account', state: 'e.s',
    });
    expect(p.scope).not.toContain('https://mail.google.com/');
  });

  it('présélectionne le compte d’une boîte à reconnecter', () => {
    const u = new URL(adresseAutorisationGmail({ clientId: 'cid', redirectUri: 'https://c/x', etat: 'e', loginHint: 'ventes@exemple.fr' }));
    expect(u.searchParams.get('login_hint')).toBe('ventes@exemple.fr');
  });
});

describe('echangerCodeGmail', () => {
  const appels: Array<Record<string, string>> = [];
  const google = (reponse: Partial<ReponseGoogle>): HttpGoogle => ({
    async requete(_m, _u, _e, corps?: CorpsGoogle) {
      appels.push(corps && 'form' in corps ? corps.form : {});
      return { status: reponse.status ?? 200, json: reponse.json ?? null, headers: {} };
    },
  });
  const cfg = (http: HttpGoogle): ConfigOauthGoogle => ({
    clientId: 'cid', clientSecret: 'cs', http, retry: { maxRetries: 0, sleep: async () => undefined },
    verifierIdentite: async (t) => (t === 'id-valide' ? { email: 'Ventes@Exemple.fr', name: null, emailVerified: true, sub: '1' } : null),
  });
  const jetons = (o: Record<string, unknown> = {}) => ({
    status: 200, json: { access_token: 'a', expires_in: 3599, refresh_token: 'r-1', scope: `openid email ${DROIT_GMAIL_SEND}`, id_token: 'id-valide', ...o },
  });

  it('envoie l’adresse de retour exacte et rend le jeton durable et l’adresse vérifiée', async () => {
    appels.length = 0;
    const r = await echangerCodeGmail(cfg(google(jetons())), 'code-1', 'https://console.exemple.fr/settings/email/gmail');
    expect(r).toEqual({ ok: true, jetonRafraichissement: 'r-1', email: 'Ventes@Exemple.fr' });
    expect(appels).toEqual([expect.objectContaining({ code: 'code-1', redirect_uri: 'https://console.exemple.fr/settings/email/gmail', grant_type: 'authorization_code' })]);
  });

  it('refuse un échange sans le droit d’envoyer (décoché chez Google)', async () => {
    expect(await echangerCodeGmail(cfg(google(jetons({ scope: 'openid email' }))), 'c', 'https://c/x')).toEqual({ ok: false, cause: 'droit' });
  });

  it('refuse un échange sans jeton de rafraîchissement', async () => {
    expect(await echangerCodeGmail(cfg(google(jetons({ refresh_token: undefined }))), 'c', 'https://c/x')).toEqual({ ok: false, cause: 'sans_jeton' });
  });

  it('un code déjà servi : refus « code »', async () => {
    expect(await echangerCodeGmail(cfg(google({ status: 400, json: { error: 'invalid_grant' } })), 'c', 'https://c/x')).toEqual({ ok: false, cause: 'code' });
  });

  it('une identité non vérifiée : refus « identite »', async () => {
    expect(await echangerCodeGmail(cfg(google(jetons({ id_token: 'id-faux' }))), 'c', 'https://c/x')).toEqual({ ok: false, cause: 'identite' });
  });
});
