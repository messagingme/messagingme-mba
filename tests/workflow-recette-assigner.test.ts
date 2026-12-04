import { describe, it, expect } from 'vitest';
import { compilerRecette, decompilerGraphe, type ReferencesResolues } from '../src/workflow/recette-graphe';
import { lireRecette, referencesDe, type Etape } from '../src/workflow/recette';
import { creerScenario } from '../src/workflow/scenarios-api';
import type { WorkflowGraph } from '../src/workflow/graph';
import { GROUPE_AFFECTE, MEMBRE_AFFECTE, TENANT, depsScenarios } from './aide/scenarios-api';

/**
 * LE BLOC « ASSIGNER À UN GROUPE/AGENT » DANS LA RECETTE DE CLAUDE ET DE L'API (2026-12-04, demande de Julien : le CSM
 * virtuel doit pouvoir monter un parcours qui confie la conversation à un groupe ou à une personne). `{ humain: { membre } }`
 * ou `{ humain: { groupe } }` posent les clés du panneau (`assigneA` et `assigneNom`, ou `groupeA` et `groupeNom`) ; la
 * recette les relit ; un identifiant inconnu de l'espace est refusé ; un groupe ne se vise qu'en Business et Entreprise.
 */
const refs = (over: Partial<ReferencesResolues> = {}): ReferencesResolues => ({
  templates: new Map(), agents: new Map(), champs: new Set(), champsJson: new Set(), formulaires: new Map(),
  boitesEmail: new Set(), modelesEmail: new Set(), appels: new Map(),
  membres: new Map([[MEMBRE_AFFECTE, 'Alice Martin']]), groupes: new Map([[GROUPE_AFFECTE, 'Sinistres']]),
  ...over,
});
const vers = (humain: Etape): Etape => ({ message: { texte: 'Un conseiller vous répond.' }, reponses: [{ texte: 'Merci', suite: humain }], autre_reponse: humain });
const compile = (e: Etape, r: ReferencesResolues = refs()): WorkflowGraph => {
  const c = compilerRecette(e, r, null);
  if (!c.ok) throw new Error(`compilation refusée : ${c.message}`);
  return c.valeur;
};
const blocsAssigner = (g: WorkflowGraph) => g.nodes.filter((n) => n.type === 'inbox').map((n) => n.data);

describe('la recette et le bloc « Assigner »', () => {
  it('🔴 un membre : le bloc porte son identifiant et son nom, comme le panneau, et la recette le relit tel quel', () => {
    const e = vers({ humain: { membre: MEMBRE_AFFECTE } });
    const g = compile(e);
    expect(blocsAssigner(g)).toEqual([{ assigneA: MEMBRE_AFFECTE, assigneNom: 'Alice Martin' }, { assigneA: MEMBRE_AFFECTE, assigneNom: 'Alice Martin' }]);
    const relue = decompilerGraphe(g);
    expect(relue.ok && relue.valeur).toEqual(e);
  });

  it('🔴 un groupe : le bloc porte le groupe et son nom, et la recette le relit tel quel', () => {
    const e = vers({ humain: { groupe: GROUPE_AFFECTE } });
    const g = compile(e);
    expect(blocsAssigner(g)[0]).toEqual({ groupeA: GROUPE_AFFECTE, groupeNom: 'Sinistres' });
    const relue = decompilerGraphe(g);
    expect(relue.ok && relue.valeur).toEqual(e);
  });

  it('sans membre ni groupe : le pot commun, comme avant', () => {
    expect(blocsAssigner(compile(vers({ humain: {} })))[0]).toEqual({});
  });

  it('🔴 un identifiant que l’espace ne connaît pas est refusé, au chemin du bloc', () => {
    const membre = compilerRecette(vers({ humain: { membre: '11111111-2222-4333-8444-555555555555' } }), refs(), null);
    expect(membre).toMatchObject({ ok: false, code: 'invalid_body' });
    expect(!membre.ok && membre.message).toContain('list_members');
    const groupe = compilerRecette(vers({ humain: { groupe: '11111111-2222-4333-8444-555555555555' } }), refs(), null);
    expect(!groupe.ok && groupe.message).toContain('list_groups');
    // Sans la liste de l'espace (un appelant qui ne l'a pas lue), rien n'est posé à l'aveugle.
    expect(compilerRecette(vers({ humain: { membre: MEMBRE_AFFECTE } }), refs({ membres: undefined }), null)).toMatchObject({ ok: false });
  });

  it('🔴 la lecture : un membre OU un groupe, jamais les deux, et un identifiant au format uuid', () => {
    const lire = (humain: unknown) => lireRecette({ nom: 'Essai', entree: { message: { texte: 'Bonjour' }, reponses: [{ texte: 'Ok', suite: { humain } }] } });
    expect(lire({ membre: MEMBRE_AFFECTE, groupe: GROUPE_AFFECTE })).toMatchObject({ ok: false });
    expect(lire({ membre: 'alice' })).toMatchObject({ ok: false });
    expect(lire({ equipe: 'x' })).toMatchObject({ ok: false });
    // Un identifiant en majuscules désigne le même groupe : il est lu en minuscules, comme la base les rend.
    const majuscules = lire({ groupe: GROUPE_AFFECTE.toUpperCase() });
    expect(majuscules.ok && referencesDe(majuscules.valeur.entree).groupes).toEqual([GROUPE_AFFECTE]);
    const ok = lire({ groupe: GROUPE_AFFECTE });
    expect(ok.ok && referencesDe(ok.valeur.entree)).toMatchObject({ membres: [], groupes: [GROUPE_AFFECTE] });
  });

  it('un bloc de la console qui vise une personne ET un groupe reste à l’éditeur', () => {
    const g = compile(vers({ humain: { membre: MEMBRE_AFFECTE } }));
    const double = { ...g, nodes: g.nodes.map((n) => (n.type === 'inbox' ? { ...n, data: { ...n.data, groupeA: GROUPE_AFFECTE, groupeNom: 'Sinistres' } } : n)) };
    expect(decompilerGraphe(double)).toMatchObject({ ok: false });
  });
});

describe('l’écriture d’un scénario qui vise un groupe ou un membre', () => {
  const corps = (humain: Etape['humain' & keyof Etape] | Record<string, string>) => ({
    nom: 'Déclarer un sinistre', entree: { message: { texte: 'Un conseiller vous répond.' }, reponses: [{ texte: 'Merci', suite: { humain } }] },
  });

  it('🔴 un groupe : lu dans l’espace, posé sur le bloc ; les membres ne sont pas lus pour rien', async () => {
    const { d, membres, groupes } = depsScenarios();
    const r = await creerScenario(d, TENANT, corps({ groupe: GROUPE_AFFECTE }), 'api');
    expect(r.ok).toBe(true);
    expect(groupes).toHaveBeenCalledWith(TENANT);
    expect(membres).not.toHaveBeenCalled();
  });

  it('🔴 un groupe en Pro : refusé par l’offre, rien n’est écrit', async () => {
    const { d, store, groupes } = depsScenarios({
      offres: { offreDe: async () => ({ droits: { fonctions: new Set(['scenarios']) } }) as never },
    });
    const r = await creerScenario(d, TENANT, corps({ groupe: GROUPE_AFFECTE }), 'api');
    expect(r).toMatchObject({ ok: false, code: 'plan_feature_unavailable' });
    expect(groupes).not.toHaveBeenCalled();
    expect(store.creerPublieParApi).not.toHaveBeenCalled();
  });

  it('un membre en Pro : permis, comme dans le panneau du bloc', async () => {
    const { d } = depsScenarios({ offres: { offreDe: async () => ({ droits: { fonctions: new Set(['scenarios']) } }) as never } });
    expect((await creerScenario(d, TENANT, corps({ membre: MEMBRE_AFFECTE }), 'api')).ok).toBe(true);
  });
});
