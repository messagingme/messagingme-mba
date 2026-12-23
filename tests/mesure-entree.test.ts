import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

/**
 * LE CADRE DE LA MESURE (`web/public/mesure.js`), exécuté sur un faux navigateur : Google et Meta n'y sont chargés qu'avec
 * l'accord de LEUR usage, et aucun secret d'une vraie adresse n'y entre. Plan : docs/superpowers/plans/2026-12-22-mesure-des-inscriptions.md.
 */
const lire = (chemin: string): string => readFileSync(join(process.cwd(), chemin), 'utf8');
const CADRE = lire('web/public/mesure.js');
const recent = (): string => new Date(Date.now() - 1000).toISOString();

function monter(o: { recherche?: string; garde?: unknown; etapes?: unknown[]; seul?: boolean } = {}) {
  const scripts: string[] = [];
  const cookies: string[] = [];
  const session = new Map<string, string>([['mm-etapes', JSON.stringify(o.etapes ?? [])]]);
  const ecouteurs: Array<(m: unknown) => void> = [];
  const parent = {};
  const fenetre: Record<string, any> = { addEventListener: (_t: string, f: (m: unknown) => void) => { ecouteurs.push(f); } };
  fenetre.parent = o.seul ? fenetre : parent;
  runInNewContext(CADRE, {
    window: fenetre,
    document: {
      createElement: () => ({ src: '' }),
      head: { appendChild: (s: { src: string }) => { scripts.push(s.src); } },
      set cookie(v: string) { cookies.push(v); },
    },
    location: { search: o.recherche ?? '?page=/signup', origin: 'https://console.messagingme.app', hostname: 'console.messagingme.app' },
    localStorage: { getItem: () => (o.garde === undefined ? null : JSON.stringify(o.garde)) },
    sessionStorage: { getItem: (k: string) => session.get(k) ?? null, setItem: (k: string, v: string) => { session.set(k, v); } },
    URLSearchParams, Date, JSON,
  });
  const file = (): unknown[][] => ((fenetre.dataLayer ?? []) as ArrayLike<unknown>[]).map((a) => Array.from(a));
  const meta = (): unknown[][] => ((fenetre.fbq?.queue ?? []) as ArrayLike<unknown>[]).map((a) => Array.from(a));
  return { scripts, cookies, file, meta, session, dire: (data: unknown, origin = 'https://console.messagingme.app') => ecouteurs.forEach((f) => f({ source: parent, origin, data })) };
}

describe('le cadre de la mesure', () => {
  it('🔴 sans choix, avec un refus ou un choix périmé : rien n’est chargé', () => {
    const vieux = new Date(Date.now() - 184 * 864e5).toISOString();
    for (const garde of [undefined, null, { mesure: false, pub: false, le: recent() }, { mesure: true, pub: true, le: vieux }, { mesure: true, pub: true }]) {
      expect(monter({ garde }).scripts, JSON.stringify(garde)).toEqual([]);
    }
  });

  it('🔴 un accord écrit dans l’adresse du cadre ne vaut rien', () => {
    expect(monter({ recherche: '?page=/signup&accord=mp&mesure=true&pub=true' }).scripts).toEqual([]);
  });

  it('🔴 chaque accord charge son seul outil', () => {
    const mesure = monter({ garde: { mesure: true, pub: false, le: recent() } });
    expect(mesure.scripts).toEqual([expect.stringContaining('googletagmanager.com')]);
    const pub = monter({ garde: { mesure: false, pub: true, le: recent() }, etapes: [{ id: '1', nom: 'inscription' }] });
    expect(pub.scripts).toEqual([expect.stringContaining('connect.facebook.net')]);
    expect(pub.file()).toEqual([]);
  });

  it('une page inconnue, ou le cadre ouvert seul : rien', () => {
    const garde = { mesure: true, pub: true, le: recent() };
    expect(monter({ garde, recherche: '?page=/inbox' }).scripts).toEqual([]);
    expect(monter({ garde, recherche: '' }).scripts).toEqual([]);
    expect(monter({ garde, seul: true }).scripts).toEqual([]);
  });

  it('la page dite à GA4 et à Meta est la sienne, jamais une adresse réelle', () => {
    const v = monter({ garde: { mesure: true, pub: true, le: recent() }, recherche: '?page=/signup/confirm&referent=https://www.google.com/&campagne=utm_source%3Dlinkedin' });
    expect(v.file().find((a) => a[0] === 'config')?.[2]).toMatchObject({
      page_location: 'https://console.messagingme.app/signup/confirm?utm_source=linkedin', page_referrer: 'https://www.google.com/',
      allow_google_signals: false, allow_ad_personalization_signals: false,
    });
    expect(v.meta()).toEqual([['init', '430064039366684'], ['track', 'PageView'], ['trackCustom', 'InscriptionVue', { page: '/signup/confirm' }]]);
  });

  it('les identifiants de Meta bien formés deviennent ses cookies, les autres non', () => {
    const garde = { mesure: false, pub: true, le: recent() };
    expect(monter({ garde, recherche: '?page=/signup&fbc=fb.1.17.abc' }).cookies).toEqual([expect.stringMatching(/^_fbc=fb\.1\.17\.abc; .*domain=\.messagingme\.app$/)]);
    expect(monter({ garde, recherche: `?page=/signup&fbc=${encodeURIComponent('fb.1.1.a; domain=x')}` }).cookies).toEqual([]);
  });

  it('🔴 l’adresse laissée part chez Meta (`Lead`), une seule fois, avec ou sans GA4 ; les autres étapes partent du serveur', () => {
    const lead = (v: ReturnType<typeof monter>) => v.meta().filter((a) => a[1] === 'Lead');
    const etapes = [{ id: '1', nom: 'lien_demande', details: {} }, { id: '2', nom: 'inscription', details: { methode: 'google' } }];
    const deux = monter({ garde: { mesure: true, pub: true, le: recent() }, etapes });
    expect(lead(deux)).toEqual([['track', 'Lead', {}, { eventID: '1' }]]);
    expect(deux.meta()).toHaveLength(4);
    // GA4 n'a pas encore pris l'étape : elle attend, marquée. Le cadre de la page suivante ne la redit pas à Meta.
    const suivant = monter({ garde: { mesure: true, pub: true, le: recent() }, etapes: JSON.parse(deux.session.get('mm-etapes')!) });
    expect(lead(suivant)).toEqual([]);
    expect(suivant.file().filter((a) => a[0] === 'event').map((a) => a[1])).toEqual(['lien_demande', 'inscription']);
    const pub = monter({ garde: { mesure: false, pub: true, le: recent() }, etapes });
    expect(lead(pub)).toHaveLength(1);
    expect(pub.file()).toEqual([]);
    expect(JSON.parse(pub.session.get('mm-etapes')!)).toEqual([]);
    expect(monter({ garde: { mesure: true, pub: false, le: recent() }, etapes }).meta()).toEqual([]);
  });

  it('une étape part une fois, reste en file tant que GA4 ne l’a pas prise, et un nom inconnu est ignoré', () => {
    const v = monter({ garde: { mesure: true, pub: false, le: recent() }, etapes: [{ id: '1', nom: 'inscription', details: { methode: 'google' } }, { id: '2', nom: 'achat' }] });
    const evenements = () => v.file().filter((a) => a[0] === 'event');
    expect(evenements()).toHaveLength(1);
    expect(evenements()[0]).toMatchObject(['event', 'inscription', { methode: 'google' }]);
    v.dire('mm-etapes');
    expect(evenements()).toHaveLength(1);
    expect(JSON.parse(v.session.get('mm-etapes')!)).toHaveLength(2);
    (evenements()[0]![2] as { event_callback: () => void }).event_callback();
    expect(JSON.parse(v.session.get('mm-etapes')!)).toMatchObject([{ id: '2' }]);
  });
});

describe('le cadre, la console et la vitrine disent la même chose', () => {
  const identifiants = (s: string): string[] => [s.match(/PIXEL\s*=\s*'(\d+)'/)?.[1] ?? '?', s.match(/GA\s*=\s*'(G-[A-Z0-9]+)'/)?.[1] ?? '?'];

  it('🔴 les mêmes identifiants Google et Meta que la vitrine : sinon les visiteurs se comptent dans deux comptes', () => {
    expect(identifiants(CADRE)).toEqual(identifiants(lire('site/site.js')));
    expect(identifiants(CADRE)).not.toContain('?');
  });

  it('les pages du cadre sont celles que la console sait monter', () => {
    const duCadre = [...(CADRE.match(/PAGES = \{([\s\S]*?)\};/)?.[1] ?? '').matchAll(/'(\/[^']*)':/g)].map((m) => m[1]);
    const duType = [...(lire('web/components/MesureEntree.tsx').match(/type PageMesuree = ([^;]*);/)?.[1] ?? '').matchAll(/'([^']*)'/g)].map((m) => m[1]);
    expect(duCadre.length).toBeGreaterThan(3);
    expect(duCadre.sort()).toEqual(duType.sort());
  });

  it('les étapes du cadre sont celles que la console sait noter', () => {
    const duCadre = [...(CADRE.match(/NOMS = \[([^\]]*)\]/)?.[1] ?? '').matchAll(/'([^']*)'/g)].map((m) => m[1]);
    const duType = [...(lire('web/lib/mesure.ts').match(/type EtapeMesuree = ([^;]*);/)?.[1] ?? '').matchAll(/'([^']*)'/g)].map((m) => m[1]);
    expect(duCadre.length).toBeGreaterThan(0);
    expect(duCadre.sort()).toEqual(duType.sort());
  });
});
