import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgOffresStore } from '../../src/offres/offre.pg';
import { PgContactStore } from '../../src/crm/contact-store.pg';
import { PgAutomationStore, type AutomationInput } from '../../src/automation/store.pg';
import { PgUserStore } from '../../src/user/store.pg';
import { PgCompteurDebit } from '../../src/db/debit.pg';
import { QuotaModeles } from '../../src/offres/compteurs';
import { PgAbonnementsNumeroStore } from '../../src/stripe/abonnements.pg';
import { PgAbonnementsOffreStore } from '../../src/offres/abonnements-offre.pg';
import { PgEssaisStore } from '../../src/offres/essai.pg';
import { PgPacksBusinessStore } from '../../src/offres/packs-business.pg';
import { PgRcsAgentStore } from '../../src/rcs/store.pg';
import { PgConditionsCreditStore } from '../../src/credit-whatsapp/conditions.pg';

/**
 * L'OFFRE CALCULÉE (migration 0218, lot 6 livraison A), sur une vraie base.
 *
 * 🔴 CE QU'AUCUN TEST UNITAIRE NE VOIT : la fonction SQL `offre_de_l_espace`, seule définition de l'offre, lue par le
 * code ET par les balayages ; l'unicité d'un abonnement Pro vivant par espace ; la reprise des espaces existants.
 *
 * ⚠️ Ne PAS le lancer en local : le `DATABASE_URL` du `.env` local pointe sur la base de PRODUCTION. La CI monte un
 * Postgres jetable pour ça (job `integration`).
 */
const url = process.env.DATABASE_URL ?? '';
const JUIN = new Date('2026-06-01T00:00:00Z');

describe.skipIf(!url)('l’offre calculée (0218)', () => {
  let pool: Pool;
  let offres: PgOffresStore;
  const espaces: string[] = [];

  async function espace(nom: string, entreprise = false, utilisateurs: number | null = null): Promise<string> {
    const id = (await pool.query<{ id: string }>(
      `insert into tenants (name, offre_entreprise, entreprise_utilisateurs) values ($1, $2, $3) returning id`,
      [nom, entreprise, utilisateurs],
    )).rows[0]!.id;
    espaces.push(id);
    return id;
  }
  async function pro(tenantId: string, abonnementId: string, finiLe: Date | null, livemode = true): Promise<void> {
    await pool.query(
      `insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, fini_le, fin_raison, statut)
       values ($1, $2, 'mois', $3, $4, $5, $6)`,
      [abonnementId, tenantId, livemode, finiLe, finiLe ? 'resiliation' : null, finiLe ? 'resilie' : 'actif'],
    );
  }

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    offres = new PgOffresStore(pool);
  });

  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [espaces]);
    await pool.end();
  });

  it('🔴 0221 : quitter l’Entreprise date la sortie ; y entrer ou y rester ne la touche pas', async () => {
    const t = await espace('itest-offre-quitte', true);
    const date = async () => (await pool.query<{ q: Date | null }>('select entreprise_quittee_le as q from tenants where id = $1', [t])).rows[0]!.q;
    await offres.ecrireEntreprise(t, { entreprise: true, utilisateurs: 10 });
    expect(await date()).toBeNull();
    await offres.ecrireEntreprise(t, { entreprise: false, utilisateurs: null });
    const sortie = await date();
    expect(sortie).not.toBeNull();
    // Rester en Base, ou y être reposé, ne repousse pas la grâce : la date est celle de la sortie.
    await offres.ecrireEntreprise(t, { entreprise: false, utilisateurs: null });
    expect((await date())?.getTime()).toBe(sortie!.getTime());
  });

  it('un espace neuf est en Base, sans retour en Base', async () => {
    const t = await espace('itest-offre-base');
    const o = await offres.offreDe(t);
    expect(o.offre).toBe('base');
    expect(o.droits.limites.contacts).toBe(100);
    expect(o.retourEnBaseLe).toBeNull();
    // La création de l'espace voyage avec son offre (le plafond d'appels par heure de ses 24 premières heures la lit dans
    // ce cache) : celle de la ligne `tenants`, à l'instant près, et `null` pour un espace inconnu.
    const cree = (await pool.query<{ created_at: Date }>('select created_at from tenants where id = $1', [t])).rows[0]!.created_at;
    expect(o.creeLe?.getTime()).toBe(cree.getTime());
    expect((await offres.offreDe('11111111-2222-4333-8444-555555555555')).creeLe).toBeNull();
  });

  it('un abonnement Pro vivant fait le Pro, quel que soit son mode', async () => {
    const t = await espace('itest-offre-pro');
    await pro(t, 'sub_itestoffrepro', null, false);
    expect((await offres.offreDe(t)).offre).toBe('pro');
  });

  it('🔴 un Pro fini ramène en Base, et date le retour', async () => {
    const t = await espace('itest-offre-pro-fini');
    await pro(t, 'sub_itestoffrefini', JUIN);
    const o = await offres.offreDe(t);
    expect(o.offre).toBe('base');
    expect(o.retourEnBaseLe?.toISOString()).toBe(JUIN.toISOString());
  });

  it('l\'Entreprise l\'emporte sur un Pro, avec sa limite d\'utilisateurs (vide = sans limite)', async () => {
    const t = await espace('itest-offre-ent', true, 12);
    await pro(t, 'sub_itestoffreent', null);
    const o = await offres.offreDe(t);
    expect(o.offre).toBe('entreprise');
    expect(o.droits.limites.utilisateurs).toBe(12);
    const sans = await espace('itest-offre-ent-sans', true, null);
    expect((await offres.offreDe(sans)).droits.limites.utilisateurs).toBeNull();
  });

  it('un seul abonnement Pro vivant par espace', async () => {
    const t = await espace('itest-offre-unique');
    await pro(t, 'sub_itestoffreuna', null);
    await expect(pro(t, 'sub_itestoffreunb', null)).rejects.toThrow(/abonnements_offre_un_vivant_par_espace/);
  });

  it('la fonction SQL et le store disent la même chose, et un espace inconnu est en Base', async () => {
    const t = await espace('itest-offre-sql');
    await pro(t, 'sub_itestoffresql', null);
    const r = await pool.query<{ o: string }>('select offre_de_l_espace($1) as o', [t]);
    expect(r.rows[0]!.o).toBe('pro');
    const inconnu = '00000000-0000-4000-8000-000000000000';
    expect((await pool.query<{ o: string }>('select offre_de_l_espace($1) as o', [inconnu])).rows[0]!.o).toBe('base');
    expect((await offres.offreDe(inconnu)).offre).toBe('base');
  });

  it('🔴 0257 : le drapeau seul fait le Business, qui l’emporte sur un Pro payé ; l’Entreprise l’emporte sur lui', async () => {
    const sql = async (id: string) => (await pool.query<{ o: string }>('select offre_de_l_espace($1) as o', [id])).rows[0]!.o;
    const business = async (id: string) => { await pool.query('update tenants set offre_business = true where id = $1', [id]); };
    const seul = await espace('itest-offre-business');
    await business(seul);
    expect(await sql(seul)).toBe('business');
    const surPro = await espace('itest-offre-business-pro');
    await pro(surPro, 'sub_itestoffrebizpro', null);
    expect(await sql(surPro)).toBe('pro');
    await business(surPro);
    expect(await sql(surPro)).toBe('business');
    const sousEntreprise = await espace('itest-offre-business-ent', true);
    await business(sousEntreprise);
    expect(await sql(sousEntreprise)).toBe('entreprise');
  });

  it('🔴 0363 : l’essai sans carte fait le Solo ou le Pro tant que sa fin est à venir ; un abonnement vivant et le Business l’emportent', async () => {
    const sql = async (id: string) => (await pool.query<{ o: string }>('select offre_de_l_espace($1) as o', [id])).rows[0]!.o;
    const essai = async (id: string, formule: string, fin: string) => {
      await pool.query(`update tenants set essai_formule = $2, essai_debut_le = now() - interval '1 day', essai_fin_le = now() + $3::interval where id = $1`, [id, formule, fin]);
    };
    const t = await espace('itest-offre-essai-0363');
    await essai(t, 'pro', '14 days');
    expect(await sql(t)).toBe('pro');
    expect((await offres.offreDe(t)).offre).toBe('pro');
    await essai(t, 'solo', '7 days');
    expect(await sql(t)).toBe('solo');
    // Échu : Free, sans rien basculer.
    await essai(t, 'pro', '-1 minute');
    expect(await sql(t)).toBe('base');
    // Un abonnement Solo vivant gagne sur un essai Pro en cours ; le Business gagne sur tout.
    await essai(t, 'pro', '14 days');
    await pro(t, 'sub_itestessai0363', null);
    await pool.query(`update abonnements_offre set formule = 'solo' where stripe_subscription_id = 'sub_itestessai0363'`);
    expect(await sql(t)).toBe('solo');
    await pool.query('update tenants set offre_business = true where id = $1', [t]);
    expect(await sql(t)).toBe('business');
    // Le CHECK : une formule sans dates, ou une formule inconnue, est refusée.
    await expect(pool.query(`update tenants set essai_formule = 'pro', essai_debut_le = null where id = $1`, [t])).rejects.toThrow(/tenants_essai_chk/);
    await expect(pool.query(`update tenants set essai_formule = 'business' where id = $1`, [t])).rejects.toThrow(/tenants_essai_chk/);
  });

  it('🔴 0360 : la formule de l’abonnement vivant fait le Solo ou le Pro ; fini, Base ; le Business l’emporte sur un Solo', async () => {
    const sql = async (id: string) => (await pool.query<{ o: string }>('select offre_de_l_espace($1) as o', [id])).rows[0]!.o;
    const formule = async (abonnementId: string, f: string) => {
      await pool.query('update abonnements_offre set formule = $2 where stripe_subscription_id = $1', [abonnementId, f]);
    };
    const solo = await espace('itest-offre-solo');
    await pro(solo, 'sub_itestoffresolo', null);
    // Le défaut de la colonne range un abonnement existant en Pro : aucun espace ne change d'offre à la migration.
    expect(await sql(solo)).toBe('pro');
    await formule('sub_itestoffresolo', 'solo');
    expect(await sql(solo)).toBe('solo');
    expect((await offres.offreDe(solo)).offre).toBe('solo');
    expect((await offres.offreDe(solo)).droits.limites.contacts).toBe(250);
    const fini = await espace('itest-offre-solo-fini');
    await pro(fini, 'sub_itestoffresolofini', JUIN);
    await formule('sub_itestoffresolofini', 'solo');
    expect(await sql(fini)).toBe('base');
    await pool.query('update tenants set offre_business = true where id = $1', [solo]);
    expect(await sql(solo)).toBe('business');
    await expect(formule('sub_itestoffresolofini', 'starter')).rejects.toThrow(/abonnements_offre_formule_chk/);
  });

  it('🔴 0361 : la formule lue sur le prix change au changement réel, et la descente tombe avec la résiliation', async () => {
    const store = new PgAbonnementsOffreStore(pool);
    const t = await espace('itest-offre-montee');
    await pro(t, 'sub_itestoffremontee', null);
    await pool.query(`update abonnements_offre set formule = 'solo' where stripe_subscription_id = 'sub_itestoffremontee'`);
    // La montée : la formule d'avant rendue (le webhook ne passe en Pro qu'au changement), puis rien au rejeu.
    const m1 = await store.modifier('sub_itestoffremontee', { finPrevueLe: null, periodicite: null, formule: 'pro' });
    expect([m1?.formuleAvant, m1?.formule]).toEqual(['solo', 'pro']);
    const m2 = await store.modifier('sub_itestoffremontee', { finPrevueLe: null, periodicite: null, formule: 'pro' });
    expect([m2?.formuleAvant, m2?.formule]).toEqual(['pro', 'pro']);
    // Sans formule lue (prix inconnu), celle notée reste.
    expect((await store.modifier('sub_itestoffremontee', { finPrevueLe: null, periodicite: null }))?.formule).toBe('pro');
    // La descente : posée sur le Pro vivant, gardée tant que la fin est posée, retirée avec elle.
    expect(await store.noterDescenteSolo(t, true)).toEqual({ abonnementId: 'sub_itestoffremontee' });
    const fin = new Date('2099-01-01T00:00:00Z');
    expect((await store.modifier('sub_itestoffremontee', { finPrevueLe: fin, periodicite: null }))?.descenteSolo).toBe(true);
    expect((await store.modifier('sub_itestoffremontee', { finPrevueLe: null, periodicite: null }))?.descenteSolo).toBe(false);
    // Jamais sur un Solo : il n'a rien à descendre.
    await pool.query(`update abonnements_offre set formule = 'solo' where stripe_subscription_id = 'sub_itestoffremontee'`);
    expect(await store.noterDescenteSolo(t, true)).toBeNull();
  });

  it('🔴 un Business se lit par le store : les 5 utilisateurs de la grille, ou la limite posée dans /ops', async () => {
    const t = await espace('itest-offre-business-store');
    await pool.query('update tenants set offre_business = true where id = $1', [t]);
    const o = await offres.offreDe(t);
    expect(o.offre).toBe('business');
    expect(o.droits.limites.utilisateurs).toBe(5);
    await pool.query('update tenants set business_utilisateurs = 7 where id = $1', [t]);
    expect((await offres.offreDe(t)).droits.limites.utilisateurs).toBe(7);
  });

  it('🔴 l’exploitation pose puis retire le Business : sortie datée, absent = inchangé, l’Entreprise le fait tomber (spec Business)', async () => {
    const t = await espace('itest-offre-ops-business');
    const etat = async () => (await pool.query<{ q: Date | null; b: boolean }>(
      'select business_quitte_le as q, offre_business as b from tenants where id = $1', [t],
    )).rows[0]!;
    expect(await offres.ecrireEntreprise(t, { entreprise: false, utilisateurs: null, business: true, utilisateursBusiness: 6 })).toBe(true);
    expect(await offres.lireEntreprise(t)).toMatchObject({ entreprise: false, business: true, utilisateursBusiness: 6, businessEssaiFinLe: null });
    expect((await offres.offreDe(t)).droits.limites.utilisateurs).toBe(6);
    // Sa limite de contacts (0324, 2026-11-25) : écrite donnée, inchangée absente, la grille rendue par null.
    expect(await offres.ecrireEntreprise(t, { entreprise: false, utilisateurs: null, contactsBusiness: 6000 })).toBe(true);
    expect(await offres.lireEntreprise(t)).toMatchObject({ business: true, utilisateursBusiness: 6, contactsBusiness: 6000 });
    expect((await offres.offreDe(t)).droits.limites.contacts).toBe(6000);
    expect(await offres.ecrireEntreprise(t, { entreprise: false, utilisateurs: null })).toBe(true);
    expect((await offres.offreDe(t)).droits.limites.contacts).toBe(6000);
    expect(await offres.ecrireEntreprise(t, { entreprise: false, utilisateurs: null, contactsBusiness: null })).toBe(true);
    expect((await offres.offreDe(t)).droits.limites.contacts).toBe(5000);
    expect((await etat()).q).toBeNull();
    await offres.ecrireEntreprise(t, { entreprise: false, utilisateurs: null });
    expect((await etat()).b).toBe(true);
    await offres.ecrireEntreprise(t, { entreprise: false, utilisateurs: null, business: false });
    const sortie = await etat();
    expect(sortie.b).toBe(false);
    expect(sortie.q).toBeInstanceOf(Date);
    await offres.ecrireEntreprise(t, { entreprise: false, utilisateurs: null, business: true });
    await offres.ecrireEntreprise(t, { entreprise: true, utilisateurs: null });
    expect(await offres.lireEntreprise(t)).toMatchObject({ entreprise: true, business: false });
    expect((await offres.offreDe(t)).offre).toBe('entreprise');
  });

  it('🔴 l’essai du Business s’écrit, reste absent = inchangé, se confirme, et tombe avec le Business ou sous l’Entreprise', async () => {
    // Révision du Crédit WhatsApp (2026-11-04, décision 1) : tant qu'il n'est pas confirmé, l'option ne s'ouvre pas.
    const t = await espace('itest-offre-business-essai');
    const fin = new Date('2026-11-18T00:00:00.000Z');
    const essai = async () => (await offres.lireEntreprise(t))?.businessEssaiFinLe?.toISOString() ?? null;
    expect(await offres.ecrireEntreprise(t, { entreprise: false, utilisateurs: null, business: true, businessEssaiFinLe: fin })).toBe(true);
    expect(await essai()).toBe(fin.toISOString());
    await offres.ecrireEntreprise(t, { entreprise: false, utilisateurs: null });
    expect(await essai()).toBe(fin.toISOString());
    await offres.ecrireEntreprise(t, { entreprise: false, utilisateurs: null, businessEssaiFinLe: null });
    expect(await essai()).toBeNull();
    await offres.ecrireEntreprise(t, { entreprise: false, utilisateurs: null, businessEssaiFinLe: fin });
    await offres.ecrireEntreprise(t, { entreprise: false, utilisateurs: null, business: false });
    expect(await essai()).toBeNull();
    await offres.ecrireEntreprise(t, { entreprise: false, utilisateurs: null, business: true, businessEssaiFinLe: fin });
    await offres.ecrireEntreprise(t, { entreprise: true, utilisateurs: null });
    expect(await essai()).toBeNull();
  });

  it('🔴 0266 : toute Entreprise est illimitée, sans interrupteur, et les conditions ne lisent l’Entreprise que par sa fonction', async () => {
    const t = await espace('itest-offre-credit-wa');
    const conditions = () => new PgConditionsCreditStore(pool, { commission: async () => 5 }).conditions(t);
    await offres.ecrireEntreprise(t, { entreprise: true, utilisateurs: null, commissionMessagesPct: 3 });
    expect(await offres.lireEntreprise(t)).toMatchObject({ entreprise: true, commissionMessagesPct: 3 });
    expect(await offres.lireEntreprise(t)).not.toHaveProperty('openBarWhatsapp');
    // L'ancien interrupteur à faux (son défaut, partout en production) : l'Entreprise est illimitée quand même.
    await pool.query('update tenants set entreprise_open_bar_whatsapp = false where id = $1', [t]);
    expect(await conditions()).toEqual({ openBar: true, commissionPct: 3 });
    // Absente, la commission reste telle quelle.
    await offres.ecrireEntreprise(t, { entreprise: true, utilisateurs: 12 });
    expect(await offres.lireEntreprise(t)).toMatchObject({ commissionMessagesPct: 3 });
    // L'Entreprise retirée : plus d'illimité, la commission négociée reste sans effet.
    await offres.ecrireEntreprise(t, { entreprise: false, utilisateurs: null });
    expect(await offres.lireEntreprise(t)).toMatchObject({ entreprise: false, commissionMessagesPct: 3 });
    expect(await conditions()).toEqual({ openBar: false, commissionPct: 5 });
    // L'ancien interrupteur posé à la main hors Entreprise ne fait rien : les conditions passent par `offre_de_l_espace`.
    await pool.query('update tenants set entreprise_open_bar_whatsapp = true where id = $1', [t]);
    expect(await conditions()).toEqual({ openBar: false, commissionPct: 5 });
  });

  it('🔴 lot 2 du Solo : le numéro fourni ne suit que le Pro (suite, annonce, « rendre ») ; un Solo, payé à part, n’en a pas', async () => {
    const store = new PgAbonnementsOffreStore(pool);
    const fin = new Date('2099-01-01T00:00:00Z');
    const numeros: string[] = [];
    const avecNumero = async (nom: string, abonnementId: string, formule: 'pro' | 'solo'): Promise<string> => {
      const t = await espace(nom);
      await pro(t, abonnementId, null);
      await pool.query('update abonnements_offre set formule = $2, fin_prevue_le = $3 where stripe_subscription_id = $1', [abonnementId, formule, fin]);
      const numero = `3398${String(Date.now()).slice(-6)}${numeros.length}`;
      numeros.push(numero);
      await pool.query(
        `insert into numeros_fournis (numero, didww_did_id, statut, tenant_id, attribue_le) values ($1, $2, 'attribue', $3, now())`,
        [numero, `did-itest-${numero}`, t],
      );
      return t;
    };
    try {
      const p = await avecNumero('itest-offre-suite-pro', 'sub_itestsuitepro', 'pro');
      const s = await avecNumero('itest-offre-suite-solo', 'sub_itestsuitesolo', 'solo');
      expect(await store.suiteDuNumero(p)).toEqual({ finPrevueLe: fin, rendreNumero: false });
      expect(await store.suiteDuNumero(s)).toBeNull();
      const annonces = (await store.aAnnoncer()).map((a) => a.abonnementId);
      expect(annonces).toContain('sub_itestsuitepro');
      expect(annonces).not.toContain('sub_itestsuitesolo');
      expect(await store.rendreLeNumero(p, true)).toBe(true);
      expect(await store.rendreLeNumero(s, true)).toBe(false);
      expect((await pool.query('select rendre_numero from abonnements_offre where stripe_subscription_id = $1', ['sub_itestsuitesolo'])).rows[0]).toEqual({ rendre_numero: false });
    } finally {
      await pool.query('delete from numeros_fournis where numero = any($1::text[])', [numeros]);
    }
  });

  it('🔴 les alertes de /ops : un Pro payé vivant, un numéro payé à part, un numéro fourni que plus rien ne couvrirait', async () => {
    const t = await espace('itest-offre-alertes');
    expect(await offres.alertes(t)).toEqual({
      proPayeVivant: false, numeroSeulVivant: false, numeroFourniSansCouverture: false, ligneCreditWhatsappSansCredit: false,
      optionCreditWhatsappSansDroit: false, optionCreditWhatsappVivante: false,
    });
    const numero = `3399${String(Date.now()).slice(-7)}`;
    await pool.query(
      `insert into numeros_fournis (numero, didww_did_id, statut, tenant_id, attribue_le) values ($1, $2, 'attribue', $3, now())`,
      [numero, `did-itest-${numero}`, t],
    );
    try {
      expect(await offres.alertes(t)).toEqual({
        proPayeVivant: false, numeroSeulVivant: false, numeroFourniSansCouverture: true, ligneCreditWhatsappSansCredit: false,
        optionCreditWhatsappSansDroit: false, optionCreditWhatsappVivante: false,
      });
      await pro(t, 'sub_itestalertespro', null);
      await pool.query("insert into abonnements_numero (stripe_subscription_id, tenant_id, livemode, statut) values ('sub_itestalertesnum', $1, true, 'actif')", [t]);
      expect(await offres.alertes(t)).toEqual({
        proPayeVivant: true, numeroSeulVivant: true, numeroFourniSansCouverture: false, ligneCreditWhatsappSansCredit: false,
        optionCreditWhatsappSansDroit: false, optionCreditWhatsappVivante: false,
      });
    } finally {
      await pool.query('delete from numeros_fournis where numero = $1', [numero]);
    }
  });

  it('🔴 l’alerte du Crédit WhatsApp (2026-11-02) : un numéro sur une ligne active et moins d’un euro ; arrêtée, retirée ou couverte, rien', async () => {
    const t = await espace('itest-offre-alerte-credit-wa');
    const pn = `pn-itest-alerte-${Date.now()}`;
    const sansCredit = async () => (await offres.alertes(t)).ligneCreditWhatsappSansCredit;
    expect(await sansCredit()).toBe(false);
    await pool.query(`insert into lignes_credit_whatsapp (tenant_id, phone_number_id, origine, note) values ($1, $2, 'ops', 'itest')`, [t, pn]);
    expect(await sansCredit()).toBe(true);
    // Sous l'euro de la reprise : toujours vrai ; à l'euro, couvert.
    await pool.query('insert into credits_whatsapp (tenant_id, solde_micro_eur) values ($1, 999999)', [t]);
    expect(await sansCredit()).toBe(true);
    await pool.query('update credits_whatsapp set solde_micro_eur = 1000000 where tenant_id = $1', [t]);
    expect(await sansCredit()).toBe(false);
    // Une ligne arrêtée ne laisse déjà rien partir : rien de plus à dire au retrait de l'offre.
    await pool.query('update credits_whatsapp set solde_micro_eur = 0 where tenant_id = $1', [t]);
    await pool.query('update lignes_credit_whatsapp set arretee_le = now() where tenant_id = $1', [t]);
    expect(await sansCredit()).toBe(false);
    await pool.query('update lignes_credit_whatsapp set retiree_le = now() where tenant_id = $1', [t]);
    expect(await sansCredit()).toBe(false);
  });

  it('🔴 l’agent RCS ne se résout que pour une offre qui ouvre le RCS : un espace descendu au Business n’en a plus (spec Business)', async () => {
    const t = await espace('itest-offre-rcs', true);
    const suffixe = `${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
    await pool.query(
      `insert into rcs_agents (tenant_id, agent_id, brand_name, webhook_code, client_token_enc) values ($1, $2, 'itest', $3, 'x')`,
      [t, `agent-itest-${suffixe}`, `code-itest-${suffixe}`],
    );
    const agents = new PgRcsAgentStore(pool);
    expect(await agents.agentIdForTenant(t)).toBe(`agent-itest-${suffixe}`);
    expect(await agents.rcsOuvert(t)).toBe(true);
    await pool.query('update tenants set offre_entreprise = false, offre_business = true where id = $1', [t]);
    expect(await agents.agentIdForTenant(t)).toBeNull();
    expect(await agents.rcsOuvert(t)).toBe(false);
  });

  it('🔴 0257 : la limite d’utilisateurs du Business est positive, ou vide', async () => {
    const t = await espace('itest-offre-business-util');
    await expect(pool.query('update tenants set business_utilisateurs = 0 where id = $1', [t])).rejects.toThrow(/tenants_business_utilisateurs_chk/);
    await pool.query('update tenants set business_utilisateurs = 6 where id = $1', [t]);
  });

  it('🔴 0257 : la fin du numéro portée par /ops s’écrit ops_…, un identifiant quelconque reste refusé', async () => {
    const t = await espace('itest-offre-ops-numero');
    await pool.query(
      "insert into abonnements_numero (stripe_subscription_id, tenant_id, livemode, statut, fini_le) values ('ops_itestfinparops', $1, true, 'resilie', now())",
      [t],
    );
    await expect(pool.query(
      "insert into abonnements_numero (stripe_subscription_id, tenant_id, livemode, statut) values ('cus_itestinvalide', $1, true, 'actif')",
      [t],
    )).rejects.toThrow(/abonnements_numero_id_chk/);
  });

  it('une fin sans raison connue est refusée, une raison sans fin aussi', async () => {
    const t = await espace('itest-offre-raison');
    await expect(pool.query(
      `insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, fin_raison) values ('sub_itestraison', $1, 'an', true, 'impaye')`,
      [t],
    )).rejects.toThrow(/abonnements_offre_fin_raison_chk/);
  });

  it('🔴 l’usage compte ce que les gardes comptent : fiches actives, automations allumées du client, membres actifs', async () => {
    const t = await espace('itest-offre-usage');
    const contacts = new PgContactStore(pool);
    const tel = (n: number) => `+3369991${String(n).padStart(4, '0')}`;
    for (const n of [1, 2, 3]) {
      await contacts.upsertByPhoneReturningId({ tenantId: t, phoneE164: tel(n), profileName: null, fields: {}, optInStatus: 'unknown' });
    }
    await pool.query('update contacts set deleted_at = now() where tenant_id = $1 and phone_e164 = $2', [t, tel(3)]);
    // Née d'un entrant : comptée dans toutes les offres (décisions de Julien du 2026-10-25, du 2026-11-13 et du
    // 2026-11-25).
    await contacts.upsertFromInbound(t, tel(4).slice(1), 'Inconnu');

    const wf = (await pool.query<{ id: string }>(`insert into workflows (tenant_id, name) values ($1, 'itest-usage') returning id`, [t])).rows[0]!.id;
    const automations = new PgAutomationStore(pool);
    const entree = (enabled: boolean, possedePar?: string): AutomationInput => ({ rayon: 'general',
      name: 'a', enabled, triggerKind: 'tag_added', triggerConfig: { tag: 'x' }, conditionGroup: null,
      workflowId: wf, startNodeId: null, cooldownSeconds: null, ...(possedePar ? { possedePar } : {}),
    });
    await automations.create(t, entree(true));
    await automations.create(t, entree(false));
    await automations.create(t, entree(true, 'channelsme_link'));
    // Menu « Scénario », lot 6 : une ligne HubSpot allumée ne compte pas (son plafond est par ligne, décision 36).
    await automations.create(t, { ...entree(true), rayon: 'hubspot' });

    const users = new PgUserStore(pool);
    await users.createPending(t, 'itest-usage-1@offre.test', 'admin');
    const b = await users.createPending(t, 'itest-usage-2@offre.test', 'agent');
    await users.createPending(t, 'itest-usage-3@offre.test', 'agent');
    expect(await users.setDisabled(t, b.id, true)).toBe('ok');

    // Un espace sans Pro ni Entreprise est en Free : les deux fiches créées actives et celle de l'entrant.
    expect(await offres.usage(t)).toEqual({ contacts: 3, automations: 1, membres: 2 });
    // En Pro (2026-11-13), la fiche née d'un entrant compte aussi.
    await pro(t, 'sub_itestoffreusage', null);
    expect(await offres.usage(t)).toEqual({ contacts: 3, automations: 1, membres: 2 });
    // 🔴 En Entreprise aussi, depuis le 2026-11-25.
    expect(await offres.ecrireEntreprise(t, { entreprise: true, utilisateurs: null, conservationJours: null })).toBe(true);
    expect(await offres.usage(t)).toEqual({ contacts: 3, automations: 1, membres: 2 });
  });

  it('🔴 l’exploitation pose puis retire l’Entreprise, sa limite et sa conservation, sans toucher aux autres réglages', async () => {
    const t = await espace('itest-offre-ops');
    // Un espace sans ligne de réglages (7 sur 9 en production) : l'écriture la crée.
    expect(await offres.lireEntreprise(t)).toEqual({ entreprise: false, utilisateurs: null, conservationJours: null, contacts: null, commissionPct: null, business: false, utilisateursBusiness: null, contactsBusiness: null, businessEssaiFinLe: null, commissionMessagesPct: null, plafondIaMoisEuros: null, remplacerAnciens: false, contactsInactifsJours: null, agenceDuMarchand: null });
    expect(await offres.ecrireEntreprise(t, { entreprise: true, utilisateurs: 10, conservationJours: 365 })).toBe(true);
    expect(await offres.lireEntreprise(t)).toEqual({ entreprise: true, utilisateurs: 10, conservationJours: 365, contacts: null, commissionPct: null, business: false, utilisateursBusiness: null, contactsBusiness: null, businessEssaiFinLe: null, commissionMessagesPct: null, plafondIaMoisEuros: null, remplacerAnciens: false, contactsInactifsJours: null, agenceDuMarchand: null });
    expect((await offres.offreDe(t)).droits.limites.utilisateurs).toBe(10);
    // La conservation posée est celle que la vue affiche (relecture finale du lot 6).
    expect((await offres.offreDe(t)).droits.limites.conservationJours).toBe(365);

    await pool.query('update tenant_settings set agents_peuvent_prendre = true where tenant_id = $1', [t]);
    expect(await offres.ecrireEntreprise(t, { entreprise: false, utilisateurs: null, conservationJours: null })).toBe(true);
    expect(await offres.lireEntreprise(t)).toEqual({ entreprise: false, utilisateurs: null, conservationJours: null, contacts: null, commissionPct: null, business: false, utilisateursBusiness: null, contactsBusiness: null, businessEssaiFinLe: null, commissionMessagesPct: null, plafondIaMoisEuros: null, remplacerAnciens: false, contactsInactifsJours: null, agenceDuMarchand: null });
    expect((await offres.offreDe(t)).offre).toBe('base');
    const r = await pool.query<{ p: boolean }>('select agents_peuvent_prendre as p from tenant_settings where tenant_id = $1', [t]);
    expect(r.rows[0]!.p).toBe(true);
  });

  it('les contacts et la commission d’une Entreprise : écrits, relus, appliqués à l’offre ; absents, inchangés (spec offres v2)', async () => {
    const t = await espace('itest-offre-reglages');
    expect(await offres.ecrireEntreprise(t, { entreprise: true, utilisateurs: null, contacts: 20000, commissionPct: 7 })).toBe(true);
    expect(await offres.lireEntreprise(t)).toMatchObject({ contacts: 20000, commissionPct: 7 });
    const droits = (await offres.offreDe(t)).droits.limites;
    expect(droits.contacts).toBe(20000);
    expect(droits.commissionPct).toBe(7);
    expect(await offres.ecrireEntreprise(t, { entreprise: true, utilisateurs: 5 })).toBe(true);
    expect(await offres.lireEntreprise(t)).toMatchObject({ utilisateurs: 5, contacts: 20000, commissionPct: 7 });
    expect(await offres.ecrireEntreprise(t, { entreprise: true, utilisateurs: 5, contacts: null, commissionPct: null })).toBe(true);
    expect((await offres.offreDe(t)).droits.limites.commissionPct).toBe(10);
    // Le plafond de sécurité de l'IA (0268) : en euros entiers à l'écran, en micro-euros en base ; absent, inchangé ;
    // nul, le défaut de l'instance revient.
    expect(await offres.ecrireEntreprise(t, { entreprise: true, utilisateurs: 5, plafondIaMoisEuros: 150 })).toBe(true);
    expect(await offres.lireEntreprise(t)).toMatchObject({ plafondIaMoisEuros: 150 });
    const { rows } = await pool.query<{ p: string }>('select entreprise_plafond_ia_micro_eur as p from tenants where id = $1', [t]);
    expect(Number(rows[0]!.p)).toBe(150_000_000);
    expect(await offres.ecrireEntreprise(t, { entreprise: true, utilisateurs: 5 })).toBe(true);
    expect(await offres.lireEntreprise(t)).toMatchObject({ plafondIaMoisEuros: 150 });
    expect(await offres.ecrireEntreprise(t, { entreprise: true, utilisateurs: 5, plafondIaMoisEuros: null })).toBe(true);
    expect(await offres.lireEntreprise(t)).toMatchObject({ plafondIaMoisEuros: null });
    // Le plus ancien laisse sa place (0322, lot 2 du 2026-11-24) : écrit dans les réglages de l'espace sans toucher au
    // reste, relu par la fiche d'offre ; absent, inchangé.
    expect(await offres.ecrireEntreprise(t, { entreprise: true, utilisateurs: 5, remplacerAnciens: true })).toBe(true);
    expect(await offres.lireEntreprise(t)).toMatchObject({ remplacerAnciens: true, plafondIaMoisEuros: null });
    expect(await offres.ecrireEntreprise(t, { entreprise: true, utilisateurs: 5 })).toBe(true);
    expect(await offres.lireEntreprise(t)).toMatchObject({ remplacerAnciens: true });
    // Les contacts sans message depuis X jours (0352, 2026-12-07) : de même, écrits sans toucher au reste ; absents,
    // inchangés ; `null`, éteints.
    expect(await offres.ecrireEntreprise(t, { entreprise: true, utilisateurs: 5, contactsInactifsJours: 30 })).toBe(true);
    expect(await offres.lireEntreprise(t)).toMatchObject({ contactsInactifsJours: 30, remplacerAnciens: true });
    expect(await offres.ecrireEntreprise(t, { entreprise: true, utilisateurs: 5 })).toBe(true);
    expect(await offres.lireEntreprise(t)).toMatchObject({ contactsInactifsJours: 30 });
    expect(await offres.ecrireEntreprise(t, { entreprise: true, utilisateurs: 5, contactsInactifsJours: null })).toBe(true);
    expect(await offres.lireEntreprise(t)).toMatchObject({ contactsInactifsJours: null, remplacerAnciens: true });
  });

  it('🔴 les modèles du mois, comptés puis relus sur le VRAI compteur : la lecture ne dépend pas de l’horloge de la copie', async () => {
    // Relecture finale du lot 6 : la lecture comparait la fenêtre du mois au now() de la BASE, et la perdait dès que la
    // base était en avance d'une milliseconde sur la copie. Le compteur en mémoire partage l'horloge du test : seul ce
    // test-ci pouvait le voir.
    const t = await espace('itest-offre-modeles');
    const quota = new QuotaModeles({ offres, compteur: new PgCompteurDebit(pool) });
    expect((await quota.consommer(t)).ok).toBe(true);
    expect((await quota.consommer(t)).ok).toBe(true);
    expect(await quota.etatDuMois(t)).toEqual({ max: 1000, reste: 998 });
    await pool.query("delete from compteurs_debit where starts_with(cle, 'offre.modeles|' || $1)", [t]);
  });

  it('🔴 changer d’offre SANS conservation la laisse telle quelle : aucune purge ne se déclenche', async () => {
    const t = await espace('itest-offre-conservation');
    expect(await offres.ecrireEntreprise(t, { entreprise: true, utilisateurs: null, conservationJours: 0 })).toBe(true);
    expect(await offres.ecrireEntreprise(t, { entreprise: false, utilisateurs: null })).toBe(true);
    expect(await offres.lireEntreprise(t)).toEqual({ entreprise: false, utilisateurs: null, conservationJours: 0, contacts: null, commissionPct: null, business: false, utilisateursBusiness: null, contactsBusiness: null, businessEssaiFinLe: null, commissionMessagesPct: null, plafondIaMoisEuros: null, remplacerAnciens: false, contactsInactifsJours: null, agenceDuMarchand: null });
  });

  it('🔴 un Pro vivant couvre le numéro dans etatDeLEspace, sur le vrai SQL : ni fin ni libération (lot 6, B1, vigilance 4)', async () => {
    const t = await espace('itest-offre-couverture');
    await pool.query(
      "insert into abonnements_numero (stripe_subscription_id, tenant_id, livemode, statut, fini_le) values ('sub_itestcouvnum', $1, true, 'resilie', now() - interval '30 days')",
      [t],
    );
    const numeros = new PgAbonnementsNumeroStore(pool);
    // Sans Pro : la libération est déjà passée (fin il y a 30 jours).
    expect((await numeros.etatDeLEspace(t))?.liberationLe?.getTime()).toBeLessThan(Date.now());
    await pro(t, 'sub_itestcouvpro', null);
    expect(await numeros.etatDeLEspace(t)).toMatchObject({ etat: 'actif', finiLe: null, liberationLe: null });
  });

  it('🔴 un Business couvre le numéro dans etatDeLEspace, sur le vrai SQL ; retiré, la grâce de 7 jours part du retrait (spec Business)', async () => {
    const t = await espace('itest-offre-couverture-business');
    await pool.query(
      "insert into abonnements_numero (stripe_subscription_id, tenant_id, livemode, statut, fini_le) values ('sub_itestcouvbiz', $1, true, 'resilie', now() - interval '30 days')",
      [t],
    );
    const numeros = new PgAbonnementsNumeroStore(pool);
    expect((await numeros.etatDeLEspace(t))?.liberationLe?.getTime()).toBeLessThan(Date.now());
    await pool.query('update tenants set offre_business = true where id = $1', [t]);
    expect(await numeros.etatDeLEspace(t)).toMatchObject({ etat: 'actif', finiLe: null, liberationLe: null });
    const retrait = new Date(Date.now() - 3 * 24 * 3_600_000);
    await pool.query('update tenants set offre_business = false, business_quitte_le = $2 where id = $1', [t, retrait]);
    const e = await numeros.etatDeLEspace(t);
    expect(e?.finiLe?.getTime()).toBe(retrait.getTime());
    expect(e?.liberationLe?.getTime()).toBe(retrait.getTime() + 7 * 24 * 3_600_000);
  });

  it('🔴 porter la fin par /ops : une ligne ops_ finie, une seule, que le lot 4 lit comme une fin (spec Business)', async () => {
    const t = await espace('itest-offre-porter-ops');
    const numeros = new PgAbonnementsNumeroStore(pool);
    const fin = new Date(Date.now() - 24 * 3_600_000);
    expect(await numeros.porterLaFinParLOps({ tenantId: t, livemode: true, finiLe: fin })).toBe(true);
    expect(await numeros.porterLaFinParLOps({ tenantId: t, livemode: true, finiLe: fin })).toBe(false);
    const lignes = (await pool.query<{ stripe_subscription_id: string; statut: string }>(
      'select stripe_subscription_id, statut from abonnements_numero where tenant_id = $1', [t],
    )).rows;
    expect(lignes).toHaveLength(1);
    expect(lignes[0]!.stripe_subscription_id).toMatch(/^ops_[A-Za-z0-9]+$/);
    expect(lignes[0]!.statut).toBe('resilie');
    expect((await numeros.etatDeLEspace(t))?.liberationLe?.getTime()).toBe(fin.getTime() + 7 * 24 * 3_600_000);
  });

  describe('le numéro inclus dans le Pro (lot 6, B2b)', () => {
    it('🔴 porter la fin par le Pro : une ligne finie au nom du Pro pour un espace qui n’a jamais eu de numéro seul, une seule fois', async () => {
      const t = await espace('itest-offre-porter');
      const numeros = new PgAbonnementsNumeroStore(pool);
      const fin = new Date(Date.now() - 2 * 24 * 3_600_000);
      await pro(t, 'sub_itestporterpro', fin);
      expect(await numeros.porterLaFinParLePro({ tenantId: t, abonnementPro: 'sub_itestporterpro', livemode: true, finiLe: fin })).toBe(true);
      // Rejouée (Stripe rejoue la fin) : rien de plus.
      expect(await numeros.porterLaFinParLePro({ tenantId: t, abonnementPro: 'sub_itestporterpro', livemode: true, finiLe: fin })).toBe(false);
      const lignes = (await pool.query('select stripe_subscription_id, statut, fini_le from abonnements_numero where tenant_id = $1', [t])).rows;
      expect(lignes).toEqual([{ stripe_subscription_id: 'sub_itestporterpro', statut: 'resilie', fini_le: fin }]);
      // Le lot 4 la lit comme un abonnement fini à la fin du Pro : libération 7 jours après.
      const e = await numeros.etatDeLEspace(t);
      expect(e?.finiLe?.getTime()).toBe(fin.getTime());
      expect(e?.liberationLe?.getTime()).toBe(fin.getTime() + 7 * 24 * 3_600_000);
    });

    it('🔴 un espace qui a déjà une ligne de numéro n’en reçoit pas d’autre : la couverture y reporte déjà la fin du Pro', async () => {
      const t = await espace('itest-offre-porter-deja');
      await pool.query(
        "insert into abonnements_numero (stripe_subscription_id, tenant_id, livemode, statut, fini_le) values ('sub_itestporterancien', $1, true, 'resilie', now() - interval '40 days')",
        [t],
      );
      const numeros = new PgAbonnementsNumeroStore(pool);
      expect(await numeros.porterLaFinParLePro({ tenantId: t, abonnementPro: 'sub_itestporterpro2', livemode: true, finiLe: new Date() })).toBe(false);
      expect((await pool.query('select count(*)::int as n from abonnements_numero where tenant_id = $1', [t])).rows[0].n).toBe(1);
    });

    it('🔴 J1 : une vieille ligne LIBÉRÉE n’empêche pas la ligne portée : le numéro neuf du Pro suit le lot 4', async () => {
      // Un numéro seul abandonné puis libéré, un Pro, un numéro NEUF sans payer, et la fin du Pro : sans ligne portée, le
      // numéro neuf ne serait jamais suspendu ni libéré (la vieille ligne se lit « libéré »).
      const t = await espace('itest-offre-porter-libere');
      await pool.query(
        `insert into abonnements_numero (stripe_subscription_id, tenant_id, livemode, statut, fini_le, libere_le, cree_le)
         values ('sub_itestporterlibere', $1, true, 'resilie', now() - interval '60 days', now() - interval '50 days', now() - interval '90 days')`,
        [t],
      );
      const numeros = new PgAbonnementsNumeroStore(pool);
      const fin = new Date(Date.now() - 3_600_000);
      expect(await numeros.porterLaFinParLePro({ tenantId: t, abonnementPro: 'sub_itestporterpro3', livemode: true, finiLe: fin })).toBe(true);
      const e = await numeros.etatDeLEspace(t);
      expect(e?.abonnementId).toBe('sub_itestporterpro3');
      expect(e?.libereLe).toBeNull();
      expect(e?.liberationLe?.getTime()).toBe(fin.getTime() + 7 * 24 * 3_600_000);
      expect(await numeros.aSurveiller()).toContain(t);
    });

    it('🔴 J5 : au passage en Pro, les avis de suspension et le rappel de l’espace sont oubliés ; la libération et l’espace voisin, non', async () => {
      const t = await espace('itest-offre-avis');
      const voisin = await espace('itest-offre-avis-voisin');
      for (const [id, tenant] of [['sub_itestavis', t], ['sub_itestavisvoisin', voisin]] as const) {
        await pool.query("insert into abonnements_numero (stripe_subscription_id, tenant_id, livemode, statut) values ($1, $2, true, 'actif')", [id, tenant]);
        for (const avis of ['suspension_telegram', 'suspension_mail', 'rappel_liberation_mail', 'liberation_mail']) {
          await pool.query('insert into abonnements_numero_avis (stripe_subscription_id, avis) values ($1, $2)', [id, avis]);
        }
      }
      await new PgAbonnementsNumeroStore(pool).oublierAvisDeSuspension(t);
      const restes = async (id: string) => (await pool.query<{ avis: string }>(
        'select avis from abonnements_numero_avis where stripe_subscription_id = $1 order by avis', [id],
      )).rows.map((r) => r.avis);
      expect(await restes('sub_itestavis')).toEqual(['liberation_mail']);
      expect(await restes('sub_itestavisvoisin')).toEqual(['liberation_mail', 'rappel_liberation_mail', 'suspension_mail', 'suspension_telegram']);
    });

    /** Un numéro fourni attribué à l'espace (le chiffre varie par appel : la colonne est unique). */
    let numeroSuivant = 447700900100;
    async function attribuerUnNumero(tenantId: string): Promise<string> {
      numeroSuivant += 1;
      await pool.query(
        "insert into numeros_fournis (numero, didww_did_id, statut, tenant_id, attribue_le) values ($1, $2, 'attribue', $3, now())",
        [String(numeroSuivant), `itest-did-${numeroSuivant}`, tenantId],
      );
      return String(numeroSuivant);
    }

    it('🔴 J8 : un numéro APPORTÉ, c’est un numéro relié qui n’est pas le numéro fourni, chiffres comparés', async () => {
      const t = await espace('itest-offre-apporte');
      const numeros = new PgAbonnementsNumeroStore(pool);
      const pn = `itest-pn-apporte-${t}`;
      const waba = `itest-waba-apporte-${t}`;
      // Un numéro relié pointe vers son compte WhatsApp Business (clé étrangère `phone_numbers_waba_id_fkey`).
      await pool.query(`insert into waba (id, tenant_id, name) values ($1, $2, 'itest')`, [waba, t]);
      try {
        expect(await numeros.numeroApporte(t)).toBe(false);
        const fourni = await attribuerUnNumero(t);
        expect(await numeros.numeroApporte(t)).toBe(false);
        // Relié par le numéro fourni, écrit comme Meta l'affiche : ce n'est pas un numéro apporté.
        await pool.query(
          `insert into phone_numbers (id, tenant_id, waba_id, display_phone_number, status) values ($1, $2, $3, $4, 'CONNECTED')`,
          [pn, t, waba, `+${fourni.slice(0, 2)} ${fourni.slice(2, 6)} ${fourni.slice(6)}`],
        );
        expect(await numeros.numeroApporte(t)).toBe(false);
        await pool.query(`update phone_numbers set display_phone_number = '+33 6 00 00 00 99' where id = $1`, [pn]);
        expect(await numeros.numeroApporte(t)).toBe(true);
      } finally {
        await pool.query('delete from phone_numbers where id = $1', [pn]);
        await pool.query('delete from waba where id = $1', [waba]);
      }
    });

    it('🔴 lot 2 du 2026-11-17 : le Pro EN ESSAI (fin à venir, vivant) ; un essai passé, écourté ou un Pro fini ne l’est plus', async () => {
      const t = await espace('itest-offre-essai');
      const pros = new PgAbonnementsOffreStore(pool);
      expect(await pros.enEssai(t)).toBeNull();
      await pro(t, 'sub_itestlot2essai', null);
      // Payé dès le départ (aucune fin d'essai) : pas en essai.
      expect(await pros.enEssai(t)).toBeNull();
      await pool.query(`update abonnements_offre set essai_fin_le = now() + interval '10 days' where stripe_subscription_id = 'sub_itestlot2essai'`);
      expect(await pros.enEssai(t)).toEqual({ abonnementId: 'sub_itestlot2essai', livemode: true });
      // L'essai écourté (`noterFinEssai`, trial_end=now) : la fin ramenée à maintenant, il n'est plus en essai.
      await pros.noterFinEssai('sub_itestlot2essai', new Date(Date.now() - 1000));
      expect(await pros.enEssai(t)).toBeNull();
      // Un Pro fini, même avec une fin d'essai à venir, ne compte pas.
      await pool.query(`update abonnements_offre set essai_fin_le = now() + interval '10 days', fini_le = now() where stripe_subscription_id = 'sub_itestlot2essai'`);
      expect(await pros.enEssai(t)).toBeNull();
    });

    it('🔴 2026-12-17 : un SOLO en essai n’est pas « le Pro en essai » (ni remise du numéro, ni numéro inclus, ni « déduits du Pro »)', async () => {
      const t = await espace('itest-offre-essai-solo');
      const pros = new PgAbonnementsOffreStore(pool);
      await pro(t, 'sub_itestsoloessai', null);
      await pool.query(`update abonnements_offre set essai_fin_le = now() + interval '5 days', formule = 'solo' where stripe_subscription_id = 'sub_itestsoloessai'`);
      expect(await pros.enEssai(t)).toBeNull();
      // Le même abonnement en Pro : en essai.
      await pool.query(`update abonnements_offre set formule = 'pro' where stripe_subscription_id = 'sub_itestsoloessai'`);
      expect(await pros.enEssai(t)).toEqual({ abonnementId: 'sub_itestsoloessai', livemode: true });
    });

    it('🔴 2026-12-17 : l’essai sans carte se pose UNE fois, ne se repousse pas, se termine au paiement ; le worker réclame chaque fin et chaque rappel une fois', async () => {
      const t = await espace('itest-essai-sans-carte');
      const essais = new PgEssaisStore(pool);
      expect(await essais.essaiDe(t)).toBeNull();
      const premier = await essais.demarrer(t, 'pro', 14);
      expect(premier.pose).toBe(true);
      expect(premier.essai.formule).toBe('pro');
      // Sans numéro, il attend : ce test-ci suit un essai LANCÉ (la connexion simulée par sa fin posée).
      await pool.query(`update tenants set essai_fin_le = essai_debut_le + interval '14 days' where id = $1`, [t]);
      expect(Math.round(((await essais.essaiDe(t))!.finLe!.getTime() - premier.essai.debutLe.getTime()) / 86_400_000)).toBe(14);
      // Un second appel, même d'une autre formule, ne pose rien et rend l'essai tel qu'il est.
      const second = await essais.demarrer(t, 'solo', 7);
      expect(second).toEqual({ pose: false, essai: await essais.essaiDe(t) });
      expect((await offres.offreDe(t)).offre).toBe('pro');
      // Le rappel : seulement à moins de 48 h de la fin, et une seule fois.
      const mien = async (reclamer: () => Promise<{ tenantId: string } | null>) => {
        const pris: string[] = [];
        for (let e = await reclamer(); e !== null; e = await reclamer()) pris.push(e.tenantId);
        return pris.filter((x) => x === t);
      };
      expect(await mien(() => essais.reclamerUnRappel())).toEqual([]);
      await pool.query(`update tenants set essai_debut_le = now() - interval '13 days', essai_fin_le = now() + interval '30 hours' where id = $1`, [t]);
      expect(await mien(() => essais.reclamerUnRappel())).toEqual([t]);
      expect(await mien(() => essais.reclamerUnRappel())).toEqual([]);
      // La fin : pas avant l'échéance, puis une seule fois ; l'espace est en Free sans que rien ne l'ait basculé.
      expect(await mien(() => essais.reclamerUneFin())).toEqual([]);
      await pool.query(`update tenants set essai_fin_le = now() - interval '1 minute' where id = $1`, [t]);
      expect((await offres.offreDe(t)).offre).toBe('base');
      expect(await mien(() => essais.reclamerUneFin())).toEqual([t]);
      expect(await mien(() => essais.reclamerUneFin())).toEqual([]);
      // Un essai fini ne se reprend pas.
      expect((await essais.demarrer(t, 'pro', 14)).pose).toBe(false);
      // Terminé par un paiement : la fin ramenée à maintenant et marquée traitée, le worker n'a plus rien à dire.
      const paye = await espace('itest-essai-sans-carte-paye');
      await essais.demarrer(paye, 'solo', 7);
      expect(await essais.terminer(paye)).toBe(true);
      expect(await essais.terminer(paye)).toBe(false);
      expect((await essais.essaiDe(paye))!.finLe!.getTime()).toBeLessThanOrEqual(Date.now() + 2000);
      expect(await mien(async () => { const e = await essais.reclamerUneFin(); return e && e.tenantId === paye ? e : null; })).toEqual([]);
      expect(await essais.terminer(t)).toBe(false);
    });

    it('🔴 2026-12-18 : l’essai démarre à la connexion du numéro ; en attente, il se change ou s’abandonne, n’expire ni ne se rappelle', async () => {
      const t = await espace('itest-essai-attente');
      const essais = new PgEssaisStore(pool);
      const mien = async (reclamer: () => Promise<{ tenantId: string } | null>) => {
        const pris: string[] = [];
        for (let e = await reclamer(); e !== null; e = await reclamer()) pris.push(e.tenantId);
        return pris.filter((x) => x === t);
      };
      // Sans numéro : en attente, sans fin ; l'espace a déjà la formule choisie.
      const solo = await essais.demarrer(t, 'solo', 7);
      expect(solo).toMatchObject({ pose: true, essai: { formule: 'solo', finLe: null } });
      expect((await offres.offreDe(t)).offre).toBe('solo');
      // La même formule ne repose rien ; une autre la remplace.
      expect((await essais.demarrer(t, 'solo', 7)).pose).toBe(false);
      expect(await essais.demarrer(t, 'pro', 14)).toMatchObject({ pose: true, essai: { formule: 'pro', finLe: null } });
      expect((await offres.offreDe(t)).offre).toBe('pro');
      // Ni fin, ni rappel, ni ligne de crédit à libérer tant qu'il attend.
      expect(await mien(() => essais.reclamerUneFin())).toEqual([]);
      expect(await mien(() => essais.reclamerUnRappel())).toEqual([]);
      expect((await essais.finisAvecOption(50)).filter((x) => x === t)).toEqual([]);
      // Le retour en Free efface l'essai en attente, sans le consommer.
      expect(await essais.abandonner(t)).toBe('abandonne');
      expect(await essais.essaiDe(t)).toBeNull();
      expect((await offres.offreDe(t)).offre).toBe('base');
      expect(await essais.abandonner(t)).toBe('aucun');
      // Rechoisi, puis le numéro connecté : le worker le lance, 14 jours à partir de maintenant.
      await essais.demarrer(t, 'pro', 14);
      expect((await essais.lancerEnAttente({ solo: 7, pro: 14 })).filter((e) => e.tenantId === t)).toEqual([]);
      await pool.query(`insert into waba (id, tenant_id, name) values ('itest-essai-attente-waba', $1, 'itest')`, [t]);
      await pool.query(`insert into phone_numbers (id, tenant_id, waba_id, display_phone_number, status) values ('itest-essai-attente-pn', $1, 'itest-essai-attente-waba', '+33 6 00 00 00 01', 'CONNECTED')`, [t]);
      const lances = (await essais.lancerEnAttente({ solo: 7, pro: 14 })).filter((e) => e.tenantId === t);
      expect(lances).toHaveLength(1);
      const lance = (await essais.essaiDe(t))!;
      expect(Math.round((lance.finLe!.getTime() - Date.now()) / 86_400_000)).toBe(14);
      expect((await essais.lancerEnAttente({ solo: 7, pro: 14 })).filter((e) => e.tenantId === t)).toEqual([]);
      // Lancé, il est unique : ni changé, ni abandonné.
      expect((await essais.demarrer(t, 'solo', 7)).pose).toBe(false);
      expect(await essais.abandonner(t)).toBe('lance');
      // Un espace qui a déjà son numéro : l'essai part tout de suite.
      const avecNumero = await espace('itest-essai-numero-deja');
      await pool.query(`insert into waba (id, tenant_id, name) values ('itest-essai-deja-waba', $1, 'itest')`, [avecNumero]);
      await pool.query(`insert into phone_numbers (id, tenant_id, waba_id, display_phone_number, status) values ('itest-essai-deja-pn', $1, 'itest-essai-deja-waba', '+33 6 00 00 00 02', 'CONNECTED')`, [avecNumero]);
      expect((await essais.demarrer(avecNumero, 'solo', 7)).essai.finLe).not.toBeNull();
      // 🔴 Une ligne de crédit prise pendant un essai Pro en attente le retient : ni Solo, ni Free (relecture du 2026-12-18).
      const ligne = await espace('itest-essai-attente-ligne');
      await essais.demarrer(ligne, 'pro', 14);
      await pool.query(`insert into options_credit_whatsapp (stripe_subscription_id, tenant_id, livemode, places, cree_le) values ('sub_itestessaiattente', $1, true, 1, now())`, [ligne]);
      expect(await essais.demarrer(ligne, 'solo', 7)).toMatchObject({ pose: false, ligne: true, essai: { formule: 'pro' } });
      expect(await essais.abandonner(ligne)).toBe('ligne');
      expect((await offres.offreDe(ligne)).offre).toBe('pro');
      // Payé pendant l'attente : l'essai se termine.
      const paye = await espace('itest-essai-attente-paye');
      await essais.demarrer(paye, 'pro', 14);
      expect(await essais.terminer(paye)).toBe(true);
      expect((await essais.essaiDe(paye))!.finLe!.getTime()).toBeLessThanOrEqual(Date.now() + 2000);
    });

    it('🔴 2026-12-24 : l’essai démarre aussi au premier visiteur du site, sans aucun numéro ; une fiche importée ne le lance pas', async () => {
      const essais = new PgEssaisStore(pool);
      const visiteur = (tenant: string, fin: string) =>
        pool.query('insert into contacts (tenant_id, visiteur_id) values ($1, $2)', [tenant, `site_${fin.padStart(32, '0')}`]);
      const lancer = async (...ids: string[]) => (await essais.lancerEnAttente({ solo: 7, pro: 14 })).filter((e) => ids.includes(e.tenantId));
      const t = await espace('itest-essai-chat');
      expect((await essais.demarrer(t, 'solo', 7)).essai.finLe).toBeNull();
      await pool.query(`insert into contacts (tenant_id, phone_e164) values ($1, '+33600000003')`, [t]);
      expect(await lancer(t)).toEqual([]);
      await visiteur(t, 'a1');
      expect(await lancer(t)).toEqual([{ tenantId: t, formule: 'solo', finLe: expect.any(Date), parLeChat: true }]);
      expect(Math.round(((await essais.essaiDe(t))!.finLe!.getTime() - Date.now()) / 86_400_000)).toBe(7);
      expect(await lancer(t)).toEqual([]);
      // Choisi APRÈS un premier visiteur, il part tout de suite.
      const dejaVisite = await espace('itest-essai-chat-deja');
      await visiteur(dejaVisite, 'a2');
      expect((await essais.demarrer(dejaVisite, 'pro', 14)).essai.finLe).not.toBeNull();
      // Un espace qui a les deux : c'est son numéro qui se dit.
      const lesDeux = await espace('itest-essai-chat-et-numero');
      await essais.demarrer(lesDeux, 'pro', 14);
      await visiteur(lesDeux, 'a3');
      await pool.query(`insert into waba (id, tenant_id, name) values ('itest-essai-chat-waba', $1, 'itest')`, [lesDeux]);
      await pool.query(`insert into phone_numbers (id, tenant_id, waba_id, display_phone_number, status) values ('itest-essai-chat-pn', $1, 'itest-essai-chat-waba', '+33 6 00 00 00 04', 'CONNECTED')`, [lesDeux]);
      expect(await lancer(lesDeux)).toEqual([{ tenantId: lesDeux, formule: 'pro', finLe: expect.any(Date) }]);
    });

    it('🔴 2026-12-18 : la ligne de crédit d’un essai PRO terminé sans paiement se retrouve ; jamais pendant l’essai, pour un espace qui paie, ni pour une option née après la fin', async () => {
      const essais = new PgEssaisStore(pool);
      const fini = await espace('itest-essai-option-fini');
      const enCours = await espace('itest-essai-option-en-cours');
      const paye = await espace('itest-essai-option-paye');
      const apres = await espace('itest-essai-option-apres');
      const sansOption = await espace('itest-essai-option-sans');
      const tous = [fini, enCours, paye, apres, sansOption];
      for (const t of tous) await essais.demarrer(t, 'pro', 14);
      // L'option prise il y a cinq jours, pendant l'essai ; celle de `apres`, payée après la fin (son cas à elle : payée sans droit).
      await pool.query(
        `insert into options_credit_whatsapp (stripe_subscription_id, tenant_id, livemode, places, cree_le) values
           ('sub_itestoptfini', $1, true, 1, now() - interval '5 days'), ('sub_itestoptencours', $2, true, 1, now() - interval '5 days'),
           ('sub_itestoptpaye', $3, true, 1, now() - interval '5 days'), ('sub_itestoptapres', $4, true, 1, now())`,
        [fini, enCours, paye, apres],
      );
      await pool.query(
        `update tenants set essai_debut_le = now() - interval '15 days', essai_fin_le = now() - interval '1 day' where id = any($1::uuid[])`,
        [[fini, paye, apres, sansOption]],
      );
      // `paye` a pris la formule Pro : une offre lui donne droit à l'option.
      await pro(paye, 'sub_itestoptpro', null);
      const miens = async () => (await essais.finisAvecOption(500)).filter((x) => tous.includes(x));
      expect(await miens()).toEqual([fini]);
      // Un Business posé par notre équipe y donne droit aussi.
      await pool.query(`update tenants set offre_business = true where id = $1`, [fini]);
      expect(await miens()).toEqual([]);
      await pool.query(`update tenants set offre_business = false where id = $1`, [fini]);
      expect(await miens()).toEqual([fini]);
      // La fin de droit écrite, l'espace ne revient pas au passage suivant.
      await pool.query(`update options_credit_whatsapp set fini_le = now(), fin_raison = 'fin_de_droit', statut = 'resilie' where stripe_subscription_id = 'sub_itestoptfini'`);
      expect(await miens()).toEqual([]);
    });

    it('🔴 2026-12-17 : un numéro payé pendant l’essai PRO sans carte (fenêtre comprise) ; avant lui, ou pendant un essai Solo, non', async () => {
      const t = await espace('itest-essai-sans-carte-numero');
      const solo = await espace('itest-essai-sans-carte-numero-solo');
      const numeros = new PgAbonnementsNumeroStore(pool);
      const essais = new PgEssaisStore(pool);
      await essais.demarrer(t, 'pro', 14);
      await essais.demarrer(solo, 'solo', 7);
      await pool.query(`update tenants set essai_debut_le = now() - interval '3 days' where id = any($1::uuid[])`, [[t, solo]]);
      await pool.query(
        `insert into abonnements_numero (stripe_subscription_id, tenant_id, livemode, cree_le) values
           ('sub_itestsanscartepend', $1, true, now() - interval '1 day'), ('sub_itestsanscartesolo', $2, true, now() - interval '1 day')`,
        [t, solo],
      );
      expect(await numeros.payePendantLEssaiSansCarte(t, 'sub_itestsanscartepend')).toBe(true);
      expect(await numeros.payePendantLEssai(t, 'sub_itestsanscartepend')).toBe(true);
      expect(await numeros.payePendantLEssaiSansCarte(solo, 'sub_itestsanscartesolo')).toBe(false);
      expect(await numeros.payePendantLEssai(solo, 'sub_itestsanscartesolo')).toBe(false);
      // Payé AVANT l'essai (un Free qui avait déjà son numéro) : il garde son avoir au prorata.
      await pool.query(`update abonnements_numero set cree_le = now() - interval '10 days' where stripe_subscription_id = 'sub_itestsanscartepend'`);
      expect(await numeros.payePendantLEssaiSansCarte(t, 'sub_itestsanscartepend')).toBe(false);
      // L'essai terminé par le paiement du Pro : le numéro né pendant l'essai le reste (la remise se lit sur la facture).
      await pool.query(`update abonnements_numero set cree_le = now() - interval '1 day' where stripe_subscription_id = 'sub_itestsanscartepend'`);
      await essais.terminer(t);
      expect(await numeros.payePendantLEssaiSansCarte(t, 'sub_itestsanscartepend')).toBe(true);
    });

    it('🔴 lot 2 du 2026-11-17 : un numéro payé PENDANT l’essai (fenêtre comprise), pas avant, ni pour un autre espace', async () => {
      const t = await espace('itest-offre-essai-numero');
      const autre = await espace('itest-offre-essai-numero-autre');
      const numeros = new PgAbonnementsNumeroStore(pool);
      await pro(t, 'sub_itestessainum', null);
      await pool.query(
        `update abonnements_offre set cree_le = now() - interval '5 days', essai_fin_le = now() + interval '9 days' where stripe_subscription_id = 'sub_itestessainum'`,
      );
      // Avant l'essai (un Free devenu Pro), pendant, et le même identifiant vu depuis un autre espace.
      await pool.query(
        `insert into abonnements_numero (stripe_subscription_id, tenant_id, livemode, cree_le) values
           ('sub_itestnumavant', $1, true, now() - interval '20 days'), ('sub_itestnumpendant', $2, true, now() - interval '2 days')`,
        [autre, t],
      );
      expect(await numeros.payePendantLEssai(t, 'sub_itestnumpendant')).toBe(true);
      expect(await numeros.payePendantLEssai(autre, 'sub_itestnumpendant')).toBe(false);
      // Un seul abonnement vivant par espace (index) : celui d'avant l'essai ne rejoint l'espace qu'une fois l'autre résilié.
      await pool.query(`update abonnements_numero set statut = 'resilie' where stripe_subscription_id = 'sub_itestnumpendant'`);
      await pool.query(`update abonnements_numero set tenant_id = $1 where stripe_subscription_id = 'sub_itestnumavant'`, [t]);
      expect(await numeros.payePendantLEssai(t, 'sub_itestnumavant')).toBe(false);
      // Lot 3 : le Pro FINI ne compte plus (sa remise est partie avec lui), même si l'essai couvrait le numéro.
      // La règle ne lit pas le statut de l'abonnement du numéro (résilié ici), seulement les dates et le Pro.
      expect(await numeros.payePendantLEssai(t, 'sub_itestnumpendant')).toBe(true);
      await pool.query(`update abonnements_offre set fini_le = now() where stripe_subscription_id = 'sub_itestessainum'`);
      expect(await numeros.payePendantLEssai(t, 'sub_itestnumpendant')).toBe(false);
      await pool.query(`update abonnements_offre set fini_le = null where stripe_subscription_id = 'sub_itestessainum'`);
      // Un Pro payé dès le départ (aucune fin d'essai) : aucun numéro n'a été payé « pendant son essai ».
      await pool.query(`update abonnements_offre set essai_fin_le = null where stripe_subscription_id = 'sub_itestessainum'`);
      expect(await numeros.payePendantLEssai(t, 'sub_itestnumpendant')).toBe(false);
    });

    it('🔴 rendre le numéro à la fin du Pro : posé et retiré sur le Pro VIVANT seulement ; la suite du numéro le dit', async () => {
      const t = await espace('itest-offre-rendre');
      const pros = new PgAbonnementsOffreStore(pool);
      expect(await pros.rendreLeNumero(t, true)).toBe(false);
      expect(await pros.suiteDuNumero(t)).toBeNull();
      await pro(t, 'sub_itestrendre', null);
      await attribuerUnNumero(t);
      expect(await pros.suiteDuNumero(t)).toEqual({ finPrevueLe: null, rendreNumero: false });
      expect(await pros.rendreLeNumero(t, true)).toBe(true);
      expect(await pros.suiteDuNumero(t)).toEqual({ finPrevueLe: null, rendreNumero: true });
      expect((await pros.deLEspace(t))?.rendreNumero).toBe(true);
      expect(await pros.rendreLeNumero(t, false)).toBe(true);
      expect((await pros.deLEspace(t))?.rendreNumero).toBe(false);
    });

    it('🔴 l’annonce de la suite : due une fois par fin prévue, numéro attribué et gardé ; une fin retirée puis reposée l’annonce de nouveau', async () => {
      const t = await espace('itest-offre-annonce');
      const sansNumero = await espace('itest-offre-annonce-sans');
      const pros = new PgAbonnementsOffreStore(pool);
      const fin = new Date(Date.now() + 10 * 24 * 3_600_000);
      await pro(t, 'sub_itestannonce', null);
      await pro(sansNumero, 'sub_itestannoncesans', null);
      await attribuerUnNumero(t);
      const dues = async () => (await pros.aAnnoncer()).filter((a) => a.tenantId === t || a.tenantId === sansNumero);
      expect(await dues()).toEqual([]);
      await pros.modifier('sub_itestannonce', { finPrevueLe: fin, periodicite: null });
      await pros.modifier('sub_itestannoncesans', { finPrevueLe: fin, periodicite: null });
      // L'espace sans numéro fourni n'a rien à annoncer.
      expect(await dues()).toEqual([{ tenantId: t, abonnementId: 'sub_itestannonce', finPrevueLe: fin }]);
      expect(await pros.noterAnnonce('sub_itestannonce')).toBe(true);
      expect(await pros.noterAnnonce('sub_itestannonce')).toBe(false);
      expect(await dues()).toEqual([]);
      // La fin retirée au portail efface l'annonce ; reposée, elle se refait.
      await pros.modifier('sub_itestannonce', { finPrevueLe: null, periodicite: null });
      expect((await pros.deLEspace(t))?.suiteAnnonceeLe).toBeNull();
      await pros.modifier('sub_itestannonce', { finPrevueLe: fin, periodicite: null });
      expect(await dues()).toHaveLength(1);
      // Un numéro rendu n'a pas de suite à annoncer.
      await pros.rendreLeNumero(t, true);
      expect(await dues()).toEqual([]);
    });
  });

  describe('le magasin du Pro, écrit par le webhook (lot 6, B1, tâche 11)', () => {
    const D = (s: string) => new Date(s);
    it('🔴 enregistrer : l’espace passe en Pro ; rejoué, rien ne double, la fin de période ne recule pas', async () => {
      const t = await espace('itest-pro-enreg');
      const pros = new PgAbonnementsOffreStore(pool);
      expect(await pros.enregistrer({ tenantId: t, abonnementId: 'sub_itestproa', periodicite: 'mois', livemode: true, periodeFin: D('2026-11-07T00:00:00Z') }))
        .toEqual({ etat: 'enregistre', tenantId: t, nouveau: true });
      expect((await offres.offreDe(t)).offre).toBe('pro');
      expect(await pros.enregistrer({ tenantId: t, abonnementId: 'sub_itestproa', periodicite: 'mois', livemode: true, periodeFin: D('2026-10-07T00:00:00Z') }))
        .toEqual({ etat: 'enregistre', tenantId: t, nouveau: false });
      expect((await pros.deLEspace(t))?.periodeFin).toEqual(D('2026-11-07T00:00:00Z'));
      expect(await pros.vivant(t)).toBe(true);
    });

    it('🔴 un second Pro vivant sur le même espace : doublon, rien d’écrit', async () => {
      const t = await espace('itest-pro-doublon');
      const pros = new PgAbonnementsOffreStore(pool);
      await pros.enregistrer({ tenantId: t, abonnementId: 'sub_itestprob1', periodicite: 'mois', livemode: true, periodeFin: null });
      expect(await pros.enregistrer({ tenantId: t, abonnementId: 'sub_itestprob2', periodicite: 'an', livemode: true, periodeFin: null })).toEqual({ etat: 'doublon' });
    });

    it('🔴 un échec rejoué APRÈS le paiement de la même période ne repose rien ; un vrai échec passe en retard, toujours Pro', async () => {
      const t = await espace('itest-pro-retard');
      const pros = new PgAbonnementsOffreStore(pool);
      await pros.enregistrer({ tenantId: t, abonnementId: 'sub_itestproc', periodicite: 'mois', livemode: true, periodeFin: D('2026-11-07T00:00:00Z') });
      expect(await pros.majStatut('sub_itestproc', 'en_retard', null, D('2026-11-07T00:00:00Z'))).toBeNull();
      expect((await pros.majStatut('sub_itestproc', 'en_retard', null, D('2026-12-07T00:00:00Z')))?.statut).toBe('en_retard');
      expect((await offres.offreDe(t)).offre).toBe('pro');
      expect((await pros.majStatut('sub_itestproc', 'actif', D('2026-12-07T00:00:00Z')))?.statut).toBe('actif');
    });

    it('la résiliation programmée posée puis retirée, et la périodicité changée au portail', async () => {
      const t = await espace('itest-pro-modif');
      const pros = new PgAbonnementsOffreStore(pool);
      await pros.enregistrer({ tenantId: t, abonnementId: 'sub_itestprod', periodicite: 'mois', livemode: true, periodeFin: null });
      expect(await pros.modifier('sub_itestprod', { finPrevueLe: D('2026-11-07T00:00:00Z'), periodicite: 'an' })).toMatchObject({ finPrevueLe: D('2026-11-07T00:00:00Z'), periodicite: 'an' });
      expect(await pros.modifier('sub_itestprod', { finPrevueLe: null, periodicite: null })).toMatchObject({ finPrevueLe: null, periodicite: 'an' });
    });

    it('🔴 l’essai écourté : la fin avance, ne recule plus une fois passée, et noterFinEssai n’avance qu’un essai en cours', async () => {
      // Révision du Crédit WhatsApp (2026-11-04, décision 6) : la console arrête l'essai et note sa fin sans attendre le
      // webhook ; un avis en retard (encore « en essai ») ne doit pas rouvrir l'essai.
      const t = await espace('itest-pro-essai-ecourte');
      const pros = new PgAbonnementsOffreStore(pool);
      const prevue = new Date(Date.now() + 10 * 86_400_000);
      const ecourte = new Date(Date.now() - 60_000);
      await pros.enregistrer({ tenantId: t, abonnementId: 'sub_itestessai', periodicite: 'mois', livemode: true, periodeFin: null, essaiFinLe: prevue });
      expect(await pros.noterFinEssai('sub_itestessai', ecourte)).toEqual({ tenantId: t });
      expect((await pros.resume(t))?.essaiFinLe?.toISOString()).toBe(ecourte.toISOString());
      expect(await pros.noterFinEssai('sub_itestessai', new Date(Date.now() + 86_400_000))).toBeNull();
      await pros.modifier('sub_itestessai', { finPrevueLe: null, periodicite: null, essaiFinLe: prevue });
      expect((await pros.resume(t))?.essaiFinLe?.toISOString()).toBe(ecourte.toISOString());
      // Un Pro payé dès le départ n'a pas d'essai à écourter. Sur un espace à part (jaune 6 de la relecture du lot A) : un
      // second Pro vivant sur le même espace serait refusé en doublon, et le refus ci-dessous ne prouverait rien.
      const t2 = await espace('itest-pro-sans-essai');
      expect(await pros.enregistrer({ tenantId: t2, abonnementId: 'sub_itestsansessai', periodicite: 'mois', livemode: true, periodeFin: null }))
        .toEqual({ etat: 'enregistre', tenantId: t2, nouveau: true });
      expect(await pros.noterFinEssai('sub_itestsansessai', ecourte)).toBeNull();
      expect((await pros.resume(t2))?.essaiFinLe).toBeNull();
    });

    it('🟡 enregistrer et l’ordre des événements de l’essai : la fin provisoire ne remplit qu’un vide, l’exacte la remplace, une fin passée ne bouge plus', async () => {
      // Jaune 3 de la relecture du lot A : la session (ou la facture à 0 €) d'un essai arrivée avant la création de
      // l'abonnement laissait la fin nulle, lue « payé dès le départ » ; une création rejouée en retard rouvrait un essai
      // écourté.
      const t = await espace('itest-pro-essai-ordre');
      const pros = new PgAbonnementsOffreStore(pool);
      const a = { tenantId: t, abonnementId: 'sub_itestordre', periodicite: 'mois' as const, livemode: true, periodeFin: null };
      const provisoire = new Date(Date.now() + 14 * 86_400_000);
      const exacte = new Date(Date.now() + 13 * 86_400_000);
      const iso = async (): Promise<string | undefined> => (await pros.resume(t))?.essaiFinLe?.toISOString();
      await pros.enregistrer({ ...a, essaiFinProvisoire: provisoire });
      expect(await iso()).toBe(provisoire.toISOString());
      await pros.enregistrer({ ...a, essaiFinLe: exacte });
      expect(await iso()).toBe(exacte.toISOString());
      await pros.enregistrer({ ...a, essaiFinProvisoire: provisoire });
      expect(await iso()).toBe(exacte.toISOString());
      const ecourte = new Date(Date.now() - 60_000);
      expect(await pros.noterFinEssai('sub_itestordre', ecourte)).toEqual({ tenantId: t });
      await pros.enregistrer({ ...a, essaiFinLe: exacte });
      expect(await iso()).toBe(ecourte.toISOString());
      // Un Pro sans essai, enregistré sans aucune fin : rien n'est inventé.
      const t2 = await espace('itest-pro-ordre-sans-essai');
      await pros.enregistrer({ ...a, tenantId: t2, abonnementId: 'sub_itestordre2' });
      expect((await pros.resume(t2))?.essaiFinLe).toBeNull();
    });

    it('🔴 la fin : datée et raisonnée une fois ; l’espace revient en Base ; rien ne le ressuscite', async () => {
      const t = await espace('itest-pro-fin');
      const pros = new PgAbonnementsOffreStore(pool);
      await pros.enregistrer({ tenantId: t, abonnementId: 'sub_itestproe', periodicite: 'mois', livemode: true, periodeFin: null });
      expect(await pros.finir('sub_itestproe', 'impaye', D('2026-11-01T00:00:00Z'))).toMatchObject({ statut: 'resilie', finRaison: 'impaye', finiLe: D('2026-11-01T00:00:00Z') });
      expect(await pros.finir('sub_itestproe', 'resiliation', D('2026-11-05T00:00:00Z'))).toMatchObject({ finRaison: 'impaye', finiLe: D('2026-11-01T00:00:00Z') });
      expect((await offres.offreDe(t)).offre).toBe('base');
      expect(await pros.enregistrer({ tenantId: t, abonnementId: 'sub_itestproe', periodicite: 'mois', livemode: true, periodeFin: null })).toEqual({ etat: 'fini' });
      expect(await pros.majStatut('sub_itestproe', 'actif', D('2026-12-01T00:00:00Z'))).toBeNull();
      expect(await pros.modifier('sub_itestproe', { finPrevueLe: null, periodicite: 'an' })).toBeNull();
      expect((await offres.offreDe(t)).offre).toBe('base');
      expect(await pros.vivant(t)).toBe(false);
    });

    it('🔴 le résumé de la vue de l’offre (2026-10-26) : le vivant d’abord, sa souscription, sa fin posée ; sinon le dernier fini', async () => {
      const t = await espace('itest-pro-resume');
      const pros = new PgAbonnementsOffreStore(pool);
      expect(await pros.resume(t)).toBeNull();
      await pros.enregistrer({ tenantId: t, abonnementId: 'sub_itestprof1', periodicite: 'mois', livemode: true, periodeFin: null });
      await pros.finir('sub_itestprof1', 'resiliation', D('2026-10-01T00:00:00Z'));
      expect(await pros.resume(t)).toMatchObject({ statut: 'resilie', finiLe: D('2026-10-01T00:00:00Z'), finRaison: 'resiliation' });
      await pros.enregistrer({ tenantId: t, abonnementId: 'sub_itestprof2', periodicite: 'an', livemode: true, periodeFin: D('2027-10-26T00:00:00Z') });
      await pros.modifier('sub_itestprof2', { finPrevueLe: D('2027-10-26T00:00:00Z'), periodicite: null });
      const r = await pros.resume(t);
      expect(r).toMatchObject({
        statut: 'actif', periodicite: 'an', periodeFin: D('2027-10-26T00:00:00Z'), finPrevueLe: D('2027-10-26T00:00:00Z'), finiLe: null, finRaison: null,
      });
      // La souscription est celle de la ligne vivante, posée par la base à l'enregistrement.
      expect(r?.creeLe).toBeInstanceOf(Date);
      expect(Math.abs((r?.creeLe.getTime() ?? 0) - Date.now())).toBeLessThan(10 * 60_000);
    });
  });

  it('un espace inconnu : rien à lire, rien d’écrit', async () => {
    const inconnu = '00000000-0000-4000-8000-000000000001';
    expect(await offres.lireEntreprise(inconnu)).toBeNull();
    expect(await offres.ecrireEntreprise(inconnu, { entreprise: true, utilisateurs: null, conservationJours: null })).toBe(false);
    const r = await pool.query<{ n: number }>('select count(*)::int as n from tenant_settings where tenant_id = $1', [inconnu]);
    expect(r.rows[0]!.n).toBe(0);
  });
  it('🔴 0243 : la fin de l’essai du Pro écrite à la création, gardée quand un événement ne la porte pas, relue par l’espace (spec offres v2)', async () => {
    const t = await espace('essai-pro');
    const pros = new PgAbonnementsOffreStore(pool);
    // Des dates FUTURES, relatives : le cas est celui d'un essai EN COURS que Stripe prolonge. Une fin d'essai déjà passée
    // ne bouge plus (`modifier`, révision du 2026-11-04 : un avis en retard ne rouvre pas un essai écourté) ; les dates
    // fixes d'origine (2 et 5 novembre 2026), déjà passées quand cette garde est arrivée, faisaient tomber ce test dans ce
    // cas-là, testé à part (« l'essai écourté »).
    const fin = new Date(Date.now() + 10 * 86_400_000);
    expect(await pros.enregistrer({ tenantId: t, abonnementId: 'sub_essaiA', periodicite: 'mois', livemode: false, periodeFin: null, essaiFinLe: fin }))
      .toEqual({ etat: 'enregistre', tenantId: t, nouveau: true });
    expect((await pros.deLEspace(t))!.essaiFinLe).toEqual(fin);
    // La session Checkout, livrée ensuite, ne porte pas la fin de l'essai : elle reste.
    await pros.enregistrer({ tenantId: t, abonnementId: 'sub_essaiA', periodicite: 'mois', livemode: false, periodeFin: null });
    expect((await pros.deLEspace(t))!.essaiFinLe).toEqual(fin);
    // Une modification sans essai la garde aussi ; une modification qui en porte une autre la remplace.
    await pros.modifier('sub_essaiA', { finPrevueLe: null, periodicite: null });
    expect((await pros.deLEspace(t))!.essaiFinLe).toEqual(fin);
    const prolonge = new Date(Date.now() + 14 * 86_400_000);
    expect((await pros.modifier('sub_essaiA', { finPrevueLe: null, periodicite: null, essaiFinLe: prolonge }))!.essaiFinLe).toEqual(prolonge);
  });

  it('🔴 0244 : les sièges du Pro, notés puis relus ; la limite d’utilisateurs les compte ; un Pro fini ne bouge plus (livraison 7)', async () => {
    const t = await espace('sieges-pro');
    const pros = new PgAbonnementsOffreStore(pool);
    await pros.enregistrer({ tenantId: t, abonnementId: 'sub_siegesA', periodicite: 'an', livemode: false, periodeFin: null });
    expect((await pros.deLEspace(t))!.sieges).toBe(0);
    expect((await offres.offreDe(t)).droits.limites.utilisateurs).toBe(3);
    expect(await pros.noterSieges('sub_siegesA', 2)).toEqual({ tenantId: t });
    const o = await offres.offreDe(t);
    expect(o.droits.limites.utilisateurs).toBe(5);
    expect(o.pro).toEqual({ sieges: 2, packsContacts: 0, periodicite: 'an' });
    // Le webhook relit les sièges ; une modification qui ne les porte pas les garde.
    expect((await pros.modifier('sub_siegesA', { finPrevueLe: null, periodicite: null, sieges: 1 }))!.sieges).toBe(1);
    expect((await pros.modifier('sub_siegesA', { finPrevueLe: null, periodicite: null }))!.sieges).toBe(1);
    // Le CHECK refuse un nombre négatif.
    await expect(pros.noterSieges('sub_siegesA', -1)).rejects.toMatchObject({ code: '23514', constraint: 'abonnements_offre_sieges_chk' });
    await pros.finir('sub_siegesA', 'resiliation', new Date('2026-12-01T00:00:00Z'));
    expect(await pros.noterSieges('sub_siegesA', 4)).toBeNull();
    const fini = await offres.offreDe(t);
    expect(fini.offre).toBe('base');
    expect(fini.pro).toBeNull();
  });

  it('🔴 0321 : les packs de contacts du Pro, notés puis relus ; la limite de contacts les compte, et la porte les relit EN BASE', async () => {
    const t = await espace('itest-packs-contacts');
    const pros = new PgAbonnementsOffreStore(pool);
    await pros.enregistrer({ tenantId: t, abonnementId: 'sub_packsA', periodicite: 'mois', livemode: false, periodeFin: null });
    expect((await pros.deLEspace(t))!.packsContacts).toBe(0);
    expect((await offres.offreDe(t)).droits.limites.contacts).toBe(1000);
    // 1 000 fiches actives : le Pro sans pack est plein.
    await pool.query(
      `insert into contacts (tenant_id, phone_e164) select $1, '+3369992' || lpad(g::text, 4, '0') from generate_series(1, 1000) g`,
      [t],
    );
    // La porte lit le cache de l'offre (ici figé à 1 000, comme une copie qui n'a pas vu l'achat) ET les packs en base.
    const porte = new PgContactStore(pool, undefined, async () => ({ max: 1000, offre: 'pro' }));
    expect(await porte.inconnusRefuses(t, ['33600000001'])).toEqual({ waIds: new Set(['33600000001']), limite: 1000 });
    expect(await pros.noterPacksContacts('sub_packsA', 1)).toEqual({ tenantId: t });
    expect(await porte.inconnusRefuses(t, ['33600000001'])).toBeNull();
    const o = await offres.offreDe(t);
    expect(o.droits.limites.contacts).toBe(2000);
    expect(o.pro).toEqual({ sieges: 0, packsContacts: 1, periodicite: 'mois' });
    // Le webhook relit les packs ; une modification qui ne les porte pas les garde.
    expect((await pros.modifier('sub_packsA', { finPrevueLe: null, periodicite: null, packsContacts: 2 }))!.packsContacts).toBe(2);
    expect((await pros.modifier('sub_packsA', { finPrevueLe: null, periodicite: null, sieges: 1 }))!.packsContacts).toBe(2);
    await expect(pros.noterPacksContacts('sub_packsA', -1)).rejects.toMatchObject({ code: '23514', constraint: 'abonnements_offre_packs_contacts_chk' });
    await pros.finir('sub_packsA', 'resiliation', new Date('2026-12-01T00:00:00Z'));
    expect(await pros.noterPacksContacts('sub_packsA', 4)).toBeNull();
    // Fini, l'espace revient en Free : ses packs ne comptent plus nulle part.
    expect((await offres.offreDe(t)).droits.limites.contacts).toBe(100);
  });

  it('🔴 0329 : les packs du Business, sur leur abonnement à part ; comptés APRÈS la limite de /ops, relus EN BASE par la porte, et rien hors Business', async () => {
    const t = await espace('itest-packs-business');
    await pool.query('update tenants set offre_business = true, business_contacts = 3 where id = $1', [t]);
    const packs = new PgPacksBusinessStore(pool);
    expect(await packs.vivant(t)).toBeNull();
    let o = await offres.offreDe(t);
    expect([o.offre, o.droits.limites.contacts, o.business]).toEqual(['business', 3, { contactsInclus: 3, packsContacts: 0 }]);
    await pool.query(
      `insert into contacts (tenant_id, phone_e164) select $1, '+3369993' || lpad(g::text, 4, '0') from generate_series(1, 3) g`,
      [t],
    );
    // La porte lit le cache de l'offre (ici figé à 3, comme une copie qui n'a pas vu l'achat) ET les packs en base.
    const porte = new PgContactStore(pool, undefined, async () => ({ max: 3, offre: 'business' }));
    expect(await porte.inconnusRefuses(t, ['33600000002'])).toEqual({ waIds: new Set(['33600000002']), limite: 3 });
    const a = { tenantId: t, abonnementId: 'sub_packsB', livemode: false, packs: 1, periodeFin: null };
    expect(await packs.enregistrer(a)).toEqual({ etat: 'enregistre', tenantId: t, nouveau: true });
    // Rejoué (la session et sa première facture) : la même ligne, plus neuve.
    expect(await packs.enregistrer(a)).toEqual({ etat: 'enregistre', tenantId: t, nouveau: false });
    expect(await porte.inconnusRefuses(t, ['33600000002'])).toBeNull();
    o = await offres.offreDe(t);
    expect([o.droits.limites.contacts, o.business]).toEqual([1003, { contactsInclus: 3, packsContacts: 1 }]);
    // Un AUTRE abonnement vivant pour le même espace : un doublon, rien n'est écrit.
    expect(await packs.enregistrer({ ...a, abonnementId: 'sub_packsC', packs: 2 })).toEqual({ etat: 'doublon' });
    expect((await packs.noterPacks('sub_packsB', 2))!.packs).toBe(2);
    await expect(packs.noterPacks('sub_packsB', 0)).rejects.toMatchObject({ code: '23514', constraint: 'packs_contacts_business_packs_chk' });
    // Un échec dont la période est déjà payée est un rejeu tardif : rien n'est écrit. En retard, ses packs comptent encore.
    const periode = new Date('2026-12-26T00:00:00Z');
    expect((await packs.majStatut('sub_packsB', 'actif', periode))!.statut).toBe('actif');
    expect(await packs.majStatut('sub_packsB', 'en_retard', null, periode)).toBeNull();
    expect((await packs.majStatut('sub_packsB', 'en_retard', null, new Date('2027-01-26T00:00:00Z')))!.statut).toBe('en_retard');
    expect((await offres.offreDe(t)).droits.limites.contacts).toBe(2003);
    // Le Business retiré : ses packs ne comptent plus, même encore vivants (leur fin de droit les résilie).
    await pool.query('update tenants set offre_business = false where id = $1', [t]);
    o = await offres.offreDe(t);
    expect([o.offre, o.business, o.droits.limites.contacts]).toEqual(['base', null, 100]);
    // Finis une fois : la date et la raison de la première fin restent.
    expect(await packs.finir('sub_packsB', 'fin_de_droit', new Date('2026-12-01T00:00:00Z')))
      .toMatchObject({ premiereFin: true, finRaison: 'fin_de_droit', statut: 'resilie' });
    expect(await packs.finir('sub_packsB', 'resiliation', new Date('2026-12-02T00:00:00Z')))
      .toMatchObject({ premiereFin: false, finRaison: 'fin_de_droit', finiLe: new Date('2026-12-01T00:00:00Z') });
    expect(await packs.vivant(t)).toBeNull();
    expect(await packs.noterPacks('sub_packsB', 3)).toBeNull();
    expect(await packs.enregistrer(a)).toEqual({ etat: 'fini' });
    // Un nouvel abonnement peut vivre après la fin du premier.
    expect(await packs.enregistrer({ ...a, abonnementId: 'sub_packsC' })).toEqual({ etat: 'enregistre', tenantId: t, nouveau: true });
  });
});
