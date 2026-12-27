import { bornesDuJour, jourDeParis } from '../api/quotas';
import type { Comptage, CompteurDebit } from '../db/debit';
import { refus, type Refus } from '../lib/issue';
import { journaliser } from '../lib/journal';
import type { PgAgencesStore } from './store.pg';

/**
 * LE PLAFOND PAR JOUR DES INVITATIONS D'UNE AGENCE (décision de Julien du 2026-12-27 : 50 par jour et par agence).
 *
 * Ce qu'il compte : toute invitation dans l'espace d'un MARCHAND, c'est-à-dire tout e-mail d'invitation que notre domaine
 * signe du nom de son agence (`AdressesDesEspaces.signature`). Les trois portes du geste (`inviterMembre`) y passent : l'agence
 * qui invite chez son client, un administrateur du marchand qui invite dans Compte & équipe, et le oui d'une invitation
 * préparée par Claude. 🔴 Compter la seule porte de l'agence ne plafonnerait rien : il lui suffirait de s'inviter une fois
 * chez un client, puis d'inviter depuis l'espace de ce client, sous la même signature.
 *
 * Le compte est celui de l'AGENCE, tous ses marchands confondus, au total des copies de l'API (`compteurs_debit`). Le jour
 * est le jour civil de Paris, comme les quotas de l'offre : il repart à minuit, heure de Paris.
 *
 * La place se prend AVANT le compte en attente et l'e-mail : de deux invitations simultanées qui se disputent la dernière
 * place, une seule part. Une invitation refusée ensuite (adresse déjà membre, limite de la formule) a donc pris sa place.
 *
 * Un espace qui n'est celui d'aucune agence n'est pas compté : ses invitations partent à notre nom et gardent leurs
 * plafonds (routes lourdes, sièges de la formule).
 *
 * 🔴 Base muette : la lecture ou le compteur LÈVE, et l'invitation ne part pas. Elle a de toute façon besoin de la base.
 */

/** Le plafond est plein pour l'agence de cet espace : son nombre, et l'attente jusqu'au minuit de Paris, en secondes. */
export interface PlafondAtteint {
  readonly max: number;
  readonly attenteS: number;
}

/** Prend une place pour une invitation dans cet espace. `null` : la place est prise, ou rien n'est à compter. */
export type PlaceDuJour = (tenantId: string) => Promise<PlafondAtteint | null>;

const PREFIXE = 'agence.invitations.jour';

/** Le comptage du jour d'une agence, désignée par son espace. La clé porte le jour : chaque jour a sa ligne. */
export function comptageDesInvitations(agenceTenantId: string, max: number, instantMs: number): Comptage {
  const jour = jourDeParis(instantMs);
  const { debutMs, finMs } = bornesDuJour(jour);
  return { cle: `${PREFIXE}|${agenceTenantId.toLowerCase()}|${jour}`, dureeMs: finMs - debutMs, origineMs: debutMs, max };
}

export function plafondDesInvitations(deps: {
  agences: Pick<PgAgencesStore, 'agenceDuClient'>;
  compteur: Pick<CompteurDebit, 'compter'>;
  /** Par jour de Paris et par agence ; 0 désactive. */
  parJour: number;
  maintenant?: () => number;
}): PlaceDuJour {
  const maintenant = deps.maintenant ?? (() => Date.now());
  return async (tenantId) => {
    if (deps.parJour <= 0) return null;
    const agence = await deps.agences.agenceDuClient(tenantId);
    if (agence === null) return null;
    const v = await deps.compteur.compter([comptageDesInvitations(agence.tenantId, deps.parJour, maintenant())]);
    if (v.accepte) return null;
    journaliser('warn', 'agence_invitations_plafond', { agence: agence.tenantId, espace: tenantId, max: deps.parJour });
    const fin = v.fenetres[0]?.finMs ?? v.maintenantMs;
    return { max: deps.parJour, attenteS: Math.max(1, Math.ceil((fin - v.maintenantMs) / 1000)) };
  };
}

/**
 * Le refus que l'invitation rend, dit à qui clique : l'agence connaît son plafond et sait qu'il vaut pour tous ses clients ;
 * le marchand ne sait pas qu'il le partage, et n'a qu'à réessayer le lendemain.
 */
export function refusDuPlafond(p: PlafondAtteint, parLAgence: boolean): Refus {
  return refus(
    429,
    parLAgence
      ? `Votre agence a atteint son plafond de ${p.max} invitations par jour, tous clients confondus. Il repart à minuit, heure de Paris.`
      : 'Le plafond d’invitations du jour est atteint. Réessayez demain : il repart à minuit, heure de Paris.',
    { code: 'invitations_jour', reessayerDansS: p.attenteS },
  );
}
