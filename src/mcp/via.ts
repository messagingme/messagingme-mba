/** Par où arrive un appel d'outil (`ContexteMcp.via`) : le serveur MCP, ou le CSM de la console (lot 4 du CSM virtuel). */
export type ViaMcp = 'mcp' | 'csm';

/**
 * L'origine d'une attestation qu'un outil enregistre, dérivée de `via` (parité des deux CSM, lot 5) : le CSM de la console
 * agit dans la console, au oui de l'admin dans son panneau ; tout autre appel vient d'un assistant, Claude Code d'abord.
 * Un module à part : les outils l'importent, et `outils.ts` importe les outils.
 */
export const origineDuVia = (via: ViaMcp | undefined): 'console' | 'claude_code' => (via === 'csm' ? 'console' : 'claude_code');
