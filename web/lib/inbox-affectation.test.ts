import { describe, it, expect } from 'vitest';
import { apresAffectation, libelleAffectation, ouverteApresRechargement } from './inbox-affectation';
import type { Conversation } from './api/inbox';

/**
 * À QUI EST LA CONVERSATION OUVERTE (lot 1 du plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`).
 *
 * 🔴 LE BUG QUE CE MODULE FERME : la conversation ouverte était une copie, resynchronisée depuis la liste rechargée.
 * Affectée depuis le dossier « Non affecté », elle en sortait, la copie restait, et l'écran disait toujours « Non
 * affectée » alors que la colonne de gauche la rangeait chez la personne (Julien, 2026-12-02).
 */

const t = (fr: string): string => fr;

const conv = (over: Partial<Conversation> = {}): Conversation => ({
  id: 'c1', waId: '33600000001', profileName: 'Alice', lastPreview: null, lastMessageAt: '2026-12-02T10:00:00Z',
  controlOwner: 'app_human', assignedTo: null, assignedToName: null, assignedToMe: false, ...over,
});

describe('libelleAffectation : ce que dit le badge', () => {
  it('personne : « Non affectée », y compris quand le serveur ne rend pas le champ', () => {
    expect(libelleAffectation(conv(), t)).toBe('Non affectée');
    expect(libelleAffectation({ assignedTo: undefined, assignedToName: undefined }, t)).toBe('Non affectée');
  });

  it('un membre : son nom, tel quel', () => {
    expect(libelleAffectation(conv({ assignedTo: 'u1', assignedToName: 'Paul' }), t)).toBe('Paul');
  });

  it('un membre sans nom : la partie locale de son adresse, la convention des messages envoyés', () => {
    expect(libelleAffectation(conv({ assignedTo: 'u1', assignedToName: 'paul.durand@exemple.fr' }), t)).toBe('paul.durand');
  });

  it('un identifiant sans nom (membre retiré de l’espace) : « Membre retiré », jamais « Non affectée »', () => {
    expect(libelleAffectation(conv({ assignedTo: 'u-parti', assignedToName: null }), t)).toBe('Membre retiré');
    expect(libelleAffectation(conv({ assignedTo: 'u-parti', assignedToName: '  ' }), t)).toBe('Membre retiré');
  });
});

describe('les groupes (lot 3) : le badge et l’état après une affectation', () => {
  it('🔴 une conversation que garde un groupe : « Groupe <nom> » ; la personne passe avant le groupe', () => {
    expect(libelleAffectation(conv({ assignedGroup: 'g-1', assignedGroupName: 'Support' }), t)).toBe('Groupe Support');
    expect(libelleAffectation(conv({ assignedGroup: 'g-1', assignedGroupName: null }), t)).toBe('Groupe');
    expect(libelleAffectation(conv({ assignedTo: 'u2', assignedToName: 'Bob', assignedGroup: 'g-1', assignedGroupName: 'Support' }), t)).toBe('Bob');
  });

  it('🔴 confiée au groupe qui la garde : le groupe posé, la personne vidée', () => {
    const apres = apresAffectation(conv({ assignedTo: 'u2', assignedToName: 'Bob' }), { assignee: null, nom: null, groupe: { id: 'g-1', nom: 'Support' } });
    expect(apres).toMatchObject({ assignedTo: null, assignedToName: null, assignedGroup: 'g-1', assignedGroupName: 'Support' });
    expect(libelleAffectation(apres, t)).toBe('Groupe Support');
  });

  it('🔴 la règle du groupe a choisi quelqu’un, ou un membre est choisi : le groupe se vide (jamais les deux)', () => {
    const avant = conv({ assignedGroup: 'g-1', assignedGroupName: 'Support' });
    expect(apresAffectation(avant, { assignee: 'u2', nom: 'Bob', groupe: null })).toMatchObject({ assignedTo: 'u2', assignedGroup: null, assignedGroupName: null });
    // Un groupe rendu AVEC une personne (réponse incohérente) : la personne gagne, comme en base.
    expect(apresAffectation(avant, { assignee: 'u2', nom: 'Bob', groupe: { id: 'g-1', nom: 'Support' } })).toMatchObject({ assignedTo: 'u2', assignedGroup: null });
    expect(apresAffectation(avant, { assignee: null, nom: null })).toMatchObject({ assignedTo: null, assignedGroup: null });
  });

  it('les drapeaux du serveur, calculés pour l’ANCIEN état, sont retirés jusqu’à la liste rechargée', () => {
    const apres = apresAffectation(conv({ peutAffecter: true, peutPrendre: true, peutEcrire: true }), { assignee: 'u2', nom: 'Bob', groupe: null });
    expect([apres.peutAffecter, apres.peutPrendre, apres.peutEcrire]).toEqual([undefined, undefined, undefined]);
  });
});

describe('apresAffectation : la conversation ouverte prend son nouvel état tout de suite', () => {
  it('🔴 affectée à un membre : l’identifiant et le nom sont posés', () => {
    const apres = apresAffectation(conv(), { assignee: 'u2', nom: 'Bob' });
    expect(apres.assignedTo).toBe('u2');
    expect(apres.assignedToName).toBe('Bob');
    expect(libelleAffectation(apres, t)).toBe('Bob');
  });

  it('désaffectée : les deux champs se vident', () => {
    const apres = apresAffectation(conv({ assignedTo: 'u2', assignedToName: 'Bob', assignedToMe: true }), { assignee: null, nom: 'ignoré' });
    expect(apres.assignedTo).toBeNull();
    expect(apres.assignedToName).toBeNull();
    expect(apres.assignedToMe).toBe(false);
  });

  it('« pour moi » ne se devine pas à l’écran : il retombe à faux, la liste rechargée dira la vérité', () => {
    expect(apresAffectation(conv({ assignedToMe: true }), { assignee: 'u3', nom: 'Chloé' }).assignedToMe).toBe(false);
  });

  it('🔴 la prise (« Je m’en occupe ») est à moi : la réponse reste ouverte à l’agent qui vient de la prendre (lot 4)', () => {
    const apres = apresAffectation(conv({ peutPrendre: true, peutEcrire: true }), { assignee: 'u9', nom: 'Alice', groupe: null, moi: true });
    expect(apres).toMatchObject({ assignedTo: 'u9', assignedToName: 'Alice', assignedToMe: true, peutPrendre: undefined, peutEcrire: undefined });
    // Le drapeau ne fabrique pas « à moi » sur une désaffectation.
    expect(apresAffectation(conv(), { assignee: null, nom: null, moi: true }).assignedToMe).toBe(false);
  });

  it('le reste de la conversation ne bouge pas', () => {
    const avant = conv({ traitee: true });
    const apres = apresAffectation(avant, { assignee: 'u2', nom: 'Bob' });
    // Les champs d'affectation (le groupe compris, lot 3) sont remis à leur valeur d'avant : tout le reste doit être identique.
    expect({
      ...apres, assignedTo: avant.assignedTo, assignedToName: avant.assignedToName, assignedToMe: avant.assignedToMe,
      assignedGroup: avant.assignedGroup, assignedGroupName: avant.assignedGroupName,
    }).toEqual(avant);
  });
});

describe('ouverteApresRechargement : la liste rechargée ne défait pas un geste', () => {
  const ouverte = conv({ assignedTo: 'u2', assignedToName: 'Bob' });
  const ancienne = conv({ assignedTo: null, assignedToName: null });

  it('sans geste pendant la demande : la conversation de la liste fait foi', () => {
    expect(ouverteApresRechargement(ouverte, [ancienne], false)).toBe(ancienne);
  });

  it('🔴 un geste pendant la demande : la réponse, plus ancienne que lui, ne l’écrase pas', () => {
    expect(ouverteApresRechargement(ouverte, [ancienne], true)).toBe(ouverte);
  });

  it('une conversation sortie de la liste reste affichée telle quelle, et rien d’ouvert reste rien', () => {
    expect(ouverteApresRechargement(ouverte, [], false)).toBe(ouverte);
    expect(ouverteApresRechargement(null, [ancienne], false)).toBeNull();
  });
});
