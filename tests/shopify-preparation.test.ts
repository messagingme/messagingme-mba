import { describe, it, expect } from 'vitest';
import { suppressionDesModeles } from '../src/shopify/preparation';

/**
 * LA SUPPRESSION D'UN TEMPLATE CHEZ META, telle que le worker la lie au ménage différé (`src/shopify/preparation.ts`). Le
 * ménage lui-même, programmé puis relu, est dans `tests/shopify-menage.test.ts`.
 */

const T = 't1';

describe('la suppression liée par le câblage', () => {
  function monterSuppression(o: { campagnes?: number; succes?: boolean; panne?: boolean } = {}) {
    const journal = { removes: [] as string[], indices: [] as string[] };
    const deps = {
      repo: {
        getTenantWabaId: async () => 'waba-1',
        listActiveCampaignsForTemplate: async () => Array.from({ length: o.campagnes ?? 0 }, (_v, i) => ({ id: `c${i}`, name: 'Shopify', status: 'running' as const, templateLanguage: 'fr' })),
      },
      meta: {
        templateClientForTenant: async () => ({
          remove: async (_waba: string, nom: string) => {
            if (o.panne) throw new Error('Graph indisponible');
            journal.removes.push(nom);
            return { success: o.succes ?? true };
          },
        }),
      },
      indices: { removeByName: async (_t: string, nom: string) => { journal.indices.push(nom); } },
    } as unknown as Parameters<typeof suppressionDesModeles>[0];
    return { supprimer: suppressionDesModeles(deps), journal };
  }

  it('🔴 elle passe par la garde des campagnes actives : une campagne s’en sert, Meta n’est pas appelé', async () => {
    const { supprimer, journal } = monterSuppression({ campagnes: 1 });
    expect(await supprimer(T, 'm')).toMatchObject({ ok: false });
    expect(journal.removes).toEqual([]);
  });

  it('un succès, un refus de Meta, une panne', async () => {
    const ok = monterSuppression();
    expect(await ok.supprimer(T, 'm')).toEqual({ ok: true });
    expect(ok.journal.indices).toEqual(['m']);
    expect(await monterSuppression({ succes: false }).supprimer(T, 'm')).toMatchObject({ ok: false });
    expect(await monterSuppression({ panne: true }).supprimer(T, 'm')).toEqual({ ok: false, message: 'Graph indisponible' });
  });
});
