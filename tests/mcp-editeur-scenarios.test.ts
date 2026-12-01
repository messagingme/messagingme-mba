import { describe, it, expect } from 'vitest';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import type { ScenariosDep, WorkflowRouteDeps } from '../src/http/workflows';
import type { Programmation, WorkflowRow } from '../src/workflow/store.pg';
import type { WorkflowGraph } from '../src/workflow/graph';
import type { AuditSink } from '../src/audit/journal';
import { modelesDeBlocInertes } from './routes-inertes';
import { CSM, T, bloc, graphe } from './mise-en-ligne-fixtures';

/**
 * L'ÉDITEUR DE SCÉNARIO DEPUIS CLAUDE (lot 1 du CSM virtuel, B10, livraison 7e-1) : dupliquer un scénario (la copie naît
 * brouillon, faite de ce que l'auteur voit), éprouver une Fonction JS dans le bac à sable du parcours, lire l'état des
 * modèles que nomme le brouillon et la publication programmée, l'annuler. Par les MÊMES fonctions que l'éditeur ; un
 * scénario se désigne comme pour les autres outils de scénario, du Builder seulement.
 */
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;
const S1 = '11111111-aaaa-4aaa-8aaa-111111111111';
const AILLEURS = '22222222-bbbb-4bbb-8bbb-222222222222';
const EN_LIGNE: WorkflowGraph = graphe(bloc('a', 'Bonjour'));
const BROUILLON: WorkflowGraph = graphe(bloc('a', 'Bonjour'), bloc('b', 'Votre besoin ?'));
const PROGRAMMATION: Programmation = { le: '2026-12-01T09:00:00.000Z', graphe: BROUILLON, par: null } as unknown as Programmation;

function ligne(o: Partial<WorkflowRow> & { id: string; name: string }): WorkflowRow {
  return {
    tenantId: T, code: null, graph: EN_LIGNE, draftGraph: null, publishedAt: '2026-11-25T09:00:00.000Z',
    createdAt: '2026-11-25T09:00:00.000Z', updatedAt: '2026-11-25T09:00:00.000Z', rayon: 'general', ...o,
  } as WorkflowRow;
}

function monter() {
  const lignes = new Map<string, WorkflowRow>([[S1, ligne({ id: S1, name: 'Qualification', draftGraph: BROUILLON })]]);
  const inseres: Array<{ name: string; graph: WorkflowGraph; rayon: string }> = [];
  const journal: Array<{ userId: string | null; action: string; id: string }> = [];
  // Le magasin, comme le vrai, annule ce qu'on lui nomme, sans juger du rayon : un scénario Shopify, ou S1 dans un autre
  // espace, ont aussi leur programmation. Seule la garde de l'outil (le Builder de l'espace) les tient hors de portée.
  const programmations = new Map<string, Programmation>([[`${T}:${S1}`, PROGRAMMATION], [`${T}:${AILLEURS}`, PROGRAMMATION], [`t2:${S1}`, PROGRAMMATION]]);
  const annulations: Array<{ id: string; tenant: string; le: string | null }> = [];
  const plafond = { accepte: true, attenteMs: 0 };
  const scenarios = {
    getById: async (id: string, tenant: string) => (tenant === T ? structuredClone(lignes.get(id) ?? null) : null),
    list: async (tenant: string) => (tenant === T ? [...lignes.values()] : []),
    insert: async (_tenant: string, name: string, graph: WorkflowGraph, rayon: string) => {
      inseres.push({ name, graph, rayon });
      const id = `33333333-cccc-4ccc-8ccc-${String(inseres.length).padStart(12, '0')}`;
      lignes.set(id, ligne({ id, name, graph: { nodes: [], edges: [] }, draftGraph: graph }));
      return { id };
    },
    publicationProgrammee: async (id: string, tenant: string) => programmations.get(`${tenant}:${id}`) ?? null,
    annulerProgrammation: async (id: string, tenant: string, le: string | null) => {
      annulations.push({ id, tenant, le });
      return programmations.delete(`${tenant}:${id}`);
    },
    lanceursDuScenario: async () => [{ type: 'campagne', nom: 'Relance' }],
  } as unknown as ScenariosDep;
  const audit: AuditSink = async (_t, qui, action, cible) => { journal.push({ userId: qui.userId, action, id: cible.id }); };
  const editeur = {
    scenarios, tenantCode: async () => 'by5p57', audit, declareTags: async () => {}, getDisplayPhoneNumber: async () => null,
    publicites: { publicitesQuiUtilisent: async () => [] },
    modelesDeBloc: {
      ...modelesDeBlocInertes,
      publication: {
        ...modelesDeBlocInertes.publication,
        lignes: {
          ...modelesDeBlocInertes.publication.lignes,
          desModeles: async () => [
            { modele: 'accueil_1', langue: 'fr', etat: 'approuve', raison: null, creeLe: '2026-11-25T09:00:00.000Z' },
            { modele: 'relance_2', langue: 'fr', etat: 'en_attente', raison: null, creeLe: '2026-11-30T09:00:00.000Z' },
          ],
        },
      },
    },
  } as unknown as WorkflowRouteDeps;
  // Le Builder de l'espace, par identifiant ou par code, comme `lireParApi` ; jamais un autre espace ni un autre rayon.
  const scenariosApi = {
    scenarios: {
      lireParApi: async (tenant: string, ref: string) => {
        const l = tenant === T ? lignes.get(ref) ?? [...lignes.values()].find((x) => x.code === ref) : undefined;
        return l && l.rayon === 'general' ? { ...l, origine: 'console' } : null;
      },
    },
  };
  const deps = { editeurScenarios: editeur, scenariosApi, couteux: { consommer: async () => ({ ...plafond }) } } as unknown as DepsMcp;
  return { deps, lignes, inseres, journal, annulations, plafond, programmee: () => programmations.get(`${T}:${S1}`) ?? null };
}

describe('l’éditeur de scénario depuis Claude (CSM, B10, livraison 7e-1)', () => {
  it('🔴 une copie naît brouillon, faite de ce que l’auteur voit, sous un nom libre, avec des codes de bloc neufs', async () => {
    const { deps, inseres, lignes } = monter();
    // Des codes de la forme valide : sans le retrait de l'éditeur, `mintNodeCodes` les garderait tels quels.
    const anciens = ['nod_by5p57_01M88XCXNDHGDRZTJWEM29F87K', 'nod_by5p57_01M88XCXNDK6CMHX9C3ZG34SQ1'];
    lignes.get(S1)!.draftGraph = { ...BROUILLON, nodes: BROUILLON.nodes.map((n, i) => ({ ...n, data: { ...n.data, code: anciens[i] } })) };
    const r = await outil('duplicate_scenario').executer(deps, T, { scenario: S1 }, CSM) as { id: string; name: string };
    // 🔴 Relecture de la 7g-8 : la copie naît en brouillon, et son lien d'essai ne fait partir ni e-mail ni appel.
    expect(outil('duplicate_scenario').description).toContain('without its emails and API calls (they run only once published)');
    expect(r.name).toBe('Qualification (copie)');
    expect(inseres[0]!.rayon).toBe('general');
    expect(inseres[0]!.graph.nodes.map((n) => n.id)).toEqual(['a', 'b']);
    // 🔴 Les codes publics sont re-mintés : la copie ne partage pas les identifiants de l'original.
    expect(inseres[0]!.graph.nodes.every((n) => typeof n.data.code === 'string' && !anciens.includes(n.data.code))).toBe(true);
    const r2 = await outil('duplicate_scenario').executer(deps, T, { scenario: S1 }, CSM) as { name: string };
    expect(r2.name).toBe('Qualification (copie 2)');
  });

  it('un scénario se désigne aussi par son code scn_, comme pour les autres outils de scénario', async () => {
    const { deps, lignes, inseres, annulations } = monter();
    const CODE = 'scn_by5p57_01M88XCXP5Q6PJ4X8E90EZTDD9';
    lignes.get(S1)!.code = CODE;
    expect(await outil('duplicate_scenario').executer(deps, T, { scenario: CODE }, CSM)).toMatchObject({ name: 'Qualification (copie)' });
    expect(inseres).toHaveLength(1);
    expect(await outil('get_scenario_templates').executer(deps, T, { scenario: CODE }, null)).toMatchObject({ scenario: S1 });
    expect(await outil('cancel_scheduled_publication').executer(deps, T, { scenario: CODE }, CSM)).toEqual({ scenario: S1, annulee: true });
    expect(annulations).toEqual([{ id: S1, tenant: T, le: null }]);
  });

  it('🔴 une écriture exige une personne ; un scénario d’un autre espace, d’un autre rayon ou inconnu n’existe pas ici', async () => {
    const { deps, lignes, inseres, annulations } = monter();
    await expect(outil('duplicate_scenario').executer(deps, T, { scenario: S1 }, null)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(outil('cancel_scheduled_publication').executer(deps, T, { scenario: S1 }, null)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(outil('test_js_function').executer(deps, T, { code: 'return 1;' }, null)).rejects.toMatchObject({ code: 'forbidden' });
    lignes.set(AILLEURS, ligne({ id: AILLEURS, name: 'Shopify', rayon: 'shopify' } as Partial<WorkflowRow> & { id: string; name: string }));
    for (const [espace, scenario] of [['t2', S1], [T, AILLEURS], [T, 'inconnu']] as const) {
      for (const nom of ['duplicate_scenario', 'get_scenario_templates', 'cancel_scheduled_publication']) {
        await expect(outil(nom).executer(deps, espace, { scenario }, CSM), `${nom} ${espace} ${scenario}`).rejects.toMatchObject({ code: 'not_found' });
      }
    }
    expect(inseres).toEqual([]);
    // 🔴 Le magasin n'a pas été appelé : la programmation d'un scénario Shopify, ou d'un autre espace, est restée.
    expect(annulations).toEqual([]);
  });

  it('une Fonction JS tourne dans le bac à sable du parcours : sa valeur, son nom de champ, son erreur ; rien ne s’écrit', async () => {
    const { deps } = monter();
    const essai = (args: Record<string, unknown>) => outil('test_js_function').executer(deps, T, args, CSM);
    expect(await essai({ code: 'return valeur.toUpperCase();', value: 'paris' })).toEqual({ ok: true, valeur: 'PARIS' });
    expect(await essai({ code: 'return ville + "!";', value: 'lyon', source_field: 'ville' })).toEqual({ ok: true, valeur: 'lyon!' });
    expect(await essai({ code: 'return valeur.length;' })).toEqual({ ok: true, valeur: '0' });
    expect(await essai({ code: 'throw new Error("non");', value: 'x' })).toMatchObject({ ok: false, valeur: '', erreur: expect.stringContaining('non') });
    await expect(essai({ code: 'x'.repeat(4001) })).rejects.toMatchObject({ code: 'invalid_args' });
  });

  it('🔴 un essai de Fonction JS passe sous le plafond des opérations coûteuses ; sa valeur est bornée, jamais coupée en silence', async () => {
    const { deps, plafond } = monter();
    const essai = (args: Record<string, unknown>) => outil('test_js_function').executer(deps, T, args, CSM);
    const long = await essai({ code: 'return "x".repeat(20000);' }) as { ok: boolean; valeur: string; tronque?: boolean };
    expect(long).toMatchObject({ ok: true, tronque: true });
    expect(long.valeur).toHaveLength(10_000);
    expect(await essai({ code: 'return "court";' })).toEqual({ ok: true, valeur: 'court' });
    plafond.accepte = false;
    plafond.attenteMs = 30_000;
    await expect(essai({ code: 'return 1;' })).rejects.toMatchObject({ code: 'rate_limited' });
  });

  it('l’état des modèles que nomme le brouillon, et la publication programmée, ses modèles en attente et ses campagnes', async () => {
    const { deps } = monter();
    const r = await outil('get_scenario_templates').executer(deps, T, { scenario: S1 }, null);
    expect(r).toEqual({
      scenario: S1,
      templates: [
        { name: 'accueil_1', language: 'fr', state: 'approuve', reason: null, created_at: '2026-11-25T09:00:00.000Z' },
        { name: 'relance_2', language: 'fr', state: 'en_attente', reason: null, created_at: '2026-11-30T09:00:00.000Z' },
      ],
      scheduled_publication: {
        at: '2026-12-01T09:00:00.000Z',
        waiting_for: [{ name: 'relance_2', language: 'fr', state: 'en_attente', reason: null }],
        campaigns: [],
      },
    });
  });

  it('🔴 annuler une publication programmée : sans condition de date, au journal au nom de la personne ; sans programmation, un refus', async () => {
    const { deps, journal, annulations, programmee } = monter();
    expect(await outil('cancel_scheduled_publication').executer(deps, T, { scenario: S1 }, CSM)).toEqual({ scenario: S1, annulee: true });
    expect(annulations).toEqual([{ id: S1, tenant: T, le: null }]);
    expect(programmee()).toBeNull();
    expect(journal).toEqual([{ userId: CSM.userId, action: 'workflow.programmation_annulee', id: S1 }]);
    await expect(outil('cancel_scheduled_publication').executer(deps, T, { scenario: S1 }, CSM))
      .rejects.toMatchObject({ code: 'not_found', message: 'aucune mise en ligne programmée' });
    expect(journal).toHaveLength(1);
  });
});
