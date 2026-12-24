import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { adresseSansArrivee, lireArrivee } from './arrivee';

/**
 * CE QUE LE VISITEUR APPORTE EN ARRIVANT SUR LA CONSOLE (plan docs/superpowers/plans/2026-12-22-mesure-des-inscriptions.md).
 */
const VITRINE = 'https://app.messagingme.fr/';

describe('lireArrivee : l’accord donné sur la vitrine', () => {
  it('🔴 n’est cru que si la page précédente est la vitrine : dans une adresse, n’importe qui l’écrit', () => {
    expect(lireArrivee('?accord=mp', VITRINE, '/signup').accord).toEqual({ mesure: true, pub: true });
    for (const precedente of ['', 'https://exemple.fr/', 'https://app.messagingme.fr.exemple.fr/', 'http://app.messagingme.fr/', 'https://www.messagingme.fr/', 'pas une adresse']) {
      expect(lireArrivee('?accord=mp', precedente, '/signup').accord, precedente).toBeNull();
    }
  });

  it('chaque usage se lit seul, un refus est un choix, et une valeur inconnue n’en est pas un', () => {
    const lu = (v: string) => lireArrivee(`?accord=${v}`, VITRINE, '/signup').accord;
    expect(lu('m')).toEqual({ mesure: true, pub: false });
    expect(lu('p')).toEqual({ mesure: false, pub: true });
    expect(lu('0')).toEqual({ mesure: false, pub: false });
    for (const v of ['', 'pm', 'mpp', 'oui', '1']) expect(lu(v), v).toBeNull();
    expect(lireArrivee('', VITRINE, '/signup').accord).toBeNull();
  });
});

describe('lireArrivee : la provenance', () => {
  it('celle que la vitrine a mise, sinon la campagne, sinon le site d’avant, sinon « direct »', () => {
    expect(lireArrivee('?src=google.com%20%7C%20%2Ftarifs%2F', VITRINE, '/signup').provenance).toBe('google.com | /tarifs/');
    expect(lireArrivee('?utm_source=linkedin&utm_medium=post&utm_campaign=noel', '', '/signup').provenance).toBe('linkedin/post/noel | /signup');
    expect(lireArrivee('', 'https://www.google.com/search?q=secret', '/login').provenance).toBe('www.google.com | /login');
    expect(lireArrivee('', '', '/login').provenance).toBe('direct | /login');
    expect(lireArrivee('', 'https://console.messagingme.app/login', '/signup', 'https://console.messagingme.app').provenance).toBe('direct | /signup');
  });

  it('un inscrit venu de la documentation, que lisent les assistants IA, se dit « documentation » et non « direct »', () => {
    for (const f of ['llms-full.txt', 'llms-full.en.txt', 'developers/api/quickstart.md', 'developers/api/quickstart.en.md']) {
      const adresses = readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8').match(/https:\/\/console\.messagingme\.app\/signup[^`\s)]*/g) ?? [];
      expect(adresses.length, f).toBeGreaterThan(0);
      for (const a of adresses) expect(lireArrivee(new URL(a).search, '', '/signup').provenance, f).toBe('documentation');
    }
  });

  it('🔴 le jeton d’un lien n’y entre jamais, ni ce que le serveur refuserait', () => {
    expect(lireArrivee('', '', '/signup/confirm/jeton-secret').provenance).toBe('direct | /signup');
    expect(lireArrivee('', '', '/invite/jeton-secret').provenance).toBe('direct | /invite');
    expect(lireArrivee(`?src=${encodeURIComponent('<b>x</b>')}`, '', '/signup').provenance).toBe('direct | /signup');
    expect(lireArrivee(`?src=${'a'.repeat(201)}`, '', '/signup').provenance).toBe('direct | /signup');
    expect(lireArrivee(`?utm_source=${encodeURIComponent('<b>')}`, '', '/signup').provenance).toBe('direct | /signup');
  });
});

describe('lireArrivee : une adresse d’avant qui n’est pas un site', () => {
  it('🔴 ouverte depuis une application Android (Gmail), la console s’ouvre : aucune origine, aucune erreur', () => {
    for (const precedente of ['android-app://com.google.android.gm/', 'about:blank', 'file:///tmp/x.html']) {
      expect(lireArrivee('?accord=mp', precedente, '/signup/confirm/jeton'), precedente).toMatchObject({ provenance: 'direct | /signup', referent: '', accord: null });
    }
  });
});

describe('lireArrivee : ce que GA4 en reçoit', () => {
  it('le site d’avant sans son chemin, jamais l’un des nôtres ; la campagne seule, jamais le reste de l’adresse', () => {
    expect(lireArrivee('', 'https://www.google.com/search?q=secret', '/login').referent).toBe('https://www.google.com/');
    expect(lireArrivee('', VITRINE, '/login').referent).toBe('');
    expect(lireArrivee('?demande=secret&utm_source=linkedin', '', '/autoriser').campagne).toBe('utm_source=linkedin');
  });
});

describe('adresseSansArrivee', () => {
  it('retire l’accord, la provenance et `_gl`, garde le reste ; `null` s’il n’y a rien à retirer', () => {
    expect(adresseSansArrivee('https://console.messagingme.app/signup?offre=pro&accord=mp&src=direct&_gl=1&fbc=x#h')).toBe('/signup?offre=pro&fbc=x#h');
    expect(adresseSansArrivee('https://console.messagingme.app/signup?offre=pro')).toBeNull();
  });
});
