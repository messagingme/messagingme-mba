import '../../src/charger-env';
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { creerEcrireAuVisiteur } from '../../src/chat-site/envois';
import { PgLectureDuSite } from '../../src/chat-site/lecture.pg';
import { PgContactStore } from '../../src/crm/contact-store.pg';
import { PgInboxStore } from '../../src/inbox/store.pg';

/**
 * CE QU'UN VISITEUR DU SITE PEUT LIRE (`src/chat-site/lecture.pg.ts`), sur une vraie base : son fil, et rien d'autre. La route
 * qui s'en sert est publique, et la RLS est contournée : ces requêtes sont le seul contrôle.
 *
 * ⚠️ Ne PAS le lancer en local (ancienne base de production dans le `.env`) : la CI, ou le banc PGlite.
 */
const url = process.env.DATABASE_URL ?? '';
const V = `site_${'a1'.repeat(16)}`;
const AUTRE = `site_${'b2'.repeat(16)}`;
const W = '33633000002';

const entrant = (waId: string, messageId: string, body: string) => ({
  phoneNumberId: '', waId, messageId, type: 'text', body, buttonPayload: null, profileName: null, field: 'messages',
});

describe.skipIf(!url)('ce qu’un visiteur du site peut lire', () => {
  let pool: Pool;
  let inbox: PgInboxStore;
  let site: PgLectureDuSite;
  let ecrire: ReturnType<typeof creerEcrireAuVisiteur>;
  let t = '';
  let voisin = '';

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    inbox = new PgInboxStore(pool);
    site = new PgLectureDuSite(pool);
    ecrire = creerEcrireAuVisiteur(inbox);
    [t, voisin] = (await pool.query<{ id: string }>(
      `insert into tenants (name) values ('itest-chat-site-lecture'), ('itest-chat-site-lecture-voisin') returning id`,
    )).rows.map((r) => r.id) as [string, string];
  });
  beforeEach(async () => {
    for (const table of ['conversations', 'contacts']) await pool.query(`delete from ${table} where tenant_id = any($1::uuid[])`, [[t, voisin]]);
    // Chacun a sa fiche, comme à la réception : on n'écrit pas à un visiteur qui n'en a plus.
    for (const [espace, visiteur] of [[t, V], [t, AUTRE], [voisin, V]] as const) await new PgContactStore(pool).upsertFromInbound(espace, visiteur, null);
  });
  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [[t, voisin]]);
    await pool.end();
  });

  const textes = async (visiteur: string, depuis: Date | null = null, espace = t): Promise<string[]> =>
    (await site.fil(espace, visiteur, depuis)).map((m) => `${m.de}:${m.contenu.texte}`);

  const poser = (waId: string, reglage: string) => pool.query(`update conversations set ${reglage} where tenant_id = $1 and wa_id = $2`, [t, waId]);

  it('🔴 son fil, dans l’ordre ; jamais celui d’un autre visiteur, du même visiteur ailleurs, ni d’un numéro', async () => {
    await inbox.recordInbound(t, entrant(V, `site:${V}:1`, 'bonjour'));
    await ecrire(t, V, { texte: 'Choisissez', boutons: [{ id: 'btn:0', texte: 'Oui' }] }, 'scenario');
    await inbox.recordInbound(t, entrant(AUTRE, `site:${AUTRE}:1`, 'secret d’un autre visiteur'));
    await inbox.recordInbound(voisin, entrant(V, 'site:itest-voisin', 'secret d’un autre espace'));
    await inbox.recordInbound(t, entrant(W, 'wamid.itest-lecture', 'secret d’un client'));

    expect(await site.fil(t, V, null)).toEqual([
      { id: `site:${V}:1`, de: 'visiteur', contenu: { texte: 'bonjour' }, le: expect.any(Date), lu: true },
      { id: expect.stringMatching(/^site:/), de: 'site', contenu: { texte: 'Choisissez', boutons: [{ id: 'btn:0', texte: 'Oui' }] }, le: expect.any(Date), lu: false },
    ]);
    expect(await textes(AUTRE)).toEqual(['visiteur:secret d’un autre visiteur']);
    expect(await textes(V, null, voisin)).toEqual(['visiteur:secret d’un autre espace']);
    // Un numéro n'est pas un visiteur : son fil ne se lit pas, même demandé par son adresse.
    expect(await textes(W)).toEqual([]);
    // Chacun des deux filtres tient seul : un message du site dans le fil d'un numéro, un message WhatsApp dans celui d'un visiteur.
    for (const [waId, canal] of [[W, 'site'], [V, 'whatsapp']]) {
      await pool.query(
        `insert into conversation_messages (conversation_id, direction, type, body, channel, meta_message_id)
         select id, 'out', 'text', 'glissé', $3, 'itest-glisse-' || $4 from conversations where tenant_id = $1 and wa_id = $2`, [t, waId, canal, canal]);
    }
    expect(await textes(W)).toEqual([]);
    expect(await textes(V)).toEqual(['visiteur:bonjour', 'site:Choisissez']);
  });

  it('ce qu’il a joint se nomme, et ne se sert pas : ni son adresse ni son identifiant ne sortent', async () => {
    const joint = (type: string, nom: string | null) => ({ ...entrant(V, `site:${V}:${type}`, `[${type}]`), type, media: { id: `site:chat_${'0a'.repeat(20)}`, mime: null, nom } });
    await inbox.recordInbound(t, joint('image', null));
    await inbox.recordInbound(t, joint('document', 'devis.pdf'));
    expect((await site.fil(t, V, null)).map((m) => m.contenu)).toEqual([{ texte: '', joint: { type: 'image' } }, { texte: '', joint: { type: 'document', nom: 'devis.pdf' } }]);
    expect(await site.contenuEnvoye(t, `site:${V}:image`)).toBeNull();
  });

  it('la suite seulement, puis les cent derniers', async () => {
    await inbox.recordInbound(t, entrant(V, `site:${V}:1`, 'un'));
    await pool.query(`update conversation_messages set created_at = now() - interval '1 hour' where meta_message_id = $1`, [`site:${V}:1`]);
    await inbox.recordInbound(t, entrant(V, `site:${V}:2`, 'deux'));
    expect(await textes(V, new Date(Date.now() - 60_000))).toEqual(['visiteur:deux']);
    const { id } = (await pool.query<{ id: string }>('select id from conversations where tenant_id = $1 and wa_id = $2', [t, V])).rows[0]!;
    await pool.query(
      `insert into conversation_messages (conversation_id, direction, type, body, channel, meta_message_id, created_at)
       select $1, 'in', 'text', 'n' || n, 'site', 'site:itest-cent-' || n, now() + n * interval '1 second' from generate_series(1, 120) n`, [id]);
    const tout = await textes(V);
    expect(tout).toHaveLength(100);
    expect([tout[0], tout.at(-1)]).toEqual(['visiteur:n21', 'visiteur:n120']);
  });

  it('le fil d’un visiteur qui n’a jamais écrit n’existe pas ; vidé de ses messages, il existe encore', async () => {
    expect([await site.fil(t, V, null), await site.etat(t, V)]).toEqual([[], null]);
    await inbox.recordInbound(t, entrant(V, `site:${V}:1`, 'bonjour'));
    await pool.query('delete from conversation_messages where meta_message_id = $1', [`site:${V}:1`]);
    expect([await site.fil(t, V, null), (await site.etat(t, V)) === null]).toEqual([[], false]);
    expect(await site.etat(voisin, V)).toBeNull();
  });

  it('🔴 un fichier se sert d’un de NOS messages du site, dans son espace, et de rien d’autre', async () => {
    const contenu = { texte: 'La gamme', fichier: { type: 'image' as const, adresse: 'https://exemple.fr/a.png' } };
    const { messageId } = await ecrire(t, V, contenu, 'scenario');
    expect(await site.contenuEnvoye(t, messageId)).toEqual(contenu);
    expect(await site.contenuEnvoye(voisin, messageId)).toBeNull();
    expect(await site.contenuEnvoye(t, 'site:inconnu')).toBeNull();
    await inbox.recordInbound(t, entrant(V, `site:${V}:7`, 'x'));
    expect(await site.contenuEnvoye(t, `site:${V}:7`)).toBeNull();
  });

  it('qui tient la conversation : un robot, ou l’équipe', async () => {
    await inbox.recordInbound(t, entrant(V, `site:${V}:1`, 'bonjour'));
    expect(await site.etat(t, V)).toMatchObject({ robot: true, attendEquipe: false });
    await poser(V, `control_owner = 'app_human'`);
    expect(await site.etat(t, V)).toMatchObject({ robot: false, attendEquipe: true });
  });

  it('🔴 un appui se retrouve dans ce qu’on LUI a envoyé, et rend le texte du bouton', async () => {
    const { messageId } = await ecrire(t, V, { texte: '?', boutons: [{ id: 'btn:0', texte: 'Prendre rendez-vous' }, { texte: 'Le site', lien: 'https://exemple.fr' }] }, 'scenario');
    expect(await site.reponseProposee(t, V, messageId, 'btn:0')).toBe('Prendre rendez-vous');
    for (const [espace, visiteur, message, id] of [
      [t, V, messageId, 'btn:1'], [t, V, messageId, 'btn:2'], [t, V, 'site:inconnu', 'btn:0'],
      [t, AUTRE, messageId, 'btn:0'], [voisin, V, messageId, 'btn:0'],
    ] as const) expect(await site.reponseProposee(espace, visiteur, message, id), `${visiteur} ${message} ${id}`).toBeNull();
    // Ce que lui-même écrit ne propose rien, même s'il se fait passer pour un message à boutons.
    await inbox.recordInbound(t, entrant(V, `site:${V}:9`, 'x'));
    await pool.query('update conversation_messages set contenu = $2::jsonb where meta_message_id = $1', [`site:${V}:9`, JSON.stringify({ texte: 'x', boutons: [{ id: 'btn:0', texte: 'Oui' }] })]);
    expect(await site.reponseProposee(t, V, `site:${V}:9`, 'btn:0')).toBeNull();
  });

  it('🔴 un formulaire ne s’ouvre que par un message qui le LUI propose', async () => {
    const { messageId } = await ecrire(t, V, { texte: '?', boutons: [{ texte: 'Remplir', formulaire: '123' }] }, 'scenario');
    const carte = await ecrire(t, V, { texte: '', cartes: [{ texte: '', fichier: { type: 'image', adresse: 'https://exemple.fr/a.png' }, boutons: [{ texte: 'Remplir', formulaire: '456' }] }] }, 'scenario');
    expect(await site.proposeFormulaire(t, V, messageId, '123')).toBe(true);
    expect(await site.proposeFormulaire(t, V, carte.messageId, '456')).toBe(true);
    for (const [espace, visiteur, message, id] of [[t, V, messageId, '456'], [t, V, 'site:inconnu', '123'], [t, AUTRE, messageId, '123'], [voisin, V, messageId, '123']] as const) {
      expect(await site.proposeFormulaire(espace, visiteur, message, id), `${visiteur} ${message} ${id}`).toBe(false);
    }
    // Un formulaire n'est pas une réponse : le toucher n'avance pas le parcours.
    expect(await site.reponseProposee(t, V, messageId, '123')).toBeNull();
  });

  it('🔴 « lu » se pose sur les messages qu’on lui a montrés, et sur eux seuls', async () => {
    const a = await ecrire(t, V, { texte: 'a' }, 'scenario');
    const b = await ecrire(t, V, { texte: 'b' }, 'ia');
    const autre = await ecrire(t, AUTRE, { texte: 'c' }, 'ia');
    const sien = `site:${V}:1`;
    await inbox.recordInbound(t, entrant(V, sien, 'bonjour'));
    await site.marquerLus(t, V, [a.messageId, autre.messageId, sien]);
    const statuts = await pool.query<{ m: string; statut: string | null; date: boolean }>(
      `select meta_message_id as m, statut, statut_le is not null as date from conversation_messages where meta_message_id = any($1)`, [[a.messageId, b.messageId, autre.messageId, sien]]);
    const par = new Map(statuts.rows.map((r) => [r.m, [r.statut, r.date]]));
    expect([par.get(a.messageId), par.get(b.messageId), par.get(autre.messageId), par.get(sien)]).toEqual([['read', true], [null, false], [null, false], [null, false]]);
    expect((await site.fil(t, V, null)).map((m) => m.lu)).toEqual([true, false, true]);
  });

  it('🔴 elle attend l’équipe : quand l’équipe tient le fil et que c’est à elle de parler, jamais autrement', async () => {
    await inbox.recordInbound(t, entrant(V, `site:${V}:1`, 'bonjour'));
    const attend = async (reglage: string): Promise<boolean> => {
      await poser(V, reglage);
      return (await site.etat(t, V))!.attendEquipe;
    };
    expect(await attend(`control_owner = 'app_human'`)).toBe(true);
    // L'équipe vient de répondre ; un robot a passé la main sans que le visiteur réécrive ; « Traité » ; l'agent de Meta tient le fil.
    expect(await attend(`last_direction = 'out'`)).toBe(false);
    expect(await attend('escaladee_le = now()')).toBe(true);
    expect(await attend('traitee_le = now()')).toBe(false);
    expect(await attend(`traitee_le = null, control_owner = 'mba'`)).toBe(false);
  });

  it('depuis quand rien ne s’est dit : le dernier message, de lui ou de nous', async () => {
    await inbox.recordInbound(t, entrant(V, `site:${V}:1`, 'bonjour'));
    const muet = async (): Promise<number> => Math.round((await site.etat(t, V))!.muetDepuisMs / 60_000);
    await poser(V, `last_message_at = now() - interval '3 minutes'`);
    expect(await muet()).toBe(3);
    await ecrire(t, V, { texte: 'Oui.' }, 'ia');
    expect(await muet()).toBe(0);
  });

  it('🔴 vu : la base le date, sa page avec ; ni un autre visiteur, ni le même ailleurs, ni un numéro', async () => {
    for (const [espace, qui] of [[t, V], [t, AUTRE], [voisin, V], [t, W]] as const) await inbox.recordInbound(espace, entrant(qui, `site:${espace}:${qui}`, 'bonjour'));
    expect(await site.etat(t, V)).toMatchObject({ vuIlYaMs: null, page: null });
    await site.noterPresence(t, V, '/canapes/lin');
    const vu = (await site.etat(t, V))!;
    expect([vu.vuIlYaMs! >= 0 && vu.vuIlYaMs! < 5_000, vu.page]).toEqual([true, '/canapes/lin']);
    await poser(V, `visiteur_vu_le = now() - interval '4 minutes'`);
    expect(Math.round((await site.etat(t, V))!.vuIlYaMs! / 60_000)).toBe(4);
    await site.noterPresence(t, W, '/ailleurs');
    const autres = await pool.query<{ n: number }>('select count(*)::int as n from conversations where tenant_id = any($1::uuid[]) and visiteur_vu_le is not null', [[t, voisin]]);
    expect([autres.rows[0]!.n, await site.etat(t, W)]).toEqual([1, null]);
    // Sa conversation n'est pas encore écrite par le worker : rien à noter, et rien n'échoue.
    await site.noterPresence(t, `site_${'c3'.repeat(16)}`, '/');
  });

  it('🔴 ce qu’il n’a pas vu : nos messages seulement, et compter ne marque rien', async () => {
    await inbox.recordInbound(t, entrant(V, `site:${V}:1`, 'bonjour'));
    expect(await site.nonVus(t, V)).toEqual({ combien: 0, texte: null });
    const lu = await ecrire(t, V, { texte: 'déjà vu' }, 'scenario');
    await site.marquerLus(t, V, [lu.messageId]);
    await ecrire(t, V, { texte: 'Oui, sous trois jours.' }, 'ia');
    // Une photo sans légende : le dernier TEXTE reste celui d'avant.
    await ecrire(t, V, { texte: '', fichier: { type: 'image', adresse: 'https://exemple.fr/a.png' } }, 'scenario');
    await ecrire(t, AUTRE, { texte: 'pour un autre' }, 'ia');
    await ecrire(voisin, V, { texte: 'ailleurs' }, 'ia');
    expect(await site.nonVus(t, V)).toEqual({ combien: 2, texte: 'Oui, sous trois jours.' });
    expect(await site.nonVus(t, V)).toEqual({ combien: 2, texte: 'Oui, sous trois jours.' });
    await site.marquerLus(t, V, (await site.fil(t, V, null)).filter((m) => !m.lu).map((m) => m.id));
    expect(await site.nonVus(t, V)).toEqual({ combien: 0, texte: null });
    expect(await site.nonVus(t, W)).toEqual({ combien: 0, texte: null });
    await ecrire(t, V, { texte: '🛋'.repeat(300) }, 'ia');
    expect((await site.nonVus(t, V)).texte).toBe('🛋'.repeat(120));
  });
});
