import { describe, it, expect } from 'vitest';
import { createHmac } from 'node:crypto';
import Fastify from 'fastify';
import {
  adresseDeMeta, DUREE_ETAT_REDIRECTION_MS, lireEtat, registerEmbeddedSignupRetour, signerEtat, type EmbeddedSignupRetourDeps, type IssueTerminer,
} from '../src/http/embedded-signup-retour';
import { ISSUES_RETOUR } from '../web/lib/partage/parcours-connexion';

/**
 * LA CONNEXION DU NUMÉRO PAR REDIRECTION, SUR TÉLÉPHONE (plan `docs/superpowers/plans/2026-12-21-redirection-mobile.md`) :
 * l'état signé qui autorise la route de retour, l'adresse de Meta, et la route elle-même, qui renvoie TOUJOURS le client
 * sur la console avec une issue de la liste fermée.
 */
const SECRET = 'secret-de-test';
const T = 'aaaaaaaa-0000-4000-8000-000000000001';
const E = { tenantId: T, userId: 'u1', coexistence: true, viaLien: false };
const T0 = Date.parse('2026-12-21T16:00:00Z');

describe('l’état signé', () => {
  it('🔴 relu tel qu’il a été signé, pendant sa durée seulement', () => {
    const etat = signerEtat(SECRET, E, T0);
    expect(lireEtat(SECRET, etat, T0 + 1000)).toMatchObject({ t: T, u: 'u1', c: true });
    expect(lireEtat(SECRET, etat, T0 + 1000)?.l).toBeUndefined();
    expect(lireEtat(SECRET, etat, T0 + DUREE_ETAT_REDIRECTION_MS + 1)).toBeNull();
    expect(lireEtat(SECRET, signerEtat(SECRET, { ...E, viaLien: true }, T0), T0)?.l).toBe(true);
  });

  it('🔴 refusé falsifié, signé par un autre secret, ou mal formé : personne ne relie un numéro à l’espace d’un autre', () => {
    const etat = signerEtat(SECRET, E, T0);
    const [charge, sceau] = etat.split('.');
    const autreEspace = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(charge!, 'base64url').toString()), t: 'bbbbbbbb-0000-4000-8000-000000000002' })).toString('base64url');
    expect(lireEtat(SECRET, `${autreEspace}.${sceau}`, T0)).toBeNull();
    expect(lireEtat('autre-secret', etat, T0)).toBeNull();
    for (const mauvais of [undefined, 42, '', 'a.b', `${etat}.x`, `${charge}.`, 'x'.repeat(1001)]) {
      expect(lireEtat(SECRET, mauvais, T0), String(mauvais)).toBeNull();
    }
    // Signé, mais d'une forme inattendue (un espace qui n'est pas un identifiant).
    const forme = Buffer.from(JSON.stringify({ t: 'pas-un-uuid', u: 'u1', c: true, e: T0 + 60_000, n: 'x' })).toString('base64url');
    const signeForme = createHmac('sha256', SECRET).update(`es-redirection.v1.${forme}`).digest().toString('base64url');
    expect(lireEtat(SECRET, `${forme}.${signeForme}`, T0)).toBeNull();
  });

  it('deux départs ne donnent jamais le même état (aléa)', () => {
    expect(signerEtat(SECRET, E, T0)).not.toBe(signerEtat(SECRET, E, T0));
  });
});

describe('l’adresse de Meta', () => {
  it('🔴 la configuration, le code, l’adresse de retour, l’état et les extras de la coexistence', () => {
    const u = new URL(adresseDeMeta({
      appId: 'app-1', configId: 'cfg-1', graphVersion: 'v25.0', adresseRetour: 'https://api.exemple.test/embedded-signup/retour', etat: 'ETAT', coexistence: true,
    }));
    expect(`${u.origin}${u.pathname}`).toBe('https://www.facebook.com/v25.0/dialog/oauth');
    expect(Object.fromEntries(u.searchParams)).toMatchObject({
      client_id: 'app-1', config_id: 'cfg-1', response_type: 'code', override_default_response_type: 'true',
      redirect_uri: 'https://api.exemple.test/embedded-signup/retour', state: 'ETAT',
    });
    expect(JSON.parse(u.searchParams.get('extras')!)).toEqual({ setup: {}, featureType: 'whatsapp_business_app_onboarding', sessionInfoVersion: '3' });
    const ordinaire = new URL(adresseDeMeta({ appId: 'a', configId: 'c', graphVersion: 'v25.0', adresseRetour: 'https://r', etat: 'E', coexistence: false }));
    expect(JSON.parse(ordinaire.searchParams.get('extras')!)).toEqual({ setup: {} });
  });
});

describe('GET /embedded-signup/retour', () => {
  function monter(issue: IssueTerminer | Error = { ok: true, connected: true, aActiver: false }, autorise: boolean | Error = true, consoleDe: () => string = () => 'https://console.exemple.test') {
    const terminees: Array<{ tenant: string; userId: string; code: string; adresse: string; depart: { coexistence: boolean; historique: boolean } }> = [];
    const annulees: Array<{ tenant: string; raison: string | null }> = [];
    const deps: EmbeddedSignupRetourDeps = {
      secret: SECRET,
      adresseRetour: 'https://api.exemple.test/embedded-signup/retour',
      adresseConsole: 'https://console.exemple.test/',
      consoleDe: async () => consoleDe(),
      autorise: async () => { if (autorise instanceof Error) throw autorise; return autorise; },
      terminer: async (tenant, auteur, code, adresse, depart) => {
        terminees.push({ tenant, userId: auteur.auth.userId, code, adresse, depart });
        if (issue instanceof Error) throw issue;
        return issue;
      },
      annulee: async (tenant, _auteur, raison) => { annulees.push({ tenant, raison }); },
    };
    const app = Fastify();
    registerEmbeddedSignupRetour(app, deps);
    return { app, terminees, annulees };
  }
  const etat = () => encodeURIComponent(signerEtat(SECRET, E));
  const lieu = (res: { headers: Record<string, unknown> }) => String(res.headers['location']);

  it('🔴 un code et un état valides : la connexion avec la MÊME adresse de retour, puis la console dit « relié »', async () => {
    const m = monter();
    const res = await m.app.inject({ method: 'GET', url: `/embedded-signup/retour?code=CODE-1&state=${etat()}` });
    expect(res.statusCode).toBe(303);
    expect(lieu(res)).toBe('https://console.exemple.test/connecter-whatsapp?connexion=ok');
    expect(m.terminees).toEqual([{ tenant: T, userId: 'u1', code: 'CODE-1', adresse: 'https://api.exemple.test/embedded-signup/retour', depart: { coexistence: true, historique: false } }]);
  });

  it('🔴 le membre n’est plus admin de l’espace, ou sa relecture échoue : rien n’est relié ni tracé', async () => {
    for (const autorise of [false, new Error('base injoignable')]) {
      const m = monter(undefined, autorise);
      const res = await m.app.inject({ method: 'GET', url: `/embedded-signup/retour?code=C&state=${etat()}` });
      expect(lieu(res)).toBe('https://console.exemple.test/connecter-whatsapp?connexion=lien_invalide');
      const annule = await m.app.inject({ method: 'GET', url: `/embedded-signup/retour?error=x&state=${etat()}` });
      expect(lieu(annule)).toContain('connexion=lien_invalide');
      expect(m.terminees).toEqual([]);
      expect(m.annulees).toEqual([]);
    }
  });

  it('🔴 parti de la console d’une agence, le client y revient ; adresse illisible, il revient quand même', async () => {
    const chez = monter(undefined, true, () => 'https://paul.agences.exemple');
    expect(lieu(await chez.app.inject({ method: 'GET', url: `/embedded-signup/retour?code=C&state=${etat()}` }))).toBe('https://paul.agences.exemple/connecter-whatsapp?connexion=ok');
    const panne = monter(undefined, true, () => { throw new Error('base muette'); });
    expect(lieu(await panne.app.inject({ method: 'GET', url: `/embedded-signup/retour?code=C&state=${etat()}` }))).toBe('https://console.exemple.test/connecter-whatsapp?connexion=ok');
  });

  it('🔴 aucun retour ne mène hors de nos adresses : un état d’avant, signé avec un domaine propre, ramène à la console de l’espace', async () => {
    const chez = monter(undefined, true, () => 'https://paul.agences.exemple');
    const [charge] = signerEtat(SECRET, E).split('.');
    const avecDepart = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(charge!, 'base64url').toString()), o: 'https://app.paul.fr' })).toString('base64url');
    const signe = `${avecDepart}.${createHmac('sha256', SECRET).update(`es-redirection.v1.${avecDepart}`).digest('base64url')}`;
    expect(lireEtat(SECRET, signe)).not.toBeNull();
    expect(lieu(await chez.app.inject({ method: 'GET', url: `/embedded-signup/retour?code=C&state=${encodeURIComponent(signe)}` }))).toBe('https://paul.agences.exemple/connecter-whatsapp?connexion=ok');
  });

  it('🔴 un état faux ou absent : rien n’est relié, la console dit « lien invalide »', async () => {
    const m = monter();
    for (const url of ['/embedded-signup/retour?code=C', `/embedded-signup/retour?code=C&state=${etat()}x`]) {
      const res = await m.app.inject({ method: 'GET', url });
      expect(lieu(res)).toBe('https://console.exemple.test/connecter-whatsapp?connexion=lien_invalide');
    }
    expect(m.terminees).toEqual([]);
    expect(m.annulees).toEqual([]);
  });

  it('le client a quitté chez Meta : la trace avec la raison réduite à un identifiant, et la console dit « pas au bout »', async () => {
    const m = monter();
    const res = await m.app.inject({ method: 'GET', url: `/embedded-signup/retour?error=access_denied&error_reason=user_denied&error_description=texte%20libre&state=${etat()}` });
    expect(lieu(res)).toBe('https://console.exemple.test/connecter-whatsapp?connexion=annulee');
    expect(m.annulees).toEqual([{ tenant: T, raison: 'user_denied' }]);
    const libre = await m.app.inject({ method: 'GET', url: `/embedded-signup/retour?error_reason=${encodeURIComponent('<script>')}&state=${etat()}` });
    expect(lieu(libre)).toContain('connexion=annulee');
    expect(m.annulees[1]).toEqual({ tenant: T, raison: null });
    expect(m.terminees).toEqual([]);
  });

  it('chaque issue de la connexion a son retour, et une panne aussi', async () => {
    const cas: Array<[IssueTerminer | Error, string]> = [
      [{ ok: true, connected: true, aActiver: true }, 'connexion=a_activer'],
      [{ ok: true, connected: false }, 'connexion=sans_numero'],
      [{ ok: false, cause: 'rattache_ailleurs' }, 'connexion=echec&cause=rattache_ailleurs'],
      [{ ok: false, cause: null }, 'connexion=echec'],
      [new Error('Meta injoignable'), 'connexion=echec'],
    ];
    for (const [issue, attendu] of cas) {
      const m = monter(issue);
      const res = await m.app.inject({ method: 'GET', url: `/embedded-signup/retour?code=C&state=${etat()}` });
      expect(lieu(res), attendu).toBe(`https://console.exemple.test/connecter-whatsapp?${attendu}`);
    }
  });

  it('🔴 la route n’écrit que des issues que la console sait dire', async () => {
    const vues = new Set<string>();
    const cas: Array<IssueTerminer | Error> = [
      { ok: true, connected: true, aActiver: false }, { ok: true, connected: true, aActiver: true }, { ok: true, connected: false },
      { ok: false, cause: null }, new Error('x'),
    ];
    for (const issue of cas) {
      const m = monter(issue);
      const res = await m.app.inject({ method: 'GET', url: `/embedded-signup/retour?code=C&state=${etat()}` });
      vues.add(new URL(lieu(res)).searchParams.get('connexion')!);
    }
    const m = monter();
    for (const url of ['/embedded-signup/retour?code=C', `/embedded-signup/retour?error=x&state=${etat()}`]) {
      vues.add(new URL(lieu(await m.app.inject({ method: 'GET', url }))).searchParams.get('connexion')!);
    }
    expect([...vues].sort()).toEqual([...ISSUES_RETOUR].sort());
  });
});
