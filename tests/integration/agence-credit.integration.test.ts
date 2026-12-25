import '../../src/charger-env';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { coutsDeLAgence } from '../../src/agences/couts.pg';
import { historiqueDeLAgence } from '../../src/agences/historique.pg';
import { PgComptesAgenceStore } from '../../src/agences/mois.pg';
import { compteDeLAgence, microEurDe } from '../../src/agences/prix';
import { PgAgencesStore } from '../../src/agences/store.pg';
import { PgCreditStore } from '../../src/agent/credits.pg';
import { PgOptionsCreditStore } from '../../src/credit-whatsapp/options.pg';
import { pgSsl } from '../../src/db/ssl';
import { PgOffresStore } from '../../src/offres/offre.pg';

const url = process.env.DATABASE_URL ?? '';
const JOUR = 86_400_000;

/** 0389 CONTRE UNE VRAIE BASE : le crédit prépayé d'une agence, le mois de chacun de ses clients, ce qui s'arrête sans crédit et revient à la recharge. */
describe.skipIf(!url)('0389 : le crédit d’une agence', () => {
  let pool: Pool;
  let store: PgComptesAgenceStore;
  let agences: PgAgencesStore;
  let credits: PgCreditStore;
  const espaces: string[] = [];
  let n = 0;
  const suffixe = Date.now().toString(36);

  const espace = async (nom = 'itest-0389'): Promise<string> => {
    const id = (await pool.query<{ id: string }>('insert into tenants (name) values ($1) returning id', [nom])).rows[0]!.id;
    espaces.push(id);
    return id;
  };
  const recharger = (t: string, euros: number) => credits.crediter(t, euros * 1_000_000, 'itest');
  const agence = async (euros = 0) => {
    const t = await espace('Agence Paul');
    await store.ouvrir(t);
    if (euros > 0) await recharger(t, euros);
    return { t, id: (await pool.query<{ id: string }>('select id from agences where tenant_id = $1', [t])).rows[0]!.id };
  };
  const relier = async (id: string, ilYA = 0): Promise<void> => {
    const pn = `pn0389${suffixe}${++n}`;
    await pool.query(`insert into waba (id, tenant_id, name) values ($1, $2, 'itest')`, [pn, id]);
    await pool.query('insert into phone_numbers (id, tenant_id, waba_id, created_at) values ($1, $2, $1, now() - make_interval(hours => $3))', [pn, id, ilYA]);
  };
  /** `ilYA` : depuis combien d'heures sa formule est choisie et son numéro relié. */
  const client = async (agenceId: string, formule: string, numero = true, ilYA = 0): Promise<string> => {
    const id = await espace('Client');
    await pool.query('update tenants set agence_id = $2, formule_agence = $3, formule_agence_le = now() - make_interval(hours => $4) where id = $1', [id, agenceId, formule, ilYA]);
    if (numero) await relier(id, ilYA);
    return id;
  };
  const solde = async (t: string) => Number((await pool.query<{ s: string }>('select coalesce((select solde_micro_eur from agent_credits where tenant_id = $1), 0) as s', [t])).rows[0]!.s) / 10_000;
  const offre = async (id: string) => (await pool.query<{ o: string }>('select offre_de_l_espace($1::uuid) as o', [id])).rows[0]!.o;
  const gestes = async (t: string) => (await store.regler(t)).map((g) => g.type);
  const vivants = async (t: string) => (await store.compte(t))!.vivants;
  /** Le mois de tout ce que l'agence paie est passé. */
  const vieillir = (t: string) => pool.query(`update agences_mois set debut_le = debut_le - interval '40 days', paye_jusqu_au = paye_jusqu_au - interval '40 days' where tenant_id = $1 and fini_le is null`, [t]);
  const histoire = async (t: string, p: Parameters<typeof historiqueDeLAgence>[2] = {}) => (await historiqueDeLAgence(pool, t, p)).entries;
  /** Son numéro passe par la ligne de crédit : celle du partenaire est posée sur son compte. */
  const poserLaLigne = (id: string) => pool.query(
    `insert into lignes_credit_whatsapp (tenant_id, phone_number_id, waba_id, origine, note) select tenant_id, id, waba_id, 'option', 'itest' from phone_numbers where tenant_id = $1`, [id]);

  beforeAll(() => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    store = new PgComptesAgenceStore(pool);
    agences = new PgAgencesStore(pool);
    credits = new PgCreditStore(pool, async () => {});
  });
  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [espaces]);
    await pool.end();
  });

  it('🔴 l’agence s’ouvre sans payer, au nom de l’espace, une seule fois ; celui d’un client d’agence n’en devient pas une', async () => {
    const t = await espace('Agence Paul');
    expect([await store.ouvrir(t), await store.ouvrir(t)]).toEqual(['ouverte', 'existante']);
    expect((await pool.query('select id, nom from agences where tenant_id = $1', [t])).rows).toMatchObject([{ nom: 'Agence Paul' }]);
    expect(await offre(t)).toBe('base');
    const { id } = await agence();
    const marie = await client(id, 'base', false);
    expect(await store.ouvrir(marie)).toBe('marchand');
    expect(await store.compte(marie)).toBeNull();
    expect(await store.compte(await espace())).toBeNull();
  });

  it('🔴 seuls les clients en Solo ou en Pro au numéro relié se débitent, 15 € le premier et le tarif agence ensuite ; repassée, la passe ne débite rien', async () => {
    const { t, id } = await agence(100);
    const autre = await agence(100);
    await client(autre.id, 'pro', true, 50);
    await client(id, 'base', true, 9);
    await client(id, 'solo', false, 8);
    const delie = await client(id, 'solo', true, 7);
    await pool.query('update phone_numbers set delie_le = now() where tenant_id = $1', [delie]);
    const marie = await client(id, 'solo', true, 6);
    const zoe = await client(id, 'pro', true, 5);
    expect([await gestes(t), await gestes(t)]).toEqual([['debiter', 'debiter'], []]);
    expect(await solde(t)).toBe(10_000 - 1_500 - 3_000);
    expect(await solde(autre.t)).toBe(10_000);
    expect((await vivants(t)).map((m) => m.vendu)).toEqual(expect.arrayContaining([
      { objet: 'client', clientId: marie, formule: 'solo', premier: true }, { objet: 'client', clientId: zoe, formule: 'pro', premier: false },
    ]));
    // Chaque débit laisse son mouvement de crédit et sa ligne au journal, avec le client, le prix et la date.
    expect((await pool.query(`select delta_micro_eur::int as d from agent_credit_mouvements where tenant_id = $1 and raison = 'forfait' order by d`, [t])).rows).toEqual([{ d: -30_000_000 }, { d: -15_000_000 }]);
    const jusquAu = (await vivants(t)).find((m) => 'clientId' in m.vendu && m.vendu.clientId === marie)!.payeJusquAu.toISOString();
    expect((await histoire(t)).filter((l) => l.client?.id === marie).map((l) => [l.action, l.detail, l.par])).toEqual([
      ['agence.mois_debite', { objet: 'client', formule: 'solo', centimes: 1_500, jusquAu, premier: true }, null],
    ]);
  });

  it('🔴 le mois est celui du calendrier, à l’heure de Paris, et l’ancre tient : 31 janvier, 28 février, 31 mars, changement d’heure compris', async () => {
    const { t, id } = await agence(100);
    await client(id, 'solo');
    await store.regler(t);
    const ancrer = async (mois: number) => {
      await pool.query(`update agences_mois set debut_le = '2025-01-31T23:30:00+01:00', mois = $2, paye_jusqu_au = '2025-02-28T23:30:00+01:00' where tenant_id = $1`, [t, mois]);
      await store.regler(t);
      return (await vivants(t))[0]!.payeJusquAu.toISOString();
    };
    expect([await ancrer(1), await ancrer(2)]).toEqual(['2025-03-31T21:30:00.000Z', '2025-04-30T21:30:00.000Z']);
  });

  it('🔴 deux passes et deux gestes au même instant : un seul débit, et le crédit ne passe jamais sous zéro', async () => {
    const { t, id } = await agence(25);
    const [a, b, c] = [await client(id, 'solo', true, 3), await client(id, 'solo', true, 2), await client(id, 'base', true, 1)];
    await Promise.all([store.regler(t), store.regler(t), agences.changerFormule(id, c, 'solo')]);
    expect(await solde(t)).toBe(0);
    expect(await vivants(t)).toHaveLength(2);
    const offres = [await offre(a), await offre(b), await offre(c)];
    expect(offres.filter((o) => o === 'solo')).toHaveLength(2);
  });

  it('🔴 choisir Solo ou Pro demande d’avoir son premier mois ; un refus n’écrit rien, et sans numéro rien ne se débite', async () => {
    const { t, id } = await agence(14);
    expect(await agences.creerMarchand(id, 'Trop tôt', 'solo', { mode: 'aucune' })).toEqual({ manque: 100 });
    expect((await agences.marchands([id])).get(id) ?? []).toEqual([]);
    const marie = await client(id, 'base', true);
    expect(await agences.changerFormule(id, marie, 'pro')).toEqual({ manque: 3_500 });
    expect([await offre(marie), await solde(t)]).toEqual(['base', 1_400]);
    await recharger(t, 1);
    const cree = await agences.creerMarchand(id, 'Sans numéro', 'solo', { mode: 'aucune' });
    if (typeof cree === 'string' || 'manque' in cree) throw new Error('refusé');
    espaces.push(cree.id);
    expect([await offre(cree.id), await solde(t)]).toEqual(['solo', 1_500]);
    // Le numéro déjà relié, le choix se débite sur le coup.
    expect(await agences.changerFormule(id, marie, 'solo')).toEqual({ avant: 'base' });
    expect([await offre(marie), await solde(t)]).toEqual(['solo', 0]);
    // Le crédit parti entre-temps, celui dont le numéro arrive reste en Free jusqu'à la recharge.
    await relier(cree.id);
    expect(await gestes(t)).toEqual(['manque']);
    expect(await offre(cree.id)).toBe('base');
  });

  it('🔴 sans crédit à l’échéance, le client passe en Free, sa formule gardée ; rechargée, l’agence le retrouve pour un mois neuf', async () => {
    const { t, id } = await agence(20);
    const marie = await client(id, 'solo');
    await store.regler(t);
    await vieillir(t);
    expect(await gestes(t)).toEqual(['finir']);
    const vue = async () => { const c = (await agences.marchands([id])).get(id)![0]!; return [c.formule, c.sansCredit, c.formulePayee]; };
    expect([await offre(marie), await vue(), await solde(t)]).toEqual(['base', ['solo', true, null], 500]);
    // Dit une fois, avec la grâce de la conservation qui court d'aujourd'hui, et rien de plus à chaque minute.
    expect(await gestes(t)).toEqual([]);
    expect((await histoire(t)).map((l) => [l.action, l.detail.raison]).slice(0, 1)).toEqual([['agence.mois_fini', 'credit']]);
    expect(compteDeLAgence((await store.compte(t))!).lignes).toMatchObject([{ clientId: marie, sansCredit: true, centimes: 1_500 }]);
    await recharger(t, 10);
    expect(await gestes(t)).toEqual(['debiter']);
    expect([await offre(marie), await vue(), await solde(t)]).toEqual(['solo', ['solo', false, null], 0]);
    expect((await vivants(t))[0]!.payeJusquAu.getTime()).toBeGreaterThan(Date.now() + 27 * JOUR);
  });

  it('🔴 de Solo à Pro, la différence se débite sur le coup ; descendu, il garde Pro jusqu’à sa date, puis passe en Solo ; arrêté puis repris, rien de plus', async () => {
    const { t, id } = await agence(200);
    const marie = await client(id, 'solo');
    await store.regler(t);
    expect(await agences.changerFormule(id, marie, 'pro')).toEqual({ avant: 'solo' });
    // Le jour même, la différence est celle du mois entier, au centime près.
    expect([await offre(marie), 20_000 - 1_500 - 3_400 <= await solde(t), await solde(t) <= 20_000 - 1_500 - 3_390]).toEqual(['pro', true, true]);
    const apres = await solde(t);
    const date = (await vivants(t))[0]!.payeJusquAu;
    const vue = async () => (await agences.marchands([id])).get(id)![0]!;
    expect(await agences.changerFormule(id, marie, 'solo')).toEqual({ avant: 'pro' });
    expect([await offre(marie), (await vue()).formule, (await vue()).formulePayee]).toEqual(['pro', 'solo', { formule: 'pro', jusquAu: date.toISOString() }]);
    await agences.changerFormule(id, marie, 'base');
    expect([await offre(marie), (await vue()).formulePayee?.formule]).toEqual(['pro', 'pro']);
    await agences.changerFormule(id, marie, 'pro');
    expect([await solde(t), (await vivants(t))[0]!.payeJusquAu]).toEqual([apres, date]);
    await agences.changerFormule(id, marie, 'solo');
    await pool.query(`update tenants set formule_agence_le = now() - interval '9 days' where id = $1`, [marie]);
    await vieillir(t);
    await store.regler(t);
    const perdueIlYA = (await pool.query<{ h: number }>('select extract(epoch from now() - formule_agence_le)::int / 3600 as h from tenants where id = $1', [marie])).rows[0]!.h;
    expect([await offre(marie), (await vue()).formulePayee, await solde(t), perdueIlYA]).toEqual(['solo', null, apres - 1_500, 0]);
  });

  it('🔴 suspendue par nous, ses clients sont en Free et rien ne se débite ; rouverte, chacun retrouve son mois payé', async () => {
    const { t, id } = await agence(100);
    const marie = await client(id, 'pro');
    await store.regler(t);
    await pool.query('update agences set suspendue_le = now() where id = $1', [id]);
    const zoe = await client(id, 'solo');
    expect([await gestes(t), await offre(marie), await offre(zoe), await solde(t)]).toEqual([[], 'base', 'base', 5_100]);
    await pool.query('update agences set suspendue_le = null where id = $1', [id]);
    expect([await gestes(t), await offre(marie), await offre(zoe), await solde(t)]).toEqual([['debiter'], 'pro', 'solo', 4_100]);
  });

  it('🔴 un client supprimé en cours de mois : son mois finit à sa date, sans bloquer la passe', async () => {
    const { t, id } = await agence(100);
    const marie = await client(id, 'solo', true, 2);
    const zoe = await client(id, 'solo', true, 1);
    await store.regler(t);
    await pool.query('delete from tenants where id = $1', [marie]);
    expect(await gestes(t)).toEqual([]);
    await vieillir(t);
    expect(await gestes(t)).toEqual(['finir', 'debiter']);
    // Parti, il laisse le prix normal au suivant.
    expect((await vivants(t)).map((m) => m.vendu)).toEqual([{ objet: 'client', clientId: zoe, formule: 'solo', premier: true }]);
  });

  it('🔴 une option prise se débite et vaut tout de suite ; arrêtée, elle vaut jusqu’à la fin de son mois ; sans crédit elle s’arrête et ne revient pas seule', async () => {
    const { t, id } = await agence(108);
    const m = await client(id, 'pro', false);
    const lu = async () => {
      const [a, c] = await Promise.all([new PgOffresStore(pool).offreDe(t), new PgOffresStore(pool).offreDe(m)]);
      return [a.agence?.role === 'agence' && a.agence.supportPrioritaire, c.agence?.role === 'marchand' && c.agence.nomSousLeWidget];
    };
    expect(await lu()).toEqual([false, null]);
    expect(await store.choisirOption(t, 'support', true)).toBe(true);
    expect(await store.choisirOption(t, 'widget', true)).toEqual({ manque: 100 });
    expect([await lu(), await solde(t)]).toEqual([[true, null], 800]);
    await recharger(t, 1);
    expect([await store.choisirOption(t, 'widget', true), await store.choisirOption(t, 'widget', true)]).toEqual([true, false]);
    expect([await lu(), await solde(t)]).toEqual([[true, 'Agence Paul'], 0]);
    // Arrêtée puis reprise avant sa date, elle ne se paie pas deux fois.
    expect([await store.choisirOption(t, 'widget', false), await lu(), await store.choisirOption(t, 'widget', true), await store.choisirOption(t, 'widget', false)]).toEqual([true, [true, 'Agence Paul'], true, true]);
    await vieillir(t);
    expect((await gestes(t)).sort()).toEqual(['finir', 'finir']);
    expect([await lu(), (await store.compte(t))!.options]).toEqual([[false, null], []]);
    await recharger(t, 500);
    expect([await gestes(t), await solde(t)]).toEqual([[], 50_000]);
    await pool.query('update agences set suspendue_le = now() where id = $1', [id]);
    expect(await store.choisirOption(t, 'widget', true)).toBe(false);
  });

  it('🔴 la ligne de crédit : en Pro, débitée une fois le numéro dessus, gardée jusqu’à la fin de SON mois, et la formule ne descend pas dessous', async () => {
    const { t, id } = await agence(68);
    const marie = await client(id, 'solo', false);
    expect(await agences.choisirLigne(id, marie, true)).toBe('pas_pro');
    await agences.changerFormule(id, marie, 'pro');
    expect(await agences.choisirLigne(id, marie, true)).toEqual({ change: true, jusquAu: null });
    expect(await agences.choisirLigne(id, marie, true)).toEqual({ change: false, jusquAu: null });
    expect(await agences.changerFormule(id, marie, 'solo')).toBe('ligne');
    // Sans numéro, ou connecté avec la carte du client chez Meta, elle ne se paie pas et s'arrête sans rien devoir.
    expect(await agences.choisirLigne(id, marie, false)).toEqual({ change: true, jusquAu: null });
    await agences.choisirLigne(id, marie, true);
    await relier(marie);
    await store.regler(t);
    expect([await solde(t), await agences.choisirLigne(id, marie, false)]).toEqual([1_900, { change: true, jusquAu: null }]);
    expect(await agences.choisirLigne(id, marie, true)).toEqual({ manque: 100 });
    await recharger(t, 1);
    await agences.choisirLigne(id, marie, true);
    await poserLaLigne(marie);
    expect([await gestes(t), await solde(t)]).toEqual([['debiter'], 0]);
    // Arrêtée, elle court jusqu'à la fin du mois payé ; reprise avant, elle ne se paie pas deux fois.
    const fin = (await vivants(t)).find((m) => m.vendu.objet === 'ligne')!.payeJusquAu;
    expect(await agences.choisirLigne(id, marie, false)).toEqual({ change: true, jusquAu: fin });
    expect(await agences.changerFormule(id, marie, 'solo')).toBe('ligne');
    expect(await agences.choisirLigne(id, marie, true)).toEqual({ change: true, jusquAu: null });
    expect(await agences.agenceDuClient(marie)).toEqual({ tenantId: t, client: 'Client' });
    expect(await agences.choisirLigne((await agence(50)).id, marie, true)).toBe('inconnu');
  });

  it('🔴 la place d’une ligne vaut tant que l’agence la paie : finie, sans crédit ou suspendue, elle s’arrête ; reprise, elle repart', async () => {
    const { t, id } = await agence(69);
    const options = new PgOptionsCreditStore(pool);
    const marie = await client(id, 'pro');
    const aAligner = async () => (await agences.lignesAAligner(1_000)).filter((l) => l.tenantId === marie);
    expect(await options.enCours(marie)).toBeNull();
    await agences.choisirLigne(id, marie, true);
    expect(await options.enCours(marie)).toEqual({ places: 1, statut: 'actif' });
    expect(await options.vivante(marie)).toBeNull();
    const vue = async () => (await agences.marchands([id])).get(id)![0]!.ligne;
    expect(await vue()).toEqual({ etat: 'prise', jusquAu: null, numeroDessus: false, sansCredit: false });
    await poserLaLigne(marie);
    await store.regler(t);
    expect(await vue()).toEqual({ etat: 'prise', jusquAu: null, numeroDessus: true, sansCredit: false });
    expect(await aAligner()).toEqual([]);
    // Son mois passé, le crédit ne paie plus que la formule : la ligne s'arrête, et repart à la recharge.
    await vieillir(t);
    await recharger(t, 49);
    expect((await gestes(t)).sort()).toEqual(['debiter', 'finir']);
    expect([(await vue()).sansCredit, await aAligner(), await options.enCours(marie), await offre(marie)]).toEqual([true, [{ tenantId: marie, payee: false }], null, 'pro']);
    await pool.query('update lignes_credit_whatsapp set arretee_le = now() where tenant_id = $1', [marie]);
    expect(await aAligner()).toEqual([]);
    await recharger(t, 20);
    await store.regler(t);
    expect([(await vue()).sansCredit, await aAligner()]).toEqual([false, [{ tenantId: marie, payee: true }]]);
    await pool.query('update lignes_credit_whatsapp set arretee_le = null where tenant_id = $1', [marie]);
    const jusqua = (sql: string) => pool.query(`update tenants set agence_ligne_jusqu_au = ${sql} where id = $1`, [marie]);
    await jusqua(`now() + interval '2 days'`);
    expect([(await vue()).etat, await aAligner()]).toEqual(['arretee', []]);
    await jusqua(`now() - interval '1 minute'`);
    expect([(await vue()).etat, await aAligner(), await options.enCours(marie)]).toEqual([null, [{ tenantId: marie, payee: false }], null]);
    await jusqua(`'infinity'`);
    await pool.query(`update agences set suspendue_le = now() where tenant_id = $1`, [t]);
    expect(await aAligner()).toEqual([{ tenantId: marie, payee: false }]);
  });

  it('🔴 l’historique réunit l’agence, les numéros de ses clients, son crédit et leurs lignes ; jamais ceux d’une autre, ni l’adresse de notre équipe', async () => {
    const { t, id } = await agence();
    const autre = await agence();
    const [marie, chezLAutre] = [await client(id, 'base'), await client(autre.id, 'base')];
    const noter = (tenant: string, action: string, cible: string, canal: string, le: string) => pool.query(
      `insert into audit_log (tenant_id, action, target_kind, target_id, detail, canal, actor_email, at) values ($1, $2, 'tenant', $3, '{"wabaId":"w"}', $4, $5, $6)`,
      [tenant, action, cible, canal, `${canal}@itest.test`, le],
    );
    await noter(t, 'agence.client_cree', marie, 'console', '2026-12-01T10:00:00Z');
    await noter(marie, 'numero.connecte', marie, 'console', '2026-12-02T10:00:00Z');
    await noter(marie, 'contact.created', marie, 'console', '2026-12-02T11:00:00Z');
    await noter(t, 'ops.agence_reglee', t, 'ops', '2026-12-03T10:00:00Z');
    await noter(chezLAutre, 'numero.connecte', chezLAutre, 'console', '2026-12-04T10:00:00Z');
    // Un mois débité se lit au journal, avec son client : son mouvement de crédit ne le redit pas.
    await pool.query(
      `insert into agent_credit_mouvements (tenant_id, delta_micro_eur, raison, at)
       values ($1, 20000000, 'achat', '2026-12-05T10:00:00Z'), ($1, -5000, 'conso', '2026-12-05T11:00:00Z'), ($1, -15000000, 'forfait', '2026-12-05T12:00:00Z')`, [t]);
    await pool.query(
      `insert into credit_whatsapp_mouvements (tenant_id, raison, delta_micro_eur, reference, le)
       values ($1, 'achat', 50000000, $2, '2026-12-05T13:00:00Z'), ($1, 'regularisation', -90000, null, '2026-12-05T14:00:00Z'), ($3, 'achat', 70000000, $4, '2026-12-05T15:00:00Z')`,
      [marie, `cs_itest_${suffixe}`, chezLAutre, `cs_itest_autre_${suffixe}`],
    );
    const decembre = { depuis: new Date('2026-12-01T00:00:00Z'), jusqua: new Date('2026-12-06T00:00:00Z') };
    const nom = { id: marie, nom: 'Client' };
    const lues = await histoire(t, decembre);
    expect(lues.map(({ id: _id, at: _at, ...l }) => l)).toEqual([
      { action: 'ligne.achat', client: nom, detail: {}, microEur: 50_000_000, par: null },
      { action: 'credit.achat', client: null, detail: {}, microEur: 20_000_000, par: null },
      { action: 'ops.agence_reglee', client: null, detail: { wabaId: 'w' }, microEur: null, par: null },
      { action: 'numero.connecte', client: nom, detail: {}, microEur: null, par: 'console@itest.test' },
      { action: 'agence.client_cree', client: nom, detail: { wabaId: 'w' }, microEur: null, par: 'console@itest.test' },
    ]);
    // La page suivante repart après la dernière ligne lue ; un espace qui n'est pas une agence n'a pas d'historique.
    expect((await histoire(t, { ...decembre, avant: { at: lues[2]!.at, id: lues[2]!.id } })).map((l) => l.action)).toEqual(['numero.connecte', 'agence.client_cree']);
    expect(await histoire(marie)).toEqual([]);
  });

  it('🔴 les coûts : chaque client, son mois, son IA et ses messages, sur la période ; jamais ceux d’une autre agence, ni une recharge', async () => {
    const { t, id } = await agence(100);
    const autre = await agence(100);
    const [marie, ancien, chezLAutre] = [await client(id, 'solo'), await client(id, 'base', false), await client(autre.id, 'solo')];
    await store.regler(t);
    await store.regler(autre.t);
    await credits.debiter(marie, 2_310_000);
    await credits.debiter(marie, 40_000, { note: 'essai depuis la console' });
    await credits.debiter(t, 5_000, { note: 'accompagnement dans la console' });
    await credits.debiter(ancien, 7_000);
    await credits.debiter(chezLAutre, 9_000_000);
    await pool.query('update tenants set agence_id = null, formule_agence = null, formule_agence_le = null where id = $1', [ancien]);
    await pool.query(
      `insert into credit_whatsapp_provisions (tenant_id, phone_number_id, categorie, montant_micro_eur, etat)
       values ($1, 'pn', 'marketing', 60000, 'provisionne'), ($1, 'pn', 'marketing', 60000, 'rendu'), ($1, 'pn', 'utility', 30000, 'ajuste'), ($2, 'pn', 'marketing', 60000, 'provisionne')`, [marie, chezLAutre]);
    await pool.query(
      `insert into credit_whatsapp_mouvements (tenant_id, raison, delta_micro_eur, reference, jour)
       values ($1, 'achat', 50000000, $2, (now() at time zone 'Europe/Paris')::date), ($1, 'regularisation', -5000, null, (now() at time zone 'Europe/Paris')::date), ($1, 'regularisation', 1000, null, (now() at time zone 'Europe/Paris')::date - 40)`, [marie, `cs_itest_couts_${suffixe}`]);
    // Le mois dernier : hors de la période, dans « tout ». Une régularisation, elle, compte au jour de ses messages, pas à son écriture.
    await pool.query(
      `insert into agent_credit_mouvements (tenant_id, delta_micro_eur, raison, payeur_tenant_id, at) values ($1, -1000000, 'conso', $2, now() - interval '40 days'), ($1, -8000000, 'conso', $2, now() - interval '3 years')`, [marie, t]);
    const lire = async (espaceLu: string, p: Parameters<typeof coutsDeLAgence>[2] = {}) =>
      (await coutsDeLAgence(pool, espaceLu, p)).map((l) => [l.client?.nom ?? l.client, l.famille, l.poste, l.microEur]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    const hier = { depuis: new Date(Date.now() - JOUR) };
    const trier = (l: unknown[][]) => [...l].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    const deMarie = [['Client', 'mois', 'solo', 15_000_000], ['Client', 'ia', 'essai', 40_000]];
    const messages = (micro: number) => ['Client', 'messages', 'messages', micro];
    const reste = [[{ id: ancien, nom: null }, 'ia', 'agent', 7_000], [null, 'ia', 'accompagnement', 5_000]];
    expect(await lire(t, hier)).toEqual(trier([...deMarie, messages(95_000), ['Client', 'ia', 'agent', 2_310_000], ...reste]));
    expect(await lire(t)).toEqual(trier([...deMarie, messages(94_000), ['Client', 'ia', 'agent', 3_310_000], ...reste]));
    expect(await lire(t, { jusqua: new Date(Date.now() - JOUR) })).toEqual(trier([['Client', 'ia', 'agent', 1_000_000], messages(-1_000)]));
    // L'espace d'un client n'est pas une agence : il ne lit rien.
    expect(await lire(marie)).toEqual([]);
  });

  it('🔴 `tous` et `compte` lisent la même chose, chacune chez elle', async () => {
    const { t, id } = await agence(30);
    const marie = await client(id, 'solo');
    const seul = (await store.compte(t))!;
    expect((await store.tous()).find((e) => e.tenantId === t)).toEqual(seul);
    expect(seul).toMatchObject({ tenantId: t, suspendue: false, soldeMicroEur: microEurDe(3_000), options: [], clients: [{ id: marie, formule: 'solo', sansCredit: false }], vivants: [], iaOuverte: false });
    // L'IA ouverte chez un client sans numéro ne s'arrête pas : elle ne répond à personne.
    const zoe = await client(id, 'base', false);
    const ouvrir = (c: string, mode: string) => pool.query('update tenants set ia_agence = $2 where id = $1', [c, mode]);
    const lue = async () => (await store.compte(t))!.iaOuverte;
    await ouvrir(zoe, 'illimite');
    expect(await lue()).toBe(false);
    await ouvrir(marie, 'aucune');
    expect(await lue()).toBe(false);
    await ouvrir(marie, 'budget');
    expect(await lue()).toBe(true);
  });
});
