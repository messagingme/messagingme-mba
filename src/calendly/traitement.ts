import { z } from 'zod';
import type { ExecuteurSql } from '../queue/queue';
import { estUriCalendly, idDeUri } from './api';
import { champsDeLaFiche, declencheurDe, etatDeLaFiche, type DeclencheurCalendly, type EtatFiche } from './fiche';
import type { PgCalendlyStore } from './store.pg';

/**
 * RANGER UN INVITÉ CALENDLY SUR SA FICHE (tâche 4 du plan `2026-12-04-integration-calendly.md`). Le même traitement sert
 * le webhook et le rattrapage, en cinq temps :
 *   1. `tracking.utm_content` désigne la fiche, cherchée PARMI LES SEULS espaces branchés au compte qui a reçu la
 *      réservation (`tenant_id` dans chaque requête). Le nouvel invité d'un report sans marque prend la fiche de son
 *      ancien invité (`old_invitee`, déjà rangé) ; sinon, sans marque ou sans fiche : ignoré ;
 *   2. l'invité est rangé (une ligne par invité ; le rejouer réécrit la même ligne) ;
 *   3. une annulation marquée `rescheduled` garde son RDV tant que le remplaçant n'est pas arrivé ;
 *   4. la fiche se recalcule depuis tous les RDV du contact ;
 *   5. au plus un déclencheur, tiré de l'état de la fiche avant et après ; pendant un rattrapage, seulement pour un RDV
 *      encore à venir (relire l'historique ne fait pas partir de messages sur des RDV passés).
 * 🔴 L'événement du déclencheur s'écrit DANS la transaction de la fiche : il n'existe qu'avec l'état qui l'a fait naître.
 * Enfilé après la validation, un échec le perdait pour de bon (Calendly rejouait sur une fiche déjà à jour, donc sans
 * changement ni déclencheur) ; enfilé à part avant elle, l'automation pouvait lire une fiche pas encore écrite.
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
  magasin: Pick<PgCalendlyStore, 'espacesDuCompte' | 'ficheParmi' | 'ficheDeLInvite' | 'avecFiche' | 'noterIgnore'>;
  /** L'offre de l'espace ouvre-t-elle la console (Pro et au-delà) ? Une route signée n'a pas d'étape d'offre. */
  consoleOuverte(tenantId: string): Promise<boolean>;
  fuseauDe(tenantId: string): Promise<string>;
  /** Enfile l'événement d'automation du déclencheur, par le numéro de la fiche, DANS la transaction donnée. */
  enfilerEvenement(tenantId: string, waId: string, declencheur: DeclencheurCalendly, dansLaTransaction: ExecuteurSql): Promise<void>;
}

export type IssueTraitement =
  | { issue: 'range'; tenantId: string; contactId: string; declencheur: DeclencheurCalendly | null }
  | { issue: 'ignore'; raison: 'sans_marque' | 'fiche_inconnue' | 'hors_offre' | 'date_illisible' };

/** Le RDV qu'un déclencheur concerne : le nouveau pour « pris » et « déplacé », l'ancien pour « annulé ». */
function rdvDuDeclencheur(d: DeclencheurCalendly, avant: EtatFiche, apres: EtatFiche): Date | null {
  const r = d === 'calendly_rdv_annule' ? avant.rdv : apres.rdv;
  return r?.debut ?? null;
}

/**
 * Une réservation qui ne se rattache à aucune fiche : la carte la compte (`noterIgnore`), au webhook seulement (relire
 * l'historique la compterait une seconde fois). Un compte raté ne fait pas rejouer la livraison : c'est un chiffre de la
 * carte, pas une donnée.
 */
async function ignorer(
  deps: DepsTraitementCalendly, compteId: string, origine: Origine, raison: 'sans_marque' | 'fiche_inconnue',
): Promise<IssueTraitement> {
  if (origine === 'webhook') await deps.magasin.noterIgnore(compteId).catch(() => undefined);
  return { issue: 'ignore', raison };
}

export async function traiterInvite(
  deps: DepsTraitementCalendly, compteId: string, evenement: EvenementInvite, invite: InviteCalendly, origine: Origine,
  maintenant: Date,
): Promise<IssueTraitement> {
  const marque = (invite.tracking?.utm_content ?? '').trim();
  const espaces = await deps.magasin.espacesDuCompte(compteId);
  let fiche = marque === '' ? null : await deps.magasin.ficheParmi(espaces, marque);
  // Un report : Calendly peut ne pas recopier la marque sur le nouvel invité. Sa fiche est celle de l'ancien, déjà rangé.
  if (!fiche && invite.old_invitee) fiche = await deps.magasin.ficheDeLInvite(espaces, invite.old_invitee);
  if (!fiche) return ignorer(deps, compteId, origine, marque === '' ? 'sans_marque' : 'fiche_inconnue');
  const { tenantId, contactId } = fiche;
  if (!(await deps.consoleOuverte(tenantId))) return { issue: 'ignore', raison: 'hors_offre' };
  const debut = new Date(invite.scheduled_event.start_time);
  if (Number.isNaN(debut.getTime())) return { issue: 'ignore', raison: 'date_illisible' };
  const fuseau = await deps.fuseauDe(tenantId);
  const hote = (invite.scheduled_event.event_memberships ?? []).map((m) => (m.user_name ?? '').trim()).find((n) => n !== '') ?? null;
  const annule = evenement === 'annule' || invite.status === 'canceled';

  const fait = await deps.magasin.avecFiche(tenantId, contactId, async (f) => {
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

    let declencheur = declencheurDe(avant, apres, rdvApres);
    if (declencheur && origine === 'rattrapage') {
      const quand = rdvDuDeclencheur(declencheur, avant, apres);
      if (!quand || quand.getTime() < maintenant.getTime()) declencheur = null;
    }
    if (declencheur) {
      const waId = await f.waId();
      if (waId) await deps.enfilerEvenement(tenantId, waId, declencheur, f.transaction);
    }
    return { declencheur };
  });
  // La fiche a été supprimée ou purgée entre sa recherche et son verrou : rien n'a été écrit.
  if (!fait) return ignorer(deps, compteId, origine, 'fiche_inconnue');
  return { issue: 'range', tenantId, contactId, declencheur: fait.declencheur };
}
