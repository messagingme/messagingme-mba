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
 *     🔴 La demande RESTE POSÉE jusqu'à ce qu'il aboutisse : un refus, une panne ou une erreur la laissent à la passe
 *     suivante (le verrou de la surveillance tient lieu de bail). Une passe lit au plus `PAGES_PAR_PASSE` pages par
 *     compte, et la demande avance alors au dernier RDV lu : jamais un « terminé » sur une lecture tronquée.
 *   - une erreur inattendue sur un compte n'arrête pas les autres, puis la passe LÈVE : le worker alerte.
 */

export const NOM_APPEL_CALENDLY = 'Calendly';
const JOUR_MS = 86_400_000;
/** Pages de rendez-vous (100 chacune) lues au plus par compte et par passe : la passe reste courte, la suite attend. */
export const PAGES_PAR_PASSE = 20;

export interface DepsSurveillanceCalendly {
  magasin: Pick<PgCalendlyStore,
    | 'comptes' | 'espacesDuCompte' | 'jetonDuCompte' | 'marquerJetonRefuse' | 'poserAbonnement' | 'poserEtatAbonnement' | 'supprimerCompte'
    | 'demanderRattrapage' | 'lireRattrapage' | 'solderRattrapage' | 'avancerRattrapage'>;
  http: HttpCalendly;
  chiffrer(clair: string): string;
  dechiffrer(chiffre: string): string;
  baseApi: string;
  traitement: DepsTraitementCalendly;
  journal: Pick<JournalAppels, 'ouvrir' | 'clore'>;
  /** Le plafond de pages par compte et par passe ; `PAGES_PAR_PASSE` par défaut. */
  pagesParPasse?: number;
  log?: (ligne: string) => void;
}

export interface BilanSurveillance {
  comptes: number;
  supprimes: number;
  recrees: number;
  refuses: number;
  ranges: number;
  ignores: number;
  /** Les rattrapages arrêtés au plafond de la passe, qui reprendront à la suivante. */
  aSuivre: number;
}

export type IssueRattrapage = { issue: 'fini' } | { issue: 'refus'; refus: RefusCalendly } | { issue: 'a_suivre'; reprise: Date };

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

/**
 * Relit l'historique d'un compte depuis `depuis`, page après page (rendez-vous par début croissant), et range chaque
 * invité marqué. Au plafond de la passe, la suite reprend au dernier RDV lu : relire celui-là ne coûte rien (ranger un
 * invité deux fois réécrit la même ligne).
 */
export async function rattraper(
  deps: DepsSurveillanceCalendly, compte: CompteStocke, jeton: string, depuis: Date, maintenant: Date, bilan: BilanSurveillance,
): Promise<IssueRattrapage> {
  const plafond = deps.pagesParPasse ?? PAGES_PAR_PASSE;
  let page: string | null = null;
  let dernierDebut: Date | null = null;
  for (let n = 0; n < plafond; n += 1) {
    const r = await pageRendezVous(deps.http, jeton, {
      portee: compte.portee, organisationUri: compte.organisationUri, utilisateurUri: compte.cibleUri, depuis, page,
    });
    if (!r.ok) return { issue: 'refus', refus: r };
    for (const brut of r.rendezVous) {
      const rdv = schemaRendezVous.safeParse(brut);
      if (!rdv.success) { bilan.ignores += 1; continue; }
      const debut = new Date(rdv.data.start_time);
      if (!Number.isNaN(debut.getTime())) dernierDebut = debut;
      let pageInv: string | null = null;
      for (let m = 0; m < PAGES_MAX; m += 1) {
        const inv = await pageInvites(deps.http, jeton, rdv.data.uri, pageInv);
        if (!inv.ok) return { issue: 'refus', refus: inv };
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
    if (!page) return { issue: 'fini' };
  }
  if (dernierDebut && dernierDebut.getTime() > depuis.getTime()) return { issue: 'a_suivre', reprise: dernierDebut };
  // Une passe entière de rendez-vous à la même minute : rien ne permet d'avancer, on le dit au lieu de boucler.
  deps.log?.(`calendly-surveillance : compte ${compte.id} : rattrapage arrêté au plafond sans pouvoir avancer depuis ${depuis.toISOString()}`);
  return { issue: 'fini' };
}

export async function surveillerComptes(deps: DepsSurveillanceCalendly, maintenant: Date): Promise<BilanSurveillance> {
  const bilan: BilanSurveillance = { comptes: 0, supprimes: 0, recrees: 0, refuses: 0, ranges: 0, ignores: 0, aSuivre: 0 };
  const echecs: string[] = [];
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
      // Un abonnement qui ne se recrée pas passe `desactive` (la carte le dit) ; il se signale au journal UNE fois, à son
      // passage dans cet état, puis chaque passe réessaie en silence.
      const desactiver = async (httpStatus: number, erreur: string): Promise<void> => {
        if (compte.abonnementEtat === 'desactive') return;
        await deps.magasin.poserEtatAbonnement(compte.id, 'desactive');
        await journaliser(deps, jet.tenantId, 'erreur_outil', httpStatus, erreur);
      };
      if (aRecreer && deps.baseApi.trim() === '') {
        // Sans adresse publique de l'API (`PUBLIC_API_URL`), Calendly livrerait nulle part : rien n'est recréé.
        deps.log?.(`calendly-surveillance : compte ${compte.id} : PUBLIC_API_URL vide, abonnement non recréé`);
        aRecreer = false;
      }
      if (aRecreer) {
        const c = await lireCompte(deps.http, jeton);
        if (!c.ok) { await traiterRefus(deps, jet.tenantId, compte, c, bilan); continue; }
        // Le jeton relu ne couvre plus la même cible (un rôle changé, une autre organisation) : recréer l'abonnement
        // ailleurs ferait remonter d'autres agendas sous ce compte. On s'arrête, et on le dit.
        if (c.compte.portee !== compte.portee || c.compte.cibleUri !== compte.cibleUri) {
          await desactiver(409, 'Le jeton de ce compte Calendly ne couvre plus la même organisation ou le même conseiller : rebranchez-le dans Tools > Intégrations > Calendly.');
          continue;
        }
        // 🔴 Le rattrapage se demande AVANT que l'abonnement neuf passe actif : entre les deux, la relance des invités sans RDV
        // (`src/calendly/relance.ts`) lirait un agenda « fiable » alors que les réservations de la coupure ne sont pas relues ;
        // et un arrêt entre les deux ne le demanderait jamais. Une demande dont la recréation échoue attend la passe suivante.
        const reprise = compte.derniereReceptionLe ?? new Date(maintenant.getTime() - RATTRAPAGE_BRANCHEMENT_JOURS * JOUR_MS);
        await deps.magasin.demanderRattrapage(compte.id, reprise);
        const pose = await poserAbonnementNeuf(deps, compte, jeton, c.compte);
        if (!pose.ok) {
          await desactiver(pose.statut, `Abonnement Calendly non recréé : ${pose.message}`);
          continue;
        }
        bilan.recrees += 1;
      }

      // La demande est LUE, pas prise : elle ne se retire qu'au bout d'un rattrapage abouti.
      const depuis = await deps.magasin.lireRattrapage(compte.id);
      if (depuis) {
        const r = await rattraper(deps, compte, jeton, depuis, maintenant, bilan);
        if (r.issue === 'refus') {
          await traiterRefus(deps, jet.tenantId, compte, r.refus, bilan);
        } else if (r.issue === 'a_suivre') {
          await deps.magasin.avancerRattrapage(compte.id, depuis, r.reprise);
          bilan.aSuivre += 1;
        } else {
          await deps.magasin.solderRattrapage(compte.id, depuis);
        }
      }
    } catch (e) {
      echecs.push(compte.id);
      deps.log?.(`calendly-surveillance : compte ${compte.id} : ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (echecs.length > 0) {
    throw new Error(`${echecs.length} compte(s) Calendly en échec (${echecs.join(', ')}) ; leur rattrapage reste demandé`);
  }
  return bilan;
}
