import { describe, it, expect } from 'vitest';
import { creerFournisseurJetons, DUREE_JETON_DEFAUT_MS, MARGE_JETON_MS, PAUSE_APRES_REFUS_MS } from '../src/agent/jeton-oauth';
import type { SourceAppel } from '../src/agent/sources';
import type { AppelTransportConnecteur, ResultatTransportConnecteur, TransportConnecteurHttp } from '../src/agent/transport-connecteur-http';
import { preparerCreationSource, preparerPatchSource } from '../src/agent/source-configuration';

/** La connexion OAuth d'un connecteur (plan 2026-11-25) : le jeton se demande, se garde, se renouvelle. */

const source = (o: Partial<SourceAppel> = {}): SourceAppel => ({
  id: 's1', kind: 'http', baseUrl: 'https://api.exemple.com', authKind: 'oauth_password', authHeaderName: null,
  oauth: { tokenUrl: 'https://auth.exemple.com/token', clientId: 'api', username: 'demo', scope: 'openid' },
  authSecret: 'mot-de-passe', status: 'active', ...o,
});

function transport(reponses: ResultatTransportConnecteur[]): TransportConnecteurHttp & { appels: AppelTransportConnecteur[] } {
  const appels: AppelTransportConnecteur[] = [];
  return {
    appels,
    async executer(appel) { appels.push(appel); return reponses.shift() ?? { nature: 'reseau', dureeMs: 0 }; },
  };
}
const jeton = (j: string, expiresIn?: number): ResultatTransportConnecteur => ({
  nature: 'reponse', httpStatus: 200, dureeMs: 0,
  texte: JSON.stringify({ access_token: j, token_type: 'Bearer', ...(expiresIn === undefined ? {} : { expires_in: expiresIn }) }),
});

describe('le jeton OAuth d’un connecteur', () => {
  it('le demande par grant_type=password, en formulaire, à l’adresse du jeton, et le pose en Bearer', async () => {
    const t = transport([jeton('abc', 300)]);
    const r = await creerFournisseurJetons({ transport: t }).entetes(source());
    expect(r).toEqual({ ok: true, entetes: { accept: 'application/json', authorization: 'Bearer abc' } });
    expect(t.appels).toHaveLength(1);
    const a = t.appels[0]!;
    expect(a.url).toBe('https://auth.exemple.com/token');
    expect(a.methode).toBe('POST');
    expect(a.entetes['content-type']).toBe('application/x-www-form-urlencoded');
    const f = new URLSearchParams(String(a.corps ?? ''));
    expect(Object.fromEntries(f)).toEqual({ grant_type: 'password', client_id: 'api', username: 'demo', password: 'mot-de-passe', scope: 'openid' });
  });

  it('sans scope, n’en envoie pas', async () => {
    const t = transport([jeton('abc', 300)]);
    await creerFournisseurJetons({ transport: t }).entetes(source({ oauth: { tokenUrl: 'https://auth.exemple.com/token', clientId: 'api', username: 'demo', scope: '' } }));
    expect(new URLSearchParams(String(t.appels[0]!.corps ?? '')).has('scope')).toBe(false);
  });

  it('garde le jeton jusqu’à son échéance moins la marge, puis en redemande un', async () => {
    let maintenant = 1_000_000;
    const t = transport([jeton('j1', 300), jeton('j2', 300)]);
    const f = creerFournisseurJetons({ transport: t, maintenant: () => maintenant });
    expect(await f.entetes(source())).toMatchObject({ ok: true, entetes: { authorization: 'Bearer j1' } });
    maintenant += 300_000 - MARGE_JETON_MS - 1;
    expect(await f.entetes(source())).toMatchObject({ ok: true, entetes: { authorization: 'Bearer j1' } });
    expect(t.appels).toHaveLength(1);
    maintenant += 2;
    expect(await f.entetes(source())).toMatchObject({ ok: true, entetes: { authorization: 'Bearer j2' } });
    expect(t.appels).toHaveLength(2);
  });

  it('un mot de passe changé ne réutilise pas le jeton de l’ancien', async () => {
    const t = transport([jeton('j1', 300), jeton('j2', 300)]);
    const f = creerFournisseurJetons({ transport: t });
    await f.entetes(source());
    expect(await f.entetes(source({ authSecret: 'nouveau' }))).toMatchObject({ ok: true, entetes: { authorization: 'Bearer j2' } });
  });

  it('🔴 une adresse de base changée ne reçoit pas le jeton de l’ancienne : il se redemande (lot « parité du lot 1 », point 6)', async () => {
    const t = transport([jeton('j1', 3600), jeton('j2', 3600)]);
    const f = creerFournisseurJetons({ transport: t });
    await f.entetes(source());
    expect(await f.entetes(source({ baseUrl: 'https://ailleurs.exemple.net' }))).toMatchObject({ ok: true, entetes: { authorization: 'Bearer j2' } });
    expect(t.appels).toHaveLength(2);
    // Et l'adresse du jeton changée aussi : l'ancien jeton venait d'un autre serveur d'autorisation.
    const t2 = transport([jeton('k1', 3600), jeton('k2', 3600)]);
    const f2 = creerFournisseurJetons({ transport: t2 });
    await f2.entetes(source());
    const autreJeton = { tokenUrl: 'https://auth.ailleurs.net/token', clientId: 'api', username: 'demo', scope: 'openid' };
    expect(await f2.entetes(source({ oauth: autreJeton }))).toMatchObject({ ok: true, entetes: { authorization: 'Bearer k2' } });
  });

  it('oublier (après un 401 de l’API) fait redemander un jeton', async () => {
    const t = transport([jeton('j1', 300), jeton('j2', 300)]);
    const f = creerFournisseurJetons({ transport: t });
    await f.entetes(source());
    f.oublier('s1');
    expect(await f.entetes(source())).toMatchObject({ ok: true, entetes: { authorization: 'Bearer j2' } });
  });

  it('cent appels simultanés ne demandent qu’un jeton', async () => {
    const t = transport([jeton('j1', 300)]);
    const f = creerFournisseurJetons({ transport: t });
    const rs = await Promise.all(Array.from({ length: 100 }, () => f.entetes(source())));
    expect(rs.every((r) => r.ok)).toBe(true);
    expect(t.appels).toHaveLength(1);
  });

  it.each([
    [{ nature: 'reponse', httpStatus: 401, texte: '{}', dureeMs: 0 }, 'auth'],
    [{ nature: 'reponse', httpStatus: 400, texte: '{"error":"invalid_grant"}', dureeMs: 0 }, 'auth'],
    [{ nature: 'reponse', httpStatus: 503, texte: '', dureeMs: 0 }, 'indispo'],
    [{ nature: 'reponse', httpStatus: 200, texte: 'pas du json', dureeMs: 0 }, 'illisible'],
    [{ nature: 'reponse', httpStatus: 200, texte: '{"access_token":"a\\r\\nX-Evil: 1"}', dureeMs: 0 }, 'illisible'],
    [{ nature: 'adresse_refusee', dureeMs: 0 }, 'interne'],
    [{ nature: 'reseau', dureeMs: 0 }, 'indispo'],
  ] as [ResultatTransportConnecteur, string][])('un refus du serveur d’autorisation (%o) rend « %s », sans jeton ni secret', async (rep, erreur) => {
    const r = await creerFournisseurJetons({ transport: transport([rep]) }).entetes(source());
    expect(r).toEqual({ ok: false, erreur });
    expect(JSON.stringify(r)).not.toContain('mot-de-passe');
  });

  it('🔴 un mot de passe refusé n’est pas redemandé pendant la pause (un Keycloak verrouillerait le compte)', async () => {
    let maintenant = 1_000_000;
    const t = transport([{ nature: 'reponse', httpStatus: 401, texte: '{}', dureeMs: 0 }, jeton('j1', 300), jeton('j2', 300)]);
    const f = creerFournisseurJetons({ transport: t, maintenant: () => maintenant });
    expect(await f.entetes(source())).toEqual({ ok: false, erreur: 'auth' });
    expect(await f.entetes(source())).toEqual({ ok: false, erreur: 'auth' });
    expect(t.appels).toHaveLength(1);
    // Un mot de passe corrigé à l'écran lève la pause aussitôt.
    expect(await f.entetes(source({ authSecret: 'corrige' }))).toMatchObject({ ok: true, entetes: { authorization: 'Bearer j1' } });
    maintenant += PAUSE_APRES_REFUS_MS + 1;
    expect(await f.entetes(source())).toMatchObject({ ok: true, entetes: { authorization: 'Bearer j2' } });
  });

  it('un échec n’est pas gardé : l’appel suivant redemande', async () => {
    const t = transport([{ nature: 'reseau', dureeMs: 0 }, jeton('j1', 300)]);
    const f = creerFournisseurJetons({ transport: t });
    expect((await f.entetes(source())).ok).toBe(false);
    expect(await f.entetes(source())).toMatchObject({ ok: true, entetes: { authorization: 'Bearer j1' } });
  });

  it('les autres modes ne demandent rien et gardent leurs en-têtes', async () => {
    const t = transport([]);
    const r = await creerFournisseurJetons({ transport: t }).entetes(source({ authKind: 'bearer', oauth: null, authSecret: 'cle' }));
    expect(r).toEqual({ ok: true, entetes: { accept: 'application/json', authorization: 'Bearer cle' } });
    expect(t.appels).toHaveLength(0);
  });
});

describe('la connexion OAuth relue en base (lireOAuth)', async () => {
  const { lireOAuth } = await import('../src/agent/sources.pg');
  const brute = { tokenUrl: 'https://auth.exemple.com/token', clientId: 'api', username: '', scope: '' };

  it('le client et son secret se relisent sans identifiant ; le mot de passe, jamais sans', () => {
    expect(lireOAuth(brute, 'oauth_client')).toEqual(brute);
    expect(lireOAuth(brute, 'oauth_password')).toBeNull();
    expect(lireOAuth({ ...brute, username: 'demo' }, 'oauth_password')).toEqual({ ...brute, username: 'demo' });
    expect(lireOAuth(brute, 'bearer')).toBeNull();
  });

  it('🔴 un préfixe relu hors de son motif est oublié, jamais posé dans l’en-tête (un second en-tête s’y glisserait)', () => {
    expect(lireOAuth({ ...brute, prefixe: 'Zoho-oauthtoken' }, 'oauth_client')).toEqual({ ...brute, prefixe: 'Zoho-oauthtoken' });
    for (const prefixe of ['Bearer\r\nX-Evil: 1', 'Zoho oauthtoken', '', 42]) {
      expect(lireOAuth({ ...brute, prefixe }, 'oauth_client'), JSON.stringify(prefixe)).toEqual(brute);
    }
  });
});

/** Le client et son secret (plan 2026-12-04) : Salesforce, Zoho CRM, Sellsy. */
describe('le jeton d’un connecteur par client et secret', () => {
  const client = (o: Partial<SourceAppel> = {}): SourceAppel => source({
    authKind: 'oauth_client',
    oauth: { tokenUrl: 'https://accounts.zoho.eu/oauth/v2/token?soid=ZohoCRM.600123', clientId: '1000.ABC', username: '', scope: '' },
    authSecret: 'secret-du-client',
    ...o,
  });

  it('🔴 le demande par grant_type=client_credentials, le client et son secret en en-tête Basic (Zoho ne lit pas le corps)', async () => {
    const t = transport([jeton('abc', 3600)]);
    const r = await creerFournisseurJetons({ transport: t }).entetes(client());
    expect(r).toEqual({ ok: true, entetes: { accept: 'application/json', authorization: 'Bearer abc' } });
    const a = t.appels[0]!;
    expect(a.methode).toBe('POST');
    expect(a.entetes['content-type']).toBe('application/x-www-form-urlencoded');
    expect(a.entetes.authorization).toBe(`Basic ${Buffer.from('1000.ABC:secret-du-client').toString('base64')}`);
    // Le corps ne porte que le type de demande : ni le client, ni son secret, ni identifiant ni mot de passe.
    expect(Object.fromEntries(new URLSearchParams(String(a.corps ?? '')))).toEqual({ grant_type: 'client_credentials' });
  });

  it('🔴 l’adresse part telle que la personne l’a écrite (le soid de Zoho), et le secret n’y entre jamais, ni dans le corps', async () => {
    const t = transport([jeton('abc', 3600)]);
    await creerFournisseurJetons({ transport: t }).entetes(client());
    expect(t.appels[0]!.url).toBe('https://accounts.zoho.eu/oauth/v2/token?soid=ZohoCRM.600123');
    expect(t.appels[0]!.url).not.toContain('secret-du-client');
    expect(String(t.appels[0]!.corps ?? '')).not.toContain('secret-du-client');
  });

  it('le mot de passe, lui, garde son formulaire, sans en-tête Basic (Keycloak le lit là)', async () => {
    const t = transport([jeton('abc', 300)]);
    await creerFournisseurJetons({ transport: t }).entetes(source());
    expect(t.appels[0]!.entetes.authorization).toBeUndefined();
    expect(new URLSearchParams(String(t.appels[0]!.corps ?? '')).get('password')).toBe('mot-de-passe');
  });

  it('envoie le scope quand il y en a un (Zoho en exige un)', async () => {
    const t = transport([jeton('abc', 3600)]);
    const oauth = { tokenUrl: 'https://accounts.zoho.eu/oauth/v2/token', clientId: 'c', username: '', scope: 'ZohoCRM.modules.contacts.READ' };
    await creerFournisseurJetons({ transport: t }).entetes(client({ oauth }));
    expect(new URLSearchParams(String(t.appels[0]!.corps ?? '')).get('scope')).toBe('ZohoCRM.modules.contacts.READ');
  });

  it('pose le jeton derrière le préfixe de la connexion (Zoho-oauthtoken), Bearer sinon', async () => {
    const t = transport([jeton('abc', 3600)]);
    const oauth = { tokenUrl: 'https://accounts.zoho.eu/oauth/v2/token', clientId: 'c', username: '', scope: 's', prefixe: 'Zoho-oauthtoken' };
    expect(await creerFournisseurJetons({ transport: t }).entetes(client({ oauth })))
      .toEqual({ ok: true, entetes: { accept: 'application/json', authorization: 'Zoho-oauthtoken abc' } });
  });

  it('🔴 passer d’un mode OAuth à l’autre ne réutilise pas le jeton de l’autre (l’empreinte porte le mode)', async () => {
    const t = transport([jeton('j1', 3600), jeton('j2', 3600)]);
    const f = creerFournisseurJetons({ transport: t });
    const oauth = { tokenUrl: 'https://auth.exemple.com/token', clientId: 'api', username: 'demo', scope: '' };
    await f.entetes(source({ oauth, authSecret: 'meme-secret' }));
    expect(await f.entetes(client({ oauth, authSecret: 'meme-secret' }))).toMatchObject({ ok: true, entetes: { authorization: 'Bearer j2' } });
    expect(new URLSearchParams(String(t.appels[1]!.corps ?? '')).get('grant_type')).toBe('client_credentials');
  });

  it('un secret de client refusé (400 invalid_client) n’est pas redemandé pendant la pause, et ne fuit pas', async () => {
    const t = transport([{ nature: 'reponse', httpStatus: 400, texte: '{"error":"invalid_client"}', dureeMs: 0 }]);
    const f = creerFournisseurJetons({ transport: t });
    const r = await f.entetes(client());
    expect(r).toEqual({ ok: false, erreur: 'auth' });
    expect(JSON.stringify(r)).not.toContain('secret-du-client');
    expect(await f.entetes(client())).toEqual({ ok: false, erreur: 'auth' });
    expect(t.appels).toHaveLength(1);
  });

  it('🔴 un refus rendu en 200 (Zoho : {"error":"invalid_client"}) est un refus, avec sa pause : pas une demande par appel', async () => {
    const t = transport([{ nature: 'reponse', httpStatus: 200, texte: '{"error":"invalid_client"}', dureeMs: 0 }]);
    const f = creerFournisseurJetons({ transport: t });
    expect(await f.entetes(client())).toEqual({ ok: false, erreur: 'auth' });
    expect(await f.entetes(client())).toEqual({ ok: false, erreur: 'auth' });
    expect(t.appels).toHaveLength(1);
  });

  it('sans durée annoncée (Salesforce), garde le jeton la durée par défaut', async () => {
    let maintenant = 1_000_000;
    const t = transport([jeton('j1'), jeton('j2')]);
    const f = creerFournisseurJetons({ transport: t, maintenant: () => maintenant });
    expect(await f.entetes(client())).toMatchObject({ ok: true, entetes: { authorization: 'Bearer j1' } });
    maintenant += DUREE_JETON_DEFAUT_MS;
    expect(await f.entetes(client())).toMatchObject({ ok: true, entetes: { authorization: 'Bearer j2' } });
  });
});

describe('la configuration d’une source OAuth', () => {
  const oauth = { tokenUrl: 'https://auth.exemple.com/token', clientId: 'api', username: 'demo', scope: '' };

  it('exige le mot de passe et la connexion complète, et une adresse de jeton publique en HTTPS', () => {
    expect(preparerCreationSource({ baseUrl: 'https://api.exemple.com', authKind: 'oauth_password', oauth, authSecret: 'x' }).ok).toBe(true);
    expect(preparerCreationSource({ baseUrl: 'https://api.exemple.com', authKind: 'oauth_password', oauth })).toMatchObject({ ok: false, motif: 'secret_requis' });
    expect(preparerCreationSource({ baseUrl: 'https://api.exemple.com', authKind: 'oauth_password', authSecret: 'x' })).toMatchObject({ ok: false, motif: 'oauth_requis' });
    for (const tokenUrl of ['http://auth.exemple.com/token', 'https://127.0.0.1/token', 'https://localhost/token']) {
      expect(preparerCreationSource({ baseUrl: 'https://api.exemple.com', authKind: 'oauth_password', oauth: { ...oauth, tokenUrl }, authSecret: 'x' }))
        .toMatchObject({ ok: false, motif: 'oauth_adresse_refusee' });
    }
  });

  it('passer vers ou depuis OAuth exige de ressaisir le secret (un mot de passe ne part jamais comme jeton)', () => {
    const bearer = { baseUrl: 'https://api.exemple.com', authKind: 'bearer' as const, authHeaderName: null, aAuthentification: true, oauth: null, status: 'active' as const };
    expect(preparerPatchSource(bearer, { authKind: 'oauth_password', oauth })).toMatchObject({ ok: false, motif: 'secret_a_ressaisir' });
    expect(preparerPatchSource(bearer, { authKind: 'oauth_password', oauth, authSecret: 'x' }).ok).toBe(true);
    const enOAuth = { ...bearer, authKind: 'oauth_password' as const, oauth };
    expect(preparerPatchSource(enOAuth, { authKind: 'bearer' })).toMatchObject({ ok: false, motif: 'secret_a_ressaisir' });
    expect(preparerPatchSource(enOAuth, { authKind: 'none' }).ok).toBe(true);
    // Rester en OAuth sans rien ressaisir garde la connexion existante.
    expect(preparerPatchSource(enOAuth, { label: 'x' } as never).ok).toBe(true);
  });

  it('le client et son secret : l’adresse du jeton et le client_id exigés, aucun identifiant', () => {
    const client = { tokenUrl: 'https://login.sellsy.com/oauth2/access-tokens', clientId: 'c', username: '', scope: '' };
    expect(preparerCreationSource({ baseUrl: 'https://api.sellsy.com/v2', authKind: 'oauth_client', oauth: client, authSecret: 'x' }).ok).toBe(true);
    expect(preparerCreationSource({ baseUrl: 'https://api.sellsy.com/v2', authKind: 'oauth_client', authSecret: 'x' }))
      .toMatchObject({ ok: false, motif: 'oauth_client_requis' });
    expect(preparerCreationSource({ baseUrl: 'https://api.sellsy.com/v2', authKind: 'oauth_client', oauth: { ...client, clientId: '' }, authSecret: 'x' }))
      .toMatchObject({ ok: false, motif: 'oauth_client_requis' });
    // Le mot de passe, lui, garde son identifiant exigé.
    expect(preparerCreationSource({ baseUrl: 'https://api.exemple.com', authKind: 'oauth_password', oauth: client, authSecret: 'x' }))
      .toMatchObject({ ok: false, motif: 'oauth_requis' });
    expect(preparerCreationSource({ baseUrl: 'https://api.sellsy.com/v2', authKind: 'oauth_client', oauth: { ...client, tokenUrl: 'https://10.0.0.1/token' }, authSecret: 'x' }))
      .toMatchObject({ ok: false, motif: 'oauth_adresse_refusee' });
  });

  it('🔴 le secret change de rôle entre le mot de passe et le secret du client : il se ressaisit ; entre Bearer et en-tête, il suit', () => {
    const client = { tokenUrl: 'https://login.sellsy.com/oauth2/access-tokens', clientId: 'c', username: '', scope: '' };
    const base = { baseUrl: 'https://api.exemple.com', authHeaderName: null, aAuthentification: true, status: 'active' as const };
    const enMotDePasse = { ...base, authKind: 'oauth_password' as const, oauth };
    expect(preparerPatchSource(enMotDePasse, { authKind: 'oauth_client', oauth: client })).toMatchObject({ ok: false, motif: 'secret_a_ressaisir' });
    expect(preparerPatchSource(enMotDePasse, { authKind: 'oauth_client', oauth: client, authSecret: 'x' }).ok).toBe(true);
    const enClient = { ...base, authKind: 'oauth_client' as const, oauth: client };
    expect(preparerPatchSource(enClient, { authKind: 'bearer' })).toMatchObject({ ok: false, motif: 'secret_a_ressaisir' });
    expect(preparerPatchSource(enClient, { label: 'x' } as never).ok).toBe(true);
    const enBearer = { ...base, authKind: 'bearer' as const, oauth: null };
    expect(preparerPatchSource(enBearer, { authKind: 'header', authHeaderName: 'X-Api-Key' }).ok).toBe(true);
  });
});

describe('le résolveur et la connexion OAuth', async () => {
  const { creerAppelConnecteur } = await import('../src/agent/resolvers/http');
  const REQUETE = {
    id: 'rq1', tenantId: 't1', sourceId: 's1', label: 'Analyser', methode: 'POST' as const, chemin: '/analyze',
    parametres: [], entetes: [], corps: { mode: 'aucun' as const }, variables: [], outputPaths: ['status'],
    valeursTest: {}, outils: 0, updatedAt: '2026-11-25T00:00:00.000Z',
  };
  function harnais(jetons: { entetes: () => Promise<unknown>; oublier: (id: string) => void }, statut = 200) {
    const appels: AppelTransportConnecteur[] = [];
    const appel = creerAppelConnecteur({
      sources: { pourAppel: async () => source(), marquerEpreuve: async () => {} },
      requetes: { parId: async () => REQUETE },
      fiche: { ficheDuContact: async () => null },
      jetons: jetons as never,
      transportHttp: { async executer(a) { appels.push(a); return { nature: 'reponse', httpStatus: statut, texte: '{"status":"ok"}', dureeMs: 0 }; } },
    });
    const jouer = () => appel({
      tenantId: 't1', waId: '33600000000', contact: null, requestId: 'rq1', maxBytes: 65536, args: {},
      signal: AbortSignal.timeout(5000), journal: null, fichiers: null, lecture: { nature: 'integre', champs: null },
    });
    return { appels, jouer };
  }

  it('pose le jeton sur l’appel', async () => {
    const h = harnais({ entetes: async () => ({ ok: true, entetes: { accept: 'application/json', authorization: 'Bearer abc' } }), oublier: () => {} });
    expect(await h.jouer()).toMatchObject({ contenu: { status: 'ok' } });
    expect(h.appels[0]!.entetes.authorization).toBe('Bearer abc');
  });

  it('🔴 sans jeton, aucun appel ne part vers le système du client', async () => {
    const h = harnais({ entetes: async () => ({ ok: false, erreur: 'auth' }), oublier: () => {} });
    expect(await h.jouer()).toMatchObject({ ok: false, erreur: 'jeton_auth' });
    expect(h.appels).toHaveLength(0);
  });

  it('un 401 de l’API fait oublier le jeton', async () => {
    const oublies: string[] = [];
    const h = harnais({ entetes: async () => ({ ok: true, entetes: { authorization: 'Bearer abc' } }), oublier: (id) => oublies.push(id) }, 401);
    expect(await h.jouer()).toMatchObject({ ok: false, erreur: 'auth' });
    expect(oublies).toEqual(['s1']);
  });
});
