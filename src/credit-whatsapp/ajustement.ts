import type { TarifMeta } from '../webhooks/tarif-meta';
import { normaliserCategorie, prixMessage, type CategorieMeta, type GrilleMeta } from './grille';
import type { ConditionsCredit } from './garde';
import type { LigneCredit } from './lignes.pg';

/**
 * L'AJUSTEMENT À L'ACCUSÉ (plan du Crédit WhatsApp, tâche 7) : ce que Meta dit d'un message après l'envoi corrige sa
 * provision. Appelé pour chaque accusé d'un numéro, sur les deux files qui en voient (`webhook`, `webhook-status`), au
 * mieux (`processStatuses`) : un ajustement manqué laisse la provision telle quelle, la régularisation sur les volumes
 * de Meta tranche.
 *
 * - `failed` : rien n'a été livré, Meta ne facture pas, la provision est rendue.
 * - non facturable (fenêtre gratuite d'une publicité, franchise de service, exemption) : rendue, sauf une provision
 *   déjà nulle (un service compté dans la franchise du numéro reste compté, sinon la franchise se viderait).
 * - facturable : corrigée au prix de la grille pour la catégorie que Meta a facturée, dès que ce prix diffère du montant
 *   provisionné (un modèle reclassé, un service que nous avions compté dans la franchise, une catégorie illisible
 *   provisionnée au plus cher, une authentification provisionnée au plus cher des deux tarifs).
 * - `delivered` : la livraison est datée, la régularisation compare par jour de livraison (Meta facture à la livraison).
 * Tout est idempotent en base : un accusé rejoué, ou arrivé dans le désordre, ne bouge rien de plus, et un échec
 * l'emporte sur un tarif traité avant lui.
 */
export interface AccuseCredit {
  wamid: string;
  tarif: TarifMeta | null;
  /** `sent`, `delivered`, `read`, `failed`... ; `null` si l'accusé ne porte pas de statut lisible. */
  statut: string | null;
  /** L'instant de l'accusé selon Meta (ISO), `null` s'il est illisible. */
  livreLe: string | null;
}

export interface AjustementCreditSink {
  ajuster(phoneNumberId: string, a: AccuseCredit): Promise<void>;
}

export interface DepsAjustementCredit {
  /**
   * La ligne qui couvre le numéro, ou celle retirée depuis peu (`PgLignesCreditStore.ligneDesAccuses`) : un accusé arrivé
   * après le retrait corrige encore la provision du message parti avant.
   */
  lignes: { ligneDesAccuses(phoneNumberId: string): Promise<LigneCredit | null> };
  credit: {
    provisionDuWamid(tenantId: string, wamid: string): Promise<{ categorie: CategorieMeta; pays: string | null; montantMicroEur: number; etat: string } | null>;
    rendreParWamid(tenantId: string, wamid: string): Promise<void>;
    corrigerParWamid(tenantId: string, wamid: string, categorie: CategorieMeta, montantMicroEur: number): Promise<void>;
    marquerLivre(tenantId: string, wamid: string, livreLe: Date): Promise<void>;
  };
  grille(): Promise<GrilleMeta | null>;
  conditions(tenantId: string): Promise<ConditionsCredit>;
  /**
   * Le budget mensuel des messages WhatsApp (plan docs/superpowers/plans/2026-12-15-budget-messages-meta.md, lot 2) : un
   * numéro hors de la ligne, dans un espace à budget, corrige sa RÉSERVATION de la même façon, sans commission.
   * `espaceDuNumero` est gardé en cache court au câblage : un numéro sans budget n'y coûte qu'une lecture en cache.
   */
  budget: {
    espaceDuNumero(phoneNumberId: string): Promise<string | null>;
    reservationDuWamid(tenantId: string, wamid: string): Promise<{ categorie: CategorieMeta; pays: string | null; montantMicroEur: number; etat: string } | null>;
    rendreParWamid(tenantId: string, wamid: string): Promise<void>;
    corrigerParWamid(tenantId: string, wamid: string, categorie: CategorieMeta, montantMicroEur: number): Promise<void>;
    marquerLivre(tenantId: string, wamid: string, livreLe: Date): Promise<void>;
  };
}

/** Ce que l'ajustement lit et écrit d'un réservoir : la provision de la ligne, ou la réservation du budget. */
interface Reservoir {
  lire(tenantId: string, wamid: string): Promise<{ categorie: CategorieMeta; pays: string | null; montantMicroEur: number; etat: string } | null>;
  rendre(tenantId: string, wamid: string): Promise<void>;
  corriger(tenantId: string, wamid: string, categorie: CategorieMeta, montantMicroEur: number): Promise<void>;
  marquerLivre(tenantId: string, wamid: string, livreLe: Date): Promise<void>;
  /** La commission du prix corrigé : celle de l'espace sur la ligne, zéro sur le budget. */
  commissionPct(tenantId: string): Promise<number>;
}

export function creerAjustementCredit(d: DepsAjustementCredit): AjustementCreditSink {
  const ligne: Reservoir = {
    lire: (t, w) => d.credit.provisionDuWamid(t, w),
    rendre: (t, w) => d.credit.rendreParWamid(t, w),
    corriger: (t, w, c, m) => d.credit.corrigerParWamid(t, w, c, m),
    marquerLivre: (t, w, l) => d.credit.marquerLivre(t, w, l),
    commissionPct: async (t) => (await d.conditions(t)).commissionPct,
  };
  const budget: Reservoir = {
    lire: (t, w) => d.budget.reservationDuWamid(t, w),
    rendre: (t, w) => d.budget.rendreParWamid(t, w),
    corriger: (t, w, c, m) => d.budget.corrigerParWamid(t, w, c, m),
    marquerLivre: (t, w, l) => d.budget.marquerLivre(t, w, l),
    commissionPct: async () => 0,
  };
  /** Ajuste le message dans ce réservoir ; faux quand il n'y a rien réservé pour lui (un autre réservoir peut l'avoir). */
  const ajusterDans = async (r: Reservoir, tenantId: string, a: AccuseCredit): Promise<boolean> => {
    const p = await r.lire(tenantId, a.wamid);
    if (p === null) return false;
    // Rendue (échec, gratuité déjà lue) : plus rien à corriger ni à dater, un accusé de plus ne coûte que cette lecture.
    if (p.etat === 'rendu') return true;
    if (a.statut === 'failed') {
      await r.rendre(tenantId, a.wamid);
      return true;
    }
    if (a.tarif !== null) {
      const gratuit = a.tarif.facturable === false || a.tarif.type.startsWith('free');
      if (gratuit) {
        if (p.montantMicroEur > 0) await r.rendre(tenantId, a.wamid);
      } else {
        const categorie = normaliserCategorie(a.tarif.categorie);
        // Seule une réservation encore intacte se corrige (`provisionne` sur la ligne, `reserve` sur le budget).
        if ((p.etat === 'provisionne' || p.etat === 'reserve') && categorie !== null) {
          const grille = await d.grille();
          const prix = grille === null ? null : prixMessage(grille, p.pays, categorie, await r.commissionPct(tenantId), 0, true);
          if (prix !== null && (categorie !== p.categorie || prix !== p.montantMicroEur)) {
            await r.corriger(tenantId, a.wamid, categorie, prix);
          }
        }
      }
    }
    if (a.statut === 'delivered' && a.livreLe !== null) await r.marquerLivre(tenantId, a.wamid, new Date(a.livreLe));
    return true;
  };
  return {
    async ajuster(phoneNumberId, a) {
      // Un numéro que rien ne couvre (ni sa ligne, ni celle de son compte, ni une ligne retirée depuis moins de 35 jours)
      // ne provisionne rien sur la ligne : une lecture en cache. 🔴 Une ligne trouvée ne suffit pas : la garde ignore une
      // ligne retirée (`ligneDuNumero`) quand l'accusé la voit encore 35 jours, et un numéro qui entre sur la ligne a encore
      // des messages en vol réservés sur le budget. Un wamid ne vit que dans un réservoir : sans provision de la ligne pour
      // lui, celui du budget, dans l'espace du numéro s'il a un budget (relecture du lot 2 du budget).
      const l = await d.lignes.ligneDesAccuses(phoneNumberId);
      if (l !== null && await ajusterDans(ligne, l.tenantId, a)) return;
      const espace = await d.budget.espaceDuNumero(phoneNumberId);
      if (espace !== null) await ajusterDans(budget, espace, a);
    },
  };
}
