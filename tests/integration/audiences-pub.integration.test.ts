import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgAudiencesPubStore } from '../../src/pubs/audiences.pg';

// Ne PAS lancer ce fichier en local : le DATABASE_URL du .env local pointe sur l'ancienne base de PRODUCTION
// (cf. CLAUDE.md du repo), et ce fichier cree et supprime des tenants. La CI monte un Postgres jetable pour ca.
const url = process.env.DATABASE_URL ?? '';

/**
 * LES CONTACTS QU'UNE AUDIENCE META RECOIT (lot 1 du plan des audiences depuis un segment).
 *
 * 🔴 POURQUOI EN INTEGRATION, ET PAS AVEC UN FAUX POOL : la decision « qui part chez Meta » est ENTIEREMENT en SQL.
 * Un faux pool prouverait la forme de la requete ; seul un vrai Postgres dit si le contact qui a repondu STOP est
 * vraiment exclu. Et cette erreur-la ne se voit nulle part ailleurs : l'audience se remplirait, Meta repondrait 200,
 * et personne ne saurait qu'on a pousse chez un annonceur des gens qui ont demande a ne plus etre sollicites.
 *
 * 🔴 LE CAS DE L'ISOLATION EST DANS LE MEME FICHIER, et pour la meme raison : le role de l'application possede les
 * tables, donc la RLS est contournee et le `tenant_id = $1` de `buildContactWhere` est le SEUL controle. Une audience
 * qui emporterait les contacts d'un autre espace serait une fuite entre clients, chez un tiers, irreversible.
 */
describe.skipIf(!url)('Audience Meta : qui part, qui ne part pas (Postgres reel)', () => {
  let pool: Pool;
  let store: PgAudiencesPubStore;
  let tenantId: string;
  let voisinId: string;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 2 });
    store = new PgAudiencesPubStore(pool);
    tenantId = (await pool.query<{ id: string }>(
      `insert into tenants (name) values ('itest-audiences-pub') returning id`,
    )).rows[0]!.id;
    voisinId = (await pool.query<{ id: string }>(
      `insert into tenants (name) values ('itest-audiences-pub-voisin') returning id`,
    )).rows[0]!.id;

    const contact = async (cle: string, espace: string, v: {
      numero?: string | null;
      bsuid?: string | null;
      tags?: string[];
      optOut?: boolean;
      bloque?: boolean;
      supprime?: boolean;
    }) => {
      const res = await pool.query<{ id: string }>(
        `insert into contacts (tenant_id, phone_e164, bsuid, tags, opt_out_at, blocked_at, deleted_at)
         values ($1, $2, $3, $4::text[], $5, $6, $7) returning id`,
        [
          espace, v.numero ?? null, v.bsuid ?? null, v.tags ?? [],
          v.optOut === true ? new Date() : null,
          v.bloque === true ? new Date() : null,
          v.supprime === true ? new Date() : null,
        ],
      );
      ids[cle] = res.rows[0]!.id;
    };

    await contact('ordinaire', tenantId, { numero: '+33600000801', tags: ['client'] });
    await contact('sans_tag', tenantId, { numero: '+33600000802' });
    // Les quatre exclusions, chacune avec le tag voulu : seule la colonne les distingue du cas ordinaire.
    await contact('stop', tenantId, { numero: '+33600000803', tags: ['client'], optOut: true });
    await contact('bloque', tenantId, { numero: '+33600000804', tags: ['client'], bloque: true });
    await contact('supprime', tenantId, { numero: '+33600000805', tags: ['client'], supprime: true });
    await contact('sans_numero', tenantId, { numero: null, bsuid: 'bsuid-sans-numero', tags: ['client'] });
    // Le voisin : meme tag, meme forme de numero, autre espace.
    await contact('voisin', voisinId, { numero: '+33600000806', tags: ['client'] });
  });

  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [[tenantId, voisinId]]);
    await pool.end();
  });

  it('rend les contacts du segment, et seulement eux', async () => {
    const out = await store.numerosApres(tenantId, { tags: ['client'] }, null, 100);
    expect(out.map((l) => l.numero)).toEqual(['+33600000801']);
  });

  it('exclut qui a repondu STOP, meme s il correspond au segment', async () => {
    const out = await store.numerosApres(tenantId, {}, null, 100);
    expect(out.map((l) => l.id)).not.toContain(ids.stop);
  });

  it('exclut un contact bloque, un contact supprime et une fiche sans numero', async () => {
    const out = await store.numerosApres(tenantId, {}, null, 100);
    const rendus = out.map((l) => l.id);
    expect(rendus).not.toContain(ids.bloque);
    expect(rendus).not.toContain(ids.supprime);
    expect(rendus).not.toContain(ids.sans_numero);
    // Les deux seuls qui restent de cet espace, l'un avec tag, l'autre sans.
    expect(new Set(rendus)).toEqual(new Set([ids.ordinaire, ids.sans_tag]));
  });

  it('n emporte jamais le contact d un autre espace', async () => {
    const out = await store.numerosApres(tenantId, { tags: ['client'] }, null, 100);
    expect(out.map((l) => l.id)).not.toContain(ids.voisin);
  });

  it('pagine par identifiant croissant, le curseur exclu', async () => {
    const page1 = await store.numerosApres(tenantId, {}, null, 1);
    expect(page1).toHaveLength(1);
    const page2 = await store.numerosApres(tenantId, {}, page1[0]!.id, 10);
    // La seconde page reprend apres le curseur, sans le repeter, et dans l ordre des identifiants.
    expect(page2.map((l) => l.id)).not.toContain(page1[0]!.id);
    expect([...page2].sort((a, b) => a.id.localeCompare(b.id)).map((l) => l.id)).toEqual(page2.map((l) => l.id));
    expect(page2.every((l) => l.id > page1[0]!.id)).toBe(true);
  });

  /**
   * 🔴 LE CURSEUR NE RECULE JAMAIS : c est ce qui tient la poussee sans verrou, aucune file de ce depot ne
   * dedoublonnant quoi que ce soit. Sans cette garde, un job lent rejouerait indefiniment le meme paquet.
   */
  /**
   * 🔴 LA REQUETE DE CONFORMITE DU LOT 2 : qui doit SORTIR de l'audience. Un oubli ici laisse un desabonne cible par
   * la publicite d'un client, et c'est du SQL : seul un vrai Postgres le dit.
   */
  it('les sortants de l espace : STOP, bloques et supprimes, jamais les autres', async () => {
    const sortants = await store.sortantsDuSegment(tenantId, 100);
    // Les trois cas qui doivent sortir, et EUX SEULS : le contact ordinaire et celui sans etiquette n'y sont pas.
    expect(new Set(sortants)).toEqual(new Set(['+33600000803', '+33600000804', '+33600000805']));
    expect(sortants).not.toContain('+33600000801');
    expect(sortants).not.toContain('+33600000802');
  });

  it('les sortants ne traversent pas les espaces', async () => {
    const sortants = await store.sortantsDuSegment(voisinId, 100);
    // Le voisin n'a aucun sortant : sa seule fiche est ordinaire.
    expect(sortants).toEqual([]);
  });

  it('une fiche sans numero ne peut pas etre retiree, donc n est pas rendue', async () => {
    // Rien a hacher, donc rien a envoyer a Meta : la requete l'ecarte comme la poussee l'ecarte.
    const sortants = await store.sortantsDuSegment(tenantId, 100);
    expect(sortants.every((n) => n !== null && n !== '')).toBe(true);
  });

  it('les audiences dues et les passages restes en route, chacun par son age', async () => {
    const a = await store.creer(tenantId, {
      audienceId: '120000000000011', comptePubId: '470770632590992',
      nom: 'itest entretien', filtres: {}, creePar: null,
    });
    // Neuve et `en_cours` : ni due a l'entretien (qui ne prend que les `a_jour`), ni assez vieille pour une reprise.
    expect((await store.aEntretenir(60, 10)).map((x) => x.id)).not.toContain(a.id);
    expect((await store.aReprendre(60, 10)).map((x) => x.id)).not.toContain(a.id);

    // Vieillie de deux heures, toujours `en_cours` : c'est un passage reste en route.
    await pool.query(`update audiences_pub set maj_le = now() - interval '2 hours' where id = $1`, [a.id]);
    expect((await store.aReprendre(60, 10)).map((x) => x.id)).toContain(a.id);
    expect((await store.aEntretenir(60, 10)).map((x) => x.id)).not.toContain(a.id);

    // Passee `a_jour` et vieille d'un jour : c'est une audience a entretenir, et plus une reprise.
    await store.terminer(a.id);
    await pool.query(`update audiences_pub set maj_le = now() - interval '25 hours' where id = $1`, [a.id]);
    expect((await store.aEntretenir(20 * 60, 10)).map((x) => x.id)).toContain(a.id);
    expect((await store.aReprendre(60, 10)).map((x) => x.id)).not.toContain(a.id);

    // Rouvrir : le curseur repart de zero, le statut redevient `en_cours`, et un second passage ne la prend plus.
    await pool.query(`update audiences_pub set curseur = $2 where id = $1`, [a.id, ids.ordinaire]);
    expect(await store.rouvrir(a.id)).toBe(true);
    const relue = await store.lire(a.id);
    expect(relue?.statut).toBe('en_cours');
    expect(relue?.curseur).toBeNull();
    expect(await store.rouvrir(a.id)).toBe(false);
  });

  it('une erreur d entretien s ecrit SANS faire sortir l audience des passages suivants', async () => {
    const a = await store.creer(tenantId, {
      audienceId: '120000000000012', comptePubId: '470770632590992',
      nom: 'itest erreur', filtres: {}, creePar: null,
    });
    await store.terminer(a.id);
    await store.noterErreurEntretien(a.id, 'entretien : meta 500');
    const relue = await store.lire(a.id);
    // 🔴 La cause est lisible, mais le statut reste `a_jour` : la marquer `echec` l'exclurait de tous les passages.
    expect(relue?.erreur).toBe('entretien : meta 500');
    expect(relue?.statut).toBe('a_jour');
    await pool.query(`update audiences_pub set maj_le = now() - interval '25 hours' where id = $1`, [a.id]);
    expect((await store.aEntretenir(20 * 60, 10)).map((x) => x.id)).toContain(a.id);
  });

  it('refuse de faire reculer le curseur d une audience', async () => {
    const audience = await store.creer(tenantId, {
      audienceId: '120000000000009', comptePubId: '470770632590992',
      nom: 'itest', filtres: { tags: ['client'] }, creePar: null,
    });
    const avance = { pousses: 1, recus: 1, invalides: 0, fini: false };
    // Deux positions, dont l ordre ne depend pas du hasard de `gen_random_uuid`. Elles ne designent AUCUN contact :
    // le curseur est une position de lecture, pas une relation, et la migration le dit (aucune cle etrangere).
    const petit = '00000000-0000-4000-8000-000000000001';
    const grand = '00000000-0000-4000-8000-000000000002';

    expect(await store.avancer(audience.id, { ...avance, curseur: grand })).toBe(true);
    expect(await store.avancer(audience.id, { ...avance, curseur: petit })).toBe(false);

    const relue = await store.lire(audience.id);
    expect(relue?.curseur).toBe(grand);
    // Les compteurs n ont pas bouge au passage refuse : un job en retard ne gonfle pas le total.
    expect(relue?.pousses).toBe(1);
  });
});
