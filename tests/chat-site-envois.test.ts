import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { creerEcrireAuVisiteur, creerEnvoisDuSite, envoisSelonLAdresse, type DepsEnvoisDuSite } from '../src/chat-site/envois';
import { ouvertureAffichable } from '../src/chat-site/ouverture';
import { actionOf } from '../src/workflow/engine';
import type { WorkflowNode } from '../src/workflow/graph';
import { creerEnvoisDeBloc, type AffichageDuModele, type ClientDesEnvois, type DepsEnvoisDeBloc, type EnvoisDeBloc, type TplInfo } from '../src/workflow/envois-bloc';
import { buildWorkflowRuntime } from '../src/workflow/wiring';
import type { WorkflowExecutorDeps } from '../src/workflow/executor';
import type { OutboundCarouselCard } from '../src/meta/template-components';
import type { EnvoiApplication } from '../src/application/envoi';
import { filiereApiSeule, offresToutOuvert } from './gardes';

/**
 * ÉCRIRE À UN VISITEUR DU SITE (`src/chat-site/envois.ts`). Chaque bloc est joué DEUX FOIS avec les mêmes dépendances : vers
 * un numéro, contre un faux client Meta, puis vers un visiteur, dont le message s'écrit dans le fil. Ce que l'un envoie est
 * ce que l'autre affiche, et ce que l'un refuse est refusé dans les mêmes mots par l'autre.
 */
const T = 't1';
const NUMERO = '33600000001';
const VISITEUR = `site_${'a'.repeat(32)}`;
const CODE_PDF = 'p'.repeat(26);
const IMAGE = 'https://api.exemple.fr/m/01234567890123456789abcdef.png';
const PDF = `https://api.exemple.fr/m/${CODE_PDF}.pdf`;

const LECTURE: TplInfo = { count: 0, statut: 'APPROVED', langue: 'fr', category: 'marketing', nonEnvoyable: null };
const modele = (affichage: Partial<AffichageDuModele>, over: Partial<TplInfo> = {}): TplInfo => ({ ...LECTURE, affichage: { body: 'Bonjour', ...affichage }, ...over });

type Ligne = { body: string; messageId: string | null; type?: string; origine: string; templateName?: string | null; templateCategory?: string | null; contenu?: unknown };

function monter(over: Partial<DepsEnvoisDeBloc> = {}, site: Partial<DepsEnvoisDuSite> = {}) {
  /** Ce qui est parti chez Meta : la méthode, puis ses arguments après le destinataire. */
  const meta: unknown[][] = [];
  const noter = (methode: string) => async (_waId: unknown, ...args: unknown[]) => { meta.push([methode, ...args]); return { messageId: 'wamid.1' }; };
  const client: ClientDesEnvois = {
    sendTemplate: noter('sendTemplate'), sendMarketing: noter('sendMarketing'), sendCtaUrl: noter('sendCtaUrl'),
    sendInteractive: noter('sendInteractive'), sendMedia: noter('sendMedia'), sendText: noter('sendText'),
    sendList: noter('sendList'), sendFlowMessage: noter('sendFlowMessage'), signalerSaisie: async () => {},
  };
  const deps: DepsEnvoisDeBloc = {
    dryRun: false,
    clientWhatsApp: vi.fn(async () => client),
    templateVarInfo: vi.fn(async () => modele({})),
    prepareCarouselMedia: vi.fn(async (_t: string, cartes: OutboundCarouselCard[]) => cartes.map((c) => ({ ...c, mediaId: 'chez-meta' }))),
    prepareHeaderMedia: vi.fn(async () => 'chez-meta'),
    prepareFichierDuBloc: vi.fn(async () => ({ mediaId: 'chez-meta', type: 'image' as const, nom: null })),
    preparerDocumentDuContact: vi.fn(async () => ({ mediaId: 'chez-meta', nom: 'devis.pdf' })),
    trackedLinks: { listByTemplates: vi.fn(async () => []), jetonPourE164: vi.fn(async () => null) },
    hintStore: { get: vi.fn(async () => []) },
    contactStore: { getResolvableByPhone: vi.fn(async () => null) },
    varsDuContact: vi.fn(async () => ({ prenom: 'Camille' })),
    inboxStore: { recordOutboundByWaId: vi.fn(async () => {}) },
    ecranDEntree: vi.fn(async () => 'FORM'),
    marquerLienDeBouton: vi.fn(async (_t: string, _w: string, url: string) => url),
    tracerLienDeBouton: vi.fn(async (_t: string, _w: string, url: string) => url),
    ...over,
  };
  /** Ce qui s'est écrit dans le fil du visiteur. */
  const fil: Array<[string, string, Ligne]> = [];
  const ecrire = creerEcrireAuVisiteur({ recordOutboundByWaId: async (t, w, m) => { fil.push([t, w, m]); } });
  const envois = envoisSelonLAdresse(creerEnvoisDeBloc(deps), creerEnvoisDuSite(deps, {
    ecrire,
    ficheDuFichier: vi.fn(async (_t: string, code: string) => (code === CODE_PDF ? { mime: 'application/pdf' as const, nom: 'Tarifs' } : { mime: 'image/png' as const, nom: 'photo' })),
    ...site,
  }));
  return { envois, deps, meta, fil, contenu: () => fil.at(-1)?.[2].contenu };
}

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

describe('un bloc, joué vers WhatsApp puis vers le site', () => {
  /** Joue le même bloc vers les deux adresses ; rend ce que Meta a reçu et ce que le visiteur lit. */
  const jouer = async (m: ReturnType<typeof monter>, bloc: (e: EnvoisDeBloc, waId: string) => Promise<unknown>) => {
    expect(await bloc(m.envois, NUMERO)).toEqual({ messageId: 'wamid.1' });
    expect(m.fil).toEqual([]);
    expect(await bloc(m.envois, VISITEUR)).toEqual({ messageId: expect.stringMatching(/^site:[0-9a-f-]{36}$/) });
    expect(m.meta).toHaveLength(1); // rien n'est parti chez Meta pour le visiteur
    expect(m.fil).toHaveLength(1);
    return { meta: m.meta[0], site: m.contenu() };
  };

  it('un texte', async () => {
    const r = await jouer(monter(), (e, w) => e.sendQuickMessage(T, w, 'Bonjour', []));
    expect(r).toEqual({ meta: ['sendText', 'Bonjour'], site: { texte: 'Bonjour' } });
  });

  it('🔴 des boutons : le numéro de chacun est celui de sa case, une case vide comprise', async () => {
    const boutons = [{ type: 'QUICK_REPLY', text: 'Un devis pour ma maison' }, { type: 'QUICK_REPLY', text: '' }, { type: 'QUICK_REPLY', text: 'Rien' }];
    const r = await jouer(monter(), (e, w) => e.sendQuickMessage(T, w, 'Que cherchez-vous ?', boutons));
    expect(r.meta).toEqual(['sendInteractive', 'Que cherchez-vous ?', boutons, undefined]);
    expect(r.site).toEqual({ texte: 'Que cherchez-vous ?', boutons: [{ id: 'btn:0', texte: 'Un devis pour ma mai' }, { id: 'btn:2', texte: 'Rien' }] });
  });

  it('un bouton de lien, tracé comme sur WhatsApp', async () => {
    const m = monter({ tracerLienDeBouton: vi.fn(async () => 'https://api.exemple.fr/r/abc') });
    const lien = { texte: 'Voir', url: 'https://exemple.fr', sansVariable: true };
    const r = await jouer(m, (e, w) => e.sendQuickMessage(T, w, 'La brochure', [], undefined, lien));
    expect(r.meta).toEqual(['sendCtaUrl', 'La brochure', { texte: 'Voir', url: 'https://api.exemple.fr/r/abc' }, undefined]);
    expect(r.site).toEqual({ texte: 'La brochure', boutons: [{ texte: 'Voir', lien: 'https://api.exemple.fr/r/abc' }] });
  });

  it('un fichier de la médiathèque : son adresse, son type et son nom, sans dépôt chez Meta', async () => {
    const m = monter();
    const r = await jouer(m, (e, w) => e.sendQuickMessage(T, w, 'Nos tarifs', [], PDF));
    expect(r.meta?.[0]).toBe('sendMedia');
    expect(r.site).toEqual({ texte: 'Nos tarifs', fichier: { type: 'document', adresse: PDF, nom: 'Tarifs.pdf' } });
    expect(m.deps.prepareFichierDuBloc).toHaveBeenCalledTimes(1); // celui de WhatsApp seulement
  });

  it('une question : ses lignes gardent leur numéro, ses variables sont remplies', async () => {
    const lignes = [{ title: 'Oui {{prenom}}', description: 'tout de suite' }, { title: '' }, { title: 'Non' }];
    const r = await jouer(monter(), (e, w) => e.sendQuestion(T, w, 'Bonjour {{prenom}}', '', lignes));
    expect(r.meta?.[0]).toBe('sendList');
    expect(r.site).toEqual({
      texte: 'Bonjour Camille',
      liste: { bouton: 'Choisir', lignes: [{ id: 'row:0', titre: 'Oui Camille', description: 'tout de suite' }, { id: 'row:2', titre: 'Non' }] },
    });
  });

  it('un modèle Marketing : son titre, son texte rempli, son pied et ses boutons, sans passer par l’API marketing', async () => {
    const affichage: Partial<AffichageDuModele> = {
      body: 'Bonjour {{1}}, votre devis {{2}} est prêt.', headerText: 'Votre devis', footer: 'Messaging Me',
      buttons: [{ type: 'QUICK_REPLY', text: 'Merci' }, { type: 'URL', text: 'Le lire', url: 'https://api.exemple.fr/r/abc/{{1}}' }],
    };
    const m = monter({
      templateVarInfo: vi.fn(async () => modele(affichage, { count: 2 })),
      trackedLinks: {
        listByTemplates: vi.fn(async () => [{ templateName: 'devis', templateLanguage: 'fr', cardIndex: null, buttonIndex: 1, code: 'abc', destination: 'https://exemple.fr', avecJeton: true }]),
        jetonPourE164: vi.fn(async () => null),
      },
    });
    const r = await jouer(m, (e, w) => e.sendTemplate(T, w, 'devis', 'fr', [{ type: 'QUICK_REPLY', text: 'Merci' }], ['Camille', 'n° 12']));
    expect(r.meta?.[0]).toBe('sendMarketing');
    expect(r.site).toEqual({
      titre: 'Votre devis', texte: 'Bonjour Camille, votre devis n° 12 est prêt.', pied: 'Messaging Me',
      boutons: [{ texte: 'Merci', id: 'btn:0' }, { texte: 'Le lire', lien: 'https://api.exemple.fr/r/abc/anon' }],
    });
  });

  it('un modèle à image, et un carousel : chaque visuel par son adresse', async () => {
    const image = monter({ templateVarInfo: vi.fn(async () => modele({}, { headerFormat: 'IMAGE', headerMediaUrl: IMAGE })) });
    expect((await jouer(image, (e, w) => e.sendTemplate(T, w, 'photo', 'fr', []))).site).toEqual({ texte: 'Bonjour', fichier: { type: 'image', adresse: IMAGE } });

    const cards: OutboundCarouselCard[] = [
      { mediaUrl: IMAGE, body: 'La rouge', buttons: [{ type: 'QUICK_REPLY', text: 'Je la veux' }, { type: 'URL', text: 'Voir', url: 'https://exemple.fr/rouge' }] },
      { mediaUrl: IMAGE, body: 'La bleue', buttons: [{ type: 'QUICK_REPLY', text: 'Je la veux' }] },
    ];
    const carousel = monter({ templateVarInfo: vi.fn(async () => modele({ carousel: { cards } }, { carousel: { cards } })) });
    expect((await jouer(carousel, (e, w) => e.sendTemplate(T, w, 'gamme', 'fr', []))).site).toEqual({
      texte: 'Bonjour',
      cartes: [
        { texte: 'La rouge', fichier: { type: 'image', adresse: IMAGE }, boutons: [{ texte: 'Je la veux', id: 'card:0:btn:0' }, { texte: 'Voir', lien: 'https://exemple.fr/rouge' }] },
        { texte: 'La bleue', fichier: { type: 'image', adresse: IMAGE }, boutons: [{ texte: 'Je la veux', id: 'card:1:btn:0' }] },
      ],
    });
  });

  it('🔴 un PDF choisi dans le bloc d’un modèle traverse l’aiguillage (neuvième paramètre)', async () => {
    const m = monter({
      templateVarInfo: vi.fn(async () => modele({}, { headerFormat: 'DOCUMENT', headerMediaUrl: 'https://meta/exemple.pdf' })),
      prepareFichierDuBloc: vi.fn(async () => ({ mediaId: 'chez-meta', type: 'document' as const, nom: 'Tarifs' })),
    });
    const r = await jouer(m, (e, w) => e.sendTemplate(T, w, 'devis', 'fr', [], undefined, undefined, undefined, PDF));
    expect(r.site).toEqual({ texte: 'Bonjour', fichier: { type: 'document', adresse: PDF, nom: 'Tarifs.pdf' } });
  });
});

/**
 * L'OUVERTURE : le panneau montre le premier message d'un scénario AVANT que le visiteur n'ait écrit, donc avant qu'il ne
 * parte. Au premier geste, ce message s'écrit dans le fil : ce que le visiteur a vu doit être ce qui s'y écrit.
 */
describe('le premier message d’un scénario, montré avant de partir', () => {
  const noeud = (type: WorkflowNode['type'], data: Record<string, unknown>): WorkflowNode => ({ id: 'n1', type, data } as WorkflowNode);
  const graphe = (n: WorkflowNode, suite: WorkflowNode[] = []) => ({
    nodes: [...suite, n], edges: suite.map((s) => ({ id: `e-${s.id}`, source: 'n1', target: s.id })),
  });

  it.each([
    ['des boutons, une case vide comprise', noeud('quick_message', { body: ' Que cherchez-vous ? ', quickReplies: ['Un devis', '', 'Rien'] })],
    ['une question à menu', noeud('question', { body: 'Quelle ville ?', buttonLabel: 'Les villes', rows: [{ title: 'Paris', description: 'et sa région' }, { title: '' }, { title: 'Lyon' }] })],
    ['une question libre', noeud('question', { body: 'Comment vous appelez-vous ?' })],
  ])('%s : ce que le panneau montre est ce que le scénario écrira', async (_nom, n) => {
    const montre = ouvertureAffichable(graphe(n, [{ id: 'n2', type: 'inbox', data: {} } as WorkflowNode]));
    const a = actionOf(n);
    const m = monter();
    if (a?.kind === 'sendQuickMessage') await m.envois.sendQuickMessage(T, VISITEUR, a.body, a.buttons);
    if (a?.kind === 'sendQuestion') await m.envois.sendQuestion(T, VISITEUR, a.body, a.buttonLabel, a.rows);
    expect(montre).not.toBeNull();
    expect(montre).toEqual(m.contenu());
  });

  it.each([
    ['🔴 une donnée de la fiche, qui n’existe pas encore', noeud('quick_message', { body: 'Bonjour {{prenom}}', quickReplies: ['Oui'] })],
    ['🔴 une donnée de la fiche dans une ligne du menu', noeud('question', { body: 'Bonjour', rows: [{ title: 'Oui {{prenom}}' }] })],
    ['un fichier, dont l’adresse se signe pour un visiteur', noeud('quick_message', { body: 'La gamme', quickReplies: ['Oui'], imageUrl: IMAGE })],
    ['un texte seul : le scénario continue après lui', noeud('quick_message', { body: 'Bonjour' })],
    ['un modèle à bouton, qui se lit chez Meta', noeud('template', { templateName: 'devis', language: 'fr', templateButtons: [{ type: 'QUICK_REPLY', text: 'Oui' }] })],
    ['un formulaire', noeud('flow', { flowId: '12', body: 'Vos coordonnées' })],
    ['un bloc qui n’écrit rien', noeud('tag', { tag: 'site' })],
    ['un bloc vide', noeud('question', { body: ' ' })],
  ])('%s : rien à montrer, l’accueil du widget s’affiche', (_nom, n) => {
    expect(ouvertureAffichable(graphe(n))).toBeNull();
  });

  it('un scénario vide', () => { expect(ouvertureAffichable({ nodes: [], edges: [] })).toBeNull(); });
});

describe('ce que WhatsApp refuse est refusé au visiteur, dans les mêmes mots', () => {
  const CAS: Array<[string, Partial<DepsEnvoisDeBloc>, (e: EnvoisDeBloc, waId: string) => Promise<unknown>]> = [
    ['un message sans texte', {}, (e, w) => e.sendQuickMessage(T, w, ' ', [])],
    ['un lien incomplet', {}, (e, w) => e.sendQuickMessage(T, w, 'Voir', [], undefined, { texte: '', url: 'https://exemple.fr' })],
    ['un texte trop long avec des boutons', {}, (e, w) => e.sendQuickMessage(T, w, 'a'.repeat(1025), [{ type: 'QUICK_REPLY', text: 'Oui' }])],
    ['une question sans texte', {}, (e, w) => e.sendQuestion(T, w, '', 'Choisir', [])],
    ['un modèle introuvable', { templateVarInfo: vi.fn(async () => null) }, (e, w) => e.sendTemplate(T, w, 'devis', 'fr', [])],
    ['un modèle en validation', { templateVarInfo: vi.fn(async () => modele({}, { statut: 'PENDING' })) }, (e, w) => e.sendTemplate(T, w, 'devis', 'fr', [])],
    ['une variable sans valeur', { templateVarInfo: vi.fn(async () => modele({ body: 'Bonjour {{1}}' }, { count: 1 })) }, (e, w) => e.sendTemplate(T, w, 'devis', 'fr', [])],
    ['une variable dans une carte', { templateVarInfo: vi.fn(async () => modele({}, { carousel: { cards: [{ mediaUrl: IMAGE, body: '{{1}}' }] } })) }, (e, w) => e.sendTemplate(T, w, 'devis', 'fr', [])],
  ];
  for (const [nom, over, bloc] of CAS) {
    it(nom, async () => {
      const m = monter(over);
      const refus = await bloc(m.envois, NUMERO);
      expect(refus).toEqual(expect.any(String));
      expect(await bloc(m.envois, VISITEUR)).toBe(refus);
      expect(m.meta).toEqual([]);
      expect(m.fil).toEqual([]);
    });
  }
});

describe('ce que le site refuse de lui-même, là où Meta aurait tranché', () => {
  const refus = async (lu: TplInfo, params?: string[]) => {
    const m = monter({ templateVarInfo: vi.fn(async () => lu) });
    const r = await m.envois.sendTemplate(T, VISITEUR, 'devis', 'fr', [], params);
    expect(m.fil).toEqual([]);
    return r;
  };

  it('un modèle trouvé dans une autre langue, ou que rien ne peut envoyer', async () => {
    expect(await refus(modele({}, { langue: 'en' }))).toBe('template « devis » : introuvable chez Meta dans cette langue');
    expect(await refus(modele({}, { nonEnvoyable: 'aucune raison connue' }))).toBe('template « devis » : aucune raison connue');
  });

  it('une valeur que le scénario n’a pas donnée, dans le texte, le titre ou un lien', async () => {
    const manque = 'template « devis » : il manque la valeur d’une variable';
    expect(await refus(modele({ body: '{{1}} {{2}}' }), ['seule'])).toBe(manque);
    expect(await refus(modele({ headerText: 'Devis {{1}}' }))).toBe(manque);
    expect(await refus(modele({ buttons: [{ type: 'URL', text: 'Voir', url: 'https://exemple.fr/{{1}}' }] }))).toBe(manque);
  });

  it('un formulaire, par un bloc, un bouton de modèle ou une carte', async () => {
    const formulaire = 'le chat du site n’affiche pas encore les formulaires';
    const m = monter();
    expect(await m.envois.sendFlow(T, VISITEUR, 'flow-1', 'Remplissez', 'Ouvrir')).toBe(formulaire);
    expect(m.meta).toEqual([]);
    expect(await refus(modele({ buttons: [{ type: 'FLOW', text: 'Ouvrir' }] }))).toBe(`template « devis » : ${formulaire}`);
    const cards: OutboundCarouselCard[] = [{ mediaUrl: IMAGE, buttons: [{ type: 'FLOW', text: 'Ouvrir' }] }];
    expect(await refus(modele({ carousel: { cards } }, { carousel: { cards } }))).toBe(`template « devis » : ${formulaire}`);
  });

  it('🔴 un bouton d’appel ou un code à copier, que notre lecture rend comme une réponse rapide', async () => {
    expect(await refus(modele({ buttons: [{ type: 'QUICK_REPLY', text: 'Appeler' }], boutonsNonRelus: true })))
      .toBe('template « devis » : le chat du site n’affiche pas un de ses boutons (appel, code à copier ou catalogue)');
  });

  it('un fichier que la médiathèque ne rend pas', async () => {
    const m = monter({}, { ficheDuFichier: async () => null });
    expect(await m.envois.sendQuickMessage(T, VISITEUR, 'Nos tarifs', [], PDF)).toBe('le fichier du bloc « message rapide » n’a pas pu être préparé pour l’envoi');
    expect(m.fil).toEqual([]);
  });
});

describe('ce qu’un envoi écrit dans le fil', () => {
  it('🔴 jamais le type d’un modèle ni sa catégorie : ils font les chiffres de coût, et un message du site ne se paie pas ; son nom, si', async () => {
    const m = monter();
    await m.envois.sendTemplate(T, VISITEUR, 'devis', 'fr', []);
    expect(m.fil).toEqual([[T, VISITEUR, { body: 'Bonjour', messageId: expect.any(String), type: 'text', templateName: 'devis', origine: 'scenario', contenu: { texte: 'Bonjour' } }]]);
    expect(m.deps.inboxStore.recordOutboundByWaId).not.toHaveBeenCalled();
  });

  it('🔴 une écriture qui échoue est un envoi qui échoue, jamais un succès muet', async () => {
    const m = monter({}, { ecrire: async () => { throw new Error('base injoignable'); } });
    await expect(m.envois.sendQuickMessage(T, VISITEUR, 'Bonjour', [])).rejects.toThrow('base injoignable');
    await expect(m.envois.sendTemplate(T, VISITEUR, 'devis', 'fr', [])).rejects.toThrow('base injoignable');
  });

  it('DRY_RUN : rien ne s’écrit', async () => {
    const m = monter({ dryRun: true });
    expect(await m.envois.sendTemplate(T, VISITEUR, 'devis', 'fr', [])).toBeUndefined();
    expect(await m.envois.sendQuickMessage(T, VISITEUR, 'Bonjour', [])).toBeUndefined();
    expect(await m.envois.sendQuestion(T, VISITEUR, 'Oui ?', 'Choisir', [{ title: 'A' }])).toBeUndefined();
    expect(await m.envois.sendFlow(T, VISITEUR, 'flow-1', 'Remplissez', 'Ouvrir')).toBeUndefined();
    expect(m.fil).toEqual([]);
  });
});

/** Le VRAI câblage, comme `tests/workflow-envois-bloc.test.ts` : ses dépôts sont faux, l'aiguillage est le sien. */
function cablage(opts: { dryRun?: boolean; application?: EnvoiApplication } = {}) {
  const fil: Array<[string, string, Ligne]> = [];
  const clientForTenant = vi.fn(async () => { throw new Error('aucun client Meta attendu pour un visiteur'); });
  const inerte = {} as never;
  const runtime = buildWorkflowRuntime({
    pool: { query: async () => ({ rows: [], rowCount: 0 }) } as never,
    queue: { enqueue: async () => {} }, dryRun: opts.dryRun ?? false,
    repo: { getTenantWabaId: async () => null } as never,
    contactStore: { getResolvableByPhone: async () => null } as never,
    inboxStore: { recordOutboundByWaId: async (t: string, w: string, m: Ligne) => { fil.push([t, w, m]); } } as never,
    settingsStore: inerte, workflowStore: inerte, metaCredentials: inerte,
    metaFactory: { clientForTenant } as never,
    rcsProvider: 'fake', emailTemplates: inerte, emailResolver: inerte,
    // Aucun numéro relié : un visiteur n'en a pas besoin.
    numeroDeLEspace: async () => null, runStore: inerte, fil: inerte,
    offres: offresToutOuvert, prevenirEquipe: async () => {},
    application: opts.application ?? filiereApiSeule,
    magasinObjets: null, connecteurHubspot: null,
  });
  return { deps: Reflect.get(runtime.executor, 'deps') as WorkflowExecutorDeps, envoyerTexteAgent: runtime.envoyerTexteAgent, fil, clientForTenant };
}

describe('le vrai câblage', () => {
  it('🔴 un bloc écrit au visiteur sans numéro relié ni appel à Meta', async () => {
    const c = cablage();
    expect(await c.deps.sendQuickMessage(T, VISITEUR, 'Bonjour', [])).toEqual({ messageId: expect.stringMatching(/^site:/) });
    expect(c.fil).toEqual([[T, VISITEUR, expect.objectContaining({ body: 'Bonjour', contenu: { texte: 'Bonjour' } })]]);
    expect(c.clientForTenant).not.toHaveBeenCalled();
    expect(await c.deps.sendQuickMessage(T, NUMERO, 'Bonjour', [])).toBe('aucun numéro WhatsApp rattaché à ce workspace');
  });

  it('🔴 un agent IA répond au visiteur, même dans un espace relié par l’application WhatsApp Business', async () => {
    const c = cablage({ application: { ...filiereApiSeule, filiere: async () => 'application' } });
    expect(await c.envoyerTexteAgent(T, VISITEUR, 'Oui, nous livrons.')).toBeUndefined();
    expect(c.fil).toEqual([[T, VISITEUR, { body: 'Oui, nous livrons.', messageId: expect.stringMatching(/^site:/), type: 'text', origine: 'ia', contenu: { texte: 'Oui, nous livrons.' } }]]);
    const sec = cablage({ dryRun: true });
    await sec.envoyerTexteAgent(T, VISITEUR, 'Oui.');
    expect(sec.fil).toEqual([]);
  });
});
