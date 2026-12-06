import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { decouperInstructions, veutHorsTransaction } from '../src/db/migration-directives';

/**
 * 0348 : l'intégration WooCommerce, lot 2 (tâche 1 du plan `docs/superpowers/plans/2026-12-06-woocommerce-lot-2-messages-de-commande.md`).
 * Ce que seul le texte tient : dans une transaction, sous un délai de verrou, deux tables neuves, deux colonnes ajoutées,
 * trois CHECK relâchés et reposés `NOT VALID` (aucune validation sous verrou de `contacts`), aucune répétition `{m,n}`
 * dans une regex. Les contraintes jouées contre une vraie base : `tests/integration/migration-0348.integration.test.ts`.
 */
const SQL = readFileSync(new URL('../db/migrations/0348_woocommerce_automations.sql', import.meta.url), 'utf8');
const sansCommentaires = (t: string): string => t.split(/\r?\n/).filter((l) => !/^\s*--/.test(l)).join('\n');
const instructions = decouperInstructions(SQL).map(sansCommentaires).map((i) => i.replace(/\s+/g, ' ').replace(/;\s*$/, '').trim()).filter((i) => i !== '');

describe('migration 0348', () => {
  it('🔴 dans une transaction, sous un délai de verrou, sans accent grave', () => {
    expect(veutHorsTransaction(SQL)).toBe(false);
    expect(SQL).not.toContain('`');
    expect(instructions[0]).toBe("set local lock_timeout = '5s'");
    expect(sansCommentaires(SQL)).not.toMatch(/~\s*'[^']*\{\d/);
  });

  it('🔴 deux tables neuves emportées avec l’espace, une ligne de scénario emportée avec son scénario', () => {
    const lignes = instructions.find((i) => i.startsWith('create table if not exists woocommerce_lignes ('))!;
    const evenements = instructions.find((i) => i.startsWith('create table if not exists woocommerce_evenements ('))!;
    expect(lignes).toContain('tenant_id uuid not null references tenants(id) on delete cascade');
    expect(lignes).toContain('workflow_id uuid not null references workflows(id) on delete cascade');
    expect(lignes).toContain('primary key (tenant_id, evenement)');
    expect(evenements).toContain('tenant_id uuid not null references tenants(id) on delete cascade');
    expect(evenements).toContain('primary key (tenant_id, cle)');
  });

  it('🔴 les trois CHECK relâchés gardent leurs valeurs, reçoivent woocommerce, et sont reposés NOT VALID', () => {
    const attendus = [
      "alter table workflows add constraint workflows_rayon_chk check (rayon in ('general', 'shopify', 'hubspot', 'woocommerce')) not valid",
      "alter table automations add constraint automations_rayon_chk check (rayon in ('general', 'shopify', 'hubspot', 'woocommerce')) not valid",
      "alter table contacts add constraint contacts_nee_de_check check (nee_de in ('shopify', 'woocommerce')) not valid",
    ];
    for (const a of attendus) expect(instructions).toContain(a);
    for (const c of ['workflows_rayon_chk', 'automations_rayon_chk', 'contacts_nee_de_check']) {
      const drop = instructions.findIndex((i) => i.endsWith(`drop constraint if exists ${c}`));
      const add = instructions.findIndex((i) => i.includes(`add constraint ${c} `));
      expect(drop, c).toBeGreaterThan(0);
      expect(add, c).toBe(drop + 1);
    }
    expect(sansCommentaires(SQL)).not.toMatch(/\bvalidate constraint\b/i);
  });

  it('deux colonnes ajoutées à woocommerce_boutiques, sans défaut ni contrainte (instantanées)', () => {
    expect(instructions).toContain('alter table woocommerce_boutiques add column if not exists relue_jusqua timestamptz');
    expect(instructions).toContain('alter table woocommerce_boutiques add column if not exists dernier_evenement_le timestamptz');
  });
});
