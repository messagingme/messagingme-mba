import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { decouperInstructions, veutHorsTransaction } from '../src/db/migration-directives';
import { PLAGES_AGENT, PLAGE_AGENT_DEFAUT } from '../src/repondeur/mode';

/**
 * 0401 : la plage de l'agent IA répondeur. Elle AJOUTE une colonne à défaut constant : l'ancien code l'ignore, et son
 * défaut est exactement ce qu'il fait (répondre à toute heure). Elle passe AVANT le code, qui la lit sur chaque message
 * entrant sans suite et l'écrit avec « Qui répond au client ».
 */
const SQL = readFileSync(new URL('../db/migrations/0401_repondeur_agent_plage.sql', import.meta.url), 'utf8');
const sansCommentaires = (t: string): string => t.split(/\r?\n/).filter((l) => !/^\s*--/.test(l)).join('\n');
const instructions = decouperInstructions(SQL).map(sansCommentaires).map((i) => i.replace(/\s+/g, ' ').replace(/;\s*$/, '').trim()).filter((i) => i !== '');

describe('migration 0401', () => {
  it('🔴 la colonne naît non nulle, avec le défaut du code (`PLAGE_AGENT_DEFAUT`) : aucune réécriture, aucun espace sans plage', () => {
    expect(instructions).toContain(`alter table tenant_settings add column if not exists repondeur_agent_plage text not null default '${PLAGE_AGENT_DEFAUT}'`);
  });

  it('🔴 le CHECK, sous son nom, est EXACTEMENT la liste du code (`PLAGES_AGENT`)', () => {
    const chk = instructions.find((i) => i.startsWith('alter table tenant_settings add constraint tenant_settings_repondeur_agent_plage_chk'));
    expect([...(chk ?? '').matchAll(/'([a-z_]+)'/g)].map((m) => m[1])).toEqual([...PLAGES_AGENT]);
    expect(instructions).toContain('alter table tenant_settings drop constraint if exists tenant_settings_repondeur_agent_plage_chk');
  });

  it('🔴 aucun CHECK ne lie la plage au mode : un retour arrière d’image ne doit pas faire échouer un changement de répondeur', () => {
    expect(sansCommentaires(SQL)).not.toMatch(/repondeur_agent_plage[^;]*repondeur_mode|repondeur_mode[^;]*repondeur_agent_plage/);
  });

  it('dans une transaction ordinaire, avec son délai de verrou, et sans accent grave', () => {
    expect(veutHorsTransaction(SQL)).toBe(false);
    expect(instructions[0]).toBe("set local lock_timeout = '5s'");
    expect(SQL).not.toContain('`');
  });
});
