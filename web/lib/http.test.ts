import { describe, it, expect, vi, afterEach } from 'vitest';
import { ApiError, attenteDemandee, langue, langueDeLEcran, messageDErreur, request, requestBlob } from './http';
import { OFFRE_REFUSEE_EVENT } from './offre';

/**
 * LE TEXTE QU'UN ÉCRAN AFFICHE QUAND L'API ÉCHOUE (2026-09-22).
 *
 * 🔴 Tous les écrans affichent `err.message` tel quel. Sur une panne de l'API, ce texte était « Internal
 * Server Error » (opaque et en anglais, voulu côté serveur) ou « Erreur 502 » (Cloudflare remplace le corps
 * des 5xx par une page HTML) : aucun des deux ne dit quoi faire.
 */
describe('messageDErreur', () => {
  it('une raison que le serveur a écrite passe telle quelle, quel que soit le statut', () => {
    expect(messageDErreur(422, { error: 'l’essai a échoué : délai dépassé' }, 'fr')).toBe('l’essai a échoué : délai dépassé');
    // Un 503 « non configuré » dit quelque chose que la phrase générique effacerait.
    expect(messageDErreur(503, { error: 'aide indisponible (non configurée)' }, 'fr')).toBe('aide indisponible (non configurée)');
  });

  it('🔴 la panne opaque du serveur devient une phrase, qui garde le statut', () => {
    expect(messageDErreur(500, { error: 'Internal Server Error' }, 'fr')).toBe('Incident de notre côté (erreur 500). Réessayez dans un instant.');
    expect(messageDErreur(500, { error: 'Internal Server Error' }, 'en')).toBe('Something went wrong on our side (error 500). Try again in a moment.');
  });

  it('🔴 la page HTML de Cloudflare (corps illisible) aussi', () => {
    expect(messageDErreur(502, null, 'fr')).toBe('Incident de notre côté (erreur 502). Réessayez dans un instant.');
  });

  it('un 4xx sans raison garde son repli court, et un `error` qui n’est pas un texte n’est pas affiché', () => {
    expect(messageDErreur(404, null, 'fr')).toBe('Erreur 404');
    expect(messageDErreur(404, null, 'en')).toBe('Error 404');
    expect(messageDErreur(400, { error: { code: 'x' } }, 'fr')).toBe('Erreur 400');
    expect(messageDErreur(400, { error: '  ' }, 'fr')).toBe('Erreur 400');
  });
});

describe('request', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('🔴 c’est bien ce texte qui remonte à l’écran : la fonction est BRANCHÉE, pas seulement écrite', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'Internal Server Error' }), {
      status: 500, headers: { 'content-type': 'application/json' },
    })));
    // Un POST n'est jamais rejoué : un seul appel, et l'erreur tout de suite.
    const err = await request('/tenants/t1/support', { method: 'POST', body: '{}' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(500);
    expect((err as ApiError).message).toBe('Incident de notre côté (erreur 500). Réessayez dans un instant.');
  });

  it('🔴 un 429 porte l’attente que le serveur demande (`retry-after`) : l’enregistrement automatique s’y met en pause', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'trop de requêtes, patientez un instant' }), {
      status: 429, headers: { 'content-type': 'application/json', 'retry-after': '42' },
    })));
    const err = await request('/tenants/t1/workflows/w1', { method: 'PATCH', body: '{}' }).catch((e: unknown) => e);
    expect((err as ApiError).status).toBe(429);
    expect((err as ApiError).attenteMs).toBe(42_000);
  });

  it('sans `retry-after` lisible, aucune attente : l’appelant prend la sienne', async () => {
    expect(attenteDemandee(null)).toBeUndefined();
    expect(attenteDemandee('demain')).toBeUndefined();
    expect(attenteDemandee('')).toBeUndefined();
    expect(attenteDemandee('0')).toBe(0);
  });
});

/**
 * LE REFUS DE L'OFFRE (402, lot 6) : la coquille en est prévenue pour afficher le lien vers `/offre`, et l'écran garde
 * la phrase du serveur dans son erreur habituelle.
 */
describe('un 402 de l’offre', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  async function appeler(status: number, corps: unknown, methode = 'POST'): Promise<{ err: unknown; recus: unknown[] }> {
    const fenetre = Object.assign(new EventTarget(), { localStorage: { getItem: () => null } });
    vi.stubGlobal('window', fenetre);
    vi.stubGlobal('localStorage', fenetre.localStorage);
    const recus: unknown[] = [];
    fenetre.addEventListener(OFFRE_REFUSEE_EVENT, (e) => recus.push((e as CustomEvent).detail));
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(corps), { status, headers: { 'content-type': 'application/json' } })));
    const err = await request('/tenants/t1/contacts', methode === 'GET' ? {} : { method: methode, body: '{}' }).catch((e: unknown) => e);
    return { err, recus };
  }

  it('🔴 prévient la coquille avec la phrase du serveur, et l’écran reçoit la même phrase', async () => {
    const phrase = 'Limite de votre offre atteinte : 100 contacts. Passez en Pro pour la lever : https://console.test/offre';
    const { err, recus } = await appeler(402, { error: phrase, code: 'plan_limit_reached', limite: 'contacts', max: 100, upgradeUrl: 'u' });
    expect(recus).toEqual([{ code: 'plan_limit_reached', phrase }]);
    expect((err as ApiError).status).toBe(402);
    expect((err as ApiError).message).toBe(phrase);
  });

  it('🔴 une LECTURE refusée ne prévient personne : l’écran se dégrade seul, sans bandeau à chaque visite', async () => {
    const { err, recus } = await appeler(402, { error: 'Votre offre ne comprend pas le RCS.', code: 'plan_feature_unavailable' }, 'GET');
    expect(recus).toEqual([]);
    expect((err as ApiError).status).toBe(402);
  });

  it('un autre refus ne prévient personne (un 402 sans code d’offre, un 403)', async () => {
    expect((await appeler(402, { error: 'autre chose' })).recus).toEqual([]);
    expect((await appeler(403, { error: 'interdit', code: 'plan_feature_unavailable' })).recus).toEqual([]);
  });
});

/**
 * LA LANGUE DES MESSAGES D'ERREUR SUIT CELLE DE L'ÉCRAN (aide à la connexion, lot 2) : quand la console prend la langue
 * du navigateur sans la mémoriser, `langue()` doit la lire aussi, sinon une console affichée en anglais garde ses erreurs
 * en français. La même règle que `LocaleProvider` (`langueInitiale`), lue sur `window.navigator`, jamais sur le
 * `navigator` global de Node, qui dirait la langue de la machine qui fait tourner les tests.
 */
describe('langue() des messages d’erreur', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  const fenetre = (o: { memorisee?: string | null; navigateur?: string; recherche?: string }) => ({
    localStorage: { getItem: () => o.memorisee ?? null },
    location: { search: o.recherche ?? '' },
    ...(o.navigateur === undefined ? {} : { navigator: { language: o.navigateur } }),
  });

  it('🔴 sans choix mémorisé, la langue du navigateur', () => {
    vi.stubGlobal('window', fenetre({ navigateur: 'en-US' }));
    expect(langue()).toBe('en');
    vi.stubGlobal('window', fenetre({ navigateur: 'fr-FR' }));
    expect(langue()).toBe('fr');
    // Une console en espagnol a l'anglais pour base : ses erreurs sont en anglais, jamais en français.
    vi.stubGlobal('window', fenetre({ navigateur: 'es-ES' }));
    expect(langue()).toBe('en');
    // La langue envoyée au serveur, elle, reste la vraie : ses e-mails et le nom de son espace seront en espagnol.
    expect(langueDeLEcran()).toBe('es');
  });

  it('le choix mémorisé l’emporte sur le navigateur, et l’adresse sur les deux', () => {
    vi.stubGlobal('window', fenetre({ memorisee: 'fr', navigateur: 'en-US' }));
    expect(langue()).toBe('fr');
    vi.stubGlobal('window', fenetre({ memorisee: 'fr', navigateur: 'en-US', recherche: '?lang=en' }));
    expect(langue()).toBe('en');
  });

  it('une fenêtre sans navigateur, ou sans stockage lisible : l’anglais, jamais une erreur', () => {
    vi.stubGlobal('window', fenetre({}));
    expect(langue()).toBe('en');
    vi.stubGlobal('window', { localStorage: { getItem: () => { throw new Error('bloqué'); } }, location: { search: '' } });
    expect(langue()).toBe('en');
  });
});

/**
 * 🔴 LES FICHIERS QUE LA CONSOLE OUVRE EN URL D'OBJET SONT RETYPÉS ICI (passage 2 de l'audit, 2026-11-17) : le type vient
 * de l'expéditeur, et une URL `blob:` vit dans l'origine de la session.
 */
describe('requestBlob : le type gardé', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  async function lire(type: string): Promise<Blob> {
    const fenetre = Object.assign(new EventTarget(), { localStorage: { getItem: () => null } });
    vi.stubGlobal('window', fenetre);
    vi.stubGlobal('localStorage', fenetre.localStorage);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<script>alert(1)</script>', { status: 200, headers: { 'content-type': type } })));
    return requestBlob('/tenants/t1/conversations/c1/messages/m1/media');
  }

  it('🔴 un « vocal » annoncé en HTML ou en SVG revient en octets bruts, octets intacts', async () => {
    const html = await lire('text/html');
    expect(html.type).toBe('application/octet-stream');
    expect(await html.text()).toBe('<script>alert(1)</script>');
    expect((await lire('image/svg+xml')).type).toBe('application/octet-stream');
  });

  it('un vrai vocal garde son type, pour que le lecteur le joue', async () => {
    // Le navigateur normalise l'écriture des paramètres ; le type, lui, reste audio.
    expect((await lire('audio/ogg; codecs=opus')).type).toMatch(/^audio\/ogg;\s?codecs=opus$/);
  });
});
