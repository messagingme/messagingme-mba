import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { CARTE, COOKIE, PAYS_AU_CHOIX, deLAccueil, langueDuSite, redirections, reponses, type Redirection } from '../scripts/vitrine/langue';
import { LANGUES_DU_SITE, type Condition, type Regle } from '../scripts/vitrine/prix';
import { SITE, lire } from './vitrine-lecture';

/**
 * CHACUN ARRIVE DANS SA LANGUE (plan 2026-12-29-vitrine-neuf-langues.md, lot 1). Les règles de `site/vercel.json` sont rejouées
 * ici comme Vercel les lit, sur chaque pays ; le bloc de `site/site.js` est exécuté sur de vraies pages.
 */

const config = JSON.parse(lire('vercel.json')) as { redirects: Redirection[]; rewrites: Regle[] };
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
type Visite = { pays?: string | null; navigateur?: string; choix?: string; avant?: string; agent?: string; recherche?: string };

const motifs = new Map<string, RegExp>();
const motif = (v: string): RegExp => motifs.get(v) ?? motifs.set(v, new RegExp(`^(?:${v})$`)).get(v)!;
/** Vercel : toutes les conditions de `has` tiennent, aucune de `missing` ; une valeur se compare en entier. */
function tient(r: Regle, v: Visite): boolean {
  const lu: Record<string, string | null | undefined> = { 'x-vercel-ip-country': v.pays, 'accept-language': v.navigateur, referer: v.avant, 'user-agent': v.agent ?? CHROME, [COOKIE]: v.choix, langue: new URLSearchParams(v.recherche).get('langue') };
  const la = (c: Condition) => {
    if (c.type !== (c.key === COOKIE ? 'cookie' : c.key === 'langue' ? 'query' : 'header')) throw new Error(`condition ${c.key} de type ${c.type}`);
    const x = lu[c.key];
    return x != null && (c.value === undefined || motif(c.value).test(x));
  };
  return (r.has ?? []).every(la) && !(r.missing ?? []).some(la);
}
const [ACCUEIL, LANGUE] = [config.redirects.filter(deLAccueil), config.rewrites.filter((r) => r.source === '/langue.json')];
const accueil = (v: Visite): string => ACCUEIL.find((r) => tient(r, v))?.destination ?? '/';
const demandee = (v: Visite): string => /^\/langue\/(\w\w)\.json$/.exec(LANGUE.find((r) => tient(r, v))!.destination)![1]!;

const lettres = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const TOUS = lettres.flatMap((a) => lettres.map((b) => a + b));
const noms = new Intl.DisplayNames('fr', { type: 'region', fallback: 'none' });
const enLigne = (l: string) => ((LANGUES_DU_SITE as readonly string[]).includes(l) ? l : 'en');

describe('la carte des pays', () => {
  it('chaque code nommé est un vrai pays, et n’est nommé qu’une fois', () => {
    const nommes = [...CARTE.map(([p]) => p), ...PAYS_AU_CHOIX];
    expect(new Set(nommes).size).toBe(nommes.length);
    for (const p of nommes) expect(noms.of(p), p).toBeTruthy();
  });

  // Écrit à part de la carte, continent par continent : la demande de Julien du 2026-12-29, et la langue officielle là où elles se contredisent.
  it.each([
    ['es', 'l’Amérique du Sud et centrale', 'AR BO CL CO EC PE PY SR UY VE CR GT HN MX NI PA SV CU DO PR'],
    ['pt', 'le Brésil et les pays lusophones', 'BR PT AO MZ CV GW ST TL'],
    ['en', 'l’Amérique de langue anglaise', 'BZ GY FK US JM TT BB'],
    ['fr', 'l’outre-mer français', 'GF GP MQ RE YT NC PF'],
    ['en', 'l’Asie', 'IN PK BD LK NP CN JP KR TW HK MO SG MY TH VN PH KH LA MM MN KZ UZ KG TJ TM AF IR IL GE AM AZ BN BT MV'],
    ['id', 'l’Indonésie', 'ID'],
    ['en', 'le Golfe où l’arabe n’est pas la langue de la plupart', 'AE QA KW BH LB'],
    ['ar', 'les pays arabes', 'SA OM JO IQ SY YE PS EG LY SD'],
    ['fr', 'l’Afrique francophone', 'MA DZ TN MR SN CI ML BF NE TG BJ GN GA CG CD CF TD DJ KM BI MG'],
    ['en', 'le reste de l’Afrique', 'NG GH KE TZ UG ZA ZM ZW BW NA MW LS SZ LR SL GM ET ER SO SS'],
    ['es', 'l’Espagne et la Guinée équatoriale', 'ES AD GQ'],
    ['de', 'l’allemand', 'DE AT LI'], ['it', 'l’italien', 'IT SM VA'], ['tr', 'la Turquie', 'TR'],
    ['en', 'le reste de l’Europe', 'GB IE NL PL SE NO DK FI RO GR HU CZ UA RU'],
  ])('🔴 %s : %s', (langue, _quoi, pays) => {
    for (const p of pays.split(' ')) expect(langueDuSite(p, 'zz'), p).toBe(langue);
  });

  it('un pays à plusieurs langues suit la première langue du navigateur', () => {
    const lu = (p: string, n: string | null) => langueDuSite(p, n);
    expect([lu('BE', 'fr-BE,fr;q=0.9'), lu('BE', 'nl-BE,nl;q=0.9,fr;q=0.8'), lu('CA', 'fr-CA'), lu('CA', 'en-CA,en;q=0.9,fr;q=0.8')]).toEqual(['fr', 'en', 'fr', 'en']);
    expect([lu('CH', 'de-CH,fr;q=0.8'), lu('CH', 'fr-CH'), lu('CH', 'it'), lu('CH', 'en-US'), lu('CH', null)]).toEqual(['de', 'fr', 'it', 'en', 'en']);
    expect([lu('LU', 'de'), lu('LU', 'lb-LU'), lu('CM', 'en-GB'), lu('CM', 'fr')]).toEqual(['de', 'fr', 'en', 'fr']);
  });
});

describe('les règles de Vercel', () => {
  it('🔴 sont celles que `npm run vitrine:langue` écrit', () => {
    expect(config.redirects.filter(deLAccueil)).toEqual(redirections());
    expect(config.rewrites.filter((r) => r.source === '/langue.json')).toEqual(reponses());
    for (const l of LANGUES_DU_SITE) expect(JSON.parse(lire(`langue/${l}.json`))).toBe(l);
    // Vercel sert un fichier avant ses réécritures : posé là, il donnerait la même langue à tous.
    expect(existsSync(join(SITE, 'langue.json'))).toBe(false);
  });

  it('🔴 chaque pays et chaque navigateur : l’accueil et `/langue.json` disent la langue de la carte', () => {
    for (const pays of [null, ...TOUS]) {
      for (const navigateur of [undefined, 'fr-FR,fr;q=0.9', 'en-US,en;q=0.9', 'de-CH', 'it-CH', 'es-MX', 'pt-BR']) {
        const l = enLigne(langueDuSite(pays, navigateur ?? null));
        expect(accueil({ pays, navigateur }), `${pays} ${navigateur}`).toBe(l === 'fr' ? '/' : `/${l}/`);
        expect(demandee({ pays, navigateur }), `${pays} ${navigateur}`).toBe(l);
      }
    }
  });

  it('🔴 le choix fait par la planète l’emporte sur le pays', () => {
    expect(accueil({ pays: 'US', choix: 'fr' })).toBe('/');
    expect(accueil({ pays: 'FR', choix: 'en' })).toBe('/en/');
    expect(accueil({ pays: 'US', choix: 'pt' })).toBe('/pt/');
    expect(accueil({ pays: 'BR', choix: 'es' })).toBe('/es/');
    expect(accueil({ pays: 'BR', choix: 'de' })).toBe('/de/');
    expect(accueil({ pays: 'BR', choix: 'it' })).toBe('/it/');
    expect(accueil({ pays: 'BR', choix: 'id' })).toBe('/id/');
  });

  it('🔴 un lien qui dit sa langue (`?langue=fr`, nos e-mails) la garde à l’étranger ; un autre paramètre, non', () => {
    expect(accueil({ pays: 'AE', recherche: '?langue=fr' })).toBe('/');
    expect(accueil({ pays: 'AE', recherche: '?utm_source=x' })).toBe('/en/');
  });

  it('🔴 jamais en venant du site ou de la console ; depuis ailleurs, si', () => {
    for (const avant of ['https://app.messagingme.fr/en/pricing/', 'https://app.messagingme.fr/', 'https://console.messagingme.app/']) {
      expect(accueil({ pays: 'US', avant }), avant).toBe('/');
      expect(accueil({ pays: 'FR', avant, choix: 'en' }), avant).toBe('/');
    }
    for (const avant of ['https://www.google.com/', 'https://www.messagingme.fr/', 'https://appxmessagingme.fr/']) expect(accueil({ pays: 'US', avant }), avant).toBe('/en/');
  });

  it.each([
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
    'Mozilla/5.0 (compatible; Google-InspectionTool/1.0;)', 'GoogleOther', 'Mediapartners-Google', 'AdsBot-Google (+http://www.google.com/adsbot.html)',
    'Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)', 'Mozilla/5.0 (compatible; ChatGPT-User/1.0; +https://openai.com/bot)', 'OAI-SearchBot/1.0',
    'Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)', 'Claude-User/1.0', 'Mozilla/5.0 (compatible; PerplexityBot/1.0)', 'Perplexity-User/1.0', 'CCBot/2.0', 'Bytespider',
    'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)', 'meta-externalagent/1.1', 'WhatsApp/2.23.20.0', 'LinkedInBot/1.0', 'Twitterbot/1.0', 'Slackbot-LinkExpanding 1.0', 'TelegramBot (like TwitterBot)',
    'Mozilla/5.0 AppleWebKit/537.36 Chrome-Lighthouse', 'Mozilla/5.0 (compatible; YandexBot/3.0)', 'Mozilla/5.0 (compatible; Baiduspider/2.0)', 'Applebot/0.1', 'DuckDuckBot/1.1', 'curl/8.4.0', 'node', 'Go-http-client/2.0', 'axios/1.7.2', '',
  ])('🔴 un robot lit chaque adresse dans sa langue : %s', (agent) => {
    expect(accueil({ pays: 'US', agent })).toBe('/');
    // Seul ce qui exécute les pages demande `/langue.json`, et cela se présente comme un navigateur.
    if (agent.startsWith('Mozilla/')) expect(demandee({ pays: 'US', agent })).toBe('fr');
  });

  it.each([
    'Mozilla/5.0 (Linux; Android 13; CUBOT P80) AppleWebKit/537.36 Chrome/138.0.0.0 Mobile Safari/537.36',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 [FBAN/FBIOS;FBAV/480.0]',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 GSA/340.0 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/138.0 Mobile Safari/537.36 Instagram 350.0', 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 [LinkedInApp]/9.30',
    'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Version/4.0 Chrome/138.0 Mobile Safari/537.36 WhatsApp/2.24.1',
  ])('une personne n’est pas prise pour un robot : %s', (agent) => {
    expect(accueil({ pays: 'US', agent })).toBe('/en/');
  });

  it('🔴 seule l’adresse « / » redirige par pays, et jamais pour toujours', () => {
    const parPays = config.redirects.filter((r) => [...(r.has ?? []), ...(r.missing ?? [])].some((c) => c.type !== 'host'));
    expect(parPays.map((r) => r.source)).toEqual(parPays.map(() => '/'));
    expect(parPays.every((r) => r.permanent === false)).toBe(true);
    for (const l of LANGUES_DU_SITE.filter((x) => x !== 'fr')) expect(existsSync(join(SITE, l, 'index.html')), l).toBe(true);
    // La limite de Vercel pour la valeur d'une condition.
    for (const r of parPays) for (const c of [...(r.has ?? []), ...(r.missing ?? [])]) expect((c.value ?? '').length).toBeLessThan(4096);
  });

  it('🔴 un robot n’a pas `/langue.json` : Google exécute site.js depuis les États-Unis', () => {
    expect(lire('robots.txt')).toMatch(/^Disallow: \/langue\.json\nDisallow: \/langue\/$/m);
  });
});

describe('les liens de la console vers le site', () => {
  it('🔴 disent d’où ils viennent (jamais `noreferrer`) : sinon l’aide ouverte en français à l’étranger passerait en anglais', () => {
    const fichiers = ['app', 'components'].flatMap((d) => readdirSync(join(SITE, '../web', d), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx')).map((f) => join(SITE, '../web', d, f)));
    const liens = fichiers.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/<a\b[^<]*?\brel="[^"]*"/g)].map((m) => ({ f, balise: m[0] })))
      .filter(({ balise }) => /app\.messagingme\.fr\/|AIDE_\w+\.fr|tutoriel\.fr|enSavoirPlus/.test(balise));
    expect(liens.length).toBeGreaterThan(8);
    for (const { f, balise } of liens) expect(balise, f).not.toContain('noreferrer');
  });
});

describe('le bloc de site.js, sur les vraies pages', () => {
  async function ouvrir(fichier: string, o: { reponse?: string; referent?: string; cookies?: string; recherche?: string; ancre?: string } = {}) {
    const js = lire('site.js');
    const debut = js.indexOf('// Chacun arrive dans sa langue');
    const fin = js.indexOf('\n})();', debut);
    expect(debut > 0 && fin > debut, 'le bloc des langues de site.js').toBe(true);
    const html = lire(fichier);
    const vu = { va: null as string | null, demande: null as string | null, cookie: '' };
    const planete = [...html.matchAll(/<a class="langue" [^>]*hreflang="([^"]+)"/g)].map((m) => {
      const a = { clic: () => {}, getAttribute: () => m[1]!, addEventListener: (_: string, f: () => void) => { a.clic = f; } };
      return a;
    });
    const fetch = (u: string) => { vu.demande = u; return Promise.resolve({ ok: o.reponse !== undefined, json: () => Promise.resolve(o.reponse) }); };
    runInNewContext(js.slice(debut, fin + 6), {
      URL, encodeURIComponent, fetch, window: { fetch },
      location: { search: o.recherche ?? '', hash: o.ancre ?? '', replace: (u: string) => { vu.va = u; } },
      document: {
        documentElement: { lang: /<html lang="([^"]+)"/.exec(html)![1] }, referrer: o.referent ?? '',
        get cookie() { return o.cookies ?? ''; }, set cookie(c: string) { vu.cookie = c; },
        querySelectorAll: () => planete,
        querySelector: (s: string) => {
          if (s === '.c-merci') return html.includes('c-merci') ? {} : null;
          const l = /\^="(\w+)"/.exec(s)![1];
          const href = new RegExp(`<link rel="alternate" hreflang="${l}[^"]*" href="([^"]+)"`).exec(html)?.[1];
          return href ? { getAttribute: () => href } : null;
        },
      },
    });
    await new Promise((r) => setTimeout(r, 0));
    return { ...vu, planete, lireCookie: () => vu.cookie };
  }

  it('🔴 la page suit sa jumelle, avec ses paramètres, son ancre et le site d’avant', async () => {
    expect((await ouvrir('tarifs/index.html', { reponse: 'en' })).va).toBe('/en/pricing/?depuis=direct');
    expect((await ouvrir('tarifs/index.html', { reponse: 'pt', recherche: '?utm_source=x&fbclid=y', ancre: '#solo' })).va).toBe('/pt/precos/?utm_source=x&fbclid=y&depuis=direct#solo');
    expect((await ouvrir('tarifs/index.html', { reponse: 'en', referent: 'https://www.google.com/' })).va).toBe('/en/pricing/?depuis=www.google.com');
    expect((await ouvrir('tarifs/index.html', { reponse: 'en', recherche: '?a=1', referent: 'https://chatgpt.com/' })).va).toBe('/en/pricing/?a=1&depuis=chatgpt.com');
  });

  it('🔴 elle reste où elle est : en français, sans réponse, venue de chez nous, sans jumelle, ou déjà traduite', async () => {
    expect((await ouvrir('tarifs/index.html', { reponse: 'fr' })).va).toBeNull();
    expect((await ouvrir('tarifs/index.html')).va).toBeNull();
    for (const referent of ['https://app.messagingme.fr/en/pricing/', 'https://console.messagingme.app/']) {
      expect(await ouvrir('tarifs/index.html', { reponse: 'en', referent, cookies: `${COOKIE}=en` })).toMatchObject({ va: null, demande: null });
    }
    expect((await ouvrir('404.html', { reponse: 'en' })).va).toBeNull();
    // Le retour du formulaire de contact, envoyé ou refusé, que l'API renvoie sans page d'avant.
    expect((await ouvrir('contact/merci/index.html', { reponse: 'en' })).va).toBeNull();
    expect((await ouvrir('contact/index.html', { reponse: 'en', recherche: '?erreur=champs' })).va).toBeNull();
    // Le lien d'un e-mail écrit en français.
    expect(await ouvrir('aide/index.html', { reponse: 'en', recherche: '?langue=fr' })).toMatchObject({ va: null, demande: null });
    expect((await ouvrir('contact/index.html', { reponse: 'en' })).va).toBe('/en/contact/?depuis=direct');
    for (const p of ['en/pricing/index.html', 'pt/precos/index.html', 'es/precios/index.html', 'de/preise/index.html', 'it/prezzi/index.html', 'id/harga/index.html']) expect(await ouvrir(p, { reponse: 'en' })).toMatchObject({ va: null, demande: null });
  });

  it('🔴 la planète : le clic retient la langue, et le choix gardé décide sans demander le pays', async () => {
    const p = await ouvrir('tarifs/index.html', { reponse: 'fr' });
    expect(p.lireCookie()).toBe('');
    p.planete.find((a) => a.getAttribute() === 'pt-BR')!.clic();
    expect(p.lireCookie()).toBe('mm-langue=pt; path=/; max-age=31536000; SameSite=Lax; Secure');
    expect(await ouvrir('tarifs/index.html', { reponse: 'en', cookies: `a=b; ${COOKIE}=fr` })).toMatchObject({ va: null, demande: null });
    expect(await ouvrir('tarifs/index.html', { reponse: 'fr', cookies: `${COOKIE}=en; a=b` })).toMatchObject({ va: '/en/pricing/?depuis=direct', demande: null });
  });
});
