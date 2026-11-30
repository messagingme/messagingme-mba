import { describe, expect, it } from 'vitest';
import {
  basculerContact, basculerLignesAffichees, cibleContacts, estRetenu, nbRetenus, selectionTout, selectionVide,
} from './selection-contacts';

describe('sélection commune aux contacts et aux campagnes', () => {
  it('coche les lignes affichées, retire une ligne, puis vide via l’en-tête', () => {
    const vide = selectionVide();
    const page = basculerLignesAffichees(vide, ['a', 'b']);
    expect(cibleContacts(page, { tags: ['vip'] })).toEqual({ ids: ['a', 'b'] });

    const retire = basculerContact(page, 'b');
    expect(cibleContacts(retire, {})).toEqual({ ids: ['a'] });
    expect(estRetenu(page, 'b')).toBe(true); // le précédent état React reste intact
    expect(cibleContacts(basculerLignesAffichees(page, ['a', 'b']), {})).toEqual({ ids: [] });
  });

  it('garde l’intention « tous les filtres » même quand une ligne affichée est exclue', () => {
    const tous = selectionTout();
    const moinsUn = basculerContact(tous, 'b');
    expect(estRetenu(moinsUn, 'a')).toBe(true);
    expect(estRetenu(moinsUn, 'b')).toBe(false);
    expect(nbRetenus(moinsUn, 1000)).toBe(999);
    expect(cibleContacts(moinsUn, { tags: ['vip'] })).toEqual({
      filters: { tags: ['vip'] }, excludeIds: ['b'],
    });
    expect(cibleContacts(tous, {})).toEqual({ filters: {}, excludeIds: [] });
    // Une page à moitié cochée se coche en entier : ici, l'exclusion de « b » est levée.
    expect(basculerLignesAffichees(moinsUn, ['a', 'b'])).toEqual(selectionTout());
  });

  /**
   * 🔴 EN MODE « TOUT CE QUI CORRESPOND », L'EN-TÊTE N'EXCLUT QUE SA PAGE (2026-11-30). Elle vidait TOUTE la
   * sélection : avec des pages, décocher la page 2 rendait les pages déjà réglées à la cible, donc la campagne
   * ou l'action en masse repartait sur plus de monde que ce que l'opérateur avait laissé à l'écran.
   */
  it('🔴 « tout ce qui correspond » : décocher une page l’exclut, et garde le mode', () => {
    const sansLaPage = basculerLignesAffichees(selectionTout(), ['a', 'b']);
    expect(sansLaPage.toutFiltre).toBe(true);
    expect(nbRetenus(sansLaPage, 1000)).toBe(998);
    expect(cibleContacts(sansLaPage, { tags: ['vip'] })).toEqual({ filters: { tags: ['vip'] }, excludeIds: ['a', 'b'] });
    // Une AUTRE page décochée s'ajoute aux exclusions au lieu de les remplacer.
    const sansDeuxPages = basculerLignesAffichees(sansLaPage, ['c', 'd']);
    expect(cibleContacts(sansDeuxPages, {})).toEqual({ filters: {}, excludeIds: ['a', 'b', 'c', 'd'] });
    // Et recocher la première la remet dans la cible, elle seule.
    expect(cibleContacts(basculerLignesAffichees(sansDeuxPages, ['a', 'b']), {})).toEqual({ filters: {}, excludeIds: ['c', 'd'] });
  });

  it('🔴 l’en-tête d’une page ne touche pas aux lignes cochées sur une autre page', () => {
    const page1 = basculerContact(basculerContact(selectionVide(), 'a'), 'b');
    const avecPage2 = basculerLignesAffichees(page1, ['c', 'd']);
    expect(cibleContacts(avecPage2, {})).toEqual({ ids: ['a', 'b', 'c', 'd'] });
    // Décochée, la page 2 seule part : la page 1 reste cochée.
    expect(cibleContacts(basculerLignesAffichees(avecPage2, ['c', 'd']), {})).toEqual({ ids: ['a', 'b'] });
  });
});
