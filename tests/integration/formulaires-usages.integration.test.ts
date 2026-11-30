import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgFlowStore } from '../../src/flow/store.pg';

/**
 * LES SCÉNARIOS QUI ENVOIENT UN FORMULAIRE WHATSAPP (B10, livraison 7c), contre une VRAIE base : la lecture commune des
 * blocs (`src/workflow/scenarios-du-bloc.pg.ts`) nomme ceux que la page du oui montre, et seul Postgres dit ce que
 * l'opérateur `@>` retrouve dans un graphe. Les trois graphes d'un scénario comptent, un bloc d'un autre type non, un
 * autre espace jamais.
 */
const url = process.env.DATABASE_URL ?? '';

describe.skipIf(!url)('les scénarios qui envoient un formulaire (B10, livraison 7c)', () => {
  let pool: Pool;
  let tenantId: string;
  let autreTenant: string;
  const FORMULAIRE = '1234567890123456';
  const AUTRE_FORMULAIRE = '9999999999999999';
  const graphe = (type: string, flowId: string) => JSON.stringify({
    nodes: [{ id: 'n1', type: 'message', data: { text: 'Bonjour' } }, { id: 'n2', type, data: { flowId, flowName: 'Inscription', body: 'Remplissez', cta: 'Ouvrir' } }],
    edges: [],
  });
  const vide = JSON.stringify({ nodes: [], edges: [] });

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-formulaires-usages') returning id`)).rows[0]!.id;
    autreTenant = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-formulaires-usages-autre') returning id`)).rows[0]!.id;
    const inserer = async (tenant: string, nom: string, publie: string, brouillon: string | null = null, programme: string | null = null) => {
      await pool.query(
        `insert into workflows (tenant_id, name, graph, draft_graph, programmed_graph) values ($1, $2, $3::jsonb, $4::jsonb, $5::jsonb)`,
        [tenant, nom, publie, brouillon, programme],
      );
    };
    await inserer(tenantId, 'Relance', graphe('flow', FORMULAIRE));
    // Le brouillon et la publication programmée comptent : l'un se publie sans montrer le formulaire, l'autre sans clic.
    await inserer(tenantId, 'brouillon', vide, graphe('flow', FORMULAIRE));
    await inserer(tenantId, 'Programmé', vide, null, graphe('flow', FORMULAIRE));
    await inserer(tenantId, 'Autre formulaire', graphe('flow', AUTRE_FORMULAIRE));
    // Un bloc d'un autre type qui porterait le même identifiant ne compte pas.
    await inserer(tenantId, 'Envoi de mail', graphe('email', FORMULAIRE));
    await inserer(autreTenant, 'Ailleurs', graphe('flow', FORMULAIRE));
  });

  afterAll(async () => {
    await pool.query(`delete from tenants where id = any($1::uuid[])`, [[tenantId, autreTenant]]);
    await pool.end();
  });

  it('🔴 les scénarios de CET espace dont un bloc « Formulaire » le désigne, en ligne, programmé ou en brouillon, triés par nom', async () => {
    const depot = new PgFlowStore(pool);
    expect(await depot.scenariosQuiEnvoient(tenantId, FORMULAIRE)).toEqual(['brouillon', 'Programmé', 'Relance']);
    expect(await depot.scenariosQuiEnvoient(autreTenant, FORMULAIRE)).toEqual(['Ailleurs']);
    expect(await depot.scenariosQuiEnvoient(tenantId, AUTRE_FORMULAIRE)).toEqual(['Autre formulaire']);
  });
});
