import { titreVendu } from './historique-agence';
import { NATURES_AFFICHEES } from './natures-ia';
import { normalizeText } from './normalize';
import type { FamilleCout, LigneCoutAgence } from './partage/couts-agence';
import { addDays } from './range';

/** LA RECHERCHE DANS LES COÛTS D'UNE AGENCE (page Facturation) : une période et un mot, les mêmes pour ses coûts et pour son historique. */

type T = (fr: string, en: string) => string;
export interface PeriodeCouts { du: string; au: string }

/** Les périodes en un clic, au jour de Paris. « Tout » : aucune borne. */
export function periodesToutes(aujourdHui: string): Record<'mois' | 'dernier' | 'annee' | 'tout', PeriodeCouts> {
  const premier = `${aujourdHui.slice(0, 7)}-01`;
  const veille = addDays(premier, -1);
  return {
    mois: { du: premier, au: aujourdHui },
    dernier: { du: `${veille.slice(0, 7)}-01`, au: veille },
    annee: { du: `${aujourdHui.slice(0, 4)}-01-01`, au: aujourdHui },
    tout: { du: '', au: '' },
  };
}

/** Une dépense, en quelques mots : la même à l'écran, dans le CSV et dans la recherche. */
export function titreCout(l: Pick<LigneCoutAgence, 'famille' | 'poste'>, t: T): string {
  if (l.famille === 'messages') return t('Messages WhatsApp (ligne de crédit)', 'WhatsApp messages (credit line)');
  if (l.famille === 'mois') {
    if (l.poste !== 'solo' && l.poste !== 'pro') return titreVendu({ objet: l.poste }, t);
    const formule = titreVendu({ objet: 'client', formule: l.poste }, t);
    return t(`Formule ${formule}`, `${formule} plan`);
  }
  const nature = NATURES_AFFICHEES.find((n) => n.cle === l.poste) ?? NATURES_AFFICHEES.at(-1)!;
  const nom = t(nature.fr, nature.en);
  return nature.cle === 'agent' ? nom : t(`${nom} (IA)`, `${nom} (AI)`);
}

const motsDe = (s: string): string[] => normalizeText(s).split(/[^\p{L}\p{N}]+/u).filter((m) => m !== '');

/**
 * Ce que la recherche garde : chaque mot tapé commence un mot de la ligne, sans accents ni majuscules. 🔴 Un début de mot, jamais un
 * morceau : « ia » trouve l'IA, pas « Maria ». Le nom exact d'un client ne garde que lui, même quand un autre le contient.
 */
export function filtreParMot(mot: string, clients: Iterable<string>): (client: string, ...textes: string[]) => boolean {
  const cherches = motsDe(mot);
  if (cherches.length === 0) return () => true;
  const exact = normalizeText(mot);
  if ([...clients].some((c) => normalizeText(c) === exact)) return (client) => normalizeText(client) === exact;
  return (client, ...textes) => {
    const mots = motsDe([client, ...textes].join(' '));
    return cherches.every((c) => mots.some((m) => m.startsWith(c)));
  };
}

export interface CoutsDUnClient<L> { cle: string; nom: string; lignes: L[]; microEur: number }

const RANG: Readonly<Record<FamilleCout, number>> = { mois: 0, ia: 1, messages: 2 };

/** Client par client, le plus coûteux d'abord ; l'agence elle-même en dernier. Chez chacun : ses mois, son IA, ses messages. */
export function parClient(lignes: readonly LigneCoutAgence[], nom: (c: LigneCoutAgence['client']) => string): Array<CoutsDUnClient<LigneCoutAgence>> {
  const groupes = new Map<string, CoutsDUnClient<LigneCoutAgence>>();
  for (const l of lignes) {
    const cle = l.client?.id ?? '';
    const g = groupes.get(cle) ?? { cle, nom: nom(l.client), lignes: [], microEur: 0 };
    g.lignes.push(l);
    g.microEur += l.microEur;
    groupes.set(cle, g);
  }
  for (const g of groupes.values()) g.lignes.sort((a, b) => RANG[a.famille] - RANG[b.famille] || b.microEur - a.microEur);
  return [...groupes.values()].sort((a, b) => Number(a.cle === '') - Number(b.cle === '') || b.microEur - a.microEur);
}

/** Les totaux de la recherche, par famille, en millionièmes d'euro. */
export function totauxDesCouts(lignes: readonly LigneCoutAgence[]): Record<FamilleCout | 'total', number> {
  const totaux = { mois: 0, ia: 0, messages: 0, total: 0 };
  for (const l of lignes) {
    totaux[l.famille] += l.microEur;
    totaux.total += l.microEur;
  }
  return totaux;
}
