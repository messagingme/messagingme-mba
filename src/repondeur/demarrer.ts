import type { AgentComplet } from '../agent/agent-store';
import type { AccesCreditIa } from '../agent/acces-credit';
import type { Lancements } from '../workflow/lancements';
import type { SystemeScenario } from '../workflow/store.pg';
import { grapheDuRepondeur } from './graphe';
import { journaliser } from '../lib/journal';
import { estAdresseDeVisiteur } from '../crm/identity';

/**
 * LE DÉMARREUR DU RÉPONDEUR (lot 5, spec `docs/superpowers/specs/2026-10-04-repondeur-par-defaut-design.md`, § 5) :
 * l'agent IA désigné prend le message que personne ne tient. Appelé par la remise « personne ne suit »
 * (`ControleDuFil.remettreSiPersonneNeSuit`, `src/inbox/fil.ts`) APRÈS ses gardes (délai de l'équipe, parcours en
 * attente, contact muet, fil de test, numéro) : ce module ne décide que si l'agent PEUT répondre, puis le lance.
 *
 * Tout le reste est le moteur existant : le scénario système de l'espace pour ancre, un graphe construit ici et figé
 * dans le parcours (`fourni_fige`), le type de lancement `repondeur`, la session et le tour d'un bloc Agent IA.
 *
 * Ce qu'il rend, et ce que la remise en fait :
 *  - `parti` : le parcours est lancé, le premier tour enfilé ;
 *  - `credit_epuise` : le solde est nul ou négatif, RIEN n'a démarré (ni parcours, ni session : un tour sortirait
 *    aussitôt par le plafond, et chaque message en ouvrirait un), l'alerte aux admins est partie (une par jour) ;
 *  - `ia_agence` : l'agence de ce marchand a fermé son IA, ou son budget est atteint (0373), RIEN n'a démarré ; aucune alerte ;
 *  - `plafond_ia` : une Entreprise (illimitée) a atteint son plafond de sécurité du mois, RIEN n'a démarré ; aucune
 *    alerte au client, Julien est prévenu par le balayage horaire (`src/agent/plafond-ia.ts`) ;
 *  - `credit_whatsapp_epuise` : le numéro est sur la ligne du Crédit WhatsApp et ne peut rien envoyer (solde nul,
 *    ligne arrêtée), RIEN n'a démarré ; aucune alerte du crédit IA, qui n'est pas en cause ;
 *  - `indisponible` : le modèle n'est pas configuré sur l'instance, ou l'agent n'est plus actif ;
 *  - `refuse` : le lancement a refusé (fil tenu par un opérateur, numéro délié, désabonné), sa raison est journalisée.
 * Les trois derniers passent la conversation à l'équipe : le client n'attend pas un robot qui ne viendra pas.
 */
export type IssueRepondeur = 'parti' | 'credit_epuise' | 'ia_agence' | 'plafond_ia' | 'credit_whatsapp_epuise' | 'indisponible' | 'refuse';

export interface DepsDemarreurRepondeur {
  /** La fiche entière, scopée espace : son statut et ses règles d'arrêt (celles que le modèle peut emprunter). */
  agents: { complet(tenantId: string, id: string): Promise<Pick<AgentComplet, 'id' | 'status' | 'contenu'> | null> };
  /** L'accès de l'espace au Crédit IA (`PgAccesCreditIaStore.acces`) : un solde positif, ou une Entreprise sous son plafond. */
  acces: { acces(tenantId: string): Promise<AccesCreditIa> };
  /** L'ancre des parcours du répondeur, créée à la première utilisation (`PgWorkflowStore.assurerScenarioSysteme`). */
  scenarios: { assurerScenarioSysteme(tenantId: string, systeme: SystemeScenario): Promise<string> };
  /** Les lancements du processus (`buildWorkflowRuntime`), jamais un second exemplaire. */
  lancements: Pick<Lancements, 'lancer'>;
  /**
   * Le modèle est-il configuré (`AI_GATEWAY_API_KEY`) ? Sans lui, la file des tours n'est pas consommée : un
   * parcours lancé attendrait sur le bloc pour toujours, et le contact resterait muet derrière lui.
   */
  gatewayDisponible: boolean;
  /** L'alerte de crédit épuisé aux admins de l'espace (`src/repondeur/alerte-credit.ts`). Ne lève jamais. */
  alerteCredit: { alerter(tenantId: string): Promise<void> };
  /**
   * Le Crédit WhatsApp bloque-t-il le numéro de l'espace (`GardeCreditWhatsapp.bloque`) ? 🔴 Requise : oubliée, l'agent
   * démarrerait sur un numéro de la ligne à sec, le tour serait payé et sa réponse refusée à l'envoi.
   */
  creditWhatsapp: { bloque(tenantId: string): Promise<boolean> };
}

export interface DemarreurRepondeur {
  /**
   * `agentId` : le répondeur que la remise vient de lire dans les réglages (une seule lecture par message).
   * `messageDeclencheur` : le dernier message du contact, inscrit comme déjà reçu par le parcours (sa redélivrance
   * n'enfile pas un second tour) ; `null` = inconnu.
   */
  demarrer(tenantId: string, waId: string, o: { agentId: string; messageDeclencheur: string | null }): Promise<IssueRepondeur>;
}

export function creerDemarreurRepondeur(deps: DepsDemarreurRepondeur): DemarreurRepondeur {
  return {
    async demarrer(tenantId, waId, { agentId, messageDeclencheur }) {
      if (!deps.gatewayDisponible) return 'indisponible';
      const agent = await deps.agents.complet(tenantId, agentId);
      // Désactivé ou supprimé entre le réglage et ce message : la désactivation et la clé étrangère remettent le
      // réglage à nul, ceci ne couvre que la fenêtre entre les deux.
      if (!agent || agent.status !== 'active') return 'indisponible';
      // 🔴 Le crédit AVANT tout démarrage : à sec, un parcours et une session par message, chacun sorti aussitôt par le
      // plafond, rempliraient la base pour rien. Même règle que le tour (`src/agent/run-turn.ts`).
      const acces = await deps.acces.acces(tenantId);
      if (acces === 'epuise') {
        await deps.alerteCredit.alerter(tenantId);
        return 'credit_epuise';
      }
      if (acces === 'agence') return 'ia_agence';
      if (acces === 'plafond') return 'plafond_ia';
      // Le Crédit WhatsApp, de même : un numéro de la ligne de crédit à sec ne porterait pas la réponse. Rien ne démarre,
      // la conversation va à l'équipe. L'agent de Meta n'y est pas soumis : sa facture est à part, chez Meta. Un visiteur
      // du site non plus : sa réponse ne passe pas par ce numéro.
      if (!estAdresseDeVisiteur(waId) && await deps.creditWhatsapp.bloque(tenantId)) return 'credit_whatsapp_epuise';
      const workflowId = await deps.scenarios.assurerScenarioSysteme(tenantId, 'repondeur');
      const issue = await deps.lancements.lancer({
        type: 'repondeur', tenantId, workflowId, waId,
        graphe: grapheDuRepondeur({ id: agent.id, sorties: agent.contenu.sorties }),
        fenetreOuverte: true,
        messageDeclencheur,
      });
      if (issue === true) return 'parti';
      journaliser('warn', 'repondeur_non_demarre', { tenantId, waId, raison: issue });
      return 'refuse';
    },
  };
}
