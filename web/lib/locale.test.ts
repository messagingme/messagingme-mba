import { describe, it, expect } from 'vitest';
import {
  LANGUES, adresseSansLangue, baseDe, langueDeLAdresse, langueDuNavigateur, langueDuPays, langueInitiale, pageDeLArrivee, sourcesDeLangue, type SourcesDeLangue,
} from './locale';

// Le paramètre `?lang=` a servi une fois appliqué et mémorisé : resté dans l'adresse, il contredirait une bascule
// ultérieure (au rechargement, et dans les messages d'erreur, qui lisent l'adresse avant le stockage). Jaune A2 de la
// relecture du lot 2.
describe('adresseSansLangue', () => {
  it('retire `lang` et garde le reste : le chemin, les autres paramètres, le fragment', () => {
    expect(adresseSansLangue('https://c.test/login?lang=en')).toBe('/login');
    expect(adresseSansLangue('https://c.test/signup?offre=pro&lang=en')).toBe('/signup?offre=pro');
    expect(adresseSansLangue('https://c.test/signup?lang=en&offre=pro#haut')).toBe('/signup?offre=pro#haut');
    expect(adresseSansLangue('https://c.test/autoriser?demande=d1&lang=fr')).toBe('/autoriser?demande=d1');
  });

  it('rien à retirer : null, l’adresse ne bouge pas', () => {
    expect(adresseSansLangue('https://c.test/login')).toBeNull();
    expect(adresseSansLangue('https://c.test/login?offre=pro')).toBeNull();
  });
});

describe('langueDuNavigateur : l’une des nôtres, sinon rien', () => {
  it('toute variante de chaque langue, quelle que soit la casse', () => {
    for (const [l, attendu] of [['fr-CA', 'fr'], [' FR-fr ', 'fr'], ['en-US', 'en'], ['es-MX', 'es'], ['pt-PT', 'pt'], ['pt-BR', 'pt'], ['de-AT', 'de'], ['it', 'it'], ['tr-TR', 'tr'], ['id-ID', 'id'], ['ar-EG', 'ar']] as const) {
      expect(langueDuNavigateur(l), l).toBe(attendu);
    }
  });

  it('une autre langue, ou un navigateur muet, ne dit rien', () => {
    for (const l of ['nl', 'zh-CN', 'pl', 'frr', undefined, null, '', '  ']) expect(langueDuNavigateur(l), String(l)).toBeNull();
  });
});

describe('langueDuPays', () => {
  it('le pays donne sa langue', () => {
    for (const [p, attendu] of [['FR', 'fr'], ['MA', 'fr'], ['MX', 'es'], ['br', 'pt'], ['AT', 'de'], ['IT', 'it'], ['TR', 'tr'], ['ID', 'id'], ['SA', 'ar'], ['EG', 'ar']] as const) expect(langueDuPays(p), p).toBe(attendu);
  });

  it('un pays aux langues qui se discutent, sans l’une des nôtres, ou inconnu ne dit rien', () => {
    for (const p of ['CH', 'BE', 'CA', 'NL', 'AE', 'QA', 'KW', 'BH', 'XX', 'F', 'R G', '', null, undefined]) expect(langueDuPays(p), String(p)).toBeNull();
  });
});

describe('langueInitiale : l’adresse, le choix mémorisé, le navigateur, le pays, puis l’anglais', () => {
  const lue = (o: Partial<SourcesDeLangue>) => langueInitiale({ recherche: '', memorisee: null, navigateur: null, pays: null, ...o });

  it('l’adresse l’emporte, et devient le choix mémorisé', () => {
    expect(lue({ recherche: '?lang=fr', memorisee: 'en', navigateur: 'en-US' })).toEqual({ langue: 'fr', memoriser: true, demanderPays: false });
    expect(lue({ recherche: '?lang=pt', memorisee: 'fr', navigateur: 'fr-FR' })).toEqual({ langue: 'pt', memoriser: true, demanderPays: false });
  });

  it('sans adresse, le choix mémorisé l’emporte sur le navigateur et sur le pays', () => {
    expect(lue({ memorisee: 'de', navigateur: 'en-US', pays: 'FR' })).toEqual({ langue: 'de', memoriser: false, demanderPays: false });
  });

  it('🔴 sans adresse ni choix, la langue du navigateur, JAMAIS mémorisée, et sans demander le pays', () => {
    expect(lue({ navigateur: 'de-DE' })).toEqual({ langue: 'de', memoriser: false, demanderPays: false });
    expect(lue({ navigateur: 'en-US', pays: 'FR' })).toEqual({ langue: 'en', memoriser: false, demanderPays: false });
  });

  it('🔴 un navigateur dans une autre langue : le pays départage, demandé une seule fois', () => {
    expect(lue({ navigateur: 'nl' })).toEqual({ langue: 'en', memoriser: false, demanderPays: true });
    expect(lue({ navigateur: 'nl', pays: 'BR' })).toEqual({ langue: 'pt', memoriser: false, demanderPays: false });
    expect(lue({ navigateur: 'nl', pays: '' })).toEqual({ langue: 'en', memoriser: false, demanderPays: false });
  });

  it('🔴 un navigateur en arabe cède au pays qui ouvre une autre de nos langues, jamais à un autre', () => {
    expect(lue({ navigateur: 'ar-MA' })).toEqual({ langue: 'ar', memoriser: false, demanderPays: true });
    expect(lue({ navigateur: 'ar', pays: 'MA' })).toEqual({ langue: 'fr', memoriser: false, demanderPays: false });
    for (const pays of ['SA', 'AE', 'NL', '']) expect(lue({ navigateur: 'ar', pays }), pays).toEqual({ langue: 'ar', memoriser: false, demanderPays: false });
    expect(lue({ memorisee: 'ar', navigateur: 'fr-FR', pays: 'FR' }).langue).toBe('ar');
  });

  it('🔴 quand on ne sait pas, l’anglais : navigateur muet, choix ou paramètre inconnu', () => {
    expect(lue({ pays: 'NL' }).langue).toBe('en');
    expect(lue({ recherche: '?lang=nl', memorisee: 'xx' }).langue).toBe('en');
  });

  it('🔴 un lien dit la langue, dans chacune des nôtres : celui de l’e-mail de confirmation comme ceux de la vitrine', () => {
    for (const l of LANGUES) {
      expect(lue({ recherche: `?lang=${l}`, memorisee: 'fr', navigateur: 'en-US' })).toEqual({ langue: l, memoriser: true, demanderPays: false });
    }
  });

  it('🔴 `?lang=en` de la vitrine : un navigateur dans une langue qu’elle n’a pas l’emporte, sans être mémorisé ni demander le pays', () => {
    for (const [navigateur, langue] of [['tr-TR', 'tr']] as const) {
      expect(lue({ recherche: '?lang=en', navigateur }), navigateur).toEqual({ langue, memoriser: false, demanderPays: false });
    }
  });

  it('un navigateur en arabe venu de la vitrine anglaise suit sa règle : l’arabe, ou le français là où la console s’ouvre en français', () => {
    expect(lue({ recherche: '?lang=en', navigateur: 'ar-EG', pays: 'EG' })).toEqual({ langue: 'ar', memoriser: false, demanderPays: false });
    expect(lue({ recherche: '?lang=en', navigateur: 'ar-MA', pays: 'MA' })).toEqual({ langue: 'fr', memoriser: false, demanderPays: false });
  });

  it('🔴 le client qui revient par la vitrine anglaise garde la langue qu’il a choisie, si elle n’y est pas', () => {
    expect(lue({ recherche: '?lang=en', memorisee: 'tr', navigateur: 'en-US' })).toEqual({ langue: 'tr', memoriser: false, demanderPays: false });
    expect(lue({ recherche: '?lang=en', memorisee: 'fr', navigateur: 'de-DE' }).langue).toBe('en');
  });

  it('`?lang=en` reste un choix pour qui y avait sa page (français, portugais, espagnol, allemand, italien, indonésien), pour une autre langue, et après un clic', () => {
    for (const navigateur of ['fr-FR', 'pt-BR', 'es-MX', 'de-DE', 'it-IT', 'id-ID', 'en-US', 'nl-NL', '']) {
      expect(lue({ recherche: '?lang=en', navigateur }), navigateur).toEqual({ langue: 'en', memoriser: true, demanderPays: false });
    }
    expect(lue({ recherche: '?lang=en', memorisee: 'en', navigateur: 'tr-TR' })).toEqual({ langue: 'en', memoriser: true, demanderPays: false });
    expect(lue({ recherche: '?lang=fr', navigateur: 'tr-TR' }).langue).toBe('fr');
  });
});

describe('sourcesDeLangue', () => {
  it('un stockage refusé ne dit rien : le navigateur décide', () => {
    const refus = { getItem: () => { throw new Error('bloqué'); } };
    const w = { location: { pathname: '/login', search: '' }, localStorage: refus, sessionStorage: refus, navigator: { language: 'it-IT' } } as unknown as Window;
    expect(langueInitiale(sourcesDeLangue(w)).langue).toBe('it');
  });
});

describe('pageDeLArrivee : là où l’arabe s’affiche', () => {
  it('l’inscription, la connexion et le tunnel, jamais le reste de la console', () => {
    for (const p of ['/signup', '/signup/confirm/abc', '/login', '/brancher', '/connecter-whatsapp', '/invite/x']) expect(pageDeLArrivee(p), p).toBe(true);
    for (const p of ['/', '/accueil', '/inbox', '/loginx', '/campaigns', null]) expect(pageDeLArrivee(p), String(p)).toBe(false);
  });
});

describe('baseDe', () => {
  it('🔴 toute langue autre que le français a l’anglais pour base, jamais le français', () => {
    expect(LANGUES.map((l) => [l, baseDe(l)])).toEqual([['fr', 'fr'], ['en', 'en'], ['es', 'en'], ['pt', 'en'], ['de', 'en'], ['it', 'en'], ['tr', 'en'], ['id', 'en'], ['ar', 'en']]);
  });
});

// La langue portée par l'adresse (lot 18) : la page anglaise de la vitrine envoie vers la console avec `?lang=en`,
// et la console doit s'ouvrir en anglais au lieu du français par défaut.
describe('langueDeLAdresse', () => {
  it('lit chaque langue de la console', () => {
    for (const l of LANGUES) expect(langueDeLAdresse(`?lang=${l}`)).toBe(l);
  });

  it('la trouve parmi d’autres paramètres, et sans tenir compte de la casse', () => {
    expect(langueDeLAdresse('?suite=demarrer&lang=en')).toBe('en');
    expect(langueDeLAdresse('?lang=EN')).toBe('en');
  });

  it('ne dit rien quand l’adresse ne porte pas de langue connue', () => {
    expect(langueDeLAdresse('')).toBeNull();
    expect(langueDeLAdresse('?suite=demarrer')).toBeNull();
    expect(langueDeLAdresse('?lang=nl')).toBeNull();
    expect(langueDeLAdresse('?lang=')).toBeNull();
  });
});
