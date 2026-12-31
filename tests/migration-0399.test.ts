import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { decouperInstructions, veutHorsTransaction } from '../src/db/migration-directives';
import { TYPES_EVENEMENT } from '../src/inbox/evenements';

/**
 * 0398 à 0400 : le statut « En attente » d'une conversation (plan
 * `docs/superpowers/plans/2026-12-31-team-performance-en-attente.md`, lot A).
 *
 * 0398 AJOUTE `conversations.en_attente_le`, que l'écriture de chaque message reçu nommera : elle passe AVANT ce code.
 * 0399 RELÂCHE le CHECK des types de la frise à `mise_en_attente` et `attente_levee`, posé NOT VALID ; 0400 le valide.
 * L'ancien code n'écrit ni la colonne ni ces deux types : il y survit.
 *
 * 🔴 TROIS FICHIERS, donc trois transactions, et c'est voulu : un message entrant écrit `conversations` puis
 * `conversation_evenements`. Tenir un verrou fort sur les deux dans la même transaction ouvrirait une fenêtre
 * d'interblocage avec le chemin le plus chaud du produit (la leçon de 0334 et 0335). Et la validation, dans la
 * transaction de l'`ADD`, garderait son verrou fort pendant tout le parcours de la table.
 */
const lire = (nom: string): string => readFileSync(new URL(`../db/migrations/${nom}`, import.meta.url), 'utf8');
const sansCommentaires = (t: string): string => t.split(/\r?\n/).filter((l) => !/^\s*--/.test(l)).join('\n');
const instructionsDe = (sql: string): string[] =>
  decouperInstructions(sql).map(sansCommentaires).map((i) => i.replace(/\s+/g, ' ').replace(/;\s*$/, '').trim()).filter((i) => i !== '');

const COLONNE = lire('0398_conversation_en_attente.sql');
const TYPES = lire('0399_evenements_attente.sql');
const VALIDATION = lire('0400_evenements_attente_valider.sql');
const VERROU = "set local lock_timeout = '5s'";

describe('migrations 0398 à 0400 : « En attente »', () => {
  it('chacune se joue dans une transaction, sous un lock_timeout de 5 s', () => {
    for (const sql of [COLONNE, TYPES, VALIDATION]) {
      expect(veutHorsTransaction(sql)).toBe(false);
      expect(instructionsDe(sql)[0]).toBe(VERROU);
    }
  });

  it('0398 : une colonne datée, nulle, sans défaut ni index, et rien d’autre', () => {
    // Nulle sans défaut : aucune conversation existante ne change de dossier au déploiement, et rien n'est réécrit.
    expect(instructionsDe(COLONNE)).toEqual([VERROU, 'alter table conversations add column if not exists en_attente_le timestamptz']);
  });

  it('🔴 0399 : le CHECK de la frise reposé sous son nom, NOT VALID, les deux types neufs en dernier : le miroir EXACT de TYPES_EVENEMENT', () => {
    const instructions = instructionsDe(TYPES);
    expect(instructions).toContain('alter table conversation_evenements drop constraint if exists conversation_evenements_type_check');
    const pose = instructions.find((i) => i.startsWith('alter table conversation_evenements add constraint conversation_evenements_type_check'));
    expect(pose).toBeDefined();
    expect(pose).toMatch(/not valid$/);
    const types = [...(pose ?? '').matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(types).toEqual([...TYPES_EVENEMENT]);
    expect(types.slice(-2)).toEqual(['mise_en_attente', 'attente_levee']);
  });

  it('🔴 0399 et 0400 ne touchent que le journal : jamais les deux tables chaudes dans la même transaction', () => {
    for (const sql of [TYPES, VALIDATION]) {
      for (const i of instructionsDe(sql).slice(1)) expect(i).toMatch(/^alter table conversation_evenements /);
    }
  });

  it('0400 : la validation seule, dans sa propre transaction', () => {
    expect(instructionsDe(VALIDATION)).toEqual([VERROU, 'alter table conversation_evenements validate constraint conversation_evenements_type_check']);
  });
});
