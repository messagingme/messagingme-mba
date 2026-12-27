import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FiniChezMeta } from '@/components/FiniChezMeta';
import { COEXISTENCE_BOUTON } from './fenetre-meta';
import { LocaleFixe } from './i18n';

/** L'encadré « Tout est fait du côté de Meta » : il cite le bouton que la personne a sous les yeux. Quand il se montre : `e2e/brancher.spec.ts`. */
const REPOS = { busy: false, validation: false, error: null, erreurMeta: null, contactPerdu: false };
const rendre = (etat: Partial<typeof REPOS> | { error: string }, avecBouton = true, locale: 'fr' | 'en' = 'fr') =>
  renderToStaticMarkup(createElement(LocaleFixe, { locale }, createElement(FiniChezMeta, {
    connexion: { ...REPOS, ...etat }, ...(avecBouton ? { aFaire: COEXISTENCE_BOUTON } : {}),
  })));

describe('l’encadré « tout est fait chez Meta »', () => {
  it('🔴 il cite le libellé que le bouton porte à cet instant', () => {
    expect(rendre({})).toContain('« Ouvrir la fenêtre de Meta »');
    expect(rendre({ error: 'annulée' })).toContain('« Rouvrir la fenêtre de Meta »');
    // Le contact perdu : le bouton de la fenêtre s'efface devant l'encadré « Reprendre la connexion ».
    expect(rendre({ contactPerdu: true })).toContain('« Reprendre la connexion »');
    expect(rendre({}, true, 'en')).toContain('“Open the Meta window”');
  });

  it('sans bouton à l’écran, il renvoie aux questions et ne cite aucun libellé', () => {
    const html = rendre({}, false);
    expect(html).toContain('répondez aux questions');
    expect(html).not.toMatch(/\{bouton\}|«/);
  });
});
