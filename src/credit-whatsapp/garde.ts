import { paysDuNumero } from '../crm/phone';
import { messagingTarget } from '../meta/types';
import { journaliser } from '../lib/journal';
import { normaliserCategorie, prixMessage, type CategorieMeta, type GrilleMeta } from './grille';
import type { IssueProvision, ProvisionDemandee } from './credit';
import type { LigneCredit } from './lignes.pg';
import type { PlacesOption } from './places';
import { CreditWhatsappRefus } from './refus';
import { fenetreOuverte, franchitLeSeuil, moisDeParis, restantDuMois, type BudgetMeta } from '../budget-meta/budget';
import type { PgBudgetMetaStore } from '../budget-meta/budget.pg';
import type { AlertesBudgetMeta } from '../budget-meta/alertes';

/**
 * LA GARDE DU CRÉDIT WHATSAPP (plan du Crédit WhatsApp, tâche 4), posée par la fabrique d'envoi
 * (`MetaClientFactory.clientForTenant`) autour de CHAQUE méthode `send*` du client Meta : le seul point de passage de
 * tous les envois, dans l'API comme dans le worker. Un numéro qui n'est ni sur la ligne ni dans un espace à budget ne
 * coûte que deux lectures ; aucun autre calcul, aucun appel à Meta.
 *
 * Sur un numéro de la ligne, AVANT l'appel à Meta : le prix du message (`prixMessage`, la grille de Meta en vigueur et
 * la commission), zéro pour un message de service encore dans la franchise du numéro, puis la provision atomique. Un
 * solde qui ne couvre pas le message lève `CreditWhatsappRefus('solde')`, une ligne arrêtée ou un message impossible à
 * chiffrer `CreditWhatsappRefus('ligne_inactive')`, et rien ne part. Après l'appel : le wamid rattaché, ou la provision
 * rendue sur un refus net de Meta (un doute la garde : la régularisation tranche).
 *
 * LE RÉGIME BUDGET (plan docs/superpowers/plans/2026-12-15-budget-messages-meta.md, lot 2) : un numéro qui n'est pas sur
 * la ligne, dans un espace qui a fixé un budget mensuel des messages WhatsApp, réserve chaque message au prix de la grille
 * SANS commission (Meta facture la carte du client, rien ne passe par nous) sur le compteur du mois de Paris, et lève
 * `CreditWhatsappRefus('budget')` quand le budget ne le couvre pas. L'open bar de l'Entreprise n'y est jamais lue. Le
 * jeton d'une réservation commence par `b:` : `apres` et `surEchec` aiguillent dessus.
 *
 * LA FENÊTRE GRATUITE, dans les deux régimes : un utilitaire envoyé à un contact dont la fenêtre de service est ouverte
 * (marge comprise, `fenetreOuverte`) n'est pas facturé par Meta. Sur la ligne, il part sans provision, même à solde nul
 * (seule exception à « tout s'arrête à zéro », qui vaut toujours pour les réponses de la franchise) ; dans le régime
 * budget, il se réserve à 0 €, ce qui passe toujours.
 */

/** La franchise de Meta : 1 000 messages de service livrés par numéro et par mois, sans report. */
export const FRANCHISE_SERVICE_PAR_NUMERO = 1000;

/** Ce que la fabrique sait d'un envoi au moment de le garder. */
export type NatureEnvoi =
  | { type: 'libre' }
  | { type: 'marketing' }
  | { type: 'modele'; name: string; language: string };

export interface EnvoiAGarder {
  tenantId: string;
  phoneNumberId: string;
  /** Le destinataire tel que l'envoi le reçoit : numéro (avec ou sans « + ») ou identifiant Meta. */
  destinataire: string;
  nature: NatureEnvoi;
}

export interface GardeCreditWhatsapp {
  /**
   * `provisionId: null` : rien à faire après l'envoi (un numéro ni sur la ligne ni dans un espace à budget, un utilitaire
   * gratuit sur la ligne, un budget retiré à l'instant). Un jeton `b:` est une réservation du budget. Lève `CreditWhatsappRefus`.
   */
  avant(e: EnvoiAGarder): Promise<{ provisionId: string | null }>;
  apres(provisionId: string, wamid: string): Promise<void>;
  /** `net` : Meta (ou une garde avant lui) a refusé, rien n'est parti ; sinon un doute, la provision reste. */
  surEchec(provisionId: string, net: boolean): Promise<void>;
  /**
   * Le refus certain AVANT tout effet (ligne arrêtée, aucune grille, solde nul hors Entreprise), `null` sinon. Un parcours
   * qui enverra par WhatsApp le lit avant ses effets (`MetaClientFactory.verifierAvantEffets`), pour qu'un e-mail ou un
   * appel d'API placés avant un modèle ne partent pas à sec. Un solde positif mais sous le prix du message passe ici et
   * sera refusé à l'envoi.
   */
  refusAvantEffets(tenantId: string, phoneNumberId: string): Promise<CreditWhatsappRefus | null>;
  /**
   * Le refus certain d'UN message, chiffré comme sa provision (pays du destinataire, catégorie, franchise de service) et
   * comparé au solde, sans rien provisionner, `null` sinon. `POST /v1/sends` le lit avant de créer un envoi : un solde
   * qui ne couvre même pas son premier message est refusé tout de suite, au lieu d'une campagne créée puis mise en pause.
   */
  refusPourMessage(tenantId: string, phoneNumberId: string, destinataire: string, categorie: CategorieMeta | null): Promise<CreditWhatsappRefus | null>;
  /**
   * Le Crédit WhatsApp bloque-t-il ce numéro AVANT tout effet ? La même lecture que `refusAvantEffets`. Le démarreur du
   * répondeur et le tour d'un agent le demandent avant d'appeler un modèle : une réponse qui ne partirait pas ne se paie
   * pas.
   */
  bloque(tenantId: string, phoneNumberId: string): Promise<boolean>;
}

export interface ConditionsCredit {
  /**
   * Illimité : toute Entreprise, lue sur l'offre seule (décision du 2026-11-02). Jamais de refus pour le solde, qui ne
   * bouge pas ; chaque message est compté pour la facture du mois.
   */
  openBar: boolean;
  commissionPct: number;
}

export interface DepsGardeCredit {
  lignes: { ligneDuNumero(phoneNumberId: string): Promise<LigneCredit | null> };
  /**
   * Les places de l'option (lot 4a, une place = un numéro) : un numéro d'une ligne `'option'` au-delà des places payées de
   * l'espace est refusé. Ni une Entreprise (illimitée) ni une ligne posée par `/ops` n'y passent.
   */
  places: PlacesOption;
  grille(): Promise<GrilleMeta | null>;
  conditions(tenantId: string): Promise<ConditionsCredit>;
  /** La catégorie d'un modèle, lue chez Meta (`creerLecteurCategorie`) ; `null` si illisible. */
  categorieDuModele(tenantId: string, name: string, language: string): Promise<CategorieMeta | null>;
  credit: {
    provisionner(p: ProvisionDemandee): Promise<IssueProvision>;
    rattacher(provisionId: string, wamid: string): Promise<void>;
    rendre(provisionId: string): Promise<void>;
    serviceDuMois(phoneNumberId: string, mois: string, plafond: number): Promise<number>;
    solde(tenantId: string): Promise<number>;
  };
  /**
   * Les e-mails aux admins (`creerAlertesCreditWhatsapp`, plan du Crédit WhatsApp, tâche 11) : le débit qui fait passer le
   * solde sous 10 €, et un refus faute de solde. Jamais attendus par l'envoi, jamais pour une Entreprise, illimitée (rien
   * n'y est acheté).
   * 🔴 Requises : oubliées par un câblage, un client découvrirait que ses messages ne partent plus sans en avoir été averti.
   */
  alertes: {
    surDebit(tenantId: string, avantMicroEur: number, apresMicroEur: number): Promise<void>;
    surEpuise(tenantId: string): Promise<void>;
  };
  /**
   * Le budget mensuel des messages WhatsApp (plan docs/superpowers/plans/2026-12-15-budget-messages-meta.md, lot 2) : le
   * régime d'un numéro qui n'est pas sur la ligne, dans un espace qui a un budget. 🔴 Requis : oublié par un câblage, un
   * client qui a borné sa facture Meta la verrait dépasser sans que rien ne le dise.
   */
  budget: Pick<PgBudgetMetaStore, 'lire' | 'reserver' | 'rattacher' | 'rendre' | 'serviceDuMois'>;
  /**
   * Le dernier message entrant WhatsApp du contact (`null` sans aucun, ou pour un identifiant Meta sans numéro) : un
   * utilitaire envoyé dans la fenêtre de service de Meta n'est pas facturé (`fenetreOuverte`, marge comprise).
   */
  dernierEntrant(tenantId: string, destinataire: string): Promise<Date | null>;
  /**
   * Les e-mails du budget aux admins (`creerAlertesBudgetMeta`) : 80 % atteints, puis un message refusé, une fois par mois
   * et par montant de budget. Jamais attendus par l'envoi. Requises.
   */
  alertesBudget: AlertesBudgetMeta;
  maintenant?: () => Date;
}

/**
 * Le pays du destinataire. Un identifiant Meta sans numéro (BSUID) porte en préfixe le code ISO du pays de la personne
 * (« US.13491208655302741918 », « FR.ENT.… »), et Meta dit que sa facturation ne change pas : c'est ce pays qui est
 * facturé (page « Business-scoped user IDs » de Meta, relue le 2026-11-03). Sans préfixe lisible : `null`, provisionné au
 * plus cher.
 */
export function paysDuDestinataire(destinataire: string): string | null {
  const cible = messagingTarget(destinataire);
  if ('to' in cible) return paysDuNumero(destinataire);
  return /^([A-Z]{2})\./.exec(cible.recipient)?.[1] ?? null;
}

export function creerGardeCreditWhatsapp(d: DepsGardeCredit): GardeCreditWhatsapp {
  const maintenant = d.maintenant ?? (() => new Date());
  // Une alerte ne retarde ni ne fait échouer un envoi : lancée, jamais attendue, son échec avalé (elle journalise déjà).
  const signalerEpuise = (tenantId: string): void => { d.alertes.surEpuise(tenantId).catch(() => undefined); };
  /**
   * Un numéro d'une ligne `'option'` tient-il dans les places payées (une place = un numéro, décision du 2026-11-03) ?
   * Une ligne posée par `/ops` ne compte pas de places : vrai.
   */
  const dansLesPlaces = async (tenantId: string, phoneNumberId: string, ligne: LigneCredit): Promise<boolean> => {
    if (ligne.origine !== 'option' || (await d.places.couvre(tenantId, phoneNumberId))) return true;
    journaliser('warn', 'credit_whatsapp_place_manquante', { tenantId, phoneNumberId });
    return false;
  };
  // Une fonction locale, pas `this` : `bloque` reste juste même appelée détachée de la garde.
  const refusAvantEffets = async (tenantId: string, phoneNumberId: string): Promise<CreditWhatsappRefus | null> => {
    const ligne = await d.lignes.ligneDuNumero(phoneNumberId);
    if (ligne === null) return null;
    if (ligne.tenantId !== tenantId || ligne.arreteeLe !== null) return new CreditWhatsappRefus('ligne_inactive');
    if ((await d.grille()) === null) return new CreditWhatsappRefus('ligne_inactive');
    const { openBar } = await d.conditions(tenantId);
    if (!openBar && !(await dansLesPlaces(tenantId, phoneNumberId, ligne))) return new CreditWhatsappRefus('ligne_inactive', null, null, 'place_manquante');
    if (openBar) return null;
    const solde = await d.credit.solde(tenantId);
    if (solde > 0) return null;
    signalerEpuise(tenantId);
    // Le prix du prochain message n'est pas connu ici : il manque au moins de quoi rendre le solde positif. Le prix d'un
    // micro-euro fait écrire la pause d'une campagne seulement si le solde est ENCORE nul (`pauserCampagneCredit`) : un
    // achat arrivé entre ce refus et la pause a déjà levé les pauses de l'espace, et la sienne ne serait levée par personne.
    return new CreditWhatsappRefus('solde', 1 - solde, 1);
  };
  /**
   * Ce que coûtera un message d'un numéro de la ligne : le refus de la ligne, de la grille ou d'un tarif absent, sinon sa
   * catégorie, le pays de son destinataire et son prix, zéro dans la franchise de service. La catégorie n'est lue qu'après
   * les refus de la ligne (pour un modèle, une lecture chez Meta). Partagé par `avant`, qui provisionne ce prix, et
   * `refusPourMessage`, qui le compare au solde : deux calculs se seraient écartés au premier changement.
   */
  const chiffrer = async (
    tenantId: string, phoneNumberId: string, destinataire: string, ligne: LigneCredit, categorieDe: () => Promise<CategorieMeta | null>,
  ): Promise<{ refus: CreditWhatsappRefus } | { refus: null; openBar: boolean; commissionPct: number; categorie: CategorieMeta | null; pays: string | null; montant: number; gratuitFenetre: boolean }> => {
    if (ligne.tenantId !== tenantId) {
      // Un numéro n'appartient qu'à un espace : une ligne d'un autre espace est une incohérence, on refuse fermé.
      journaliser('error', 'credit_whatsapp_ligne_autre_espace', { tenantId, ligneTenantId: ligne.tenantId });
      return { refus: new CreditWhatsappRefus('ligne_inactive') };
    }
    if (ligne.arreteeLe !== null) return { refus: new CreditWhatsappRefus('ligne_inactive') };
    const grille = await d.grille();
    if (grille === null) {
      journaliser('error', 'credit_whatsapp_sans_grille', { tenantId });
      return { refus: new CreditWhatsappRefus('ligne_inactive') };
    }
    const { openBar, commissionPct } = await d.conditions(tenantId);
    if (!openBar && !(await dansLesPlaces(tenantId, phoneNumberId, ligne))) return { refus: new CreditWhatsappRefus('ligne_inactive', null, null, 'place_manquante') };
    const categorie = await categorieDe();
    const pays = paysDuDestinataire(destinataire);
    const gratuitFenetre = await utilitaireEnFenetre(tenantId, destinataire, categorie);
    const dansLaFranchise = categorie === 'service'
      && await d.credit.serviceDuMois(phoneNumberId, maintenant().toISOString().slice(0, 7), FRANCHISE_SERVICE_PAR_NUMERO) < FRANCHISE_SERVICE_PAR_NUMERO;
    const montant = gratuitFenetre || dansLaFranchise ? 0 : prixMessage(grille, pays, categorie, commissionPct);
    if (montant === null) {
      journaliser('error', 'credit_whatsapp_sans_tarif', { tenantId, pays, categorie });
      return { refus: new CreditWhatsappRefus('ligne_inactive') };
    }
    return { refus: null, openBar, commissionPct, categorie, pays, montant, gratuitFenetre };
  };
  /** Un utilitaire envoyé dans la fenêtre de service du contact, que Meta ne facture pas ? La fenêtre n'est lue que pour lui. */
  const utilitaireEnFenetre = async (tenantId: string, destinataire: string, categorie: CategorieMeta | null): Promise<boolean> =>
    categorie === 'utility' && fenetreOuverte(await d.dernierEntrant(tenantId, destinataire), maintenant());
  const signalerBudgetAtteint = (tenantId: string, budget: BudgetMeta): void => {
    d.alertesBudget.surAtteint(tenantId, moisDeParis(maintenant()), budget.montantMicroEur).catch(() => undefined);
  };
  /**
   * Ce que coûtera un message d'un numéro hors de la ligne : `null` sans budget (rien à faire, la grille n'est pas lue),
   * sinon le refus d'une grille ou d'un tarif absent, ou le budget, la catégorie, le pays et le prix de la grille SANS
   * commission, zéro pour un utilitaire en fenêtre ouverte et pour un service dans la franchise. Partagé par `avant` et
   * `refusPourMessage`, comme `chiffrer`.
   */
  const chiffrerBudget = async (
    tenantId: string, phoneNumberId: string, destinataire: string, categorieDe: () => Promise<CategorieMeta | null>,
  ): Promise<null | { refus: CreditWhatsappRefus } | { refus: null; budget: BudgetMeta; categorie: CategorieMeta | null; pays: string | null; montant: number }> => {
    const budget = await d.budget.lire(tenantId);
    if (budget === null) return null;
    const categorie = await categorieDe();
    const pays = paysDuDestinataire(destinataire);
    const gratuit = await utilitaireEnFenetre(tenantId, destinataire, categorie) || (categorie === 'service'
      && await d.budget.serviceDuMois(phoneNumberId, maintenant().toISOString().slice(0, 7), FRANCHISE_SERVICE_PAR_NUMERO) < FRANCHISE_SERVICE_PAR_NUMERO);
    // Un message que Meta ne facture pas part toujours, même sans grille (la promesse du budget) : la grille ne chiffre
    // que ce qui est facturé, et son absence ne refuse que lui.
    if (gratuit) return { refus: null, budget, categorie, pays, montant: 0 };
    const grille = await d.grille();
    const montant = grille === null ? null : prixMessage(grille, pays, categorie, 0);
    if (montant === null) {
      journaliser('error', grille === null ? 'budget_meta_sans_grille' : 'budget_meta_sans_tarif', { tenantId, pays, categorie });
      return { refus: new CreditWhatsappRefus('budget', null, null, 'grille_absente') };
    }
    return { refus: null, budget, categorie, pays, montant };
  };
  return {
    refusAvantEffets,
    async refusPourMessage(tenantId, phoneNumberId, destinataire, categorie) {
      const ligne = await d.lignes.ligneDuNumero(phoneNumberId);
      if (ligne === null) {
        const b = await chiffrerBudget(tenantId, phoneNumberId, destinataire, async () => categorie);
        if (b === null) return null;
        if (b.refus !== null) return b.refus;
        const restant = restantDuMois(b.budget, moisDeParis(maintenant()));
        // La condition même de la réservation (`PgBudgetMetaStore.reserver`) : un message gratuit passe toujours.
        if (b.montant === 0 || restant - b.montant >= 0) return null;
        signalerBudgetAtteint(tenantId, b.budget);
        return new CreditWhatsappRefus('budget', Math.max(1, b.montant - restant), b.montant);
      }
      const c = await chiffrer(tenantId, phoneNumberId, destinataire, ligne, async () => categorie);
      if (c.refus !== null) return c.refus;
      if (c.openBar || c.gratuitFenetre) return null;
      const solde = await d.credit.solde(tenantId);
      // La condition même de la provision (`provisionner`) : un solde positif, qui couvre ce message.
      if (solde > 0 && solde - c.montant >= 0) return null;
      signalerEpuise(tenantId);
      return new CreditWhatsappRefus('solde', Math.max(1, Math.max(c.montant, 1) - solde), c.montant);
    },
    async avant(e) {
      const categorieDe = async (): Promise<CategorieMeta | null> => (e.nature.type === 'libre'
        ? 'service'
        : e.nature.type === 'marketing' ? 'marketing' : d.categorieDuModele(e.tenantId, e.nature.name, e.nature.language));
      const ligne = await d.lignes.ligneDuNumero(e.phoneNumberId);
      if (ligne === null) return reserverSurLeBudget(e, categorieDe);
      const c = await chiffrer(e.tenantId, e.phoneNumberId, e.destinataire, ligne, categorieDe);
      if (c.refus !== null) throw c.refus;
      // Un utilitaire que Meta ne facture pas part sans provision, même à solde nul : rien à payer, rien à réserver.
      if (c.gratuitFenetre) return { provisionId: null };
      const { openBar, commissionPct, categorie, pays, montant } = c;
      const issue = await d.credit.provisionner({
        tenantId: e.tenantId,
        phoneNumberId: e.phoneNumberId,
        pays,
        // Une catégorie illisible est provisionnée au plus cher des modèles ; l'accusé de Meta la corrige.
        categorie: categorie ?? 'marketing',
        montantMicroEur: montant,
        openBar,
        commissionPct,
      });
      // Ce qui manque pour que CE message parte : couvrir son prix, et laisser un solde positif avant lui (un solde nul ne
      // laisse rien partir, même un message à zéro). Au moins un micro-euro, même si un crédit est arrivé entre-temps.
      if (!issue.ok) {
        signalerEpuise(e.tenantId);
        throw new CreditWhatsappRefus('solde', Math.max(1, Math.max(montant, 1) - issue.soldeMicroEur), montant);
      }
      if (!openBar) {
        d.alertes.surDebit(e.tenantId, issue.soldeApresMicroEur + montant, issue.soldeApresMicroEur).catch(() => undefined);
      }
      return { provisionId: issue.provisionId };
    },

    async bloque(tenantId, phoneNumberId) {
      return (await refusAvantEffets(tenantId, phoneNumberId)) !== null;
    },

    async apres(provisionId, wamid) {
      // Le message est parti : un rattachement manqué ne doit pas le faire passer pour un échec. La régularisation
      // rattrape une provision sans wamid.
      try {
        if (provisionId.startsWith(PREFIXE_BUDGET)) await d.budget.rattacher(provisionId.slice(PREFIXE_BUDGET.length), wamid);
        else await d.credit.rattacher(provisionId, wamid);
      } catch (err) {
        journaliser('error', 'credit_whatsapp_rattachement', { err, provisionId });
      }
    },

    async surEchec(provisionId, net) {
      if (!net) return;
      try {
        if (provisionId.startsWith(PREFIXE_BUDGET)) await d.budget.rendre(provisionId.slice(PREFIXE_BUDGET.length));
        else await d.credit.rendre(provisionId);
      } catch (err) {
        journaliser('error', 'credit_whatsapp_rendu', { err, provisionId });
      }
    },
  };

  /**
   * Le régime budget d'un envoi hors de la ligne : sans budget, rien (le comportement d'avant) ; sinon la réservation sur
   * le compteur du mois de Paris, ou le refus `budget`. Un budget retiré entre la lecture et la réservation laisse partir.
   */
  async function reserverSurLeBudget(e: EnvoiAGarder, categorieDe: () => Promise<CategorieMeta | null>): Promise<{ provisionId: string | null }> {
    const b = await chiffrerBudget(e.tenantId, e.phoneNumberId, e.destinataire, categorieDe);
    if (b === null) return { provisionId: null };
    if (b.refus !== null) throw b.refus;
    const mois = moisDeParis(maintenant());
    const issue = await d.budget.reserver({
      tenantId: e.tenantId,
      phoneNumberId: e.phoneNumberId,
      pays: b.pays,
      // Une catégorie illisible est réservée au plus cher des modèles ; l'accusé de Meta la corrige.
      categorie: b.categorie ?? 'marketing',
      montantMicroEur: b.montant,
      mois,
    });
    if (!issue.ok) {
      if ('sansBudget' in issue) return { provisionId: null };
      signalerBudgetAtteint(e.tenantId, b.budget);
      throw new CreditWhatsappRefus('budget', Math.max(1, b.montant - issue.restantMicroEur), b.montant);
    }
    if (franchitLeSeuil(issue.avantMicroEur, issue.apresMicroEur, issue.montantBudgetMicroEur)) {
      d.alertesBudget.surSeuil(e.tenantId, mois, issue.montantBudgetMicroEur).catch(() => undefined);
    }
    return { provisionId: `${PREFIXE_BUDGET}${issue.reservationId}` };
  }
}

/** Le jeton d'une réservation du budget mensuel des messages WhatsApp, opaque pour la fabrique : `b:<uuid>`. */
const PREFIXE_BUDGET = 'b:';

/** Ce qu'un client de modèles rend d'un modèle, pour en lire la catégorie. */
interface ModeleLu {
  name: string;
  language: string;
  category?: string | null;
}

export interface DepsLecteurCategorie {
  wabaDeLEspace(tenantId: string): Promise<string | null>;
  modeles(tenantId: string): Promise<{ list(wabaId: string): Promise<readonly ModeleLu[]> }>;
  maintenant?: () => number;
}

/** Cinq minutes : un modèle ne change pas de catégorie d'un envoi à l'autre, et Meta corrige à l'accusé s'il l'a fait. */
const CACHE_CATEGORIE_MS = 5 * 60_000;
/**
 * Trente secondes pour une lecture RATÉE : sans elle, chaque envoi d'une campagne relirait la liste des modèles pendant
 * toute une panne de Meta. Le temps de ce cache, le message se provisionne au plus cher, et l'accusé corrige.
 */
const CACHE_ECHEC_CATEGORIE_MS = 30_000;

/**
 * La catégorie d'un modèle, lue chez Meta (jamais dans la requête ni dans la campagne, qui sont des choix de
 * consentement), gardée cinq minutes par processus, une lecture en vol partagée par les envois simultanés. Seule la garde
 * l'appelle, et seulement sur un numéro de la ligne ou d'un espace à budget. Toute lecture ratée rend `null` : le message
 * se provisionne (ou se réserve) alors au plus cher des modèles.
 */
export function creerLecteurCategorie(d: DepsLecteurCategorie): DepsGardeCredit['categorieDuModele'] {
  const maintenant = d.maintenant ?? (() => Date.now());
  const cache = new Map<string, { lue: number; categorie: CategorieMeta | null; echec: boolean }>();
  const enVol = new Map<string, Promise<CategorieMeta | null>>();
  const lire = async (tenantId: string, name: string, language: string, cle: string): Promise<CategorieMeta | null> => {
    let categorie: CategorieMeta | null = null;
    try {
      const waba = await d.wabaDeLEspace(tenantId);
      if (waba !== null) {
        const liste = await (await d.modeles(tenantId)).list(waba);
        const modele = liste.find((m) => m.name === name && m.language === language) ?? liste.find((m) => m.name === name);
        categorie = normaliserCategorie(modele?.category ?? null);
      }
    } catch (err) {
      journaliser('warn', 'credit_whatsapp_categorie_illisible', { err, tenantId });
      cache.set(cle, { lue: maintenant(), categorie: null, echec: true });
      return null;
    }
    cache.set(cle, { lue: maintenant(), categorie, echec: false });
    return categorie;
  };
  return async (tenantId, name, language) => {
    const cle = `${tenantId}|${name}|${language}`;
    const c = cache.get(cle);
    if (c !== undefined && maintenant() - c.lue < (c.echec ? CACHE_ECHEC_CATEGORIE_MS : CACHE_CATEGORIE_MS)) return c.categorie;
    const deja = enVol.get(cle);
    if (deja !== undefined) return deja;
    const lecture = lire(tenantId, name, language, cle).finally(() => enVol.delete(cle));
    enVol.set(cle, lecture);
    return lecture;
  };
}
