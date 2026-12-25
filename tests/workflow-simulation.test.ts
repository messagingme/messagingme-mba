import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { jamaisDesabonne, toujoursDAccord } from './consentement';
import { avecGardesDEtatInertes, depsInertes } from './executeur-inerte';
import { WorkflowExecutor, type WorkflowExecutorDeps } from '../src/workflow/executor';
import type { WorkflowGraph, WorkflowNode } from '../src/workflow/graph';
import type { RunState, WorkflowRunRow } from '../src/workflow/run-store.pg';
import { compilerRecette, type ReferencesResolues } from '../src/workflow/recette-graphe';
import type { Etape } from '../src/workflow/recette';
import { FENETRE_SERVICE_MS, questionRows } from '../src/workflow/engine';
import { SORTIE_MAX, simulerParcours, type ReponseSimulee, type Simulation } from '../src/workflow/simulation';
import { SORTIE_ECHEC, SORTIE_PLAFOND } from '../web/lib/partage/sorties-agent';

/**
 * LA SIMULATION D'UN PARCOURS (lot 1 du CSM virtuel, B6) : ce qu'elle rend pour le parcours du pilote, et 🔴 la PARITÉ
 * avec l'exécuteur réel, qui joue les mêmes réponses : mêmes envois, mêmes champs et étiquettes, même fin.
 */
const humain: Etape = { humain: {} };
const refs: ReferencesResolues = {
  // Un bouton de lien AVANT les réponses rapides : leurs sorties sont `btn:1` et `btn:2`, l'index dans le template.
  templates: new Map([['relance|fr', {
    etat: 'approuve' as const, refusDocument: null, variables: 0, indices: [],
    boutons: [{ type: 'URL', text: 'Site', url: 'https://exemple.fr' }, { type: 'QUICK_REPLY', text: 'Oui' }, { type: 'QUICK_REPLY', text: 'Plus tard' }],
  }]]),
  agents: new Map(),
  champs: new Set(['besoin', 'budget', 'delai']),
  champsJson: new Set(),
  // Un formulaire publié (7g-7) : le bloc Formulaire que la recette pose.
  formulaires: new Map([['111', { nom: 'Inscription' }]]),
  boitesEmail: new Set(),
  modelesEmail: new Set(),
  appels: new Map(),
};
const relance: Etape = { template: { nom: 'relance', langue: 'fr' }, boutons: [{ texte: 'Oui', suite: { action: [{ etiquette: 'oui' }] } }, { texte: 'Plus tard', suite: humain }] };
const vingtHeures = { valeur: 20, unite: 'hours' as const };
const deuxEcheances: Etape = {
  question: { texte: 'Votre besoin ?', champ: 'besoin', sans_reponse_apres: vingtHeures },
  suite: humain,
  sans_reponse: {
    question: { texte: 'Toujours là ?', champ: 'budget', sans_reponse_apres: vingtHeures },
    suite: {
      question: { texte: 'Votre délai ?', champ: 'delai', sans_reponse_apres: vingtHeures },
      suite: humain,
      sans_reponse: { message: { texte: 'Je vous laisse.' }, suite: humain },
    },
    sans_reponse: humain,
  },
};
/** Un graphe de la console : un message, un bloc Attente, puis une Question qui range la réponse. */
const avecAttente = (unit: 'hours' | 'days'): WorkflowGraph => ({
  nodes: [
    { id: 'm', type: 'quick_message', position: { x: 0, y: 0 }, data: { body: 'Bonjour' } },
    { id: 'w', type: 'wait', position: { x: 1, y: 0 }, data: { delay: 2, unit } },
    { id: 'q', type: 'question', position: { x: 2, y: 0 }, data: { body: 'Votre nom ?', champReponse: 'besoin' } },
    { id: 'h', type: 'inbox', position: { x: 3, y: 0 }, data: {} },
  ],
  edges: [{ id: 'e1', source: 'm', target: 'w' }, { id: 'e2', source: 'w', target: 'q' }, { id: 'e3', source: 'q', target: 'h' }],
});

const pilote: Etape = {
  question: { texte: 'Que recherchez-vous ?', champ: 'besoin' },
  suite: {
    question: { texte: 'Quel budget ?', champ: 'budget', bouton: 'Choisir', ranger_choix: true, sans_reponse_apres: { valeur: 2, unite: 'hours' } },
    menu: [
      { titre: 'Moins de 1 000 €', suite: { action: [{ etiquette: 'lead-froid' }], suite: { message: { texte: 'Nos offres arrivent.' } } } },
      { titre: 'Plus de 1 000 €', suite: { action: [{ etiquette: 'lead-chaud' }, { champ: 'delai', valeur: 'rapide' }], suite: { message: { texte: 'Un conseiller vous rappelle.' }, suite: humain } } },
    ],
    autre_reponse: humain,
    sans_reponse: { message: { texte: 'Je vous laisse réfléchir.' }, suite: humain },
  },
};

function compile(e: Etape): WorkflowGraph {
  const r = compilerRecette(e, refs, null);
  if (!r.ok) throw new Error(r.message);
  return r.valeur;
}

/** Ce que la simulation prévoit, dans le format de la trace de l'exécuteur ; la réponse rangée vient avant les effets. */
function traceDe(s: Simulation): string[] {
  const t: string[] = [];
  for (const e of s.etapes) {
    if (e.reponse?.champ_range) t.push(`champ:${e.reponse.champ_range.champ}=${e.reponse.champ_range.valeur}`);
    for (const f of e.effets) {
      if ('envoi' in f) t.push(f.envoi === 'question' ? `question:${f.texte}:${f.lignes.join('|')}` : f.envoi === 'message' ? `message:${f.texte}` : `${f.envoi}`);
      else if ('etiquette' in f) t.push(`etiquette:${f.etiquette}`);
      else if ('etiquette_retiree' in f) t.push(`retiree:${f.etiquette_retiree}`);
      else if ('champ' in f) t.push(`champ:${f.champ}=${f.valeur}`);
      else if ('champ_vide' in f) t.push(`vide:${f.champ_vide}`);
    }
  }
  return t;
}
/** La fin, telle que l'exécuteur la laisse voir : un parcours terminé et une réponse que rien ne suit rendent tous deux le fil. */
const finDe = (s: Simulation): string => (s.fin.etat === 'termine' || s.fin.etat === 'repondeur' ? 'rendu' : s.fin.etat);

class FakeRuns {
  run: WorkflowRunRow | null = null;
  /** L'échéance que le dernier état a posée (une Attente, une échéance) : l'horloge du banc s'y porte au réveil. */
  echeance: Date | null = null;
  async closeActiveByWaId(): Promise<string[]> { return []; }
  async start(tenantId: string, workflowId: string, waId: string, _c: string | null, state: RunState): Promise<{ id: string }> {
    this.echeance = state.resumeAt ?? null;
    this.run = { evenement: null, id: 'r1', workflowId, tenantId, waId, currentNode: state.currentNode, status: state.status, lastMessageId: null, grapheFige: null, neEnMasse: false, exigeAccordMarketing: false };
    return { id: 'r1' };
  }
  async findWaitingByWaId(_t: string, waId: string): Promise<WorkflowRunRow | null> {
    return this.run && this.run.status === 'waiting' && this.run.waId === waId ? this.run : null;
  }
  async setState(id: string, state: RunState): Promise<void> {
    if (!this.run || this.run.id !== id) return;
    this.echeance = state.resumeAt ?? null;
    this.run = { ...this.run, currentNode: state.currentNode, status: state.status, lastMessageId: state.lastMessageId ?? this.run.lastMessageId };
  }
}

/** L'instant où l'exécuteur démarre quand le cas suit l'horloge. */
const DEPART = Date.parse('2026-12-01T08:00:00Z');

/** Ce que Meta livre d'un fichier de chaque genre : sa catégorie et son type réel. */
const MEDIA_DE = {
  photo: ['image', 'image/jpeg'], pdf: ['document', 'application/pdf'], document: ['document', 'application/msword'],
  video: ['video', 'video/mp4'], vocal: ['audio', 'audio/ogg'],
} as const;

/** Le clic que Meta renverrait pour ce choix : `row:<i>` d'un menu, `btn:<i>` d'une réponse rapide ou d'un bouton de template. */
function clicDe(n: WorkflowNode, texte: string): string {
  if (n.type === 'question') return `row:${questionRows(n).findIndex((r) => r.title === texte)}`;
  if (n.type === 'quick_message') return `btn:${(n.data.quickReplies as string[]).indexOf(texte)}`;
  return `btn:${(n.data.templateButtons as Array<{ text: string }>).findIndex((b) => b.text === texte)}`;
}

/**
 * Les mêmes réponses jouées par l'exécuteur RÉEL (ses faux d'envoi et d'écriture) : sa trace, et comment il finit.
 * `fenetreOuverteALaReprise` : la fenêtre que la reprise lit, fixée par le cas ; ou `'horloge'` (relecture de la 7g-9), la
 * fenêtre déduite du temps comme en production : l'horloge de l'exécuteur se porte à chaque échéance, et la fenêtre court
 * depuis le dernier message du contact, une réponse, ou la conversation que suppose la sortie d'un agent jamais joué (une
 * règle, `humain`, `sans_source` ; une panne ou un plafond n'en supposent aucune).
 */
async function parExecuteur(
  g: WorkflowGraph, reponses: ReponseSimulee[], fenetreOuverteALaReprise: boolean | 'horloge' = true, sorties: Partial<WorkflowExecutorDeps> = {},
): Promise<{ trace: string[]; fin: string }> {
  const runs = new FakeRuns();
  const trace: string[] = [];
  let equipe = false;
  const parHorloge = fenetreOuverteALaReprise === 'horloge';
  let horloge = 0;
  let dernierMessage = 0;
  /** L'horloge se porte à l'échéance que le parcours attend, comme le balayage qui le réveille. */
  const jusquALEcheance = (): void => {
    if (parHorloge && runs.echeance) horloge = Math.max(horloge, runs.echeance.getTime() - DEPART);
  };
  // La fiche que les Conditions lisent : celle que les écritures du parcours laissent, comme en base.
  const fiche = { fields: {} as Record<string, string>, tags: [] as string[] };
  const ex = new WorkflowExecutor({
    ...depsInertes,
    estDesabonne: jamaisDesabonne,
    aAccordMarketing: toujoursDAccord,
    runs: avecGardesDEtatInertes(runs),
    getGraph: async () => g,
    applyTag: async (_t, _w, tag) => { trace.push(`etiquette:${tag}`); fiche.tags.push(tag); },
    setField: async (_t, _w, k, v) => { trace.push(`champ:${k}=${v}`); fiche.fields[k] = v; },
    removeTag: async (_t, _w, tag) => { trace.push(`retiree:${tag}`); fiche.tags = fiche.tags.filter((x) => x !== tag); },
    clearField: async (_t, _w, k) => { trace.push(`vide:${k}`); delete fiche.fields[k]; },
    evalContext: async () => ({
      fields: { ...fiche.fields }, tags: [...fiche.tags], optIn: 'opted_in', name: null, phone: null, bsuid: null,
      now: new Date(), timeZone: 'Europe/Paris', businessHours: {}, derniereSaisie: null, analyse: null,
    }),
    sendTemplate: async () => { trace.push('template'); },
    sendQuickMessage: async (_t, _w, body) => { trace.push(`message:${body}`); },
    sendFlow: async () => { trace.push('formulaire'); },
    sendQuestion: async (_t, _w, body, _b, rows) => { trace.push(`question:${body}:${rows.map((r) => r.title).join('|')}`); },
    escalateToHuman: async () => { equipe = true; },
    // La fenêtre que la reprise lit : la simulation la déduit du temps écoulé depuis le dernier message du contact.
    isWindowOpen: async () => (parHorloge ? horloge - dernierMessage < FENETRE_SERVICE_MS : fenetreOuverteALaReprise),
    ...(parHorloge ? { now: () => DEPART + horloge } : {}),
    // Ce qui part hors de WhatsApp (e-mail, appel API, fonction JS), quand le cas le câble : absent, le bloc ne fait rien.
    ...sorties,
  });
  // Un bloc Attente : le balayage reprend le parcours à son échéance, avant toute réponse du contact.
  const reveiller = async (): Promise<void> => {
    for (let n = 0; n < 5 && runs.run?.status === 'sleeping'; n += 1) {
      jusquALEcheance();
      await ex.resume({ ...runs.run, status: 'sleeping' });
    }
  };
  await ex.demarrer('automatisme_ordinaire', 't1', 'wf1', g, { waId: '33600', contactId: 'c1' }, { depuis: 'entree', fenetreOuverte: true });
  await reveiller();
  for (const [i, r] of reponses.entries()) {
    const run = runs.run;
    if (!run || run.status !== 'waiting' || run.currentNode === null) break;
    const bloc = g.nodes.find((n) => n.id === run.currentNode)!;
    if ('sans_reponse' in r) {
      jusquALEcheance();
      await ex.resume({ ...run, status: 'waiting' });
    } else if ('choix' in r) {
      dernierMessage = horloge;
      await ex.advance('t1', '33600', `m${i}`, clicDe(bloc, r.choix), 'whatsapp', { reaction: false });
    } else if ('formulaire_rempli' in r) {
      dernierMessage = horloge;
      // Ce que la porte de Meta fait d'un formulaire renvoyé (`nfm_reply`) : sa réponse en payload, et `formulaire`.
      await ex.advance('t1', '33600', `m${i}`, '{"email":"a@exemple.fr"}', 'whatsapp', { reaction: false, formulaire: true });
    } else if ('clic' in r) {
      // Ce que la redirection d'un lien tracé fait d'un clic : le rang du bouton parmi TOUS les boutons du template.
      const boutons = bloc.data.templateButtons as Array<{ type: string; text: string }>;
      await ex.lienTraceClique('t1', '33600', `code${i}`, {
        templateName: String(bloc.data.templateName), langue: String(bloc.data.language ?? 'fr'), cardIndex: null,
        buttonIndex: boutons.findIndex((b) => b.type === 'URL' && b.text === r.clic),
      });
    } else if ('sortie_agent' in r) {
      // Ce que fait un tour d'agent qui sort (7g-9) : `sortirDuBlocAgent` reprend le parcours par cette sortie. L'agent n'est
      // pas joué : la conversation qu'elle suppose date le dernier message du contact, sauf après une panne ou un plafond.
      if (r.sortie_agent !== SORTIE_ECHEC && r.sortie_agent !== SORTIE_PLAFOND) dernierMessage = horloge;
      await ex.sortirDuBlocAgent('t1', '33600', `session-${i}`, r.sortie_agent);
    } else if ('fichier' in r) {
      dernierMessage = horloge;
      const [type, mime] = MEDIA_DE[r.fichier];
      await ex.advance('t1', '33600', `m${i}`, null, 'whatsapp', { reaction: false, type, media: { mime } });
    } else {
      dernierMessage = horloge;
      await ex.advance('t1', '33600', `m${i}`, null, 'whatsapp', { reaction: false, texte: r.texte });
    }
    await reveiller();
  }
  const fin = equipe ? 'equipe' : runs.run?.status === 'waiting' ? 'attend_une_reponse' : 'rendu';
  return { trace, fin };
}

describe('simulerParcours : le parcours du pilote', () => {
  it('rend les effets, les attentes, la sortie de chaque réponse et la fin', () => {
    const s = simulerParcours(compile(pilote), [{ texte: 'Un logiciel' }, { choix: 'plus de 1 000 €' }]);
    expect(s.fin).toEqual({ etat: 'equipe' });
    expect(s.reponses_non_utilisees).toBe(0);
    expect(s.etapes[0]).toMatchObject({ effets: [{ envoi: 'question', texte: 'Que recherchez-vous ?' }], attente: { reponse: { type: 'question', choix: [] } } });
    expect(s.etapes[1]).toMatchObject({
      reponse: { recue: { texte: 'Un logiciel' }, sortie: 'libre', champ_range: { champ: 'besoin', valeur: 'Un logiciel' } },
      attente: { reponse: { choix: ['Moins de 1 000 €', 'Plus de 1 000 €'], echeance_minutes: 120 } },
    });
    expect(s.etapes[2]).toMatchObject({
      reponse: { sortie: 'row:1', champ_range: { champ: 'budget', valeur: 'Plus de 1 000 €' } },
      effets: [{ etiquette: 'lead-chaud' }, { champ: 'delai', valeur: 'rapide' }, { envoi: 'message', texte: 'Un conseiller vous rappelle.' }],
    });
  });

  it('le PDF choisi dans un template est dit ; sans lui, rien n’est annoncé', () => {
    const envoi = (e: Etape) => simulerParcours(compile(e), []).etapes[0]!.effets[0];
    const url = 'https://exemple.fr/tarifs.pdf';
    expect(envoi({ ...relance, template: { nom: 'relance', langue: 'fr', document: { url } } })).toMatchObject({ envoi: 'template', nom: 'relance', document: url });
    expect(envoi(relance)).not.toHaveProperty('document');
  });

  it('dit ce qu’elle ne peut pas jouer au lieu d’inventer une branche', () => {
    const g = compile(pilote);
    expect(simulerParcours(g, [{ texte: 'x' }, { choix: 'Peut-être' }]).fin).toMatchObject({ etat: 'reponse_impossible', raison: expect.stringContaining('« Moins de 1 000 € »') });
    expect(simulerParcours(g, [{ sans_reponse: true }]).fin).toMatchObject({ etat: 'reponse_impossible', raison: expect.stringContaining('sans échéance') });
    expect(simulerParcours(g, [{ texte: 'x' }])).toMatchObject({ fin: { etat: 'attend_une_reponse' }, reponses_non_utilisees: 0 });
    expect(simulerParcours(g, [{ texte: 'x' }, { texte: 'y' }, { texte: 'z' }])).toMatchObject({ fin: { etat: 'equipe' }, reponses_non_utilisees: 1 });
    expect(simulerParcours({ nodes: [], edges: [] }, []).fin).toMatchObject({ etat: 'non_simule' });
  });

  it('🔴 sa sortie a un budget : des blocs « Extraire du JSON » qui recopient de longues valeurs s’arrêtent et le disent', () => {
    // Vingt blocs de vingt lignes, chacune recopiant une valeur de près de 1 000 caractères (la borne d'une fiche) :
    // environ 400 000 caractères d'effets en une seule marche.
    const source = JSON.stringify({ a: 'x'.repeat(980) });
    const blocs: WorkflowNode[] = Array.from({ length: 20 }, (_, b) => ({
      id: `x${b}`, type: 'extraire', position: { x: b, y: 0 },
      data: { champSource: 'reponse', lignes: Array.from({ length: 20 }, (_, l) => ({ chemin: 'a', champCible: `t${b}_${l}` })) },
    }));
    const g: WorkflowGraph = {
      nodes: [...blocs, { id: 'h', type: 'inbox', position: { x: 21, y: 0 }, data: {} }],
      edges: [...blocs.map((n, b) => ({ id: `e${b}`, source: n.id, target: b + 1 < blocs.length ? `x${b + 1}` : 'h' }))],
    };
    const s = simulerParcours(g, [], { champs: { reponse: source } });
    expect(s.fin).toMatchObject({ etat: 'non_simule', raison: expect.stringContaining(String(SORTIE_MAX)) });
    expect(JSON.stringify(s).length).toBeLessThan(SORTIE_MAX);
  });

  it('l’horloge avance avec une Attente : un champ « maintenant » posé après lit l’heure de la reprise', () => {
    const depart = new Date('2026-11-25T09:00:00Z');
    const g: WorkflowGraph = {
      nodes: [
        { id: 'w', type: 'wait', position: { x: 0, y: 0 }, data: { delay: 2, unit: 'days' } },
        { id: 'f', type: 'field', position: { x: 1, y: 0 }, data: { key: 'vu', valueKind: 'now' } },
      ],
      edges: [{ id: 'e', source: 'w', target: 'f' }],
    };
    const effet = simulerParcours(g, [], {}, depart).etapes[1]?.effets[0];
    expect(effet).toMatchObject({ champ: 'vu' });
    expect(Date.parse((effet as { valeur: string }).valeur)).toBe(Date.parse('2026-11-27T09:00:00Z'));
  });

  it('des réponses rapides telles que Meta les montre : trois au plus, titres de 20 caractères, index d’origine', () => {
    const g: WorkflowGraph = {
      nodes: [
        { id: 'm', type: 'quick_message', position: { x: 0, y: 0 }, data: { body: 'Alors ?', quickReplies: ['Oui', 'Une réponse beaucoup trop longue', '', 'Non', 'Peut-être'] } },
        { id: 't', type: 'tag', position: { x: 1, y: 0 }, data: { tag: 'longue' } },
      ],
      edges: [{ id: 'e', source: 'm', target: 't', sourceHandle: 'btn:1' }],
    };
    const s = simulerParcours(g, [{ choix: 'Une réponse beaucoup trop longue' }]);
    expect(s.etapes[0]).toMatchObject({ effets: [{ reponses: ['Oui', 'Une réponse beaucoup', 'Non'] }], attente: { reponse: { choix: ['Oui', 'Une réponse beaucoup', 'Non'] } } });
    expect(s.etapes[1]).toMatchObject({ reponse: { sortie: 'btn:1' }, effets: [{ etiquette: 'longue' }] });
    expect(simulerParcours(g, [{ choix: 'Peut-être' }]).fin).toMatchObject({ etat: 'reponse_impossible' });
  });

  it('un bloc qui attend sans avoir rien envoyé ne propose aucun choix', () => {
    const g: WorkflowGraph = {
      nodes: [
        { id: 'm', type: 'quick_message', position: { x: 0, y: 0 }, data: { body: '', quickReplies: ['Oui', 'Non'] } },
        { id: 't', type: 'tag', position: { x: 1, y: 0 }, data: { tag: 'oui' } },
      ],
      edges: [{ id: 'e', source: 'm', target: 't', sourceHandle: 'btn:0' }],
    };
    const s = simulerParcours(g, [{ choix: 'Oui' }]);
    expect(s.etapes[0]).toMatchObject({ effets: [], attente: { reponse: { choix: [] } } });
    expect(s.fin).toMatchObject({ etat: 'reponse_impossible', raison: expect.stringContaining('rien envoyé') });
  });

  it('🔴 elle n’importe rien qui envoie, appelle ou écrit : pas de magasin, pas de client, pas de file', () => {
    const imports = [...readFileSync('src/workflow/simulation.ts', 'utf8').matchAll(/from '([^']+)'/g)].map((m) => m[1]);
    expect(imports.sort()).toEqual([
      '../../web/lib/partage/question-piece', '../../web/lib/partage/sortie-clic-lien', '../../web/lib/partage/sorties-agent', '../../web/lib/partage/sorties-formulaire',
      './conditions', './engine', './graph', './question-piece',
    ]);
  });
});

/**
 * LES RÉPONSES DES BLOCS NEUFS DE LA RECETTE (B10, livraison 7g-7) : le formulaire renvoyé et le clic sur un bouton lien.
 * La parité avec l'exécuteur est plus bas ; ici, ce que la simulation dit de ce qu'elle ne peut pas jouer.
 */
describe('simulerParcours : le formulaire renvoyé et le clic sur un lien (7g-7)', () => {
  const formulaire: Etape = {
    message: { texte: 'Bonjour' },
    suite: { formulaire: { formulaire_id: '111' }, si_rempli: { action: [{ etiquette: 'inscrit' }] }, autre_reponse: humain },
  };
  const avecClic: Etape = { ...relance, si_clic: [{ texte: 'Site', suite: { action: [{ etiquette: 'a-clique' }] } }] } as Etape;

  it('le formulaire renvoyé prend « rempli » ; le bloc attend sans choix, et le dit par son type', () => {
    const s = simulerParcours(compile(formulaire), [{ formulaire_rempli: true }]);
    expect(s.etapes[0]).toMatchObject({ effets: [{ envoi: 'message' }, { envoi: 'formulaire', nom: 'Inscription' }], attente: { reponse: { type: 'flow', choix: [] } } });
    expect(s.etapes[1]).toMatchObject({ reponse: { recue: { formulaire_rempli: true }, sortie: 'rempli' }, effets: [{ etiquette: 'inscrit' }] });
    expect(s.fin).toEqual({ etat: 'termine' });
  });

  it('le clic suit la sortie de SON bouton lien, listé dans l’attente ; un lien sans branche ne réveille rien', () => {
    const s = simulerParcours(compile(avecClic), [{ clic: 'site' }]);
    expect(s.etapes[0]!.attente).toMatchObject({ reponse: { type: 'template', choix: ['Oui', 'Plus tard'], liens: ['Site'] } });
    expect(s.etapes[1]).toMatchObject({ reponse: { recue: { clic: 'site' }, sortie: 'clic:btn:0' }, effets: [{ etiquette: 'a-clique' }] });
    expect(simulerParcours(compile(relance), [{ clic: 'Site' }]).fin)
      .toMatchObject({ etat: 'reponse_impossible', raison: expect.stringContaining('n’est reliée à rien') });
    expect(simulerParcours(compile(avecClic), [{ clic: 'Ailleurs' }]).fin)
      .toMatchObject({ etat: 'reponse_impossible', raison: expect.stringContaining('« Site »') });
    // Une réponse rapide n'est pas un lien, et un lien n'est pas une réponse rapide.
    expect(simulerParcours(compile(avecClic), [{ clic: 'Oui' }]).fin).toMatchObject({ etat: 'reponse_impossible' });
    expect(simulerParcours(compile(avecClic), [{ choix: 'Site' }]).fin).toMatchObject({ etat: 'reponse_impossible' });
  });

  it('chaque réponse sur le bloc qui ne l’attend pas est dite, jamais inventée', () => {
    expect(simulerParcours(compile(relance), [{ formulaire_rempli: true }]).fin).toMatchObject({ etat: 'reponse_impossible', raison: expect.stringContaining('formulaire') });
    expect(simulerParcours(compile(formulaire), [{ clic: 'Site' }]).fin).toMatchObject({ etat: 'reponse_impossible', raison: expect.stringContaining('aucun bouton lien') });
  });

  it('🔴 un clic ne rouvre pas la fenêtre : après deux jours d’attente, le message qui suit le clic est refusé par Meta, le parcours continue', () => {
    const g = compile({
      message: { texte: 'Bonjour' },
      suite: {
        attente: { valeur: 2, unite: 'days' },
        suite: { ...relance, si_clic: [{ texte: 'Site', suite: { message: { texte: 'Merci de votre visite' }, suite: { action: [{ etiquette: 'vu' }] } } }] } as Etape,
      },
    });
    const s = simulerParcours(g, [{ clic: 'Site' }]);
    // Le template part au réveil (il n'exige pas la fenêtre), puis le clic : le message est refusé, l'étiquette posée.
    expect(s.etapes[1]).toMatchObject({ effets: [{ envoi: 'template' }] });
    expect(s.etapes[2]).toMatchObject({ reponse: { sortie: 'clic:btn:0' }, effets: [{ non_joue: expect.stringContaining('un clic ne la rouvre pas') }, { etiquette: 'vu' }] });
    expect(s.fin).toEqual({ etat: 'termine' });
  });

  it('🔴 relecture : ouvert par un template, la fenêtre est close jusqu’à la première réponse ; template, clic, message : refusé par Meta', () => {
    const merci: Etape = { message: { texte: 'Merci de votre visite' }, suite: { action: [{ etiquette: 'vu' }] } };
    const parTemplate = compile({ ...relance, si_clic: [{ texte: 'Site', suite: merci }] } as Etape);
    expect(simulerParcours(parTemplate, [{ clic: 'Site' }]).etapes[1])
      .toMatchObject({ reponse: { sortie: 'clic:btn:0' }, effets: [{ non_joue: expect.stringContaining('refusé par Meta') }, { etiquette: 'vu' }] });
    // Ouvert par un message de session, le contact vient d'écrire : le même clic laisse partir le message.
    const parMessage = compile({ message: { texte: 'Bonjour' }, suite: { ...relance, si_clic: [{ texte: 'Site', suite: merci }] } as Etape });
    expect(simulerParcours(parMessage, [{ clic: 'Site' }]).etapes[1])
      .toMatchObject({ effets: [{ envoi: 'message', texte: 'Merci de votre visite' }, { etiquette: 'vu' }] });
    // Une réponse du contact, elle, ouvre la fenêtre : un choix sur le template laisse partir le message qui suit.
    const parChoix = compile({ template: { nom: 'relance', langue: 'fr' }, boutons: [{ texte: 'Oui', suite: merci }, { texte: 'Plus tard', suite: humain }] });
    expect(simulerParcours(parChoix, [{ choix: 'Oui' }]).etapes[1]).toMatchObject({ effets: [{ envoi: 'message', texte: 'Merci de votre visite' }, { etiquette: 'vu' }] });
  });

  it('🔴 relecture : un envoi refusé par Meta ne propose ni ses choix ni ses liens', () => {
    const g = compile({ ...relance, si_clic: [{ texte: 'Site', suite: { message: { texte: 'Un créneau ?' }, reponses: [{ texte: 'Matin', suite: humain }, { texte: 'Soir', suite: humain }] } }] } as Etape);
    const s = simulerParcours(g, [{ clic: 'Site' }, { choix: 'Matin' }]);
    expect(s.etapes[1]).toMatchObject({ effets: [{ non_joue: expect.stringContaining('refusé par Meta') }], attente: { reponse: { choix: [] } } });
    expect(s.fin).toMatchObject({ etat: 'reponse_impossible', raison: expect.stringContaining('Meta l’a refusé') });
  });
});

describe('🔴 parité : la simulation prévoit ce que l’exécuteur réel fait', () => {
  const piloteDeuxJours = JSON.parse(JSON.stringify(pilote).replace('"unite":"hours"', '"unite":"days"')) as Etape;
  // Les blocs de la 7g-7 : un formulaire et ses deux sorties, sans « si_rempli », sans aucune suite ; un clic sur un lien.
  const formulaire = (sorties: Record<string, Etape>): Etape => ({ message: { texte: 'Bonjour' }, suite: { formulaire: { formulaire_id: '111' }, ...sorties } as Etape });
  const formulaireComplet = formulaire({ si_rempli: { action: [{ etiquette: 'inscrit' }], suite: { message: { texte: 'Merci !' } } }, autre_reponse: humain });
  // Ouvert par un message de session : le contact vient d'écrire, la fenêtre est ouverte au clic, ici comme dans l'exécuteur.
  const relanceAvecClic = {
    message: { texte: 'Bonjour' },
    suite: { ...relance, si_clic: [{ texte: 'Site', suite: { action: [{ etiquette: 'a-clique' }], suite: { message: { texte: 'Merci de votre visite.' } } } }] },
  } as Etape;
  const cas: Array<[string, Etape, ReponseSimulee[], boolean?]> = [
    ['un lead chaud : réponse écrite, puis le choix du gros budget', pilote, [{ texte: 'Un logiciel' }, { choix: 'Plus de 1 000 €' }]],
    ['un lead froid : le petit budget, puis le parcours se termine', pilote, [{ texte: 'Un logiciel' }, { choix: 'Moins de 1 000 €' }]],
    ['pas de réponse au budget : la relance, puis l’équipe', pilote, [{ texte: 'Un logiciel' }, { sans_reponse: true }]],
    ['pas de réponse en deux jours : la fenêtre est close, la relance est retenue, l’équipe', piloteDeuxJours, [{ texte: 'Un logiciel' }, { sans_reponse: true }], false],
    ['une réponse écrite au lieu d’un choix : autre_reponse', pilote, [{ texte: 'Un logiciel' }, { texte: 'Je ne sais pas' }]],
    ['les réponses s’arrêtent : le parcours attend', pilote, [{ texte: 'Un logiciel' }]],
    ['un message à réponses rapides sans sortie libre : un texte rend le fil', {
      message: { texte: 'Un choix ?' }, reponses: [{ texte: 'Oui', suite: { action: [{ etiquette: 'oui' }] } }, { texte: 'Non', suite: humain }],
    }, [{ texte: 'peut-être' }]],
    ['un message à réponses rapides : le clic suit sa réponse', {
      message: { texte: 'Un choix ?' }, reponses: [{ texte: 'Oui', suite: { action: [{ etiquette: 'oui' }] } }, { texte: 'Non', suite: humain }],
    }, [{ choix: 'Oui' }]],
    ['un bouton de template après un bouton de lien : le clic suit le bon bouton', relance, [{ choix: 'Oui' }]],
    ['le second bouton de template : l’équipe', relance, [{ choix: 'Plus tard' }]],
    ['une réponse écrite à un template sans sortie libre : le fil est rendu', relance, [{ texte: 'bonjour' }]],
    // 20 h, une réponse, 20 h : la fenêtre est ouverte à la seconde reprise parce que la réponse l'a rouverte.
    ['deux échéances séparées par une réponse : la réponse rouvre la fenêtre', deuxEcheances, [{ sans_reponse: true }, { texte: 'oui' }, { sans_reponse: true }]],
    ['un formulaire renvoyé prend « Formulaire rempli » (7g-7)', formulaireComplet, [{ formulaire_rempli: true }]],
    ['une réponse écrite à un formulaire prend « Toute autre réponse » (7g-7)', formulaireComplet, [{ texte: 'plus tard' }]],
    ['sans « si_rempli », un formulaire renvoyé prend « Toute autre réponse » (7g-7)', formulaire({ autre_reponse: { action: [{ etiquette: 'autre' }] } }), [{ formulaire_rempli: true }]],
    ['un formulaire renvoyé sans aucune suite rend le fil (7g-7)', formulaire({}), [{ formulaire_rempli: true }]],
    ['un clic sur le lien suit sa sortie « A cliqué sur le lien » (7g-7)', relanceAvecClic, [{ clic: 'Site' }]],
  ];
  for (const [nom, recette, reponses, fenetre] of cas) {
    it(nom, async () => {
      const g = compile(recette);
      const prevu = simulerParcours(g, reponses);
      const reel = await parExecuteur(g, reponses, fenetre ?? true);
      expect(traceDe(prevu)).toEqual(reel.trace);
      expect(finDe(prevu)).toBe(reel.fin);
    });
  }

  const casConsole: Array<[string, WorkflowGraph, ReponseSimulee[], boolean]> = [
    ['un bloc Attente de deux heures : la question part au réveil', avecAttente('hours'), [{ texte: 'Julien' }], true],
    ['un bloc Attente de deux jours : la fenêtre est close, la question est retenue, l’équipe', avecAttente('days'), [{ texte: 'Julien' }], false],
    ['une échéance de la console sans sortie « pas de réponse » : le fil est rendu', {
      nodes: [
        { id: 'q', type: 'question', position: { x: 0, y: 0 }, data: { body: 'Votre nom ?', timeoutValue: 2, timeoutUnit: 'hours' } },
        { id: 'h', type: 'inbox', position: { x: 1, y: 0 }, data: {} },
      ],
      edges: [{ id: 'e', source: 'q', target: 'h' }],
    }, [{ sans_reponse: true }], true],
    ['un choix sans sortie à lui suit la sortie libre', {
      nodes: [
        { id: 'q', type: 'question', position: { x: 0, y: 0 }, data: { body: 'A ou B ?', rows: [{ title: 'A' }, { title: 'B' }] } },
        { id: 'ta', type: 'tag', position: { x: 1, y: 0 }, data: { tag: 'a' } },
        { id: 'tl', type: 'tag', position: { x: 1, y: 1 }, data: { tag: 'libre' } },
      ],
      edges: [{ id: 'e1', source: 'q', target: 'ta', sourceHandle: 'row:0' }, { id: 'e2', source: 'q', target: 'tl' }],
    }, [{ choix: 'B' }], true],
    ['une Condition lit la réponse que la Question vient de ranger', {
      nodes: [
        { id: 'q', type: 'question', position: { x: 0, y: 0 }, data: { body: 'Votre besoin ?', champReponse: 'besoin' } },
        { id: 'c', type: 'condition', position: { x: 1, y: 0 }, data: { match: 'all', clauses: [{ kind: 'field', key: 'besoin', op: 'eq', value: 'oui' }] } },
        { id: 'to', type: 'tag', position: { x: 2, y: 0 }, data: { tag: 'oui' } },
        { id: 'tn', type: 'tag', position: { x: 2, y: 1 }, data: { tag: 'non' } },
      ],
      edges: [
        { id: 'e1', source: 'q', target: 'c' },
        { id: 'e2', source: 'c', target: 'to', sourceHandle: 'true' }, { id: 'e3', source: 'c', target: 'tn', sourceHandle: 'false' },
      ],
    }, [{ texte: 'oui' }], true],
    ['une extraction JSON range ses champs, vides sans réponse d’appel', {
      nodes: [
        { id: 'x', type: 'extraire', position: { x: 0, y: 0 }, data: { champSource: 'reponse', lignes: [{ chemin: 'statut', champCible: 'statut' }, { chemin: 'montant', champCible: 'budget' }] } },
        { id: 'h', type: 'inbox', position: { x: 1, y: 0 }, data: {} },
      ],
      edges: [{ id: 'e', source: 'x', target: 'h' }],
    }, [], true],
  ];
  for (const [nom, g, reponses, fenetre] of casConsole) {
    it(nom, async () => {
      const prevu = simulerParcours(g, reponses);
      const reel = await parExecuteur(g, reponses, fenetre);
      expect(traceDe(prevu)).toEqual(reel.trace);
      expect(finDe(prevu)).toBe(reel.fin);
    });
  }

  const attendUnFichier: Etape = {
    question: { texte: 'Votre facture ?', champ: 'besoin', fichiers_attendus: ['photo', 'pdf'] },
    fichier_recu: { action: [{ etiquette: 'facture' }], suite: { message: { texte: 'Bien reçu.' } } },
    suite: { action: [{ etiquette: 'ecrit' }] },
  };
  for (const reponse of [{ fichier: 'photo' }, { fichier: 'pdf' }, { fichier: 'video' }, { texte: 'plus tard' }] as const) {
    it(`🔴 une Question qui attend un fichier reçoit ${JSON.stringify(reponse)}`, async () => {
      const g = compile(attendUnFichier);
      const prevu = simulerParcours(g, [reponse], {}, new Date(DEPART));
      const reel = await parExecuteur(g, [reponse], 'horloge', { fuseau: async () => 'Europe/Paris' });
      expect(traceDe(prevu)).toEqual(reel.trace);
      expect(finDe(prevu)).toBe(reel.fin);
      const attendu = 'fichier' in reponse && reponse.fichier !== 'video';
      expect(prevu.etapes[0]!.attente).toMatchObject({ reponse: { fichiers: ['photo', 'pdf'] } });
      expect(prevu.etapes[1]!.reponse!.sortie).toBe(attendu ? 'fichier' : 'libre');
      expect(reel.trace).toContain(attendu ? 'etiquette:facture' : 'etiquette:ecrit');
      if (attendu) expect(prevu.etapes[1]!.reponse!.champ_range!.valeur).toMatch(/^Pièce reçue le 01\/12\/2026 à 09 h 00/);
      else if ('fichier' in reponse) expect(prevu.etapes[1]!.reponse).not.toHaveProperty('champ_range');
    });
  }

  it('un choix proposé qui ne mène nulle part passe à l’équipe, chez l’un comme chez l’autre', async () => {
    // Un graphe de la console : la ligne « B » n'a pas d'arête, et aucune sortie libre ne la rattrape.
    const g: WorkflowGraph = {
      nodes: [
        { id: 'q', type: 'question', position: { x: 0, y: 0 }, data: { body: 'A ou B ?', rows: [{ title: 'A' }, { title: 'B' }] } },
        { id: 'h', type: 'inbox', position: { x: 1, y: 0 }, data: {} },
      ],
      edges: [{ id: 'e', source: 'q', target: 'h', sourceHandle: 'row:0' }],
    };
    const prevu = simulerParcours(g, [{ choix: 'B' }]);
    const reel = await parExecuteur(g, [{ choix: 'B' }]);
    expect(finDe(prevu)).toBe('equipe');
    expect(reel.fin).toBe('equipe');
    expect(traceDe(prevu)).toEqual(reel.trace);
  });
});

/**
 * L'E-MAIL, L'APPEL API ET LA FONCTION JS EN SIMULATION (B10, livraison 7g-8) : nommés, jamais joués. Rien ne part, le champ
 * qu'un appel ou une fonction remplirait garde la valeur de départ du contact fictif, et le parcours continue comme
 * l'exécuteur le continue.
 */
describe('simulerParcours : l’e-mail, l’appel API et la fonction JS (7g-8)', () => {
  const n = (id: string, type: WorkflowNode['type'], data: Record<string, unknown>): WorkflowNode => ({ id, type, position: { x: 0, y: 0 }, data });
  const tiers: WorkflowGraph = {
    nodes: [
      n('m', 'quick_message', { body: 'Bonjour', quickReplies: [] }),
      n('h', 'http', { requestId: '0a0a0a0a-1111-4222-8333-444444444444', requeteLabel: 'Chercher une commande', champCible: 'statut' }),
      n('j', 'js', { js: 'return valeur.toUpperCase();', champSource: 'statut', champCible: 'resultat' }),
      n('e', 'email', { emailAccountId: 'boite-1', templateId: 'modele-1', to: [{ kind: 'field', field: 'email' }, { kind: 'literal', value: 'ventes@boutique.fr' }] }),
      n('t', 'action', { actionKind: 'add_tag', tag: 'vu' }),
      n('i', 'inbox', {}),
    ],
    edges: ['m', 'h', 'j', 'e', 't', 'i'].slice(1).map((id, k) => ({ id: `x${k}`, source: ['m', 'h', 'j', 'e', 't'][k]!, target: id })),
  };

  it('ce qu’elle rend à leur place : un non_joue qui les nomme, et le parcours qui continue', () => {
    const s = simulerParcours(tiers, [], { champs: { statut: 'livrée' } });
    expect(s.etapes[0]!.effets).toEqual([
      { envoi: 'message', texte: 'Bonjour', reponses: [] },
      { non_joue: 'appel API « Chercher une commande » : jamais joué en simulation, le champ « statut » garde sa valeur de départ' },
      { non_joue: 'fonction JS de « statut » vers « resultat » : jamais jouée en simulation (test_js_function l’essaie), « resultat » garde sa valeur de départ' },
      { non_joue: 'e-mail du modèle modele-1 par la boîte boite-1, vers le champ « email », ventes@boutique.fr : jamais envoyé en simulation' },
      { etiquette: 'vu' },
    ]);
    expect(s.fin).toEqual({ etat: 'equipe' });
  });

  it('🔴 parité : l’exécuteur réel JOUE chacun des trois blocs que la simulation nomme, et finit pareil', async () => {
    // 🟡 relecture de la 7g-8 : sans ces trois câblages, l'exécuteur traversait les blocs sans rien faire, et la parité ne
    // prouvait rien. Chacun est appelé une fois ; leurs seules écritures (les champs cibles) sont celles que la simulation
    // ne joue pas, et dit ne pas jouer.
    const appelHttp = vi.fn(async () => ({ ok: true, valeur: 'expédiée' }));
    const executerJs = vi.fn(async () => ({ ok: true, valeur: 'EXPÉDIÉE' }));
    const sendEmail = vi.fn(async () => undefined);
    const prevu = simulerParcours(tiers, []);
    const reel = await parExecuteur(tiers, [], true, { appelHttp, executerJs, sendEmail });
    expect([appelHttp.mock.calls.length, executerJs.mock.calls.length, sendEmail.mock.calls.length]).toEqual([1, 1, 1]);
    expect(prevu.etapes.flatMap((e) => e.effets).filter((x) => 'non_joue' in x)).toHaveLength(3);
    expect(reel.trace.filter((l) => l.startsWith('champ:'))).toEqual(['champ:statut=expédiée', 'champ:resultat=EXPÉDIÉE']);
    expect(traceDe(prevu)).toEqual(reel.trace.filter((l) => !l.startsWith('champ:')));
    expect(finDe(prevu)).toBe(reel.fin);
  });
});

/**
 * LA CONDITION ET L'AGENT IA EN SIMULATION (B10, livraison 7g-9). Une Condition se joue sur la fiche fictive, par la marche
 * de la production ; un agent n'est jamais joué : il est nommé (`non_joue`), et la réponse fictive dit par quelle sortie il
 * rend la main (`sortie_agent`, ou `sans_reponse` pour son délai), que la simulation suit comme l'exécuteur.
 */
describe('simulerParcours : la Condition et l’agent IA (7g-9)', () => {
  const AGENT_IA = '7f6b1c2e-1d2a-4b3c-8d4e-5f6a7b8c9d0e';
  const refsAgent: ReferencesResolues = {
    ...refs,
    agents: new Map([[AGENT_IA, { actif: true, label: 'Conseiller', sorties: [{ code: 'devis', label: 'Veut un devis' }, { code: 'rdv', label: 'RDV pris' }] }]]),
    champs: new Set(['ville', 'besoin']),
    typesChamps: new Map([['ville', 'text'], ['besoin', 'text']]),
  };
  const compiler = (e: Etape): WorkflowGraph => {
    const r = compilerRecette(e, refsAgent, null);
    if (!r.ok) throw new Error(r.message);
    return r.valeur;
  };
  /** Une Condition que l'Action d'avant nourrit : la fiche que la marche écrit est celle que la Condition lit, des deux côtés. */
  const qualifier = (ville: string): Etape => ({
    message: { texte: 'Bonjour' },
    suite: {
      action: [{ champ: 'ville', valeur: ville }, { etiquette: 'vu' }],
      suite: {
        condition: [
          { nom: 'Parisiens', clauses: [{ champ: 'ville', operateur: 'eq', valeur: 'Paris' }], suite: { action: [{ etiquette: 'paris' }], suite: humain } },
          { combiner: 'any', clauses: [{ etiquette: 'vip', operateur: 'has' }, { champ: 'ville', operateur: 'contains', valeur: 'Ly' }], suite: { message: { texte: 'Lyon !' } } },
        ],
        sinon: { action: [{ etiquette: 'ailleurs' }] },
      },
    },
  });
  const agent: Etape = {
    message: { texte: 'Je vous passe notre conseiller.' },
    suite: {
      agent: { agent_id: AGENT_IA },
      sorties: [{ code: 'devis', suite: { action: [{ etiquette: 'devis' }], suite: { message: { texte: 'Votre devis arrive.' } } } }],
      sans_reponse: { message: { texte: 'Je reste disponible.' } },
      si_echec: humain,
    },
  };

  const cas: Array<[string, Etape, ReponseSimulee[]]> = [
    ['une Condition prend sa première famille vraie', qualifier('Paris'), []],
    ['une Condition en OU prend sa deuxième famille', qualifier('Lyon'), []],
    ['une Condition sans famille vraie prend « Sinon »', qualifier('Nantes'), []],
    ['un agent sort par une règle d’arrêt : sa suite part', agent, [{ sortie_agent: 'devis' }]],
    ['un agent sort par son délai : la sortie « pas de réponse »', agent, [{ sans_reponse: true }]],
    ['un agent sort en échec : sa suite passe à l’équipe', agent, [{ sortie_agent: 'echec' }]],
    ['une règle sans suite (câblage de la console) : l’équipe', agent, [{ sortie_agent: 'rdv' }]],
    ['un agent d’avant (sans « sorties ») sort par une règle : la fin silencieuse', { message: { texte: 'Bonjour' }, suite: { agent: { agent_id: AGENT_IA } } }, [{ sortie_agent: 'rdv' }]],
    // Une règle d'arrêt suit une conversation : la fenêtre repart d'elle, pas des 20 heures d'avant l'agent.
    ['après la sortie d’un agent par une règle, la fenêtre de 24 h repart de la conversation', {
      message: { texte: 'Bonjour' },
      suite: {
        attente: { valeur: 20, unite: 'hours' },
        suite: { agent: { agent_id: AGENT_IA }, sorties: [{ code: 'devis', suite: { attente: { valeur: 5, unite: 'hours' }, suite: { message: { texte: 'Rebonjour' } } } }] },
      },
    }, [{ sortie_agent: 'devis' }]],
    // Une panne peut tomber avant tout échange (relecture de la 7g-9) : la fenêtre ne repart pas ; 25 h après le dernier
    // message du contact, le message qui suit l'Attente est retenu, et la conversation passe à l'équipe.
    ['après une panne de l’agent, la fenêtre ne repart pas : 25 h après le dernier message, la relance est retenue', {
      message: { texte: 'Bonjour' },
      suite: {
        attente: { valeur: 20, unite: 'hours' },
        suite: { agent: { agent_id: AGENT_IA }, sorties: [], si_echec: { attente: { valeur: 5, unite: 'hours' }, suite: { message: { texte: 'Rebonjour' } } } },
      },
    }, [{ sortie_agent: 'echec' }]],
  ];
  // 🔴 La fenêtre de la reprise se déduit de l'horloge (relecture de la 7g-9), jamais d'un faux constant qui dirait d'avance
  // ce que la simulation doit trouver.
  for (const [nom, recette, reponses] of cas) {
    it(`parité : ${nom}`, async () => {
      const g = compiler(recette);
      const prevu = simulerParcours(g, reponses);
      const reel = await parExecuteur(g, reponses, 'horloge');
      expect(traceDe(prevu)).toEqual(reel.trace);
      expect(finDe(prevu)).toBe(reel.fin);
    });
  }

  it('parité : une sortie non reliée d’un agent de la console suit sa suite libre, comme `advance`', async () => {
    const g: WorkflowGraph = {
      nodes: [
        { id: 'm', type: 'quick_message', position: { x: 0, y: 0 }, data: { body: 'Bonjour', quickReplies: [] } },
        { id: 'a', type: 'agent', position: { x: 1, y: 0 }, data: { agentId: AGENT_IA, agentLabel: 'Conseiller', sorties: [{ code: 'devis', label: 'Veut un devis' }] } },
        { id: 'r', type: 'quick_message', position: { x: 2, y: 0 }, data: { body: 'Repli', quickReplies: [] } },
      ],
      edges: [{ id: 'e0', source: 'm', target: 'a' }, { id: 'e1', source: 'a', target: 'r' }],
    };
    const prevu = simulerParcours(g, [{ sortie_agent: 'devis' }]);
    const reel = await parExecuteur(g, [{ sortie_agent: 'devis' }]);
    expect(reel.trace).toEqual(['message:Bonjour', 'message:Repli']);
    expect(traceDe(prevu)).toEqual(reel.trace);
    expect(finDe(prevu)).toBe(reel.fin);
  });

  it('ce que la simulation rend à la place de l’agent : il est nommé, ses sorties listées, et sans réponse elle s’arrête là', () => {
    const s = simulerParcours(compiler(agent), []);
    expect(s.fin).toEqual({ etat: 'agent_ia' });
    expect(s.etapes[0]).toMatchObject({
      effets: [{ envoi: 'message', texte: 'Je vous passe notre conseiller.' }, { non_joue: expect.stringContaining('agent IA « Conseiller » : jamais joué en simulation') }],
      attente: { reponse: { type: 'agent', choix: [], sorties_agent: ['devis', 'rdv', 'humain', 'sans_source', 'plafond', 'echec'], echeance_minutes: null } },
    });
    const suivi = simulerParcours(compiler(agent), [{ sortie_agent: 'devis' }]);
    expect(suivi.etapes[1]).toMatchObject({ reponse: { recue: { sortie_agent: 'devis' }, sortie: 'sortie:devis' }, effets: [{ etiquette: 'devis' }, { envoi: 'message', texte: 'Votre devis arrive.' }] });
  });

  it('une réponse que l’agent ne peut pas recevoir est dite, jamais inventée ; « sortie_agent » ailleurs aussi', () => {
    const g = compiler(agent);
    expect(simulerParcours(g, [{ sortie_agent: 'commande' }]).fin).toMatchObject({ etat: 'reponse_impossible', raison: expect.stringContaining('« devis »') });
    expect(simulerParcours(g, [{ texte: 'Bonjour' }]).fin).toMatchObject({ etat: 'reponse_impossible', raison: expect.stringContaining('sortie_agent') });
    expect(simulerParcours(compile(pilote), [{ sortie_agent: 'devis' }]).fin).toMatchObject({ etat: 'reponse_impossible', raison: expect.stringContaining('pas un agent IA') });
  });

  it('🔴 le transfert à un humain non relié : la simulation dit l’équipe, que l’escalade de l’agent (hors de l’exécuteur) atteint', async () => {
    // L'exécuteur clôt le parcours et ne fait RIEN d'autre (`advance`) : c'est l'escalade de l'agent qui passe le fil. La
    // simulation dit ce que le contact vit, la raison à l'appui ; l'exécuteur, lui, ne passe pas la main lui-même.
    const g = compiler(agent);
    const prevu = simulerParcours(g, [{ sortie_agent: 'humain' }]);
    const reel = await parExecuteur(g, [{ sortie_agent: 'humain' }]);
    expect(prevu.fin).toEqual({ etat: 'equipe', raison: expect.stringContaining('son escalade') });
    expect(reel).toEqual({ trace: ['message:Je vous passe notre conseiller.'], fin: 'rendu' });
    expect(traceDe(prevu)).toEqual(reel.trace);
  });

  it('🔴 le transfert à un humain RELIÉ : la suite part, puis l’escalade met la conversation dans « À traiter » (relecture de la 7g-9)', async () => {
    const transfert: Etape = {
      message: { texte: 'Bonjour' },
      suite: { agent: { agent_id: AGENT_IA }, sorties: [], si_humain: { action: [{ etiquette: 'escalade' }], suite: { message: { texte: 'Un conseiller arrive.' } } } },
    };
    const g = compiler(transfert);
    const prevu = simulerParcours(g, [{ sortie_agent: 'humain' }]);
    const reel = await parExecuteur(g, [{ sortie_agent: 'humain' }], 'horloge');
    expect(prevu.fin).toEqual({ etat: 'equipe', raison: expect.stringContaining('son escalade') });
    // L'exécuteur envoie la suite et clôt le parcours ; l'escalade, hors de lui, passe ensuite le fil.
    expect(reel).toEqual({ trace: ['message:Bonjour', 'etiquette:escalade', 'message:Un conseiller arrive.'], fin: 'rendu' });
    expect(traceDe(prevu)).toEqual(reel.trace);
    // L'agent d'avant (`{ agent }`) : sa sortie `humain` mène à la fin du parcours, et le contact n'y finit pas en silence.
    expect(simulerParcours(compiler({ message: { texte: 'Bonjour' }, suite: { agent: { agent_id: AGENT_IA } } }), [{ sortie_agent: 'humain' }]).fin)
      .toEqual({ etat: 'equipe', raison: expect.stringContaining('son escalade') });
    // Une suite qui attend : la question part, puis l'équipe ; la réponse du contact ne fait plus avancer le parcours.
    const question = compiler({ message: { texte: 'Bonjour' }, suite: { agent: { agent_id: AGENT_IA }, sorties: [], si_humain: { question: { texte: 'Votre numéro ?' } } } });
    expect(simulerParcours(question, [{ sortie_agent: 'humain' }, { texte: '0600' }]))
      .toMatchObject({ fin: { etat: 'equipe', raison: expect.stringContaining('son escalade') }, reponses_non_utilisees: 1 });
  });
});
