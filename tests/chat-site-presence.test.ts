import { describe, expect, it, vi } from 'vitest';
import { pageDuVisiteur } from '../src/chat-site/presence';
import { creerRepriseDeLEquipe } from '../src/chat-site/reprise';
import type { ModeTransfert } from '../src/agent/disponibilite-equipe';
import type { BusinessHours } from '../src/workflow/conditions';

describe('🔴 la page d’un visiteur, dite par son navigateur', () => {
  it('son chemin seul, tel qu’il se lit', () => {
    expect(pageDuVisiteur('/canapes/lin')).toBe('/canapes/lin');
    expect(pageDuVisiteur('/canap%C3%A9s/lin%20lav%C3%A9')).toBe('/canapés/lin lavé');
    expect(pageDuVisiteur('/')).toBe('/');
  });

  it('ce qui suit « ? » ou « # » ne se garde jamais', () => {
    expect(pageDuVisiteur('/compte?jeton=secret#ici')).toBe('/compte');
    expect(pageDuVisiteur('/compte#/reset/secret')).toBe('/compte');
  });

  it('un chemin mal encodé reste tel quel ; ce qui ne s’affiche pas s’en va', () => {
    expect(pageDuVisiteur('/a%E0%A4%A')).toBe('/a%E0%A4%A');
    expect(pageDuVisiteur('/a%00b%0Ac%E2%80%AEd')).toBe('/abcd');
  });

  it('200 caractères au plus, sans couper un caractère en deux', () => {
    expect(pageDuVisiteur(`/${'a'.repeat(500)}`)).toHaveLength(200);
    expect(Array.from(pageDuVisiteur(`/${encodeURI('🛋'.repeat(300))}`)!)).toHaveLength(200);
  });

  it('ce qui n’est pas un chemin n’en est pas un', () => {
    for (const rien of [undefined, '', 'canapes', 'https://ailleurs.test/a', ['/a', '/b']]) expect(pageDuVisiteur(rien)).toBeNull();
  });
});

describe('quand l’équipe reprend', () => {
  /** Du lundi au vendredi, de 9 h à 18 h. */
  const SEMAINE: BusinessHours = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((j) => [String(j), { open: '09:00', close: '18:00', closed: j === 0 || j === 6 }]));
  const FERMEE: BusinessHours = Object.fromEntries(Object.entries(SEMAINE).map(([j, h]) => [j, { ...h, closed: true }]));
  // Vendredi 25 décembre 2026, 20 h à Paris.
  const SOIR = new Date('2026-12-25T19:00:00.000Z');
  const MIDI = new Date('2026-12-25T11:00:00.000Z');
  const monter = (mode: ModeTransfert | null, businessHours: BusinessHours = SEMAINE, quand = SOIR) => {
    const reglages = { get: vi.fn(async (_t: string) => ({ agentTransfertMode: mode, timezone: 'Europe/Paris', businessHours })) };
    return { reglages, reprise: creerRepriseDeLEquipe(reglages, () => quand) };
  };

  it('fermée le vendredi soir : lundi 9 h, à son heure', async () => {
    expect(await monter('business_hours').reprise('t1')).toEqual(new Date('2026-12-28T08:00:00.000Z'));
  });

  it('🔴 rien à promettre : ouverte, jamais réglée, sans transfert, semaine entièrement fermée', async () => {
    expect(await monter('business_hours', SEMAINE, MIDI).reprise('t1')).toBeNull();
    expect(await monter('always').reprise('t1')).toBeNull();
    expect(await monter(null).reprise('t1')).toBeNull();
    expect(await monter('never').reprise('t1')).toBeNull();
    expect(await monter('business_hours', FERMEE).reprise('t1')).toBeNull();
  });

  it('les réglages d’un espace se lisent une fois pour tous ses visiteurs ; chaque espace a les siens', async () => {
    const { reglages, reprise } = monter('business_hours');
    await reprise('t1');
    await reprise('t1');
    await reprise('t2');
    expect(reglages.get.mock.calls).toEqual([['t1'], ['t2']]);
  });
});
