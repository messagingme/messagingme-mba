import '../../src/charger-env';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { PgAbonnementsAgenceStore } from '../../src/agences/abonnement.pg';
import { PgAgencesStore } from '../../src/agences/store.pg';
import { pgSsl } from '../../src/db/ssl';

const url = process.env.DATABASE_URL ?? '';

/** 0380 CONTRE UNE VRAIE BASE : l'abonnement ouvre, suspend et rouvre l'agence, et compte ses clients au numéro relié. */
describe.skipIf(!url)('0380 : l’abonnement d’une agence', () => {
  let pool: Pool;
  let store: PgAbonnementsAgenceStore;
  const espaces: string[] = [];
  let n = 0;
  const suffixe = Date.now().toString(36);

  const espace = async (nom = 'itest-0380'): Promise<string> => {
    const id = (await pool.query<{ id: string }>('insert into tenants (name) values ($1) returning id', [nom])).rows[0]!.id;
    espaces.push(id);
    return id;
  };
  const payer = async (tenantId: string): Promise<string> => {
    const id = `sub_0380${suffixe}${++n}`;
    await store.enregistrer({ tenantId, abonnementId: id, livemode: true, solo: 0, pro: 0, periodeFin: null });
    return id;
  };
  const agencePayee = async () => {
    const t = await espace('Agence Paul');
    const sub = await payer(t);
    await store.ouvrir(t);
    return { t, sub, agence: (await pool.query<{ id: string }>('select id from agences where tenant_id = $1', [t])).rows[0]!.id };
  };
  const client = async (agence: string, formule: string, numero: 'relie' | 'delie' | null): Promise<string> => {
    const id = await espace('Client');
    await pool.query('update tenants set agence_id = $2, formule_agence = $3, formule_agence_le = now() where id = $1', [id, agence, formule]);
    if (numero) {
      const pn = `pn0380${suffixe}${++n}`;
      await pool.query(`insert into waba (id, tenant_id, name) values ($1, $2, 'itest')`, [pn, id]);
      await pool.query('insert into phone_numbers (id, tenant_id, waba_id, delie_le) values ($1, $2, $1, $3)', [pn, id, numero === 'delie' ? new Date() : null]);
    }
    return id;
  };
  const etat = async (t: string) => (await pool.query<{ suspendue: boolean; par: string | null }>('select suspendue_le is not null as suspendue, suspendue_par as par from agences where tenant_id = $1', [t])).rows[0]!;
  const enRetardDepuis = (sub: string, jours: number) =>
    pool.query(`update abonnements_agence set en_retard_le = now() - make_interval(days => $2) where stripe_subscription_id = $1`, [sub, jours]);
  const offre = async (id: string) => (await pool.query<{ o: string }>('select offre_de_l_espace($1::uuid) as o', [id])).rows[0]!.o;
  const aFacturer = async (sub: string) => (await store.aFacturer()).find((a) => a.abonnementId === sub)?.voulu;

  beforeAll(() => { pool = new Pool({ connectionString: url, ssl: pgSsl() }); store = new PgAbonnementsAgenceStore(pool); });
  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [espaces]);
    await pool.end();
  });

  it('🔴 le paiement ouvre l’agence, au nom de l’espace, une seule fois ; son espace passe en Pro', async () => {
    const t = await espace('Agence Paul');
    await payer(t);
    expect(await store.ouvrir(t)).toBe('ouverte');
    expect(await store.ouvrir(t)).toBe('existante');
    expect((await pool.query('select nom from agences where tenant_id = $1', [t])).rows).toEqual([{ nom: 'Agence Paul' }]);
    expect(await offre(t)).toBe('pro');
  });

  it('🔴 l’espace d’un client d’agence n’en devient pas une', async () => {
    const { agence } = await agencePayee();
    expect(await store.ouvrir(await client(agence, 'base', null))).toBe('marchand');
  });

  it('🔴 un seul abonnement vivant par espace ; le même, rejoué, passe', async () => {
    const { t, sub } = await agencePayee();
    const base = { tenantId: t, livemode: true, solo: 0, pro: 0, periodeFin: null };
    expect(await store.enregistrer({ ...base, abonnementId: `${sub}bis` })).toEqual({ etat: 'doublon' });
    expect(await store.enregistrer({ ...base, abonnementId: sub })).toEqual({ etat: 'enregistre', tenantId: t, nouveau: false });
    await store.finir(sub, 'resiliation', new Date());
    expect(await store.enregistrer({ ...base, abonnementId: sub })).toEqual({ etat: 'fini' });
  });

  it('🔴 seuls les clients en Solo ou en Pro au numéro relié se facturent', async () => {
    const { sub, agence } = await agencePayee();
    await client(agence, 'solo', 'relie');
    await client(agence, 'solo', null);
    await client(agence, 'solo', 'delie');
    await client(agence, 'pro', 'relie');
    await client(agence, 'pro', 'relie');
    await client(agence, 'base', 'relie');
    expect(await aFacturer(sub)).toEqual({ solo: 1, pro: 2 });
    await store.noter(sub, { solo: 1, pro: 2, finPrevueLe: null });
    expect(await aFacturer(sub)).toBeUndefined();
    await client(agence, 'pro', 'relie');
    expect(await aFacturer(sub)).toEqual({ solo: 1, pro: 3 });
    // En retard de paiement, rien ne s'ajoute à sa facture.
    await store.majStatut(sub, 'en_retard', null);
    expect(await aFacturer(sub)).toBeUndefined();
  });

  it('🔴 un impayé laisse quatorze jours, puis suspend ; le paiement rouvre, et les clients retrouvent leur formule', async () => {
    const { t, sub, agence } = await agencePayee();
    const marie = await client(agence, 'pro', 'relie');
    await store.majStatut(sub, 'en_retard', null);
    await enRetardDepuis(sub, 13);
    expect(await store.aligner(t)).toEqual({ suspendues: [], reprises: [] });
    expect(await offre(marie)).toBe('pro');
    await enRetardDepuis(sub, 15);
    expect((await store.aligner(t)).suspendues).toEqual([{ tenantId: t, nom: 'Agence Paul', abonnementId: sub }]);
    expect(await etat(t)).toEqual({ suspendue: true, par: 'paiement' });
    expect(await offre(marie)).toBe('base');
    expect((await store.aligner(t)).suspendues).toEqual([]);
    await store.majStatut(sub, 'actif', new Date(Date.now() + 86_400_000));
    expect((await store.aligner(t)).reprises).toHaveLength(1);
    expect(await etat(t)).toEqual({ suspendue: false, par: null });
    expect(await offre(marie)).toBe('pro');
  });

  it('🔴 Stripe qui abandonne un impayé ne raccourcit pas les quatorze jours ; une résiliation suspend tout de suite', async () => {
    const impayee = await agencePayee();
    await store.majStatut(impayee.sub, 'en_retard', null);
    await enRetardDepuis(impayee.sub, 5);
    await store.finir(impayee.sub, 'impaye', new Date());
    expect((await store.aligner(impayee.t)).suspendues).toEqual([]);
    await enRetardDepuis(impayee.sub, 15);
    expect((await store.aligner(impayee.t)).suspendues).toHaveLength(1);
    // Stripe dit aussi « annulé » celui qu'il abandonne : en retard, la fin reste celle d'un impayé.
    const annulee = await agencePayee();
    await store.majStatut(annulee.sub, 'en_retard', null);
    await store.finir(annulee.sub, 'resiliation', new Date());
    expect((await store.aligner(annulee.t)).suspendues).toEqual([]);
    const partie = await agencePayee();
    await store.finir(partie.sub, 'resiliation', new Date());
    expect((await store.aligner(partie.t)).suspendues).toHaveLength(1);
    // Un nouvel abonnement la rouvre.
    await payer(partie.t);
    expect((await store.aligner(partie.t)).reprises).toHaveLength(1);
  });

  it('🔴 une agence ouverte dans /ops, sans abonnement, n’est jamais suspendue ; celle que nous suspendons, jamais rouverte', async () => {
    const t = await espace('Agence de test');
    await store.ouvrir(t);
    expect(await store.aligner(t)).toEqual({ suspendues: [], reprises: [] });
    const { t: payee } = await agencePayee();
    await pool.query(`update agences set suspendue_le = now(), suspendue_par = 'ops' where tenant_id = $1`, [payee]);
    expect(await store.aligner(payee)).toEqual({ suspendues: [], reprises: [] });
    const c = await new PgAgencesStore(pool).contexte(payee, null);
    expect(c?.agence.suspendueParPaiement).toBe(false);
  });

  it('🔴 un échec de paiement arrivé après le règlement de la même période est ignoré', async () => {
    const { sub } = await agencePayee();
    const fin = new Date('2027-02-01T00:00:00Z');
    await store.majStatut(sub, 'actif', fin);
    expect(await store.majStatut(sub, 'en_retard', null, fin)).toBeNull();
    expect((await store.deLEspace((await store.majStatut(sub, 'actif', null))!.tenantId))?.statut).toBe('actif');
  });
});
