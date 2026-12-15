import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgAuditStore } from '../../src/audit/store.pg';
import { FENETRE_SANS_RETOUR_DITE_MS } from '../../src/otp/etat-connexion';

/**
 * LA DERNIÈRE FENÊTRE DE META SANS RETOUR SUR UNE VRAIE BASE (lot 1 du plan
 * `docs/superpowers/plans/2026-12-15-parcours-connexion-disseque.md`) : ce que l'attente de Claude relit au journal de
 * l'espace (`PgAuditStore.derniere`), dans l'heure seulement, et celle de SON espace. Les lignes de journal partent à
 * l'archive avec leurs espaces (`delete from tenants`, migration 0354).
 *
 * ⚠️ CI SEULEMENT : le `DATABASE_URL` local est l'ancienne production.
 */
const url = process.env.DATABASE_URL ?? '';

describe.skipIf(!url)('la dernière fenêtre de Meta sans retour', () => {
  let pool: Pool;
  const crees: string[] = [];
  const espace = async (nom: string): Promise<string> => {
    const id = (await pool.query<{ id: string }>(`insert into tenants (name) values ($1) returning id`, [nom])).rows[0]!.id;
    crees.push(id);
    return id;
  };
  const ligne = async (t: string, minutes: number, action: string) => {
    await pool.query(
      `insert into audit_log (tenant_id, action, target_kind, target_id, canal, at)
       values ($1, $2, 'tenant', $4, 'console', now() - make_interval(mins => $3))`,
      // L'identifiant deux fois : la même variable ne peut pas être à la fois un uuid et un texte (42P08 en CI).
      [t, action, minutes, t],
    );
  };

  beforeAll(() => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 3 });
  });

  afterAll(async () => {
    if (crees.length) await pool.query('delete from tenants where id = any($1::uuid[])', [crees]);
    await pool.end();
  });

  it('🔴 la dernière fenêtre sans retour, dans l’heure seulement, et celle de SON espace', async () => {
    const t = await espace('itest-parcours-sans-retour');
    const autre = await espace('itest-parcours-sans-retour-autre');
    const audit = new PgAuditStore(pool);
    expect(await audit.derniere(t, 'numero.contact_perdu', FENETRE_SANS_RETOUR_DITE_MS)).toBeNull();
    await ligne(t, 90, 'numero.contact_perdu');
    expect(await audit.derniere(t, 'numero.contact_perdu', FENETRE_SANS_RETOUR_DITE_MS)).toBeNull();
    await ligne(t, 20, 'numero.contact_perdu');
    await ligne(t, 10, 'numero.contact_perdu');
    await ligne(autre, 1, 'numero.contact_perdu');
    const le = await audit.derniere(t, 'numero.contact_perdu', FENETRE_SANS_RETOUR_DITE_MS);
    expect(le).not.toBeNull();
    expect(Date.now() - le!.getTime()).toBeGreaterThan(9 * 60_000);
    expect(Date.now() - le!.getTime()).toBeLessThan(11 * 60_000);
    // Une autre action de l'espace, plus récente, ne compte pas.
    await ligne(t, 2, 'numero.connecte');
    expect((await audit.derniere(t, 'numero.contact_perdu', FENETRE_SANS_RETOUR_DITE_MS))!.getTime()).toBe(le!.getTime());
  });
});
