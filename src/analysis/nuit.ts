import { heureDeParis } from '../emails-produit/accompagnement';

/**
 * Le mode nuit de l'analyse des conversations (décision de Julien du 2026-12-08). Le jour, l'équité entre espaces
 * compte plus que le débit : une analyse à la fois par espace (`groupConcurrency` 1, groupe = l'espace), et
 * `CONVERSATION_ANALYSIS_BATCH` par tour de balayage. La nuit, personne n'attend derrière : un même espace peut prendre
 * les trois places, et le balayage en réclame plus.
 *
 * Bornes : `lot` doit passer sous `CONVERSATION_ANALYSIS_STALE_MS` (15 min), sinon le repêchage remet en `pending` ce
 * qui attend encore en file. 350 conversations d'un seul espace, servies trois à la fois à 2,6 s chacune, passent en
 * 5 min. `voies` ne dépasse pas `ANALYZE_CONVERSATION_CONCURRENCY` : au-delà, rien ne va plus vite.
 */
export const NUIT_ANALYSE = { de: 22, a: 7, lot: 350, voies: 3 } as const;

/** Vrai de 22 h à 7 h, heure de Paris. */
export function estNuitAnalyse(instant: Date): boolean {
  const { heure } = heureDeParis(instant);
  return heure >= NUIT_ANALYSE.de || heure < NUIT_ANALYSE.a;
}

/**
 * Le groupe pg-boss d'une analyse. Le jour, l'espace. La nuit, l'espace réparti sur `voies` groupes, choisis par la
 * conversation : une conversation enfilée deux fois (repêchage) retombe dans le même groupe, donc jamais deux analyses
 * de la même conversation en même temps.
 */
export function groupeAnalyse(tenantId: string, conversationId: string, nuit: boolean): string {
  if (!nuit) return tenantId;
  let h = 0;
  for (let i = 0; i < conversationId.length; i++) h = (h * 31 + conversationId.charCodeAt(i)) >>> 0;
  return `${tenantId}:${h % NUIT_ANALYSE.voies}`;
}
