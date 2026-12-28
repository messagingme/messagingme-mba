import { randomUUID } from 'node:crypto';
import {
  changerFinAbonnement, changerLigneAbonnement, creerSessionAbonnement, creerSessionChangementDePrix, lireAbonnementStripe, StripeError,
} from './client';
import { ecartDePrix } from './prix';
import { clientDeLEspace, ouvrirPortail, page, refusDeStripe, type DepsPortail } from './abonnement';
import type { FormulePayee, Offre } from '../offres/offres';
import { passagere } from './gestion-pro';
import { estDevise, prixLisible, TARIFS_HT, type Devise } from '../../web/lib/partage/devises';
import { refusFiliereApplication } from '../offres/essai';
import { journaliser } from '../lib/journal';
import { refus, type Issue, type Refus } from '../lib/issue';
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
 * espace déjà Pro revient toujours sur la page de l'offre. `oui` : le clic d'un administrateur sur la descente en Solo
 * qu'une IA a préparée (`changer_formule`, `src/mise-en-ligne/envois.ts`), et rien d'autre.
 */
export type RetourPro = 'offre' | 'claude' | 'oui';

export const PRO_INDISPONIBLE = refus(503, 'la formule Pro n’est pas encore en vente', { code: 'pro_indisponible' });
export const SOLO_INDISPONIBLE = refus(503, 'la formule Solo n’est pas encore en vente', { code: 'solo_indisponible' });
const INDISPONIBLE = { pro: PRO_INDISPONIBLE, solo: SOLO_INDISPONIBLE } as const;

/**
 * 🔴 AUCUN ACHAT DEPUIS UNE IA SANS LE PAIEMENT D'UN ADMINISTRATEUR OU SON CLIC (Julien, 2026-12-28). Demandé par une IA
 * (`claude`), passer de Solo à Pro rend la page de Stripe où la personne paie (`lienDeLaMontee`). La descente en Solo n'a rien à
 * payer, donc aucune page : jugée, elle est refusée ici avec ce code, l'outil la prépare, et seul le clic (`oui`) l'exécute.
 */
export const CHANGEMENT_AU_CLIC = 'changement_au_clic';
const AU_CLIC = refus(409, 'Passer en formule Solo attend le clic d’un administrateur dans la console.', { code: CHANGEMENT_AU_CLIC });

/**
 * L'issue d'une écriture que Stripe n'a pas confirmée, ou une lecture sans réponse : peut-être rien, peut-être tout. Le clic
 * reste à reprendre (`executerChangementDeFormule`), et la reprise relit Stripe avant d'écrire.
 */
export const ISSUES_A_REPRENDRE: ReadonlySet<string> = new Set(['paiement_muet', 'changement_incertain']);
/**
 * Combien de temps deux montées partagent leur clé d'idempotence. 🔴 Bornée : Stripe enregistre AUSSI ses erreurs (400, 500) et les
 * rejoue au moins 24 heures sous la même clé ; sans borne, une panne passée ou une carte ajoutée depuis rendrait la même erreur un
 * jour entier. Au-delà, le second débit est tenu par la relecture d'avant l'écriture (`deja_en_pro`).
 */
const TRANCHE_CLE_MONTEE_MS = 10 * 60_000;

export const NOM_FORMULE: Readonly<Record<FormulePayee, string>> = { pro: 'Pro', solo: 'Solo' };
const prixDe = (d: DepsPro, formule: FormulePayee, periodicite: PeriodicitePro): string => (formule === 'solo'
  ? (periodicite === 'mois' ? d.prixSoloMois : d.prixSoloAn)
  : (periodicite === 'mois' ? d.prixProMois : d.prixProAn));

/**
 * Où mène cette demande, sans rien écrire : le portail de la formule déjà vivante, un changement de formule sur le MÊME
 * abonnement, ou un paiement. Un refus sinon, le même pour la page Offre, une IA qui prépare et le clic.
 */
type Aiguillage = { geste: 'portail' } | { geste: 'changement'; changement: Changement } | { geste: 'paiement'; offre: Offre };

async function aiguiller(
  d: DepsPro, s: StripePro, tenantId: string, periodicite: PeriodicitePro, retour: RetourPro, formule: FormulePayee,
): Promise<Issue<Aiguillage>> {
  const nom = NOM_FORMULE[formule];
  const vivante = await d.formuleVivante(tenantId);
  if (vivante === formule) return { ok: true, valeur: { geste: 'portail' } };
  const offre = await d.offreDe(tenantId);
  // 🔴 L'autre formule vivante : jamais un second paiement (l'index `abonnements_offre_un_vivant_par_espace` refuserait le
  // second abonnement, payé quand même). Le Solo monte au Pro sur le MÊME abonnement, tout de suite ; le Pro descend au Solo
  // par sa résiliation à l'échéance, puis un Solo créé sur sa carte (lot 1b, décision de Julien du 2026-12-16).
  if (vivante !== null && vivante === offre) {
    const c = await jugerLeChangement(d, s, tenantId, periodicite, retour, formule);
    return c.ok ? { ok: true, valeur: { geste: 'changement', changement: c.valeur } } : c;
  }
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
  return { ok: true, valeur: { geste: 'paiement', offre } };
}

/** Un clic ne fait QUE changer la formule d'un abonnement qui court : il n'ouvre ni portail, ni essai, ni page de paiement. */
const plusRienAChanger = (geste: 'portail' | 'paiement', formule: FormulePayee): Refus => (geste === 'portail'
  ? refus(409, `Votre espace est déjà en formule ${NOM_FORMULE[formule]}.`, { code: 'deja_dans_la_formule' })
  : refus(409, 'Cet espace n’a plus d’abonnement en cours dont changer la formule.', { code: 'aucun_abonnement' }));

/** Ce que la page du clic dit de la descente : le prix du Solo, relu chez Stripe, dans la devise de l'abonnement. */
export interface DescenteJugee { devise: Devise; prixHtCentimes: number }

/**
 * CE QUE LA DESCENTE EN SOLO FERAIT, relu à la préparation et au clic, sans rien écrire ni ouvrir. 🔴 Les refus sont ceux de
 * l'exécution (`aiguiller`) : personne ne clique pour apprendre que c'était impossible. Le payeur, lui, se juge à l'appel de
 * l'outil, puis à l'exécution.
 */
export async function jugerDescente(d: DepsPro, tenantId: string, periodicite: PeriodicitePro): Promise<Issue<DescenteJugee>> {
  if (d.stripe === null || prixDe(d, 'solo', periodicite) === '') return SOLO_INDISPONIBLE;
  const a = await aiguiller(d, d.stripe, tenantId, periodicite, 'oui', 'solo');
  if (!a.ok) return a;
  if (a.valeur.geste !== 'changement') return plusRienAChanger(a.valeur.geste, 'solo');
  const { devise, periodicite: vivante } = a.valeur.changement;
  return { ok: true, valeur: { devise, prixHtCentimes: TARIFS_HT[devise].solo[vivante] } };
}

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
  const prixId = prixDe(d, formule, periodicite);
  if (s === null || prixId === '') return INDISPONIBLE[formule];
  if (!(await d.payeurAutorise(payeur))) return INDISPONIBLE[formule];
  const a = await aiguiller(d, s, tenantId, periodicite, retour, formule);
  if (!a.ok) return a;
  if (a.valeur.geste === 'changement') {
    const c = a.valeur.changement;
    // 🔴 Seul le bouton de la page Offre débite la carte sans page de Stripe : une IA rend la page où payer.
    if (c.vers === 'pro') return retour === 'offre' ? monterAuPro(d, s, tenantId, c) : lienDeLaMontee(d, s, tenantId, c);
    return retour === 'claude' ? AU_CLIC : programmerLaDescente(d, s, tenantId, c, retour);
  }
  if (retour === 'oui') return plusRienAChanger(a.valeur.geste, formule);
  if (a.valeur.geste === 'portail') {
    const portail = await ouvrirPortail(d, tenantId, 'offre', payeur);
    return portail.ok ? { ok: true, valeur: { url: portail.valeur.url, portail: true } } : portail;
  }
  const urlSucces = retour === 'claude' ? payeDepuisUneIa(d, formule) : `${page(d, 'offre')}?${formule}=recu`;
  // 🔴 L'ESSAI SANS CARTE D'ABORD (2026-12-17) : un espace qui y a droit (jamais d'essai ni d'abonnement) ne paie pas, il
  // essaie, QUELLE QUE SOIT la console qui appelle. Une console d'avant, restée ouverte, promet « Essayer Pro 14 jours » et
  // appelle cette route : sans cette porte, Stripe prélèverait tout de suite. Elle reçoit l'adresse du retour, comme après
  // un paiement, sans page de Stripe. Un essai qui court déjà, ou déjà pris, laisse payer (`nouveau` faux, ou refus).
  // Seulement en Free : un essai EN ATTENTE du numéro (2026-12-18) fait déjà la formule, et « Payer » y veut payer, pas
  // changer l'essai de formule (`ouvrirEssai` le ferait).
  const essai = a.valeur.offre === 'base' ? await d.essai(tenantId, formule) : null;
  if (essai?.ok && essai.valeur.nouveau) {
    journaliser('info', 'essai_sans_carte_ouvert', { tenantId, formule, finLe: essai.valeur.finLe, retour });
    return { ok: true, valeur: { url: urlSucces, portail: false, essai: { finLe: essai.valeur.finLe } } };
  }
  try {
    const devise = await d.deviseDe(tenantId);
    const ecart = await ecartDePrix(s, { prix: prixId, article: formule, periodicite, devise });
    if (ecart !== null) {
      journaliser('error', 'stripe_prix_pro_incoherent', { tenantId, formule, periodicite, ...ecart });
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
      devise,
      customerId: await clientDeLEspace(d, s, tenantId),
      urlSucces,
      urlAbandon: retour === 'claude' ? abandonDepuisUneIa(d, formule) : `${page(d, 'offre')}?${formule}=abandon`,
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
 * annuel. Claude annonce le prix de la période qu'il demande, et le clic vaut pour celui qu'il a montré ; une autre est donc
 * refusée, sinon un « Pro mensuel » annoncé à 49 € prélèverait un Pro annuel. La console, elle, ne demande pas de période pour
 * ce geste, et ne passe pas ici. La suite, dite à l'IA qui prépare, n'est pas pour l'administrateur qui clique.
 */
function refusDAutrePeriodicite(demandee: PeriodicitePro, vivante: PeriodicitePro, vers: FormulePayee, retour: RetourPro, devise: Devise) {
  if (retour === 'offre' || demandee === vivante) return null;
  const an = vivante === 'an';
  return refus(409, `L’abonnement en cours est ${an ? 'annuel' : 'mensuel'} : le passage en ${NOM_FORMULE[vers]} garde cette période, à `
    + `${prixLisible(TARIFS_HT[devise][vers][vivante], devise, 'fr')} HT par ${an ? 'an' : 'mois'}. Rien n’a changé.`
    + (retour === 'claude' ? ` Dites ce prix à la personne, puis rappelez l’outil avec periodicite = ${vivante} si elle est d’accord.` : ''),
  { code: 'periodicite_de_l_abonnement' });
}

type StripePro = NonNullable<DepsPro['stripe']>;
/**
 * `essai` : rien n'a été ouvert chez Stripe, l'essai sans carte vient de commencer (`url` : la page du retour). `monteeAPayer` :
 * une IA fait passer un Solo en Pro (`lienDeLaMontee`), `url` est la page de Stripe où payer la différence, ou la page Offre.
 */
type Ouverture = Issue<{
  url: string; portail: boolean; essai?: { finLe: string | null }; montee?: { enAttente: boolean }; descenteLe?: string;
  monteeAPayer?: 'stripe' | 'page_offre';
}>;

/** Les deux retours d'un paiement demandé à une IA : la page publique « paiement reçu », et la même qui dit l'abandon. */
const payeDepuisUneIa = (d: DepsPro, formule: FormulePayee): string => `${page(d, 'claude')}?produit=${formule}`;
const abandonDepuisUneIa = (d: DepsPro, formule: FormulePayee): string => `${payeDepuisUneIa(d, formule)}&abonnement=abandon`;

/** Un changement de formule jugé possible : l'abonnement, sa période et sa devise, et ce que la montée écrit chez Stripe. */
type Changement = { abonnementId: string; periodicite: PeriodicitePro; devise: Devise } & (
  | { vers: 'solo' }
  /** `ligne` : celle du Solo ; `derniereFacture` : l'état de départ (`monterAuPro`) ; `reprise` : une résiliation à retirer. */
  | { vers: 'pro'; ligne: string; derniereFacture: string | null; reprise: boolean });

/**
 * Une fin posée hors de la console (`cancel_at` seul) : par nous au tableau de bord, ou par la personne sur la page de Stripe,
 * dont le portail écrit cette forme. Stripe ne dit pas qu'elle part avec le changement de formule : rien n'est prélevé pour un
 * abonnement qui s'arrêterait quand même, et le refus dit où la retirer.
 */
const finDatee = (vers: FormulePayee): Refus => refus(409,
  'Votre abonnement a été résilié hors de la console : rien n’est prélevé. Retirez d’abord cette résiliation sur la page de Stripe, '
  + `qu’ouvre « Changer de carte bancaire » sur la page Offre, ou contactez-nous, puis passez en ${NOM_FORMULE[vers]}.`, { code: 'fin_datee' });

/**
 * LE CHANGEMENT DE FORMULE JUGÉ, en lecture seule : la période, l'essai, le prix de la grille, la ligne et la fin relus chez
 * Stripe. ⚠️ La page Offre programme la descente sans relire Stripe : elle montre déjà la fin prévue, et l'abonnement est relu
 * à l'échéance (`creerSoloApresDescente`). Préparée par une IA et cliquée, la descente relit tout, comme la montée.
 */
async function jugerLeChangement(
  d: DepsPro, s: StripePro, tenantId: string, periodicite: PeriodicitePro, retour: RetourPro, vers: FormulePayee,
): Promise<Issue<Changement>> {
  const a = await d.abonnementVivant(tenantId);
  if (a === null) return refus(409, 'Cet espace n’a pas d’abonnement en cours.', { code: 'aucun_abonnement' });
  const deviseDeLEspace = await d.deviseDe(tenantId);
  const autre = refusDAutrePeriodicite(periodicite, a.periodicite, vers, retour, deviseDeLEspace);
  if (autre !== null) return autre;
  if (vers === 'solo' && a.essaiFinLe !== null && a.essaiFinLe.getTime() > Date.now()) {
    return refus(409, 'Votre formule Pro est en essai : résiliez l’essai, puis choisissez la formule Solo une fois revenu en Free.', { code: 'descente_pendant_essai' });
  }
  const prix = prixDe(d, vers, a.periodicite);
  if (prix === '') return INDISPONIBLE[vers];
  const base = { abonnementId: a.abonnementId, periodicite: a.periodicite };
  if (vers === 'solo' && retour === 'offre') return { ok: true, valeur: { ...base, devise: deviseDeLEspace, vers } };
  try {
    const lu = await lireAbonnementStripe(s.transport, { cle: s.cle, abonnementId: a.abonnementId });
    const ecart = await ecartDePrix(s, { prix, article: vers, periodicite: a.periodicite, devise: lu.devise });
    if (ecart !== null || !estDevise(lu.devise)) {
      journaliser('error', 'stripe_prix_pro_incoherent', { tenantId, formule: vers, periodicite: a.periodicite, changement: true, ...ecart });
      return refus(422, `La formule ${NOM_FORMULE[vers]} est momentanément indisponible : son tarif est en cours de correction. Réessayez plus tard, ou contactez-nous.`,
        { code: 'prix_incoherent' });
    }
    if (vers === 'solo') return lu.finDatee ? finDatee(vers) : { ok: true, valeur: { ...base, devise: lu.devise, vers } };
    // Déjà monté chez Stripe : payé, le webhook va l'écrire ; sinon sa facture attend, et le Pro ne s'ouvre pas avant.
    if (lu.lignes.some((l) => l.prix === prix)) {
      return lu.statut === 'active'
        ? refus(409, 'Votre passage en formule Pro est déjà payé : elle s’ouvre dans un instant.', { code: 'deja_en_pro' })
        : refus(409, 'Votre passage en formule Pro attend son paiement : réglez sa facture dans « Vos factures », sur la page Offre de la '
          + 'console, la formule Pro suivra.', { code: 'montee_en_attente' });
    }
    const ligne = lu.lignes.find((l) => l.prix === prixDe(d, 'solo', a.periodicite));
    if (!ligne) {
      journaliser('error', 'montee_solo_ligne_introuvable', { tenantId, abonnement: a.abonnementId, prix: lu.lignes.map((l) => l.prix) });
      return refus(409, 'Votre abonnement n’a pas pu être lu pour passer en Pro : contactez-nous, nous le faisons pour vous.', { code: 'montee_impossible' });
    }
    if (lu.finDatee) {
      journaliser('warn', 'montee_solo_fin_datee', { tenantId, abonnement: a.abonnementId, finPrevueLe: lu.finPrevueLe?.toISOString() ?? null });
      return finDatee(vers);
    }
    return { ok: true, valeur: { ...base, devise: lu.devise, vers, ligne: ligne.id, derniereFacture: lu.derniereFacture, reprise: lu.finPrevueLe !== null } };
  } catch (err) {
    if (!(err instanceof StripeError)) throw err;
    const r = refusDeStripe(err, tenantId, 'pro');
    // Rien n'est parti : 503, et le bouton du clic reste valable (`accepter`).
    return retour !== 'offre' && passagere(err) ? refus(503, 'Notre prestataire de paiement n’a pas répondu', { code: 'paiement_muet' }) : r;
  }
}

/**
 * L'échec d'une écriture chez Stripe, dit à qui a cliqué. 🔴 Un refus net ne change rien, et la phrase le dit. Sans réponse
 * lisible (réseau, 5xx, un 200 hors schéma), l'issue est inconnue : ni « c'est fait », ni « rien n'a changé ».
 */
function echecDuClic(err: StripeError, tenantId: string): Refus {
  // Pour son journal : le message de Stripe parle de notre compte, il ne se montre pas.
  refusDeStripe(err, tenantId, 'pro');
  if (passagere(err) || err.status === 200) {
    return refus(503, 'Notre prestataire de paiement n’a pas confirmé le changement de formule.', { code: 'changement_incertain' });
  }
  return refus(422, 'Le passage en formule Solo n’a pas pu être programmé : votre formule Pro ne change pas. Réessayez dans un instant ; si cela persiste, contactez-nous.', { code: 'descente_impossible' });
}

/**
 * MONTER DU SOLO AU PRO DEPUIS UNE IA (Julien, 2026-12-28) : la page de Stripe qui montre la différence au prorata et l'encaisse,
 * sur l'abonnement en cours. Rien n'est débité ici, et le webhook n'ouvre le Pro qu'une fois payé (`traitement-abonnements.ts`).
 * 🔴 Quand Stripe ne l'ouvre pas (un refus, un droit qui manque à la clé, un abonnement de plusieurs lignes), la page Offre, dont
 * le bouton fait ce passage : jamais une impasse. Un abonnement résilié y va d'office : la page de Stripe ferait payer un Pro qui
 * s'arrêterait quand même, la page Offre retire la résiliation (`reprise`).
 */
async function lienDeLaMontee(d: DepsPro, s: StripePro, tenantId: string, c: Extract<Changement, { vers: 'pro' }>): Promise<Ouverture> {
  const pageOffre: Ouverture = { ok: true, valeur: { url: page(d, 'offre'), portail: false, monteeAPayer: 'page_offre' } };
  const customerId = await d.clients.clientDe(tenantId, s.livemode);
  if (c.reprise || customerId === null) return pageOffre;
  try {
    const { url } = await creerSessionChangementDePrix(s.transport, {
      cle: s.cle, customerId, abonnementId: c.abonnementId, ligne: { id: c.ligne, prix: prixDe(d, 'pro', c.periodicite) },
      urlSucces: payeDepuisUneIa(d, 'pro'), urlAbandon: abandonDepuisUneIa(d, 'pro'),
    });
    return { ok: true, valeur: { url, portail: false, monteeAPayer: 'stripe' } };
  } catch (err) {
    if (!(err instanceof StripeError)) throw err;
    refusDeStripe(err, tenantId, 'montee_portail');
    return pageOffre;
  }
}

/**
 * MONTER DU SOLO AU PRO, TOUT DE SUITE (spec Solo, lot 1b, décision de Julien) : le prix de la ligne du Solo passe au prix
 * du Pro de la même périodicité, la différence facturée sur-le-champ au prorata. Le changement n'est APPLIQUÉ que si cette
 * facture est payée (`pending_if_incomplete`) : sinon rien ne change et son adresse est rendue. Le webhook lit le nouveau
 * prix, note la formule `pro` et fait le passage en Pro (le numéro fourni devient inclus). Aucun essai.
 */
async function monterAuPro(
  d: DepsPro, s: StripePro, tenantId: string, c: Extract<Changement, { vers: 'pro' }>,
): Promise<Ouverture> {
  try {
    // 🔴 Un Solo résilié qui passe en Pro CONTINUE (Julien, 2026-12-23) : sa résiliation part avec la montée (`reprise`), sinon
    // il paierait la différence pour un Pro arrêté à la date prévue. Le webhook, qui relit Stripe, efface la fin en base.
    const r = await changerLigneAbonnement(s.transport, {
      cle: s.cle, abonnementId: c.abonnementId, ligne: { id: c.ligne, prix: prixDe(d, 'pro', c.periodicite) }, quantite: 1, facturerMaintenant: true,
      metadonnees: { formule: 'pro' }, retirerLaFin: c.reprise,
      // 🔴 UN SEUL DÉBIT : la clé dit l'état de départ (la dernière facture), comme les sièges. Un double clic, deux
      // administrateurs, ou une reprise après une réponse perdue rejouent la même réponse.
      // Une fois la différence facturée, la dernière facture a changé, et avec elle la clé d'une nouvelle tentative ; une erreur ne
      // crée pas de facture, d'où la tranche de temps.
      idempotence: `montee-${c.abonnementId}-${c.derniereFacture ?? 'aucune'}${c.reprise ? '-reprise' : ''}-${Math.floor(Date.now() / TRANCHE_CLE_MONTEE_MS)}`,
    });
    journaliser('info', 'montee_solo_pro', { tenantId, abonnement: c.abonnementId, enAttente: r.enAttente, reprise: c.reprise });
    // En attente sans adresse de facture : la page du retour dirait « paiement reçu », pour un paiement qui ne l'est pas.
    if (r.enAttente && r.urlFacture === null) {
      return refus(409, 'Le paiement de la différence attend, et Stripe n’a pas donné l’adresse de sa facture. Rien ne change d’ici là : '
        + 'réglez-la dans « Vos factures », sur la page Offre de la console.', { code: 'montee_en_attente' });
    }
    const url = r.enAttente && r.urlFacture ? r.urlFacture : `${page(d, 'offre')}?pro=recu`;
    return { ok: true, valeur: { url, portail: false, montee: { enAttente: r.enAttente } } };
  } catch (err) {
    if (!(err instanceof StripeError)) throw err;
    if (err.code === 'idempotency_key_in_use') {
      return refus(409, 'Votre passage en formule Pro est déjà en cours : regardez la page Offre dans quelques secondes.', { code: 'montee_en_cours' });
    }
    return refusDeStripe(err, tenantId, 'pro');
  }
}

/**
 * PROGRAMMER LA DESCENTE DU PRO AU SOLO (lot 1b, décision de Julien du 2026-12-16) : la résiliation du Pro à l'échéance,
 * posée chez Stripe comme celle de la console, puis la marque `descente_solo` : quand le webhook verra la fin du Pro, il
 * créera le Solo sur sa carte (`creerSoloApresDescente`). Jusque-là, rien ne change. Retirer la résiliation retire la
 * descente. Refusée pendant l'essai : il n'y a pas de période payée à finir, résilier l'essai suffit.
 */
async function programmerLaDescente(
  d: DepsPro, s: StripePro, tenantId: string, c: Extract<Changement, { vers: 'solo' }>, retour: 'offre' | 'oui',
): Promise<Ouverture> {
  // La marque est posée AVANT la résiliation (jaune de la relecture du lot 1b) : une panne de base après Stripe laisserait
  // sinon un Pro résilié sans Solo à la fin. Retirée si Stripe refuse, reposée après (un webhook en vol, qui avait lu « pas
  // de fin », l'aurait effacée entre-temps).
  await d.noterDescenteSolo(tenantId, true);
  try {
    const { finPrevueLe, finDatee: datee } = await changerFinAbonnement(s.transport, {
      cle: s.cle, abonnementId: c.abonnementId, resilier: true, idempotence: `descente-${c.abonnementId}-${randomUUID()}`,
    });
    if (datee || finPrevueLe === null) {
      await d.noterDescenteSolo(tenantId, false);
      return finDatee('solo');
    }
    await d.noterDescenteSolo(tenantId, true);
    journaliser('info', 'descente_solo_programmee', { tenantId, abonnement: c.abonnementId, finPrevueLe: finPrevueLe.toISOString() });
    return { ok: true, valeur: { url: `${page(d, 'offre')}?descente=programmee`, portail: false, descenteLe: finPrevueLe.toISOString() } };
  } catch (err) {
    if (!(err instanceof StripeError)) throw err;
    await d.noterDescenteSolo(tenantId, false);
    return retour === 'oui' ? echecDuClic(err, tenantId) : refusDeStripe(err, tenantId, 'pro');
  }
}
