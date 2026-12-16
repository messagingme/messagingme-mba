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

export function offreDeLOutil(nom: NomOutilMcp): Offre {
  const outil = OUTILS.find((o) => o.nom === nom);
  if (!outil) throw new Error(`offres-outils : ${nom} n'est pas au catalogue du serveur MCP`);
  return offreDeLaFonction(outil.fonction);
}

/**
 * L'offre d'une carte : la plus haute de ses outils, et de la fonction de la console qui la porte quand il y en a une
 * (l'Inbox, les publicités). Une carte sans outil ni fonction n'a rien d'où tirer son offre : refusée.
 */
export function offreDeLaCarte(c: { readonly outils: readonly NomOutilMcp[]; readonly fonction?: Fonction }): Offre {
  const offres = [...c.outils.map(offreDeLOutil), ...(c.fonction ? [offreDeLaFonction(c.fonction)] : [])];
  if (offres.length === 0) throw new Error('offres-outils : une carte sans outil ni fonction');
  return ORDRE[Math.max(...offres.map((o) => ORDRE.indexOf(o)))]!;
}
