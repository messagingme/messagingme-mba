import { describe, it, expect } from 'vitest';
import { OUTILS_GOOGLE_SHEETS, type DepsEtatGoogleSheets } from '../src/mcp/outils-google-sheets';
import type { DepsMcp, OutilMcp } from '../src/mcp/outils';
import type { ConnexionGoogle, SheetGoogle, VueConnexionGoogle } from '../src/google/connexions.pg';
import type { HttpGoogle } from '../src/google/http';
import { googleSheetsDisponible } from '../src/google/lecture';
import { RefusOutil } from '../src/mcp/saisie';

/**
 * L'OUTIL D'ÉTAT GOOGLE SHEETS DE CLAUDE (tâche 8 du plan `2026-12-04-integration-google-sheets.md`) : la vue de la carte
 * sous les noms de l'outil, la suite à faire (toujours un geste d'admin dans la console), et, sur demande, les onglets
 * d'une Sheet choisie DANS l'espace, par la même lecture que la route de la carte (`src/google/lecture.ts`). Sa fonction
 * d'offre (`console`) et ses annotations sont tenues par `tests/mcp-serveur.test.ts`.
 */
const T = '11111111-1111-4111-8111-111111111111';
const SHEET = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
const outil: OutilMcp = OUTILS_GOOGLE_SHEETS.find((o) => o.nom === 'get_google_sheets_state')!;
const personne = { userId: 'u1' };

const vue = (v: Partial<VueConnexionGoogle> = {}): VueConnexionGoogle => ({
  email: 'campus@ecole.fr', connectePar: 'u1', connecteParEmail: 'admin@ecole.fr', etat: 'valide',
  connecteLe: '2026-12-05T09:00:00.000Z', refuseLe: null, ...v,
});
const sheet: SheetGoogle = { spreadsheetId: SHEET, nom: 'Suivi des leads', choisieLe: '2026-12-05T09:05:00.000Z' };

/** Un magasin dont les méthodes lisent `this`, comme le vrai : un câblage qui les détacherait les ferait échouer ici. */
class MagasinEnMemoire {
  appelsSheet: string[] = [];
  refus: string[] = [];
  constructor(private readonly connexionVue: VueConnexionGoogle | null, private readonly choisies: SheetGoogle[]) {}
  async vue(_t: string) { return this.connexionVue; }
  async sheets(_t: string) { return this.choisies; }
  async connexion(tenantId: string): Promise<ConnexionGoogle | null> {
    return this.connexionVue ? { tenantId, ...this.connexionVue, jetonChiffre: 'chiffre' } : null;
  }
  async refuser(_t: string, jeton: string) { this.refus.push(jeton); return true; }
  async sheet(_t: string, id: string) { this.appelsSheet.push(id); return this.choisies.find((s) => s.spreadsheetId === id) ?? null; }
}

/** Google en mémoire : le titre et les onglets d'une Sheet, puis la première ligne de chaque onglet. */
function googleEnMemoire(statut = 200) {
  const appels: string[] = [];
  const http: HttpGoogle = {
    async requete(_m, url) {
      appels.push(decodeURIComponent(new URL(url).pathname));
      if (statut !== 200) return { status: statut, json: {}, headers: {} };
      if (url.includes('values:batchGet')) {
        return { status: 200, json: { valueRanges: [{ values: [['Téléphone', 'Prénom', 'Résumé']] }, { values: [['Phone', 'Motif']] }] }, headers: {} };
      }
      return { status: 200, json: { properties: { title: 'Suivi des leads' }, sheets: [{ properties: { title: 'Sans réponse' } }, { properties: { title: 'Pas intéressés' } }] }, headers: {} };
    },
  };
  return { http, appels };
}

function monter(o: { connexion?: VueConnexionGoogle | null; sheets?: SheetGoogle[]; disponible?: boolean; statut?: number; plafondPlein?: boolean } = {}) {
  const magasin = new MagasinEnMemoire(o.connexion === undefined ? vue() : o.connexion, o.sheets ?? [sheet]);
  const google = googleEnMemoire(o.statut);
  const consommes: string[] = [];
  const googleSheets: DepsEtatGoogleSheets = {
    magasin, http: google.http, dechiffrer: (c) => `clair-${c}`, disponible: o.disponible ?? true,
    jetons: { jetonAcces: async () => 'acces', oublier: () => undefined },
  };
  const couteux = { consommer: async (t: string) => { consommes.push(t); return o.plafondPlein ? { accepte: false, attenteMs: 12_000 } : { accepte: true } } };
  return { magasin, google, consommes, deps: { googleSheets, couteux } as unknown as DepsMcp };
}

type Etat = {
  available: boolean; next_step: string | null;
  account: Record<string, unknown> | null; sheets: Array<Record<string, unknown>>;
  tabs?: Array<{ tab: string; headers: string[] }>;
};
const executer = async (d: DepsMcp, args: Record<string, unknown> = {}) => (await outil.executer(d, T, args, personne as never)) as Etat;

describe('get_google_sheets_state', () => {
  it('🔴 aucun compte : la suite est un geste d’admin dans la console, par la fenêtre de Google', async () => {
    const r = await executer(monter({ connexion: null, sheets: [] }).deps);
    expect(r.available).toBe(true);
    expect(r.account).toBeNull();
    expect(r.sheets).toEqual([]);
    expect(r.next_step).toMatch(/Tools > Integrations > Google Sheets/);
  });

  it('un compte et une Sheet : leur vue sous les noms de l’outil, sans jeton, et rien à faire', async () => {
    const r = await executer(monter().deps);
    expect(r.account).toEqual({
      email: 'campus@ecole.fr', state: 'valid', connected_by: 'admin@ecole.fr', connected_at: '2026-12-05T09:00:00.000Z', refused_at: null,
    });
    expect(r.sheets).toEqual([{ id: SHEET, name: 'Suivi des leads', picked_at: '2026-12-05T09:05:00.000Z' }]);
    expect(JSON.stringify(r)).not.toMatch(/chiffre|clair|acces/);
    expect(r.next_step).toBeNull();
    expect(r.tabs).toBeUndefined();
  });

  it('un compte refusé par Google se reconnecte ; un compte sans Sheet en fait choisir une par celui qui l’a connecté', async () => {
    const refuse = await executer(monter({ connexion: vue({ etat: 'refuse', refuseLe: '2026-12-05T10:00:00.000Z' }) }).deps);
    expect(refuse.account?.state).toBe('refused');
    expect(refuse.next_step).toMatch(/connects the Google account again/);
    const sansSheet = await executer(monter({ sheets: [] }).deps);
    expect(sansSheet.next_step).toMatch(/admin@ecole\.fr.*file picker/);
  });

  it('une instance qui ne sait pas connecter Google le dit ; le calcul est celui de la carte', async () => {
    const r = await executer(monter({ connexion: null, sheets: [], disponible: false }).deps);
    expect(r.available).toBe(false);
    expect(r.next_step).toMatch(/cannot connect Google/);
    const complet = { chiffrementPret: true, clientId: 'id', clientSecret: 's', cleApi: 'k', numeroProjet: '1' };
    expect(googleSheetsDisponible(complet)).toBe(true);
    for (const manque of ['clientId', 'clientSecret', 'cleApi', 'numeroProjet'] as const) expect(googleSheetsDisponible({ ...complet, [manque]: '' })).toBe(false);
    expect(googleSheetsDisponible({ ...complet, chiffrementPret: false })).toBe(false);
  });

  it('🔴 spreadsheet_id : les onglets et leurs en-têtes, lus chez Google sous le plafond des opérations lourdes', async () => {
    const m = monter();
    const r = await executer(m.deps, { spreadsheet_id: SHEET });
    expect(m.consommes).toEqual([T]);
    expect(r.tabs).toEqual([
      { tab: 'Sans réponse', headers: ['Téléphone', 'Prénom', 'Résumé'] },
      { tab: 'Pas intéressés', headers: ['Phone', 'Motif'] },
    ]);
    expect(r.sheets).toHaveLength(1);
  });

  it('🔴 une Sheet qui n’est pas choisie dans CET espace ne se lit pas : refus, sans un appel à Google', async () => {
    const m = monter();
    const ailleurs = '1ZzZzZzZzZzZzZzZzZzZzZzZzZzZzZzZzZzZz';
    await expect(executer(m.deps, { spreadsheet_id: ailleurs })).rejects.toMatchObject({ code: 'not_found' });
    expect(m.magasin.appelsSheet).toEqual([ailleurs]);
    expect(m.google.appels).toEqual([]);
  });

  it('un identifiant mal formé est refusé avant tout ; un plafond plein refuse avec son délai', async () => {
    const m = monter();
    await expect(executer(m.deps, { spreadsheet_id: 'court' })).rejects.toBeInstanceOf(RefusOutil);
    expect(m.consommes).toEqual([]);
    const plein = monter({ plafondPlein: true });
    await expect(executer(plein.deps, { spreadsheet_id: SHEET })).rejects.toMatchObject({ code: 'rate_limited' });
    expect(plein.google.appels).toEqual([]);
  });

  it('Google qui ne donne plus accès à la Sheet : refus lisible, la connexion reste valide', async () => {
    const m = monter({ statut: 403 });
    await expect(executer(m.deps, { spreadsheet_id: SHEET })).rejects.toMatchObject({ code: 'not_found', message: expect.stringMatching(/pas accessible/) });
    expect(m.magasin.refus).toEqual([]);
  });
});
