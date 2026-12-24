import { describe, expect, it } from 'vitest';
import { baseDeLaPage } from './http';

describe('l’API appelée par la page', () => {
  it('🔴 sous une adresse d’agence, l’API neutre ; partout ailleurs, la nôtre', () => {
    const base = (hote: string, domaine = 'agences.exemple') => baseDeLaPage(hote, domaine, 'https://api.nous.test');
    expect(base('paul.agences.exemple')).toBe('https://api.agences.exemple');
    expect(base('app.paul.fr')).toBe('https://api.agences.exemple');
    for (const h of ['console.messagingme.app', 'localhost', '']) expect(base(h), h).toBe('https://api.nous.test');
    expect(base('paul.agences.exemple', '')).toBe('https://api.nous.test');
  });
});
