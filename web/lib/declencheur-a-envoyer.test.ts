import { describe, expect, it } from 'vitest';
import { declencheurAEnvoyer } from './declencheur-a-envoyer';

/**
 * L'ENREGISTREMENT D'UNE AUTOMATION DONT L'ÉCRAN NE SAIT PAS RÉGLER LE DÉCLENCHEUR (la relance Calendly, réglée par Claude) :
 * son réglage ne repart pas, pour ne défaire ni une modification faite depuis par Claude, ni un simple renommage.
 */
describe('declencheurAEnvoyer', () => {
  it('🔴 une relance Calendly inchangée : ni le type ni le réglage ne repartent', () => {
    let lu = 0;
    expect(declencheurAEnvoyer('calendly_sans_rdv', 'calendly_sans_rdv', () => { lu += 1; return {}; })).toEqual({});
    expect(lu).toBe(0);
  });

  it('un autre type, ou un type changé : le type et son réglage partent ensemble', () => {
    expect(declencheurAEnvoyer('keyword', 'keyword', () => ({ keywords: ['rdv'] })))
      .toEqual({ triggerKind: 'keyword', triggerConfig: { keywords: ['rdv'] } });
    expect(declencheurAEnvoyer('calendly_sans_rdv', 'tag_added', () => ({ tag: 'vip' })))
      .toEqual({ triggerKind: 'tag_added', triggerConfig: { tag: 'vip' } });
  });
});
