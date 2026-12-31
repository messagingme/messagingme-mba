import { canalDuFil } from '../crm/identity';
import { messageDe, texteDe } from '../lib/erreur';
import type { EntrantRattache } from './rattachement';
import type { Reouvertures } from './inbound';
import type { EntrantAvance } from '../workflow/executor';
import type { BoutonApresParcours } from '../workflow/bouton-apres-parcours';

/** Fait avancer le run de workflow en attente d'un contact quand il envoie un message entrant. */
export interface WorkflowAdvanceDeps {
  /**
   * Avance le run en attente de ce contact. `buttonPayload` = bouton tapé (branche par bouton).
   *
   * Rend `true` quand un parcours ATTENDAIT ce contact et a donc reçu ce message : la remise à l'agent de Meta, qui
   * suit dans le même job, ne le traite pas une seconde fois. Sans ça (relecture du 2026-09-30), une réponse « à
   * côté » déjà transmise à l'agent par la fin du scénario lui était confiée de nouveau, et un clic qui finissait un
   * parcours ouvrait une demande fantôme du Quantitatif > Performance dans l'état d'attente de fin de parcours.
   * `void` ou `false` : aucun parcours n'attendait, la remise décide.
   *
   * `entrant.reaction` : le message est une réaction (un emoji posé sur un de nos messages, ou son retrait), lu sur
   * son TYPE. Un agent IA en pleine conversation ne lui répond pas (`WorkflowExecutor.advance`, relecture du lot 5,
   * J1) : son `buttonPayload` est l'identifiant du message visé, qui ne dit rien de ce qu'il est.
   *
   * `entrant.formulaire` : le message est un formulaire renvoyé (`nfm_reply`). Sur un bloc Formulaire, il prend la
   * sortie « Formulaire rempli » ; son `buttonPayload` est le JSON de la réponse, qui ne nomme aucune sortie.
   *
   * `entrant.type`, `texte` et `media` : ce qu'un bloc Question range dans un champ (spec du 2026-11-02). `texte`
   * n'est porté que par un message écrit, jamais par la légende d'un fichier ; `media` porte le MIME d'un fichier.
   */
  advance(tenantId: string, waId: string, messageId: string, buttonPayload: string | null, entrant: EntrantAvance): Promise<boolean | void>;
  /**
   * Consigne un échec d'avance là où quelqu'un le verra : l'isolation par message reste, mais un acquittement
   * silencieux laisserait le contact bloqué sur son bloc sans rejeu ni trace. Optionnelle et best-effort :
   * absente ou en échec, on retombe sur le log.
   */
  journaliserEchec?(e: {
    tenantId: string; waId: string; messageId: string; erreur: string;
    /** Le parcours et le canal, quand l'erreur les portait. Voir `contexteDeLAvance` plus bas. */
    workflowId?: string | null; runId?: string | null; canal?: string | null;
  }): Promise<void>;
}

/**
 * Le contexte que `executor.advance` attache à l'erreur qu'il ré-émet : ce handler ne connaît que le numéro et
 * le message, seul l'exécuteur connaît le parcours et le canal que le journal attend. Lecture défensive : une
 * erreur qui ne le porte pas rend des colonnes nulles, un journal d'échec ne doit pas échouer sur la forme de
 * l'échec.
 */
function contexteDeLAvance(err: unknown): { workflowId?: string; runId?: string; canal?: string } {
  if (err === null || typeof err !== 'object') return {};
  const c = (err as { contexteAvance?: unknown }).contexteAvance;
  if (c === null || typeof c !== 'object') return {};
  const { workflowId, runId, canal } = c as Record<string, unknown>;
  return {
    ...(typeof workflowId === 'string' ? { workflowId } : {}),
    ...(typeof runId === 'string' ? { runId } : {}),
    ...(typeof canal === 'string' ? { canal } : {}),
  };
}

/**
 * L'AVANCE DU PARCOURS EN ATTENTE, telle que le worker la câble pour les deux réceptions (Meta et filière application).
 * Rend `true` quand un parcours attendait ce contact ET que le fil est à nous : la remise laisse alors le message au
 * parcours. 🔴 Un parcours GELÉ (le fil tenu par l'équipe ou par l'agent de Meta) ne le reçoit pas : `false`, et la
 * remise décide avec ses gardes, dont la demande de réouverture d'une conversation « Traité » ; avant, le message était
 * avalé (relecture des correctifs de la filière application, 2026-10-22). L'avance est tentée dans les deux cas :
 * l'exécuteur journalise le gel, comme avant. Les deux lectures précèdent l'avance, qui peut terminer le parcours ; une
 * troisième la suit quand le fil n'était pas à nous : un parcours d'événement (lot 4) reprend pendant l'avance le fil de
 * l'agent de Meta, et le message est alors à lui.
 */
export function avanceDuParcours(d: {
  trouverEnAttente(tenantId: string, waId: string): Promise<object | null>;
  peutAgir(tenantId: string, waId: string): Promise<boolean>;
  /**
   * Le verdict du parcours (lot 5) : `true`, il a traité ce message ; `false`, il ne l'a pas pris (un clic sur le message
   * d'un autre, un opérateur, un gel, un clic sur un parcours plus voulu) ; rien, la règle d'avant (« à nous »).
   */
  avancer(tenantId: string, waId: string, messageId: string, buttonPayload: string | null, entrant: EntrantAvance): Promise<boolean | void>;
  /**
   * 🔴 L'ancien bouton d'un modèle dont le parcours est fini (`src/workflow/bouton-apres-parcours.ts`, MUTAC 2026-12-17) :
   * `true` = sa branche est partie, le message est pris. Tentée seulement quand aucun parcours n'attendait le contact et
   * que l'exécuteur n'a rien décidé. REQUISE : optionnelle, un câblage qui l'oublierait compilerait, et le clic repartirait
   * chez le répondeur comme un texte, sans un mot.
   */
  boutonApresParcours: BoutonApresParcours;
}): WorkflowAdvanceDeps['advance'] {
  return async (tenantId, waId, messageId, buttonPayload, entrant) => {
    const enAttente = (await d.trouverEnAttente(tenantId, waId)) !== null;
    const aNous = enAttente && (await d.peutAgir(tenantId, waId));
    // 🔴 Lot 5 : le parcours d'événement a rendu le message (un clic sur le premier message d'un événement frère, ou sur un
    // bloc d'un autre scénario) : la remise décide, même sur un fil à nous, sinon le message serait avalé sans réponse.
    const verdict = await d.avancer(tenantId, waId, messageId, buttonPayload, entrant);
    if (verdict === false) return false;
    // Lot 5 (jaune de 4a) : pris, il reste au parcours même si le fil est revenu à l'agent de Meta pendant l'avance.
    if (verdict === true) return true;
    // Aucun parcours n'attendait : un clic sur un ancien bouton de modèle rejoue sa branche plutôt que de partir à la remise.
    if (!enAttente && (await d.boutonApresParcours(tenantId, waId, messageId, buttonPayload, entrant))) return true;
    // 🔴 Lot 4 : un parcours d'événement reprend PENDANT l'avance un fil que tenait l'agent de Meta (décision 20). Le message
    // est alors à lui : la remise ne doit pas le donner aussi à l'agent (deux voix). Relu seulement quand il n'était pas à
    // nous ; un parcours ordinaire gelé ne reprend rien, sa réponse ne change pas.
    return aNous || (enAttente && (await d.peutAgir(tenantId, waId)));
  };
}

/**
 * Avance les workflows sur les messages entrants (une réponse du contact = un pas dans le graphe). Isolé dans le
 * handler : ne doit jamais faire échouer le job webhook partagé. Le bouton tapé choisit la branche ; une réponse
 * texte suit la 1re arête sortante.
 */
/**
 * Ce que la réception sait de chaque message, et que la remise lit : il a rouvert la conversation ou levé « En attente »
 * (`Reouvertures`), Meta l'a redélivré (`dejaVus`). Le parcours d'événement qui rend un message à une voie qui coexiste (décisions 34 et 35) le
 * transmet avec lui.
 */
export interface EntreeDesMessages extends Reouvertures {
  dejaVus: ReadonlySet<string>;
}

/** Rend les messages qu'un parcours en attente a reçus (`advance` a rendu `true`) : la remise les laisse de côté. */
export async function processWorkflowAdvance(
  entrants: readonly EntrantRattache[], deps: WorkflowAdvanceDeps, consumed?: ReadonlySet<string>, entree?: EntreeDesMessages,
): Promise<ReadonlySet<string>> {
  const parParcours = new Set<string>();
  for (const { message: m, tenantId } of entrants) {
    // Message déjà consommé par une étape prioritaire (jeton de test) : ce n'est pas une réponse du contact
    // à son parcours, le traiter comme telle ferait avancer le scénario d'un cran pour rien.
    if (consumed?.has(m.messageId)) continue;
    // Numéro inconnu : aucun parcours à faire avancer.
    if (!tenantId) continue;
    // Pas d'avance sur un `standby` : le contact est sur la liste de l'agent de Meta, qui lui répond, et répondre
    // lui reprendrait implicitement le fil. Le `standby` d'un contact absent de la liste arrive ici déjà réécrit en
    // `messages` (`./standby-hors-liste.ts`) : texte comme bouton, il fait avancer le parcours. L'inbox enregistre
    // bien ce message. `field` null (anciennes fixtures) -> on avance.
    if (m.field && m.field !== 'messages') continue;
    // Isolation par message : une erreur sur un contact ne prive pas les autres du même webhook.
    try {
      const entrant: EntrantAvance = {
        reaction: m.type === 'reaction',
        formulaire: m.formulaire === true,
        type: m.type,
        ...(m.type === 'text' && m.body !== null ? { texte: m.body } : {}),
        ...(m.media ? { media: { mime: m.media.mime } } : {}),
        ...(m.messageCite ? { messageCite: m.messageCite } : {}),
        ...(entree?.rouvertes.has(m.messageId) ? { rouverte: true } : {}),
        ...(entree?.attentesLevees.has(m.messageId) ? { attenteLevee: true } : {}),
        ...(entree?.dejaVus.has(m.messageId) ? { redelivre: true } : {}),
      };
      if ((await deps.advance(tenantId, m.waId, m.messageId, m.buttonPayload, entrant)) === true) {
        parParcours.add(m.messageId);
      }
    } catch (err) {
      const erreur = texteDe(err);
      // eslint-disable-next-line no-console
      console.error('processWorkflowAdvance: message ignoré:', erreur);
      // Best-effort, et à la fin : un journal d'échec qui ferait échouer le traitement qu'il observe serait
      // une très mauvaise idée.
      if (deps.journaliserEchec) {
        // Repli si l'erreur n'a pas porté le canal du parcours : celui du fil (WhatsApp, ou le chat du site).
        const contexte = { canal: canalDuFil(m.waId), ...contexteDeLAvance(err) };
        await deps.journaliserEchec({ tenantId, waId: m.waId, messageId: m.messageId, erreur, ...contexte }).catch((e: unknown) => {
          // eslint-disable-next-line no-console
          console.error('processWorkflowAdvance: échec NON journalisé:', messageDe(e));
        });
      }
    }
  }
  return parParcours;
}
