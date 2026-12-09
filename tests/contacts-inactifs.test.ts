import { describe, it, expect } from 'vitest';
import { purgerLesContactsInactifs, type DepsContactsInactifs } from '../src/crm/contacts-inactifs';
import type { InactifsPurges } from '../src/crm/contact-store.pg';

/**
 * LE BALAYAGE DES CONTACTS SANS MESSAGE DEPUIS X JOURS (2026-12-07) : espace par espace, des lots enchaînés tant qu'ils
 * sont pleins, dans un budget ; la suite après chaque lot qui a purgé ; un espace en échec n'arrête pas les autres, et le
 * premier échec remonte à la tâche. Le choix des fiches, lui, est prouvé sur le vrai `pg`
 * (`tests/integration/contacts-inactifs.integration.test.ts`).
 */
const lot = (n: number, jours = 30): InactifsPurges => ({
  ids: Array.from({ length: n }, (_, i) => `c${i}`), listeAgent: [], jours: n > 0 ? jours : null, effacement: n > 0 ? 'eff-1' : null,
});

function deps(lots: Record<string, Array<InactifsPurges | Error>>, o: { apresLeve?: boolean } = {}) {
  const purges: string[] = [];
  const suites: Array<{ tenant: string; n: number; jours: number | null }> = [];
  const d: DepsContactsInactifs = {
    espaces: async () => Object.keys(lots),
    purger: async (tenant, max) => {
      expect(max).toBe(3);
      purges.push(tenant);
      const suivant = lots[tenant]!.shift() ?? lot(0);
      if (suivant instanceof Error) throw suivant;
      return suivant;
    },
    apres: async (tenant, fait) => {
      suites.push({ tenant, n: fait.ids.length, jours: fait.jours });
      if (o.apresLeve) throw new Error('Meta en panne');
    },
  };
  return { d, purges, suites };
}

describe('le balayage des contacts sans message', () => {
  it('enchaîne les lots d’un espace tant qu’ils sont pleins, puis passe au suivant ; la suite après chaque lot non vide', async () => {
    const { d, purges, suites } = deps({ t1: [lot(3), lot(3), lot(1)], t2: [lot(0)], t3: [lot(2, 7)] });
    expect(await purgerLesContactsInactifs(d, { taille: 3, budgetMs: 60_000 })).toBe(9);
    expect(purges).toEqual(['t1', 't1', 't1', 't2', 't3']);
    expect(suites).toEqual([
      { tenant: 't1', n: 3, jours: 30 }, { tenant: 't1', n: 3, jours: 30 }, { tenant: 't1', n: 1, jours: 30 },
      { tenant: 't3', n: 2, jours: 7 },
    ]);
  });

  it('🔴 un espace en échec n’arrête pas les autres ; le premier échec remonte à la tâche, une fois tous passés', async () => {
    const { d, purges } = deps({ t1: [new Error('verrou')], t2: [lot(1)], t3: [lot(3), new Error('deuxième')] });
    await expect(purgerLesContactsInactifs(d, { taille: 3, budgetMs: 60_000 })).rejects.toThrow('verrou');
    expect(purges).toEqual(['t1', 't2', 't3', 't3']);
  });

  it('🔴 une suite en échec (Meta, trace) ne fait pas échouer la purge, déjà faite', async () => {
    const { d, suites } = deps({ t1: [lot(3), lot(2)] }, { apresLeve: true });
    expect(await purgerLesContactsInactifs(d, { taille: 3, budgetMs: 60_000 })).toBe(5);
    expect(suites).toHaveLength(2);
  });

  it('le budget arrête la passe entre deux lots, et avant l’espace suivant', async () => {
    let t = 0;
    const { d, purges } = deps({ t1: [lot(3), lot(3), lot(3)], t2: [lot(1)] });
    const passe = purgerLesContactsInactifs({ ...d, purger: async (tenant, max) => { t += 40; return d.purger(tenant, max); } },
      { taille: 3, budgetMs: 100, maintenant: () => t });
    expect(await passe).toBe(9);
    expect(purges).toEqual(['t1', 't1', 't1']);
  });
});
