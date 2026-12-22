import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * LA CSP DE LA CONSOLE (`web/next.config.mjs`), BLOQUANTE DEPUIS LE 2026-11-03.
 *
 * 🔴 Bloquante, une directive trop étroite coupe un écran sans erreur visible : l'aperçu d'une vidéo (le fichier choisi,
 * par une adresse locale `blob:` ; l'en-tête d'un modèle, sur le CDN de Meta) ou les appels du SDK Meta pendant la
 * connexion d'un numéro, que les e2e simulent et ne voient donc jamais. Ces cas viennent des rapports des vrais
 * navigateurs (`csp_rapports`). Le test lit la politique RÉELLEMENT servie (la fonction `headers()` de la
 * configuration), pas le texte du fichier.
 */
type Regle = { source: string; headers: Array<{ key: string; value: string }> };

async function regles(): Promise<Regle[]> {
  const mod = (await import(pathToFileURL(join(process.cwd(), 'web', 'next.config.mjs')).href)) as {
    default: { headers: () => Promise<Regle[]> };
  };
  return mod.default.headers();
}

const CONSOLE = '/:path*';
const CADRE = '/mesure.html';

async function entetes(source = CONSOLE): Promise<Regle['headers']> {
  return (await regles()).filter((r) => r.source === source).flatMap((r) => r.headers);
}

async function politique(source = CONSOLE): Promise<Map<string, string[]>> {
  const csp = (await entetes(source)).find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
  return new Map(csp.split(';').map((d) => d.trim().split(/\s+/)).filter((m) => m[0]).map(([nom, ...v]) => [nom ?? '', v]));
}

describe('la CSP de la console', () => {
  it('🔴 elle BLOQUE, et une seule politique est servie (pas de copie en observation qui divergerait)', async () => {
    const cles = (await entetes()).map((h) => h.key.toLowerCase());
    expect(cles.filter((k) => k === 'content-security-policy')).toHaveLength(1);
    expect(cles).not.toContain('content-security-policy-report-only');
  });

  it('🔴 `connect-src` laisse passer les appels du SDK Meta pendant la connexion d’un numéro', async () => {
    const p = await politique();
    expect(p.get('connect-src')).toEqual(expect.arrayContaining([
      'https://graph.facebook.com', 'https://www.facebook.com', 'https://connect.facebook.net', 'https://accounts.google.com',
    ]));
  });

  it('🔴 `media-src` autorise `blob:` (la vidéo choisie), le CDN de Meta (l’en-tête d’un modèle) et la même origine, rien d’autre', async () => {
    const p = await politique();
    expect(p.get('media-src')).toEqual([
      "'self'", 'blob:', 'https://lookaside.fbsbx.com', 'https://*.whatsapp.net', 'https://*.fbcdn.net',
    ]);
  });

  it('les rapports continuent d’arriver : ce qui est bloqué à tort se lit dans `csp_rapports`', async () => {
    const p = await politique();
    expect(p.get('report-uri')?.[0]).toMatch(/\/csp-rapports$/);
  });

  it('🔴 Google Analytics et le pixel de Meta ne tournent que dans leur cadre (plan 2026-12-22), jamais dans la console', async () => {
    const p = await politique();
    expect([...p.values()].flat().join(' ')).not.toMatch(/googletagmanager|google-analytics/);
    expect(p.get('frame-src')).toContain("'self'");
    const cadre = await politique(CADRE);
    expect(cadre.get('default-src')).toEqual(["'none'"]);
    expect(cadre.get('script-src')).toEqual(["'self'", 'https://www.googletagmanager.com', 'https://connect.facebook.net']);
    expect(cadre.get('frame-ancestors')).toEqual(["'self'"]);
  });

  it('🔴 la console refuse d’être encadrée, son seul cadre l’accepte d’elle-même, et sa règle passe en dernier (Next garde la dernière valeur)', async () => {
    const encadrement = async (s: string) => (await entetes(s)).find((h) => h.key === 'X-Frame-Options')?.value;
    expect(await encadrement(CONSOLE)).toBe('DENY');
    expect(await encadrement(CADRE)).toBe('SAMEORIGIN');
    expect((await regles()).map((r) => r.source)).toEqual([CONSOLE, CADRE]);
  });

  it('garde de la garde : la politique est bien lue (sans quoi l’absence d’une directive passerait inaperçue)', async () => {
    const p = await politique();
    expect(p.get('default-src')).toEqual(["'self'"]);
    expect(p.get('img-src')).toContain('blob:');
  });
});
