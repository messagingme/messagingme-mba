import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdressesDesEspaces, originesDesAgences } from '../src/agences/adresses';
import { meneA, saisieDomaine } from '../src/agences/domaine-propre';
import { fermerAdresse, ouvrirAdresse, renvoyerAdresse } from '../src/agences/vercel';
import { extraireRapports } from '../src/csp/rapports';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';

/** LES ADRESSES D'UNE AGENCE (marque blanche, lot 2) : le marchand sous le domaine neutre, tous les autres comme avant. */
const DOMAINE = 'agences.exemple';
const NOUS = { APP_URL: 'https://console.nous.test/', PUBLIC_API_URL: 'https://api.nous.test' };
const MARCHAND = '11111111-2222-4333-8444-555555555555';
const SANS_MARQUE = '21111111-2222-4333-8444-555555555555';
const DIRECT = '31111111-2222-4333-8444-555555555555';

function monter(domaine: string, o: { panne?: () => boolean } = {}) {
  let lectures = 0;
  let t = 0;
  const pool = {
    query: async (sql: string, params?: [string]) => {
      lectures += 1;
      if (o.panne?.()) throw new Error('base muette');
      const rows = [{ id: MARCHAND, sous_domaine: 'paul' }, { id: SANS_MARQUE, sous_domaine: null }];
      if (sql.startsWith('select 1')) return { rows: params?.[0] === 'paul' ? [{}] : [] };
      return { rows: params ? rows.filter((r) => r.id === params[0].toLowerCase()) : rows };
    },
  };
  const adresses = new AdressesDesEspaces(pool as never, { ...NOUS, DOMAINE_AGENCES: domaine }, () => t);
  return { adresses, lectures: () => lectures, avancer: (ms: number) => { t += ms; } };
}

describe('les adresses d’un espace', () => {
  it('🔴 un marchand : la console de son agence et l’API neutre ; sans marque validée, la console neutre', async () => {
    const { adresses } = monter(DOMAINE);
    expect(await adresses.console(MARCHAND)).toBe('https://paul.agences.exemple');
    expect(await adresses.console(MARCHAND.toUpperCase())).toBe('https://paul.agences.exemple');
    expect(await adresses.console(SANS_MARQUE)).toBe('https://connexion.agences.exemple');
    for (const t of [MARCHAND, SANS_MARQUE]) {
      expect([await adresses.racine(t), await adresses.api(t)]).toEqual(['https://api.agences.exemple', 'https://api.agences.exemple']);
    }
    expect(adresses.racines).toEqual(['https://api.nous.test', 'https://api.agences.exemple']);
  });

  it('🔴 tout autre espace garde nos adresses ; sans domaine, rien n’est lu en base', async () => {
    const avec = monter(DOMAINE);
    expect([await avec.adresses.console(DIRECT), await avec.adresses.racine(DIRECT), await avec.adresses.api(DIRECT)])
      .toEqual(['https://console.nous.test', 'https://api.nous.test', 'https://api.nous.test']);
    const sans = monter('');
    expect([await sans.adresses.console(MARCHAND), await sans.adresses.racine(MARCHAND)]).toEqual(['https://console.nous.test', 'https://api.nous.test']);
    expect([sans.lectures(), sans.adresses.racines]).toEqual([0, ['https://api.nous.test']]);
  });

  it('🔴 mot de passe perdu : l’origine ne choisit qu’une adresse ouverte ; un nom libre du domaine ramène à la console neutre', async () => {
    const { adresses } = monter(DOMAINE);
    for (const o of ['https://paul.agences.exemple', 'https://connexion.agences.exemple']) expect(await adresses.consoleDeLaPage(o)).toBe(o);
    for (const o of ['https://libre.agences.exemple', 'https://api.agences.exemple']) expect(await adresses.consoleDeLaPage(o)).toBe('https://connexion.agences.exemple');
    for (const o of ['https://hostile.test', undefined]) {
      expect(await adresses.consoleDeLaPage(o), String(o)).toBe('https://console.nous.test');
    }
    expect(await monter('').adresses.consoleDeLaPage('https://paul.agences.exemple')).toBe('https://console.nous.test');
  });

  it('🔴 mot de passe perdu : sans domaine d’agences, notre console sans rien lire ; avec, la page d’une autre agence ne choisit rien', async () => {
    // Le détail des cas se joue sur une vraie base (`tests/integration/marque-agence.integration.test.ts`) : ici, ce que le
    // code décide de ce que la base lui rend.
    const sans = monter('');
    expect(await sans.adresses.consoleDuCompte('https://paul.agences.exemple', [MARCHAND])).toBe('https://console.nous.test');
    expect(sans.lectures()).toBe(0);

    const pool = {
      query: async (sql: string, params: unknown[]) => {
        // « paul » et « autre » sont deux agences en ligne ; le compte n'a qu'un espace, marchand de Paul.
        if (sql.startsWith('select 1')) return { rows: ['paul', 'autre'].includes(params[0] as string) ? [{}] : [] };
        if (sql.startsWith('select t.id from tenants t')) return { rows: params[1] === 'paul' ? [{ id: MARCHAND }] : [] };
        if (sql.includes('any($1::uuid[])')) return { rows: (params[0] as string[]).filter((id) => id === MARCHAND).map((id) => ({ id, sous_domaine: 'paul' })) };
        throw new Error(`requête inattendue : ${sql}`);
      },
    };
    const adresses = new AdressesDesEspaces(pool as never, { ...NOUS, DOMAINE_AGENCES: DOMAINE });
    expect(await adresses.consoleDuCompte('https://paul.agences.exemple', [MARCHAND])).toBe('https://paul.agences.exemple');
    expect(await adresses.consoleDuCompte('https://autre.agences.exemple', [MARCHAND])).toBe('https://paul.agences.exemple');
    expect(await adresses.consoleDuCompte('https://autre.agences.exemple', [MARCHAND.toUpperCase()])).toBe('https://paul.agences.exemple');
    // Un espace qui n'est pas celui d'un marchand, seul ou à côté : notre console.
    for (const compte of [[DIRECT], [DIRECT, MARCHAND], []]) {
      expect(await adresses.consoleDuCompte('https://autre.agences.exemple', compte), compte.join()).toBe('https://console.nous.test');
    }
  });

  it('🔴 le nom qui signe un e-mail passe le filet de l’envoi : une autre marque, un lien ou un numéro laissent « Console »', async () => {
    const ligne = { nom: 'Agence Paul', couleur: '#0066aa', email_support: 'aide@paul.test', logo_code: null, logo_mime: null, icone_code: null, icone_mime: null, accueil: null, menu_fonce: false, lien_aide: null, invitation: null };
    const signer = async (rendue: object) => new AdressesDesEspaces({ query: async () => ({ rows: [rendue] }) } as never, { ...NOUS, DOMAINE_AGENCES: DOMAINE }).signature(MARCHAND);
    expect(await signer({ agence: 'Agence', ...ligne })).toMatchObject({ nom: 'Agence Paul', support: 'aide@paul.test', domaine: DOMAINE });
    // Sans marque en ligne (`nom` nul) : le nom de l'agence, recopié de celui de son espace.
    expect((await signer({ agence: 'Agence Dupont', nom: null }))?.nom).toBe('Agence Dupont');
    for (const agence of ['WhatsApp Business', 'Meta Business', 'Whats\u0410pp Support', 'connexion-espace.com', 'Rappelez le 06 12 34 56 78']) {
      expect(await signer({ agence, nom: null }), agence).toMatchObject({ nom: 'Console', couleur: null, support: null });
    }
    // Une marque rangée avant ces règles : son nom tombe, le reste de sa marque demeure.
    expect(await signer({ agence: 'Agence', ...ligne, nom: 'Facebook Ads' })).toMatchObject({ nom: 'Console', couleur: '#0066aa', support: 'aide@paul.test' });
  });

  it('🔴 la console se relit à chaque invitation ; les liens servent une demi-minute, et une lecture ratée n’est pas gardée', async () => {
    let panne = false;
    const m = monter(DOMAINE, { panne: () => panne });
    await m.adresses.console(MARCHAND); await m.adresses.console(MARCHAND);
    expect(m.lectures()).toBe(2);
    await m.adresses.racine(MARCHAND); await m.adresses.api(DIRECT);
    expect(m.lectures()).toBe(3);
    m.avancer(30_000); panne = true;
    await expect(m.adresses.racine(MARCHAND)).rejects.toThrow('base muette');
    panne = false;
    expect(await m.adresses.racine(MARCHAND)).toBe('https://api.agences.exemple');
  });
});

describe('le domaine propre d’une agence (0383)', () => {
  it('🔴 ce n’est la page de personne : aucun jeton n’y part, et rien ne le lit en base', async () => {
    const { adresses, lectures } = monter(DOMAINE);
    expect([await adresses.consoleDeLaPage('https://app.paul.fr'), [...await adresses.espacesDeLaPage('https://app.paul.fr', [MARCHAND, DIRECT])], lectures()]).toEqual(['https://console.nous.test', [MARCHAND, DIRECT], 0]);
    expect([await adresses.console(MARCHAND), await adresses.racine(MARCHAND)]).toEqual(['https://paul.agences.exemple', 'https://api.agences.exemple']);
  });

  it('🔴 la saisie : un sous-domaine de SON site, ni le nôtre, ni le neutre, ni une adresse IP, ni un domaine nu', () => {
    const lire = (domaine: string) => saisieDomaine(DOMAINE).safeParse({ domaine }).data?.domaine;
    expect(lire(' App.Paul.fr ')).toBe('app.paul.fr');
    for (const d of ['paul.fr', 'x.messagingme.app', 'x.app.messagingme.fr', 'x.agences.exemple', 'x.y.vercel.app', 'a.b.localhost', '10.0.0.1', 'https://app.paul.fr', 'app.paul.fr/x', 'app..fr', '-a.paul.fr', '*.paul.fr', 'app.paul.fr:80', '']) expect(lire(d), d).toBeUndefined();
  });

  it('🔴 le CNAME mène à SON adresse neutre, pas à celle d’une autre ; une résolution qui échoue est un non', async () => {
    const cible = 'paul.agences.exemple';
    expect(await meneA('app.paul.fr', cible, async () => ['Paul.agences.exemple.'])).toBe(true);
    for (const noms of [['marie.agences.exemple'], ['cname.vercel-dns.com'], []]) expect(await meneA('app.paul.fr', cible, async () => noms)).toBe(false);
    expect(await meneA('app.paul.fr', cible, async () => { throw new Error('ENODATA'); })).toBe(false);
    vi.useFakeTimers();
    try {
      const muet = meneA('app.paul.fr', cible, () => new Promise(() => {}));
      await vi.advanceTimersByTimeAsync(3_000);
      expect(await muet).toBe(false);
    } finally { vi.useRealTimers(); }
  });
});

const ETRANGERES = [
  'http://paul.agences.exemple', 'https://agences.exemple', 'https://paul.agences.exemple.hostile.test', 'https://paulagences.exemple',
  'https://a.paul.agences.exemple', 'https://paul.agencesXexemple', 'https://paul.agences.exemple:8443', 'https://hostile.test/.agences.exemple', 'null', '',
];

describe('les pages d’une agence appellent l’API', () => {
  it('🔴 un seul niveau sous le domaine, en https, et rien d’autre', () => {
    const motif = originesDesAgences(DOMAINE)!;
    for (const o of ['https://paul.agences.exemple', 'https://chez-paul2.agences.exemple']) expect(motif.test(o), o).toBe(true);
    for (const o of ETRANGERES) expect(motif.test(o), o).toBe(false);
    expect(originesDesAgences('')).toBeNull();
  });

  it('🔴 CORS : l’adresse d’agence entre, sans credentials ; une étrangère non, et aucune sans domaine', async () => {
    const lire = async (domaine: string, origin: string) => {
      const app = buildServer({
        queue: new FakeQueue(), corsOrigins: ['https://console.nous.test'],
        marquePublique: {
          domaineAgences: domaine, marques: { duSousDomaine: async () => null, logo: async () => null },
        },
      });
      const r = await app.inject({ method: 'GET', url: '/marque', headers: { origin } });
      await app.close();
      expect(r.headers['access-control-allow-credentials']).toBeUndefined();
      return r.headers['access-control-allow-origin'];
    };
    expect(await lire(DOMAINE, 'https://paul.agences.exemple')).toBe('https://paul.agences.exemple');
    expect(await lire(DOMAINE, 'https://console.nous.test')).toBe('https://console.nous.test');
    expect(await lire(DOMAINE, 'https://paul.agences.exemple.hostile.test')).toBeUndefined();
    expect(await lire('', 'https://paul.agences.exemple')).toBeUndefined();
    // Le domaine propre d'une agence (0383) n'entre pas : son DNS est à elle, et aucune de nos pages n'y vit.
    expect(await lire(DOMAINE, 'https://app.paul.fr')).toBeUndefined();
  });

  it('un rapport CSP d’une page d’agence compte, celui d’une page étrangère non', () => {
    const rapport = (page: string) => ({ 'csp-report': { 'document-uri': page, 'violated-directive': 'connect-src', 'blocked-uri': 'https://x.test/a' } });
    const lus = (page: string) => extraireRapports(rapport(page), ['https://console.nous.test', originesDesAgences(DOMAINE)!]).length;
    expect([lus('https://paul.agences.exemple/login'), lus('https://console.nous.test/login'), lus('https://hostile.test/login')]).toEqual([1, 1, 0]);
  });
});

describe('la politique de sécurité de la console', () => {
  afterEach(() => { vi.unstubAllEnvs(); });
  type Regle = { source: string; missing?: Array<{ type: string; value: string }>; headers: Array<{ key: string; value: string }> };
  const regles = async (domaine: string): Promise<Regle[]> => {
    vi.stubEnv('NEXT_PUBLIC_API_URL', 'https://api.nous.test');
    vi.stubEnv('NEXT_PUBLIC_DOMAINE_AGENCES', domaine);
    const adresse = `${pathToFileURL(join(process.cwd(), 'web', 'next.config.mjs')).href}?domaine=${domaine}`;
    return ((await import(/* @vite-ignore */ adresse)) as { default: { headers(): Promise<Regle[]> } }).default.headers();
  };
  const csp = (r: Regle) => r.headers.find((h) => h.key === 'Content-Security-Policy')!.value;

  it('🔴 sous une adresse d’agence, elle nomme l’API neutre et jamais la nôtre ; ailleurs, rien ne change', async () => {
    const avec = await regles(DOMAINE);
    const agence = avec.findIndex((r) => r.missing !== undefined);
    const mesure = avec.filter((r) => r.source === '/mesure.html');
    expect([mesure.length, mesure[1]!.missing, csp(mesure[1]!).includes('nous.test'), avec.at(-1)]).toEqual([2, avec[agence]!.missing, false, mesure[1]]);
    expect(agence, 'après la règle générale, sinon elle ne gagne pas').toBeGreaterThan(avec.findIndex((r) => r.source === '/:path*'));
    expect(csp(avec[agence]!)).toContain("connect-src 'self' https://api.agences.exemple ");
    expect(csp(avec[agence]!)).toContain('report-uri https://api.agences.exemple/csp-rapports');
    expect(csp(avec[agence]!)).not.toContain('nous.test');
    const hote = new RegExp(`^${avec[agence]!.missing![0]!.value}$`);
    // La règle vaut partout où l'hôte n'est PAS un des nôtres.
    expect(['paul.agences.exemple', 'app.paul.fr', 'console.messagingme.app', 'localhost'].map((h) => !hote.test(h))).toEqual([true, true, false, false]);
    const sans = await regles('');
    expect(sans.some((r) => r.missing !== undefined)).toBe(false);
    expect(csp(sans[0]!)).toBe(csp(avec[0]!));
    expect(csp(sans[0]!)).toContain("connect-src 'self' https://api.nous.test ");
  });
});

describe('🔴 aucune page de la console ne se sert sous un nom que nous ne tenons pas', () => {
  afterEach(() => { vi.unstubAllEnvs(); });
  type Renvoi = { source: string; missing?: Array<{ type: string; value: string }>; destination: string; permanent: boolean };
  const renvois = async (domaine: string): Promise<Renvoi[]> => {
    vi.stubEnv('NEXT_PUBLIC_DOMAINE_AGENCES', domaine);
    const adresse = `${pathToFileURL(join(process.cwd(), 'web', 'next.config.mjs')).href}?renvois=${domaine}`;
    return ((await import(/* @vite-ignore */ adresse)) as { default: { redirects(): Promise<Renvoi[]> } }).default.redirects();
  };

  it('tout autre hôte renvoie à l’adresse neutre, avant toute autre règle ; les nôtres et ceux des agences, jamais', async () => {
    const [premier] = await renvois(DOMAINE);
    expect(premier).toMatchObject({ source: '/:path*', destination: 'https://connexion.agences.exemple/:path*', permanent: false });
    // Next ancre lui-même l'expression aux deux bouts.
    const tenu = new RegExp(`^${premier!.missing![0]!.value}$`);
    for (const h of ['app.paul.fr', 'agences.exemple', 'a.paul.agences.exemple', 'paul.agencesXexemple', 'paul.agences.exemple.hostile.test', 'messagingme.app.hostile.test', 'hostile.test']) expect(tenu.test(h), h).toBe(false);
    for (const h of ['paul.agences.exemple', 'connexion.agences.exemple', 'console.messagingme.app', 'engageme.messagingme.app', 'messagingme-mba-git-x.vercel.app', 'localhost', '127.0.0.1']) expect(tenu.test(h), h).toBe(true);
  });

  it('sans domaine d’agences, aucun renvoi de plus', async () => {
    expect((await renvois('')).filter((r) => r.missing !== undefined)).toEqual([]);
  });
});

describe('ouvrir l’adresse chez Vercel', () => {
  const acces = { jeton: 'jeton-d-essai', projet: 'prj_1', equipe: 'team_1' };
  const jouer = async (reponses: Array<[number, unknown] | Error>, geste: (aller: typeof fetch) => Promise<boolean> = (aller) => ouvrirAdresse(acces, 'paul.agences.exemple', aller)) => {
    const appels: string[] = [];
    const ok = await geste((async (url: string, init: RequestInit) => {
      appels.push(`${init.method} ${url} ${String(init.body ?? '')}`.trim());
      const r = reponses[appels.length - 1]!;
      if (r instanceof Error) throw r;
      return new Response(JSON.stringify(r[1]), { status: r[0] });
    }) as never);
    return { ok, appels };
  };
  afterEach(() => { vi.restoreAllMocks(); });

  const DNS_BON: [number, unknown] = [200, { misconfigured: false }];
  it('déjà ouverte : rien n’est ajouté ; absente : elle l’est ; le DNS se lit dans les deux cas', async () => {
    const dns = 'GET https://api.vercel.com/v6/domains/paul.agences.exemple/config?teamId=team_1';
    const deja = await jouer([[200, { verified: true }], DNS_BON]);
    expect([deja.ok, deja.appels]).toEqual([true, ['GET https://api.vercel.com/v9/projects/prj_1/domains/paul.agences.exemple?teamId=team_1', dns]]);
    const neuve = await jouer([[404, { error: {} }], [200, { verified: true }], DNS_BON]);
    expect([neuve.ok, neuve.appels.slice(1)]).toEqual([true, ['POST https://api.vercel.com/v10/projects/prj_1/domains?teamId=team_1 {"name":"paul.agences.exemple"}', dns]]);
  });

  it('🔴 non vérifiée, DNS ailleurs, refusée, injoignable ou sans accès : fermée, et le journal ne porte jamais le jeton', async () => {
    const lignes: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((l: unknown) => { lignes.push(String(l)); });
    const cas: Array<Array<[number, unknown] | Error>> = [
      [[404, {}], [200, { verified: false }]], [[403, {}], [403, {}]], [new Error('réseau coupé')],
      [[200, { verified: true }], [200, { misconfigured: true }]], [[200, { verified: true }], [500, null]],
    ];
    for (const r of cas) expect((await jouer(r)).ok).toBe(false);
    expect(await ouvrirAdresse({ ...acces, jeton: '' }, 'paul.agences.exemple', (() => { throw new Error('appel interdit'); }) as never)).toBe(false);
    expect(lignes).toHaveLength(6);
    expect(lignes.join()).not.toContain('jeton-d-essai');
  });

  describe('le domaine propre d’une agence RENVOIE vers son adresse neutre', () => {
    const VERS = 'paul.agences.exemple';
    const PROPRE = 'https://api.vercel.com/v9/projects/prj_1/domains/app.paul.fr?teamId=team_1';
    const renvoyer = (reponses: Array<[number, unknown] | Error>) => jouer(reponses, (aller) => renvoyerAdresse(acces, 'app.paul.fr', VERS, aller));
    const EN_PLACE: [number, unknown] = [200, { verified: true, redirect: VERS }];

    it('🔴 neuf, il entre dans le projet AVEC son renvoi, dans le même appel : à aucun moment la console n’y est servie', async () => {
      const r = await renvoyer([[404, {}], EN_PLACE, DNS_BON]);
      expect([r.ok, r.appels[1]]).toEqual([true, `POST https://api.vercel.com/v10/projects/prj_1/domains?teamId=team_1 {"name":"app.paul.fr","redirect":"${VERS}","redirectStatusCode":307}`]);
    });

    it('déjà en place : rien n’est écrit ; sans renvoi, ou vers une autre adresse : il se change sur place', async () => {
      expect((await renvoyer([EN_PLACE, DNS_BON])).appels.map((a) => a.split(' ')[0])).toEqual(['GET', 'GET']);
      for (const avant of [null, 'ancienne.agences.exemple']) {
        const r = await renvoyer([[200, { verified: true, redirect: avant }], EN_PLACE, DNS_BON]);
        expect([r.ok, r.appels[1]]).toEqual([true, `PATCH ${PROPRE} {"redirect":"${VERS}","redirectStatusCode":307}`]);
      }
    });

    it('🔴 Vercel qui répond oui sans le renvoi, ou avec un autre : ce n’est pas ouvert', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      for (const redirect of [undefined, null, 'marie.agences.exemple']) {
        expect((await renvoyer([[404, {}], [200, { verified: true, redirect }], DNS_BON])).ok, String(redirect)).toBe(false);
        expect((await renvoyer([[200, { verified: true, redirect: null }], [200, { verified: true, redirect }], DNS_BON])).ok, String(redirect)).toBe(false);
      }
    });
  });

  it('🔴 dans le câblage, le nom puis où il mène : deux textes inversés passeraient le compilateur, et l’adresse neutre mènerait chez l’agence', () => {
    const source = readFileSync(join(process.cwd(), 'src', 'index.ts'), 'utf8');
    expect(source).toMatch(/renvoyerAdresse: \(nom, vers\) => renvoyerAdresse\(\{ jeton: config\.VERCEL_JETON, projet: config\.VERCEL_PROJET, equipe: config\.VERCEL_EQUIPE \}, nom, vers\),/);
  });

  it('un domaine quitté sort du projet ; un refus ou une coupure va au journal, sans jamais lever', async () => {
    const lignes: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((l: unknown) => { lignes.push(String(l)); });
    const appels: string[] = [];
    const fermer = (statut: number | Error) => fermerAdresse(acces, 'app.paul.fr', (async (url: string, init: RequestInit) => {
      appels.push(`${init.method} ${url}`);
      if (statut instanceof Error) throw statut;
      return new Response('{}', { status: statut });
    }) as never);
    await fermer(200); await fermer(404);
    expect([appels[0], lignes]).toEqual(['DELETE https://api.vercel.com/v9/projects/prj_1/domains/app.paul.fr?teamId=team_1', []]);
    await fermer(403); await fermer(new Error('réseau coupé'));
    expect(lignes).toHaveLength(2);
    expect(lignes.join()).not.toContain('jeton-d-essai');
  });
});
