// L'offre qu'ouvre un outil MCP, lue dans la `fonction` de l'outil (`src/mcp/`) et dans `DROITS`, jamais écrite à la main
// (plan `docs/superpowers/plans/2026-10-28-vitrine-cas-mcp.md`, point 5). Venue de `scripts/vitrine/offres-outils.ts` au
// lot 4 du CSM : la consigne du CSM de la console la lit en production, et `src/` n'importe rien de `scripts/`.
// 🔴 L'étiquette dit la PLUS PETITE offre qui l'ouvre : « Pro » veut dire « Pro et au-delà ».
import { OUTILS } from '../mcp/outils';
import { DROITS, type Fonction, type Offre } from './offres';
import type { NomOutilMcp } from '../../web/lib/partage/catalogue-mcp';

export type LangueDOffre = 'fr' | 'en';

/**
 * Les offres de la plus petite à la plus grande : chacune ouvre au moins ce que la précédente ouvre. Le Solo y est depuis
 * sa mise en vente (lot 3 du plan `2026-12-16-offre-solo`) : il ouvre exactement les fonctions du Pro, donc un outil de la
 * console se dit « Solo », la plus petite offre qui l'ouvre (vitrine, consigne du CSM, plugin).
 */
const ORDRE: readonly Offre[] = ['base', 'solo', 'pro', 'business', 'entreprise'];

export const NOMS_OFFRES: Readonly<Record<LangueDOffre, Readonly<Record<Offre, string>>>> = {
  fr: { base: 'Free', solo: 'Solo', pro: 'Pro', business: 'Business', entreprise: 'Entreprise' },
  en: { base: 'Free', solo: 'Solo', pro: 'Pro', business: 'Business', entreprise: 'Enterprise' },
};

/** La plus petite offre qui ouvre cette fonction ; `null` (ouvert à toutes) = la Free. */
export function offreDeLaFonction(fonction: Fonction | null): Offre {
  if (fonction === null) return 'base';
  const offre = ORDRE.find((o) => DROITS[o].fonctions.has(fonction));
  if (!offre) throw new Error(`offres-outils : aucune offre n'ouvre ${fonction}`);
  return offre;
}

/**
 * La plus petite offre qu'on peut PROPOSER pour cette fonction (parité des deux CSM, lot 3) : la règle des refus, le Solo
 * seulement s'il est en vente (`soloEnVente`, `src/offres/refus.ts`), une offre qui ne s'achète pas ne s'annonçant pas.
 * `null` : la fonction est ouverte à la Free, il n'y a rien à annoncer.
 */
export function offreAnnonceeDeLaFonction(fonction: Fonction, soloEnVente: boolean): Exclude<Offre, 'base'> | null {
  const offre = ORDRE.find((o) => (o !== 'solo' || soloEnVente) && DROITS[o].fonctions.has(fonction));
  if (!offre) throw new Error(`offres-outils : aucune offre n'ouvre ${fonction}`);
  return offre === 'base' ? null : offre;
}

/** La phrase que `tools/list` ajoute à la description d'un outil fermé (`phraseDeLOffre`, `src/mcp/serveur.ts`). */
export const phraseDOffre = (offre: Exclude<Offre, 'base'>): string => ` Plan: ${NOMS_OFFRES.en[offre]} or above.`;

/**
 * La description sans cette phrase : la recherche du CSM (`chercherOutils`) ne doit pas noter « plan », « solo »,
 * « business » ou « above » dans 199 outils (relecture du lot 3 : « solo » ne trouvait plus `subscribe_pro`).
 */
export const sansPhraseDOffre = (description: string): string =>
  description.replace(/ Plan: (?:Solo|Pro|Business|Enterprise) or above\.$/, '');

/**
 * ⚠️ Lire, éteindre et déconnecter HubSpot restent ouverts à toute la console (`src/mcp/outils-hubspot.ts`) : un espace redescendu
 * d'offre doit pouvoir le faire. Mais RELIER un portail demande `hubspot` : c'est cette offre qu'on annonce, sinon les tarifs et
 * le tableau du tunnel promettraient cinq outils HubSpot à un Solo qui n'a aucun portail à y brancher (2026-12-24).
 */
export function offreDeLOutil(nom: NomOutilMcp): Offre {
  const outil = OUTILS.find((o) => o.nom === nom);
  if (!outil) throw new Error(`offres-outils : ${nom} n'est pas au catalogue du serveur MCP`);
  return offreDeLaFonction(fonctionAnnoncee(outil));
}

/** La fonction dont l'offre s'ANNONCE pour un outil (les tarifs, le tableau du tunnel, `tools/list`) : la sienne, sauf ces outils HubSpot. */
export const fonctionAnnoncee = (o: { readonly nom: string; readonly fonction: Fonction | null }): Fonction | null => (
  o.fonction === 'console' && /_hubspot(_|$)/.test(o.nom) ? 'hubspot' : o.fonction
);

/**
 * L'offre d'une carte : la plus haute de ses outils, et de la fonction de la console qui la porte quand il y en a une
 * (l'Inbox, les publicités). Une carte sans outil ni fonction n'a rien d'où tirer son offre : refusée.
 */
export function offreDeLaCarte(c: { readonly outils: readonly NomOutilMcp[]; readonly fonction?: Fonction }): Offre {
  const offres = [...c.outils.map(offreDeLOutil), ...(c.fonction ? [offreDeLaFonction(c.fonction)] : [])];
  if (offres.length === 0) throw new Error('offres-outils : une carte sans outil ni fonction');
  return ORDRE[Math.max(...offres.map((o) => ORDRE.indexOf(o)))]!;
}
