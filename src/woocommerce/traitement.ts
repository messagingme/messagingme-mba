import { createHash } from 'node:crypto';
import { journaliser } from '../lib/journal';
import { messageDe } from '../lib/erreur';
import { moisDeParis } from '../offres/compteurs';
import { MAX_OPT_IN_SOURCE } from '../api/contacts-upsert';
import { CLE_IDEMPOTENCE_MAX } from '../api/idempotence';
import type { Emission } from '../emails-produit/emission';
import type { TemplateParam } from '../crm/template';
import type { SourceOffres } from '../offres/offre.pg';
import { envoyerPremierBloc, pontSelonLOffre, type DepsEnvoiShopify, type IssueShopify } from '../shopify/envoi';
import { choisirSource, FENETRE_ATTRIBUTION_JOURS } from '../shopify/attribution';
import { modeleDesUtm } from '../links/utm';
import { premierBloc, type LecturesPremierBloc } from '../shopify/premier-bloc';
import type { PgShopifyStore } from '../shopify/store.pg';
import type { PgVentesStore } from '../shopify/ventes.pg';
import type { PgJoignabiliteStore } from '../shopify/joignabilite.pg';
import { DONNEES_PAR_AUTOMATION_WOO, type AutomationWoo, type DonneeWoo } from '../../web/lib/partage/woocommerce-messages';
import { prenomDeSecours } from '../../web/lib/partage/shopify-messages';
import {
  automationsDues, datePaiementWoo, detailsDeCommandeWoo, idCommandeWoo, telephoneDeCommandeWoo, utmDeCommandeWoo, valeursDeLaCommande, type CommandeWoo,
} from './commande';
import { nomDansCampagnesWoo, origineWoo } from './lignes';
import { attestationEnVigueurWoo } from './lignes-gestion';
import type { PgWooStore } from './store.pg';

/**
 * LE TRAITEMENT D'UNE COMMANDE WOOCOMMERCE (plan 2026-12-06, lot 2, tâche 4) : reçue par un webhook (`order.created`,
 * `order.updated`) ou relue par la relecture de sûreté (tâche 6), la même fonction. Le schéma de Shopify (`servir`,
 * `src/shopify/traitement.ts`) : pour chaque automation que la commande déclenche, la ligne allumée, la réservation de
 * l'événement par sa clé métier, le premier bloc PUBLIÉ du scénario par l'envoi public (jamais le moteur de scénario),
 * le pont du parcours quand le bloc a une suite, la commande rattachée à la fiche.
 *
 * 🔴 UNE MÊME COMMANDE ARRIVE PLUSIEURS FOIS (cas 1 du plan) : `order.created`, chaque `order.updated`, puis la relecture.
 * La réservation (`woocommerce_evenements`, clé `woocommerce:<adresse>:<automation>:<id>`) ne laisse servir qu'UNE fois
 * chaque automation ; l'envoi est en plus protégé par sa clé d'idempotence.
 *
 * 🔴 RIEN NE PART POUR UNE COMMANDE PAYÉE AVANT LE BRANCHEMENT (elle relève du rattrapage, lot 3), ni pour un fait de plus de
 * `FRAICHEUR_MAX_MS` : après une panne, la relecture enregistre ces commandes sans message (`trop_ancienne`), un client ne
 * reçoit pas sa confirmation deux jours après.
 *
 * 🔴 CHAQUE ENVOI ÉCRIT LA FICHE CONSENTANTE sur la foi de l'attestation du marchand (lot 1), source `woocommerce:<adresse>`,
 * et `appliquerConsentement` ne lève jamais un STOP (chemin partagé).
 */

/** Un fait plus ancien ne fait plus partir de message : la relecture le note `trop_ancienne`. */
export const FRAICHEUR_MAX_MS = 6 * 3_600_000;

export interface BoutiqueWoo {
  tenantId: string;
  adresse: string;
  etat: 'connectee' | 'coupee';
  /** Le branchement : une commande payée avant ne déclenche rien. */
  commandesDepuis: number;
}

export interface DepsTraitementWoo {
  store: Pick<PgWooStore, 'ligne' | 'attestation' | 'reserverEvenement' | 'noterIssue' | 'libererEvenement' | 'noterDernierEvenement'>;
  /** Le magasin Shopify, ENTIER : ses tables de commandes sont communes (`shopify_commandes`, identifiants `wc:<id>`). */
  commandes: Pick<PgShopifyStore, 'lierCommande'>;
  envoyer: DepsEnvoiShopify['envoyer'];
  filiere: DepsEnvoiShopify['filiere'];
  /** Ce que lit le premier bloc d'une ligne : les magasins des scénarios et des indices, ENTIERS. */
  lectures: LecturesPremierBloc;
  /** L'offre de l'espace (cache court) : le pont ne se pose qu'avec la fonction `scenarios`. */
  offres: SourceOffres;
  /** La fiche vivante d'un numéro E.164 dans l'espace, ou `null`. */
  ficheParTelephone(tenantId: string, e164: string): Promise<string | null>;
  /** Les ventes attribuées : les touches d'un contact, la vente figée. */
  ventes: Pick<PgVentesStore, 'touches' | 'enregistrer' | 'derniereToucheDuModele' | 'derniereCampagneDuModele'>;
  /** L'expédition d'une commande (lot 3) : la fiche et l'agent IA disent « expédiée le ». */
  joignabilite: Pick<PgJoignabiliteStore, 'noterExpedition'>;
  emails: { emettre(e: Emission): Promise<unknown> };
  /** La page Offre de la console, pour l'e-mail de la limite de contacts. */
  pageOffre: string;
}

/** Ce que devient une automation d'une commande. `a_reessayer` : un autre traitement la tient, ou une panne l'a libérée. */
export type IssueCommandeWoo =
  | Exclude<IssueShopify, 'en_cours'> | 'sans_telephone' | 'donnee_manquante' | 'premier_message_absent' | 'trop_ancienne'
  | 'deja_servie' | 'ligne_eteinte' | 'sans_attestation' | 'avant_branchement' | 'a_reessayer';

export interface ServiceWoo { automation: AutomationWoo; issue: IssueCommandeWoo }

/** La clé d'idempotence de l'envoi : la clé métier, ou son empreinte quand une adresse très longue la ferait dépasser. */
export function cleDEnvoi(cle: string): string {
  return cle.length <= CLE_IDEMPOTENCE_MAX ? cle : `woocommerce:${createHash('sha256').update(cle).digest('hex')}`;
}

/** Une donnée que le premier bloc demande et que la commande ne remplit pas : rien ne part, jamais l'exemple à la place. */
export function donneeManquanteWoo(params: readonly TemplateParam[], automation: AutomationWoo, valeurs: Partial<Record<DonneeWoo, string>>): boolean {
  const permises: readonly string[] = DONNEES_PAR_AUTOMATION_WOO[automation];
  return params.some((p) => p.source.type === 'variable'
    && (!permises.includes(p.source.key) || valeurs[p.source.key as DonneeWoo] === undefined));
}

/**
 * Traite une commande : l'attribution de la vente (au mieux), puis chaque automation due. Ne lève jamais : une panne
 * libère la réservation et rend `a_reessayer` (le webhook répond alors 503, la relecture ne fait pas avancer sa marque).
 */
export async function traiterCommandeWoo(
  deps: DepsTraitementWoo, b: BoutiqueWoo, c: CommandeWoo, maintenant: number,
): Promise<ServiceWoo[]> {
  if (b.etat !== 'connectee') return [];
  const dues = automationsDues(c);
  const expediee = dues.find((d) => d.automation === 'commande_expediee');
  if (expediee !== undefined) await noterExpeditionAuMieux(deps, b, c, expediee.le);
  const payee = dues.find((d) => d.automation === 'commande_payee');
  if (payee !== undefined && payee.le >= b.commandesDepuis && maintenant - payee.le <= FRAICHEUR_MAX_MS) {
    await attribuerAuMieux(deps, b, c, payee.le);
  }
  const issues: ServiceWoo[] = [];
  for (const d of dues) issues.push({ automation: d.automation, issue: await servir(deps, b, c, d.automation, d.le, maintenant) });
  return issues;
}

async function servir(
  deps: DepsTraitementWoo, b: BoutiqueWoo, c: CommandeWoo, automation: AutomationWoo, le: number, maintenant: number,
): Promise<IssueCommandeWoo> {
  // Payée avant le branchement : rien ne s'écrit (le rattrapage du lot 3). L'expédition suit la même borne, par son paiement.
  if (le < b.commandesDepuis || (datePaiementWoo(c) ?? le) < b.commandesDepuis) return 'avant_branchement';
  const ligne = await deps.store.ligne(b.tenantId, automation);
  // Aucune ligne allumée : rien ne s'écrit, pas même une fiche (elle compterait dans la limite de l'offre).
  if (!ligne || !ligne.actif) return 'ligne_eteinte';
  // 🔴 L'attestation EN VIGUEUR pour CETTE adresse (relecture du lot 2) : une ligne allumée pour une autre boutique de
  // l'espace n'envoie rien ici. Rien ne s'écrit, comme pour une ligne éteinte.
  if ((await attestationEnVigueurWoo(deps, b.tenantId, b.adresse)) === null) return 'sans_attestation';
  const cle = origineWoo(b.adresse, automation, c.id);
  const resa = await deps.store.reserverEvenement(b.tenantId, cle, automation);
  if (resa === 'servi') return 'deja_servie';
  if (resa === 'en_cours') return 'a_reessayer';
  try {
    let issue: IssueCommandeWoo | 'en_cours';
    const telephone = telephoneDeCommandeWoo(c);
    if (maintenant - le > FRAICHEUR_MAX_MS) issue = 'trop_ancienne';
    else {
      const bloc = await premierBloc(deps.lectures, b.tenantId, ligne.workflowId, 'woocommerce');
      if (bloc.etat !== 'pret') issue = 'premier_message_absent';
      else if (telephone === null) issue = 'sans_telephone';
      else {
        // Un prénom absent prend son mot de secours ; les autres données manquent vraiment.
        const valeurs = valeursDeLaCommande(c, bloc.langue);
        valeurs.first_name ??= prenomDeSecours(bloc.langue);
        issue = donneeManquanteWoo(bloc.params, automation, valeurs)
          ? 'donnee_manquante'
          : await envoyerPremierBloc(deps, {
            tenantId: b.tenantId, cle: cleDEnvoi(cle), nomLigne: nomDansCampagnesWoo(automation, valeurs.order_number ?? `#${c.id}`),
            modele: bloc.modele, langue: bloc.langue, params: bloc.params, documentDuBloc: bloc.documentDuBloc, valeurs, telephone,
            sourceConsentement: `woocommerce:${b.adresse}`.slice(0, MAX_OPT_IN_SOURCE), neeDe: 'woocommerce',
            parcoursEvenement: await pontSelonLOffre(deps.offres, b.tenantId, bloc, cle, 'evenement_woocommerce'),
          });
      }
    }
    // Un autre traitement tient la même clé d'envoi : le laisser finir, la livraison suivante ou la relecture reviendra.
    if (issue === 'en_cours') return 'a_reessayer';
    await deps.store.noterIssue(b.tenantId, cle, issue);
    if (issue !== 'trop_ancienne' && telephone !== null) await lierAuMieux(deps, b, c, telephone, maintenant);
    if (issue === 'limite_contacts') {
      await deps.emails.emettre({
        cle: 'woocommerce_limite_contacts', tenantId: b.tenantId, a: 'admins',
        occasion: moisDeParis(maintenant), valeurs: { boutique: b.adresse, lien_offre: deps.pageOffre },
      });
    }
    await deps.store.noterDernierEvenement(b.tenantId);
    return issue;
  } catch (err) {
    // Rien n'est perdu : la réservation repart, et l'envoi qui aurait pu partir est protégé par sa clé.
    journaliser('error', 'woocommerce_traitement_en_echec', { tenantId: b.tenantId, automation, erreur: messageDe(err) });
    await deps.store.libererEvenement(b.tenantId, cle).catch(() => undefined);
    return 'a_reessayer';
  }
}

/**
 * L'expédition de la commande (lot 3), à sa date de fin : la fiche et l'agent IA la disent. Au mieux, comme la commande sur
 * la fiche : une panne se journalise, le message compte plus. Rejouée, elle garde la première date.
 */
async function noterExpeditionAuMieux(deps: DepsTraitementWoo, b: BoutiqueWoo, c: CommandeWoo, le: number): Promise<void> {
  try {
    await deps.joignabilite.noterExpedition(b.tenantId, idCommandeWoo(c), new Date(le));
  } catch (err) {
    journaliser('warn', 'woocommerce_expedition_non_notee', { tenantId: b.tenantId, erreur: messageDe(err) });
  }
}

/** La commande sur la fiche du numéro, si elle existe : au mieux, une panne se journalise. */
async function lierAuMieux(deps: DepsTraitementWoo, b: BoutiqueWoo, c: CommandeWoo, telephone: string, maintenant: number): Promise<void> {
  try {
    const fiche = await deps.ficheParTelephone(b.tenantId, telephone);
    if (fiche !== null) await deps.commandes.lierCommande(b.tenantId, idCommandeWoo(c), null, fiche, detailsDeCommandeWoo(c, maintenant));
  } catch (err) {
    journaliser('warn', 'woocommerce_commande_non_notee', { tenantId: b.tenantId, erreur: messageDe(err) });
  }
}

/**
 * L'ATTRIBUTION D'UNE COMMANDE PAYÉE (`choisirSource`, la règle de Shopify, sans panier relancé : il n'existe pas chez
 * WooCommerce). La preuve par UTM (lot 3) se lit SUR LA COMMANDE, à la réception, sans relecture différée : WooCommerce y
 * note la visite qui l'a amenée. Nos UTM nomment un modèle ; la vente revient à la dernière touche de ce modèle sur la
 * fiche, ou, sans fiche, à la dernière CAMPAGNE de l'espace qui l'a envoyé (jamais une automation), comme chez Shopify.
 * Sans fiche ni preuve, rien ne s'écrit. Au mieux : une panne se journalise, la confirmation compte plus. Rejouée (chaque
 * `order.updated` des six premières heures), elle réécrit la même commande et trouve la vente déjà figée.
 */
async function attribuerAuMieux(deps: DepsTraitementWoo, b: BoutiqueWoo, c: CommandeWoo, payeeLe: number): Promise<void> {
  try {
    const telephone = telephoneDeCommandeWoo(c);
    const contactId = telephone === null ? null : await deps.ficheParTelephone(b.tenantId, telephone);
    const modele = modeleDesUtm(utmDeCommandeWoo(c));
    if (contactId === null && modele === null) return;
    const details = detailsDeCommandeWoo(c, payeeLe);
    if (contactId !== null) await deps.commandes.lierCommande(b.tenantId, idCommandeWoo(c), null, contactId, details);
    if (details.montant === null || details.devise === null) return;
    const jusqua = new Date(payeeLe);
    const filiereApplication = (await deps.filiere(b.tenantId)) === 'application';
    const toucheUtm = modele === null ? null : contactId === null
      ? await deps.ventes.derniereCampagneDuModele(b.tenantId, modele, jusqua, filiereApplication)
      : await deps.ventes.derniereToucheDuModele(b.tenantId, contactId, modele, jusqua, filiereApplication);
    if (contactId === null && toucheUtm === null) return;
    const touches = contactId === null ? [] : await deps.ventes.touches(
      b.tenantId, contactId, new Date(payeeLe - FENETRE_ATTRIBUTION_JOURS * 86_400_000), jusqua, filiereApplication,
    );
    const vente = choisirSource({ payeeLe: jusqua, touches, panierRelance: null, toucheUtm });
    if (vente !== null) {
      await deps.ventes.enregistrer(b.tenantId, {
        commandeId: idCommandeWoo(c), contactId, montant: details.montant, devise: details.devise, payeeLe: jusqua, test: false, ...vente,
      });
    }
  } catch (err) {
    journaliser('error', 'woocommerce_attribution_en_echec', { tenantId: b.tenantId, erreur: messageDe(err) });
  }
}
