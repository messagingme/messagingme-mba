import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgRelancesCalendlyStore } from '../../src/calendly/relances.pg';
import { PgContactStore } from '../../src/crm/contact-store.pg';
import type { ConfigRelance, Invitation } from '../../src/calendly/relance';
import { compterEnMemoire, seuilsDeRelance } from '../../src/calendly/echeances-relance';
import type { ExecuteurSql } from '../../src/queue/queue';

const url = process.env.DATABASE_URL ?? '';

/**
 * LES RELANCES CALENDLY CONTRE UNE VRAIE BASE (pilote Calendly du CSM, lot A, migration 0350) : les invitations lues sur
 * les mesures du bloc (fenêtre, bloc, nature, anonymat, création de l'automation, espace), le claim d'une décision et ses
 * états finaux, la fiche et ses RDV depuis l'invitation, « déjà relancé », les comptes à fiabiliser, le résumé de l'outil,
 * et la purge RGPD.
 */
describe.skipIf(!url)('les relances Calendly en base', () => {
  let pool: Pool;
  let m: PgRelancesCalendlyStore;
  let t1: string;
  let t2: string;
  let wfInvit: string;
  let wfRelance: string;
  let auto: string;
  let autoAutre: string;
  let fiche: string;
  let bloquee: string;
  let desabonnee: string;
  let compte: string;
  const H = 3600_000;
  const base = new Date(Date.UTC(2026, 11, 8, 12, 0, 0));
  const il = (heures: number) => new Date(base.getTime() - heures * H);
  let cfg: ConfigRelance;

  const mesure = async (tenant: string, wf: string, bloc: string, waId: string, at: Date, kind = 'sent'): Promise<string> => (
    await pool.query<{ id: string }>(
      `insert into workflow_node_events (tenant_id, workflow_id, node_id, wa_id, kind, at) values ($1, $2, $3, $4, $5, $6) returning id`,
      [tenant, wf, bloc, waId, kind, at],
    )).rows[0]!.id;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    m = new PgRelancesCalendlyStore(pool);
    t1 = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-relances-1') returning id`)).rows[0]!.id;
    t2 = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-relances-2') returning id`)).rows[0]!.id;
    wfInvit = (await pool.query<{ id: string }>(`insert into workflows (tenant_id, name) values ($1, 'Invitation') returning id`, [t1])).rows[0]!.id;
    wfRelance = (await pool.query<{ id: string }>(`insert into workflows (tenant_id, name) values ($1, 'Relance') returning id`, [t1])).rows[0]!.id;
    cfg = { invitationWorkflowId: wfInvit, invitationNodeId: 'invit', delai: 24, unite: 'heures' };
    // L'automation est créée 30 h avant « maintenant » : une invitation plus ancienne n'est jamais candidate.
    auto = (await pool.query<{ id: string }>(
      `insert into automations (tenant_id, name, enabled, trigger_kind, trigger_config, workflow_id, created_at)
       values ($1, 'Relance RDV', true, 'calendly_sans_rdv', $2, $3, $4) returning id`,
      [t1, JSON.stringify(cfg), wfRelance, il(30)],
    )).rows[0]!.id;
    autoAutre = (await pool.query<{ id: string }>(
      `insert into automations (tenant_id, name, enabled, trigger_kind, trigger_config, workflow_id, created_at)
       values ($1, 'Autre relance', false, 'calendly_sans_rdv', $2, $3, $4) returning id`,
      [t1, JSON.stringify(cfg), wfRelance, il(30)],
    )).rows[0]!.id;
    fiche = (await pool.query<{ id: string }>(
      `insert into contacts (tenant_id, phone_e164, profile_name) values ($1, '+33600000881', 'Léa') returning id`, [t1],
    )).rows[0]!.id;
    bloquee = (await pool.query<{ id: string }>(
      `insert into contacts (tenant_id, phone_e164, blocked_at) values ($1, '+33600000882', now()) returning id`, [t1],
    )).rows[0]!.id;
    desabonnee = (await pool.query<{ id: string }>(
      `insert into contacts (tenant_id, phone_e164, opt_in_status) values ($1, '+33600000883', 'opted_out') returning id`, [t1],
    )).rows[0]!.id;
    compte = (await pool.query<{ id: string }>(
      `insert into calendly_comptes (portee, cible_uri, organisation_uri, nom, abonnement_uri, abonnement_etat)
       values ('organization', 'https://api.calendly.com/itest-relances/org', 'https://api.calendly.com/itest-relances/org', 'Org',
               'https://api.calendly.com/webhook_subscriptions/itest-relances', 'actif') returning id`,
    )).rows[0]!.id;
    await pool.query(`insert into calendly_branchements (tenant_id, compte_id, jeton_chiffre) values ($1, $2, 'v1.jeton-relances')`, [t1, compte]);
    // La « file » du test d'enfilement : une table que l'exécuteur de la transaction écrit.
    await pool.query(`create table if not exists itest_relances_file (invitation text)`);
    await pool.query(`delete from itest_relances_file`);
  });

  afterAll(async () => {
    await pool.query(`drop table if exists itest_relances_file`);
    await pool.query(`delete from calendly_comptes where cible_uri like 'https://api.calendly.com/itest-relances/%'`);
    await pool.query('delete from tenants where id = any($1::uuid[])', [[t1, t2]]);
    await pool.end();
  });

  it('🔴 les invitations : le bon bloc, envoyé, dans la fenêtre, après la création de l’automation, de cet espace, sans décision', async () => {
    const due = await mesure(t1, wfInvit, 'invit', '33600000881', il(24.1));
    const plusVieille = await mesure(t1, wfInvit, 'invit', '33600000881', il(26));
    await mesure(t1, wfInvit, 'invit', '33600000881', il(31)); // avant la création de l'automation
    await mesure(t1, wfInvit, 'autre-bloc', '33600000881', il(24.2));
    await mesure(t1, wfInvit, 'invit', '33600000881', il(24.3), 'delivered');
    await mesure(t1, wfInvit, 'invit', 'anonyme', il(24.4));
    await mesure(t1, wfInvit, 'invit', '33600000881', il(23)); // hors fenêtre (pas encore)
    const lues = await m.invitationsAEcheance(t1, auto, cfg, il(48), il(24), 10);
    expect(lues.map((i) => i.id)).toEqual([plusVieille, due]);
    expect(lues[1]).toMatchObject({ waId: '33600000881' });
    // Un autre espace ne voit rien de ces mesures, même sous le même scénario.
    expect(await m.invitationsAEcheance(t2, auto, cfg, il(48), il(24), 10)).toEqual([]);
    // La limite, et une décision retire l'invitation des candidates.
    expect(await m.invitationsAEcheance(t1, auto, cfg, il(48), il(24), 1)).toHaveLength(1);
    const inv: Invitation = { id: plusVieille, waId: '33600000881', le: il(26) };
    expect(await m.ecrireDecision(t1, auto, inv, il(2), fiche, { etat: 'ignoree', motif: 'desabonne' })).toBe(true);
    expect((await m.invitationsAEcheance(t1, auto, cfg, il(48), il(24), 10)).map((i) => i.id)).toEqual([due]);
  });

  it('🔴 une décision est un claim : une suspendue évolue, un état final ne bouge jamais, et l’issue ne part que d’une publiée', async () => {
    const id = await mesure(t1, wfInvit, 'invit', '33600000881', il(24.5));
    const inv: Invitation = { id, waId: '33600000881', le: il(24.5) };
    expect(await m.ecrireDecision(t1, auto, inv, il(0.5), fiche, { etat: 'suspendue', motif: 'livraisons_en_retard' })).toBe(true);
    // La même cause à la passe suivante ne réécrit rien (une panne ne réécrit pas chaque suspendue chaque minute).
    expect(await m.ecrireDecision(t1, auto, inv, il(0.5), fiche, { etat: 'suspendue', motif: 'livraisons_en_retard' })).toBe(false);
    expect(await m.ecrireDecision(t1, auto, inv, il(0.5), fiche, { etat: 'suspendue', motif: 'calendly_injoignable' })).toBe(true);
    expect(await m.ecrireDecision(t1, auto, inv, il(0.5), fiche, { etat: 'publiee' })).toBe(true);
    // Publiée : une seconde passe ne la reprend pas.
    expect(await m.ecrireDecision(t1, auto, inv, il(0.5), fiche, { etat: 'publiee' })).toBe(false);
    expect(await m.ecrireDecision(t1, auto, inv, il(0.5), fiche, { etat: 'suspendue', motif: 'aucun_compte' })).toBe(false);
    await m.noterIssue(t1, auto, id, 'relancee');
    await m.noterIssue(t1, auto, id, 'non_partie'); // ne part que d'une publiée
    const l = (await pool.query(`select etat, motif, tentatives from calendly_relances where automation_id = $1 and invitation_id = $2`, [auto, id])).rows[0];
    expect(l).toEqual({ etat: 'relancee', motif: null, tentatives: 3 });
    // L'issue d'un autre espace ne touche rien.
    const id2 = await mesure(t1, wfInvit, 'invit', '33600000881', il(24.6));
    await m.ecrireDecision(t1, auto, { id: id2, waId: '33600000881', le: il(24.6) }, il(0.6), fiche, { etat: 'publiee' });
    await m.noterIssue(t2, auto, id2, 'relancee');
    expect((await pool.query(`select etat from calendly_relances where invitation_id = $1`, [id2])).rows[0]?.etat).toBe('publiee');
  });

  it('🔴 la relance s’enfile DANS la transaction de sa décision : un enfilement raté n’écrit rien, une suspendue le reste', async () => {
    // L'enfilement écrit par l'exécuteur de la transaction (comme pg-boss) : il est visible avec la décision, ou rien ne l'est.
    const enfiler = (leve: boolean) => async (tx: ExecuteurSql) => {
      await tx.executeSql(`insert into itest_relances_file (invitation) values ($1)`, ['enfilee']);
      if (leve) throw new Error('file en panne');
    };
    const neuve = await mesure(t1, wfInvit, 'invit', '33600000881', il(24.7));
    const invNeuve = { id: neuve, waId: '33600000881', le: il(24.7) };
    await expect(m.ecrireDecision(t1, auto, invNeuve, il(0.7), fiche, { etat: 'publiee' }, enfiler(true))).rejects.toThrow('file en panne');
    expect((await pool.query(`select 1 from calendly_relances where invitation_id = $1`, [neuve])).rowCount).toBe(0);
    expect((await pool.query(`select 1 from itest_relances_file`)).rowCount).toBe(0);
    expect(await m.ecrireDecision(t1, auto, invNeuve, il(0.7), fiche, { etat: 'publiee' }, enfiler(false))).toBe(true);
    expect((await pool.query(`select 1 from itest_relances_file`)).rowCount).toBe(1);
    // Une décision qui ne prend pas la ligne n'enfile rien.
    expect(await m.ecrireDecision(t1, auto, invNeuve, il(0.7), fiche, { etat: 'publiee' }, enfiler(false))).toBe(false);
    expect((await pool.query(`select 1 from itest_relances_file`)).rowCount).toBe(1);
    const suspendue = await mesure(t1, wfInvit, 'invit', '33600000881', il(24.8));
    const inv = { id: suspendue, waId: '33600000881', le: il(24.8) };
    await m.ecrireDecision(t1, auto, inv, il(0.8), fiche, { etat: 'suspendue', motif: 'jeton_refuse' });
    await expect(m.ecrireDecision(t1, auto, inv, il(0.8), fiche, { etat: 'publiee' }, enfiler(true))).rejects.toThrow();
    expect((await pool.query(`select etat, motif, tentatives from calendly_relances where invitation_id = $1`, [suspendue])).rows[0])
      .toEqual({ etat: 'suspendue', motif: 'jeton_refuse', tentatives: 1 });
    // Et elle se relit dans les suspendues, avec le numéro de la mesure ; sa mesure disparue, le numéro vaut « anonyme ».
    const lues = await m.suspendues(t1, auto, 50);
    expect(lues.find((s) => s.id === suspendue)).toMatchObject({ waId: '33600000881', motif: 'jeton_refuse' });
    await pool.query(`delete from workflow_node_events where id = $1`, [suspendue]);
    expect((await m.suspendues(t1, auto, 50)).find((s) => s.id === suspendue)).toMatchObject({ waId: 'anonyme' });
    expect(await m.suspendues(t2, auto, 50)).toEqual([]);
  });

  it('🔴 la fiche : par le numéro, vivante, bloquée, désabonnée, et ses RDV depuis l’invitation ou encore actifs', async () => {
    expect(await m.faitsDuContact(t1, '33600000881', il(24))).toEqual({
      contactId: fiche, bloque: false, desabonne: false, rdvDepuisInvitation: false, rdvActif: false,
    });
    expect(await m.faitsDuContact(t1, '33600000882', il(24))).toMatchObject({ contactId: bloquee, bloque: true });
    expect(await m.faitsDuContact(t1, '33600000883', il(24))).toMatchObject({ contactId: desabonnee, desabonne: true });
    expect(await m.faitsDuContact(t2, '33600000881', il(24))).toBeNull();
    expect(await m.faitsDuContact(t1, '33600000999', il(24))).toBeNull();
    // Un RDV reçu après l'invitation, puis annulé : il compte comme une réservation depuis l'invitation.
    // 🔴 Le DÉBUT d'un RDV à venir se compte depuis MAINTENANT, jamais depuis `base` : `rdvActif` le compare à `now()`.
    // Daté `il(-72)`, le RDV actif d'en dessous est devenu passé le 2026-12-11 à midi UTC, et la CI de tout le monde a
    // rougi ce jour-là (deux tests : celui-ci, et le suivant par les lignes que ce test n'a plus effacées).
    const aVenir = (heures: number) => new Date(Date.now() + heures * H);
    await pool.query(
      `insert into calendly_rdv (invite_uri, tenant_id, contact_id, compte_id, invite_id, debut, actif, recu_le)
       values ('https://api.calendly.com/scheduled_events/E/invitees/itest-rel-1', $1, $2, $3, 'r1', $4, false, $5)`,
      [t1, fiche, compte, aVenir(48), il(20)],
    );
    expect(await m.faitsDuContact(t1, '33600000881', il(24))).toMatchObject({ rdvDepuisInvitation: true, rdvActif: false });
    // Pour une invitation postérieure à ce RDV, il ne compte plus ; un RDV actif pris AVANT, si.
    expect(await m.faitsDuContact(t1, '33600000881', il(10))).toMatchObject({ rdvDepuisInvitation: false, rdvActif: false });
    await pool.query(
      `insert into calendly_rdv (invite_uri, tenant_id, contact_id, compte_id, invite_id, debut, actif, recu_le)
       values ('https://api.calendly.com/scheduled_events/E/invitees/itest-rel-2', $1, $2, $3, 'r2', $4, true, $5)`,
      [t1, fiche, compte, aVenir(72), il(40)],
    );
    expect(await m.faitsDuContact(t1, '33600000881', il(10))).toMatchObject({ rdvDepuisInvitation: false, rdvActif: true });
    await pool.query(`delete from calendly_rdv where invite_uri like 'https://api.calendly.com/scheduled_events/E/invitees/itest-rel-%'`);
    // Un RDV actif mais PASSÉ (Calendly ne clôt jamais un invité) n'est plus « en cours » : un client réinvité est relancé.
    await pool.query(
      `insert into calendly_rdv (invite_uri, tenant_id, contact_id, compte_id, invite_id, debut, actif, recu_le)
       values ('https://api.calendly.com/scheduled_events/E/invitees/itest-rel-3', $1, $2, $3, 'r3', now() - interval '30 days', true, now() - interval '40 days')`,
      [t1, fiche, compte],
    );
    expect(await m.faitsDuContact(t1, '33600000881', new Date(Date.now() - H))).toMatchObject({ rdvDepuisInvitation: false, rdvActif: false });
    await pool.query(`delete from calendly_rdv where invite_uri like 'https://api.calendly.com/scheduled_events/E/invitees/itest-rel-%'`);
  });

  it('🔴 « déjà relancé » : cette automation a relancé cette fiche (publiée ou partie), et aucun RDV n’est arrivé depuis', async () => {
    // Les RDV d'essai d'un test précédent qui aurait échoué avant son ménage ne faussent pas celui-ci.
    await pool.query(`delete from calendly_rdv where invite_uri like 'https://api.calendly.com/scheduled_events/E/invitees/itest-rel-%'`);
    const id = await mesure(t1, wfInvit, 'invit', '33600000881', il(24.9));
    await m.ecrireDecision(t1, autoAutre, { id, waId: '33600000881', le: il(24.9) }, il(0.9), fiche, { etat: 'publiee' });
    expect(await m.dejaRelance(t1, autoAutre, fiche)).toBe(true);
    expect(await m.dejaRelance(t1, autoAutre, bloquee)).toBe(false);
    expect(await m.dejaRelance(t2, autoAutre, fiche)).toBe(false);
    // Partie : toujours vraie, quel que soit le temps écoulé (la boucle d'une relance qui renvoie l'invitation s'arrête là).
    await m.noterIssue(t1, autoAutre, id, 'relancee');
    await pool.query(`update calendly_relances set decide_le = now() - interval '40 days' where invitation_id = $1`, [id]);
    expect(await m.dejaRelance(t1, autoAutre, fiche)).toBe(true);
    // Un RDV reçu APRÈS la relance rouvre la relance pour une invitation suivante.
    await pool.query(
      `insert into calendly_rdv (invite_uri, tenant_id, contact_id, compte_id, invite_id, debut, actif, recu_le)
       values ('https://api.calendly.com/scheduled_events/E/invitees/itest-rel-4', $1, $2, $3, 'r4', now() - interval '20 days', false, now() - interval '30 days')`,
      [t1, fiche, compte],
    );
    expect(await m.dejaRelance(t1, autoAutre, fiche)).toBe(false);
    await pool.query(`delete from calendly_rdv where invite_uri like 'https://api.calendly.com/scheduled_events/E/invitees/itest-rel-%'`);
    // Non partie : rien n'a été envoyé, ce n'est pas une relance.
    const id2 = await mesure(t1, wfInvit, 'invit', '33600000881', il(25.9));
    await m.ecrireDecision(t1, autoAutre, { id: id2, waId: '33600000881', le: il(25.9) }, il(1.9), bloquee, { etat: 'publiee' });
    await m.noterIssue(t1, autoAutre, id2, 'non_partie');
    expect(await m.dejaRelance(t1, autoAutre, bloquee)).toBe(false);
  });

  it('la relecture du job : la ligne d’une relance, et l’écart d’une publiée seulement', async () => {
    const id = await mesure(t1, wfInvit, 'invit', '33600000881', il(26.1));
    await m.ecrireDecision(t1, auto, { id, waId: '33600000881', le: il(26.1) }, il(2.1), fiche, { etat: 'publiee' });
    expect(await m.relance(t1, auto, id)).toEqual({ invitationLe: il(26.1), etat: 'publiee' });
    expect(await m.relance(t2, auto, id)).toBeNull();
    await m.ecarter(t2, auto, id, 'a_reserve');
    expect((await m.relance(t1, auto, id))?.etat).toBe('publiee');
    await m.ecarter(t1, auto, id, 'a_reserve');
    expect(await m.relance(t1, auto, id)).toMatchObject({ etat: 'ignoree' });
    await m.noterIssue(t1, auto, id, 'relancee');
    expect((await pool.query(`select etat, motif from calendly_relances where invitation_id = $1`, [id])).rows[0]).toEqual({ etat: 'ignoree', motif: 'a_reserve' });
  });

  it('les espaces à balayer, et les comptes à fiabiliser avec le jeton de l’espace', async () => {
    expect(await m.tenantsAvecRelance()).toContain(t1);
    expect(await m.tenantsAvecRelance()).not.toContain(t2);
    expect(await m.comptesAFiabiliser(t1)).toEqual([{
      compteId: compte, abonnementEtat: 'actif', abonnementUri: 'https://api.calendly.com/webhook_subscriptions/itest-relances',
      rattrapageEnAttente: false, jetonRefuse: false, jetonChiffre: 'v1.jeton-relances',
    }]);
    expect(await m.comptesAFiabiliser(t2)).toEqual([]);
  });

  it('le résumé de l’outil : compté par état et motif, et les décisions à regarder (pas « a réservé »)', async () => {
    const a = await mesure(t1, wfInvit, 'invit', '33600000881', il(25.1));
    const b = await mesure(t1, wfInvit, 'invit', '33600000881', il(25.2));
    await m.ecrireDecision(t1, auto, { id: a, waId: '33600000881', le: il(25.1) }, il(1.1), fiche, { etat: 'ignoree', motif: 'a_reserve' });
    await m.ecrireDecision(t1, auto, { id: b, waId: '33600000881', le: il(25.2) }, il(1.2), fiche, { etat: 'suspendue', motif: 'livraisons_en_retard' });
    const r = await m.resume(t1, new Date(Date.now() - 7 * 24 * H));
    expect(r.parEtat).toEqual(expect.arrayContaining([
      // Un autre cas du fichier écarte aussi une relance « a réservé » : compter sans figer le nombre.
      { etat: 'ignoree', motif: 'a_reserve', nombre: expect.any(Number) },
      { etat: 'suspendue', motif: 'livraisons_en_retard', nombre: expect.any(Number) },
    ]));
    expect(r.aRegarder.some((l) => l.motif === 'a_reserve')).toBe(false);
    expect(r.aRegarder.find((l) => l.motif === 'livraisons_en_retard')).toMatchObject({
      automationId: auto, automationNom: 'Relance RDV', contactId: fiche, contactNom: 'Léa', contactNumero: '+33600000881', etat: 'suspendue',
    });
    expect((await m.resume(t2, new Date(0))).parEtat).toEqual([]);
    // Une publiée restée sans issue depuis un quart d'heure (son job a échoué) se liste ; une récente, non.
    const c = await mesure(t1, wfInvit, 'invit', '33600000881', il(25.4));
    await m.ecrireDecision(t1, auto, { id: c, waId: '33600000881', le: il(25.4) }, il(1.4), fiche, { etat: 'publiee' });
    expect((await m.resume(t1, new Date(0))).aRegarder.some((l) => l.etat === 'publiee')).toBe(false);
    await pool.query(`update calendly_relances set decide_le = now() - interval '20 minutes' where invitation_id = $1`, [c]);
    expect((await m.resume(t1, new Date(0))).aRegarder.some((l) => l.etat === 'publiee')).toBe(true);
  });

  it('🔴 les relances à regarder sont bornées à la fenêtre du résumé (lot E : la lecture tourne à chaque ouverture de la carte)', async () => {
    const d = await mesure(t1, wfInvit, 'invit', '33600000881', il(30));
    await m.ecrireDecision(t1, auto, { id: d, waId: '33600000881', le: il(30) }, il(6), fiche, { etat: 'suspendue', motif: 'jeton_refuse' });
    await pool.query(`update calendly_relances set decide_le = now() - interval '8 days' where invitation_id = $1`, [d]);
    const elle = (l: { invitationLe: string; motif: string | null }) => l.invitationLe === il(30).toISOString() && l.motif === 'jeton_refuse';
    expect((await m.resume(t1, new Date(Date.now() - 7 * 24 * H))).aRegarder.some(elle)).toBe(false);
    expect((await m.resume(t1, new Date(0))).aRegarder.some(elle)).toBe(true);
  });

  it('🔴 le compte en base des invitations en attente (lot C) : la parité avec le modèle en mémoire, ses bornes, et rien hors du bloc, de l’espace, de la création, ni décidé par elle', async () => {
    const bloc = { invitationWorkflowId: wfInvit, invitationNodeId: 'parite' };
    const avant = (h: number, ms = 0) => new Date(base.getTime() - h * H - ms);
    // Les bornes du balayage : échéance à l'instant (12 h), passée de la tolérance exacte (13 h), d'une milliseconde de plus.
    const eligibles = [avant(1), avant(12), avant(13), avant(13, 1), avant(20), avant(25), avant(28)];
    for (const at of eligibles) await mesure(t1, wfInvit, 'parite', '33600000881', at);
    // Hors du compte : un autre bloc, une mesure qui n'est pas un envoi, une mesure anonymisée, une invitation antérieure à
    // la création de l'automation, une invitation qu'elle a déjà décidée.
    await mesure(t1, wfInvit, 'autre-parite', '33600000881', avant(2));
    await mesure(t1, wfInvit, 'parite', '33600000881', avant(3), 'delivered');
    await mesure(t1, wfInvit, 'parite', 'anonyme', avant(4));
    await mesure(t1, wfInvit, 'parite', '33600000881', avant(31));
    const decidee = await mesure(t1, wfInvit, 'parite', '33600000881', avant(5));
    await m.ecrireDecision(t1, auto, { id: decidee, waId: '33600000881', le: avant(5) }, avant(-19), fiche, { etat: 'ignoree', motif: 'a_reserve' });
    // Décidée par UNE AUTRE automation : elle reste en attente pour celle-ci.
    const autreDecision = await mesure(t1, wfInvit, 'parite', '33600000881', avant(6));
    await m.ecrireDecision(t1, autoAutre, { id: autreDecision, waId: '33600000881', le: avant(6) }, avant(-18), fiche, { etat: 'ignoree', motif: 'a_reserve' });
    const enAttente = [...eligibles, avant(6)];
    for (const [apresH, avantH] of [[12, 24], [12, null], [48, 24], [24, 24]] as const) {
      const s = seuilsDeRelance(base.getTime(), H, apresH * H, avantH === null ? null : avantH * H);
      expect(await m.compterRelances(t1, auto, bloc, s), `${apresH} h, avant ${avantH} h`).toEqual(compterEnMemoire(enAttente, s));
    }
    // Les mêmes nombres écrits en clair pour « 24 h, puis 12 h » : la parité ne passe pas si les deux se trompent ensemble.
    expect(await m.compterRelances(t1, auto, bloc, seuilsDeRelance(base.getTime(), H, 12 * H, 24 * H)))
      .toEqual({ aVenir: 2, aVenirDues: 2, aussitot: 2, perdues: 3, premiereAVenir: avant(6) });
    // L'espace : une automation d'un autre espace qui viserait ce scénario ne compte rien de ses mesures, et cette
    // automation n'est pas lue depuis un autre espace.
    const wfT2 = (await pool.query<{ id: string }>(`insert into workflows (tenant_id, name) values ($1, 'Relance ailleurs') returning id`, [t2])).rows[0]!.id;
    const autoT2 = (await pool.query<{ id: string }>(
      `insert into automations (tenant_id, name, enabled, trigger_kind, trigger_config, workflow_id, created_at)
       values ($1, 'Relance ailleurs', true, 'calendly_sans_rdv', $2, $3, $4) returning id`,
      [t2, JSON.stringify(cfg), wfT2, il(30)],
    )).rows[0]!.id;
    const rien = { aVenir: 0, aVenirDues: 0, aussitot: 0, perdues: 0, premiereAVenir: null };
    const s = seuilsDeRelance(base.getTime(), H, 12 * H, 24 * H);
    expect(await m.compterRelances(t2, autoT2, bloc, s)).toEqual(rien);
    expect(await m.compterRelances(t2, auto, bloc, s)).toEqual(rien);
  });

  it('🔴 la purge RGPD d’une fiche efface ses relances', async () => {
    const autre = (await pool.query<{ id: string }>(
      `insert into contacts (tenant_id, phone_e164) values ($1, '+33600000884') returning id`, [t1],
    )).rows[0]!.id;
    const id = await mesure(t1, wfInvit, 'invit', '33600000884', il(25.3));
    await m.ecrireDecision(t1, auto, { id, waId: '33600000884', le: il(25.3) }, il(1.3), autre, { etat: 'ignoree', motif: 'desabonne' });
    await new PgContactStore(pool).purgeMany(t1, [autre]);
    expect((await pool.query(`select 1 from calendly_relances where contact_id = $1`, [autre])).rowCount).toBe(0);
    expect((await pool.query(`select 1 from calendly_relances where contact_id = $1`, [fiche])).rowCount).toBeGreaterThan(0);
  });
});
