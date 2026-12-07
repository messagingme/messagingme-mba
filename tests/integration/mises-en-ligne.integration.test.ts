import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgMisesEnLigne } from '../../src/mise-en-ligne/store.pg';
import type { ActionGardee } from '../../src/mise-en-ligne/mise-en-ligne';
import { DELAI_DE_REPRISE_INDIVIDUELLE_MS, RECAPITULATIF_EFFACE } from '../../src/mise-en-ligne/envois';

const url = process.env.DATABASE_URL ?? '';

/**
 * LES MISES EN LIGNE EN BASE (lot 1 du CSM virtuel, B2, migration 0316). Ce que le cœur suppose du magasin, prouvé sur
 * le vrai Postgres : le clic est UNE requête conditionnelle (une seule acceptation, pas échue, sur la même empreinte) ;
 * le bail n'a qu'un porteur, se reprend à l'échéance, et son jeton garde chaque écriture ; les accès (l'admin qui a
 * cliqué, la personne et l'autorisation qui ont préparé) se relisent à la prise du bail ; les CHECK tiennent.
 */
describe.skipIf(!url)('les mises en ligne (Postgres)', () => {
  let pool: Pool;
  let tenantId = '';
  let autreTenant = '';
  let csm = '';
  let admin = '';
  let autorisation = '';
  const store = () => new PgMisesEnLigne(pool);
  const ACTIONS: ActionGardee[] = [{ type: 'repondeur', scenario: randomUUID(), nom: 'Qualification', delaiS: 86400 }];
  const proposer = (expireLe = new Date(Date.now() + 3_600_000)) => store().inserer(tenantId, {
    proposeePar: csm, autorisationId: autorisation, libelle: 'Activer sur WhatsApp',
    recapitulatif: ['Le scénario « Qualification » répond.'], actions: ACTIONS, empreinte: 'e1', expireLe,
  });
  const acceptee = async (): Promise<string> => {
    const { id } = await proposer();
    expect(await store().accepter(tenantId, id, admin, 'e1')).toBe('ok');
    return id;
  };
  /** Un envoi à une personne (B8, livraison 2) : son numéro, ses valeurs et le numéro masqué montré, le temps du clic. */
  const RESTE = { type: 'modele', nom: 'le modèle « commande_prete » (fr)', modele: 'commande_prete', langue: 'fr', categorie: 'utility', declarePar: 'u-1' };
  const ENVOI = [{ ...RESTE, valeurs: ['Claire'], destinataire: '+33 •• •• •• 78', telephone: '+33612345678' }] as unknown as ActionGardee[];
  const proposerEnvoi = (expireLe = new Date(Date.now() + 3_600_000)) => store().inserer(tenantId, {
    proposeePar: csm, autorisationId: autorisation, libelle: 'Envoyer à 1 contact',
    recapitulatif: ['Le modèle « commande_prete » part vers le +33 •• •• •• 78, avec : « Claire »'], actions: ENVOI, empreinte: 'e1', expireLe,
  });
  /** Ce qui reste d'un envoi effacé : rien de son destinataire. */
  const efface = { actions: [RESTE], recapitulatif: [RECAPITULATIF_EFFACE], empreinte: 'expurgee' };
  /** Aucune trace du destinataire dans la ligne relue : ni ses clés, ni son numéro, ni ses valeurs. */
  const sansContact = (l: unknown): boolean => {
    const a = (l as { actions: Array<Record<string, unknown>> }).actions[0]!;
    const texte = JSON.stringify(l);
    return !('telephone' in a) && !('valeurs' in a) && !('destinataire' in a) && !texte.includes('612345678') && !texte.includes('Claire');
  };

  it('un envoi préparé deux fois retrouve le bouton vivant de la même personne, sur la même empreinte, dans son espace', async () => {
    const { id } = await proposerEnvoi();
    expect(await store().trouverProposee(tenantId, csm, 'e1')).toBe(id);
    expect(await store().trouverProposee(tenantId, admin, 'e1')).not.toBe(id);
    expect(await store().trouverProposee(autreTenant, csm, 'e1')).toBeNull();
    expect(await store().trouverProposee(tenantId, csm, 'autre')).toBeNull();
    await pool.query(`update mises_en_ligne set expire_le = now() - interval '1 second' where id = $1`, [id]);
    expect(await store().trouverProposee(tenantId, csm, 'e1')).not.toBe(id);
  });

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 4 });
    const espace = async (nom: string) => (await pool.query<{ id: string }>('insert into tenants (name) values ($1) returning id', [nom])).rows[0]!.id;
    tenantId = await espace('itest-mises-en-ligne');
    autreTenant = await espace('itest-mises-en-ligne-autre');
    const membre = async (role: string) => (await pool.query<{ id: string }>(
      'insert into users (tenant_id, email, role) values ($1, $2, $3) returning id', [tenantId, `itest-mel-${randomUUID()}@exemple.test`, role],
    )).rows[0]!.id;
    csm = await membre('admin');
    admin = await membre('admin');
    autorisation = (await pool.query<{ id: string }>(
      `insert into oauth_autorisations (tenant_id, user_id, client_id, scopes, resource) values ($1, $2, $3, $4, $5) returning id`,
      [tenantId, csm, 'https://claude.ai/itest-mel', ['mcp:write'], 'https://api.exemple.test/mcp'],
    )).rows[0]!.id;
  });

  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [[tenantId, autreTenant]]);
    await pool.end();
  });

  it('🔴 une correction remplace les propositions ouvertes de la même automation, et elles seules (pilote Calendly du CSM, lot B)', async () => {
    const A = randomUUID();
    const regle = (automation: string) =>
      [{ type: 'configuration_automation', automation, nom: 'Rappel', change: ['le réglage de son déclencheur'] }] as unknown as ActionGardee[];
    const inserer = (actions: ActionGardee[], tenant = tenantId, libelle = 'Changer l’automation') => store().inserer(tenant, {
      proposeePar: csm, autorisationId: autorisation, libelle, recapitulatif: ['x'], actions, empreinte: 'e1',
      expireLe: new Date(Date.now() + 3_600_000),
    });
    const ancienne = await inserer(regle(A), tenantId, 'Douze heures');
    const autreAutomation = await inserer(regle(randomUUID()));
    const autreEspace = await inserer(regle(A), autreTenant);
    const publication = await inserer(ACTIONS);
    const dejaAcceptee = await inserer(regle(A));
    expect(await store().accepter(tenantId, dejaAcceptee.id, admin, 'e1')).toBe('ok');
    const correction = await inserer(regle(A), tenantId, 'Deux heures');
    // 🔴 Une préparation PLUS RÉCENTE que la correction (deux préparations simultanées) n'est jamais remplacée par elle.
    const plusRecente = await inserer(regle(A), tenantId, 'Trois heures');
    // Les heures de création posées une minute à part, dans l'ordre des insertions : deux insertions successives peuvent
    // partager la même milliseconde sur le banc, et l'ordre du remplacement ne doit pas tenir au hasard des identifiants.
    const ordre = [ancienne, autreAutomation, autreEspace, publication, dejaAcceptee, correction, plusRecente];
    for (const [i, l] of ordre.entries()) {
      await pool.query(`update mises_en_ligne set cree_le = now() - make_interval(mins => $2) where id = $1`, [l.id, ordre.length - i]);
    }
    expect(await store().remplacerProposees(tenantId, correction.id, { automations: [A], repondeur: false }))
      .toEqual([{ id: ancienne.id, libelle: 'Douze heures', change: ['le réglage de son déclencheur'] }]);
    expect(await store().lire(tenantId, ancienne.id)).toMatchObject({ etat: 'proposee', expiree: true, remplacee: true });
    // Le clic sur la remplacée échoue : elle est échue.
    expect(await store().accepter(tenantId, ancienne.id, admin, 'e1')).toBe('expiree');
    for (const intacte of [autreAutomation.id, publication.id, correction.id, plusRecente.id]) {
      expect(await store().lire(tenantId, intacte), intacte).toMatchObject({ expiree: false, remplacee: false });
    }
    expect(await store().lire(autreTenant, autreEspace.id)).toMatchObject({ expiree: false, remplacee: false });
    expect(await store().lire(tenantId, dejaAcceptee.id)).toMatchObject({ etat: 'acceptee', remplacee: false });
    // Sans automation à régler, rien n'est touché.
    expect(await store().remplacerProposees(tenantId, correction.id, { automations: [], repondeur: false })).toEqual([]);
  });

  it('🔴 un répondeur préparé remplace les propositions ouvertes qui règlent le répondeur, et elles seules (CSM, lot 2, B1)', async () => {
    // Un espace à lui : les autres cas de ce fichier laissent des propositions ouvertes dans `tenantId`, dont un répondeur.
    const espace = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-mel-repondeur') returning id`)).rows[0]!.id;
    const inserer = (actions: ActionGardee[], libelle: string, tenant = espace) => store().inserer(tenant, {
      proposeePar: csm, autorisationId: autorisation, libelle, recapitulatif: ['x'], actions, empreinte: 'e1',
      expireLe: new Date(Date.now() + 3_600_000),
    });
    const robot = (nom: string) => [{
      type: 'configuration_repondeur', nom, choix: { mode: 'agent', agentId: randomUUID() },
      avant: { mode: 'equipe', agentId: null, workflowId: null, adresseId: null, delaiS: 86400, mbaAllume: false },
      aujourdhui: 'l’équipe', allumeMba: false, quitteMba: false, enLigne: null, tiers: [],
    }] as unknown as ActionGardee[];
    const graphe = { nodes: [], edges: [] };
    const publicationEtRepondeur = [
      { type: 'publier', scenario: randomUUID(), nom: 'Accueil', graphe },
      { type: 'repondeur', scenario: randomUUID(), nom: 'Accueil', delaiS: 86400 },
    ] as unknown as ActionGardee[];
    const publicationSeule = [{ type: 'publier', scenario: randomUUID(), nom: 'Relance', graphe }] as unknown as ActionGardee[];
    const automation = [{ type: 'configuration_automation', automation: randomUUID(), nom: 'Rappel', change: ['son nom'] }] as unknown as ActionGardee[];
    const agentA = await inserer(robot('l’agent IA « A »'), 'Faire répondre l’agent IA');
    const goLive = await inserer(publicationEtRepondeur, 'Activer sur WhatsApp');
    const autre = await inserer(publicationSeule, 'Publier les modifications');
    const auto = await inserer(automation, 'Modifier l’automation');
    const ailleurs = await inserer(robot('l’agent IA « A »'), 'Faire répondre l’agent IA', autreTenant);
    const agentB = await inserer(robot('l’agent IA « B »'), 'Faire répondre l’agent IA');
    const ordre = [agentA, goLive, autre, auto, ailleurs, agentB];
    for (const [i, l] of ordre.entries()) {
      await pool.query(`update mises_en_ligne set cree_le = now() - make_interval(mins => $2) where id = $1`, [l.id, ordre.length - i]);
    }
    // Ce que chaque remplacée changeait, dit pour l'outil : le répondeur, et les publications d'une mise en ligne qui le portait.
    const remplacees = await store().remplacerProposees(espace, agentB.id, { automations: [], repondeur: true });
    expect([...remplacees].sort((a, b) => a.libelle.localeCompare(b.libelle))).toEqual([
      { id: goLive.id, libelle: 'Activer sur WhatsApp', change: ['la publication du scénario « Accueil »', 'qui répond au client : le scénario « Accueil »'] },
      { id: agentA.id, libelle: 'Faire répondre l’agent IA', change: ['qui répond au client : l’agent IA « A »'] },
    ]);
    for (const remplacee of [agentA.id, goLive.id]) {
      expect(await store().lire(espace, remplacee), remplacee).toMatchObject({ etat: 'proposee', expiree: true, remplacee: true });
    }
    // Ni une publication sans répondeur, ni une automation, ni un autre espace, ni la nouvelle elle-même.
    for (const intacte of [autre.id, auto.id, agentB.id]) {
      expect(await store().lire(espace, intacte), intacte).toMatchObject({ expiree: false, remplacee: false });
    }
    expect(await store().lire(autreTenant, ailleurs.id)).toMatchObject({ expiree: false, remplacee: false });
    // Une préparation qui ne règle pas le répondeur (une automation) laisse ouvert un répondeur plus ancien qu'elle.
    const encore = await inserer(robot('l’agent IA « C »'), 'Faire répondre l’agent IA');
    await pool.query(`update mises_en_ligne set cree_le = now() - interval '30 minutes' where id = $1`, [encore.id]);
    expect(await store().remplacerProposees(espace, agentB.id, { automations: [randomUUID()], repondeur: false })).toEqual([]);
    expect(await store().lire(espace, encore.id)).toMatchObject({ expiree: false, remplacee: false });
    await pool.query('delete from tenants where id = $1', [espace]);
  });

  it('🔴 les boutons en attente : les ouvertes de l’espace seules, la plus récente d’abord, bornées, sans récapitulatif', async () => {
    // Un espace à lui, comme le cas du répondeur : les autres cas laissent des propositions ouvertes dans `tenantId`.
    const espace = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-mel-ouvertes') returning id`)).rows[0]!.id;
    const inserer = (libelle: string, tenant = espace, expireLe = new Date(Date.now() + 3_600_000)) => store().inserer(tenant, {
      proposeePar: csm, autorisationId: autorisation, libelle, recapitulatif: ['Le modèle part, avec : « Claire »'],
      actions: ACTIONS, empreinte: 'e1', expireLe,
    });
    const ancienne = await inserer('Publier les modifications');
    const recente = await inserer('Activer sur WhatsApp');
    const echue = await inserer('Allumer l’automation', espace, new Date(Date.now() - 1000));
    const remplacee = await inserer('Faire répondre l’agent IA');
    const acceptee = await inserer('Modifier l’automation');
    const ailleurs = await inserer('Activer sur WhatsApp', autreTenant);
    const ordre = [ancienne, recente, echue, remplacee, acceptee, ailleurs];
    for (const [i, l] of ordre.entries()) {
      await pool.query(`update mises_en_ligne set cree_le = now() - make_interval(mins => $2) where id = $1`, [l.id, ordre.length - i]);
    }
    // Remplacée : son expiration ramenée à sa création, comme `remplacerProposees` le fait.
    await pool.query('update mises_en_ligne set expire_le = cree_le where id = $1', [remplacee.id]);
    expect(await store().accepter(espace, acceptee.id, admin, 'e1')).toBe('ok');

    const rendus = await store().ouvertes(espace, 10);
    expect(rendus.map((b) => b.id)).toEqual([recente.id, ancienne.id]);
    expect(rendus[0]).toMatchObject({ id: recente.id, libelle: 'Activer sur WhatsApp' });
    expect(new Date(rendus[0]!.expireLe).getTime()).toBeGreaterThan(Date.now());
    // Le libellé seul : rien du récapitulatif, qui peut nommer une personne.
    expect(JSON.stringify(rendus)).not.toContain('Claire');
    expect(await store().ouvertes(espace, 1)).toEqual([rendus[0]]);
    const ailleursRendus = (await store().ouvertes(autreTenant, 10)).map((b) => b.id);
    expect(ailleursRendus).toContain(ailleurs.id);
    expect(ailleursRendus).not.toContain(recente.id);
    await pool.query('delete from tenants where id = $1', [espace]);
  });

  it('🔴 le clic, en une requête : une seule acceptation, pas échue, sur la même empreinte, dans son espace', async () => {
    const { id } = await proposer();
    expect(await store().accepter(tenantId, id, admin, 'autre')).toBe('modifiee');
    expect(await store().accepter(autreTenant, id, admin, 'e1')).toBe('inconnue');
    expect(await store().lire(autreTenant, id)).toBeNull();
    const deux = await Promise.all([store().accepter(tenantId, id, admin, 'e1'), store().accepter(tenantId, id, admin, 'e1')]);
    expect([...deux].sort()).toEqual(['deja', 'ok']);
    expect(await store().lire(tenantId, id)).toMatchObject({ etat: 'acceptee', accepteePar: admin, expiree: false, enCours: false });

    const echue = await proposer(new Date(Date.now() - 1000));
    expect(await store().accepter(tenantId, echue.id, admin, 'e1')).toBe('expiree');
    // 🔴 Échue d'elle-même (son échéance n'est pas son heure de création) : « expirée », jamais « remplacée ».
    expect(await store().lire(tenantId, echue.id)).toMatchObject({ etat: 'proposee', expiree: true, remplacee: false });
  });

  it('🔴 le bail : un seul porteur, repris à l’échéance, et le jeton garde chaque écriture', async () => {
    const { id } = await proposer();
    expect(await store().reclamer(tenantId, id, randomUUID(), 120)).toBeNull();
    expect(await store().accepter(tenantId, id, admin, 'e1')).toBe('ok');
    const j1 = randomUUID();
    expect(await store().reclamer(tenantId, id, j1, 120)).toMatchObject({ accepteePar: admin, clicValide: true, accesValide: true, resultat: [] });
    expect(await store().reclamer(tenantId, id, randomUUID(), 120)).toBeNull();
    expect((await store().lire(tenantId, id))?.enCours).toBe(true);
    expect(await store().noterResultat(tenantId, id, randomUUID(), { ok: true, etat: 'branche' }, 120)).toBe(false);
    expect(await store().noterResultat(tenantId, id, j1, { ok: true, etat: 'branche' }, 120)).toBe(true);

    // Le bail échu : un autre le reprend avec ce qui est déjà fait, et l'ancien porteur ne peut plus rien conclure.
    await pool.query(`update mises_en_ligne set execution_bail = now() - interval '1 second' where id = $1`, [id]);
    const j2 = randomUUID();
    expect((await store().reclamer(tenantId, id, j2, 120))?.resultat).toEqual([{ ok: true, etat: 'branche' }]);
    expect(await store().terminer(tenantId, id, j1, 'faite')).toBe(false);
    expect(await store().terminer(tenantId, id, j2, 'faite')).toBe(true);
    expect(await store().lire(tenantId, id)).toMatchObject({ etat: 'faite', enCours: false });
    expect(await store().reclamer(tenantId, id, randomUUID(), 120)).toBeNull();
  });

  it('🔴 un envoi à une personne perd son numéro, ses valeurs et ce qui les montrait en se fermant ; une publication garde les siens', async () => {
    const { id } = await proposerEnvoi();
    expect(await store().accepter(tenantId, id, admin, 'e1')).toBe('ok');
    const j = randomUUID();
    const prise = await store().reclamer(tenantId, id, j, 120);
    // L'heure du clic, d'où l'exécution juge si un envoi peut encore se reprendre.
    expect(Math.abs(Date.parse(prise!.accepteeLe) - Date.now())).toBeLessThan(60_000);
    expect(prise!.actions).toEqual(ENVOI);
    expect(await store().terminer(tenantId, id, j, 'echouee')).toBe(true);
    expect(await store().lire(tenantId, id)).toMatchObject({ etat: 'echouee', ...efface });
    // 🔴 Les CLÉS sont parties, pas seulement le récapitulatif : `toMatchObject` tolère les clés en trop.
    expect(sansContact(await store().lire(tenantId, id))).toBe(true);
    const pub = await acceptee();
    const jp = randomUUID();
    await store().reclamer(tenantId, pub, jp, 120);
    expect(await store().terminer(tenantId, pub, jp, 'faite')).toBe(true);
    expect(await store().lire(tenantId, pub)).toMatchObject({ etat: 'faite', actions: ACTIONS, recapitulatif: ['Le scénario « Qualification » répond.'], empreinte: 'e1' });
  });

  it('🔴 un geste de l’équipe (B10, livraison 6c) perd l’adresse et le nom de la personne visée en se fermant, ou au balayage', async () => {
    const membre = randomUUID();
    const GESTES = [
      { type: 'invitation_membre', nom: 'une invitation à rejoindre l’équipe', destinataire: { email: 'paul@client.fr', nom: 'Paul Durand' }, role: 'agent', roleEffectif: 'agent' },
      { type: 'promotion_admin', nom: 'un membre nommé administrateur', membre, destinataire: { email: 'paul@client.fr', nom: 'Paul Durand' }, role: 'agent', desactive: false },
      { type: 'reactivation_membre', nom: 'un compte réactivé', membre, destinataire: { email: 'paul@client.fr', nom: 'Paul Durand' }, role: 'agent', desactive: true },
      { type: 'retrait_membre', nom: 'un membre retiré', membre, destinataire: { email: 'paul@client.fr', nom: 'Paul Durand' }, role: 'agent', desactive: false },
      // Le numéro (livraison 6d) : le numéro affiché sous `destinataire`, effacé de même.
      { type: 'delier_numero', nom: 'le numéro de l’espace', phoneNumberId: 'pn-1', destinataire: 'Paul Durand +33 6 12 34 56 78' },
      { type: 'relier_numero', nom: 'le numéro de l’espace', phoneNumberId: 'pn-1', destinataire: 'Paul Durand +33 6 12 34 56 78' },
      { type: 'deconnexion_numero', nom: 'le numéro de l’espace', phoneNumberId: 'pn-1', rattacheLe: '2026-11-01T10:00:00.000Z', destinataire: 'Paul Durand +33 6 12 34 56 78' },
    ];
    const preparer = (geste: (typeof GESTES)[number], expireLe = new Date(Date.now() + 3_600_000)) => store().inserer(tenantId, {
      proposeePar: csm, autorisationId: autorisation, libelle: 'Un geste de l’équipe',
      recapitulatif: ['« Paul Durand » (paul@client.fr) …'], actions: [geste] as unknown as ActionGardee[], empreinte: 'e1', expireLe,
    });
    const sansPersonne = (l: unknown): boolean => {
      const a = (l as { actions: Array<Record<string, unknown>> }).actions[0]!;
      return !('destinataire' in a) && !/paul@|Durand/.test(JSON.stringify(l));
    };
    for (const geste of GESTES) {
      const { id } = await preparer(geste);
      expect(await store().accepter(tenantId, id, admin, 'e1')).toBe('ok');
      const j = randomUUID();
      await store().reclamer(tenantId, id, j, 120);
      expect(await store().terminer(tenantId, id, j, 'faite')).toBe(true);
      const lue = await store().lire(tenantId, id);
      expect(lue, geste.type).toMatchObject({ etat: 'faite', recapitulatif: [RECAPITULATIF_EFFACE], empreinte: 'expurgee' });
      expect(sansPersonne(lue), geste.type).toBe(true);
      // Ce qui ne nomme personne reste : le geste, le membre par son identifiant, son rôle d'alors.
      expect((lue!.actions[0] as unknown as Record<string, unknown>).type).toBe(geste.type);
    }
    // Une invitation jamais cliquée, expirée : le balayage horaire l'efface aussi.
    const expiree = await preparer(GESTES[0]!, new Date(Date.now() - 1000));
    await store().expurgerEchues();
    expect(sansPersonne(await store().lire(tenantId, expiree.id))).toBe(true);
  });

  it('🔴 le balayage efface un bouton expiré et un clic trop ancien pour reprendre ; jamais un bouton vivant, un clic récent, ni une exécution en cours', async () => {
    const expire = await proposerEnvoi(new Date(Date.now() - 1000));
    const vivant = await proposerEnvoi();
    const recent = await proposerEnvoi();
    const ancien = await proposerEnvoi();
    const enCours = await proposerEnvoi();
    for (const { id } of [recent, ancien, enCours]) expect(await store().accepter(tenantId, id, admin, 'e1')).toBe('ok');
    const vieux = `${Math.ceil(DELAI_DE_REPRISE_INDIVIDUELLE_MS / 1000) + 60} seconds`;
    await pool.query(`update mises_en_ligne set acceptee_le = now() - $2::interval where id = any($1::uuid[])`, [[ancien.id, enCours.id], vieux]);
    // Une exécution vit encore sur le clic ancien : son bail court.
    await store().reclamer(tenantId, enCours.id, randomUUID(), 120);
    expect(await store().expurgerEchues()).toBeGreaterThanOrEqual(2);
    expect(await store().lire(tenantId, expire.id)).toMatchObject({ etat: 'proposee', ...efface });
    expect(await store().lire(tenantId, ancien.id)).toMatchObject({ etat: 'acceptee', ...efface });
    expect([sansContact(await store().lire(tenantId, expire.id)), sansContact(await store().lire(tenantId, ancien.id))]).toEqual([true, true]);
    for (const { id } of [vivant, recent, enCours]) expect(await store().lire(tenantId, id), id).toMatchObject({ actions: ENVOI, empreinte: 'e1' });
    // Un oui fermé que `terminer` aurait manqué (fermé par une autre voie) : le balayage l'efface aussi.
    const ferme = await proposerEnvoi();
    expect(await store().accepter(tenantId, ferme.id, admin, 'e1')).toBe('ok');
    await pool.query(`update mises_en_ligne set etat = 'faite', terminee_le = now() where id = $1`, [ferme.id]);
    await store().expurgerEchues();
    expect(sansContact(await store().lire(tenantId, ferme.id))).toBe(true);
    // Une publication expirée n'a rien d'un destinataire : le balayage ne la touche pas.
    const pub = await proposer(new Date(Date.now() - 1000));
    await store().expurgerEchues();
    expect(await store().lire(tenantId, pub.id)).toMatchObject({ actions: ACTIONS, empreinte: 'e1' });
  });

  it('🔴 prolonger repousse le bail sous son seul jeton, sans rien noter : une action longue garde la main (livraison 7.5)', async () => {
    const id = await acceptee();
    const j = randomUUID();
    await store().reclamer(tenantId, id, j, 120);
    // Le bail presque échu : un autre jeton ne le repousse pas, le porteur si, et rien n'est noté pour autant.
    await pool.query(`update mises_en_ligne set execution_bail = now() + interval '1 second' where id = $1`, [id]);
    expect(await store().prolonger(tenantId, id, randomUUID(), 120)).toBe(false);
    expect(await store().prolonger(autreTenant, id, j, 120)).toBe(false);
    expect(await store().prolonger(tenantId, id, j, 120)).toBe(true);
    const { rows } = await pool.query<{ reste: number }>(
      `select extract(epoch from execution_bail - now())::int as reste from mises_en_ligne where id = $1`, [id],
    );
    expect(rows[0]!.reste).toBeGreaterThan(100);
    expect((await store().lire(tenantId, id))?.resultat).toEqual([]);
    // Échu, puis repris par un autre : l'ancien porteur ne prolonge plus.
    await pool.query(`update mises_en_ligne set execution_bail = now() - interval '1 second' where id = $1`, [id]);
    expect(await store().reclamer(tenantId, id, randomUUID(), 120)).not.toBeNull();
    expect(await store().prolonger(tenantId, id, j, 120)).toBe(false);
  });

  it('relâcher rend le bail tout de suite, sous son seul jeton', async () => {
    const id = await acceptee();
    const j = randomUUID();
    await store().reclamer(tenantId, id, j, 120);
    await store().relacher(tenantId, id, randomUUID());
    expect(await store().reclamer(tenantId, id, randomUUID(), 120)).toBeNull();
    await store().relacher(tenantId, id, j);
    expect(await store().reclamer(tenantId, id, randomUUID(), 120)).not.toBeNull();
  });

  it('🔴 les accès se relisent à la prise du bail : l’admin qui a cliqué, la personne et l’autorisation qui ont préparé', async () => {
    const id = await acceptee();
    const prendre = async () => {
      await pool.query('update mises_en_ligne set execution_jeton = null, execution_bail = null where id = $1', [id]);
      return store().reclamer(tenantId, id, randomUUID(), 120);
    };
    await pool.query('update users set disabled_at = now() where id = $1', [admin]);
    expect(await prendre()).toMatchObject({ clicValide: false, accesValide: true });
    await pool.query('update users set disabled_at = null, role = $2 where id = $1', [admin, 'agent']);
    expect(await prendre()).toMatchObject({ clicValide: false });
    await pool.query('update users set role = $2 where id = $1', [admin, 'admin']);
    expect(await prendre()).toMatchObject({ clicValide: true, accesValide: true });
    await pool.query('update oauth_autorisations set revoque_le = now() where id = $1', [autorisation]);
    expect(await prendre()).toMatchObject({ clicValide: true, accesValide: false });
    await pool.query('update oauth_autorisations set revoque_le = null where id = $1', [autorisation]);
    await pool.query('update users set disabled_at = now() where id = $1', [csm]);
    expect(await prendre()).toMatchObject({ accesValide: false });
    await pool.query('update users set disabled_at = null where id = $1', [csm]);
  });

  it('les CHECK, sous leur nom : un état connu, un clic complet hors proposée, de 1 à 10 actions', async () => {
    const { id } = await proposer();
    await expect(pool.query(`update mises_en_ligne set etat = 'acceptee' where id = $1`, [id]))
      .rejects.toMatchObject({ constraint: 'mises_en_ligne_clic_check' });
    // Un clic complet, pour que seul l'état viole un CHECK (Postgres nommerait sinon le premier des deux).
    await expect(pool.query(`update mises_en_ligne set etat = 'perdue', acceptee_par = $2, acceptee_le = now() where id = $1`, [id, admin]))
      .rejects.toMatchObject({ constraint: 'mises_en_ligne_etat_check' });
    await expect(pool.query(`update mises_en_ligne set actions = '[]'::jsonb where id = $1`, [id]))
      .rejects.toMatchObject({ constraint: 'mises_en_ligne_actions_check' });
  });

  it('la suppression de l’espace emporte ses mises en ligne', async () => {
    const t = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-mel-cascade') returning id`)).rows[0]!.id;
    const { id } = await store().inserer(t, {
      proposeePar: csm, autorisationId: null, libelle: 'Publier les modifications', recapitulatif: [], actions: ACTIONS,
      empreinte: 'e', expireLe: new Date(Date.now() + 1000),
    });
    await pool.query('delete from tenants where id = $1', [t]);
    expect((await pool.query('select 1 from mises_en_ligne where id = $1', [id])).rowCount).toBe(0);
  });
});
