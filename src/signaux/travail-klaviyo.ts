import type { JournalAppels, StatutAppel } from '../agent/catalog';
import { HttpTimeoutError } from '../meta/http';
import { texteDe } from '../lib/erreur';
import type { Poussable } from './completer';
import type { CauseRefusSignauxKlaviyo } from './integration-klaviyo.pg';
import { KLAVIYO_FENETRE_FLOWS_MS, KlaviyoEvenementError, versKlaviyo, type CorpsEvenementKlaviyo } from './klaviyo';
import { NOM_APPEL_SIGNAUX, neutraliserOutil, schemaJobSignaux, type Signal, type SignalComplet } from './types';

/** Le réglage d'un espace, la clé déchiffrée par le câblage (et gardée chiffrée : on ne suspend que CETTE clé). */
export interface ReglageKlaviyoClair {
  cle: string;
  cleChiffree: string;
  actifs: boolean;
  resume: boolean;
  refus: CauseRefusSignauxKlaviyo | null;
}

export interface DepsTravailKlaviyo {
  /** Relu à chaque job : l'espace a pu éteindre, débrancher ou changer de clé depuis l'émission. */
  reglage(tenantId: string): Promise<ReglageKlaviyoClair | null>;
  completer(tenantId: string, signal: Signal, poussable: Poussable): Promise<SignalComplet | null>;
  /** 🔴 La règle d'identité de Klaviyo : le profil connu de la fiche (`klaviyo_profils`), ou `null`. */
  profilDeLaFiche(tenantId: string, contactId: string): Promise<string | null>;
  pousser(corps: CorpsEvenementKlaviyo, cle: string): Promise<void>;
  suspendre(tenantId: string, cause: CauseRefusSignauxKlaviyo, cleChiffree: string): Promise<void>;
  noter(tenantId: string, n: { envoyes: number; sansProfil: number }): Promise<void>;
  journal: JournalAppels;
  /** L'horloge, en millisecondes : durée d'un appel, et fenêtre des flows. */
  maintenant?: () => number;
  log?: (message: string) => void;
}

/** Les événements qu'un même statut a fait refuser dans un job : une ligne de journal pour eux tous. */
interface Refuses { n: number; message: string; noms: Set<string>; premier: string }

/**
 * LE TRAVAIL DE LA FILE `signaux-klaviyo` (lot C). Un job = un espace, de 1 à `SIGNAUX_PAR_JOB` signaux, complétés un par un
 * (la règle d'identité de Klaviyo : un profil connu, lu une fois par fiche et par job), traduits (`versKlaviyo`), puis
 * poussés l'un après l'autre.
 *
 * - Un job hors contrat lève : la file le rejoue puis le range en DLQ, visible de `/ops`.
 * - Réglage absent, interrupteur éteint, remontée suspendue : rien ne part.
 * - 401 et 403 suspendent la remontée de l'espace (la cause gardée, la carte la dit) et arrêtent le job : la même clé
 *   échouerait sur chaque événement. Les segments du lot B continuent.
 * - Un autre 4xx est terminal pour son événement ; le suivant part. Une ligne de journal par statut refusé et par job (leur
 *   nombre dans ses arguments), jamais une par événement : `agent_tool_calls` n'est pas purgée.
 * - 429, 5xx, panne réseau : déjà rejoués par `pousserEvenementKlaviyo` ; épuisés, ils s'écrivent et lèvent, et la file
 *   rejoue le job entier. Les mêmes `unique_id` repartent : Klaviyo ne garde que le premier.
 * - Les comptes (envoyés, sans profil) et les lignes des refus s'écrivent à la fin d'un passage qui ne lève pas : un job
 *   rejoué ne compte rien deux fois.
 * - La ligne de journal ne porte que des nombres, des noms d'événements et un `em_event_id`, jamais une donnée de la personne.
 */
export function creerTravailSignauxKlaviyo(deps: DepsTravailKlaviyo): (data: unknown) => Promise<void> {
  const maintenant = deps.maintenant ?? Date.now;

  const journaliser = async (
    tenantId: string, args: { evenements: number; noms: string; em_event_id: string | null }, statut: StatutAppel, debut: number,
    erreur: string, httpStatus?: number,
  ): Promise<void> => {
    try {
      const id = await deps.journal.ouvrir({
        tenantId, sessionId: null, toolId: null, toolName: NOM_APPEL_SIGNAUX, origin: 'http', argsRediges: args, source: 'signaux',
      });
      await deps.journal.clore({
        tenantId, id, status: statut, ...(httpStatus !== undefined ? { httpStatus } : {}),
        dureeMs: maintenant() - debut, erreur: neutraliserOutil(erreur, 'klaviyo').slice(0, 500),
      });
    } catch (err) {
      deps.log?.(`signaux-klaviyo: journal impossible pour ${tenantId}: ${texteDe(err)}`);
    }
  };

  return async (data) => {
    const job = schemaJobSignaux.safeParse(data);
    if (!job.success) {
      const i = job.error.issues[0];
      throw new Error(`signaux-klaviyo : payload invalide (${i ? `${i.path.join('.')} ${i.message}` : 'forme'})`);
    }
    const { tenantId, signaux } = job.data;

    const reglage = await deps.reglage(tenantId);
    if (reglage === null || !reglage.actifs || reglage.refus !== null) return;

    // Le profil de chaque fiche, lu une fois par job : un job porte souvent plusieurs signaux d'une même fiche.
    const lus = new Map<string, string | null>();
    const poussable: Poussable = async (fiche) => {
      if (!lus.has(fiche.contactId)) lus.set(fiche.contactId, await deps.profilDeLaFiche(tenantId, fiche.contactId));
      return (lus.get(fiche.contactId) ?? null) !== null;
    };
    const complets: SignalComplet[] = [];
    for (const s of signaux) {
      const c = await deps.completer(tenantId, s, poussable);
      if (c !== null) complets.push(c);
    }
    if (complets.length === 0) return;
    const profils = new Map<string, string>();
    for (const [contactId, p] of lus) if (p !== null) profils.set(contactId, p);

    const { evenements, sansProfil } = versKlaviyo(complets, profils, {
      resume: reglage.resume,
      flowsDepuis: new Date(maintenant() - KLAVIYO_FENETRE_FLOWS_MS).toISOString(),
    });

    const debutJob = maintenant();
    let envoyes = 0;
    const refuses = new Map<number, Refuses>();
    for (const corps of evenements) {
      const debut = maintenant();
      const nom = corps.data.attributes.metric.data.attributes.name;
      const eventId = corps.data.attributes.unique_id;
      try {
        await deps.pousser(corps, reglage.cle);
        envoyes += 1;
      } catch (err) {
        if (err instanceof KlaviyoEvenementError && !err.retryable) {
          if (err.refus === 'cle' || err.refus === 'droits') {
            await journaliser(tenantId, { evenements: 1, noms: nom, em_event_id: eventId }, 'refuse', debut, err.message, err.status);
            try {
              await deps.suspendre(tenantId, err.refus, reglage.cleChiffree);
            } catch (e) {
              deps.log?.(`signaux-klaviyo: suspension non ecrite pour ${tenantId}: ${texteDe(e)}`);
            }
            break;
          }
          const r = refuses.get(err.status) ?? { n: 0, message: err.message, noms: new Set<string>(), premier: eventId };
          r.n += 1;
          r.noms.add(nom);
          refuses.set(err.status, r);
          continue;
        }
        await journaliser(
          tenantId, { evenements: 1, noms: nom, em_event_id: eventId }, err instanceof HttpTimeoutError ? 'timeout' : 'erreur_outil', debut,
          texteDe(err), err instanceof KlaviyoEvenementError ? err.status : undefined,
        );
        throw err;
      }
    }

    // Après le dernier événement : seul le passage qui arrive ici écrit, une fois.
    for (const [status, r] of refuses) {
      await journaliser(tenantId, { evenements: r.n, noms: [...r.noms].sort().join(','), em_event_id: r.premier }, 'refuse', debutJob, r.message, status);
    }
    try {
      await deps.noter(tenantId, { envoyes, sansProfil });
    } catch (err) {
      deps.log?.(`signaux-klaviyo: comptes non ecrits pour ${tenantId}: ${texteDe(err)}`);
    }
  };
}
