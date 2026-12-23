import { randomUUID } from 'node:crypto';
import { changerFinAbonnement, changerLigneAbonnement, creerSessionAbonnement, lireAbonnementStripe, lirePrixStripe, StripeError } from './client';
import { clientDeLEspace, ouvrirPortail, page, refusDeStripe, type DepsPortail } from './abonnement';
import { PRIX_FORMULE_HT_CENTIMES, type FormulePayee, type Offre } from '../offres/offres';
import { refusFiliereApplication } from '../offres/essai';
import { journaliser } from '../lib/journal';
import { refus, type Issue } from '../lib/issue';
import type { Filiere } from '../application/comptes';

/**
 * OUVRIR LE PAIEMENT DU PRO, ET SON PORTAIL (lot 6, livraison B1, tâche 10, spec § 6). Comme le numéro, la route n'en rend
 * qu'une ADRESSE : le paiement reste un geste humain sur la page de Stripe, et seul le webhook signé fait passer l'espace
 * en Pro (`abonnements_offre`). Mensuel ou annuel ; le changement de l'un à l'autre se fait dans le portail de Stripe.
 */
export type PeriodicitePro = 'mois' | 'an';

export interface DepsPro extends DepsPortail {
  /** Les identifiants Stripe des deux prix (`STRIPE_PRIX_PRO_MOIS`, `STRIPE_PRIX_PRO_AN`). Vides = pas encore en vente. */
  prixProMois: string;
  prixProAn: string;
  /** Les deux prix du Solo (`STRIPE_PRIX_SOLO_MOIS`, `_AN`, spec du 2026-12-16). Vides = pas encore en vente. */
  prixSoloMois: string;
  prixSoloAn: string;
  /**
   * La formule de l'abonnement d'offre VIVANT de l'espace (`abonnements_offre.formule`), `null` sans abonnement vivant. Un
   * espace qui en a un va au portail pour la même formule, jamais à un second paiement.
   */
  formuleVivante(tenantId: string): Promise<FormulePayee | null>;
  /**
   * L'abonnement d'offre VIVANT de l'espace (lot 1b) : son identifiant, sa périodicité et la fin de son essai, pour monter
   * du Solo au Pro ou programmer la descente. `null` sans abonnement vivant.
   */
  abonnementVivant(tenantId: string): Promise<{ abonnementId: string; periodicite: PeriodicitePro; essaiFinLe: Date | null } | null>;
  /** La descente en Solo notée sur le Pro vivant (`PgAbonnementsOffreStore.noterDescenteSolo`, 0361). */
  noterDescenteSolo(tenantId: string, descente: boolean): Promise<unknown>;
  /** L'offre calculée de l'espace : une Entreprise ne paie pas le Pro, qui ne lui ajouterait rien (jaune 4 de la relecture). */
  offreDe(tenantId: string): Promise<Offre>;
  /**
   * La remise du numéro fourni (`STRIPE_COUPON_NUMERO_ESSAI`) à poser sur la session du Pro, quand l'abonnement du numéro
   * seul vivant est né pendant l'essai Pro sans carte de l'espace (2026-12-17) ; `null` sinon, ou sans remise configurée.
   */
  remiseNumero(tenantId: string): Promise<string | null>;
  /** L'essai sans carte (`ouvrirEssai`, `src/offres/essai.ts`) : `nouveau` quand CET appel l'a posé. */
  essai(tenantId: string, formule: FormulePayee): Promise<Issue<{ formule: FormulePayee; finLe: string | null; nouveau: boolean }>>;
  /**
   * La filière de l'espace (2026-10-22). Le Pro passe par l'API WhatsApp officielle : un espace de la filière application
   * n'y entre qu'en reliant son numéro en coexistence (plan 2026-10-24), qui le fait passer sur l'API. Requise : un câblage
   * qui l'oublierait ferait payer un Pro dont la console ne marcherait pas.
   */
  filiereDe(tenantId: string): Promise<Filiere | null>;
}

/**
 * D'où le paiement est ouvert : la page de l'offre de la console, ou Claude (`subscribe_pro`, spec offres v2), qui revient
 * sur la page publique « paiement reçu » : la personne de Claude Code n'a pas de session de console. Le portail d'un
 * espace déjà Pro revient toujours sur la page de l'offre.
 */
export type RetourPro = 'offre' | 'claude';

export const PRO_INDISPONIBLE = refus(503, 'la formule Pro n’est pas encore en vente', { code: 'pro_indisponible' });
export const SOLO_INDISPONIBLE = refus(503, 'la formule Solo n’est pas encore en vente', { code: 'solo_indisponible' });

const NOM_FORMULE: Readonly<Record<FormulePayee, string>> = { pro: 'Pro', solo: 'Solo' };

/** La récurrence que doit porter chaque prix chez Stripe. */
const RECURRENCE: Readonly<Record<PeriodicitePro, string>> = { mois: 'month', an: 'year' };

/**
 * Ouvre la session Checkout du Pro. `payeur` est l'utilisateur de la session, jamais une valeur du corps. 🔴 Le prix
 * configuré est relu chez Stripe AVANT tout et recoupé avec la grille : sinon rien n'est créé chez Stripe et le journal le
 * dit. Un espace déjà Pro reçoit l'adresse du portail (`portail: true`) : deux abonnements Pro vivants ne se paient pas.
 */
export async function ouvrirPro(
  d: DepsPro, tenantId: string, periodicite: PeriodicitePro, payeur: string, retour: RetourPro, formule: FormulePayee = 'pro',
): Promise<Ouverture> {
  const s = d.stripe;
  const nom = NOM_FORMULE[formule];
  const indisponible = formule === 'solo' ? SOLO_INDISPONIBLE : PRO_INDISPONIBLE;
  const prixId = formule === 'solo'
    ? (periodicite === 'mois' ? d.prixSoloMois : d.prixSoloAn)
    : (periodicite === 'mois' ? d.prixProMois : d.prixProAn);
  if (s === null || prixId === '') return indisponible;
  if (!(await d.payeurAutorise(payeur))) return indisponible;
  const vivante = await d.formuleVivante(tenantId);
  if (vivante === formule) {
    const portail = await ouvrirPortail(d, tenantId, 'offre', payeur);
    return portail.ok ? { ok: true, valeur: { url: portail.valeur.url, portail: true } } : portail;
  }
  const offre = await d.offreDe(tenantId);
  // 🔴 L'autre formule vivante : jamais un second paiement (l'index `abonnements_offre_un_vivant_par_espace` refuserait le
  // second abonnement, payé quand même). Le Solo monte au Pro sur le MÊME abonnement, tout de suite ; le Pro descend au Solo
  // par sa résiliation à l'échéance, puis un Solo créé sur sa carte (lot 1b, décision de Julien du 2026-12-16).
  if (vivante === 'solo' && offre === 'solo') return monterAuPro(d, s, tenantId, periodicite, retour);
  if (vivante === 'pro' && offre === 'pro') return programmerLaDescente(d, s, tenantId, periodicite, retour);
  // 🔴 Toute autre formule vivante (une Entreprise ou un Business qui garde un abonnement) : jamais un second paiement.
  if (vivante !== null) {
    return refus(409, `Votre espace a déjà un abonnement en formule ${NOM_FORMULE[vivante]} : la formule ${nom} ne s’y ajoute pas. `
      + 'Contactez le Support pour changer de formule.', { code: 'changement_de_formule' });
  }
  if (offre === 'entreprise') {
    return refus(409, `Votre espace est en offre Entreprise : la formule ${nom} ne lui ajouterait rien.`, { code: 'deja_entreprise' });
  }
  // Le Business (spec du 2026-10-27) est facturé par Messaging Me, hors Stripe : un Pro le ferait payer deux fois.
  if (offre === 'business') {
    return refus(409, `Votre espace est en offre Business : la formule ${nom} ne lui ajouterait rien.`, { code: 'deja_business' });
  }
  // Le même refus que l'essai (`refusFiliereApplication`) : il renvoie vers la coexistence.
  if ((await d.filiereDe(tenantId)) === 'application') return refusFiliereApplication(nom);
  const urlSucces = retour === 'claude' ? `${page(d, 'claude')}?produit=${formule}` : `${page(d, 'offre')}?${formule}=recu`;
  // 🔴 L'ESSAI SANS CARTE D'ABORD (2026-12-17) : un espace qui y a droit (jamais d'essai ni d'abonnement) ne paie pas, il
  // essaie, QUELLE QUE SOIT la console qui appelle. Une console d'avant, restée ouverte, promet « Essayer Pro 14 jours » et
  // appelle cette route : sans cette porte, Stripe prélèverait tout de suite. Elle reçoit l'adresse du retour, comme après
  // un paiement, sans page de Stripe. Un essai qui court déjà, ou déjà pris, laisse payer (`nouveau` faux, ou refus).
  // Seulement en Free : un essai EN ATTENTE du numéro (2026-12-18) fait déjà la formule, et « Payer » y veut payer, pas
  // changer l'essai de formule (`ouvrirEssai` le ferait).
  const essai = offre === 'base' ? await d.essai(tenantId, formule) : null;
  if (essai?.ok && essai.valeur.nouveau) {
    journaliser('info', 'essai_sans_carte_ouvert', { tenantId, formule, finLe: essai.valeur.finLe, retour });
    return { ok: true, valeur: { url: urlSucces, portail: false, essai: { finLe: essai.valeur.finLe } } };
  }
  try {
    const prix = await lirePrixStripe(s.transport, { cle: s.cle, prix: prixId });
    const attendu = PRIX_FORMULE_HT_CENTIMES[formule][periodicite];
    const recurrenceJuste = prix.recurrence?.intervalle === RECURRENCE[periodicite] && prix.recurrence.nombre === 1;
    if (prix.montantCentimes !== attendu || prix.devise !== 'eur' || !recurrenceJuste) {
      journaliser('error', 'stripe_prix_pro_incoherent', {
        tenantId, formule, periodicite, prix: prixId, attenduCentimes: attendu, luCentimes: prix.montantCentimes, devise: prix.devise,
        recurrence: prix.recurrence,
      });
      return refus(422, `La formule ${nom} est momentanément indisponible : son tarif est en cours de correction. Réessayez plus tard, ou contactez-nous.`,
        { code: 'prix_incoherent' });
    }
    // 🔴 Plus aucun essai chez Stripe (2026-12-17) : l'essai est gratuit, sans carte, chez nous (`src/offres/essai.ts`) ;
    // payer prélève tout de suite. Les essais Stripe ouverts avant finissent comme prévu, par le webhook. Le Pro payé par un
    // espace dont le numéro fourni est né pendant son essai Pro sans carte porte la remise de 3,50 € (`remiseNumero`) ; le
    // Solo jamais, il n'inclut pas le numéro.
    const remise = formule === 'pro' ? await d.remiseNumero(tenantId) : null;
    const session = await creerSessionAbonnement(s.transport, {
      cle: s.cle,
      tenantId,
      prix: prixId,
      customerId: await clientDeLEspace(d, s, tenantId),
      urlSucces,
      urlAbandon: retour === 'claude' ? `${page(d, 'claude')}?produit=${formule}&abonnement=abandon` : `${page(d, 'offre')}?${formule}=abandon`,
      idempotence: `${formule}-${tenantId}-${randomUUID()}`,
      produit: 'pro',
      periodicite,
      ...(formule === 'solo' ? { formule } : {}),
      ...(remise ? { remise } : {}),
    });
    return { ok: true, valeur: { url: session.url, portail: false } };
  } catch (err) {
    if (!(err instanceof StripeError)) throw err;
    return refusDeStripe(err, tenantId, 'pro');
  }
}

/**
 * Le portail de Stripe de l'espace (carte, factures, périodicité, résiliation), retour sur la page de l'offre. Stripe pas
 * câblé ou payeur refusé : le refus du Pro, jamais celui du numéro que rendrait `ouvrirPortail` (jaune 10 de la relecture).
 */
export async function ouvrirPortailPro(d: DepsPro, tenantId: string, payeur: string): Promise<Issue<{ url: string }>> {
  if (d.stripe === null || !(await d.payeurAutorise(payeur))) return PRO_INDISPONIBLE;
  return ouvrirPortail(d, tenantId, 'offre', payeur);
}

/**
 * 🔴 CHANGER DE FORMULE GARDE LA PÉRIODICITÉ DE L'ABONNEMENT (relecture du lot 12 de la parité) : un Solo annuel monte au Pro
 * annuel. Claude annonce le prix de la période qu'il demande ; une autre est donc refusée, sinon un « Pro mensuel » annoncé à
 * 49 € prélèverait un Pro annuel. La console, elle, ne demande pas de période pour ce geste, et ne passe pas ici.
 */
function refusDAutrePeriodicite(demandee: PeriodicitePro, vivante: PeriodicitePro, vers: FormulePayee, retour: RetourPro) {
  if (retour !== 'claude' || demandee === vivante) return null;
  const an = vivante === 'an';
  return refus(409, `L’abonnement en cours est ${an ? 'annuel' : 'mensuel'} : le passage en ${NOM_FORMULE[vers]} garde cette période, à `
    + `${PRIX_FORMULE_HT_CENTIMES[vers][vivante] / 100} € HT par ${an ? 'an' : 'mois'}. Rien n’a changé. Dites ce prix à la personne, puis `
    + `rappelez l’outil avec periodicite = ${vivante} si elle est d’accord.`, { code: 'periodicite_de_l_abonnement' });
}

type StripePro = NonNullable<DepsPro['stripe']>;
/** `essai` : rien n'a été ouvert chez Stripe, l'essai sans carte vient de commencer (`url` : la page du retour). */
type Ouverture = Issue<{ url: string; portail: boolean; essai?: { finLe: string | null }; montee?: { enAttente: boolean }; descenteLe?: string }>;

/**
 * MONTER DU SOLO AU PRO, TOUT DE SUITE (spec Solo, lot 1b, décision de Julien) : le prix de la ligne du Solo passe au prix
 * du Pro de la même périodicité, la différence facturée sur-le-champ au prorata. Le changement n'est APPLIQUÉ que si cette
 * facture est payée (`pending_if_incomplete`) : sinon rien ne change et son adresse est rendue. Le webhook lit le nouveau
 * prix, note la formule `pro` et fait le passage en Pro (le numéro fourni devient inclus). Aucun essai.
 */
async function monterAuPro(d: DepsPro, s: StripePro, tenantId: string, periodicite: PeriodicitePro, retour: RetourPro): Promise<Ouverture> {
  const a = await d.abonnementVivant(tenantId);
  if (a === null) return refus(409, 'Cet espace n’a pas d’abonnement en cours.', { code: 'aucun_abonnement' });
  const autre = refusDAutrePeriodicite(periodicite, a.periodicite, 'pro', retour);
  if (autre !== null) return autre;
  const prixPro = a.periodicite === 'mois' ? d.prixProMois : d.prixProAn;
  const prixSolo = a.periodicite === 'mois' ? d.prixSoloMois : d.prixSoloAn;
  if (prixPro === '') return PRO_INDISPONIBLE;
  try {
    const prix = await lirePrixStripe(s.transport, { cle: s.cle, prix: prixPro });
    const recurrenceJuste = prix.recurrence?.intervalle === RECURRENCE[a.periodicite] && prix.recurrence.nombre === 1;
    if (prix.montantCentimes !== PRIX_FORMULE_HT_CENTIMES.pro[a.periodicite] || prix.devise !== 'eur' || !recurrenceJuste) {
      journaliser('error', 'stripe_prix_pro_incoherent', { tenantId, formule: 'pro', periodicite: a.periodicite, prix: prixPro, montee: true });
      return refus(422, 'La formule Pro est momentanément indisponible : son tarif est en cours de correction. Réessayez plus tard, ou contactez-nous.',
        { code: 'prix_incoherent' });
    }
    const lu = await lireAbonnementStripe(s.transport, { cle: s.cle, abonnementId: a.abonnementId });
    const ligne = lu.lignes.find((l) => l.prix === prixSolo);
    if (!ligne) {
      journaliser('error', 'montee_solo_ligne_introuvable', { tenantId, abonnement: a.abonnementId, prix: lu.lignes.map((l) => l.prix) });
      return refus(409, 'Votre abonnement n’a pas pu être lu pour passer en Pro : contactez-nous, nous le faisons pour vous.', { code: 'montee_impossible' });
    }
    // Une fin posée hors de la console (`cancel_at` seul) : par nous au tableau de bord, ou par la personne sur la page de
    // Stripe, dont le portail écrit cette forme. Stripe ne dit pas qu'elle part avec la montée : rien n'est prélevé pour un Pro
    // qui s'arrêterait quand même, et le refus dit où la retirer.
    if (lu.finDatee) {
      journaliser('warn', 'montee_solo_fin_datee', { tenantId, abonnement: a.abonnementId, finPrevueLe: lu.finPrevueLe?.toISOString() ?? null });
      return refus(409, 'Votre abonnement a été résilié hors de la console : rien n’est prélevé. Retirez d’abord cette résiliation sur la page de Stripe, '
        + 'qu’ouvre « Changer de carte bancaire » sur la page Offre, ou contactez-nous, puis passez en Pro.', { code: 'fin_datee' });
    }
    // 🔴 Un Solo résilié qui passe en Pro CONTINUE (Julien, 2026-12-23) : sa résiliation part avec la montée, sinon il paierait
    // la différence pour un Pro arrêté à la date prévue. Le webhook, qui relit Stripe, efface la fin en base.
    const reprise = lu.finPrevueLe !== null;
    const r = await changerLigneAbonnement(s.transport, {
      cle: s.cle, abonnementId: a.abonnementId, ligne: { id: ligne.id, prix: prixPro }, quantite: 1, facturerMaintenant: true,
      metadonnees: { formule: 'pro' }, retirerLaFin: reprise, idempotence: `montee-${a.abonnementId}-${randomUUID()}`,
    });
    journaliser('info', 'montee_solo_pro', { tenantId, abonnement: a.abonnementId, enAttente: r.enAttente, reprise });
    const recu = retour === 'claude' ? `${page(d, 'claude')}?produit=pro` : `${page(d, 'offre')}?pro=recu`;
    // En attente sans adresse de facture : la page du retour dirait « paiement reçu », pour un paiement qui ne l'est pas.
    if (r.enAttente && r.urlFacture === null) {
      return refus(409, 'Le paiement de la différence attend, et Stripe n’a pas donné l’adresse de sa facture. Rien ne change d’ici là : '
        + 'réglez-la dans « Vos factures », sur la page Offre de la console.', { code: 'montee_en_attente' });
    }
    const url = r.enAttente && r.urlFacture ? r.urlFacture : recu;
    return { ok: true, valeur: { url, portail: false, montee: { enAttente: r.enAttente } } };
  } catch (err) {
    if (!(err instanceof StripeError)) throw err;
    return refusDeStripe(err, tenantId, 'pro');
  }
}

/**
 * PROGRAMMER LA DESCENTE DU PRO AU SOLO (lot 1b, décision de Julien du 2026-12-16) : la résiliation du Pro à l'échéance,
 * posée chez Stripe comme celle de la console, puis la marque `descente_solo` : quand le webhook verra la fin du Pro, il
 * créera le Solo sur sa carte (`creerSoloApresDescente`). Jusque-là, rien ne change. Retirer la résiliation retire la
 * descente. Refusée pendant l'essai : il n'y a pas de période payée à finir, résilier l'essai suffit.
 */
async function programmerLaDescente(d: DepsPro, s: StripePro, tenantId: string, periodicite: PeriodicitePro, retour: RetourPro): Promise<Ouverture> {
  const a = await d.abonnementVivant(tenantId);
  if (a === null) return refus(409, 'Cet espace n’a pas d’abonnement en cours.', { code: 'aucun_abonnement' });
  const autre = refusDAutrePeriodicite(periodicite, a.periodicite, 'solo', retour);
  if (autre !== null) return autre;
  if (a.essaiFinLe !== null && a.essaiFinLe.getTime() > Date.now()) {
    return refus(409, 'Votre formule Pro est en essai : résiliez l’essai, puis choisissez la formule Solo une fois revenu en Free.', { code: 'descente_pendant_essai' });
  }
  // La marque est posée AVANT la résiliation (jaune de la relecture du lot 1b) : une panne de base après Stripe laisserait
  // sinon un Pro résilié sans Solo à la fin. Retirée si Stripe refuse, reposée après (un webhook en vol, qui avait lu « pas
  // de fin », l'aurait effacée entre-temps).
  await d.noterDescenteSolo(tenantId, true);
  try {
    const { finPrevueLe, finDatee } = await changerFinAbonnement(s.transport, {
      cle: s.cle, abonnementId: a.abonnementId, resilier: true, idempotence: `descente-${a.abonnementId}-${randomUUID()}`,
    });
    if (finDatee || finPrevueLe === null) {
      await d.noterDescenteSolo(tenantId, false);
      return refus(409, 'Votre abonnement porte une fin posée par nous : contactez-nous pour passer en Solo.', { code: 'fin_datee' });
    }
    await d.noterDescenteSolo(tenantId, true);
    journaliser('info', 'descente_solo_programmee', { tenantId, abonnement: a.abonnementId, finPrevueLe: finPrevueLe.toISOString() });
    const url = retour === 'claude' ? `${page(d, 'claude')}?produit=solo&descente=programmee` : `${page(d, 'offre')}?descente=programmee`;
    return { ok: true, valeur: { url, portail: false, descenteLe: finPrevueLe.toISOString() } };
  } catch (err) {
    if (!(err instanceof StripeError)) throw err;
    await d.noterDescenteSolo(tenantId, false);
    return refusDeStripe(err, tenantId, 'pro');
  }
}
