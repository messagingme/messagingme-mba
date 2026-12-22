import { describe, it, expect } from 'vitest';
import {
  LANGUES, adresseSansLangue, baseDe, langueDeLAdresse, langueDuNavigateur, langueDuPays, langueInitiale, sourcesDeLangue, type SourcesDeLangue,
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
    for (const [l, attendu] of [['fr-CA', 'fr'], [' FR-fr ', 'fr'], ['en-US', 'en'], ['es-MX', 'es'], ['pt-PT', 'pt'], ['pt-BR', 'pt'], ['de-AT', 'de'], ['it', 'it'], ['tr-TR', 'tr']] as const) {
      expect(langueDuNavigateur(l), l).toBe(attendu);
    }
  });

  it('une autre langue, ou un navigateur muet, ne dit rien', () => {
    for (const l of ['nl', 'zh-CN', 'ar', 'frr', undefined, null, '', '  ']) expect(langueDuNavigateur(l), String(l)).toBeNull();
  });
});

describe('langueDuPays', () => {
  it('le pays donne sa langue', () => {
    for (const [p, attendu] of [['FR', 'fr'], ['MA', 'fr'], ['MX', 'es'], ['br', 'pt'], ['AT', 'de'], ['IT', 'it'], ['TR', 'tr']] as const) expect(langueDuPays(p), p).toBe(attendu);
  });

  it('un pays aux langues qui se discutent, sans l’une des nôtres, ou inconnu ne dit rien', () => {
    for (const p of ['CH', 'BE', 'CA', 'NL', 'XX', 'F', 'R G', '', null, undefined]) expect(langueDuPays(p), String(p)).toBeNull();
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

  it('🔴 quand on ne sait pas, l’anglais : navigateur muet, choix ou paramètre inconnu', () => {
    expect(lue({ pays: 'NL' }).langue).toBe('en');
    expect(lue({ recherche: '?lang=nl', memorisee: 'xx' }).langue).toBe('en');
  });

  it('🔴 le lien de confirmation en anglais ne reprend pas sa langue à une personne inscrite en espagnol', () => {
    const lien = { chemin: '/signup/confirm/jeton', recherche: '?lang=en' };
    expect(lue({ ...lien, memorisee: 'es', navigateur: 'en-US' })).toEqual({ langue: 'es', memoriser: false, demanderPays: false });
    expect(lue({ ...lien, navigateur: 'it-IT' }).langue).toBe('it');
    // « Pas en français » : un navigateur français n'y reprend pas la main, et le lien français reste français.
    expect(lue({ ...lien, navigateur: 'fr-FR' })).toEqual({ langue: 'en', memoriser: true, demanderPays: false });
    expect(lue({ chemin: lien.chemin, recherche: '?lang=fr', memorisee: 'es' }).langue).toBe('fr');
    // Ailleurs, un lien en anglais dit bien « anglais » : la vitrine anglaise vers l'inscription.
    expect(lue({ chemin: '/signup', recherche: '?lang=en', memorisee: 'es' }).langue).toBe('en');
  });
});

describe('sourcesDeLangue', () => {
  it('un stockage refusé ne dit rien : le navigateur décide', () => {
    const refus = { getItem: () => { throw new Error('bloqué'); } };
    const w = { location: { pathname: '/login', search: '' }, localStorage: refus, sessionStorage: refus, navigator: { language: 'it-IT' } } as unknown as Window;
    expect(langueInitiale(sourcesDeLangue(w)).langue).toBe('it');
  });
});

describe('baseDe', () => {
  it('🔴 toute langue autre que le français a l’anglais pour base, jamais le français', () => {
    expect(LANGUES.map((l) => [l, baseDe(l)])).toEqual([['fr', 'fr'], ['en', 'en'], ['es', 'en'], ['pt', 'en'], ['de', 'en'], ['it', 'en'], ['tr', 'en']]);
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
