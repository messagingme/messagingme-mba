import { describe, it, expect } from 'vitest';
import { ecrireLigne, REPORT_VERROU_MS, type DepsTravailSheets } from '../src/google/travail-ecriture';
import { ConnexionGoogleRefusee } from '../src/google/oauth';
import type { ConnexionGoogle } from '../src/google/connexions.pg';
import type { CorpsGoogle, HttpGoogle } from '../src/google/http';
import type { TravailSheets } from '../src/google/travail';

/**
 * LE TRAVAIL D'ÉCRITURE D'UNE LIGNE (intégration Google Sheets, tâche 6 du plan `2026-12-04-integration-google-sheets.md`),
 * devant une fausse Sheet en mémoire : les trois modes, une colonne remplie à la main intacte, deux campus sur la même
 * Sheet, les cas 3 et 4 de « À surveiller » (un en-tête ou un onglet renommé, une Sheet retirée : échec nommé, rien
 * d'écrit), les reports (429, débit, verrou) et les 24 h de reprises. Deux écritures CONCURRENTES sur la même clé, sous le
 * vrai verrou en base : `tests/integration/google-sheets.integration.test.ts`.
 */
const T = '11111111-1111-4111-8111-111111111111';
const WF = '22222222-2222-4222-8222-222222222222';
const SHEET = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
const MAINTENANT = new Date('2026-12-10T09:00:00.000Z');
const CONNEXION: ConnexionGoogle = {
  tenantId: T, email: 'Ecole@Exemple.fr', connectePar: 'u1', jetonChiffre: 'chiffre:rafraichissement', etat: 'valide',
  connecteLe: '2026-12-05T08:00:00.000Z', refuseLe: null,
};

const colonneDe = (lettres: string): number => [...lettres].reduce((n, c) => n * 26 + (c.charCodeAt(0) - 64), 0) - 1;

/** Une Sheet en mémoire : la ligne 0 porte les en-têtes. Les erreurs se servent, une par appel, avant toute réponse. */
function fausseSheet(lignes: string[][], onglet = 'Sans réponse') {
  const etat = { lignes: lignes.map((l) => [...l]), onglet, erreurs: [] as Array<{ status: number; headers?: Record<string, string> }>, ecritures: 0 };
  const http: HttpGoogle = {
    async requete(_methode, url, _entetes, corps?: CorpsGoogle) {
      const err = etat.erreurs.shift();
      if (err) return { status: err.status, json: {}, headers: err.headers ?? {} };
      const u = new URL(url);
      const chemin = decodeURIComponent(u.pathname);
      const ongletDe = (plage: string) => plage.slice(1, plage.indexOf("'!")).replace(/''/g, "'");
      const json = (j: unknown) => ({ status: 200, json: j, headers: {} });
      if (chemin.endsWith('/values:batchGet')) {
        const plages = u.searchParams.getAll('ranges');
        if (plages.some((p) => ongletDe(p) !== etat.onglet)) return { status: 400, json: {}, headers: {} };
        return json({ valueRanges: plages.map((p) => ({ values: [etat.lignes.map((l) => l[colonneDe(p.split('!')[1]!.split(':')[0]!)] ?? '')] })) });
      }
      if (chemin.endsWith(':append')) {
        if (ongletDe(chemin.split('/values/')[1]!.replace(/:append$/, '')) !== etat.onglet) return { status: 400, json: {}, headers: {} };
        etat.lignes.push([...((corps as { json: { values: string[][] } }).json.values[0]!)]);
        etat.ecritures += 1;
        return json({});
      }
      if (chemin.endsWith('/values:batchUpdate')) {
        for (const d of (corps as { json: { data: Array<{ range: string; values: string[][] }> } }).json.data) {
          const m = /^([A-Z]+)(\d+)$/.exec(d.range.split('!')[1]!)!;
          const ligne = etat.lignes[Number(m[2]) - 1]!;
          ligne[colonneDe(m[1]!)] = d.values[0]![0]!;
        }
        etat.ecritures += 1;
        return json({});
      }
      if (chemin.includes('/values/')) {
        if (ongletDe(chemin.split('/values/')[1]!) !== etat.onglet) return { status: 400, json: {}, headers: {} };
        return json({ values: [etat.lignes[0] ?? []] });
      }
      return { status: 404, json: {}, headers: {} };
    },
  };
  return { http, etat };
}

function monter(sheet: ReturnType<typeof fausseSheet>, o: {
  console?: boolean; choisie?: boolean; connexion?: ConnexionGoogle | null; debitRefuse?: boolean; verrouPris?: boolean;
  jetonAcces?: () => Promise<string>;
} = {}) {
  const reenfiles: Array<{ travail: TravailSheets; quand: Date }> = [];
  const journal: Array<{ nom: string; statut: string; erreur: string }> = [];
  const refusees: string[] = [];
  const oublies: string[] = [];
  const deps: DepsTravailSheets = {
    sousVerrouDeLaSheet: async (_id, fn) => (o.verrouPris ? { pris: false } : { pris: true, valeur: await fn() }),
    connexion: async () => (o.connexion === undefined ? CONNEXION : o.connexion),
    refuserConnexion: async (_t, jeton) => { refusees.push(jeton); },
    sheetChoisie: async () => o.choisie ?? true,
    aLaConsole: async () => o.console ?? true,
    dechiffrer: (c) => c.replace(/^chiffre:/, ''),
    jetons: { jetonAcces: o.jetonAcces ?? (async () => 'acces'), oublier: (j) => { oublies.push(j); } },
    http: sheet.http,
    debit: {
      compter: async (comptages) => ({
        accepte: !o.debitRefuse, maintenantMs: 1_000,
        fenetres: comptages.map((c) => ({ cle: c.cle, max: c.max ?? null, pleine: o.debitRefuse === true, compte: null, finMs: 61_000 })),
      }),
    },
    reenfiler: async (travail, quand) => { reenfiles.push({ travail, quand }); },
    journal: {
      ouvrir: async (i) => { journal.push({ nom: i.toolName, statut: '', erreur: '' }); return 'j1'; },
      clore: async (i) => { const l = journal.at(-1)!; l.statut = i.status; l.erreur = i.erreur ?? ''; },
    },
    retry: { maxRetries: 0, sleep: async () => undefined },
  };
  return { deps, reenfiles, journal, refusees, oublies };
}

const travail = (o: Partial<TravailSheets> = {}): TravailSheets => ({
  tenantId: T, workflowId: WF, nodeId: 'n2', spreadsheetId: SHEET, sheetNom: 'Leads', onglet: 'Sans réponse',
  mode: 'mettre_a_jour_ou_ajouter', colonneTelephone: 'Téléphone', colonneEspace: null, telephone: '+33612345678', nomEspace: 'Pigier Lyon',
  cellules: [{ entete: 'Téléphone', valeur: '+33612345678' }, { entete: 'Nom', valeur: 'Léa' }, { entete: 'Résumé', valeur: '=1+1' }],
  premierEssai: MAINTENANT.toISOString(), reports: 0, ...o,
});
const ENTETES = ['Téléphone', 'Nom', 'Notes', 'Résumé'];

describe('les trois modes', () => {
  it('ajouter : une ligne neuve à chaque passage, les colonnes par leurs en-têtes, la colonne non reliée vide', async () => {
    const s = fausseSheet([ENTETES]);
    const m = monter(s);
    expect(await ecrireLigne(m.deps, travail({ mode: 'ajouter' }), MAINTENANT)).toBe('ecrit');
    expect(await ecrireLigne(m.deps, travail({ mode: 'ajouter' }), MAINTENANT)).toBe('ecrit');
    expect(s.etat.lignes).toEqual([ENTETES, ['+33612345678', 'Léa', '', '=1+1'], ['+33612345678', 'Léa', '', '=1+1']]);
  });

  it('🔴 mettre à jour ou ajouter : la ligne du contact, même écrite autrement, sinon une neuve ; une colonne remplie à la main reste', async () => {
    const s = fausseSheet([ENTETES, ['06 11 11 11 11', 'Marc', 'rappelé', ''], ['06 12 34 56 78', 'L.', 'à relancer jeudi', 'ancien']]);
    const m = monter(s);
    expect(await ecrireLigne(m.deps, travail(), MAINTENANT)).toBe('ecrit');
    expect(s.etat.lignes[2]).toEqual(['+33612345678', 'Léa', 'à relancer jeudi', '=1+1']);
    expect(s.etat.lignes).toHaveLength(3);
    expect(await ecrireLigne(m.deps, travail({ telephone: '+33699999999', cellules: [{ entete: 'Téléphone', valeur: '+33699999999' }] }), MAINTENANT)).toBe('ecrit');
    expect(s.etat.lignes).toHaveLength(4);
  });

  it('🔴 un visiteur du site qui repasse retrouve sa ligne : deux passages, une seule ligne', async () => {
    // Son identifiant contient les chiffres du numéro de Marc : la ligne de Marc ne doit pas bouger.
    const v = 'site_abcdef0612345678abcdefabcdefabcd';
    const s = fausseSheet([ENTETES, ['06 12 34 56 78', 'Marc', 'rappelé', '']]);
    const m = monter(s);
    const passage = (nom: string) => travail({ telephone: v, cellules: [{ entete: 'Téléphone', valeur: v }, { entete: 'Nom', valeur: nom }] });
    expect(await ecrireLigne(m.deps, passage('Léa'), MAINTENANT)).toBe('ecrit');
    expect(await ecrireLigne(m.deps, passage('Léa M.'), MAINTENANT)).toBe('ecrit');
    expect(s.etat.lignes).toEqual([ENTETES, ['06 12 34 56 78', 'Marc', 'rappelé', ''], [v, 'Léa M.']]);
  });

  it('mettre à jour : rien pour un contact sans ligne, sa ligne sinon', async () => {
    const s = fausseSheet([ENTETES]);
    const m = monter(s);
    expect(await ecrireLigne(m.deps, travail({ mode: 'mettre_a_jour' }), MAINTENANT)).toBe('rien');
    expect(s.etat.ecritures).toBe(0);
    s.etat.lignes.push(['33612345678', '', '', '']);
    expect(await ecrireLigne(m.deps, travail({ mode: 'mettre_a_jour' }), MAINTENANT)).toBe('ecrit');
    expect(s.etat.lignes[1]).toEqual(['+33612345678', 'Léa', '', '=1+1']);
  });

  it('🔴 deux campus sur la même Sheet : la colonne de l’espace départage, chacun sa ligne', async () => {
    const entetes = ['Téléphone', 'Campus', 'Nom'];
    const s = fausseSheet([entetes, ['+33612345678', 'Pigier Paris', 'Léa (Paris)']]);
    const m = monter(s);
    const lyon = travail({ colonneEspace: 'Campus', nomEspace: 'Pigier Lyon', cellules: [{ entete: 'Téléphone', valeur: '+33612345678' }, { entete: 'Campus', valeur: 'Pigier Lyon' }, { entete: 'Nom', valeur: 'Léa' }] });
    expect(await ecrireLigne(m.deps, lyon, MAINTENANT)).toBe('ecrit');
    expect(s.etat.lignes).toEqual([entetes, ['+33612345678', 'Pigier Paris', 'Léa (Paris)'], ['+33612345678', 'Pigier Lyon', 'Léa']]);
    expect(await ecrireLigne(m.deps, { ...lyon, cellules: [...lyon.cellules.slice(0, 2), { entete: 'Nom', valeur: 'Léa M.' }] }, MAINTENANT)).toBe('ecrit');
    expect(s.etat.lignes[2]).toEqual(['+33612345678', 'Pigier Lyon', 'Léa M.']);
    expect(s.etat.lignes[1]).toEqual(['+33612345678', 'Pigier Paris', 'Léa (Paris)']);
  });
});

describe('🔴 les refus définitifs : nommés au journal, rien d’écrit ailleurs dans la Sheet', () => {
  it('un en-tête relié renommé', async () => {
    const s = fausseSheet([['Téléphone', 'Prénom', 'Résumé']]);
    const m = monter(s);
    expect(await ecrireLigne(m.deps, travail(), MAINTENANT)).toBe('echec');
    expect(s.etat.ecritures).toBe(0);
    expect(m.journal).toEqual([{ nom: 'Google Sheets : Leads', statut: 'erreur_outil', erreur: 'L’en-tête « Nom » est introuvable dans l’onglet « Sans réponse » : rien n’a été écrit.' }]);
  });

  it('un onglet renommé, une Sheet retirée chez Google', async () => {
    const renomme = monter(fausseSheet([ENTETES], 'Ancien nom'));
    expect(await ecrireLigne(renomme.deps, travail(), MAINTENANT)).toBe('echec');
    expect(renomme.journal[0]!.erreur).toBe('L’onglet « Sans réponse » est introuvable dans la Sheet : rien n’a été écrit.');
    const s = fausseSheet([ENTETES]);
    s.etat.erreurs.push({ status: 403 });
    const retiree = monter(s);
    expect(await ecrireLigne(retiree.deps, travail(), MAINTENANT)).toBe('echec');
    expect(retiree.journal[0]!.erreur).toMatch(/plus accessible/);
  });

  it('🔴 Google retire l’accès du compte : la connexion passe refusée, et l’échec le dit', async () => {
    const m = monter(fausseSheet([ENTETES]), { jetonAcces: async () => { throw new ConnexionGoogleRefusee(); } });
    expect(await ecrireLigne(m.deps, travail(), MAINTENANT)).toBe('echec');
    expect(m.refusees).toEqual(['chiffre:rafraichissement']);
    expect(m.journal[0]!.erreur).toMatch(/reconnectez-le/);
  });

  it('hors offre, une Sheet plus choisie, un compte déconnecté : refusés sans appeler Google', async () => {
    for (const o of [{ console: false }, { choisie: false }, { connexion: null }, { connexion: { ...CONNEXION, etat: 'refuse' as const } }]) {
      const s = fausseSheet([ENTETES]);
      const m = monter(s, o);
      expect(await ecrireLigne(m.deps, travail(), MAINTENANT), JSON.stringify(o)).toBe('echec');
      expect(s.etat.ecritures).toBe(0);
    }
  });
});

describe('🔴 les reports : jamais perdus, jamais au-delà de 24 heures', () => {
  it('un 429 se reporte avec le délai demandé, puis s’écrit', async () => {
    const s = fausseSheet([ENTETES]);
    s.etat.erreurs.push({ status: 429, headers: { 'retry-after': '120' } });
    const m = monter(s);
    expect(await ecrireLigne(m.deps, travail(), MAINTENANT)).toBe('reporte');
    expect(m.reenfiles).toHaveLength(1);
    expect(m.reenfiles[0]!.travail.reports).toBe(1);
    expect(m.reenfiles[0]!.quand.getTime() - MAINTENANT.getTime()).toBe(120_000);
    expect(await ecrireLigne(m.deps, m.reenfiles[0]!.travail, new Date(MAINTENANT.getTime() + 120_000))).toBe('ecrit');
  });

  it('🔴 un 429 au-delà de 24 heures après le premier essai va au journal', async () => {
    const s = fausseSheet([ENTETES]);
    s.etat.erreurs.push({ status: 429 });
    const m = monter(s);
    const tard = new Date(MAINTENANT.getTime() + 24 * 3_600_000 - 30_000);
    expect(await ecrireLigne(m.deps, travail({ reports: 6 }), tard)).toBe('echec');
    expect(m.reenfiles).toEqual([]);
    expect(m.journal[0]!.erreur).toBe('Google n’a pas accepté l’écriture pendant 24 heures : rien n’a été écrit.');
  });

  it('le débit plein reporte à la fin de sa fenêtre ; la Sheet verrouillée reporte de quelques secondes ; ni l’un ni l’autre ne compte', async () => {
    const plein = monter(fausseSheet([ENTETES]), { debitRefuse: true });
    expect(await ecrireLigne(plein.deps, travail(), MAINTENANT)).toBe('reporte');
    const attente = plein.reenfiles[0]!.quand.getTime() - MAINTENANT.getTime();
    expect(attente).toBeGreaterThanOrEqual(60_000);
    expect(attente).toBeLessThan(62_000);
    expect(plein.reenfiles[0]!.travail.reports).toBe(0);
    const verrou = monter(fausseSheet([ENTETES]), { verrouPris: true });
    expect(await ecrireLigne(verrou.deps, travail(), MAINTENANT)).toBe('reporte');
    expect(verrou.reenfiles[0]!.quand.getTime() - MAINTENANT.getTime()).toBeGreaterThanOrEqual(REPORT_VERROU_MS);
    expect(verrou.reenfiles[0]!.travail.reports).toBe(0);
  });

  it('un jeton d’accès qui ne vaut plus s’oublie et se redemande une fois', async () => {
    let n = 0;
    const s = fausseSheet([ENTETES]);
    const m = monter(s, { jetonAcces: async () => { n += 1; if (n === 1) return 'perime'; return 'neuf'; } });
    s.etat.erreurs.push({ status: 401 });
    expect(await ecrireLigne(m.deps, travail(), MAINTENANT)).toBe('ecrit');
    expect(m.oublies).toEqual(['rafraichissement']);
  });
});
