import { describe, it, expect } from 'vitest';
import { cleHomonyme, creerTraducteur, type Dictionnaire } from './dictionnaire';
import { LANGUES } from './locale';

const t = creerTraducteur({
  Save: 'Guardar',
  '{0} of {1} steps': '{0} de {1} pasos',
  '{0} step': '{0} paso',
  'Link cut. {0} Open the app.': 'Vínculo cortado. {0} Abra la aplicación.',
  'A device stayed inactive.': 'Un dispositivo ha estado inactivo.',
  '{0} steps': '{0} pasos',
  'Granted on {0}. By {1}.': 'Por {1}, el {0}.',
  [cleHomonyme('Open', 'Ouvrir')]: 'Abrir',
  [cleHomonyme('Open', 'Ouvert')]: 'Abierto',
});

describe('creerTraducteur', () => {
  it('le texte exact', () => { expect(t('Enregistrer', 'Save')).toBe('Guardar'); });

  it('🔴 un texte sans traduction rend l’anglais, jamais le français ni un vide', () => {
    expect(t('Un texte neuf', 'A brand new text')).toBe('A brand new text');
  });

  it('un même anglais pour deux français : le français départage', () => {
    expect(t('Ouvrir', 'Open')).toBe('Abrir');
    expect(t('Ouvert', 'Open')).toBe('Abierto');
    expect(t('Autre sens', 'Open')).toBe('Open');
  });

  it('un texte qui porte le nom d’une propriété d’objet reste un texte', () => {
    expect(t('constructor', 'constructor')).toBe('constructor');
  });

  it('un texte à trous garde ses valeurs, au singulier comme au pluriel', () => {
    expect(t('1 étape', '1 step')).toBe('1 paso');
    expect(t('3 étapes', '3 steps')).toBe('3 pasos');
    expect(t('2 sur 5', '2 of 5 steps')).toBe('2 de 5 pasos');
  });

  it('dans un trou, une phrase entière du dictionnaire se traduit ; un nom qui en a l’air, jamais', () => {
    expect(t('x', 'Link cut. A device stayed inactive. Open the app.')).toBe('Vínculo cortado. Un dispositivo ha estado inactivo. Abra la aplicación.');
    expect(t('x', 'Granted on 3 May. By Save.')).toBe('Por Save, el 3 May.');
  });

  it('les trous peuvent changer d’ordre, et une valeur qui ressemble à un trou reste du texte', () => {
    expect(t('x', 'Granted on 3 May. By Léa $1 {0}.')).toBe('Por Léa $1 {0}, el 3 May.');
  });
});

/**
 * LES DICTIONNAIRES LIVRÉS. Ce qui casserait un écran : une traduction vide, ou un trou perdu ou inventé (un montant, un
 * nom qui disparaît). Un texte MANQUANT n'est pas une faute : il s'affiche en anglais.
 */
describe.each(LANGUES.filter((l) => l !== 'fr' && l !== 'en'))('le dictionnaire %s', (langue) => {
  const trous = (s: string): string[] => [...new Set(s.match(/\{\d+\}/g) ?? [])].sort();
  it('aucune traduction vide, et les mêmes trous que l’anglais', async () => {
    const dico = (await import(`./langues/${langue}.json`) as { default: Dictionnaire }).default;
    const fautes = Object.entries(dico).filter(([cle, v]) => v.trim() === '' || trous(cle).join() !== trous(v).join()).map(([cle]) => cle);
    expect(fautes).toEqual([]);
  });
});
