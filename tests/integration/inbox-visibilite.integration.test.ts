import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgInboxStore } from '../../src/inbox/store.pg';
import { PgGroupesStore } from '../../src/inbox/groupes.pg';
import { lignesVisibles, peutEcrire, voit, type CibleConversation, type PorteeActeur, type ReglesAffectation } from '../../src/inbox/assignment';

const url = process.env.DATABASE_URL ?? '';

/**
 * 🔴 LES JUMELLES SQL RENDENT LE MÊME VERDICT QUE LES RÈGLES PURES (groupes de l'Inbox, lot 4, spec § 7.2). La liste, les
 * compteurs et les dossiers lisent `visibiliteSql` ; le panneau Détail et la pastille, `ecritureSql`. Une jumelle qui
 * divergerait montrerait à un agent une conversation que les routes lui refusent (ou l'inverse), sans qu'aucun test
 * unitaire ne le voie : la comparaison se fait ici, en base, sur une table de cas, conversation par conversation.
 */
describe.skipIf(!url)('les jumelles SQL de la visibilité, contre leurs règles pures', () => {
  let pool: Pool;
  let inbox: PgInboxStore;
  let t = '';
  let moi = ''; let coll = ''; let autre = ''; let chef = '';
  let g1 = ''; let g2 = '';
  const conv: Record<string, { id: string; cible: CibleConversation }> = {};

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    inbox = new PgInboxStore(pool);
    const groupes = new PgGroupesStore(pool);
    t = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-visibilite') returning id`)).rows[0]!.id;
    const membre = async (email: string, role: string) => (await pool.query<{ id: string }>(
      `insert into users (tenant_id, email, role, password_hash, name, last_login_at) values ($1, $2, $3, 'x', $4, now()) returning id`,
      [t, email, role, email.split('@')[0]],
    )).rows[0]!.id;
    moi = await membre('itest-vis-moi@example.test', 'agent');
    coll = await membre('itest-vis-coll@example.test', 'agent');
    autre = await membre('itest-vis-autre@example.test', 'agent');
    chef = await membre('itest-vis-chef@example.test', 'manager');
    const groupe = async (nom: string, membres: string[]) => {
      const g = await groupes.creer(t, nom);
      if (g === 'nom_pris') throw new Error('nom pris');
      for (const m of membres) await groupes.poserMembre(t, g.id, m);
      return g.id;
    };
    g1 = await groupe('G1', [moi, coll, chef]);
    g2 = await groupe('G2', [autre]);
    let n = 0;
    const poser = async (cle: string, assignedTo: string | null, assignedGroup: string | null) => {
      n += 1;
      const id = (await pool.query<{ id: string }>(
        `insert into conversations (tenant_id, wa_id, last_message_at, last_preview, last_direction, assigned_to, assigned_group)
         values ($1, $2, now() - ($3 || ' seconds')::interval, 'bonjour', 'in', $4, $5) returning id`,
        [t, `3360002${String(n).padStart(4, '0')}`, String(n), assignedTo, assignedGroup],
      )).rows[0]!.id;
      conv[cle] = { id, cible: { assignedTo, assignedGroup } };
    };
    await poser('pot', null, null);
    await poser('moi', moi, null);
    await poser('coll', coll, null);
    await poser('autre', autre, null);
    await poser('chef', chef, null);
    await poser('g1', null, g1);
    await poser('g2', null, g2);
  });

  afterAll(async () => {
    if (t) await pool.query('delete from tenants where id = $1', [t]);
    await pool.end();
  });

  /** La portée lue en base (groupes et collègues réels), avec les règles du cas. */
  const portee = async (userId: string | null, role: string, regles: Partial<ReglesAffectation>): Promise<PorteeActeur> => {
    const base = await inbox.porteeDe(t, { userId, role });
    return { ...base, regles: { ...base.regles, ...regles } };
  };

  const CAS: Array<[string, () => Promise<PorteeActeur>]> = [];
  for (const mode of ['siennes', 'groupes', 'collegues', 'entreprise'] as const) {
    for (const nonAffectees of [true, false]) {
      CAS.push([`agent ${mode}${nonAffectees ? ' + pot commun' : ''}`, () => portee(moi, 'agent', { visibiliteAgents: mode, visibiliteAgentsNonAffectees: nonAffectees })]);
    }
  }
  for (const mode of ['groupes', 'entreprise'] as const) {
    for (const nonAffectees of [true, false]) {
      CAS.push([`manager ${mode}${nonAffectees ? ' + pot commun' : ''}`, () => portee(chef, 'manager', { visibiliteManagers: mode, visibiliteManagersNonAffectees: nonAffectees })]);
    }
  }
  CAS.push(['admin', () => portee(null, 'admin', {})]);
  CAS.push(['clé d’API (identifiant qui n’est pas un uuid)', () => portee('apikey:x', 'agent', { visibiliteAgents: 'collegues' })]);

  it.each(CAS)('🔴 %s : la liste rend exactement ce que `voit` rend', async (_nom, faire) => {
    const p = await faire();
    const rendues = new Set((await inbox.listConversations(t, { limit: 50, visibilite: p })).map((c) => c.id));
    const attendues = new Set(Object.values(conv).filter((c) => voit(p, c.cible)).map((c) => c.id));
    expect(rendues).toEqual(attendues);
  });

  it.each(CAS)('🔴 %s : le panneau Détail s’ouvre exactement là où `peutEcrire` le dit', async (_nom, faire) => {
    const p = await faire();
    for (const [cle, c] of Object.entries(conv)) {
      const ouvert = (await inbox.detailConversation(t, c.id, p)) !== null;
      expect(ouvert, cle).toBe(peutEcrire(p, c.cible));
    }
  });

  it.each(CAS)('%s : les lignes du menu de gauche sont celles de `lignesVisibles`', async (_nom, faire) => {
    const p = await faire();
    const lignes = lignesVisibles(p);
    const compte = await inbox.compterConversations(t, p);
    const membresAttendus = lignes.tousLesMembres ? [moi, coll, autre, chef] : [...lignes.membres];
    expect(new Set(compte.parMembre.map((m) => m.userId))).toEqual(new Set(membresAttendus));
    const groupesAttendus = lignes.tousLesGroupes ? [g1, g2] : [...lignes.groupes];
    expect(new Set((compte.parGroupe ?? []).map((g) => g.groupeId))).toEqual(new Set(groupesAttendus));
    expect(compte.voitNonAffectees).toBe(lignes.nonAffectees);
    // « Tout » compte ce que la liste rend.
    expect(compte.tout).toBe(Object.values(conv).filter((c) => voit(p, c.cible)).length);
  });
});
