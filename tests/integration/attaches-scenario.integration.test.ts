import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgWorkflowStore } from '../../src/workflow/store.pg';
import { PgToolCatalog } from '../../src/agent/catalog.pg';

const url = process.env.DATABASE_URL ?? '';

/**
 * CE QUI TIENT ENCORE À UN SCÉNARIO, EN BASE (lot 1 du CSM virtuel, B10, livraison 7g-6) : ce que `get_scenario` rend avec
 * ses départs, et ce que la page du oui de sa suppression dit et que sa garde porte. Les parcours en attente ou endormis
 * (pas ceux qui sont finis ou passés à l'équipe), les outils d'agent qui le visent par leur cible ou une étape de leur
 * enchaînement (le prédicat de `retirerAutonomieVisant`, sans tenir compte de la casse de l'identifiant), son lien d'essai,
 * et les brouillons qui le nomment (campagne, étage d'une campagne, publicité) ; jamais ceux d'un autre scénario, rien pour
 * un autre espace.
 *
 * Jamais joué en local (le DATABASE_URL local pointe l'ancienne production), joué par le job `integration`.
 */
describe.skipIf(!url)('ce qui tient encore à un scénario (Postgres)', () => {
  let pool: Pool;
  let tenantId = '';
  let autre = '';
  let scenario = '';
  let ailleurs = '';
  let panier = '';
  let agentId = '';
  let adminId = '';
  const RIEN = { campagnes: [], publicites: [] };
  const lancer = (workflowId: string, name: string) => ({
    handler: 'lancer_scenario', cible: { handler: 'lancer_scenario' as const, workflowId }, name, title: 'Lancer',
    description: 'Lance.', nePasUtiliser: 'Pas au hasard.', params: [], risk: 'irreversible' as const,
  });
  const enchainer = (workflowId: string, name: string) => ({
    handler: 'enchainer',
    cible: { handler: 'enchainer' as const, etapes: [{ type: 'tag' as const, tag: 'x' }, { type: 'scenario' as const, workflowId }] },
    name, title: 'Enchaîner', description: 'Enchaîne.', nePasUtiliser: '', params: [], risk: 'irreversible' as const,
  });
  /** Une campagne, en brouillon ou non, qui nomme un scénario à son ouverture (ou aucun, pour la viser par un étage). */
  const campagne = async (t: string, nom: string, statut: string, workflowId: string | null): Promise<string> => (await pool.query<{ id: string }>(
    `insert into campaigns (tenant_id, phone_number_id, name, category, template_name, template_language, status, workflow_id)
     values ($1, 'p', $2, 'marketing', 'relance', 'fr', $3, $4) returning id`,
    [t, nom, statut, workflowId],
  )).rows[0]!.id;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 4 });
    tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-attaches') returning id`)).rows[0]!.id;
    autre = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-attaches-autre') returning id`)).rows[0]!.id;
    const workflows = new PgWorkflowStore(pool);
    scenario = (await workflows.insert(tenantId, 'Relance', { nodes: [], edges: [] }, 'general')).id;
    ailleurs = (await workflows.insert(tenantId, 'Accueil', { nodes: [], edges: [] }, 'general')).id;
    panier = (await workflows.insert(tenantId, 'Panier', { nodes: [], edges: [] }, 'general')).id;
    agentId = (await pool.query<{ id: string }>(
      `insert into agents (tenant_id, label, mention_ia, modele) values ($1, 'Léa', 'Je suis une IA.', 'm') returning id`, [tenantId],
    )).rows[0]!.id;
    adminId = (await pool.query<{ id: string }>(
      `insert into users (tenant_id, email, role, password_hash) values ($1, 'itest-attaches@example.test', 'admin', 'x') returning id`, [tenantId],
    )).rows[0]!.id;
  });

  afterAll(async () => {
    for (const t of [tenantId, autre]) if (t) await pool.query('delete from tenants where id = $1', [t]);
    await pool.end();
  });

  it('rien ne le tient : aucun parcours, aucun outil, pas de lien d’essai, aucun brouillon', async () => {
    expect(await new PgWorkflowStore(pool).attaches(tenantId, scenario)).toEqual({ parcoursEnCours: 0, outilsDAgent: [], lienDEssai: false, brouillons: RIEN });
  });

  it('🔴 ses parcours en cours, les outils qui le visent et son lien d’essai ; jamais un autre scénario, rien pour un autre espace', async () => {
    const store = new PgWorkflowStore(pool);
    // Deux parcours en cours (une réponse attendue, un réveil), deux finis ; un parcours d'un autre scénario.
    for (const [i, status] of ['waiting', 'sleeping', 'done', 'inbox'].entries()) {
      await pool.query(
        'insert into workflow_runs (workflow_id, tenant_id, wa_id, status, resume_at) values ($1, $2, $3, $4, $5)',
        [scenario, tenantId, `3361000000${i}`, status, status === 'sleeping' ? new Date(Date.now() + 3_600_000) : null],
      );
    }
    await pool.query(`insert into workflow_runs (workflow_id, tenant_id, wa_id, status) values ($1, $2, '33620000000', 'waiting')`, [ailleurs, tenantId]);
    const catalogue = new PgToolCatalog(pool);
    // Un outil qui le lance, un qui l'enchaîne à une étape, un qui en vise un autre ; tous autonomes, pour la chute d'autonomie.
    const poses = [
      await catalogue.ajouter(tenantId, agentId, lancer(scenario, 'lancer_relance')),
      await catalogue.ajouter(tenantId, agentId, enchainer(scenario, 'enchainer_relance')),
      await catalogue.ajouter(tenantId, agentId, lancer(ailleurs, 'lancer_accueil')),
    ];
    for (const o of poses) await catalogue.autonomie(tenantId, agentId, o!.id, true, adminId);
    await store.ensureTestToken(scenario, tenantId, `itest-attaches-${Date.now()}`);
    expect(await store.attaches(tenantId, scenario)).toEqual({
      parcoursEnCours: 2,
      outilsDAgent: [{ outil: 'enchainer_relance', agent: 'Léa', meta: false }, { outil: 'lancer_relance', agent: 'Léa', meta: false }],
      lienDEssai: true,
      brouillons: RIEN,
    });
    expect(await store.attaches(tenantId, ailleurs)).toEqual({
      parcoursEnCours: 1, outilsDAgent: [{ outil: 'lancer_accueil', agent: 'Léa', meta: false }], lienDEssai: false, brouillons: RIEN,
    });
    // 🔴 L'espace d'un autre, même en nommant ce scénario, ne voit rien.
    expect(await store.attaches(autre, scenario)).toEqual({ parcoursEnCours: 0, outilsDAgent: [], lienDEssai: false, brouillons: RIEN });
    // 🔴 La chute de l'autonomie, qui partage le prédicat (`outilViseLeScenario`), vise les MÊMES outils, et eux seuls.
    expect((await catalogue.retirerAutonomieVisant(tenantId, scenario)).map((t) => t.outil).sort()).toEqual(['enchainer_relance', 'lancer_relance']);
    expect((await catalogue.retirerAutonomieVisant(tenantId, ailleurs)).map((t) => t.outil)).toEqual(['lancer_accueil']);
  });

  it('🔴 une cible écrite en MAJUSCULES vise le même scénario : vue par `attaches` et par la chute d’autonomie, étapes comprises (relecture de la 7g-6)', async () => {
    const store = new PgWorkflowStore(pool);
    const catalogue = new PgToolCatalog(pool);
    // `z.string().uuid()` accepte les majuscules et la cible les garde : l'outil fonctionne, le prédicat doit le voir.
    const poses = [
      await catalogue.ajouter(tenantId, agentId, lancer(panier.toUpperCase(), 'lancer_panier')),
      await catalogue.ajouter(tenantId, agentId, enchainer(panier.toUpperCase(), 'enchainer_panier')),
    ];
    for (const o of poses) {
      expect(o).not.toBeNull();
      await catalogue.autonomie(tenantId, agentId, o!.id, true, adminId);
    }
    expect((await store.attaches(tenantId, panier)).outilsDAgent).toEqual([
      { outil: 'enchainer_panier', agent: 'Léa', meta: false }, { outil: 'lancer_panier', agent: 'Léa', meta: false },
    ]);
    expect((await catalogue.retirerAutonomieVisant(tenantId, panier)).map((t) => t.outil).sort()).toEqual(['enchainer_panier', 'lancer_panier']);
  });

  it('🔴 les brouillons qui le nomment (campagne, étage, publicité), dans l’espace seul ; jamais une campagne qui peut partir (relecture de la 7g-6)', async () => {
    const store = new PgWorkflowStore(pool);
    await campagne(tenantId, 'Soldes de janvier', 'draft', panier);
    const parEtage = await campagne(tenantId, 'Relance en trois temps', 'draft', null);
    await pool.query(`insert into campaign_etages (campaign_id, rang, canal, workflow_id) values ($1, 2, 'whatsapp', $2)`, [parEtage, panier]);
    // Une campagne programmée la retient déjà (`UTILISATIONS`) : elle n'est pas un brouillon.
    await campagne(tenantId, 'Rentrée', 'scheduled', panier);
    await pool.query(`insert into pubs_brouillons (tenant_id, nom, workflow_id) values ($1, 'Pub de Noël', $2), ($1, '', $2)`, [tenantId, panier]);
    // 🔴 Un autre espace dont les brouillons nomment le même scénario : rien ne sort chez celui-ci.
    await campagne(autre, 'Campagne d’un autre', 'draft', panier);
    await pool.query(`insert into pubs_brouillons (tenant_id, nom, workflow_id) values ($1, 'Pub d’un autre', $2)`, [autre, panier]);
    expect((await store.attaches(tenantId, panier)).brouillons).toEqual({
      campagnes: ['Relance en trois temps', 'Soldes de janvier'], publicites: ['', 'Pub de Noël'],
    });
    expect((await store.attaches(autre, panier)).brouillons).toEqual({ campagnes: ['Campagne d’un autre'], publicites: ['Pub d’un autre'] });
    expect((await store.attaches(tenantId, scenario)).brouillons).toEqual(RIEN);
  });
});
