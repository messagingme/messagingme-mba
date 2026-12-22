import '../../src/charger-env';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { suiteDue } from '../../src/csm/console/fil';
import { PgEnveloppeCsmStore, PgSeanceCsmStore, HISTORIQUE_CARACTERES_MAX, TEXTE_HISTORIQUE_MAX } from '../../src/csm/console/seance-store.pg';

/**
 * LA SÉANCE DU CSM DE LA CONSOLE ET SON ENVELOPPE, CONTRE UNE VRAIE BASE (lot 4, livraison 4.2 ; migration 0356).
 *
 * 🔴 CE QU'AUCUN TEST UNITAIRE NE VOIT : que deux copies de l'API qui prennent le bail d'une même séance en même temps
 * n'en obtiennent qu'un, qu'une écriture sans le bon jeton ne passe pas, que l'index partiel n'ouvre qu'une séance par
 * admin, et que des réservations simultanées de l'enveloppe ne passent pas toutes à un micro-euro du plafond. C'est le
 * `where` des requêtes, relu par Postgres sous le verrou de la ligne, qui tranche ; le double en mémoire le simule.
 *
 * DEUX POOLS, pour imiter deux copies. ⚠️ Jamais joué en local (le `DATABASE_URL` local pointe l'ancienne production),
 * joué par le job `integration`.
 */
const url = process.env.DATABASE_URL ?? '';
const LE = '2026-12-09T10:00:00.000Z';

describe.skipIf(!url)('la séance du CSM de la console, en base', () => {
  let poolA: Pool;
  let poolB: Pool;
  let seancesA: PgSeanceCsmStore;
  let seancesB: PgSeanceCsmStore;
  let enveloppesA: PgEnveloppeCsmStore;
  let enveloppesB: PgEnveloppeCsmStore;
  const espaces: string[] = [];

  beforeAll(() => {
    poolA = new Pool({ connectionString: url, ssl: pgSsl(), max: 10 });
    poolB = new Pool({ connectionString: url, ssl: pgSsl(), max: 10 });
    seancesA = new PgSeanceCsmStore(poolA);
    seancesB = new PgSeanceCsmStore(poolB);
    enveloppesA = new PgEnveloppeCsmStore(poolA);
    enveloppesB = new PgEnveloppeCsmStore(poolB);
  });

  afterAll(async () => {
    if (espaces.length > 0) await poolA.query(`delete from tenants where id = any($1::uuid[])`, [espaces]).catch(() => {});
    await poolA.end().catch(() => {});
    await poolB.end().catch(() => {});
  });

  const espace = async (nom: string): Promise<{ t: string; u: string; u2: string }> => {
    const t = (await poolA.query<{ id: string }>(`insert into tenants (name) values ($1) returning id`, [nom])).rows[0]!.id;
    espaces.push(t);
    const user = async (email: string) => (await poolA.query<{ id: string }>(
      `insert into users (tenant_id, email, role, password_hash) values ($1, $2, 'admin', 'x') returning id`, [t, email],
    )).rows[0]!.id;
    return { t, u: await user(`${nom}-a@example.test`), u2: await user(`${nom}-b@example.test`) };
  };

  it('🔴 cinq ouvertures simultanées n’ouvrent qu’une séance ; un autre admin a la sienne ; fermée, la suivante est neuve', async () => {
    const { t, u, u2 } = await espace('itest-csm-ouvrir');
    const ids = await Promise.all(Array.from({ length: 5 }, (_, i) => (i % 2 === 0 ? seancesA : seancesB).ouvrirOuReprendre(t, u)));
    expect(new Set(ids.map((s) => s.id)).size).toBe(1);
    const sienne = await seancesA.ouvrirOuReprendre(t, u2);
    expect(sienne.id).not.toBe(ids[0]!.id);
    expect(await seancesA.lire(t, u2, ids[0]!.id)).toBeNull();
    // Un autre admin ne prend pas le bail d'une séance qui n'est pas la sienne.
    expect(await seancesA.prendreBail(t, u2, ids[0]!.id, 60)).toBeNull();
    const jeton = (await seancesA.prendreBail(t, u, ids[0]!.id, 60))!;
    expect(await seancesA.fermer(t, u, ids[0]!.id)).toBe(true);
    expect(await seancesA.fermer(t, u, ids[0]!.id)).toBe(false);
    // Fermée : un pas déjà parti n'écrit plus, et le bail ne se reprend pas.
    expect(await seancesA.ecrire(t, ids[0]!.id, jeton, { fil: [] }, 60)).toBe(false);
    await seancesA.rendreBail(t, ids[0]!.id, jeton);
    expect(await seancesA.prendreBail(t, u, ids[0]!.id, 60)).toBeNull();
    expect((await seancesA.ouvrirOuReprendre(t, u)).id).not.toBe(ids[0]!.id);
  });

  it('🔴 deux copies prennent le bail en même temps : une seule l’obtient ; sans le bon jeton, rien ne s’écrit', async () => {
    const { t, u } = await espace('itest-csm-bail');
    const s = await seancesA.ouvrirOuReprendre(t, u);
    const jetons = await Promise.all(Array.from({ length: 10 }, (_, i) => (i % 2 === 0 ? seancesA : seancesB).prendreBail(t, u, s.id, 60)));
    const pris = jetons.filter((j): j is string => j !== null);
    expect(pris).toHaveLength(1);
    const fil = [{ id: 'c1', role: 'client' as const, texte: 'Bonjour', ecran: null, le: LE }];
    expect(await seancesB.ecrire(t, s.id, randomUUID(), { fil }, 60)).toBe(false);
    expect(await seancesB.ecrire(t, s.id, pris[0]!, { fil, fiche: { demande: 'x' }, pasDepuisMessage: 3 }, 60)).toBe(true);
    const lue = (await seancesA.lire(t, u, s.id))!;
    expect(lue.fil).toEqual(fil);
    expect(lue.fiche).toEqual({ demande: 'x' });
    expect(lue.pasDepuisMessage).toBe(3);
    // Une écriture sans fiche ne l'efface pas.
    expect(await seancesA.ecrire(t, s.id, pris[0]!, { fil: [] }, 60)).toBe(true);
    expect((await seancesA.lire(t, u, s.id))!.fiche).toEqual({ demande: 'x' });
    // Rendu avec un autre jeton : rien ; avec le sien : le bail se reprend.
    await seancesA.rendreBail(t, s.id, randomUUID());
    expect(await seancesB.prendreBail(t, u, s.id, 60)).toBeNull();
    await seancesA.rendreBail(t, s.id, pris[0]!);
    expect(await seancesB.prendreBail(t, u, s.id, 60)).not.toBeNull();
  });

  it('un bail échu se reprend, et le porteur périmé n’écrit plus', async () => {
    const { t, u } = await espace('itest-csm-echu');
    const s = await seancesA.ouvrirOuReprendre(t, u);
    const ancien = (await seancesA.prendreBail(t, u, s.id, 1))!;
    await poolA.query(`update csm_seances set bail_jusqua = now() - interval '1 second' where id = $1`, [s.id]);
    const neuf = await seancesB.prendreBail(t, u, s.id, 60);
    expect(neuf).not.toBeNull();
    expect(await seancesA.ecrire(t, s.id, ancien, { fil: [] }, 60)).toBe(false);
  });

  it('une séance d’un autre espace ne se lit ni ne se prend ; un fil illisible est une panne', async () => {
    const a = await espace('itest-csm-isolation-a');
    const b = await espace('itest-csm-isolation-b');
    const s = await seancesA.ouvrirOuReprendre(a.t, a.u);
    expect(await seancesA.lire(b.t, a.u, s.id)).toBeNull();
    expect(await seancesA.prendreBail(b.t, a.u, s.id, 60)).toBeNull();
    await poolA.query(`update csm_seances set fil = '[{"id":"x","role":"inconnu"}]'::jsonb where id = $1`, [s.id]);
    await expect(seancesA.lire(a.t, a.u, s.id)).rejects.toThrow(/illisible/);
  });

  it('la rétention efface les séances sans activité, et seulement elles', async () => {
    const { t, u, u2 } = await espace('itest-csm-retention');
    const vieille = await seancesA.ouvrirOuReprendre(t, u);
    const recente = await seancesA.ouvrirOuReprendre(t, u2);
    await poolA.query(`update csm_seances set maj_le = now() - interval '31 days' where id = $1`, [vieille.id]);
    expect(await seancesA.purgerInactives(30)).toBeGreaterThanOrEqual(1);
    expect(await seancesA.lire(t, u, vieille.id)).toBeNull();
    expect(await seancesA.lire(t, u2, recente.id)).not.toBeNull();
  });

  // L'historique et la réouverture (plan 2026-12-21-csm-historique).
  const client = (id: string, texte: string) => ({ id, role: 'client', texte, ecran: null, le: LE });
  const csm = (id: string, texte: string | null) => ({ id, role: 'csm', texte, appels: [], le: LE });
  const outil = (id: string) => ({
    id, role: 'outil', appel_id: `a-${id}`, outil: 'get_contact', etat: 'fait', resultat: 'Jeanne Martin, 06 12 34 56 78',
    ecran: null, erreur: false, emmener: null, le: LE,
  });
  const poserFil = async (id: string, fil: unknown[], ilYA: string) => {
    await poolA.query(`update csm_seances set fil = $2::jsonb, maj_le = now() - $3::interval where id = $1`, [id, JSON.stringify(fil), ilYA]);
  };

  it('historique : les séances de la personne qui ont un message d’elle, les plus récentes d’abord, sans résultat d’outil', async () => {
    const { t, u, u2 } = await espace('itest-csm-historique');
    const vide = await seancesA.ouvrirOuReprendre(t, u);
    await seancesA.fermer(t, u, vide.id);
    const ancienne = await seancesA.ouvrirOuReprendre(t, u);
    // Fermer d'abord : `fermer` remet `maj_le` à maintenant.
    await seancesA.fermer(t, u, ancienne.id);
    await poserFil(ancienne.id, [client('c1', 'Je veux relancer les paniers'), csm('m1', 'Voici les **Paramètres**'), outil('o1'), csm('m2', null)], '2 days');
    const recente = await seancesA.ouvrirOuReprendre(t, u);
    await poserFil(recente.id, [client('c2', 'Un agent hors horaires')], '1 hour');
    // Une séance sans message de la personne (que des résultats) n'entre pas non plus.
    await poserFil(vide.id, [csm('m3', 'Bonjour')], '1 minute');

    const lignes = await seancesA.historique(t, u, 50, true);
    expect(lignes.map((l) => l.id)).toEqual([recente.id, ancienne.id]);
    expect(lignes[1]!.premier).toBe('Je veux relancer les paniers');
    expect(lignes[0]!.ouverte).toBe(true);
    expect(lignes[1]!.ouverte).toBe(false);
    expect(lignes[1]!.majLe).toBeInstanceOf(Date);
    expect(lignes[1]!.textes).toEqual([
      { id: 'c1', role: 'client', texte: 'Je veux relancer les paniers' },
      { id: 'm1', role: 'csm', texte: 'Voici les **Paramètres**' },
    ]);
    expect(await seancesA.historique(t, u, 1, true)).toHaveLength(1);
    // Sans recherche, les textes ne voyagent pas : le titre suffit.
    expect((await seancesA.historique(t, u, 50, false)).map((l) => l.textes)).toEqual([[], []]);
    // L'autre admin, et la même personne dans un autre espace, ne voient rien.
    expect(await seancesA.historique(t, u2, 50, true)).toEqual([]);
    const autre = await espace('itest-csm-historique-autre');
    expect(await seancesA.historique(autre.t, u, 50, true)).toEqual([]);
  });

  it('🔴 historique borné par son volume TOTAL, les plus récents d’abord ; un message ordinaire se lit en entier', async () => {
    const { t, u } = await espace('itest-csm-historique-borne');
    const ancienne = await seancesA.ouvrirOuReprendre(t, u);
    await seancesA.fermer(t, u, ancienne.id);
    await poserFil(ancienne.id, [client('v1', 'Une vieille question')], '3 days');
    const s = await seancesA.ouvrirOuReprendre(t, u);
    const long = 'x'.repeat(TEXTE_HISTORIQUE_MAX + 500);
    const gardes = HISTORIQUE_CARACTERES_MAX / TEXTE_HISTORIQUE_MAX;
    await poserFil(s.id, Array.from({ length: gardes + 10 }, (_, i) => client(`c${i}`, i === 0 ? `Premier ${long}` : long)), '1 minute');
    const [recente, vieille] = await seancesA.historique(t, u, 50, true);
    expect(recente!.textes).toHaveLength(gardes);
    expect(recente!.textes[0]!.id).toBe('c10');
    expect(recente!.textes.at(-1)!.id).toBe(`c${gardes + 9}`);
    expect(Math.max(...recente!.textes.map((x) => x.texte.length))).toBe(TEXTE_HISTORIQUE_MAX);
    expect(recente!.premier.startsWith('Premier x')).toBe(true);
    expect(recente!.premier.length).toBeLessThanOrEqual(300);
    // Le volume épuisé par la récente : la vieille reste dans la liste, son titre compris.
    expect(vieille).toMatchObject({ id: ancienne.id, premier: 'Une vieille question', textes: [] });
    // Une réponse du CSM dépasse souvent 1 000 caractères : la fin se cherche aussi.
    await poserFil(s.id, [client('d1', `${'y'.repeat(2900)} introuvable`)], '1 minute');
    expect((await seancesA.historique(t, u, 50, true))[0]!.textes[0]!.texte.endsWith('introuvable')).toBe(true);
  });

  it('🔴 rouvrir ferme l’ouverte et rouvre la cible ; deux rouvertures simultanées laissent une seule séance ouverte', async () => {
    const { t, u, u2 } = await espace('itest-csm-rouvrir');
    const a = await seancesA.ouvrirOuReprendre(t, u);
    await seancesA.fermer(t, u, a.id);
    const b = await seancesA.ouvrirOuReprendre(t, u);
    await seancesA.fermer(t, u, b.id);
    const c = await seancesA.ouvrirOuReprendre(t, u);
    await poolA.query(`update csm_seances set maj_le = now() - interval '10 days' where id = $1`, [a.id]);
    const avant = Date.now();

    const rouverte = await seancesA.rouvrir(t, u, a.id);
    expect(rouverte?.id).toBe(a.id);
    expect(rouverte?.ouverte).toBe(true);
    expect((await seancesA.lire(t, u, c.id))!.ouverte).toBe(false);
    const maj = await poolA.query<{ maj_le: Date }>(`select maj_le from csm_seances where id = $1`, [a.id]);
    expect(maj.rows[0]!.maj_le.getTime()).toBeGreaterThan(avant - 5_000);
    // Rouvrir celle qui est déjà ouverte la rend telle quelle.
    expect((await seancesA.rouvrir(t, u, a.id))?.ouverte).toBe(true);

    // Un double clic sur deux séances : aucune erreur, une seule ouverte à la fin.
    await Promise.all([seancesA.rouvrir(t, u, b.id), seancesB.rouvrir(t, u, c.id)]);
    const ouvertes = await poolA.query<{ n: string }>(`select count(*) as n from csm_seances where tenant_id = $1 and user_id = $2 and ouverte`, [t, u]);
    expect(Number(ouvertes.rows[0]!.n)).toBe(1);

    // La séance d'un autre admin, ou d'un autre espace, ne se rouvre pas et ne ferme rien.
    const ouverteAvant = (await seancesA.ouvrirOuReprendre(t, u)).id;
    expect(await seancesA.rouvrir(t, u2, a.id)).toBeNull();
    const autre = await espace('itest-csm-rouvrir-autre');
    expect(await seancesA.rouvrir(autre.t, u, a.id)).toBeNull();
    expect((await seancesA.lire(t, u, ouverteAvant))!.ouverte).toBe(true);

    // Un fil illisible (une image d'avant un rôle neuf) : rien n'est enregistré, l'ouverte le reste.
    const fermee = [a, b, c].find((x) => x.id !== ouverteAvant)!;
    await poolA.query(`update csm_seances set fil = '[{"id":"x","role":"inconnu"}]'::jsonb where id = $1`, [fermee.id]);
    await expect(seancesA.rouvrir(t, u, fermee.id)).rejects.toThrow(/illisible/);
    expect((await seancesA.lire(t, u, ouverteAvant))!.ouverte).toBe(true);
    const relue = await poolA.query<{ ouverte: boolean }>(`select ouverte from csm_seances where id = $1`, [fermee.id]);
    expect(relue.rows[0]!.ouverte).toBe(false);
  });

  it('🔴 rouverte en plein travail, elle attend la personne, et le pas encore en vol n’écrit plus ; déjà ouverte, rien ne bouge', async () => {
    const { t, u } = await espace('itest-csm-pause');
    const s = await seancesA.ouvrirOuReprendre(t, u);
    await poserFil(s.id, [client('c1', 'Crée mon agent')], '1 minute');
    const jeton = (await seancesA.prendreBail(t, u, s.id, 150))!;
    // Déjà ouverte (un autre onglet) : son travail continue, le bail reste.
    expect((await seancesA.rouvrir(t, u, s.id))!.fil).toHaveLength(1);
    expect(await seancesA.ecrire(t, s.id, jeton, { fil: [client('c1', 'Crée mon agent')] as never }, 150)).toBe(true);
    // Fermée pendant le pas, puis rouverte avant sa fin : le pas en vol ne peut plus effacer la pause.
    await seancesA.fermer(t, u, s.id);
    const rouverte = (await seancesA.rouvrir(t, u, s.id))!;
    expect(rouverte.fil.map((e) => e.role)).toEqual(['client', 'csm']);
    expect(suiteDue(rouverte.fil)).toBe(false);
    expect(await seancesA.ecrire(t, s.id, jeton, { fil: [] }, 150)).toBe(false);
    expect((await seancesA.lire(t, u, s.id))!.fil).toHaveLength(2);
    expect(await seancesA.prendreBail(t, u, s.id, 60)).not.toBeNull();
  });

  it('🔴 vingt réservations simultanées à un micro-euro du plafond : une seule passe ; un plafond nul ne réserve rien', async () => {
    const { t } = await espace('itest-csm-enveloppe');
    const PLAFOND = 10_000_000;
    await enveloppesA.ajouter(t, PLAFOND - 1);
    const issues = await Promise.all(Array.from({ length: 20 }, (_, i) =>
      (i % 2 === 0 ? enveloppesA : enveloppesB).reserver(t, 500_000, PLAFOND)));
    expect(issues.filter(Boolean)).toHaveLength(1);
    expect(await enveloppesB.depense(t)).toBe(PLAFOND - 1 + 500_000);
    await enveloppesA.ajouter(t, -50_000_000);
    expect(await enveloppesA.depense(t)).toBe(0);
    const { t: t2 } = await espace('itest-csm-enveloppe-nulle');
    expect(await enveloppesA.reserver(t2, 500_000, 0)).toBe(false);
    expect(await enveloppesA.depense(t2)).toBe(0);
    expect(await enveloppesA.reserver(t2, 500_000, PLAFOND)).toBe(true);
  });
});
