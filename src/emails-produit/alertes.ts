import { createHash } from 'node:crypto';
import { journaliser } from '../lib/journal';
import type { EmetteurEmails } from './emission';
import { CONTACTS_PAR_PACK, DROITS, type Offre } from '../offres/offres';
import { jourDans } from '../repondeur/alerte-credit';
import { SEUIL_CREDIT_WHATSAPP_BAS_MICRO_EUR } from '../../web/lib/partage/credit-whatsapp';
import { codeDuVisiteur, estAdresseDeVisiteur } from '../../web/lib/partage/visiteur';

/**
 * LES ALERTES DE LA LIVRAISON B (lot 7, spec `docs/superpowers/specs/2026-10-14-emails-produit-design.md`) : ce qui
 * DÉCIDE qu'un e-mail part, et son occasion. L'envoi lui-même est celui du socle (journal, file, réessais). Aucune ne
 * lève jamais : une alerte qui tombe ne doit pas faire tomber le débit, le webhook ou la bascule qu'elle accompagne.
 */

type Emettre = EmetteurEmails['emettre'];

// ---------------------------------------------------------------------------------------------------------------
// Le crédit IA presque épuisé
// ---------------------------------------------------------------------------------------------------------------

/** Le seuil du crédit bas : 0,50 €, celui du bandeau de la console (`web/lib/agent-solde.ts`). */
export const SEUIL_CREDIT_BAS_MICRO_EUR = 500_000;

/**
 * Le débit qui fait passer le solde SOUS le seuil émet l'alerte ; les débits suivants, sous le seuil, ne la refont
 * pas. 🔴 L'occasion est le DERNIER CRÉDIT REÇU (recharge, achat, offert) : une recharge en ouvre une nouvelle, donc
 * l'alerte se réarme sans aucun état à tenir, et deux copies qui franchissent le seuil ensemble n'en réservent qu'une.
 */
export function creerAlerteCreditBas(d: {
  emettre: Emettre;
  /** L'identifiant du dernier mouvement POSITIF du crédit de l'espace, `null` s'il n'y en a jamais eu. */
  dernierCreditRecu(tenantId: string): Promise<string | null>;
  pageCredit: string;
}): { surDebit(tenantId: string, avantMicroEur: number, apresMicroEur: number): Promise<void> } {
  return {
    async surDebit(tenantId, avant, apres) {
      if (!(avant >= SEUIL_CREDIT_BAS_MICRO_EUR && apres < SEUIL_CREDIT_BAS_MICRO_EUR)) return;
      try {
        const dernier = (await d.dernierCreditRecu(tenantId)) ?? 'aucun';
        await d.emettre({
          cle: 'credit_bas', tenantId, occasion: `recharge:${dernier}`, a: 'admins',
          valeurs: { solde: String(Math.max(0, Math.round(apres))), lien_credit: d.pageCredit },
        });
      } catch (err) {
        journaliser('error', 'alerte_credit_bas_impossible', { err, tenantId });
      }
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Le Crédit WhatsApp bas, puis épuisé (plan du Crédit WhatsApp, tâche 11)
// ---------------------------------------------------------------------------------------------------------------

export { SEUIL_CREDIT_WHATSAPP_BAS_MICRO_EUR };

/**
 * L'espacement, par espace et par processus, des tentatives de l'alerte « épuisé » : la garde la lance à CHAQUE refus (un
 * message entrant du répondeur, un envoi refusé), et chaque tentative coûte quatre ou cinq requêtes (le fuseau, la
 * réservation de l'occasion, les admins) pour un seul e-mail par jour. Dix minutes : un changement de jour dans le fuseau
 * de l'espace se rattrape au premier refus qui suit.
 */
export const ESPACEMENT_ALERTE_EPUISE_MS = 10 * 60_000;

/**
 * Les deux alertes du Crédit WhatsApp, branchées sur la garde (tout débit et tout refus y passent) :
 *  - le débit qui fait passer le solde SOUS 10 € : une fois par crédit reçu (l'occasion est le dernier achat ou la dernière
 *    recharge, comme `creerAlerteCreditBas`) ;
 *  - un message refusé faute de solde : une fois par jour dans le fuseau de l'espace (comme `credit_epuise`), parce que tout
 *    s'arrête à zéro, réponses comprises, et que le client ne le verrait qu'en ouvrant la console.
 * Le client d'une agence ne paie rien : les deux vont à son AGENCE, qui recharge pour lui, et le nomment (`_client`).
 * 🔴 Le partenaire de la ligne n'y est jamais nommé. Aucune ne lève.
 */
export function creerAlertesCreditWhatsapp(d: {
  emettre: Emettre;
  /** L'agence de cet espace, et le nom sous lequel elle le connaît ; `null` : un client direct. */
  agence(tenantId: string): Promise<{ tenantId: string; client: string } | null>;
  /** L'onglet « Clients », où une agence recharge un client. */
  pageClients: string;
  dernierCreditRecu(tenantId: string): Promise<string | null>;
  fuseau(tenantId: string): Promise<string>;
  /** L'onglet Crédit WhatsApp de la page Offre, où l'admin recharge. */
  pageOnglet: string;
  now?: () => Date;
}): { surDebit(tenantId: string, avantMicroEur: number, apresMicroEur: number): Promise<void>; surEpuise(tenantId: string): Promise<void> } {
  /** La dernière tentative de l'alerte « épuisé », par espace (une entrée par espace : la carte reste bornée). */
  const derniereTentative = new Map<string, number>();
  return {
    async surDebit(tenantId, avant, apres) {
      if (!(avant >= SEUIL_CREDIT_WHATSAPP_BAS_MICRO_EUR && apres < SEUIL_CREDIT_WHATSAPP_BAS_MICRO_EUR)) return;
      try {
        const dernier = (await d.dernierCreditRecu(tenantId)) ?? 'aucun';
        const solde = String(Math.max(0, Math.round(apres)));
        const agence = await d.agence(tenantId);
        await d.emettre(agence === null
          ? { cle: 'credit_whatsapp_bas', tenantId, occasion: `recharge:${dernier}`, a: 'admins', valeurs: { solde, lien_credit_whatsapp: d.pageOnglet } }
          : {
            cle: 'credit_whatsapp_bas_client', tenantId: agence.tenantId, occasion: `client:${tenantId}:recharge:${dernier}`, a: 'admins',
            valeurs: { solde, client: agence.client, lien_clients: d.pageClients },
          });
      } catch (err) {
        journaliser('error', 'alerte_credit_whatsapp_bas_impossible', { err, tenantId });
      }
    },
    async surEpuise(tenantId) {
      const maintenant = d.now ? d.now() : new Date();
      const avant = derniereTentative.get(tenantId);
      if (avant !== undefined && maintenant.getTime() - avant < ESPACEMENT_ALERTE_EPUISE_MS) return;
      derniereTentative.set(tenantId, maintenant.getTime());
      try {
        const jour = jourDans(await d.fuseau(tenantId), maintenant);
        const agence = await d.agence(tenantId);
        await d.emettre(agence === null
          ? { cle: 'credit_whatsapp_epuise', tenantId, occasion: `jour:${jour}`, a: 'admins', valeurs: { lien_credit_whatsapp: d.pageOnglet } }
          : {
            cle: 'credit_whatsapp_epuise_client', tenantId: agence.tenantId, occasion: `client:${tenantId}:jour:${jour}`, a: 'admins',
            valeurs: { client: agence.client, lien_clients: d.pageClients },
          });
      } catch (err) {
        journaliser('error', 'alerte_credit_whatsapp_epuise_impossible', { err, tenantId });
      }
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Le paiement refusé
// ---------------------------------------------------------------------------------------------------------------

/** Un renouvellement refusé par Stripe, d'un abonnement EN RETARD : le Pro, le numéro fourni ou l'option du Crédit WhatsApp. */
export interface PaiementRefuse {
  tenantId: string;
  offre: 'pro' | 'numero' | 'option_credit_whatsapp';
  /** La facture Stripe (`in_...`) : l'occasion. Stripe réessaie la même facture, l'e-mail ne part qu'une fois. */
  factureId: string;
}

export function creerPaiementRefuse(d: {
  emettre: Emettre; pageNumero: string; pageOffre: string;
  /**
   * Le jour où les envois du numéro seront coupés, lu dans l'état de l'espace (`etatDeLEspace().coupureLe` : premier
   * échec plus `DELAI_COUPURE_IMPAYE_MS`), `null` s'il ne le sera pas (un numéro apporté envoie, rien de chez nous n'est
   * coupé) : l'e-mail ne promet alors pas de coupure, il ne part pas.
   */
  coupureDuNumero(tenantId: string): Promise<Date | null>;
  /**
   * L'espace a-t-il une option Crédit WhatsApp vivante (en cours ou en retard) ? Le Pro repassé en Free la résilie
   * d'office, sans `option_wa_arretee` : l'e-mail du Pro le dit alors (`paiement_refuse_pro_option`, V11 du plan
   * `2026-11-10-credit-whatsapp-vente-libre-service.md`). Illisible, l'e-mail d'avant part, et le journal le dit.
   */
  optionVivante(tenantId: string): Promise<boolean>;
  /**
   * Ce modèle est-il déjà parti pour cette occasion dans l'espace (`occasionReservee`) ? L'anti-doublon du journal est
   * compté par modèle : sans cette lecture, une option prise ou résiliée entre deux essais de Stripe sur la même facture
   * ferait partir les deux versions de l'e-mail du Pro. Le silence se décide par ESPACE, pas par personne : un admin
   * arrivé entre deux essais ne reçoit rien. Et la première version RÉSERVÉE scelle la facture, même coupée dans /ops ou
   * ignorée (`occasionReservee` ne regarde pas le statut, relecture du lot V12, jaune 3) : une option illisible au premier
   * essai fait partir l'e-mail d'avant, et la variante, relue vivante aux essais suivants, se tait (relecture du lot V11,
   * jaune 2 ; le journal `paiement_refuse_option_illisible` en garde la trace).
   */
  dejaPrevenu(tenantId: string, cle: string, occasion: string): Promise<boolean>;
  /**
   * L'offre EFFECTIVE de l'espace (`offre_de_l_espace`, 0257) : une Entreprise ou un Business y priment sur un Pro
   * vivant. L'e-mail du Pro ne part que pour un espace effectivement en Pro (un Pro en retard l'est encore) : ailleurs, ni
   * « repassera en offre Free » ni l'arrêt de l'option ne seraient vrais (relecture du lot V11, jaune 3). Illisible, l'e-mail
   * part comme avant, et le journal le dit.
   */
  offreEffective(tenantId: string): Promise<Offre>;
}): (p: PaiementRefuse) => Promise<void> {
  const avecOption = async (tenantId: string): Promise<boolean> => {
    try {
      return await d.optionVivante(tenantId);
    } catch (err) {
      journaliser('error', 'paiement_refuse_option_illisible', { err, tenantId });
      return false;
    }
  };
  const offreLue = async (tenantId: string): Promise<Offre | null> => {
    try {
      return await d.offreEffective(tenantId);
    } catch (err) {
      journaliser('error', 'paiement_refuse_offre_illisible', { err, tenantId });
      return null;
    }
  };
  return async (p) => {
    try {
      if (p.offre === 'numero') {
        const coupure = await d.coupureDuNumero(p.tenantId);
        if (coupure === null) {
          journaliser('info', 'paiement_refuse_numero_sans_coupure', { tenantId: p.tenantId });
          return;
        }
        await d.emettre({
          cle: 'paiement_refuse_numero', tenantId: p.tenantId, occasion: `facture:${p.factureId}`, a: 'admins',
          valeurs: { date_coupure: coupure.toISOString(), lien_numero: d.pageNumero },
        });
      } else if (p.offre === 'option_credit_whatsapp') {
        // L'onglet Crédit WhatsApp de la page Offre, où l'admin change sa carte (lot 4a).
        await d.emettre({
          cle: 'paiement_refuse_option_wa', tenantId: p.tenantId, occasion: `facture:${p.factureId}`, a: 'admins',
          valeurs: { lien_credit_whatsapp: `${d.pageOffre}?tab=whatsapp` },
        });
      } else {
        const effective = await offreLue(p.tenantId);
        // Le Solo (lot 2) : son propre texte, sans variante d'option (il n'a jamais la Ligne de crédit).
        if (effective === 'solo') {
          await d.emettre({ cle: 'paiement_refuse_solo', tenantId: p.tenantId, occasion: `facture:${p.factureId}`, a: 'admins', valeurs: { lien_offre: d.pageOffre } });
          return;
        }
        if (effective !== null && effective !== 'pro') {
          journaliser('info', 'paiement_refuse_pro_hors_pro', { tenantId: p.tenantId, facture: p.factureId, offre: effective });
          return;
        }
        const occasion = `facture:${p.factureId}`;
        const option = await avecOption(p.tenantId);
        const autre = option ? 'paiement_refuse_pro' : 'paiement_refuse_pro_option';
        if (await d.dejaPrevenu(p.tenantId, autre, occasion)) {
          journaliser('info', 'paiement_refuse_pro_deja_prevenu', { tenantId: p.tenantId, facture: p.factureId, cle: autre });
          return;
        }
        await d.emettre({
          cle: option ? 'paiement_refuse_pro_option' : 'paiement_refuse_pro', tenantId: p.tenantId, occasion, a: 'admins',
          valeurs: { lien_offre: d.pageOffre },
        });
      }
    } catch (err) {
      journaliser('error', 'alerte_paiement_refuse_impossible', { err, tenantId: p.tenantId, offre: p.offre });
    }
  };
}

/**
 * L'option du Crédit WhatsApp payée sans offre qui y donne droit, résiliée aussitôt (relecture des derniers jaunes d'avant
 * la vente, jaune 6) : les admins de l'espace le savent, une fois par abonnement. Sans promesse de remboursement (décision
 * de Julien du 2026-11-04) : il se décide au cas par cas. Ne lève jamais.
 */
export function creerOptionSansDroit(d: { emettre: Emettre; pageOffre: string }): (tenantId: string, abonnementId: string) => Promise<void> {
  return async (tenantId, abonnementId) => {
    try {
      await d.emettre({
        cle: 'option_wa_sans_droit', tenantId, occasion: `option:${abonnementId}`, a: 'admins',
        valeurs: { lien_offre: d.pageOffre },
      });
    } catch (err) {
      journaliser('error', 'alerte_option_wa_sans_droit_impossible', { err, tenantId, abonnement: abonnementId });
    }
  };
}

/**
 * L'option du Crédit WhatsApp ARRÊTÉE (révision du 2026-11-04, lot C, moment 3) : sa fin annoncée par Stripe (une
 * résiliation, un impayé abandonné), toutes les lignes de l'espace arrêtées, alors que la formule permet de la reprendre
 * (le webhook en juge, relecture du lot C, jaunes 2, 4 et 5). Ses admins savent leurs envois arrêtés, leur crédit conservé,
 * et les deux chemins pour reprendre. Une fois par abonnement : la réservation `option:<abonnement>` absorbe les rejeux.
 * Ne lève jamais.
 */
export function creerOptionArretee(d: { emettre: Emettre; pageNumero: string }): (tenantId: string, abonnementId: string) => Promise<void> {
  return async (tenantId, abonnementId) => {
    try {
      await d.emettre({
        cle: 'option_wa_arretee', tenantId, occasion: `option:${abonnementId}`, a: 'admins',
        valeurs: { lien_numero: d.pageNumero },
      });
    } catch (err) {
      journaliser('error', 'alerte_option_wa_arretee_impossible', { err, tenantId, abonnement: abonnementId });
    }
  };
}

/**
 * Le crédit d'une AGENCE (0389) : bientôt trop court pour ses clients (sept jours avant, puis la veille), puis ceux qui sont passés en Free.
 * L'occasion porte son dernier crédit reçu, comme l'alerte du crédit bas : une recharge réarme les deux. Aucune ne lève.
 */
export interface AlertesAgence {
  creditBientot(tenantId: string, manque: { le: Date; centimes: number }, jours: 7 | 1): Promise<void>;
  /** Les clients que son crédit ne paie plus, tous : l'e-mail repart quand la liste change. */
  clientsEnFree(tenantId: string, clients: ReadonlyArray<{ id: string; nom: string }>): Promise<void>;
  /** L'alerte du crédit bas, la même que celle d'un débit d'IA : une des deux la dit, une fois par recharge. */
  iaBientotArretee(tenantId: string, soldeMicroEur: number): Promise<void>;
}

export function creerAlertesAgence(d: {
  emettre: Emettre; dernierCreditRecu(tenantId: string): Promise<string | null>; pageAgence: string; creditBas: ReturnType<typeof creerAlerteCreditBas>;
}): AlertesAgence {
  const emettre = async (tenantId: string, suite: string, e: Pick<Parameters<Emettre>[0], 'cle' | 'valeurs'>): Promise<void> => {
    try {
      await d.emettre({ ...e, tenantId, occasion: `recharge:${(await d.dernierCreditRecu(tenantId)) ?? 'aucun'}:${suite}`, a: 'admins' });
    } catch (err) {
      journaliser('error', 'alerte_agence_impossible', { err, tenantId, cle: e.cle });
    }
  };
  return {
    creditBientot: (tenantId, manque, jours) => emettre(tenantId, `${jours}:${manque.le.toISOString().slice(0, 7)}`, {
      cle: 'agence_credit_bientot', valeurs: { manque: String(manque.centimes * 10_000), date_echeance: manque.le.toISOString(), lien_agence: d.pageAgence },
    }),
    clientsEnFree: (tenantId, clients) => emettre(tenantId, createHash('sha256').update(clients.map((c) => c.id).sort().join()).digest('hex').slice(0, 16), {
      cle: 'agence_credit_insuffisant', valeurs: { clients: clients.map((c) => c.nom).join(', '), lien_agence: d.pageAgence },
    }),
    iaBientotArretee: (tenantId, solde) => d.creditBas.surDebit(tenantId, SEUIL_CREDIT_BAS_MICRO_EUR, solde),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Les limites du Free
// ---------------------------------------------------------------------------------------------------------------

/** Les seuils, du plus haut au plus bas : un balayage n'envoie que le plus haut franchi (100 % rend 80 % superflu). */
export const SEUILS_LIMITES = [100, 80] as const;

/** Un nombre tel qu'un e-mail l'écrit (« 1 000 »), comme les contacts d'un pack : la même écriture dans toutes les langues. */
const nombreLisible = (n: number): string => n.toLocaleString('fr-FR');

export interface DepsLimites {
  espaces(): Promise<string[]>;
  /** Les limites surveillées de l'espace (`limitesAlertables`) : `null` = rien à surveiller ; `offre` choisit les textes. */
  limites(tenantId: string): Promise<LimitesAlertables>;
  /** Les modèles envoyés ce mois-ci, `null` si le compteur ne répond pas. */
  modelesDuMois(tenantId: string): Promise<number | null>;
  /**
   * Les appels à l'API et au MCP comptés aujourd'hui (`appelsDuJourEnVigueur`, la clé que le plafond écrit) : `null` tant
   * que le plafond du jour ne s'applique pas encore, ou si le compteur ne répond pas.
   */
  appelsDuJour(tenantId: string): Promise<number | null>;
  contactsCrees(tenantId: string): Promise<number>;
  /**
   * Pose l'état d'un seuil des contacts : `atteint` vrai rend la nouvelle génération SEULEMENT si le seuil vient d'être
   * franchi (une seule copie la gagne), `null` sinon ; faux le relâche, pour qu'un nouveau franchissement prévienne.
   */
  franchir(tenantId: string, seuil: string, atteint: boolean): Promise<number | null>;
  emettre: Emettre;
  pageOffre: string;
  /** La page Support de la console : les e-mails de l'Entreprise y renvoient (« contactez-nous »). */
  pageSupport: string;
  /** L'option « le plus ancien laisse sa place » de l'espace : lue pour l'Entreprise seule, à 100 %. */
  remplacerAnciens(tenantId: string): Promise<boolean>;
  /**
   * Nous prévenir sur Telegram (décision de Julien du 2026-11-26) : une Entreprise est sous contrat, on l'appelle avant
   * qu'elle refuse des clients ou efface des contacts. Ne lève jamais (`sendTelegram`).
   */
  alerterEquipe(texte: string): Promise<void>;
  /**
   * Les packs de contacts se paient-ils en ligne (Stripe câblé et `STRIPE_PRIX_PACK_CONTACTS_MOIS` posé) ? Les alertes du
   * Business proposent alors le pack (2026-11-26), sinon l'Entreprise comme avant.
   */
  packsEnVente: boolean;
  /** Le mois civil de Paris (`AAAA-MM`) : l'occasion des modèles, dont le compteur repart chaque mois. */
  moisDeParis(): string;
  /** La semaine ISO de Paris (`AAAA-Snn`) : l'occasion de l'e-mail du plafond d'appels du jour atteint, un par semaine au plus. */
  semaineDeParis(): string;
}

/** Ce que surveille le balayage d'un espace, et les textes de quelle offre (`null` : aucun, rien n'est surveillé). */
export interface LimitesAlertables {
  modelesMois: number | null;
  /** Le plafond d'appels du jour (`Limites.appelsJour`) : la Free et le Solo ; `null` ailleurs, rien n'est lu. */
  appelsJour: number | null;
  contacts: number | null;
  offre: 'free' | 'solo' | 'pro' | 'business' | 'entreprise' | null;
}

/**
 * Les limites que surveille le balayage, selon l'offre (spec offres v2, livraison 5) : celles de la Free, dont les textes
 * disent « Passez en Pro », les contacts du Pro, dont les textes renvoient au Business (le Pro n'a pas de limite de
 * modèles), et depuis le 2026-11-13 ceux du Business, qui compte lui aussi ceux qui lui écrivent : ses textes renvoient à
 * l'Entreprise. Depuis le 2026-11-26, l'Entreprise dont /ops a posé une limite de contacts : ses textes disent
 * « contactez-nous » (sans pack ni offre supérieure, décision de Julien : « il nous contacte et on s'arrange »), et nous
 * sommes prévenus. Sans limite (`null`), rien à surveiller.
 */
export function limitesAlertables(
  offre: Offre, l: { envoisModelesMois: number | null; contacts: number | null; appelsJour: number | null },
): LimitesAlertables {
  if (offre === 'base') return { modelesMois: l.envoisModelesMois, appelsJour: l.appelsJour, contacts: l.contacts, offre: 'free' };
  // Le Solo (lot 2) : les seuils de la Free (modèles du mois, contacts, « dépassée »), avec ses propres textes, qui
  // proposent le Pro. Le plafond d'appels du jour (plan du 2026-12-27) : celui de sa formule, mêmes seuils.
  if (offre === 'solo') return { modelesMois: l.envoisModelesMois, appelsJour: l.appelsJour, contacts: l.contacts, offre: 'solo' };
  // Au-delà, aucun plafond du jour dans la grille : rien à lire, même si une valeur y entrait un jour sans ses textes.
  return { modelesMois: null, appelsJour: null, contacts: l.contacts, offre: offre === 'pro' || offre === 'business' ? offre : 'entreprise' };
}

/** Le seuil atteint : `usage` vaut au moins `pct` % de `limite`, arrondi au supérieur (80 % de 100, c'est 80). */
export function seuilAtteint(usage: number, limite: number, pct: number): boolean {
  return limite > 0 && usage >= Math.ceil((limite * pct) / 100);
}

/**
 * 🔴 AU-DESSUS DE 100 %, LA FREE A UN SEUIL DE PLUS : « dépassée », strictement plus de fiches que sa limite (plan du
 * 2026-10-26). Un espace qui revient en Free avec 3 000 contacts (fin du Pro, de l'essai, sortie de l'Entreprise) franchit
 * les trois d'un coup, et reçoit celui-là seul (`limite_contacts_depassee`), qui dit combien en supprimer et comment, au
 * lieu du « limite atteinte » de 100 %. Le Pro n'en a pas : ses textes renvoient à l'Entreprise.
 */
export const SEUIL_DEPASSEE = 'depassee';
type SeuilContacts = typeof SEUIL_DEPASSEE | (typeof SEUILS_LIMITES)[number];
/** Les seuils des contacts de chaque famille, du plus haut au plus bas : seul le plus haut franchi s'écrit. */
const SEUILS_CONTACTS: Readonly<Record<'contacts' | 'contacts_pro', readonly SeuilContacts[]>> = {
  contacts: [SEUIL_DEPASSEE, ...SEUILS_LIMITES],
  contacts_pro: SEUILS_LIMITES,
};

function seuilContactsAtteint(fiches: number, limite: number, s: SeuilContacts): boolean {
  return s === SEUIL_DEPASSEE ? fiches > limite : seuilAtteint(fiches, limite, s);
}

/** L'e-mail du seuil le plus haut franchi, avec les textes de l'offre : la Free renvoie au Pro, le Pro à son pack, le
 *  Business à son pack (ou à l'Entreprise quand les packs ne sont pas en vente), l'Entreprise au Support. */
function emissionContacts(tenantId: string, offre: LimitesAlertables['offre'], seuil: SeuilContacts, generation: number,
  fiches: number, limite: number, pages: { offre: string; support: string }, remplacer: boolean, packsEnVente: boolean): Parameters<Emettre>[0] {
  const occasion = `franchissement:${generation}`;
  const pageOffre = pages.offre;
  // À 100 %, l'option dit ce qui arrive au contact suivant : il entre, et le plus ancien sort (lot 2 du 2026-11-24).
  if (offre === 'entreprise') {
    const cle = seuil !== 100 ? 'limite_contacts_entreprise_80'
      : remplacer ? 'limite_contacts_entreprise_remplacement' : 'limite_contacts_entreprise_100';
    return { cle, tenantId, occasion, a: 'admins', valeurs: { limite: String(limite), lien_support: pages.support } };
  }
  // Le Business propose son pack (2026-11-26) : sa taille et son prix MENSUEL lus dans la grille, et un lien qui ouvre l'achat.
  if (offre === 'business' && packsEnVente) {
    return {
      cle: seuil === 100 ? 'limite_contacts_business_pack_100' : 'limite_contacts_business_pack_80', tenantId, occasion, a: 'admins',
      valeurs: {
        limite: String(limite), contacts_pack: CONTACTS_PAR_PACK.toLocaleString('fr-FR'), lien_pack: `${pageOffre}?pack=ajouter`,
      },
    };
  }
  if (offre === 'business') {
    return {
      cle: seuil === 100 ? 'limite_contacts_business_100' : 'limite_contacts_business_80', tenantId, occasion, a: 'admins',
      valeurs: { limite: String(limite), lien_offre: pageOffre },
    };
  }
  // Le Pro propose son pack de contacts (2026-11-25) : sa taille et ses prix lus dans la grille, et un lien qui ouvre l'achat.
  if (offre === 'pro') {
    return {
      cle: seuil === 100 ? 'limite_contacts_pro_100' : 'limite_contacts_pro_80', tenantId, occasion, a: 'admins',
      valeurs: {
        limite: String(limite), lien_offre: pageOffre, contacts_pack: CONTACTS_PAR_PACK.toLocaleString('fr-FR'),
        lien_pack: `${pageOffre}?pack=ajouter`,
      },
    };
  }
  const limitePro = String(DROITS.pro.limites.contacts ?? '');
  // Le Solo (lot 2) suit la famille de la Free, sous ses propres clés.
  const solo = offre === 'solo';
  if (seuil === SEUIL_DEPASSEE) {
    return {
      cle: solo ? 'limite_contacts_solo_depassee' : 'limite_contacts_depassee', tenantId, occasion, a: 'admins',
      valeurs: { contacts: String(fiches), limite: String(limite), a_supprimer: String(fiches - limite), limite_pro: limitePro, lien_offre: pageOffre },
    };
  }
  return {
    cle: solo ? (seuil === 100 ? 'limite_contacts_solo_100' : 'limite_contacts_solo_80') : seuil === 100 ? 'limite_contacts_100' : 'limite_contacts_80',
    tenantId, occasion, a: 'admins',
    valeurs: { limite: String(limite), limite_pro: limitePro, lien_offre: pageOffre },
  };
}

/** Un tour du balayage des limites. Rend le nombre d'émissions tentées. Un espace en échec n'arrête pas les autres. */
export async function balayerLimites(d: DepsLimites): Promise<number> {
  let n = 0;
  const mois = d.moisDeParis();
  for (const tenantId of await d.espaces()) {
    try {
      const l = await d.limites(tenantId);
      if (l.modelesMois !== null) {
        const faits = await d.modelesDuMois(tenantId);
        const pct = faits === null ? undefined : SEUILS_LIMITES.find((s) => seuilAtteint(faits, l.modelesMois!, s));
        if (pct !== undefined) {
          await d.emettre({
            cle: l.offre === 'solo' ? `limite_modeles_solo_${pct}` as const : `limite_modeles_${pct}` as const, tenantId, occasion: `mois:${mois}`, a: 'admins',
            valeurs: { limite: String(l.modelesMois), lien_offre: d.pageOffre },
          });
          n += 1;
        }
      }
      // Le plafond d'appels du jour (plan du 2026-12-27) : à 80 % une fois par mois, atteint une fois par semaine au plus.
      // Le balayage passe toutes les trente minutes : un espace qui franchit les deux seuils entre deux tours ne reçoit
      // que le plus haut. Nous sommes prévenus quand l'e-mail du plafond atteint est réservé, donc une fois par semaine.
      if (l.appelsJour !== null && (l.offre === 'free' || l.offre === 'solo')) {
        const faits = await d.appelsDuJour(tenantId);
        const pct = faits === null ? undefined : SEUILS_LIMITES.find((s) => seuilAtteint(faits, l.appelsJour!, s));
        if (pct !== undefined) {
          const r = await d.emettre({
            cle: l.offre === 'solo' ? `limite_appels_solo_${pct}` as const : `limite_appels_${pct}` as const, tenantId,
            occasion: pct === 100 ? `semaine:${d.semaineDeParis()}` : `mois:${mois}`, a: 'admins',
            valeurs: { limite: nombreLisible(l.appelsJour), limite_solo: nombreLisible(DROITS.solo.limites.appelsJour ?? 0), lien_offre: d.pageOffre },
          });
          if (pct === 100 && r.reserves > 0) {
            await d.alerterEquipe(`Appels du jour : l'espace ${tenantId} (${l.offre === 'solo' ? 'Solo' : 'Free'}) a atteint son plafond de `
              + `${l.appelsJour} appels par jour à l'API et au MCP. Ses appels sont refusés jusqu'à minuit, heure de Paris.`).catch((err: unknown) => {
              journaliser('error', 'alerte_equipe_appels_jour_impossible', { err, tenantId });
            });
          }
          n += 1;
        }
      }
      // Les seuils sont ceux de l'offre (`contacts_` en Free, `contacts_pro_` en Pro et en Business, dont la limite est
      // plus haute : un Pro passé en Business relit chaque seuil sur la sienne), et ceux de l'autre se relâchent :
      // un Pro arrivé à sa limite puis revenu en Free a déjà franchi ses seuils de Pro, pas ceux de la Free, et reçoit
      // son « Passer en Pro ». Un relâchement n'écrit rien quand le seuil l'est déjà.
      // 🔴 Tous les seuils de l'autre famille, « dépassée » compris : une Free à 3 000 contacts passée en Pro puis revenue
      // doit recevoir de nouveau son « dépassée ».
      // L'Entreprise a les seuils du Pro et du Business (80 et 100 %, sans « dépassée », qui est un texte de la Free).
      const famille = l.offre === 'pro' || l.offre === 'business' || l.offre === 'entreprise' ? 'contacts_pro' : 'contacts';
      const autre = famille === 'contacts' ? 'contacts_pro' : 'contacts';
      for (const s of SEUILS_CONTACTS[autre]) await d.franchir(tenantId, `${autre}_${s}`, false);
      if (l.contacts === null) {
        // Une offre sans limite relâche ses seuils : revenu en Free au-dessus de la limite (fin du Pro, impayé), l'espace
        // doit recevoir l'alerte qui lui dit quoi faire, c'est là qu'elle sert le plus.
        for (const s of SEUILS_CONTACTS[famille]) await d.franchir(tenantId, `${famille}_${s}`, false);
      } else {
        const crees = await d.contactsCrees(tenantId);
        // Chaque seuil a son état ; on les pose tous (un seuil relâché se réarme), et on n'écrit que le plus haut
        // franchi à l'instant.
        const franchis: Array<{ seuil: SeuilContacts; generation: number }> = [];
        for (const s of SEUILS_CONTACTS[famille]) {
          const g = await d.franchir(tenantId, `${famille}_${s}`, seuilContactsAtteint(crees, l.contacts, s));
          if (g !== null) franchis.push({ seuil: s, generation: g });
        }
        const plusHaut = franchis[0];
        if (plusHaut) {
          const entreprise = l.offre === 'entreprise';
          let remplacer = false;
          try {
            remplacer = entreprise && plusHaut.seuil === 100 && await d.remplacerAnciens(tenantId);
            await d.emettre(emissionContacts(tenantId, l.offre, plusHaut.seuil, plusHaut.generation, crees, l.contacts,
              { offre: d.pageOffre, support: d.pageSupport }, remplacer, d.packsEnVente));
          } catch (err) {
            // 🔴 Le seuil est posé AVANT la réservation : sans ce relâchement, une émission ratée (base, pool) perdrait
            // l'alerte jusqu'à un retour sous le seuil, qui à 100 % peut ne jamais venir. Relâchés, les seuils franchis
            // le seront de nouveau au tour suivant, avec une génération neuve.
            for (const f of franchis) await d.franchir(tenantId, `${famille}_${f.seuil}`, false);
            throw err;
          }
          // Après l'e-mail, une fois par franchissement (la génération ne se gagne qu'une fois) : un Telegram en échec
          // ne relâche rien, l'e-mail est parti.
          if (entreprise) {
            const suite = plusHaut.seuil !== 100 ? ''
              : remplacer ? ' : chaque nouveau contact efface désormais le plus ancien' : ' : les nouveaux contacts sont refusés';
            await d.alerterEquipe(`Contacts : l'Entreprise ${tenantId} est à ${plusHaut.seuil} % de sa limite (${crees} sur `
              + `${l.contacts})${suite}. À appeler pour relever sa limite dans /ops.`).catch((err: unknown) => {
              journaliser('error', 'alerte_equipe_contacts_impossible', { err, tenantId });
            });
          }
          n += 1;
        }
      }
    } catch (err) {
      journaliser('error', 'alerte_limites_impossible', { err, tenantId });
    }
  }
  return n;
}

// ---------------------------------------------------------------------------------------------------------------
// L'espace Free plein qui écarte un nouveau client
// ---------------------------------------------------------------------------------------------------------------

/**
 * L'ALERTE DE L'ESPACE PLEIN (décision de Julien du 2026-10-25) : un inconnu a écrit à une Free qui a déjà tous ses
 * contacts, et son message n'est pas entré (`src/webhooks/espace-plein.ts`). Aux administrateurs, au plus une fois par
 * jour et par espace : l'occasion est le jour, dans le fuseau de l'espace, et la réservation en base arrête la seconde,
 * quel que soit le nombre de copies qui voient passer des inconnus (comme `credit_epuise`). Elle ne cite que la limite :
 * jamais rien de la personne qui a écrit. Ne lève jamais : l'alerte ne doit pas faire tomber la réception qu'elle accompagne.
 */
export function creerAlerteEspacePlein(d: {
  emettre: Emettre;
  /** Le fuseau IANA de l'espace (`tenant_settings.timezone`, défaut du serveur). */
  fuseau(tenantId: string): Promise<string>;
  /** L'offre de l'espace : une Entreprise reçoit son texte « contactez-nous », et nous sommes prévenus (2026-11-26). */
  offre(tenantId: string): Promise<Offre>;
  pageOffre: string;
  pageSupport: string;
  /** Nous prévenir sur Telegram, pour une Entreprise, une fois par jour comme l'e-mail. Ne lève jamais (`sendTelegram`). */
  alerterEquipe(texte: string): Promise<void>;
  /** Les packs de contacts se paient-ils en ligne ? Un Business plein se voit alors proposer le pack (2026-11-26). */
  packsEnVente: boolean;
  now?: () => Date;
}): (tenantId: string, limite: number) => Promise<void> {
  return async (tenantId, limite) => {
    try {
      const jour = jourDans(await d.fuseau(tenantId), d.now ? d.now() : new Date());
      const occasion = `plein:${jour}`;
      // Une offre illisible garde l'e-mail d'avant ce lot : sa lecture ne doit pas faire tomber l'alerte des autres offres.
      const offre = await d.offre(tenantId).catch((err: unknown) => {
        journaliser('error', 'alerte_espace_plein_offre_illisible', { err, tenantId });
        return null;
      });
      if (offre === 'entreprise') {
        const issue = await d.emettre({
          cle: 'espace_plein_entrant_entreprise', tenantId, occasion, a: 'admins',
          valeurs: { limite: String(limite), lien_support: d.pageSupport },
        });
        // L'occasion du jour ne se réserve qu'une fois : le Telegram suit la réservation, jamais chaque inconnu refusé
        // (sinon un espace plein très sollicité ferait un message par entrant). L'alerte à 100 % du balayage, elle, part
        // même sans administrateur connecté.
        if (issue.reserves > 0) {
          await d.alerterEquipe(`Contacts : l'Entreprise ${tenantId} est pleine (${limite} contacts) et vient de refuser `
            + 'un nouveau client qui lui écrivait. À appeler pour relever sa limite dans /ops.');
        }
        return;
      }
      // Un Business plein : le pack de 1 000 contacts plutôt qu'une offre supérieure, quand il est en vente (2026-11-26).
      if (offre === 'business' && d.packsEnVente) {
        await d.emettre({
          cle: 'espace_plein_entrant_business', tenantId, occasion, a: 'admins',
          valeurs: {
            limite: String(limite), contacts_pack: CONTACTS_PAR_PACK.toLocaleString('fr-FR'),
            lien_pack: `${d.pageOffre}?pack=ajouter`,
          },
        });
        return;
      }
      await d.emettre({
        cle: 'espace_plein_entrant', tenantId, occasion, a: 'admins',
        valeurs: { limite: String(limite), lien_offre: d.pageOffre },
      });
    } catch (err) {
      journaliser('error', 'alerte_espace_plein_impossible', { err, tenantId });
    }
  };
}

// ---------------------------------------------------------------------------------------------------------------
// La conversation passée à l'équipe
// ---------------------------------------------------------------------------------------------------------------

/**
 * 🔴 LE CONTACT DOIT AVOIR ÉCRIT IL Y A MOINS DE QUINZE MINUTES, ET C'EST LA GARDE CONTRE L'ENVOI DE MASSE. Un
 * scénario passe aussi la main au démarrage d'une campagne ou à un réveil (un minuteur qui tombe pour des milliers de
 * contacts à la fois) : un e-mail par contact y serait un envoi de masse aux admins. Les trois robots qui passent la
 * main pendant qu'un client attend (agent IA, agent de Meta, scénario qui répond à un message) le font juste après son
 * message : c'est cela, et seulement cela, qui mérite un e-mail.
 */
export const ATTENTE_RECENTE_MS = 15 * 60 * 1000;
/**
 * Au plus dix e-mails de passage à l'équipe par espace et par jour (Paris), décision de Julien du 2026-10-14 : une
 * campagne dont le scénario passe chaque réponse à l'équipe en ferait un par réponse. Au-delà, plus rien ce jour-là ;
 * les conversations restent dans « À traiter ».
 */
export const PLAFOND_TRANSFERTS_JOUR = 10;
/** La fenêtre de service de WhatsApp : 24 heures depuis le dernier message du client. */
export const FENETRE_MS = 24 * 60 * 60 * 1000;

/** Ce que l'e-mail lit de la conversation. */
export interface ContextePassage {
  conversationId: string;
  /** Le nom du profil WhatsApp du contact, `null` s'il n'en a pas. */
  nom: string | null;
  waId: string;
  /** Le dernier message du contact, sur WhatsApp ou dans le chat du site, `null` s'il n'a jamais écrit. */
  dernierEntrantLe: Date | null;
}

/** Un numéro masqué : l'indicatif et les deux derniers chiffres, jamais le numéro entier dans un e-mail. */
export function numeroMasque(waId: string): string {
  const chiffres = waId.replace(/\D/g, '');
  if (chiffres.length < 6) return '••••';
  return `+${chiffres.slice(0, 2)} •• •• •• ${chiffres.slice(-2)}`;
}

export function creerPrevenirEquipe(d: {
  contexte(tenantId: string, waId: string): Promise<ContextePassage | null>;
  /** Les passages déjà écrits aujourd'hui pour l'espace (`PLAFOND_TRANSFERTS_JOUR`). */
  transfertsDuJour(tenantId: string): Promise<number>;
  emettre: Emettre;
  /** L'adresse de la conversation dans l'Inbox de la console. */
  lienConversation(tenantId: string, conversationId: string): string;
  /**
   * L'offre de l'espace ouvre-t-elle l'Inbox (la fonction `inbox`) ? Sinon (la Free), l'e-mail dit de répondre depuis
   * Claude ou l'application, et son bouton mène à l'offre (`transfert_equipe_free`) : celui de l'Inbox mènerait à une
   * page fermée.
   */
  inboxOuverte(tenantId: string): Promise<boolean>;
  /** La page de l'offre, le bouton de la version sans Inbox. */
  lienOffre: string;
  now?: () => Date;
}): (tenantId: string, waId: string) => Promise<void> {
  return async (tenantId, waId) => {
    try {
      const c = await d.contexte(tenantId, waId);
      if (c === null || c.dernierEntrantLe === null) return;
      const maintenant = (d.now ? d.now() : new Date()).getTime();
      const depuis = maintenant - c.dernierEntrantLe.getTime();
      if (depuis > ATTENTE_RECENTE_MS || depuis < -60_000) return;
      if ((await d.transfertsDuJour(tenantId)) >= PLAFOND_TRANSFERTS_JOUR) {
        journaliser('info', 'passage_equipe_plafond_atteint', { tenantId });
        return;
      }
      // Une offre illisible garde l'e-mail d'aujourd'hui, comme le cache des offres se replie sur l'Entreprise.
      const avecInbox = await d.inboxOuverte(tenantId).catch(() => true);
      // Un visiteur du site n'a ni numéro à masquer ni fenêtre de 24 heures : son code court, et sa version de l'e-mail.
      const visiteur = estAdresseDeVisiteur(c.waId);
      const contact = c.nom?.trim() || (visiteur ? codeDuVisiteur(c.waId) : numeroMasque(c.waId));
      const finFenetre = new Date(c.dernierEntrantLe.getTime() + FENETRE_MS).toISOString();
      const lienConversation = avecInbox ? d.lienConversation(tenantId, c.conversationId) : '';
      await d.emettre({
        tenantId, a: 'admins',
        // Le message qui attend : deux passages pour le même message n'envoient qu'un e-mail.
        occasion: `attente:${c.conversationId}:${c.dernierEntrantLe.toISOString()}`,
        ...(visiteur ? { cle: 'transfert_equipe_site', valeurs: { contact, lien_conversation: lienConversation } } : avecInbox
          ? { cle: 'transfert_equipe', valeurs: { contact, fin_fenetre: finFenetre, lien_conversation: lienConversation } }
          : { cle: 'transfert_equipe_free', valeurs: { contact, fin_fenetre: finFenetre, lien_offre: d.lienOffre } }),
      });
    } catch (err) {
      journaliser('error', 'alerte_passage_equipe_impossible', { err, tenantId });
    }
  };
}
