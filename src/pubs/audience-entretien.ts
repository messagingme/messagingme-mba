import { journaliser } from '../lib/journal';
import { EMPREINTES_PAR_APPEL, empreintesDe } from './audience-liste';
import type { AjoutEmpreintes } from '../meta/pubs-creation';
import type { AudiencePoussee } from './audiences.pg';

/**
 * L'ENTRETIEN DES AUDIENCES META (lot 2 du plan docs/superpowers/plans/2026-12-01-audiences-meta-entretien.md).
 *
 * Une audience figée meurt : les nouveaux entrants du segment n'y sont jamais, et surtout un contact qui répond STOP
 * après la poussée resterait ciblé par la publicité du client. Le lot 1 empêche un désabonné d'ENTRER ; c'est ici
 * qu'il SORT.
 *
 * Deux gestes par audience, dans cet ordre, chacun atomique et idempotent (le plan dit pourquoi on n'utilise pas
 * `usersreplace`, dont la documentation ne dit pas ce que devient l'ancien contenu pendant une session de plusieurs
 * lots) :
 *  1. RETIRER les sortants connus de l'espace. 🔴 En premier, parce que c'est le geste de conformité : si le passage
 *     s'arrête après, l'audience est au pire incomplète, jamais trop large.
 *  2. ROUVRIR l'audience et enfiler son job, ce qui fait repousser tout le segment par le travail du lot 1.
 */

/** Une audience n'est entretenue qu'une fois par jour : Meta annonce jusqu'à 24 h pour appliquer un changement. */
export const AGE_ENTRETIEN_MINUTES = 20 * 60;

/** Un passage resté en route depuis une heure est un job perdu : on le réenfile, sans toucher à son curseur. */
export const AGE_REPRISE_MINUTES = 60;

/** Combien d'audiences par passage. Au-delà, le passage suivant prend la suite (l'ordre est le plus ancien d'abord). */
export const AUDIENCES_PAR_PASSAGE = 50;

export interface DepsEntretienAudiences {
  aEntretenir(ageMinutes: number, limite: number): Promise<AudiencePoussee[]>;
  aReprendre(ageMinutes: number, limite: number): Promise<AudiencePoussee[]>;
  sortantsDuSegment(tenantId: string, limite: number): Promise<string[]>;
  rouvrir(id: string): Promise<boolean>;
  /** Écrit la cause SANS changer le statut : une audience marquée `echec` sortirait des passages suivants. */
  noterErreurEntretien(id: string, raison: string): Promise<void>;
  /** Le retrait chez Meta, authentifié par la connexion publicitaire de l'espace. */
  retirer(tenantId: string, audienceId: string, empreintes: readonly string[]): Promise<AjoutEmpreintes>;
  enfiler(job: { audiencePubId: string }): Promise<void>;
}

export interface BilanEntretien {
  entretenues: number;
  reprises: number;
  retires: number;
  echecs: number;
}

function raisonDe(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Un passage d'entretien. Ne lève jamais : une audience qui échoue porte sa cause et les suivantes continuent, sinon
 * un espace déconnecté gèlerait l'entretien de tous les autres.
 */
export function creerEntretienAudiences(d: DepsEntretienAudiences): () => Promise<BilanEntretien> {
  return async () => {
    const bilan: BilanEntretien = { entretenues: 0, reprises: 0, retires: 0, echecs: 0 };

    // 1. Les passages restés en route : on les réenfile tels quels, le curseur est intact.
    for (const a of await d.aReprendre(AGE_REPRISE_MINUTES, AUDIENCES_PAR_PASSAGE)) {
      try {
        await d.enfiler({ audiencePubId: a.id });
        bilan.reprises += 1;
        journaliser('warn', 'audience_pub_reprise', {
          tenantId: a.tenantId, audienceId: a.audienceId, pousses: a.pousses,
        });
      } catch (err) {
        bilan.echecs += 1;
        journaliser('error', 'audience_pub_reprise_echouee', { tenantId: a.tenantId, err: raisonDe(err) });
      }
    }

    // 2. Les audiences à jour mais vieilles : retrait des sortants, puis repoussée complète.
    for (const a of await d.aEntretenir(AGE_ENTRETIEN_MINUTES, AUDIENCES_PAR_PASSAGE)) {
      try {
        const sortants = empreintesDe(await d.sortantsDuSegment(a.tenantId, EMPREINTES_PAR_APPEL));
        if (sortants.length > 0) {
          const compte = await d.retirer(a.tenantId, a.audienceId, sortants);
          bilan.retires += compte.recus;
          if (compte.recus !== sortants.length) {
            // Meta ne retire que ce qu'il connaissait : un écart est normal (un sortant jamais poussé), mais il se
            // lit, parce qu'un écart TOTAL dirait que le retrait ne porte pas sur la bonne audience.
            journaliser('info', 'audience_pub_retrait_partiel', {
              tenantId: a.tenantId, audienceId: a.audienceId, demandes: sortants.length, retires: compte.recus,
            });
          }
        }
        // 🔴 La repoussée n'est tentée que si le retrait a réussi : sans quoi on rajouterait tout le segment sans
        // avoir sorti les désabonnés, ce qui est exactement ce que ce lot existe pour empêcher.
        if (await d.rouvrir(a.id)) {
          await d.enfiler({ audiencePubId: a.id });
          bilan.entretenues += 1;
        }
      } catch (err) {
        bilan.echecs += 1;
        const raison = raisonDe(err);
        journaliser('error', 'audience_pub_entretien_echoue', {
          tenantId: a.tenantId, audienceId: a.audienceId, err: raison,
        });
        // L'audience garde son statut `a_jour` et son contenu : elle sera reprise au passage suivant. On écrit la
        // cause pour que l'écran la dise, sans la marquer en échec (ce qui l'exclurait des passages futurs).
        await d.noterErreurEntretien(a.id, `entretien : ${raison}`).catch(() => undefined);
      }
    }

    return bilan;
  };
}
