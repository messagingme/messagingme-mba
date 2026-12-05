import { describe, it, expect } from 'vitest';
import { compilerRecette, decompilerGraphe, type ReferencesResolues } from '../src/workflow/recette-graphe';
import { lireRecette, referencesDe, type Etape } from '../src/workflow/recette';
import type { WorkflowGraph } from '../src/workflow/graph';
import { actionOf } from '../src/workflow/engine';
import { creerScenario } from '../src/workflow/scenarios-api';
import { depsScenarios, SHEET_CHOISIE, TENANT } from './aide/scenarios-api';

/**
 * LA RECETTE APPREND L'ÉCRITURE DANS GOOGLE SHEETS (intégration Google Sheets, tâche 8 du plan
 * `2026-12-04-integration-google-sheets.md`) : Claude écrit l'opération `ecrire_sheet` d'une Action, elle se compile dans
 * la forme exacte du panneau (`actionKind: 'google_sheets'`, `web/lib/partage/action-sheets.ts`), le moteur la lit, et un
 * scénario de la console qui la porte se décrit. Seule une Sheet choisie dans l'espace se vise, en Pro et au-delà.
 */
const AUTRE = '1ZzZzZzZzZzZzZzZzZzZzZzZzZzZzZzZzZzZz';
const humain: Etape = { humain: {} };

const refs = (): ReferencesResolues => ({
  templates: new Map(), agents: new Map(), formulaires: new Map(),
  champs: new Set(['prenom', 'nom_de_famille', 'formation_souhaitee', 'reponse_api']),
  champsJson: new Set(['reponse_api']),
  boitesEmail: new Set(), modelesEmail: new Set(), appels: new Map(),
  sheets: new Map([[SHEET_CHOISIE, 'Suivi des leads']]),
});

const ecriture = (over: Record<string, unknown> = {}) => ({
  sheet: SHEET_CHOISIE, onglet: 'Sans réponse', colonne_telephone: 'Téléphone',
  colonnes: [
    { entete: 'Prénom', champ: 'prenom' },
    { entete: 'Résumé', valeur_calculee: 'resume' },
    { entete: 'Source', texte: 'WhatsApp' },
  ],
  ...over,
});
const action = (e: Record<string, unknown> = ecriture()): Etape => ({ message: { texte: 'Bonjour' }, suite: { action: [{ ecrire_sheet: e }], suite: humain } } as unknown as Etape);
const lue = (entree: unknown) => lireRecette({ nom: 'x', entree });
const compile = (e: Etape): WorkflowGraph => {
  const r = compilerRecette(e, refs(), null);
  if (!r.ok) throw new Error(`compilation refusée : ${r.message}`);
  return r.valeur;
};
const refusDe = (e: Etape) => {
  const r = compilerRecette(e, refs(), null);
  if (r.ok) throw new Error('attendu : un refus');
  return r;
};

describe('la recette : ecrire_sheet', () => {
  it('🔴 se lit dans sa forme rendue : le mode par défaut, sans les colonnes de repérage ni un en-tête en double', () => {
    const r = lue(action(ecriture({
      colonne_espace: 'Campus',
      colonnes: [
        { entete: 'Téléphone', valeur_calculee: 'telephone' },
        { entete: 'Campus', texte: 'x' },
        { entete: 'Prénom', champ: 'prenom' },
        { entete: 'Prénom', champ: 'nom_de_famille' },
      ],
    })));
    if (!r.ok) throw new Error(r.message);
    const e = r.valeur.entree as { suite: { action: unknown[] } };
    expect(e.suite.action).toEqual([{
      ecrire_sheet: {
        sheet: SHEET_CHOISIE, onglet: 'Sans réponse', mode: 'mettre_a_jour_ou_ajouter', colonne_telephone: 'Téléphone',
        colonne_espace: 'Campus', colonnes: [{ entete: 'Prénom', champ: 'prenom' }],
      },
    }]);
    expect(referencesDe(r.valeur.entree)).toMatchObject({ sheets: [SHEET_CHOISIE], champs: ['prenom'] });
  });

  it('refuse à la lecture un identifiant de Sheet mal formé, une valeur calculée inconnue, une clé de trop', () => {
    for (const mauvais of [
      ecriture({ sheet: 'court' }),
      ecriture({ colonnes: [{ entete: 'A', valeur_calculee: 'age' }] }),
      ecriture({ colonnes: [{ entete: 'A', champ: 'prenom', texte: 'x' }] }),
      ecriture({ couleur: 'vert' }),
      ecriture({ colonnes: [] }),
    ]) {
      const r = lue(action(mauvais));
      expect(r.ok, JSON.stringify(mauvais)).toBe(false);
    }
  });

  it('🔴 se compile dans la forme du panneau, que le moteur lit', () => {
    const g = compile(action(ecriture({ mode: 'ajouter', colonne_espace: 'Campus' })));
    const n = g.nodes.find((x) => x.type === 'action')!;
    expect(n.data).toMatchObject({
      actionKind: 'google_sheets', spreadsheetId: SHEET_CHOISIE, spreadsheetNom: 'Suivi des leads', onglet: 'Sans réponse',
      mode: 'ajouter', colonneTelephone: 'Téléphone', colonneEspace: 'Campus',
      colonnes: [
        { entete: 'Prénom', source: { type: 'champ', cle: 'prenom' } },
        { entete: 'Résumé', source: { type: 'calcul', valeur: 'resume' } },
        { entete: 'Source', source: { type: 'texte', valeur: 'WhatsApp' } },
      ],
    });
    expect(actionOf(n)).toMatchObject({ kind: 'googleSheets', spreadsheetId: SHEET_CHOISIE, onglet: 'Sans réponse', mode: 'ajouter' });
  });

  it('🔴 une Sheet qui n’est pas choisie dans l’espace est refusée, comme un champ inconnu ou un champ JSON', () => {
    expect(refusDe(action(ecriture({ sheet: AUTRE })))).toMatchObject({
      code: 'unsendable_target', chemin: 'entree.suite.action[0].ecrire_sheet.sheet', message: expect.stringMatching(/get_google_sheets_state/),
    });
    expect(refusDe(action(ecriture({ colonnes: [{ entete: 'A', champ: 'inconnu' }] })))).toMatchObject({
      code: 'field_unknown', chemin: 'entree.suite.action[0].ecrire_sheet.colonnes[0].champ',
    });
    expect(refusDe(action(ecriture({ colonnes: [{ entete: 'A', champ: 'reponse_api' }] })))).toMatchObject({ code: 'invalid_body' });
  });

  it('une écriture sans autre colonne que le repérage est refusée : le moteur n’aurait rien d’autre à écrire', () => {
    const r = lue(action(ecriture({ colonnes: [{ entete: 'Téléphone', valeur_calculee: 'telephone' }] })));
    if (!r.ok) throw new Error(r.message);
    const c = compilerRecette(r.valeur.entree, refs(), null);
    expect(c).toMatchObject({ ok: false, code: 'invalid_body', chemin: 'entree.suite.action[0].ecrire_sheet.colonnes' });
  });

  it('🔴 un scénario qui l’écrit se décrit à l’identique (la relecture redonne la recette lue)', () => {
    const r = lue(action(ecriture({ colonne_espace: 'Campus', mode: 'mettre_a_jour' })));
    if (!r.ok) throw new Error(r.message);
    expect(decompilerGraphe(compile(r.valeur.entree))).toEqual({ ok: true, valeur: r.valeur.entree });
  });
});

describe('l’API des scénarios : ecrire_sheet', () => {
  it('🔴 lit les Sheets de l’espace seulement quand une Action en nomme une, et recopie son nom', async () => {
    const sans = depsScenarios();
    await creerScenario(sans.d, TENANT, { nom: 'Sans Sheet', entree: humain }, 'api');
    expect(sans.sheetsGoogle).not.toHaveBeenCalled();
    const avec = depsScenarios();
    const r = await creerScenario(avec.d, TENANT, { nom: 'Suivi', entree: action() }, 'api');
    expect(r.ok).toBe(true);
    expect(avec.sheetsGoogle).toHaveBeenCalledTimes(1);
    // Écrite par Claude, elle publie sans brouillon : elle ne vise qu'une Sheet qu'un admin a choisie dans la console.
    expect((await creerScenario(depsScenarios().d, TENANT, { nom: 'Suivi', entree: action() }, 'mcp')).ok).toBe(true);
  });

  it('🔴 hors de l’offre qui porte la console, une recette qui écrit dans une Sheet est refusée', async () => {
    const m = depsScenarios({ offres: { offreDe: async () => ({ droits: { fonctions: new Set(['scenarios']) } }) as never } });
    const r = await creerScenario(m.d, TENANT, { nom: 'Suivi', entree: action() }, 'api');
    expect(r).toMatchObject({ ok: false, code: 'plan_feature_unavailable' });
    expect(m.sheetsGoogle).not.toHaveBeenCalled();
  });
});
