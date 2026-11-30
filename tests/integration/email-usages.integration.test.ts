import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgEmailAccountStore } from '../../src/email/account-store.pg';
import { PgEmailTemplateStore } from '../../src/email/template-store.pg';

/**
 * LES SCÉNARIOS QUI ENVOIENT PAR UNE BOÎTE OU UN MODÈLE D'E-MAIL (B10, livraison 7b), contre une VRAIE base : la requête
 * décide si un changement passe au oui d'un admin, et seul Postgres dit ce que l'opérateur `@>` retrouve dans un graphe.
 * Trop étroite, un modèle qu'un scénario envoie (en ligne, à son heure programmée, ou à la publication de son brouillon)
 * se changerait sans clic ; trop large, un autre espace imposerait un clic pour rien.
 */
const url = process.env.DATABASE_URL ?? '';

describe.skipIf(!url)('les scénarios qui envoient par une boîte ou un modèle (B10, livraison 7b)', () => {
  let pool: Pool;
  let tenantId: string;
  let autreTenant: string;
  const BOITE = '0a0a0a0a-1111-4111-8111-111111111111';
  const MODELE = '0b0b0b0b-2222-4222-8222-222222222222';
  const graphe = (data: Record<string, string>) => JSON.stringify({
    nodes: [{ id: 'n1', type: 'message', data: { text: 'Bonjour' } }, { id: 'n2', type: 'email', data: { ...data, to: 'contact.email' } }],
    edges: [],
  });

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-email-usages') returning id`)).rows[0]!.id;
    autreTenant = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-email-usages-autre') returning id`)).rows[0]!.id;
    const inserer = async (tenant: string, nom: string, publie: string, brouillon: string | null = null, programme: string | null = null) => {
      await pool.query(
        `insert into workflows (tenant_id, name, graph, draft_graph, programmed_graph) values ($1, $2, $3::jsonb, $4::jsonb, $5::jsonb)`,
        [tenant, nom, publie, brouillon, programme],
      );
    };
    const vide = JSON.stringify({ nodes: [], edges: [] });
    await inserer(tenantId, 'Relance devis', graphe({ emailAccountId: BOITE, templateId: MODELE }));
    await inserer(tenantId, 'bienvenue', graphe({ emailAccountId: BOITE, templateId: '0c0c0c0c-3333-4333-8333-333333333333' }));
    // Le brouillon compte : sa page de publication ne montre pas le contenu du modèle.
    await inserer(tenantId, 'Brouillon', vide, graphe({ emailAccountId: BOITE, templateId: MODELE }));
    // La publication programmée compte : elle met le bloc en ligne à son heure, sans nouveau clic.
    await inserer(tenantId, 'Programmé', vide, null, graphe({ emailAccountId: BOITE, templateId: MODELE }));
    // Un scénario sans bloc d'e-mail ne compte pas.
    await inserer(tenantId, 'Accueil', vide, vide, vide);
    await inserer(autreTenant, 'Ailleurs', graphe({ emailAccountId: BOITE, templateId: MODELE }));
  });

  afterAll(async () => {
    await pool.query(`delete from tenants where id = any($1::uuid[])`, [[tenantId, autreTenant]]);
    await pool.end();
  });

  it('🔴 une boîte : les scénarios de CET espace dont un graphe (en ligne, programmé, brouillon) la désigne, triés par nom', async () => {
    expect(await new PgEmailAccountStore(pool).scenariosQuiEnvoient(tenantId, BOITE)).toEqual(['bienvenue', 'Brouillon', 'Programmé', 'Relance devis']);
    expect(await new PgEmailAccountStore(pool).scenariosQuiEnvoient(autreTenant, BOITE)).toEqual(['Ailleurs']);
    expect(await new PgEmailAccountStore(pool).scenariosQuiEnvoient(tenantId, MODELE)).toEqual([]);
  });

  it('🔴 un modèle : le même filtre, un autre modèle du même bloc ne compte pas', async () => {
    expect(await new PgEmailTemplateStore(pool).scenariosQuiEnvoient(tenantId, MODELE)).toEqual(['Brouillon', 'Programmé', 'Relance devis']);
    expect(await new PgEmailTemplateStore(pool).scenariosQuiEnvoient(tenantId, BOITE)).toEqual([]);
  });
});
