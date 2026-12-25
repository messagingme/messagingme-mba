import { describe, expect, it } from 'vitest';
import { partiDepuis } from './presence-visiteur';

/** « Parti il y a 4 min », au-dessus de la réponse et à côté du nom d'un visiteur du site. */
const fr = (s: string): string => s;
const en = (_: string, s?: string): string => s ?? '';

describe('depuis quand un visiteur est parti', () => {
  it('en minutes, puis en heures, puis en jours, toujours par défaut : « 1 h » ne se dit pas à 59 minutes', () => {
    expect([75, 119, 240, 3599, 3600, 7199, 86_399, 86_400, 259_200].map((s) => partiDepuis(s, fr))).toEqual([
      'Parti il y a 1 min', 'Parti il y a 1 min', 'Parti il y a 4 min', 'Parti il y a 59 min', 'Parti il y a 1 h', 'Parti il y a 1 h',
      'Parti il y a 23 h', 'Parti il y a 1 j', 'Parti il y a 3 j',
    ]);
  });

  it('jamais zéro : une horloge en avance d’un cheveu ne dit pas « il y a 0 min »', () => {
    expect([0, 30].map((s) => partiDepuis(s, en))).toEqual(['Left 1 min ago', 'Left 1 min ago']);
  });
});
