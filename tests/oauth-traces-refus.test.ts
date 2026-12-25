import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TRACES_PAR_MINUTE, champsDInscription, creerTracesRefus, schemaEtHote } from '../src/oauth/traces-refus';
import { capturerJournal } from './journal';

/**
 * LES TRACES DES REFUS DE LA PORTE OAUTH, sans serveur : leur borne, et ce qu'elles laissent voir. Les routes qui les
 * écrivent sont dans `tests/http-oauth.test.ts`.
 */
describe('🔴 la borne : soixante traces par minute, puis une ligne qui dit combien ont été tues', () => {
  beforeEach(() => { vi.useFakeTimers({ now: 1_800_000_000_000 }); });
  afterEach(() => { vi.useRealTimers(); });

  it('la soixante et unième se tait, sans même calculer ses champs, et la minute suivante dit le compte, une fois', async () => {
    const traces = creerTracesRefus();
    const champs = vi.fn(() => ({ raison: 'x' }));
    const { lignes } = await capturerJournal(async () => {
      for (let i = 0; i < TRACES_PAR_MINUTE + 5; i += 1) traces.noter('refus', champs);
      expect(champs).toHaveBeenCalledTimes(60);
      vi.advanceTimersByTime(59_999);
      traces.noter('refus', champs);
      expect(champs).toHaveBeenCalledTimes(60);
      vi.advanceTimersByTime(1);
      vi.advanceTimersByTime(300_000);
      traces.noter('refus', champs);
    });
    expect(lignes.slice(0, 60)).toEqual(Array.from({ length: 60 }, () => ({ lvl: 'warn', msg: 'refus', raison: 'x' })));
    expect(lignes.slice(60)).toEqual([
      { lvl: 'warn', msg: 'oauth_traces_tues', tues: 6, parMinute: 60 },
      { lvl: 'warn', msg: 'refus', raison: 'x' },
    ]);
  });

  it('🔴 chaque sorte de trace a sa borne : une rafale d’inscriptions refusées ne tait pas une demande échue de la même minute', async () => {
    const traces = creerTracesRefus();
    const { lignes } = await capturerJournal(async () => {
      for (let i = 0; i < TRACES_PAR_MINUTE + 5; i += 1) traces.noter('inscription', () => ({}));
      traces.noter('demande', () => ({ raison: 'échue' }));
    });
    expect(lignes.filter((l) => l.msg === 'inscription')).toHaveLength(TRACES_PAR_MINUTE);
    expect(lignes.filter((l) => l.msg === 'demande')).toEqual([{ lvl: 'warn', msg: 'demande', raison: 'échue' }]);
  });

  it('sous la borne, aucune ligne de rattrapage ; des champs qui lèvent ne lèvent pas chez l’appelant', async () => {
    const traces = creerTracesRefus();
    const { lignes } = await capturerJournal(async () => {
      expect(() => traces.noter('refus', () => { throw new Error('champ'); })).not.toThrow();
      vi.advanceTimersByTime(120_000);
    });
    expect(lignes).toEqual([]);
  });
});

describe('ce qu’une trace laisse voir', () => {
  it('🔴 le schéma et l’hôte, jamais le chemin, la requête, le port ni les identifiants ; tronqués', () => {
    expect(schemaEtHote('https://alice:mdp@app.exemple.fr:8443/chemin?x=1#f')).toBe('https://app.exemple.fr');
    expect(schemaEtHote('cursor://anysphere.cursor-mcp/oauth/callback')).toBe('cursor://anysphere.cursor-mcp');
    expect(schemaEtHote('javascript:alert(1)')).toBe('javascript:');
    expect(schemaEtHote('')).toBe('illisible');
    expect(schemaEtHote(`x://${'a'.repeat(5000)}/`).length).toBeLessThan(300);
    expect(schemaEtHote(`${'a'.repeat(5000)}:x`).length).toBeLessThan(100);
  });

  it('un corps qui n’est pas un objet ne laisse rien voir', () => {
    for (const corps of [null, undefined, 'texte', 7, ['https://a.test']]) {
      expect(champsDInscription(corps, 'invalid_client_metadata', 'corps')).toEqual({ nom: null, retours: [], raison: 'invalid_client_metadata', cause: 'corps' });
    }
  });
});
