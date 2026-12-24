import { describe, it, expect } from 'vitest';
import { contrasteSurBlanc, echelleDe, estAdresseDAgence, lireMarque, nommer } from './marque';

const PAUL = { nom: 'Agence Paul', couleur: '#0066aa', emailSupport: 'aide@paul.test', logo: '/marque/logo/a.png', icone: null, accueil: 'Bienvenue', menuFonce: true, lienAide: 'https://paul.test/aide' };

describe('la marque d’une agence', () => {
  it('🔴 chez nous, un texte passe tel quel ; chez une agence, son nom remplace le nôtre, y compris un nom à « $ »', () => {
    expect(nommer('Écrire à Messaging Me', null)).toBe('Écrire à Messaging Me');
    expect(nommer('Messaging Me envoie, Messaging Me relie', 'Agence Paul')).toBe('Agence Paul envoie, Agence Paul relie');
    expect(nommer('Écrire à Messaging Me', 'Paul $& Co')).toBe('Écrire à Paul $& Co');
  });

  it('une adresse d’agence est un nom sous le domaine ; sans domaine, aucune ne l’est', () => {
    expect(estAdresseDAgence('Paul.agences.exemple', 'agences.exemple')).toBe(true);
    for (const [hote, domaine] of [['agences.exemple', 'agences.exemple'], ['paul.agences.exemple', ''], ['console.nous.test', 'agences.exemple'], ['fauxagences.exemple', 'agences.exemple']] as const) {
      expect(estAdresseDAgence(hote, domaine), hote).toBe(false);
    }
  });

  it('🔴 une marque lue du serveur : le logo vient de NOTRE route, jamais d’ailleurs ; une réponse incomplète n’en est pas une', () => {
    expect(lireMarque(PAUL, 'https://api.agences.exemple')).toEqual({ ...PAUL, logo: 'https://api.agences.exemple/marque/logo/a.png' });
    expect(lireMarque({ ...PAUL, logo: 'https://hostile.test/x.png' }, '')!.logo).toBeNull();
    expect(lireMarque({ ...PAUL, lienAide: 'javascript:alert(1)' }, '')!.lienAide).toBeNull();
    // L'API d'avant 0382 ne rend pas ces champs : la marque reste lisible.
    expect(lireMarque({ nom: 'Agence Paul', couleur: '#0066aa' }, '')).toMatchObject({ icone: null, accueil: null, menuFonce: false, lienAide: null });
    for (const v of [null, undefined, 'x', {}, { ...PAUL, nom: '' }, { ...PAUL, couleur: 'red;} body{display:none' }]) expect(lireMarque(v, '')).toBeNull();
  });

  it('🔴 un texte blanc se lit toujours sur la couleur des boutons, même pour une agence jaune ou blanche', () => {
    for (const c of ['#0066aa', '#ffee00', '#ffffff', '#ff7a59', '#000000']) {
      const e = echelleDe(c);
      expect(Object.keys(e)).toHaveLength(10);
      expect(contrasteSurBlanc(e[600]!.split(' ').map(Number) as unknown as readonly [number, number, number]), c).toBeGreaterThanOrEqual(4.5);
    }
    expect(echelleDe('#0066aa')[600]).toBe('0 102 170');
  });
});
