import '../../src/charger-env';
import { describe, it, expect, afterAll } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Pool } from 'pg';
import { PgBossQueue } from '../../src/queue/pgboss';
import { BASE_QUEUES, FILES_NON_VIDEES, notifieePour, pollingSecondsFor } from '../../src/queue/names';
import { config } from '../../src/config';
import { pgSsl } from '../../src/db/ssl';

const url = process.env.DATABASE_URL ?? '';

/**
 * 🔴 CHAQUE FILE SE VIDE D'UN PETIT PAQUET (incident 8, 2026-12-01). Le défaut de l'incident ne se voit ni au typecheck,
 * ni dans un test unitaire, ni sous une grosse rafale (au-delà de 20 prêts, pg-boss vide déjà) : seulement quand un PETIT
 * paquet d'un même groupe arrive à un moment calme, sur le vrai pg-boss. `automation-event` prenait alors un job par
 * minute (325 s pour le cinquième), et 21 files sur 27 avaient le même défaut.
 *
 * Ce test rejoue ce cas sur CHAQUE file, avec les réglages RÉELS de son consommateur, relus dans `src/worker.ts` (nom et
 * options de chaque `queue.work`), jamais recopiés : une file ajoutée, ou un réglage changé, y entre seul. 10 jobs d'un
 * même espace d'un coup ; le premier attend au plus sa cadence de sondage (rien pour une file réveillée à l'arrivée), et
 * le dernier ne doit pas attendre plus de `ECART_MAX_S` après le premier. Les exceptions de `FILES_NON_VIDEES` ne sont pas
 * jugées ici : leur défaut connu est au `todo.md`.
 */
const ECART_MAX_S = 10;
const PAQUET = 10;
const ESPACE = 'e0000000-0000-4000-8000-0000000000aa';

/** Retire les commentaires : le code, pas la prose (cf. `tests/queue-names.test.ts`). */
function sansCommentaires(source: string): string {
  return source.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
}

/** Les arguments de chaque `queue.work(...)`, découpés au premier niveau, chaînes et gabarits sautés. */
function appelsWork(source: string): string[][] {
  const appels: string[][] = [];
  const re = /queue\.work\(/g;
  for (let m = re.exec(source); m; m = re.exec(source)) {
    const args: string[] = [];
    let i = m.index + m[0].length;
    let debut = i;
    let profondeur = 1;
    let chaine: string | null = null;
    for (; i < source.length && profondeur > 0; i++) {
      const c = source[i]!;
      if (chaine) { if (c === '\\') i++; else if (c === chaine) chaine = null; continue; }
      if (c === "'" || c === '"' || c === '`') { chaine = c; continue; }
      if ('([{'.includes(c)) profondeur++;
      else if (')]}'.includes(c)) profondeur--;
      if (profondeur === 1 && c === ',') { args.push(source.slice(debut, i).trim()); debut = i + 1; }
    }
    args.push(source.slice(debut, i - 1).trim());
    appels.push(args.filter((a) => a !== ''));
  }
  return appels;
}

/** La valeur d'une constante de nom de file (`export const FILE_X = 'nom'`), cherchée dans `src`. */
function constantes(): Map<string, string> {
  const vues = new Map<string, string>();
  const parcourir = (dossier: string): void => {
    for (const nom of readdirSync(dossier)) {
      const chemin = join(dossier, nom);
      if (statSync(chemin).isDirectory()) parcourir(chemin);
      else if (chemin.endsWith('.ts')) {
        for (const m of readFileSync(chemin, 'utf8').matchAll(/export const ([A-Z][A-Z0-9_]*)\s*=\s*'([a-z][a-z0-9-]*)'/g)) vues.set(m[1]!, m[2]!);
      }
    }
  };
  parcourir(new URL('../../src', import.meta.url).pathname);
  return vues;
}

/** Chaque consommateur du worker : sa file et ses options réelles (évaluées avec la configuration par défaut). */
function consommateurs(): Array<{ file: string; options: { concurrency?: number; groupConcurrency?: number } | undefined }> {
  const consts = constantes();
  const source = sansCommentaires(readFileSync(new URL('../../src/worker.ts', import.meta.url), 'utf8'));
  return appelsWork(source).map((args) => {
    const nom = args[0]!;
    const file = /^'([^']+)'$/.exec(nom)?.[1] ?? consts.get(nom);
    if (!file) throw new Error(`nom de file non résolu : ${nom}`);
    const texte = args[2];
    const options = texte === undefined ? undefined : (new Function('config', `return (${texte});`)(config) as { concurrency?: number; groupConcurrency?: number });
    return { file, options };
  });
}

describe.skipIf(!url)('🔴 chaque file se vide d’un petit paquet d’un même groupe (Postgres)', () => {
  const schema = `itest_vidage_${Date.now()}`;
  const ouvertes: PgBossQueue[] = [];
  const pool = url ? new Pool({ connectionString: url, ssl: pgSsl(), max: 1 }) : null;
  afterAll(async () => {
    for (const q of ouvertes) await q.stop().catch(() => {});
    await pool?.query(`drop schema if exists ${schema} cascade`).catch(() => {});
    await pool?.end().catch(() => {});
  });

  it('les 27 consommateurs sont relus dans le worker, avec leurs options', () => {
    const c = consommateurs();
    expect(c.map((x) => x.file).sort()).toEqual([...BASE_QUEUES].sort());
    // La relecture voit vraiment les options : celles de l'incident, et celles des deux exceptions.
    expect(c.find((x) => x.file === 'automation-event')!.options).toEqual({ concurrency: config.AUTOMATION_EVENT_CONCURRENCY, groupConcurrency: 1 });
    expect(c.find((x) => x.file === 'agent-turn')!.options).toEqual({ concurrency: config.AGENT_TURN_CONCURRENCY, groupConcurrency: config.AGENT_TURN_GROUP_CONCURRENCY });
  });

  it('🔴 10 jobs d’un même espace : le premier part dans sa cadence, le dernier au plus 10 s après lui', async () => {
    const worker = new PgBossQueue(url, schema, { max: 2, connectionTimeoutMillis: 8000, ecouteNotifications: true, supervise: true });
    const producteur = new PgBossQueue(url, schema, { max: 1 });
    ouvertes.push(worker, producteur);
    await worker.start();
    await producteur.start();
    const jugees = consommateurs().filter((x) => !(x.file in FILES_NON_VIDEES));
    expect(jugees.length).toBe(BASE_QUEUES.length - Object.keys(FILES_NON_VIDEES).length);
    for (const { file, options } of jugees) await worker.work(file, async () => { await new Promise((r) => setTimeout(r, 20)); }, options);
    // Les boucles sont posées et dorment, comme en production avant qu'un paquet n'arrive.
    await new Promise((r) => setTimeout(r, 2_000));
    await Promise.all(jugees.flatMap(({ file }) => Array.from({ length: PAQUET }, () => producteur.enqueue(file, { tenantId: ESPACE }, { groupId: ESPACE }))));
    const plusLongueCadence = Math.max(...jugees.map(({ file }) => pollingSecondsFor(file)));
    const limite = Date.now() + (plusLongueCadence + ECART_MAX_S + 30) * 1000;
    for (;;) {
      const r = await pool!.query<{ n: number }>(`select count(*)::int n from ${schema}.job where state in ('created', 'retry', 'active')`);
      if (r.rows[0]!.n === 0 || Date.now() > limite) break;
      await new Promise((r) => setTimeout(r, 1_000));
    }
    const mesures = (await pool!.query<{ file: string; jobs: number; premier_s: number | null; dernier_s: number | null; restants: number }>(
      `select name as file, count(*)::int jobs,
              min(extract(epoch from started_on - start_after))::float premier_s,
              max(extract(epoch from started_on - start_after))::float dernier_s,
              count(*) filter (where started_on is null)::int restants
         from ${schema}.job where name = any($1) group by name`, [jugees.map((x) => x.file)])).rows;
    const fautes: string[] = [];
    for (const { file } of jugees) {
      const m = mesures.find((x) => x.file === file);
      if (!m || m.jobs !== PAQUET || m.restants > 0) { fautes.push(`${file} : ${m?.restants ?? PAQUET} job(s) jamais partis`); continue; }
      const cadence = notifieePour(file) ? 0 : pollingSecondsFor(file);
      if (m.premier_s! > cadence + 2) fautes.push(`${file} : premier job à ${m.premier_s!.toFixed(1)} s (cadence ${cadence} s)`);
      if (m.dernier_s! - m.premier_s! > ECART_MAX_S) fautes.push(`${file} : dernier job ${(m.dernier_s! - m.premier_s!).toFixed(1)} s après le premier`);
    }
    expect(fautes).toEqual([]);
  }, 240_000);
});
