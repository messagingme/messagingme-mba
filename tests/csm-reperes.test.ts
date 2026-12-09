import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CARTE_CONSOLE } from '../src/aide/carte-console';
import { cheminDuRepere, REPERES } from '../src/csm/reperes';

/**
 * LES REPÈRES QUE LE CSM MONTRE (lot 4, livraison 4.4) : chacun vise un écran de la carte et un `data-testid` que la
 * console porte vraiment. Un repère dont l'élément a disparu (renommé, retiré) laisserait le cadre attendre en vain.
 */
const WEB = join(__dirname, '..', 'web');
function sources(dossier: string): string[] {
  return readdirSync(dossier).flatMap((e) => {
    const p = join(dossier, e);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.tsx?$/.test(e) && !/\.test\.ts$/.test(e) ? [p] : [];
  });
}
const CODE = ['app', 'components'].flatMap((d) => sources(join(WEB, d))).map((f) => readFileSync(f, 'utf8')).join('\n');

describe('les repères du CSM', () => {
  it('🔴 chaque élément visé existe dans la console, et chaque écran dans la carte', () => {
    const cles = new Set(CARTE_CONSOLE.map((e) => e.cle));
    for (const r of REPERES) {
      expect(CODE.includes(`data-testid="${r.testid}"`), r.testid).toBe(true);
      if (r.ecran !== null) expect(cles.has(r.ecran), r.ecran).toBe(true);
    }
  });

  it('🔴 l’adresse d’un repère est celle de son écran, suivie au plus d’un onglet ou d’un volet', () => {
    for (const r of REPERES) {
      if (r.ecran === null) {
        expect(r.chemin, r.cle).toBeNull();
        continue;
      }
      const href = CARTE_CONSOLE.find((e) => e.cle === r.ecran)!.href;
      expect(r.chemin?.startsWith(href), r.cle).toBe(true);
      expect(r.chemin!.slice(href.length), r.cle).toMatch(/^(|[?#].*)$/);
    }
  });

  it('des clés uniques, en minuscules', () => {
    expect(new Set(REPERES.map((r) => r.cle)).size).toBe(REPERES.length);
    for (const r of REPERES) expect(r.cle).toMatch(/^[a-z]+(?:_[a-z]+)*$/);
  });

  it('le chemin d’un repère porte sa suite ; sans écran, il n’y en a pas', () => {
    const chemin = (cle: string) => cheminDuRepere(REPERES.find((r) => r.cle === cle)!);
    expect(chemin('recharger_credit_ia')).toBe('/offre?tab=credit');
    expect(chemin('brancher_shopify')).toBe('/integrations#integration-shopify');
    expect(chemin('brancher_numero')).toBe('/accueil');
    expect(chemin('mettre_en_ligne')).toBeNull();
  });
});
