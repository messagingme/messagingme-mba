import '../../src/charger-env';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { TAG_AIDE } from '../../src/application/aide-connexion';
import { PgAidesConnexion } from '../../src/application/aide-connexion.pg';
import { PgPremiersMessages } from '../../src/application/premier-message.pg';

/**
 * CE QUI RESTE DE L'AIDE WHATSAPP QUI ÉCRIVAIT EN PREMIER (migration 0370), sur une vraie base : la personne à qui on a écrit
 * est reconnue quand elle répond, les numéros laissés s'effacent, la file garde ses origines.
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

  const etape = (tenant: string, action: string, ilYaMs: number, detail: object = {}, agent: string | null = null) => pool.query(
    `insert into audit_log (tenant_id, action, target_kind, target_id, detail, at, agent_utilisateur)
     values ($1::uuid, $2, 'tenant', $1::text, $3::jsonb, now() - make_interval(secs => $4::double precision / 1000), $5)`,
    [tenant, action, JSON.stringify(detail), ilYaMs, agent],
  );
  /** Un numéro laissé avant le 2026-12-24, comme la route d'alors l'écrivait. */
  const laisse = (tenant: string, waId: string, etat: string, ilYaJours: number) => pool.query(
    `insert into aides_connexion (tenant_id, wa_id, langue, etat, laisse_le) values ($1, $2, 'fr', $3, now() - make_interval(days => $4::int))`, [tenant, waId, etat, ilYaJours],
  );
  const enFile = async (tenant: string, waId: string) => {
    const { ligne } = await premiers.inserer(
      { tenantId: espaceAide, cle: `aide_connexion:${tenant}`, waId, texte: 'x', origine: 'aide_connexion', reference: tenant }, 0,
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

  it('🔴 qui répond à l’espace d’aide : la personne à qui on a écrit, avec sa dernière étape ; un inconnu, rien', async () => {
    const fiche = (tenant: string, tel: string, tags: string[]) => pool.query('insert into contacts (tenant_id, phone_e164, tags) values ($1, $2, $3)', [tenant, tel, tags]);
    await fiche(espaceAide, '+33612345678', [TAG_AIDE]);
    await fiche(espaceAide, '+33612345679', []);
    await fiche(t2, '+33612345670', [TAG_AIDE]);
    expect(await aides.suivi(espaceAide, '33612345679')).toBeNull(); // Une fiche sans l'aide : un inconnu.
    expect(await aides.suivi(espaceAide, '33612345670')).toBeNull(); // La fiche d'un autre espace.
    expect(await aides.suivi(espaceAide, '33600000000')).toBeNull();
    // Écrit il y a trop longtemps : la file est purgée, le tag reste.
    expect(await aides.suivi(espaceAide, '33612345678')).toEqual({ tenantId: null, etape: null, ecran: null, code: null, at: null });
    await enFile(t1, '33612345678');
    await etape(t1, 'numero.fenetre_ouverte', 30 * MINUTE, { coexistence: true });
    await etape(t1, 'numero.fenetre_erreur', 20 * MINUTE, { ecran: 'QR', code: '3441072' });
    expect(await aides.suivi(espaceAide, '33612345678')).toMatchObject({
      tenantId: t1, etape: 'numero.fenetre_erreur', ecran: 'QR', code: '3441072', at: expect.any(Date),
    });
  });

  it('🔴 WhatsApp normalise un mobile brésilien ou mexicain : la réponse sous l’autre forme est bien celle de la personne aidée', async () => {
    for (const [laisse, repond, voisin] of [['5531987654321', '553187654321', '553187654322'], ['525512345678', '5215512345678', '5215512345679']] as const) {
      await pool.query('insert into contacts (tenant_id, phone_e164, tags) values ($1, $2, $3)', [espaceAide, `+${laisse}`, [TAG_AIDE]]);
      await enFile(t1, laisse);
      await etape(t1, 'numero.fenetre_ouverte', 30 * MINUTE, { coexistence: true });
      expect(await aides.suivi(espaceAide, repond)).toMatchObject({ tenantId: t1, etape: 'numero.fenetre_ouverte' });
      expect(await aides.suivi(espaceAide, voisin)).toBeNull();
      await pool.query('delete from application_premiers_messages where tenant_id = $1', [espaceAide]);
    }
  });

  it('les numéros s’effacent à trente jours, la ligne reste ; encore en attente, elle part entière ; un numéro récent ne bouge pas', async () => {
    await laisse(t1, '33612345678', 'envoyee', 31);
    await laisse(t2, '33612345679', 'attente', 31);
    await laisse(espaceAide, '33612345670', 'attente', 29);
    expect(await aides.effacerNumeros(30)).toBeGreaterThanOrEqual(2);
    const lignes = await pool.query<{ tenant_id: string; wa_id: string | null; etat: string }>('select tenant_id, wa_id, etat from aides_connexion where tenant_id = any($1::uuid[])', [[t1, t2, espaceAide]]);
    expect(Object.fromEntries(lignes.rows.map((l) => [l.tenant_id, [l.wa_id, l.etat]]))).toEqual({ [t1]: [null, 'envoyee'], [espaceAide]: ['33612345670', 'attente'] });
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
