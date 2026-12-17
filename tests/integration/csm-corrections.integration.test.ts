import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgCorrectionsSuivi } from '../../src/csm/suivi/corrections.pg';
import { PgSuivisCsm } from '../../src/csm/suivi/suivis.pg';

const url = process.env.DATABASE_URL ?? '';

/**
 * LA CORRECTION DU SUIVI APRÈS SÉANCE CONTRE UNE VRAIE BASE (CSM virtuel, lot 6, livraison 6.2, migration 0362) : la liste
 * des constats à corriger, la réclamation (une correction en cours par espace, dans son espace), la marque et la conclusion
 * sous le jeton, la reprise d'une séance coupée, les CHECK, le contrôle de la 6.1 qui ne suit pas une correction, et la
 * migration qui passe les constats d'avant à `anterieur`.
 */
describe.skipIf(!url)('la correction du suivi en base', () => {
  let pool: Pool;
  let c: PgCorrectionsSuivi;
  let t1: string;
  let t2: string;
  let admin1: string;
  let adminInactif: string;
  let admin2: string;
  const ml = { a: '', b: '', inactif: '', correction: '', voisin: '', reprise: '', anterieur: '' };
  const s = { a: '', b: '', inactif: '', voisin: '' };
  let jetonA = '';
  const H = 3600_000;
  const defauts = [{
    source: 'envoi', objet: { type: 'scenario', id: randomUUID(), nom: 'Accueil' }, quoi: 'bloc cassé', nombre: 2, reussites: 0,
    dernierLe: new Date().toISOString(),
  }];

  const miseEnLigne = async (tenant: string, acceptee: string, termineeIlYAHeures = 25): Promise<string> => (
    await pool.query<{ id: string }>(
      `insert into mises_en_ligne (tenant_id, proposee_par, libelle, recapitulatif, actions, empreinte, etat, expire_le,
                                   acceptee_par, acceptee_le, terminee_le)
       values ($1, $2, 'Publier', '[]'::jsonb, '[{"type":"publier"}]'::jsonb, 'e', 'faite', now(), $2, now(),
               now() - make_interval(secs => $3))
       returning id`,
      [tenant, acceptee, termineeIlYAHeures * 3600],
    )).rows[0]!.id;

  const suivi = async (tenant: string, miseEnLigneId: string, ilYAHeures: number, etat = 'a_corriger'): Promise<string> => (
    await pool.query<{ id: string }>(
      `insert into csm_suivis (tenant_id, mise_en_ligne_id, jalon, etat, defauts, constate_le)
       values ($1, $2, 'j1', $3, $4::jsonb, now() - make_interval(secs => $5)) returning id`,
      [tenant, miseEnLigneId, etat, JSON.stringify(etat === 'a_corriger' ? defauts : []), ilYAHeures * 3600],
    )).rows[0]!.id;

  const ligne = async (id: string) => (await pool.query<{
    etat: string; cause: string | null; correction_id: string | null; corrige_le: Date | null; jeton: string | null;
    en_correction_depuis: Date | null; tentatives: number; proposition_le: Date | null;
  }>(`select etat, cause, correction_id, corrige_le, jeton, en_correction_depuis, tentatives, proposition_le from csm_suivis where id = $1`, [id])).rows[0]!;

  const nos = (l: Array<{ tenantId: string; id: string }>) => l.filter((x) => x.tenantId === t1 || x.tenantId === t2).map((x) => x.id);

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 4 });
    c = new PgCorrectionsSuivi(pool);
    const espace = async (nom: string) => (await pool.query<{ id: string }>('insert into tenants (name) values ($1) returning id', [nom])).rows[0]!.id;
    t1 = await espace('itest-corrections-1');
    t2 = await espace('itest-corrections-2');
    const membre = async (tenant: string, inactif = false) => (await pool.query<{ id: string }>(
      `insert into users (tenant_id, email, role, disabled_at) values ($1, $2, 'admin', case when $3::boolean then now() end) returning id`,
      [tenant, `itest-corr-${randomUUID()}@exemple.test`, inactif],
    )).rows[0]!.id;
    admin1 = await membre(t1);
    adminInactif = await membre(t1, true);
    admin2 = await membre(t2);
    ml.a = await miseEnLigne(t1, admin1, 30);
    ml.b = await miseEnLigne(t1, admin1, 29);
    ml.inactif = await miseEnLigne(t1, adminInactif, 28);
    ml.correction = await miseEnLigne(t1, admin1, 25);
    ml.voisin = await miseEnLigne(t2, admin2, 27);
    s.a = await suivi(t1, ml.a, 3);
    s.b = await suivi(t1, ml.b, 2);
    s.voisin = await suivi(t2, ml.voisin, 1);
  });

  afterAll(async () => {
    await pool.query(`delete from tenants where id = any($1::uuid[])`, [[t1, t2]]);
    await pool.end();
  });

  it('les constats à corriger, les plus anciens d’abord ; un espace qui a une correction en cours est sauté', async () => {
    expect(nos(await c.aCorriger(100))).toEqual([s.a, s.b, s.voisin]);
    const r = await c.reclamer(t1, s.a);
    expect(r).toMatchObject({ id: s.a, tenantId: t1, miseEnLigneId: ml.a, jalon: 'j1', admin: admin1, defauts });
    expect(r!.termineeLe).toBeInstanceOf(Date);
    jetonA = r!.jeton;
    expect(await ligne(s.a)).toMatchObject({ etat: 'en_correction', tentatives: 1, cause: null });
    expect((await ligne(s.a)).en_correction_depuis).not.toBeNull();
    expect(nos(await c.aCorriger(100))).toEqual([s.voisin]);
  });

  it('🔴 une seule correction en cours par espace, une réclamation dans son espace seulement, une fois', async () => {
    expect(await c.reclamer(t1, s.b)).toBeNull();
    expect((await ligne(s.b)).etat).toBe('a_corriger');
    expect(await c.reclamer(t2, s.b)).toBeNull();
    expect(await c.reclamer(t1, s.a)).toBeNull();
    // L'autre espace n'est pas tenu par celui-ci.
    const v = await c.reclamer(t2, s.voisin);
    expect(v).toMatchObject({ id: s.voisin, admin: admin2 });
    expect(await c.conclure(t2, s.voisin, v!.jeton, { etat: 'sans_correction', cause: 'sans_proposition' })).toBe(true);
  });

  it('🔴 la marque et la conclusion se font sous le jeton, dans l’espace ; la correction est une mise en ligne de l’espace', async () => {
    expect(await c.marquerLaProposition(t1, s.a, randomUUID())).toBe(false);
    expect(await c.marquerLaProposition(t2, s.a, jetonA)).toBe(false);
    expect(await c.marquerLaProposition(t1, s.a, jetonA)).toBe(true);
    expect((await ligne(s.a)).proposition_le).not.toBeNull();
    expect(await c.conclure(t1, s.a, jetonA, { etat: 'corrige', correctionId: ml.voisin })).toBe(false);
    expect(await c.conclure(t2, s.a, jetonA, { etat: 'corrige', correctionId: ml.correction })).toBe(false);
    expect(await c.conclure(t1, s.a, jetonA, { etat: 'corrige', correctionId: ml.correction })).toBe(true);
    expect(await ligne(s.a)).toMatchObject({ etat: 'corrige', cause: null, correction_id: ml.correction, jeton: null, en_correction_depuis: null });
    expect((await ligne(s.a)).corrige_le).not.toBeNull();
    expect(await c.conclure(t1, s.a, jetonA, { etat: 'sans_correction', cause: 'pas' })).toBe(false);
    // L'espace est libre : le constat suivant se réclame, et finit avec sa cause.
    expect(nos(await c.aCorriger(100))).toEqual([s.b]);
    const b = await c.reclamer(t1, s.b);
    expect(await c.conclure(t1, s.b, b!.jeton, { etat: 'sans_correction', cause: 'hors_portee' })).toBe(true);
    expect(await ligne(s.b)).toMatchObject({ etat: 'sans_correction', cause: 'hors_portee', correction_id: null, corrige_le: null, jeton: null });
  });

  it('l’administrateur qui avait cliqué n’est rendu que s’il l’est encore', async () => {
    s.inactif = await suivi(t1, ml.inactif, 1);
    // L'espace du constat est libre ici : seul le filtre d'espace refuse la réclamation d'un autre.
    expect(await c.reclamer(t2, s.inactif)).toBeNull();
    expect((await ligne(s.inactif)).etat).toBe('a_corriger');
    const r = await c.reclamer(t1, s.inactif);
    expect(r).toMatchObject({ id: s.inactif, admin: null });
    expect(await c.conclure(t1, s.inactif, r!.jeton, { etat: 'sans_correction', cause: 'admin_perdu' })).toBe(true);
  });

  it('les corrections de l’espace depuis une date, et seulement elles', async () => {
    expect(await c.corrigesDepuis(t1, new Date(Date.now() - H))).toEqual([{ miseEnLigneId: ml.a, defauts }]);
    expect(await c.corrigesDepuis(t1, new Date(Date.now() + H))).toEqual([]);
    expect(await c.corrigesDepuis(t2, new Date(Date.now() - H))).toEqual([]);
  });

  it('🔴 le contrôle de la 6.1 ne suit pas une mise en ligne qui est une correction', async () => {
    const dus = (await new PgSuivisCsm(pool).aControler(new Date(), 1000)).filter((d) => d.tenantId === t1).map((d) => d.miseEnLigneId);
    expect(dus).not.toContain(ml.correction);
    const temoin = await miseEnLigne(t1, admin1, 25);
    expect((await new PgSuivisCsm(pool).aControler(new Date(), 1000)).map((d) => d.miseEnLigneId)).toContain(temoin);
  });

  it('🔴 les CHECK : une cause pour un constat sans correction et pour lui seul, de la liste ; un corrigé daté ; une correction en cours sous jeton', async () => {
    const id = await suivi(t1, await miseEnLigne(t1, admin1, 26), 1, 'sans_defaut');
    const refuse = async (set: string) => {
      await expect(pool.query(`update csm_suivis set ${set} where id = $1`, [id])).rejects.toMatchObject({ code: '23514' });
    };
    await refuse(`etat = 'sans_correction'`);
    await refuse(`etat = 'sans_correction', cause = 'inventee'`);
    await refuse(`cause = 'pas'`);
    await refuse(`etat = 'corrige'`);
    await refuse(`etat = 'en_correction'`);
    await pool.query(`update csm_suivis set etat = 'sans_correction', cause = 'deja_corrige' where id = $1`, [id]);
  });

  it('🔴 la reprise : une fois rendu à corriger, puis interrompu ; jamais rejoué après la marque ; une séance vivante n’est pas touchée', async () => {
    const enCours = async (tentatives: number, depuisMinutes: number, marque: boolean): Promise<string> => {
      const id = await suivi(t2, await miseEnLigne(t2, admin2, 26), 1);
      await pool.query(
        `update csm_suivis set etat = 'en_correction', jeton = gen_random_uuid(), tentatives = $2,
                en_correction_depuis = now() - make_interval(secs => $3), proposition_le = case when $4::boolean then now() end
          where id = $1`,
        [id, tentatives, depuisMinutes * 60, marque],
      );
      // Une seule correction en cours par espace : chaque cas se clôt avant le suivant, sauf celui qu'on reprend.
      return id;
    };
    const repris = await enCours(1, 30, false);
    expect(await c.reprendre(new Date(Date.now() - 20 * 60_000))).toBeGreaterThanOrEqual(1);
    expect(await ligne(repris)).toMatchObject({ etat: 'a_corriger', cause: null, jeton: null, en_correction_depuis: null, tentatives: 1 });

    const epuise = await enCours(2, 30, false);
    await c.reprendre(new Date(Date.now() - 20 * 60_000));
    expect(await ligne(epuise)).toMatchObject({ etat: 'sans_correction', cause: 'interrompue', jeton: null });

    const marque = await enCours(1, 30, true);
    await c.reprendre(new Date(Date.now() - 20 * 60_000));
    expect(await ligne(marque)).toMatchObject({ etat: 'sans_correction', cause: 'interrompue' });

    const vivante = await enCours(1, 5, false);
    await c.reprendre(new Date(Date.now() - 20 * 60_000));
    expect((await ligne(vivante)).etat).toBe('en_correction');
    ml.reprise = repris;
  });

  it('l’effacement de la correction laisse le constat corrigé, sans lien', async () => {
    await pool.query(`delete from mises_en_ligne where id = $1`, [ml.correction]);
    expect(await ligne(s.a)).toMatchObject({ etat: 'corrige', correction_id: null });
  });

  it('🔴 la migration passe les constats à corriger d’avant à `anterieur`, et se rejoue sans dégât', async () => {
    // Le seul constat à corriger de nos espaces est celui que la reprise a rendu.
    const sql = readFileSync(new URL('../../db/migrations/0362_csm_suivis_correction.sql', import.meta.url), 'utf8');
    await pool.query(sql);
    expect(await ligne(ml.reprise)).toMatchObject({ etat: 'sans_correction', cause: 'anterieur' });
    expect(await ligne(s.a)).toMatchObject({ etat: 'corrige' });
    expect(await ligne(s.b)).toMatchObject({ etat: 'sans_correction', cause: 'hors_portee' });
  });

  it('🔴 le constat J+1 d’une mise en ligne (6.3), dans son espace seulement, jamais celui du J+7', async () => {
    // Après la migration rejouée : ces constats-là ne gênent aucun cas précédent (ni à corriger, ni en correction).
    const constat = async (tenant: string, miseEnLigneId: string, jalon: string, etat: string, cause: string | null, d: unknown[]) => {
      await pool.query(
        `insert into csm_suivis (tenant_id, mise_en_ligne_id, jalon, etat, cause, defauts) values ($1, $2, $3, $4, $5, $6::jsonb)`,
        [tenant, miseEnLigneId, jalon, etat, cause, JSON.stringify(d)],
      );
    };
    const suivie = await miseEnLigne(t1, admin1, 26);
    await constat(t1, suivie, 'j1', 'sans_correction', 'hors_portee', defauts);
    await constat(t1, suivie, 'j7', 'sans_defaut', null, []);
    expect(await c.constatDuJ1(t1, suivie)).toEqual({ etat: 'sans_correction', cause: 'hors_portee', defauts });
    // Un autre espace ne la lit pas, même par son identifiant.
    expect(await c.constatDuJ1(t2, suivie)).toBeNull();
    // Une mise en ligne qui n'a que son J+7 : rien, jamais le J+7 à sa place.
    const sansJ1 = await miseEnLigne(t1, admin1, 26);
    await constat(t1, sansJ1, 'j7', 'sans_correction', 'pas', defauts);
    expect(await c.constatDuJ1(t1, sansJ1)).toBeNull();
    // Un J+1 sans défaut se lit tel quel, sans cause.
    const propre = await miseEnLigne(t1, admin1, 26);
    await constat(t1, propre, 'j1', 'sans_defaut', null, []);
    expect(await c.constatDuJ1(t1, propre)).toEqual({ etat: 'sans_defaut', cause: null, defauts: [] });
    expect(await c.constatDuJ1(t1, randomUUID())).toBeNull();
  });
});
