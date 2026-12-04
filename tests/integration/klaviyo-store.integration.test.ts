import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgContactStore, type ContactFilters } from '../../src/crm/contact-store.pg';
import { FiltreContactInvalide } from '../../src/crm/contact-filters';
import { CLES_SEGMENT, filtreSegment } from '../../web/lib/partage/segments';
import { PgKlaviyoStore } from '../../src/klaviyo/klaviyo.pg';
import {
  CLE_REFUSEE, PASSAGE_KLAVIYO_MS, SANS_ATTESTATION, TEXTE_ATTESTATION_KLAVIYO, cablerSynchroKlaviyo, suivreSegmentsKlaviyo,
  synchroniserKlaviyo, traiterKlaviyo, type DepsSynchroKlaviyo, type JobKlaviyo,
} from '../../src/klaviyo/synchro';
import { fauxKlaviyo, type FauxKlaviyo, type SegmentSimule } from '../klaviyo-faux';

const url = process.env.DATABASE_URL ?? '';

/**
 * LA SYNCHRONISATION DES SEGMENTS KLAVIYO contre un VRAI Postgres (lot B, livraison B1, tâches 3 et 4) : le magasin
 * (`src/klaviyo/klaviyo.pg.ts`) et le job (`src/klaviyo/synchro.ts`) câblés comme en production (`cablerSynchroKlaviyo`,
 * le vrai `PgContactStore`), devant un compte Klaviyo simulé (`tests/klaviyo-faux.ts`) lu par le vrai client. Ce qu'aucun
 * faux de magasin ne prouve : les fiches nées consentantes par le chemin de l'import, la fiche existante reliée sans être
 * touchée, 🔴 les membres remplacés à la FIN d'une lecture complète et jamais avant, la clé refusée en pleine lecture, le
 * même mobile sur deux profils, le segment supprimé, la limite de l'offre, le numéro effacé jamais recréé, la purge, le
 * débranchement et le bail, sur deux espaces aux mêmes identifiants (aucune fuite).
 *
 * ⚠️ Jamais joué en local contre `DATABASE_URL` (l'ancienne production) : joué par le job `integration`, ou sur le banc
 * PGlite.
 */
describe.skipIf(!url)('la synchronisation des segments Klaviyo (Postgres)', () => {
  let pool: Pool;
  let contacts: PgContactStore;
  let magasin: PgKlaviyoStore;
  /** La limite de contacts de l'offre, que chaque test règle ; `null` : sans limite. */
  let limite: number | null = null;
  const espaces: string[] = [];

  interface Monte { t: string; faux: FauxKlaviyo; deps: DepsSynchroKlaviyo; jobs: JobKlaviyo[] }

  /** Un espace branché et attesté, dont le compte Klaviyo est `segments`. */
  const monter = async (segments: SegmentSimule[], o: { horloge?: () => number } = {}): Promise<Monte> => {
    const t = (await pool.query<{ id: string }>(`insert into tenants (name) values ($1) returning id`, [`itest-klaviyo-${randomUUID()}`])).rows[0]!.id;
    espaces.push(t);
    const faux = fauxKlaviyo(segments);
    const jobs: JobKlaviyo[] = [];
    const deps: DepsSynchroKlaviyo = {
      ...cablerSynchroKlaviyo({
        pool, magasin, contacts, http: faux, chiffrer: (c) => `chiffree:${c}`, dechiffrer: (c) => c.replace(/^chiffree:/, ''),
        enfiler: async (job) => { jobs.push(job); },
      }),
      retry: { maxRetries: 0, sleep: async () => undefined },
      ...(o.horloge ? { maintenant: o.horloge } : {}),
    };
    await magasin.attester(t, { coche: true, texte: TEXTE_ATTESTATION_KLAVIYO.fr, par: null, origine: 'console' });
    await magasin.brancher(t, 'chiffree:pk_essai');
    return { t, faux, deps, jobs };
  };
  /** Joue les jobs enfilés, jusqu'au dernier. */
  const jouer = async (m: Monte): Promise<void> => {
    for (let i = 0; i < 20 && m.jobs.length > 0; i += 1) await traiterKlaviyo(m.deps, m.jobs.shift());
    expect(m.jobs).toHaveLength(0);
  };
  /** Une synchronisation complète. L'horloge de la base avance d'abord, comme entre deux vraies. */
  const synchroniser = async (m: Monte): Promise<void> => {
    await new Promise((r) => setTimeout(r, 5));
    const s = await synchroniserKlaviyo(m.deps, m.t);
    expect(s.ok).toBe(true);
    await jouer(m);
  };
  const suivre = async (m: Monte, ids: string[]): Promise<void> => {
    await new Promise((r) => setTimeout(r, 5));
    const s = await suivreSegmentsKlaviyo(m.deps, m.t, ids);
    expect(s.ok).toBe(true);
    await jouer(m);
  };
  const fiche = async (t: string, tel: string): Promise<string> =>
    (await pool.query<{ id: string }>(`insert into contacts (tenant_id, phone_e164) values ($1, $2) returning id`, [t, tel])).rows[0]!.id;
  const membres = async (t: string, segment: string): Promise<string[]> => (await pool.query<{ phone_e164: string }>(
    `select c.phone_e164 from klaviyo_segment_membres m join contacts c on c.id = m.contact_id
      where m.tenant_id = $1 and m.segment_id = $2 order by c.phone_e164`, [t, segment])).rows.map((r) => r.phone_e164);
  const segment = async (t: string, id: string) => (await magasin.segments(t)).find((s) => s.segmentId === id);

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 2 });
    contacts = new PgContactStore(pool, undefined, async () => (limite === null ? null : { max: limite, offre: 'pro' }));
    magasin = new PgKlaviyoStore(pool, contacts);
  });

  afterAll(async () => {
    if (espaces.length > 0) await pool.query(`delete from tenants where id = any($1::uuid[])`, [espaces]);
    await pool.end();
  });

  it('🔴 la liste d’abord ; suivi, un segment se lit : fiches nées consentantes, sans mobile compté, fiche existante reliée sans être touchée', async () => {
    const m = await monter([
      { id: 'Paniers', nom: 'Paniers abandonnés', pages: [
        [{ id: 'P1', tel: '+33600000001', prenom: 'Léa', nom: 'Martin' }, { id: 'P2', tel: null }, { id: 'P3', tel: '+33140000000' }],
        [{ id: 'P4', tel: '+33600000002' }, { id: 'P5', tel: '+33600000003' }],
      ] },
      { id: 'Vip', nom: 'VIP', pages: [[{ id: 'P9', tel: '+33600000009' }]] },
    ]);
    const existante = await fiche(m.t, '+33600000003');
    // Avant toute lecture, aucun segment n'est connu de l'espace : le choix est refusé.
    const avant = await suivreSegmentsKlaviyo(m.deps, m.t, ['Paniers']);
    expect(avant.ok).toBe(false);

    await synchroniser(m);
    expect((await magasin.segments(m.t)).map((s) => [s.segmentId, s.suivi])).toEqual([['Paniers', false], ['Vip', false]]);
    expect(m.faux.appels.every((u) => !u.includes('/profiles/'))).toBe(true);

    await suivre(m, ['Paniers']);
    expect(await segment(m.t, 'Paniers')).toMatchObject({ suivi: true, partiel: false, membres: 5, fiches: 3, sansMobile: 2, horsLimite: 0 });
    expect((await segment(m.t, 'Paniers'))?.luLe).toBeInstanceOf(Date);
    expect(await membres(m.t, 'Paniers')).toEqual(['+33600000001', '+33600000002', '+33600000003']);
    expect(await membres(m.t, 'Vip')).toEqual([]);

    const lignes = (await pool.query<{ phone_e164: string; profile_name: string | null; opt_in_status: string; opt_in_source: string | null; tags: string[] }>(
      `select phone_e164, profile_name, opt_in_status, opt_in_source, tags from contacts where tenant_id = $1 order by phone_e164`, [m.t])).rows;
    expect(lignes.find((l) => l.phone_e164 === '+33600000001')).toMatchObject({ profile_name: 'Léa Martin', opt_in_status: 'opted_in', tags: ['Klaviyo'] });
    expect(lignes.find((l) => l.phone_e164 === '+33600000001')?.opt_in_source).toMatch(/^synchronisation Klaviyo, attestation du \d{4}-\d{2}-\d{2}$/);
    // 🔴 La fiche qui existait est reliée, jamais touchée : ni son accord, ni ses étiquettes.
    expect(lignes.find((l) => l.phone_e164 === '+33600000003')).toMatchObject({ opt_in_status: 'unknown', tags: [] });
    expect(lignes.map((l) => l.phone_e164)).toEqual(['+33600000001', '+33600000002', '+33600000003']);

    const profils = (await pool.query<{ profile_id: string; contact_id: string }>(
      `select profile_id, contact_id from klaviyo_profils where tenant_id = $1 order by profile_id`, [m.t])).rows;
    expect(profils.map((p) => p.profile_id)).toEqual(['P1', 'P4', 'P5']);
    expect(profils.find((p) => p.profile_id === 'P5')?.contact_id).toBe(existante);
    expect(await magasin.etat(m.t)).toMatchObject({ issue: 'lue', profilsLus: 5, fichesCreees: 2, enCoursDepuis: null });
  });

  it('🔴 un segment lu en deux passages (budget épuisé) : l’ancienne cible reste jusqu’à la dernière page, puis elle est remplacée', async () => {
    let maintenant = 0;
    const m = await monter([{ id: 'Long', nom: 'Long', pages: [[{ id: 'X', tel: '+33600000010' }]] }], {
      horloge: () => { maintenant += Math.ceil(PASSAGE_KLAVIYO_MS / 3); return maintenant; },
    });
    await synchroniser(m);
    await suivre(m, ['Long']);
    expect(await membres(m.t, 'Long')).toEqual(['+33600000010']);

    m.faux.compte.segments[0]!.pages = [[{ id: 'A', tel: '+33600000011' }], [{ id: 'B', tel: '+33600000012' }], [{ id: 'C', tel: '+33600000013' }]];
    await new Promise((r) => setTimeout(r, 5));
    expect((await synchroniserKlaviyo(m.deps, m.t)).ok).toBe(true);
    await traiterKlaviyo(m.deps, m.jobs.shift());
    // Le premier passage a lu deux pages sur trois, puis s'est réenfilé : X est encore membre, la lecture est en cours.
    expect(m.jobs).toHaveLength(1);
    expect(await membres(m.t, 'Long')).toEqual(['+33600000010', '+33600000011', '+33600000012']);
    expect(await segment(m.t, 'Long')).toMatchObject({ partiel: true, membres: 1 });
    await jouer(m);
    expect(await membres(m.t, 'Long')).toEqual(['+33600000011', '+33600000012', '+33600000013']);
    expect(await segment(m.t, 'Long')).toMatchObject({ partiel: false, membres: 3, fiches: 3 });
  });

  it('🔴 la clé révoquée en pleine lecture : clé refusée, segment partiel, membres d’avant gardés, rien d’effacé ; ni la relecture quotidienne ni « maintenant » ne relancent', async () => {
    const m = await monter([{ id: 'Seg', nom: 'Seg', pages: [[{ id: 'A', tel: '+33600000021' }], [{ id: 'B', tel: '+33600000022' }]] }]);
    await synchroniser(m);
    await suivre(m, ['Seg']);
    expect(await membres(m.t, 'Seg')).toEqual(['+33600000021', '+33600000022']);

    m.faux.compte.segments[0]!.pages = [[{ id: 'A', tel: '+33600000021' }], [{ id: 'C', tel: '+33600000023' }]];
    m.faux.refuser(401, { segmentId: 'Seg', curseur: 'p1' });
    await synchroniser(m);
    expect(await magasin.etat(m.t)).toMatchObject({ etat: 'cle_refusee', issue: 'cle_refusee', message: CLE_REFUSEE });
    expect(await segment(m.t, 'Seg')).toMatchObject({ partiel: true, membres: 2, fiches: 2 });
    expect(await membres(m.t, 'Seg')).toEqual(['+33600000021', '+33600000022']);

    expect(await synchroniserKlaviyo(m.deps, m.t)).toMatchObject({ ok: false, statut: 409, message: CLE_REFUSEE });
    await pool.query(`update tenants set offre_business = true where id = $1`, [m.t]);
    try {
      await pool.query(`update integration_klaviyo set demandee_le = now() - interval '25 hours' where tenant_id = $1`, [m.t]);
      expect((await magasin.dues(200)).map((d) => d.tenantId)).not.toContain(m.t);
      // Une clé neuve lève le refus : la relecture quotidienne reprend l'espace.
      await magasin.brancher(m.t, 'chiffree:pk_neuve');
      expect((await magasin.dues(200)).map((d) => d.tenantId)).toContain(m.t);
    } finally {
      await pool.query(`update tenants set offre_business = false where id = $1`, [m.t]);
    }
  });

  it('🔴 une panne de Klaviyo en pleine lecture : issue erreur, segment partiel, membres d’avant gardés, la clé reste acceptée', async () => {
    const m = await monter([{ id: 'Panne', nom: 'Panne', pages: [[{ id: 'X', tel: '+33600000101' }], [{ id: 'Y', tel: '+33600000102' }]] }]);
    await synchroniser(m);
    await suivre(m, ['Panne']);
    m.faux.compte.segments[0]!.pages = [[{ id: 'X', tel: '+33600000101' }], [{ id: 'Z', tel: '+33600000103' }]];
    m.faux.refuser(500, { segmentId: 'Panne', curseur: 'p1' });
    await synchroniser(m);
    expect(await magasin.etat(m.t)).toMatchObject({ etat: 'branchee', issue: 'erreur' });
    expect((await magasin.etat(m.t))?.message).toMatch(/statut 500/);
    expect(await segment(m.t, 'Panne')).toMatchObject({ partiel: true, membres: 2 });
    // La marque elle-même, en base : la vue la déduit aussi d'une lecture en cours, que la synchronisation suivante efface.
    expect((await pool.query(`select partiel from klaviyo_segments where tenant_id = $1 and segment_id = 'Panne'`, [m.t])).rows[0]?.partiel).toBe(true);
    expect(await membres(m.t, 'Panne')).toEqual(['+33600000101', '+33600000102']);
    // La suivante reprend la lecture de zéro et la termine.
    await synchroniser(m);
    expect(await membres(m.t, 'Panne')).toEqual(['+33600000101', '+33600000103']);
    expect(await segment(m.t, 'Panne')).toMatchObject({ partiel: false });
  });

  it('un segment introuvable (404) est sauté, ses membres gardés ; les autres se lisent et la synchronisation aboutit', async () => {
    const m = await monter([
      { id: 'Absent', nom: 'Absent', pages: [[{ id: 'A1', tel: '+33600000111' }]] },
      { id: 'Present', nom: 'Présent', pages: [[{ id: 'P1', tel: '+33600000112' }]] },
    ]);
    await synchroniser(m);
    await suivre(m, ['Absent', 'Present']);
    m.faux.compte.segments[1]!.pages = [[{ id: 'P1', tel: '+33600000112' }, { id: 'P2', tel: '+33600000113' }]];
    m.faux.refuser(404, { segmentId: 'Absent' });
    await synchroniser(m);
    expect(await magasin.etat(m.t)).toMatchObject({ issue: 'lue' });
    expect(await membres(m.t, 'Absent')).toEqual(['+33600000111']);
    expect(await membres(m.t, 'Present')).toEqual(['+33600000112', '+33600000113']);
  });

  it('🔴 le même mobile sur deux profils : une fiche, deux liens de profil ; le segment compte deux profils et une fiche', async () => {
    const m = await monter([{ id: 'Double', nom: 'Double', pages: [[{ id: 'Q1', tel: '+33600000031' }, { id: 'Q2', tel: '+33600000031' }]] }]);
    await synchroniser(m);
    await suivre(m, ['Double']);
    expect(await segment(m.t, 'Double')).toMatchObject({ membres: 2, fiches: 1 });
    const liens = (await pool.query<{ contact_id: string }>(`select contact_id from klaviyo_profils where tenant_id = $1`, [m.t])).rows;
    expect(liens).toHaveLength(2);
    expect(new Set(liens.map((l) => l.contact_id)).size).toBe(1);
    expect(await magasin.etat(m.t)).toMatchObject({ fichesCreees: 1 });
  });

  it('🔴 un segment supprimé chez Klaviyo : marqué disparu à la relecture de la liste, ses membres partent, le suivre de nouveau est refusé', async () => {
    const m = await monter([
      { id: 'Garde', nom: 'Gardé', pages: [[{ id: 'G1', tel: '+33600000041' }]] },
      { id: 'Parti', nom: 'Parti', pages: [[{ id: 'G2', tel: '+33600000042' }]] },
    ]);
    await synchroniser(m);
    await suivre(m, ['Garde', 'Parti']);
    expect(await membres(m.t, 'Parti')).toEqual(['+33600000042']);
    m.faux.compte.segments = m.faux.compte.segments.filter((s) => s.id !== 'Parti');
    await synchroniser(m);
    expect(await segment(m.t, 'Parti')).toMatchObject({ absent: true, membres: 0, fiches: 0 });
    expect(await membres(m.t, 'Parti')).toEqual([]);
    expect(await membres(m.t, 'Garde')).toEqual(['+33600000041']);
    expect(await suivreSegmentsKlaviyo(m.deps, m.t, ['Garde', 'Parti'])).toMatchObject({ ok: false, statut: 409 });
  });

  it('🔴 la limite de contacts atteinte : les profils en trop comptés, aucune fiche au-delà, les fiches existantes restent membres', async () => {
    const m = await monter([{ id: 'Plein', nom: 'Plein', pages: [[
      { id: 'E', tel: '+33600000050' }, { id: 'N1', tel: '+33600000051' }, { id: 'N2', tel: '+33600000052' }, { id: 'N3', tel: '+33600000053' },
    ]] }]);
    await fiche(m.t, '+33600000050');
    limite = 2;
    try {
      await synchroniser(m);
      await suivre(m, ['Plein']);
    } finally {
      limite = null;
    }
    expect(await membres(m.t, 'Plein')).toEqual(['+33600000050', '+33600000051']);
    expect(await segment(m.t, 'Plein')).toMatchObject({ membres: 4, fiches: 2, horsLimite: 2 });
    expect(Number((await pool.query(`select count(*) from contacts where tenant_id = $1`, [m.t])).rows[0].count)).toBe(2);
  });

  it('🔴 un numéro effacé de l’espace n’est jamais recréé ; la purge d’une fiche emporte ses appartenances et le lien de son profil', async () => {
    const m = await monter([{ id: 'Rgpd', nom: 'RGPD', pages: [[{ id: 'R1', tel: '+33600000061' }, { id: 'R2', tel: '+33600000062' }]] }]);
    await synchroniser(m);
    await suivre(m, ['Rgpd']);
    const r1 = (await pool.query<{ id: string }>(`select id from contacts where tenant_id = $1 and phone_e164 = '+33600000061'`, [m.t])).rows[0]!.id;
    await contacts.purgeMany(m.t, [r1]);
    expect(await membres(m.t, 'Rgpd')).toEqual(['+33600000062']);
    expect((await pool.query(`select 1 from klaviyo_profils where tenant_id = $1 and contact_id = $2`, [m.t, r1])).rowCount).toBe(0);

    await synchroniser(m);
    expect(await membres(m.t, 'Rgpd')).toEqual(['+33600000062']);
    expect((await pool.query(`select 1 from contacts where tenant_id = $1 and phone_e164 = '+33600000061'`, [m.t])).rowCount).toBe(0);
    expect(await segment(m.t, 'Rgpd')).toMatchObject({ membres: 2, fiches: 1, sansMobile: 0, horsLimite: 0 });
  });

  it('🔴 sans attestation en vigueur, rien n’est lu chez Klaviyo', async () => {
    const m = await monter([{ id: 'Seg', nom: 'Seg', pages: [[{ id: 'A', tel: '+33600000071' }]] }]);
    await magasin.attester(m.t, { coche: false, texte: TEXTE_ATTESTATION_KLAVIYO.fr, par: null, origine: 'console' });
    await synchroniser(m);
    expect(await magasin.etat(m.t)).toMatchObject({ issue: 'sans_attestation', message: SANS_ATTESTATION });
    expect(m.faux.appels).toEqual([]);
  });

  it('🔴 le débranchement emporte la clé, les segments, les membres et les profils de l’espace, jamais ceux d’un autre aux mêmes identifiants', async () => {
    const compte = (): SegmentSimule[] => [{ id: 'Commun', nom: 'Commun', pages: [[{ id: 'C1', tel: '+33600000081' }]] }];
    const a = await monter(compte());
    const b = await monter(compte());
    for (const m of [a, b]) { await synchroniser(m); await suivre(m, ['Commun']); }
    expect(await membres(a.t, 'Commun')).toEqual(['+33600000081']);

    expect(await magasin.debrancher(a.t)).toBe(true);
    expect(await magasin.etat(a.t)).toBeNull();
    expect(await magasin.cleChiffree(a.t)).toBeNull();
    for (const table of ['klaviyo_segments', 'klaviyo_segment_membres', 'klaviyo_profils']) {
      expect((await pool.query(`select 1 from ${table} where tenant_id = $1`, [a.t])).rowCount, table).toBe(0);
    }
    expect((await magasin.attestation(a.t))?.coche).toBe(true);
    expect(await membres(b.t, 'Commun')).toEqual(['+33600000081']);
    expect((await pool.query(`select 1 from klaviyo_profils where tenant_id = $1`, [b.t])).rowCount).toBe(1);
    expect(await magasin.debrancher(a.t)).toBe(false);
  });

  it('🔴 le critère « segment Klaviyo » : appliqué une fois lu, dans tous ou l’un d’eux ; refusé non suivi ou pas lu ; jamais un autre espace', async () => {
    const compte = (): SegmentSimule[] => [
      { id: 'Vip', nom: 'VIP', pages: [[{ id: 'V1', tel: '+33600000201' }, { id: 'V2', tel: '+33600000202' }]] },
      { id: 'Pan', nom: 'Paniers', pages: [[{ id: 'P1', tel: '+33600000202' }, { id: 'P2', tel: '+33600000203' }]] },
      { id: 'Neuf', nom: 'Neuf', pages: [[{ id: 'N1', tel: '+33600000204' }]] },
    ];
    const ici = await monter(compte());
    const ailleurs = await monter(compte());
    await synchroniser(ici);
    await suivre(ici, ['Vip', 'Pan']);
    await synchroniser(ailleurs);
    await suivre(ailleurs, ['Vip']);
    const F = (segments: string[], mode: 'toutes' | 'une' = 'toutes'): ContactFilters => ({ fieldFilters: [filtreSegment(CLES_SEGMENT.segmentKlaviyo, { segments, mode })] });
    const qui = async (t: string, f: ContactFilters): Promise<string[]> => {
      const lignes = await contacts.query(t, f, 500, 0);
      expect(await contacts.count(t, f)).toBe(lignes.length);
      return lignes.map((c) => c.phoneE164 ?? '').sort();
    };
    expect(await qui(ici.t, F(['Vip']))).toEqual(['+33600000201', '+33600000202']);
    expect(await qui(ici.t, F(['Vip', 'Pan']))).toEqual(['+33600000202']);
    expect(await qui(ici.t, F(['Vip', 'Pan'], 'une'))).toEqual(['+33600000201', '+33600000202', '+33600000203']);
    // 🔴 Refusé, jamais « personne » : un segment pas suivi, ou inconnu de l'espace.
    await expect(contacts.query(ici.t, F(['Neuf']), 500, 0)).rejects.toThrow(FiltreContactInvalide);
    await expect(contacts.count(ici.t, F(['Neuf']))).rejects.toThrow(/« Neuf » n’est pas suivi/);
    await expect(contacts.count(ici.t, F(['Inconnu']))).rejects.toThrow(/n’est pas connu de cet espace/);
    // L'autre espace, aux mêmes identifiants : ses membres à lui, et « Paniers » qu'il ne suit pas y est refusé.
    expect(await qui(ailleurs.t, F(['Vip']))).toEqual(['+33600000201', '+33600000202']);
    expect((await contacts.query(ailleurs.t, F(['Vip']), 500, 0)).every((c) => c.id !== undefined)).toBe(true);
    await expect(contacts.count(ailleurs.t, F(['Pan']))).rejects.toThrow(/« Paniers » n’est pas suivi/);
    const idsIci = new Set((await contacts.query(ici.t, F(['Vip']), 500, 0)).map((c) => c.id));
    for (const c of await contacts.query(ailleurs.t, F(['Vip']), 500, 0)) expect(idsIci.has(c.id)).toBe(false);
  });

  it('🔴 une synchronisation à la fois : un second passage ne prend pas le bail ; un bail mort se reprend, l’ancien jeton n’écrit plus rien', async () => {
    const m = await monter([{ id: 'Bail', nom: 'Bail', pages: [[{ id: 'B1', tel: '+33600000091' }]] }]);
    await synchroniser(m);
    await magasin.suivre(m.t, ['Bail']);
    expect(await magasin.demander(m.t)).toBeInstanceOf(Date);
    expect(await magasin.demander(m.t)).toBeNull();
    const premier = await magasin.prendre(m.t);
    expect(premier).not.toBeNull();
    expect(await magasin.prendre(m.t)).toBeNull();
    await pool.query(`update integration_klaviyo set bail_jusqua = now() - interval '1 second' where tenant_id = $1`, [m.t]);
    const second = await magasin.prendre(m.t);
    expect(second?.jeton).not.toBe(premier!.jeton);

    expect(await magasin.ecrireSegments(m.t, premier!.jeton, [])).toBe(false);
    expect(await magasin.prochainSegment(m.t, premier!.jeton, [])).toBe('perdu');
    expect(await magasin.ecrirePage(m.t, premier!.jeton, 'Bail', {
      apres: null, suivant: null, lus: 1, sansMobile: 0, horsLimite: 0, aCreer: [{ numero: '+33600000091', nom: null }],
      liens: [{ profileId: 'B1', numero: '+33600000091' }], source: 'essai',
    })).toBe('perdu');
    expect(await magasin.finir(m.t, premier!.jeton, 'lue', null)).toBe(false);
    expect((await pool.query(`select 1 from contacts where tenant_id = $1`, [m.t])).rowCount).toBe(0);
    expect(await magasin.finir(m.t, second!.jeton, 'erreur', 'essai')).toBe(true);
    expect(await magasin.etat(m.t)).toMatchObject({ issue: 'erreur', message: 'essai', enCoursDepuis: null, tenue: false });
  });
});
