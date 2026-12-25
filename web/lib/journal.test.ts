import { describe, it, expect } from 'vitest';
import { bornesDePeriode, lignesJournalCsv, lireToutLeJournal, resumeDetail, type PageJournal } from './journal';
import { ACTIONS_JOURNAL } from './partage/actions-journal';
import { toCsv } from './csv';
import type { AuditEntry } from './api';

const entree = (over: Partial<AuditEntry> = {}): AuditEntry => ({
  id: 'a-1',
  at: '2026-08-19T20:14:03.000Z',
  actorEmail: 'julien@messagingme.fr',
  action: 'contact.purged',
  targetKind: 'contact',
  targetId: 'c-42',
  detail: {},
  ...over,
});

const LIB = {
  action: (a: string) => (ACTIONS_JOURNAL[a] ? ACTIONS_JOURNAL[a]![0] : a),
  oui: 'oui',
  non: 'non',
  systeme: 'Système',
  canal: (c: string) => ({ api: 'API', mcp: 'IA connectée' } as Record<string, string>)[c] ?? c,
};

describe('lignesJournalCsv', () => {
  it('rend une ligne par action, dans l’ordre des colonnes', () => {
    expect(lignesJournalCsv([entree()], LIB)).toEqual([
      ['2026-08-19T20:14:03.000Z', 'Contact supprimé', 'julien@messagingme.fr', 'contact', 'c-42', '', '', '', ''],
    ]);
  });

  it('🔴 l’origine (canal, IP, navigateur) part dans le CSV, le canal par son libellé, vide sur une ligne d’avant la migration 0351', () => {
    const [ligne] = lignesJournalCsv([entree({ canal: 'mcp', ip: '203.0.113.9', agentUtilisateur: 'Navigateur/1.0' })], LIB);
    expect(ligne!.slice(6)).toEqual(['IA connectée', '203.0.113.9', 'Navigateur/1.0']);
  });

  it('🔴 garde la date en ISO BRUT : un CSV se trie, « 19/08/26 » ne se trie pas', () => {
    const [ligne] = lignesJournalCsv([entree({ at: '2026-01-02T08:00:00.000Z' })], LIB);
    expect(ligne![0]).toBe('2026-01-02T08:00:00.000Z');
  });

  it('un acteur absent est le SYSTÈME, pas une case vide', () => {
    const [ligne] = lignesJournalCsv([entree({ actorEmail: null })], LIB);
    expect(ligne![2]).toBe('Système');
  });

  it('traduit l’action par le libellé fourni, et laisse passer une action inconnue telle quelle', () => {
    const [connue] = lignesJournalCsv([entree({ action: 'contact.optin' })], LIB);
    const [inconnue] = lignesJournalCsv([entree({ action: 'contact.futur' })], LIB);
    expect(connue![1]).toBe('Passage en opt-in');
    expect(inconnue![1]).toBe('contact.futur');
  });

  it('aplatit le détail, booléens compris', () => {
    const [ligne] = lignesJournalCsv([entree({ detail: { created: 2, optIn: true, doublons: false } })], LIB);
    expect(ligne![5]).toBe('created 2 · optIn oui · doublons non');
  });

  it('🔴 ne porte AUCUNE donnée personnelle : seulement l’identifiant interne', () => {
    // Écrire le numéro ici annulerait la purge : on effacerait la personne d'un côté pour la réinscrire dans
    // un fichier exporté. Le test tient l'invariant sur la ligne produite, pas seulement sur la table.
    const ligne = lignesJournalCsv([entree()], LIB)[0]!;
    expect(ligne.join(' ')).not.toMatch(/\+?[0-9]{9,}/);
  });

  it('un détail qui contient une virgule reste dans SA cellule une fois assemblé', () => {
    const csv = toCsv(['at', 'action', 'auteur', 'type', 'cible', 'detail'], lignesJournalCsv([entree({ detail: { note: 'a, b' } })], LIB));
    expect(csv).toContain('"note a, b"');
    expect(csv.split('\r\n')[1]!.split('"')[0]!.split(',')).toHaveLength(6);
  });
});

describe('resumeDetail', () => {
  it('rend une chaîne vide sur un détail vide', () => {
    expect(resumeDetail({}, 'oui', 'non')).toBe('');
  });
});

describe('les limites de l’API changées depuis l’exploitation', () => {
  it('l’action a son libellé, en français et en anglais, et son détail se lit à plat', () => {
    const [fr, en] = ACTIONS_JOURNAL['api.limites_modifiees'] ?? ['', ''];
    expect(fr).not.toBe('');
    expect(en).not.toBe('');
    // La forme que `detailDuChangement` écrit côté serveur : ce qui a bougé, et sa valeur d'avant.
    expect(resumeDetail({ par: 'exploitation', envoisJour: 50000, envoisJourAvant: 'défaut' }, 'oui', 'non'))
      .toBe('par exploitation · envoisJour 50000 · envoisJourAvant défaut');
  });
});

describe('🔴 l’export par période (lot J3)', () => {
  it('les bornes : le début du premier jour, le début du lendemain du dernier (exclu), à l’heure locale de l’écran', () => {
    expect(bornesDePeriode('', '')).toEqual({});
    expect(bornesDePeriode('2026-12-01', '2026-12-07')).toEqual({
      depuis: new Date('2026-12-01T00:00:00').toISOString(),
      jusqua: new Date('2026-12-08T00:00:00').toISOString(),
    });
    // Un seul jour : du début de ce jour au début du lendemain.
    expect(bornesDePeriode('2026-12-07', '2026-12-07')).toEqual({
      depuis: new Date('2026-12-07T00:00:00').toISOString(),
      jusqua: new Date('2026-12-08T00:00:00').toISOString(),
    });
    expect(bornesDePeriode('2026-12-01', '')).toEqual({ depuis: new Date('2026-12-01T00:00:00').toISOString() });
    // La fin avant le début, ou une date illisible : refusé, jamais « tout le journal ».
    expect(bornesDePeriode('2026-12-08', '2026-12-01')).toBeNull();
    expect(bornesDePeriode('01/12/2026', '')).toBeNull();
  });

  const page = (n: number, suite: { at: string; id: string } | null | undefined): PageJournal => ({
    entries: Array.from({ length: n }, (_, i) => entree({ id: `p${n}-${i}` })), ...(suite === undefined ? {} : { suite }),
  });

  it('relit le journal page après page en suivant `suite`, jusqu’à ce qu’elle soit nulle', async () => {
    const demandes: Array<{ at: string; id: string } | undefined> = [];
    const pages = [page(2, { at: 'a', id: '1' }), page(2, { at: 'b', id: '2' }), page(1, null)];
    const lu = await lireToutLeJournal(async (avant) => { demandes.push(avant); return pages[demandes.length - 1]!; }, { periode: true, plafondPages: 10 });
    expect(demandes).toEqual([undefined, { at: 'a', id: '1' }, { at: 'b', id: '2' }]);
    expect(lu).toMatchObject({ tronque: false });
    expect('entries' in lu && lu.entries).toHaveLength(5);
  });

  it('au-delà du plafond de pages : `tronque`, jamais un export partiel présenté comme complet', async () => {
    const lu = await lireToutLeJournal(async () => page(2, { at: 'a', id: '1' }), { periode: false, plafondPages: 3 });
    expect(lu).toMatchObject({ tronque: true });
  });

  it('🔴 une API d’avant le lot J3 (sans `suite`) : une période est refusée, un export sans période garde la page lue', async () => {
    expect(await lireToutLeJournal(async () => page(2, undefined), { periode: true, plafondPages: 10 })).toEqual({ ancienne: true });
    const sansPeriode = await lireToutLeJournal(async () => page(2, undefined), { periode: false, plafondPages: 10 });
    expect(sansPeriode).toMatchObject({ tronque: false });
    expect('entries' in sansPeriode && sansPeriode.entries).toHaveLength(2);
  });
});
