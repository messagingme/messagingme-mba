import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { decouperInstructions, veutHorsTransaction } from '../src/db/migration-directives';

/**
 * 0395 : les abonnements d'une IA connectée, dans la table des adresses de webhooks sortants. Ce que seul le texte tient :
 * une transaction sous un délai de verrou, trois colonnes nullables sans défaut, et la contrainte qui les lie. Contre une
 * vraie base : `tests/integration/evenements-ia.integration.test.ts`, avec le code qui les écrit.
 */
const SQL = readFileSync(new URL('../db/migrations/0395_abonnements_ia.sql', import.meta.url), 'utf8');
const sansCommentaires = (t: string): string => t.split(/\r?\n/).filter((l) => !/^\s*--/.test(l)).join('\n');
const instructions = decouperInstructions(SQL).map(sansCommentaires).map((i) => i.replace(/\s+/g, ' ').replace(/;\s*$/, '').trim()).filter((i) => i !== '');

describe('migration 0395', () => {
  it('🔴 dans une transaction, sous un délai de verrou', () => {
    expect(veutHorsTransaction(SQL)).toBe(false);
    expect(instructions[0]).toBe("set local lock_timeout = '5s'");
  });

  it('🔴 trois colonnes nullables et sans défaut : l’ancien code les ignore, et aucune ligne en place ne bouge', () => {
    expect(instructions.filter((i) => i.includes('add column'))).toEqual([
      'alter table adresses_evenements add column if not exists ia_evenement text',
      'alter table adresses_evenements add column if not exists ia_arguments jsonb',
      'alter table adresses_evenements add column if not exists expire_le timestamptz',
    ]);
  });

  it('🔴 les trois se posent ensemble ou pas du tout : un abonnement a toujours une fin, une adresse n’en a jamais', () => {
    const chk = instructions.find((i) => i.includes('add constraint adresses_evenements_ia_chk'))!;
    expect(chk).toContain('(ia_evenement is null and ia_arguments is null and expire_le is null) or (ia_evenement is not null');
    expect(chk).toContain('expire_le is not null');
    expect(instructions.indexOf('alter table adresses_evenements drop constraint if exists adresses_evenements_ia_chk')).toBeLessThan(instructions.indexOf(chk));
  });
});
