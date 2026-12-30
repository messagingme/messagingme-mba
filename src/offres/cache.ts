import { cacheCourt, type CacheCourt } from '../lib/cache-court';
import { journaliser as journaliserParDefaut } from '../lib/journal';
import { DROITS } from './offres';
import type { OffreEspace, SourceOffres } from './offre.pg';

/**
 * L'offre d'un espace, lue au plus une fois par 30 s et par process (lot 6, tâche 2). Le webhook du Pro et l'exploitation
 * invalident l'entrée de la copie qui les reçoit : l'espace qui vient de payer y est en Pro tout de suite, et en moins de
 * 30 s sur les autres copies et dans le worker. Un échec de lecture ne se met jamais en cache (`cacheCourt`).
 */
export const VIE_OFFRE_MS = 30_000;

/**
 * 🔴 CE QUE REND UNE OFFRE ILLISIBLE : tout ouvert, sans limite (relecture finale du lot 6). L'offre est un levier
 * commercial, pas une garde de sécurité : une panne de la lecture ne doit couper ni l'Inbox d'un client ni ses envois.
 * Sans ce repli, l'étape d'offre et les limites des magasins rendaient 500 partout. L'incident est journalisé. `agence`
 * nulle avec le reste : le temps de la panne, un marchand n'est plus arrêté avant un achat.
 */
const OFFRE_ILLISIBLE: OffreEspace = { offre: 'entreprise', droits: DROITS.entreprise, retourEnBaseLe: null, agence: null };

export class OffresEnCache implements SourceOffres {
  private readonly cache: CacheCourt<OffreEspace>;
  /** Le principal de chaque espace lu, pour invalider un COMPTE d'un coup. Un espace seul est son propre principal. */
  private readonly principalDe = new Map<string, string>();

  constructor(
    private readonly source: SourceOffres,
    maintenant: () => number = Date.now,
    private readonly journaliser: (message: string, champs: Record<string, unknown>) => void = (m, c) => journaliserParDefaut('error', m, c),
  ) {
    this.cache = cacheCourt<OffreEspace>(VIE_OFFRE_MS, maintenant);
  }

  async offreDe(tenantId: string): Promise<OffreEspace> {
    try {
      const offre = await this.cache.lire(tenantId, () => this.source.offreDe(tenantId));
      if (offre.compte) this.principalDe.set(tenantId, offre.compte.principalId);
      return offre;
    } catch (err) {
      this.journaliser('offre_illisible', { tenantId, err });
      return OFFRE_ILLISIBLE;
    }
  }

  /**
   * Oublie l'offre de l'espace ET celle des autres numéros de son compte (lot 2 des comptes) : la formule est celle du
   * compte, donc un paiement, un réglage de `/ops` ou un rattachement vaut tout de suite pour chacun de ses numéros sur
   * cette copie. Le compte se lit dans ce que le cache a déjà vu ; un numéro jamais lu ici n'a rien à oublier.
   */
  invalider(tenantId: string): void {
    const principal = this.principalDe.get(tenantId) ?? tenantId;
    this.cache.invalider(tenantId);
    this.cache.invalider(principal);
    for (const [espace, p] of this.principalDe) {
      if (p !== principal) continue;
      this.cache.invalider(espace);
      this.principalDe.delete(espace);
    }
  }
}
