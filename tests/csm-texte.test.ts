import { describe, expect, it } from 'vitest';
import { blocsDuCsm } from '../web/lib/csm-texte';

/**
 * LE TEXTE DU CSM DANS LE PANNEAU (lot 4, livraison 4.3) : le modèle colle ses listes au texte qui les annonce, et numérote
 * ses étapes. Relecture de la 4.3 : le découpage des fiches d'aide en faisait un seul paragraphe « Voici : - a - b ».
 */
describe('le découpage du texte du CSM', () => {
  it('une liste collée à la phrase qui l’annonce reste une liste', () => {
    expect(blocsDuCsm('Je vois trois pistes :\n- un agent IA\n- un scénario\n- une campagne')).toEqual([
      { type: 'texte', lignes: ['Je vois trois pistes :'] },
      { type: 'puces', items: ['un agent IA', 'un scénario', 'une campagne'] },
    ]);
  });

  it('les étapes numérotées font une liste numérotée, et `*` est une puce', () => {
    expect(blocsDuCsm('1. Brancher le numéro\n2) Créer l’agent\n\n* une puce')).toEqual([
      { type: 'numeros', items: ['Brancher le numéro', 'Créer l’agent'] },
      { type: 'puces', items: ['une puce'] },
    ]);
  });

  it('une ligne en retrait prolonge le point ; une ligne vide sépare ; un titre se détache', () => {
    expect(blocsDuCsm('## Le plan\n- un point\n  qui continue\n\nSuite.\nAutre ligne.')).toEqual([
      { type: 'titre', texte: 'Le plan' },
      { type: 'puces', items: ['un point qui continue'] },
      { type: 'texte', lignes: ['Suite.', 'Autre ligne.'] },
    ]);
  });

  it('une ligne collée sous une liste, sans retrait, la ferme ; les fins de ligne Windows se lisent', () => {
    expect(blocsDuCsm('- a\r\nFin.')).toEqual([
      { type: 'puces', items: ['a'] },
      { type: 'texte', lignes: ['Fin.'] },
    ]);
  });
});
