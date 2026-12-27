import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgAgencesStore } from '../../src/agences/store.pg';
import { plafondDesInvitations } from '../../src/agences/plafond-invitations';
import { bornesDuJour, jourDeParis } from '../../src/api/quotas';
import { PgCompteurDebit } from '../../src/db/debit.pg';
import { inviterMembre, type DepsInvitation } from '../../src/http/users';
import { PgUserStore } from '../../src/user/store.pg';

const url = process.env.DATABASE_URL ?? '';
const SANS_IA = { mode: 'aucune' } as const;

/**
 * LE PLAFOND PAR JOUR DES INVITATIONS D'UNE AGENCE, sur une vraie base : la lecture qui rattache un espace à son agence, la
 * ligne du compteur partagé, deux copies de l'API qui se disputent les dernières places, et le geste d'invitation entier.
 *
 * ⚠️ Ne PAS le lancer contre une vraie base : la CI monte un Postgres jetable pour ça (job `integration`).
 */
describe.skipIf(!url)('le plafond par jour des invitations d’une agence, en base', () => {
  let poolA: Pool;
  let poolB: Pool;
  let users: PgUserStore;
  let agences: PgAgencesStore;
  const suffixe = randomBytes(4).toString('hex');
  const espaces: string[] = [];
  let n = 0;

  async function direct(): Promise<{ tenantId: string; userId: string }> {
    const r = await users.createTenantWithAdmin('itest-plafond-invitations', {
      email: `chef.${++n}.${suffixe}@plafond.invalid`, name: null, passwordHash: 'scrypt$aa$bb',
    });
    espaces.push(r.tenantId);
    return r;
  }
  async function agence() {
    const e = await direct();
    const r = await agences.regler(e.tenantId, { nom: 'Agence', plafondFree: 20, suspendue: false });
    if (typeof r === 'string') throw new Error(r);
    await poolA.query('insert into agent_credits (tenant_id, solde_micro_eur) values ($1, 1000000000)', [e.tenantId]);
    return { ...e, id: r.apres.id };
  }
  async function marchand(agenceId: string): Promise<string> {
    const r = await agences.creerMarchand(agenceId, 'Boutique', 'solo', SANS_IA);
    if (typeof r === 'string' || 'manque' in r) throw new Error(JSON.stringify(r));
    espaces.push(r.id);
    return r.id;
  }
  const place = (pool: Pool, parJour: number) => plafondDesInvitations({ agences: new PgAgencesStore(pool), compteur: new PgCompteurDebit(pool), parJour });
  const lignes = async (agenceTenantId: string) => (await poolA.query<{ cle: string; n: number; debut_ms: string; fin_ms: string }>(
    `select cle, n, (extract(epoch from fenetre) * 1000)::bigint as debut_ms, (extract(epoch from expire_le) * 1000)::bigint as fin_ms
       from compteurs_debit where starts_with(cle, $1)`, [`agence.invitations.jour|${agenceTenantId}|`],
  )).rows;

  beforeAll(() => {
    poolA = new Pool({ connectionString: url, ssl: pgSsl() });
    poolB = new Pool({ connectionString: url, ssl: pgSsl() });
    users = new PgUserStore(poolA);
    agences = new PgAgencesStore(poolA);
  });
  afterAll(async () => {
    await poolA.query('delete from compteurs_debit where cle = any($1::text[])', [espaces.map((e) => `agence.invitations.jour|${e}|${jourDeParis(Date.now())}`)]);
    await poolA.query('delete from tenants where id = any($1::uuid[])', [espaces]);
    await poolA.query('delete from identities where email like $1', [`%.${suffixe}@plafond.invalid`]);
    await poolA.end();
    await poolB.end();
  });

  it('🔴 le compte est celui de l’agence, tous ses marchands confondus ; ni une autre agence, ni un client direct, ni son propre espace n’y entrent', async () => {
    const [a, b, d] = [await agence(), await agence(), await direct()];
    const [m1, m2, autre] = [await marchand(a.id), await marchand(a.id), await marchand(b.id)];
    const prendre = place(poolA, 3);
    expect(await prendre(m1)).toBeNull();
    expect(await prendre(m2)).toBeNull();
    expect(await prendre(m1)).toBeNull();
    const refus = await prendre(m2);
    expect(refus).toMatchObject({ max: 3 });
    // L'attente court jusqu'au minuit de Paris suivant : au plus un jour de 25 heures.
    expect(refus!.attenteS).toBeGreaterThan(0);
    expect(refus!.attenteS).toBeLessThanOrEqual(25 * 3_600);
    // Un refus n'a rien ajouté, et la ligne est celle du jour de Paris, de son minuit à son minuit.
    const jour = jourDeParis(Date.now());
    const { debutMs, finMs } = bornesDuJour(jour);
    expect(await lignes(a.tenantId)).toEqual([{ cle: `agence.invitations.jour|${a.tenantId}|${jour}`, n: 3, debut_ms: String(debutMs), fin_ms: String(finMs) }]);
    // L'autre agence a son propre compte.
    expect(await prendre(autre)).toBeNull();
    expect((await lignes(b.tenantId)).map((l) => l.n)).toEqual([1]);
    // Un client direct et l'espace de l'agence elle-même : jamais comptés, jamais refusés.
    for (let i = 0; i < 5; i += 1) {
      expect(await prendre(d.tenantId)).toBeNull();
      expect(await prendre(a.tenantId)).toBeNull();
    }
    expect(await lignes(d.tenantId)).toEqual([]);
    expect((await lignes(a.tenantId)).map((l) => l.n)).toEqual([3]);
  });

  it('🔴 deux copies de l’API se disputent les dernières places : il en part exactement le plafond', async () => {
    const a = await agence();
    const [m1, m2] = [await marchand(a.id), await marchand(a.id)];
    const copies = [place(poolA, 5), place(poolB, 5)];
    const verdicts = await Promise.all(Array.from({ length: 16 }, (_, i) => copies[i % 2]!(i % 3 === 0 ? m1 : m2)));
    expect(verdicts.filter((v) => v === null)).toHaveLength(5);
    expect(verdicts.filter((v) => v !== null)).toHaveLength(11);
    expect((await lignes(a.tenantId)).map((l) => l.n)).toEqual([5]);
  });

  it('🔴 le geste entier : au plafond, l’invitation est refusée AVANT le compte en attente, et aucun e-mail ne part', async () => {
    const a = await agence();
    const m = await marchand(a.id);
    const envoyes: string[] = [];
    const deps: DepsInvitation = {
      users, audit: undefined,
      createInviteToken: async () => 'jeton',
      consoleDe: async () => 'https://console.exemple.test',
      signatureDe: async () => null,
      sendEmail: async (e) => { envoyes.push(e.to); },
      placeDuJour: place(poolA, 1),
    };
    const premiere = await inviterMembre(deps, m, { email: `une.${suffixe}@plafond.invalid`, role: 'admin', nom: '' }, {});
    expect(premiere.ok).toBe(true);
    const avant = (await users.list(m)).length;
    const seconde = await inviterMembre({ ...deps, motDeLAgence: true }, m, { email: `deux.${suffixe}@plafond.invalid`, role: 'admin', nom: '' }, {});
    expect(seconde).toMatchObject({ ok: false, statut: 429, details: { code: 'invitations_jour' } });
    expect(!seconde.ok && seconde.erreur).toContain('plafond de 1 invitations par jour');
    expect((await users.list(m)).length).toBe(avant);
    expect(envoyes).toEqual([`une.${suffixe}@plafond.invalid`]);
    // Chez un client direct, le même plafond ne refuse rien.
    const d = await direct();
    for (const qui of ['a', 'b']) {
      expect((await inviterMembre(deps, d.tenantId, { email: `${qui}.direct.${suffixe}@plafond.invalid`, role: 'admin', nom: '' }, {})).ok).toBe(true);
    }
  });
});
