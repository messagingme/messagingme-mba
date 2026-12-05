import { describe, it, expect } from 'vitest';
import { compilerRecette, decompilerGraphe, type ReferencesResolues } from '../src/workflow/recette-graphe';
import { lireRecette, referencesDe, sousEtapes, type Etape } from '../src/workflow/recette';
import { parseGraph, type WorkflowGraph } from '../src/workflow/graph';

/**
 * LE BLOC « ENVOYER AU MBA » DANS LA RECETTE DE CLAUDE ET DE L'API (lot 7 du CSM virtuel, livraison 7.5, plan
 * `docs/superpowers/plans/2026-12-04-csm-lot7-agent-meta.md`). `{ "vers_mba": {} }` pose le bloc `vers_mba` de la palette,
 * sans réglage et sans sortie, terminal comme `humain` ; la recette le relit tel quel, et refuse un tel bloc suivi d'une
 * suite (la console n'en pose pas) ou une forme qui porterait un réglage.
 */
const refs = (): ReferencesResolues => ({
  templates: new Map(), agents: new Map(), champs: new Set(), champsJson: new Set(), formulaires: new Map(),
  boitesEmail: new Set(), modelesEmail: new Set(), appels: new Map(),
});
const VERS_MBA: Etape = { vers_mba: {} };
const parcours: Etape = {
  message: { texte: 'Une question sur votre commande ?' },
  reponses: [{ texte: 'Oui', suite: VERS_MBA }, { texte: 'Un conseiller', suite: { humain: {} } }],
  autre_reponse: VERS_MBA,
};
const compile = (e: Etape): WorkflowGraph => {
  const c = compilerRecette(e, refs(), null);
  if (!c.ok) throw new Error(`compilation refusée : ${c.message}`);
  return c.valeur;
};

describe('la recette et le bloc « Envoyer au MBA »', () => {
  it('🔴 la recette pose le bloc de la palette, sans réglage ni sortie, et le relit tel quel', () => {
    const g = compile(parcours);
    const blocs = g.nodes.filter((n) => n.type === 'vers_mba');
    expect(blocs).toHaveLength(2);
    for (const b of blocs) expect(Object.keys(b.data).filter((k) => k !== 'code')).toEqual([]);
    expect(g.edges.filter((a) => blocs.some((b) => b.id === a.source))).toEqual([]);
    expect(parseGraph(g)).not.toBeNull();
    const relue = decompilerGraphe(g);
    expect(relue.ok && relue.valeur).toEqual(parcours);
  });

  it('🔴 la lecture : un objet vide et rien d’autre, terminal (aucune suite), sans rien à aller lire dans l’espace', () => {
    const lire = (suite: unknown) => lireRecette({ nom: 'Essai', entree: { message: { texte: 'Bonjour' }, reponses: [{ texte: 'Ok', suite }] } });
    const ok = lire({ vers_mba: {} });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(referencesDe(ok.valeur.entree)).toMatchObject({ templates: [], agents: [], champs: [], membres: [], groupes: [] });
      const etape = ok.valeur.entree as Extract<Etape, { reponses?: unknown }>;
      expect(sousEtapes((etape as { reponses: Array<{ suite: Etape }> }).reponses[0]!.suite)).toEqual([]);
    }
    expect(lire({ vers_mba: { agent: 'x' } })).toMatchObject({ ok: false });
    expect(lire({ vers_mba: true })).toMatchObject({ ok: false });
    expect(lire({ vers_mba: {}, suite: { humain: {} } })).toMatchObject({ ok: false });
    expect(lire({ vers_mba: {}, humain: {} })).toMatchObject({ ok: false });
  });

  it('un bloc « Envoyer au MBA » de la console suivi d’une suite reste à l’éditeur ; ce qu’elle range dans ses données ne compte pas', () => {
    const g = compile(parcours);
    const vers = g.nodes.find((n) => n.type === 'vers_mba')!;
    const libelle = { ...g, nodes: g.nodes.map((n) => (n.id === vers.id ? { ...n, data: { ...n.data, label: 'Envoyer au MBA' } } : n)) };
    expect(decompilerGraphe(libelle)).toMatchObject({ ok: true });
    const suivi = { ...g, edges: [...g.edges, { id: 'x', source: vers.id, target: g.nodes.find((n) => n.type === 'inbox')!.id }] };
    expect(decompilerGraphe(suivi)).toMatchObject({ ok: false, code: 'scenario_not_describable' });
  });

});
