import { afterEach, describe, expect, it, vi } from 'vitest';
import { ouvrirFenetreMeta } from './fb-sdk';

/**
 * Safari n'ouvre une fenêtre qu'immédiatement après un clic (2026-11-08) : SDK déjà chargé, la fenêtre de Meta doit
 * s'ouvrir PENDANT l'appel, sans attendre la moindre promesse.
 */
const t = (fr: string) => fr;
const g = globalThis as unknown as { window?: unknown; document?: unknown };

afterEach(() => { delete g.window; delete g.document; });

describe('ouvrirFenetreMeta', () => {
  it('SDK déjà là : ouvre la fenêtre pendant l’appel, avant toute attente', () => {
    g.window = { FB: { init: vi.fn(), login: vi.fn() } };
    const ouvrir = vi.fn();
    void ouvrirFenetreMeta('app', 'v23.0', t, ouvrir);
    expect(ouvrir).toHaveBeenCalledTimes(1);
  });

  it('🔴 le SDK refusé ou chargé sans FB : une erreur qui dit sa raison (nbgpp1, 2026-12-21)', async () => {
    // Module neuf : la promesse de chargement est un singleton du module, qu'un autre cas a pu laisser résolue.
    vi.resetModules();
    const { ouvrirFenetreMeta: ouvrirNeuf, SdkFacebookIndisponible } = await import('./fb-sdk');
    const scripts: Array<{ onload?: () => void; onerror?: () => void }> = [];
    g.window = {};
    g.document = {
      createElement: () => { const s: { onload?: () => void; onerror?: () => void } = {}; scripts.push(s); return s; },
      head: { appendChild: () => {} },
    };
    const ouvrir = vi.fn();
    const bloque = ouvrirNeuf('app', 'v23.0', t, ouvrir);
    scripts[0]!.onerror!();
    await expect(bloque).rejects.toMatchObject({ raison: 'sdk_bloque' });
    await expect(bloque).rejects.toBeInstanceOf(SdkFacebookIndisponible);
    // Le message dit quoi faire : il est resté « bloqueur de pub ? » devant quelqu'un qui a cliqué cinq fois (2026-12-23).
    await expect(bloque).rejects.toThrow(/Désactivez ce blocage pour cette page et rechargez-la.*recommencez depuis le début dans un autre navigateur/);
    // Le chargeur est remis à zéro : le clic suivant retente, et un script chargé sans FB se dit autrement.
    const absent = ouvrirNeuf('app', 'v23.0', t, ouvrir);
    scripts[1]!.onload!();
    await expect(absent).rejects.toMatchObject({ raison: 'sdk_absent' });
    // Un bloqueur remplace aussi le script par un vide : même geste, même message.
    await expect(absent).rejects.toThrow(/Désactivez ce blocage pour cette page/);
    expect(ouvrir).not.toHaveBeenCalled();
  });

  it('SDK absent : charge d’abord, puis ouvre', async () => {
    const scripts: Array<{ onload?: () => void }> = [];
    const fenetre: { FB?: unknown } = {};
    g.window = fenetre;
    g.document = {
      createElement: () => { const s: { onload?: () => void } = {}; scripts.push(s); return s; },
      head: { appendChild: () => {} },
    };
    const ouvrir = vi.fn();
    const p = ouvrirFenetreMeta('app', 'v23.0', t, ouvrir);
    expect(ouvrir).not.toHaveBeenCalled();
    fenetre.FB = { init: vi.fn(), login: vi.fn() };
    scripts[0]!.onload!();
    await p;
    expect(ouvrir).toHaveBeenCalledTimes(1);
  });
});
