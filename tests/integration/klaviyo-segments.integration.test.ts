import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';

const url = process.env.DATABASE_URL ?? '';

/**
 * LA MIGRATION 0342 contre un VRAI Postgres (intégration Klaviyo, lot B, livraison B0 : la migration seule, avant le code).
 * Ce qu'aucun faux ne prouve : les contraintes relues sous leur nom, les cascades (la fiche emporte ses appartenances et
 * son lien de profil, le segment ses appartenances, l'espace tout), et les refus des colonnes (un état inconnu, un
 * identifiant qui n'est pas fait de lettres et de chiffres). Le store et la synchronisation (B1) ajoutent leurs cas ici.
 *
 * ⚠️ Jamais joué en local contre `DATABASE_URL` (l'ancienne production) : joué par le job `integration`, ou sur le banc
 * PGlite.
 */
describe.skipIf(!url)('les tables de l’intégration Klaviyo (Postgres)', () => {
  let pool: Pool;
  let ici = '';
  let ailleurs = '';

  const espace = async (nom: string): Promise<string> =>
    (await pool.query<{ id: string }>(`insert into tenants (name) values ($1) returning id`, [nom])).rows[0]!.id;
  const fiche = async (t: string, tel: string): Promise<string> =>
    (await pool.query<{ id: string }>(`insert into contacts (tenant_id, phone_e164) values ($1, $2) returning id`, [t, tel])).rows[0]!.id;
  const compte = async (table: string, t: string): Promise<number> =>
    Number((await pool.query<{ n: string }>(`select count(*) as n from ${table} where tenant_id = $1`, [t])).rows[0]!.n);
  const segment = async (t: string, id: string, nom = 'Paniers abandonnés'): Promise<void> => {
    await pool.query(`insert into klaviyo_segments (tenant_id, segment_id, nom, suivi) values ($1, $2, $3, true)`, [t, id, nom]);
  };

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 2 });
    ici = await espace('itest-klaviyo');
    ailleurs = await espace('itest-klaviyo-autre');
  });

  afterAll(async () => {
    await pool.query(`delete from tenants where id = any($1::uuid[])`, [[ici, ailleurs]]);
    await pool.end();
  });

  it('🔴 la migration relue en base : contraintes sous leur nom, cascades, index des cascades', async () => {
    const contraintes = await pool.query<{ conname: string; def: string; confdeltype: string }>(
      `select conname, pg_get_constraintdef(oid) as def, confdeltype from pg_constraint
        where conrelid in ('integration_klaviyo'::regclass, 'klaviyo_attestations'::regclass, 'klaviyo_segments'::regclass,
                           'klaviyo_segment_membres'::regclass, 'klaviyo_profils'::regclass)`);
    const par = new Map(contraintes.rows.map((r) => [r.conname, r]));
    expect(par.get('klaviyo_segment_membres_contact_id_fkey')).toMatchObject({ confdeltype: 'c', def: 'FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE CASCADE' });
    expect(par.get('klaviyo_segment_membres_segment_fkey')).toMatchObject({ confdeltype: 'c', def: 'FOREIGN KEY (tenant_id, segment_id) REFERENCES klaviyo_segments(tenant_id, segment_id) ON DELETE CASCADE' });
    expect(par.get('klaviyo_profils_contact_id_fkey')).toMatchObject({ confdeltype: 'c', def: 'FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE CASCADE' });
    expect(par.get('integration_klaviyo_etat_check')?.def).toBe("CHECK ((etat = ANY (ARRAY['branchee'::text, 'cle_refusee'::text])))");
    expect(par.get('klaviyo_segments_segment_id_check')?.def).toBe("CHECK ((segment_id ~ '^[A-Za-z0-9]{1,64}$'::text))");
    const index = await pool.query<{ indexname: string }>(
      `select indexname from pg_indexes where indexname in ('klaviyo_segment_membres_contact', 'klaviyo_profils_contact', 'klaviyo_attestations_espace_idx')`);
    expect(index.rows.map((r) => r.indexname).sort()).toEqual(['klaviyo_attestations_espace_idx', 'klaviyo_profils_contact', 'klaviyo_segment_membres_contact']);
  });

  it('🔴 la fiche emporte ses appartenances et son lien de profil ; le segment, ses appartenances ; rien ne fuit vers l’autre espace', async () => {
    const lea = await fiche(ici, '+33600000001');
    const marc = await fiche(ici, '+33600000002');
    const voisine = await fiche(ailleurs, '+33600000001');
    await segment(ici, 'Y6nRLr');
    await segment(ailleurs, 'Y6nRLr');
    await pool.query(`insert into klaviyo_segment_membres (tenant_id, segment_id, contact_id) values ($1, 'Y6nRLr', $2), ($1, 'Y6nRLr', $3)`, [ici, lea, marc]);
    await pool.query(`insert into klaviyo_segment_membres (tenant_id, segment_id, contact_id) values ($1, 'Y6nRLr', $2)`, [ailleurs, voisine]);
    await pool.query(`insert into klaviyo_profils (tenant_id, profile_id, contact_id) values ($1, '01GDDKASAP8TKDDA2GRZDSVP4H', $2)`, [ici, lea]);

    await pool.query(`delete from contacts where id = $1`, [lea]);
    expect(await compte('klaviyo_segment_membres', ici)).toBe(1);
    expect(await compte('klaviyo_profils', ici)).toBe(0);
    expect(await compte('klaviyo_segment_membres', ailleurs)).toBe(1);

    await pool.query(`delete from klaviyo_segments where tenant_id = $1 and segment_id = 'Y6nRLr'`, [ici]);
    expect(await compte('klaviyo_segment_membres', ici)).toBe(0);
    expect(await compte('klaviyo_segment_membres', ailleurs)).toBe(1);
  });

  it('🔴 les colonnes refusent ce qui ne vient pas de Klaviyo : un identifiant qui n’est pas alphanumérique, un état inconnu', async () => {
    await expect(pool.query(`insert into klaviyo_segments (tenant_id, segment_id, nom) values ($1, '../x', 'Segment')`, [ici]))
      .rejects.toThrow(/klaviyo_segments_segment_id_check/);
    const f = await fiche(ici, '+33600000003');
    await expect(pool.query(`insert into klaviyo_profils (tenant_id, profile_id, contact_id) values ($1, 'a b', $2)`, [ici, f]))
      .rejects.toThrow(/klaviyo_profils_profile_id_check/);
    await expect(pool.query(`insert into integration_klaviyo (tenant_id, cle_chiffree, etat) values ($1, 'x', 'autre')`, [ici]))
      .rejects.toThrow(/integration_klaviyo_etat_check/);
    await expect(pool.query(`insert into klaviyo_attestations (tenant_id, coche, texte, origine) values ($1, true, 'J’atteste.', 'ailleurs')`, [ici]))
      .rejects.toThrow(/klaviyo_attestations_origine_check/);
  });

  it('l’espace emporte tout : branchement, attestations, segments, appartenances, profils', async () => {
    const t = await espace('itest-klaviyo-cascade');
    const f = await fiche(t, '+33600000004');
    await pool.query(`insert into integration_klaviyo (tenant_id, cle_chiffree) values ($1, 'chiffree')`, [t]);
    await pool.query(`insert into klaviyo_attestations (tenant_id, coche, texte, origine) values ($1, true, 'J’atteste.', 'console')`, [t]);
    await segment(t, 'Abc123');
    await pool.query(`insert into klaviyo_segment_membres (tenant_id, segment_id, contact_id) values ($1, 'Abc123', $2)`, [t, f]);
    await pool.query(`insert into klaviyo_profils (tenant_id, profile_id, contact_id) values ($1, 'P1', $2)`, [t, f]);
    await pool.query(`delete from tenants where id = $1`, [t]);
    for (const table of ['integration_klaviyo', 'klaviyo_attestations', 'klaviyo_segments', 'klaviyo_segment_membres', 'klaviyo_profils']) {
      expect(await compte(table, t), table).toBe(0);
    }
  });
});
