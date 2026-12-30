import { describe, it, expect } from 'vitest';
import { DROITS, ORDRE_DES_OFFRES } from '../src/offres/offres';
import { NUMEROS_DE_L_OFFRE_SQL } from '../src/comptes/sql';
import { compteDe, pourLeCompte, sansLesNumerosAjoutes } from '../src/comptes/compte';
import type { OffreEspace } from '../src/offres/offre.pg';

/**
 * LE COMPTE, EN SQL ET EN TYPESCRIPT (spec `2026-12-29-plusieurs-numeros-design.md`, lot 2) : la limite de numéros que le
 * SQL des comptages applique est celle de la grille, et la clé d'un compteur de flux est le principal du compte.
 */
describe('le compte : la limite de numéros en SQL, et le principal d’un espace', () => {
  it('🔴 la limite de numéros en SQL se DÉRIVE de la grille : chaque formule qui gèle y est, avec son chiffre', () => {
    const sql = NUMEROS_DE_L_OFFRE_SQL('o.offre');
    for (const offre of ORDRE_DES_OFFRES) {
      const n = DROITS[offre].limites.numeros;
      // Jamais de gel en Business ni en Entreprise (`creerGelNumeros`) : ces formules n'ont pas de branche, donc pas de limite.
      if (offre === 'business' || offre === 'entreprise' || n === null) expect(sql, offre).not.toContain(`'${offre}'`);
      else expect(sql, offre).toContain(`when '${offre}' then ${n}`);
    }
    expect(sql).toMatch(/^\(case o\.offre when 'base' then 1 .*else null end\)$/);
  });

  it('`compteDe` : le principal d’un espace ajouté ; l’espace lui-même s’il est seul, principal, ou si son offre est illisible', () => {
    const offre = (compte?: OffreEspace['compte']): OffreEspace => ({ offre: 'solo', droits: DROITS.solo, retourEnBaseLe: null, agence: null, ...(compte ? { compte } : {}) });
    expect(compteDe(offre({ principalId: 'p', ajoute: true }), 'e')).toBe('p');
    expect(compteDe(offre({ principalId: 'e', ajoute: false }), 'e')).toBe('e');
    // L'offre illisible n'a pas de compte : le compteur garde la clé de l'espace, il ne se mélange à aucun autre.
    expect(compteDe(offre(), 'e')).toBe('e');
  });

  it('🔴 `pourLeCompte` : ce qui se dit une fois par compte se dit au principal, d’où qu’il vienne ; un espace seul reste lui-même', async () => {
    const dits: Array<[string, number]> = [];
    const offres = {
      offreDe: async (t: string): Promise<OffreEspace> => ({
        offre: 'solo', droits: DROITS.solo, retourEnBaseLe: null, agence: null,
        compte: { principalId: t === 'ajoute' ? 'principal' : t, ajoute: t === 'ajoute' },
      }),
    };
    const prevenir = pourLeCompte(offres, async (espace: string, limite: number) => { dits.push([espace, limite]); });
    await prevenir('ajoute', 250);
    await prevenir('principal', 250);
    await prevenir('seul', 100);
    expect(dits).toEqual([['principal', 250], ['principal', 250], ['seul', 100]]);
  });

  it('🔴 `sansLesNumerosAjoutes` : un balayage qui écrit une fois par compte ne passe que par les principaux et les espaces seuls', async () => {
    const offres = {
      offreDe: async (t: string): Promise<OffreEspace> => {
        if (t === 'panne') throw new Error('base');
        return {
          offre: 'solo', droits: DROITS.solo, retourEnBaseLe: null, agence: null,
          ...(t === 'illisible' ? {} : { compte: { principalId: t.startsWith('ajoute') ? 'principal' : t, ajoute: t.startsWith('ajoute') } }),
        };
      },
    };
    // Une offre illisible ou en panne garde l'espace dans le balayage : au pire un e-mail en double, jamais un e-mail perdu.
    expect(await sansLesNumerosAjoutes(offres, ['principal', 'ajoute1', 'seul', 'ajoute2', 'illisible', 'panne']))
      .toEqual(['principal', 'seul', 'illisible', 'panne']);
  });
});
