import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgContactStore } from '../../src/crm/contact-store.pg';
import { PgUserFieldStore } from '../../src/crm/field-store.pg';
import { importContacts } from '../../src/crm/import';
import { empreinteRefus } from '../../src/crm/refus-effaces';
import { importerLesClients } from '../../src/http/shopify';
import type { DepsGestionShopify } from '../../src/shopify/gestion';
import type { ClientAbonne } from '../../src/shopify/clients';

/**
 * 🔴 LE CONSENTEMENT FINAL D'UN IMPORT DE CLIENTS SHOPIFY, CONTRE UNE VRAIE BASE (lot « parité du lot 1 », point 3). Les
 * deux gestes : celui de Claude par défaut (les clients déclarés consentants par la personne, `declarePar`) et celui de la
 * console, que Claude sait faire désormais (aucun consentement, `null`). Pour chacun, cinq numéros :
 *  - un numéro neuf : il naît consentant (déclaré) ou sans consentement ;
 *  - une fiche déjà dans l'espace : jamais touchée, ni son consentement ni ses étiquettes ;
 *  - une fiche supprimée à l'ancienne (son numéro gardé) : rétablie, son consentement jamais rétrogradé par l'import ;
 *  - une fiche effacée sans STOP : recréée comme un numéro neuf ;
 *  - 🔴 une fiche effacée en STOP (la liste de refus) : elle renaît désabonnée, dans les DEUX modes.
 * La lecture chez Shopify est un faux (la boutique, son jeton, ses abonnés) : ce qui est éprouvé est l'écriture, par le
 * MÊME import et le MÊME compte des places que la production. Joué par le job `integration`, jamais en local.
 */
const url = process.env.DATABASE_URL ?? '';

describe.skipIf(!url)('le consentement d’un import de clients Shopify, dans les deux modes (Postgres)', () => {
  let pool: Pool;
  let contacts: PgContactStore;
  let champs: PgUserFieldStore;
  const espaces: string[] = [];
  let numero = 0;
  const telephone = (): string => `+336007${String(++numero).padStart(5, '0')}`;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 4 });
    contacts = new PgContactStore(pool);
    champs = new PgUserFieldStore(pool);
  });

  afterAll(async () => {
    for (const t of espaces) await pool.query('delete from tenants where id = $1', [t]);
    await pool.end();
  });

  /** La gestion Shopify de l'import : la boutique et ses abonnés en faux, les places et l'import réels. */
  function gestion(abonnes: ClientAbonne[]): DepsGestionShopify {
    return {
      store: {
        acces: async () => ({ domaine: 'itest.myshopify.com', clientId: 'cid', secret: 'shpss_x', pays: 'FR', etat: 'connectee', origine: 'claude_code' }),
      },
      jeton: async () => ({ ok: true, jeton: 'jeton' }),
      lireClients: async () => ({ ok: true, abonnes, sansTelephone: 0, complet: true }),
      places: (t: string, n: readonly string[]) => contacts.placesContacts(t, n),
      importer: (input: Parameters<DepsGestionShopify['importer']>[0]) => importContacts(input, { contacts, userFields: champs }),
    } as unknown as DepsGestionShopify;
  }

  /** Un espace et ses cinq numéros, chacun dans l'état qu'il décrit. */
  async function preparer(nom: string) {
    const t = (await pool.query<{ id: string }>('insert into tenants (name) values ($1) returning id', [nom])).rows[0]!.id;
    espaces.push(t);
    const neuf = telephone();
    const present = telephone();
    await contacts.upsertByPhoneReturningId({ tenantId: t, phoneE164: present, profileName: 'Présente', fields: {}, optInStatus: 'unknown' });
    // Une suppression d'avant l'anonymisation (fbc58d04b) : la ligne garde son numéro, marquée supprimée.
    const ancienne = telephone();
    const { id: idAncienne } = await contacts.upsertByPhoneReturningId({ tenantId: t, phoneE164: ancienne, profileName: 'Ancienne', fields: {}, optInStatus: 'unknown' });
    await pool.query('update contacts set deleted_at = now() where id = $1', [idAncienne]);
    // Effacée sans STOP, par le seul chemin qui supprime aujourd'hui : son numéro est anonymisé, rien n'en reste.
    const effacee = telephone();
    const { id: idEffacee } = await contacts.upsertByPhoneReturningId({ tenantId: t, phoneE164: effacee, profileName: 'Effacée', fields: {}, optInStatus: 'opted_in' });
    await contacts.purgeMany(t, [idEffacee]);
    // Effacée en STOP : la liste de refus garde l'empreinte du numéro.
    const stop = telephone();
    const { id: idStop } = await contacts.upsertByPhoneReturningId({ tenantId: t, phoneE164: stop, profileName: 'Stop', fields: {}, optInStatus: 'opted_in' });
    await contacts.setOptInByWaId(t, stop.slice(1), 'opted_out', 'personne', 'stop');
    await contacts.purgeMany(t, [idStop]);
    expect((await pool.query('select 1 from refus_effaces where tenant_id = $1 and empreinte = $2', [t, empreinteRefus(t, { tel: stop })])).rowCount).toBe(1);
    const abonnes = [neuf, present, ancienne, effacee, stop].map((tel) => ({ telephone: tel, nom: `Client ${tel.slice(-3)}` }));
    return { t, neuf, present, ancienne, effacee, stop, abonnes };
  }

  /** La fiche vivante d'un numéro, telle que l'import l'a laissée. */
  async function fiche(t: string, tel: string) {
    const r = await pool.query<{ opt_in_status: string; opt_in_source: string | null; tags: string[]; profile_name: string | null }>(
      'select opt_in_status, opt_in_source, tags, profile_name from contacts where tenant_id = $1 and phone_e164 = $2 and deleted_at is null',
      [t, tel],
    );
    expect(r.rows, tel).toHaveLength(1);
    return r.rows[0]!;
  }

  it('🔴 déclaré par la personne (Claude, par défaut) : les neufs et les rétablis consentants, la présente intacte, le STOP gardé', async () => {
    const e = await preparer('itest-shopify-import-declare');
    const audits: Array<Record<string, unknown> | undefined> = [];
    const r = await importerLesClients(
      { gestion: gestion(e.abonnes), audit: async (_t, _a, _action, _c, detail) => { audits.push(detail); } },
      e.t, 10, 'u1', { auth: { userId: 'u1' } }, null,
    );
    // Créées : la neuve, l'effacée et celle du STOP ; rétablie : l'ancienne supprimée ; la présente n'est pas comptée.
    expect(r).toMatchObject({ ok: true, valeur: { importes: 3, retablis: 1, restent: 0 } });
    expect(audits).toEqual([{ importes: 3, retablis: 1, consentement: 'declare' }]);
    const source = 'import Shopify, déclaré dans une IA connectée par u1';
    expect(await fiche(e.t, e.neuf)).toMatchObject({ opt_in_status: 'opted_in', opt_in_source: source, tags: ['Shopify'] });
    expect(await fiche(e.t, e.present)).toMatchObject({ opt_in_status: 'unknown', opt_in_source: null, tags: [], profile_name: 'Présente' });
    expect(await fiche(e.t, e.ancienne)).toMatchObject({ opt_in_status: 'opted_in', opt_in_source: source, tags: ['Shopify'] });
    expect(await fiche(e.t, e.effacee)).toMatchObject({ opt_in_status: 'opted_in', opt_in_source: source, tags: ['Shopify'] });
    expect((await fiche(e.t, e.stop)).opt_in_status).toBe('opted_out');
  });

  it('🔴 sans consentement (le geste de la console) : personne n’est consentant, la présente intacte, le STOP gardé', async () => {
    const e = await preparer('itest-shopify-import-aucun');
    const audits: Array<Record<string, unknown> | undefined> = [];
    const r = await importerLesClients(
      { gestion: gestion(e.abonnes), audit: async (_t, _a, _action, _c, detail) => { audits.push(detail); } },
      e.t, 10, null, { auth: { userId: 'u1' } }, null,
    );
    expect(r).toMatchObject({ ok: true, valeur: { importes: 3, retablis: 1, restent: 0 } });
    expect(audits).toEqual([{ importes: 3, retablis: 1, consentement: 'aucun' }]);
    expect(await fiche(e.t, e.neuf)).toMatchObject({ opt_in_status: 'unknown', opt_in_source: null, tags: ['Shopify'] });
    expect(await fiche(e.t, e.present)).toMatchObject({ opt_in_status: 'unknown', opt_in_source: null, tags: [], profile_name: 'Présente' });
    expect(await fiche(e.t, e.ancienne)).toMatchObject({ opt_in_status: 'unknown', tags: ['Shopify'] });
    expect(await fiche(e.t, e.effacee)).toMatchObject({ opt_in_status: 'unknown', opt_in_source: null, tags: ['Shopify'] });
    expect((await fiche(e.t, e.stop)).opt_in_status).toBe('opted_out');
  });

  it('🔴 un consentement déjà donné ne recule pas par un import sans consentement : une ancienne fiche consentante le garde', async () => {
    const e = await preparer('itest-shopify-import-garde');
    await pool.query("update contacts set opt_in_status = 'opted_in', opt_in_source = 'formulaire' where tenant_id = $1 and phone_e164 = $2", [e.t, e.ancienne]);
    await importerLesClients({ gestion: gestion(e.abonnes), audit: async () => undefined }, e.t, 10, null, {}, null);
    expect(await fiche(e.t, e.ancienne)).toMatchObject({ opt_in_status: 'opted_in', opt_in_source: 'formulaire', tags: ['Shopify'] });
  });
});
