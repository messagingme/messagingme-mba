import { journaliser } from '../lib/journal';
import { ErreurGraph } from '../meta/graph';
import type { AjoutEmpreintes } from '../meta/pubs-creation';
import {
  EMPREINTES_PAR_APPEL, empreintesDe, jobAudienceSchema, refusDefinitif,
} from './audience-liste';
import type { AudiencePoussee, NumeroAPousser } from './audiences.pg';
import { ConnexionPubIncomplete, PasDeConnexionPub } from './connexion';
import type { ContactFilters } from '../crm/contact-store.pg';

/**
 * LE TRAVAIL DE LA FILE `audience-push` (lot 1 du plan des audiences depuis un segment) : un job pousse UN paquet
 * d'empreintes, avance le curseur, et se réenfile tant que le segment n'est pas épuisé.
 *
 * Pourquoi un job par paquet et non une boucle : un segment de 200 000 contacts tiendrait le worker vingt minutes sur
 * un seul job, et un worker tué au milieu recommencerait tout. Ici, chaque paquet est acquis.
 *
 * 🔴 AUCUN COMPTEUR DE TENTATIVE MAISON. Les réessais sont ceux de pg-boss (`retryLimit`, `retryBackoff`), donc un
 * échec PASSAGER se relance en levant ; au bout des essais, le job part en DLQ, que `/ops` surveille. Un refus
 * DÉFINITIF (le compte publicitaire du client partagé en lecture seule, les Conditions des audiences non acceptées,
 * l'audience supprimée chez Meta) marque l'audience `echec` avec sa cause et ne lève pas : cinq réessais ne feraient
 * qu'attendre cinq fois le même refus.
 */

export interface DepsPousseeAudience {
  lire(id: string): Promise<AudiencePoussee | null>;
  numerosApres(
    tenantId: string,
    filtres: ContactFilters,
    curseur: string | null,
    limite: number,
  ): Promise<NumeroAPousser[]>;
  avancer(id: string, v: {
    curseur: string; pousses: number; recus: number; invalides: number; fini: boolean;
  }): Promise<boolean>;
  terminer(id: string): Promise<void>;
  noterEchec(id: string, raison: string): Promise<void>;
  /** L'ajout chez Meta, authentifié par la connexion publicitaire de l'espace. */
  pousser(tenantId: string, audienceId: string, empreintes: readonly string[]): Promise<AjoutEmpreintes>;
  enfiler(job: { audiencePubId: string }): Promise<void>;
}

function raisonDe(err: unknown): string {
  if (err instanceof ErreurGraph) return `meta ${err.status} : ${err.message}`;
  return err instanceof Error ? err.message : String(err);
}

/**
 * Un refus que réessayer ne changera pas. Une panne réseau ou un 5xx n'en est pas un : elle doit lever.
 *
 * ⚠️ La connexion publicitaire DÉFAITE en pleine poussée en est un : l'espace s'est déconnecté entre deux paquets, et
 * aucun des cinq essais de pg-boss ne retrouvera son jeton. L'audience porte alors sa cause, au lieu d'aller en DLQ.
 */
function estDefinitif(err: unknown): boolean {
  if (err instanceof PasDeConnexionPub || err instanceof ConnexionPubIncomplete) return true;
  return err instanceof ErreurGraph && refusDefinitif(err.status);
}

export function creerTravailAudience(d: DepsPousseeAudience): (data: unknown) => Promise<void> {
  return async (data) => {
    const lu = jobAudienceSchema.safeParse(data);
    if (!lu.success) {
      journaliser('error', 'audience_pub_job_illisible', { issues: lu.error.issues.length });
      return;
    }
    const a = await d.lire(lu.data.audiencePubId);
    // Périmé : l'audience a été supprimée, elle est déjà à jour, ou un refus définitif l'a arrêtée.
    if (a === null || a.statut !== 'en_cours') return;

    const lignes = await d.numerosApres(a.tenantId, a.filtres, a.curseur, EMPREINTES_PAR_APPEL);
    if (lignes.length === 0) {
      await d.terminer(a.id);
      journaliser('info', 'audience_pub_a_jour', { tenantId: a.tenantId, audienceId: a.audienceId, pousses: a.pousses });
      return;
    }

    // Le dernier identifiant lu devient le curseur, que le paquet soit poussé ou entièrement illisible : sans quoi une
    // page de numéros invalides serait relue indéfiniment.
    const dernier = lignes[lignes.length - 1];
    if (dernier === undefined) return;
    const fini = lignes.length < EMPREINTES_PAR_APPEL;
    const empreintes = empreintesDe(lignes.map((l) => l.numero));

    let compte: AjoutEmpreintes = { recus: 0, invalides: 0 };
    if (empreintes.length > 0) {
      try {
        compte = await d.pousser(a.tenantId, a.audienceId, empreintes);
      } catch (err) {
        const raison = raisonDe(err);
        if (!estDefinitif(err)) {
          journaliser('warn', 'audience_pub_echec_passager', { tenantId: a.tenantId, audienceId: a.audienceId, err: raison });
          throw err;
        }
        journaliser('error', 'audience_pub_refus', { tenantId: a.tenantId, audienceId: a.audienceId, err: raison });
        await d.noterEchec(a.id, raison);
        return;
      }
    }

    // 🔴 `avancer` rend `false` quand un autre job est déjà passé plus loin : on s'arrête sans réenfiler, sinon deux
    // jobs se relanceraient l'un l'autre sur la même audience.
    if (!await d.avancer(a.id, {
      curseur: dernier.id, pousses: lignes.length, recus: compte.recus, invalides: compte.invalides, fini,
    })) return;

    if (compte.invalides > 0) {
      // Meta a rejeté des lignes alors qu'on n'envoie que des empreintes normalisées par `numeroPourMeta` : le
      // signal d'une normalisation qui a dérivé, invisible autrement.
      journaliser('warn', 'audience_pub_lignes_rejetees', {
        tenantId: a.tenantId, audienceId: a.audienceId, envoyees: empreintes.length, invalides: compte.invalides,
      });
    }
    if (!fini) await d.enfiler({ audiencePubId: a.id });
  };
}
