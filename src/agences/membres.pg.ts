import type { PoolClient } from 'pg';
import { deriveTenantCode, makeCode } from '../ids/code';

/**
 * LES GENS D'UNE AGENCE DANS LES ESPACES DE SES MARCHANDS (0367) : à chaque membre actif de l'espace de l'agence, son
 * compte administrateur dans chacun d'eux (`users.membre_agence`). Rien ne lit l'équipe de l'agence au moment d'entrer :
 * ces comptes sont la seule porte, d'où leur alignement dans la transaction même qui change l'équipe ou crée un espace.
 */

/** Un membre qui compte dans l'équipe de l'espace `espace` (une agence, ou le principal d'un compte) : actif, et son invitation acceptée. */
export const DANS_L_EQUIPE = (m: string, espace: string): string => `${m}.tenant_id = ${espace} and ${m}.disabled_at is null and not ${m}.invitation_en_attente`;
/** La même personne dans deux espaces : la même identité, ou la même adresse pour un compte sans identité. */
export const MEME_PERSONNE = (a: string, b: string): string => `(${a}.identity_id = ${b}.identity_id or lower(${a}.email) = lower(${b}.email))`;

/**
 * Aligne les comptes « agence » de tous les espaces marchands sur l'équipe de l'agence : ajoute, réactive, désactive, ne
 * supprime jamais. Rejouable sans effet. Un compte que la personne avait déjà chez le marchand (`membre_agence` faux) reste
 * le sien, quoi qu'il arrive.
 * 🔴 La ligne de l'agence se verrouille AVANT toute lecture, avec le client de la transaction : sinon une personne retirée
 * pendant la création d'un espace y garderait un accès. Le second arrivé attend ici, puis lit ce que le premier a écrit.
 */
export async function alignerMembres(client: Pick<PoolClient, 'query'>, agenceId: string): Promise<void> {
  const a = await client.query<{ tenant_id: string }>('select tenant_id from agences where id = $1 for update', [agenceId]);
  const espace = a.rows[0]?.tenant_id;
  if (espace === undefined) return;
  const present = `exists (select 1 from users m where ${DANS_L_EQUIPE('m', '$2')} and ${MEME_PERSONNE('m', 'c')})`;
  await client.query(
    `update users c set disabled_at = now() from tenants t
      where t.agence_id = $1 and c.tenant_id = t.id and c.membre_agence and c.disabled_at is null and not ${present}`,
    [agenceId, espace],
  );
  await client.query(
    `update users c set disabled_at = null from tenants t
      where t.agence_id = $1 and c.tenant_id = t.id and c.membre_agence and c.disabled_at is not null and ${present}`,
    [agenceId, espace],
  );
  const { rows } = await client.query<{ tenant_id: string; email: string; name: string | null; password_hash: string | null; identity_id: string | null }>(
    `select t.id as tenant_id, m.email, m.name, m.password_hash, m.identity_id
       from tenants t join users m on ${DANS_L_EQUIPE('m', '$2')}
      where t.agence_id = $1 and not exists (select 1 from users c where c.tenant_id = t.id and ${MEME_PERSONNE('m', 'c')})`,
    [agenceId, espace],
  );
  if (rows.length === 0) return;
  // `on conflict` : le marchand invite la même adresse au même instant. Ce compte est alors le sien.
  await client.query(
    `insert into users (tenant_id, email, name, password_hash, identity_id, code, role, membre_agence)
     select l.*, 'admin', true from unnest($1::uuid[], $2::text[], $3::text[], $4::text[], $5::uuid[], $6::text[]) as l
     on conflict do nothing`,
    [
      rows.map((r) => r.tenant_id), rows.map((r) => r.email), rows.map((r) => r.name), rows.map((r) => r.password_hash),
      rows.map((r) => r.identity_id), rows.map((r) => makeCode('usr', deriveTenantCode(r.tenant_id))),
    ],
  );
}

/** Après un changement dans l'équipe de `tenantId`, dans la même transaction : sans effet si l'espace n'est pas celui d'une agence. */
export async function alignerSiAgence(client: Pick<PoolClient, 'query'>, tenantId: string): Promise<void> {
  const a = await client.query<{ id: string }>('select id from agences where tenant_id = $1', [tenantId]);
  if (a.rows[0]) await alignerMembres(client, a.rows[0].id);
}
