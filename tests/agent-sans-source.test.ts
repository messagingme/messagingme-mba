import { describe, it, expect } from 'vitest';
import { messagesDuContact, phraseSansSource, LANGUES_SANS_SOURCE, PHRASE_SANS_SOURCE } from '../src/agent/sans-source';
import { creerCerveauGateway, type ContexteAgentComplet, type GatewayBrainDeps } from '../src/agent/brain.gateway';
import type { ChatMessage, ReponseChat } from '../src/agent/llm/chat-client';
import type { OutilDefini } from '../src/agent/catalog';
import { ficheVide } from '../src/agent/fiche';
import { SANS_MCP } from './outils-mcp';
import { AUCUN_GESTE, GESTE_MUET } from './gestes';

/**
 * L'agent dit qu'il transmet, quand sa base ne répond pas et qu'aucun bloc ne parle (essai réel du 2026-12-22 : « Tu as
 * quoi comme produit ? », et plus rien).
 */
const rep = (texte: string | null, coutDollars = 0.001): ReponseChat => ({
  texte, appelsOutils: [], finish: 'stop', usage: { tokensIn: 10, tokensOut: 5, tokensCaches: 0, coutDollars }, generationId: null,
});
const ENTREE = { messages: 'Do you ship to Spain?', equipe: undefined, resteMs: 20_000 };
const ANGLAIS = 'I don’t have that information. I’m passing the question on to our team.';

describe('la phrase dite avant de transmettre', () => {
  it('le modèle ne rend que la langue, sur les seuls messages du contact, en bloc délimité', async () => {
    const vus: ChatMessage[][] = [];
    const r = await phraseSansSource(async (m) => { vus.push(m); return rep('en'); }, ENTREE);
    expect(r).toMatchObject({ texte: ANGLAIS, usage: { tokensIn: 10 } });
    expect(vus[0]).toHaveLength(2);
    expect(vus[0]![0]!.content).not.toContain('Spain');
    expect(vus[0]![1]!.content).toBe('<<<MESSAGES_CLIENT\nDo you ship to Spain?\nFIN_MESSAGES_CLIENT>>>');
  });

  it('🔴 rien de ce que le modèle écrit n’atteint le contact : une phrase à nous, toujours', async () => {
    const toutes = await Promise.all(LANGUES_SANS_SOURCE.map(async (l) => (await phraseSansSource(async () => rep(l), ENTREE)).texte));
    expect(new Set(toutes).size).toBe(LANGUES_SANS_SOURCE.length);
    const lu = async (texte: string | null) => (await phraseSansSource(async () => rep(texte), ENTREE)).texte;
    expect(await lu(' « EN ». ')).toBe(ANGLAIS);
    expect(await lu('pt-BR')).toBe('Não tenho essa informação. Vou encaminhar a pergunta para a nossa equipe.');
    expect(await lu('zh_Hans')).toContain('我没有');
    // Une langue que nous n'avons pas : l'anglais.
    expect(await lu('sv')).toBe(ANGLAIS);
    // `in` lirait aussi le prototype : un nom hérité ne fait pas deux lettres, et tout le reste retombe sur le français.
    for (const sortie of ['Oui, nous livrons en Espagne sous 48 h.', 'toString', '', '12', null]) expect(await lu(sortie), String(sortie)).toBe(PHRASE_SANS_SOURCE);
  });

  it('🔴 le contact reçoit toujours quelque chose : panne, plus de temps, aucun texte', async () => {
    let appels = 0;
    const compte = async () => { appels += 1; return rep('en'); };
    expect((await phraseSansSource(async () => { throw new Error('panne'); }, ENTREE)).texte).toBe(PHRASE_SANS_SOURCE);
    expect((await phraseSansSource(compte, { ...ENTREE, resteMs: 0 })).texte).toBe(PHRASE_SANS_SOURCE);
    expect((await phraseSansSource(compte, { ...ENTREE, messages: '' })).texte).toBe(PHRASE_SANS_SOURCE);
    expect(appels).toBe(0);
  });

  it('équipe fermée : la date de reprise suit, en français seulement', async () => {
    const equipe = { disponible: false, reouverture: 'lundi 28 décembre à 9 h' };
    const lu = async (l: string, eq: typeof equipe | { disponible: true; reouverture: null }) => (await phraseSansSource(async () => rep(l), { ...ENTREE, equipe: eq })).texte;
    expect(await lu('fr', equipe)).toBe(`${PHRASE_SANS_SOURCE} Elle reprend lundi 28 décembre à 9 h.`);
    expect(await lu('en', equipe)).toBe(ANGLAIS);
    expect(await lu('fr', { disponible: true, reouverture: null })).toBe(PHRASE_SANS_SOURCE);
  });

  it('la langue se lit sur les trois derniers messages du contact, jamais sur ceux de l’agent', () => {
    const c = (texte: string) => ({ role: 'contact', texte });
    expect(messagesDuContact([c('Un'), c('Deux'), { role: 'agent', texte: 'Non' }, c(' Trois '), c('  '), null, c('Quatre')])).toBe('Deux\nTrois\nQuatre');
    expect(messagesDuContact([{ role: 'agent', texte: 'Non' }])).toBe('');
  });
});

describe('le cerveau, base sans réponse', () => {
  const OUTIL: OutilDefini = { ...SANS_MCP, ...AUCUN_GESTE(),
    id: 'o1', tenantId: 't1', origin: 'mba', name: 'chercher_connaissance',
    description: 'Cherche.', params: [{ name: 'question', type: 'string', source: 'modele', required: true }],
    binding: { handler: 'chercher_connaissance' }, sourceId: null, requestId: null, nePasUtiliser: '', nature: 'integre' as const, outputPaths: [], risk: 'read',
    timeoutMs: 8000, maxBytes: 16384, autonome: false,
  };
  const AGENT: ContexteAgentComplet = {
    modele: 'modele-test', mentionIaFrequence: 'jamais', mentionIa: '', sorties: [],
    contenu: { ...ficheVide(), objectif: 'Aider.' }, outilsActifs: [OUTIL],
    plafonds: { maxAppelsOutils: 12, budgetMicroEur: 30_000 }, contactInconnu: 'tous',
  };
  const recherche: ReponseChat = {
    texte: 'Je regarde…', appelsOutils: [{ id: 'c1', nom: OUTIL.name, argumentsJson: '{"question":"produits"}' }],
    finish: 'tool_calls', usage: { tokensIn: 10, tokensOut: 5, tokensCaches: 0, coutDollars: 0.001 }, generationId: null,
  };

  function monter(sansSourceMuette: boolean, sortie = 'sans_source') {
    const appels: Array<{ messages: ChatMessage[]; outils?: unknown[] }> = [];
    const d: GatewayBrainDeps = {
      client: { completer: async (i) => { appels.push(i); return appels.length === 1 ? recherche : rep('fr', 0.002); } },
      contexte: async () => AGENT,
      commissionPour: async () => 0,
      outils: {
        catalogue: { byName: async () => OUTIL, listActifs: async () => [OUTIL] },
        journal: { ouvrir: async () => 'j1', clore: async () => {} },
        resolveurs: { mba: async () => ({ contenu: { aucune_source: true }, sortie }) },
        sessions: { compterAppel: async () => {} },
        executerGeste: GESTE_MUET,
      },
      alerter: () => {},
    };
    const penser = () => creerCerveauGateway(d).penser({
      agentId: 'a1', tenantId: 't1', transcript: [{ role: 'contact', texte: 'Tu as quoi comme produit ?' }], deadline: Date.now() + 30_000,
      tour: { sessionId: 's1', runId: 'r1', workflowId: 'w1', waId: '33600000000', appelsDejaFaits: 0, coutDejaMicroEur: 0, repondeur: false, sansSourceMuette },
    });
    return { appels, penser };
  }

  it('🔴 personne ne parlera après : la phrase part avec la sortie, et son coût s’ajoute au tour', async () => {
    const { appels, penser } = monter(true);
    const r = await penser();
    expect(r).toMatchObject({ texte: PHRASE_SANS_SOURCE, sortie: 'sans_source' });
    expect(r.usage).toMatchObject({ tokensIn: 20, tokensOut: 10, coutMicroEur: 3000 });
    // 🔴 Le second appel ne reçoit NI outils, NI fiche, NI historique : il ne peut pas répondre de mémoire.
    expect(appels[1]!.outils).toBeUndefined();
    expect(appels[1]!.messages).toHaveLength(2);
    expect(JSON.stringify(appels[1]!.messages)).not.toContain('Aider.');
  });

  it('un bloc du scénario parle après : rien ne change, et le modèle n’est pas rappelé', async () => {
    const { appels, penser } = monter(false);
    expect(await penser()).toMatchObject({ texte: 'Je regarde…', sortie: 'sans_source' });
    expect(appels).toHaveLength(1);
  });

  it('une AUTRE sortie n’est pas concernée', async () => {
    const { appels, penser } = monter(true, 'devis');
    expect((await penser()).sortie).toBe('devis');
    expect(appels).toHaveLength(1);
  });
});
