import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NOS_HOTES, contrasteSurBlanc, echelleDe, estAdresseDAgence, estDomainePropre, lireMarque, nommer } from './marque';

const PAUL = { nom: 'Agence Paul', couleur: '#0066aa', emailSupport: 'aide@paul.test', logo: '/marque/logo/a.png', icone: null, accueil: 'Bienvenue', menuFonce: true, lienAide: 'https://paul.test/aide', domainePropre: null };

describe('la marque d’une agence', () => {
  it('🔴 chez nous, un texte passe tel quel ; chez une agence, son nom remplace le nôtre, y compris un nom à « $ »', () => {
    expect(nommer('Écrire à Messaging Me', null)).toBe('Écrire à Messaging Me');
    expect(nommer('Messaging Me envoie, Messaging Me relie', 'Agence Paul')).toBe('Agence Paul envoie, Agence Paul relie');
    expect(nommer('Écrire à Messaging Me', 'Paul $& Co')).toBe('Écrire à Paul $& Co');
  });

  it('🔴 tout ce qui n’est pas chez nous est une agence, son domaine propre compris ; sans domaine d’agences, rien ne l’est', () => {
    const D = 'agences.exemple';
    for (const h of ['Paul.agences.exemple', 'app.paul.fr', 'fauxmessagingme.app', 'console.messagingme.app.hostile.test', 'agences.localhost']) expect(estAdresseDAgence(h, D), h).toBe(true);
    for (const h of ['console.messagingme.app', 'ENGAGEME.messagingme.app', 'localhost', '127.0.0.1', 'mba-git-main.vercel.app', '']) expect(estAdresseDAgence(h, D), h).toBe(false);
    for (const h of ['paul.agences.exemple', 'app.paul.fr']) expect(estAdresseDAgence(h, ''), h).toBe(false);
    expect(['app.paul.fr', 'paul.agences.exemple', 'console.messagingme.app'].map((h) => estDomainePropre(h, D))).toEqual([true, false, false]);
  });

  it('🔴 la politique de sécurité et les redirections du build reconnaissent les MÊMES adresses que la page', () => {
    const source = readFileSync(join(__dirname, '..', 'next.config.mjs'), 'utf8');
    expect(/const chezNous = \[\{ type: 'host', value: '([^']+)' \}\]/.exec(source)?.[1]!.replaceAll('\\\\', '\\')).toBe(NOS_HOTES);
  });

  it('🔴 une marque lue du serveur : le logo vient de NOTRE route, jamais d’ailleurs ; une réponse incomplète n’en est pas une', () => {
    expect(lireMarque(PAUL, 'https://api.agences.exemple')).toEqual({ ...PAUL, logo: 'https://api.agences.exemple/marque/logo/a.png' });
    expect(lireMarque({ ...PAUL, logo: 'https://hostile.test/x.png' }, '')!.logo).toBeNull();
    expect(lireMarque({ ...PAUL, lienAide: 'javascript:alert(1)' }, '')!.lienAide).toBeNull();
    // L'API d'avant 0382 ne rend pas ces champs : la marque reste lisible.
    expect(lireMarque({ nom: 'Agence Paul', couleur: '#0066aa' }, '')).toMatchObject({ icone: null, accueil: null, menuFonce: false, lienAide: null, domainePropre: null });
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
