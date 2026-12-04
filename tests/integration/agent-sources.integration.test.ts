import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgSourceStore } from '../../src/agent/sources.pg';
import { PgRequeteStore } from '../../src/agent/requetes.pg';
import { LabelSourceDejaPris, SourcePorteDesAppels } from '../../src/agent/sources';

const url = process.env.DATABASE_URL ?? '';

/**
 * Les sources externes d'outils (migration 0088, lot L2).
 *
 * 🔴 POURQUOI EN INTÉGRATION, ET PAS AVEC UN DOUBLE. Tout ce qui compte ici est du SQL ou de la cryptographie
 * au repos : que le secret soit RÉELLEMENT chiffré dans la colonne (un faux store dirait oui à tout), que les
 * projections publiques ne le sélectionnent jamais, que la contrainte d'authentification de la migration
 * refuse une source `bearer` ACTIVE sans secret (un brouillon l'attend, 0331), que deux clients soient étanches, et que supprimer une source
 * emporte ses outils.
 *
 * Jamais joué en local (le DATABASE_URL local pointe la PRODUCTION), joué par le job `integration`.
 */
describe.skipIf(!url)('sources externes d outils (Postgres)', () => {
  let pool: Pool;
  let sources: PgSourceStore;
  let tenantId: string;
  let autreTenantId: string;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 4 });
    sources = new PgSourceStore(pool);
    tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-sources') returning id`)).rows[0]!.id;
    autreTenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-sources-autre') returning id`)).rows[0]!.id;
  });

  afterAll(async () => {
    if (tenantId) await pool.query('delete from tenants where id = $1', [tenantId]);
    if (autreTenantId) await pool.query('delete from tenants where id = $1', [autreTenantId]);
    await pool.end();
  });

  it('🔴 le secret est CHIFFRÉ dans la colonne, et la projection publique ne le rend pas', async () => {
    // Le seul test qui prouve le chiffrement au repos : on relit la colonne BRUTE et on vérifie que la valeur
    // en clair n'y est pas. Un store qui oublierait `encryptSecret` passerait tous les autres tests.
    const s = await sources.creer(tenantId, {
      kind: 'http', label: 'ERP', baseUrl: 'https://api.client.fr/v1',
      authKind: 'bearer', authSecret: 'jeton-tres-secret-42',
    });
    expect(s.aAuthentification).toBe(true);
    expect(JSON.stringify(s)).not.toContain('jeton-tres-secret-42');

    const brut = await pool.query<{ auth_secret_enc: string }>('select auth_secret_enc from agent_tool_sources where id = $1', [s.id]);
    expect(brut.rows[0]!.auth_secret_enc).not.toContain('jeton-tres-secret-42');
    // Et il se relit en clair par le SEUL chemin prévu pour ça.
    expect((await sources.pourAppel(tenantId, s.id))!.authSecret).toBe('jeton-tres-secret-42');
    // La liste, elle, ne le porte jamais.
    expect(JSON.stringify(await sources.lister(tenantId))).not.toContain('jeton-tres-secret-42');
  });

  it('🔴 un secret ABSENT du patch ne l’efface pas', async () => {
    // L'écran ne peut pas renvoyer le secret : il ne l'a jamais eu. Renommer une source ne doit donc pas
    // couper l'authentification du connecteur, ce qui se verrait au premier contact et pas avant.
    const s = await sources.creer(tenantId, {
      kind: 'http', label: 'Stock', baseUrl: 'https://api.client.fr/stock', authKind: 'bearer', authSecret: 'abc123',
    });
    await sources.patch(tenantId, s.id, { label: 'Stock (prod)' });
    expect((await sources.pourAppel(tenantId, s.id))!.authSecret).toBe('abc123');
    // Passer en « aucune authentification » le retire, en revanche : la contrainte l'exige, et garder un
    // secret que plus rien n'utilise n'a aucun intérêt.
    await sources.patch(tenantId, s.id, { authKind: 'none' });
    expect((await sources.pourAppel(tenantId, s.id))!.authSecret).toBeNull();
  });

  it('🔴 « aucune authentification » ET un secret dans le MÊME patch ne casse pas la requête', async () => {
    // Écrites en deux `if` indépendants, ces deux clauses poussaient DEUX fois `auth_secret_enc` dans le même
    // `update ... set` : Postgres refuse une double affectation de colonne, et l'erreur remontait en 500,
    // dont Cloudflare remplace le corps. Le client voyait une page d'incident sur un écran de configuration.
    const s = await sources.creer(tenantId, {
      kind: 'http', label: 'Contradictoire', baseUrl: 'https://api.client.fr/c', authKind: 'bearer', authSecret: 'avant',
    });
    const apres = await sources.patch(tenantId, s.id, { authKind: 'none', authSecret: 'apres' });
    expect(apres!.authKind).toBe('none');
    // `none` gagne : la contrainte de la migration refuserait un secret sur ce mode, et c'est le mode qui a
    // été demandé explicitement.
    expect((await sources.pourAppel(tenantId, s.id))!.authSecret).toBeNull();
  });

  it('🔴 TOUCHER À L’AUTHENTIFICATION DÉPUBLIE LE SECRET, donc la publication suivante le repose', async () => {
    // Meta ne rend JAMAIS le secret d'un connecteur : on ne peut pas comparer le sien au nôtre, seulement se
    // souvenir de ce qu'on a posé. Sans ce drapeau, la publication ne posait le secret qu'à la CRÉATION du
    // connecteur : un client qui faisait tourner son jeton le voyait pris en compte par ses agents et PAS
    // par l'agent de Meta, qui présentait l'ancien jusqu'à ce qu'un contact découvre l'outil muet.
    const s = await sources.creer(tenantId, {
      kind: 'http', label: 'Rotation', baseUrl: 'https://api.client.fr/rot', authKind: 'bearer', authSecret: 'v1',
    });
    // Née NON publiée : un connecteur qui n'existe pas encore chez Meta n'a rien reçu.
    expect(s.secretPublie).toBe(false);

    await sources.marquerSecretPublie(tenantId, s.id);
    expect((await sources.parId(tenantId, s.id))!.secretPublie).toBe(true);

    // Renommer ne touche PAS à l'authentification : reposer le secret à cette occasion serait un appel à Meta
    // pour rien, et surtout cela ferait mentir le test « publier deux fois ne produit aucun geste ».
    await sources.patch(tenantId, s.id, { label: 'Rotation (prod)' });
    expect((await sources.parId(tenantId, s.id))!.secretPublie).toBe(true);

    // Le secret change : Meta doit le recevoir.
    await sources.patch(tenantId, s.id, { authSecret: 'v2' });
    expect((await sources.parId(tenantId, s.id))!.secretPublie).toBe(false);

    // ⚠️ ET LE MODE COMPTE AUTANT QUE LE SECRET : `bearer` -> `header` change le corps envoyé à Meta
    // (`corpsApiKey`), donc l'en-tête présenté. N'écouter que le secret laisserait Meta présenter le bon
    // jeton dans le mauvais en-tête, ce qui ressemble à un jeton refusé et se diagnostique très mal.
    await sources.marquerSecretPublie(tenantId, s.id);
    await sources.patch(tenantId, s.id, { authKind: 'header', authHeaderName: 'X-Cle' });
    expect((await sources.parId(tenantId, s.id))!.secretPublie).toBe(false);
  });

  it('🔴 la base REFUSE une source « bearer » ACTIVE sans secret ; un brouillon l’attend (0331)', async () => {
    // Active, elle signerait avec une chaîne vide, et le système du client répondrait 401 qu'on mettrait sur le dos de
    // ses identifiants. En brouillon (déclarée depuis Claude, qui ne voit jamais une clé : B10, livraison 4a), elle attend
    // que la personne colle sa clé sur la page Connecteurs API, et ne s'active pas avant.
    const brouillon = await sources.creer(tenantId, { kind: 'http', label: 'Sans jeton', baseUrl: 'https://api.client.fr/x', authKind: 'bearer' });
    expect(brouillon).toMatchObject({ status: 'draft', aAuthentification: false });
    await expect(sources.patch(tenantId, brouillon.id, { status: 'active' })).rejects.toThrow();
    expect(await sources.patch(tenantId, brouillon.id, { authSecret: 'jeton', status: 'active' })).toMatchObject({ status: 'active', aAuthentification: true });
    await expect(pool.query(`insert into agent_tool_sources (tenant_id, kind, label, base_url, auth_kind, status)
      values ($1, 'http', 'active-sans-jeton', 'https://x.fr', 'bearer', 'active')`, [tenantId])).rejects.toThrow();
    // En-tête : la clé attend aussi en brouillon, jamais un système actif (0331).
    await expect(pool.query(`insert into agent_tool_sources (tenant_id, kind, label, base_url, auth_kind, auth_header_name)
      values ($1, 'http', 'entete-brouillon', 'https://x.fr', 'header', 'X-Api-Key')`, [tenantId])).resolves.toBeDefined();
    await expect(pool.query(`insert into agent_tool_sources (tenant_id, kind, label, base_url, auth_kind, auth_header_name, status)
      values ($1, 'http', 'entete-active', 'https://x.fr', 'header', 'X-Api-Key', 'active')`, [tenantId])).rejects.toThrow();
    // La structure, elle, ne s'attend pas.
    await expect(sources.creer(tenantId, { kind: 'http', label: 'Header sans nom', baseUrl: 'https://api.client.fr/x', authKind: 'header', authSecret: 'v' }))
      .rejects.toThrow();
  });

  it('un libellé en double rend une erreur TYPÉE (donc un 409, pas un 500)', async () => {
    await sources.creer(tenantId, { kind: 'http', label: 'Doublon', baseUrl: 'https://api.client.fr/a', authKind: 'none' });
    await expect(sources.creer(tenantId, { kind: 'http', label: 'doublon', baseUrl: 'https://api.client.fr/b', authKind: 'none' }))
      .rejects.toBeInstanceOf(LabelSourceDejaPris);
  });

  it('🔴 deux clients sont ÉTANCHES, en lecture comme à l’appel', async () => {
    const mienne = await sources.creer(tenantId, { kind: 'http', label: 'Privee', baseUrl: 'https://api.client.fr/prive', authKind: 'bearer', authSecret: 'x' });
    expect(await sources.parId(autreTenantId, mienne.id)).toBeNull();
    expect(await sources.pourAppel(autreTenantId, mienne.id)).toBeNull();
    expect(await sources.patch(autreTenantId, mienne.id, { label: 'volee' })).toBeNull();
    expect(await sources.supprimer(autreTenantId, mienne.id)).toBe(false);
    expect((await sources.lister(autreTenantId)).some((s) => s.id === mienne.id)).toBe(false);
  });

  it('la dernière épreuve se lit, et une réussite efface l’erreur précédente', async () => {
    const s = await sources.creer(tenantId, { kind: 'http', label: 'Epreuve', baseUrl: 'https://api.client.fr/e', authKind: 'none' });
    await sources.marquerEpreuve(tenantId, s.id, false, 'jeton expiré');
    let lu = (await sources.parId(tenantId, s.id))!;
    expect(lu.lastError).toBe('jeton expiré');
    expect(lu.lastOkAt).toBeNull();
    await sources.marquerEpreuve(tenantId, s.id, true);
    lu = (await sources.parId(tenantId, s.id))!;
    expect(lu.lastError).toBeNull();
    expect(lu.lastOkAt).not.toBeNull();
  });

  it('🔴 supprimer une source emporte ses outils, et le compteur d’outils ACTIFS est juste', async () => {
    // `on delete cascade` : un outil `http` orphelin violerait la contrainte d'intégrité de la 0088, et
    // resterait de toute façon inappelable.
    const agentId = (await pool.query<{ id: string }>(
      `insert into agents (tenant_id, label, mention_ia, modele) values ($1, 'itest', 'IA', 'm') returning id`, [tenantId],
    )).rows[0]!.id;
    const s = await sources.creer(tenantId, { kind: 'http', label: 'AvecOutils', baseUrl: 'https://api.client.fr/o', authKind: 'none' });
    const userId = (await pool.query<{ id: string }>(
      `insert into users (tenant_id, email, role) values ($1, 'itest-src@e.test', 'admin') returning id`, [tenantId],
    )).rows[0]!.id;
    // ⚠️ DEUX ÉCRITURES DEPUIS LA MIGRATION 0127 : la définition PUIS le consentement. `outilsActifs` compte
    // désormais par la jointure, donc une définition sans ligne de liaison compterait ZÉRO et ce test
    // vérifierait le contraire de ce qu'il annonce.
    const outil = await pool.query<{ id: string }>(
      `insert into agent_tools (tenant_id, origin, source_id, name, title, description, ne_pas_utiliser, params, binding, risk)
       values ($1, 'http', $2, 'lire_commande', 'Lire', 'd', 'n', '[]'::jsonb, '{}'::jsonb, 'read') returning id`,
      [tenantId, s.id],
    );
    await pool.query(
      `insert into agent_tool_consommateurs (tenant_id, tool_id, consommateur, tool_name, actif, active_par, active_le)
       values ($1, $2, $3, (select name from agent_tools where id = $2), true, $4, now())`,
      [tenantId, outil.rows[0]!.id, `agent:${agentId}`, userId],
    );
    expect((await sources.parId(tenantId, s.id))!.outilsActifs).toBe(1);

    await sources.supprimer(tenantId, s.id);
    const reste = await pool.query('select 1 from agent_tools where source_id = $1', [s.id]);
    expect(reste.rowCount).toBe(0);
  });

  it('🔴 une source qui porte un appel enregistré : erreur TYPÉE (donc un 409), la source reste, puis elle part', async () => {
    // `on delete restrict` de 0105 : le refus vient de la base. Il remontait en 500 (SANDBOX, 2026-11-03).
    const requetes = new PgRequeteStore(pool);
    const s = await sources.creer(tenantId, { kind: 'http', label: 'AvecAppel', baseUrl: 'https://api.client.fr/a', authKind: 'none' });
    const appel = await requetes.creer(tenantId, {
      sourceId: s.id, label: 'Envoyer', methode: 'GET', chemin: '/x',
      parametres: [], entetes: [], corps: { mode: 'aucun' }, variables: [], outputPaths: [], valeursTest: {},
    });
    await expect(sources.supprimer(tenantId, s.id)).rejects.toBeInstanceOf(SourcePorteDesAppels);
    expect(await sources.parId(tenantId, s.id)).not.toBeNull();
    await requetes.supprimer(tenantId, appel.id);
    expect(await sources.supprimer(tenantId, s.id)).toBe(true);
  });

  it('🔴 la base REFUSE un outil externe SANS source, et un outil maison AVEC', async () => {
    // La contrainte d'intégrité de la 0088. Sans elle, un outil `http` sans source serait actif, exposé au
    // modèle, et refuserait à chaque appel : le client verrait un agent qui « ne fait rien ».
    // ⚠️ AUCUN AGENT ICI, et ce n'est pas un oubli : depuis 0128 une définition n'en référence plus aucun.
    // En créer un pour la forme laisserait croire que la contrainte testée dépend de lui.
    const insere = (origin: string, sourceId: string | null) => pool.query(
      `insert into agent_tools (tenant_id, origin, source_id, name, title, description, ne_pas_utiliser, params, binding, risk)
       values ($1, $2, $3, 'x_' || substr(md5(random()::text), 1, 8), 't', 'd', 'n', '[]'::jsonb, '{}'::jsonb, 'read')`,
      [tenantId, origin, sourceId],
    );
    const s = await sources.creer(tenantId, { kind: 'http', label: 'Integrite', baseUrl: 'https://api.client.fr/i', authKind: 'none' });
    await expect(insere('http', null)).rejects.toThrow();
    await expect(insere('mba', s.id)).rejects.toThrow();
    await expect(insere('http', s.id)).resolves.toBeDefined();
  });

  it('🔴 une source OAuth : la connexion se relit sans le mot de passe, le mot de passe est chiffré (0325)', async () => {
    const oauth = { tokenUrl: 'https://auth.client.fr/token', clientId: 'api', username: 'demo', scope: 'openid' };
    const s = await sources.creer(tenantId, {
      kind: 'http', label: 'Wizidee', baseUrl: 'https://api.client.fr', authKind: 'oauth_password', oauth, authSecret: 'mot-de-passe-42',
    });
    expect(s.oauth).toEqual(oauth);
    expect(JSON.stringify(s)).not.toContain('mot-de-passe-42');
    const brut = await pool.query<{ auth_secret_enc: string; auth_oauth: unknown }>('select auth_secret_enc, auth_oauth from agent_tool_sources where id = $1', [s.id]);
    expect(brut.rows[0]!.auth_secret_enc).not.toContain('mot-de-passe-42');
    expect(JSON.stringify(brut.rows[0]!.auth_oauth)).not.toContain('mot-de-passe-42');
    expect(await sources.pourAppel(tenantId, s.id)).toMatchObject({ authKind: 'oauth_password', oauth, authSecret: 'mot-de-passe-42' });
    // La connexion se remplace entière ; quitter le mode OAuth l'efface.
    const maj = await sources.patch(tenantId, s.id, { oauth: { ...oauth, username: 'autre' } });
    expect(maj!.oauth!.username).toBe('autre');
    const bearer = await sources.patch(tenantId, s.id, { authKind: 'bearer', authSecret: 'jeton' });
    expect(bearer!.oauth).toBeNull();
    expect((await pool.query('select auth_oauth from agent_tool_sources where id = $1', [s.id])).rows[0].auth_oauth).toBeNull();
  });

  it('🔴 la base REFUSE une source OAuth sans connexion, ou ACTIVE sans mot de passe (0325, 0331)', async () => {
    await expect(pool.query(`insert into agent_tool_sources (tenant_id, kind, label, base_url, auth_kind, auth_secret_enc)
      values ($1, 'http', 'sans-connexion', 'https://x.fr', 'oauth_password', 'chiffre')`, [tenantId])).rejects.toThrow();
    await expect(pool.query(`insert into agent_tool_sources (tenant_id, kind, label, base_url, auth_kind, auth_oauth, status)
      values ($1, 'http', 'sans-secret', 'https://x.fr', 'oauth_password', '{}'::jsonb, 'active')`, [tenantId])).rejects.toThrow();
    // En brouillon, le mot de passe attend (0331).
    await expect(pool.query(`insert into agent_tool_sources (tenant_id, kind, label, base_url, auth_kind, auth_oauth)
      values ($1, 'http', 'sans-secret-brouillon', 'https://x.fr', 'oauth_password', '{}'::jsonb)`, [tenantId])).resolves.toBeDefined();
  });

  it('🔴 une source par client et secret : la connexion se relit sans identifiant ni secret, préfixe compris (0341)', async () => {
    const oauth = {
      tokenUrl: 'https://accounts.zoho.eu/oauth/v2/token?soid=ZohoCRM.600123', clientId: '1000.ABC', username: '',
      scope: 'ZohoCRM.modules.contacts.READ', prefixe: 'Zoho-oauthtoken',
    };
    const s = await sources.creer(tenantId, {
      kind: 'http', label: 'Zoho CRM', baseUrl: 'https://www.zohoapis.eu/crm/v8', authKind: 'oauth_client', oauth, authSecret: 'secret-du-client',
    });
    expect(s.authKind).toBe('oauth_client');
    expect(s.oauth).toEqual(oauth);
    expect(JSON.stringify(s)).not.toContain('secret-du-client');
    const brut = await pool.query<{ auth_secret_enc: string; auth_oauth: unknown }>('select auth_secret_enc, auth_oauth from agent_tool_sources where id = $1', [s.id]);
    expect(brut.rows[0]!.auth_secret_enc).not.toContain('secret-du-client');
    expect(JSON.stringify(brut.rows[0]!.auth_oauth)).not.toContain('secret-du-client');
    expect(await sources.pourAppel(tenantId, s.id)).toMatchObject({ authKind: 'oauth_client', oauth, authSecret: 'secret-du-client' });
    // Passer au mot de passe : la connexion se remplace, le mode et le secret suivent.
    const enMotDePasse = await sources.patch(tenantId, s.id, {
      authKind: 'oauth_password', oauth: { ...oauth, username: 'demo' }, authSecret: 'mot-de-passe',
    });
    expect(enMotDePasse).toMatchObject({ authKind: 'oauth_password', oauth: { username: 'demo' } });
  });

  it('🔴 la base accepte le mode oauth_client à la même condition que le mot de passe, et refuse un mode inconnu (0341)', async () => {
    await expect(pool.query(`insert into agent_tool_sources (tenant_id, kind, label, base_url, auth_kind, auth_secret_enc)
      values ($1, 'http', 'client-sans-connexion', 'https://x.fr', 'oauth_client', 'chiffre')`, [tenantId])).rejects.toThrow();
    await expect(pool.query(`insert into agent_tool_sources (tenant_id, kind, label, base_url, auth_kind, auth_oauth, status)
      values ($1, 'http', 'client-sans-secret', 'https://x.fr', 'oauth_client', '{}'::jsonb, 'active')`, [tenantId])).rejects.toThrow();
    await expect(pool.query(`insert into agent_tool_sources (tenant_id, kind, label, base_url, auth_kind, auth_oauth)
      values ($1, 'http', 'client-brouillon', 'https://x.fr', 'oauth_client', '{}'::jsonb)`, [tenantId])).resolves.toBeDefined();
    await expect(pool.query(`insert into agent_tool_sources (tenant_id, kind, label, base_url, auth_kind, auth_oauth)
      values ($1, 'http', 'mode-inconnu', 'https://x.fr', 'oauth_jwt', '{}'::jsonb)`, [tenantId])).rejects.toThrow();
  });

  it('un corps « formulaire » se relit avec ses cases fichier (0325)', async () => {
    const s = await sources.creer(tenantId, { kind: 'http', label: 'Formulaire', baseUrl: 'https://f.client.fr', authKind: 'none' });
    const requetes = new PgRequeteStore(pool);
    const r = await requetes.creer(tenantId, {
      sourceId: s.id, label: 'Analyser', methode: 'POST', chemin: '/analyze', parametres: [], entetes: [],
      corps: { mode: 'formulaire', champs: [{ cle: 'file', valeur: '{{piece}}', fichier: true }, { cle: 'dbId', valeur: '1', fichier: false }] },
      variables: [], outputPaths: ['status'], valeursTest: {},
    } as never);
    expect((await requetes.parId(tenantId, r.id))!.corps).toEqual({
      mode: 'formulaire', champs: [{ cle: 'file', valeur: '{{piece}}', fichier: true }, { cle: 'dbId', valeur: '1', fichier: false }],
    });
  });
});
