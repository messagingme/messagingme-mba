import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgPersistanceFormulaire } from '../../src/flow/persistence.pg';
import { PgFlowStore } from '../../src/flow/store.pg';

/**
 * UN FORMULAIRE NÉ SANS WHATSAPP (0381, 2026-12-24), sur une vraie base : notre identifiant en clé, celui de Meta à part quand il y est.
 * Ce qui part chez Meta ne lit que ceux qui y sont, sous l'identifiant de Meta ; un bloc de scénario les lit tous, sous le nôtre.
 */
const url = process.env.DATABASE_URL ?? '';
const hex = (c: string) => `site_${c.repeat(32)}`;

describe.skipIf(!url)('un formulaire né sans WhatsApp', () => {
  let pool: Pool;
  let store: PgFlowStore;
  let t: string;
  let autre: string;
  /** Des chiffres, comme chez Meta, propres à cette exécution : l'identifiant est global à la table. */
  const base = Date.now();
  const CLASSIQUE = `${base}1`;
  const PORTE = `${base}2`;

  const creer = (id: string, ref: string) => new PgPersistanceFormulaire(pool).create({
    tenantId: t, id, name: `Formulaire ${ref}`, ref: `${base}-${ref}`, mapping: { ville: 'ville' }, champsAAssurer: [],
    screens: [{ elements: [{ kind: 'field', label: 'Ville', type: 'text', required: true, key: 'ville' }] }],
  });

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 4 });
    store = new PgFlowStore(pool);
    const espace = async () => (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-formulaire-site') returning id`)).rows[0]!.id;
    t = await espace();
    autre = await espace();
    await creer(CLASSIQUE, 'classique');
    await creer(hex('a'), 'porte');
    await creer(hex('b'), 'site');
    await creer(hex('c'), 'brouillon');
    for (const id of [CLASSIQUE, hex('a'), hex('b')]) await store.markPublished(id, t);
  });

  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [[t, autre]]);
    await pool.end();
  });

  it('🔴 son identifiant chez Meta s’écrit une fois, dans son espace ; ce que « Rafraîchir » avait importé entre-temps disparaît', async () => {
    expect(await store.insertExternal({ id: PORTE, tenantId: t, name: 'Importé', status: 'PUBLISHED' })).toBe(true);
    expect(await store.poserMetaId(hex('a'), autre, PORTE)).toBe(false);
    expect(await store.poserMetaId(hex('a'), t, PORTE)).toBe(true);
    // Rejoué après une réponse perdue, le même se reconnaît ; un autre ne le remplace pas.
    expect(await store.poserMetaId(hex('a'), t, PORTE)).toBe(true);
    expect(await store.poserMetaId(hex('a'), t, `${base}3`)).toBe(false);
    expect((await store.list(t)).map((f) => f.id).sort()).toEqual([CLASSIQUE, hex('a'), hex('b'), hex('c')].sort());
    // Et il ne se réimporte pas, dans aucun espace : deux espaces partagent parfois un compte WhatsApp.
    for (const espace of [t, autre]) expect(await store.insertExternal({ id: PORTE, tenantId: espace, name: 'Importé', status: 'PUBLISHED' })).toBe(false);
  });

  it('se retrouve par notre identifiant ou par celui de Meta, dans son espace seulement', async () => {
    expect(await store.getById(hex('a'), t)).toMatchObject({ id: hex('a'), metaId: PORTE });
    expect(await store.getById(PORTE, t)).toMatchObject({ id: hex('a'), metaId: PORTE });
    expect(await store.getById(PORTE, autre)).toBeNull();
    // Un formulaire d'aujourd'hui, et un absent de Meta, ne portent pas ce champ : leur réponse d'API ne change pas.
    for (const id of [CLASSIQUE, hex('b')]) expect(await store.getById(id, t)).not.toHaveProperty('metaId');
  });

  it('🔴 ce qui part chez Meta (bouton d’un modèle, message de son agent) n’y désigne que ce qui y est, sous l’identifiant de Meta', async () => {
    const publies = await Promise.all([CLASSIQUE, PORTE, hex('a'), hex('b'), hex('c')].map((id) => store.isPublished(id, t)));
    expect(publies).toEqual([true, true, false, false, false]);
    expect(await store.isPublished(PORTE, autre)).toBe(false);
    expect((await store.listPubliesChezMeta(t)).map((f) => f.id).sort()).toEqual([CLASSIQUE, PORTE].sort());
  });

  it('un bloc Formulaire propose tous les publiés, sous notre identifiant', async () => {
    expect((await store.listPublies(t)).map((f) => f.id).sort()).toEqual([CLASSIQUE, hex('a'), hex('b')].sort());
  });
});
