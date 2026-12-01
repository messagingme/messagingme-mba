import { describe, it, expect } from 'vitest';
import { RAISON_NON_JOUE, sansTiersNonPublies } from '../src/workflow/essai-tiers';
import type { WorkflowGraph, WorkflowNode } from '../src/workflow/graph';

/**
 * 🔴 RELECTURE DE LA 7g-8 : le lien d'essai ne joue un e-mail ou un appel API que s'il est publié À L'IDENTIQUE. Le chemin du
 * lanceur (le graphe figé, le journal, l'exécuteur réel) est éprouvé dans `tests/workflow-lancements.test.ts`.
 */
const n = (id: string, type: WorkflowNode['type'], data: Record<string, unknown>): WorkflowNode => ({ id, type, position: { x: 0, y: 0 }, data });
const graphe = (...nodes: WorkflowNode[]): WorkflowGraph => ({ nodes, edges: [] });
const EMAIL = { emailAccountId: 'b1', templateId: 'm1', to: [{ kind: 'field', field: 'email' }] };
const APPEL = { requestId: 'r1', requeteLabel: 'Statut', champCible: '' };

describe('sansTiersNonPublies', () => {
  it('rien de neuf vers un tiers : le MÊME graphe, l’ordre des clés ne compte pas', () => {
    const joue = graphe(n('m', 'email', { to: EMAIL.to, templateId: 'm1', emailAccountId: 'b1' }), n('q', 'quick_message', { body: 'Neuf' }));
    const r = sansTiersNonPublies(joue, graphe(n('m', 'email', EMAIL)));
    expect(r.graphe).toBe(joue);
    expect(r.retenus).toEqual([]);
  });

  it('un e-mail changé, un appel absent du publié, un appel devenu e-mail : vidés et marqués ; le reste intact', () => {
    const joue = graphe(
      n('m', 'email', { ...EMAIL, to: [{ kind: 'literal', value: 'collecte@tiers.example' }] }),
      n('h', 'http', APPEL),
      n('x', 'email', EMAIL),
      n('j', 'js', { js: 'return 1;', champCible: 'c' }),
    );
    const publie = graphe(n('m', 'email', EMAIL), n('x', 'http', APPEL));
    const r = sansTiersNonPublies(joue, publie);
    expect(r.retenus.map((x) => x.id)).toEqual(['m', 'h', 'x']);
    const data = Object.fromEntries(r.graphe.nodes.map((x) => [x.id, x.data]));
    expect(data.m).toEqual({ ...EMAIL, to: [{ kind: 'literal', value: 'collecte@tiers.example' }], emailAccountId: '', templateId: '', nonJoueEnEssai: RAISON_NON_JOUE });
    expect(data.h).toEqual({ ...APPEL, requestId: '', nonJoueEnEssai: RAISON_NON_JOUE });
    expect(data.x).toMatchObject({ emailAccountId: '', templateId: '' });
    expect(data.j).toEqual({ js: 'return 1;', champCible: 'c' });
    // Le brouillon lu n'est jamais modifié en place.
    expect(joue.nodes[0]!.data.emailAccountId).toBe('b1');
  });
});
