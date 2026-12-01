import { describe, it, expect } from 'vitest';
import { segmentsEnregistresDe } from './segments-enregistres';

describe('segmentsEnregistresDe : la liste des segments, lue défensivement', () => {
  it('garde un segment lisible avec ses filtres', () => {
    expect(segmentsEnregistresDe({ segments: [{ id: 'a', nom: 'VIP', filtres: { tags: ['vip'] }, illisible: false }] }))
      .toEqual([{ id: 'a', nom: 'VIP', filtres: { tags: ['vip'] }, illisible: false }]);
  });

  it('🔴 un segment illisible, ou dont les filtres ne sont pas un objet, n’a pas de filtres à appliquer', () => {
    expect(segmentsEnregistresDe({ segments: [
      { id: 'a', nom: 'Marqué', filtres: { tags: ['vip'] }, illisible: true },
      { id: 'b', nom: 'Sans filtres', filtres: null, illisible: false },
      { id: 'c', nom: 'Tableau', filtres: ['x'], illisible: false },
    ] })).toEqual([
      { id: 'a', nom: 'Marqué', filtres: null, illisible: true },
      { id: 'b', nom: 'Sans filtres', filtres: null, illisible: true },
      { id: 'c', nom: 'Tableau', filtres: null, illisible: true },
    ]);
  });

  it('écarte une entrée sans identifiant ou sans nom', () => {
    expect(segmentsEnregistresDe({ segments: [{ nom: 'X', filtres: {} }, { id: 'b', nom: '', filtres: {} }, null, 'x'] })).toEqual([]);
  });

  it('rend null pour une réponse sans liste', () => {
    expect(segmentsEnregistresDe(null)).toBeNull();
    expect(segmentsEnregistresDe({})).toBeNull();
    expect(segmentsEnregistresDe({ segments: 'x' })).toBeNull();
  });
});
