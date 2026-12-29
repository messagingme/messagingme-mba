import { describe, it, expect } from 'vitest';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Fastify from 'fastify';
import {
  adresseDeMeta, DUREE_ETAT_REDIRECTION_MS, lireEtat, registerEmbeddedSignupRetour, signerEtat, type EmbeddedSignupRetourDeps, type IssueTerminer,
} from '../src/http/embedded-signup-retour';
import { adresseDuLien } from '../src/mcp/connexion-numero';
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
  function monter(
    issue: IssueTerminer | Error = { ok: true, connected: true, aActiver: false }, autorise: boolean | Error = true,
    consoleDe: () => string = () => 'https://console.exemple.test', numeroActif: boolean | Error = false,
  ) {
    const departs: number[] = [];
    const terminees: Array<{ tenant: string; userId: string; code: string; adresse: string; depart: { coexistence: boolean; historique: boolean } }> = [];
    const annulees: Array<{ tenant: string; raison: string | null }> = [];
    const reprises: Array<{ tenant: string; auteur: unknown; depart: { coexistence: boolean } }> = [];
    const deps: EmbeddedSignupRetourDeps = {
      secret: SECRET,
      adresseRetour: 'https://api.exemple.test/embedded-signup/retour',
      adresseConsole: 'https://console.exemple.test/',
      consoleDe: async () => consoleDe(),
      autorise: async (_tenant, _userId, departLe) => { departs.push(departLe); if (autorise instanceof Error) throw autorise; return autorise; },
      numeroActif: async () => { if (numeroActif instanceof Error) throw numeroActif; return numeroActif; },
      terminer: async (tenant, auteur, code, adresse, depart) => {
        terminees.push({ tenant, userId: auteur.auth.userId, code, adresse, depart });
        if (issue instanceof Error) throw issue;
        return issue;
      },
      annulee: async (tenant, _auteur, raison) => { annulees.push({ tenant, raison }); },
      versMeta: (etat, coexistence) => `https://www.facebook.com/dialogue?coexistence=${coexistence}&state=${encodeURIComponent(etat)}`,
      reprise: async (tenant, auteur, depart) => { reprises.push({ tenant, auteur, depart }); },
    };
    const app = Fastify();
    registerEmbeddedSignupRetour(app, deps);
    return { app, terminees, annulees, departs, reprises };
  }
  const etat = (viaLien = false) => encodeURIComponent(signerEtat(SECRET, { ...E, viaLien }));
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

  it('🔴 parti de la page du lien, chaque issue y ramène ; ce qui se reprend rend l’état à la page, qui a pu perdre son jeton', async () => {
    const state = etat(true);
    const cas: Array<[IssueTerminer | Error, string]> = [
      [{ ok: true, connected: true, aActiver: false }, 'connexion=ok'],
      [{ ok: true, connected: true, aActiver: true }, 'connexion=a_activer'],
      [{ ok: true, connected: false }, `connexion=sans_numero#${state}`],
      // Il faut un ordinateur, où Meta dit lequel : reprendre ici rendrait la même issue.
      [{ ok: false, cause: 'plusieurs_comptes' }, 'connexion=echec&cause=plusieurs_comptes'],
      [{ ok: false, cause: 'rattache_ailleurs' }, `connexion=echec&cause=rattache_ailleurs#${state}`],
      [new Error('Meta injoignable'), `connexion=echec#${state}`],
    ];
    for (const [issue, attendu] of cas) {
      const m = monter(issue);
      expect(lieu(await m.app.inject({ method: 'GET', url: `/embedded-signup/retour?code=C&state=${state}` })), attendu).toBe(`https://console.exemple.test/brancher?${attendu}`);
    }
    expect(lieu(await monter().app.inject({ method: 'GET', url: `/embedded-signup/retour?error=x&state=${state}` }))).toBe(`https://console.exemple.test/brancher?connexion=annulee#${state}`);
    expect(lieu(await monter(undefined, false).app.inject({ method: 'GET', url: `/embedded-signup/retour?code=C&state=${etat(true)}` }))).toBe('https://console.exemple.test/brancher?connexion=lien_invalide');
    // Un état qu'on ne sait pas lire ne dit pas d'où il vient : la console.
    expect(lieu(await monter().app.inject({ method: 'GET', url: `/embedded-signup/retour?code=C&state=${etat(true)}x` }))).toBe('https://console.exemple.test/connecter-whatsapp?connexion=lien_invalide');
  });

  it('🔴 la page du lien revient au domaine où elle était ouverte, le seul où l’onglet garde le jeton : celui de l’agence pour son client, le nôtre pour l’agence', async () => {
    const chez = monter(undefined, true, () => 'https://paul.agences.exemple');
    const retour = async (state: string) => lieu(await chez.app.inject({ method: 'GET', url: `/embedded-signup/retour?code=C&state=${state}` }));
    const aller = (viaLien: boolean) => retour(etat(viaLien));
    const depuis = (page: string) => encodeURIComponent(signerEtat(SECRET, { ...E, viaLien: true, page }));
    // Le même espace, deux pages de départ : la sienne, sous le nom de son agence, et celle que l'agence ouvre chez nous.
    expect(await retour(depuis('https://paul.agences.exemple'))).toBe('https://paul.agences.exemple/brancher?connexion=ok');
    expect(await retour(depuis('https://console.exemple.test'))).toBe('https://console.exemple.test/brancher?connexion=ok');
    // Un état qui ne le dit pas : chez nous. La console, elle, revient à celle de l'espace.
    expect(await aller(true)).toBe('https://console.exemple.test/brancher?connexion=ok');
    expect(await aller(false)).toBe('https://paul.agences.exemple/connecter-whatsapp?connexion=ok');
    // La même adresse que celle du lien, au jeton près : c'est ce qui rend le jeton à la page.
    const [page] = adresseDuLien('https://console.exemple.test/', 'JETON').split('#');
    expect((await aller(true)).split('?')[0]).toBe(page);
  });

  it('🔴 dans le câblage, une seule fabrique du lien de l’IA, et le domaine du retour choisi parmi NOS adresses, jamais recopié de l’en-tête', () => {
    const source = readFileSync(join(process.cwd(), 'src', 'index.ts'), 'utf8');
    expect(source.match(/signLienNumero\(/g)).toHaveLength(1);
    expect(source).toMatch(/signerLien: \(lien\) => signLienNumero\(lien, config\.AUTH_SECRET\),\s+etat: [^\n]+\s+urlConsole: config\.APP_URL,/);
    expect(source).toMatch(/adresseRetour: adresseRetourEs,\s+adresseConsole: config\.APP_URL,/);
    expect(source).toMatch(/const page = e\.viaLien \? await adresses\.consoleDeLaPage\(e\.origine\) : undefined;/);
    expect(source).toMatch(/signerEtat\(config\.AUTH_SECRET, \{ \.\.\.e, \.\.\.\(page === undefined \? \{\} : \{ page \}\) \}\)/);
  });

  it('🔴 le numéro devenu actif depuis le départ : le lien de l’IA ne relie plus rien, même d’un état signé avant ; la console, si', async () => {
    const m = monter(undefined, true, undefined, true);
    const aller = async (viaLien: boolean) => lieu(await m.app.inject({ method: 'GET', url: `/embedded-signup/retour?code=C&state=${etat(viaLien)}` }));
    expect(await aller(true)).toBe('https://console.exemple.test/brancher?connexion=ok');
    expect(m.terminees).toEqual([]);
    expect(await aller(false)).toBe('https://console.exemple.test/connecter-whatsapp?connexion=ok');
    expect(m.terminees).toHaveLength(1);
    // Illisible : dans le doute, rien n'est relié.
    const panne = monter(undefined, true, undefined, new Error('base muette'));
    expect(lieu(await panne.app.inject({ method: 'GET', url: `/embedded-signup/retour?code=C&state=${etat(true)}` }))).toMatch(/^https:\/\/console\.exemple\.test\/brancher\?connexion=echec#/);
    expect(panne.terminees).toEqual([]);
  });

  describe('GET /embedded-signup/reprendre, le bouton d’une page revenue sans son jeton', () => {
    const reprendre = async (m: ReturnType<typeof monter>, state: string) => {
      const res = await m.app.inject({ method: 'GET', url: `/embedded-signup/reprendre?state=${state}` });
      expect(res.statusCode).toBe(303);
      return lieu(res);
    };

    it('🔴 l’état rendu par l’annulation repart chez Meta TEL QUEL (l’échéance ne bouge pas), et l’ouverture se trace', async () => {
      const m = monter();
      const depart = Date.now() - 50 * 60_000;
      const state = signerEtat(SECRET, { ...E, viaLien: true, historique: true }, depart);
      const retour = lieu(await m.app.inject({ method: 'GET', url: `/embedded-signup/retour?error=access_denied&state=${encodeURIComponent(state)}` }));
      expect(await reprendre(m, retour.split('#')[1]!)).toBe(`https://www.facebook.com/dialogue?coexistence=true&state=${encodeURIComponent(state)}`);
      expect(m.reprises).toEqual([{ tenant: T, auteur: { auth: { userId: 'u1', viaLien: true } }, depart: { coexistence: true } }]);
      // La même relecture qu'au retour, à l'heure du départ d'origine.
      expect(m.departs).toEqual([Math.floor(depart / 1000), Math.floor(depart / 1000)]);
      expect(m.terminees).toEqual([]);
    });

    it('🔴 état échu, retouché ou absent, ou parti de la console : la page du lien le dit, rien ne repart', async () => {
      const m = monter();
      const echu = signerEtat(SECRET, { ...E, viaLien: true }, Date.now() - DUREE_ETAT_REDIRECTION_MS - 1000);
      for (const state of [encodeURIComponent(echu), `${etat(true)}x`, '', etat(false)]) {
        expect(await reprendre(m, state)).toBe('https://console.exemple.test/brancher?connexion=lien_invalide');
      }
      expect(m.reprises).toEqual([]);
      expect(m.departs).toEqual([]);
    });

    it('🔴 membre retiré, ou relecture en panne : refusé ; numéro déjà actif : « relié » ; dans le doute, la page garde son bouton', async () => {
      for (const autorise of [false, new Error('base injoignable')]) {
        const m = monter(undefined, autorise);
        expect(await reprendre(m, etat(true))).toBe('https://console.exemple.test/brancher?connexion=lien_invalide');
        expect(m.reprises).toEqual([]);
      }
      const actif = monter(undefined, true, undefined, true);
      expect(await reprendre(actif, etat(true))).toBe('https://console.exemple.test/brancher?connexion=ok');
      const panne = monter(undefined, true, undefined, new Error('base muette'));
      const state = etat(true);
      expect(await reprendre(panne, state)).toBe(`https://console.exemple.test/brancher?connexion=echec#${state}`);
      expect([...actif.reprises, ...panne.reprises]).toEqual([]);
    });

    it('la page ouverte sous le nom d’une agence : la réponse y revient', async () => {
      const chez = encodeURIComponent(signerEtat(SECRET, { ...E, viaLien: true, page: 'https://paul.agences.exemple' }));
      expect(await reprendre(monter(undefined, false), chez)).toBe('https://paul.agences.exemple/brancher?connexion=lien_invalide');
    });
  });

  it('🔴 l’autorisation se relit avec l’heure du DÉPART, pas celle du retour : un compte repris entre-temps ferme l’état', async () => {
    const m = monter();
    const depart = Date.now() - 10 * 60_000;
    await m.app.inject({ method: 'GET', url: `/embedded-signup/retour?code=C&state=${encodeURIComponent(signerEtat(SECRET, E, depart))}` });
    expect(m.departs).toEqual([Math.floor(depart / 1000)]);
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
