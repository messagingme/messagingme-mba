import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgSuivisCsm } from '../../src/csm/suivi/suivis.pg';
import type { Constat, Defaut } from '../../src/csm/suivi/controle';

const url = process.env.DATABASE_URL ?? '';

/**
 * LE SUIVI APRÈS SÉANCE CONTRE UNE VRAIE BASE (CSM virtuel, lot 6, livraison 6.1, migration 0359) : les jalons dus (fenêtre
 * de rattrapage, état, constat déjà écrit), le constat écrit une fois et dans son espace, et chaque lecture du contrôle
 * bornée à sa période, à son objet et à son espace.
 */
describe.skipIf(!url)('le suivi après séance en base', () => {
  let pool: Pool;
  let m: PgSuivisCsm;
  let t1: string;
  let t2: string;
  let wf: string;
  let wfAutre: string;
  let rq: string;
  let campagne: string;
  let agent: string;
  let agentAutre: string;
  let auto: string;
  const ml = { j1: '', j7: '', entre: '', trop: '', tot: '', echouee: '', proposee: '', voisin: '' };
  const H = 3600_000;
  const maintenant = new Date(Date.UTC(2026, 11, 16, 12, 0, 0));
  const il = (heures: number) => new Date(maintenant.getTime() - heures * H);
  const depuis = il(24);
  const defaut: Defaut = {
    source: 'envoi', objet: { type: 'scenario', id: 'x', nom: 'Accueil' }, quoi: 'bloc cassé', nombre: 2, reussites: 0, dernierLe: il(1).toISOString(),
  };

  const miseEnLigne = async (tenant: string, etat: string, termineeIlYA: number | null): Promise<string> => (
    await pool.query<{ id: string }>(
      `insert into mises_en_ligne (tenant_id, proposee_par, libelle, recapitulatif, actions, empreinte, etat, expire_le,
                                   acceptee_par, acceptee_le, terminee_le)
       values ($1, gen_random_uuid(), 'Publier', '[]'::jsonb, '[{"type":"publier"}]'::jsonb, 'e', $2, now(),
               case when $2 = 'proposee' then null else gen_random_uuid() end,
               case when $2 = 'proposee' then null else now() end, $3)
       returning id`,
      [tenant, etat, termineeIlYA === null ? null : il(termineeIlYA)],
    )).rows[0]!.id;

  const appel = (tenant: string, session: string | null, nom: string, status: string, source: string, at: Date) => pool.query(
    `insert into agent_tool_calls (tenant_id, session_id, tool_name, origin, status, source, at) values ($1, $2, $3, 'http', $4, $5, $6)`,
    [tenant, session, nom, status, source, at],
  );

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    m = new PgSuivisCsm(pool);
    t1 = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-suivis-1') returning id`)).rows[0]!.id;
    t2 = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-suivis-2') returning id`)).rows[0]!.id;
    const source = (await pool.query<{ id: string }>(
      `insert into agent_tool_sources (tenant_id, kind, label, base_url, auth_kind, status)
       values ($1, 'http', 'itest-suivis-src', 'https://exemple.test', 'none', 'draft') returning id`, [t1],
    )).rows[0]!.id;
    rq = (await pool.query<{ id: string }>(
      `insert into connector_requests (tenant_id, source_id, label, method, path, output_paths)
       values ($1, $2, 'itest-suivi-commande', 'GET', '/x', array['statut']) returning id`, [t1, source],
    )).rows[0]!.id;
    // Le graphe PUBLIÉ porte l'appel ; le brouillon en porte un autre, qui ne compte pas.
    const graphe = (requestId: string) => JSON.stringify({ nodes: [{ id: 'h', type: 'http', data: { requestId } }], edges: [] });
    wf = (await pool.query<{ id: string }>(
      `insert into workflows (tenant_id, name, graph, draft_graph) values ($1, 'Accueil', $2::jsonb, $3::jsonb) returning id`,
      [t1, graphe(rq), graphe('itest-brouillon')],
    )).rows[0]!.id;
    wfAutre = (await pool.query<{ id: string }>(`insert into workflows (tenant_id, name) values ($1, 'Autre') returning id`, [t1])).rows[0]!.id;

    ml.j1 = await miseEnLigne(t1, 'faite', 25);
    ml.j7 = await miseEnLigne(t1, 'faite', 7 * 24 + 1);
    ml.entre = await miseEnLigne(t1, 'faite', 4 * 24);
    ml.trop = await miseEnLigne(t1, 'faite', 10 * 24);
    ml.tot = await miseEnLigne(t1, 'faite', 20);
    ml.echouee = await miseEnLigne(t1, 'echouee', 25);
    ml.proposee = await miseEnLigne(t1, 'proposee', null);
    ml.voisin = await miseEnLigne(t2, 'faite', 26);

    // Les échecs du scénario : deux dans la période, un avant, un d'un autre scénario, un d'un autre espace.
    const echec = (tenant: string, w: string, at: Date, erreur = 'bloc « Message » cassé') => pool.query(
      `insert into workflow_advance_failures (tenant_id, wa_id, workflow_id, erreur, at) values ($1, '33600000901', $2, $3, $4)`,
      [tenant, w, erreur, at],
    );
    await echec(t1, wf, il(2));
    await echec(t1, wf, il(3), 'autre panne');
    await echec(t1, wf, il(30));
    await echec(t1, wfAutre, il(2));
    await echec(t2, wf, il(2));
    // Les contacts servis : deux contacts dans la période (l'un deux fois), un avant, un échec qui ne sert personne.
    const evenement = (tenant: string, w: string, waId: string, kind: string, at: Date) => pool.query(
      `insert into workflow_node_events (tenant_id, workflow_id, node_id, wa_id, kind, at) values ($1, $2, 'n', $3, $4, $5)`,
      [tenant, w, waId, kind, at],
    );
    await evenement(t1, wf, '33600000902', 'sent', il(1));
    await evenement(t1, wf, '33600000902', 'sent', il(2));
    await evenement(t1, wf, '33600000904', 'sent', il(3));
    await evenement(t1, wf, '33600000905', 'sent', il(30));
    await evenement(t1, wf, '33600000906', 'failed', il(1));

    // Les appels du bloc « Appel API » : par libellé, source scénario, espace et période.
    await appel(t1, null, 'itest-suivi-commande', 'timeout', 'scenario', il(1));
    await appel(t1, null, 'itest-suivi-commande', 'timeout', 'scenario', il(2));
    await appel(t1, null, 'itest-suivi-commande', 'ok', 'scenario', il(3));
    await appel(t1, null, 'itest-suivi-commande', 'budget', 'scenario', il(3));
    // Un appel ouvert et jamais clos garde le `refuse` de l'ouverture : il ne compte pas.
    await appel(t1, null, 'itest-suivi-commande', 'refuse', 'scenario', il(1));
    await appel(t1, null, 'itest-suivi-commande', 'erreur_outil', 'scenario', il(30));
    await appel(t1, null, 'itest-brouillon', 'erreur_outil', 'scenario', il(1));
    await appel(t2, null, 'itest-suivi-commande', 'erreur_outil', 'scenario', il(1));

    // La campagne : deux refus d'un modèle, un code normal, un échec de livraison, deux arrivés, un refus d'avant.
    campagne = (await pool.query<{ id: string }>(
      `insert into campaigns (tenant_id, phone_number_id, name, category, template_name, template_language, status)
       values ($1, 'pn-itest', 'Soldes', 'utility', 'devis', 'fr', 'completed') returning id`, [t1],
    )).rows[0]!.id;
    let n = 0;
    const destinataire = async (status: string, at: Date, code: number | null, erreur: string | null, livraison: string | null = null) => {
      n += 1;
      const fiche = (await pool.query<{ id: string }>(
        `insert into contacts (tenant_id, phone_e164) values ($1, $2) returning id`, [t1, `+3360000${String(9100 + n)}`],
      )).rows[0]!.id;
      await pool.query(
        `insert into campaign_recipients (campaign_id, contact_id, to_e164, status, claimed_at, sent_at, error_code, error,
                                          delivery_status, delivery_updated_at)
         values ($1, $2, '+33600000999', $3, $4::timestamptz, case when $3 = 'sent' then $4::timestamptz end, $5, $6, $7,
                 case when $7::text is null then null else $4::timestamptz end)`,
        [campagne, fiche, status, at, code, erreur, livraison],
      );
    };
    await destinataire('failed', il(2), 132001, 'Template name does not exist');
    await destinataire('failed', il(3), 132001, 'Template name does not exist');
    await destinataire('failed', il(2), 131049, 'healthy ecosystem');
    await destinataire('sent', il(2), 131026, 'undeliverable', 'failed');
    await destinataire('sent', il(2), null, null, 'delivered');
    await destinataire('sent', il(3), null, null);
    await destinataire('failed', il(30), 132001, 'Template name does not exist');

    // L'agent : ses outils sur ses sessions ; un autre agent du même espace ne compte pas.
    const session = async (a: string): Promise<string> => {
      const run = (await pool.query<{ id: string }>(
        `insert into workflow_runs (workflow_id, tenant_id, wa_id, current_node, status) values ($1, $2, '33600000903', 'a', 'waiting') returning id`,
        [wfAutre, t1],
      )).rows[0]!.id;
      return (await pool.query<{ id: string }>(
        `insert into agent_sessions (tenant_id, run_id, agent_id, node_id, wa_id, derniere_activite) values ($1, $2, $3, 'a', '33600000903', $4) returning id`,
        [t1, run, a, il(1)],
      )).rows[0]!.id;
    };
    agent = (await pool.query<{ id: string }>(`insert into agents (tenant_id, label, mention_ia, modele) values ($1, 'itest-suivi', 'IA', 'm') returning id`, [t1])).rows[0]!.id;
    agentAutre = (await pool.query<{ id: string }>(`insert into agents (tenant_id, label, mention_ia, modele) values ($1, 'itest-suivi-autre', 'IA', 'm') returning id`, [t1])).rows[0]!.id;
    const s1 = await session(agent);
    const s2 = await session(agentAutre);
    await appel(t1, s1, 'Réserver', 'erreur_outil', 'agent', il(1));
    await appel(t1, s1, 'Réserver', 'erreur_outil', 'agent', il(2));
    await appel(t1, s1, 'Réserver', 'ok', 'agent', il(3));
    await appel(t1, s1, 'Chercher', 'ok', 'agent', il(3));
    await appel(t1, s2, 'Réserver', 'timeout', 'agent', il(1));
    // Un appel d'agent qui porte le libellé de la requête du scénario : il n'est pas un appel du scénario.
    await appel(t1, s2, 'itest-suivi-commande', 'erreur_outil', 'agent', il(1));

    // La relance Calendly : deux parties, une suspendue, une écartée (pas un échec), une d'avant.
    auto = (await pool.query<{ id: string }>(
      `insert into automations (tenant_id, name, enabled, trigger_kind, trigger_config, workflow_id)
       values ($1, 'Relance RDV', true, 'calendly_sans_rdv', '{}'::jsonb, $2) returning id`, [t1, wf],
    )).rows[0]!.id;
    const relance = (etat: string, motif: string | null, decide: Date) => pool.query(
      `insert into calendly_relances (automation_id, invitation_id, tenant_id, invitation_le, echeance_le, etat, motif, decide_le)
       values ($1, gen_random_uuid(), $2, $3, $3, $4, $5, $3)`,
      [auto, t1, decide, etat, motif],
    );
    await relance('relancee', null, il(2));
    await relance('relancee', null, il(3));
    await relance('suspendue', 'jeton_refuse', il(1));
    await relance('ignoree', 'deja_relance', il(1));
    await relance('abandonnee', 'jeton_refuse', il(30));
  });

  afterAll(async () => {
    await pool.query(`delete from tenants where id = any($1::uuid[])`, [[t1, t2]]);
    await pool.end();
  });

  it('rend les jalons dus, tous espaces, sans ce qui est trop tôt, trop tard, pas fait ou déjà constaté', async () => {
    const dus = await m.aControler(maintenant, 100);
    const nos = dus.filter((d) => d.tenantId === t1 || d.tenantId === t2);
    expect(nos).toEqual([
      { tenantId: t1, miseEnLigneId: ml.j7, jalon: 'j7' },
      { tenantId: t2, miseEnLigneId: ml.voisin, jalon: 'j1' },
      { tenantId: t1, miseEnLigneId: ml.j1, jalon: 'j1' },
    ]);
  });

  it('écrit un constat une fois, dans son espace, et le jalon n’est plus dû', async () => {
    const aCorriger: Constat = { etat: 'a_corriger', defauts: [defaut] };
    const rien: Constat = { etat: 'sans_defaut', defauts: [] };
    expect(await m.ecrire(t2, ml.j1, 'j1', rien)).toBe(false);
    expect(await m.ecrire(t1, ml.j1, 'j1', aCorriger)).toBe(true);
    expect(await m.ecrire(t1, ml.j1, 'j1', rien)).toBe(false);
    expect(await m.ecrire(t1, ml.entre, 'j1', rien)).toBe(true);
    expect(await m.ecrire(t1, ml.trop, 'j7', { etat: 'non_controle', defauts: [] })).toBe(true);
    const lignes = await pool.query<{ mise_en_ligne_id: string; tenant_id: string; etat: string; defauts: Defaut[] }>(
      `select mise_en_ligne_id, tenant_id, etat, defauts from csm_suivis where tenant_id = any($1::uuid[]) order by etat`, [[t1, t2]],
    );
    expect(lignes.rows).toEqual([
      { mise_en_ligne_id: ml.j1, tenant_id: t1, etat: 'a_corriger', defauts: [defaut] },
      { mise_en_ligne_id: ml.trop, tenant_id: t1, etat: 'non_controle', defauts: [] },
      { mise_en_ligne_id: ml.entre, tenant_id: t1, etat: 'sans_defaut', defauts: [] },
    ]);
    const dus = (await m.aControler(maintenant, 100)).filter((d) => d.tenantId === t1);
    expect(dus.map((d) => d.miseEnLigneId)).toEqual([ml.j7]);
  });

  it('les échecs du scénario comptés par texte, sur sa période et son espace, et ses contacts servis une fois chacun', async () => {
    await pool.query(
      `insert into workflow_advance_failures (tenant_id, wa_id, workflow_id, erreur, motif, at) values ($1, '33600000907', $2, 'autre panne', 'defaut', $3)`,
      [t1, wf, il(4)],
    );
    const s = await m.echecsDuScenario(t1, wf, depuis);
    expect(s.echecs).toEqual([
      { erreur: 'autre panne', motif: 'defaut', nombre: 2, le: il(3) },
      { erreur: 'bloc « Message » cassé', motif: null, nombre: 1, le: il(2) },
    ]);
    expect(s.contactsServis).toBe(2);
    expect(await m.echecsDuScenario(t2, wfAutre, depuis)).toEqual({ echecs: [], contactsServis: 0 });
  });

  it('les appels du scénario publié, par libellé, sans le brouillon ni l’autre espace', async () => {
    const a = await m.appelsDuScenario(t1, wf, depuis);
    expect(a).toEqual([{ appel: 'itest-suivi-commande', statuts: ['timeout'], echecs: 2, reussites: 1, le: il(1) }]);
    expect(await m.appelsDuScenario(t2, wf, depuis)).toEqual([]);
  });

  it('les échecs de la campagne, par code, et ses envois arrivés', async () => {
    const c = await m.echecsDeCampagne(t1, campagne, depuis);
    expect(c.envois).toBe(2);
    expect(c.echecs.map((e) => [e.code, e.nombre]).sort()).toEqual([[131026, 1], [131049, 1], [132001, 2]]);
    expect(await m.echecsDeCampagne(t2, campagne, depuis)).toEqual({ echecs: [], envois: 0 });
  });

  it('les outils de l’agent, sur ses seules sessions', async () => {
    expect(await m.appelsDeLAgent(t1, agent, depuis)).toEqual([
      { appel: 'Réserver', statuts: ['erreur_outil'], echecs: 2, reussites: 1, le: il(1) },
    ]);
    expect(await m.appelsDeLAgent(t2, agent, depuis)).toEqual([]);
  });

  it('les relances Calendly : les échecs par état, les relances parties à côté', async () => {
    expect(await m.relancesCalendly(t1, auto, depuis)).toEqual({
      echecs: [{ etat: 'suspendue', motif: 'jeton_refuse', nombre: 1, le: il(1) }],
      relancees: 2,
    });
    expect(await m.relancesCalendly(t2, auto, depuis)).toEqual({ echecs: [], relancees: 0 });
  });

  it('un constat s’efface avec sa mise en ligne', async () => {
    await pool.query(`delete from mises_en_ligne where id = $1`, [ml.j1]);
    const r = await pool.query(`select 1 from csm_suivis where mise_en_ligne_id = $1`, [ml.j1]);
    expect(r.rowCount).toBe(0);
  });
});
