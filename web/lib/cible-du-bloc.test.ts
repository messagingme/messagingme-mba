import { describe, it, expect } from 'vitest';
import { cibleDisparue, groupesProposes, patchDuChoix, valeurDuSelecteur, type GroupesDuBloc } from './cible-du-bloc';

const MEMBRES = [{ id: 'u-1', name: 'Léa', email: 'lea@x.test' }, { id: 'u-2', name: null, email: 'karim@x.test' }];
const SUPPORT = { id: 'g-1', nom: 'Support' };
const OUVERTS: GroupesDuBloc = { etat: 'ouverts', liste: [SUPPORT] };

describe('la cible du bloc « Assigner à un groupe/agent » (lot 3 des groupes)', () => {
  it('le sélecteur montre le groupe en priorité, puis le membre, puis le pot commun', () => {
    expect(valeurDuSelecteur({ groupeA: 'g-1', assigneA: 'u-1' })).toBe('groupe:g-1');
    expect(valeurDuSelecteur({ groupeA: '', assigneA: 'u-1' })).toBe('u-1');
    expect(valeurDuSelecteur({})).toBe('');
  });

  it('🔴 chaque choix réécrit les quatre clés : le graphe ne porte jamais un membre ET un groupe', () => {
    expect(patchDuChoix('groupe:g-1', MEMBRES, [SUPPORT])).toEqual({ assigneA: '', assigneNom: '', groupeA: 'g-1', groupeNom: 'Support' });
    expect(patchDuChoix('u-2', MEMBRES, [SUPPORT])).toEqual({ assigneA: 'u-2', assigneNom: 'karim@x.test', groupeA: '', groupeNom: '' });
    expect(patchDuChoix('', MEMBRES, [SUPPORT])).toEqual({ assigneA: '', assigneNom: '', groupeA: '', groupeNom: '' });
    // Un choix qui ne correspond plus à rien (liste relue entre-temps) : le pot commun, jamais une moitié de cible.
    expect(patchDuChoix('groupe:g-9', MEMBRES, [SUPPORT])).toEqual({ assigneA: '', assigneNom: '', groupeA: '', groupeNom: '' });
  });

  it('fermés ou pas encore lus, les groupes proposés se réduisent à celui que le bloc porte, sous son nom copié', () => {
    expect(groupesProposes({ groupeA: 'g-1' }, OUVERTS)).toEqual([SUPPORT]);
    expect(groupesProposes({ groupeA: 'g-7', groupeNom: 'Ancien' }, { etat: 'fermes', offre: 'business' })).toEqual([{ id: 'g-7', nom: 'Ancien' }]);
    expect(groupesProposes({ groupeA: 'g-7' }, null)).toEqual([{ id: 'g-7', nom: 'g-7' }]);
    expect(groupesProposes({}, { etat: 'fermes', offre: 'business' })).toEqual([]);
  });

  it('🔴 un groupe supprimé ou un membre parti est dit, seulement quand la liste est connue', () => {
    expect(cibleDisparue({ groupeA: 'g-9', groupeNom: 'Ventes' }, MEMBRES, OUVERTS)).toEqual({ genre: 'groupe', nom: 'Ventes' });
    expect(cibleDisparue({ groupeA: 'g-1' }, MEMBRES, OUVERTS)).toBeNull();
    expect(cibleDisparue({ groupeA: 'g-9' }, MEMBRES, null)).toBeNull();
    expect(cibleDisparue({ groupeA: 'g-9' }, MEMBRES, { etat: 'fermes', offre: 'business' })).toBeNull();
    expect(cibleDisparue({ assigneA: 'u-9', assigneNom: 'Paul' }, MEMBRES, OUVERTS)).toEqual({ genre: 'membre', nom: 'Paul' });
    expect(cibleDisparue({ assigneA: 'u-9' }, null, OUVERTS)).toBeNull();
    expect(cibleDisparue({ assigneA: 'u-1' }, MEMBRES, OUVERTS)).toBeNull();
  });
});
