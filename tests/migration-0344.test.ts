import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { decouperInstructions, veutHorsTransaction } from '../src/db/migration-directives';
import { CAUSES_REFUS_SIGNAUX_KLAVIYO } from '../src/klaviyo/bornes';

/**
 * 0344 : la remontée des signaux vers Klaviyo (lot C, plan `docs/superpowers/plans/2026-12-04-klaviyo-lot-c-signaux.md`),
 * des colonnes sur `integration_klaviyo`. Ce que seul le texte tient : dans une transaction, sous un délai de verrou, des
 * colonnes à défaut CONSTANT (aucune réécriture de la table, donc applicable avant le code sans rien bloquer), l'interrupteur
 * et l'option éteints par défaut, la liste fermée des causes de refus égale à celle du code. Le résultat en base :
 * `tests/integration/klaviyo-signaux.integration.test.ts`.
 */
const SQL = readFileSync(new URL('../db/migrations/0344_klaviyo_signaux.sql', import.meta.url), 'utf8');
const sansCommentaires = (t: string): string => t.split(/\r?\n/).filter((l) => !/^\s*--/.test(l)).join('\n');
const instructions = decouperInstructions(SQL).map(sansCommentaires).map((i) => i.replace(/\s+/g, ' ').replace(/;\s*$/, '').trim()).filter((i) => i !== '');

describe('migration 0344', () => {
  it('🔴 dans une transaction, sous un délai de verrou, sans accent grave ; les colonnes, puis leur contrainte commune', () => {
    expect(veutHorsTransaction(SQL)).toBe(false);
    expect(SQL).not.toContain('`');
    expect(instructions[0]).toBe("set local lock_timeout = '5s'");
    expect(instructions).toHaveLength(3);
    expect(instructions[1]).toMatch(/^alter table integration_klaviyo add column if not exists /);
    expect(instructions[2]).toBe('alter table integration_klaviyo add constraint integration_klaviyo_signaux_refus_ensemble '
      + 'check ((signaux_refus is null) = (signaux_refus_le is null))');
  });

  it('🔴 chaque colonne s’ajoute sans réécrire la table : idempotente, à défaut constant ou nulle', () => {
    const colonnes = instructions[1]!.replace(/^alter table integration_klaviyo /, '').split(/, (?=add column)/);
    expect(colonnes.map((c) => c.split(' ')[5])).toEqual([
      'signaux', 'signaux_resume', 'signaux_refus', 'signaux_refus_le', 'signaux_envoyes', 'signaux_envoyes_le', 'signaux_sans_profil',
      'signaux_sans_profil_le',
    ]);
    for (const c of colonnes) {
      expect(c, c).toMatch(/^add column if not exists /);
      // Une colonne NOT NULL porte un défaut constant (false ou 0) ; une fonction volatile réécrirait la table.
      if (/not null/.test(c)) expect(c, c).toMatch(/ not null default (false|0)\b/);
      expect(c, c).not.toMatch(/default (now|gen_random|random)/);
    }
  });

  it('🔴 l’interrupteur et le résumé sont éteints par défaut : rien ne part sans un geste du marchand', () => {
    expect(instructions[1]).toContain('add column if not exists signaux boolean not null default false');
    expect(instructions[1]).toContain('add column if not exists signaux_resume boolean not null default false');
  });

  it('les causes de refus sont celles du code ; les comptes ne descendent pas sous zéro', () => {
    expect(SQL).toContain(`check (signaux_refus in (${CAUSES_REFUS_SIGNAUX_KLAVIYO.map((c) => `'${c}'`).join(', ')}))`);
    expect(SQL).toContain('check (signaux_envoyes >= 0)');
    expect(SQL).toContain('check (signaux_sans_profil >= 0)');
  });
});
