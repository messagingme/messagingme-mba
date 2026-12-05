import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgContactStore } from '../../src/crm/contact-store.pg';
import { PgKlaviyoStore } from '../../src/klaviyo/klaviyo.pg';
import { PgSignauxKlaviyoStore } from '../../src/signaux/integration-klaviyo.pg';

const url = process.env.DATABASE_URL ?? '';

/**
 * LA REMONTÉE DES SIGNAUX VERS KLAVIYO contre un VRAI Postgres (lot C, plan `docs/superpowers/plans/2026-12-04-klaviyo-lot-c-signaux.md`,
 * migration 0344) : le réglage sur la ligne du branchement du lot B, la suspension d'UNE clé, les comptes, la règle d'identité
 * (le profil connu de la fiche, le dernier vu) et la lecture transverse des espaces actifs, sur deux espaces aux mêmes
 * identifiants Klaviyo (aucune fuite).
 *
 * ⚠️ Jamais joué en local contre `DATABASE_URL` (l'ancienne production) : joué par le job `integration`, ou sur le banc PGlite.
 */
describe.skipIf(!url)('la remontée des signaux vers Klaviyo (Postgres)', () => {
  let pool: Pool;
  let klaviyo: PgKlaviyoStore;
  let signaux: PgSignauxKlaviyoStore;
  const espaces: string[] = [];

  /** Un espace Business (la remontée vit en Pro et au-delà) ; `{ free: true }` : un espace de l'offre de base. */
  const espace = async (o: { free?: boolean } = {}): Promise<string> => {
    const t = (await pool.query<{ id: string }>(`insert into tenants (name) values ($1) returning id`, [`itest-klaviyo-signaux-${randomUUID()}`])).rows[0]!.id;
    espaces.push(t);
    if (!o.free) await pool.query(`update tenants set offre_business = true where id = $1`, [t]);
    return t;
  };
  const fiche = async (t: string, tel: string): Promise<string> =>
    (await pool.query<{ id: string }>(`insert into contacts (tenant_id, phone_e164) values ($1, $2) returning id`, [t, tel])).rows[0]!.id;
  const relier = async (t: string, profil: string, contact: string, vu: string): Promise<void> => {
    await pool.query(`insert into klaviyo_profils (tenant_id, profile_id, contact_id, vu_le) values ($1, $2, $3, $4)`, [t, profil, contact, vu]);
  };

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 2 });
    klaviyo = new PgKlaviyoStore(pool, new PgContactStore(pool));
    signaux = new PgSignauxKlaviyoStore(pool);
  });

  afterAll(async () => {
    if (espaces.length > 0) await pool.query(`delete from tenants where id = any($1::uuid[])`, [espaces]);
    await pool.end();
  });

  it('🔴 0344 : au branchement, la remontée est éteinte, sans refus ni compte ; sans branchement, rien ne se règle', async () => {
    const t = await espace();
    expect(await signaux.reglage(t)).toBeNull();
    expect(await signaux.regler(t, { actifs: true, resume: true })).toBe(false);
    await klaviyo.brancher(t, 'chiffree:pk_a');
    expect((await klaviyo.etat(t))?.signaux).toEqual({
      actifs: false, resume: false, refus: null, refusLe: null, envoyes: 0, envoyesLe: null, sansProfil: 0, sansProfilLe: null,
    });
    expect(await signaux.reglage(t)).toEqual({ cleChiffree: 'chiffree:pk_a', actifs: false, resume: false, refus: null });
    expect((await signaux.espacesActifs()).has(t)).toBe(false);
  });

  it('🔴 l’interrupteur fait entrer l’espace dans les espaces actifs ; éteint, il en sort ; jamais celui d’un autre espace', async () => {
    const [a, b] = [await espace(), await espace()];
    await klaviyo.brancher(a, 'chiffree:pk_a');
    await klaviyo.brancher(b, 'chiffree:pk_b');
    expect(await signaux.regler(a, { actifs: true, resume: true })).toBe(true);
    expect(await signaux.reglage(a)).toMatchObject({ actifs: true, resume: true });
    expect(await signaux.reglage(b)).toMatchObject({ actifs: false, resume: false });
    const actifs = await signaux.espacesActifs();
    expect(actifs.has(a)).toBe(true);
    expect(actifs.has(b)).toBe(false);
    await signaux.regler(a, { actifs: false, resume: true });
    expect((await signaux.espacesActifs()).has(a)).toBe(false);
  });

  it('🔴 une suspension ne vise que LA clé refusée ; elle sort l’espace des actifs ; une clé neuve la lève, l’interrupteur reste', async () => {
    const t = await espace();
    await klaviyo.brancher(t, 'chiffree:pk_a');
    await signaux.regler(t, { actifs: true, resume: false });
    // Une clé collée entre la lecture du réglage et le refus : la suspension de l'ancienne ne la touche pas.
    await signaux.suspendre(t, 'cle', 'chiffree:pk_ancienne');
    expect((await signaux.reglage(t))?.refus).toBeNull();
    await signaux.suspendre(t, 'droits', 'chiffree:pk_a');
    const e = await klaviyo.etat(t);
    expect(e?.signaux).toMatchObject({ refus: 'droits', actifs: true });
    expect(e?.signaux.refusLe).toBeInstanceOf(Date);
    // Un second refus ne réécrit ni la cause ni la date.
    await signaux.suspendre(t, 'cle', 'chiffree:pk_a');
    expect((await klaviyo.etat(t))?.signaux).toMatchObject({ refus: 'droits', refusLe: e?.signaux.refusLe });
    expect((await signaux.espacesActifs()).has(t)).toBe(false);
    // La synchronisation des segments (lot B) n'est pas touchée.
    expect((await klaviyo.etat(t))?.etat).toBe('branchee');
    await klaviyo.brancher(t, 'chiffree:pk_neuve');
    expect(await signaux.reglage(t)).toEqual({ cleChiffree: 'chiffree:pk_neuve', actifs: true, resume: false, refus: null });
    expect((await signaux.espacesActifs()).has(t)).toBe(true);
  });

  it('les comptes s’additionnent ; une date ne bouge qu’avec son compte ; jamais ceux d’un autre espace', async () => {
    const [a, b] = [await espace(), await espace()];
    await klaviyo.brancher(a, 'chiffree:pk_a');
    await klaviyo.brancher(b, 'chiffree:pk_b');
    await signaux.noter(a, { envoyes: 3, sansProfil: 0 });
    let s = (await klaviyo.etat(a))!.signaux;
    expect(s).toMatchObject({ envoyes: 3, sansProfil: 0, sansProfilLe: null });
    expect(s.envoyesLe).toBeInstanceOf(Date);
    await signaux.noter(a, { envoyes: 0, sansProfil: 2 });
    await signaux.noter(a, { envoyes: 4, sansProfil: 1 });
    s = (await klaviyo.etat(a))!.signaux;
    expect(s).toMatchObject({ envoyes: 7, sansProfil: 3 });
    expect(s.sansProfilLe).toBeInstanceOf(Date);
    expect((await klaviyo.etat(b))!.signaux).toMatchObject({ envoyes: 0, sansProfil: 0, envoyesLe: null, sansProfilLe: null });
  });

  it('🔴 la règle d’identité : le profil connu de la fiche, le dernier vu ; aucun pour une fiche sans lien ; jamais celui d’un autre espace', async () => {
    const [a, b] = [await espace(), await espace()];
    const fa = await fiche(a, '+33611110001');
    const sansLien = await fiche(a, '+33611110002');
    const fb = await fiche(b, '+33611110001');
    await relier(a, 'PROFILANCIEN', fa, '2026-12-01T10:00:00Z');
    await relier(a, 'PROFILRECENT', fa, '2026-12-03T10:00:00Z');
    // Le même identifiant Klaviyo dans l'autre espace, sur une autre fiche.
    await relier(b, 'PROFILRECENT', fb, '2026-12-04T10:00:00Z');
    expect(await signaux.profilDeLaFiche(a, fa)).toBe('PROFILRECENT');
    expect(await signaux.profilDeLaFiche(a, sansLien)).toBeNull();
    expect(await signaux.profilDeLaFiche(a, fb)).toBeNull();
    expect(await signaux.profilDeLaFiche(b, fa)).toBeNull();
  });

  it('🔴 un espace retombé en Free ne pousse plus, interrupteur allumé ou non : la carte n’y est plus pour l’éteindre', async () => {
    const t = await espace();
    await klaviyo.brancher(t, 'chiffree:pk_a');
    await signaux.regler(t, { actifs: true, resume: true });
    expect((await signaux.espacesActifs()).has(t)).toBe(true);
    await pool.query(`update tenants set offre_business = false where id = $1`, [t]);
    expect((await signaux.espacesActifs()).has(t)).toBe(false);
    expect(await signaux.reglage(t)).toMatchObject({ actifs: false, resume: true });
    const free = await espace({ free: true });
    await klaviyo.brancher(free, 'chiffree:pk_f');
    await signaux.regler(free, { actifs: true, resume: false });
    expect((await signaux.espacesActifs()).has(free)).toBe(false);
  });

  it('🔴 0344 : une cause de refus sans sa date (ou l’inverse) est refusée par la base', async () => {
    const t = await espace();
    await klaviyo.brancher(t, 'chiffree:pk_a');
    await expect(pool.query(`update integration_klaviyo set signaux_refus = 'cle' where tenant_id = $1`, [t]))
      .rejects.toMatchObject({ code: '23514', constraint: 'integration_klaviyo_signaux_refus_ensemble' });
    await expect(pool.query(`update integration_klaviyo set signaux_refus_le = now() where tenant_id = $1`, [t]))
      .rejects.toMatchObject({ code: '23514' });
  });

  it('🔴 un geste sur la remontée ne touche pas le pouls de la synchronisation des segments (maj_le)', async () => {
    const t = await espace();
    await klaviyo.brancher(t, 'chiffree:pk_a');
    await pool.query(`update integration_klaviyo set maj_le = '2026-12-01T00:00:00Z' where tenant_id = $1`, [t]);
    await signaux.regler(t, { actifs: true, resume: false });
    await signaux.suspendre(t, 'droits', 'chiffree:pk_a');
    await signaux.noter(t, { envoyes: 2, sansProfil: 1 });
    expect((await klaviyo.etat(t))?.majLe.toISOString()).toBe('2026-12-01T00:00:00.000Z');
  });

  it('🔴 le débranchement emporte le réglage : plus de réglage, plus dans les espaces actifs', async () => {
    const t = await espace();
    await klaviyo.brancher(t, 'chiffree:pk_a');
    await signaux.regler(t, { actifs: true, resume: true });
    expect((await signaux.espacesActifs()).has(t)).toBe(true);
    expect(await klaviyo.debrancher(t)).toBe(true);
    expect(await signaux.reglage(t)).toBeNull();
    expect((await signaux.espacesActifs()).has(t)).toBe(false);
  });
});
