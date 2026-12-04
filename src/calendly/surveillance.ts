import { z } from 'zod';
import type { JournalAppels } from '../agent/catalog';
import { estUriCalendly, lireAbonnement, lireCompte, pageInvites, pageRendezVous, PAGES_MAX, type HttpCalendly, type RefusCalendly } from './api';
import { poserAbonnementNeuf, RATTRAPAGE_BRANCHEMENT_JOURS } from './branchement';
import { schemaInviteCalendly, traiterInvite, type DepsTraitementCalendly } from './traitement';
import type { CompteStocke, PgCalendlyStore } from './store.pg';

/**
 * LA SURVEILLANCE DES COMPTES CALENDLY ET LE RATTRAPAGE (tâche 7 du plan `2026-12-04-integration-calendly.md`), jouée par
 * le worker toutes les 15 minutes, UNE copie à la fois (verrou du magasin).
 *   - un compte que plus aucun espace n'a branché est supprimé (notre route rendra 410, Calendly supprimera l'abonnement) ;
 *   - un abonnement désactivé par Calendly (24 h d'échecs) ou disparu est SUPPRIMÉ puis recréé, avec une clé neuve, et le
 *     rattrapage repart de la dernière réception ;
 *   - un jeton refusé (401, 403) marque son branchement, une ligne au journal des erreurs système, et la remontée de ce
 *     compte s'arrête jusqu'à un jeton neuf ;
 *   - un rattrapage demandé (branchement, « Relire l'historique », recréation) relit les rendez-vous et leurs invités,
 *     et passe chacun par le MÊME traitement que le webhook (origine `rattrapage` : pas de déclencheur pour un RDV passé).
 */

export const NOM_APPEL_CALENDLY = 'Calendly';
const JOUR_MS = 86_400_000;

export interface DepsSurveillanceCalendly {
  magasin: Pick<PgCalendlyStore,
    | 'comptes' | 'espacesDuCompte' | 'jetonDuCompte' | 'marquerJetonRefuse' | 'poserAbonnement' | 'supprimerCompte'
    | 'demanderRattrapage' | 'prendreRattrapage'>;
  http: HttpCalendly;
  chiffrer(clair: string): string;
  dechiffrer(chiffre: string): string;
  baseApi: string;
  traitement: DepsTraitementCalendly;
  journal: Pick<JournalAppels, 'ouvrir' | 'clore'>;
  log?: (ligne: string) => void;
}

export interface BilanSurveillance {
  comptes: number;
  supprimes: number;
  recrees: number;
  refuses: number;
  ranges: number;
  ignores: number;
}

const schemaRendezVous = z.object({
  uri: z.string().refine((u) => estUriCalendly(u)),
  start_time: z.string().max(64),
  name: z.string().max(500).nullable().optional(),
  event_memberships: z.array(z.object({ user_name: z.string().max(500).nullable().optional() }).passthrough()).max(50).nullable().optional(),
}).passthrough();

async function journaliser(
  deps: DepsSurveillanceCalendly, tenantId: string, statut: 'refuse' | 'erreur_outil', httpStatus: number, erreur: string,
): Promise<void> {
  try {
    const id = await deps.journal.ouvrir({
      tenantId, sessionId: null, toolId: null, toolName: NOM_APPEL_CALENDLY, origin: 'http', argsRediges: {}, source: 'calendly',
    });
    await deps.journal.clore({ tenantId, id, status: statut, httpStatus, dureeMs: 0, erreur: erreur.slice(0, 500) });
  } catch (e) {
    deps.log?.(`calendly-surveillance : journal impossible pour ${tenantId} : ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Un refus de Calendly : un jeton refusé se marque et se journalise une fois ; une panne se journalise. */
async function traiterRefus(deps: DepsSurveillanceCalendly, tenantId: string, compte: CompteStocke, r: RefusCalendly, bilan: BilanSurveillance) {
  if (r.cause === 'jeton' || r.cause === 'droits') {
    bilan.refuses += 1;
    if (await deps.magasin.marquerJetonRefuse(tenantId, compte.id)) {
      await journaliser(deps, tenantId, 'refuse', r.statut,
        'Calendly refuse le jeton de ce compte : collez-en un neuf dans Tools > Intégrations > Calendly.');
    }
    return;
  }
  await journaliser(deps, tenantId, 'erreur_outil', r.statut, 'Calendly n’a pas répondu comme prévu à la surveillance de l’abonnement.');
}

/** Relit l'historique d'un compte depuis `depuis`, page après page, et range chaque invité marqué. */
export async function rattraper(
  deps: DepsSurveillanceCalendly, compte: CompteStocke, jeton: string, depuis: Date, maintenant: Date, bilan: BilanSurveillance,
): Promise<RefusCalendly | null> {
  let page: string | null = null;
  for (let n = 0; n < PAGES_MAX; n += 1) {
    const r = await pageRendezVous(deps.http, jeton, {
      portee: compte.portee, organisationUri: compte.organisationUri, utilisateurUri: compte.cibleUri, depuis, page,
    });
    if (!r.ok) return r;
    for (const brut of r.rendezVous) {
      const rdv = schemaRendezVous.safeParse(brut);
      if (!rdv.success) { bilan.ignores += 1; continue; }
      let pageInv: string | null = null;
      for (let m = 0; m < PAGES_MAX; m += 1) {
        const inv = await pageInvites(deps.http, jeton, rdv.data.uri, pageInv);
        if (!inv.ok) return inv;
        for (const i of inv.invites) {
          const invite = schemaInviteCalendly.safeParse({ ...(typeof i === 'object' && i !== null ? i : {}), scheduled_event: rdv.data });
          if (!invite.success) { bilan.ignores += 1; continue; }
          const evenement = invite.data.status === 'canceled' ? 'annule' : 'cree';
          const issue = await traiterInvite(deps.traitement, compte.id, evenement, invite.data, 'rattrapage', maintenant);
          if (issue.issue === 'range') bilan.ranges += 1; else bilan.ignores += 1;
        }
        pageInv = inv.suivant;
        if (!pageInv) break;
      }
    }
    page = r.suivant;
    if (!page) return null;
  }
  return null;
}

export async function surveillerComptes(deps: DepsSurveillanceCalendly, maintenant: Date): Promise<BilanSurveillance> {
  const bilan: BilanSurveillance = { comptes: 0, supprimes: 0, recrees: 0, refuses: 0, ranges: 0, ignores: 0 };
  for (const compte of await deps.magasin.comptes()) {
    bilan.comptes += 1;
    try {
      if ((await deps.magasin.espacesDuCompte(compte.id)).length === 0) {
        await deps.magasin.supprimerCompte(compte.id);
        bilan.supprimes += 1;
        continue;
      }
      const jet = await deps.magasin.jetonDuCompte(compte.id);
      if (!jet) continue;
      const jeton = deps.dechiffrer(jet.jetonChiffre);

      let aRecreer = compte.abonnementEtat !== 'actif' || !compte.abonnementUri || !compte.cleSignatureChiffree;
      if (!aRecreer && compte.abonnementUri) {
        const lu = await lireAbonnement(deps.http, jeton, compte.abonnementUri);
        if (!lu.ok) { await traiterRefus(deps, jet.tenantId, compte, lu, bilan); continue; }
        aRecreer = lu.abonnement === null || lu.abonnement.etat === 'disabled';
      }
      if (aRecreer) {
        const c = await lireCompte(deps.http, jeton);
        if (!c.ok) { await traiterRefus(deps, jet.tenantId, compte, c, bilan); continue; }
        const pose = await poserAbonnementNeuf(deps, compte, jeton, c.compte);
        if (!pose.ok) {
          await journaliser(deps, jet.tenantId, 'erreur_outil', pose.statut, `Abonnement Calendly non recréé : ${pose.message}`);
          continue;
        }
        bilan.recrees += 1;
        const reprise = compte.derniereReceptionLe ?? new Date(maintenant.getTime() - RATTRAPAGE_BRANCHEMENT_JOURS * JOUR_MS);
        await deps.magasin.demanderRattrapage(compte.id, reprise);
      }

      const depuis = await deps.magasin.prendreRattrapage(compte.id);
      if (depuis) {
        const refus = await rattraper(deps, compte, jeton, depuis, maintenant, bilan);
        if (refus) {
          // Le rattrapage reprendra au passage suivant : la demande est reposée avant de signaler.
          await deps.magasin.demanderRattrapage(compte.id, depuis);
          await traiterRefus(deps, jet.tenantId, compte, refus, bilan);
        }
      }
    } catch (e) {
      deps.log?.(`calendly-surveillance : compte ${compte.id} : ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return bilan;
}
