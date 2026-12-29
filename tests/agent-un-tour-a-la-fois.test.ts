import { describe, expect, it } from 'vitest';
import { runTurn, type RunTurnDeps } from '../src/agent/run-turn';
import { creerRelaisDuTour, type DernierRecu, type RelaisDuTour } from '../src/agent/relais';
import { nonLusApresLaReponse, type EntreeDeMemoire } from '../src/agent/memoire';
import { creerCerveauGateway } from '../src/agent/brain.gateway';
import { parseAgentTurnJob, type AgentTurnJob } from '../src/agent/turn-job';
import { estAdresseDeVisiteur } from '../src/crm/identity';
import type { AgentSession, AgentSessionStatus } from '../src/agent/session-store';
import { TOUR_EN_COURS_MAX_S } from '../src/agent/session-store';
import { AGE_TOUR_MORT_S } from '../src/agent/tour-bloque-sweep';
import { BUDGET_VOCAUX_MS, DELAI_TRANSCRIPTION_AGENT_MS } from '../src/agent/vocaux';
import { DEADLINE_MS } from '../src/agent/run-turn';
import { ficheVide } from '../src/agent/fiche';
import { jamaisDesabonne, jamaisNosMachines, numeroJamaisBloque } from './consentement';

/**
 * UN SEUL TOUR EN COURS PAR CONVERSATION (plan 2026-12-28) : deux messages à trois secondes d'écart ouvraient deux tours en
 * parallèle, donc deux réponses qui s'ignoraient et la mention d'IA écrite deux fois.
 */

const JOB: AgentTurnJob = {
  tenantId: 't1', runId: 'r1', sessionId: 's1', workflowId: 'wf1', nodeId: 'a', waId: '33600', raison: 'demarrage', tours: 0,
};
const recu = (id: string, le: string, texte = `texte ${id}`): DernierRecu => ({ id, metaId: `wamid.${id}`, texte, le });
const M1 = recu('m1', '2026-12-28T11:11:57.024Z');
const M2 = recu('m2', '2026-12-28T11:12:00.096Z');

function monde(o: { apres: DernierRecu | null | Error; decision?: { texte: string | null; sortie: string | null }; over?: Partial<RunTurnDeps>; penser?: () => Promise<never> }) {
  const redemandes: AgentTurnJob[] = [];
  const gardes: AgentTurnJob[] = [];
  const confies: DernierRecu[] = [];
  const ordre: string[] = [];
  const transcripts: unknown[] = [];
  let lectures = 0;
  const relais: RelaisDuTour = {
    dernierRecu: async () => {
      lectures += 1;
      ordre.push(`dernierRecu ${lectures}`);
      if (lectures === 1) return M1;
      if (o.apres instanceof Error) throw o.apres;
      return o.apres;
    },
    garder: async (job) => { gardes.push(job); },
    redemander: async (job) => { ordre.push('redemander'); redemandes.push(job); },
    confier: async (_t, _w, m) => { ordre.push('confier'); confies.push(m); },
  };
  const session: AgentSession = {
    id: 's1', tenantId: 't1', runId: 'r1', agentId: 'ag1', nodeId: 'a', waId: '33600',
    tours: 1, appelsOutils: 0, coutMicroEur: 0, status: 'en_cours', ouvertLe: '2026-12-28T11:11:57.000Z',
  };
  const deps: RunTurnDeps = {
    estDesabonne: jamaisDesabonne, numeroBloque: numeroJamaisBloque, ecritParNosMachines: jamaisNosMachines,
    sortiesMuettes: async () => ({ humain: false, sansSource: false }),
    relais,
    sessions: {
      prendreLeTour: async () => session,
      clore: async (_t: string, _i: string, s: AgentSessionStatus) => { ordre.push(`clore ${s}`); },
      ajouterAuTranscript: async (_t: string, _i: string, e: unknown) => { transcripts.push(e); },
      ajouterCout: async () => {},
      finirLeTour: async () => { ordre.push('finirLeTour'); },
      vieillirLeTour: async () => { ordre.push('vieillirLeTour'); },
      byRun: async () => session,
      sortieAppliquee: async () => { ordre.push('sortieAppliquee'); },
    } as unknown as RunTurnDeps['sessions'],
    brain: { penser: o.penser ?? (async () => o.decision ?? { texte: 'Bonjour !', sortie: null }) },
    lireRun: async () => ({ status: 'waiting', currentNode: 'a' }),
    agents: { byId: async () => ({
      id: 'ag1', tenantId: 't1', mentionIa: 'Je suis une IA.', mentionIaFrequence: 'session' as const, modele: 'm', status: 'active' as const,
      plafonds: { maxTours: 8, maxAppelsOutils: 12, budgetMicroEur: 30_000 }, inactiviteMinutes: 30, contactInconnu: 'lecture_seule' as const,
    }) },
    lireConversation: async () => { ordre.push('lireConversation'); return [{ role: 'contact', texte: M1.texte, at: M1.le }]; },
    envoyer: async () => { ordre.push('envoyer'); },
    sortir: async () => { ordre.push('sortir'); },
    ...o.over,
  };
  return { deps, redemandes, gardes, confies, ordre, transcripts };
}

describe('runTurn : un message arrivé pendant le tour', () => {
  it('🔴 il redemande le tour SUIVANT, au numéro que la session porte, une fois la marque retirée', async () => {
    const m = monde({ apres: M2 });
    expect((await runTurn(JOB, m.deps)).fait).toBe('repondu');
    // `tours: 1` : le numéro rendu par `prendreLeTour`. Un autre serait refusé comme un rejeu, et le message perdu.
    expect(m.redemandes).toEqual([{ ...JOB, raison: 'message', tours: 1 }]);
    expect(m.confies).toEqual([]);
    // Redemandé AVANT la marque retirée, le tour serait refusé ; relu avant, un message arrivé entre les deux serait perdu.
    expect(m.ordre.slice(-3)).toEqual(['finirLeTour', 'dernierRecu 2', 'redemander']);
    // Noté AVANT la lecture de la conversation : noté après, un message arrivé entre les deux passerait pour lu.
    expect(m.ordre.indexOf('dernierRecu 1')).toBeLessThan(m.ordre.indexOf('lireConversation'));
  });

  it('aucun message n’est arrivé : rien n’est redemandé', async () => {
    const m = monde({ apres: M1 });
    await runTurn(JOB, m.deps);
    expect(m.redemandes).toEqual([]);
    expect(m.confies).toEqual([]);
  });

  it('🔴 un tour qui n’avait rien à lire redemande aussi le suivant : le message arrivé pendant lui n’attend pas le prochain', async () => {
    // Un message sans corps (`unsupported`) ouvre un tour muet ; le texte écrit juste après a été refusé pendant lui (`occupe`).
    const m = monde({ apres: M2, over: { lireConversation: async () => [] } });
    expect((await runTurn(JOB, m.deps)).fait).toBe('rien_a_lire');
    expect(m.redemandes).toEqual([{ ...JOB, raison: 'message', tours: 1 }]);
    expect(m.ordre.slice(-3)).toEqual(['finirLeTour', 'dernierRecu 2', 'redemander']);
  });

  it('rien à lire et aucun message arrivé : rien n’est redemandé, le tour ne se rejoue pas en boucle', async () => {
    const m = monde({ apres: M1, over: { lireConversation: async () => [] } });
    expect((await runTurn(JOB, m.deps)).fait).toBe('rien_a_lire');
    expect(m.redemandes).toEqual([]);
    expect(m.confies).toEqual([]);
  });

  it('la réponse garde l’instant du dernier message qu’elle a lu', async () => {
    const m = monde({ apres: M1 });
    await runTurn(JOB, m.deps);
    expect(m.transcripts).toEqual([{ role: 'agent', texte: 'Bonjour !', lu: M1.le }]);
  });

  it('🔴 le tour a clos la session : le message est confié, comme s’il arrivait à l’instant, après la sortie du bloc', async () => {
    const m = monde({ apres: M2, decision: { texte: 'Au revoir', sortie: 'sortie:fini' } });
    expect((await runTurn(JOB, m.deps)).fait).toBe('sorti');
    expect(m.confies).toEqual([M2]);
    expect(m.redemandes, 'aucun tour dans une session close').toEqual([]);
    expect(m.ordre.slice(-4)).toEqual(['sortir', 'sortieAppliquee', 'dernierRecu 2', 'confier']);
  });

  it('🔴 le modèle a échoué : la session est close, le message arrivé entre-temps est confié lui aussi', async () => {
    const m = monde({ apres: M2, penser: async () => { throw new Error('modèle muet'); } });
    expect((await runTurn(JOB, m.deps)).fait).toBe('erreur');
    expect(m.confies).toEqual([M2]);
  });

  it('un scénario lancé par un outil a pris la conversation : le message est confié à la remise, qui le lui laisse', async () => {
    const m = monde({ apres: M2, over: { brain: { penser: async () => ({ texte: null, sortie: null, scenarioLance: true }) } } });
    expect((await runTurn(JOB, m.deps)).fait).toBe('scenario_lance');
    expect(m.confies).toEqual([M2]);
  });

  it('🔴 un humain a pris la main pendant le tour : le message est à lui, rien ne repart', async () => {
    const m = monde({ apres: M2, over: { mayAct: async () => false } });
    expect((await runTurn(JOB, m.deps)).fait).toBe('main_perdue');
    expect(m.redemandes).toEqual([]);
    expect(m.confies).toEqual([]);
  });

  it('un tour refusé avant toute lecture ne relit rien', async () => {
    for (const over of [{ estDesabonne: async () => true }, { numeroBloque: async () => true }] satisfies Array<Partial<RunTurnDeps>>) {
      const m = monde({ apres: M2, over });
      await runTurn(JOB, m.deps);
      expect(m.ordre.filter((x) => x.startsWith('dernierRecu'))).toEqual([]);
    }
  });

  it('🔴 une relecture en panne ne fait pas échouer un tour déjà envoyé', async () => {
    // Lever remettrait le job en file : au mieux un rejeu refusé, au pire un second message.
    const m = monde({ apres: new Error('base injoignable') });
    expect((await runTurn(JOB, m.deps)).fait).toBe('repondu');
  });
});

describe('runTurn : un tour refusé parce qu’un autre est en cours', () => {
  it('🔴 il est gardé en filet, sans rien jouer', async () => {
    const m = monde({ apres: null });
    m.deps.sessions = { ...m.deps.sessions, prendreLeTour: async () => 'occupe' } as RunTurnDeps['sessions'];
    expect(await runTurn({ ...JOB, tours: 1 }, m.deps)).toEqual({ fait: 'occupe' });
    expect(m.gardes).toEqual([{ ...JOB, tours: 1 }]);
    expect(m.ordre).toEqual([]);
  });

  it('un rejeu n’est pas gardé', async () => {
    const m = monde({ apres: null });
    m.deps.sessions = { ...m.deps.sessions, prendreLeTour: async () => null } as RunTurnDeps['sessions'];
    expect(await runTurn(JOB, m.deps)).toEqual({ fait: 'rejeu' });
    expect(m.gardes).toEqual([]);
  });

  it('🔴 le filet se dit à la prise du tour, et ne se transmet pas au tour qu’il redemande', async () => {
    // Transmis, le tour suivant ne partirait que si celui-ci mourait.
    const m = monde({ apres: M2 });
    const vus: unknown[] = [];
    const prendre = m.deps.sessions.prendreLeTour;
    m.deps.sessions = { ...m.deps.sessions, prendreLeTour: async (t: string, i: string, n: number, filet?: boolean) => { vus.push(filet); return prendre(t, i, n, filet); } } as RunTurnDeps['sessions'];
    await runTurn({ ...JOB, filet: true }, m.deps);
    expect(vus).toEqual([true]);
    expect(m.redemandes).toEqual([{ ...JOB, raison: 'message', tours: 1 }]);
  });
});

describe('runTurn : le tour lève', () => {
  it('🔴 Meta refuse l’envoi : la marque ne retient plus la relance du contact, et le message arrivé entre-temps repart', async () => {
    const m = monde({ apres: M2, over: { envoyer: async () => { throw new Error('Meta 500'); } } });
    await expect(runTurn(JOB, m.deps)).rejects.toThrow('Meta 500');
    expect(m.redemandes).toEqual([{ ...JOB, raison: 'message', tours: 1 }]);
    expect(m.ordre.slice(-3)).toEqual(['vieillirLeTour', 'dernierRecu 2', 'redemander']);
  });

  it('aucun message n’est arrivé : la marque est vieillie, rien ne repart (l’échec du tour reste celui du tour)', async () => {
    const m = monde({ apres: M1, over: { envoyer: async () => { throw new Error('Meta 500'); } } });
    await expect(runTurn(JOB, m.deps)).rejects.toThrow('Meta 500');
    expect(m.redemandes).toEqual([]);
    expect(m.ordre).toContain('vieillirLeTour');
  });
});

describe('runTurn : les vocaux', () => {
  const vocaux = (arrivees: DernierRecu[]) => {
    let dernier = M1;
    let passes = 0;
    const m = monde({ apres: null });
    m.deps.relais = { ...m.deps.relais, dernierRecu: async () => dernier };
    m.deps.transcrireVocaux = async () => { passes += 1; dernier = arrivees.shift() ?? dernier; };
    return { ...m, passes: () => passes };
  };

  it('🔴 un second vocal arrivé pendant la transcription du premier est transcrit lui aussi, dans la même réponse', async () => {
    const m = vocaux([M2]);
    await runTurn(JOB, m.deps);
    expect(m.passes()).toBe(2);
    expect(m.transcripts).toEqual([{ role: 'agent', texte: 'Bonjour !', lu: M2.le }]);
    expect(m.redemandes).toEqual([]);
  });

  it('🔴 il en arrive encore un : il n’est pas tenu pour lu, le tour suivant le prend', async () => {
    const m = vocaux([M2, recu('m3', '2026-12-28T11:12:20.000Z')]);
    await runTurn(JOB, m.deps);
    expect(m.passes()).toBe(2);
    expect(m.transcripts).toEqual([{ role: 'agent', texte: 'Bonjour !', lu: M2.le }]);
    expect(m.redemandes).toHaveLength(1);
  });

  it('aucun message pendant la passe : une seule', async () => {
    const m = vocaux([]);
    await runTurn(JOB, m.deps);
    expect(m.passes()).toBe(1);
  });
});

describe('runTurn : la conversation a changé de mains pendant le tour', () => {
  it('🔴 un visiteur du site passé sur WhatsApp : le tour se rejoue à sa nouvelle adresse, même si sa réponse a été jetée', async () => {
    const V = 'site_0f8fad5b-d9cb-469f-a165-70867728950e';
    expect(estAdresseDeVisiteur(V)).toBe(true);
    const m = monde({ apres: null, over: { mayAct: async () => false } });
    const prendre = m.deps.sessions.prendreLeTour;
    const session = await prendre('t1', 's1', 0) as AgentSession;
    m.deps.sessions = {
      ...m.deps.sessions, prendreLeTour: async () => ({ ...session, waId: V }), byRun: async () => ({ ...session, waId: '33600' }),
    } as RunTurnDeps['sessions'];
    expect((await runTurn({ ...JOB, waId: V }, m.deps)).fait).toBe('main_perdue');
    expect(m.redemandes).toEqual([{ ...JOB, waId: '33600', raison: 'message', tours: 1 }]);
  });

  it('🔴 un autre a clos la session (un scénario lancé par ce message) : il a le message, le répondeur ne le reçoit pas', async () => {
    const m = monde({ apres: M2, decision: { texte: 'Au revoir', sortie: 'sortie:fini' } });
    m.deps.sessions = { ...m.deps.sessions, clore: async () => false } as RunTurnDeps['sessions'];
    await runTurn(JOB, m.deps);
    expect(m.confies).toEqual([]);
  });
});

describe('la mémoire du tour suivant', () => {
  const e = (role: 'contact' | 'agent', texte: string, at: string): EntreeDeMemoire => ({ role, texte, at: `2026-12-28T11:12:${at}Z` });
  const [un, deux, trois] = [e('contact', 'Bonjour', '01.000'), e('contact', 'Un devis ?', '03.000'), e('contact', 'Pour samedi', '09.000')];
  const reponse = e('agent', 'Bonjour ! Que puis-je pour vous ?', '05.000');
  const derniere = { texte: reponse.texte, lu: un.at };

  it('🔴 le message que la réponse n’a pas lu passe APRÈS elle : le modèle finit sur la question, pas sur sa réponse', () => {
    expect(nonLusApresLaReponse([un, deux, reponse], derniere)).toEqual([un, reponse, deux]);
    expect(nonLusApresLaReponse([un, deux, reponse, trois], derniere)).toEqual([un, reponse, deux, trois]);
  });

  it('un bloc envoyé par un outil pendant le même tour ne trompe pas : c’est la réponse qui situe', () => {
    const bloc = e('agent', '[image]', '02.000');
    expect(nonLusApresLaReponse([un, bloc, deux, reponse], derniere)).toEqual([un, bloc, reponse, deux]);
  });

  it('une conversation à un message à la fois ne change pas', () => {
    const fil = [un, reponse, trois];
    expect(nonLusApresLaReponse(fil, derniere)).toEqual(fil);
    // Une réponse introuvable (hors des trente derniers messages, ou une session d'avant ce lot) : rien ne bouge.
    expect(nonLusApresLaReponse([un, deux], derniere)).toEqual([un, deux]);
  });

  it('🔴 de bout en bout : la mention d’IA une seule fois, et le second tour finit sur le second message', async () => {
    const P = 'Vous échangez avec un assistant automatique.';
    const fil: EntreeDeMemoire[] = [un];
    const demandes: Array<Array<{ role: string; content: unknown }>> = [];
    const envois: string[] = [];
    let session: AgentSession = {
      id: 's1', tenantId: 't1', runId: 'r1', agentId: 'ag1', nodeId: 'a', waId: '33600',
      tours: 0, appelsOutils: 0, coutMicroEur: 0, status: 'en_cours', ouvertLe: un.at,
    };
    const jobs: AgentTurnJob[] = [JOB];
    let enCours = false;
    const refuses: string[] = [];
    const dernier = (): DernierRecu => {
      const d = [...fil].reverse().find((x) => x.role === 'contact')!;
      return { id: d.at, metaId: null, texte: d.texte, le: d.at };
    };
    const brain = creerCerveauGateway({
      contexte: async () => ({
        id: 'ag1', label: 'A', modele: 'm', mentionIa: P, mentionIaFrequence: 'session', contenu: ficheVide(), outilsActifs: [], sorties: [],
        plafonds: { maxTours: 8, maxAppelsOutils: 12, budgetMicroEur: 1_000_000 }, contactInconnu: 'lecture_seule', equipe: null,
      }) as never,
      commissionPour: async () => 0,
      client: { completer: async (r: { messages: Array<{ role: string; content: unknown }> }) => {
        demandes.push(r.messages.map((x) => ({ role: x.role, content: x.content })));
        // Le second message arrive PENDANT le premier appel au modèle.
        if (demandes.length === 1) {
          fil.push(deux);
          // Son job, que l'exécuteur enfile aussitôt au numéro de la session, se présente pendant le tour.
          refuses.push((await runTurn({ ...JOB, raison: 'message', tours: session.tours }, m.deps)).fait);
        }
        return { texte: `Réponse ${demandes.length}`, appelsOutils: [], usage: { tokensIn: 1, tokensOut: 1, tokensCaches: 0, coutDollars: 0 } };
      } } as never,
    } as never);
    const m = monde({ apres: null, over: {
      brain,
      lireConversation: async () => [...fil],
      envoyer: async (_t, _w, texte) => { envois.push(texte); fil.push(e('agent', texte, envois.length === 1 ? '05.000' : '08.000')); },
      relais: { dernierRecu: async () => dernier(), garder: async () => {}, redemander: async (j) => { jobs.push(j); }, confier: async () => { throw new Error('session vivante'); } },
    } });
    m.deps.sessions = {
      ...m.deps.sessions,
      prendreLeTour: async (_t: string, _s: string, attendus: number) => {
        if (attendus !== session.tours) return null;
        if (enCours) return 'occupe';
        enCours = true;
        session = { ...session, tours: session.tours + 1 };
        return session;
      },
      finirLeTour: async () => { enCours = false; },
      ajouterAuTranscript: async (_t: string, _s: string, x: unknown) => { session = { ...session, derniereReponse: x as { texte: string; lu: string } }; },
    } as RunTurnDeps['sessions'];
    while (jobs.length > 0) await runTurn(jobs.shift()!, m.deps);

    expect(refuses).toEqual(['occupe']);
    expect(envois).toEqual([`${P}\n\nRéponse 1`, 'Réponse 2']);
    expect(demandes[1]!.slice(1).map((x) => x.content)).toEqual(['Bonjour', `${P}\n\nRéponse 1`, 'Un devis ?']);
    expect(demandes[1]!.at(-1)!.role).toBe('user');
  });
});

describe('le relais du tour, câblé', () => {
  it('🔴 le store est appelé sur son objet, le tour redemandé part groupé par espace, le message confié garde son identité', async () => {
    class Inbox { private readonly m = M2; async dernierRecuDuClient(): Promise<DernierRecu | null> { return this.m; } }
    const enfiles: unknown[][] = [];
    const remises: unknown[][] = [];
    const relais = creerRelaisDuTour({
      inbox: new Inbox(),
      queue: { enqueue: async (...a: unknown[]) => { enfiles.push(a); } },
      remettre: async (...a: unknown[]) => { remises.push(a); },
      maintenant: () => Date.parse('2026-12-28T12:00:00.000Z'),
    });
    expect(await relais.dernierRecu('t1', '33600')).toEqual(M2);
    await relais.redemander({ ...JOB, tours: 3 });
    // 🔴 Jamais de `startAfter` : la file est réveillée par notification, un job différé attendrait jusqu'à 60 s.
    expect(enfiles).toEqual([['agent-turn', { ...JOB, tours: 3 }, { groupId: 't1' }]]);
    // Le filet, lui, attend que la marque d'un tour mort ait passé la borne.
    await relais.garder(JOB);
    expect(enfiles[1]).toEqual(['agent-turn', { ...JOB, filet: true }, { groupId: 't1', startAfter: new Date('2026-12-28T12:01:35.000Z') }]);
    expect(parseAgentTurnJob(enfiles[1]![1])).toEqual({ ...JOB, filet: true });
    await relais.confier('t1', '33600', M2);
    await relais.confier('t1', '33600', { ...M2, texte: null });
    expect(remises).toEqual([
      ['t1', '33600', M2.texte, { rouverte: false, messageDeclencheur: 'wamid.m2' }],
      ['t1', '33600', '', { rouverte: false, messageDeclencheur: 'wamid.m2' }],
    ]);
  });
});

describe('la borne d’un tour en cours', () => {
  it('🔴 au-dessus de la durée d’un tour, sous le balayage des tours morts', () => {
    // Plus courte qu'un tour, deux tours se rejoueraient en parallèle ; plus longue que le balayage, elle ne servirait à rien.
    // La dernière transcription d'une passe peut partir au bout du budget : elle s'ajoute.
    expect(TOUR_EN_COURS_MAX_S * 1000).toBeGreaterThan(DEADLINE_MS + BUDGET_VOCAUX_MS + DELAI_TRANSCRIPTION_AGENT_MS);
    expect(TOUR_EN_COURS_MAX_S).toBeLessThan(AGE_TOUR_MORT_S);
  });
});
