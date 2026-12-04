/**
 * L'historique des essais de l'onglet « Tester » de l'agent de Meta (spec du 2026-12-04) : régler l'agent, c'est reposer
 * la même question après un changement de consigne et comparer. Les règles sont celles des essais de l'agent IA
 * (`src/agent/test-runs.ts`) : on en montre `ESSAIS_AFFICHES`, on les garde `RETENTION_ESSAIS_JOURS`.
 *
 * Des essais, pas des conversations de clients : le bac à sable de Meta ne parle à personne. Ni contact ni `wa_id`,
 * seulement ce que l'administrateur a tapé et ce que l'agent a répondu.
 */

/** Un tour d'essai : un message envoyé, ce que l'agent en a fait. */
export interface EssaiMba {
  id: string;
  /** Celui de Meta : il regroupe les tours d'une conversation. `null` quand Meta n'en a rendu aucun. */
  conversationId: string | null;
  message: string;
  /** `null` est nominal : l'agent peut passer la main ou se taire. */
  reponse: string | null;
  /** `handoff_reason` de Meta : l'agent a passé la main à un humain. */
  raisonPassage: string | null;
  /** `no_response_reason` de Meta : l'agent n'a rien répondu. */
  raisonSansReponse: string | null;
  createdAt: string;
}

export type EssaiMbaAEcrire = Omit<EssaiMba, 'id' | 'createdAt'>;

export interface EssaisMbaStore {
  /** Peut lever : c'est la route qui tient, pour ne pas perdre la réponse de Meta à cause de l'historique. */
  ecrire(tenantId: string, phoneNumberId: string, essai: EssaiMbaAEcrire): Promise<void>;
  /** Les derniers tours de ce numéro de cet espace, du plus récent au plus ancien. */
  lister(tenantId: string, phoneNumberId: string, limite: number): Promise<EssaiMba[]>;
  /** Efface les tours plus vieux que `jours`. Rend le nombre de lignes parties. */
  purger(jours: number): Promise<number>;
}
