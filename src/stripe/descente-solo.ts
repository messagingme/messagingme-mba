import { creerAbonnementSolo, StripeError, type TransportStripe } from './client';
import { ecartDePrix } from './prix';
import { lienTableauStripe } from './liens';
import type { IssueEnregistrementPro, PeriodiciteOffre } from '../offres/abonnements-offre.pg';
import { journaliser } from '../lib/journal';
import type { Devise } from '../../web/lib/partage/devises';

/**
 * LE SOLO CRÉÉ À LA FIN D'UN PRO DESCENDU (spec Solo, lot 1b, décision de Julien du 2026-12-16). Descendre du Pro au Solo,
 * c'est RÉSILIER le Pro à l'échéance (le chemin existant : le numéro fourni repasse en numéro seul payé à part, l'historique
 * garde sa grâce), puis créer ici, quand le webhook voit la fin, un abonnement Solo sur la carte et le client du Pro.
 *
 * Appelé à chaque `customer.subscription.deleted` d'un Pro marqué `descente_solo`, rejeux compris : la clé d'idempotence est
 * celle du Pro fini, et Stripe rend la même création. Un refus de Stripe (carte refusée, prix incohérent) ne lève jamais :
 * l'espace reste en Free et Julien est prévenu. Une panne de base lève, donc 5xx, et Stripe rejoue.
 */
export interface DepsDescenteSolo {
  /** Stripe sur l'instance : la clé, son mode et le transport ; `null` = pas configuré. */
  stripe: { cle: string; livemode: boolean; transport: TransportStripe } | null;
  /** Les deux prix du Solo (`STRIPE_PRIX_SOLO_MOIS`, `_AN`) ; vides = pas en vente. */
  prixSoloMois: string;
  prixSoloAn: string;
  /** Enregistre le Solo créé comme le webhook le ferait (`PgAbonnementsOffreStore.enregistrer`). */
  enregistrer(a: {
    tenantId: string; abonnementId: string; periodicite: PeriodiciteOffre; livemode: boolean; periodeFin: Date | null; formule: 'solo';
  }): Promise<IssueEnregistrementPro>;
  invalider(tenantId: string): void;
  alerter(texte: string): Promise<void>;
  /**
   * L'espace a-t-il déjà un abonnement d'offre vivant (`PgAbonnementsOffreStore.vivant`) ? 🔴 Lu AVANT Stripe (rouge 1 de la
   * relecture du lot 1b) : un `deleted` rejoué au-delà des 24 h de la clé d'idempotence créerait sinon un second Solo, payé.
   */
  abonnementVivant(tenantId: string): Promise<boolean>;
}

export interface FinDuProDescendu {
  tenantId: string;
  abonnementPro: string;
  livemode: boolean;
  periodicite: PeriodiciteOffre;
  customerId: string | null;
  carte: string | null;
  /** La devise du Pro fini : le Solo la garde. `null` si Stripe n'en dit aucune des nôtres. */
  devise: Devise | null;
}

export type IssueDescenteSolo = 'cree' | 'deja' | 'a_la_main' | 'en_cours' | 'doublon';

export async function creerSoloApresDescente(d: DepsDescenteSolo, f: FinDuProDescendu): Promise<IssueDescenteSolo> {
  const lien = lienTableauStripe('subscriptions', f.abonnementPro, f.livemode);
  const aLaMain = async (pourquoi: string): Promise<'a_la_main'> => {
    journaliser('error', 'descente_solo_impossible', { tenantId: f.tenantId, pro: f.abonnementPro, pourquoi });
    await d.alerter(`Descente en Solo de l'espace ${f.tenantId} : le Pro ${f.abonnementPro} est fini, mais le Solo n'a pas pu être créé (${pourquoi}). L'espace est en Free : à créer à la main sur sa carte, ou à prévenir. ${lien}`);
    return 'a_la_main';
  };
  const s = d.stripe;
  const prix = f.periodicite === 'an' ? d.prixSoloAn : d.prixSoloMois;
  if (s === null || s.livemode !== f.livemode) return aLaMain('Stripe n’est pas configuré dans le mode de ce Pro');
  if (prix === '') return aLaMain('le Solo n’est pas en vente, ses prix ne sont pas posés');
  if (f.customerId === null || f.carte === null) return aLaMain('le Pro n’avait ni client ni carte lisibles');
  if (f.devise === null) return aLaMain('la devise du Pro n’est pas l’une des nôtres');
  // Déjà fait (un rejeu), ou un autre abonnement vit : rien n'est créé, rien n'est prélevé.
  if (await d.abonnementVivant(f.tenantId)) return 'deja';
  try {
    // 🔴 Le prix recoupé avec la grille, comme à l'ouverture d'un paiement : un prix mal posé ne se prélève jamais.
    const ecart = await ecartDePrix(s, { prix, article: 'solo', periodicite: f.periodicite, devise: f.devise });
    if (ecart !== null) return aLaMain(`le prix ${prix} ne recoupe pas la grille du Solo en ${f.devise}`);
    const cree = await creerAbonnementSolo(s.transport, {
      cle: s.cle, tenantId: f.tenantId, customerId: f.customerId, prix, devise: f.devise, carte: f.carte, periodicite: f.periodicite,
      idempotence: `descente-solo-${f.abonnementPro}`,
    });
    const issue = await d.enregistrer({
      tenantId: f.tenantId, abonnementId: cree.id, periodicite: f.periodicite, livemode: f.livemode, periodeFin: cree.periodeFin, formule: 'solo',
    });
    if (issue.etat === 'doublon') {
      await d.alerter(`Descente en Solo de l'espace ${f.tenantId} : le Solo ${cree.id} est créé chez Stripe, mais l'espace a déjà un abonnement d'offre vivant. À annuler et rembourser. ${lienTableauStripe('subscriptions', cree.id, f.livemode)}`);
      return 'doublon';
    }
    d.invalider(f.tenantId);
    journaliser('info', 'descente_solo_faite', { tenantId: f.tenantId, pro: f.abonnementPro, solo: cree.id });
    await d.alerter(`Descente en Solo faite : espace ${f.tenantId}, Pro ${f.abonnementPro} fini, Solo ${cree.id} (${f.periodicite === 'an' ? 'annuel' : 'mensuel'}).`);
    return 'cree';
  } catch (err) {
    if (!(err instanceof StripeError)) throw err;
    if (err.code === 'idempotency_key_in_use') return 'en_cours';
    // Une panne passagère (réseau, 5xx) se rejoue : l'événement échoue, Stripe le renvoie, la clé et le garde du vivant
    // empêchent un double prélèvement (jaune de la relecture du lot 1b). Un refus (carte, prix) ne se rejoue pas.
    if (err.status === null || err.status === undefined || err.status >= 500) throw err;
    return aLaMain(`Stripe refuse : ${err.status ?? 'réseau'}${err.code ? `, ${err.code}` : ''}`);
  }
}
