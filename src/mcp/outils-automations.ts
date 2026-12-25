import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { OutilMcp, ProprieteEntree } from './outils';
import { RefusOutil, valeurOuRefus } from './saisie';
import { ecriture, lecture, personneRequise } from './outils-agent';
import { estUuid } from '../http/scope';
import {
  RAYON_DE_L_ECRAN, TYPES_CREABLES_ICI, creerAutomation, lireAutomation, lireAutomations, lireChangementsAutomation,
  modifierAutomation, supprimerAutomation, type AutomationListee,
} from '../http/automations';
import { changementAuOui, reglageApres, refusPorteeAttestee } from '../automation/reglage';
import { DELAI_MAX_MINUTES } from '../automation/avant-date';
import { RELANCE_DELAI_MAX_MINUTES, RELANCE_DELAI_MIN_MINUTES } from '../calendly/relance';
import { CLES_FILTRABLES } from '../crm/filtre-fiche';
import type { Issue } from '../lib/issue';
import { proposer } from '../mise-en-ligne/mise-en-ligne';
import { boutonDuOui } from './outils-mise-en-ligne';
import { LISTES, adresseEcran } from './ecran';

/**
 * LES AUTOMATIONS DEPUIS CLAUDE (lot 1 du CSM virtuel, B10, livraison 7d) : celles de l'écran Automation (« Autres »), par
 * les MÊMES fonctions que ses routes (`src/http/automations.ts`), le MÊME câblage (`AutomationRouteDeps`, `DepsMcp`).
 * Une automation allumée lance son scénario à chaque événement, donc écrit à de vrais contacts sans relecture, et une date
 * la déclenche pour toute une population. 🔴 L'allumer, comme tout changement d'une automation qui reste allumée, son nom
 * mis à part, passe au oui d'un administrateur (`changementAuOui`) ; la créer (toujours éteinte), l'éteindre, la renommer,
 * régler une automation éteinte et la supprimer sont directs : rien ne part. La case d'accord marketing ne passe jamais par
 * Claude : elle atteste au nom de l'admin qui la coche, dans la console. Réservés aux offres qui ont la console, comme
 * l'écran.
 */

const AUTOMATION: ProprieteEntree = {
  type: 'string', format: 'uuid', minLength: 1, maxLength: 100, description: 'The automation id (list_automations).',
};
const INCONNUE_ICI = 'automation introuvable dans cet espace (list_automations)';
const QUE_PREPARE = 'nothing changes before an administrator clicks the button of go_live in the console (the person clicks it, '
  + 'never you): show the summary, then give the link.';

const NOM: ProprieteEntree = { type: 'string', minLength: 1, maxLength: 120, description: 'An internal name, e.g. "Appointment request".' };
const DECLENCHEUR: ProprieteEntree = {
  type: 'string', enum: [...TYPES_CREABLES_ICI],
  description: 'What starts the scenario: keyword (the contact sends a keyword), new_contact (the first message of a new '
    + 'contact), tag_added (a tag is added to a contact), conversation_analyzed or analyse_devient (from the analysis of the '
    + 'conversations, Enterprise plan), avant_date (a delay before or after a date stored on the contact), ctwa_ad (the contact '
    + 'comes from a WhatsApp ad), risque_eleve (the disengagement risk of a contact becomes high), agent_action (an AI agent '
    + 'triggers an action), calendly_rdv_pris, calendly_rdv_deplace or calendly_rdv_annule (a Calendly meeting of the contact '
    + 'is booked, rescheduled or canceled; refused while no Calendly account is connected, in Tools > Integrations), '
    + 'calendly_sans_rdv (the follow-up of an invitation: no Calendly meeting booked a delay after a block of an invitation '
    + 'scenario was sent to the contact; the Calendly bookings are read again just before, and an unknown state suspends it, '
    + 'with its reason in get_calendly_state).',
};
const CONFIG: ProprieteEntree = {
  type: 'object',
  description: 'The settings of the trigger, given with trigger_kind, under these keys. keyword: { keywords: [words], mode: '
    + '"contains" (default) or "equals" }, case and accents ignored. new_contact, risque_eleve and the three calendly_ kinds: {}. '
    + 'tag_added: { tag }. '
    + 'conversation_analyzed: { sentiment: "negatif", "neutre" or "positif", unresolvedOnly: true, filtres: [{ cle, op, valeur }], '
    + 'at most 10 }, each one optional. analyse_devient: { cle, op, valeur }, what the latest analysis of a contact becomes. '
    + `An analysis filter: cle among ${CLES_FILTRABLES.join(', ')}; op in (valeur: values separated by commas), gte or lte `
    + '(valeur: a score), is_true or is_false, and empty or not_empty for conversation_analyzed. avant_date: { fieldKey: a '
    + `date and time field (list_fields), delai: a whole number, unite: "minutes", "heures" or "jours", sens: "avant" or "apres" }, `
    + `${DELAI_MAX_MINUTES / (24 * 60)} days at most. ctwa_ad: { adId }, empty for any ad. agent_action: { actionId } (agent_actions `
    + 'of list_automations). calendly_sans_rdv: { invitationWorkflowId: the scenario that sends the invitation with the Calendly '
    + 'link button (list_scenarios), invitationNodeId: its block that sends it (get_scenario), delai: a whole number, unite: '
    + `"minutes", "heures" or "jours" }, from ${RELANCE_DELAI_MIN_MINUTES} minutes to ${RELANCE_DELAI_MAX_MINUTES / (24 * 60)} days; `
    + 'the scenario of this automation is the follow-up, and must differ from the invitation scenario.',
};
const SCENARIO: ProprieteEntree = {
  type: 'string', format: 'uuid', minLength: 1, maxLength: 100,
  description: 'The scenario it starts for the contact (list_scenarios), published. Except for keyword, new_contact and ctwa_ad, '
    + 'the contact has not just written: the scenario must start with an approved template.',
};
const ANTI_REBOND: ProprieteEntree = {
  type: ['integer', 'null'], minimum: 0, maximum: 604800,
  description: 'How long a contact waits before it starts the scenario again for them (0: no delay, 7 days at most; at least '
    + '3600 for the analysis triggers), or null for the default delay of the trigger. Not used by avant_date, which starts once per '
    + 'date and per setting (a new delay, direction or field reminds again, at the new time, the contacts already reminded for '
    + 'their date), nor by calendly_sans_rdv, which starts once per invitation.',
};

/** Les clés de la config de chaque déclencheur, ceux que l'écran règle : une sortie de modèle, une clé inconnue est refusée. */
const CLES_DE_CONFIG: Readonly<Record<(typeof TYPES_CREABLES_ICI)[number], readonly string[]>> = {
  keyword: ['keywords', 'mode'],
  new_contact: [],
  tag_added: ['tag'],
  conversation_analyzed: ['sentiment', 'unresolvedOnly', 'filtres'],
  analyse_devient: ['cle', 'op', 'valeur'],
  avant_date: ['fieldKey', 'delai', 'unite', 'sens'],
  ctwa_ad: ['adId'],
  risque_eleve: [],
  agent_action: ['actionId'],
  calendly_rdv_pris: [],
  calendly_rdv_annule: [],
  calendly_rdv_deplace: [],
  calendly_sans_rdv: ['invitationWorkflowId', 'invitationNodeId', 'delai', 'unite'],
};
const CLES_DE_FILTRE = ['cle', 'op', 'valeur'];

function automationId(args: Record<string, unknown>): string {
  const v = args.automation_id;
  if (typeof v !== 'string' || !estUuid(v)) throw new RefusOutil('paramètre « automation_id » : un identifiant est attendu (list_automations)', 'invalid_args');
  return v.toLowerCase();
}

/** Une clé qu'aucun écran ne lit : refusée, jamais ignorée (la route la garderait en base, en silence). */
function clesConnues(o: unknown, permises: readonly string[], ou: string): void {
  if (o === null || typeof o !== 'object' || Array.isArray(o)) return;
  const k = Object.keys(o).find((c) => !permises.includes(c));
  if (k !== undefined) {
    throw new RefusOutil(`${ou} : clé inconnue « ${k} »${permises.length > 0 ? ` (${permises.join(', ')})` : ' (aucune clé)'}`, 'invalid_args');
  }
}

/** Les arguments de l'outil, sous les noms de la route de l'écran ; un argument absent n'y est pas. */
function corpsDe(args: Record<string, unknown>): Record<string, unknown> {
  const c: Record<string, unknown> = {};
  if (args.name !== undefined) c.name = args.name;
  if (args.enabled !== undefined) c.enabled = args.enabled;
  if (args.trigger_kind !== undefined) c.triggerKind = args.trigger_kind;
  if (args.trigger_config !== undefined) {
    const k = args.trigger_kind;
    if (typeof k === 'string' && Object.hasOwn(CLES_DE_CONFIG, k)) {
      clesConnues(args.trigger_config, CLES_DE_CONFIG[k as keyof typeof CLES_DE_CONFIG], `trigger_config (${k})`);
      const filtres = (args.trigger_config as { filtres?: unknown } | null)?.filtres;
      if (Array.isArray(filtres)) filtres.forEach((f, i) => clesConnues(f, CLES_DE_FILTRE, `trigger_config.filtres[${i}]`));
    }
    c.triggerConfig = args.trigger_config;
  }
  if (args.scenario_id !== undefined) {
    const s = args.scenario_id;
    if (typeof s !== 'string' || !estUuid(s)) throw new RefusOutil('paramètre « scenario_id » : un identifiant est attendu (list_scenarios)', 'invalid_args');
    c.workflowId = s.toLowerCase();
  }
  if (args.cooldown_seconds !== undefined) c.cooldownSeconds = args.cooldown_seconds;
  return c;
}

/** Le refus de l'écran, dit avec les noms des arguments de l'outil. */
const NOMS_DE_L_OUTIL: ReadonlyArray<readonly [RegExp, string]> = [
  [/\btriggerKind\b/g, 'trigger_kind'], [/\btriggerConfig\b/g, 'trigger_config'], [/\bworkflowId\b/g, 'scenario_id'],
  [/\bcooldownSeconds\b/g, 'cooldown_seconds'],
];
function sousLesNomsDeLOutil<T>(r: Issue<T>): Issue<T> {
  return r.ok ? r : { ...r, erreur: NOMS_DE_L_OUTIL.reduce((m, [re, nom]) => m.replace(re, nom), r.erreur) };
}

function vue(a: AutomationListee) {
  return {
    id: a.id, name: a.name, enabled: a.enabled, trigger_kind: a.triggerKind, trigger_config: a.triggerConfig, scenario_id: a.workflowId,
    start_node_id: a.startNodeId, conditions: a.conditionGroup, cooldown_seconds: a.cooldownSeconds,
    marketing_consent: a.accordMarketing ? { attested_by: a.accordMarketing.email, at: a.accordMarketing.le } : null,
    window_warning: a.avertissementFenetre,
  };
}

export const OUTILS_AUTOMATIONS: OutilMcp[] = [
  {
    ...ficheOutilMcp('list_automations'),
    fonction: 'console',
    description:
      'The automations of the console Automation page ("Other automations"): each one starts a scenario for the contact '
      + 'concerned when an event happens. For each: whether it is on, its trigger (trigger_kind and trigger_config, as '
      + 'create_automation takes them), the scenario it starts, the anti-bounce delay, the marketing consent attested in the '
      + 'console, and the warning of the page when the scenario cannot write first. Also returns agent_actions, the actions of '
      + 'the AI agents that the agent_action trigger listens to. The automations of an incoming webhook, an ad, a channel link '
      + 'or HubSpot are set on their own pages.',
    annotations: lecture('List the automations'),
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps, tenantId, _args, personne) {
      const d = deps.automations;
      // L'adresse de l'admin qui a attesté ne sort qu'avec une personne (un admin, relu à chaque appel), pas avec une clé.
      const automations = await lireAutomations(d, tenantId, personne !== null);
      const actions = await d.actionsDeLEspace(tenantId);
      return {
        automations: automations.map(vue),
        agent_actions: actions.map((a) => ({ action_id: a.id, name: a.nom, agent_id: a.agentId, agent: a.agent })),
      };
    },
  },
  {
    ...ficheOutilMcp('create_automation'),
    fonction: 'console',
    description:
      'Creates an automation, as the console Automation page does, always OFF: it starts nothing until update_automation '
      + 'with enabled true prepares turning it on, at the click of an administrator. Give a name, the trigger (trigger_kind '
      + 'with its trigger_config), the scenario and, if wanted, the anti-bounce delay. Returns the automation.',
    annotations: ecriture('Create an automation', false, false),
    entree: {
      type: 'object',
      properties: { name: NOM, trigger_kind: DECLENCHEUR, trigger_config: CONFIG, scenario_id: SCENARIO, cooldown_seconds: ANTI_REBOND },
      required: ['name', 'trigger_kind', 'trigger_config', 'scenario_id'],
      additionalProperties: false,
    },
    ecran: () => LISTES.automations,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const d = deps.automations;
      // 🔴 Éteinte, toujours : l'allumer passe au oui (`update_automation`).
      const cree = valeurOuRefus(sousLesNomsDeLOutil(await creerAutomation(d, tenantId, { ...corpsDe(args), enabled: false }, p.userId)));
      const lue = await lireAutomation(d, tenantId, cree.id, true);
      if (!lue) throw new RefusOutil(INCONNUE_ICI, 'not_found');
      return { automation: vue(lue) };
    },
  },
  {
    ...ficheOutilMcp('update_automation'),
    fonction: 'console',
    description:
      'Changes an automation, as the console Automation page does; only the fields provided change (trigger_kind and '
      + 'trigger_config together). An automation that is on starts its scenario for real contacts at every event: turning it '
      + 'on (enabled true), like any change of an automation that stays on except its name, is prepared, and ' + QUE_PREPARE
      + ' Turning it off (enabled false), renaming it or changing an automation that stays off changes at once. The trigger '
      + 'and the scenario of an automation with an attested marketing consent are changed in the console only. Returns the '
      + 'automation, or the summary and go_live. A new preparation for the same automation replaces the buttons still waiting '
      + 'for it (go_live state "remplacee"): the new button carries ONLY its own changes, so changes meant to go together are '
      + 'given in one call.',
    // Un réglage redonné ne change rien, mais une automation allumée prépare un nouveau oui à chaque appel.
    annotations: ecriture('Change an automation', false, false),
    entree: {
      type: 'object',
      properties: {
        automation_id: AUTOMATION,
        name: NOM,
        enabled: { type: 'boolean', description: 'true turns it on (prepared, at the click of an administrator); false turns it off at once.' },
        trigger_kind: DECLENCHEUR,
        trigger_config: CONFIG,
        scenario_id: SCENARIO,
        cooldown_seconds: ANTI_REBOND,
      },
      required: ['automation_id'],
      additionalProperties: false,
    },
    ecran: () => LISTES.automations,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const d = deps.automations;
      const id = automationId(args);
      const changements = corpsDe(args);
      if (Object.keys(changements).length === 0) throw new RefusOutil('rien à changer : donnez au moins un réglage', 'invalid_args');
      const lus = valeurOuRefus(sousLesNomsDeLOutil(lireChangementsAutomation(changements)));
      const actuel = await d.automations.getById(id, tenantId, RAYON_DE_L_ECRAN);
      if (!actuel) throw new RefusOutil(INCONNUE_ICI, 'not_found');
      const apres = reglageApres(actuel, lus);
      const attestee = refusPorteeAttestee(actuel, apres);
      if (attestee !== null) throw new RefusOutil(attestee, 'conflict', { action: adresseEcran(LISTES.automations) });
      // 🔴 Une automation qui PART après ce changement : au oui d'un administrateur, jamais directement.
      if (changementAuOui(actuel, apres)) {
        const oui = valeurOuRefus(sousLesNomsDeLOutil(
          await proposer(deps.misesEnLigne, tenantId, p, [{ type: 'configuration_automation', automation: id, changements }]),
        ));
        return { automation_id: id, recapitulatif: oui.recapitulatif, go_live: boutonDuOui(oui) };
      }
      // 🔴 Allumée, seul son nom change : il s'écrit seul. Sinon, l'écriture ÉTEINT : composée avec un clic du oui ou un
      // autre appel, elle ne laisse jamais allumée une automation que personne n'a jugée (seul l'allumage fait partir une
      // automation, d'où une règle plus simple qu'en 7a). Seuls les champs changés sont jugés, comme par l'écran :
      // éteindre passe même quand le champ de sa date ou l'action qu'elle écoute a disparu depuis.
      const corps = apres.enabled ? { name: apres.name } : { ...lus, enabled: false };
      valeurOuRefus(sousLesNomsDeLOutil(await modifierAutomation(d, tenantId, id, corps, p.userId)));
      const relue = await lireAutomation(d, tenantId, id, true);
      if (!relue) throw new RefusOutil(INCONNUE_ICI, 'not_found');
      return { automation: vue(relue) };
    },
  },
  {
    ...ficheOutilMcp('delete_automation'),
    fonction: 'console',
    description:
      'Deletes an automation, as the console Automation page does: its events no longer start its scenario, which stays. '
      + 'To stop it for a while, update_automation with enabled false.',
    annotations: ecriture('Delete an automation', true, false),
    entree: { type: 'object', properties: { automation_id: AUTOMATION }, required: ['automation_id'], additionalProperties: false },
    ecran: () => LISTES.automations,
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      const id = automationId(args);
      const r = await supprimerAutomation(deps.automations, tenantId, id);
      if (!r.ok) throw new RefusOutil(INCONNUE_ICI, 'not_found');
      return { automation_id: id, supprimee: true };
    },
  },
];
