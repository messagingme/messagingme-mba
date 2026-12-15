import { describe, expect, it } from 'vitest';
import { declencheurAEnvoyer } from './declencheur-a-envoyer';

/**
 * L'ENREGISTREMENT D'UNE AUTOMATION DONT CLAUDE RÈGLE AUSSI LE DÉCLENCHEUR (la relance Calendly) : son réglage ne repart que
 * s'il a changé à l'écran, pour ne défaire ni une modification faite depuis par Claude, ni un simple renommage.
 */
describe('declencheurAEnvoyer', () => {
  it('🔴 une relance Calendly au réglage inchangé : ni le type ni le réglage ne repartent', () => {
    let lu = 0;
    expect(declencheurAEnvoyer('calendly_sans_rdv', 'calendly_sans_rdv', () => { lu += 1; return {}; }, false)).toEqual({});
    expect(lu).toBe(0);
  });

  it('une relance Calendly au réglage changé à l’écran : le type et le réglage partent ensemble', () => {
    expect(declencheurAEnvoyer('calendly_sans_rdv', 'calendly_sans_rdv', () => ({ delai: 2 }), true))
      .toEqual({ triggerKind: 'calendly_sans_rdv', triggerConfig: { delai: 2 } });
  });

  it('un autre type, ou un type changé : le type et son réglage partent ensemble, changé ou non', () => {
    expect(declencheurAEnvoyer('keyword', 'keyword', () => ({ keywords: ['rdv'] }), false))
      .toEqual({ triggerKind: 'keyword', triggerConfig: { keywords: ['rdv'] } });
    expect(declencheurAEnvoyer('calendly_sans_rdv', 'tag_added', () => ({ tag: 'vip' }), false))
      .toEqual({ triggerKind: 'tag_added', triggerConfig: { tag: 'vip' } });
  });
});
