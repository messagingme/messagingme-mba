import { describe, it, expect } from 'vitest';
import { estNuitAnalyse, groupeAnalyse, NUIT_ANALYSE } from '../src/analysis/nuit';
import { config } from '../src/config';

describe('le mode nuit de l’analyse', () => {
  it('commence à 22 h et finit à 7 h, heure de Paris (hiver, UTC+1)', () => {
    expect(estNuitAnalyse(new Date('2026-12-08T20:59:00Z'))).toBe(false); // 21 h 59 à Paris
    expect(estNuitAnalyse(new Date('2026-12-08T21:00:00Z'))).toBe(true); // 22 h
    expect(estNuitAnalyse(new Date('2026-12-09T05:59:00Z'))).toBe(true); // 6 h 59
    expect(estNuitAnalyse(new Date('2026-12-09T06:00:00Z'))).toBe(false); // 7 h
  });

  it('suit l’heure d’été (UTC+2)', () => {
    expect(estNuitAnalyse(new Date('2026-07-01T19:59:00Z'))).toBe(false); // 21 h 59
    expect(estNuitAnalyse(new Date('2026-07-01T20:00:00Z'))).toBe(true); // 22 h
  });

  it('🔴 le jour, le groupe est l’espace : une analyse à la fois par client', () => {
    expect(groupeAnalyse('espace-a', 'conv-1', false)).toBe('espace-a');
    expect(groupeAnalyse('espace-a', 'conv-2', false)).toBe('espace-a');
  });

  it('la nuit, un même espace se répartit sur trois groupes au plus, et une conversation garde le sien', () => {
    const groupes = new Set(Array.from({ length: 60 }, (_, i) => groupeAnalyse('espace-a', `conv-${i}`, true)));
    expect(groupes.size).toBe(NUIT_ANALYSE.voies);
    for (const g of groupes) expect(g.startsWith('espace-a:')).toBe(true);
    expect(groupeAnalyse('espace-a', 'conv-7', true)).toBe(groupeAnalyse('espace-a', 'conv-7', true));
  });

  it('les bornes tiennent : voies sous la concurrence, un lot de nuit d’un seul espace passe avant le repêchage', () => {
    expect(NUIT_ANALYSE.voies).toBeLessThanOrEqual(config.ANALYZE_CONVERSATION_CONCURRENCY);
    const secondes = (NUIT_ANALYSE.lot * 2.6) / NUIT_ANALYSE.voies;
    expect(secondes * 1000).toBeLessThan(config.CONVERSATION_ANALYSIS_STALE_MS);
  });
});
