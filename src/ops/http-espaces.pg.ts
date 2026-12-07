import type { Pool } from 'pg';
import { fenetreDe } from './latence-http.pg';
import type { LigneEspace, MesureHttpEspaces } from './http-espaces';

/** Le plus grand `integer` de Postgres. */
const INT_MAX = 2_147_483_647;

/** La charge HTTP par espace, écrite et purgée (`db/migrations/0353_http_espaces.sql`). Lue par l'instantané d'incident. */
export class PgHttpEspacesStore {
  constructor(private readonly pool: Pool) {}

  /**
   * Écrit un vidage dans sa fenêtre, en UNE instruction, triée par espace (deux écritures concurrentes prennent leurs
   * verrous dans le même ordre). `on conflict` additionne : plusieurs vidages tombent dans la même fenêtre.
   */
  async enregistrer(processus: string, fenetre: Date, entree: LigneEspace[]): Promise<void> {
    if (entree.length === 0) return;
    const lignes = [...entree].sort((a, b) => (a.espace < b.espace ? -1 : a.espace > b.espace ? 1 : 0));
    await this.pool.query(
      `insert into http_espaces (fenetre, process, espace, requetes, somme_ms, max_ms, route_max)
       select $1, $2, l.espace, l.requetes, l.somme_ms, l.max_ms, l.route_max
         from unnest($3::text[], $4::integer[], $5::bigint[], $6::integer[], $7::text[])
              as l(espace, requetes, somme_ms, max_ms, route_max)
       on conflict (fenetre, process, espace) do update set
         requetes = http_espaces.requetes + excluded.requetes,
         somme_ms = http_espaces.somme_ms + excluded.somme_ms,
         route_max = case when excluded.max_ms > http_espaces.max_ms then excluded.route_max else http_espaces.route_max end,
         max_ms = greatest(http_espaces.max_ms, excluded.max_ms)`,
      [
        fenetre,
        processus,
        lignes.map((l) => l.espace),
        lignes.map((l) => Math.min(l.requetes, INT_MAX)),
        lignes.map((l) => Math.round(l.sommeMs)),
        lignes.map((l) => Math.min(Math.round(l.maxMs), INT_MAX)),
        lignes.map((l) => l.routeMax.slice(0, 200)),
      ],
    );
  }

  async purgeOlderThan(jours: number): Promise<number> {
    const res = await this.pool.query(
      `delete from http_espaces where fenetre < now() - make_interval(days => $1::int)`,
      [Math.max(1, Math.floor(jours))],
    );
    return res.rowCount ?? 0;
  }
}

/** Le vidage périodique, pendant de `viderLatencesVersLaBase` : une écriture en échec reprend ses lignes. */
export async function viderEspacesVersLaBase(
  store: { enregistrer(processus: string, fenetre: Date, lignes: LigneEspace[]): Promise<void> },
  mesure: MesureHttpEspaces,
  processus: string,
  maintenant: Date,
  onErreur?: (err: unknown) => void,
): Promise<boolean> {
  const lignes = mesure.vider();
  if (lignes.length === 0) return false;
  try {
    await store.enregistrer(processus, fenetreDe(maintenant), lignes);
    return true;
  } catch (err) {
    onErreur?.(err);
    mesure.reinjecter(lignes);
    return false;
  }
}
