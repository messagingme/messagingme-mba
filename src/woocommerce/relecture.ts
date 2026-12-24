import type { AdresseParEspace } from '../agences/adresses';
import { journaliser } from '../lib/journal';
import { messageDe } from '../lib/erreur';
import type { Emission } from '../emails-produit/emission';
import type { ClesWoo, RefusWoo } from './api';
import { dateWoo, lireCommandeWoo, type CommandeWoo } from './commande';
import { reprendreNosWebhooks, type DepsWebhooksWoo } from './finalisation';
import { adresseReceptionWoo } from './gestion';
import type { BoutiqueWoo, ServiceWoo } from './traitement';
import type { BoutiqueARelire, PgWooStore } from './store.pg';

/**
 * LA RELECTURE DE SÛRETÉ (plan 2026-12-06, lot 2, tâche 6), toutes les 15 minutes, dans l'API (là où vit l'envoi public,
 * comme la relance des paniers Shopify), une copie à la fois. Par boutique branchée :
 *   - nos deux webhooks repris (réactivés après les cinq échecs qui les désactivent, recréés s'ils ont disparu) ;
 *   - les commandes modifiées depuis la marque (`relue_jusqua`, le branchement à la première passe) traitées comme un
 *     webhook (`traiterCommandeWoo`) : la réservation ne laisse servir qu'une fois, et un fait de plus de six heures est
 *     noté sans message (`trop_ancienne`, cas 4) ;
 *   - la marque avancée à la dernière commande servie, jamais au-delà d'une commande à reprendre ;
 *   - 🔴 un 401 (clés supprimées ou révoquées chez le marchand, cas 5) COUPE la boutique, une fois, éteint ses lignes et
 *     prévient ses administrateurs ; coupée, elle n'est plus relue. Une panne (un 403 compris) laisse la marque.
 */

/** Au plus tant de pages par boutique et par passe : le reste attend la passe suivante, la marque le garde. */
export const PAGES_PAR_PASSE = 10;
/** Un recouvrement d'une seconde : `modified_after` est strict, et deux commandes peuvent partager la même seconde. */
const RECOUVREMENT_MS = 1000;

export interface DepsRelectureWoo {
  store: Pick<PgWooStore, 'boutiquesBranchees' | 'noterRelecture' | 'noterWebhooks' | 'couper'>;
  /** `commandesModifiees` lié à `fetchPublic` par le câblage. */
  commandesModifiees(adresse: string, cles: ClesWoo, depuis: Date, page: number): Promise<{ ok: true; commandes: unknown[]; derniere: boolean } | RefusWoo>;
  webhooks: DepsWebhooksWoo;
  /** Le traitement d'une commande (`traiterCommandeWoo` lié à ses magasins). */
  traiter(b: BoutiqueWoo, c: CommandeWoo, maintenant: number): Promise<ServiceWoo[]>;
  emails: { emettre(e: Emission): Promise<unknown> };
  /** `PUBLIC_API_URL` : l'adresse de nos webhooks. Vide, ils ne sont pas repris. */
  baseApi: AdresseParEspace;
  /** La page Intégrations de la console, pour l'e-mail des clés refusées. */
  pageIntegrations: string;
}

export interface BilanRelecture { boutiques: number; commandes: number; coupees: number; pannes: number }

/**
 * Le refus qui dit que nos clés ne valent plus : un 401 (clé supprimée ou révoquée). La boutique se coupe. Un 403 n'y
 * suffit pas (relecture du lot 2) : un pare-feu ou une extension de sécurité en rend un passager, et couper un client
 * pour lui serait pire que la panne. Tout autre refus est une panne, qui laisse la marque.
 */
const CLES_REFUSEES: ReadonlySet<RefusWoo['cause']> = new Set(['cles']);

export async function relireBoutiques(deps: DepsRelectureWoo, maintenant: number): Promise<BilanRelecture> {
  const bilan: BilanRelecture = { boutiques: 0, commandes: 0, coupees: 0, pannes: 0 };
  for (const b of await deps.store.boutiquesBranchees()) {
    bilan.boutiques += 1;
    try {
      await relireUne(deps, b, maintenant, bilan);
    } catch (err) {
      bilan.pannes += 1;
      journaliser('error', 'woocommerce_relecture_en_echec', { tenantId: b.tenantId, erreur: messageDe(err) });
    }
  }
  return bilan;
}

async function couperPourCles(deps: DepsRelectureWoo, b: BoutiqueARelire, refus: RefusWoo, bilan: BilanRelecture): Promise<void> {
  if (!(await deps.store.couper(b.tenantId, 'clés refusées par la boutique (supprimées ou révoquées)'))) return;
  bilan.coupees += 1;
  journaliser('warn', 'woocommerce_coupee_cles_refusees', { tenantId: b.tenantId, cause: refus.cause });
  await deps.emails.emettre({
    cle: 'woocommerce_cles_refusees', tenantId: b.tenantId, a: 'admins',
    // Une fois par branchement : son instant (`commandesDepuis`) distingue un rebranchement coupé à son tour.
    occasion: `${b.adresse}:${new Date(b.commandesDepuis).toISOString()}`.slice(0, 200),
    valeurs: { boutique: b.adresse, lien_integrations: deps.pageIntegrations },
  }).catch((err: unknown) => journaliser('warn', 'woocommerce_email_cles_en_echec', { tenantId: b.tenantId, erreur: messageDe(err) }));
}

async function relireUne(deps: DepsRelectureWoo, b: BoutiqueARelire, maintenant: number, bilan: BilanRelecture): Promise<void> {
  // Des clés illisibles en base : rien à appeler (le magasin les rend nulles), la boutique attend un rebranchement.
  if (b.cles === null) {
    bilan.pannes += 1;
    return;
  }
  const baseApi = await deps.baseApi(b.tenantId);
  if (baseApi.trim() !== '') {
    const w = await reprendreNosWebhooks(
      deps.webhooks, b.tenantId, b.adresse, b.cles, adresseReceptionWoo(baseApi, b.reception), b.secretWebhooks, { creerSansListe: false },
    );
    if (w.refus !== null && CLES_REFUSEES.has(w.refus.cause)) {
      await couperPourCles(deps, b, w.refus, bilan);
      return;
    }
    if (w.ids.length > 0 && w.ids.join(',') !== b.webhooks.join(',')) await deps.store.noterWebhooks(b.tenantId, w.ids);
  }
  const boutique: BoutiqueWoo = { tenantId: b.tenantId, adresse: b.adresse, etat: 'connectee', commandesDepuis: b.commandesDepuis };
  const depuis = new Date((b.relueJusqua ?? b.commandesDepuis) - RECOUVREMENT_MS);
  let marque: number | null = null;
  for (let page = 1; page <= PAGES_PAR_PASSE; page += 1) {
    const r = await deps.commandesModifiees(b.adresse, b.cles, depuis, page);
    if (!r.ok) {
      if (CLES_REFUSEES.has(r.cause)) await couperPourCles(deps, b, r, bilan);
      else bilan.pannes += 1;
      break;
    }
    let arret = false;
    for (const brute of r.commandes) {
      const c = lireCommandeWoo(brute);
      if (c === null) continue;
      bilan.commandes += 1;
      const issues = await deps.traiter(boutique, c, maintenant);
      // Une commande à reprendre arrête la passe ici : la marque ne la dépasse pas, la passe suivante la relira.
      if (issues.some((i) => i.issue === 'a_reessayer')) {
        arret = true;
        break;
      }
      const modifiee = dateWoo(c.date_modified_gmt);
      if (modifiee !== null && (marque === null || modifiee > marque)) marque = modifiee;
    }
    if (arret || r.derniere) break;
  }
  if (marque !== null) await deps.store.noterRelecture(b.tenantId, new Date(marque));
}
