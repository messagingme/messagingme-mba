import { describe, expect, it } from 'vitest';
import { lireLienEspace } from './lien-espace';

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
