/**
 * LE COÛT D'UNE ANALYSE. Elle part en direct chez Anthropic, qui rend des jetons et pas un prix (la passerelle, elle,
 * rend un coût) : le prix public du modèle est donc écrit ici, en dollars par million de jetons
 * (https://platform.claude.com/docs/en/about-claude/pricing, lu le 2026-12-24).
 *
 * 🔴 Un modèle sans prix ferait une analyse gratuite, sans un mot, pour un espace qui la paie sur son Crédit IA : la
 * configuration refuse alors de démarrer (`src/config.ts`). Changer `LLM_MODEL`, c'est ajouter son prix ici d'abord.
 */
const PRIX_PAR_MILLION: Readonly<Record<string, { entree: number; sortie: number }>> = {
  'claude-haiku-4-5': { entree: 1, sortie: 5 },
};

/** Un identifiant daté (`claude-haiku-4-5-20251001`) est le même modèle, au même prix. */
const prixDe = (modele: string): { entree: number; sortie: number } | undefined => PRIX_PAR_MILLION[modele.replace(/-\d{8}$/, '')];

export const prixConnu = (modele: string): boolean => prixDe(modele) !== undefined;

const jetons = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** Le coût d'un appel en dollars, d'après l'usage rendu par l'API ; `null` si l'usage ou le prix manque. */
export function coutDollars(modele: string, usage: { input_tokens?: unknown; output_tokens?: unknown } | null | undefined): number | null {
  const prix = prixDe(modele);
  if (!prix || !jetons(usage?.input_tokens) || !jetons(usage?.output_tokens)) return null;
  return (usage.input_tokens * prix.entree + usage.output_tokens * prix.sortie) / 1_000_000;
}
