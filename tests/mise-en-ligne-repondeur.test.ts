import { describe, it, expect } from 'vitest';
import { accepter, lireVue, proposer, reprendre, type DemandeAction } from '../src/mise-en-ligne/mise-en-ligne';
import { QUITTE_MBA, libelleRepondeur, type ChoixRobot, type RepondeurGarde } from '../src/mise-en-ligne/repondeur';
import { MetaApiError } from '../src/meta/errors';
import { DROITS, type Offre } from '../src/offres/offres';
import type { ModeRepondeur } from '../src/repondeur/mode';
import type { DepsReglageRepondeur } from '../src/repondeur/reglage';
import type { LigneHistorique } from '../src/reglages/historique';
import type { WorkflowNode } from '../src/workflow/graph';
import { ADMIN, APPEL_DECLARE, AUTRE, CSM, T, WF, bloc, graphe, ligne, monter } from './mise-en-ligne-fixtures';

/**
 * QUI RÉPOND AU CLIENT, AU OUI D'UN ADMINISTRATEUR (CSM, lot 2, B1, décision de Julien du 2026-12-07). Depuis Claude,
 * `set_default_responder` PRÉPARE un robot qui répondra aux clients (un agent IA, un scénario, l'agent de Meta) : rien ne
 * change avant le clic d'un administrateur, qui lit ce que la page dit (qui répond, à quels messages, ce que devient
 * l'équipe, ce qu'il advient de l'agent de Meta). Ce que ces cas gardent :
 *  - la préparation n'écrit rien, ni chez nous ni chez Meta, et refuse ce que la carte de l'Accueil refuse ;
 *  - le clic relit l'état : un agent désactivé, un scénario dépublié ou republié, un répondeur changé, un agent de Meta qui
 *    n'est plus celui montré rendent le clic caduc, et rien n'est écrit ;
 *  - une PANNE (Meta illisible ou injoignable) laisse le oui reprenable, un refus de Meta le clôt (leçon de la 7.5) ;
 *  - une reprise après une coupure qui suivait l'écriture dit « branché » sans rien réécrire ;
 *  - le dernier bouton préparé remplace les autres, ceux de `propose_go_live` (« repondeur ») compris.
 * Le vrai réglage (`choisirRepondeur`) tourne, sur des dépendances en mémoire ; le magasin est le faux du oui.
 */

const AG = '11111111-1111-4111-8111-111111111111';
const AG_BROUILLON = '22222222-2222-4222-8222-222222222222';
/** Un scénario du Builder jamais publié : il ne peut pas répondre. */
const WF_VIDE = '55555555-5555-4555-8555-555555555555';

interface Etat {
  mbaEnabled: boolean; repondeurMode: ModeRepondeur; repondeurAgentId: string | null; repondeurWorkflowId: string | null;
  repondeurAdresseId: string | null; repondeurDelaiScenarioS: number; repondeurAgentPlage: 'toujours' | 'ferme';
}

/** Le oui, avec le VRAI réglage du répondeur sur des dépendances en mémoire, chaque geste noté dans l'ordre. */
function monterRepondeur(o: { etat?: Partial<Etat>; offre?: Offre } = {}) {
  const m = monter({ offre: o.offre ?? 'business' });
  m.rows.set(WF_VIDE, ligne(WF_VIDE, 'Brouillon', graphe(), graphe(bloc('z', 'Bientôt'))));
  const etat: Etat = {
    mbaEnabled: false, repondeurMode: 'equipe', repondeurAgentId: null, repondeurWorkflowId: null, repondeurAdresseId: null,
    repondeurDelaiScenarioS: 86400, repondeurAgentPlage: 'toujours', ...o.etat,
  };
  const journal: string[] = [];
  const historique: LigneHistorique[] = [];
  const agents = new Map<string, { id: string; label: string; status: 'active' | 'draft' | 'disabled' }>([
    [AG, { id: AG, label: 'Léa', status: 'active' }],
    [AG_BROUILLON, { id: AG_BROUILLON, label: 'Max', status: 'draft' }],
  ]);
  /**
   * Ce que Meta répond : l'éligibilité lue (ou une erreur), les prochaines réponses une à une avant elle (`suite`), et
   * l'écriture de l'allumage (une erreur, ou rien).
   */
  const meta: { eligible: boolean | Error; suite: Array<boolean | Error>; ecriture: Error | null } = { eligible: true, suite: [], ecriture: null };
  /**
   * Une coupure, une fois : juste AVANT l'écriture du réglage (rien d'écrit), ou juste APRÈS (écrit, sans que le résultat
   * soit noté).
   */
  const panne = { avantEcriture: false, apresEcriture: false };
  const repondeur: DepsReglageRepondeur = {
    agents: { complet: async (t, id) => (t === T ? agents.get(id) ?? null : null) },
    scenarios: { getById: (id, t) => m.deps.scenarios.getById(id, t), listResume: async () => [] },
    reglages: {
      get: async () => ({ ...etat }),
      setRepondeur: async (_t, c) => {
        if (panne.avantEcriture) {
          panne.avantEcriture = false;
          throw new Error('coupure avant l’écriture du réglage');
        }
        journal.push(c.mode === 'agent' ? `reglage:agent:${c.agentId}` : c.mode === 'scenario' ? `reglage:scenario:${c.workflowId}:${c.delaiS}` : `reglage:${c.mode}`);
        etat.repondeurMode = c.mode;
        etat.repondeurAgentId = c.mode === 'agent' ? c.agentId : null;
        etat.repondeurWorkflowId = c.mode === 'scenario' ? c.workflowId : null;
        etat.repondeurAdresseId = c.mode === 'application' ? c.adresseId : null;
        if (c.mode === 'scenario') etat.repondeurDelaiScenarioS = c.delaiS;
        etat.repondeurAgentPlage = c.mode === 'agent' ? c.plage : 'toujours';
        if (panne.apresEcriture) {
          panne.apresEcriture = false;
          throw new Error('coupure après l’écriture du réglage');
        }
      },
    },
    gatewayDisponible: true,
    activation: {
      numeroDuTenant: async () => 'pn1',
      eligible: async () => {
        journal.push('meta:eligible');
        const reponse = meta.suite.shift() ?? meta.eligible;
        if (reponse instanceof Error) throw reponse;
        return reponse;
      },
      ecrireChezMeta: async (_t, _pn, enabled) => {
        journal.push(`meta:${enabled ? 'allume' : 'eteint'}`);
        if (meta.ecriture) throw meta.ecriture;
      },
      ecrireDrapeau: async (_t, enabled) => {
        journal.push(`drapeau:${enabled}`);
        etat.mbaEnabled = enabled;
      },
      alignerAudience: async () => {},
    },
    liste: { toutRetirer: async () => { journal.push('liste:videe'); return { retires: 3, refuses: 0 }; } },
    historique: { ecrire: async (_t, l) => { historique.push(l); } },
    fils: { reprendreLesFilsDeMeta: async () => 0 },
    offres: { offreDe: async () => ({ offre: m.offre.valeur, droits: DROITS[m.offre.valeur], retourEnBaseLe: null, agence: null }) },
    adresses: { lire: async () => null, lister: async () => [] },
  };
  m.deps.repondeur = repondeur;
  return { m, etat, journal, historique, agents, meta, panne };
}

const robot = (choix: ChoixRobot): DemandeAction[] => [{ type: 'configuration_repondeur', choix }];
const AGENT = robot({ mode: 'agent', agentId: AG });
const SCENARIO = robot({ mode: 'scenario', workflowId: WF, delaiS: 6 * 3600 });
const MBA = robot({ mode: 'mba' });
const DERNIERE = 'Ce réglage se change à tout moment dans « Qui répond au client », sur l’Accueil de la console.';

async function prepare(s: ReturnType<typeof monterRepondeur>, demandes: DemandeAction[]) {
  const r = await proposer(s.m.deps, T, CSM, demandes);
  if (!r.ok) throw new Error(`proposition refusée : ${r.erreur}`);
  return r.valeur;
}

describe('🔴 un robot qui répondra aux clients, préparé : rien ne change avant le clic', () => {
  it('un agent IA : le bouton nomme l’effet, la page dit qui répond, à quels messages, ce que devient l’équipe ; RIEN n’est écrit', async () => {
    const s = monterRepondeur();
    const v = await prepare(s, AGENT);
    expect(v.libelle).toBe('Faire répondre l’agent IA');
    expect(v.recapitulatif).toEqual([
      'L’agent IA « Léa » répond au client dès votre clic : à chaque nouveau contact, et à tout message que ni un scénario, '
        + 'ni un mot-clé, ni un membre de l’équipe ne tient. Il répond seul, sans relecture.',
      'L’équipe garde les conversations qu’elle tient, et reçoit dans « À traiter » celles que l’agent lui passe : un '
        + 'transfert demandé, une question sans réponse dans sa base de connaissance, un plafond atteint.',
      'Aujourd’hui, c’est l’équipe qui répond.',
      DERNIERE,
    ]);
    expect(v.actions).toEqual([{ type: 'configuration_repondeur', nom: 'l’agent IA « Léa »', resultat: null }]);
    expect([s.journal, s.historique, s.m.audit]).toEqual([[], [], []]);
  });

  it('un scénario : son délai, et ce qu’il fait partir hors de WhatsApp, nommé comme à sa publication (7g-8)', async () => {
    const s = monterRepondeur();
    const http: WorkflowNode = { id: 'h', type: 'http', position: { x: 0, y: 0 }, data: { requestId: APPEL_DECLARE, requeteLabel: 'Chercher une commande' } };
    s.m.rows.get(WF)!.graph = graphe(bloc('a', 'Bonjour'), http);
    const v = await prepare(s, SCENARIO);
    expect(v.libelle).toBe('Faire répondre le scénario');
    expect(v.recapitulatif[0]).toBe('Le scénario « Qualification » répond au client dès votre clic : il démarre pour chaque '
      + 'nouveau contact, et pour tout message que ni un scénario, ni un mot-clé, ni un membre de l’équipe ne tient, au plus '
      + 'une fois toutes les 6 heures par contact. Il répond seul, sans relecture.');
    expect(v.recapitulatif[1]).toBe('Entre deux départs pour un même contact, ses messages vont à l’équipe, dans « À traiter ».');
    expect(v.recapitulatif[2]).toMatch(/^Il fait partir hors de WhatsApp l’appel « Chercher une commande » \(GET api\.boutique\.fr\)/);
    expect(s.journal).toEqual([]);
  });

  it('un scénario sans délai prend celui en vigueur, résolu à la préparation : le clic écrit celui montré', async () => {
    const s = monterRepondeur({ etat: { repondeurDelaiScenarioS: 3 * 86400 } });
    const v = await prepare(s, robot({ mode: 'scenario', workflowId: WF }));
    expect(v.recapitulatif[0]).toContain('au plus une fois toutes les 3 jours par contact');
    expect(await accepter(s.m.deps, T, v.id, ADMIN)).toMatchObject({ ok: true, valeur: { etat: 'faite' } });
    expect(s.journal).toEqual([`reglage:scenario:${WF}:259200`]);
  });

  it('🔴 l’agent de Meta éteint : le bouton dit qu’il l’allume, et RIEN ne part chez Meta avant le clic', async () => {
    const s = monterRepondeur();
    const v = await prepare(s, MBA);
    expect(v.libelle).toBe('Allumer l’agent de Meta et le faire répondre');
    expect(v.recapitulatif[0]).toBe('L’agent de Meta s’allume chez Meta dès votre clic, et répond au client : à toute '
      + 'personne qui écrit au numéro, même un inconnu. Il répond seul, sans relecture.');
    expect(v.recapitulatif[1]).toMatch(/routage des conversations de Meta Business Suite/);
    // Seule la question de l'éligibilité part chez Meta : rien ne s'écrit, ni chez Meta ni chez nous.
    expect(s.journal).toEqual(['meta:eligible']);
    expect(s.etat.mbaEnabled).toBe(false);
    // Allumé : le bouton ne le dit plus.
    const allume = monterRepondeur({ etat: { mbaEnabled: true } });
    const w = await prepare(allume, MBA);
    expect(w.libelle).toBe('Faire répondre l’agent de Meta');
    expect(w.recapitulatif[0]).toMatch(/^L’agent de Meta, déjà allumé, répond au client dès votre clic/);
    expect(allume.journal).toEqual([]);
  });

  it('🔴 quitter l’agent de Meta : la page dit que sa liste se vide (leçon de la 7.3), pour un robot comme pour propose_go_live', async () => {
    const s = monterRepondeur({ etat: { repondeurMode: 'mba', mbaEnabled: true } });
    const v = await prepare(s, AGENT);
    expect(v.recapitulatif.slice(2)).toEqual(['Aujourd’hui, c’est l’agent de Meta qui répond.', QUITTE_MBA, DERNIERE]);
    // L'action « repondeur » de propose_go_live le dit aussi.
    const p = await prepare(s, [{ type: 'repondeur', scenario: WF }]);
    expect(p.recapitulatif).toEqual([
      'Le scénario « Qualification » répond à qui vous écrit sur WhatsApp sans être déjà pris en charge, au plus une fois '
        + 'toutes les 24 heures par contact. Aujourd’hui, c’est l’agent de Meta qui répond.',
      QUITTE_MBA,
    ]);
    expect(s.journal).toEqual([]);
  });

  it('🔴 chaque refus de la carte de l’Accueil, avant toute écriture et sans bouton', async () => {
    const s = monterRepondeur({ etat: { repondeurMode: 'agent', repondeurAgentId: AG } });
    const cas: Array<[DemandeAction[], number, RegExp]> = [
      [robot({ mode: 'agent', agentId: AG_BROUILLON }), 422, /seul un agent actif/],
      [robot({ mode: 'agent', agentId: '77777777-7777-4777-8777-777777777777' }), 404, /agent introuvable/],
      [robot({ mode: 'agent', agentId: 'agent-1' }), 404, /agent introuvable/],
      [robot({ mode: 'scenario', workflowId: WF_VIDE }), 422, /seul un scénario publié/],
      [robot({ mode: 'scenario', workflowId: WF, delaiS: 60 }), 400, /délai/],
      [AGENT, 409, /l’agent IA « Léa » répond déjà au client : rien à changer/],
    ];
    for (const [demandes, statut, phrase] of cas) {
      const r = await proposer(s.m.deps, T, CSM, demandes);
      expect(r.ok, JSON.stringify(demandes)).toBe(false);
      if (r.ok) continue;
      expect([r.statut, r.erreur], JSON.stringify(demandes)).toEqual([statut, expect.stringMatching(phrase)]);
    }
    // Un agent d'un autre espace est un inconnu.
    expect(await proposer(s.m.deps, AUTRE, CSM, AGENT)).toMatchObject({ ok: false, statut: 404 });
    // Un envoi est seul dans sa mise en ligne : le répondeur aussi.
    expect(await proposer(s.m.deps, T, CSM, [...MBA, { type: 'publier', scenario: WF }])).toMatchObject({ ok: false, statut: 400 });
    expect([s.m.store.lignes.size, s.journal]).toEqual([0, []]);
  });

  it('🔴 l’agent de Meta que Meta n’a pas ouvert : refusé ; son état illisible : un 503, à réessayer', async () => {
    const s = monterRepondeur();
    s.meta.eligible = false;
    expect(await proposer(s.m.deps, T, CSM, MBA)).toMatchObject({ ok: false, statut: 422, erreur: expect.stringMatching(/n’est pas disponible/) });
    s.meta.eligible = new Error('réseau');
    expect(await proposer(s.m.deps, T, CSM, MBA)).toMatchObject({ ok: false, statut: 503 });
    expect(s.m.store.lignes.size).toBe(0);
  });

  it('🔴 hors de l’offre : l’agent de Meta exige le Business, un scénario le Pro ; un agent IA répond dans toutes les offres', async () => {
    const pro = monterRepondeur({ offre: 'pro' });
    expect(await proposer(pro.m.deps, T, CSM, MBA)).toMatchObject({ ok: false, statut: 402, details: { fonction: 'agent_meta' } });
    expect((await proposer(pro.m.deps, T, CSM, SCENARIO)).ok).toBe(true);
    const base = monterRepondeur({ offre: 'base' });
    expect(await proposer(base.m.deps, T, CSM, SCENARIO)).toMatchObject({ ok: false, statut: 402, details: { fonction: 'scenarios' } });
    const v = await prepare(base, AGENT);
    expect(await accepter(base.m.deps, T, v.id, ADMIN)).toMatchObject({ ok: true, valeur: { etat: 'faite' } });
    expect(base.journal).toEqual([`reglage:agent:${AG}`]);
  });

  it('le bouton tient dans la borne du libellé (80) pour chaque robot ; le nom de la cible est dans le récapitulatif', () => {
    const base: Omit<RepondeurGarde, 'type' | 'choix' | 'allumeMba'> = {
      nom: 'x', avant: { mode: 'equipe', agentId: null, workflowId: null, adresseId: null, delaiS: 86400, mbaAllume: false },
      aujourdhui: 'l’équipe', quitteMba: false, enLigne: null, tiers: [],
    };
    const gardes: RepondeurGarde[] = [
      { ...base, type: 'configuration_repondeur', choix: { mode: 'agent', agentId: AG }, allumeMba: false },
      { ...base, type: 'configuration_repondeur', choix: { mode: 'scenario', workflowId: WF, delaiS: 3600 }, allumeMba: false },
      { ...base, type: 'configuration_repondeur', choix: { mode: 'mba' }, allumeMba: true },
      { ...base, type: 'configuration_repondeur', choix: { mode: 'mba' }, allumeMba: false },
    ];
    for (const g of gardes) expect(libelleRepondeur(g).length).toBeLessThanOrEqual(80);
  });
});

describe('🔴 le clic : une fois, sur ce qui a été montré', () => {
  it('un agent IA : le clic l’écrit par le réglage de la console, au nom de l’administrateur qui clique ; un second clic ne refait rien', async () => {
    const s = monterRepondeur();
    const v = await prepare(s, AGENT);
    const clic = await accepter(s.m.deps, T, v.id, ADMIN);
    expect(clic).toMatchObject({ ok: true, valeur: { etat: 'faite', actions: [{ resultat: { ok: true, etat: 'branche' } }] } });
    expect(s.journal).toEqual([`reglage:agent:${AG}`]);
    expect(s.etat).toMatchObject({ repondeurMode: 'agent', repondeurAgentId: AG });
    expect(s.historique).toMatchObject([{ element: 'repondeur', origine: 'mcp', acteurId: ADMIN.userId, surfaceId: AG }]);
    expect(s.m.audit.map((a) => [a.action, a.userId])).toEqual([['mise_en_ligne.acceptee', ADMIN.userId], ['mise_en_ligne.faite', ADMIN.userId]]);
    await accepter(s.m.deps, T, v.id, { userId: 'u-admin2' });
    expect(s.journal).toHaveLength(1);
  });

  it('🔴 la plage de l’agent (0401) ne se prépare pas depuis Claude : le clic garde celle en vigueur, et un agent déjà en place « seulement fermé » est reconnu', async () => {
    // Le même agent, « seulement fermé », répond déjà : rien à préparer (409), comme avant la plage.
    const deja = monterRepondeur({ etat: { repondeurMode: 'agent', repondeurAgentId: AG, repondeurAgentPlage: 'ferme' } });
    expect(await proposer(deja.m.deps, T, CSM, AGENT)).toMatchObject({ ok: false, statut: 409 });
    // Un agent désigné par le clic, depuis un mode `agent` dont l'agent a disparu : « seulement fermé » reste.
    const s = monterRepondeur({ etat: { repondeurMode: 'agent', repondeurAgentId: null, repondeurAgentPlage: 'ferme' } });
    const v = await prepare(s, AGENT);
    expect(await accepter(s.m.deps, T, v.id, ADMIN)).toMatchObject({ ok: true, valeur: { etat: 'faite', actions: [{ resultat: { ok: true, etat: 'branche' } }] } });
    expect(s.etat).toMatchObject({ repondeurMode: 'agent', repondeurAgentId: AG, repondeurAgentPlage: 'ferme' });
    // Recliqué (une reprise) : le réglage montré est en place, « branché » sans rien réécrire.
    await accepter(s.m.deps, T, v.id, { userId: 'u-admin2' });
    expect(s.journal).toEqual([`reglage:agent:${AG}`]);
  });

  it('un scénario : le clic écrit le scénario et le délai montrés', async () => {
    const s = monterRepondeur();
    const v = await prepare(s, SCENARIO);
    expect(await accepter(s.m.deps, T, v.id, ADMIN)).toMatchObject({ ok: true, valeur: { etat: 'faite' } });
    expect(s.journal).toEqual([`reglage:scenario:${WF}:21600`]);
  });

  it('🔴 l’agent de Meta : le clic l’allume chez Meta (Meta d’abord, puis le drapeau), puis le désigne', async () => {
    const s = monterRepondeur();
    const v = await prepare(s, MBA);
    s.journal.length = 0;
    expect(await accepter(s.m.deps, T, v.id, ADMIN)).toMatchObject({ ok: true, valeur: { etat: 'faite' } });
    // Le relevé du clic, le relevé rejoué, puis le choix de l'Accueil (configurable, puis l'allumage) : la question à Meta à
    // chaque fois, une seule écriture chez Meta, puis le drapeau et le réglage.
    expect(s.journal).toEqual([...Array(4).fill('meta:eligible'), 'meta:allume', 'drapeau:true', 'reglage:mba']);
  });

  it('🔴 quitter l’agent de Meta, au clic seulement : sa liste se vide après le réglage', async () => {
    const s = monterRepondeur({ etat: { repondeurMode: 'mba', mbaEnabled: true } });
    const v = await prepare(s, AGENT);
    expect(s.journal).toEqual([]);
    await accepter(s.m.deps, T, v.id, ADMIN);
    expect(s.journal).toEqual([`reglage:agent:${AG}`, 'liste:videe']);
  });

  it('🔴 le clic relit : un agent désactivé, un scénario dépublié, republié, un répondeur ou un agent de Meta changés depuis, et rien n’est écrit', async () => {
    const changements: Array<[DemandeAction[], (s: ReturnType<typeof monterRepondeur>) => void]> = [
      [AGENT, (s) => { s.agents.get(AG)!.status = 'disabled'; }],
      [AGENT, (s) => { s.agents.get(AG)!.label = 'Léa 2'; }],
      [SCENARIO, (s) => { s.m.rows.get(WF)!.graph = graphe(); }],
      [SCENARIO, (s) => { s.m.rows.get(WF)!.graph = graphe(bloc('a', 'Bonjour, autrement')); }],
      [AGENT, (s) => { s.etat.repondeurMode = 'scenario'; s.etat.repondeurWorkflowId = WF; }],
      [AGENT, (s) => { s.etat.mbaEnabled = true; }],
    ];
    for (const [demandes, changer] of changements) {
      const s = monterRepondeur();
      const v = await prepare(s, demandes);
      changer(s);
      const clic = await accepter(s.m.deps, T, v.id, ADMIN);
      expect(clic.ok, String(changer)).toBe(false);
      if (!clic.ok) expect(['modifiee', 'impossible'], String(changer)).toContain(clic.details?.code);
      expect(s.journal.filter((g) => g.startsWith('reglage')), String(changer)).toEqual([]);
    }
  });

  it('🔴 un scénario seulement déplacé reste le même : le clic passe', async () => {
    const s = monterRepondeur();
    const v = await prepare(s, SCENARIO);
    s.m.rows.get(WF)!.graph = graphe(bloc('a', 'Bonjour', 400));
    expect(await accepter(s.m.deps, T, v.id, ADMIN)).toMatchObject({ ok: true, valeur: { etat: 'faite' } });
  });

  it('🔴 l’offre relue au clic : redescendu en Pro depuis la préparation, l’agent de Meta n’est pas désigné', async () => {
    const s = monterRepondeur();
    const v = await prepare(s, MBA);
    s.m.offre.valeur = 'pro';
    expect((await accepter(s.m.deps, T, v.id, ADMIN)).ok).toBe(false);
    expect(s.journal.filter((g) => !g.startsWith('meta:eligible'))).toEqual([]);
  });
});

describe('🔴 une panne laisse le oui reprenable, un refus le clôt (leçon de la livraison 7.5)', () => {
  it('Meta illisible au clic : le bouton reste valable, rien n’est accepté ; recliqué, il passe', async () => {
    const s = monterRepondeur();
    const v = await prepare(s, MBA);
    s.meta.eligible = new Error('réseau');
    const clic = await accepter(s.m.deps, T, v.id, ADMIN);
    expect(clic).toMatchObject({ ok: false, statut: 503, details: { code: 'indisponible' } });
    expect((await lireVue(s.m.deps, T, v.id)).ok && (await lireVue(s.m.deps, T, v.id))).toMatchObject({ valeur: { etat: 'proposee' } });
    s.meta.eligible = true;
    expect(await accepter(s.m.deps, T, v.id, ADMIN)).toMatchObject({ ok: true, valeur: { etat: 'faite' } });
  });

  it('🔴 Meta injoignable à l’allumage : le oui est interrompu, pas échoué, et rien n’est écrit ; repris, il allume et désigne', async () => {
    const s = monterRepondeur();
    const v = await prepare(s, MBA);
    s.meta.ecriture = new Error('ECONNRESET');
    const coupee = await accepter(s.m.deps, T, v.id, ADMIN);
    expect(coupee.ok && coupee.valeur).toMatchObject({ etat: 'interrompue', actions: [{ resultat: null }] });
    expect(s.journal.filter((g) => g.startsWith('reglage') || g.startsWith('drapeau'))).toEqual([]);
    s.meta.ecriture = null;
    const reprise = await accepter(s.m.deps, T, v.id, ADMIN);
    expect(reprise.ok && reprise.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'branche' } }] });
    expect(s.journal.filter((g) => g.startsWith('reglage') || g.startsWith('drapeau'))).toEqual(['drapeau:true', 'reglage:mba']);
  });

  it('🔴 Meta qui dit non (un 4xx non rejouable) : le oui échoue avec la raison, et rien n’est écrit', async () => {
    const s = monterRepondeur();
    const v = await prepare(s, MBA);
    s.meta.ecriture = new MetaApiError(400, { message: 'Invalid parameter', code: 100 });
    const clic = await accepter(s.m.deps, T, v.id, ADMIN);
    expect(clic.ok && clic.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'meta_refuse' } }] });
    expect(s.journal.filter((g) => g.startsWith('reglage') || g.startsWith('drapeau'))).toEqual([]);
  });

  it('Meta débordé (un 5xx) : une panne, le oui reste reprenable', async () => {
    const s = monterRepondeur();
    const v = await prepare(s, MBA);
    s.meta.ecriture = new MetaApiError(503, { message: 'Service unavailable' });
    const clic = await accepter(s.m.deps, T, v.id, ADMIN);
    expect(clic.ok && clic.valeur.etat).toBe('interrompue');
  });

  it('🔴 une coupure après l’écriture du réglage : la reprise dit « branché » sans rien réécrire', async () => {
    const s = monterRepondeur();
    const v = await prepare(s, AGENT);
    s.panne.apresEcriture = true;
    const coupee = await accepter(s.m.deps, T, v.id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    const reprise = await reprendre(s.m.deps, T, v.id);
    expect(reprise.ok && reprise.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'branche' } }] });
    expect(s.journal).toEqual([`reglage:agent:${AG}`]);
  });

  it('🔴 Meta illisible au relevé REJOUÉ, après un clic accepté : une panne, le oui reste reprenable', async () => {
    const s = monterRepondeur();
    const v = await prepare(s, MBA);
    // Le relevé du clic lit Meta, puis le relevé rejoué de l'exécution n'y arrive plus.
    s.meta.suite = [true, new Error('réseau')];
    const coupee = await accepter(s.m.deps, T, v.id, ADMIN);
    expect(coupee.ok && coupee.valeur).toMatchObject({ etat: 'interrompue', actions: [{ resultat: null }] });
    expect(s.journal.filter((g) => !g.startsWith('meta:eligible'))).toEqual([]);
    const reprise = await reprendre(s.m.deps, T, v.id);
    expect(reprise.ok && reprise.valeur.etat).toBe('faite');
  });

  it('🔴 une reprise relit : l’agent de Meta n’est plus disponible entre la coupure et la reprise, rien n’est écrit', async () => {
    const s = monterRepondeur();
    const v = await prepare(s, MBA);
    s.meta.ecriture = new Error('ECONNRESET');
    await accepter(s.m.deps, T, v.id, ADMIN);
    s.meta.ecriture = null;
    s.meta.eligible = false;
    const reprise = await reprendre(s.m.deps, T, v.id);
    expect(reprise.ok && reprise.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'modifiee' } }] });
    expect(s.journal.filter((g) => g.startsWith('reglage') || g.startsWith('drapeau'))).toEqual([]);
  });

  it('🔴 une reprise relit ce qui a été montré : l’agent renommé entre la coupure et la reprise, rien n’est écrit', async () => {
    const s = monterRepondeur();
    const v = await prepare(s, AGENT);
    s.panne.avantEcriture = true;
    const coupee = await accepter(s.m.deps, T, v.id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    // Toujours actif, donc toujours désignable : seul le nom montré n'est plus le sien.
    s.agents.get(AG)!.label = 'Léa 2';
    const reprise = await reprendre(s.m.deps, T, v.id);
    expect(reprise.ok && reprise.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'modifiee' } }] });
    expect(s.journal).toEqual([]);
  });

  it('🔴 une reprise relit l’offre : l’espace redescendu en Pro depuis la coupure, l’agent de Meta n’est pas désigné', async () => {
    const s = monterRepondeur();
    const v = await prepare(s, MBA);
    s.meta.ecriture = new Error('ECONNRESET');
    await accepter(s.m.deps, T, v.id, ADMIN);
    s.meta.ecriture = null;
    s.m.offre.valeur = 'pro';
    const reprise = await reprendre(s.m.deps, T, v.id);
    expect(reprise.ok && reprise.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'plan_feature_unavailable' } }] });
    expect(s.journal.filter((g) => g.startsWith('reglage') || g.startsWith('drapeau'))).toEqual([]);
  });
});

describe('🔴 le dernier bouton préparé remplace les autres : l’espace n’a qu’un répondeur', () => {
  it('un second robot remplace le premier : la page le dit « remplacé », son clic est refusé, le second passe', async () => {
    const s = monterRepondeur();
    const premier = await prepare(s, AGENT);
    const second = await prepare(s, SCENARIO);
    expect(second.remplacees).toEqual([{ id: premier.id, libelle: 'Faire répondre l’agent IA', change: ['qui répond au client : l’agent IA « Léa »'] }]);
    expect((await lireVue(s.m.deps, T, premier.id)).ok && (await lireVue(s.m.deps, T, premier.id))).toMatchObject({ valeur: { etat: 'remplacee' } });
    expect(await accepter(s.m.deps, T, premier.id, ADMIN)).toMatchObject({ ok: false, details: { code: 'remplacee' } });
    expect(await accepter(s.m.deps, T, second.id, ADMIN)).toMatchObject({ ok: true, valeur: { etat: 'faite' } });
    expect(s.journal).toEqual([`reglage:scenario:${WF}:21600`]);
  });

  it('🔴 propose_go_live (« repondeur ») et set_default_responder se remplacent l’un l’autre ; une publication seule ou une automation, jamais', async () => {
    const s = monterRepondeur();
    const publication = await prepare(s, [{ type: 'publier', scenario: WF }]);
    const goLive = await prepare(s, [{ type: 'publier', scenario: WF }, { type: 'repondeur', scenario: WF }]);
    expect(goLive.remplacees).toBeUndefined();
    const agent = await prepare(s, AGENT);
    expect(agent.remplacees).toEqual([{
      id: goLive.id, libelle: 'Activer sur WhatsApp',
      change: ['la publication du scénario « Qualification »', 'qui répond au client : le scénario « Qualification »'],
    }]);
    const retour = await prepare(s, [{ type: 'repondeur', scenario: WF }]);
    expect(retour.remplacees?.map((r) => r.id)).toEqual([agent.id]);
    // La publication seule ne règle pas le répondeur : elle reste valable.
    expect((await lireVue(s.m.deps, T, publication.id)).ok && (await lireVue(s.m.deps, T, publication.id))).toMatchObject({ valeur: { etat: 'proposee' } });
  });
});
