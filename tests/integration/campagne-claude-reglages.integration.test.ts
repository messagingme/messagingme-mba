import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgCampaignRepo } from '../../src/campaign/store.pg';
import { PgConfirmations } from '../../src/campaign/confirmation.pg';
import { PgInboxStore } from '../../src/inbox/store.pg';
import { PgUserStore } from '../../src/user/store.pg';
import { PgTenantSettingsStore } from '../../src/settings/store.pg';
import { assignerReponse, type AssignationDeps } from '../../src/inbox/assignation-campagne';
import type { BulkTarget } from '../../src/crm/contact-store.pg';
import { OUTILS, membreListe, type DepsMcp } from '../../src/mcp/outils';
import { DROITS } from '../../src/offres/offres';
import type { DepsEnvoisAuOui } from '../../src/mise-en-ligne/envois';
import { accepter, lireVue } from '../../src/mise-en-ligne/mise-en-ligne';
import type { BusinessHours } from '../../src/workflow/conditions';
import { ADMIN, monter as monterOui } from '../mise-en-ligne-fixtures';

const url = process.env.DATABASE_URL ?? '';

/**
 * LES HEURES OUVRÉES, LES RÉPONSES À L'ÉQUIPE ET LEUR RÉPARTITION D'UNE CAMPAGNE PRÉPARÉE PAR CLAUDE, SUR UNE VRAIE BASE
 * (B10, livraison 9b, décisions de Julien du 2026-12-02). Le vrai `prepare_campaign`, le vrai magasin des campagnes, les
 * vrais membres de l'espace (`list_members`) et ses vraies heures d'ouverture, puis, pour une réponse, la vraie règle de la
 * réponse d'un contact (`assignerReponse` sur `campagneAssignanteDuContact` et `assignerSiLibre`) ; seuls Meta (le modèle
 * lu), l'offre et la page du oui sont des faux. Les colonnes écrites sont celles d'une campagne de l'assistant de la console,
 * et la page du oui les dit, relues par le vrai magasin.
 * ⚠️ Ne PAS le lancer en local sur le `DATABASE_URL` du `.env` (la base de production) : la CI ou le banc PGlite.
 */
describe.skipIf(!url)('les réglages d’une campagne préparée par Claude (B10, livraison 9b)', () => {
  let pool: Pool;
  let repo: PgCampaignRepo;
  let inbox: PgInboxStore;
  let reglages: PgTenantSettingsStore;
  const espaces: string[] = [];
  const outil = OUTILS.find((o) => o.nom === 'prepare_campaign')!;
  const PERSONNE = { userId: 'u-itest-9b', autorisationId: 'aut-itest-9b' };

  interface Espace { tenantId: string; contacts: string[]; julien: string; paul: string; ines: string }

  /** Un membre de l'espace, comme l'écran Compte & équipe les crée. */
  async function membre(tenantId: string, nom: string, o: { desactive?: boolean; invite?: boolean } = {}): Promise<string> {
    return (await pool.query<{ id: string }>(
      `insert into users (tenant_id, email, name, role, password_hash, last_login_at, disabled_at, invitation_en_attente)
       values ($1, $2, $3, 'agent', 'x', $4, $5, $6) returning id`,
      [tenantId, `${nom.toLowerCase()}-${randomUUID()}@example.test`, nom, o.invite ? null : new Date(), o.desactive ? new Date() : null, o.invite === true],
    )).rows[0]!.id;
  }

  /** Un espace, son numéro WhatsApp, quatre contacts consentants, et trois membres : actif, désactivé, invité en attente. */
  async function espace(nom: string): Promise<Espace> {
    const tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ($1) returning id`, [nom])).rows[0]!.id;
    espaces.push(tenantId);
    const numero = `pn-itest-9b-${randomUUID()}`;
    const waba = `waba-${numero}`;
    await pool.query(`insert into waba (id, tenant_id, name) values ($1, $2, 'itest')`, [waba, tenantId]);
    await pool.query(
      `insert into phone_numbers (id, tenant_id, waba_id, display_phone_number, status) values ($1, $2, $3, '+33 6 00 00 00 00', 'CONNECTED')`,
      [numero, tenantId, waba],
    );
    const contacts: string[] = [];
    for (let k = 0; k < 4; k += 1) {
      contacts.push((await pool.query<{ id: string }>(
        `insert into contacts (tenant_id, phone_e164, profile_name, opt_in_status) values ($1, $2, $3, 'opted_in') returning id`,
        [tenantId, `+3362${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`, `Contact ${k}`],
      )).rows[0]!.id);
    }
    return {
      tenantId, contacts, julien: await membre(tenantId, 'Julien'), paul: await membre(tenantId, 'Paul', { desactive: true }),
      ines: await membre(tenantId, 'Ines', { invite: true }),
    };
  }

  /**
   * Le câblage de `prepare_campaign` : le VRAI magasin des campagnes, les vraies confirmations, les vrais membres (la lecture
   * de list_members, `src/index.ts`) et les vraies heures d'ouverture ; faux seulement le modèle lu chez Meta (approuvé,
   * sans variable), l'offre (Pro) et la page du oui, qui relit le vrai magasin.
   */
  function depsDeLOutil(): { d: DepsMcp; oui: ReturnType<typeof monterOui> } {
    const parIds = async (_t: string, cible: BulkTarget) => ('ids' in cible ? cible.ids : []);
    const route = {
      repo,
      contacts: { contactIdsForTarget: parIds },
      modelesDuLancement: async () => null,
      creditDuLancement: async () => null,
      identifiantsDeTousLesContacts: async () => { throw new Error('jamais « tous les contacts »'); },
      plafondDestinataires: 10_000,
      rcs: { belongsToTenant: async () => false },
      emailTemplateBelongsToTenant: async () => false,
      webhookUsableByTenant: async () => false,
      getWorkflowGraph: async () => null,
      offres: { offreDe: async () => ({ droits: { fonctions: DROITS.pro.fonctions } }) },
      agents: { byId: async () => null },
    };
    const users = new PgUserStore(pool);
    const d = {
      offres: { offreDe: async () => ({ droits: { fonctions: DROITS.pro.fonctions } }) },
      couteux: { consommer: async () => ({ accepte: true, attenteMs: 0 }) },
      inbox: { contactIdsDesConversations: async () => [] },
      champs: { list: async () => [] },
      contacts: { contactIdsForTarget: parIds },
      listerMembres: async (t: string) => (await users.list(t)).map(membreListe),
      agentIa: { reglages },
      // `prepare_campaign` lit la marque « document par destinataire » du modèle (lot C du plan du 2026-12-18).
      modeles: { modeles: { indices: { get: async () => [] } }, lister: async () => [] },
      campagnes: {
        route,
        modeles: { lireModele: async () => ({ statut: 'approuve', categorie: 'utility', variables: 0 }), repo },
        confirmations: new PgConfirmations(pool),
      },
    } as unknown as DepsMcp;
    // Les heures de l'espace que la page relit au clic, par la lecture même du moteur (relecture de la 9b).
    const oui = monterOui({ envois: { campagnes: route, horaires: reglages, suppression: {} } as unknown as DepsEnvoisAuOui });
    (d as unknown as { misesEnLigne: unknown }).misesEnLigne = oui.deps;
    return { d, oui };
  }

  /** Prépare la campagne par le vrai outil ; rend son identifiant et la page de son oui. */
  async function preparer(e: Espace, args: Record<string, unknown>): Promise<{
    id: string; page: string; resume: Record<string, unknown>; oui: ReturnType<typeof monterOui>; goLive: string;
  }> {
    const { d, oui } = depsDeLOutil();
    const r = (await outil.executer(d, e.tenantId, { template_name: 'promo', template_language: 'fr', contact_ids: e.contacts, ...args }, PERSONNE)) as Record<string, unknown> & { campaign_id: string; go_live: { go_live_id: string } };
    const v = await lireVue(oui.deps, e.tenantId, r.go_live.go_live_id);
    return { id: r.campaign_id, page: v.ok ? v.valeur.recapitulatif.join('\n') : `refusée : ${v.erreur}`, resume: r, oui, goLive: r.go_live.go_live_id };
  }

  const colonnes = async (id: string) => (await pool.query(
    `select c.business_hours_only, c.rattrapage_hors_horaires, c.assignation, c.assignation_user_id, e.devenir, e.repondeur
       from campaigns c left join campaign_etages e on e.campaign_id = c.id and e.rang = 1 where c.id = $1`, [id],
  )).rows[0];
  const campagnesDe = async (tenantId: string): Promise<number> => Number((await pool.query<{ n: string }>(
    `select count(*)::text as n from campaigns where tenant_id = $1`, [tenantId],
  )).rows[0]!.n);

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 4 });
    repo = new PgCampaignRepo(pool);
    inbox = new PgInboxStore(pool);
    reglages = new PgTenantSettingsStore(pool);
  });

  afterAll(async () => {
    for (const t of espaces) {
      await pool.query('delete from conversations where tenant_id = $1', [t]).catch(() => {});
      await pool.query('delete from campaigns where tenant_id = $1', [t]).catch(() => {});
      await pool.query('delete from contacts where tenant_id = $1', [t]).catch(() => {});
      await pool.query('delete from phone_numbers where tenant_id = $1', [t]).catch(() => {});
      await pool.query('delete from waba where tenant_id = $1', [t]).catch(() => {});
      await pool.query('delete from users where tenant_id = $1', [t]).catch(() => {});
      await pool.query('delete from tenants where id = $1', [t]).catch(() => {});
    }
    await pool.end().catch(() => {});
  });

  it('🔴 (1) les heures ouvrées : la campagne porte le couple de la console (heures ouvrées, rattrapage à leur contraire), et la page le dit', async () => {
    const e = await espace('itest-9b-heures');
    const ouvree = await preparer(e, { business_hours_only: true });
    expect(await colonnes(ouvree.id)).toMatchObject({ business_hours_only: true, rattrapage_hors_horaires: false });
    expect(ouvree.resume.business_hours_only).toBe(true);
    expect(ouvree.page).toContain('Elle n’envoie que pendant les heures d’ouverture de l’espace');
    expect(ouvree.page).toContain('réessayé une fois, pendant les heures d’ouverture de l’espace');
    // Sans elles, la campagne de la 8d : à toute heure, son réessai aussi.
    const toute = await preparer(e, {});
    expect(await colonnes(toute.id)).toMatchObject({ business_hours_only: false, rattrapage_hors_horaires: true });
    expect(toute.page).toContain('Elle envoie à toute heure');
    // Un espace qui n'ouvre jamais : la campagne ne partirait jamais, refusée, rien n'est créé.
    const ferme = await espace('itest-9b-ferme');
    const jamaisOuvert = Object.fromEntries(['0', '1', '2', '3', '4', '5', '6'].map((j) => [j, { closed: true, open: '', close: '' }])) as BusinessHours;
    await reglages.setBusinessHours(ferme.tenantId, jamaisOuvert);
    await expect(preparer(ferme, { business_hours_only: true })).rejects.toMatchObject({ code: 'conflict' });
    expect(await campagnesDe(ferme.tenantId)).toBe(0);
    // 🔴 Les heures fermées APRÈS le bouton (relecture de la 9b) : le clic les relit par la lecture du moteur, et refuse ; la
    // campagne reste un brouillon, rien ne part.
    await reglages.setBusinessHours(e.tenantId, jamaisOuvert);
    expect(await accepter(ouvree.oui.deps, e.tenantId, ouvree.goLive, ADMIN)).toMatchObject({ ok: false, statut: 409 });
    expect((await pool.query(`select status from campaigns where id = $1`, [ouvree.id])).rows[0]).toEqual({ status: 'draft' });
  });

  it('🔴 (2) la répartition : à un membre actif de l’espace, lu dans l’espace, ou à tour de rôle ; refusée pour tout autre, rien n’est créé', async () => {
    const e = await espace('itest-9b-repartition');
    const une = await preparer(e, { replies_to: 'inbox', assignment: 'personne', assignment_member_id: e.julien });
    expect(await colonnes(une.id)).toMatchObject({ assignation: 'personne', assignation_user_id: e.julien, devenir: 'inbox', repondeur: null });
    expect(une.resume).toMatchObject({ replies_to: 'inbox', assignment: 'personne', assignment_member_id: e.julien, assignment_member_name: 'Julien' });
    // Par son adresse et son nom (relecture de la 9b), l'adresse distinguant deux homonymes.
    expect(une.page).toMatch(/la conversation passe à l’équipe : aucun répondeur automatique ne lui répond, et elle arrive dans l’Inbox, assignée à « julien-[0-9a-f-]+@example\.test » \(Julien\) ; une conversation déjà assignée reste à qui la tient\./);
    const tour = await preparer(e, { replies_to: 'inbox', assignment: 'tour_de_role' });
    expect(await colonnes(tour.id)).toMatchObject({ assignation: 'tour_de_role', assignation_user_id: null, devenir: 'inbox' });
    expect(tour.page).toContain('répartie à tour de rôle');
    // Un membre désactivé, une invitation en attente, le membre actif d'un AUTRE espace : refusés, rien n'est créé.
    const ailleurs = await membre((await espace('itest-9b-ailleurs')).tenantId, 'Agathe');
    const avant = await campagnesDe(e.tenantId);
    for (const id of [e.paul, e.ines, ailleurs]) {
      await expect(preparer(e, { replies_to: 'inbox', assignment: 'personne', assignment_member_id: id }), id).rejects.toMatchObject({ code: 'not_found' });
    }
    expect(await campagnesDe(e.tenantId)).toBe(avant);
  });

  it('🔴 (3) les réponses à l’équipe, par la vraie règle de la réponse : la première réponse prend le fil et va à la personne ; sans réglage, rien ne change', async () => {
    const e = await espace('itest-9b-reponse');
    const prises: string[] = [];
    const deps: AssignationDeps = {
      campagneDeLaReponse: (t, w) => repo.campagneAssignanteDuContact(t, w),
      membres: (t) => inbox.membresAffectables(t),
      prendreUnRang: (t, c) => repo.prendreUnRangDeTourDeRole(t, c),
      assigner: (t, w, u, cause) => inbox.assignerSiLibre(t, w, u, cause),
      // Le fil pris pour l'équipe : chez Meta, puis `app_human` ; ici, noté.
      prendreLeFil: async (_t, w) => { prises.push(w); return true; },
    };
    /** Le contact de rang `k` a reçu la campagne, et répond : sa conversation existe, comme `recordInbound` la crée. */
    const repond = async (campagne: string, k: number): Promise<string> => {
      const waId = `3362${k}${String(Math.floor(Math.random() * 1e6)).padStart(6, '0')}`;
      await pool.query(`update campaign_recipients set status = 'sent', sent_at = now() where campaign_id = $1 and contact_id = $2`, [campagne, e.contacts[k]]);
      await pool.query(
        `insert into conversations (tenant_id, wa_id, contact_id, last_message_at, last_preview, last_direction) values ($1, $2, $3, now(), 'Bonjour', 'in')`,
        [e.tenantId, waId, e.contacts[k]],
      );
      return waId;
    };
    const assigneeDe = async (waId: string) => (await pool.query<{ assigned_to: string | null }>(
      `select assigned_to from conversations where tenant_id = $1 and wa_id = $2`, [e.tenantId, waId],
    )).rows[0]!.assigned_to;

    const equipe = await preparer(e, { replies_to: 'inbox', assignment: 'personne', assignment_member_id: e.julien });
    const w = await repond(equipe.id, 0);
    expect(await assignerReponse(e.tenantId, w, deps)).toBe(e.julien);
    expect([await assigneeDe(w), prises]).toEqual([e.julien, [w]]);

    // Une campagne de Claude sans réglage, la dernière servie à ce contact : ni fil pris, ni affectation (la 8d).
    const rien = await preparer(e, {});
    expect(await colonnes(rien.id)).toMatchObject({ devenir: null, assignation: null });
    const w2 = await repond(rien.id, 1);
    expect(await assignerReponse(e.tenantId, w2, deps)).toBeNull();
    expect([await assigneeDe(w2), prises]).toEqual([null, [w]]);

    // 🔴 La personne désactivée après la préparation : l'affectation ne lui donne plus rien, et l'état que la page relit ne
    // la nomme plus, par la même règle (`MEMBRE_QUI_RECOIT_SQL`) ; le fil, lui, est bien pris pour l'équipe.
    const lea = await membre(e.tenantId, 'Lea');
    const pourLea = await preparer(e, { replies_to: 'inbox', assignment: 'personne', assignment_member_id: lea });
    expect((await repo.etatPourConfirmation(e.tenantId, pourLea.id))?.assignationNom).toBe('Lea');
    await pool.query(`update users set disabled_at = now() where id = $1`, [lea]);
    const w3 = await repond(pourLea.id, 2);
    expect(await assignerReponse(e.tenantId, w3, deps)).toBeNull();
    expect([await assigneeDe(w3), prises]).toEqual([null, [w, w3]]);
    const relu = await repo.etatPourConfirmation(e.tenantId, pourLea.id);
    expect([relu?.assignationEmail, relu?.assignationNom]).toEqual([null, null]);
  });
});
