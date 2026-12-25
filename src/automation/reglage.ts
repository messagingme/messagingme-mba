import { canonique } from '../campaign/confirmation';
import type { AutomationRow, AutomationTriggerKind } from './match';
import type { AutomationInput } from './store.pg';

/**
 * CE QUE CLAUDE RÈGLE D'UNE AUTOMATION (lot 1 du CSM virtuel, B10, livraison 7d) : ce que l'écran Automation règle, son nom,
 * son allumage, son déclencheur, le scénario lancé et l'anti-rebond, sous les noms du corps de sa route. Le reste ne s'écrit
 * jamais depuis Claude : ses conditions et son bloc de départ, que l'écran ne règle pas, et la case d'accord marketing, qui
 * atteste au nom de l'admin qui la coche.
 */
export interface ReglageAutomation {
  name: string;
  enabled: boolean;
  triggerKind: AutomationTriggerKind;
  triggerConfig: Record<string, unknown>;
  workflowId: string;
  cooldownSeconds: number | null;
}

export const reglageDe = (a: AutomationRow): ReglageAutomation => ({
  name: a.name, enabled: a.enabled, triggerKind: a.triggerKind, triggerConfig: a.triggerConfig, workflowId: a.workflowId,
  cooldownSeconds: a.cooldownSeconds,
});

/** Le réglage après des changements relus (`lireChangementsAutomation`) : chacun remplace le sien, le reste est l'actuel. */
export function reglageApres(actuel: AutomationRow, c: Partial<Omit<AutomationInput, 'rayon'>>): ReglageAutomation {
  const r = reglageDe(actuel);
  return {
    name: c.name ?? r.name,
    enabled: c.enabled ?? r.enabled,
    triggerKind: c.triggerKind ?? r.triggerKind,
    triggerConfig: c.triggerConfig ?? r.triggerConfig,
    workflowId: c.workflowId ?? r.workflowId,
    cooldownSeconds: c.cooldownSeconds !== undefined ? c.cooldownSeconds : r.cooldownSeconds,
  };
}

/**
 * Le même réglage, nom mis à part (renommer reste direct) : tout ce qui décide de ce que l'automation fait partir. La
 * config se compare en forme canonique : relue du jsonb, ses clés ne sont plus dans l'ordre où elles ont été écrites.
 */
export function memeReglage(a: ReglageAutomation, b: ReglageAutomation): boolean {
  return a.enabled === b.enabled && a.triggerKind === b.triggerKind && canonique(a.triggerConfig) === canonique(b.triggerConfig)
    && a.workflowId === b.workflowId && a.cooldownSeconds === b.cooldownSeconds;
}

/**
 * 🔴 UNE AUTOMATION QUI PART (B10, livraison 7d) : allumée, elle lance son scénario à chaque événement, donc écrit à de vrais
 * contacts sans relecture, et une date la déclenche pour toute une population (seul son plafond horaire la borne). Depuis
 * Claude, l'allumer, comme tout changement d'une automation qui reste allumée, son nom mis à part, passe au oui d'un admin.
 * L'éteindre, la renommer et régler une automation qui reste éteinte sont directs : rien ne part.
 */
export const changementAuOui = (actuel: AutomationRow, apres: ReglageAutomation): boolean =>
  apres.enabled && !memeReglage(reglageDe(actuel), apres);

/**
 * 🔴 L'ACCORD MARKETING A ÉTÉ ATTESTÉ POUR UN DÉCLENCHEUR ET UN SCÉNARIO (relecture de la livraison 7d) : une automation
 * attestée inscrit l'accord sur la fiche de chaque contact qu'elle touche, au nom de l'admin qui a coché. Changer ce qui
 * la déclenche ou ce qu'elle envoie l'étendrait, en son nom, à ce qu'il n'a pas vu : depuis Claude, c'est refusé, et la
 * console le fait (décocher, changer, faire recocher). Le nom, l'anti-rebond et l'allumage restent possibles.
 */
export function refusPorteeAttestee(actuel: AutomationRow, apres: ReglageAutomation): string | null {
  if (actuel.accordMarketing === null) return null;
  const change = actuel.triggerKind !== apres.triggerKind || canonique(actuel.triggerConfig) !== canonique(apres.triggerConfig)
    || actuel.workflowId !== apres.workflowId;
  return change
    ? 'cette automation porte une attestation d’accord marketing, donnée pour son déclencheur et son scénario : ils ne '
      + 'changent pas depuis une IA connectée. Dans la console (Automation), décochez la case, changez-les, puis faites recocher la '
      + 'case par l’admin qui atteste.'
    : null;
}
