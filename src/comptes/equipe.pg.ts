import type { PoolClient } from 'pg';
import { DANS_L_EQUIPE, MEME_PERSONNE } from '../agences/membres.pg';
import { deriveTenantCode, makeCode } from '../ids/code';
import { AJOUTE_AU_COMPTE_SQL } from './sql';

/**
 * L'ÉQUIPE D'UN COMPTE DANS SES ESPACES AJOUTÉS (spec du 2026-12-29, lot 1) : chaque membre actif du principal a son accès
 * dans chaque espace ajouté, même identité, même rôle (`users.membre_du_compte`). C'est le mécanisme des agences
 * (`src/agences/membres.pg.ts`), à deux écarts : le rôle est celui que la personne a dans le principal, pas toujours
 * administrateur, et le verrou se prend sur la ligne du principal, faute d'une table à part.
 */

/** Un membre du principal (`$1`) qui compte : actif, son invitation acceptée, et pas lui-même un accès tenu par ailleurs. */
const MEMBRE = (m: string): string => `${DANS_L_EQUIPE(m, '$1')} and not ${m}.membre_agence and not ${m}.membre_du_compte`;
/** Les accès que le compte tient dans ses espaces ajoutés : `c` sur `users`, `t` sur `tenants`. */
const TENUS = `${AJOUTE_AU_COMPTE_SQL('t', '$1')} and c.tenant_id = t.id and c.membre_du_compte`;

/**
 * Aligne les accès tenus par le compte sur l'équipe du principal : ajoute, réactive, désactive, suit le rôle, ne supprime
 * jamais. Rejouable sans effet. Un compte que la personne avait déjà dans l'espace ajouté (`membre_du_compte` faux) reste le
 * sien, quoi qu'il arrive.
 * 🔴 La ligne du principal se verrouille AVANT toute lecture, avec le client de la transaction : sinon une personne retirée
 * pendant l'ajout d'un espace y garderait un accès. `for no key update`, et pas `for update` : deux alignements se suivent,
 * sans faire attendre les écritures qui citent l'espace par une clé étrangère (un message, une fiche).
 */
export async function alignerEquipeDuCompte(client: Pick<PoolClient, 'query'>, principalId: string): Promise<void> {
  const p = await client.query('select 1 from tenants where id = $1 for no key update', [principalId]);
  if ((p.rowCount ?? 0) === 0) return;
  const present = `exists (select 1 from users m where ${MEMBRE('m')} and ${MEME_PERSONNE('m', 'c')})`;
  await client.query(`update users c set disabled_at = now() from tenants t where ${TENUS} and c.disabled_at is null and not ${present}`, [principalId]);
  await client.query(`update users c set disabled_at = null from tenants t where ${TENUS} and c.disabled_at is not null and ${present}`, [principalId]);
  await client.query(
    `update users c set role = m.role from tenants t, users m
      where ${TENUS} and ${MEMBRE('m')} and ${MEME_PERSONNE('m', 'c')} and c.role <> m.role`,
    [principalId],
  );
  const { rows } = await client.query<{ tenant_id: string; email: string; name: string | null; password_hash: string | null; identity_id: string | null; role: string }>(
    `select t.id as tenant_id, m.email, m.name, m.password_hash, m.identity_id, m.role
       from tenants t join users m on ${MEMBRE('m')}
      where ${AJOUTE_AU_COMPTE_SQL('t', '$1')} and not exists (select 1 from users c where c.tenant_id = t.id and ${MEME_PERSONNE('m', 'c')})`,
    [principalId],
  );
  if (rows.length === 0) return;
  // `on conflict` : l'espace ajouté invite la même adresse au même instant. Ce compte est alors le sien.
  await client.query(
    `insert into users (tenant_id, email, name, password_hash, identity_id, code, role, membre_du_compte)
     select l.*, true from unnest($1::uuid[], $2::text[], $3::text[], $4::text[], $5::uuid[], $6::text[], $7::text[]) as l
     on conflict do nothing`,
    [
      rows.map((r) => r.tenant_id), rows.map((r) => r.email), rows.map((r) => r.name), rows.map((r) => r.password_hash),
      rows.map((r) => r.identity_id), rows.map((r) => makeCode('usr', deriveTenantCode(r.tenant_id))), rows.map((r) => r.role),
    ],
  );
}

/**
 * 🔴 LE VERROU DU COMPTE : consultatif, de transaction, sur la clé du principal. Tout changement d'équipe le prend
 * (`alignerSiCompte`), et le geste qui rattache ou détache un numéro le prend EN PREMIER (`src/comptes/gestion.pg.ts`) : un
 * changement d'équipe et le rattachement du premier numéro se suivent donc, aucun ne lit l'état que l'autre n'a pas validé.
 * Sans lui, la personne retirée du principal à cet instant gardait un accès actif dans l'espace ajouté.
 * Consultatif, et pas un verrou de la ligne `tenants` : celui-ci croiserait le réglage d'une agence dans `/ops` (`tenants`
 * puis `agences`, quand l'invitation d'une agence tient `agences` d'abord) et la suppression d'un espace (`tenants` puis la
 * cascade sur `users`). Celui-là ne rencontre que lui-même. ⚠️ Après lui, toute requête passe par ce client, jamais par le pool.
 */
export async function verrouillerLeCompte(client: Pick<PoolClient, 'query'>, principalId: string): Promise<void> {
  await client.query(`select pg_advisory_xact_lock(hashtextextended('compte:' || $1::text, 0))`, [principalId]);
}

/**
 * Après un changement dans l'équipe de `tenantId`, dans la même transaction et à sa fin : sans effet si aucun espace ne lui est
 * ajouté. Le verrou du compte d'abord, pour que cette lecture voie un rattachement en cours ou l'attende.
 */
export async function alignerSiCompte(client: Pick<PoolClient, 'query'>, tenantId: string): Promise<void> {
  await verrouillerLeCompte(client, tenantId);
  const a = await client.query(`select 1 from tenants t where ${AJOUTE_AU_COMPTE_SQL('t', '$1')} limit 1`, [tenantId]);
  if ((a.rowCount ?? 0) > 0) await alignerEquipeDuCompte(client, tenantId);
}
