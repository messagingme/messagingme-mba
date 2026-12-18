import { signalDeBloc, type EntrantAvance, type StartOutcome } from './executor';
import { nextNodeByHandle } from './engine';
import type { WorkflowGraph } from './graph';
import type { DemandeDeLancement } from './lancements';
import type { NodeEvent } from './node-events.pg';
import { CreditWhatsappRefusApresEffets } from '../credit-whatsapp/refus';

/**
 * 🔴 L'ANCIEN BOUTON D'UN MODÈLE REJOUE SA BRANCHE, UNE FOIS SON PARCOURS FINI (MUTAC, 2026-12-17, plan
 * `docs/superpowers/plans/2026-12-18-bouton-apres-parcours.md`, décisions de Julien du 2026-12-18).
 *
 * Le cas : un modèle à deux boutons, le client clique le second, le parcours finit ; il clique ensuite le premier. Aucun
 * parcours n'attend ce clic, qui partait à la remise comme un texte (« Prendre RDV » chez l'agent de Meta, qui l'a passé à
 * un conseiller au lieu d'envoyer le lien). Désormais la branche de CE bouton part, depuis la cible de sa flèche, par le
 * type de lancement `bouton_apres_parcours` (`./lancements.ts`), qui porte la reprise du fil, la fenêtre et la garde
 * marketing.
 *
 * Appelé par `avanceDuParcours` (`src/webhooks/workflow-advance.ts`) quand aucun parcours n'attendait le contact et que
 * l'exécuteur n'a pas pris le message. `true` = la branche est partie, la remise laisse le message ; `false` = le chemin
 * d'avant, dans chacun de ces cas :
 *  - pas un clic sur un bouton de modèle (`btn:`, `card:`) qui cite un message, ou une réaction, un formulaire, un signal
 *    de bloc, un message que Meta redélivre (la première livraison a déjà joué, ou non : rejouer enverrait deux fois) ;
 *  - un message cité qu'aucun bloc n'a envoyé à ce contact ;
 *  - envoyé il y a plus de `DELAI_BOUTON_APRES_PARCOURS_MS` (30 jours, décision) ;
 *  - un parcours du contact EN COURS, qui attend ou dort : il garde le clic (décision), selon ses propres règles ;
 *  - un scénario d'événement pour ce contact (Shopify, HubSpot, WooCommerce) : ses variables ne renaissent pas, l'origine
 *    étant déjà née (0300) ;
 *  - dans la version publiée du jour (décision), le bloc n'existe plus, n'est plus un bloc template, n'envoie plus le
 *    modèle parti (ses boutons ne seraient plus ceux du message reçu), ou aucune flèche ne part de ce bouton ;
 *  - le lancement refusé : offre, rayon, un conseiller qui tient la conversation (décision : il la garde, même son délai
 *    de reprise écoulé), désabonnement, garde marketing. La raison est journalisée, le clic suit la remise.
 *
 * 🔴 LE DOUBLE APPUI (décision de Julien du 2026-12-18, relecture du lot) : les réponses rapides d'un modèle restent
 * actives, et un client tape souvent deux fois. Le premier appui finit le parcours, le second le trouve fini : il
 * rejouerait toute la branche, appel d'API et modèle facturé compris. Le même bouton du même bloc déjà pris par ce contact
 * depuis moins de `DOUBLE_APPUI_MS` (sa mesure `reply_button`, que l'avance d'un parcours qui attend écrit aussi) : le
 * clic est PRIS et rien ne part, le client a déjà sa réponse. Plus tard, il rejoue sa branche (redemander le lien).
 *
 * Un clic qui arrive à Meta en `standby` (le contact sur la liste de l'agent de Meta, ou l'audience « tout le monde » sans
 * le routage des réponses aux modèles vers nous) n'atteint jamais l'avance : cette relance n'y joue pas.
 */

/** Décision de Julien du 2026-12-18 : au-delà, le clic suit le chemin d'avant. */
export const DELAI_BOUTON_APRES_PARCOURS_MS = 30 * 24 * 3600 * 1000;

/** Décision de Julien du 2026-12-18 : le même bouton repris dans ce délai est un double appui, ignoré. */
export const DOUBLE_APPUI_MS = 2 * 60 * 1000;

/** Ce que la base dit du message cité par le clic (`PgBoutonApresParcours.contexteDuClic`). */
export interface ContexteDuClic {
  /** Le bloc qui a envoyé le message à ce contact (mesure `sent`). */
  workflowId: string;
  nodeId: string;
  envoyeLe: Date;
  /**
   * Le modèle parti avec ce message, s'il a été envoyé par un SCÉNARIO (`conversation_messages.template_name`, origine
   * `scenario`), `null` sinon. Le premier modèle d'un événement part du moteur de campagne (origine `campagne`) et garde sa
   * mesure `sent` même quand son parcours n'est pas né : il ne se rejoue jamais sans son événement.
   */
  modele: string | null;
  /** Un parcours du contact attend ou dort. */
  parcoursEnCours: boolean;
  /** Ce scénario a fait naître un parcours d'événement pour ce contact. */
  scenarioDEvenement: boolean;
  /** Ce bouton de ce bloc a été pris par ce contact depuis moins de `DOUBLE_APPUI_MS` (mesure `reply_button`). */
  prisRecemment: boolean;
}

export interface DepsBoutonApresParcours {
  /** `bouton` et `doubleAppuiMs` : le double appui se juge sur CE bouton, dans ce délai. */
  contexteDuClic(tenantId: string, waId: string, messageCite: string, bouton: string, doubleAppuiMs: number): Promise<ContexteDuClic | null>;
  /** Le graphe PUBLIÉ du scénario, scopé espace ; `null` = inconnu (supprimé, autre espace). */
  graphePublie(tenantId: string, workflowId: string): Promise<WorkflowGraph | null>;
  /** L'entrée des lancements (`creerLancements`), jamais l'exécuteur en direct : elle porte le gel hors offre et le rayon. */
  lancer(demande: Extract<DemandeDeLancement, { type: 'bouton_apres_parcours' }>): Promise<StartOutcome | null>;
  /** La mesure `reply_button` du bloc, comme pour un clic que son parcours attendait. Best-effort. */
  mesurer(e: NodeEvent): Promise<void>;
  now(): Date;
}

export type BoutonApresParcours = (
  tenantId: string, waId: string, messageId: string, bouton: string | null, entrant: EntrantAvance,
) => Promise<boolean>;

/** Les handles d'un bouton de modèle : réponse rapide (`btn:<i>`) et bouton d'une carte de carrousel (`card:<c>:btn:<b>`). */
const BOUTON_DE_MODELE = /^(btn:|card:)/;

export function creerBoutonApresParcours(deps: DepsBoutonApresParcours): BoutonApresParcours {
  return async (tenantId, waId, messageId, bouton, entrant) => {
    const cite = entrant.messageCite;
    if (bouton === null || !BOUTON_DE_MODELE.test(bouton) || cite === undefined) return false;
    if (entrant.reaction || entrant.formulaire === true || entrant.redelivre === true || signalDeBloc(entrant) !== undefined) return false;
    const ctx = await deps.contexteDuClic(tenantId, waId, cite, bouton, DOUBLE_APPUI_MS);
    if (ctx === null) return false;
    const refus = (raison: string): false => {
      // eslint-disable-next-line no-console
      console.log(`workflow ${ctx.workflowId}: clic « ${bouton} » de ${waId} sur le modèle du bloc ${ctx.nodeId}, parcours fini : branche non rejouée, ${raison}`);
      return false;
    };
    if (deps.now().getTime() - ctx.envoyeLe.getTime() > DELAI_BOUTON_APRES_PARCOURS_MS) return refus('modèle envoyé il y a plus de 30 jours');
    if (ctx.parcoursEnCours) return refus('un parcours du contact est en cours');
    if (ctx.scenarioDEvenement) return refus('scénario d’événement');
    const graphe = await deps.graphePublie(tenantId, ctx.workflowId);
    const bloc = graphe?.nodes.find((n) => n.id === ctx.nodeId);
    if (!graphe || !bloc) return refus('le bloc n’existe plus dans la version publiée');
    if (bloc.type !== 'template') return refus('le bloc n’est plus un bloc template');
    // Le nom comme `actionOf` l'envoie (sans ses espaces), donc comme `logTemplateSent` l'a journalisé.
    if (ctx.modele === null || String(bloc.data.templateName ?? '').trim() !== ctx.modele) {
      return refus('le bloc n’envoie plus le modèle parti, ses boutons ne seraient plus ceux du message reçu');
    }
    const cible = nextNodeByHandle(graphe, ctx.nodeId, bouton);
    if (cible === null) return refus('aucune flèche ne part de ce bouton');
    if (ctx.prisRecemment) {
      // eslint-disable-next-line no-console
      console.log(`workflow ${ctx.workflowId}: clic « ${bouton} » de ${waId} sur le modèle du bloc ${ctx.nodeId} : double appui (pris il y a moins de 2 minutes), ignoré, rien ne part`);
      return true;
    }
    let issue: StartOutcome | null;
    try {
      issue = await deps.lancer({
        type: 'bouton_apres_parcours', tenantId, workflowId: ctx.workflowId, waId, noeudId: cible, messageDeclencheur: messageId,
      });
    } catch (err) {
      // Le crédit WhatsApp a refusé APRÈS un effet de la branche (un appel d'API, un e-mail) : la branche a joué en partie,
      // le message est pris. Le donner aussi à la remise ferait parler l'agent de Meta par-dessus. Toute autre erreur
      // remonte telle quelle (journal des échecs d'avance), et le message suit la remise.
      if (err instanceof CreditWhatsappRefusApresEffets) {
        refus(`crédit WhatsApp refusé après un effet de la branche (${err.message}) : le message est pris`);
        return true;
      }
      throw err;
    }
    if (issue !== true) return refus(issue ?? 'scénario inconnu');
    // eslint-disable-next-line no-console
    console.log(`workflow ${ctx.workflowId}: clic « ${bouton} » de ${waId} sur le modèle du bloc ${ctx.nodeId}, parcours fini : sa branche part du bloc ${cible}`);
    await deps.mesurer({ tenantId, workflowId: ctx.workflowId, nodeId: ctx.nodeId, waId, kind: 'reply_button', handle: bouton }).catch(() => {});
    return true;
  };
}
