import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { gardeEtendue, type Guard, type PreHandler } from '../auth/middleware';
import { espaceVerifie } from './scope';
import { corpsDuRefus } from '../lib/issue';
import { ouvrirAchatCreditWhatsapp, type AchatPermis, type DepsAchatWhatsapp } from '../stripe/achat-whatsapp';
import { htCentimesWhatsapp, OFFRES_WHATSAPP, type OffreWhatsapp } from '../stripe/offres-whatsapp';
import { prixMessage, type CategorieMeta, type GrilleMeta } from '../credit-whatsapp/grille';
import { FRANCHISE_SERVICE_PAR_NUMERO, type ConditionsCredit } from '../credit-whatsapp/garde';
import type { LigneHistoriqueWa } from '../credit-whatsapp/credit';
import type { PointDeCredit } from '../lib/serie-credit';
import type { LigneCredit } from '../credit-whatsapp/lignes.pg';
import type { StatutOption } from '../credit-whatsapp/options.pg';
import { changerPlaces, optionEnVente, ouvrirOption, PLACES_OPTION_MAX, type DepsOptionCredit } from '../stripe/option-credit-whatsapp';
import { arretDesLignes, lireEtatLigne, tousGardentLApplication } from '../credit-whatsapp/etat-ligne';
import { journaliser } from '../lib/journal';
import { TARIFS_HT, type Devise } from '../../web/lib/partage/devises';

/**
 * LE CRÉDIT WHATSAPP D'UN ESPACE (plan du Crédit WhatsApp, tâches 10 et 11) : l'achat par Stripe et ce que montre l'onglet
 * de la page Offre. Un module d'espace, donc fermé à la formule Free sans rien écrire (`MODULES_OUVERTS_AU_FREE`) : la
 * Free n'a jamais de Crédit WhatsApp.
 *
 * 🔴 LE RETOUR DE LA PAGE DE PAIEMENT NE CRÉDITE RIEN : seul le webhook signé par Stripe crédite (`traitement-recharge.ts`).
 */

/** Les catégories dont l'onglet donne le prix en France, dans l'ordre de l'écran. */
const CATEGORIES_AFFICHEES: readonly CategorieMeta[] = ['marketing', 'utility', 'authentication', 'service'];

export interface CreditWhatsappRouteDeps {
  /** L'ouverture d'un achat : les MÊMES objets que l'outil MCP `buy_credit` reçoit. */
  achat: DepsAchatWhatsapp;
  /**
   * La fenêtre du partenaire est-elle ouverte à l'espace (lot E du Crédit WhatsApp, `solutionDuPartenaire`) ? La carte le
   * lit pour proposer « Connecter mon numéro » ; l'identifiant de la solution, lui, ne part que par la
   * configuration de la connexion, réservée à un administrateur ou au lien de Claude Code.
   */
  fenetrePartenaire(tenantId: string): Promise<boolean>;
  /** L'espace est celui du client d'une agence : elle recharge sa ligne, il n'en lit que le solde. */
  chezUneAgence(tenantId: string): Promise<boolean>;
  /**
   * Ce que lit l'onglet : le solde, la consommation du mois, l'historique, la grille en vigueur, les conditions et les
   * lignes de l'espace.
   */
  vue: {
    solde(tenantId: string): Promise<number>;
    consommationDuMois(tenantId: string): Promise<number>;
    historique(tenantId: string): Promise<LigneHistoriqueWa[]>;
    /** La courbe de 90 jours : le solde de fin de jour et la consommation du jour (`PgCreditWhatsappStore.serie`). */
    serie(tenantId: string): Promise<PointDeCredit[]>;
    grille(): Promise<GrilleMeta | null>;
    conditions(tenantId: string): Promise<ConditionsCredit>;
    lignes(tenantId: string): Promise<readonly LigneCredit[]>;
    /**
     * Les numéros de l'espace : gardent-ils l'application WhatsApp Business (`tousGardentLApplication`, lot B) ? Et
     * `attendLigne` : arrivé par la fenêtre du partenaire sans ligne posée depuis, une Entreprise attend (`lireEtatLigne`).
     * Requis (relecture du lot E5, jaune 4) : facultatif, une source qui ne le rendrait pas éteindrait l'attente en silence.
     */
    numeros(tenantId: string): Promise<ReadonlyArray<{ coexistence: boolean; delie: boolean; attendLigne: boolean }>>;
  };
  /** L'option du Crédit WhatsApp (lot 4a) : la prendre, changer ses places, et ce que l'onglet en montre. */
  option: DepsOptionCredit;
}

/** Ce que l'onglet lit. Montants en micro-euros ; un prix se montre commission comprise, JAMAIS son taux. */
export interface VueCreditWhatsapp {
  /**
   * Toute Entreprise (décision du 2026-11-02) : son Crédit WhatsApp est illimité, facturé au contrat. L'onglet montre
   * « Illimité » et la consommation du mois à la place du solde, qui ne bouge pas, et rien à acheter.
   */
  illimite: boolean;
  soldeMicroEur: number;
  /** Ce qu'ont consommé les messages ILLIMITÉS du mois de Paris : ce qui se facture à une Entreprise ; 0 pour un prépayé. */
  consommationDuMoisMicroEur: number;
  /** Le prix d'un message en France par catégorie, commission comprise ; `null` sans grille de Meta en vigueur. */
  prixFrance: Array<{ categorie: CategorieMeta; prixMicroEur: number }> | null;
  /** Les messages de service offerts par Meta, par numéro et par mois. */
  franchiseServiceParNumero: number;
  achat: { disponible: boolean; permis: AchatPermis; offres: Array<{ offre: OffreWhatsapp; htCentimes: number }> };
  /** Toutes les lignes de l'espace sont arrêtées : plus rien ne part, recharger n'y changerait rien. */
  ligneArretee: boolean;
  /**
   * Toutes arrêtées, dont au moins une venue de l'option (lot C, moment 3) : la sortie se dit, reprendre l'option ou sa
   * carte chez Meta. Des lignes posées à la main seules se redemandent au Support.
   */
  optionArretee: boolean;
  historique: LigneHistoriqueWa[];
  /**
   * La courbe des 90 derniers jours (lot C) : la console trace le solde de fin de jour d'un prépayé, la consommation du
   * jour d'une Entreprise (dont le solde ne bouge pas).
   */
  serie: PointDeCredit[];
  /**
   * L'option (lot 4a, 30 € HT par numéro et par mois) : en vente ou non pour cet espace (un Pro ou un Business, le prix
   * posé), ses places payées et les numéros que ses lignes couvrent, son statut et sa fin programmée.
   */
  option: {
    disponible: boolean;
    prixHtCentimes: number;
    /** La devise de ce prix, celle des abonnements de l'espace. Les recharges, elles, restent en euros. */
    devise: Devise;
    placesMax: number;
    places: number;
    couverts: number;
    statut: StatutOption | null;
    finPrevueLe: string | null;
    /**
     * La formule de l'espace est payée (`formulePayee`) : faux pendant un essai, Pro comme Business, et hors d'eux. Elle ne
     * dit plus si l'option se prend depuis le 2026-11-10 : c'est `prisePossible`.
     */
    formulePayee: boolean;
    /**
     * La formule de l'espace permet de prendre l'option, par la MÊME règle que la prise (`optionPrenable`, décisions de
     * Julien du 2026-11-10, V1) : un Pro dès le début de son essai, un Business confirmé ; jamais un Pro en retard, ni Free
     * ni Entreprise. L'onglet vend ou explique l'option sur elle, jamais sur `formulePayee`. 🔴 Seule, elle ne dit pas
     * « Prendre l'option » : il y faut aussi la vente ouverte (`disponible`) et aucune option vivante (`statut` nul),
     * sinon un espace qui a déjà l'option se la verrait proposer (relecture de V1, jaune 6).
     */
    prisePossible: boolean;
    /** Tous les numéros de l'espace gardent l'application (décision 8) : le paiement de l'option prévient. */
    avecApplication: boolean;
    /**
     * Le numéro de l'espace est connecté avec sa carte chez Meta (`numeroAvecCarte`, décision de Julien du 2026-11-13) :
     * l'option ne s'y vend plus (`prisePossible` faux), et l'onglet dit pourquoi à la place de l'achat.
     */
    numeroAvecCarte: boolean;
  };
}

/** `origine` (lot B) : depuis les cartes « Qui règle Meta ? », le retour de Stripe ramène sur Connecter WhatsApp. */
export const CORPS_OPTION = z.object({ places: z.number().int(), origine: z.enum(['offre', 'connecter']).optional() }).strict();
export const CORPS_PLACES = z.object({ depuis: z.number().int(), cible: z.number().int() }).strict();

/**
 * L'option telle que l'onglet la montre (lot 4a) : la MÊME lecture pour la route et pour `get_credit` (B10, livraison 6a).
 * La formule payée et la règle de la prise sont lues en UNE fois (relecture de V1, jaune 5) : un Pro en essai prend déjà
 * l'option, sa formule pas encore payée. Ni Free ni Entreprise n'ont d'option : la formule ne se lit pas. Un numéro
 * connecté avec sa carte : l'option ne s'y vend plus (décision de Julien du 2026-11-13), la prise le refuse.
 */
export async function vueDeLOption(deps: CreditWhatsappRouteDeps, tenant: string): Promise<VueCreditWhatsapp['option']> {
  const [offre, option, couverts, numeros, devise] = await Promise.all([
    deps.option.offre(tenant), deps.option.options.vivante(tenant), deps.option.numerosCouverts(tenant), deps.vue.numeros(tenant),
    deps.option.deviseDe(tenant),
  ]);
  const avecOption = offre === 'pro' || offre === 'business';
  const { formulePayee, prisePossible } = avecOption ? await deps.option.formuleEtPrise(tenant) : { formulePayee: false, prisePossible: false };
  const numeroAvecCarte = avecOption && (await deps.option.numeroAvecCarte(tenant));
  return {
    disponible: optionEnVente(deps.option) && avecOption,
    prixHtCentimes: TARIFS_HT[devise].ligneCredit.mois,
    devise,
    placesMax: PLACES_OPTION_MAX,
    places: option?.places ?? 0,
    couverts,
    statut: option?.statut ?? null,
    finPrevueLe: option?.finPrevueLe?.toISOString() ?? null,
    formulePayee,
    prisePossible: prisePossible && !numeroAvecCarte,
    avecApplication: tousGardentLApplication(numeros),
    numeroAvecCarte,
  };
}

export function registerCreditWhatsapp(
  app: FastifyInstance, deps: CreditWhatsappRouteDeps, gardeLecture: Guard, garde: Guard, limiteCouteuse: PreHandler,
): void {
  // Admin (la garde) et plafond coûteux : chaque clic crée des objets chez Stripe.
  const couteux = gardeEtendue(garde, limiteCouteuse);

  /**
   * L'état pour les cartes « Qui règle Meta ? » de Connecter WhatsApp et de l'Accueil (révision du 2026-11-04, lot B) :
   * une lecture légère, sans l'historique ni la courbe de l'onglet. Tout membre la lit ; seul un administrateur agit.
   * `enVente` : l'option se prend en ligne (son prix posé, un Pro ou un Business) ; sinon la carte est grisée.
   * `avecApplication` : tous les numéros de l'espace gardent l'application, et le paiement le dit (décision 8).
   * `numeroAvecCarte` : le numéro est connecté avec sa carte chez Meta, la carte le dit à la place de l'achat ou de « sur
   * demande » (décision de Julien du 2026-11-13) ; jamais pour une Free, qui n'a pas de Crédit WhatsApp.
   */
  app.get('/tenants/:tenantId/credit-whatsapp/etat', { preHandler: gardeLecture }, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const o = deps.option;
    const [etat, offre, numeros, fenetrePartenaire] = await Promise.all([
      lireEtatLigne(deps, tenant), o.offre(tenant), deps.vue.numeros(tenant), deps.fenetrePartenaire(tenant),
    ]);
    const enVente = optionEnVente(o) && (offre === 'pro' || offre === 'business');
    // Une lecture en panne ne fait pas tomber l'état des cartes, comme la fenêtre : faux, journalisé ; la prise relit et,
    // en panne elle aussi, ne vend rien (relecture du lot).
    const numeroAvecCarte = offre !== 'base' && (await o.numeroAvecCarte(tenant).catch((err: unknown) => {
      journaliser('error', 'numero_avec_carte_illisible', { tenantId: tenant, err });
      return false;
    }));
    return reply.code(200).send({ etat, enVente, avecApplication: tousGardentLApplication(numeros), fenetrePartenaire, numeroAvecCarte });
  });

  /** L'onglet : tout membre le lit (un agent y voit le solde et qui peut recharger), seul un administrateur achète. */
  app.get('/tenants/:tenantId/credit-whatsapp', { preHandler: gardeLecture }, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const [soldeMicroEur, consommationDuMoisMicroEur, historique, grille, conditions, lignes, permis, serie, option, chezUneAgence] = await Promise.all([
      deps.vue.solde(tenant), deps.vue.consommationDuMois(tenant), deps.vue.historique(tenant), deps.vue.grille(),
      deps.vue.conditions(tenant), deps.vue.lignes(tenant), deps.achat.achatPermis(tenant), deps.vue.serie(tenant),
      vueDeLOption(deps, tenant), deps.chezUneAgence(tenant),
    ]);
    const prixFrance = grille === null ? null : CATEGORIES_AFFICHEES.flatMap((categorie) => {
      const prix = prixMessage(grille, 'FR', categorie, conditions.commissionPct);
      return prix === null ? [] : [{ categorie, prixMicroEur: prix }];
    });
    const s = deps.achat.stripe;
    const arret = arretDesLignes(lignes);
    const vue: VueCreditWhatsapp = {
      illimite: conditions.openBar,
      soldeMicroEur,
      consommationDuMoisMicroEur,
      prixFrance,
      franchiseServiceParNumero: FRANCHISE_SERVICE_PAR_NUMERO,
      achat: {
        disponible: s !== null && OFFRES_WHATSAPP.every((o) => s.prix[o] !== ''),
        permis,
        offres: OFFRES_WHATSAPP.map((offre) => ({ offre, htCentimes: htCentimesWhatsapp(offre) })),
      },
      ligneArretee: arret.toutes,
      optionArretee: arret.parLOption,
      historique,
      serie,
      option,
    };
    // 🔴 Ni prix, ni recharges, ni ce que ses messages coûtent : c'est ce que paie son agence, et qu'elle lui revend.
    return reply.code(200).send(chezUneAgence ? { ...vue, prixFrance: null, historique: [], serie: [] } : vue);
  });

  /** Prendre l'option pour `places` numéros : une session Checkout d'abonnement, dont la console suit l'adresse. */
  app.post('/tenants/:tenantId/credit-whatsapp/option', couteux, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const c = CORPS_OPTION.safeParse(req.body);
    if (!c.success) return reply.code(400).send({ error: 'corps invalide : places (un entier) est attendu', code: 'corps_invalide' });
    const r = await ouvrirOption(deps.option, tenant, c.data.places, req.auth?.userId ?? '', c.data.origine ?? 'offre');
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    return reply.code(200).send({ url: r.valeur.url });
  });

  /**
   * Changer les places de l'option : de `depuis` (ce que l'écran a lu) à `cible`. Un ajout se paie avant de compter, un
   * retrait ne passe pas sous les numéros couverts.
   */
  app.patch('/tenants/:tenantId/credit-whatsapp/option', couteux, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const c = CORPS_PLACES.safeParse(req.body);
    if (!c.success) return reply.code(400).send({ error: 'corps invalide : depuis et cible (des entiers) sont attendus', code: 'corps_invalide' });
    const r = await changerPlaces(deps.option, tenant, c.data, req.auth?.userId ?? '');
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    return reply.code(200).send({ places: r.valeur.places });
  });

  /** Ouvre une session Checkout pour une offre (`wa_50` à `wa_500`) et rend son adresse ; la console y redirige. */
  app.post('/tenants/:tenantId/credit-whatsapp/achat', couteux, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const r = await ouvrirAchatCreditWhatsapp(deps.achat, tenant, req.body, req.auth?.userId ?? '', 'console');
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    return reply.code(200).send({ url: r.valeur.url });
  });
}
