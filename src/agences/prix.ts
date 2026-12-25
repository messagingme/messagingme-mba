import { PRIX_PRO_HT_CENTIMES, PRIX_SOLO_HT_CENTIMES } from '../offres/offres';
import type { OptionAgence } from '../../web/lib/partage/options-agence';
import type { AbonnementVendu, EtatDuCompte, Vendu } from './abonnement.pg';

/**
 * CE QUE PAIE UNE AGENCE, en centimes HT par mois : son espace est gratuit, elle paie chacun de ses clients en Solo ou en Pro
 * dont le numéro est relié (un client en Free, ou sans numéro, ne coûte rien). Le premier est au prix normal, les suivants au
 * tarif agence. `agence` est la ligne à 0 € qui porte la carte ; `options`, ce qu'elle ajoute pour elle-même. Relu et recoupé chez Stripe avant d'écrire.
 */
export const PRIX_AGENCE_HT_CENTIMES = {
  agence: 0, solo: 1_000, pro: 3_000, premier: { solo: PRIX_SOLO_HT_CENTIMES.mois, pro: PRIX_PRO_HT_CENTIMES.mois },
  /** La ligne de crédit d'un client en Pro (0386), en plus de sa formule. */
  ligne: 2_000,
  options: { support: 10_000, widget: 900 } satisfies Record<OptionAgence, number>,
} as const;

/** Un renouvellement impayé : ce délai avant que l'agence soit suspendue et ses clients repassés en Free. */
export const DELAI_IMPAYE_AGENCE_JOURS = 14;

export function prixCentimes(v: Vendu): number {
  if (v.objet === 'client') return (v.premier ? PRIX_AGENCE_HT_CENTIMES.premier : PRIX_AGENCE_HT_CENTIMES)[v.formule];
  return v.objet === 'ligne' ? PRIX_AGENCE_HT_CENTIMES.ligne : PRIX_AGENCE_HT_CENTIMES.options[v.objet];
}

/** Ce qui se vend une seule fois à la fois : un client, sa ligne, une option. */
export const cleDe = (v: Vendu): string => ('clientId' in v ? `${v.objet}:${v.clientId}` : v.objet);

/**
 * CE QUE L'AGENCE DOIT AVOIR, client par client : ses clients au numéro relié (le plus ancien d'abord), leurs lignes de crédit, ses options.
 * 🔴 UN SEUL prix normal : il reste au client qui le paie jusqu'à la fin de son dernier mois, puis va au plus ancien. Suspendue, une
 * agence n'a plus rien à payer : ses clients sont en Free.
 */
export function vendusVoulus(e: Pick<EtatDuCompte, 'suspendue' | 'clients' | 'options' | 'vivants'>): Vendu[] {
  if (e.suspendue) return [];
  const porteur = e.vivants.flatMap(({ vendu: v }) => (v.objet === 'client' && v.premier ? [v.clientId] : []))[0] ?? e.clients[0]?.id;
  return [
    ...e.clients.map((c): Vendu => ({ objet: 'client', clientId: c.id, formule: c.formule, premier: c.id === porteur })),
    ...e.clients.filter((c) => c.ligne).map((c): Vendu => ({ objet: 'ligne', clientId: c.id })),
    ...e.options.map((objet): Vendu => ({ objet })),
  ];
}

/** Descendre de Pro à Solo se porte dans les trois dernières heures du mois payé : le client garde Pro d'ici là, et remonter ne coûte rien. */
const BAISSE_AVANT_LA_FIN_MS = 3 * 3_600_000;

export type GesteDuCompte =
  | { type: 'creer'; vendu: Vendu }
  | { type: 'arreter' | 'reprendre'; abonnement: AbonnementVendu }
  /** `difference` : la différence des jours restants se paie tout de suite (de Solo à Pro). Sinon, le prix vaut à la prochaine facture. */
  | { type: 'prix'; abonnement: AbonnementVendu; vendu: Vendu; difference: boolean };

/**
 * CE QU'IL FAUT CHANGER CHEZ STRIPE pour que l'agence paie ce qu'elle a, et rien d'autre. 🔴 CHAQUE CLIENT A SON MOIS (Julien, 25 décembre
 * 2026) : ajouté le 10 avril, il est payé jusqu'au 10 mai, puis renouvelé, comme un Solo ou un Pro. Tout mois entamé est dû : un départ
 * s'arrête à la fin de son mois, sans avoir, et un retour avant cette date ne coûte rien. `peutAjouter` : sa carte est là et rien n'est
 * en retard ; sinon, seul ce qui n'ajoute rien à payer se fait.
 */
export function gestesDuCompte(voulus: readonly Vendu[], vivants: readonly AbonnementVendu[], o: { peutAjouter: boolean; maintenant: number }): GesteDuCompte[] {
  const parCle = new Map(vivants.map((a) => [cleDe(a.vendu), a]));
  const gardes = new Set(voulus.map(cleDe));
  const gestes: GesteDuCompte[] = vivants.filter((a) => !gardes.has(cleDe(a.vendu)) && a.finPrevueLe === null).map((abonnement) => ({ type: 'arreter', abonnement }));
  for (const v of voulus) {
    const abonnement = parCle.get(cleDe(v));
    if (abonnement === undefined) {
      if (o.peutAjouter) gestes.push({ type: 'creer', vendu: v });
      continue;
    }
    if (abonnement.finPrevueLe !== null) gestes.push({ type: 'reprendre', abonnement });
    const paye = abonnement.vendu;
    if (v.objet !== 'client' || paye.objet !== 'client') continue;
    if (v.formule === 'pro' && paye.formule === 'solo') {
      // Son premier mois pas encore facturé, il n'y a pas de différence : la première facture part au bon prix.
      if (o.peutAjouter) gestes.push({ type: 'prix', abonnement, vendu: { ...v, premier: paye.premier }, difference: abonnement.periodeFin !== null });
      continue;
    }
    const baisse = v.formule !== paye.formule && (abonnement.periodeFin === null || abonnement.periodeFin.getTime() - o.maintenant <= BAISSE_AVANT_LA_FIN_MS);
    const vendu: Vendu = { ...v, formule: baisse ? v.formule : paye.formule };
    if (prixCentimes(vendu) !== prixCentimes(paye)) gestes.push({ type: 'prix', abonnement, vendu, difference: false });
  }
  return gestes;
}

/** Une ligne du compte d'une agence, telle que la page « Facturation » et Claude la montrent. */
export interface LigneDuCompte {
  objet: Vendu['objet'];
  clientId: string | null;
  /** Le nom du client ; `null` : une option, ou un client supprimé. */
  nom: string | null;
  formule: 'solo' | 'pro' | null;
  premier: boolean;
  /** Son prix au prochain mois, HT ; `0` quand elle s'arrête. */
  centimes: number;
  /** La fin du mois payé ; `null` : la première facture n'est pas encore partie. */
  payeJusquAu: Date | null;
  arretee: boolean;
}

/**
 * Le compte d'une agence, ligne par ligne : ce qui se renouvelle, puis ce qui s'arrête à la fin de son mois. Le total est ce que coûte un
 * mois entier : un client qui s'en va n'y est plus, et le prix normal qu'il portait compte déjà sur le plus ancien des autres. Sans carte
 * vivante, rien de neuf ne se facture : seul ce qu'elle paie déjà se montre.
 */
export function compteDeLAgence(e: EtatDuCompte): { totalCentimes: number; lignes: LigneDuCompte[] } {
  const parCle = new Map(e.vivants.map((a) => [cleDe(a.vendu), a]));
  const presents = new Set(e.clients.map((c) => c.id));
  const restants = e.vivants.filter(({ vendu: v }) => v.objet !== 'client' || presents.has(v.clientId));
  const voulus = vendusVoulus({ ...e, vivants: restants }).filter((v) => e.maitre !== null || parCle.has(cleDe(v)));
  const gardes = new Set(voulus.map(cleDe));
  const noms = new Map(e.clients.map((c) => [c.id, c.nom]));
  const ligne = (v: Vendu, a: AbonnementVendu | undefined, arretee: boolean): LigneDuCompte => ({
    objet: v.objet, clientId: 'clientId' in v ? v.clientId : null, nom: 'clientId' in v ? noms.get(v.clientId) ?? a?.nom ?? null : null,
    formule: v.objet === 'client' ? v.formule : null, premier: v.objet === 'client' && v.premier,
    centimes: arretee ? 0 : prixCentimes(v), payeJusquAu: a?.periodeFin ?? null, arretee,
  });
  const lignes = [
    ...voulus.map((v) => ligne(v, parCle.get(cleDe(v)), false)),
    ...e.vivants.filter((a) => !gardes.has(cleDe(a.vendu))).map((a) => ligne(a.vendu, a, true)),
  ];
  return { totalCentimes: lignes.reduce((n, l) => n + l.centimes, 0), lignes };
}
