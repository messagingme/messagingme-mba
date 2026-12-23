import { describe, it, expect } from 'vitest';
import type { Pool } from 'pg';
import { PgEmbeddedSignupStore } from '../src/account/es-store.pg';

/**
 * LE RATTACHEMENT ÉCRIT LA COEXISTENCE (plan `docs/superpowers/plans/2026-10-24-coexistence.md`, tâche 2, migration 0253) :
 * à l'insertion du numéro ET quand il existe déjà (un espace relié par QR code passe en coexistence sur le même numéro,
 * un numéro rattaché de nouveau par la fenêtre ordinaire en sort). La base est simulée : l'écriture réelle est celle de
 * `tests/integration`, jouée en CI.
 */
function fausseBase() {
  const requetes: Array<{ sql: string; params: unknown[] }> = [];
  const repondre = (sql: string, params: unknown[]) => {
    if (/select id from phone_numbers/i.test(sql)) return { rows: [], rowCount: 0 };
    // Le numéro rend la coexistence effective : la valeur reçue, ou celle « en base » (ici vraie) quand elle est `null`.
    if (/insert into phone_numbers/i.test(sql)) return { rows: [{ coexistence: params[5] ?? true }], rowCount: 1 };
    return { rows: [], rowCount: 1 };
  };
  const pool = {
    query: async (sql: string, params?: unknown[]) => { requetes.push({ sql, params: params ?? [] }); return repondre(sql, params ?? []); },
    connect: async () => ({
      query: async (sql: string, params?: unknown[]) => { requetes.push({ sql, params: params ?? [] }); return repondre(sql, params ?? []); },
      release: () => {},
    }),
  } as unknown as Pool;
  return { pool, requetes };
}

const LIAISON = { tenantId: 't1', wabaId: 'waba-1', phoneNumberId: 'pn-1', displayPhoneNumber: '+441555479304', verifiedName: 'Maison' };

describe('linkTenant et la coexistence', () => {
  it('🔴 la colonne est écrite à l’insertion et remplacée sur un numéro déjà là, avec la valeur reçue ; `null` garde celle en base', async () => {
    for (const coexistence of [true, false, null]) {
      const b = fausseBase();
      const effective = await new PgEmbeddedSignupStore(b.pool, { creditOffertMicroEur: 0, creditOffertBusinessMicroEur: 0 }).linkTenant({ ...LIAISON, coexistence });
      const numero = b.requetes.find((q) => /insert into phone_numbers/i.test(q.sql))!;
      const sql = numero.sql.replace(/\s+/g, ' ');
      expect(sql).toContain('insert into phone_numbers (id, waba_id, tenant_id, display_phone_number, verified_name, coexistence)');
      // Un numéro neuf naît hors coexistence quand personne ne sait ; un numéro déjà là garde sa valeur.
      expect(sql).toContain('values ($1, $2, $3, $4, $5, coalesce($6::boolean, false))');
      expect(sql).toContain('coexistence = coalesce($6::boolean, phone_numbers.coexistence)');
      // La garde entre espaces ne bouge pas : un numéro d'un autre espace ne se réécrit pas, coexistence comprise.
      expect(sql).toMatch(/where phone_numbers\.tenant_id = excluded\.tenant_id returning coexistence, \(xmax = 0\) as neuf$/);
      expect(numero.params).toEqual(['pn-1', 'waba-1', 't1', '+441555479304', 'Maison', coexistence]);
      // La valeur effective est rendue : celle qui décide de `/register`.
      expect(effective).toBe(coexistence ?? true);
    }
  });
});
