import type { Pool } from 'pg';
import { codeDEspace } from '../ids/code';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Le nom et le code public des espaces de l'onglet « Appels » de `/ops` (`src/ops/appels.ts`), en UNE lecture. Les
 * identifiants viennent des clés du compteur de débit : ce qui n'a pas la forme d'un uuid n'atteint pas la requête.
 *
 * Lecture d'exploitation cross-espace, sans filtre `tenant_id` : sa seule autorité est la session d'exploitation.
 */
export class PgEspacesDesAppels {
  constructor(private readonly pool: { query: Pool['query'] }) {}

  async nommer(ids: readonly string[]): Promise<Array<{ id: string; code: string; nom: string }>> {
    const propres = [...new Set(ids.filter((i) => UUID.test(i)).map((i) => i.toLowerCase()))];
    if (propres.length === 0) return [];
    const r = await this.pool.query<{ id: string; name: string; public_code: string | null }>(
      'select id::text as id, name, public_code from tenants where id = any($1::uuid[])',
      [propres],
    );
    return r.rows.map((l) => ({ id: l.id.toLowerCase(), code: codeDEspace(l.id, l.public_code), nom: l.name }));
  }
}
