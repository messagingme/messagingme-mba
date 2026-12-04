import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { decouperInstructions, veutHorsTransaction } from '../src/db/migration-directives';

/**
 * 0346 : l'intégration Google Sheets (tâche 1 du plan `docs/superpowers/plans/2026-12-04-integration-google-sheets.md`),
 * deux tables neuves. Ce que seul le texte tient : dans une transaction, sous un délai de verrou, des tables neuves
 * (aucune réécriture), emportées avec l'espace, une Sheet qui suit la connexion de son espace, aucune répétition
 * `{m,n}` dans une regex (Postgres les borne à 255, et ne s'en plaint qu'à l'évaluation). Les contraintes jouées contre
 * une vraie base : `tests/integration/migration-0346.integration.test.ts`.
 */
const SQL = readFileSync(new URL('../db/migrations/0346_google_sheets.sql', import.meta.url), 'utf8');
const sansCommentaires = (t: string): string => t.split(/\r?\n/).filter((l) => !/^\s*--/.test(l)).join('\n');
const instructions = decouperInstructions(SQL).map(sansCommentaires).map((i) => i.replace(/\s+/g, ' ').replace(/;\s*$/, '').trim()).filter((i) => i !== '');

describe('migration 0346', () => {
  it('🔴 dans une transaction, sous un délai de verrou, sans accent grave : deux tables neuves, idempotentes', () => {
    expect(veutHorsTransaction(SQL)).toBe(false);
    expect(SQL).not.toContain('`');
    expect(instructions[0]).toBe("set local lock_timeout = '5s'");
    expect(instructions).toHaveLength(3);
    expect(instructions[1]).toMatch(/^create table if not exists google_connexions \(/);
    expect(instructions[2]).toMatch(/^create table if not exists google_sheets \(/);
    expect(sansCommentaires(SQL)).not.toMatch(/\balter table\b|\bdrop\b/i);
  });

  it('🔴 la connexion et ses Sheets partent avec l’espace ; une Sheet suit la connexion de son espace', () => {
    expect(instructions[1]).toContain('tenant_id uuid primary key references tenants(id) on delete cascade');
    expect(instructions[2]).toContain('tenant_id uuid not null references google_connexions(tenant_id) on delete cascade');
    expect(instructions[2]).toContain('primary key (tenant_id, spreadsheet_id)');
    // Le membre qui a connecté le compte peut partir : la connexion reste, son sélecteur ne s'ouvre plus à personne.
    expect(instructions[1]).toContain('connecte_par uuid references users(id) on delete set null');
  });

  it('🔴 le jeton est chiffré et borné ; un refus est daté, et seulement un refus', () => {
    expect(instructions[1]).toContain('jeton_chiffre text not null');
    expect(instructions[1]).toContain("etat text not null default 'valide' constraint google_connexions_etat_check check (etat in ('valide', 'refuse'))");
    expect(instructions[1]).toContain("constraint google_connexions_refus_date check ((etat = 'refuse') = (refuse_le is not null))");
  });

  it('🔴 aucune regex ne compte ses répétitions : les longueurs se bornent par char_length', () => {
    expect(sansCommentaires(SQL)).not.toMatch(/~\s*'[^']*\{\d/);
    expect(instructions[2]).toContain("char_length(spreadsheet_id) between 10 and 200 and spreadsheet_id ~ '^[A-Za-z0-9_-]+$'");
  });
});
