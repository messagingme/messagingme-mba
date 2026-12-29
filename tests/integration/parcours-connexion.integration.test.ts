import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgParcoursConnexionStore } from '../../src/ops/parcours-connexion.pg';

/**
 * LE PARCOURS DE CONNEXION SUR UNE VRAIE BASE (plan `docs/superpowers/plans/2026-12-15-parcours-connexion-disseque.md`) :
 * la liste de l'onglet « Connexions » de `/ops` et la frise d'un espace, lues au journal. La base est partagée par toute
 * la suite : chaque
 * test ne lit que SES espaces. Leurs lignes de journal partent à l'archive avec eux (`delete from tenants`, migration 0354).
 *
 * ⚠️ CI SEULEMENT : le `DATABASE_URL` local est l'ancienne production.
 */
const url = process.env.DATABASE_URL ?? '';

describe.skipIf(!url)('le parcours de connexion du numéro', () => {
  let pool: Pool;
  const crees: string[] = [];
  const espace = async (nom: string, o: { origine?: string; minutes?: number } = {}): Promise<string> => {
    const id = (await pool.query<{ id: string }>(
      `insert into tenants (name, origine, created_at) values ($1, $2, now() - make_interval(mins => $3)) returning id`,
      [nom, o.origine ?? 'console', o.minutes ?? 0],
    )).rows[0]!.id;
    crees.push(id);
    return id;
  };
  /** Une ligne du journal, il y a `minutes` minutes. */
  const ligne = async (t: string, minutes: number, action: string, o: { canal?: string; cible?: string; detail?: object } = {}) => {
    await pool.query(
      `insert into audit_log (tenant_id, action, target_kind, target_id, detail, canal, at)
       values ($1, $2, $3, $4, $5, $6, now() - make_interval(mins => $7))`,
      [t, action, o.cible ? 'outil' : 'tenant', o.cible ?? t, JSON.stringify(o.detail ?? {}), o.canal ?? 'console', minutes],
    );
  };

  beforeAll(() => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 3 });
  });

  afterAll(async () => {
    if (crees.length) await pool.query('delete from tenants where id = any($1::uuid[])', [crees]);
    await pool.end();
  });

  it('🔴 la frise : les étapes dans l’ordre, leur passage, les attentes de Claude regroupées, le reste du journal dehors (connexions comprises)', async () => {
    const t = await espace('itest-parcours-frise');
    await ligne(t, 60, 'connexion.reussie');
    await ligne(t, 58, 'mcp.ecriture', { canal: 'mcp', cible: 'start_whatsapp_connection', detail: { via: 'mcp' } });
    await ligne(t, 57, 'mcp.ecriture', { canal: 'mcp', cible: 'watch_whatsapp_connection' });
    await ligne(t, 56, 'mcp.ecriture', { canal: 'mcp', cible: 'watch_whatsapp_connection' });
    await ligne(t, 55, 'numero.fenetre_ouverte', { detail: { reprise: false, coexistence: true, parLaLigne: false, via: 'lien_claude_code' } });
    await ligne(t, 50, 'numero.contact_perdu', { detail: { via: 'lien_claude_code' } });
    await ligne(t, 49, 'contact.created');
    await ligne(t, 48, 'mcp.ecriture', { canal: 'mcp', cible: 'create_tag' });
    await ligne(t, 45, 'numero.connecte', { cible: undefined, detail: { coexistence: true } });

    const { etapes, tronquee } = await new PgParcoursConnexionStore(pool).frise(t);
    expect(tronquee).toBe(false);
    expect(etapes.map((e) => [e.action, e.passage, e.repetitions ?? 1])).toEqual([
      ['mcp.start_whatsapp_connection', 'claude', 1],
      ['mcp.watch_whatsapp_connection', 'claude', 2],
      ['numero.fenetre_ouverte', 'lien', 1],
      ['numero.contact_perdu', 'lien', 1],
      ['numero.connecte', 'console', 1],
    ]);
    expect(etapes[2]!.detail).toMatchObject({ coexistence: true });
  });

  it('🔴 la liste : les espaces pas encore connectés en tête, leurs échecs comptés, leurs passages ; un parcours hors fenêtre dehors', async () => {
    const enPanne = await espace('itest-parcours-en-panne');
    await ligne(enPanne, 30, 'numero.fenetre_ouverte', { detail: { via: 'lien_claude_code' } });
    await ligne(enPanne, 29, 'numero.contact_perdu', { detail: { via: 'lien_claude_code' } });
    await ligne(enPanne, 20, 'numero.fenetre_erreur', { detail: { code: '2388386' } });
    const connecte = await espace('itest-parcours-connecte');
    await ligne(connecte, 10, 'numero.fenetre_ouverte');
    await ligne(connecte, 5, 'numero.connecte');
    const ancien = await espace('itest-parcours-ancien');
    await ligne(ancien, 3 * 24 * 60, 'numero.fenetre_ouverte');
    // La page ouverte deux fois, sans fenêtre, sans fin (l'espace AITZKA, 2026-12-15) : il paraît, pas encore connecté.
    const pageSeule = await espace('itest-parcours-page-seule');
    await ligne(pageSeule, 40, 'numero.page_ouverte');
    await ligne(pageSeule, 35, 'numero.page_ouverte');
    const sansParcours = await espace('itest-parcours-aucun');
    await ligne(sansParcours, 5, 'contact.created');

    const { espaces } = await new PgParcoursConnexionStore(pool).espaces(1);
    const miens = espaces.filter((e) => [enPanne, connecte, ancien, pageSeule, sansParcours].includes(e.tenantId));
    expect(miens.map((e) => e.nom)).toEqual(['itest-parcours-en-panne', 'itest-parcours-page-seule', 'itest-parcours-connecte']);
    expect(miens[1]).toMatchObject({ derniere: 'numero.page_ouverte', connecteLe: null, echecs: 0 });
    expect(miens[0]).toMatchObject({ derniere: 'numero.fenetre_erreur', connecteLe: null, echecs: 2, passages: expect.arrayContaining(['lien', 'console']) });
    expect(miens[2]!.connecteLe).not.toBeNull();
    expect(miens[2]!.echecs).toBe(0);
    // Connecté AVANT la fenêtre lue : il reste connecté, et ne remonte pas en tête (relecture du lot 2).
    const avant = await espace('itest-parcours-connecte-avant');
    await ligne(avant, 3 * 24 * 60, 'numero.connecte');
    await ligne(avant, 3, 'numero.fenetre_ouverte');
    const relu = (await new PgParcoursConnexionStore(pool).espaces(1)).espaces.find((e) => e.tenantId === avant);
    expect(relu?.connecteLe).not.toBeNull();
    // Sur sept jours, l'ancien parcours entre.
    expect((await new PgParcoursConnexionStore(pool).espaces(7)).espaces.some((e) => e.tenantId === ancien)).toBe(true);
  });

  it('🔴 un numéro parti (na6q6t, 2026-12-29) : la déconnexion faite se date et se lit à la frise ; un essai raté, un numéro en place, non', async () => {
    const numero = async (t: string) => {
      await pool.query(`insert into waba (id, tenant_id, name) values ($1, $2, 'itest')`, [`itest-${t}`, t]);
      await pool.query(`insert into phone_numbers (id, tenant_id, waba_id) values ($1, $2, $1)`, [`itest-${t}`, t]);
    };
    const parti = await espace('itest-parcours-parti');
    await ligne(parti, 30, 'numero.connecte');
    await ligne(parti, 10, 'numero.deconnecte', { detail: { fait: true } });
    // La déconnexion a échoué : le numéro est toujours là, elle n'est pas une étape.
    const rate = await espace('itest-parcours-deconnexion-ratee');
    await numero(rate);
    await ligne(rate, 30, 'numero.connecte');
    await ligne(rate, 10, 'numero.deconnecte', { detail: { fait: false } });
    // Déconnecté puis relié : il a son numéro.
    const revenu = await espace('itest-parcours-revenu');
    await numero(revenu);
    await ligne(revenu, 30, 'numero.deconnecte', { detail: { fait: true } });
    await ligne(revenu, 10, 'numero.connecte');
    // Parti sans que le journal le dise (un numéro fourni repris) : la vieille déconnexion n'est pas la sienne.
    const repris = await espace('itest-parcours-repris');
    await ligne(repris, 40, 'numero.deconnecte', { detail: { fait: true } });
    await ligne(repris, 20, 'numero.connecte');

    const store = new PgParcoursConnexionStore(pool);
    const { espaces } = await store.espaces(1);
    const de = (id: string) => espaces.find((e) => e.tenantId === id);
    expect(de(parti)).toMatchObject({ derniere: 'numero.deconnecte', connecteLe: expect.any(String), numeroParti: { le: expect.any(String) } });
    expect(de(rate)?.derniere).toBe('numero.connecte');
    expect(de(rate)).not.toHaveProperty('numeroParti');
    expect(de(revenu)).not.toHaveProperty('numeroParti');
    expect(de(repris)?.numeroParti).toEqual({ le: null });
    expect((await store.frise(parti)).etapes.map((e) => e.action)).toEqual(['numero.connecte', 'numero.deconnecte']);
    expect((await store.frise(rate)).etapes.map((e) => e.action)).toEqual(['numero.connecte']);
  });

  it('🔴 né d’un outil d’IA (q385vs, 2026-12-24) : il paraît sans numéro commencé, avec le nom de l’outil ; né dans la console, non', async () => {
    const q385vs = await espace('itest-parcours-outil', { origine: 'client_mcp', minutes: 30 });
    await ligne(q385vs, 29, 'oauth.autorise', { detail: { client: 'Outil tiers', scopes: ['mcp:read'] } });
    await ligne(q385vs, 5, 'oauth.autorise', { detail: { client: 'ChatGPT' } });
    const jamaisAutorise = await espace('itest-parcours-outil-jamais', { origine: 'client_mcp', minutes: 40 });
    const avance = await espace('itest-parcours-outil-avance', { origine: 'claude_code', minutes: 50 });
    await ligne(avance, 49, 'oauth.autorise', { detail: { client: 'Claude Code' } });
    await ligne(avance, 20, 'numero.page_ouverte');
    const ancien = await espace('itest-parcours-outil-ancien', { origine: 'client_mcp', minutes: 3 * 24 * 60 });
    const neConsole = await espace('itest-parcours-outil-console', { minutes: 30 });
    await ligne(neConsole, 10, 'oauth.autorise', { detail: { client: 'Claude' } });

    const store = new PgParcoursConnexionStore(pool);
    const { espaces } = await store.espaces(1);
    const miens = espaces.filter((e) => [q385vs, jamaisAutorise, avance, ancien, neConsole].includes(e.tenantId));
    expect(miens.map((e) => [e.nom, e.derniere, e.outil, e.connecteLe, e.passages])).toEqual([
      ['itest-parcours-outil-avance', 'numero.page_ouverte', { nom: 'Claude Code' }, null, expect.arrayContaining(['claude', 'console'])],
      ['itest-parcours-outil', 'espace.ne_d_un_outil', { nom: 'Outil tiers' }, null, ['claude']],
      ['itest-parcours-outil-jamais', 'espace.ne_d_un_outil', { nom: null }, null, ['claude']],
    ]);
    expect((await store.espaces(7)).espaces.some((e) => e.tenantId === ancien)).toBe(true);

    expect((await store.frise(q385vs)).etapes.map((e) => [e.action, e.passage, e.detail.client])).toEqual([
      ['espace.ne_d_un_outil', 'claude', undefined],
      ['oauth.autorise', 'claude', 'Outil tiers'],
      ['oauth.autorise', 'claude', 'ChatGPT'],
    ]);
    // Un espace né dans la console n'a pas de naissance dans sa frise, et la liste ne lui prête pas d'outil.
    expect((await store.frise(neConsole)).etapes.map((e) => e.action)).toEqual(['oauth.autorise']);
    await ligne(neConsole, 2, 'numero.page_ouverte');
    const relu = (await store.espaces(1)).espaces.find((e) => e.tenantId === neConsole);
    expect(relu).toBeDefined();
    expect(relu).not.toHaveProperty('outil');
  });
});
