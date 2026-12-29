import { describe, it, expect } from 'vitest';
import { analyzeConversationJob, type AnalyzeStore, type FacturationAnalyse } from '../src/analysis/job';
import type { AnalysisContext } from '../src/analysis/analyzer';
import type { LlmClient, LlmReponse } from '../src/analysis/llm-client';
import { NOTE_ANALYSE } from '../src/agent/natures-credit';
import { LlmApiError } from '../src/llm/errors';
import type { AccesCreditIa } from '../src/agent/acces-credit';
import type { AnalyseTerminee, StoredConversationAnalysis } from '../src/analysis/events';
import type { ConversationAnalysis } from '../src/analysis/schema';

const validJson = JSON.stringify({
  sentiment: 'positif', intent: 'demande_devis', topic: 'devis', resolved: false,
  entities: {}, action_suggestion: 'creer_devis', confidence: 0.9, justification: 'veut un devis',
});

class Llm implements LlmClient {
  constructor(private readonly out: string | Error, private readonly cout: number | null = 0.004) {}
  appels = 0;
  async complete(): Promise<LlmReponse> {
    this.appels += 1;
    if (this.out instanceof Error) throw this.out;
    return { texte: this.out, coutDollars: this.cout };
  }
}

interface Cap { saved: Array<{ id: string; a: ConversationAnalysis; windowEnd: string | null }>; failed: string[]; done: string[]; bornes: Array<string | null>; sansCredit: string[] }
function fakeStore(ctx: AnalysisContext | null): { store: AnalyzeStore; cap: Cap } {
  const cap: Cap = { saved: [], failed: [], done: [], bornes: [], sansCredit: [] };
  const store: AnalyzeStore = {
    getContext: async () => ctx,
    save: async (id, _t, a, _m, windowEnd) => { cap.saved.push({ id, a, windowEnd }); return null; },
    markDone: async (id, borne) => { cap.done.push(id); cap.bornes.push(borne); },
    markFailed: async (id) => { cap.failed.push(id); },
    markSansCredit: async (id) => { cap.sansCredit.push(id); },
  };
  return { store, cap };
}

const windowEnd = '2026-01-01 00:00:00.123456+00'; // borne = chaîne texte timestamptz (précision µs), pas un Date
const ctx: AnalysisContext = { messages: [{ direction: 'in', body: 'devis ?', type: 'text' }], signals: { hasHumanOutbound: false }, windowEnd };
const model = { provider: 'anthropic', model: 'm' };

/** Une Entreprise. ⚠️ Un `debiter` qui lèverait ne prouverait rien, le job avale l'échec d'un débit : son absence se compte plus bas. */
const entreprise: FacturationAnalyse = {
  comprise: async () => true,
  surSonCredit: async () => false,
  acces: async () => { throw new Error('l’accès d’une Entreprise ne se lit pas ici'); },
  commissionPour: async () => 10, tauxEurParDollar: 1,
  debiter: async () => {},
};

describe('analyzeConversationJob', () => {
  it('succès -> save + onAnalyzed appelés', async () => {
    const { store, cap } = fakeStore(ctx);
    const analyzed: StoredConversationAnalysis[] = [];
    await analyzeConversationJob({ conversationId: 'c1', tenantId: 't1' }, { store, llm: new Llm(validJson), onAnalyzed: async (a) => { analyzed.push(a); }, model, facturation: entreprise });
    expect(cap.saved.map((s) => s.id)).toEqual(['c1']);
    expect(cap.saved[0]!.windowEnd).toEqual(windowEnd); // borne de fenêtre transmise à save (course d'analyse)
    expect(analyzed[0]).toMatchObject({ conversationId: 'c1', tenantId: 't1', intent: 'demande_devis' });
  });

  it('🔴 la copie faite sur la fiche par `save` part avec l’événement (« un champ d’analyse devient » en naît)', async () => {
    const { store } = fakeStore(ctx);
    const apres = {
      intention: 'demande_devis' as const, sentiment: 'neutre' as const, satisfaction: null, urgence: null, resolue: false,
      sujet: 'devis', traiteePar: 'automatise' as const, action: 'creer_devis' as const, analyseLe: new Date(), fenetreFin: new Date(), conversationId: 'c1',
    };
    const copie = { contactId: 'k1', waId: '33611', avant: null, apres };
    const recus: AnalyseTerminee[] = [];
    await analyzeConversationJob({ conversationId: 'c1', tenantId: 't1' }, {
      store: { ...store, save: async () => copie }, llm: new Llm(validJson), onAnalyzed: async (a) => { recus.push(a); }, model, facturation: entreprise,
    });
    expect(recus[0]?.copieFiche).toBe(copie);
    // Et `null` quand rien n'a été recopié : jamais `undefined`, qui se lirait comme une copie oubliée.
    const recus2: AnalyseTerminee[] = [];
    await analyzeConversationJob({ conversationId: 'c1', tenantId: 't1' }, { store, llm: new Llm(validJson), onAnalyzed: async (a) => { recus2.push(a); }, model, facturation: entreprise });
    expect(recus2[0]?.copieFiche).toBeNull();
  });

  it('JSON invalide x2 -> markFailed, PAS de rethrow, pas de save', async () => {
    const { store, cap } = fakeStore(ctx);
    await analyzeConversationJob({ conversationId: 'c1', tenantId: 't1' }, { store, llm: new Llm('nope'), onAnalyzed: async () => {}, model, facturation: entreprise });
    expect(cap.failed).toEqual(['c1']);
    expect(cap.saved).toHaveLength(0);
  });

  it('erreur réseau LLM (retryable) -> rethrow (pg-boss retry), pas de markFailed', async () => {
    const { store, cap } = fakeStore(ctx);
    const err = Object.assign(new Error('down'), { retryable: true });
    await expect(analyzeConversationJob({ conversationId: 'c1', tenantId: 't1' }, { store, llm: new Llm(err), onAnalyzed: async () => {}, model, facturation: entreprise })).rejects.toThrow('down');
    expect(cap.failed).toHaveLength(0);
    expect(cap.saved).toHaveLength(0);
  });

  it.each([
    ['le modèle refuse ce contenu (200)', 200], ['trop lourde pour lui (413)', 413],
  ])('🔴 %s : markFailed, sans rethrow, sinon le balayage la reprendrait sans fin', async (_nom, statut) => {
    const { store, cap } = fakeStore(ctx);
    await analyzeConversationJob({ conversationId: 'c1', tenantId: 't1' }, { store, llm: new Llm(new LlmApiError(statut, 'refus', false)), onAnalyzed: async () => {}, model, facturation: entreprise });
    expect(cap.failed).toEqual(['c1']);
    expect(cap.saved).toHaveLength(0);
  });

  it.each([[400], [401], [403], [404], [422]])('🔴 un refus de réglage (%i : clé, modèle, requête mal formée par nous) se rejoue : il touche toutes les conversations, aucune n’est marquée en échec', async (statut) => {
    const { store, cap } = fakeStore(ctx);
    await expect(analyzeConversationJob({ conversationId: 'c1', tenantId: 't1' }, { store, llm: new Llm(new LlmApiError(statut, 'clé refusée', false)), onAnalyzed: async () => {}, model, facturation: entreprise }))
      .rejects.toThrow('clé refusée');
    expect(cap.failed).toHaveLength(0);
  });

  it('contexte vide (rien de nouveau) -> markDone, aucun appel LLM/save', async () => {
    const { store, cap } = fakeStore({ messages: [], signals: { hasHumanOutbound: false } });
    await analyzeConversationJob({ conversationId: 'c1', tenantId: 't1' }, { store, llm: new Llm(validJson), onAnalyzed: async () => {}, model, facturation: entreprise });
    expect(cap.done).toEqual(['c1']);
    expect(cap.saved).toHaveLength(0);
  });

  it('🔴 plus rien du client à lire (son message supprimé, seul reste le nôtre) : ni modèle ni analyse, et `markDone` sait jusqu’où on a lu', async () => {
    const { store, cap } = fakeStore({ messages: [{ direction: 'out', body: 'Bonjour', type: 'text' }], signals: { hasHumanOutbound: false }, windowEnd });
    const llm = new Llm(validJson);
    await analyzeConversationJob({ conversationId: 'c1', tenantId: 't1' }, { store, llm, onAnalyzed: async () => {}, model, facturation: entreprise });
    expect([llm.appels, cap.saved.length, cap.done, cap.bornes]).toEqual([0, 0, ['c1'], [windowEnd]]);
  });

  it('conversation disparue -> no-op', async () => {
    const { store, cap } = fakeStore(null);
    await analyzeConversationJob({ conversationId: 'c1', tenantId: 't1' }, { store, llm: new Llm(validJson), onAnalyzed: async () => {}, model, facturation: entreprise });
    expect(cap.saved).toHaveLength(0);
    expect(cap.done).toHaveLength(0);
    expect(cap.failed).toHaveLength(0);
  });

  it('payload sans conversationId -> throw', async () => {
    const { store } = fakeStore(ctx);
    await expect(analyzeConversationJob({}, { store, llm: new Llm(validJson), onAnalyzed: async () => {}, model, facturation: entreprise })).rejects.toThrow(/manquant/);
  });
});

/**
 * 🔴 QUI PAIE L'ANALYSE (spec Business, lot 2, décision de Julien) : le Business sur son Crédit IA au prix client, sans
 * crédit pas d'analyse ; l'Entreprise à nos frais.
 */
describe('l’analyse d’un Business se paie sur son Crédit IA', () => {
  function monter(o: { comprise?: boolean; acces?: AccesCreditIa; cout?: number | null; debit?: () => Promise<void>; surSonCredit?: boolean; save?: AnalyzeStore['save'] } = {}) {
    const { store: base, cap } = fakeStore(ctx);
    const store: AnalyzeStore = { ...base, save: o.save ?? base.save };
    const llm = new Llm(validJson, o.cout === undefined ? 0.004 : o.cout);
    const debits: Array<[string, number, string]> = [];
    const analysees: string[] = [];
    const facturation: FacturationAnalyse = {
      comprise: async () => o.comprise ?? true,
      surSonCredit: async () => o.surSonCredit ?? true,
      acces: async () => o.acces ?? 'ok',
      commissionPour: async () => 15,
      tauxEurParDollar: 0.92,
      debiter: async (t, m, note) => { await o.debit?.(); debits.push([t, m, note]); },
    };
    const jouer = () => analyzeConversationJob({ conversationId: 'c1', tenantId: 't1' }, {
      store, llm, onAnalyzed: async (a) => { analysees.push(a.conversationId); }, model, facturation,
    });
    return { cap, llm, debits, analysees, jouer };
  }

  it('🔴 un espace redescendu avec une conversation en file : ni appel au modèle, ni débit, la conversation est écartée', async () => {
    const m = monter({ comprise: false });
    await m.jouer();
    expect([m.llm.appels, m.debits, m.cap.saved, m.analysees]).toEqual([0, [], [], []]);
    expect(m.cap.sansCredit).toEqual(['c1']);
  });

  it('🔴 débitée une fois, au prix client, après l’écriture', async () => {
    const m = monter();
    await m.jouer();
    // 0,004 $ à 0,92 = 3 680 micro-euros, + 15 % = 4 232.
    expect(m.debits).toEqual([['t1', 4_232, NOTE_ANALYSE]]);
    expect(m.cap.saved).toHaveLength(1);
    expect(m.analysees).toEqual(['c1']);
  });

  it.each(['epuise', 'agence', 'plafond'] as const)('🔴 sans crédit (%s) : aucun appel au modèle, conversation écartée jusqu’au prochain message', async (acces) => {
    const m = monter({ acces });
    await m.jouer();
    expect(m.llm.appels).toBe(0);
    expect(m.cap).toMatchObject({ sansCredit: ['c1'], saved: [], failed: [], done: [] });
    expect(m.debits).toEqual([]);
    expect(m.analysees).toEqual([]);
  });

  it('🔴 une Entreprise n’est jamais débitée, même sans crédit : son analyse reste à nos frais', async () => {
    const m = monter({ surSonCredit: false, acces: 'epuise' });
    await m.jouer();
    expect(m.analysees).toEqual(['c1']);
    expect(m.debits).toEqual([]);
  });

  it('🔴 une analyse que la base n’a pas gardée n’est pas débitée : le rejeu la repaierait', async () => {
    const m = monter({ save: async () => { throw new Error('base muette'); } });
    await expect(m.jouer()).rejects.toThrow('base muette');
    expect(m.debits).toEqual([]);
  });

  it('🔴 un débit qui échoue ne fait ni rejouer ni perdre l’analyse', async () => {
    const m = monter({ debit: async () => { throw new Error('base muette'); } });
    await expect(m.jouer()).resolves.toBeUndefined();
    expect(m.cap.saved).toHaveLength(1);
    expect(m.analysees).toEqual(['c1']);
  });

  it('un coût illisible ne débite rien, l’analyse reste', async () => {
    const m = monter({ cout: null });
    await m.jouer();
    expect(m.debits).toEqual([]);
    expect(m.analysees).toEqual(['c1']);
  });
});
