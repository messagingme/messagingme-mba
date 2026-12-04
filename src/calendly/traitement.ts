import { z } from 'zod';
import { estUriCalendly, idDeUri } from './api';
import { champsDeLaFiche, declencheurDe, etatDeLaFiche, type DeclencheurCalendly, type EtatFiche } from './fiche';
import type { PgCalendlyStore } from './store.pg';

/**
 * RANGER UN INVITÉ CALENDLY SUR SA FICHE (tâche 4 du plan `2026-12-04-integration-calendly.md`). Le même traitement sert
 * le webhook et le rattrapage, en cinq temps :
 *   1. `tracking.utm_content` désigne la fiche, cherchée PARMI LES SEULS espaces branchés au compte qui a reçu la
 *      réservation (`tenant_id` dans chaque requête) ; sans lui, ou sans fiche : ignoré ;
 *   2. l'invité est rangé (une ligne par invité ; le rejouer réécrit la même ligne) ;
 *   3. une annulation marquée `rescheduled` garde son RDV tant que le remplaçant n'est pas arrivé ;
 *   4. la fiche se recalcule depuis tous les RDV du contact ;
 *   5. au plus un déclencheur, tiré de l'état de la fiche avant et après ; pendant un rattrapage, seulement pour un RDV
 *      encore à venir (relire l'historique ne fait pas partir de messages sur des RDV passés).
 */

const texte = z.string().max(500).nullable().optional();
const uri = z.string().refine((u) => estUriCalendly(u));

/** L'invité, tel que le webhook le livre (`payload`) et tel que le rattrapage le recompose. Lu par `safeParse`. */
export const schemaInviteCalendly = z.object({
  uri,
  status: z.enum(['active', 'canceled']).optional(),
  rescheduled: z.boolean().nullable().optional(),
  old_invitee: uri.nullable().optional(),
  new_invitee: uri.nullable().optional(),
  tracking: z.object({ utm_content: texte }).passthrough().nullable().optional(),
  scheduled_event: z.object({
    uri: uri.optional(),
    start_time: z.string().max(64),
    name: texte,
    event_memberships: z.array(z.object({ user_name: texte }).passthrough()).max(50).nullable().optional(),
  }).passthrough(),
}).passthrough();
export type InviteCalendly = z.infer<typeof schemaInviteCalendly>;

/** Le corps d'une livraison : l'événement et l'invité. Un autre événement est ignoré par la route. */
export const schemaLivraisonCalendly = z.object({
  event: z.string().max(64),
  payload: z.unknown(),
}).passthrough();

export type EvenementInvite = 'cree' | 'annule';
export type Origine = 'webhook' | 'rattrapage';

export interface DepsTraitementCalendly {
  magasin: Pick<PgCalendlyStore, 'espacesDuCompte' | 'ficheParmi' | 'avecFiche'>;
  /** L'offre de l'espace ouvre-t-elle la console (Pro et au-delà) ? Une route signée n'a pas d'étape d'offre. */
  consoleOuverte(tenantId: string): Promise<boolean>;
  fuseauDe(tenantId: string): Promise<string>;
  /** Enfile l'événement d'automation du déclencheur, pour cette fiche. */
  enfilerEvenement(tenantId: string, contactId: string, declencheur: DeclencheurCalendly): Promise<void>;
}

export type IssueTraitement =
  | { issue: 'range'; tenantId: string; contactId: string; declencheur: DeclencheurCalendly | null }
  | { issue: 'ignore'; raison: 'sans_marque' | 'fiche_inconnue' | 'hors_offre' | 'date_illisible' };

/** Le RDV qu'un déclencheur concerne : le nouveau pour « pris » et « déplacé », l'ancien pour « annulé ». */
function rdvDuDeclencheur(d: DeclencheurCalendly, avant: EtatFiche, apres: EtatFiche): Date | null {
  const r = d === 'calendly_rdv_annule' ? avant.rdv : apres.rdv;
  return r?.debut ?? null;
}

export async function traiterInvite(
  deps: DepsTraitementCalendly, compteId: string, evenement: EvenementInvite, invite: InviteCalendly, origine: Origine,
  maintenant: Date,
): Promise<IssueTraitement> {
  const marque = (invite.tracking?.utm_content ?? '').trim();
  if (marque === '') return { issue: 'ignore', raison: 'sans_marque' };
  const fiche = await deps.magasin.ficheParmi(await deps.magasin.espacesDuCompte(compteId), marque);
  if (!fiche) return { issue: 'ignore', raison: 'fiche_inconnue' };
  if (!(await deps.consoleOuverte(fiche.tenantId))) return { issue: 'ignore', raison: 'hors_offre' };
  const debut = new Date(invite.scheduled_event.start_time);
  if (Number.isNaN(debut.getTime())) return { issue: 'ignore', raison: 'date_illisible' };
  const fuseau = await deps.fuseauDe(fiche.tenantId);
  const hote = (invite.scheduled_event.event_memberships ?? []).map((m) => (m.user_name ?? '').trim()).find((n) => n !== '') ?? null;
  const annule = evenement === 'annule' || invite.status === 'canceled';

  const { avant, apres, rdvApres } = await deps.magasin.avecFiche(fiche.tenantId, fiche.contactId, async (f) => {
    const avant = etatDeLaFiche(await f.rdv(), maintenant);
    await f.ranger({
      inviteUri: invite.uri,
      inviteId: idDeUri(invite.uri),
      compteId,
      debut,
      conseiller: hote ? hote.slice(0, 255) : null,
      typeRdv: invite.scheduled_event.name ? invite.scheduled_event.name.trim().slice(0, 255) || null : null,
      actif: !annule,
      // Une annulation d'un report désigne son remplaçant : le RDV compte encore tant qu'il n'est pas arrivé.
      remplaceParUri: annule && invite.rescheduled ? (invite.new_invitee ?? null) : null,
    });
    // Le remplaçant d'un report : l'ancien cesse de compter dès maintenant, quel que soit l'ordre des deux livraisons.
    if (!annule && invite.old_invitee) await f.marquerRemplace(invite.old_invitee, invite.uri);
    const rdvApres = await f.rdv();
    const apres = etatDeLaFiche(rdvApres, maintenant);
    const champs = champsDeLaFiche(apres, fuseau);
    await f.ecrireChamps(champs.poser, champs.retirer);
    return { avant, apres, rdvApres };
  });

  let declencheur = declencheurDe(avant, apres, rdvApres);
  if (declencheur && origine === 'rattrapage') {
    const quand = rdvDuDeclencheur(declencheur, avant, apres);
    if (!quand || quand.getTime() < maintenant.getTime()) declencheur = null;
  }
  if (declencheur) await deps.enfilerEvenement(fiche.tenantId, fiche.contactId, declencheur);
  return { issue: 'range', tenantId: fiche.tenantId, contactId: fiche.contactId, declencheur };
}
