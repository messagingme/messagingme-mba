import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { decouperInstructions, veutHorsTransaction } from '../src/db/migration-directives';
import {
  CLE_CHIFFREE_KLAVIYO_MAX, COMPTE_KLAVIYO_MAX, CURSEUR_KLAVIYO_MAX, MESSAGE_SYNCHRO_KLAVIYO_MAX, MOTIF_ID_KLAVIYO,
  NOM_SEGMENT_KLAVIYO_MAX, SEGMENTS_KLAVIYO_MAX, TEXTE_ATTESTATION_KLAVIYO_MAX,
} from '../src/klaviyo/bornes';

/**
 * 0342 : l'intégration Klaviyo, lot B (plan `docs/superpowers/plans/2026-12-04-klaviyo-lot-b-segments.md`), à appliquer
 * SEULE, avant le code. Ce que seul le texte tient : dans une transaction, sous un délai de verrou (les clés étrangères
 * verrouillent `tenants` et `contacts`, chauds) ; les bornes des colonnes sont celles de `src/klaviyo/bornes.ts` ; les
 * cascades. Le résultat en base : `tests/integration/klaviyo-segments.integration.test.ts`.
 */
const SQL = readFileSync(new URL('../db/migrations/0342_klaviyo_segments.sql', import.meta.url), 'utf8');
const sansCommentaires = (t: string): string => t.split(/\r?\n/).filter((l) => !/^\s*--/.test(l)).join('\n');
const instructions = decouperInstructions(SQL).map(sansCommentaires).map((i) => i.replace(/\s+/g, ' ').replace(/;\s*$/, '').trim()).filter((i) => i !== '');

describe('migration 0342', () => {
  it('🔴 dans une transaction, sous un délai de verrou, sans accent grave ; cinq tables et leurs index', () => {
    expect(veutHorsTransaction(SQL)).toBe(false);
    expect(SQL).not.toContain('`');
    expect(instructions[0]).toBe("set local lock_timeout = '5s'");
    expect(instructions.slice(1).map((i) => i.split(' (')[0])).toEqual([
      'create table if not exists integration_klaviyo',
      'create table if not exists klaviyo_attestations',
      'create index if not exists klaviyo_attestations_espace_idx on klaviyo_attestations',
      'create table if not exists klaviyo_segments',
      'create table if not exists klaviyo_segment_membres',
      'create index if not exists klaviyo_segment_membres_contact on klaviyo_segment_membres',
      'create table if not exists klaviyo_profils',
      'create index if not exists klaviyo_profils_contact on klaviyo_profils',
    ]);
  });

  it('🔴 les bornes des colonnes sont celles du code qui les écrit', () => {
    const motifSql = MOTIF_ID_KLAVIYO;
    expect(SQL).toContain(`check (segment_id ~ '${motifSql}')`);
    expect(SQL).toContain(`check (profile_id ~ '${motifSql}')`);
    expect(SQL).toContain(`check (char_length(nom) between 1 and ${NOM_SEGMENT_KLAVIYO_MAX})`);
    expect(SQL).toContain(`check (char_length(curseur) between 1 and ${CURSEUR_KLAVIYO_MAX})`);
    expect(SQL).toContain(`check (char_length(compte) between 1 and ${COMPTE_KLAVIYO_MAX})`);
    expect(SQL).toContain(`check (char_length(texte) between 1 and ${TEXTE_ATTESTATION_KLAVIYO_MAX})`);
    expect(SQL).toContain(`check (char_length(message) between 1 and ${MESSAGE_SYNCHRO_KLAVIYO_MAX})`);
    expect(SQL).toContain(`check (char_length(cle_chiffree) between 1 and ${CLE_CHIFFREE_KLAVIYO_MAX})`);
    expect(SEGMENTS_KLAVIYO_MAX).toBe(20);
  });

  it('🔴 tout cascade avec l’espace ; les appartenances et les profils avec la fiche ; les appartenances avec le segment', () => {
    const table = (nom: string): string => instructions.find((i) => i.startsWith(`create table if not exists ${nom} (`))!;
    for (const t of ['integration_klaviyo', 'klaviyo_attestations', 'klaviyo_segments', 'klaviyo_profils']) {
      expect(table(t), t).toMatch(/tenant_id uuid (primary key|not null) references tenants\(id\) on delete cascade/);
    }
    expect(table('klaviyo_segment_membres')).toContain('contact_id uuid not null constraint klaviyo_segment_membres_contact_id_fkey references contacts(id) on delete cascade');
    expect(table('klaviyo_segment_membres')).toContain('constraint klaviyo_segment_membres_segment_fkey foreign key (tenant_id, segment_id) references klaviyo_segments (tenant_id, segment_id) on delete cascade');
    expect(table('klaviyo_profils')).toContain('contact_id uuid not null constraint klaviyo_profils_contact_id_fkey references contacts(id) on delete cascade');
  });

  it('les états et issues sont des listes fermées', () => {
    expect(SQL).toContain("check (etat in ('branchee', 'cle_refusee'))");
    expect(SQL).toContain("check (issue in ('lue', 'cle_refusee', 'sans_attestation', 'erreur'))");
    expect(SQL).toContain("check (origine in ('console', 'claude_code'))");
  });
});
