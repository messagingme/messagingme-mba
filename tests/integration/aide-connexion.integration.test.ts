import '../../src/charger-env';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { AIDE_APRES_MS, cleAide } from '../../src/application/aide-connexion';
import { PgAidesConnexion } from '../../src/application/aide-connexion.pg';
import { PgPremiersMessages } from '../../src/application/premier-message.pg';

/**
 * L'AIDE WHATSAPP À LA CONNEXION (migration 0370), sur une vraie base : les quinze minutes après la dernière fenêtre, une
 * aide par espace et par personne, l'issue relue sur la file des premiers messages, y compris le refus arrivé après coup.
 *
 * ⚠️ Ne PAS le lancer en local : le `DATABASE_URL` du `.env` local pointe sur une vraie base. La CI monte un Postgres
 * jetable pour ça (job `integration`).
 */
const url = process.env.DATABASE_URL ?? '';
const MINUTE = 60_000;

describe.skipIf(!url)('l’aide WhatsApp à la connexion (0370)', () => {
  let pool: Pool;
  let aides: PgAidesConnexion;
  let premiers: PgPremiersMessages;
  let espaceAide = '';
  let t1 = '';
  let t2 = '';
  const crees: string[] = [];

  const etape = (tenant: string, action: string, ilYaMs: number, detail: object = {}) => pool.query(
    `insert into audit_log (tenant_id, action, target_kind, target_id, detail, at)
     values ($1::uuid, $2, 'tenant', $1::text, $3::jsonb, now() - make_interval(secs => $4::double precision / 1000))`,
    [tenant, action, JSON.stringify(detail), ilYaMs],
  );
  const vieillir = (tenant: string, ms: number) => pool.query(
    `update aides_connexion set laisse_le = now() - make_interval(secs => $2::double precision / 1000) where tenant_id = $1`, [tenant, ms],
  );
  const echues = async () => (await aides.echues(espaceAide, AIDE_APRES_MS)).filter((a) => [t1, t2, espaceAide].includes(a.tenantId));
  const enFile = async (tenant: string, waId: string) => {
    const { ligne } = await premiers.inserer(
      { tenantId: espaceAide, cle: cleAide(tenant), waId, texte: 'x', origine: 'aide_connexion', reference: tenant }, 0,
    );
    return ligne.id;
  };

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    aides = new PgAidesConnexion(pool);
    premiers = new PgPremiersMessages(pool);
  });
  // Des espaces neufs à chaque cas : le journal d'audit ne se vide pas (migration 0354).
  beforeEach(async () => {
    const espace = async (nom: string) => (await pool.query<{ id: string }>('insert into tenants (name) values ($1) returning id', [nom])).rows[0]!.id;
    espaceAide = await espace('itest-aide');
    t1 = await espace('itest-aide-1');
    t2 = await espace('itest-aide-2');
    crees.push(espaceAide, t1, t2);
  });
  afterAll(async () => {
    // La cascade emporte leurs lignes ; celles du journal partent à l'archive (0354).
    await pool.query('delete from tenants where id = any($1::uuid[])', [crees]);
    await pool.end();
  });

  it('🔴 quinze minutes après la DERNIÈRE fenêtre, avec la dernière étape ; une fenêtre rouverte repart de zéro', async () => {
    await aides.laisser(t1, '33612345678', 'it');
    await vieillir(t1, 40 * MINUTE);
    expect(await echues()).toEqual([]); // Aucune fenêtre ouverte : rien n'a commencé.
    await etape(t1, 'numero.fenetre_ouverte', 30 * MINUTE);
    await etape(t1, 'numero.fenetre_annulee', 20 * MINUTE, { ecran: 'QR' });
    const [a, ...reste] = await echues();
    expect(reste).toEqual([]);
    expect(a).toMatchObject({
      tenantId: t1, espace: 'itest-aide-1', waId: '33612345678', langue: 'it', etape: 'numero.fenetre_annulee', ecran: 'QR',
      dejaEnFile: false, dejaAide: false,
    });
    await etape(t1, 'numero.fenetre_ouverte', 2 * MINUTE);
    expect(await echues()).toEqual([]);
  });

  it('un numéro laissé après la fenêtre attend aussi ses quinze minutes ; l’espace d’aide ne s’aide pas lui-même', async () => {
    await etape(t1, 'numero.fenetre_ouverte', 60 * MINUTE);
    await aides.laisser(t1, '33612345678', 'fr');
    expect(await echues()).toEqual([]);
    await etape(espaceAide, 'numero.fenetre_ouverte', 60 * MINUTE);
    await aides.laisser(espaceAide, '33612345679', 'fr');
    await vieillir(espaceAide, 60 * MINUTE);
    expect(await echues()).toEqual([]);
  });

  it('🔴 une aide par espace : une fois partie, ni une correction ni un retrait ne la rouvrent', async () => {
    await aides.laisser(t1, '33612345678', 'fr');
    await aides.laisser(t1, '33612345679', 'en');
    expect((await pool.query('select wa_id, langue from aides_connexion where tenant_id = $1', [t1])).rows).toEqual([{ wa_id: '33612345679', langue: 'en' }]);
    await aides.retirer(t1);
    expect(await aides.etat(t1)).toBeNull();
    await aides.laisser(t1, '33612345678', 'fr');
    await aides.marquer(t1, 'envoyee', null);
    await aides.laisser(t1, '33612345679', 'fr');
    await aides.retirer(t1);
    expect((await pool.query('select wa_id, etat from aides_connexion where tenant_id = $1', [t1])).rows).toEqual([{ wa_id: '33612345678', etat: 'envoyee' }]);
  });

  it('🔴 une aide par personne : le même numéro dans un second espace est dit déjà aidé ; la reprise reconnaît sa propre ligne', async () => {
    for (const t of [t1, t2]) {
      await aides.laisser(t, '33612345678', 'fr');
      await vieillir(t, 60 * MINUTE);
      await etape(t, 'numero.fenetre_ouverte', 60 * MINUTE);
    }
    await enFile(t1, '33612345678');
    const parEspace = Object.fromEntries((await echues()).map((a) => [a.tenantId, [a.dejaEnFile, a.dejaAide]]));
    expect(parEspace).toEqual({ [t1]: [true, false], [t2]: [false, true] });
    expect(await aides.comptees(espaceAide, 24 * 60 * MINUTE)).toBe(1);
  });

  it('🔴 l’issue se lit sur la file, et un refus arrivé après l’envoi la rouvre une fois', async () => {
    await aides.laisser(t1, '33612345678', 'fr');
    const id = await enFile(t1, '33612345678');
    await aides.marquer(t1, 'en_file', null);
    expect(await aides.issues(espaceAide)).toEqual([]);
    await premiers.reclamer(id);
    await premiers.terminer(id, 'envoye', 'envoye', 'app:c:WA1');
    expect(await aides.issues(espaceAide)).toEqual([{ tenantId: t1, partie: true, issue: 'envoye' }]);
    await aides.marquer(t1, 'envoyee', null);
    expect(await aides.issues(espaceAide)).toEqual([]);
    expect(await premiers.refuserEnvoye(t2, 'app:c:WA1')).toBe(false); // Un autre espace ne touche pas la ligne.
    expect(await premiers.refuserEnvoye(espaceAide, 'app:c:WA1')).toBe(true);
    expect(await aides.issues(espaceAide)).toEqual([{ tenantId: t1, partie: false, issue: 'refuse_whatsapp' }]);
    await aides.marquer(t1, 'par_email', 'refuse_whatsapp');
    expect(await aides.issues(espaceAide)).toEqual([]);
  });

  it('les numéros s’effacent à trente jours, la ligne reste ; encore en attente, elle part entière et l’e-mail reprend', async () => {
    await aides.laisser(t1, '33612345678', 'fr');
    await aides.marquer(t1, 'envoyee', null);
    await vieillir(t1, 31 * 24 * 60 * MINUTE);
    await aides.laisser(t2, '33612345679', 'fr');
    await vieillir(t2, 31 * 24 * 60 * MINUTE);
    expect(await aides.effacerNumeros(30)).toBeGreaterThanOrEqual(2);
    expect(await aides.etat(t2)).toBeNull();
    expect((await pool.query('select wa_id, etat from aides_connexion where tenant_id = $1', [t1])).rows).toEqual([{ wa_id: null, etat: 'envoyee' }]);
  });

  it('🔴 l’origine élargie garde ses anciennes valeurs et refuse toujours une inconnue', async () => {
    for (const origine of ['reponse', 'shopify_commande'] as const) {
      await premiers.inserer({ tenantId: t1, cle: origine, waId: '33612345678', texte: 'x', origine, reference: null }, 0);
    }
    await expect(pool.query(
      `insert into application_premiers_messages (tenant_id, cle, wa_id, texte, origine, prevu_le) values ($1, 'z', '33612345678', 'x', 'inconnue', now())`, [t1],
    )).rejects.toMatchObject({ code: '23514' });
  });
});
