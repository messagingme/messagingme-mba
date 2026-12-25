import { PRIX_PRO_HT_CENTIMES, PRIX_SOLO_HT_CENTIMES } from '../offres/offres';
import type { OptionAgence } from '../../web/lib/partage/options-agence';

/**
 * CE QUE PAIE UNE AGENCE, en centimes HT par mois : son espace est gratuit, elle paie chacun de ses clients en Solo ou en Pro
 * dont le numéro est relié (un client en Free, ou sans numéro, ne coûte rien). Le premier est au prix normal, les suivants au
 * tarif agence ; `ligne` et `options` s'ajoutent. Tout se déduit du crédit qu'elle a chargé, le même que celui de l'IA.
 */
export const PRIX_AGENCE_HT_CENTIMES = {
  solo: 1_000, pro: 3_000, premier: { solo: PRIX_SOLO_HT_CENTIMES.mois, pro: PRIX_PRO_HT_CENTIMES.mois },
  /** La ligne de crédit d'un client en Pro (0386), en plus de sa formule. */
  ligne: 2_000,
  options: { support: 10_000, widget: 900 } satisfies Record<OptionAgence, number>,
} as const;

/** Un centime vaut dix mille micro-euros de crédit. */
export const microEurDe = (centimes: number): number => centimes * 10_000;

/** Ce qui se paie au mois : un client en Solo ou en Pro (`premier` : au prix normal), la ligne de crédit d'un client, une option. */
export type Vendu =
  | { objet: 'client'; clientId: string; formule: 'solo' | 'pro'; premier: boolean }
  | { objet: 'ligne'; clientId: string }
  | { objet: OptionAgence };

export function prixCentimes(v: Vendu): number {
  if (v.objet === 'client') return (v.premier ? PRIX_AGENCE_HT_CENTIMES.premier : PRIX_AGENCE_HT_CENTIMES)[v.formule];
  return v.objet === 'ligne' ? PRIX_AGENCE_HT_CENTIMES.ligne : PRIX_AGENCE_HT_CENTIMES.options[v.objet];
}

/** Ce qui se paie une seule fois à la fois : un client, sa ligne, une option. */
export const cleDe = (v: Vendu): string => ('clientId' in v ? `${v.objet}:${v.clientId}` : v.objet);

/** Un mois payé qui court. `nom` : son client, `null` pour une option ou un client supprimé. `depuis` : le début du mois en cours. */
export interface MoisPaye { id: string; vendu: Vendu; nom: string | null; depuis: Date; payeJusquAu: Date }

/**
 * Un client que l'agence paie : en Solo ou en Pro, son numéro relié depuis `depuis`. `ligne` : elle garde sa ligne de crédit, et ses
 * messages passent par elle. `sansCredit` et `ligneSansCredit` : le crédit n'a pas suffi, l'un est en Free, l'autre ne sert plus.
 */
export interface ClientFacture { id: string; nom: string; formule: 'solo' | 'pro'; depuis: Date; ligne: boolean; sansCredit: boolean; ligneSansCredit: boolean }

/** Le compte d'une agence : ce qu'elle a, ce qu'elle a payé, et son crédit. */
export interface EtatDuCompte {
  tenantId: string;
  suspendue: boolean;
  soldeMicroEur: number;
  options: OptionAgence[];
  clients: ClientFacture[];
  vivants: MoisPaye[];
  /** L'IA est ouverte chez un de ses clients au numéro relié : son crédit vide l'arrête. */
  iaOuverte: boolean;
}

export type GesteDuMois =
  /** Un mois de plus se paie : le premier (`mois` nul), ou le suivant. */
  | { type: 'debiter'; vendu: Vendu; centimes: number; mois: MoisPaye | null }
  /** De Solo à Pro en cours de mois : la différence des jours restants. */
  | { type: 'monter'; vendu: Vendu; centimes: number; mois: MoisPaye }
  /** Le mois payé est fini et ne se renouvelle pas : l'agence l'a arrêté, ou son crédit ne suffit pas. */
  | { type: 'finir'; mois: MoisPaye; raison: 'arret' | 'credit' }
  /** Rien n'est payé et le crédit ne suffit pas. */
  | { type: 'manque'; vendu: Vendu; centimes: number };

/** Le client au prix normal, s'il y en a un : il le garde jusqu'à la fin de son dernier mois. */
const porteurDe = (vivants: readonly MoisPaye[]): string | null =>
  vivants.flatMap(({ vendu: v }) => (v.objet === 'client' && v.premier ? [v.clientId] : []))[0] ?? null;

/** La différence de Solo à Pro sur ce qui reste du mois payé, au centime supérieur. */
function differenceCentimes(m: MoisPaye, vers: Vendu, maintenant: Date): number {
  const reste = (m.payeJusquAu.getTime() - maintenant.getTime()) / (m.payeJusquAu.getTime() - m.depuis.getTime());
  return Math.ceil((prixCentimes(vers) - prixCentimes(m.vendu)) * Math.min(1, Math.max(0, reste)));
}

/**
 * CE QUI SE DÉBITE OU FINIT MAINTENANT, et rien d'autre : la même décision pour la passe du worker et pour un geste de l'agence. 🔴 CHAQUE
 * CLIENT A SON MOIS (Julien, 25 décembre 2026) : pris le 10 avril, il est payé jusqu'au 10 mai, puis renouvelé. Un mois entamé est dû : un
 * départ finit à cette date, et un retour avant elle ne coûte rien. 🔴 UN SEUL prix normal à la fois : qui le paie le garde, et quand il
 * n'est plus là, le premier débité le prend. Sans lui, deux clients à 10 € passeraient avec un crédit qui n'en couvre aucun à 15.
 * 🔴 LE CRÉDIT NE DESCEND JAMAIS SOUS ZÉRO ICI : les formules d'abord, la plus ancienne échéance en tête, puis les lignes de crédit, puis
 * les options ; ce qui ne se paie pas s'arrête, le reste passe.
 */
export function gestesDuMois(e: EtatDuCompte, maintenant: Date): GesteDuMois[] {
  const gestes: GesteDuMois[] = [];
  const parCle = new Map(e.vivants.map((m) => [cleDe(m.vendu), m]));
  let solde = e.soldeMicroEur;
  let porteur = porteurDe(e.vivants);
  const payer = (centimes: number): boolean => {
    if (solde < microEurDe(centimes)) return false;
    solde -= microEurDe(centimes);
    return true;
  };
  /** Une chose que l'agence a : payée, ou non. `dejaDit` : elle est déjà marquée sans crédit, le redire n'apprend rien. */
  const regler = (v: Vendu, dejaDit: boolean): boolean => {
    const m = parCle.get(cleDe(v));
    if (m !== undefined && m.payeJusquAu > maintenant) {
      if (v.objet !== 'client' || m.vendu.objet !== 'client' || v.formule === m.vendu.formule || v.formule === 'solo') return true;
      const vendu: Vendu = { ...m.vendu, formule: v.formule };
      const centimes = differenceCentimes(m, vendu, maintenant);
      if (payer(centimes)) gestes.push({ type: 'monter', vendu, centimes, mois: m });
      else if (!dejaDit) gestes.push({ type: 'manque', vendu, centimes });
      return true;
    }
    const vendu: Vendu = v.objet === 'client' ? { ...v, premier: porteur === null || porteur === v.clientId } : v;
    const centimes = prixCentimes(vendu);
    const paye = payer(centimes);
    if (paye) gestes.push({ type: 'debiter', vendu, centimes, mois: m ?? null });
    else if (m !== undefined) gestes.push({ type: 'finir', mois: m, raison: 'credit' });
    else if (!dejaDit) gestes.push({ type: 'manque', vendu, centimes });
    if (vendu.objet === 'client' && vendu.premier) porteur = paye ? vendu.clientId : null;
    return paye;
  };
  /** Ce qu'elle n'a plus, une fois son mois passé. */
  const finirLesAutres = (objets: ReadonlySet<Vendu['objet']>, gardees: ReadonlySet<string>): void => {
    for (const m of e.vivants) {
      if (!objets.has(m.vendu.objet) || gardees.has(cleDe(m.vendu)) || m.payeJusquAu > maintenant) continue;
      gestes.push({ type: 'finir', mois: m, raison: 'arret' });
      if (m.vendu.objet === 'client' && porteur === m.vendu.clientId) porteur = null;
    }
  };

  const clients = (e.suspendue ? [] : e.clients).map((c) => ({ c, v: { objet: 'client', clientId: c.id, formule: c.formule, premier: false } as const }));
  finirLesAutres(new Set(['client']), new Set(clients.map(({ v }) => cleDe(v))));
  const echeance = ({ c, v }: (typeof clients)[number]): number => (parCle.get(cleDe(v))?.payeJusquAu ?? c.depuis).getTime();
  const payes = clients.sort((a, b) => echeance(a) - echeance(b)).filter(({ c, v }) => regler(v, c.sansCredit));
  const lignes = payes.filter(({ c }) => c.ligne).map(({ c }) => ({ c, v: { objet: 'ligne', clientId: c.id } as const }));
  const options = e.suspendue ? [] : e.options.map((objet): Vendu => ({ objet }));
  for (const { c, v } of lignes) regler(v, c.ligneSansCredit);
  for (const v of options) regler(v, false);
  finirLesAutres(new Set(['ligne', 'support', 'widget']), new Set([...lignes.map(({ v }) => v), ...options].map(cleDe)));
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
  /** Son prix au prochain débit, HT ; `0` quand elle s'arrête. */
  centimes: number;
  /** La fin du mois payé, qui est la date du prochain débit ; `null` : rien n'est encore débité. */
  payeJusquAu: Date | null;
  arretee: boolean;
  /** Le crédit n'a pas suffi : le client est en Free, la ligne ne sert plus. Elle reprend à la recharge. */
  sansCredit: boolean;
}

/** Le premier jour que le crédit ne couvre pas, et ce qu'il manque pour le mois qui vient. */
export interface ManqueDeCredit { le: Date; centimes: number }

export interface CompteDeLAgence { soldeMicroEur: number; totalCentimes: number; lignes: LigneDuCompte[]; manque: ManqueDeCredit | null }

/**
 * Le compte d'une agence : son crédit, puis ligne par ligne ce qui se renouvelle et ce qui s'arrête à la fin de son mois. Le total est ce
 * que coûte un mois entier : un client qui s'en va n'y est plus, et le prix normal qu'il portait compte déjà sur le prochain débité.
 */
export function compteDeLAgence(e: EtatDuCompte): CompteDeLAgence {
  const parCle = new Map(e.vivants.map((m) => [cleDe(m.vendu), m]));
  const clients = e.suspendue ? [] : [...e.clients];
  const date = (c: ClientFacture): number => (parCle.get(`client:${c.id}`)?.payeJusquAu ?? c.depuis).getTime();
  clients.sort((a, b) => date(a) - date(b));
  const porteur = porteurDe(e.vivants);
  const finDuPorteur = porteur === null || clients.some((c) => c.id === porteur) ? null : parCle.get(`client:${porteur}`)!.payeJusquAu.getTime();
  const premier = finDuPorteur === null ? porteur ?? clients[0]?.id : (clients.find((c) => date(c) >= finDuPorteur) ?? clients[0])?.id;
  const voulus: Array<{ v: Vendu; nom: string | null; sansCredit: boolean }> = [
    ...clients.map((c) => ({ v: { objet: 'client', clientId: c.id, formule: c.formule, premier: c.id === premier } as const, nom: c.nom, sansCredit: c.sansCredit })),
    ...clients.filter((c) => c.ligne).map((c) => ({ v: { objet: 'ligne', clientId: c.id } as const, nom: c.nom, sansCredit: c.sansCredit || c.ligneSansCredit })),
    ...(e.suspendue ? [] : e.options).map((objet) => ({ v: { objet } as const, nom: null, sansCredit: false })),
  ];
  const gardes = new Set(voulus.map(({ v }) => cleDe(v)));
  const ligne = (v: Vendu, nom: string | null, m: MoisPaye | undefined, arretee: boolean, sansCredit: boolean): LigneDuCompte => ({
    objet: v.objet, clientId: 'clientId' in v ? v.clientId : null, nom, formule: v.objet === 'client' ? v.formule : null,
    premier: v.objet === 'client' && v.premier, centimes: arretee ? 0 : prixCentimes(v), payeJusquAu: m?.payeJusquAu ?? null, arretee,
    sansCredit: sansCredit && m === undefined,
  });
  const lignes = [
    ...voulus.map(({ v, nom, sansCredit }) => ligne(v, nom, parCle.get(cleDe(v)), false, sansCredit)),
    ...e.vivants.filter((m) => !gardes.has(cleDe(m.vendu))).map((m) => ligne(m.vendu, m.nom, m, true, false)),
  ];
  return { soldeMicroEur: e.soldeMicroEur, totalCentimes: lignes.reduce((n, l) => n + l.centimes, 0), lignes, manque: manqueDe(e.soldeMicroEur, lignes) };
}

/** Les débits à venir se suivent, chacun une fois : le premier que le solde ne paie pas donne la date, et leur somme ce qu'il manque. */
function manqueDe(soldeMicroEur: number, lignes: readonly LigneDuCompte[]): ManqueDeCredit | null {
  const aVenir = lignes.flatMap((l) => (l.arretee || l.payeJusquAu === null ? [] : [{ le: l.payeJusquAu, centimes: l.centimes }])).sort((a, b) => a.le.getTime() - b.le.getTime());
  let somme = 0;
  let le: Date | null = null;
  for (const d of aVenir) {
    somme += d.centimes;
    if (le === null && microEurDe(somme) > soldeMicroEur) le = d.le;
  }
  return le === null ? null : { le, centimes: Math.ceil((microEurDe(somme) - soldeMicroEur) / microEurDe(1)) };
}

/**
 * Ce que l'agence doit avoir en crédit pour donner cette formule à un client (`null` : un client à créer) : rien si son mois la paie déjà,
 * la différence s'il monte en cours de mois, sinon son prochain mois, au prix normal tant qu'aucun autre ne le paie.
 */
export function coutDuChoix(e: Pick<EtatDuCompte, 'vivants'>, clientId: string | null, formule: 'solo' | 'pro', maintenant: Date): number {
  const m = e.vivants.find(({ vendu: v, payeJusquAu }) => v.objet === 'client' && v.clientId === clientId && payeJusquAu > maintenant);
  if (m?.vendu.objet === 'client') return formule === 'pro' && m.vendu.formule === 'solo' ? differenceCentimes(m, { ...m.vendu, formule }, maintenant) : 0;
  const porteur = porteurDe(e.vivants);
  return prixCentimes({ objet: 'client', clientId: clientId ?? '', formule, premier: porteur === null || porteur === clientId });
}
