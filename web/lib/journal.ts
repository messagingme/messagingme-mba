import type { AuditEntry } from './api';

/**
 * Mise en forme du journal, séparée de l'écran pour être vérifiable. Les libellés viennent du catalogue partagé.
 *
 * L'export CSV et l'affichage doivent dire LA MÊME CHOSE : deux tables de libellés auraient dérivé, et un
 * export qui ne correspond plus à ce qu'on a sous les yeux ne sert plus de preuve.
 */


/** Détail compact : « created 2 · optIn oui ». Rien à interpréter, ce sont des compteurs et des drapeaux. */
export function resumeDetail(detail: Record<string, unknown>, oui: string, non: string): string {
  return Object.entries(detail)
    .map(([k, v]) => `${k} ${typeof v === 'boolean' ? (v ? oui : non) : String(v)}`)
    .join(' · ');
}

/** Ce qu'il faut traduire pour produire le CSV : l'appelant tient `useT`, pas cette fonction. */
export interface LibellesJournal {
  action: (action: string) => string;
  oui: string;
  non: string;
  /** Acteur absent = le système (webhook, balayage), pas un humain. */
  systeme: string;
  /** Le libellé d'un canal (`console`, `api`, `mcp`, `ops`, `systeme`), celui de l'écran. */
  canal: (canal: string) => string;
}

/**
 * Lignes du CSV du journal, dans l'ordre des en-têtes.
 *
 * La date part en ISO 8601 BRUTE, pas au format français : un CSV se trie et se rejoue, et « 19/08/26 22:14 »
 * ne se trie pas. La cible reste l'identifiant interne, comme à l'écran : le journal ne porte aucun numéro,
 * et l'exporter ne doit pas devenir la faille qui en réintroduit un.
 */
export function lignesJournalCsv(entries: readonly AuditEntry[], l: LibellesJournal): string[][] {
  return entries.map((e) => [
    e.at,
    l.action(e.action),
    e.actorEmail ?? l.systeme,
    e.targetKind,
    e.targetId,
    resumeDetail(e.detail, l.oui, l.non),
    e.canal ? l.canal(e.canal) : '',
    e.ip ?? '',
    e.agentUtilisateur ?? '',
  ]);
}

/** Une page du journal telle que l'API la rend : `suite` est absente sur une API d'avant le lot J3. */
export interface PageJournal<L = AuditEntry> { entries: L[]; suite?: { at: string; id: string } | null }

/**
 * Les bornes d'une période choisie au calendrier (`AAAA-MM-JJ`, l'heure locale de l'écran) : `depuis` le début du premier
 * jour, `jusqua` le début du lendemain du dernier (exclu côté serveur), en ISO. `null` si une date est illisible ou si
 * la fin précède le début. Une borne vide n'est pas envoyée.
 */
export function bornesDePeriode(du: string, au: string): { depuis?: string; jusqua?: string } | null {
  const jour = (v: string): Date | null | undefined => {
    if (v === '') return undefined;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
    const d = new Date(`${v}T00:00:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  };
  const debut = jour(du);
  const fin = jour(au);
  if (debut === null || fin === null) return null;
  const lendemain = fin ? new Date(fin.getFullYear(), fin.getMonth(), fin.getDate() + 1) : undefined;
  if (debut && lendemain && lendemain <= debut) return null;
  return { ...(debut ? { depuis: debut.toISOString() } : {}), ...(lendemain ? { jusqua: lendemain.toISOString() } : {}) };
}

/**
 * Relit le journal page après page (lot J3), en suivant `suite` jusqu'à ce qu'elle soit nulle, au plus `plafondPages`
 * pages : au-delà, `tronque` le dit, et l'écran demande une période plus courte plutôt que de rendre un export partiel
 * présenté comme complet. 🔴 Une API qui ne rend pas `suite` (d'avant le lot J3) ignore aussi la période : un export
 * de période y rendrait les dernières lignes sous le nom de la période demandée, donc il est refusé (`ancienne`).
 */
export async function lireToutLeJournal<L>(
  lire: (avant?: { at: string; id: string }) => Promise<PageJournal<L>>,
  o: { periode: boolean; plafondPages: number },
): Promise<{ entries: L[]; tronque: boolean } | { ancienne: true }> {
  const premiere = await lire();
  if (premiere.suite === undefined) return o.periode ? { ancienne: true } : { entries: premiere.entries, tronque: false };
  const entries = [...premiere.entries];
  let suite = premiere.suite;
  let pages = 1;
  while (suite && pages < o.plafondPages) {
    const page = await lire(suite);
    entries.push(...page.entries);
    suite = page.suite ?? null;
    pages += 1;
  }
  return { entries, tronque: suite !== null && suite !== undefined };
}
