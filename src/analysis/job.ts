import type { AccesCreditIa } from '../agent/acces-credit';
import { prixClientMicroEur } from '../agent/devise';
import { NOTE_ANALYSE } from '../agent/natures-credit';
import { journaliser } from '../lib/journal';
import { LlmApiError } from '../llm/errors';
import { analyzeConversation, InvalidLlmOutputError, type AnalyseEtCout, type AnalysisContext } from './analyzer';
import type { LlmClient } from './llm-client';
import type { OnConversationAnalyzed } from './events';
import type { ConversationAnalysis } from './schema';
import type { CopieFiche } from './fiche';

/** IO du job, injectée (sous-ensemble de PgConversationAnalysisStore). */
export interface AnalyzeStore {
  getContext(conversationId: string): Promise<AnalysisContext | null>;
  /** Rend ce que l'analyse a recopié sur la fiche du contact (`CopieFiche`), ou `null`. */
  save(conversationId: string, tenantId: string, a: ConversationAnalysis, model: { provider: string; model: string }, windowEnd: string | null): Promise<CopieFiche | null>;
  markDone(conversationId: string, windowEnd: string | null): Promise<void>;
  markFailed(conversationId: string): Promise<void>;
  /** Pas de crédit pour la payer : écartée, reprise au prochain message (l'état `hors_offre`). */
  markSansCredit(conversationId: string): Promise<void>;
}

/**
 * 🔴 QUI PAIE L'ANALYSE (décision de Julien, spec Business, lot 2) : le Business sur son Crédit IA, au prix client ; sans
 * crédit, la conversation n'est pas analysée. L'Entreprise n'est ni gardée ni débitée : elle reste à nos frais. Requise :
 * un câblage qui l'oublierait analyserait gratuitement, sans un mot.
 */
export interface FacturationAnalyse {
  /**
   * L'offre de l'espace comprend-elle ENCORE l'analyse ? Relue à l'exécution : un espace redescendu avec une conversation en file
   * ne la paie pas.
   */
  comprise(tenantId: string): Promise<boolean>;
  /** L'espace paie-t-il ses analyses ? Faux pour une Entreprise. */
  surSonCredit(tenantId: string): Promise<boolean>;
  /** L'accès au Crédit IA (`PgAccesCreditIaStore.acces`), celui de son agence pour un marchand. */
  acces(tenantId: string): Promise<AccesCreditIa>;
  commissionPour(tenantId: string): Promise<number>;
  tauxEurParDollar: number;
  debiter(tenantId: string, montantMicroEur: number, note: string): Promise<void>;
}

export interface AnalyzeJobDeps {
  store: AnalyzeStore;
  llm: LlmClient;
  onAnalyzed: OnConversationAnalyzed;
  model: { provider: string; model: string };
  facturation: FacturationAnalyse;
}

/**
 * Le débit, APRÈS l'écriture de l'analyse : une analyse perdue reste à nos frais, et un débit qui échoue se journalise sans
 * faire rejouer (donc repayer) l'appel. Un coût illisible ne débite rien.
 */
async function facturer(f: FacturationAnalyse, tenantId: string, conversationId: string, coutDollars: number | null): Promise<void> {
  try {
    if (coutDollars === null) throw new Error('coût de l’analyse illisible');
    const montant = prixClientMicroEur(coutDollars, f.tauxEurParDollar, await f.commissionPour(tenantId));
    if (montant > 0) await f.debiter(tenantId, montant, NOTE_ANALYSE);
  } catch (err) {
    journaliser('error', 'analyse_debit_impossible', { err, tenantId, conversationId, coutDollars });
  }
}

/**
 * Un refus qui tient à CETTE conversation : le modèle refuse son contenu (200), ou elle est trop lourde pour lui (413). La rejouer
 * ne changerait rien, et le balayage la reprendrait toutes les quinze minutes, sans fin.
 * 🔴 Tout autre refus se rejoue : une clé ou un modèle refusés (401, 403, 404) et une requête mal formée par NOUS (400, 422)
 * touchent TOUTES les conversations, et une panne de réglage marquerait en échec tout ce qui passe pendant qu'elle dure.
 */
const REFUS_DE_CETTE_CONVERSATION: readonly number[] = [200, 413];
const estRefusDurable = (err: unknown): boolean =>
  err instanceof InvalidLlmOutputError || (err instanceof LlmApiError && !err.retryable && REFUS_DE_CETTE_CONVERSATION.includes(err.status));

/**
 * Handler du job `analyze-conversation` : valide le payload, charge le contexte, analyse, persiste, appelle le point
 * de sortie. Sortie LLM invalide ou refus durable du modèle pour cette conversation : markFailed sans rethrow (on ne rejoue
 * pas un contenu cassé) ; réseau, 429, 5xx, clé ou modèle refusés : rethrow (pg-boss rejoue, DLQ à l'épuisement).
 */
export async function analyzeConversationJob(data: unknown, deps: AnalyzeJobDeps): Promise<void> {
  const d = data as { conversationId?: unknown; tenantId?: unknown } | null;
  const conversationId = d?.conversationId;
  const tenantId = d?.tenantId;
  if (typeof conversationId !== 'string' || conversationId === '' || typeof tenantId !== 'string' || tenantId === '') {
    throw new Error('analyze-conversation : conversationId/tenantId manquant dans le payload');
  }

  const ctx = await deps.store.getContext(conversationId);
  if (!ctx) return; // conversation disparue -> rien à faire (cascade de suppression fera le ménage)
  // Rien du client à lire : rien de neuf, ou un message qu'il a supprimé (`getContext` l'écarte). 🔴 `markDone` reçoit
  // jusqu'où on a lu : sinon la suppression ferait réclamer la conversation à chaque tour, à la place de celles qui attendent une analyse.
  if (!ctx.messages.some((m) => m.direction === 'in')) {
    await deps.store.markDone(conversationId, ctx.windowEnd ?? null);
    return;
  }

  // Hors de l'offre depuis sa mise en file : écartée comme sans crédit, le prochain message la reprendra si l'offre revient.
  if (!(await deps.facturation.comprise(tenantId))) {
    await deps.store.markSansCredit(conversationId);
    return;
  }
  const surSonCredit = await deps.facturation.surSonCredit(tenantId);
  if (surSonCredit && (await deps.facturation.acces(tenantId)) !== 'ok') {
    await deps.store.markSansCredit(conversationId);
    return;
  }

  let resultat: AnalyseEtCout;
  try {
    resultat = await analyzeConversation(ctx, { llm: deps.llm });
  } catch (err) {
    if (estRefusDurable(err)) {
      await deps.store.markFailed(conversationId);
      return; // terminal : pas de rethrow
    }
    throw err; // réseau/429/5xx : rethrow -> pg-boss retry + DLQ
  }

  // La copie rendue par `save` part avec l'événement, UN seul point d'appel, direct : un rejeu recopie la même
  // analyse (l'ancienne copie vaut la nouvelle), donc ne fait naître aucun « devient » ; un crash entre les deux
  // lignes perd une transition sans jamais la doubler.
  const copieFiche = await deps.store.save(conversationId, tenantId, resultat.analyse, deps.model, ctx.windowEnd ?? null);
  if (surSonCredit) await facturer(deps.facturation, tenantId, conversationId, resultat.coutDollars);
  await deps.onAnalyzed({ ...resultat.analyse, conversationId, tenantId, copieFiche });
}
