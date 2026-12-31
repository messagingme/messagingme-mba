import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  lireJobEntrantDuSite, SILENCE_D_UNE_VISITE_MS, traiterEntrantDuSite, type DepsEntrantDuSite, type JobEntrantDuSite,
} from '../src/chat-site/entrant';
import { extractFlowCompletions, extractInbound, type InboundMessage } from '../src/webhooks/inbound';
import { etiquetteDuWidget } from '../src/widgets/arrivee';
import type { WidgetRow } from '../src/widgets/store.pg';
import type { EntrantAvance } from '../src/workflow/executor';

/**
 * LE MESSAGE D'UN VISITEUR, DE LA FILE À QUI RÉPOND (lot 2 du chat du site). Les étapes communes (`messagesEcartes`, `processInbound`,
 * `processTriggers`, `processWorkflowAdvance`, `processRemiseMbaEntrant`) sont les VRAIES ; ce qui est observé, c'est ce qu'elles
 * reçoivent, dans quel ordre, et ce qui n'arrive jamais.
 */
const T = '0b8b2a3e-1c4d-4e5f-8a9b-0c1d2e3f4a5b';
const AUTRE = '1c9c3b4f-2d5e-4f60-9bac-1d2e3f4a5b6c';
const V = `site_${'3f9a'.repeat(8)}`;
const CODE = 'k3j4h5m6n7p8';
const PHRASE = 'Bonjour, une question depuis le site';

const job = (sur: Partial<JobEntrantDuSite> = {}): JobEntrantDuSite => ({
  tenantId: T, code: CODE, visiteurId: V, messageId: `site:${V}:abcdefgh`, texte: 'Où est ma commande ?', appui: null,
  ouvertureVue: false, recuLe: '2026-12-24T09:00:00.000Z', ...sur,
});

const widget = (sur: Partial<WidgetRow> = {}): WidgetRow => ({
  id: 'w1', tenantId: T, code: CODE, nom: 'Boutique', phrase: PHRASE, devenir: 'scenario', agentId: null, workflowId: 'wf1',
  couleur: '#25d366', position: 'bas_droite', libelle: null, avatarUrl: null, badge: true, actif: true, maxParHeure: null,
  ouvre: 'site', chat: null, createdAt: '2026-12-24T08:00:00.000Z', updatedAt: '2026-12-24T08:00:00.000Z', ...sur,
});

interface Monde {
  widget: WidgetRow | null;
  connu: boolean;
  dejaRecu: boolean;
  /** Le numéro où sa conversation continue. */
  suivie: string | null;
  plein: boolean;
  dernier: Date | null;
  enAttente: boolean;
  /** Ce que rend le démarrage du scénario : partis, ou l'erreur levée. */
  demarre: number | Error;
  automation: number;
  /** Le parcours a pris le message. */
  avance: boolean;
  /** Les éléments d'un formulaire que le bloc en attente range lui-même. */
  rangesParLeBloc: string[];
}

function banc(sur: Partial<Monde> = {}) {
  const monde: Monde = {
    widget: widget(), connu: false, dejaRecu: false, suivie: null, plein: false, dernier: null, enAttente: false, demarre: 1, automation: 0, avance: false, rangesParLeBloc: [], ...sur,
  };
  const journal: string[] = [];
  const demarrages: Array<{ widget: string; workflowId: string; messageId: string; body: string | null }> = [];
  const automations: Array<{ body: string | null; isNewContact: boolean; channel: unknown }> = [];
  const avances: Array<{ messageId: string; bouton: string | null; entrant: EntrantAvance }> = [];
  const remises: Array<{ contenu: string; declencheur: string | null }> = [];
  const ecrits: InboundMessage[] = [];
  /** Ce que devient un formulaire rempli, dans l'ordre, jusqu'à l'avance du parcours. */
  const formulaire: unknown[] = [];
  const deps: DepsEntrantDuSite = {
    dejaRecu: async () => monde.dejaRecu,
    suivie: async () => monde.suivie,
    espacesPleins: {
      refuses: async (_t, ids) => (monde.plein ? { waIds: new Set(ids), limite: 1, cause: 'plein' } : null),
      prevenir: async () => { journal.push('équipe prévenue'); },
    },
    inbox: { recordInbound: async (_t, m, canal) => { ecrits.push(m); journal.push(`écrit ${m.type} ${m.body}${canal ? ` (${canal})` : ''}`); return { rouverte: false, attenteLevee: false }; } },
    entrants: {
      upsertContact: async () => { const r = monde.connu ? 'updated' as const : 'created' as const; monde.connu = true; journal.push(`fiche ${r}`); return r; },
      optOut: async () => { journal.push('🔴 désabonné'); return null; },
      detenteur: { entrantEnStandby: async () => { journal.push('🔴 standby'); } },
    },
    widgetDuCode: async (code) => (monde.widget?.code === code ? monde.widget : null),
    dernierEchange: async () => monde.dernier,
    parcoursEnAttente: async () => monde.enAttente,
    poserEtiquette: async (_t, v, e) => { journal.push(`étiquette ${e} sur ${v === V ? 'lui' : v}`); },
    demarrerScenario: async (_t, w, workflowId, m) => {
      journal.push('scénario');
      demarrages.push({ widget: w.id, workflowId, messageId: m.messageId, body: m.body });
      if (monde.demarre instanceof Error) throw monde.demarre;
      return monde.demarre;
    },
    lancerAutomations: async (_t, ev) => {
      if (ev.kind === 'message') automations.push({ body: ev.body, isNewContact: ev.isNewContact, channel: ev.channel });
      return monde.automation;
    },
    formulaires: {
      parcours: { ranger: async (_t, v, reponse) => { formulaire.push(['bloc', v === (monde.suivie ?? V), reponse]); return new Set(monde.rangesParLeBloc); } },
      lookup: { findByRef: async (ref) => (ref === 'ref-1' ? {
        tenantId: T, mapping: { nom: '@profile_name', ville: 'ville_client', moments: 'moments', accord: 'accord' },
        fieldTypes: { nom: 'text', ville: 'text', moments: 'checkbox', accord: 'optin' }, optinFieldKeys: ['accord'],
      } : null) },
      writer: {
        mergeFieldsByPhone: async (_t, _v, valeurs) => { formulaire.push(['champs', valeurs]); },
        setProfileNameByPhone: async (_t, _v, nom) => { formulaire.push(['nom', nom]); },
        markOptedIn: async (_t, _v, source) => { formulaire.push(['accord', source]); return 'fiche-1'; },
      },
      audit: async (_t, _acteur, action) => { formulaire.push(['audit', action]); },
    },
    avance: { advance: async (_t, _w, messageId, bouton, entrant) => { formulaire.push(['avance']); avances.push({ messageId, bouton, entrant }); return monde.avance; } },
    remise: { remettre: async (_t, _w, contenu, e) => { remises.push({ contenu, declencheur: e.messageDeclencheur }); } },
  };
  return { monde, journal, demarrages, automations, avances, remises, ecrits, formulaire, recevoir: (j: JobEntrantDuSite = job()) => traiterEntrantDuSite(j, deps) };
}

describe('une nouvelle visite, par un widget qui lance un scénario', () => {
  it('le message est écrit, puis le scénario part sur lui et le prend : ni automation, ni parcours, ni remise', async () => {
    const b = banc();
    await b.recevoir();
    expect(b.journal).toEqual(['fiche created', 'écrit text Où est ma commande ?', `étiquette ${etiquetteDuWidget(CODE)} sur lui`, 'scénario']);
    // Le mot-clé de l'automation du widget est sa phrase : c'est elle qu'on lui donne. Et le message qui l'a lancé est le sien.
    expect(b.demarrages).toEqual([{ widget: 'w1', workflowId: 'wf1', messageId: job().messageId, body: PHRASE }]);
    expect([b.automations, b.avances, b.remises]).toEqual([[], [], []]);
  });

  it('🔴 le panneau montrait déjà la première question : elle est écrite AVANT sa réponse, et la réponse va au parcours', async () => {
    const b = banc({ avance: true });
    await b.recevoir(job({ ouvertureVue: true, texte: 'Livraison', appui: { id: 'btn:0', message: null } }));
    expect(b.journal).toEqual(['fiche created', `étiquette ${etiquetteDuWidget(CODE)} sur lui`, 'scénario', 'fiche updated', 'écrit interactive Livraison']);
    // Un autre identifiant que le message : sinon l'avance le croirait déjà reçu, et la réponse serait perdue.
    expect(b.demarrages[0]!.messageId).toBe(`${job().messageId}:ouverture`);
    expect(b.avances).toMatchObject([{ messageId: job().messageId, bouton: 'btn:0', entrant: { type: 'interactive' } }]);
    // Il a déjà un scénario : « premier message d'un nouveau contact » ne part pas par-dessus.
    expect(b.automations).toEqual([{ body: 'Livraison', isNewContact: false, channel: 'site' }]);
    expect(b.remises).toEqual([]);
  });

  it('le scénario ne part pas (plafond, offre) : le message suit le chemin ordinaire, personne n’est oublié', async () => {
    for (const ouvertureVue of [false, true]) {
      const b = banc({ demarre: 0 });
      await b.recevoir(job({ ouvertureVue }));
      expect(b.automations, String(ouvertureVue)).toEqual([{ body: 'Où est ma commande ?', isNewContact: true, channel: 'site' }]);
      expect(b.avances).toHaveLength(1);
      expect(b.remises).toEqual([{ contenu: 'Où est ma commande ?', declencheur: job().messageId }]);
    }
  });

  it('un démarrage qui lève n’emporte ni le message ni sa remise', async () => {
    const b = banc({ demarre: new Error('panne') });
    await b.recevoir();
    expect(b.journal).toContain('écrit text Où est ma commande ?');
    expect(b.remises).toHaveLength(1);
  });

  it('un widget sans scénario : l’étiquette de source, puis celui qui répond dans l’espace', async () => {
    for (const w of [widget({ devenir: null, workflowId: null }), widget({ devenir: 'mba', workflowId: null }), widget({ workflowId: null })]) {
      const b = banc({ widget: w });
      await b.recevoir(job({ ouvertureVue: true }));
      expect(b.journal).toEqual(['fiche created', 'écrit text Où est ma commande ?', `étiquette ${etiquetteDuWidget(CODE)} sur lui`]);
      expect(b.automations[0]!.isNewContact).toBe(true);
      expect(b.remises).toHaveLength(1);
    }
  });
});

describe('la conversation continue, ou recommence', () => {
  it('🔴 un parcours qui attend garde la main, même un an après : le widget ne repart pas par-dessus', async () => {
    const b = banc({ connu: true, enAttente: true, dernier: new Date(Date.now() - 365 * SILENCE_D_UNE_VISITE_MS), avance: true });
    await b.recevoir(job({ appui: { id: 'btn:1', message: 'site:msg-1' }, texte: 'Retour' }));
    expect(b.demarrages).toEqual([]);
    expect(b.avances).toMatchObject([{ bouton: 'btn:1', entrant: { messageCite: 'site:msg-1' } }]);
    expect(b.remises).toEqual([]);
  });

  it('un fil actif depuis moins d’un jour continue ; muet depuis plus longtemps, la visite est nouvelle', async () => {
    const recent = banc({ connu: true, dernier: new Date(Date.now() - SILENCE_D_UNE_VISITE_MS + 60_000) });
    await recent.recevoir();
    expect(recent.demarrages).toEqual([]);
    expect(recent.journal.some((l) => l.startsWith('étiquette'))).toBe(false);
    expect(recent.remises).toHaveLength(1);
    const ancien = banc({ connu: true, dernier: new Date(Date.now() - SILENCE_D_UNE_VISITE_MS - 60_000) });
    await ancien.recevoir();
    expect(ancien.demarrages).toHaveLength(1);
  });

  it('🔴 un ancien bouton touché le lendemain n’est pas une nouvelle visite : l’accueil le prendrait, et sa branche ne repartirait jamais', async () => {
    const b = banc({ connu: true, dernier: new Date(Date.now() - 2 * SILENCE_D_UNE_VISITE_MS), avance: true });
    await b.recevoir(job({ appui: { id: 'btn:1', message: 'site:msg-1' }, texte: 'Prendre rendez-vous' }));
    expect(b.demarrages).toEqual([]);
    expect(b.avances).toMatchObject([{ bouton: 'btn:1', entrant: { messageCite: 'site:msg-1' } }]);
  });

  it('une automation déclenchée par le message le prend : le parcours et la remise ne le voient plus', async () => {
    const b = banc({ connu: true, dernier: new Date(), automation: 1 });
    await b.recevoir();
    expect(b.automations).toHaveLength(1);
    expect([b.avances, b.remises]).toEqual([[], []]);
  });
});

describe('un formulaire rempli', () => {
  const VALEURS = { nom: 'Camille', ville: 'Lyon', moments: ['Matin', 'Soir'], accord: true };
  const rempli = job({ texte: 'Formulaire envoyé', formulaire: { id: '123456', ref: 'ref-1', valeurs: VALEURS } });
  /** La même réponse, telle que Meta la livre quand le formulaire est rempli dans WhatsApp. */
  const chezMeta = (reponse: object) => ({ entry: [{ changes: [{ field: 'messages', value: {
    metadata: { phone_number_id: 'pn' }, contacts: [],
    messages: [{ id: rempli.messageId, from: V, timestamp: String(Date.parse(rempli.recuLe) / 1000), type: 'interactive', interactive: { type: 'nfm_reply', nfm_reply: { name: 'flow', body: 'Formulaire envoyé', response_json: JSON.stringify(reponse) } } }],
  } }] }] });

  it('🔴 est, pour la suite, celui que WhatsApp livrerait : même message, même réponse, même jeton du formulaire', async () => {
    const b = banc({ connu: true, enAttente: true, avance: true });
    await b.recevoir(rempli);
    const [m] = b.ecrits;
    const deMeta = chezMeta({ ...VALEURS, _ref: 'ref-1', flow_token: `${V}-${Date.parse(rempli.recuLe)}~123456` });
    expect({ ...m, phoneNumberId: 'pn' }).toEqual(extractInbound(deMeta)[0]);
    expect(extractFlowCompletions(deMeta)[0]!.ref).toBe('ref-1');
    expect(b.avances).toMatchObject([{ messageId: rempli.messageId, entrant: { formulaire: true, type: 'interactive' } }]);
  });

  it('🔴 se range AVANT que le parcours ne quitte le bloc : ce que le bloc range, puis le réglage du formulaire, jamais les deux', async () => {
    const b = banc({ connu: true, enAttente: true, avance: true, rangesParLeBloc: ['ville'] });
    await b.recevoir(rempli);
    expect(b.formulaire).toEqual([
      ['bloc', true, expect.objectContaining(VALEURS)], ['champs', { moments: ['Matin', 'Soir'], accord: 'true' }], ['nom', 'Camille'],
      ['accord', 'flow'], ['audit', 'contact.optin'], ['avance'],
    ]);
  });

  it('rempli le lendemain, il n’ouvre pas une visite : l’accueil ne repart pas par-dessus', async () => {
    const b = banc({ connu: true, dernier: new Date(Date.now() - 2 * SILENCE_D_UNE_VISITE_MS) });
    await b.recevoir(rempli);
    expect(b.demarrages).toEqual([]);
    expect(b.formulaire.length).toBeGreaterThan(1);
    expect(b.remises).toHaveLength(1);
  });

  it('🔴 un ancien formulaire, sans `ref` : le bloc range ce qu’il cite, le réglage n’a rien à lire, et le scénario avance', async () => {
    const ancien = lireJobEntrantDuSite(JSON.parse(JSON.stringify({ ...rempli, formulaire: { ...rempli.formulaire, ref: null } })))!;
    const b = banc({ connu: true, enAttente: true });
    await b.recevoir(ancien);
    expect(b.formulaire.map((x) => (x as unknown[])[0])).toEqual(['bloc', 'avance']);
    expect(JSON.parse(b.ecrits[0]!.buttonPayload!)).toEqual({ ...VALEURS, flow_token: `${V}-${Date.parse(rempli.recuLe)}~123456` });
  });

  it('🔴 rejoué après une coupure, ses réponses se rangent encore, comme sur WhatsApp ; rien d’autre ne se refait', async () => {
    const b = banc({ connu: true, dejaRecu: true });
    await b.recevoir(rempli);
    expect(b.formulaire.map((x) => (x as unknown[])[0])).toEqual(['bloc', 'champs', 'nom', 'accord', 'audit']);
    expect([b.journal, b.ecrits, b.demarrages, b.automations, b.avances, b.remises]).toEqual([[], [], [], [], [], []]);
  });

  it('un message ordinaire ne range rien', async () => {
    const b = banc({ connu: true, enAttente: true });
    await b.recevoir();
    expect(b.formulaire).toEqual([['avance']]);
  });

  it('un job qui porte un formulaire mal formé n’est pas deviné', () => {
    expect(lireJobEntrantDuSite(JSON.parse(JSON.stringify(rempli)))).toEqual(rempli);
    for (const faux of [{ id: '1', ref: '', valeurs: {} }, { id: '1', ref: 'r', valeurs: null }, { ref: 'r', valeurs: {} }]) {
      expect(lireJobEntrantDuSite({ ...rempli, formulaire: faux }), JSON.stringify(faux)).toBeNull();
    }
  });
});

describe('une pièce jointe', () => {
  const PIECE = { id: `site:chat_${'0a'.repeat(20)}`, type: 'document' as const, mime: 'application/pdf', nom: 'devis.pdf' };

  it('🔴 est, pour la suite, celle que WhatsApp livrerait : son type, son fichier, et son nom si c’est un document', async () => {
    for (const piece of [PIECE, { ...PIECE, type: 'image' as const, mime: 'image/jpeg', nom: 'photo.jpg' }]) {
      const b = banc({ widget: null, connu: true });
      await b.recevoir(job({ texte: `[${piece.type}]`, piece }));
      const [deMeta] = extractInbound({ entry: [{ changes: [{ field: 'messages', value: {
        metadata: { phone_number_id: 'pn' }, contacts: [{ wa_id: V }],
        messages: [{ id: `site:${V}:abcdefgh`, from: V, timestamp: String(Date.parse('2026-12-24T09:00:00.000Z') / 1000), type: piece.type, [piece.type]: { id: piece.id, mime_type: piece.mime, filename: piece.nom } }],
      } }] }] });
      expect(b.ecrits).toEqual([{ ...deMeta, phoneNumberId: '' }]);
      expect(b.avances[0]!.entrant).toMatchObject({ type: piece.type, media: { mime: piece.mime } });
    }
  });

  it('en premier message, elle ouvre une visite, et répond à la question déjà montrée', async () => {
    const b = banc();
    await b.recevoir(job({ texte: '[document]', piece: PIECE }));
    expect(b.demarrages).toHaveLength(1);
    const sur = banc();
    await sur.recevoir(job({ texte: '[document]', piece: PIECE, ouvertureVue: true }));
    expect(sur.journal.indexOf('scénario')).toBeLessThan(sur.journal.indexOf('écrit document [document]'));
    expect(sur.avances).toHaveLength(1);
  });

  it('un job dont la pièce est mal formée n’est pas deviné', () => {
    const avec = (piece: unknown) => lireJobEntrantDuSite(JSON.parse(JSON.stringify({ ...job(), piece })));
    expect(avec(PIECE)?.piece).toEqual(PIECE);
    for (const faux of [{ ...PIECE, id: '1234567890' }, { ...PIECE, type: 'sticker' }, { ...PIECE, mime: '' }, {}, 'x']) expect(avec(faux), JSON.stringify(faux)).toBeNull();
  });
});

describe('sa conversation continue déjà sur WhatsApp quand le worker prend son message', () => {
  const NUMERO = '33612345678';

  it('🔴 le message y prend sa place, avec sa pastille, et rien n’y répond ici : aucune fiche ne renaît, même dans un espace plein', async () => {
    const b = banc({ suivie: NUMERO, plein: true });
    await b.recevoir();
    expect(b.journal).toEqual(['écrit text Où est ma commande ? (site)']);
    expect(b.ecrits[0]!.waId).toBe(NUMERO);
    expect([b.demarrages, b.automations, b.avances, b.remises]).toEqual([[], [], [], []]);
  });

  it('🔴 un formulaire rempli se range sur la fiche du numéro ; le jeton reste celui du panneau', async () => {
    const b = banc({ suivie: NUMERO, rangesParLeBloc: ['ville'] });
    await b.recevoir(job({ texte: 'Formulaire envoyé', formulaire: { id: '123456', ref: 'ref-1', valeurs: { nom: 'Camille', ville: 'Lyon' } } }));
    expect((b.formulaire[0] as unknown[])[1]).toBe(true);
    expect(b.formulaire.map((x) => (x as unknown[])[0])).toEqual(['bloc', 'nom']);
    expect(JSON.parse(b.ecrits[0]!.buttonPayload!).flow_token).toContain(V);
  });
});

describe('ce qui n’arrive jamais', () => {
  it('un message déjà reçu (renvoyé par le navigateur, ou job rejoué) ne refait rien', async () => {
    const b = banc({ dejaRecu: true });
    await b.recevoir();
    expect(b.journal).toEqual([]);
  });

  it('🔴 « STOP » est un mot ordinaire sur un site : écrit, remis, jamais un désabonnement', async () => {
    const b = banc({ connu: true, dernier: new Date() });
    await b.recevoir(job({ texte: 'STOP' }));
    expect(b.journal).toEqual(['fiche updated', 'écrit text STOP']);
    expect(b.remises).toEqual([{ contenu: 'STOP', declencheur: job().messageId }]);
  });

  it('🔴 un espace plein ne laisse entrer personne : ni fiche, ni message, ni scénario, et « STOP » n’y crée pas de fiche', async () => {
    for (const texte of ['Où est ma commande ?', 'STOP']) {
      const b = banc({ plein: true });
      await b.recevoir(job({ texte }));
      expect(b.journal).toEqual(['équipe prévenue']);
      expect([b.demarrages, b.automations, b.avances, b.remises]).toEqual([[], [], [], []]);
    }
  });

  it('🔴 le widget d’un autre espace, éteint ou supprimé n’étiquette ni ne lance rien ; le message, lui, arrive', async () => {
    for (const w of [widget({ tenantId: AUTRE }), widget({ actif: false }), null]) {
      const b = banc({ widget: w });
      await b.recevoir();
      expect(b.journal).toEqual(['fiche created', 'écrit text Où est ma commande ?']);
      expect(b.demarrages).toEqual([]);
      expect(b.remises).toHaveLength(1);
    }
  });

  it('un job mal formé n’est pas deviné', () => {
    expect(lireJobEntrantDuSite(JSON.parse(JSON.stringify(job())))).toEqual(job());
    for (const faux of [null, {}, { ...job(), visiteurId: '33611' }, { ...job(), tenantId: 'x' }, { ...job(), texte: '' }, { ...job(), texte: 'x'.repeat(4097) }, { ...job(), recuLe: 'hier' }]) {
      expect(lireJobEntrantDuSite(faux)).toBeNull();
    }
  });
});

describe('le câblage du worker', () => {
  const worker = readFileSync(new URL('../src/worker.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

  it('🔴 l’avance commune lit le canal sur l’adresse : « whatsapp » en dur ferait écarter chaque réponse d’un visiteur', () => {
    expect(worker).toMatch(/avancer: \(t, w, m, bp, entrant\) => workflowExecutor\.advance\(t, w, m, bp, canalDuFil\(w\), entrant\)/);
    expect(worker).not.toMatch(/workflowExecutor\.advance\([^)]*'whatsapp'/);
  });

  it('le panneau reçoit la même porte, la même avance, la même remise et les mêmes automations que WhatsApp, un message à la fois par visiteur', () => {
    const bloc = worker.slice(worker.indexOf('depsEntrantDuSite(pool, {'));
    for (const piece of [/^\s+espacesPleins,$/m, /^\s+avance: avanceDesParcours,$/m, /remise: \{ remettre: \(\.\.\.entrant\) => fil\.remettreSiPersonneNeSuit\(\.\.\.entrant\) \}/, /runner: automationRunnerDeps,/]) {
      expect(bloc.slice(0, bloc.indexOf('queue.work'))).toMatch(piece);
    }
    expect(bloc).toMatch(/await traiterEntrantDuSite\(job, entrantsDuSite\);\s+\}, \{ concurrency: config\.CHAT_SITE_CONCURRENCY, groupConcurrency: 1 \}\);/);
  });
});
