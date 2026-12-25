import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgAgencesStore, type ReglageIa } from '../../src/agences/store.pg';
import { PgAccesCreditIaStore } from '../../src/agent/acces-credit';
import { PgCleGatewayStore } from '../../src/agent/cles-gateway.pg';
import { PgCreditStore } from '../../src/agent/credits.pg';
import { PgOffresStore } from '../../src/offres/offre.pg';
import { PgCreditsOpsStore } from '../../src/ops/credits.pg';
import { PgUserStore } from '../../src/user/store.pg';

const url = process.env.DATABASE_URL ?? '';
const MICRO = 1_000_000;
const budget = (euros: number): ReglageIa => ({ mode: 'budget', montantMicroEur: euros * MICRO });

/**
 * 0373 : L'IA DES CLIENTS D'UNE AGENCE, UN SEUL POT, sur une vraie base. Qui paie, ce qui s'arrête et quand, ce que chacun
 * lit : tout vit dans des fonctions SQL et dans l'instruction du débit, qu'aucun faux dépôt ne montre.
 *
 * ⚠️ Ne PAS le lancer contre une vraie base : la CI monte un Postgres jetable pour ça (job `integration`).
 */
describe.skipIf(!url)('0373 : le Crédit IA d’une agence et de ses clients', () => {
  let pool: Pool;
  let agences: PgAgencesStore;
  let credits: PgCreditStore;
  const alertes: Array<[string, number, number]> = [];
  const suffixe = randomBytes(4).toString('hex');
  const espaces: string[] = [];
  let n = 0;
  let agence = { tenantId: '', id: '' };

  const acces = () => new PgAccesCreditIaStore(pool, 100 * MICRO);
  async function ouvrirAgence(): Promise<{ tenantId: string; id: string }> {
    const e = await new PgUserStore(pool).createTenantWithAdmin('itest-0373', { email: `chef.${++n}.${suffixe}@ia.invalid`, name: null, passwordHash: 'scrypt$aa$bb' });
    espaces.push(e.tenantId);
    const r = await agences.regler(e.tenantId, { nom: 'Agence', plafondFree: 20, suspendue: false });
    if (typeof r === 'string') throw new Error(r);
    return { tenantId: e.tenantId, id: r.apres.id };
  }
  async function client(ia: ReglageIa, nom = 'Boutique'): Promise<string> {
    // En Pro sans passer par le crédit que cette formule demande : ces cas le mesurent au micro-euro.
    const r = await agences.creerMarchand(agence.id, nom, 'base', ia);
    if (typeof r === 'string' || 'manque' in r) throw new Error(JSON.stringify(r));
    espaces.push(r.id);
    await pool.query(`update tenants set formule_agence = 'pro' where id = $1`, [r.id]);
    return r.id;
  }
  const iaDe = async (id: string) => (await agences.marchands([agence.id])).get(agence.id)!.find((c) => c.id === id)!.ia;

  beforeAll(() => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 8 });
    agences = new PgAgencesStore(pool);
    credits = new PgCreditStore(pool, async (t, avant, apres) => { alertes.push([t, avant, apres]); });
  });
  afterAll(async () => { await pool.query('delete from tenants where id = any($1::uuid[])', [espaces]); await pool.end(); });
  beforeEach(async () => { agence = await ouvrirAgence(); alertes.length = 0; });

  it('🔴 l’IA d’un client se débite chez son agence, sa ligne reste chez lui, et l’alerte va à l’agence', async () => {
    await credits.crediter(agence.tenantId, 10 * MICRO, 'itest');
    const c = await client({ mode: 'illimite' });
    await credits.debiter(c, 2 * MICRO);
    await credits.debiterTraduction(c, 1 * MICRO);
    await credits.debiterTraduction(c, 1 * MICRO);
    expect(await credits.solde(agence.tenantId)).toBe(6 * MICRO);
    expect(await credits.solde(c)).toBe(0);
    expect(alertes).toEqual([[agence.tenantId, 10 * MICRO, 8 * MICRO], [agence.tenantId, 8 * MICRO, 7 * MICRO], [agence.tenantId, 7 * MICRO, 6 * MICRO]]);
    const lignes = await pool.query('select tenant_id, payeur_tenant_id, delta_micro_eur::int as d from agent_credit_mouvements where tenant_id = $1 order by d', [c]);
    expect(lignes.rows).toEqual([{ tenant_id: c, payeur_tenant_id: agence.tenantId, d: -2 * MICRO }, { tenant_id: c, payeur_tenant_id: agence.tenantId, d: -2 * MICRO }]);
    expect((await iaDe(c)).coutDuMoisMicroEur).toBe(4 * MICRO);
  });

  it('🔴 le réglage ouvre et ferme : aucune, budget jusqu’à son bout, illimité tant que l’agence a du crédit', async () => {
    await credits.crediter(agence.tenantId, 3 * MICRO, 'itest');
    const [sans, avecBudget, illimite] = [await client({ mode: 'aucune' }), await client(budget(1)), await client({ mode: 'illimite' })];
    expect(await Promise.all([sans, avecBudget, illimite].map((t) => acces().acces(t)))).toEqual(['agence', 'ok', 'ok']);
    await credits.debiter(avecBudget, 1_100_000);
    // Le dernier tour se paie en entier ; le budget est fini, l'agence et l'autre client continuent.
    expect(await iaDe(avecBudget)).toMatchObject({ mode: 'budget', donneMicroEur: MICRO, resteMicroEur: -100_000 });
    expect(await Promise.all([avecBudget, illimite, agence.tenantId].map((t) => acces().acces(t)))).toEqual(['agence', 'ok', 'ok']);
    // 🔴 Le crédit de l'agence vide arrête tout le monde, l'illimité compris.
    await credits.debiter(illimite, 1_900_000);
    expect(await Promise.all([illimite, agence.tenantId].map((t) => acces().acces(t)))).toEqual(['agence', 'epuise']);
    await credits.crediter(agence.tenantId, 1 * MICRO, 'itest');
    expect(await acces().acces(illimite)).toBe('ok');
  });

  it('un budget rajouté s’additionne, dépassement compris ; un retour au budget repart de zéro', async () => {
    const c = await client(budget(1));
    await credits.debiter(c, 1_100_000);
    expect(await agences.reglerIa(agence.id, c, budget(5))).toEqual({ avant: 'budget' });
    expect(await iaDe(c)).toMatchObject({ donneMicroEur: 6 * MICRO, resteMicroEur: 4_900_000 });
    await agences.reglerIa(agence.id, c, { mode: 'illimite' });
    // Illimité : le reste d'un budget ne baisse plus.
    await credits.debiter(c, MICRO);
    expect(await iaDe(c)).toMatchObject({ mode: 'illimite', donneMicroEur: 0, resteMicroEur: 0 });
    await agences.reglerIa(agence.id, c, budget(2));
    expect(await iaDe(c)).toMatchObject({ mode: 'budget', donneMicroEur: 2 * MICRO, resteMicroEur: 2 * MICRO });
  });

  it('🔴 des débits simultanés de deux clients ne perdent rien, ni chez l’agence ni dans les budgets', async () => {
    await credits.crediter(agence.tenantId, 50 * MICRO, 'itest');
    const [a, b] = [await client(budget(20)), await client(budget(20))];
    await Promise.all(Array.from({ length: 24 }, (_, i) => (i % 3 === 0 ? credits.debiterTraduction(i % 2 ? a : b, MICRO) : credits.debiter(i % 2 ? a : b, MICRO))));
    expect(await credits.solde(agence.tenantId)).toBe(26 * MICRO);
    expect([(await iaDe(a)).resteMicroEur, (await iaDe(b)).resteMicroEur]).toEqual([8 * MICRO, 8 * MICRO]);
  });

  it('🔴 l’agence d’une autre ne règle rien ici, et une agence suspendue n’ouvre plus rien', async () => {
    await credits.crediter(agence.tenantId, 5 * MICRO, 'itest');
    const c = await client({ mode: 'illimite' });
    const autre = await ouvrirAgence();
    expect(await agences.reglerIa(autre.id, c, { mode: 'aucune' })).toBe('inconnu');
    expect((await iaDe(c)).mode).toBe('illimite');
    await agences.regler(agence.tenantId, { nom: 'Agence', plafondFree: 20, suspendue: true });
    expect(await acces().acces(c)).toBe('agence');
    expect(await acces().margeDeCle(c)).toBe(0);
    expect(await agences.reglerIa(agence.id, c, budget(1))).toBe('suspendue');
  });

  it('🔴 le client ne lit aucun montant : son état, son historique et sa courbe ; l’agence les lit par client et par mois', async () => {
    await credits.crediter(agence.tenantId, 10 * MICRO, 'itest');
    const c = await client(budget(4), 'Boutique de Marie');
    await credits.debiter(c, MICRO);
    await credits.debiter(agence.tenantId, MICRO);
    expect(await acces().etat(c)).toEqual({
      acces: 'ok', illimite: false, soldeMicroEur: 0, consommationDuMoisMicroEur: 0, plafondMicroEur: null,
      agence: { nom: 'Agence', mode: 'budget', pourcentUtilise: 25 },
    });
    expect(await credits.historique(c, 50)).toEqual([]);
    expect((await credits.serie(c)).every((p) => p.soldeMicroEur === 0 && p.consommationMicroEur === 0)).toBe(true);
    const chez = await credits.historique(agence.tenantId, 50);
    expect(chez.map((l) => [l.raison, l.deltaMicroEur, l.client]).sort()).toEqual([
      ['client', -MICRO, 'Boutique de Marie'], ['conso', -MICRO, undefined], ['recharge', 10 * MICRO, undefined],
    ]);
    const serie = await credits.serie(agence.tenantId);
    expect(serie.at(-1)).toMatchObject({ soldeMicroEur: 8 * MICRO, consommationMicroEur: 2 * MICRO });
    // La courbe se reconstruit à rebours : la veille de la recharge, le solde était nul.
    expect(serie[0]!.soldeMicroEur).toBe(0);
  });

  it('🔴 la clé d’un client garde ce qu’il peut encore consommer, et monte avec la recharge de l’agence', async () => {
    await credits.crediter(agence.tenantId, 3 * MICRO, 'itest');
    const [petit, grand, ouvert] = [await client(budget(1)), await client(budget(50)), await client({ mode: 'illimite' })];
    expect(await Promise.all([petit, grand, ouvert].map((t) => acces().margeDeCle(t)))).toEqual([MICRO, 3 * MICRO, 3 * MICRO]);
    const cles = new PgCleGatewayStore(pool, (s) => s, (s) => s, () => {});
    await cles.enregistrer(ouvert, { cleId: `cle-${ouvert}`, cle: 'x', plafondMicroEur: 3 * MICRO });
    expect(await acces().marchandsACle(agence.tenantId)).toEqual([ouvert]);
    expect(await acces().marchandsACle(null)).toContain(ouvert);
    await credits.debiter(ouvert, MICRO);
    await credits.crediter(agence.tenantId, 5 * MICRO, 'itest');
    const cibles: number[] = [];
    await cles.ajusterPlafond(ouvert, async (_c, cible) => { cibles.push(cible); return cible; }, await acces().margeDeCle(ouvert));
    // Ce que la clé a consommé (1 €), plus ce que l'agence a encore (7 €).
    expect(cibles).toEqual([8 * MICRO]);
  });

  it('une agence en Entreprise paie l’IA de ses clients au contrat, sous SON plafond du mois', async () => {
    await pool.query('update tenants set offre_entreprise = true, entreprise_plafond_ia_micro_eur = $2 where id = $1', [agence.tenantId, 5 * MICRO]);
    const c = await client({ mode: 'illimite' });
    await credits.debiter(c, 2 * MICRO);
    await credits.debiter(agence.tenantId, 1 * MICRO);
    expect(await credits.solde(agence.tenantId)).toBe(0);
    expect((await acces().etat(agence.tenantId)).consommationDuMoisMicroEur).toBe(3 * MICRO);
    expect(await acces().acces(c)).toBe('ok');
    await credits.debiterTraduction(c, 2 * MICRO);
    expect(await acces().acces(c)).toBe('agence');
    expect(alertes).toEqual([]);
    // 🔴 `/ops` facture qui paie : les 5 € à l'agence, rien à son client.
    const lignes = (await new PgCreditsOpsStore(pool, 100 * MICRO, 0.92).vue()).espaces;
    const ligne = (id: string) => lignes.find((l) => l.tenantId === id)!;
    expect(ligne(agence.tenantId).aFacturer).toEqual({ moisMicroEur: 5 * MICRO, moisPrecedentMicroEur: 0 });
    expect(ligne(agence.tenantId).ia.consommation.moisMicroEur).toBe(5 * MICRO);
    expect(ligne(c).aFacturer).toBeNull();
    expect(ligne(c).ia.consommation.moisMicroEur).toBe(0);
  });

  it('un client ouvert avant ce réglage n’a pas d’IA, et `/ops` sait qu’il a une agence', async () => {
    await credits.crediter(agence.tenantId, 5 * MICRO, 'itest');
    const c = await client({ mode: 'illimite' });
    await pool.query('update tenants set ia_agence = null where id = $1', [c]);
    expect(await acces().acces(c)).toBe('agence');
    expect((await iaDe(c)).mode).toBe('aucune');
    const offres = new PgOffresStore(pool);
    expect((await offres.lireEntreprise(c))?.agenceDuMarchand).toBe('Agence');
    expect((await offres.lireEntreprise(agence.tenantId))?.agenceDuMarchand).toBeNull();
  });
});
