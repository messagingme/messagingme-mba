import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgConnexionsGoogle } from '../../src/google/connexions.pg';

const url = process.env.DATABASE_URL ?? '';

/**
 * LE PRÊT DU JETON D'UN MÊME COMPTE GOOGLE, CONTRE UNE VRAIE BASE (revue finale du lot Google Sheets, second rouge).
 * Google ne rend le jeton de rafraîchissement qu'au premier consentement : un deuxième espace qui connecte le même compte
 * reprend celui d'une connexion VALIDE d'un AUTRE espace, l'adresse comparée sans la casse, jamais le sien ni un refusé.
 */
describe.skipIf(!url)('le jeton du même compte Google', () => {
  let pool: Pool;
  let magasin: PgConnexionsGoogle;
  const espaces: string[] = [];

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    magasin = new PgConnexionsGoogle(pool);
    for (const n of ['itest-gs-campus-1', 'itest-gs-campus-2', 'itest-gs-campus-3', 'itest-gs-ailleurs']) {
      espaces.push((await pool.query<{ id: string }>('insert into tenants (name) values ($1) returning id', [n])).rows[0]!.id);
    }
  });

  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1)', [espaces]);
    await pool.end();
  });

  it('🔴 un autre espace qui a ce compte, valide : son jeton ; sinon rien, ni le sien, ni un refusé, ni un autre compte', async () => {
    const [campus1, campus2, campus3, ailleurs] = espaces as [string, string, string, string];
    // Aucun espace n'a encore connecté ce compte.
    expect(await magasin.jetonDuMemeCompte(campus2, 'ecole@exemple.fr')).toBeNull();
    await magasin.ranger(campus1, { email: 'Ecole@Exemple.fr', connectePar: null, jetonChiffre: 'chiffre-campus-1' });
    await magasin.ranger(ailleurs, { email: 'autre@exemple.fr', connectePar: null, jetonChiffre: 'chiffre-ailleurs' });
    // Le deuxième campus reprend le jeton du premier, l'adresse comparée sans la casse ; jamais celui d'un autre compte.
    expect(await magasin.jetonDuMemeCompte(campus2, 'ecole@exemple.fr')).toBe('chiffre-campus-1');
    // Le premier campus ne se prête pas son propre jeton.
    expect(await magasin.jetonDuMemeCompte(campus1, 'ecole@exemple.fr')).toBeNull();
    // Google retire l'accès au premier : son jeton ne vaut plus, il ne se prête plus.
    expect(await magasin.refuser(campus1, 'chiffre-campus-1')).toBe(true);
    expect(await magasin.jetonDuMemeCompte(campus3, 'ecole@exemple.fr')).toBeNull();
    expect(await magasin.autresEspacesDuCompte(campus3, 'ecole@exemple.fr')).toBe(1);
  });

  it('connexionsDuCompte compte toutes les connexions du compte, celle de l’espace lui-même comprise', async () => {
    // Le premier test a rangé ecole@ chez campus1 et autre@ ailleurs.
    expect(await magasin.connexionsDuCompte('ECOLE@exemple.fr')).toBe(1);
    expect(await magasin.connexionsDuCompte('personne@exemple.fr')).toBe(0);
  });
});
