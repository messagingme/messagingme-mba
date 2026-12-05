import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { decouperInstructions, veutHorsTransaction } from '../src/db/migration-directives';

/**
 * 0347 : l'intégration WooCommerce, lot 1 (tâche 1 du plan `docs/superpowers/plans/2026-12-05-woocommerce-lot-1-branchement.md`),
 * trois tables neuves. Ce que seul le texte tient : dans une transaction, sous un délai de verrou, des tables neuves
 * (aucune réécriture), emportées avec l'espace, aucune répétition `{m,n}` dans une regex (Postgres les borne à 255, et ne
 * s'en plaint qu'à l'évaluation). Les contraintes jouées contre une vraie base :
 * `tests/integration/migration-0347.integration.test.ts`.
 */
const SQL = readFileSync(new URL('../db/migrations/0347_woocommerce.sql', import.meta.url), 'utf8');
const sansCommentaires = (t: string): string => t.split(/\r?\n/).filter((l) => !/^\s*--/.test(l)).join('\n');
const instructions = decouperInstructions(SQL).map(sansCommentaires).map((i) => i.replace(/\s+/g, ' ').replace(/;\s*$/, '').trim()).filter((i) => i !== '');

describe('migration 0347', () => {
  it('🔴 dans une transaction, sous un délai de verrou, sans accent grave : trois tables neuves et deux index, idempotents', () => {
    expect(veutHorsTransaction(SQL)).toBe(false);
    expect(SQL).not.toContain('`');
    expect(instructions[0]).toBe("set local lock_timeout = '5s'");
    expect(instructions).toHaveLength(6);
    expect(instructions[1]).toMatch(/^create table if not exists woocommerce_boutiques \(/);
    expect(instructions[2]).toMatch(/^create table if not exists woocommerce_autorisations \(/);
    expect(instructions[3]).toMatch(/^create index if not exists woocommerce_autorisations_espace_idx /);
    expect(instructions[4]).toMatch(/^create table if not exists woocommerce_attestations \(/);
    expect(instructions[5]).toMatch(/^create index if not exists woocommerce_attestations_espace_idx /);
    expect(sansCommentaires(SQL)).not.toMatch(/\balter table\b|\bdrop\b/i);
  });

  it('🔴 les trois tables partent avec l’espace ; une boutique par espace, une adresse et un chemin de réception uniques', () => {
    expect(instructions[1]).toContain('tenant_id uuid primary key references tenants(id) on delete cascade');
    expect(instructions[2]).toContain('tenant_id uuid not null references tenants(id) on delete cascade');
    expect(instructions[4]).toContain('tenant_id uuid not null references tenants(id) on delete cascade');
    expect(instructions[1]).toContain('constraint woocommerce_boutiques_adresse_unique unique (adresse)');
    expect(instructions[1]).toContain('constraint woocommerce_boutiques_reception_unique unique (reception)');
  });

  it('🔴 aucune regex ne compte ses répétitions : les longueurs se bornent par char_length', () => {
    expect(sansCommentaires(SQL)).not.toMatch(/~\s*'[^']*\{\d/);
    expect(instructions[1]).toContain("reception ~ '^[a-f0-9]+$' and char_length(reception) = 32");
    expect(instructions[2]).toContain("empreinte ~ '^[a-f0-9]+$' and char_length(empreinte) = 64");
  });
});
