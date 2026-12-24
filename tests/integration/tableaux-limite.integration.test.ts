import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { NomDeTableauDejaPris, PgWorkflowReportStore } from '../../src/workflow/reports.pg';
import { DROITS, type Offre } from '../../src/offres/offres';
import { LimiteOffreError } from '../../src/offres/refus';

/**
 * LA LIMITE DE TABLEAUX DE L'OFFRE (spec Business, lot 2), sur une vraie base : 4 en Business, sans limite en Entreprise, la
 * création seule refusée. L'écran, l'outil MCP et le CSM écrivent tous par ce magasin.
 *
 * ⚠️ Ne PAS le lancer en local contre le `DATABASE_URL` du `.env` : la CI monte un Postgres jetable (job `integration`).
 */
const url = process.env.DATABASE_URL ?? '';
const MESURES = [{ cle: 'n1|sent', label: 'n1|sent', kind: 'sent', handle: null }];

describe.skipIf(!url)('la limite de tableaux de l’offre', () => {
  let pool: Pool;
  let t = '';
  let voisin = '';
  let wf = '';
  let wfVoisin = '';
  const magasin = (offre: Offre): PgWorkflowReportStore =>
    new PgWorkflowReportStore(pool, { offreDe: async () => ({ offre, droits: DROITS[offre], retourEnBaseLe: null, agence: null }) });
  const creer = (m: PgWorkflowReportStore, name: string) => m.save(t, { workflowId: wf, name, mesures: MESURES });

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    const espace = async (nom: string) => (await pool.query<{ id: string }>('insert into tenants (name) values ($1) returning id', [nom])).rows[0]!.id;
    const scenario = async (de: string) => (await pool.query<{ id: string }>(`insert into workflows (tenant_id, name) values ($1, 'itest-tableaux') returning id`, [de])).rows[0]!.id;
    t = await espace('itest-limite-tableaux');
    voisin = await espace('itest-limite-tableaux-voisin');
    wf = await scenario(t);
    wfVoisin = await scenario(voisin);
  });
  beforeEach(async () => { await pool.query('delete from workflow_reports where tenant_id = any($1::uuid[])', [[t, voisin]]); });
  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [[t, voisin]]);
    await pool.end();
  });

  it('🔴 le cinquième tableau d’un Business est refusé ; en supprimer un rend la place ; ceux d’un autre espace ne comptent pas', async () => {
    const m = magasin('business');
    await m.save(voisin, { workflowId: wfVoisin, name: 'Chez le voisin', mesures: MESURES });
    for (const n of ['A', 'B', 'C', 'D']) await expect(creer(m, n)).resolves.toMatchObject({ name: n, workflowId: wf, mesures: MESURES });
    const refus = await creer(m, 'E').catch((e: unknown) => e);
    expect(refus).toBeInstanceOf(LimiteOffreError);
    expect(refus).toMatchObject({ limite: 'tableaux', max: 4, message: expect.stringContaining('Passez en Entreprise') });
    const liste = await m.list(t);
    expect(liste).toHaveLength(4);
    await m.remove(t, liste[0]!.id);
    await expect(creer(m, 'E')).resolves.toMatchObject({ name: 'E' });
  });

  it('🔴 un espace au-dessus (descendu de l’Entreprise) garde ses tableaux et les modifie, sans en créer', async () => {
    for (const n of ['A', 'B', 'C', 'D', 'E']) await creer(magasin('entreprise'), n);
    const m = magasin('business');
    const a = (await m.list(t)).find((x) => x.name === 'A')!;
    await expect(m.save(t, { id: a.id, workflowId: wf, name: 'A bis', mesures: MESURES })).resolves.toMatchObject({ id: a.id, name: 'A bis' });
    await expect(creer(m, 'F')).rejects.toBeInstanceOf(LimiteOffreError);
    expect(await m.list(t)).toHaveLength(5);
  });

  it('un nom déjà pris reste un conflit, un identifiant inconnu rend null, jamais la limite', async () => {
    const m = magasin('business');
    await creer(m, 'A');
    await expect(creer(m, 'A')).rejects.toBeInstanceOf(NomDeTableauDejaPris);
    await expect(m.save(t, { id: '00000000-0000-4000-8000-000000000001', workflowId: wf, name: 'X', mesures: MESURES })).resolves.toBeNull();
  });
});
