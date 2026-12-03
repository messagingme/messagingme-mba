import { randomInt } from 'node:crypto';
import { sha256Hex } from '../lib/signature';
import type { CampaignCategory } from './types';
import type { TemplateParam } from '../crm/template';
import type { WorkflowGraph } from '../workflow/graph';
import type { OuvertureFigee } from '../workflow/ouverture-api';

/**
 * LA MARQUE D'UNE CAMPAGNE PRÉPARÉE PAR L'ASSISTANT (spec « Campagnes depuis Claude »). Le code que Claude recopiait a
 * disparu (lot 1 du CSM virtuel, B8, décision de Julien du 2026-11-26) : le lancement part sur le clic d'un admin, par le
 * oui de mise en ligne (`src/mise-en-ligne/envois.ts`), qui garde l'état montré (`EtatConfirme`) et le relit. Reste la
 * ligne de `campagne_confirmations`, qui dit qu'un brouillon vient de l'assistant (seul cas où `replaces` le remplace),
 * et l'empreinte de l'état. Le code posé n'est plus jamais rendu ni réclamé.
 */

/** Sans 0, O, 1 ni I : un code relu à voix haute ou recopié ne se confond pas. */
export const ALPHABET_CODE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const LONGUEUR_CODE = 6;
export const DUREE_CODE_MS = 30 * 60 * 1000;

/** L'état d'une campagne tel que le récapitulatif l'a montré, relu en base aux deux bouts. */
export interface EtatConfirme {
  templateName: string;
  templateLanguage: string;
  category: CampaignCategory;
  /** La date prévue, en ISO, ou null pour un lancement immédiat. */
  prevueLe: string | null;
  paramMapping: TemplateParam[];
  /** Les destinataires en attente. */
  recipientCount: number;
  status: string;
  /**
   * Le débit, en messages par minute au plus (`campaigns.rate_per_minute`) ; `null` : le débit par défaut du serveur. La
   * page du oui le dit, et le clic le relit (B10, livraison 8d).
   */
  ratePerMinute: number | null;
  /**
   * Les envois qui échouent sont-ils réessayés : la case de la campagne, ou l'ancien réglage de l'espace pour une campagne
   * qui ne l'a pas exprimée, la règle même du balayage (`REESSAI_EFFECTIF_SQL`). La page du oui le dit (B10, livraison 8d).
   */
  reessayer: boolean;
  /**
   * Les réglages de l'assistant de la console que la page du oui dit et que le clic relit (B10, livraison 9b), chacun lu
   * dans la colonne que lit la règle qui l'applique. N'envoyer qu'aux heures d'ouverture de l'espace
   * (`campaigns.business_hours_only`, lue par le moteur).
   */
  heuresOuvrees: boolean;
  /** Le réessai d'un échec part à toute heure (`campaigns.rattrapage_hors_horaires`, lue par le balayage de relance). */
  rattrapageHorsHoraires: boolean;
  /**
   * Ce que devient la réponse d'un contact au premier étage (`campaign_etages.devenir` du rang 1) et la répartition dans
   * l'équipe (`campaigns.assignation`), que `devenirEffectif` lit ensemble à la réponse ; `null` : rien de posé.
   */
  devenir: 'mba' | 'inbox' | null;
  assignation: 'personne' | 'tour_de_role' | null;
  /** La personne d'une répartition à une personne (`campaigns.assignation_user_id`). */
  assignationUserId: string | null;
  /**
   * Son adresse et son nom, quand elle reçoit encore une conversation de cet espace (la condition d'`assignerSiLibre` : un
   * membre de l'espace, non désactivé) ; tous deux `null` sinon, et elle ne recevrait rien. L'adresse la distingue d'un
   * homonyme, comme les pages de l'équipe (`quiEst`), et le nom peut être vide (relecture de la 9b).
   */
  assignationEmail: string | null;
  assignationNom: string | null;
  /** Le répondeur que désigne le premier étage (`campaign_etages.repondeur` et son agent IA, lus par la remise). */
  repondeur: 'mba' | 'agent' | null;
  repondeurAgentId: string | null;
  /**
   * Le nom de cet agent IA quand il est un agent ACTIF de cet espace ; `null` sinon : désactivé, il ne répondrait pas, et
   * l'équipe recevrait la conversation (relecture de la 9b).
   */
  repondeurAgentNom: string | null;
  /**
   * Le scénario que la campagne démarre pour chaque destinataire (B10, livraison 9c) : `campaigns.workflow_id`, la colonne
   * que lit le moteur ; `null` pour une campagne de modèle. Un scénario supprimé depuis la vide (`on delete set null`).
   */
  workflowId: string | null;
  /** Ce scénario tel que le moteur le lancera ; `null` sans scénario. */
  scenario: ScenarioDeCampagne | null;
  /**
   * L'ouverture sur laquelle la campagne de scénario est figée (B10, livraison 9d) : `campaigns.ouverture_figee`, la colonne
   * que le moteur compare au départ de chaque contact (`lancements.lancer`). `null` : une campagne de modèle, ou une campagne
   * de scénario créée avant la colonne, qui part comme avant ; la page le dit.
   */
  ouverture: OuvertureFigee | null;
  /**
   * Son scénario a été supprimé depuis : la clé étrangère de 0024 a vidé `workflow_id`, et elle n'a pas de modèle. Le moteur
   * refuse ses destinataires, et la préparation du oui la refuse (B10, livraison 9d).
   */
  scenarioSupprime: boolean;
}

/**
 * Le scénario d'une campagne, lu comme le moteur le lit au départ de CHAQUE parcours, puis à chacune de ses étapes
 * (`lancements.lancer` puis `grapheDuRun` : la ligne de l'espace par `getById`, hors scénario système, son graphe PUBLIÉ, que
 * rien ne fige pour une campagne) : la page du oui le dit, et le clic le relit (B10, livraison 9c).
 */
export interface ScenarioDeCampagne {
  nom: string;
  /**
   * La version en ligne et sa date (`workflow_versions`, la dernière : le déclencheur de 0315 en pose une à chaque écriture
   * qui change ce qui joue) ; `null` sans version (un graphe vide, jamais publié).
   */
  version: number | null;
  publieeLe: string | null;
  /**
   * Le graphe publié, ses blocs sans leur position (`position` à zéro) : déplacer un bloc ne change pas ce qui part, et ne
   * rend pas le clic caduc ; tout autre changement de ce qui joue, si.
   */
  graphe: WorkflowGraph;
}

/**
 * Un JSON à clés triées : la même valeur donne le même texte, quel que soit l'ordre de construction. L'empreinte d'une
 * mise en ligne (`src/mise-en-ligne/mise-en-ligne.ts`) passe aussi par elle.
 */
export function canonique(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonique).join(',')}]`;
  if (v !== null && typeof v === 'object') {
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonique((v as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

export function empreinteEtat(e: EtatConfirme): string {
  return sha256Hex(canonique(e));
}

export function nouveauCode(): string {
  return Array.from({ length: LONGUEUR_CODE }, () => ALPHABET_CODE[randomInt(ALPHABET_CODE.length)]).join('');
}

/** Le code n'est jamais gardé en clair. Casse et espaces d'une recopie n'y changent rien. */
export function empreinteCode(code: string): string {
  return sha256Hex(code.trim().toUpperCase());
}

/**
 * Les confirmations en base (`campagne_confirmations`, migration 0245). 🔴 Chaque requête filtre `tenant_id` : c'est
 * le seul contrôle d'isolation. Une ligne présente dit aussi que le brouillon vient de l'assistant.
 */
export interface ConfirmationStore {
  /** Pose (ou renouvelle) le code d'une campagne de l'espace. `null` : la campagne n'est pas de cet espace. */
  poser(tenantId: string, campaignId: string, etat: string): Promise<{ code: string; expireLe: Date } | null>;
  /** Le brouillon a-t-il été préparé depuis l'assistant ? */
  existe(tenantId: string, campaignId: string): Promise<boolean>;
}
