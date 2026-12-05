import { describe, it, expect } from 'vitest';
import { creerEcritureSheetsScenario, dateLisible, type DepsEcritureSheetsScenario } from '../src/google/ecriture-scenario';
import { schemaTravailSheets, type TravailSheets } from '../src/google/travail';
import type { ActionSheets } from '../src/workflow/engine';

/**
 * L'ÉCRITURE DANS GOOGLE SHEETS AU PASSAGE D'UN PARCOURS (intégration Google Sheets, tâche 5 du plan
 * `2026-12-04-integration-google-sheets.md`) : les valeurs FIGÉES (champs, dernier résumé, téléphone, nom de l'espace,
 * date), les colonnes de repérage toujours écrites, et les refus (hors offre, Sheet d'un autre espace) au journal sans rien
 * enfiler.
 */
const T = '11111111-1111-4111-8111-111111111111';
const WF = '22222222-2222-4222-8222-222222222222';
const SHEET = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
const MAINTENANT = new Date('2026-12-10T13:30:00.000Z');
const ACTION: ActionSheets = {
  kind: 'googleSheets', spreadsheetId: SHEET, spreadsheetNom: 'Leads', onglet: 'Sans réponse', mode: 'mettre_a_jour_ou_ajouter',
  colonneTelephone: 'Téléphone', colonneEspace: 'Campus',
  colonnes: [
    { entete: 'Nom', source: { type: 'champ', cle: 'prenom_saisi' } },
    { entete: 'Formation', source: { type: 'champ', cle: 'formation' } },
    { entete: 'Résumé', source: { type: 'calcul', valeur: 'resume' } },
    { entete: 'Date', source: { type: 'calcul', valeur: 'date_ecriture' } },
    { entete: 'Statut', source: { type: 'texte', valeur: 'Sans réponse 24 h' } },
  ],
};

function monter(o: { console?: boolean; choisie?: boolean; contact?: { telephone: string; champs: Record<string, unknown> } | null } = {}) {
  const enfiles: TravailSheets[] = [];
  const journal: Array<{ nom: string; statut: string; erreur: string; args: unknown }> = [];
  const lus: string[] = [];
  const deps: DepsEcritureSheetsScenario = {
    aLaConsole: async () => o.console ?? true,
    sheetChoisie: async () => o.choisie ?? true,
    contact: async () => (o.contact === undefined ? { telephone: '+33612345678', champs: { prenom_saisi: 'Léa', formation: null } } : o.contact),
    resume: async () => { lus.push('resume'); return 'Intéressée par le BTS, rappel demandé.'; },
    nomEspace: async () => { lus.push('nom'); return 'Pigier Lyon'; },
    fuseau: async () => 'Europe/Paris',
    enfiler: async (t) => { enfiles.push(t); },
    journal: {
      ouvrir: async (i) => { journal.push({ nom: i.toolName, statut: '', erreur: '', args: i.argsRediges }); return 'j1'; },
      clore: async (i) => { const l = journal.at(-1)!; l.statut = i.status; l.erreur = i.erreur ?? ''; },
    },
    maintenant: () => MAINTENANT,
  };
  return { ecrire: creerEcritureSheetsScenario(deps), enfiles, journal, lus };
}

describe('ecrireDansSheets', () => {
  it('🔴 fige les valeurs du passage, et écrit toujours le téléphone et le nom de l’espace dans leurs colonnes de repérage', async () => {
    const m = monter();
    await m.ecrire(T, '33612345678', ACTION, { workflowId: WF, nodeId: 'n2' });
    expect(m.enfiles).toHaveLength(1);
    const t = m.enfiles[0]!;
    expect(schemaTravailSheets.safeParse(t).success).toBe(true);
    expect(t).toMatchObject({
      tenantId: T, workflowId: WF, nodeId: 'n2', spreadsheetId: SHEET, sheetNom: 'Leads', onglet: 'Sans réponse', mode: 'mettre_a_jour_ou_ajouter',
      colonneTelephone: 'Téléphone', colonneEspace: 'Campus', telephone: '+33612345678', nomEspace: 'Pigier Lyon',
      premierEssai: MAINTENANT.toISOString(), reports: 0,
    });
    expect(Object.fromEntries(t.cellules.map((c) => [c.entete, c.valeur]))).toEqual({
      Nom: 'Léa', Formation: '', 'Résumé': 'Intéressée par le BTS, rappel demandé.', Date: dateLisible(MAINTENANT, 'Europe/Paris'),
      Statut: 'Sans réponse 24 h', 'Téléphone': '+33612345678', Campus: 'Pigier Lyon',
    });
    expect(dateLisible(MAINTENANT, 'Europe/Paris')).toBe('10/12/2026 14:30');
  });

  it('ne lit le résumé et le nom de l’espace que si une colonne les demande', async () => {
    const m = monter();
    await m.ecrire(T, '33612345678', { ...ACTION, colonneEspace: null, colonnes: [ACTION.colonnes[0]!] }, { workflowId: WF, nodeId: 'n2' });
    expect(m.lus).toEqual([]);
    expect(m.enfiles[0]!.cellules).toEqual([{ entete: 'Nom', valeur: 'Léa' }, { entete: 'Téléphone', valeur: '+33612345678' }]);
  });

  it('🔴 hors offre, ou une Sheet que l’espace n’a pas choisie : rien n’est enfilé, le journal le dit sans donnée du contact', async () => {
    const hors = monter({ console: false });
    await hors.ecrire(T, '33612345678', ACTION, { workflowId: WF, nodeId: 'n2' });
    expect(hors.enfiles).toEqual([]);
    expect(hors.journal).toEqual([{ nom: 'Google Sheets : Leads', statut: 'refuse', erreur: 'L’écriture dans Google Sheets demande l’offre Pro : rien n’a été écrit.', args: { onglet: 'Sans réponse' } }]);
    const autre = monter({ choisie: false });
    await autre.ecrire(T, '33612345678', ACTION, { workflowId: WF, nodeId: 'n2' });
    expect(autre.enfiles).toEqual([]);
    expect(autre.journal[0]!.erreur).toMatch(/pas choisie dans cet espace/);
    expect(JSON.stringify([hors.journal, autre.journal])).not.toContain('33612345678');
  });

  it('un contact supprimé pendant le parcours : rien à écrire, rien à dire', async () => {
    const m = monter({ contact: null });
    await m.ecrire(T, '33612345678', ACTION, { workflowId: WF, nodeId: 'n2' });
    expect([m.enfiles, m.journal]).toEqual([[], []]);
  });
});
