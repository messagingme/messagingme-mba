import { z } from 'zod';
import { estOffre, type Offre } from '../../offres/offres';
import type { AppelOutil, ReponseCsm } from '../banc';
import { filSchema, type EntreeFil } from './fil';

/**
 * LE BANC DE LA CONSOLE, sa partie pure (parité des deux CSM, lot 0, plan
 * `docs/superpowers/plans/2026-12-16-parite-des-deux-csm-lots-0-1.md`, tâche 0.2) : ce que rend le script de tour
 * (`scripts/csm/tour-console.cjs`, joué dans le conteneur des workers par les vraies routes de la séance), et la réponse du
 * banc qu'on en tire. La boucle de la séance, le client simulé, le juge et les grilles sont ceux du banc de Claude Code
 * (`src/csm/banc.ts`) : les deux mesures se comparent par construction.
 */

/** Ce qu'un tour a rendu : la séance, l'offre de l'espace, le fil entier relu en base, les accords donnés, et l'erreur. */
export interface TourConsole {
  seanceId: string | null;
  offre: Offre | null;
  fil: EntreeFil[];
  /** Les appels que le banc a accordés au nom du client simulé : l'outil, la raison de l'accord, sa destination. */
  accords: Array<{ appel_id: string; outil: string; raison?: string | null; destination?: string | null }>;
  /** Le tour refusé ou coupé (le budget, le modèle, la garde du script) ; `null` quand le CSM a rendu la main. */
  erreur: string | null;
}

const SORTIE = z.object({
  seanceId: z.string().nullable(),
  offre: z.string().nullable().optional(),
  fil: z.unknown().optional(),
  accords: z.array(z.object({
    appel_id: z.string(), outil: z.string(), raison: z.string().nullable().optional(), destination: z.string().nullable().optional(),
  })).optional(),
  erreur: z.string().nullable().optional(),
});

/**
 * La sortie du script de tour : sa DERNIÈRE ligne JSON (node peut écrire un avertissement avant). Illisible, ou un fil qui
 * n'a pas la forme de la séance : une panne, levée, que la boucle du banc rapporte, jamais un tour vide.
 */
export function lireSortieDuTour(sortie: string): TourConsole {
  const ligne = sortie.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('{')).pop();
  let brut: unknown;
  try { brut = ligne === undefined ? undefined : JSON.parse(ligne); } catch { brut = undefined; }
  const lu = SORTIE.safeParse(brut);
  if (!lu.success) throw new Error(`sortie du tour illisible : ${sortie.slice(0, 300)}`);
  const fil = filSchema.safeParse(lu.data.fil ?? []);
  if (!fil.success) throw new Error(`fil de la séance illisible : ${fil.error.issues[0]?.message ?? 'forme refusée'}`);
  return {
    seanceId: lu.data.seanceId,
    offre: estOffre(lu.data.offre) ? lu.data.offre : null,
    fil: fil.data,
    accords: lu.data.accords ?? [],
    erreur: lu.data.erreur ?? null,
  };
}

/** Les arguments d'un appel, tels que le modèle les a écrits : l'objet JSON, ou le texte s'il ne se lit pas. */
function argumentsDe(texte: string): unknown {
  try { return JSON.parse(texte); } catch { return texte; }
}

/**
 * La réponse du banc pour le DERNIER tour du fil (tout ce qui suit le dernier message du client) : les textes du CSM, ce
 * que le client simulé lit (joints, et un par message pour compter les questions comme la console) ; ses outils avec leurs
 * arguments, leur résultat et l'écran que la console a OUVERT (`emmener`, jamais l'adresse que le serveur MCP rend aussi à
 * Claude Code), ce que lisent les grilles et le juge ; et son coût, la somme de ce que chaque appel au modèle a coûté.
 */
export function reponseDuTour(t: TourConsole): ReponseCsm {
  const debut = t.fil.map((e) => e.role).lastIndexOf('client') + 1;
  const tour = t.fil.slice(debut);
  const appelsDuCsm = new Map<string, string>();
  const textes: string[] = [];
  let cout = 0;
  for (const e of tour) {
    if (e.role !== 'csm') continue;
    if (e.texte !== null && e.texte.trim() !== '') textes.push(e.texte.trim());
    for (const a of e.appels) appelsDuCsm.set(a.id, a.arguments);
    cout += e.usage?.dollars ?? 0;
  }
  const appels: AppelOutil[] = tour.flatMap((e) => (e.role !== 'outil' ? [] : [{
    nom: e.outil, entree: argumentsDe(appelsDuCsm.get(e.appel_id) ?? '{}'), resultat: e.resultat, erreur: e.erreur, ecran: e.emmener,
  }]));
  const messages = [...textes];
  if (t.erreur !== null) textes.push(`[tour interrompu : ${t.erreur}]`);
  return { texte: textes.join('\n\n'), messages, appels, sessionId: t.seanceId, cout, refus: 0, enErreur: t.erreur !== null };
}
