import { canonique } from '../campaign/confirmation';
import type { VerrousCourts } from '../db/verrous-courts';
import { messageDe } from '../lib/erreur';
import { refus, type Issue } from '../lib/issue';
import { MetaApiError } from '../meta/errors';
import { ErreurPublication, type ContextePublication } from './appliquer-publication';
import {
  planifierPublication, type EtatMeta, type Geste, type OutilAPublier, type RelaisAPublier,
} from './publication';

/** Ce que la route montre avant de publier. */
export interface ApercuPublication {
  gestes: Geste[];
  phoneNumberId: string | null;
}

/** Ce qui a effectivement été appliqué chez Meta. */
export interface PublicationFaite {
  faits: Geste[];
}

/**
 * Ce que chaque porte dit de sa publication (lot 7 du CSM, livraison 7.5), toujours, jamais par omission : la console
 * passe le plan qu'elle a confirmé, le oui d'un admin celui que sa page a montré, et garde son propre bail.
 */
export interface OptionsPublication {
  /**
   * Le plan montré à la personne qui publie. Sous le verrou, le plan recalculé ne peut porter AUCUN geste qui n'y était
   * pas : il peut être plus court (une reprise après une coupure n'a plus à refaire ce qui a réussi), jamais différent.
   * `null` : le plan recalculé part tel quel (une console d'avant la livraison 7.5, qui n'envoie pas son plan).
   */
  attendu: readonly Geste[] | null;
  /** Appelé avant chaque geste, verrou pris : `false` arrête la publication (le oui a perdu son bail). `null` : aucun. */
  avantChaqueGeste: (() => Promise<boolean>) | null;
}

/**
 * La façade de publication du catalogue chez Meta. Elle possède tout le cycle : instantané du plan, verrou partagé,
 * contexte d'application et reprise après un échec. La route HTTP ne connaît rien de cette mécanique.
 */
export interface PublicationMba {
  apercevoir(tenantId: string): Promise<Issue<ApercuPublication>>;
  publier(tenantId: string, acteurId: string | null, options: OptionsPublication): Promise<Issue<PublicationFaite>>;
}

/**
 * Pourquoi une publication s'arrête, dans les détails de son refus (`cause`) : le oui d'un admin y distingue une PANNE,
 * qui laisse le oui reprenable (`CAUSES_DE_PANNE`), d'un REFUS, qui se relit avant de recommencer.
 */
export type CausePublication =
  | 'sans_numero' | 'sans_adresse' | 'publication_en_cours' | 'plan_change' | 'verrou_perdu' | 'bail_perdu'
  | 'meta_refuse' | 'refus_local' | 'panne';
export const CAUSES_DE_PANNE: ReadonlySet<string> = new Set<CausePublication>(['publication_en_cours', 'verrou_perdu', 'bail_perdu', 'panne']);

/** Le refus d'un plan qui porte un geste que la personne n'a pas vu. */
export const PLAN_CHANGE: CausePublication = 'plan_change';

/** Un geste dit en mots, pour une phrase lue par une personne. */
const GESTE_EN_MOTS: Readonly<Record<Geste['type'], string>> = {
  connecteur_creer: 'création du connecteur', connecteur_modifier: 'mise à jour du connecteur',
  connecteur_supprimer: 'suppression d’un connecteur', outil_creer: 'création d’un outil',
  outil_modifier: 'mise à jour d’un outil', outil_supprimer: 'retrait d’un outil',
};

export interface DepsPublicationMba {
  numeroWhatsapp(tenantId: string): Promise<string | null>;
  /** Le relais tel qu'il se présente à Meta. `null` quand l'adresse publique manque. */
  relais(tenantId: string): Promise<RelaisAPublier | null>;
  outilsExposes(tenantId: string, phoneNumberId: string): Promise<OutilAPublier[]>;
  etatMeta(tenantId: string, phoneNumberId: string): Promise<EtatMeta>;
  appliquer(
    tenantId: string,
    phoneNumberId: string,
    geste: Geste,
    contexte: ContextePublication,
  ): Promise<void>;
  verrous: VerrousCourts;
}

/**
 * Dix minutes, prolongées avant chaque geste. Un appel Meta peut attendre jusqu'au délai d'undici (300 s) : le bail
 * couvre une publication ordinaire et empêche deux copies de l'API de poser puis révoquer leurs clés mutuellement.
 * Limite connue : un geste unique qui dépasserait dix minutes pourrait perdre son verrou pendant l'appel ; la perte
 * ne serait constatée qu'avant le geste suivant. Les appels actuels restent très en dessous de cette durée.
 */
export const BAIL_PUBLICATION_MS = 10 * 60_000;

/** La clé est par espace : un client lent ne bloque pas les publications des autres. */
export function clePublication(tenantId: string): string {
  return `mba-publication:${tenantId}`;
}

const SANS_ADRESSE = 'L’adresse publique de l’API n’est pas réglée : l’agent de Meta ne saurait pas où appeler.';
const SANS_NUMERO = 'Aucun numéro WhatsApp connecté : il n’y a pas d’agent Meta où publier.';

export function creerPublicationMba(deps: DepsPublicationMba): PublicationMba {
  /** Le plan et l'instantané des outils qui a servi à le calculer. */
  async function planifier(
    tenantId: string,
    phoneNumberId: string,
  ): Promise<{ gestes: Geste[]; outils: OutilAPublier[] } | null> {
    const relais = await deps.relais(tenantId);
    if (relais === null) return null;
    const [outils, meta] = await Promise.all([
      deps.outilsExposes(tenantId, phoneNumberId),
      deps.etatMeta(tenantId, phoneNumberId),
    ]);
    return { gestes: planifierPublication(relais, outils, meta), outils };
  }

  return {
    async apercevoir(tenantId) {
      const phoneNumberId = await deps.numeroWhatsapp(tenantId);
      if (!phoneNumberId) {
        return { ok: true, valeur: { gestes: [], phoneNumberId: null } };
      }
      const plan = await planifier(tenantId, phoneNumberId);
      if (plan === null) return refus(409, SANS_ADRESSE, { cause: 'sans_adresse' });
      return { ok: true, valeur: { gestes: plan.gestes, phoneNumberId } };
    },

    async publier(tenantId, acteurId, options) {
      const phoneNumberId = await deps.numeroWhatsapp(tenantId);
      if (!phoneNumberId) return refus(409, SANS_NUMERO, { cause: 'sans_numero' });

      const prise = await deps.verrous.prendre([[clePublication(tenantId), BAIL_PUBLICATION_MS]]);
      if (prise === null) {
        return refus(409, 'Une publication est déjà en cours pour cet espace : attendez qu’elle se termine.', { cause: 'publication_en_cours' });
      }

      try {
        // Meta a pu changer entre l'aperçu et le clic : le plan se recalcule sous le verrou, juste avant d'écrire.
        const plan = await planifier(tenantId, phoneNumberId);
        if (plan === null) return refus(409, SANS_ADRESSE, { cause: 'sans_adresse' });
        if (options.attendu !== null) {
          const montres = new Set(options.attendu.map(canonique));
          const inattendu = plan.gestes.find((g) => !montres.has(canonique(g)));
          if (inattendu !== undefined) {
            // « Rien de plus » : une exécution d'avant, coupée, a pu écrire ; celle-ci n'écrit rien.
            return refus(
              409,
              `« ${inattendu.nom} » (${GESTE_EN_MOTS[inattendu.type]}) n’était pas dans ce qui a été montré : rien de plus n’est parti chez Meta. Relisez ce qui attend avant de publier à nouveau.`,
              { cause: PLAN_CHANGE },
            );
          }
        }

        const faits: Geste[] = [];
        const contexte: ContextePublication = { acteurId, outils: plan.outils };
        /** Le bilan d'un arrêt en route, valable pour la console comme pour la page d'un oui. */
        const bilan = (): string => `${faits.length} geste(s) déjà appliqué(s), le reste n’a pas été tenté ; ce qui a réussi ne sera pas refait à la prochaine publication.`;
        for (const geste of plan.gestes) {
          /**
           * Prolonger prouve aussi que cette publication tient encore SA prise. Une erreur de lecture vaut perte du
           * verrou : continuer pourrait entrelacer les écritures de deux copies de l'API.
           */
          const tenu = await deps.verrous.prolonger(prise, BAIL_PUBLICATION_MS).catch((err: unknown) => {
            // eslint-disable-next-line no-console
            console.error(`mba-publication: verrou illisible avant « ${geste.nom} » (${tenantId}):`, messageDe(err));
            return false;
          });
          if (!tenu) {
            return refus(
              409,
              `La publication a perdu son verrou avant « ${geste.nom} » (une autre publication a pu démarrer). ${bilan()}`,
              { cause: 'verrou_perdu', faits },
            );
          }
          // Le oui garde son bail geste par geste ; perdu, une autre exécution a pu le reprendre : on s'arrête là.
          const ouiTenu = options.avantChaqueGeste === null ? true : await options.avantChaqueGeste().catch((err: unknown) => {
            // eslint-disable-next-line no-console
            console.error(`mba-publication: bail du oui illisible avant « ${geste.nom} » (${tenantId}):`, messageDe(err));
            return false;
          });
          if (!ouiTenu) {
            return refus(409, `La publication a perdu le bail de son oui avant « ${geste.nom} ». ${bilan()}`, { cause: 'bail_perdu', faits });
          }

          try {
            await deps.appliquer(tenantId, phoneNumberId, geste, contexte);
            faits.push(geste);
          } catch (err) {
            // eslint-disable-next-line no-console
            console.error(`mba-publication: ${geste.type} « ${geste.nom} » a échoué (${tenantId}):`, messageDe(err));
            // Un refus de Meta qui ne se réessaie pas, ou une erreur de notre configuration, se relit avant de recommencer ;
            // le reste (Meta injoignable ou débordé, une panne chez nous) est une panne, qu'un oui reprend.
            const [motif, cause]: [string, CausePublication] = err instanceof ErreurPublication
              ? [`« ${geste.nom} » : ${err.message}.`, 'refus_local']
              : err instanceof MetaApiError && !err.retryable && err.httpStatus < 500
                ? [`Meta a refusé « ${geste.nom} » (${GESTE_EN_MOTS[geste.type]}).`, 'meta_refuse']
                : [`« ${geste.nom} » (${GESTE_EN_MOTS[geste.type]}) n’a pas abouti (Meta injoignable, ou panne de notre côté).`, 'panne'];
            return refus(409, `${motif} ${bilan()}`, { cause, faits });
          }
        }
        return { ok: true, valeur: { faits } };
      } finally {
        // Un relâchement raté laisse seulement le verrou vivre jusqu'à la fin de son bail.
        await deps.verrous.relacher(prise).catch((err: unknown) => {
          // eslint-disable-next-line no-console
          console.error(`mba-publication: verrou non relâché (${tenantId}):`, messageDe(err));
        });
      }
    },
  };
}
