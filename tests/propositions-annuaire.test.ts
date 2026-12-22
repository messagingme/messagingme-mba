import { describe, it, expect } from 'vitest';
import { lireEntreprise } from '../src/propositions/annuaire';
import { PanneExterne } from '../src/propositions/appel-externe';

/**
 * L'ANNUAIRE PUBLIC DES ENTREPRISES : de quoi créer le client d'un devis à partir de son SIREN. Les réponses imitent celles
 * de l'API réelle (2026-12-22) ; l'entreprise est inventée.
 */
const SIREN = '732829320';
const SIGNAL = AbortSignal.timeout(60_000);
const SIEGE = {
  numero_voie: '12', indice_repetition: 'BIS', type_voie: 'RUE', libelle_voie: 'DU TEST', complement_adresse: 'BATIMENT A', distribution_speciale: null,
  code_postal: '75001', libelle_commune: 'PARIS', cedex: null, libelle_cedex: null,
};
const entreprise = (champs: object = {}) => ({ siren: SIREN, nom_raison_sociale: 'EXEMPLE SA', nom_complet: 'EXEMPLE SA (EXEMPLE)', siege: SIEGE, ...champs });
const repondre = (results: unknown[], statut = 200): typeof fetch => async () => Response.json({ results, total_results: results.length }, { status: statut });
const lire = (transport: typeof fetch) => lireEntreprise(SIREN, SIGNAL, transport);

describe('l’annuaire des entreprises', () => {
  it('rend le nom et l’adresse du siège', async () => {
    let demandee = '';
    const transport: typeof fetch = async (url) => { demandee = String(url); return Response.json({ results: [entreprise()], total_results: 1 }); };
    expect(await lire(transport)).toEqual({ siren: SIREN, nom: 'EXEMPLE SA', adresse: 'BATIMENT A, 12 BIS RUE DU TEST', codePostal: '75001', ville: 'PARIS' });
    expect(new URL(demandee).searchParams.get('q')).toBe(SIREN);
  });

  it('sans complément ni raison sociale, il se débrouille avec ce qu’il a', async () => {
    const siege = { ...SIEGE, complement_adresse: null, indice_repetition: null };
    expect(await lire(repondre([entreprise({ nom_raison_sociale: null, siege })]))).toMatchObject({ nom: 'EXEMPLE SA (EXEMPLE)', adresse: '12 RUE DU TEST' });
  });

  it.each([
    ['un SIREN inconnu', []],
    ['une entreprise qui a refusé d’être publiée', [entreprise({ nom_raison_sociale: null, siege: {} })]],
    ['un siège à l’étranger', [entreprise({ siege: { ...SIEGE, code_postal: null } })]],
    ['🔴 une autre entreprise que celle demandée', [entreprise({ siren: '356000000' })]],
  ])('%s ne donne rien', async (_quoi, results) => {
    expect(await lire(repondre(results))).toBeNull();
  });

  it.each([
    ['en erreur', repondre([], 500)],
    ['trop sollicité', repondre([], 429)],
    ['illisible', (async () => new Response('<html>')) as typeof fetch],
    ['d’une autre forme', (async () => Response.json({ erreur: 'x' })) as typeof fetch],
    ['injoignable', (async () => { throw new TypeError('fetch failed'); }) as typeof fetch],
  ])('🔴 un annuaire %s est une panne, jamais « SIREN inconnu »', async (_quoi, transport) => {
    await expect(lire(transport)).rejects.toBeInstanceOf(PanneExterne);
  });
});
