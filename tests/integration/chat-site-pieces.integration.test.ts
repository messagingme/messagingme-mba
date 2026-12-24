import '../../src/charger-env';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { identifiantDePiece } from '../../src/chat-site/pieces';
import { PgContactStore } from '../../src/crm/contact-store.pg';
import { pgSsl } from '../../src/db/ssl';
import { PgDocumentsContact } from '../../src/documents/store.pg';
import { DUREE_MEDIA_RECU_JOURS } from '../../src/inbox/media-entrant';
import { PgInboxStore } from '../../src/inbox/store.pg';
import { MediaTropGros } from '../../src/meta/media';
import { magasinFaux } from '../magasin-objets-faux';

/**
 * CE QU'UN VISITEUR A JOINT, dans `documents_contact` et au bucket (`PgDocumentsContact.deposerPiece`) : une place par espace, une
 * lecture dans SON espace, et trois fins, dont aucune ne laisse un fichier sans ligne qui le nomme.
 *
 * ⚠️ Ne PAS le lancer en local (ancienne base de production dans le `.env`) : la CI, ou le banc PGlite.
 */
const url = process.env.DATABASE_URL ?? '';
const MO = 1024 * 1024;

describe.skipIf(!url)('les pièces des visiteurs du site (Postgres)', () => {
  let pool: Pool;
  let t = '';
  let voisin = '';
  let faux: ReturnType<typeof magasinFaux>;
  let refuser: 'deposer' | null = null;
  let documents: PgDocumentsContact;
  let numero = 0;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    const espace = async (nom: string) => (await pool.query<{ id: string }>('insert into tenants (name) values ($1) returning id', [nom])).rows[0]!.id;
    t = await espace('itest-chat-site-pieces');
    voisin = await espace('itest-chat-site-pieces-voisin');
  });
  beforeEach(async () => {
    refuser = null;
    faux = magasinFaux((op) => op === refuser);
    documents = new PgDocumentsContact(pool, faux.magasin);
    await pool.query('delete from documents_contact where tenant_id = any($1::uuid[])', [[t, voisin]]);
  });
  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [[t, voisin]]);
    await pool.end();
  });

  const visiteur = (): string => `site_${(numero += 1).toString(16).padStart(32, '0')}`;
  const piece = (visiteurId: string, octets: Buffer | string, sur: Partial<{ tenantId: string; messageId: string }> = {}) => ({
    tenantId: t, visiteurId, messageId: `site:${visiteurId}:n1`, nom: 'photo.jpg', mime: 'image/jpeg', octets: Buffer.from(octets), ...sur,
  });
  const lignes = async (espace = t) => (await pool.query<{ code: string; wa_id: string | null; nom: string | null; efface: boolean }>(
    'select code, wa_id, nom, a_effacer_le is not null as efface from documents_contact where tenant_id = $1 order by cree_le', [espace])).rows;
  const lue = async (messageId: string, espace = t, max = MO) => (await documents.lirePiece(espace, identifiantDePiece(messageId).code, max))?.toString() ?? null;

  it('🔴 rangée une fois par message, elle se relit dans son espace et nulle part ailleurs', async () => {
    const v = visiteur();
    const p = piece(v, 'ma photo');
    expect(await documents.deposerPiece(p, MO)).toBe(identifiantDePiece(p.messageId).mediaId);
    // Renvoyée par le navigateur : la même. Un autre fichier sous le même numéro : le premier reste.
    await documents.deposerPiece(p, MO);
    await documents.deposerPiece(piece(v, 'un autre fichier'), MO);
    expect([(await lignes()).length, faux.objets.size]).toEqual([1, 1]);
    expect([...faux.objets.keys()][0]).toMatch(new RegExp(`^tenants/${t}/documents/chat_[0-9a-f]{40}$`));
    expect([await lue(p.messageId), await lue(p.messageId, voisin)]).toEqual(['ma photo', null]);
    await expect(lue(p.messageId, t, 3)).rejects.toBeInstanceOf(MediaTropGros);
  });

  it('🔴 le plafond est celui de l’ESPACE : un visiteur le remplit, le suivant ne passe plus, le voisin n’en sait rien', async () => {
    expect(await documents.deposerPiece(piece(visiteur(), 'x'.repeat(60)), 100)).not.toBeNull();
    const refusee = piece(visiteur(), 'x'.repeat(41));
    expect(await documents.deposerPiece(refusee, 100)).toBeNull();
    expect([(await lignes()).length, faux.objets.size]).toEqual([1, 1]);
    expect(await documents.deposerPiece(piece(visiteur(), 'x'.repeat(40)), 100)).not.toBeNull();
    expect(await documents.deposerPiece({ ...refusee, tenantId: voisin }, 100)).not.toBeNull();
    // Un PDF recopié de HubSpot n'est pas une pièce du chat : il ne lui prend pas sa place.
    await documents.deposer({ tenantId: voisin, waId: '33600000001', nom: 'Devis.pdf', octets: Buffer.alloc(500) });
    expect(await documents.deposerPiece(piece(visiteur(), 'x'.repeat(59), { tenantId: voisin }), 100)).not.toBeNull();
  });

  it('un dépôt interrompu laisse sa ligne : l’envoi renvoyé le finit, et d’ici là la pièce est absente, pas en panne', async () => {
    const p = piece(visiteur(), 'ma photo');
    refuser = 'deposer';
    await expect(documents.deposerPiece(p, MO)).rejects.toThrow('deposer refusé');
    expect([(await lignes()).length, await lue(p.messageId)]).toEqual([1, null]);
    refuser = null;
    expect(await documents.deposerPiece(p, MO)).not.toBeNull();
    expect([(await lignes()).length, await lue(p.messageId)]).toEqual([1, 'ma photo']);
  });

  it('🔴 le balayage : une pièce au bout de sept jours, un PDF de HubSpot au bout de trente', async () => {
    const [vieille, jeune] = [piece(visiteur(), 'vieille'), piece(visiteur(), 'jeune')];
    for (const p of [vieille, jeune]) await documents.deposerPiece(p, MO);
    const devis = await documents.deposer({ tenantId: t, waId: '33600000002', nom: 'Devis.pdf', octets: Buffer.from('%PDF') });
    const vieillir = (code: string, jours: number) => pool.query(`update documents_contact set cree_le = now() - make_interval(days => $3::int) where tenant_id = $1 and code = $2`, [t, code, jours]);
    await vieillir(identifiantDePiece(vieille.messageId).code, DUREE_MEDIA_RECU_JOURS);
    await vieillir(identifiantDePiece(jeune.messageId).code, DUREE_MEDIA_RECU_JOURS - 1);
    await vieillir(devis, 29);
    await documents.purgerEchus(50);
    expect((await lignes()).map((l) => l.code).sort()).toEqual([identifiantDePiece(jeune.messageId).code, devis].sort());
    expect(faux.objets.size).toBe(2);
  });

  it('🔴 « Effacer le contenu » d’une conversation emporte ses fichiers, et eux seuls', async () => {
    const inbox = new PgInboxStore(pool);
    const [effacee, gardee] = [visiteur(), visiteur()];
    for (const v of [effacee, gardee]) {
      const mediaId = (await documents.deposerPiece(piece(v, `de ${v}`), MO))!;
      await inbox.recordInbound(t, {
        phoneNumberId: '', waId: v, messageId: `site:${v}:n1`, type: 'image', body: '[image]', buttonPayload: null, profileName: null, field: 'messages', media: { id: mediaId, mime: 'image/jpeg' },
      });
    }
    // Le même identifiant chez le voisin : un code n'est à personne hors de son espace.
    await documents.deposerPiece(piece(effacee, 'du voisin', { tenantId: voisin }), MO);
    const { rows: [fil] } = await pool.query<{ id: string }>('select id from conversations where tenant_id = $1 and wa_id = $2', [t, effacee]);
    expect(await inbox.effacerMessages(voisin, fil!.id)).toBeNull();
    expect((await lignes()).map((l) => l.efface)).toEqual([false, false]);
    expect(await inbox.effacerMessages(t, fil!.id)).toBe(1);
    expect((await lignes()).map((l) => [l.wa_id, l.nom, l.efface])).toEqual([[null, null, true], [gardee, 'photo.jpg', false]]);
    expect((await lignes(voisin)).map((l) => l.efface)).toEqual([false]);
    // Illisible tout de suite ; l'objet part au passage suivant du balayage.
    expect([await lue(`site:${effacee}:n1`), await lue(`site:${gardee}:n1`)]).toEqual([null, `de ${gardee}`]);
    await documents.purgerEchus(50);
    expect([(await lignes()).length, faux.objets.size]).toEqual([1, 2]);
  });

  it('🔴 la purge d’une personne marque ce qu’elle a joint', async () => {
    const v = visiteur();
    const fiches = new PgContactStore(pool);
    await fiches.upsertFromInbound(t, v, null);
    await documents.deposerPiece(piece(v, 'ma photo'), MO);
    const id = (await fiches.findIdByWaId(t, v))!;
    expect((await fiches.purgeMany(t, [id])).purges).toBe(1);
    expect((await lignes()).map((l) => [l.wa_id, l.nom, l.efface])).toEqual([[null, null, true]]);
    expect(await lue(`site:${v}:n1`)).toBeNull();
  });
});
