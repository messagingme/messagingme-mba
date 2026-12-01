import { describe, it, expect } from 'vitest';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import type { AutonomieTombee } from '../src/agent/catalog';
import type { VueScenario } from '../src/workflow/scenarios-api';
import { TENANT, depsScenarios, recette } from './aide/scenarios-api';

/**
 * 🔴 UN SCÉNARIO QUE CLAUDE PUBLIE N'A ÉTÉ VU PAR PERSONNE (B10, livraison 7g-3, relecture, décision du 2026-12-01) : les
 * outils d'agent qui le visent (un bloc, un lancement, une étape d'un enchaînement) et qui agissaient seuls perdent leur
 * autonomie dans la même opération, comme quand Claude recible un outil ; le résultat de `update_scenario` les nomme. Le
 * SQL qui les trouve (`PgToolCatalog.retirerAutonomieVisant`) est prouvé en intégration ; ici, quand il est appelé.
 */
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;
const MOI = { userId: 'u1', autorisationId: 'aut-1' };
const SAV = '00000000-0000-4000-8000-0000000000a2';
const autre = () => recette({ template: { nom: 'relance', langue: 'fr' }, boutons: [{ texte: 'Oui', suite: { humain: {} } }, { texte: 'Non', suite: { humain: {} } }] });

function monter(tombees: AutonomieTombee[] = []) {
  const s = depsScenarios();
  const retraits: string[] = [];
  const bibliothequeOutils = {
    retirerAutonomieVisant: async (t: string, id: string) => { retraits.push(`${t}:${id}`); return tombees; },
  };
  return { ...s, retraits, deps: { scenariosApi: s.d, bibliothequeOutils } as unknown as DepsMcp };
}

describe('update_scenario : la publication retire l’autonomie des outils d’agent qui visent le scénario', () => {
  it('🔴 publié : le retrait est demandé pour CE scénario, après l’écriture, et le résultat nomme chaque outil et son agent', async () => {
    const { deps, retraits } = monter([{ agentId: SAV, label: 'SAV', outil: 'envoyer_relance' }]);
    const cree = await outil('create_scenario').executer(deps, TENANT, recette(), MOI) as VueScenario;
    // Créer un scénario neuf : aucun outil ne peut le viser encore.
    expect(retraits).toEqual([]);
    const maj = await outil('update_scenario').executer(deps, TENANT, { scenario: cree.id, ...autre(), empreinte: cree.empreinte }, MOI) as Record<string, any>;
    expect(retraits).toEqual([`${TENANT}:${cree.id}`]);
    expect(maj).toMatchObject({
      id: cree.id,
      autonomie_retiree: [{ agent_id: SAV, label: 'SAV', outil: 'envoyer_relance' }],
      a_savoir: expect.stringMatching(/^Personne n’a vu cette version : [\s\S]*envoyer_relance chez SAV[\s\S]*console/),
    });
    expect(maj.empreinte).not.toBe(cree.empreinte);
  });

  it('en brouillon, rien n’est publié : rien ne tombe ; un remplacement refusé non plus ; sans outil qui le vise, rien n’est dit', async () => {
    const { deps, retraits } = monter([{ agentId: SAV, label: 'SAV', outil: 'envoyer_relance' }]);
    const cree = await outil('create_scenario').executer(deps, TENANT, recette(), MOI) as VueScenario;
    const brouillon = await outil('update_scenario').executer(deps, TENANT, { scenario: cree.id, ...autre(), empreinte: cree.empreinte, brouillon: true }, MOI);
    expect(brouillon).not.toHaveProperty('autonomie_retiree');
    await expect(outil('update_scenario').executer(deps, TENANT, { scenario: cree.id, ...autre(), empreinte: 'perimee' }, MOI)).rejects.toThrow();
    expect(retraits).toEqual([]);
    const vide = monter();
    const c2 = await outil('create_scenario').executer(vide.deps, TENANT, recette(), MOI) as VueScenario;
    const m2 = await outil('update_scenario').executer(vide.deps, TENANT, { scenario: c2.id, ...autre(), empreinte: c2.empreinte }, MOI);
    expect(vide.retraits).toEqual([`${TENANT}:${c2.id}`]);
    expect(m2).not.toHaveProperty('autonomie_retiree');
    expect(m2).not.toHaveProperty('a_savoir');
  });

  it('la description dit qu’un outil d’agent peut lancer un scénario publié, et que la publication retire son autonomie', () => {
    for (const nom of ['create_scenario', 'update_scenario']) {
      expect(outil(nom).description, nom).toMatch(/an AI agent tool that targets it[\s\S]*withdraws the autonomy/);
    }
  });
});
