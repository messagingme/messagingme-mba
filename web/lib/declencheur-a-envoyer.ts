import type { AutomationTriggerKind } from './partage/automations';

/**
 * Les déclencheurs dont le réglage ne repart que s'il a CHANGÉ à l'écran : la relance Calendly (pilote Calendly du CSM),
 * que Claude règle aussi (son scénario et son bloc d'invitation, son délai), allumée au oui d'un admin. Réglable dans
 * l'écran depuis le lot E ; avant, il ne la réglait pas du tout.
 */
export const REGLES_SI_CHANGES: readonly AutomationTriggerKind[] = ['calendly_sans_rdv'];
const siChange = (k: string): boolean => (REGLES_SI_CHANGES as readonly string[]).includes(k);

/**
 * Le déclencheur que l'écran renvoie en enregistrant une automation EXISTANTE. Un type de `REGLES_SI_CHANGES` inchangé, au
 * réglage inchangé, ne repart PAS : renvoyer le réglage lu à l'ouverture défairait une modification faite depuis par
 * Claude, et ferait rejuger un bloc retiré depuis, jusqu'à refuser un simple renommage. Le type et son réglage voyagent
 * ensemble (la route l'exige), ou pas du tout.
 */
export function declencheurAEnvoyer<K extends string>(
  avant: K, apres: K, reglage: () => Record<string, unknown>, reglageChange: boolean,
): { triggerKind?: K; triggerConfig?: Record<string, unknown> } {
  if (avant === apres && siChange(apres) && !reglageChange) return {};
  return { triggerKind: apres, triggerConfig: reglage() };
}
