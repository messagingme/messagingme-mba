import { nomDeLOffre, type NomOffre } from './offre';
import { titreOption } from './options-agence';
import { ACTIONS_JOURNAL } from './partage/actions-journal';
import type { ActionHistoriqueAgence, LigneHistoriqueAgence } from './partage/historique-agence';

type T = (fr: string, en: string) => string;
export interface Formats { t: T; euros: (centimes: number) => string; jour: (iso: string) => string }

const nombre = (v: unknown): number => (typeof v === 'number' ? v : 0);
const formule = (v: unknown, t: T): string => (v === 'base' ? nomDeLOffre('free', t) : v === 'solo' || v === 'pro' ? nomDeLOffre(v as NomOffre, t) : String(v ?? ''));

const option = (v: unknown, t: T): string => (v === 'support' || v === 'widget' ? titreOption(v, t) : String(v ?? ''));

/** Ce que paie un abonnement d'agence, ou une de ses factures : une formule, une ligne de crédit, une option. Vide : la carte seule, ou une ligne d'avant. */
export function titreVendu(d: { objet?: unknown; formule?: unknown }, t: T): string {
  return d.objet === 'client' ? (d.formule === undefined ? t('Formule', 'Plan') : formule(d.formule, t))
    : d.objet === 'ligne' ? t('Ligne de crédit', 'Credit line') : d.objet === undefined || d.objet === 'agence' ? '' : option(d.objet, t);
}

function ia(d: Record<string, unknown>, f: Formats): string {
  if (d.ia === 'budget') {
    const somme = f.euros(nombre(d.euros) * 100);
    return f.t(`IA : budget de ${somme} donné`, `AI: budget of ${somme} given`);
  }
  return d.ia === 'illimite' ? f.t('IA : sans limite', 'AI: no limit') : f.t('IA : arrêtée', 'AI: turned off');
}

/** Ce qui s'est passé, en une phrase : la même à l'écran, dans le CSV et dans le PDF. Une action inconnue se lit par son libellé du journal. */
export function phraseHistorique(l: Pick<LigneHistoriqueAgence, 'action' | 'detail' | 'microEur'>, f: Formats): string {
  const { t, euros, jour } = f;
  const d = l.detail;
  const somme = euros(nombre(l.microEur) / 10_000);
  const vendu = titreVendu(d, t) || t('Abonnement', 'Subscription');
  const phrases: Partial<Record<ActionHistoriqueAgence, () => string>> = {
    'agence.carte_enregistree': () => t('Carte enregistrée', 'Card saved'),
    'agence.abonnement_pris': () => t(`${vendu} : abonnement commencé, ${euros(nombre(d.centimes))} par mois, HT`, `${vendu}: subscription started, ${euros(nombre(d.centimes))} per month, excl. VAT`),
    'agence.abonnement_change': () => t(`${vendu} : ${euros(nombre(d.centimesAvant))} → ${euros(nombre(d.centimes))} par mois, HT`,
      `${vendu}: ${euros(nombre(d.centimesAvant))} → ${euros(nombre(d.centimes))} per month, excl. VAT`),
    'agence.resiliation_prevue': () => t(`${vendu} : arrêt demandé, payé jusqu’au ${jour(String(d.le))}`, `${vendu}: stop requested, paid until ${jour(String(d.le))}`),
    'agence.resiliation_retiree': () => t(`${vendu} : arrêt annulé, l’abonnement continue`, `${vendu}: stop cancelled, the subscription continues`),
    'agence.abonnement_fini': () => (d.raison === 'impaye' ? t(`${vendu} : abonnement arrêté, impayé`, `${vendu}: subscription stopped, unpaid`)
      : t(`${vendu} : abonnement terminé`, `${vendu}: subscription ended`)),
    'agence.facture_payee': () => (titreVendu(d, t) === '' ? t('Facture payée', 'Invoice paid') : t(`Facture payée : ${vendu}`, `Invoice paid: ${vendu}`)),
    'agence.paiement_refuse': () => t(`${vendu} : paiement refusé`, `${vendu}: payment declined`),
    'agence.suspendue': () => t('Impayé : vos clients sont passés en Free', 'Unpaid: your clients moved to Free'),
    'agence.rouverte': () => t('Paiement reçu : vos clients retrouvent leur formule', 'Payment received: your clients get their plans back'),
    'agence.option_prise': () => t(`Option ajoutée : ${option(d.option, t)}`, `Option added: ${option(d.option, t)}`),
    'agence.option_arretee': () => t(`Option arrêtée : ${option(d.option, t)}`, `Option stopped: ${option(d.option, t)}`),
    'agence.ligne_prise': () => t('Ligne de crédit ajoutée', 'Credit line added'),
    'agence.ligne_arretee': () => (typeof d.jusquAu === 'string'
      ? t(`Ligne de crédit arrêtée, elle finit le ${jour(d.jusquAu)}`, `Credit line stopped, it ends on ${jour(d.jusquAu)}`)
      : t('Ligne de crédit arrêtée', 'Credit line stopped')),
    'agence.client_cree': () => t(`Client ajouté, en ${formule(d.formule, t)}`, `Client added, on ${formule(d.formule, t)}`),
    'agence.formule_changee': () => t(`Formule : ${formule(d.formuleAvant, t)} → ${formule(d.formule, t)}`, `Plan: ${formule(d.formuleAvant, t)} → ${formule(d.formule, t)}`),
    'agence.ia_reglee': () => ia(d, f),
    'agence.marque_publiee': () => t('Marque mise en ligne', 'Brand published'),
    'agence.domaine_ouvert': () => t(`Domaine ouvert : ${String(d.domaine)}`, `Domain opened: ${String(d.domaine)}`),
    'agence.domaine_retire': () => t(`Domaine retiré : ${String(d.domaine)}`, `Domain removed: ${String(d.domaine)}`),
    'credit.achat': () => t(`Crédit IA acheté : ${somme}`, `AI credit bought: ${somme}`),
    'credit.recharge': () => t(`Crédit IA ajouté par Messaging Me : ${somme}`, `AI credit added by Messaging Me: ${somme}`),
    'ligne.achat': () => t(`Ligne de crédit rechargée : ${somme}`, `Credit line topped up: ${somme}`),
    'ligne.recharge': () => t(`Ligne de crédit rechargée par Messaging Me : ${somme}`, `Credit line topped up by Messaging Me: ${somme}`),
    'credit.offert': () => t(`Crédit IA offert : ${somme}`, `Free AI credit: ${somme}`),
  };
  const libelle = ACTIONS_JOURNAL[l.action];
  return phrases[l.action as ActionHistoriqueAgence]?.() ?? (libelle ? t(...libelle) : l.action);
}

/** La somme d'une ligne, en euros : une facture payée (TTC), un Crédit IA, une recharge de ligne. `null` ailleurs. */
export function sommeHistorique(l: Pick<LigneHistoriqueAgence, 'action' | 'detail' | 'microEur'>): number | null {
  if (l.microEur !== null) return l.microEur / 1_000_000;
  return l.action === 'agence.facture_payee' ? nombre(l.detail.centimes) / 100 : null;
}
