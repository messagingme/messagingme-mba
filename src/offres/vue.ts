import {
  CONTACTS_PAR_PACK, DROITS, ESSAI_PRO_JOURS, ESSAI_SOLO_JOURS, FONCTIONS, ORDRE_DES_OFFRES, type Fonction, type FormulePayee, type Limites, type Offre,
} from './offres';
import { compteDe } from '../comptes/compte';
import type { PgDevisesStore } from './devise.pg';
import { TARIFS_HT, type Devise } from '../../web/lib/partage/devises';
import type { AgenceDeLEspace, SourceOffres } from './offre.pg';
import type { ResumePro } from './abonnements-offre.pg';
import { adresseOffre } from './refus';

/**
 * LE NOM PUBLIC D'UNE OFFRE (décision de Julien du 2026-10-08) : l'offre gratuite s'appelle « Free » partout où elle se
 * lit, valeur de l'API comprise. La base et tout le code serveur gardent `base` (`Offre`, `DROITS`, `offre_de_l_espace`) :
 * la traduction se fait ICI, à la sortie de la vue, et nulle part ailleurs.
 */
export type OffrePublique = 'free' | 'solo' | 'pro' | 'business' | 'entreprise';
export function offrePublique(o: Offre): OffrePublique {
  return o === 'base' ? 'free' : o;
}

/**
 * 🔴 LES LIMITES TELLES QUE LA VUE LES MONTRE : toutes, sauf la commission sur le crédit IA (décision de Julien du
 * 2026-10-27, « on ne parle jamais de notre marge »). Elle reste dans `DROITS` et s'applique ; aucun écran, aucune page,
 * aucune réponse de Claude ne la lit, parce que la console et `get_plan` ne lisent que cette vue.
 * Et sauf les abonnements d'une IA (`abonnementsIa`), tant que `MCP_EVENEMENTS_ESPACES` les réserve à quelques espaces : `get_plan`
 * les promettrait à tous. Ils y entrent le jour où la fonction s'ouvre, avec leur ligne dans la console (`web/lib/offre.ts`).
 * Et sauf les numéros d'un compte (`numeros`, spec du 2026-12-29), pour la même raison : aucun geste n'en ajoute encore un.
 */
export type LimitesVue = Omit<Limites, 'commissionPct' | 'abonnementsIa' | 'numeros'>;
function limitesVue(l: Limites): LimitesVue {
  const { commissionPct: _marge, abonnementsIa: _fermes, numeros: _aVenir, ...vue } = l;
  return vue;
}

/** Ce qu'un espace a consommé de ses limites. `null` = sans limite, donc rien n'est compté. */
export interface UsageOffre {
  envoisModelesMois: number | null;
  contacts: number;
  automations: number;
  membres: number;
  /**
   * Les appels à l'API, au MCP et aux webhooks entrants comptés aujourd'hui (jour de Paris), bornés au plafond du jour (`limites.appelsJour`).
   * `null` : une offre sans plafond du jour, un plafond qui ne s'applique pas encore, ou un compteur qui ne répond pas.
   */
  appelsJour: number | null;
  /** Les mêmes, comptés ce mois-ci (mois de Paris) et bornés au plafond du mois (`limites.appelsMois`) ; `null` dans les mêmes cas. */
  appelsMois: number | null;
}

/**
 * LA VUE DE L'OFFRE D'UN ESPACE (lot 6, tâche 6) : ce que rendent la route `GET /tenants/:tenantId/offre` et l'outil MCP
 * `get_plan`, un seul calcul pour les deux. La grille n'est jamais recopiée côté console : elle se lit ici.
 */
export interface VueOffre {
  /** Le nom PUBLIC (`offrePublique`) : `free`, jamais `base`. */
  offre: OffrePublique;
  /** L'espace d'une agence, ou celui d'un marchand que son agence règle (son nom) ; `null` pour un client direct. */
  agence: AgenceDeLEspace;
  /** Les fonctions ouvertes, dans l'ordre de `FONCTIONS`. */
  fonctions: Fonction[];
  limites: LimitesVue;
  usage: UsageOffre;
  /**
   * Ce que compte la limite de contacts : TOUJOURS VRAI depuis le 2026-11-25 (décision de Julien, Entreprise comprise).
   * Tous les contacts comptent, ceux qui ont écrit les premiers compris, et un inconnu qui écrit à un espace plein n'entre
   * pas (sauf l'option « le plus ancien laisse sa place »). Gardé pour qui le lit déjà (`get_plan`, une console plus
   * ancienne), qui y prendrait un champ absent pour un faux.
   */
  contactsToutesOrigines: true;
  /**
   * Les fiches comptées au-delà de la limite de contacts (plan du 2026-10-26), 0 sous la limite ou pile à elle, et sans
   * limite : ce qu'il faut supprimer pour y revenir. Un espace revenu en Free avec 3 000 contacts en a 2 900 ; tant qu'il en
   * a, rien ne se crée ni ne s'importe, et ses suppressions du jour ne sont pas plafonnées (`QuotaSuppressions`). La page
   * de l'offre le dit sous la jauge, et Claude (`get_plan`) le lit avant de proposer la suppression.
   */
  contactsEnTrop: number;
  /**
   * La grille des offres (le Solo seulement en vente), lue dans `DROITS` : la page `/offre` de la console et Claude (`get_plan`) la montrent sans
   * jamais la recopier. Les limites de l'Entreprise y sont celles du devis par défaut (`null` = sans limite).
   */
  grille: Partial<Record<'solo', { fonctions: Fonction[]; limites: LimitesVue }>>
    & Record<Exclude<OffrePublique, 'solo'>, { fonctions: Fonction[]; limites: LimitesVue }>;
  /**
   * Les prix HT du Solo, en centimes, dans la `devise` de l'espace comme tous les prix de cette vue (`TARIFS_HT`). `null` tant que le Solo n'est pas en
   * vente : sa colonne manque alors aussi à la grille, et ni la console ni Claude ne le proposent.
   */
  prixSolo: { moisCentimes: number; anCentimes: number } | null;
  /**
   * Les prix HT du Pro, en centimes : la page de l'offre les affiche, Claude les lit. `null` tant
   * que le Pro n'est pas en vente (ses prix Stripe pas posés) : la console renvoie alors au Support sans faire cliquer.
   */
  prixPro: { moisCentimes: number; anCentimes: number } | null;
  /**
   * Les prix HT du Business, en centimes : toujours là,
   * puisqu'il ne s'achète pas en ligne (Julien le pose dans `/ops`). La console et Claude le disent, avec « nous contacter ».
   */
  prixBusiness: { moisCentimes: number; siegeMoisCentimes: number };
  /**
   * La suite du numéro fourni que le Pro vivant annonce (lot 6, B2b) : sa fin prévue (`null` tant qu'il court sans fin) et
   * le choix de le rendre à la fin. `null` sans Pro vivant ou sans numéro fourni. La console l'annonce et Claude la lit.
   */
  suiteDuNumero: { finPrevueLe: string | null; rendreNumero: boolean } | null;
  /**
   * L'essai du Pro (spec offres v2, livraison 6) : sa durée, s'il est possible pour l'espace (une Free qui n'a jamais eu
   * de Pro, le Pro en vente), et la fin de l'essai en cours (`null` hors essai). La console et Claude le disent.
   */
  essai: {
    jours: number; possible: boolean; finLe: string | null;
    /** L'essai du Solo, en jours (2026-12-17). */
    joursSolo: number;
    /** La formule de l'essai sans carte qui COURT (2026-12-17), `null` hors essai sans carte ; `finLe` dit alors sa fin. */
    formule: 'solo' | 'pro' | null;
    /**
     * L'essai choisi attend la connexion du numéro (2026-12-18), ou le premier message du chat du site là où il est permis
     * (`chatDuSite`, 2026-12-24) : il ne démarre, et `finLe` n'a de date, qu'à ce moment ;
     * sa formule se change encore (`possible`). Absent hors attente.
     */
    enAttente?: true;
    /**
     * L'essai sans carte TERMINÉ sans paiement (2026-12-18) : sa formule et sa fin, pour un espace revenu en Free qui n'a
     * jamais payé de formule. La console en fait l'écran « Votre essai est terminé » et son bandeau. `null` pendant
     * l'essai, sans essai, après une formule payée (même finie), ou sous une offre posée par notre équipe.
     */
    termine: { formule: 'solo' | 'pro'; finLe: string } | null;
  };
  /**
   * Les sièges du Pro vivant (spec offres v2, livraison 7) : les utilisateurs inclus, ceux achetés en plus (déjà comptés
   * dans `limites.utilisateurs`) et la formule, qui fixe le prix du suivant. `null` hors Pro.
   */
  sieges: { inclus: number; achetes: number; periodicite: 'mois' | 'an' } | null;
  /** Le prix HT d'un siège, en centimes ; `null` tant que les sièges ne sont pas en vente. */
  prixSiege: { moisCentimes: number; anCentimes: number } | null;
  /**
   * Les packs de contacts du Pro vivant (2026-11-24) ou du Business (2026-11-26) : les contacts inclus (en Business, la
   * limite de `/ops` ou les 5 000 de la grille), les packs achetés (déjà comptés dans `limites.contacts`), les contacts d'un
   * pack et la formule, qui fixe le prix du suivant (toujours `mois` en Business). `null` hors Pro et Business.
   */
  packsContacts: { inclus: number; achetes: number; contactsParPack: number; periodicite: 'mois' | 'an' } | null;
  /** Le prix HT d'un pack, en centimes ; `null` tant que les packs ne sont pas en vente. */
  prixPackContacts: { moisCentimes: number; anCentimes: number } | null;
  /**
   * L'abonnement Pro de l'espace, dit en clair (2026-10-26, demande de Julien : « quand commence-t-il, quand s'arrête-t-il,
   * son statut ») : le vivant, sinon le dernier fini ; `null` si l'espace n'a jamais eu de Pro. Le statut se calcule ici
   * (`statutDuPro`), la console et Claude le lisent sans refaire la règle.
   */
  abonnement: AbonnementProVue | null;
  /**
   * La devise où l'espace lit ses prix (ceux de cette vue) et paie ses abonnements (`PgDevisesStore.lire`) ; les recharges
   * restent en euros. `figee` : elle ne se change plus. `enVente` : celles que la personne peut choisir.
   */
  devise: { code: Devise; figee: boolean; enVente: readonly Devise[] };
  upgradeUrl: string;
  /**
   * L'onglet « Crédit WhatsApp » de la page Offre (plan du Crédit WhatsApp, tâche 11) : seulement hors formule Free, et
   * pour un espace qui a un numéro sur la ligne de crédit. Une Entreprise, illimitée (décision du 2026-11-02), y voit
   * « Illimité » et sa consommation du mois, sans rien à acheter. Partout ailleurs, l'onglet ne parlerait de rien.
   */
  ongletCreditWhatsapp: boolean;
  /** Le chat du site est permis à cet espace : la console lui ouvre sa page des widgets, même en Free. Absent ailleurs. */
  chatDuSite?: true;
}

/**
 * Le statut du Pro, de la plus forte à la plus faible : fini ; paiement en retard (c'est lui qu'il faut régler, même si
 * une fin est posée) ; résiliation programmée (même pendant l'essai : il ne sera suivi d'aucun paiement) ; essai ; actif.
 */
export type StatutAbonnementPro = 'termine' | 'en_retard' | 'resiliation_programmee' | 'essai' | 'actif';

export interface AbonnementProVue {
  statut: StatutAbonnementPro;
  /** La formule de cet abonnement (spec Solo, 2026-12-16) : `pro` ou `solo`. */
  formule: FormulePayee;
  /**
   * La descente en Solo programmée (lot 1b) : ce Pro est résilié à `finPrevueLe`, puis un Solo est créé sur sa carte. Retirer
   * la résiliation retire la descente.
   */
  descenteSolo: boolean;
  periodicite: 'mois' | 'an';
  /** La souscription (la création de la ligne, au premier événement de Stripe). */
  debutLe: string;
  /**
   * Le prochain renouvellement (la fin de la période payée, ou de l'essai) : `null` quand une fin est posée, fini, en retard
   * de paiement, ou déjà passé (le renouvellement n'a pas encore été noté).
   */
  prochaineEcheanceLe: string | null;
  /** La fin programmée (une résiliation) : le Pro court jusque-là, puis l'espace repasse en Free. */
  finPrevueLe: string | null;
  /** La fin de l'essai qui COURT, `null` hors essai. */
  essaiFinLe: string | null;
  /** La fin effective d'un Pro fini, et sa raison. */
  finiLe: string | null;
  finRaison: 'resiliation' | 'impaye' | null;
}

/** Le statut d'un Pro à `maintenant` (`StatutAbonnementPro`). */
export function statutDuPro(a: ResumePro, maintenant: number): StatutAbonnementPro {
  if (a.finiLe !== null || a.statut === 'resilie') return 'termine';
  if (a.statut === 'en_retard') return 'en_retard';
  if (a.finPrevueLe !== null) return 'resiliation_programmee';
  return a.essaiFinLe !== null && a.essaiFinLe.getTime() > maintenant ? 'essai' : 'actif';
}

function abonnementProVue(a: ResumePro, maintenant: number): AbonnementProVue {
  const statut = statutDuPro(a, maintenant);
  const vivant = statut !== 'termine';
  const iso = (d: Date | null): string | null => d?.toISOString() ?? null;
  return {
    statut,
    formule: a.formule,
    descenteSolo: vivant && a.descenteSolo,
    periodicite: a.periodicite,
    debutLe: a.creeLe.toISOString(),
    prochaineEcheanceLe: vivant && statut !== 'en_retard' && a.finPrevueLe === null && a.periodeFin !== null && a.periodeFin.getTime() > maintenant
      ? a.periodeFin.toISOString() : null,
    finPrevueLe: vivant ? iso(a.finPrevueLe) : null,
    essaiFinLe: vivant && a.essaiFinLe !== null && a.essaiFinLe.getTime() > maintenant ? a.essaiFinLe.toISOString() : null,
    finiLe: iso(a.finiLe),
    finRaison: a.finRaison,
  };
}

export interface DepsVueOffre {
  offres: SourceOffres;
  /** Les fiches créées actives, les automations allumées du client, les membres actifs (`PgOffresStore.usage`). */
  usage(tenantId: string): Promise<Omit<UsageOffre, 'envoisModelesMois' | 'appelsJour' | 'appelsMois'>>;
  /**
   * Les appels du jour de l'espace (`appelsDuJourEnVigueur`, `src/auth/plafond-jour.ts`) : `null` tant que le plafond du
   * jour ne s'applique pas encore. Lu seulement pour une offre qui en a un.
   */
  appelsDuJour(tenantId: string): Promise<number | null>;
  /** Les appels du mois, mêmes règles (`appelsDuMoisEnVigueur`, `src/auth/plafond-mois.ts`). */
  appelsDuMois(tenantId: string): Promise<number | null>;
  /** Les modèles du mois (`QuotaModeles.etatDuMois`) : `null` sans limite. */
  modelesDuMois: { etatDuMois(tenantId: string): Promise<{ max: number; reste: number } | null> };
  /** Le Pro se paie-t-il en ligne ? (Stripe câblé et `STRIPE_PRIX_PRO_MOIS` et `_AN` posés). */
  proEnVente: boolean;
  /** Le Solo se paie-t-il en ligne ? (Stripe câblé et `STRIPE_PRIX_SOLO_MOIS` et `_AN` posés). */
  soloEnVente: boolean;
  /** La suite du numéro fourni (`PgAbonnementsOffreStore.suiteDuNumero`, lot 6, B2b). */
  suiteDuNumero(tenantId: string): Promise<{ finPrevueLe: Date | null; rendreNumero: boolean } | null>;
  /** Les sièges se paient-ils en ligne ? (Stripe câblé et `STRIPE_PRIX_SIEGE_MOIS` et `_AN` posés). */
  siegesEnVente: boolean;
  /** Les packs de contacts se paient-ils en ligne ? (Stripe câblé et `STRIPE_PRIX_PACK_CONTACTS_MOIS` et `_AN` posés). */
  packsContactsEnVente: boolean;
  /**
   * Le Pro de l'espace, vivant ou dernier fini (`PgAbonnementsOffreStore.resume`) ; `null` s'il n'en a jamais eu. L'essai
   * s'en déduit aussi (déjà eu un Pro, fin de l'essai qui court) : une seule lecture de la table pour toute la vue.
   */
  abonnement(tenantId: string): Promise<ResumePro | null>;
  /** L'onglet Crédit WhatsApp s'affiche-t-il (`ongletCreditWhatsapp`, `src/credit-whatsapp/achat-permis.ts`) ? */
  ongletCreditWhatsapp(tenantId: string): Promise<boolean>;
  /** L'essai sans carte de l'espace, en cours ou fini (`PgEssaisStore.essaiDe`, 2026-12-17) ; `null` s'il n'en a jamais eu. */
  essaiSansCarte(tenantId: string): Promise<{ formule: 'solo' | 'pro'; finLe: Date | null } | null>;
  /** La devise de l'espace, et celles en vente (`PgDevisesStore`, passé entier : ses méthodes lisent `this.pool`). */
  devises: Pick<PgDevisesStore, 'lire' | 'enVente'>;
  /** Le chat du site est-il ouvert à cet espace (`CHAT_SITE_ESPACES`) ? Absent : fermé. */
  chatDuSite?(tenantId: string): boolean;
}

/**
 * Une copie neuve à chaque appel : la modifier ne touche pas `DROITS`. Les clés passent par `offrePublique`, elle seule. Le
 * Solo n'y entre qu'en vente (`soloEnVente`) : une grille qui le montrerait ferait proposer une offre qui ne s'achète pas.
 */
export function grilleDesOffres(soloEnVente = false): VueOffre['grille'] {
  const une = (o: Offre) => ({ fonctions: FONCTIONS.filter((f) => DROITS[o].fonctions.has(f)), limites: limitesVue(DROITS[o].limites) });
  const offres = ORDRE_DES_OFFRES.filter((o) => o !== 'solo' || soloEnVente);
  return Object.fromEntries(offres.map((o) => [offrePublique(o), une(o)])) as VueOffre['grille'];
}

export function creerVueOffre(d: DepsVueOffre): (tenantId: string) => Promise<VueOffre> {
  return async (tenantId) => {
    const [{ offre, droits, pro, business, agence, compte }, usage, mois, suite, abonnement, ongletCreditWhatsapp, essai, { devise, figee }] = await Promise.all([
      d.offres.offreDe(tenantId), d.usage(tenantId), d.modelesDuMois.etatDuMois(tenantId), d.suiteDuNumero(tenantId), d.abonnement(tenantId),
      d.ongletCreditWhatsapp(tenantId), d.essaiSansCarte(tenantId), d.devises.lire(tenantId),
    ]);
    const tarifs = TARIFS_HT[devise];
    const prix = (t: { mois: number; an: number }) => ({ moisCentimes: t.mois, anCentimes: t.an });
    // Un essai EN ATTENTE du numéro (fin nulle) court : il fait la formule, sans échéance.
    const essaiEnCours = essai !== null && (essai.finLe === null || essai.finLe.getTime() > Date.now()) ? essai : null;
    const enAttente = essaiEnCours !== null && essaiEnCours.finLe === null;
    const vueAbonnement = abonnement === null ? null : abonnementProVue(abonnement, Date.now());
    // Le compte du jour et celui du mois, pour une offre qui a ce plafond seulement, et borné à lui : le compteur compte aussi
    // les appels que le plafond refuse. Un compteur muet rend « inconnu », jamais zéro, et ne fait pas échouer la vue.
    // 🔴 Le compteur est celui du COMPTE (lot 2 des comptes) : il se lit sur le principal, comme le limiteur l'écrit.
    const principal = compteDe({ compte }, tenantId);
    const compter = async (plafond: number | null, lire: (compte: string) => Promise<number | null>): Promise<number | null> => (plafond === null ? null
      : lire(principal).then((n) => (n === null ? null : Math.min(n, plafond)), () => null));
    const [appelsJour, appelsMois] = await Promise.all([
      compter(droits.limites.appelsJour, (c) => d.appelsDuJour(c)), compter(droits.limites.appelsMois, (c) => d.appelsDuMois(c)),
    ]);
    return {
      offre: offrePublique(offre),
      agence,
      fonctions: FONCTIONS.filter((f) => droits.fonctions.has(f)),
      limites: limitesVue(droits.limites),
      usage: { envoisModelesMois: mois === null ? null : mois.max - mois.reste, ...usage, appelsJour, appelsMois },
      contactsToutesOrigines: true,
      // L'usage compte comme la limite (`PgOffresStore.usage`, sur `ficheActive`) : l'écart est celui de la porte.
      contactsEnTrop: droits.limites.contacts === null ? 0 : Math.max(0, usage.contacts - droits.limites.contacts),
      // Un espace déjà Solo voit sa propre colonne, même si le Solo n'est plus en vente (jaune 8 de la relecture du lot 1a).
      grille: grilleDesOffres(d.soloEnVente || offre === 'solo'),
      prixSolo: d.soloEnVente ? prix(tarifs.solo) : null,
      prixPro: d.proEnVente ? prix(tarifs.pro) : null,
      prixBusiness: { moisCentimes: tarifs.business.mois, siegeMoisCentimes: tarifs.siegeBusiness.mois },
      suiteDuNumero: suite === null ? null : { finPrevueLe: suite.finPrevueLe?.toISOString() ?? null, rendreNumero: suite.rendreNumero },
      essai: {
        jours: ESSAI_PRO_JOURS,
        // Un seul essai par espace (2026-12-17) : un abonnement, même fini, ou un essai sans carte, même fini, l'a consommé.
        // En attente du numéro (2026-12-18), il n'est pas encore consommé : la formule se change dans le tunnel.
        // Ni chez un marchand (son agence choisit la formule), ni pour une agence.
        possible: d.proEnVente && agence === null && abonnement === null && (enAttente || (offre === 'base' && essai === null)),
        finLe: essaiEnCours ? (essaiEnCours.finLe?.toISOString() ?? null) : (vueAbonnement?.essaiFinLe ?? null),
        joursSolo: ESSAI_SOLO_JOURS,
        formule: essaiEnCours ? essaiEnCours.formule : null,
        ...(enAttente ? { enAttente: true as const } : {}),
        termine: essai !== null && essai.finLe !== null && essaiEnCours === null && offre === 'base' && abonnement === null && agence === null
          ? { formule: essai.formule, finLe: essai.finLe.toISOString() } : null,
      },
      sieges: offre === 'pro' && pro
        ? { inclus: DROITS.pro.limites.utilisateurs ?? 0, achetes: pro.sieges, periodicite: pro.periodicite }
        : null,
      prixSiege: d.siegesEnVente ? prix(tarifs.siege) : null,
      packsContacts: offre === 'pro' && pro
        ? { inclus: DROITS.pro.limites.contacts ?? 0, achetes: pro.packsContacts, contactsParPack: CONTACTS_PAR_PACK, periodicite: pro.periodicite }
        // Le Business : son abonnement à part est mensuel seulement (décision de Julien du 2026-11-26).
        : offre === 'business' && business
          ? { inclus: business.contactsInclus, achetes: business.packsContacts, contactsParPack: CONTACTS_PAR_PACK, periodicite: 'mois' }
          : null,
      prixPackContacts: d.packsContactsEnVente ? prix(tarifs.packContacts) : null,
      abonnement: vueAbonnement,
      devise: { code: devise, figee, enVente: d.devises.enVente },
      upgradeUrl: adresseOffre(),
      ongletCreditWhatsapp,
      ...(d.chatDuSite?.(tenantId) === true ? { chatDuSite: true as const } : {}),
    };
  };
}
