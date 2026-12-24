/**
 * LES CANAUX D'UNE CONVERSATION : une seule liste, pour le serveur et la console. Le canal est porté par chaque message
 * (`conversation_messages.channel`) et par chaque parcours (`workflow_runs.channel`), jamais par une fiche.
 *
 * `site` : le chat ouvert par un widget sur le site du client (`src/chat-site/`). Aucune campagne ne s'y joue, on n'écrit pas
 * le premier à un visiteur : les listes de canaux des campagnes (`src/campaign/etages.ts`, `CanalOuverture`) ne l'ont pas.
 */
export const CANAUX = ['whatsapp', 'rcs', 'site'] as const;

export type Canal = (typeof CANAUX)[number];

export function estCanal(v: unknown): v is Canal {
  return (CANAUX as readonly unknown[]).includes(v);
}

/**
 * Le canal d'une ligne lue en base. Vide = WhatsApp, l'état des lignes d'avant la colonne (0056, 0082). 🔴 Toute autre valeur
 * est rendue telle quelle : rangée en « WhatsApp », un canal que ce code ne connaît pas passerait pour lui sans une erreur.
 */
export function canalLu(v: string | null | undefined): Canal {
  return (v ?? 'whatsapp') as Canal;
}
