import { randomBytes } from 'node:crypto';
import { ensureFieldByKey, type UserFieldStore } from '../crm/fields';
import {
  creerAbonnement, listerAbonnements, lireCompte, supprimerAbonnement, type CompteCalendly, type HttpCalendly, type RefusCalendly,
} from './api';
import { DECLARATIONS_CHAMPS_CALENDLY } from './fiche';
import type { CompteStocke, PgCalendlyStore, VueBranchement } from './store.pg';

/**
 * BRANCHER ET DÉBRANCHER UN COMPTE CALENDLY (tâche 3 du plan `2026-12-04-integration-calendly.md`).
 *
 * Un compte (une organisation, ou un utilisateur) a UN abonnement chez Calendly, partagé par les espaces qui le
 * branchent : un second espace qui colle un jeton du même compte rejoint l'abonnement au lieu d'en créer un. Débrancher
 * retire l'espace ; l'abonnement n'est supprimé chez Calendly qu'au départ du dernier.
 */

export interface DepsBranchementCalendly {
  magasin: Pick<PgCalendlyStore,
    | 'branchementsDeLEspace' | 'trouverOuCreerCompte' | 'compte' | 'poserAbonnement' | 'brancher' | 'debrancher'
    | 'supprimerCompte' | 'demanderRattrapage'>;
  champs: UserFieldStore;
  http: HttpCalendly;
  chiffrer(clair: string): string;
  dechiffrer(chiffre: string): string;
  /** `PUBLIC_API_URL` : l'adresse du webhook s'en dérive, jamais du domaine de la console. Vide : rien ne se branche. */
  baseApi: string;
  maintenant?: () => Date;
}

export type IssueCalendly<T> = { ok: true; valeur: T } | { ok: false; statut: number; message: string };

/**
 * Les droits (scopes) qu'un jeton personnel doit porter : depuis 2026, un jeton neuf n'a AUCUN accès sans eux (relevé le
 * 2026-12-04 sur developer.calendly.com, « Scopes »). users:read (GET /users/me), organizations:read (le rôle),
 * webhooks:write (créer, lire, supprimer l'abonnement), scheduled_events:read (le rattrapage, et la lecture des
 * réservations qu'exige l'abonnement). Un droit qui manque rend 403.
 */
export const DROITS_DU_JETON = ['users:read', 'organizations:read', 'webhooks:write', 'scheduled_events:read'] as const;

/** Le rattrapage d'un branchement relit trente jours d'historique. */
export const RATTRAPAGE_BRANCHEMENT_JOURS = 30;
/** « Relire l'historique » ne remonte pas au-delà d'un an. */
export const RATTRAPAGE_MAX_JOURS = 365;
const JOUR_MS = 86_400_000;

/** L'instance sait-elle brancher un compte ? Le chiffrement du jeton, et l'adresse publique de l'API d'où se dérive le
 * webhook. Le MÊME calcul pour la carte et pour Claude (`get_calendly_state`). */
export function calendlyBranchable(chiffrementPret: boolean, baseApi: string): boolean {
  return chiffrementPret && baseApi.trim() !== '';
}

export function adresseWebhookCalendly(baseApi: string, compteId: string): string {
  return `${baseApi.trim().replace(/\/+$/, '')}/calendly/webhooks/${compteId}`;
}

const echec = <T>(statut: number, message: string): IssueCalendly<T> => ({ ok: false, statut, message });

function messageDeRefus<T>(r: RefusCalendly): IssueCalendly<T> {
  if (r.cause === 'jeton') return echec(400, 'Calendly refuse ce jeton : vérifiez qu’il est complet et qu’il n’a pas été révoqué.');
  if (r.cause === 'droits') {
    return echec(400, `Ce jeton n’a pas les droits nécessaires : recréez-le chez Calendly en cochant ${DROITS_DU_JETON.join(', ')}.`);
  }
  return echec(502, 'Calendly ne répond pas comme prévu : réessayez dans un instant.');
}

/**
 * Pose un abonnement NEUF pour le compte, avec une clé de signature neuve. Un abonnement qui existe déjà à notre adresse
 * (un conflit) est supprimé puis recréé : sa clé n'est relisible nulle part, il serait invérifiable.
 */
export async function poserAbonnementNeuf(
  deps: { magasin: Pick<PgCalendlyStore, 'poserAbonnement'> } & Pick<DepsBranchementCalendly, 'http' | 'chiffrer' | 'baseApi'>,
  compte: CompteStocke, jeton: string, lu: Pick<CompteCalendly, 'organisationUri' | 'portee' | 'utilisateurUri'>,
): Promise<IssueCalendly<null>> {
  const url = adresseWebhookCalendly(deps.baseApi, compte.id);
  const cle = randomBytes(32).toString('hex');
  const demande = { url, organisationUri: lu.organisationUri, portee: lu.portee, utilisateurUri: lu.utilisateurUri, cleSignature: cle };
  if (compte.abonnementUri) await supprimerAbonnement(deps.http, jeton, compte.abonnementUri);
  let cree = await creerAbonnement(deps.http, jeton, demande);
  if (!cree.ok && cree.cause === 'conflit') {
    const liste = await listerAbonnements(deps.http, jeton, lu);
    if (!liste.ok) return messageDeRefus(liste);
    for (const a of liste.abonnements.filter((x) => x.url === url)) {
      const sup = await supprimerAbonnement(deps.http, jeton, a.uri);
      if (!sup.ok) return messageDeRefus(sup);
    }
    cree = await creerAbonnement(deps.http, jeton, demande);
  }
  if (!cree.ok) return messageDeRefus(cree);
  await deps.magasin.poserAbonnement(compte.id, { uri: cree.abonnement.uri, etat: 'actif', cleChiffree: deps.chiffrer(cle) });
  return { ok: true, valeur: null };
}

export async function brancherCalendly(
  deps: DepsBranchementCalendly, tenantId: string, jeton: string, par: string | null,
): Promise<IssueCalendly<VueBranchement[]>> {
  if (deps.baseApi.trim() === '') return echec(503, 'L’adresse publique de l’API n’est pas configurée sur cette instance.');
  const lu = await lireCompte(deps.http, jeton);
  if (!lu.ok) return messageDeRefus(lu);
  const c = lu.compte;
  const compte = await deps.magasin.trouverOuCreerCompte({ portee: c.portee, cibleUri: c.cibleUri, organisationUri: c.organisationUri, nom: c.nom });
  if (compte.abonnementEtat !== 'actif' || !compte.abonnementUri || !compte.cleSignatureChiffree) {
    const pose = await poserAbonnementNeuf(deps, compte, jeton, c);
    if (!pose.ok) return pose;
  }
  await deps.magasin.brancher(tenantId, compte.id, deps.chiffrer(jeton), par);
  for (const d of DECLARATIONS_CHAMPS_CALENDLY) await ensureFieldByKey(deps.champs, tenantId, d.cle, d.libelle, d.type);
  const maintenant = (deps.maintenant ?? (() => new Date()))();
  await deps.magasin.demanderRattrapage(compte.id, new Date(maintenant.getTime() - RATTRAPAGE_BRANCHEMENT_JOURS * JOUR_MS));
  return { ok: true, valeur: await deps.magasin.branchementsDeLEspace(tenantId) };
}

export async function debrancherCalendly(
  deps: DepsBranchementCalendly, tenantId: string, compteId: string,
): Promise<IssueCalendly<VueBranchement[]>> {
  const parti = await deps.magasin.debrancher(tenantId, compteId);
  if (!parti) return echec(404, 'Ce compte Calendly n’est pas branché sur cet espace.');
  if (parti.restants === 0) {
    const compte = await deps.magasin.compte(compteId);
    // Le dernier espace part : l'abonnement est supprimé chez Calendly avec le jeton qui s'en va. Un échec n'empêche pas
    // le débranchement ; l'abonnement orphelin recevra alors un 410 de notre route, et Calendly le supprimera.
    if (compte?.abonnementUri) await supprimerAbonnement(deps.http, deps.dechiffrer(parti.jetonChiffre), compte.abonnementUri);
    await deps.magasin.supprimerCompte(compteId);
  }
  return { ok: true, valeur: await deps.magasin.branchementsDeLEspace(tenantId) };
}

export async function demanderRattrapageCalendly(
  deps: Pick<DepsBranchementCalendly, 'magasin' | 'maintenant'>, tenantId: string, compteId: string, depuis: Date,
): Promise<IssueCalendly<VueBranchement[]>> {
  const branches = await deps.magasin.branchementsDeLEspace(tenantId);
  if (!branches.some((b) => b.compteId === compteId)) return echec(404, 'Ce compte Calendly n’est pas branché sur cet espace.');
  const maintenant = (deps.maintenant ?? (() => new Date()))();
  if (Number.isNaN(depuis.getTime()) || depuis.getTime() > maintenant.getTime()) return echec(400, 'La date de départ doit être passée.');
  if (depuis.getTime() < maintenant.getTime() - RATTRAPAGE_MAX_JOURS * JOUR_MS) {
    return echec(400, `L’historique se relit sur ${RATTRAPAGE_MAX_JOURS} jours au plus.`);
  }
  await deps.magasin.demanderRattrapage(compteId, depuis);
  return { ok: true, valeur: branches };
}
