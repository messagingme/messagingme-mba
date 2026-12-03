import { describe, it, expect } from 'vitest';
import { choisirDestinataire, type Candidat } from '../src/inbox/distribution';

/**
 * LE CHOIX DU DESTINATAIRE D'UN GROUPE (plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`, tâche 3.3).
 * L'aléa est fixé : un tirage se rejoue à l'identique, et chaque borne du tirage pondéré se vérifie.
 */

const J = (jour: number): Date => new Date(Date.UTC(2026, 11, jour));
const c = (userId: string, o: Partial<Candidat> = {}): Candidat => ({ userId, poids: 100, derniereReceptionLe: null, entreLe: J(1), ...o });
const fixe = (x: number) => () => x;

describe('choisirDestinataire : la règle « aucune » et le groupe vide', () => {
  it('« aucune » ne choisit jamais personne, même avec des candidats', () => {
    expect(choisirDestinataire('aucune', [c('a')], fixe(0))).toBeNull();
  });

  it('sans candidat, personne, quelle que soit la règle', () => {
    expect(choisirDestinataire('hasard', [], fixe(0))).toBeNull();
    expect(choisirDestinataire('tour_de_role', [], fixe(0))).toBeNull();
  });
});

describe('choisirDestinataire : au hasard, selon le poids', () => {
  // Ordre stable par identifiant : a (100), b (50), c (50) font un total de 200, a couvre [0, 100[, b [100, 150[, c [150, 200[.
  const equipe = [c('c', { poids: 50 }), c('a'), c('b', { poids: 50 })];

  it.each([[0, 'a'], [0.49, 'a'], [0.5, 'b'], [0.74, 'b'], [0.75, 'c'], [0.999, 'c']])('aléa %f : %s', (x, attendu) => {
    expect(choisirDestinataire('hasard', equipe, fixe(x))).toBe(attendu);
  });

  it('🔴 un poids 0 ne reçoit jamais rien', () => {
    const equipe0 = [c('a', { poids: 0 }), c('b', { poids: 100 })];
    for (const x of [0, 0.3, 0.999]) expect(choisirDestinataire('hasard', equipe0, fixe(x))).toBe('b');
  });

  it('🔴 tous à 0 : personne, la conversation reste au groupe', () => {
    expect(choisirDestinataire('hasard', [c('a', { poids: 0 }), c('b', { poids: 0 })], fixe(0.5))).toBeNull();
  });

  it('un aléa hors de [0, 1[ ne sort jamais du tirage', () => {
    expect(choisirDestinataire('hasard', equipe, fixe(1))).toBe('c');
    expect(choisirDestinataire('hasard', equipe, fixe(-3))).toBe('a');
  });

  it('l’ordre où la base rend les candidats ne change pas le tirage', () => {
    expect(choisirDestinataire('hasard', [...equipe].reverse(), fixe(0.6))).toBe(choisirDestinataire('hasard', equipe, fixe(0.6)));
  });
});

describe('choisirDestinataire : chacun son tour', () => {
  it('🔴 qui n’a jamais reçu passe d’abord', () => {
    expect(choisirDestinataire('tour_de_role', [c('a', { derniereReceptionLe: J(5) }), c('b')], fixe(0))).toBe('b');
  });

  it('puis la réception la plus ancienne', () => {
    expect(choisirDestinataire('tour_de_role', [c('a', { derniereReceptionLe: J(5) }), c('b', { derniereReceptionLe: J(3) })], fixe(0))).toBe('b');
  });

  it('à égalité, l’entrée la plus ancienne dans le groupe, puis l’identifiant', () => {
    expect(choisirDestinataire('tour_de_role', [c('a', { entreLe: J(4) }), c('b', { entreLe: J(2) })], fixe(0))).toBe('b');
    expect(choisirDestinataire('tour_de_role', [c('b'), c('a')], fixe(0))).toBe('a');
  });

  it('le poids n’y joue pas, même à 0', () => {
    expect(choisirDestinataire('tour_de_role', [c('a', { poids: 0 })], fixe(0))).toBe('a');
  });

  it('🔴 trois envois de suite alternent entre deux agents (A, B, A)', () => {
    const equipe = [c('a'), c('b', { entreLe: J(2) })];
    const recus: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const qui = choisirDestinataire('tour_de_role', equipe, fixe(0))!;
      recus.push(qui);
      equipe.find((x) => x.userId === qui)!.derniereReceptionLe = J(10 + i);
    }
    expect(recus).toEqual(['a', 'b', 'a']);
  });
});
