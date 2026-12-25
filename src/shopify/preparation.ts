import { journaliser } from '../lib/journal';
import { messageDe } from '../lib/erreur';
import { supprimerUnModele, type DepsGestionModeles } from '../templates/gestion';
import type { PgModelesDeBloc } from '../workflow/modeles-de-bloc.pg';
import type { PgWorkflowStore } from '../workflow/store.pg';

/**
 * LE MÉNAGE DIFFÉRÉ DES TEMPLATES DE BLOC (demande de Julien, 2026-10-23 ; spec § 5.1, menu « Scénario », lot 5) : un
 * template écrit depuis un bloc d'un scénario d'automation, puis remplacé à la mise en ligne, est supprimé chez Meta. Sinon
 * chaque retouche en laisserait un de plus dans l'écran Modèles, sous le plafond de modèles du compte.
 *
 * 🔴 LA SUPPRESSION EST DIFFÉRÉE : la mise en ligne ne fait que PROGRAMMER un travail (`programmerMenage`,
 * `src/workflow/modeles-de-bloc.ts`, file `FILE_OUBLI_MODELE`), qui relit tout un quart d'heure plus tard
 * (`traiterOubli`). Supprimée tout de suite, la version remplacée ferait échouer les envois qui l'ont lue juste avant (une
 * confirmation de commande en vol, un lot de relances réclamé).
 */

/** Supprimer un modèle chez Meta, toutes langues : `supprimerUnModele` (garde des campagnes actives), traduite. */
export type SupprimerModele = (tenantId: string, nom: string) => Promise<{ ok: true } | { ok: false; message: string }>;

/** La file du ménage différé (`BASE_QUEUES`), consommée par le worker. */
export const FILE_OUBLI_MODELE = 'shopify-oubli-modele';
/** Le délai avant la suppression : plus long que tout envoi en vol (un lot de relances se vide en moins d'une minute). */
export const DELAI_OUBLI_MS = 15 * 60_000;
/** Un refus (une campagne active s'en sert) se retente toutes les heures, six fois au plus, puis s'abandonne. */
export const REESSAI_OUBLI_MS = 60 * 60_000;
export const ESSAIS_OUBLI = 6;

/**
 * Un travail du ménage : un template écrit depuis un bloc d'un scénario d'automation, avec sa langue pour relire sa marque
 * (sa ligne de `modeles_de_bloc`).
 */
export interface JobOubli { type: 'bloc'; tenantId: string; modele: string; langue: string; essai: number }
/** Enfiler un travail du ménage à son heure (`queue.enqueue` avec `startAfter`, lié par le câblage). */
export type ProgrammerOubli = (job: JobOubli, quand: Date) => Promise<void>;

/** La suppression de l'écran Modèles, liée par le câblage du worker : un refus ou une panne devient un message. */
export function suppressionDesModeles(deps: Pick<DepsGestionModeles, 'repo' | 'meta' | 'indices'>): SupprimerModele {
  return async (tenantId, nom) => {
    try {
      const issue = await supprimerUnModele(deps, tenantId, nom);
      if ('refus' in issue) return { ok: false, message: issue.refus.error };
      return issue.res.success ? { ok: true } : { ok: false, message: 'Meta n’a pas confirmé la suppression' };
    } catch (err) {
      return { ok: false, message: String(messageDe(err)) };
    }
  };
}

/** Ce que le travail du ménage relit avant de supprimer. */
export interface DepsOubli {
  /** La marque d'un template de bloc : sa ligne de `modeles_de_bloc`, née dans un scénario d'automation (décision 14). */
  blocs: Pick<PgModelesDeBloc, 'desModelesDAutomation'>;
  /** Un graphe de l'espace (publié, brouillon ou programmé, tous rayons) nomme-t-il encore ce template ? */
  scenarios: Pick<PgWorkflowStore, 'nommeLeModele'>;
  supprimerModele: SupprimerModele;
  programmerOubli: ProgrammerOubli;
  maintenant?: () => number;
}

/**
 * Le travail du ménage (worker) : relire, puis supprimer le template s'il ne sert plus. Rien sans sa marque, ni s'il est
 * ENCORE nommé par un graphe de l'espace (relus au moment même : un geste a pu le remettre entre-temps). La suppression
 * garde les campagnes actives ; un refus se retente une heure plus tard, `ESSAIS_OUBLI` fois au plus.
 */
export async function traiterOubli(deps: DepsOubli, donnees: unknown): Promise<'supprime' | 'garde' | 'reessai' | 'abandon' | 'ignore'> {
  const j = donnees as Partial<JobOubli> | null;
  if (!j || j.type !== 'bloc' || typeof j.tenantId !== 'string' || typeof j.modele !== 'string' || typeof j.langue !== 'string'
    || typeof j.essai !== 'number') return 'ignore';
  const maintenant = (deps.maintenant ?? Date.now)();
  if ((await deps.blocs.desModelesDAutomation(j.tenantId, [{ modele: j.modele, langue: j.langue }])).length === 0) return 'ignore';
  if (await deps.scenarios.nommeLeModele(j.tenantId, j.modele)) return 'garde';
  const r = await deps.supprimerModele(j.tenantId, j.modele);
  if (r.ok) {
    journaliser('info', 'shopify_modele_oublie', { tenantId: j.tenantId, modele: j.modele });
    return 'supprime';
  }
  if (j.essai + 1 < ESSAIS_OUBLI) {
    await deps.programmerOubli(
      { type: 'bloc', tenantId: j.tenantId, modele: j.modele, langue: j.langue, essai: j.essai + 1 }, new Date(maintenant + REESSAI_OUBLI_MS),
    );
    journaliser('info', 'shopify_modele_oubli_reporte', { tenantId: j.tenantId, modele: j.modele, raison: r.message, essai: j.essai + 1 });
    return 'reessai';
  }
  journaliser('warn', 'shopify_modele_oubli_abandonne', { tenantId: j.tenantId, modele: j.modele, raison: r.message });
  return 'abandon';
}
