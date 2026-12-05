import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * LES SCRIPTS DE GOOGLE DE LA CARTE GOOGLE SHEETS (`web/lib/google-scripts.ts`), sur un faux DOM : le rouge de la revue
 * finale du lot. « Se connecter avec Google » (`GoogleButton`) injecte le script GIS sans marque, puis la console navigue
 * sans recharger : un chargeur qui attend l'événement `load` d'un script déjà chargé ne rend jamais la main, et
 * « Connecter Google » se fige. Le global prêt fait foi ; un script muet finit en erreur, jamais en attente sans fin.
 */
const GIS = 'https://accounts.google.com/gsi/client';

class FauxScript {
  src = '';
  async = false;
  defer = false;
  /** Le marqueur que pose l'ancien chargeur ; « Se connecter avec Google » n'en pose aucun. */
  dataset: Record<string, string> = {};
  private ecouteurs: Record<string, Array<() => void>> = {};
  addEventListener(type: string, f: () => void) { (this.ecouteurs[type] ??= []).push(f); }
  emettre(type: string) { for (const f of this.ecouteurs[type] ?? []) f(); }
}

const g = globalThis as unknown as Record<string, unknown>;
let scripts: FauxScript[];

function monterDom(deja: FauxScript[] = []) {
  scripts = deja;
  g.document = {
    head: { appendChild: (s: FauxScript) => { scripts.push(s); } },
    createElement: () => new FauxScript(),
    querySelector: (sel: string) => scripts.find((s) => s.src !== '' && sel.includes(`"${s.src}"`)) ?? null,
  };
  g.window = globalThis;
}

/** Résolue, ou encore en attente au bout de 20 ms : le symptôme du rouge est une promesse qui ne rend jamais la main. */
const issue = (p: Promise<unknown>) => Promise.race([p.then(() => 'resolue', (e: Error) => `erreur: ${e.message}`), new Promise((r) => setTimeout(() => r('en attente'), 20))]);

const charger = async () => {
  vi.resetModules();
  return import('../web/lib/google-scripts');
};

beforeEach(() => { delete g.google; delete g.gapi; });
afterEach(() => { vi.useRealTimers(); delete g.document; delete g.window; delete g.google; });

describe('les scripts de Google de la carte Google Sheets', () => {
  it('🔴 le script GIS déjà chargé par « Se connecter avec Google » : « Connecter Google » ouvre la fenêtre, sans attendre un `load` qui ne revient pas', async () => {
    // La page de connexion a chargé GIS (sans marque), puis la console a navigué côté client : le global est là.
    const charge = new FauxScript();
    charge.src = GIS;
    monterDom([charge]);
    const requestCode = vi.fn();
    g.google = {
      accounts: {
        oauth2: {
          initCodeClient: (cfg: { callback: (r: { code?: string }) => void }) => ({ requestCode: () => { requestCode(); cfg.callback({ code: 'code-1' }); } }),
        },
      },
    };
    const { demanderCodeGoogle } = await charger();
    const code = demanderCodeGoogle('client.apps.googleusercontent.com', 'https://www.googleapis.com/auth/drive.file');
    expect(await issue(code)).toBe('resolue');
    expect(await code).toBe('code-1');
    expect(requestCode).toHaveBeenCalledTimes(1);
    expect(scripts).toHaveLength(1);
  });

  it('sans script ni global : un seul script injecté pour deux appels, et les deux rendent la main à son `load`', async () => {
    monterDom();
    const { chargerScript } = await charger();
    const a = chargerScript(GIS, () => false);
    const b = chargerScript(GIS, () => false);
    expect(scripts).toHaveLength(1);
    expect(scripts[0]).toMatchObject({ src: GIS, async: true, defer: true });
    scripts[0]!.emettre('load');
    expect(await issue(a)).toBe('resolue');
    expect(await issue(b)).toBe('resolue');
  });

  it('un script qui ne répond pas finit en erreur au bout du délai, et le clic suivant retente', async () => {
    vi.useFakeTimers();
    monterDom();
    const { chargerScript, DELAI_SCRIPT_MS } = await charger();
    const a = chargerScript(GIS, () => false);
    const verdict = a.then(() => 'resolue', (e: Error) => e.message);
    await vi.advanceTimersByTimeAsync(DELAI_SCRIPT_MS);
    expect(await verdict).toMatch(/n’a pas répondu/);
    // Le chargement raté est oublié : un nouvel appel écoute à nouveau le script, qui charge cette fois.
    const b = chargerScript(GIS, () => false);
    scripts[0]!.emettre('load');
    await expect(b).resolves.toBeUndefined();
  });

  it('un script en erreur rend la main avec un message', async () => {
    monterDom();
    const { chargerScript } = await charger();
    const a = chargerScript(GIS, () => false);
    scripts[0]!.emettre('error');
    expect(await issue(a)).toBe('erreur: Le script de Google n’a pas pu se charger.');
  });
});
