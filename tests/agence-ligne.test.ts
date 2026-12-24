import { describe, expect, it } from 'vitest';
import { alignerLesLignes } from '../src/agences/ligne';

describe('la passe qui aligne les lignes de crédit des clients d’agence', () => {
  it('🔴 arrête ce que l’agence ne paie plus, relance ce qu’elle paie, et l’échec d’un client n’arrête pas les autres', async () => {
    const gestes: string[] = [];
    await alignerLesLignes({
      lister: async () => [{ tenantId: 'a', payee: false }, { tenantId: 'casse', payee: false }, { tenantId: 'b', payee: true }],
      arreter: async (t) => { if (t === 'casse') throw new Error('partenaire muet'); gestes.push(`arreter ${t}`); },
      relancer: async (t) => { gestes.push(`relancer ${t}`); },
    });
    expect(gestes).toEqual(['arreter a', 'relancer b']);
  });
});
