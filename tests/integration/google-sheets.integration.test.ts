import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { verrouDeSheet } from '../../src/google/verrou.pg';
import { ecrireLigne, type DepsTravailSheets } from '../../src/google/travail-ecriture';
import type { CorpsGoogle, HttpGoogle } from '../../src/google/http';
import type { TravailSheets } from '../../src/google/travail';

const url = process.env.DATABASE_URL ?? '';

/**
 * LE CAS 3 DE « À SURVEILLER » CONTRE LE VRAI VERROU (intégration Google Sheets, tâche 6 du plan
 * `2026-12-04-integration-google-sheets.md`) : deux écritures du même contact, lancées ensemble sur la même Sheet, ne font
 * qu'UNE ligne. Le verrou consultatif est celui de la base ; la Sheet est un faux en mémoire, lent exprès pour que les deux
 * écritures se croisent. 🔴 Postgres seulement (la CI) : le banc PGlite n'a qu'une session, où un verrou consultatif se
 * reprend sans attendre.
 */
describe.skipIf(!url || url.startsWith('pglite:'))('le verrou d’une Sheet, contre la base', () => {
  let pool: Pool;
  beforeAll(() => { pool = new Pool({ connectionString: url, ssl: pgSsl() }); });
  afterAll(async () => { await pool.end(); });

  const SHEET = `1Itest${Date.now()}AbCdEfGhIjKlMnOp`;
  const T = '11111111-1111-4111-8111-111111111111';

  /** Une Sheet en mémoire dont la lecture de la colonne de repérage prend 300 ms : la seconde écriture arrive pendant. */
  function fausseSheet() {
    const lignes: string[][] = [['Téléphone', 'Nom']];
    const http: HttpGoogle = {
      async requete(_m, adresse, _e, corps?: CorpsGoogle) {
        const chemin = decodeURIComponent(new URL(adresse).pathname);
        const json = (j: unknown) => ({ status: 200, json: j, headers: {} });
        if (chemin.endsWith('/values:batchGet')) {
          await new Promise((r) => setTimeout(r, 300));
          return json({ valueRanges: [{ values: [lignes.map((l) => l[0] ?? '')] }] });
        }
        if (chemin.endsWith(':append')) { lignes.push([...((corps as { json: { values: string[][] } }).json.values[0]!)]); return json({}); }
        if (chemin.endsWith('/values:batchUpdate')) {
          for (const d of (corps as { json: { data: Array<{ range: string; values: string[][] }> } }).json.data) {
            const m = /^([A-Z]+)(\d+)$/.exec(d.range.split('!')[1]!)!;
            lignes[Number(m[2]) - 1]![m[1]!.charCodeAt(0) - 65] = d.values[0]![0]!;
          }
          return json({});
        }
        return json({ values: [lignes[0]] });
      },
    };
    return { http, lignes };
  }

  it('🔴 deux écritures du même contact, ensemble : une ligne, et l’écriture retenue se rejoue sur elle', async () => {
    const s = fausseSheet();
    const reportes: TravailSheets[] = [];
    const deps: DepsTravailSheets = {
      sousVerrouDeLaSheet: verrouDeSheet(pool),
      connexion: async () => ({ tenantId: T, email: 'ecole@exemple.fr', connectePar: null, jetonChiffre: 'c', etat: 'valide', connecteLe: '', refuseLe: null }),
      refuserConnexion: async () => undefined,
      sheetChoisie: async () => true,
      aLaConsole: async () => true,
      dechiffrer: (c) => c,
      jetons: { jetonAcces: async () => 'acces', oublier: () => undefined },
      http: s.http,
      debit: { compter: async (c) => ({ accepte: true, maintenantMs: 0, fenetres: c.map((x) => ({ cle: x.cle, max: x.max ?? null, pleine: false, compte: 1, finMs: 60_000 })) }) },
      reenfiler: async (travail) => { reportes.push(travail); },
      journal: { ouvrir: async () => 'j', clore: async () => undefined },
      retry: { maxRetries: 0, sleep: async () => undefined },
    };
    const travail: TravailSheets = {
      tenantId: T, workflowId: null, nodeId: 'n1', spreadsheetId: SHEET, sheetNom: 'Itest', onglet: 'Leads', mode: 'mettre_a_jour_ou_ajouter',
      colonneTelephone: 'Téléphone', colonneEspace: null, telephone: '+33612345678', nomEspace: '',
      cellules: [{ entete: 'Téléphone', valeur: '+33612345678' }, { entete: 'Nom', valeur: 'Léa' }],
      premierEssai: new Date().toISOString(), reports: 0,
    };
    const issues = await Promise.all([ecrireLigne(deps, travail, new Date()), ecrireLigne(deps, { ...travail, cellules: [travail.cellules[0]!, { entete: 'Nom', valeur: 'Léa M.' }] }, new Date())]);
    expect([...issues].sort()).toEqual(['ecrit', 'reporte']);
    expect(s.lignes).toHaveLength(2);
    // La retenue repasse : elle trouve la ligne, et la met à jour au lieu d'en ajouter une.
    expect(await ecrireLigne(deps, reportes[0]!, new Date())).toBe('ecrit');
    expect(s.lignes).toHaveLength(2);
    // Le verrou est rendu : une autre écriture le prend tout de suite.
    expect((await verrouDeSheet(pool)(SHEET, async () => 'libre'))).toEqual({ pris: true, valeur: 'libre' });
  });
});
