import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { creerGelNumeros } from '../../src/comptes/gel';
import { PgComptesStore } from '../../src/comptes/store.pg';
import { PgContactStore } from '../../src/crm/contact-store.pg';
import { PgOffresStore } from '../../src/offres/offre.pg';
import { creerRefusDesEntrants } from '../../src/webhooks/espace-plein';

const url = process.env.DATABASE_URL ?? '';

/**
 * CE QUE REÇOIT UN NUMÉRO GELÉ, sur une vraie base (spec `2026-12-29-plusieurs-numeros-design.md`, lot 1, point 6 de sa
 * relecture) : l'espace ajouté que la formule de son compte ne couvre plus garde ses contacts connus et ne prend aucun
 * inconnu. La porte est celle du worker, avec ses vrais magasins : le rang, l'offre du compte et les fiches se lisent en base.
 */
describe.skipIf(!url)('les comptes : ce que reçoit un numéro gelé', () => {
  let pool: Pool;
  let contacts: PgContactStore;
  const espaces: string[] = [];

  const espace = async (): Promise<string> => {
    const id = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-comptes-reception') returning id`)).rows[0]!.id;
    espaces.push(id);
    return id;
  };
  const fiche = (tenantId: string, telephone: string) =>
    pool.query('insert into contacts (tenant_id, phone_e164) values ($1, $2)', [tenantId, telephone]);

  beforeAll(() => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    contacts = new PgContactStore(pool);
  });
  afterAll(async () => {
    await pool.query('delete from abonnements_offre where tenant_id = any($1::uuid[])', [espaces]);
    await pool.query('delete from tenants where id = any($1::uuid[])', [espaces]);
    await pool.end();
  });

  it('🔴 `sansFicheActive` : le connu n’y est pas, l’inconnu oui, dans l’ordre reçu et sans doublon ; une fiche supprimée ne compte plus ; l’espace voisin n’est pas lu', async () => {
    const [t, voisin] = [await espace(), await espace()];
    await fiche(t, '+33611110001');
    await fiche(t, '+33611110002');
    await pool.query(`update contacts set deleted_at = now() where tenant_id = $1 and phone_e164 = '+33611110002'`, [t]);
    await fiche(voisin, '+33611110003');
    expect(await contacts.sansFicheActive(t, ['33611110003', '33611110001', '33611110002', '33611110003'])).toEqual(['33611110003', '33611110002']);
    expect(await contacts.sansFicheActive(t, ['33611110001'])).toEqual([]);
    expect(await contacts.sansFicheActive(t, [])).toEqual([]);
  });

  it('🔴 la porte du worker : l’espace ajouté d’un compte en Free est gelé, son contact connu entre et l’inconnu non ; le Solo du compte le rouvre', async () => {
    const [principal, ajoute] = [await espace(), await espace()];
    await pool.query(`update tenants set compte_id = $1, compte_ajoute_le = '2026-01-01T10:00:00Z' where id = $2`, [principal, ajoute]);
    await fiche(ajoute, '+33611110001');
    const comptes = new PgComptesStore(pool);
    const refuses = creerRefusDesEntrants({
      // L'offre se lit en base à chaque appel (pas de cache) : le passage en Solo se voit tout de suite.
      gel: creerGelNumeros({ offres: new PgOffresStore(pool), rang: (tenant) => comptes.rang(tenant) }),
      sansFiche: (tenant, waIds) => contacts.sansFicheActive(tenant, waIds),
      plein: (tenant, waIds) => contacts.inconnusRefuses(tenant, waIds),
    });
    expect(await refuses(ajoute, ['33611110001', '33699990000'])).toEqual({ waIds: new Set(['33699990000']), cause: 'gele' });
    expect(await refuses(ajoute, ['33611110001'])).toBeNull();
    // Le principal, lui, n'est jamais gelé : il garde la porte d'un espace plein (ici sans limite lue, donc personne de refusé).
    expect(await refuses(principal, ['33699990000'])).toBeNull();
    // Le compte passe en Solo, qui couvre deux numéros : le second est servi, l'inconnu entre.
    await pool.query(
      `insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, statut, formule)
       values ($1, $2, 'mois', true, 'actif', 'solo')`,
      [`sub_reception${principal.split('-').join('')}`, principal],
    );
    expect(await refuses(ajoute, ['33699990000'])).toBeNull();
  });
});
