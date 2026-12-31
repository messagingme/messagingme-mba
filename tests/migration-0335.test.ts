import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { decouperInstructions, veutHorsTransaction } from '../src/db/migration-directives';
import { TYPES_EVENEMENT } from '../src/inbox/evenements';

/**
 * 0335 : le journal des conversations apprend les groupes (groupes de l'Inbox, lot 2, plan
 * `docs/superpowers/plans/2026-12-02-groupes-affectation.md`). Elle AJOUTE la colonne `groupe_id` et RELÂCHE le CHECK
 * des types de la frise à `affectee_groupe`, que le code du lot 3 écrit (`envoyerAuGroupe`) : elle passe AVANT lui.
 * L'ancien code n'écrit ni la colonne ni ce type : il y survit. Ses contraintes sont posées NOT VALID, validées par 0336.
 */
const SQL = readFileSync(new URL('../db/migrations/0335_groupes_evenements.sql', import.meta.url), 'utf8');
const sansCommentaires = (t: string): string => t.split(/\r?\n/).filter((l) => !/^\s*--/.test(l)).join('\n');
const instructions = decouperInstructions(SQL).map(sansCommentaires).map((i) => i.replace(/\s+/g, ' ').replace(/;\s*$/, '').trim()).filter((i) => i !== '');

describe('migration 0335', () => {
  it('se joue dans une transaction, sous un lock_timeout de 5 s', () => {
    expect(veutHorsTransaction(SQL)).toBe(false);
    expect(instructions[0]).toBe("set local lock_timeout = '5s'");
  });

  it('🔴 le CHECK de la frise reposé sous son nom, NOT VALID, avec affectee_groupe en dernier : le miroir de TYPES_EVENEMENT moins ce que 0399 a ajouté', () => {
    expect(instructions).toContain('alter table conversation_evenements drop constraint if exists conversation_evenements_type_check');
    const pose = instructions.find((i) => i.startsWith('alter table conversation_evenements add constraint conversation_evenements_type_check'));
    expect(pose).toBeDefined();
    expect(pose).toMatch(/not valid$/);
    const types = [...(pose ?? '').matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(types).toEqual(TYPES_EVENEMENT.filter((t) => t !== 'mise_en_attente' && t !== 'attente_levee'));
    expect(types.at(-1)).toBe('affectee_groupe');
  });

  it('la clé du groupe est vidée à sa suppression, et posée NOT VALID (aucun parcours de la table ici)', () => {
    const cle = instructions.find((i) => i.includes('conversation_evenements_groupe_id_fkey')) ?? '';
    expect(cle).toContain('references groupes (id) on delete set null not valid');
  });
});
