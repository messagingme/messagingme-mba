import { describe, it, expect } from 'vitest';
import { prefixeE164 } from '../src/crm/phone';
import { buildContactWhere } from '../src/crm/contact-store.pg';

describe('prefixeE164 : le début de numéro saisi, ramené au format stocké', () => {
  it.each([
    ['06', '+336'], ['06 12', '+33612'], ['06.12', '+33612'], ['06-12', '+33612'], ['0033 6', '+336'],
    ['+33 6', '+336'], ['+336', '+336'], ['336', '+336'], ['+1', '+1'], ['  07 ', '+337'], ['(06) 12', '+33612'],
  ])('%s donne %s', (saisi, attendu) => { expect(prefixeE164(saisi)).toBe(attendu); });

  it('rend telle quelle une saisie qui ne commence ni par un chiffre ni par +', () => {
    expect(prefixeE164('abc')).toBe('abc');
  });

  it('🔴 rend telle quelle une saisie sans chiffre : réduite, elle viserait tout l’espace', () => {
    for (const s of ['-', '()', '( )', '.', '00', ' - ']) expect(prefixeE164(s)).toBe(s.trim());
  });

  it('le filtre « commence par 06 » interroge +336', () => {
    const { params } = buildContactWhere('t1', { phonePrefix: '06' });
    expect(params).toContain('+336%');
  });
});
