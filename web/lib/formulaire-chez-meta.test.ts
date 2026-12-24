import { describe, expect, it } from 'vitest';
import { publiesChezMeta } from './partage/formulaire-chez-meta';

describe('publiesChezMeta (2026-12-24)', () => {
  it('🔴 ni brouillon, ni formulaire du site seul ; un formulaire ajouté à WhatsApp y figure sous son identifiant de Meta', () => {
    const site = `site_${'a'.repeat(32)}`;
    const f = (id: string, status: string, metaId?: string) => ({ id, name: id, status, ...(metaId ? { metaId } : {}) });
    const liste = [f('111', 'PUBLISHED'), f('222', 'DRAFT'), f(site, 'PUBLISHED'), f(`${site}b`, 'PUBLISHED', '777')];
    expect(publiesChezMeta(liste).map((x) => [x.id, x.name])).toEqual([['111', '111'], ['777', `${site}b`]]);
  });
});
