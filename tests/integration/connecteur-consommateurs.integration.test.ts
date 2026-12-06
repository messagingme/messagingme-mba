import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgSourceStore } from '../../src/agent/sources.pg';

const url = process.env.DATABASE_URL ?? '';

/**
 * 🔴 QUI SE SERT D'UN SYSTÈME CONNECTÉ, CONTRE UNE VRAIE BASE (lot « parité du lot 1 », point 6) : la page du oui qui change
 * l'adresse d'un système nomme les agents dont un outil ACTIF l'appelle (`consommateursActifs`), par le MÊME prédicat que
 * le compte `outilsActifs` qui garde sa suppression. Ce qu'aucun faux ne prouve : la jointure sur la clé texte du
 * consommateur (`agent:<uuid>`, `mba:<numéro>`), un consentement éteint écarté, un agent nommé une fois pour deux outils,
 * et 🔴 l'étanchéité entre espaces. Joué par le job `integration`, jamais en local.
 */
describe.skipIf(!url)('les consommateurs actifs d’un système connecté (Postgres)', () => {
  let pool: Pool;
  let sources: PgSourceStore;
  let ici = '';
  let ailleurs = '';

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 4 });
    sources = new PgSourceStore(pool);
    ici = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-consommateurs') returning id`)).rows[0]!.id;
    ailleurs = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-consommateurs-autre') returning id`)).rows[0]!.id;
  });

  afterAll(async () => {
    for (const t of [ici, ailleurs]) if (t) await pool.query('delete from tenants where id = $1', [t]);
    await pool.end();
  });

  const agent = async (t: string, label: string): Promise<string> => (await pool.query<{ id: string }>(
    `insert into agents (tenant_id, label, mention_ia, modele) values ($1, $2, 'IA', 'm') returning id`, [t, label],
  )).rows[0]!.id;
  const membre = async (t: string, email: string): Promise<string> => (await pool.query<{ id: string }>(
    `insert into users (tenant_id, email, role) values ($1, $2, 'admin') returning id`, [t, email],
  )).rows[0]!.id;
  const outil = async (t: string, sourceId: string, nom: string): Promise<string> => (await pool.query<{ id: string }>(
    `insert into agent_tools (tenant_id, origin, source_id, name, title, description, ne_pas_utiliser, params, binding, risk)
     values ($1, 'http', $2, $3, 'Lire', 'd', 'n', '[]'::jsonb, '{}'::jsonb, 'read') returning id`,
    [t, sourceId, nom],
  )).rows[0]!.id;
  /** Le consentement d'un consommateur, allumé ou éteint (la contrainte 0086 exige qui l'a allumé). */
  const brancher = async (t: string, outilId: string, consommateur: string, actif: boolean, par: string): Promise<void> => {
    await pool.query(
      `insert into agent_tool_consommateurs (tenant_id, tool_id, consommateur, tool_name, actif, active_par, active_le)
       values ($1, $2, $3, (select name from agent_tools where id = $2), $4, case when $4 then $5::uuid end, case when $4 then now() end)`,
      [t, outilId, consommateur, actif, par],
    );
  };

  it('🔴 les agents dont un outil ACTIF appelle le système, nommés une fois ; l’agent de Meta sous « mba » ; rien d’un autre système ni d’un autre espace', async () => {
    const par = await membre(ici, 'itest-consommateurs@e.test');
    const support = await agent(ici, 'Support');
    const ventes = await agent(ici, 'Ventes');
    const s = await sources.creer(ici, { kind: 'http', label: 'ERP', baseUrl: 'https://api.client.fr/v1', authKind: 'none' });
    const autre = await sources.creer(ici, { kind: 'http', label: 'Autre', baseUrl: 'https://api.autre.fr', authKind: 'none' });
    const lire = await outil(ici, s.id, 'lire_commande');
    const suivre = await outil(ici, s.id, 'suivre_colis');
    await brancher(ici, lire, `agent:${support}`, true, par);
    await brancher(ici, lire, `agent:${ventes}`, false, par);
    await brancher(ici, lire, 'mba:123456789', true, par);
    await brancher(ici, suivre, `agent:${support}`, true, par);
    // Ventes se sert d'un AUTRE système : il n'est pas nommé pour celui-ci.
    await brancher(ici, await outil(ici, autre.id, 'autre_geste'), `agent:${ventes}`, true, par);

    expect([...(await sources.consommateursActifs(ici, s.id))].sort()).toEqual(['Support', 'mba']);
    // Le même prédicat que le compte qui garde la suppression : deux outils actifs.
    expect((await sources.parId(ici, s.id))!.outilsActifs).toBe(2);
    expect(await sources.consommateursActifs(ici, autre.id)).toEqual(['Ventes']);

    // 🔴 Un autre espace : ni ses agents pour ce système, ni ce système depuis lui.
    const parAilleurs = await membre(ailleurs, 'itest-consommateurs-autre@e.test');
    const eux = await agent(ailleurs, 'Leur agent');
    const sAilleurs = await sources.creer(ailleurs, { kind: 'http', label: 'ERP', baseUrl: 'https://api.eux.fr', authKind: 'none' });
    await brancher(ailleurs, await outil(ailleurs, sAilleurs.id, 'lire_commande'), `agent:${eux}`, true, parAilleurs);
    expect(await sources.consommateursActifs(ailleurs, s.id)).toEqual([]);
    expect(await sources.consommateursActifs(ici, sAilleurs.id)).toEqual([]);
    expect(await sources.consommateursActifs(ailleurs, sAilleurs.id)).toEqual(['Leur agent']);
    // L'ordre est celui de la base, le même à la page et au clic.
    expect(await sources.consommateursActifs(ici, s.id)).toEqual(await sources.consommateursActifs(ici, s.id));
  });
});
