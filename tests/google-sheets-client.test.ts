import { describe, it, expect } from 'vitest';
import {
  GoogleOccupe, JetonGoogleExpire, OngletIntrouvable, SheetInaccessible, ajouterLigne, ecrireCellules, lettreDeColonne,
  lireColonnes, lireEntetes, lireOnglets, plage,
} from '../src/google/sheets';
import type { CorpsGoogle, HttpGoogle, ReponseGoogle } from '../src/google/http';

/**
 * LE CLIENT DE L'API SHEETS (intégration Google Sheets, tâche 4 du plan `2026-12-04-integration-google-sheets.md`), devant
 * un faux Google : le cas 1 de « À surveiller » (une valeur qui commence par « = » part en texte, `RAW`), les seules
 * cellules reliées écrites, les plages nommées, et chaque échec de Google nommé.
 */
interface Appel { methode: string; url: string; autorisation: string; json: unknown }
const SHEET = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
const RETRY = { maxRetries: 1, sleep: async () => undefined };

function fauxGoogle(reponses: Array<Partial<ReponseGoogle>>) {
  const appels: Appel[] = [];
  const http: HttpGoogle = {
    async requete(methode, url, entetes, corps?: CorpsGoogle) {
      appels.push({ methode, url, autorisation: entetes.authorization ?? '', json: corps && 'json' in corps ? corps.json : undefined });
      const r = reponses.shift() ?? { status: 500 };
      return { status: r.status ?? 200, json: r.json ?? {}, headers: r.headers ?? {} };
    },
  };
  return { http, appels };
}

describe('les plages', () => {
  it('les lettres de colonne, et un onglet entre apostrophes, les siennes doublées', () => {
    expect([0, 1, 25, 26, 27, 51, 52, 701, 702].map(lettreDeColonne)).toEqual(['A', 'B', 'Z', 'AA', 'AB', 'AZ', 'BA', 'ZZ', 'AAA']);
    expect(plage("Leads d'octobre", 'A1')).toBe("'Leads d''octobre'!A1");
  });
});

describe('écrire', () => {
  it('🔴 une ligne neuve en RAW : « =1+1 » et « +33… » restent du texte, les colonnes non reliées vides', async () => {
    const g = fauxGoogle([{ status: 200 }]);
    await ajouterLigne(g.http, 'acces', SHEET, 'Sans réponse', new Map([[0, '+33612345678'], [3, '=HYPERLINK("x")'], [1, '@Martin']]), RETRY);
    expect(g.appels).toHaveLength(1);
    const a = g.appels[0]!;
    expect(a.methode).toBe('POST');
    expect(a.autorisation).toBe('Bearer acces');
    expect(a.url).toBe(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET}/values/${encodeURIComponent("'Sans réponse'!A1")}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`);
    expect(a.json).toEqual({ values: [['+33612345678', '@Martin', '', '=HYPERLINK("x")']] });
  });

  it('🔴 une mise à jour n’écrit que les cellules reliées de SA ligne, en RAW', async () => {
    const g = fauxGoogle([{ status: 200 }]);
    await ecrireCellules(g.http, 'acces', SHEET, 'Leads', 12, new Map([[2, 'Oui'], [27, '-5']]), RETRY);
    expect(g.appels[0]!.url).toBe(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET}/values:batchUpdate`);
    expect(g.appels[0]!.json).toEqual({
      valueInputOption: 'RAW',
      data: [{ range: "'Leads'!C12", values: [['Oui']] }, { range: "'Leads'!AB12", values: [['-5']] }],
    });
  });
});

describe('lire', () => {
  it('les onglets, les en-têtes tels qu’affichés, et les colonnes en valeurs brutes', async () => {
    const g = fauxGoogle([
      { json: { properties: { title: 'Leads Eduservices' }, sheets: [{ properties: { title: 'Sans réponse' } }, { properties: { title: 'Pas intéressés' } }] } },
      { json: { values: [['Téléphone', 'Nom', 42]] } },
      { json: { valueRanges: [{ values: [['Téléphone', 33612345678]] }, {}] } },
    ]);
    expect(await lireOnglets(g.http, 'acces', SHEET, RETRY)).toEqual({ titre: 'Leads Eduservices', onglets: ['Sans réponse', 'Pas intéressés'] });
    expect(await lireEntetes(g.http, 'acces', SHEET, 'Sans réponse', RETRY)).toEqual(['Téléphone', 'Nom', '42']);
    expect(await lireColonnes(g.http, 'acces', SHEET, 'Sans réponse', [0, 4], RETRY)).toEqual([['Téléphone', 33612345678], []]);
    const lot = new URL(g.appels[2]!.url);
    expect(lot.searchParams.getAll('ranges')).toEqual(["'Sans réponse'!A:A", "'Sans réponse'!E:E"]);
    expect(lot.searchParams.get('valueRenderOption')).toBe('UNFORMATTED_VALUE');
    expect(lot.searchParams.get('majorDimension')).toBe('COLUMNS');
  });
});

describe('les échecs de Google, nommés', () => {
  it('🔴 403 et 404 : Sheet inaccessible ; 400 sur une plage : onglet introuvable ; 401 : jeton expiré', async () => {
    await expect(lireEntetes(fauxGoogle([{ status: 403 }]).http, 'a', SHEET, 'Leads', RETRY)).rejects.toBeInstanceOf(SheetInaccessible);
    await expect(lireOnglets(fauxGoogle([{ status: 404 }]).http, 'a', SHEET, RETRY)).rejects.toBeInstanceOf(SheetInaccessible);
    const onglet = await lireEntetes(fauxGoogle([{ status: 400 }]).http, 'a', SHEET, 'Ancien nom', RETRY).catch((e: unknown) => e);
    expect(onglet).toBeInstanceOf(OngletIntrouvable);
    expect((onglet as OngletIntrouvable).onglet).toBe('Ancien nom');
    await expect(ajouterLigne(fauxGoogle([{ status: 401 }]).http, 'a', SHEET, 'Leads', new Map([[0, 'x']]), RETRY)).rejects.toBeInstanceOf(JetonGoogleExpire);
  });

  it('🔴 429 et 5xx se rejouent, puis lèvent GoogleOccupe avec le délai demandé', async () => {
    const reussi = fauxGoogle([{ status: 503 }, { status: 200 }]);
    await ecrireCellules(reussi.http, 'a', SHEET, 'Leads', 2, new Map([[0, 'x']]), RETRY);
    expect(reussi.appels).toHaveLength(2);
    const occupe = await ajouterLigne(fauxGoogle([{ status: 429, headers: { 'retry-after': '30' } }, { status: 429, headers: { 'retry-after': '30' } }]).http,
      'a', SHEET, 'Leads', new Map([[0, 'x']]), RETRY).catch((e: unknown) => e);
    expect(occupe).toBeInstanceOf(GoogleOccupe);
    expect((occupe as GoogleOccupe).statut).toBe(429);
    expect((occupe as GoogleOccupe).retryAfterMs).toBe(30_000);
  });

  it('un défaut de notre code n’est pas pris pour une panne de Google', async () => {
    const casse: HttpGoogle = { async requete() { throw new RangeError('défaut du code'); } };
    await expect(lireEntetes(casse, 'a', SHEET, 'Leads', RETRY)).rejects.toBeInstanceOf(RangeError);
    const reseau: HttpGoogle = { async requete() { throw new TypeError('fetch failed'); } };
    await expect(lireEntetes(reseau, 'a', SHEET, 'Leads', RETRY)).rejects.toBeInstanceOf(GoogleOccupe);
  });
});
