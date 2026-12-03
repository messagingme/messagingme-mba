import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgInboxStore } from '../../src/inbox/store.pg';
import { PgGroupesStore } from '../../src/inbox/groupes.pg';
import { porteeAdmin } from '../../src/inbox/assignment';

/** La portée d'un admin : les compteurs de tout l'espace, comme avant la visibilité par acteur (lot 4 des groupes). */
const TOUT_L_ESPACE = porteeAdmin({ userId: null, role: 'admin' });

const url = process.env.DATABASE_URL ?? '';

/**
 * L'ENVOI À UN GROUPE ET L'EXCLUSIVITÉ EN BASE (plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`, tâche 3.4).
 *
 * Pourquoi en intégration : le choix se fait sous le verrou de la ligne du groupe, les candidats se lisent par le rôle
 * effectif et l'état du compte, et la contrainte `conversations_cible_unique_check` (0334) n'existe qu'en base : un
 * écrivain qui poserait une personne sans vider le groupe ne se voit qu'ici.
 */
describe.skipIf(!url)('PgInboxStore.envoyerAuGroupe et l’exclusivité personne ou groupe', () => {
  let pool: Pool;
  let inbox: PgInboxStore;
  let groupes: PgGroupesStore;
  let t = '';
  let alice = '';
  let bruno = '';
  let marc = '';
  let jamais = '';
  let n = 0;

  const conversation = async (): Promise<{ id: string; waId: string }> => {
    n += 1;
    const waId = `3360000${String(n).padStart(4, '0')}`;
    const id = (await pool.query<{ id: string }>(`insert into conversations (tenant_id, wa_id) values ($1, $2) returning id`, [t, waId])).rows[0]!.id;
    return { id, waId };
  };
  const etat = async (id: string) => (await pool.query<{ assigned_to: string | null; assigned_group: string | null }>(
    `select assigned_to, assigned_group from conversations where id = $1`, [id],
  )).rows[0]!;
  const groupe = async (nom: string, regle: 'aucune' | 'hasard' | 'tour_de_role', membres: string[]): Promise<string> => {
    const g = await groupes.creer(t, nom);
    if (g === 'nom_pris') throw new Error('nom pris');
    await groupes.modifier(t, g.id, { regle });
    for (const m of membres) await groupes.poserMembre(t, g.id, m);
    return g.id;
  };
  const PAR = { cause: 'automatique : test' };

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    inbox = new PgInboxStore(pool);
    groupes = new PgGroupesStore(pool);
    t = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-groupes-distribution') returning id`)).rows[0]!.id;
    const membre = async (email: string, role: string, connecte = true) => (await pool.query<{ id: string }>(
      `insert into users (tenant_id, email, role, password_hash, name, last_login_at) values ($1, $2, $3, 'x', $4, $5) returning id`,
      [t, email, role, email.split('@')[0], connecte ? new Date() : null],
    )).rows[0]!.id;
    alice = await membre('itest-dist-alice@example.test', 'agent');
    bruno = await membre('itest-dist-bruno@example.test', 'agent');
    marc = await membre('itest-dist-marc@example.test', 'manager');
    jamais = await membre('itest-dist-jamais@example.test', 'agent', false);
  });

  afterAll(async () => {
    if (t) await pool.query('delete from tenants where id = $1', [t]);
    await pool.end();
  });

  it('🔴 chacun son tour : trois conversations vont à A, B, A (les managers ne reçoivent rien)', async () => {
    const g = await groupe('Tour', 'tour_de_role', [alice, bruno, marc]);
    const recus: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const c = await conversation();
      const r = await inbox.envoyerAuGroupe(t, { conversationId: c.id }, g, PAR);
      if (r === null || r === 'groupe_inconnu') throw new Error('envoi refusé');
      recus.push(r.personne!.id);
      expect(await etat(c.id)).toEqual({ assigned_to: r.personne!.id, assigned_group: null });
    }
    expect(recus[0]).not.toBe(recus[1]);
    expect(recus[2]).toBe(recus[0]);
    expect(recus).not.toContain(marc);
  });

  it('🔴 deux envois SIMULTANÉS à un groupe de deux agents vont à deux agents différents', async () => {
    const g = await groupe('Simultané', 'tour_de_role', [alice, bruno]);
    const [c1, c2] = [await conversation(), await conversation()];
    const [r1, r2] = await Promise.all([
      inbox.envoyerAuGroupe(t, { conversationId: c1.id }, g, PAR),
      inbox.envoyerAuGroupe(t, { conversationId: c2.id }, g, PAR),
    ]);
    if (!r1 || !r2 || r1 === 'groupe_inconnu' || r2 === 'groupe_inconnu') throw new Error('envoi refusé');
    expect(new Set([r1.personne!.id, r2.personne!.id])).toEqual(new Set([alice, bruno]));
  });

  it('au hasard : un aléa fixé choisit, et un poids 0 ne reçoit jamais', async () => {
    const g = await groupe('Hasard', 'hasard', [alice, bruno]);
    await groupes.poserMembre(t, g, alice, 0);
    for (const x of [0, 0.5, 0.99]) {
      const c = await conversation();
      const r = await inbox.envoyerAuGroupe(t, { waId: c.waId }, g, PAR, () => x);
      if (!r || r === 'groupe_inconnu') throw new Error('envoi refusé');
      expect(r.personne?.id).toBe(bruno);
    }
  });

  it('🔴 aucun agent éligible (un manager, un compte jamais connecté) : le groupe garde la conversation, et la frise le dit', async () => {
    const g = await groupe('Sans agent', 'tour_de_role', [marc, jamais]);
    const c = await conversation();
    const r = await inbox.envoyerAuGroupe(t, { conversationId: c.id }, g, PAR);
    expect(r).toMatchObject({ groupe: { id: g }, personne: null });
    expect(await etat(c.id)).toEqual({ assigned_to: null, assigned_group: g });
    const ev = await pool.query<{ type: string; groupe_id: string | null }>(
      `select type, groupe_id from conversation_evenements where conversation_id = $1`, [c.id],
    );
    expect(ev.rows).toEqual([{ type: 'affectee_groupe', groupe_id: g }]);
  });

  it('un groupe inconnu ou d’un autre espace : `groupe_inconnu`, rien n’est écrit', async () => {
    const c = await conversation();
    expect(await inbox.envoyerAuGroupe(t, { conversationId: c.id }, '99999999-9999-4999-8999-999999999999', PAR)).toBe('groupe_inconnu');
    expect(await etat(c.id)).toEqual({ assigned_to: null, assigned_group: null });
  });

  it('🔴 poser une personne sur une conversation laissée à un groupe vide le groupe (la contrainte ne refuse rien)', async () => {
    const g = await groupe('Exclusif', 'aucune', [alice]);
    const c1 = await conversation();
    await inbox.envoyerAuGroupe(t, { conversationId: c1.id }, g, PAR);
    expect(await inbox.setAssignee(t, c1.id, bruno, PAR)).toBe(true);
    expect(await etat(c1.id)).toEqual({ assigned_to: bruno, assigned_group: null });
    const c2 = await conversation();
    await inbox.envoyerAuGroupe(t, { conversationId: c2.id }, g, PAR);
    expect(await inbox.setAssigneeByWaId(t, c2.waId, alice, 'automatique : scénario')).toBe(true);
    expect(await etat(c2.id)).toEqual({ assigned_to: alice, assigned_group: null });
    const c3 = await conversation();
    await inbox.envoyerAuGroupe(t, { conversationId: c3.id }, g, PAR);
    expect(await inbox.setAssignee(t, c3.id, null, PAR)).toBe(true);
    expect(await etat(c3.id)).toEqual({ assigned_to: null, assigned_group: null });
  });

  it('🔴 une campagne ne prend pas une conversation laissée à un groupe ; un agent la prend s’il en est membre', async () => {
    const g = await groupe('Libre', 'aucune', [alice]);
    const c = await conversation();
    await inbox.envoyerAuGroupe(t, { conversationId: c.id }, g, PAR);
    expect(await inbox.assignerSiLibre(t, c.waId, bruno, 'automatique : campagne')).toBe(false);
    expect(await inbox.prendreSiLibre(t, c.id, bruno, [])).toBe(false);
    expect(await inbox.prendreSiLibre(t, c.id, alice, [g])).toBe(true);
    expect(await etat(c.id)).toEqual({ assigned_to: alice, assigned_group: null });
  });

  it('la portée d’un acteur : ses groupes, ses collègues, et les règles par défaut', async () => {
    const g = await groupe('Portée', 'aucune', [alice, bruno]);
    const p = await inbox.porteeDe(t, { userId: alice, role: 'agent' });
    expect(p.mesGroupes.has(g)).toBe(true);
    expect(p.mesCollegues.has(bruno) && p.mesCollegues.has(alice)).toBe(true);
    expect(p.regles.visibiliteAgents).toBe('entreprise');
  });

  it('🔴 la liste filtre le dossier d’un groupe et celui d’un membre ; « Non affectées » exclut le groupe ; les compteurs le portent', async () => {
    // Les deux filtres numérotent leur paramètre (`$n::uuid`) : un `$` perdu les faisait planter en « cannot cast type
    // integer to uuid », et seul un vrai Postgres le voit (relevé au banc le 2026-12-02).
    const g = await groupe('Dossier', 'aucune', [alice]);
    const visible = async (): Promise<{ id: string; waId: string }> => {
      n += 1;
      const waId = `3360001${String(n).padStart(4, '0')}`;
      const id = (await pool.query<{ id: string }>(
        `insert into conversations (tenant_id, wa_id, last_message_at, last_preview, last_direction) values ($1, $2, now(), 'bonjour', 'in') returning id`,
        [t, waId],
      )).rows[0]!.id;
      return { id, waId };
    };
    const c = await visible();
    await inbox.envoyerAuGroupe(t, { conversationId: c.id }, g, PAR);
    const duGroupe = await inbox.listConversations(t, { limit: 50, groupe: g });
    expect(duGroupe.map((x) => x.id)).toEqual([c.id]);
    expect(duGroupe[0]).toMatchObject({ assignedTo: null, assignedGroup: g, assignedGroupName: 'Dossier' });
    expect((await inbox.listConversations(t, { limit: 50, affectee: 'aucune' })).map((x) => x.id)).not.toContain(c.id);
    const c2 = await visible();
    await inbox.setAssignee(t, c2.id, bruno, PAR);
    expect((await inbox.listConversations(t, { limit: 50, affectee: bruno })).map((x) => x.id)).toContain(c2.id);
    const compte = await inbox.compterConversations(t, TOUT_L_ESPACE);
    expect(compte.parGroupe?.find((x) => x.groupeId === g)).toMatchObject({ nom: 'Dossier', n: 1 });
  });

  it('le panneau Détail nomme le groupe qui garde la conversation, et l’événement de l’envoi', async () => {
    const g = await groupe('Détail', 'aucune', [alice]);
    const c = await conversation();
    await inbox.envoyerAuGroupe(t, { conversationId: c.id }, g, PAR);
    const d = await inbox.detailConversation(t, c.id, await inbox.porteeDe(t, { userId: null, role: 'admin' }));
    expect(d?.groupe).toEqual({ id: g, nom: 'Détail' });
    expect(d?.historique[0]).toMatchObject({ type: 'affectee_groupe', groupe: { nom: 'Détail' } });
  });
});
