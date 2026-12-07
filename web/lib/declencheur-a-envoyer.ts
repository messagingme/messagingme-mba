import type { AutomationTriggerKind } from './partage/automations';

/**
 * Les déclencheurs que l'écran Automations montre sans savoir les régler : la relance Calendly (pilote Calendly du CSM,
 * lot A), réglée par Claude (son scénario et son bloc d'invitation, son délai) et allumée au oui d'un admin.
 */
export const REGLES_HORS_ECRAN: readonly AutomationTriggerKind[] = ['calendly_sans_rdv'];
const horsEcran = (k: string): boolean => (REGLES_HORS_ECRAN as readonly string[]).includes(k);

/**
 * Le déclencheur que l'écran renvoie en enregistrant une automation EXISTANTE. Un type réglé hors de l'écran et inchangé ne
 * repart PAS : renvoyer le réglage lu à l'ouverture défairait une modification faite depuis par Claude, et ferait rejuger
 * un bloc ou un compte retiré depuis, jusqu'à refuser un simple renommage. Le type et son réglage voyagent ensemble (la
 * route l'exige), ou pas du tout.
 */
export function declencheurAEnvoyer<K extends string>(
  avant: K, apres: K, reglage: () => Record<string, unknown>,
): { triggerKind?: K; triggerConfig?: Record<string, unknown> } {
  if (avant === apres && horsEcran(apres)) return {};
  return { triggerKind: apres, triggerConfig: reglage() };
}
