import { describe, it, expect, afterEach, vi } from 'vitest';
import { MetaEmbeddedSignupClient } from '../src/meta/embedded-signup';

/**
 * Le repêchage des identifiants quand la popup se taît (client qui rouvre un parcours déjà abouti).
 * Ce client n'avait aucun test : la première version s'authentifiait avec le mauvais des deux tokens et Meta
 * refusait (« #100 You must provide an app access token »), erreur découverte seulement en production.
 */
const vraiFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = vraiFetch; });

/** Remplace fetch et journalise les URL appelées. `json` est le corps rendu. */
function fausseReponse(json: unknown, ok = true): string[] {
  const urls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    urls.push(String(url));
    return { ok, status: ok ? 200 : 400, json: async () => json } as Response;
  }) as typeof fetch;
  return urls;
}

const client = () => new MetaEmbeddedSignupClient('APP_ID', 'APP_SECRET', 'v25.0');

describe('wabasForToken', () => {
  it('🔴 s’authentifie avec le TOKEN D’APPLICATION, pas avec celui du client', () => {
    // input_token = le token INSPECTÉ (client) ; access_token = l'autorisation (app). Les confondre rend #100.
    const urls = fausseReponse({ data: { granular_scopes: [] } });
    return client().wabasForToken('TOKEN_CLIENT').then(() => {
      expect(urls[0]).toContain('input_token=TOKEN_CLIENT');
      expect(urls[0]).toContain(`access_token=${encodeURIComponent('APP_ID|APP_SECRET')}`);
    });
  });

  it('extrait les comptes des granular_scopes, sans doublon', async () => {
    fausseReponse({
      data: {
        granular_scopes: [
          { scope: 'whatsapp_business_management', target_ids: ['waba-1'] },
          { scope: 'whatsapp_business_messaging', target_ids: ['waba-1', 'waba-2'] },
          { scope: 'public_profile', target_ids: ['ignoré'] },
        ],
      },
    });
    expect(await client().wabasForToken('T')).toEqual(['waba-1', 'waba-2']);
  });

  it('token NON scopé (target_ids null) -> tableau vide, jamais d’exception', async () => {
    // Mesuré sur notre propre token System User : `target_ids: null`. L'appelant doit pouvoir le dire à
    // l'utilisateur, pas planter.
    fausseReponse({ data: { granular_scopes: [{ scope: 'whatsapp_business_management', target_ids: null }] } });
    expect(await client().wabasForToken('T')).toEqual([]);
    fausseReponse({});
    expect(await client().wabasForToken('T')).toEqual([]);
  });

  it('refus de Meta -> exception portant son message (il remonte jusqu’à l’écran)', async () => {
    fausseReponse({ error: { message: 'You must provide an app access token', code: 100 } }, false);
    await expect(client().wabasForToken('T')).rejects.toThrow('app access token');
  });
});

describe('listPhones', () => {
  it('lit les numéros du compte avec le token du CLIENT (c’est lui qui possède le compte)', async () => {
    const urls = fausseReponse({ data: [{ id: 'pn-1', display_phone_number: '+33525680301', status: 'PENDING' }] });
    const phones = await client().listPhones('waba-1', 'TOKEN_CLIENT');
    expect(phones).toEqual([{ id: 'pn-1', displayPhoneNumber: '+33525680301', verifiedName: null, status: 'PENDING' }]);
    expect(urls[0]).toContain('/waba-1/phone_numbers');
  });

  it('réponse vide ou entrées sans identifiant -> écartées', async () => {
    fausseReponse({ data: [{ display_phone_number: 'sans id' }] });
    expect(await client().listPhones('waba-1', 'T')).toEqual([]);
    fausseReponse({});
    expect(await client().listPhones('waba-1', 'T')).toEqual([]);
  });
});

describe('getPhone', () => {
  it('demande code_verification_status et le rend (la v4 laisse finir avec un numéro NON vérifié)', async () => {
    const urls = fausseReponse({ id: 'pn-1', display_phone_number: '+33600000000', status: 'PENDING', code_verification_status: 'NOT_VERIFIED' });
    const phone = await client().getPhone('pn-1', 'TOKEN_CLIENT');
    expect(urls[0]).toContain('code_verification_status');
    expect(phone.codeVerificationStatus).toBe('NOT_VERIFIED');
  });

  it('champ absent -> null, et rien ne sera refusé sur cette base', async () => {
    fausseReponse({ id: 'pn-1', status: 'CONNECTED' });
    expect((await client().getPhone('pn-1', 'T')).codeVerificationStatus).toBeNull();
  });

  it('🔴 la chaîne `fields` ne bouge pas : un champ inconnu de Meta y ferait échouer TOUTES les connexions (erreur 100)', async () => {
    const urls = fausseReponse({ id: 'pn-1', status: 'CONNECTED' });
    await client().getPhone('pn-1', 'T');
    expect(new URL(urls[0]!).searchParams.get('fields')).toBe('id,display_phone_number,verified_name,status,code_verification_status');
  });
});

/**
 * La coexistence (plan 2026-10-24, tâche 2) : `is_on_biz_app` se lit dans un appel À PART, tolérant, pour que son échec
 * ne touche jamais le parcours ordinaire.
 */
describe('surApplication', () => {
  it('lit is_on_biz_app, et lui seul, sur le numéro, avec le jeton du CLIENT', async () => {
    const appels: Array<{ url: string; autorisation?: string }> = [];
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      appels.push({ url: String(url), autorisation: (init?.headers as Record<string, string> | undefined)?.Authorization });
      return { ok: true, status: 200, json: async () => ({ id: 'pn-1', is_on_biz_app: true }) } as Response;
    }) as typeof fetch;
    expect(await client().surApplication('pn-1', 'TOKEN_CLIENT')).toBe(true);
    const url = new URL(appels[0]!.url);
    expect(url.pathname).toBe('/v25.0/pn-1');
    expect(url.searchParams.get('fields')).toBe('is_on_biz_app');
    expect(appels[0]!.autorisation).toBe('Bearer TOKEN_CLIENT');
  });

  it('faux -> false ; champ absent ou d’une autre forme -> null (on ne sait pas)', async () => {
    fausseReponse({ id: 'pn-1', is_on_biz_app: false });
    expect(await client().surApplication('pn-1', 'T')).toBe(false);
    fausseReponse({ id: 'pn-1' });
    expect(await client().surApplication('pn-1', 'T')).toBeNull();
    fausseReponse({ id: 'pn-1', is_on_biz_app: 'true' });
    expect(await client().surApplication('pn-1', 'T')).toBeNull();
  });

  it('🔴 un refus de Meta ou une panne réseau -> null, journalisé, et rien ne lève', async () => {
    const lignes: string[] = [];
    const warn = vi.spyOn(console, 'warn').mockImplementation((l: unknown) => { lignes.push(String(l)); });
    try {
      fausseReponse({ error: { message: '(#100) Tried accessing nonexisting field (is_on_biz_app)', code: 100 } }, false);
      expect(await client().surApplication('pn-1', 'T')).toBeNull();
      globalThis.fetch = (async () => { throw new Error('ECONNRESET'); }) as typeof fetch;
      expect(await client().surApplication('pn-1', 'T')).toBeNull();
    } finally {
      warn.mockRestore();
    }
    expect(lignes).toHaveLength(2);
    expect(lignes[0]).toContain('nonexisting field');
    expect(lignes[1]).toContain('ECONNRESET');
  });
});

describe('unsubscribeApp (RC8, la suppression d’un espace)', () => {
  it('🔴 DELETE sur les abonnements du compte, avec le jeton du CLIENT ; un refus de Meta lève', async () => {
    const appels: Array<{ url: string; methode?: string; autorisation?: string }> = [];
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      appels.push({ url: String(url), methode: init?.method, autorisation: (init?.headers as Record<string, string> | undefined)?.Authorization });
      return { ok: true, status: 200, json: async () => ({ success: true }) } as Response;
    }) as typeof fetch;
    await client().unsubscribeApp('waba-1', 'TOKEN_CLIENT');
    expect(appels).toEqual([{ url: 'https://graph.facebook.com/v25.0/waba-1/subscribed_apps', methode: 'DELETE', autorisation: 'Bearer TOKEN_CLIENT' }]);

    fausseReponse({ error: { message: 'refus' } }, false);
    await expect(client().unsubscribeApp('waba-1', 'TOKEN_CLIENT')).rejects.toThrow();
  });
});

describe('register : le stockage local posé juste avant (plan 2026-11-12)', () => {
  type Appel = { url: string; methode?: string; corps?: unknown };
  /** `refuserSettings` : Meta refuse le réglage du stockage, le reste réussit. */
  function enregistrer(refuserSettings = false): Appel[] {
    const appels: Appel[] = [];
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      appels.push({ url: String(url), methode: init?.method, corps: init?.body ? JSON.parse(String(init.body)) : undefined });
      const refus = refuserSettings && String(url).endsWith('/settings');
      return { ok: !refus, status: refus ? 400 : 200, json: async () => (refus ? { error: { message: 'refus' } } : { success: true }) } as Response;
    }) as typeof fetch;
    return appels;
  }
  const avecRegion = () => new MetaEmbeddedSignupClient('APP_ID', 'APP_SECRET', 'v25.0', 'DE');

  it('🔴 réglage du stockage en Allemagne PUIS register, sur le même numéro', async () => {
    const appels = enregistrer();
    await avecRegion().register('ph-1', 'TOKEN_CLIENT', '123456');
    expect(appels).toEqual([
      {
        url: 'https://graph.facebook.com/v25.0/ph-1/settings',
        methode: 'POST',
        corps: { storage_configuration: { status: 'IN_COUNTRY_STORAGE_ENABLED', data_localization_region: 'DE' } },
      },
      { url: 'https://graph.facebook.com/v25.0/ph-1/register', methode: 'POST', corps: { messaging_product: 'whatsapp', pin: '123456' } },
    ]);
  });

  it('un refus du réglage est journalisé et n’empêche pas l’enregistrement', async () => {
    const appels = enregistrer(true);
    const erreurs = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await avecRegion().register('ph-1', 'TOKEN_CLIENT', '123456');
      expect(appels.map((a) => a.url.split('/').pop())).toEqual(['settings', 'register']);
      const lignes = erreurs.mock.calls.map((c) => String(c[0]));
      expect(lignes.some((l) => l.includes('stockage_local_refuse') && l.includes('ph-1') && l.includes('"DE"'))).toBe(true);
    } finally {
      erreurs.mockRestore();
    }
  });

  it('sans région, aucun réglage n’est demandé', async () => {
    const appels = enregistrer();
    await client().register('ph-1', 'TOKEN_CLIENT', '123456');
    expect(appels.map((a) => a.url.split('/').pop())).toEqual(['register']);
  });

  it('un refus du register lui-même lève toujours', async () => {
    globalThis.fetch = (async (url: string) => {
      const refus = String(url).endsWith('/register');
      return { ok: !refus, status: refus ? 400 : 200, json: async () => (refus ? { error: { message: 'non vérifié' } } : { success: true }) } as Response;
    }) as typeof fetch;
    await expect(avecRegion().register('ph-1', 'TOKEN_CLIENT', '123456')).rejects.toThrow();
  });
});

describe('câblage du stockage local', () => {
  it('🔴 le client qui enregistre les numéros reçoit META_STOCKAGE_LOCAL (sinon rien n’est demandé à Meta, en silence)', async () => {
    const { readFileSync } = await import('node:fs');
    const index = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
    const creations = index.match(/new MetaEmbeddedSignupClient\([^)]*\)/g) ?? [];
    expect(creations.filter((c) => c.includes('config.META_STOCKAGE_LOCAL'))).toHaveLength(1);
    // Le seul client qui appelle `register` est celui des gestes de connexion et d'activation.
    expect(index).toMatch(/const esClient = new MetaEmbeddedSignupClient\([^)]*config\.META_STOCKAGE_LOCAL/);
  });
});

describe('exchangeCode et l’adresse de retour (connexion par redirection, 2026-12-21)', () => {
  it('🔴 sans adresse : la requête de la fenêtre, sans redirect_uri ; avec : la même adresse, telle quelle', async () => {
    const urls = fausseReponse({ access_token: 'BIZ' });
    expect(await client().exchangeCode('code-1')).toBe('BIZ');
    expect(urls[0]).not.toContain('redirect_uri');
    await client().exchangeCode('code-2', 'https://api.exemple.test/embedded-signup/retour');
    expect(new URL(urls[1]!).searchParams.get('redirect_uri')).toBe('https://api.exemple.test/embedded-signup/retour');
  });
});

describe('demanderSynchronisation', () => {
  it('poste le type demandé sur le numéro, avec le jeton du client', async () => {
    const vus: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      vus.push({ url: String(url), init });
      return { ok: true, status: 200, json: async () => ({ messaging_product: 'whatsapp', request_id: 'r' }) } as Response;
    }) as typeof fetch;
    await client().demanderSynchronisation('PN1', 'TOKEN_CLIENT', 'history');
    expect(vus[0]!.url).toBe('https://graph.facebook.com/v25.0/PN1/smb_app_data');
    expect(vus[0]!.init).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer TOKEN_CLIENT' } });
    expect(JSON.parse(String(vus[0]!.init!.body))).toEqual({ messaging_product: 'whatsapp', sync_type: 'history' });
  });
});
