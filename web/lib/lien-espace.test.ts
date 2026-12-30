import { afterEach, describe, expect, it, vi } from 'vitest';
import { cheminDeLaConsole, connexionPuisIci, lireLienEspace } from './lien-espace';

const ORIGINE = 'https://console.test';
const lire = (vers: string) => lireLienEspace(`?${new URLSearchParams({ e: 't1', de: 't0', vers }).toString()}`, ORIGINE)?.vers ?? null;

describe('le lien qui ouvre un espace à une page', () => {
  it('garde un chemin de la console, sa recherche et son ancre', () => {
    expect(lire('/workflows?open=w1#bas')).toBe('/workflows?open=w1#bas');
  });

  it('🔴 refuse tout ce qui sortirait de la console', () => {
    for (const vers of ['https://ailleurs.test/', '//ailleurs.test/x', '/\\ailleurs.test', '/\t/ailleurs.test', '/.//ailleurs.test/login', '/x/..//ailleurs.test/login', '/%2e//ailleurs.test', '/.\\/ailleurs.test', 'javascript:alert(1)', 'accueil', '']) expect(lire(vers), vers).toBeNull();
    expect(lireLienEspace('?vers=%2Faccueil', ORIGINE)).toBeNull();
  });
});

describe('la connexion qui ramène à la page demandée', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('🔴 rend la page telle quelle : sa recherche, son ancre, et le lien d’espace entier', () => {
    for (const page of ['/tags?q=vip#bas', '/ouvrir?e=t1&de=t0&vers=%2Fworkflows%3Fopen%3Dw1']) {
      const { pathname, search, hash } = new URL(page, ORIGINE);
      vi.stubGlobal('window', { location: { pathname, search, hash } });
      const connexion = new URL(connexionPuisIci(), ORIGINE);
      expect(connexion.pathname).toBe('/login');
      expect(cheminDeLaConsole(connexion.searchParams.get('vers'), ORIGINE)).toBe(page);
      expect(connexion.searchParams.get('e')).toBe(new URL(page, ORIGINE).searchParams.get('e'));
      expect(new URL(connexionPuisIci('t9'), ORIGINE).searchParams.get('e')).toBe('t9');
    }
  });
});
