import { describe, it, expect } from 'vitest';
import { cleDeStockage, lireVisiteur, signerVisiteur, visiteurNe } from '../src/chat-site/jeton';
import { classifyWaId } from '../src/crm/identity';

/**
 * LE JETON D'UN VISITEUR DU SITE (`src/chat-site/jeton.ts`) : la seule preuve de qui il est. Il ouvre sa conversation, dans
 * l'espace du widget, et rien d'autre.
 */
const SECRET = 's'.repeat(40);
const T1 = '11111111-2222-4333-8444-555555555555';
const T2 = '99999999-2222-4333-8444-555555555555';
const LE = new Date('2026-12-24T10:00:00.000Z');
const VISITEUR = `site_${'0a'.repeat(16)}`;

describe('un visiteur neuf', () => {
  it('🔴 la même clé rend la même personne (un premier message renvoyé n’en fait pas deux), ailleurs une autre', () => {
    const a = visiteurNe(T1, 'c'.repeat(32), SECRET);
    expect(a).toMatch(/^site_[0-9a-f]{32}$/);
    expect(classifyWaId(a)).toEqual({ visiteurId: a });
    expect(visiteurNe(T1, 'c'.repeat(32), SECRET)).toBe(a);
    const autres = [visiteurNe(T1, 'd'.repeat(32), SECRET), visiteurNe(T2, 'c'.repeat(32), SECRET), visiteurNe(T1, 'c'.repeat(32), 'x'.repeat(40))];
    expect(new Set([a, ...autres]).size).toBe(4);
    expect(a).not.toContain('cccc');
    expect(() => visiteurNe(T1, 'c'.repeat(32), '')).toThrow();
  });
});

describe('le jeton d’un visiteur', () => {
  const jeton = signerVisiteur(T1, VISITEUR, SECRET, LE);

  it('aller-retour : le visiteur et sa date', () => {
    expect(lireVisiteur(jeton, T1, SECRET)).toEqual({ visiteurId: VISITEUR, le: LE });
  });

  it('🔴 lu pour un autre espace : rien', () => {
    expect(lireVisiteur(jeton, T2, SECRET)).toBeNull();
  });

  it('🔴 le visiteur, la date ou la signature retouchés : rien', () => {
    const [v, le, sig] = jeton.split('.') as [string, string, string];
    const autre = `site_${'0b'.repeat(16)}`;
    const plusTard = (LE.getTime() + 60_000).toString(36);
    expect(lireVisiteur([autre, le, sig].join('.'), T1, SECRET)).toBeNull();
    expect(lireVisiteur([v, plusTard, sig].join('.'), T1, SECRET)).toBeNull();
    expect(lireVisiteur([v, le, (sig.startsWith('A') ? 'B' : 'A') + sig.slice(1)].join('.'), T1, SECRET)).toBeNull();
    expect(lireVisiteur([v, le, sig.slice(0, -4)].join('.'), T1, SECRET)).toBeNull();
  });

  it('🔴 signé avec un autre secret, ou lu sans secret : rien ; sans secret, rien ne se signe', () => {
    expect(lireVisiteur(signerVisiteur(T1, VISITEUR, 'x'.repeat(40), LE), T1, SECRET)).toBeNull();
    expect(lireVisiteur(jeton, T1, '')).toBeNull();
    expect(() => signerVisiteur(T1, VISITEUR, '', LE)).toThrow();
  });

  it('🔴 un numéro ne se signe pas et ne se lit pas : un jeton n’ouvre qu’un fil de visiteur', () => {
    expect(() => signerVisiteur(T1, '33612345678', SECRET, LE)).toThrow();
    expect(() => signerVisiteur(T1, `site_${'a'.repeat(31)}.`, SECRET, LE)).toThrow();
  });

  it('mal formé ou trop long : rien, sans lever', () => {
    for (const j of ['', 'a.b', 'a.b.c', `${jeton}.x`, 'x'.repeat(5000), `${VISITEUR}..sig`]) expect(lireVisiteur(j, T1, SECRET)).toBeNull();
  });
});

describe('la clé sous laquelle la bulle range le jeton', () => {
  it('la même pour tous les widgets d’un espace, une autre pour un autre, et l’espace ne s’y lit pas', () => {
    const cle = cleDeStockage(T1, SECRET);
    expect(cle).toMatch(/^mm-chat-[A-Za-z0-9_-]{12}$/);
    expect(cleDeStockage(T1, SECRET)).toBe(cle);
    expect(cleDeStockage(T2, SECRET)).not.toBe(cle);
    expect(cle).not.toContain(T1.slice(0, 8));
  });
});
