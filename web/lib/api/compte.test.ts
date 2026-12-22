import { afterEach, expect, it, vi } from 'vitest';
import { fichierOps } from './compte';

afterEach(() => { vi.unstubAllGlobals(); });

it('🔴 un fichier de `/ops` prend un type sans danger : son adresse `blob:` vit dans l’origine de la console', async () => {
  const servi = (type: string) => vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { headers: { 'content-type': type } })));
  for (const type of ['text/html', 'image/svg+xml']) {
    servi(type);
    expect((await fichierOps('jeton', '/ops/x')).type).toBe('application/octet-stream');
  }
  servi('application/pdf');
  expect((await fichierOps('jeton', '/ops/x')).type).toBe('application/pdf');
});
