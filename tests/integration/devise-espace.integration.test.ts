import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgDevisesStore } from '../../src/offres/devise.pg';
import { DEVISES } from '../../web/lib/partage/devises';

/**
 * LA DEVISE D'UN ESPACE (migration 0392), sur une vraie base : ce qui la propose, ce qui la change, ce qui la fige. Un faux
 * magasin ne verrait ni les quatre tables d'abonnement, ni l'agence.
 *
 * ⚠️ Jamais en local sans le banc : le `DATABASE_URL` du poste pointe sur l'ancienne base de production.
 */
const url = process.env.DATABASE_URL ?? '';

describe.skipIf(!url)('la devise d’un espace (0392)', () => {
  let pool: Pool;
  let toutes: PgDevisesStore;
  const espaces: string[] = [];
  const agences: string[] = [];

  const espace = async (nom: string): Promise<string> => {
    const id = (await pool.query<{ id: string }>('insert into tenants (name) values ($1) returning id', [`itest-devise-${nom}`])).rows[0]!.id;
    espaces.push(id);
    return id;
  };
  const stockee = async (id: string): Promise<string | null> =>
    (await pool.query<{ devise: string | null }>('select devise from tenants where id = $1', [id])).rows[0]!.devise;

  /** Les quatre abonnements Stripe d'un espace : vivant, puis fini. */
  const ABONNEMENTS: ReadonlyArray<{ nom: string; creer: string; finir: string }> = [
    {
      nom: 'Pro ou Solo',
      creer: `insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, statut) values ($1, $2, 'mois', true, 'actif')`,
      finir: `update abonnements_offre set fini_le = now(), fin_raison = 'resiliation', statut = 'resilie' where stripe_subscription_id = $1`,
    },
    {
      nom: 'numéro fourni',
      creer: `insert into abonnements_numero (stripe_subscription_id, tenant_id, livemode) values ($1, $2, true)`,
      finir: `update abonnements_numero set statut = 'resilie', fini_le = now() where stripe_subscription_id = $1`,
    },
    {
      nom: 'ligne de crédit',
      creer: `insert into options_credit_whatsapp (stripe_subscription_id, tenant_id, livemode, places) values ($1, $2, true, 1)`,
      finir: `update options_credit_whatsapp set fini_le = now(), fin_raison = 'resiliation', statut = 'resilie' where stripe_subscription_id = $1`,
    },
    {
      nom: 'packs du Business',
      creer: `insert into packs_contacts_business (stripe_subscription_id, tenant_id, livemode, packs) values ($1, $2, true, 1)`,
      finir: `update packs_contacts_business set fini_le = now(), fin_raison = 'resiliation', statut = 'resilie' where stripe_subscription_id = $1`,
    },
  ];

  beforeAll(() => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    toutes = new PgDevisesStore(pool, DEVISES);
  });
  afterAll(async () => {
    await pool.query('update tenants set agence_id = null, formule_agence = null, formule_agence_le = null where id = any($1::uuid[])', [espaces]);
    await pool.query('delete from agences where id = any($1::uuid[])', [agences]);
    await pool.query('delete from tenants where id = any($1::uuid[])', [espaces]);
    await pool.end();
  });

  it('sans devise, l’espace est en euros, et peut encore choisir', async () => {
    const t = await espace('vide');
    expect(await toutes.lire(t)).toEqual({ devise: 'eur', figee: false });
    expect(await stockee(t)).toBeNull();
  });

  it('la proposition ne remplit qu’un vide ; un choix la remplace', async () => {
    const t = await espace('propose');
    expect(await toutes.retenir(t, 'try', false)).toEqual({ devise: 'try', figee: false, changee: true });
    // Le même administrateur, en voyage : sa nouvelle adresse ne change plus rien.
    expect(await toutes.retenir(t, 'gbp', false)).toEqual({ devise: 'try', figee: false, changee: false });
    expect(await toutes.retenir(t, 'usd', true)).toEqual({ devise: 'usd', figee: false, changee: true });
    expect(await toutes.retenir(t, 'try', false)).toMatchObject({ devise: 'usd', changee: false });
    // L'euro choisi se garde : une proposition suivante ne le prend pas pour un vide.
    expect(await toutes.retenir(t, 'eur', true)).toMatchObject({ devise: 'eur', changee: true });
    expect(await toutes.retenir(t, 'try', false)).toMatchObject({ devise: 'eur', changee: false });
  });

  it('🔴 un espace qui a déjà vu ses prix en euros n’est pas basculé par une proposition ; il peut choisir', async () => {
    const essaye = await espace('essai');
    await pool.query(`update tenants set essai_formule = 'pro', essai_debut_le = now(), essai_fin_le = now() + interval '14 days' where id = $1`, [essaye]);
    const client = await espace('client-stripe');
    await pool.query('insert into stripe_clients (tenant_id, livemode, customer_id) values ($1, true, $2)', [client, `cus_itestdevise${Date.now()}`]);
    const business = await espace('business-pose');
    await pool.query('update tenants set offre_business = true where id = $1', [business]);
    const entreprise = await espace('entreprise-posee');
    await pool.query('update tenants set offre_entreprise = true where id = $1', [entreprise]);
    for (const t of [essaye, client, business, entreprise]) {
      expect(await toutes.retenir(t, 'usd', false)).toEqual({ devise: 'eur', figee: false, changee: false });
      expect(await toutes.retenir(t, 'usd', true)).toMatchObject({ devise: 'usd', changee: true });
    }
  });

  for (const [i, a] of ABONNEMENTS.entries()) {
    it(`🔴 un abonnement vivant fige la devise, fini il la rend : ${a.nom}`, async () => {
      const t = await espace(`fige-${i}`);
      const voisin = await espace(`voisin-${i}`);
      const sub = `sub_itestdevise${i}x${Date.now()}`;
      await toutes.retenir(t, 'gbp', true);
      await pool.query(a.creer, [sub, t]);
      expect(await toutes.lire(t)).toEqual({ devise: 'gbp', figee: true });
      expect(await toutes.retenir(t, 'usd', true)).toEqual({ devise: 'gbp', figee: true, changee: false });
      // L'abonnement d'un espace ne fige pas celui d'à côté.
      expect(await toutes.retenir(voisin, 'usd', true)).toEqual({ devise: 'usd', figee: false, changee: true });
      await pool.query(a.finir, [sub]);
      expect(await toutes.retenir(t, 'usd', true)).toEqual({ devise: 'usd', figee: false, changee: true });
    });
  }

  it('🔴 un abonné d’avant les devises paie en euros, et y reste', async () => {
    const t = await espace('ancien');
    await pool.query(ABONNEMENTS[0]!.creer, [`sub_itestdeviseancien${Date.now()}`, t]);
    expect(await toutes.lire(t)).toEqual({ devise: 'eur', figee: true });
    expect(await toutes.retenir(t, 'try', false)).toMatchObject({ devise: 'eur', changee: false });
    expect(await stockee(t)).toBeNull();
  });

  it('🔴 la devise que Stripe confirme l’emporte, même figée, et sur cet espace seulement', async () => {
    const t = await espace('confirme');
    const voisin = await espace('confirme-voisin');
    await toutes.retenir(t, 'eur', true);
    await pool.query(ABONNEMENTS[0]!.creer, [`sub_itestdeviseconf${Date.now()}`, t]);
    await toutes.suivre(t, 'usd');
    expect(await toutes.lire(t)).toEqual({ devise: 'usd', figee: true });
    expect(await stockee(voisin)).toBeNull();
  });

  it('🔴 une devise retirée de la vente : euro pour qui n’est pas abonné, gardée pour qui l’est', async () => {
    const t = await espace('retiree');
    await toutes.retenir(t, 'brl', true);
    const eurSeul = new PgDevisesStore(pool, ['eur']);
    expect(await eurSeul.lire(t)).toEqual({ devise: 'eur', figee: false });
    await pool.query(ABONNEMENTS[0]!.creer, [`sub_itestdeviseret${Date.now()}`, t]);
    expect(await eurSeul.lire(t)).toEqual({ devise: 'brl', figee: true });
  });

  it('🔴 une agence et l’espace de son client restent en euros', async () => {
    const maison = await espace('agence');
    const client = await espace('agence-client');
    const agence = (await pool.query<{ id: string }>('insert into agences (tenant_id, nom) values ($1, $2) returning id', [maison, 'itest devise'])).rows[0]!.id;
    agences.push(agence);
    await pool.query(`update tenants set agence_id = $2, formule_agence = 'base', formule_agence_le = now() where id = $1`, [client, agence]);
    for (const t of [maison, client]) {
      expect(await toutes.retenir(t, 'usd', true)).toEqual({ devise: 'eur', figee: true, changee: false });
    }
  });

  it('la base refuse une autre devise', async () => {
    const t = await espace('inconnue');
    await expect(pool.query(`update tenants set devise = 'chf' where id = $1`, [t])).rejects.toThrow(/tenants_devise_chk/);
  });
});
