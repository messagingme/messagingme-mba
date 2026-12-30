import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiDeLaSession, apiDuLien, LienRefuse } from './api/connexion-numero';
import { ISSUES_RETOUR } from './partage/parcours-connexion';
import { etatDeReprise, lireRetourMeta, RETOUR_META, seReprend, suiteDuLien, type RetourMeta } from './retour-meta';

/** LE RETOUR DE META PAR REDIRECTION : ce que la console et la page du lien lisent dans l'adresse, et ce qu'elles disent. */
const T = 'aaaaaaaa-0000-4000-8000-000000000001';
afterEach(() => { vi.unstubAllGlobals(); });

describe('lireRetourMeta', () => {
  const ouvrir = (chemin: string) => {
    const u = new URL(chemin, 'https://console.exemple.test');
    const adresses: string[] = [];
    vi.stubGlobal('window', {
      location: u,
      history: { replaceState: (_e: unknown, _t: string, vers: string) => { adresses.push(vers); u.href = new URL(vers, u).href; } },
    });
    return adresses;
  };

  it('🔴 l’issue est lue une fois, puis quitte l’adresse avec sa cause et le fragment de Facebook ; le reste demeure', () => {
    const adresses = ouvrir('/brancher?utm_source=e-mail&connexion=echec&cause=rattache_ailleurs#_=_');
    expect(lireRetourMeta()).toBe('echec');
    expect(adresses).toEqual(['/brancher?utm_source=e-mail']);
    expect(lireRetourMeta()).toBeNull();
    expect(adresses).toHaveLength(1);
  });

  it('chaque issue de la liste, et la seule cause que la personne règle elle-même', () => {
    for (const i of ISSUES_RETOUR) { ouvrir(`/brancher?connexion=${i}`); expect(lireRetourMeta()).toBe(i); }
    ouvrir('/connecter-whatsapp?connexion=echec&cause=plusieurs_comptes');
    expect(lireRetourMeta()).toBe('plusieurs_comptes');
  });

  it('🔴 une adresse fabriquée ne fait rien dire d’autre que la liste ; sans issue, l’adresse reste intacte', () => {
    for (const v of ['constructor', '__proto__', '<b>x</b>', 'OK']) { ouvrir(`/brancher?connexion=${encodeURIComponent(v)}`); expect(lireRetourMeta(), v).toBe('echec'); }
    const adresses = ouvrir('/brancher?abonnement=recu#jeton');
    expect(lireRetourMeta()).toBeNull();
    expect(adresses).toEqual([]);
  });
});

describe('etatDeReprise', () => {
  const ETAT = 'eyJ0IjoiYSJ9.c2lnbmF0dXJl-_';
  it('🔴 l’état rendu par l’API dans le fragment, pour les seules issues qui se reprennent', () => {
    for (const r of ['annulee', 'echec', 'sans_numero'] as const) expect(etatDeReprise(r, `#${ETAT}`), r).toBe(ETAT);
    for (const r of [null, 'ok', 'a_activer', 'lien_invalide', 'plusieurs_comptes'] as const) expect(etatDeReprise(r, `#${ETAT}`), String(r)).toBeNull();
  });

  it('🔴 le fragment de Facebook, un jeton de lien ou rien : pas de reprise', () => {
    for (const f of ['', '#', '#_=_', '#a.b.c', '#a', '#a.b?x=1', `#${'a'.repeat(1000)}.b`]) expect(etatDeReprise('annulee', f), f.slice(0, 20)).toBeNull();
  });
});

describe('la page du lien, au retour', () => {
  const TOUS = Object.keys(RETOUR_META) as RetourMeta[];
  const CAS = [true, false].flatMap((lienUtilisable) => ['Muse', null].map((ia) => ({ lienUtilisable, ia })));

  it('🔴 ni le fait ni la suite ne renvoient à la console', () => {
    for (const r of TOUS.filter((x) => x !== 'a_activer')) {
      const e = RETOUR_META[r];
      const fait = 'lien' in e ? e.lien : e;
      expect(`${fait.fr} ${fait.en}`, r).not.toMatch(/console|Support|Relancez|Réessayez/i);
      for (const o of CAS) expect(JSON.stringify(suiteDuLien(r, o)), r).not.toMatch(/console/);
    }
  });

  it('🔴 relié : rien à redemander, lien échu compris ; pas relié sans lien : un nouveau lien', () => {
    for (const o of CAS) for (const r of ['ok', 'a_activer'] as const) expect(suiteDuLien(r, o)).toBeNull();
    for (const r of ['sans_numero', 'annulee', 'echec', 'lien_invalide', 'plusieurs_comptes'] as const) {
      expect(suiteDuLien(r, { lienUtilisable: false, ia: null })?.fr, r).toBe('Demandez un nouveau lien de connexion à votre IA.');
    }
  });

  it('le lien sert encore : le bouton est dessous ; plusieurs numéros possibles : un ordinateur, donc un nouveau lien, demandé à l’IA par son nom', () => {
    const avec = { lienUtilisable: true, ia: 'Muse' };
    for (const r of ['sans_numero', 'annulee', 'echec', 'lien_invalide'] as const) expect([seReprend(r), suiteDuLien(r, avec)?.fr], r).toEqual([true, 'Reprenez la connexion ci-dessous.']);
    for (const r of [null, 'ok', 'a_activer', 'plusieurs_comptes'] as const) expect(seReprend(r), String(r)).toBe(false);
    expect(suiteDuLien('plusieurs_comptes', avec)?.fr).toBe('Demandez un nouveau lien de connexion à {ia}.');
  });
});

describe('le départ par redirection, la console et le lien', () => {
  let appels: Array<{ url: string; authorization: string | null }> = [];
  let statut = 200;
  beforeEach(() => {
    appels = [];
    statut = 200;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      appels.push({ url, authorization: new Headers(init?.headers).get('authorization') });
      return new Response(JSON.stringify(statut === 200 ? { url: 'https://www.facebook.com/x' } : { error: 'non' }), { status: statut, headers: { 'content-type': 'application/json' } });
    });
  });
  const chemin = (i: number) => appels[i]!.url.slice(appels[i]!.url.indexOf('/tenants/'));

  it('🔴 la même demande, historique compris ; le lien avec son jeton', async () => {
    const lien = apiDuLien(T, 'JETON');
    for (const historique of [false, true]) {
      appels = [];
      await apiDeLaSession(T).lienRedirection({ coexistence: true, historique });
      await lien.lienRedirection({ coexistence: true, historique });
      expect(chemin(1)).toBe(chemin(0));
      expect(chemin(1)).toBe(`/tenants/${T}/embedded-signup/lien?coexistence=1${historique ? '&historique=1' : ''}`);
      expect(appels[1]!.authorization).toBe('Bearer JETON');
    }
  });

  it('🔴 la lecture de l’état prolonge le lien : les appels suivants partent avec le jeton neuf, rangé pour le retour de Meta', async () => {
    const gardes: string[] = [];
    const lien = apiDuLien(T, 'JETON', (j) => gardes.push(j));
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      appels.push({ url, authorization: new Headers(init?.headers).get('authorization') });
      return Response.json(url.endsWith('/connexion-numero') && appels.length === 1 ? { etat: {}, empreinte: 'e', lien: 'NEUF' } : { etat: {}, empreinte: 'e' });
    });
    await lien.etat();
    await lien.etat();
    await lien.lienRedirection({ coexistence: true, historique: false });
    expect(appels.map((a) => a.authorization)).toEqual(['Bearer JETON', 'Bearer NEUF', 'Bearer NEUF']);
    expect(gardes).toEqual(['NEUF']);
  });

  it('une API d’avant refuse le départ au lien (401, 403) : `LienRefuse`, que le départ avale (e2e `brancher.spec.ts`)', async () => {
    for (statut of [401, 403]) await expect(apiDuLien(T, 'JETON').lienRedirection({ coexistence: true, historique: false })).rejects.toBeInstanceOf(LienRefuse);
  });
});
