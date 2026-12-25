import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from 'vitest';
import { creerEnvoisDeBloc, documentDuDestinataire, type ClientDesEnvois, type DepsEnvoisDeBloc, type EnvoisDeBloc, type TplInfo } from '../src/workflow/envois-bloc';
import { buildWorkflowRuntime } from '../src/workflow/wiring';
import type { SendRefusal, WorkflowExecutorDeps } from '../src/workflow/executor';
import { problemeLienBouton, type LienBouton } from '../src/workflow/engine';
import { fabriquerJeton } from '../src/links/jeton-contact';
import type { LienTrace } from '../src/links/tracked-links.pg';
import { SUFFIXE_ANONYME } from '../src/campaign/engine';
import type { TemplateSummary } from '../src/meta/templates';
import type { OutboundCarouselCard } from '../src/meta/template-components';
import { LimiteOffreError } from '../src/offres/refus';
import { offresToutOuvert, filiereApiSeule } from './gardes';

/**
 * LES QUATRE ENVOIS D'UN BLOC DE SCÉNARIO, EXÉCUTÉS (`src/workflow/envois-bloc.ts`).
 *
 * Le vrai module tourne contre un faux client Meta qui note chaque appel, et de faux dépôts. Chaque branche est
 * jouée : ce qui part chez Meta (méthode et arguments exacts), ce qui est refusé (la chaîne exacte), ce qui est
 * journalisé dans le fil. Les derniers cas montent le VRAI câblage (`buildWorkflowRuntime`) et appellent les
 * dépendances qu'il a données à l'exécuteur.
 *
 * 🔴 DEUX DÉFAUTS QUE LE COMPILATEUR NE VOIT PAS, et que seule l'exécution attrape. La catégorie d'un template
 * envoyé par un scénario : `logTemplateSent` reçoit son contexte dans un objet FACULTATIF, et retirer l'argument
 * aux deux points d'appel passait le typecheck et toute la suite (mesuré le 2026-09-07). Un envoi sans catégorie
 * remonte en volume mais ne produit aucun coût : vécu chez le tenant Demo, 22 envois de scénario invisibles du
 * coût estimé. Et le bouton de lien d'un message rapide : `lien` est le SIXIÈME paramètre d'un contrat qui les
 * déclare facultatifs à partir du cinquième, et une flèche qui n'en déclare que cinq compile en avalant le lien.
 */

const T = 't1';
const W = '33600000001';
const NOM = 'bienvenue';
const LANGUE = 'fr';
const MESSAGE_ID = 'wamid.1';
const SANS_NUMERO = 'aucun numéro WhatsApp rattaché à ce workspace';

/** Un appel au client Meta : la méthode, puis ses arguments. */
type Appel = [string, ...unknown[]];

/** Un faux client Meta : chaque envoi est noté et réussit. */
function fauxClient(appels: Appel[]): ClientDesEnvois {
  const noter = (methode: string) => async (...args: unknown[]) => { appels.push([methode, ...args]); return { messageId: MESSAGE_ID }; };
  return {
    sendTemplate: noter('sendTemplate'),
    sendMarketing: noter('sendMarketing'),
    sendCtaUrl: noter('sendCtaUrl'),
    sendInteractive: noter('sendInteractive'),
    sendMedia: noter('sendMedia'),
    sendText: noter('sendText'),
    sendList: noter('sendList'),
    sendFlowMessage: noter('sendFlowMessage'),
    signalerSaisie: async (messageId: string) => { appels.push(['signalerSaisie', messageId]); },
  };
}

/** La lecture d'un template sans variable ni visuel, catégorie `utility`. */
const LECTURE: TplInfo = { count: 0, statut: 'APPROVED', langue: LANGUE, category: 'utility', nonEnvoyable: null };

/** Le module, monté sur des faux qui réussissent tous ; chaque cas remplace ce qu'il regarde. */
function monter(over: Partial<DepsEnvoisDeBloc> = {}) {
  const appels: Appel[] = [];
  const journal: unknown[][] = [];
  const deps: DepsEnvoisDeBloc = {
    dryRun: false,
    clientWhatsApp: vi.fn(async () => fauxClient(appels)),
    templateVarInfo: vi.fn(async () => LECTURE),
    prepareCarouselMedia: vi.fn(async (_t: string, cartes: OutboundCarouselCard[]) => cartes.map((c) => ({ ...c, mediaId: 'media-carte' }))),
    prepareHeaderMedia: vi.fn(async () => 'media-entete'),
    prepareFichierDuBloc: vi.fn(async () => ({ mediaId: 'media-entete', type: 'image' as const, nom: null })),
    preparerDocumentDuContact: vi.fn(async () => ({ mediaId: 'media-du-contact', nom: 'Madame CORNU SOPHIE-MUTAC.pdf' })),
    recopierDocument: vi.fn(async () => ({ code: 'doc_recopie' })),
    trackedLinks: { listByTemplates: vi.fn(async () => []), jetonPourE164: vi.fn(async () => 'jeton-abc') },
    hintStore: { get: vi.fn(async () => []) },
    contactStore: { getResolvableByPhone: vi.fn(async () => null) },
    varsDuContact: vi.fn(async () => ({})),
    inboxStore: { recordOutboundByWaId: vi.fn(async (...a: unknown[]) => { journal.push(a); }) },
    ecranDEntree: vi.fn(async () => 'FORM'),
    formulaireChezMeta: vi.fn(async () => ({ id: '7777777777777777' })),
    marquerLienDeBouton: vi.fn(async (_t: string, _w: string, url: string) => url),
    tracerLienDeBouton: vi.fn(async (_t: string, _w: string, url: string) => url),
    ...over,
  };
  return { envois: creerEnvoisDeBloc(deps), deps, appels, journal };
}

/** Ce que la ligne du fil porte (troisième argument de `recordOutboundByWaId`). */
const ligneDuFil = (journal: unknown[][], i = 0): unknown => journal[i]?.[2];

let erreurs: MockInstance<typeof console.error>;
beforeEach(() => { erreurs = vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

/**
 * Ce que les quatre envois ont en commun : DRY_RUN, l'espace sans numéro, le journal, l'identifiant remonté.
 * `sendTemplate` passe ici par la branche des indications (aucune variable déjà résolue).
 */
const QUATRE: Array<{ nom: keyof EnvoisDeBloc; envoyer: (e: EnvoisDeBloc) => Promise<SendRefusal>; qui: string; quoi: string; ligne: Record<string, unknown> }> = [
  {
    nom: 'sendTemplate', envoyer: (e) => e.sendTemplate(T, W, NOM, LANGUE, []),
    qui: 'workflow sendTemplate', quoi: `template « ${NOM} » non envoyé`,
    ligne: { body: `Template « ${NOM} »`, messageId: MESSAGE_ID, type: 'template', templateName: NOM, origine: 'scenario', templateCategory: 'utility' },
  },
  {
    nom: 'sendQuickMessage', envoyer: (e) => e.sendQuickMessage(T, W, 'Bonjour', []),
    qui: 'workflow sendQuickMessage', quoi: `message rapide non envoyé à ${W}`,
    ligne: { body: 'Bonjour', messageId: MESSAGE_ID, type: 'text', origine: 'scenario' },
  },
  {
    nom: 'sendQuestion', envoyer: (e) => e.sendQuestion(T, W, 'Votre choix ?', 'Choisir', [{ title: 'A' }]),
    qui: 'workflow sendQuestion', quoi: `question non envoyée à ${W}`,
    ligne: { body: 'Votre choix ?', messageId: MESSAGE_ID, type: 'text', origine: 'scenario' },
  },
  {
    nom: 'sendFlow', envoyer: (e) => e.sendFlow(T, W, 'flow-1', 'Remplissez le formulaire', 'Ouvrir'),
    qui: 'workflow sendFlow', quoi: `formulaire non envoyé à ${W}`,
    ligne: { body: 'Remplissez le formulaire', messageId: MESSAGE_ID, type: 'text', origine: 'scenario' },
  },
];

describe('les quatre envois', () => {
  for (const { nom, envoyer, qui, quoi, ligne } of QUATRE) {
    describe(nom, () => {
      it('DRY_RUN : rien ne part, rien n’est lu, rien n’est journalisé', async () => {
        const { envois, deps, appels, journal } = monter({ dryRun: true });
        expect(await envoyer(envois)).toBeUndefined();
        expect(deps.clientWhatsApp).not.toHaveBeenCalled();
        expect(deps.templateVarInfo).not.toHaveBeenCalled();
        expect(deps.trackedLinks.listByTemplates).not.toHaveBeenCalled();
        expect(deps.varsDuContact).not.toHaveBeenCalled();
        expect(appels).toEqual([]);
        expect(journal).toEqual([]);
      });

      it('aucun numéro rattaché : le refus du client remonte, sans appel à Meta', async () => {
        const { envois, deps, appels, journal } = monter({ clientWhatsApp: vi.fn(async () => SANS_NUMERO) });
        expect(await envoyer(envois)).toBe(SANS_NUMERO);
        // Ce que le câblage écrit dans son journal d'erreur nomme le bloc et ce qui n'est pas parti.
        expect(deps.clientWhatsApp).toHaveBeenCalledWith(T, qui, quoi);
        expect(appels).toEqual([]);
        expect(journal).toEqual([]);
      });

      it('le journal du fil porte l’origine `scenario`', async () => {
        const { envois, journal } = monter();
        await envoyer(envois);
        expect(journal).toEqual([[T, W, ligne]]);
      });

      it('un journal qui lève ne fait pas échouer un envoi parti', async () => {
        const { envois, appels } = monter({ inboxStore: { recordOutboundByWaId: vi.fn(async () => { throw new Error('base indisponible'); }) } });
        expect(await envoyer(envois)).toEqual({ messageId: MESSAGE_ID });
        expect(appels).toHaveLength(1);
      });

      it('l’identifiant du message rendu par Meta remonte', async () => {
        const { envois } = monter();
        expect(await envoyer(envois)).toEqual({ messageId: MESSAGE_ID });
      });
    });
  }
});

/** Les deux branches de `sendTemplate` : variables déjà résolues (`[]` compris), ou résolues par les indications. */
const BRANCHES: Array<{ branche: string; params: string[] | undefined }> = [
  { branche: 'variables déjà résolues', params: [] },
  { branche: 'indications', params: undefined },
];

/**
 * LA LIMITE DES MODÈLES DU MOIS (lot 6, tâche 4) : la fabrique lève `LimiteOffreError` avant tout appel à Meta. Le bloc
 * « modèle » d'un scénario (et donc d'une automation) s'arrête alors avant effet, avec la raison, comme pour un template
 * introuvable : un refus rendu, jamais une exception qui ferait passer le parcours pour une panne.
 */
describe('sendTemplate : la limite des modèles du mois atteinte', () => {
  let erreurs: MockInstance;
  beforeEach(() => { erreurs = vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { erreurs.mockRestore(); });

  for (const [branche, variables] of [['variables déjà résolues', [] as string[]], ['indications', undefined]] as const) {
    it(`🔴 branche ${branche} : le refus nomme la limite, rien n’est journalisé dans le fil`, async () => {
      const client: ClientDesEnvois = { ...fauxClient([]), sendTemplate: async () => { throw new LimiteOffreError(T, 'envoisModelesMois', 1000); } };
      const { envois, journal } = monter({ clientWhatsApp: vi.fn(async () => client) });
      const r = await envois.sendTemplate(T, W, NOM, LANGUE, [], variables);
      expect(r).toBe(`template « ${NOM} » : ${new LimiteOffreError(T, 'envoisModelesMois', 1000).message}`);
      expect(journal).toEqual([]);
      expect(erreurs).toHaveBeenCalled();
    });
  }

  it('une autre erreur de Meta remonte telle quelle : seule la limite devient un refus', async () => {
    const client: ClientDesEnvois = { ...fauxClient([]), sendTemplate: async () => { throw new Error('panne réseau'); } };
    const { envois } = monter({ clientWhatsApp: vi.fn(async () => client) });
    await expect(envois.sendTemplate(T, W, NOM, LANGUE, [], [])).rejects.toThrow('panne réseau');
  });
});

/**
 * LA MARKETING MESSAGES API (plan du 2026-10-14) : un modèle dont la catégorie LUE chez Meta est marketing part par
 * `sendMarketing`, qui prend `/marketing_messages` quand `META_MM_LITE` est allumé ; tout le reste par `sendTemplate`,
 * que la MM API refuserait (134100). Chaque branche lit sa propre catégorie.
 */
describe('sendTemplate : la catégorie lue choisit sendMarketing ou sendTemplate', () => {
  for (const { branche, params } of BRANCHES) {
    it(`🔴 branche ${branche} : marketing -> sendMarketing, même destinataire, même modèle, et le fil garde sa catégorie`, async () => {
      const { envois, appels, journal } = monter({ templateVarInfo: vi.fn(async () => ({ ...LECTURE, category: 'marketing' })) });
      expect(await envois.sendTemplate(T, W, NOM, LANGUE, [], params)).toEqual({ messageId: MESSAGE_ID });
      expect(appels).toEqual([['sendMarketing', { to: W, template: { name: NOM, language: LANGUE } }]]);
      expect(ligneDuFil(journal)).toMatchObject({ templateCategory: 'marketing', messageId: MESSAGE_ID });
    });

    it(`branche ${branche} : utility -> sendTemplate`, async () => {
      const { envois, appels } = monter();
      await envois.sendTemplate(T, W, NOM, LANGUE, [], params);
      expect(appels).toEqual([['sendTemplate', W, { name: NOM, language: LANGUE }]]);
    });

    it(`🔴 branche ${branche} : la limite des modèles du mois vaut aussi pour un modèle marketing`, async () => {
      const erreurs = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const client: ClientDesEnvois = { ...fauxClient([]), sendMarketing: async () => { throw new LimiteOffreError(T, 'envoisModelesMois', 1000); } };
        const { envois, journal } = monter({ clientWhatsApp: vi.fn(async () => client), templateVarInfo: vi.fn(async () => ({ ...LECTURE, category: 'marketing' })) });
        expect(await envois.sendTemplate(T, W, NOM, LANGUE, [], params)).toBe(`template « ${NOM} » : ${new LimiteOffreError(T, 'envoisModelesMois', 1000).message}`);
        expect(journal).toEqual([]);
      } finally {
        erreurs.mockRestore();
      }
    });
  }

  it('un destinataire BSUID part en `recipient`, comme dans une campagne', async () => {
    const { envois, appels } = monter({ templateVarInfo: vi.fn(async () => ({ ...LECTURE, category: 'marketing' })) });
    await envois.sendTemplate(T, 'US.13491208655302741918', NOM, LANGUE, [], []);
    expect(appels).toEqual([['sendMarketing', { recipient: 'US.13491208655302741918', template: { name: NOM, language: LANGUE } }]]);
  });

  it('une lecture en échec part par sendTemplate : sans catégorie lue, jamais la MM API', async () => {
    const { envois, appels } = monter({ templateVarInfo: vi.fn(async () => { throw new Error('réseau'); }) });
    await envois.sendTemplate(T, W, NOM, LANGUE, [], []);
    expect(appels.map((a) => a[0])).toEqual(['sendTemplate']);
  });
});

describe('sendTemplate, branche « variables déjà résolues » (campagne de scénario)', () => {
  it('construit les composants avec les valeurs reçues, sans lire les indications ni la fiche', async () => {
    const { envois, deps, appels } = monter({ templateVarInfo: vi.fn(async () => ({ ...LECTURE, count: 1 })) });
    const r = await envois.sendTemplate(T, W, NOM, LANGUE, [{ type: 'QUICK_REPLY', text: 'Oui' }, { type: 'URL', text: 'Voir' }], ['Camille']);
    expect(r).toEqual({ messageId: MESSAGE_ID });
    expect(appels).toEqual([['sendTemplate', W, { name: NOM, language: LANGUE, components: [
      { type: 'body', parameters: [{ type: 'text', text: 'Camille' }] },
      { type: 'button', sub_type: 'quick_reply', index: '0', parameters: [{ type: 'payload', payload: 'btn:0' }] },
    ] }]]);
    expect(deps.templateVarInfo).toHaveBeenCalledWith(T, NOM, LANGUE);
    expect(deps.hintStore.get).not.toHaveBeenCalled();
    expect(deps.contactStore.getResolvableByPhone).not.toHaveBeenCalled();
  });

  it('sans variable ni bouton, part sans `components`', async () => {
    const { envois, appels } = monter();
    await envois.sendTemplate(T, W, NOM, LANGUE, [], []);
    expect(appels).toEqual([['sendTemplate', W, { name: NOM, language: LANGUE }]]);
  });

  it('🔴 journalise la catégorie de SA lecture du template', async () => {
    const { envois, journal } = monter({ templateVarInfo: vi.fn(async () => ({ ...LECTURE, category: 'marketing' })) });
    await envois.sendTemplate(T, W, NOM, LANGUE, [], []);
    expect(ligneDuFil(journal)).toMatchObject({ templateCategory: 'marketing', origine: 'scenario', messageId: MESSAGE_ID });
  });

  it('🔴 les deux branches gardent dans le fil ce que le contact a lu, jamais son lien (plan du 2026-12-24)', async () => {
    const affichage = { body: 'Bonjour {{1}}', footer: 'À bientôt', buttons: [{ type: 'URL' as const, text: 'Voir', url: 'https://x.fr/r/a/{{1}}' }] };
    const lu = { ...LECTURE, count: 1, affichage };
    const suivi: LienTrace = { templateName: NOM, templateLanguage: LANGUE, cardIndex: null, buttonIndex: 0, code: 'a', destination: 'https://x.fr', avecJeton: true };
    const trackedLinks = { listByTemplates: vi.fn(async () => [suivi]), jetonPourE164: vi.fn(async () => 'jeton-abc') };
    const attendu = { texte: 'Bonjour Camille', pied: 'À bientôt', boutons: ['Voir'] };

    const resolues = monter({ templateVarInfo: vi.fn(async () => lu), trackedLinks });
    await resolues.envois.sendTemplate(T, W, NOM, LANGUE, [], ['Camille']);
    expect(ligneDuFil(resolues.journal)).toMatchObject({ body: `Template « ${NOM} »`, contenu: attendu });

    const indications = monter({
      templateVarInfo: vi.fn(async () => lu), trackedLinks,
      hintStore: { get: vi.fn(async () => [{ position: 1, source: { type: 'field' as const, key: 'prenom' } }]) },
      contactStore: { getResolvableByPhone: vi.fn(async () => ({ phone_e164: '+33600000001', bsuid: null, profile_name: null, fields: { prenom: 'Camille' } })) },
    });
    await indications.envois.sendTemplate(T, W, NOM, LANGUE, []);
    expect(ligneDuFil(indications.journal)).toMatchObject({ contenu: attendu });

    // Une lecture retombée sur une autre langue : le fil garde le nom seul.
    const autre = monter({ templateVarInfo: vi.fn(async () => ({ ...lu, langue: 'en' })) });
    await autre.envois.sendTemplate(T, W, NOM, LANGUE, [], ['Camille']);
    expect(ligneDuFil(autre.journal)).not.toHaveProperty('contenu');
  });

  it('une lecture en échec part quand même, sans visuel et sans catégorie (jamais une catégorie inventée)', async () => {
    for (const lecture of [vi.fn(async () => { throw new Error('réseau'); }), vi.fn(async () => null)]) {
      const { envois, appels, journal } = monter({ templateVarInfo: lecture });
      expect(await envois.sendTemplate(T, W, NOM, LANGUE, [], ['Camille'])).toEqual({ messageId: MESSAGE_ID });
      expect(appels).toEqual([['sendTemplate', W, { name: NOM, language: LANGUE, components: [{ type: 'body', parameters: [{ type: 'text', text: 'Camille' }] }] }]]);
      expect(ligneDuFil(journal)).toEqual({ body: `Template « ${NOM} »`, messageId: MESSAGE_ID, type: 'template', templateName: NOM, origine: 'scenario' });
    }
  });

  it('un en-tête média préparé part dans les composants', async () => {
    const { envois, deps, appels } = monter({ templateVarInfo: vi.fn(async () => ({ ...LECTURE, headerFormat: 'IMAGE' as const, headerMediaUrl: 'https://cdn.meta/x.jpg' })) });
    await envois.sendTemplate(T, W, NOM, LANGUE, [], []);
    expect(deps.prepareHeaderMedia).toHaveBeenCalledWith(T, 'https://cdn.meta/x.jpg');
    expect(appels).toEqual([['sendTemplate', W, { name: NOM, language: LANGUE, components: [
      { type: 'header', parameters: [{ type: 'image', image: { id: 'media-entete' } }] },
    ] }]]);
  });

  describe('l’en-tête DOCUMENT tiré de la fiche (plan du 2026-11-12, lot B2)', () => {
    const DOC = { ...LECTURE, headerFormat: 'DOCUMENT' as const, headerMediaUrl: 'https://cdn.meta/devis-temoin.pdf' };
    const SOURCE = [{ position: 0, source: { type: 'field' as const, key: 'hs_calc_document' } }];
    const fiche = (code: string | undefined) => vi.fn(async () => ({ phone_e164: '+33600000001', bsuid: null, profile_name: null, fields: (code === undefined ? {} : { hs_calc_document: code }) as Record<string, unknown> }));

    it('🔴 les deux branches : le document de CE contact part, à son nom, JAMAIS le fichier d’exemple du modèle', async () => {
      for (const explicites of [[], undefined] as const) {
        const { envois, deps, appels } = monter({ templateVarInfo: vi.fn(async () => DOC), hintStore: { get: vi.fn(async () => SOURCE) }, contactStore: { getResolvableByPhone: fiche('doc_abc') } });
        await envois.sendTemplate(T, W, NOM, LANGUE, [], explicites === undefined ? undefined : [...explicites]);
        expect(deps.preparerDocumentDuContact).toHaveBeenCalledWith(T, W, 'doc_abc');
        expect(deps.prepareHeaderMedia).not.toHaveBeenCalled();
        expect(appels).toEqual([['sendTemplate', W, { name: NOM, language: LANGUE, components: [
          { type: 'header', parameters: [{ type: 'document', document: { id: 'media-du-contact', filename: 'Madame CORNU SOPHIE-MUTAC.pdf' } }] },
        ] }]]);
      }
    });

    it('🔴 fiche sans document, ou document introuvable : refus nommé, rien ne part, et jamais le fichier du modèle', async () => {
      const sans = monter({ templateVarInfo: vi.fn(async () => DOC), hintStore: { get: vi.fn(async () => SOURCE) }, contactStore: { getResolvableByPhone: fiche(undefined) } });
      expect(await sans.envois.sendTemplate(T, W, NOM, LANGUE, [], [])).toBe(`template « ${NOM} » : ce contact n'a pas de document pour l'en-tête (champ « hs_calc_document »)`);
      expect(sans.appels).toEqual([]);
      expect(sans.deps.prepareHeaderMedia).not.toHaveBeenCalled();
      const efface = monter({
        templateVarInfo: vi.fn(async () => DOC), hintStore: { get: vi.fn(async () => SOURCE) }, contactStore: { getResolvableByPhone: fiche('doc_parti') },
        preparerDocumentDuContact: vi.fn(async () => null),
      });
      expect(await efface.envois.sendTemplate(T, W, NOM, LANGUE, [], [])).toBe(`template « ${NOM} » : le document de ce contact (champ « hs_calc_document ») est introuvable ou effacé`);
      expect(efface.appels).toEqual([]);
      expect(efface.deps.prepareHeaderMedia).not.toHaveBeenCalled();
    });

    it('🔴 la fiche porte l’ADRESSE d’un PDF : recopié pour ce contact, puis envoyé, dans les deux branches ; jamais par le cache d’un bloc', async () => {
      const ADRESSE = 'https://api.messagingme.app/m/0123456789abcdefghjkmnpqrs.pdf';
      for (const explicites of [[], undefined] as const) {
        const { envois, deps, appels } = monter({ templateVarInfo: vi.fn(async () => DOC), hintStore: { get: vi.fn(async () => SOURCE) }, contactStore: { getResolvableByPhone: fiche(` ${ADRESSE} `) } });
        await envois.sendTemplate(T, W, NOM, LANGUE, [], explicites === undefined ? undefined : [...explicites]);
        expect(deps.recopierDocument).toHaveBeenCalledWith(T, W, ADRESSE);
        expect(deps.preparerDocumentDuContact).toHaveBeenCalledWith(T, W, 'doc_recopie');
        expect(deps.prepareFichierDuBloc).not.toHaveBeenCalled();
        expect(deps.prepareHeaderMedia).not.toHaveBeenCalled();
        expect(appels).toHaveLength(1);
        expect(JSON.stringify(appels)).toContain('media-du-contact');
      }
      // Le code d'une copie de HubSpot, lui, ne se recopie pas.
      const code = monter({ templateVarInfo: vi.fn(async () => DOC), hintStore: { get: vi.fn(async () => SOURCE) }, contactStore: { getResolvableByPhone: fiche('doc_abc') } });
      await code.envois.sendTemplate(T, W, NOM, LANGUE, [], []);
      expect(code.deps.recopierDocument).not.toHaveBeenCalled();
    });

    it('🔴 un PDF de la fiche qui ne se lit pas : refus nommé avec son motif, rien ne part, et jamais le fichier du modèle', async () => {
      const { envois, deps, appels } = monter({
        templateVarInfo: vi.fn(async () => DOC), hintStore: { get: vi.fn(async () => SOURCE) }, contactStore: { getResolvableByPhone: fiche('https://devis.exemple.fr/42.pdf') },
        recopierDocument: vi.fn(async () => ({ refus: 'le serveur du fichier a répondu HTTP 404' })),
      });
      expect(await envois.sendTemplate(T, W, NOM, LANGUE, [], []))
        .toBe(`template « ${NOM} » : le document de ce contact (champ « hs_calc_document ») n’a pas pu être lu : le serveur du fichier a répondu HTTP 404`);
      expect(appels).toEqual([]);
      expect(deps.preparerDocumentDuContact).not.toHaveBeenCalled();
      expect(deps.prepareHeaderMedia).not.toHaveBeenCalled();
    });

    it('🔴 un modèle marqué « document par destinataire » par l’API (plan du 2026-12-18) : refus nommé dans les deux branches, rien ne part, et jamais le fichier du modèle', async () => {
      // La marque de l'API n'est pas un champ de fiche : `champDEntete` rend null, et sans cette garde le bloc retombait
      // sur le fichier d'exemple du modèle (un bon de réservation témoin, envoyé au contact).
      const MARQUE_API = [{ position: 0, source: { type: 'variable' as const, key: 'document' } }];
      for (const explicites of [[], undefined] as const) {
        const { envois, deps, appels } = monter({ templateVarInfo: vi.fn(async () => DOC), hintStore: { get: vi.fn(async () => MARQUE_API) }, contactStore: { getResolvableByPhone: fiche('doc_abc') } });
        expect(await envois.sendTemplate(T, W, NOM, LANGUE, [], explicites === undefined ? undefined : [...explicites]))
          .toBe(`template « ${NOM} » : ce modèle attend un document propre à chaque destinataire, donné par l’API (recipients[0].document) : un scénario n’en a pas à lui donner`);
        expect(appels).toEqual([]);
        expect(deps.prepareHeaderMedia).not.toHaveBeenCalled();
        expect(deps.preparerDocumentDuContact).not.toHaveBeenCalled();
      }
    });

    it('sans source d’en-tête, ou pour une image : le fichier du modèle part comme avant', async () => {
      const sansSource = monter({ templateVarInfo: vi.fn(async () => DOC) });
      await sansSource.envois.sendTemplate(T, W, NOM, LANGUE, [], []);
      expect(sansSource.deps.prepareHeaderMedia).toHaveBeenCalledWith(T, 'https://cdn.meta/devis-temoin.pdf');
      expect(sansSource.deps.preparerDocumentDuContact).not.toHaveBeenCalled();
      const image = monter({ templateVarInfo: vi.fn(async () => ({ ...LECTURE, headerFormat: 'IMAGE' as const, headerMediaUrl: 'https://cdn.meta/x.jpg' })), hintStore: { get: vi.fn(async () => SOURCE) } });
      await image.envois.sendTemplate(T, W, NOM, LANGUE, [], []);
      expect(image.deps.preparerDocumentDuContact).not.toHaveBeenCalled();
    });
  });

  it('🔴 le PDF d’un destinataire de campagne : une adresse se prépare comme le fichier d’un bloc, un code reste le document du contact', async () => {
    const prepareFichierDuBloc = vi.fn(async () => ({ mediaId: 'media-du-bloc', type: 'document' as const, nom: 'Proposition' }));
    const preparerDocumentDuContact = vi.fn(async () => ({ mediaId: 'media-du-contact', nom: 'Devis.pdf' }));
    const lire = documentDuDestinataire({ prepareFichierDuBloc, preparerDocumentDuContact });
    expect(await lire(T, W, 'https://fichiers.exemple.fr/m/abc.pdf')).toEqual({ mediaId: 'media-du-bloc', nom: 'Proposition.pdf' });
    expect(preparerDocumentDuContact).not.toHaveBeenCalled();
    expect(await lire(T, W, 'doc_abc')).toEqual({ mediaId: 'media-du-contact', nom: 'Devis.pdf' });
    expect(prepareFichierDuBloc).toHaveBeenCalledTimes(1);
    // Non préparé, ou pas un PDF : null, le destinataire échoue avec sa raison, jamais le fichier du template.
    expect(await documentDuDestinataire({ prepareFichierDuBloc: async () => null, preparerDocumentDuContact })(T, W, 'https://x.fr/a.pdf')).toBeNull();
    expect(await documentDuDestinataire({ prepareFichierDuBloc: async () => ({ mediaId: 'm', type: 'image', nom: null }), preparerDocumentDuContact })(T, W, 'https://x.fr/a.png')).toBeNull();
  });

  describe('le PDF d’en-tête choisi dans le bloc (plan du 2026-12-21)', () => {
    const DOC = { ...LECTURE, headerFormat: 'DOCUMENT' as const, headerMediaUrl: 'https://cdn.meta/exemple.pdf' };
    const PDF_DU_BLOC = 'https://api.messagingme.app/m/abc123.pdf';
    const pdf = (nom: string | null) => vi.fn(async () => ({ mediaId: 'media-du-bloc', type: 'document' as const, nom }));
    /** Les deux branches de `sendTemplate`, le PDF du bloc en dernier argument. */
    const envoyer = (envois: EnvoisDeBloc, explicites: string[] | undefined, document: string | undefined) =>
      envois.sendTemplate(T, W, NOM, LANGUE, [], explicites, undefined, undefined, document);

    it('🔴 les deux branches : le PDF du bloc part, à son nom, à la place du fichier du template', async () => {
      for (const explicites of [[], undefined]) {
        const { envois, deps, appels } = monter({ templateVarInfo: vi.fn(async () => DOC), prepareFichierDuBloc: pdf('Proposition MSH') });
        await envoyer(envois, explicites, PDF_DU_BLOC);
        expect(deps.prepareFichierDuBloc).toHaveBeenCalledWith(T, PDF_DU_BLOC);
        expect(deps.prepareHeaderMedia).not.toHaveBeenCalled();
        expect(appels).toEqual([['sendTemplate', W, { name: NOM, language: LANGUE, components: [
          { type: 'header', parameters: [{ type: 'document', document: { id: 'media-du-bloc', filename: 'Proposition MSH.pdf' } }] },
        ] }]]);
      }
    });

    it('🔴 un PDF non préparé, ou un fichier qui n’est pas un PDF : refus nommé, rien ne part, et jamais le fichier du template', async () => {
      for (const explicites of [[], undefined]) {
        const absent = monter({ templateVarInfo: vi.fn(async () => DOC), prepareFichierDuBloc: vi.fn(async () => null) });
        expect(await envoyer(absent.envois, explicites, PDF_DU_BLOC))
          .toBe(`template « ${NOM} » : le PDF choisi dans le bloc n’a pas pu être préparé pour l’envoi (introuvable dans la médiathèque, ou illisible)`);
        expect(absent.appels).toEqual([]);
        expect(absent.deps.prepareHeaderMedia).not.toHaveBeenCalled();
        const image = monter({ templateVarInfo: vi.fn(async () => DOC), prepareFichierDuBloc: vi.fn(async () => ({ mediaId: 'm', type: 'image' as const, nom: null })) });
        expect(await envoyer(image.envois, explicites, 'https://api.messagingme.app/m/abc123.png'))
          .toBe(`template « ${NOM} » : le fichier choisi dans le bloc n’est pas un PDF : l’en-tête de ce template attend un document`);
        expect(image.appels).toEqual([]);
        expect(image.deps.prepareHeaderMedia).not.toHaveBeenCalled();
      }
    });

    it('🔴 le template relié à la fiche garde le PDF de chaque contact, et celui marqué par l’API reste refusé : le bloc n’y change rien', async () => {
      const fiche = vi.fn(async () => ({ phone_e164: '+33600000001', bsuid: null, profile_name: null, fields: { hs_calc_document: 'doc_abc' } as Record<string, unknown> }));
      const parFiche = monter({
        templateVarInfo: vi.fn(async () => DOC), prepareFichierDuBloc: pdf('Proposition MSH'),
        hintStore: { get: vi.fn(async () => [{ position: 0, source: { type: 'field' as const, key: 'hs_calc_document' } }]) }, contactStore: { getResolvableByPhone: fiche },
      });
      await envoyer(parFiche.envois, [], PDF_DU_BLOC);
      expect(parFiche.deps.prepareFichierDuBloc).not.toHaveBeenCalled();
      expect(parFiche.deps.preparerDocumentDuContact).toHaveBeenCalledWith(T, W, 'doc_abc');
      const parApi = monter({
        templateVarInfo: vi.fn(async () => DOC), prepareFichierDuBloc: pdf('Proposition MSH'),
        hintStore: { get: vi.fn(async () => [{ position: 0, source: { type: 'variable' as const, key: 'document' } }]) },
      });
      expect(await envoyer(parApi.envois, [], PDF_DU_BLOC))
        .toBe(`template « ${NOM} » : ce modèle attend un document propre à chaque destinataire, donné par l’API (recipients[0].document) : un scénario n’en a pas à lui donner`);
      expect(parApi.appels).toEqual([]);
      expect(parApi.deps.prepareFichierDuBloc).not.toHaveBeenCalled();
    });

    it('sans PDF au bloc, ou pour un template sans en-tête Document : rien ne change', async () => {
      for (const vide of [undefined, '', '   ']) {
        const sans = monter({ templateVarInfo: vi.fn(async () => DOC) });
        await envoyer(sans.envois, [], vide);
        expect(sans.deps.prepareFichierDuBloc).not.toHaveBeenCalled();
        expect(sans.deps.prepareHeaderMedia).toHaveBeenCalledWith(T, 'https://cdn.meta/exemple.pdf');
      }
      const image = monter({ templateVarInfo: vi.fn(async () => ({ ...LECTURE, headerFormat: 'IMAGE' as const, headerMediaUrl: 'https://cdn.meta/x.jpg' })) });
      await envoyer(image.envois, [], PDF_DU_BLOC);
      expect(image.deps.prepareFichierDuBloc).not.toHaveBeenCalled();
      expect(image.appels).toEqual([['sendTemplate', W, { name: NOM, language: LANGUE, components: [
        { type: 'header', parameters: [{ type: 'image', image: { id: 'media-entete' } }] },
      ] }]]);
      const texte = monter();
      await envoyer(texte.envois, undefined, PDF_DU_BLOC);
      expect(texte.deps.prepareFichierDuBloc).not.toHaveBeenCalled();
      expect(texte.appels).toEqual([['sendTemplate', W, { name: NOM, language: LANGUE }]]);
    });
  });

  it('un visuel non préparé refuse avec sa raison, sans appel', async () => {
    const { envois, appels, journal } = monter({
      templateVarInfo: vi.fn(async () => ({ ...LECTURE, headerFormat: 'IMAGE' as const, headerMediaUrl: 'https://cdn.meta/x.jpg' })),
      prepareHeaderMedia: vi.fn(async () => null),
    });
    const raison = 'l’image d’en-tête du template n’a pas pu être préparée pour l’envoi';
    expect(await envois.sendTemplate(T, W, NOM, LANGUE, [], [])).toBe(`template « ${NOM} » : ${raison}`);
    expect(erreurs).toHaveBeenCalledWith(`workflow sendTemplate: « ${NOM} » non envoyé à ${W} : ${raison}`);
    expect(appels).toEqual([]);
    expect(journal).toEqual([]);
  });

  it('une valeur vide refuse avec ses positions, sans appel', async () => {
    const { envois, appels } = monter();
    expect(await envois.sendTemplate(T, W, NOM, LANGUE, [], ['Camille', '']))
      .toBe(`template « ${NOM} » : valeur manquante pour la ou les variables {{2}}`);
    expect(erreurs).toHaveBeenCalledWith(`workflow sendTemplate: « ${NOM} » non envoyé à ${W} : variable(s) manquante(s) position(s) 2`);
    expect(appels).toEqual([]);
  });
});

describe('sendTemplate, branche « indications » (réponse du contact)', () => {
  const MESSAGE_INTROUVABLE = `template « ${NOM} » introuvable chez Meta (nom, langue, ou WhatsApp momentanément injoignable)`;

  it('un template introuvable refuse, sans appel', async () => {
    const { envois, appels } = monter({ templateVarInfo: vi.fn(async () => null) });
    expect(await envois.sendTemplate(T, W, NOM, LANGUE, [])).toBe(MESSAGE_INTROUVABLE);
    expect(erreurs).toHaveBeenCalledWith(`workflow sendTemplate: variables de « ${NOM} » indéterminables (WABA/template/réseau) -> non envoyé à ${W}`);
    expect(appels).toEqual([]);
  });

  it('une lecture qui lève refuse de même, et dit pourquoi', async () => {
    const { envois, appels } = monter({ templateVarInfo: vi.fn(async () => { throw new Error('réseau'); }) });
    expect(await envois.sendTemplate(T, W, NOM, LANGUE, [])).toBe(MESSAGE_INTROUVABLE);
    expect(erreurs).toHaveBeenCalledWith(`workflow sendTemplate: variables de « ${NOM} » indéterminables:`, 'réseau');
    expect(appels).toEqual([]);
  });

  it('la fiche et les indications ne sont lues que si le template a des variables', async () => {
    const sans = monter();
    await sans.envois.sendTemplate(T, W, NOM, LANGUE, []);
    expect(sans.deps.hintStore.get).not.toHaveBeenCalled();
    expect(sans.deps.contactStore.getResolvableByPhone).not.toHaveBeenCalled();

    const avec = monter({ templateVarInfo: vi.fn(async () => ({ ...LECTURE, count: 1 })) });
    await avec.envois.sendTemplate(T, W, NOM, LANGUE, []);
    expect(avec.deps.hintStore.get).toHaveBeenCalledWith(T, NOM, LANGUE);
    expect(avec.deps.contactStore.getResolvableByPhone).toHaveBeenCalledWith(T, W);
  });

  it('les variables sont résolues par les indications sur la fiche du contact', async () => {
    const { envois, appels } = monter({
      templateVarInfo: vi.fn(async () => ({ ...LECTURE, count: 1 })),
      hintStore: { get: vi.fn(async () => [{ position: 1, source: { type: 'field' as const, key: 'prenom' } }]) },
      contactStore: { getResolvableByPhone: vi.fn(async () => ({ phone_e164: `+${W}`, bsuid: null, profile_name: null, fields: { prenom: 'Camille' } })) },
    });
    expect(await envois.sendTemplate(T, W, NOM, LANGUE, [])).toEqual({ messageId: MESSAGE_ID });
    expect(appels).toEqual([['sendTemplate', W, { name: NOM, language: LANGUE, components: [{ type: 'body', parameters: [{ type: 'text', text: 'Camille' }] }] }]]);
  });

  it('🔴 le champ choisi dans le bloc prime sur celui du template, les autres positions gardent le template', async () => {
    const { envois, appels } = monter({
      templateVarInfo: vi.fn(async () => ({ ...LECTURE, count: 2 })),
      hintStore: { get: vi.fn(async () => [
        { position: 1, source: { type: 'field' as const, key: 'prenom' } },
        { position: 2, source: { type: 'field' as const, key: 'ville' } },
      ]) },
      contactStore: { getResolvableByPhone: vi.fn(async () => ({ phone_e164: `+${W}`, bsuid: null, profile_name: null, fields: { prenom: 'Camille', nom: 'Martin', ville: 'Lyon' } })) },
    });
    expect(await envois.sendTemplate(T, W, NOM, LANGUE, [], undefined, [{ position: 1, source: { type: 'field', key: 'nom' } }])).toEqual({ messageId: MESSAGE_ID });
    expect(appels).toEqual([['sendTemplate', W, { name: NOM, language: LANGUE, components: [{ type: 'body', parameters: [{ type: 'text', text: 'Martin' }, { type: 'text', text: 'Lyon' }] }] }]]);
  });

  it('une position que ni le template ni le bloc ne relient refuse, même si le bloc en relie une autre', async () => {
    const { envois, appels } = monter({
      templateVarInfo: vi.fn(async () => ({ ...LECTURE, count: 2 })),
      contactStore: { getResolvableByPhone: vi.fn(async () => ({ phone_e164: `+${W}`, bsuid: null, profile_name: null, fields: { nom: 'Martin' } })) },
    });
    expect(await envois.sendTemplate(T, W, NOM, LANGUE, [], undefined, [{ position: 1, source: { type: 'field', key: 'nom' } }]))
      .toBe(`template « ${NOM} » : ce contact n'a pas de valeur pour la ou les variables {{2}}`);
    expect(appels).toEqual([]);
  });

  it('une variable sans valeur sur la fiche refuse, sans appel', async () => {
    const { envois, appels } = monter({
      templateVarInfo: vi.fn(async () => ({ ...LECTURE, count: 1 })),
      hintStore: { get: vi.fn(async () => [{ position: 1, source: { type: 'field' as const, key: 'prenom' } }]) },
    });
    expect(await envois.sendTemplate(T, W, NOM, LANGUE, []))
      .toBe(`template « ${NOM} » : ce contact n'a pas de valeur pour la ou les variables {{1}}`);
    expect(erreurs).toHaveBeenCalledWith(`workflow sendTemplate: « ${NOM} » non envoyé à ${W} : variable(s) manquante(s) position(s) 1`);
    expect(appels).toEqual([]);
  });

  it('🔴 journalise la catégorie de SA lecture du template', async () => {
    const { envois, journal } = monter({ templateVarInfo: vi.fn(async () => ({ ...LECTURE, category: 'marketing' })) });
    await envois.sendTemplate(T, W, NOM, LANGUE, []);
    expect(ligneDuFil(journal)).toMatchObject({ templateCategory: 'marketing', origine: 'scenario', messageId: MESSAGE_ID });
  });

  it('un carousel non envoyable refuse avec sa raison, sans appel', async () => {
    const { envois, appels } = monter({
      templateVarInfo: vi.fn(async () => ({ ...LECTURE, carousel: { cards: [{ mediaUrl: 'https://cdn.meta/c1.jpg' }] } })),
      // Le re-téléversement a échoué : la carte n'a pas de `mediaId`.
      prepareCarouselMedia: vi.fn(async () => [{ mediaUrl: 'https://cdn.meta/c1.jpg' }]),
    });
    const raison = 'l\'image de la carte 1 n\'a pas pu être préparée pour l\'envoi';
    expect(await envois.sendTemplate(T, W, NOM, LANGUE, [])).toBe(`template « ${NOM} » : ${raison}`);
    expect(erreurs).toHaveBeenCalledWith(`workflow sendTemplate: « ${NOM} » non envoyé à ${W} : ${raison}`);
    expect(appels).toEqual([]);
  });
});

/**
 * LES VISUELS, DANS LES DEUX BRANCHES. C'est sur eux que les deux branches de `sendTemplate` ont divergé
 * (le carousel, puis l'en-tête média, non branchés côté campagne) : chaque cas joue les deux.
 */
describe('sendTemplate, visuels préparés (les deux branches)', () => {
  const BRANCHES: Array<[string, (e: EnvoisDeBloc) => Promise<SendRefusal>]> = [
    ['variables déjà résolues', (e) => e.sendTemplate(T, W, NOM, LANGUE, [], [])],
    ['indications', (e) => e.sendTemplate(T, W, NOM, LANGUE, [])],
  ];

  it.each(BRANCHES)('%s : un carousel préparé part avec ses cartes, sans en-tête top-level', async (_branche, envoyer) => {
    const cartes = [{ mediaUrl: 'https://cdn.meta/c1.jpg' }];
    const { envois, deps, appels } = monter({ templateVarInfo: vi.fn(async () => ({ ...LECTURE, carousel: { cards: cartes } })) });
    expect(await envoyer(envois)).toEqual({ messageId: MESSAGE_ID });
    expect(deps.prepareCarouselMedia).toHaveBeenCalledWith(T, cartes);
    expect(deps.prepareHeaderMedia).not.toHaveBeenCalled();
    expect(appels).toEqual([['sendTemplate', W, { name: NOM, language: LANGUE, components: [
      { type: 'carousel', cards: [{ card_index: 0, components: [{ type: 'header', parameters: [{ type: 'image', image: { id: 'media-carte' } }] }] }] },
    ] }]]);
  });

  it.each(BRANCHES)('%s : un en-tête VIDÉO part en vidéo, pas en image', async (_branche, envoyer) => {
    const { envois, deps, appels } = monter({ templateVarInfo: vi.fn(async () => ({ ...LECTURE, headerFormat: 'VIDEO' as const, headerMediaUrl: 'https://cdn.meta/v.mp4' })) });
    expect(await envoyer(envois)).toEqual({ messageId: MESSAGE_ID });
    expect(deps.prepareHeaderMedia).toHaveBeenCalledWith(T, 'https://cdn.meta/v.mp4');
    expect(appels).toEqual([['sendTemplate', W, { name: NOM, language: LANGUE, components: [
      { type: 'header', parameters: [{ type: 'video', video: { id: 'media-entete' } }] },
    ] }]]);
  });
});

/**
 * LA CATÉGORIE JOURNALISÉE. Sans elle, un envoi de scénario compte en volume et pas dans le coût
 * (`estimateCostSeries` ignore la ligne, `src/stats/cost.ts`), et l'écran affiche zéro sans rien signaler.
 */
describe('la catégorie d’un template envoyé par un scénario', () => {
  it('🔴 les DEUX branches de sendTemplate journalisent la catégorie', async () => {
    // Leur divergence a déjà laissé le carousel, puis l'en-tête média, non branchés côté campagne : c'est le
    // défaut récurrent de ce couple.
    for (const { branche, params } of BRANCHES) {
      const { envois, journal } = monter({ templateVarInfo: vi.fn(async () => ({ ...LECTURE, category: 'marketing' })) });
      await envois.sendTemplate(T, W, NOM, LANGUE, [], params);
      expect(ligneDuFil(journal), branche).toMatchObject({ templateCategory: 'marketing' });
    }
  });

  it('🔴 chaque branche lit la catégorie de SA propre lecture de template', async () => {
    // Trois envois sur le même module, chacun avec sa lecture : la catégorie journalisée est celle de la lecture
    // de CET envoi, jamais celle d'un envoi précédent, et une lecture ratée n'en journalise aucune.
    const lectures = [
      async () => ({ ...LECTURE, category: 'marketing' }),
      async () => ({ ...LECTURE, category: 'utility' }),
      async () => { throw new Error('réseau'); },
    ];
    const { envois, journal } = monter({ templateVarInfo: vi.fn(async () => (lectures.shift() as () => Promise<TplInfo>)()) });
    await envois.sendTemplate(T, W, NOM, LANGUE, [], []);
    await envois.sendTemplate(T, W, NOM, LANGUE, []);
    await envois.sendTemplate(T, W, NOM, LANGUE, [], []);
    expect(journal.map((l) => (l[2] as { templateCategory?: string }).templateCategory)).toEqual(['marketing', 'utility', undefined]);
  });

  it('🔴 la catégorie est LUE de la réponse Meta, jamais devinée du nom du template (vrai câblage)', async () => {
    // Un template nommé « promo_marketing » que Meta range en UTILITY : la catégorie vient de la réponse, en
    // minuscules (Meta rend 'MARKETING'/'UTILITY', la base et `estimateCostSeries` comparent en minuscules).
    const { deps, templateVarInfo, journal } = cablage({ templates: [template({ name: 'promo_marketing', category: 'UTILITY' })] });
    expect(await templateVarInfo(T, 'promo_marketing', LANGUE)).toMatchObject({ category: 'utility' });
    await deps.sendTemplate(T, W, 'promo_marketing', LANGUE, []);
    await deps.sendTemplate(T, W, 'promo_marketing', LANGUE, [], []);
    expect(journal.map((l) => l[2])).toEqual([
      { body: 'Template « promo_marketing »', messageId: MESSAGE_ID, type: 'template', templateName: 'promo_marketing', origine: 'scenario', templateCategory: 'utility', contenu: { texte: 'Bonjour' } },
      { body: 'Template « promo_marketing »', messageId: MESSAGE_ID, type: 'template', templateName: 'promo_marketing', origine: 'scenario', templateCategory: 'utility', contenu: { texte: 'Bonjour' } },
    ]);
  });
});

describe('sendTemplate, boutons de lien tracés (attribution des clics)', () => {
  const lien = (o: Partial<LienTrace> = {}): LienTrace => ({
    templateName: NOM, templateLanguage: LANGUE, cardIndex: null, buttonIndex: 1, code: 'c0de', destination: 'https://exemple.fr', avecJeton: true, ...o,
  });
  const boutonUrl = (texte: string) => ({ type: 'button', sub_type: 'url', index: '1', parameters: [{ type: 'text', text: texte }] });

  it('🔴 un bouton tracé à jeton reçoit le jeton du contact en suffixe, dans les deux branches', async () => {
    // Sans ce composant, Meta refuse tout le message en 131008.
    for (const { branche, params } of BRANCHES) {
      const { envois, deps, appels } = monter({ trackedLinks: { listByTemplates: vi.fn(async () => [lien()]), jetonPourE164: vi.fn(async () => 'jeton-abc') } });
      await envois.sendTemplate(T, W, NOM, LANGUE, [], params);
      expect(deps.trackedLinks.listByTemplates, branche).toHaveBeenCalledWith(T, [NOM]);
      expect(deps.trackedLinks.jetonPourE164, branche).toHaveBeenCalledWith(T, W, fabriquerJeton);
      expect(appels, branche).toEqual([['sendTemplate', W, { name: NOM, language: LANGUE, components: [boutonUrl('jeton-abc')] }]]);
    }
  });

  it('un jeton illisible part avec le suffixe anonyme : le lien marche, le clic n’est rattaché à personne', async () => {
    const { envois, appels } = monter({ trackedLinks: { listByTemplates: vi.fn(async () => [lien()]), jetonPourE164: vi.fn(async () => { throw new Error('base'); }) } });
    await envois.sendTemplate(T, W, NOM, LANGUE, []);
    expect(appels).toEqual([['sendTemplate', W, { name: NOM, language: LANGUE, components: [boutonUrl(SUFFIXE_ANONYME)] }]]);
  });

  it('un lien sans jeton, ou sur une carte de carousel, ne demande ni suffixe ni jeton', async () => {
    const { envois, deps, appels } = monter({ trackedLinks: { listByTemplates: vi.fn(async () => [lien({ avecJeton: false }), lien({ cardIndex: 0 })]), jetonPourE164: vi.fn(async () => 'jeton-abc') } });
    await envois.sendTemplate(T, W, NOM, LANGUE, []);
    expect(deps.trackedLinks.jetonPourE164).not.toHaveBeenCalled();
    expect(appels).toEqual([['sendTemplate', W, { name: NOM, language: LANGUE }]]);
  });

  it('une lecture des liens en échec part sans suffixe, et le dit', async () => {
    const { envois, appels } = monter({ trackedLinks: { listByTemplates: vi.fn(async () => { throw new Error('base indisponible'); }), jetonPourE164: vi.fn(async () => 'jeton-abc') } });
    expect(await envois.sendTemplate(T, W, NOM, LANGUE, [])).toEqual({ messageId: MESSAGE_ID });
    expect(erreurs).toHaveBeenCalledWith(`workflow sendTemplate: liens tracés de « ${NOM} » illisibles:`, 'base indisponible');
    expect(appels).toEqual([['sendTemplate', W, { name: NOM, language: LANGUE }]]);
  });
});

describe('signalerSaisie (« en train d’écrire… » d’une pause en secondes)', () => {
  it('passe par le client du numéro de l’espace, sur le message reçu', async () => {
    const { envois, appels } = monter();
    await envois.signalerSaisie(T, 'wamid.IN');
    expect(appels).toEqual([['signalerSaisie', 'wamid.IN']]);
  });

  it('DRY_RUN : aucun appel à Meta', async () => {
    const { envois, deps, appels } = monter({ dryRun: true });
    await envois.signalerSaisie(T, 'wamid.IN');
    expect(deps.clientWhatsApp).not.toHaveBeenCalled();
    expect(appels).toEqual([]);
  });

  it('un espace sans numéro ou un refus de Meta est avalé : la pause continue', async () => {
    await expect(monter({ clientWhatsApp: vi.fn(async () => SANS_NUMERO) }).envois.signalerSaisie(T, 'wamid.IN')).resolves.toBeUndefined();
    const refus = { ...fauxClient([]), signalerSaisie: async () => { throw new Error('Meta 400'); } };
    await expect(monter({ clientWhatsApp: vi.fn(async () => refus) }).envois.signalerSaisie(T, 'wamid.IN')).resolves.toBeUndefined();
    expect(erreurs).toHaveBeenCalled();
  });
});

describe('sendQuickMessage', () => {
  const LIEN: LienBouton = { texte: 'Télécharger', url: 'https://exemple.fr/brochure.pdf' };

  it('un texte vide refuse, sans chercher le client', async () => {
    const { envois, deps } = monter();
    expect(await envois.sendQuickMessage(T, W, '   ', [])).toBe('le bloc « message rapide » n\'a pas de texte');
    expect(deps.clientWhatsApp).not.toHaveBeenCalled();
  });

  it('🔴 un lien inutilisable REFUSE l’envoi, il ne laisse pas partir un message nu', async () => {
    // Le client a coché la case : lui livrer le texte seul parce que l'adresse manque, c'est exactement le
    // silence que ce bloc ferme déjà pour le visuel non préparable.
    for (const lien of [{ texte: ' ', url: 'https://exemple.fr' }, { texte: 'Voir', url: '' }, { texte: 'Voir', url: 'javascript:alert(1)' }]) {
      const { envois, deps, appels } = monter();
      const r = await envois.sendQuickMessage(T, W, 'La brochure', [], undefined, lien);
      expect(r).toBe(problemeLienBouton(lien));
      expect(r).toBeTruthy();
      expect(deps.clientWhatsApp).not.toHaveBeenCalled();
      expect(appels).toEqual([]);
    }
  });

  it('🔴 un bloc à lien part en `cta_url`, jamais en message à boutons', async () => {
    // Le lien est le SIXIÈME paramètre : une implémentation à cinq paramètres le perdrait et partirait en boutons.
    // Le moteur vide déjà `buttons` ; même s'il en arrive, le lien passe en premier.
    const { envois, appels } = monter();
    await envois.sendQuickMessage(T, W, 'La brochure', [{ type: 'QUICK_REPLY', text: 'Oui' }], undefined, LIEN);
    expect(appels).toEqual([['sendCtaUrl', W, 'La brochure', LIEN, undefined]]);
  });

  it('🔴 le bouton de lien part avec l’adresse MARQUÉE, pas celle du bloc', async () => {
    const { envois, appels, deps } = monter({ marquerLienDeBouton: vi.fn(async (_t: string, _w: string, url: string) => `${url}?utm_content=FICHE`) });
    await envois.sendQuickMessage(T, W, 'La brochure', [], undefined, LIEN);
    expect(deps.marquerLienDeBouton).toHaveBeenCalledWith(T, W, LIEN.url);
    expect(appels).toEqual([['sendCtaUrl', W, 'La brochure', { ...LIEN, url: `${LIEN.url}?utm_content=FICHE` }, undefined]]);
  });

  describe('le bouton de lien passe par notre redirection de suivi (Mes tableaux, 2026-12-15)', () => {
    const SUIVI = 'https://api.exemple/r/abcdefghjkmn/jeton-abc';
    const tracer = () => vi.fn(async () => SUIVI);

    it('🔴 une adresse saisie SANS variable part par la redirection : son clic se compte', async () => {
      const { envois, appels, deps } = monter({ tracerLienDeBouton: tracer() });
      await envois.sendQuickMessage(T, W, 'La brochure', [], undefined, { ...LIEN, sansVariable: true });
      expect(deps.tracerLienDeBouton).toHaveBeenCalledWith(T, W, LIEN.url);
      // `sansVariable` ne part pas chez Meta : le bouton n'a qu'un libellé et une adresse.
      expect(appels).toEqual([['sendCtaUrl', W, 'La brochure', { texte: LIEN.texte, url: SUIVI }, undefined]]);
    });

    it('🔴 une adresse remplie par une VARIABLE part telle quelle : notre domaine ne redirige pas vers une adresse écrite par le contact', async () => {
      const { envois, appels, deps } = monter({ tracerLienDeBouton: tracer() });
      await envois.sendQuickMessage(T, W, 'La brochure', [], undefined, LIEN);
      expect(deps.tracerLienDeBouton).not.toHaveBeenCalled();
      expect(appels).toEqual([['sendCtaUrl', W, 'La brochure', LIEN, undefined]]);
    });

    it('🔴 une page Calendly garde la marque de sa fiche et n’est jamais tracée', async () => {
      const CAL = { texte: 'Réserver', url: 'https://calendly.com/cabinet/rdv' };
      const marquee = `${CAL.url}?utm_content=FICHE`;
      const { envois, appels, deps } = monter({ tracerLienDeBouton: tracer(), marquerLienDeBouton: vi.fn(async () => marquee) });
      await envois.sendQuickMessage(T, W, 'Votre rendez-vous', [], undefined, { ...CAL, sansVariable: true });
      expect(deps.tracerLienDeBouton).not.toHaveBeenCalled();
      expect(appels).toEqual([['sendCtaUrl', W, 'Votre rendez-vous', { ...CAL, url: marquee }, undefined]]);
    });

    it('une page Calendly d’un espace SANS Calendly (marque absente) n’est pas tracée non plus : la mesure le dit', async () => {
      const CAL = { texte: 'Réserver', url: 'https://calendly.com/cabinet/rdv' };
      const { envois, appels, deps } = monter({ tracerLienDeBouton: tracer() });
      await envois.sendQuickMessage(T, W, 'Votre rendez-vous', [], undefined, { ...CAL, sansVariable: true });
      expect(deps.tracerLienDeBouton).not.toHaveBeenCalled();
      expect(appels).toEqual([['sendCtaUrl', W, 'Votre rendez-vous', CAL, undefined]]);
    });

    it('🔴 un traçage qui LÈVE laisse partir l’adresse d’origine : mesure perdue, message intact', async () => {
      const { envois, appels } = monter({ tracerLienDeBouton: vi.fn(async () => { throw new Error('base indisponible'); }) });
      await envois.sendQuickMessage(T, W, 'La brochure', [], undefined, { ...LIEN, sansVariable: true });
      expect(appels).toEqual([['sendCtaUrl', W, 'La brochure', LIEN, undefined]]);
      expect(erreurs).toHaveBeenCalled();
    });
  });

  it('un bloc à lien et à visuel porte le visuel en en-tête du `cta_url`', async () => {
    const { envois, appels } = monter();
    await envois.sendQuickMessage(T, W, 'La brochure', [], 'https://console/v.jpg', LIEN);
    expect(appels).toEqual([['sendCtaUrl', W, 'La brochure', LIEN, { type: 'image', id: 'media-entete' }]]);
  });

  it('🔴 la branche à boutons reste atteignable, et la liste part ENTIÈRE', async () => {
    // `sendInteractive` écarte les titres vides en gardant l'index d'origine dans `btn:<i>` : filtrer avant
    // renumérotait, et la réponse « Non » ne correspondait plus à aucune branche.
    const boutons = [{ type: 'QUICK_REPLY', text: 'Oui' }, { type: 'QUICK_REPLY', text: ' ' }, { type: 'QUICK_REPLY', text: 'Non' }];
    const { envois, appels } = monter();
    await envois.sendQuickMessage(T, W, 'Vous venez ?', boutons);
    expect(appels).toEqual([['sendInteractive', W, 'Vous venez ?', [
      { type: 'QUICK_REPLY', text: 'Oui' }, { type: 'QUICK_REPLY', text: ' ' }, { type: 'QUICK_REPLY', text: 'Non' },
    ], undefined]]);
  });

  it('des boutons avec un visuel : le visuel part en en-tête du message à boutons', async () => {
    const boutons = [{ type: 'QUICK_REPLY', text: 'Oui' }];
    const { envois, appels } = monter();
    await envois.sendQuickMessage(T, W, 'Vous venez ?', boutons, 'https://console/v.jpg');
    expect(appels).toEqual([['sendInteractive', W, 'Vous venez ?', boutons, { type: 'image', id: 'media-entete' }]]);
  });

  it('un visuel sans bouton part en image légendée, l’adresse rognée', async () => {
    const { envois, deps, appels } = monter();
    await envois.sendQuickMessage(T, W, 'Notre affiche', [], '  https://console/v.jpg  ');
    expect(deps.prepareFichierDuBloc).toHaveBeenCalledWith(T, 'https://console/v.jpg');
    expect(appels).toEqual([['sendMedia', W, { type: 'image', id: 'media-entete' }, 'Notre affiche']]);
  });

  it('ni visuel ni bouton utilisable : texte simple, et une adresse vide ne prépare rien', async () => {
    const { envois, deps, appels } = monter();
    await envois.sendQuickMessage(T, W, 'Bonjour', [{ type: 'QUICK_REPLY', text: '  ' }], '   ');
    expect(deps.prepareFichierDuBloc).not.toHaveBeenCalled();
    expect(appels).toEqual([['sendText', W, 'Bonjour']]);
  });

  it('un fichier non préparé refuse, jamais un envoi sans le fichier demandé', async () => {
    const { envois, appels, journal } = monter({ prepareFichierDuBloc: vi.fn(async () => null) });
    expect(await envois.sendQuickMessage(T, W, 'Notre affiche', [], 'https://console/v.jpg'))
      .toBe('le fichier du bloc « message rapide » n’a pas pu être préparé pour l’envoi');
    expect(appels).toEqual([]);
    expect(journal).toEqual([]);
  });
});

describe('sendQuickMessage : vidéo et PDF (spec médias, § 3.4)', () => {
  const video = { mediaId: 'media-v', type: 'video' as const, nom: 'demo.mp4' };
  const pdf = (nom: string | null) => ({ mediaId: 'media-d', type: 'document' as const, nom });

  it('🔴 une vidéo sans bouton part en message vidéo légendé', async () => {
    const { envois, appels } = monter({ prepareFichierDuBloc: vi.fn(async () => video) });
    await envois.sendQuickMessage(T, W, 'La démo', [], 'https://api.messagingme.app/m/x.mp4');
    expect(appels).toEqual([['sendMedia', W, { type: 'video', id: 'media-v' }, 'La démo']]);
  });

  it('🔴 un PDF avec des réponses rapides devient l’en-tête document, et garde son nom', async () => {
    const boutons = [{ type: 'QUICK_REPLY', text: 'Oui' }];
    const { envois, appels } = monter({ prepareFichierDuBloc: vi.fn(async () => pdf('devis.pdf')) });
    await envois.sendQuickMessage(T, W, 'Votre devis', boutons, 'https://api.messagingme.app/m/x.pdf');
    expect(appels).toEqual([['sendInteractive', W, 'Votre devis', boutons, { type: 'document', id: 'media-d', filename: 'devis.pdf' }]]);
  });

  it('un PDF sans nom part sous « document.pdf », un nom sans extension la reçoit', async () => {
    for (const [nom, attendu] of [[null, 'document.pdf'], ['Plaquette 2026', 'Plaquette 2026.pdf'], ['offre.PDF', 'offre.PDF']] as const) {
      const { envois, appels } = monter({ prepareFichierDuBloc: vi.fn(async () => pdf(nom)) });
      await envois.sendQuickMessage(T, W, 'Le document', [], 'https://api.messagingme.app/m/x.pdf');
      expect(appels).toEqual([['sendMedia', W, { type: 'document', id: 'media-d', filename: attendu }, 'Le document']]);
    }
  });

  it('🔴 point de revue 2 : un texte de plus de 1 024 caractères avec un fichier joint REFUSE, au lieu d’un rejet de Meta', async () => {
    const { envois, deps, appels } = monter({ prepareFichierDuBloc: vi.fn(async () => video) });
    const r = await envois.sendQuickMessage(T, W, 'x'.repeat(1025), [], 'https://api.messagingme.app/m/x.mp4');
    expect(r).toMatch(/1 024 caractères/);
    expect(deps.clientWhatsApp).not.toHaveBeenCalled();
    expect(appels).toEqual([]);
  });

  it('la même borne vaut avec des boutons, et un texte simple garde ses 4 096 caractères', async () => {
    const boutons = [{ type: 'QUICK_REPLY', text: 'Oui' }];
    expect(await monter().envois.sendQuickMessage(T, W, 'x'.repeat(1025), boutons)).toMatch(/1 024 caractères/);
    const { envois, appels } = monter();
    await envois.sendQuickMessage(T, W, 'x'.repeat(4000), []);
    expect(appels).toEqual([['sendText', W, 'x'.repeat(4000)]]);
  });
});

describe('sendQuestion', () => {
  it('un texte vide refuse, sans chercher le client', async () => {
    const { envois, deps } = monter();
    expect(await envois.sendQuestion(T, W, ' ', 'Choisir', [{ title: 'A' }])).toBe('le bloc « question » n\'a pas de texte');
    expect(deps.clientWhatsApp).not.toHaveBeenCalled();
  });

  it('les variables sont rendues dans le corps et les lignes, la fiche lue une fois, les lignes vides gardées', async () => {
    const { envois, deps, appels, journal } = monter({ varsDuContact: vi.fn(async () => ({ prenom: 'Camille', ville: 'Lyon' })) });
    await envois.sendQuestion(T, W, 'Bonjour {{prenom}}', 'Choisir', [
      { title: 'Oui {{prenom}}', description: 'à {{ville}}' }, { title: 'Non' }, { title: '' },
    ]);
    expect(deps.varsDuContact).toHaveBeenCalledTimes(1);
    expect(deps.varsDuContact).toHaveBeenCalledWith(T, W);
    // `rows` part entier : `sendList` écarte les lignes vides APRÈS numérotation (`row:<i>`).
    expect(appels).toEqual([['sendList', W, 'Bonjour Camille', 'Choisir', [
      { title: 'Oui Camille', description: 'à Lyon' }, { title: 'Non' }, { title: '' },
    ]]]);
    // Le fil porte ce que le contact a reçu, variables résolues.
    expect(ligneDuFil(journal)).toEqual({ body: 'Bonjour Camille', messageId: MESSAGE_ID, type: 'text', origine: 'scenario' });
  });

  it('une variable dans une seule ligne suffit à lire la fiche', async () => {
    const { envois, deps, appels } = monter({ varsDuContact: vi.fn(async () => ({ prenom: 'Camille' })) });
    await envois.sendQuestion(T, W, 'Qui êtes-vous ?', 'Choisir', [{ title: 'Je suis {{prenom}}' }]);
    expect(deps.varsDuContact).toHaveBeenCalledTimes(1);
    expect(appels).toEqual([['sendList', W, 'Qui êtes-vous ?', 'Choisir', [{ title: 'Je suis Camille' }]]]);
  });

  it('sans variable, la fiche n’est pas lue et les lignes partent telles quelles', async () => {
    const lignes = [{ title: 'A' }, { title: '' }, { title: 'C', description: 'troisième' }];
    const { envois, deps, appels } = monter();
    await envois.sendQuestion(T, W, 'Votre choix ?', 'Choisir', lignes);
    expect(deps.varsDuContact).not.toHaveBeenCalled();
    expect(appels).toEqual([['sendList', W, 'Votre choix ?', 'Choisir', lignes]]);
    expect(appels[0]?.[4]).toBe(lignes);
  });

  it('aucune ligne à libellé : un texte simple, Meta refusant une liste vide', async () => {
    const { envois, appels } = monter();
    await envois.sendQuestion(T, W, 'Dites-nous tout', 'Choisir', [{ title: ' ' }, { title: '' }]);
    expect(appels).toEqual([['sendText', W, 'Dites-nous tout']]);
  });
});

describe('sendFlow', () => {
  it('un formulaire vide refuse, sans chercher le client', async () => {
    const { envois, deps } = monter();
    expect(await envois.sendFlow(T, W, '  ', 'Remplissez', 'Ouvrir')).toBe('le bloc « formulaire » ne désigne aucun formulaire');
    expect(deps.clientWhatsApp).not.toHaveBeenCalled();
  });

  it('le jeton de flow n’est jamais vide (Meta #131009)', async () => {
    const { envois, appels } = monter();
    await envois.sendFlow(T, W, 'flow-1', 'Remplissez le formulaire', 'Ouvrir');
    expect(appels).toEqual([['sendFlowMessage', W, {
      body: 'Remplissez le formulaire', flowId: 'flow-1', cta: 'Ouvrir', flowToken: expect.stringMatching(new RegExp(`^${W}-\\d+~flow-1$`)), screen: 'FORM',
    }]]);
  });

  it('🔴 le formulaire s’ouvre sur l’écran que SON flow_json nomme, pas sur `FORM`', async () => {
    // SMATIS, construit dans WhatsApp Manager, ouvre sur `CIVILITE` : envoyé sur `FORM`, Meta refusait tout le
    // message en 131009 et le scénario s'arrêtait au bloc (2026-10-12).
    const { envois, deps, appels } = monter({ ecranDEntree: vi.fn(async () => 'CIVILITE') });
    expect(await envois.sendFlow(T, W, '1835918317399586', 'Bienvenue chez SMATIS', 'Cliquer ici')).toEqual({ messageId: MESSAGE_ID });
    expect(deps.ecranDEntree).toHaveBeenCalledWith(T, '1835918317399586');
    expect(appels).toEqual([['sendFlowMessage', W, expect.objectContaining({ flowId: '1835918317399586', screen: 'CIVILITE' })]]);
  });

  it('un écran illisible : le formulaire part sur `FORM` (l’écran de nos flows), et le journal le dit', async () => {
    const { envois, appels } = monter({ ecranDEntree: vi.fn(async () => { throw new Error('flow_json illisible'); }) });
    expect(await envois.sendFlow(T, W, 'flow-1', 'Remplissez', 'Ouvrir')).toEqual({ messageId: MESSAGE_ID });
    expect(appels).toEqual([['sendFlowMessage', W, expect.objectContaining({ screen: 'FORM' })]]);
    expect(erreurs).toHaveBeenCalledWith('workflow sendFlow: écran d\'ouverture du formulaire flow-1 illisible, envoi sur « FORM » :', 'flow_json illisible');
  });

  it('🔴 un formulaire né sans WhatsApp part sous l’identifiant de Meta ; le jeton porte le nôtre, celui que le bloc attend (2026-12-24)', async () => {
    const SITE = `site_${'a'.repeat(32)}`;
    const { envois, deps, appels } = monter();
    expect(await envois.sendFlow(T, W, SITE, 'Remplissez', 'Ouvrir')).toEqual({ messageId: MESSAGE_ID });
    expect(deps.formulaireChezMeta).toHaveBeenCalledWith(T, SITE);
    expect(deps.ecranDEntree).toHaveBeenCalledWith(T, '7777777777777777');
    expect(appels).toEqual([['sendFlowMessage', W, expect.objectContaining({
      flowId: '7777777777777777', flowToken: expect.stringMatching(new RegExp(`^${W}-\\d+~${SITE}$`)),
    })]]);
  });

  it('🔴 absent de Meta, il n’est pas envoyé, et le refus dit pourquoi ; un formulaire de Meta ne coûte aucune lecture', async () => {
    const { envois, deps, appels, journal } = monter({ formulaireChezMeta: vi.fn(async () => ({ refus: 'le formulaire « Contact » n’est pas sur WhatsApp' })) });
    expect(await envois.sendFlow(T, W, `site_${'a'.repeat(32)}`, 'Remplissez', 'Ouvrir')).toBe('le formulaire « Contact » n’est pas sur WhatsApp');
    expect([appels, journal]).toEqual([[], []]);
    expect(deps.ecranDEntree).not.toHaveBeenCalled();
    await envois.sendFlow(T, W, '1835918317399586', 'Remplissez', 'Ouvrir');
    expect(deps.formulaireChezMeta).toHaveBeenCalledTimes(1);
  });

  it('sans numéro, ou en DRY_RUN, l’écran n’est pas lu', async () => {
    for (const over of [{ dryRun: true }, { clientWhatsApp: vi.fn(async () => SANS_NUMERO) }]) {
      const { envois, deps } = monter(over);
      await envois.sendFlow(T, W, 'flow-1', 'Remplissez', 'Ouvrir');
      expect(deps.ecranDEntree).not.toHaveBeenCalled();
    }
  });
});

/** Combien de fois le câblage a lu la liste des templates chez Meta (la relecture fraîche de la garde, lot 3). */
const compteurDeListes = { n: 0 };

/** Un template tel que `tplClient.list` le rend, sans variable ni visuel. */
function template(o: Partial<TemplateSummary>): TemplateSummary {
  return { id: 'tpl-1', name: NOM, status: 'APPROVED', category: 'UTILITY', language: LANGUE, body: 'Bonjour', headerFormat: null, isCarousel: false, editable: true, ...o };
}

/**
 * Le VRAI câblage, monté sans base (ses dépôts ne font que retenir le pool, qui rend des lignes vides). On appelle
 * les dépendances qu'il a données à l'exécuteur : elles sont celles du module, avec le client de l'espace, le
 * cache des templates et le journal du câblage.
 */
function cablage(opts: { dryRun?: boolean; numero?: string | null; templates?: TemplateSummary[]; formulaire?: object } = {}) {
  const appels: Appel[] = [];
  const journal: unknown[][] = [];
  const clients: unknown[][] = [];
  /** Chaque lecture d'écran d'ouverture demandée à Meta : l'espace, puis le flow. */
  const lecturesEcran: unknown[][] = [];
  const inerte = {} as never;
  const { executor, templateVarInfo } = buildWorkflowRuntime({
    pool: { query: async (sql: string) => (opts.formulaire && / from flows\b/.test(sql) ? { rows: [opts.formulaire], rowCount: 1 } : { rows: [], rowCount: 0 }) } as never,
    queue: { enqueue: async () => {} }, dryRun: opts.dryRun ?? false,
    repo: { getTenantWabaId: async () => 'waba-1' } as never,
    contactStore: { getResolvableByPhone: async () => null } as never,
    inboxStore: { recordOutboundByWaId: async (...a: unknown[]) => { journal.push(a); } } as never,
    settingsStore: inerte, workflowStore: inerte, metaCredentials: inerte,
    metaFactory: {
      clientForTenant: async (...a: unknown[]) => { clients.push(a); return fauxClient(appels); },
      templateClientForTenant: async () => ({ list: async () => { compteurDeListes.n += 1; return opts.templates ?? [template({})]; } }),
      flowClientForTenant: async (tenant: string) => ({
        ecranDEntree: async (flowId: string) => { lecturesEcran.push([tenant, flowId]); return 'CIVILITE'; },
      }),
    } as never,
    rcsProvider: 'fake', emailTemplates: inerte, emailResolver: inerte,
    numeroDeLEspace: async () => (opts.numero === undefined ? 'pn-1' : opts.numero), runStore: inerte, fil: inerte,
    offres: offresToutOuvert,
    // Le lot 7 : ces bancs ne testent pas l’e-mail aux admins.
    prevenirEquipe: async () => {},
    application: filiereApiSeule,
    magasinObjets: null, connecteurHubspot: null,
  });
  // `deps` est privé à l'exécuteur : on lit les dépendances que le câblage lui a données.
  const deps = Reflect.get(executor, 'deps') as WorkflowExecutorDeps;
  return { deps, templateVarInfo, appels, journal, clients, lecturesEcran };
}

describe('le vrai câblage donne ces envois à l’exécuteur', () => {
  it('🔴 le sendQuickMessage de l’exécuteur reçoit `lien` en sixième paramètre et part en `cta_url`', async () => {
    // Ce qui traverse le câblage : une flèche à cinq paramètres posée entre l'exécuteur et le module compilerait,
    // et le lien disparaîtrait sans un mot.
    const lien: LienBouton = { texte: 'Voir', url: 'https://exemple.fr' };
    const { deps, appels, clients } = cablage();
    expect(await deps.sendQuickMessage(T, W, 'La brochure', [], undefined, lien)).toEqual({ messageId: MESSAGE_ID });
    expect(clients).toEqual([[T, 'pn-1']]);
    expect(appels).toEqual([['sendCtaUrl', W, 'La brochure', lien, undefined]]);
  });

  it('🔴 le sendFlow de l’exécuteur ouvre sur l’écran lu chez Meta, lu UNE fois pour plusieurs envois', async () => {
    // Une campagne de 5 000 destinataires sur un bloc formulaire ne doit pas coûter 10 000 appels à Meta.
    const { deps, appels, lecturesEcran } = cablage();
    expect(await deps.sendFlow(T, W, '1835918317399586', 'Bienvenue', 'Ouvrir')).toEqual({ messageId: MESSAGE_ID });
    expect(await deps.sendFlow(T, '33600000002', '1835918317399586', 'Bienvenue', 'Ouvrir')).toEqual({ messageId: MESSAGE_ID });
    expect(lecturesEcran).toEqual([[T, '1835918317399586']]);
    expect(appels.map((a) => (a[2] as { screen?: string }).screen)).toEqual(['CIVILITE', 'CIVILITE']);
    // Un autre espace relit avec SON jeton : le cache ne passe pas d'un espace à l'autre.
    await deps.sendFlow('t2', W, '1835918317399586', 'Bienvenue', 'Ouvrir');
    expect(lecturesEcran).toEqual([[T, '1835918317399586'], ['t2', '1835918317399586']]);
  });

  it('🔴 un formulaire né sans WhatsApp se lit en base : porté chez Meta il part, sinon le refus le nomme (2026-12-24)', async () => {
    const SITE = `site_${'a'.repeat(32)}`;
    const ligne = { id: SITE, tenant_id: T, name: 'Contact', status: 'PUBLISHED', fields: [], elements: null, ref: 'r', mapping: null, cta: null, created_at: new Date(), updated_at: new Date() };
    const porte = cablage({ formulaire: { ...ligne, meta_id: '7777777777777777' } });
    expect(await porte.deps.sendFlow(T, W, SITE, 'Bienvenue', 'Ouvrir')).toEqual({ messageId: MESSAGE_ID });
    expect(porte.appels).toEqual([['sendFlowMessage', W, expect.objectContaining({ flowId: '7777777777777777', screen: 'CIVILITE' })]]);
    const absent = cablage({ formulaire: { ...ligne, meta_id: null } });
    expect(await absent.deps.sendFlow(T, W, SITE, 'Bienvenue', 'Ouvrir')).toMatch(/« Contact » n’est pas sur WhatsApp/);
    expect(await cablage().deps.sendFlow(T, W, SITE, 'Bienvenue', 'Ouvrir')).toMatch(/n’existe plus/);
    expect(absent.appels).toEqual([]);
  });

  it('🔴 DRY_RUN traverse le câblage : aucun des quatre envois ne construit de client', async () => {
    const { deps, appels, clients, journal } = cablage({ dryRun: true });
    expect(await deps.sendTemplate(T, W, NOM, LANGUE, [])).toBeUndefined();
    expect(await deps.sendQuickMessage(T, W, 'Bonjour', [])).toBeUndefined();
    expect(await deps.sendQuestion(T, W, 'Votre choix ?', 'Choisir', [{ title: 'A' }])).toBeUndefined();
    expect(await deps.sendFlow(T, W, 'flow-1', 'Remplissez', 'Ouvrir')).toBeUndefined();
    expect(clients).toEqual([]);
    expect(appels).toEqual([]);
    expect(journal).toEqual([]);
  });

  it('sans numéro, chaque envoi rend le refus et le journal d’erreur nomme ce qui n’est pas parti', async () => {
    const { deps, clients } = cablage({ numero: null });
    expect(await deps.sendTemplate(T, W, NOM, LANGUE, [])).toBe(SANS_NUMERO);
    expect(await deps.sendQuickMessage(T, W, 'Bonjour', [])).toBe(SANS_NUMERO);
    expect(await deps.sendQuestion(T, W, 'Votre choix ?', 'Choisir', [{ title: 'A' }])).toBe(SANS_NUMERO);
    expect(await deps.sendFlow(T, W, 'flow-1', 'Remplissez', 'Ouvrir')).toBe(SANS_NUMERO);
    expect(clients).toEqual([]);
    expect(erreurs.mock.calls).toEqual([
      [`workflow sendTemplate: aucun numéro pour le tenant ${T}, template « ${NOM} » non envoyé`],
      [`workflow sendQuickMessage: aucun numéro pour le tenant ${T}, message rapide non envoyé à ${W}`],
      [`workflow sendQuestion: aucun numéro pour le tenant ${T}, question non envoyée à ${W}`],
      [`workflow sendFlow: aucun numéro pour le tenant ${T}, formulaire non envoyé à ${W}`],
    ]);
  });
});

/**
 * 🔴 UN TEMPLATE NON APPROUVÉ NE PART PAS CHEZ META (menu « Scénario », lot 3, décision 27) : un refus nommé, après une
 * relecture hors du cache de cinq minutes, au lieu d'une erreur de Meta inexpliquée. Le lien de test joue le brouillon,
 * donc un template écrit depuis un bloc et encore en validation : c'est le cas qu'il rend courant.
 */
describe('🔴 la garde de statut à l’envoi d’un template (lot 3, décision 27)', () => {
  const lecture = (statut: string, langue = LANGUE): TplInfo => ({ ...LECTURE, statut, langue });
  /** Une lecture par appel : la première (cache) puis la relecture fraîche, notées. */
  function lectures(cache: TplInfo, frais: TplInfo) {
    const options: Array<{ frais?: boolean } | null> = [];
    const templateVarInfo = vi.fn(async (_t: string, _n: string, _l: string, o?: { frais?: boolean }) => {
      options.push(o ?? null);
      return o?.frais ? frais : cache;
    });
    return { templateVarInfo, options };
  }

  it('en validation dans le cache, approuvé à la relecture : l’envoi part', async () => {
    const l = lectures(lecture('PENDING'), lecture('APPROVED'));
    const { envois, appels } = monter({ templateVarInfo: l.templateVarInfo });
    expect(await envois.sendTemplate(T, W, NOM, LANGUE, [])).toEqual({ messageId: MESSAGE_ID });
    expect(appels).toHaveLength(1);
    expect(l.options).toEqual([null, { frais: true }]);
  });

  it('🔴 toujours en validation à la relecture : refus nommé, et AUCUN appel à Meta', async () => {
    const l = lectures(lecture('PENDING'), lecture('PENDING'));
    const { envois, appels, journal } = monter({ templateVarInfo: l.templateVarInfo });
    const r = await envois.sendTemplate(T, W, NOM, LANGUE, []);
    expect(typeof r).toBe('string');
    expect(r).toContain('en validation chez Meta');
    expect(appels).toEqual([]);
    expect(journal).toEqual([]);
  });

  it('refusé, en pause, désactivé : la raison le dit', async () => {
    for (const [statut, phrase] of [['REJECTED', 'refusé par Meta'], ['PAUSED', 'mis en pause par Meta'], ['DISABLED', 'désactivé par Meta']] as const) {
      const l = lectures(lecture(statut), lecture(statut));
      const { envois, appels } = monter({ templateVarInfo: l.templateVarInfo });
      expect(await envois.sendTemplate(T, W, NOM, LANGUE, [])).toContain(phrase);
      expect(appels).toEqual([]);
    }
  });

  it('un statut approuvé en minuscules part, sans relecture', async () => {
    const l = lectures(lecture('approved'), lecture('PENDING'));
    const { envois, appels } = monter({ templateVarInfo: l.templateVarInfo });
    expect(await envois.sendTemplate(T, W, NOM, LANGUE, [])).toEqual({ messageId: MESSAGE_ID });
    expect(appels).toHaveLength(1);
    expect(l.options).toEqual([null]);
  });

  it('un repli sur une autre langue (nom seul) : comme avant, Meta tranche', async () => {
    const l = lectures(lecture('PENDING', 'en_US'), lecture('PENDING', 'en_US'));
    const { envois, appels } = monter({ templateVarInfo: l.templateVarInfo });
    expect(await envois.sendTemplate(T, W, NOM, LANGUE, [])).toEqual({ messageId: MESSAGE_ID });
    expect(appels).toHaveLength(1);
    expect(l.options).toEqual([null]);
  });

  it('la campagne (variables déjà résolues) n’est pas concernée : comportement d’avant', async () => {
    const l = lectures(lecture('PENDING'), lecture('PENDING'));
    const { envois, appels } = monter({ templateVarInfo: l.templateVarInfo });
    expect(await envois.sendTemplate(T, W, NOM, LANGUE, [], [])).toEqual({ messageId: MESSAGE_ID });
    expect(appels).toHaveLength(1);
  });

  it('une relecture qui échoue garde la première lecture : refus si elle disait « en validation »', async () => {
    const templateVarInfo = vi.fn(async (_t: string, _n: string, _l: string, o?: { frais?: boolean }) => {
      if (o?.frais) throw new Error('Meta injoignable');
      return lecture('PENDING');
    });
    const { envois, appels } = monter({ templateVarInfo });
    expect(await envois.sendTemplate(T, W, NOM, LANGUE, [])).toContain('en validation chez Meta');
    expect(appels).toEqual([]);
  });
});

describe('🔴 la garde de statut, dans le VRAI câblage et sur un statut absent', () => {
  it('le cache (plus de trente secondes) dit « en validation », Meta dit « approuvé » : la relecture le voit, l’envoi part', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-18T15:00:00.000Z'));
    const liste = [template({ status: 'PENDING' })];
    const { deps, templateVarInfo, appels } = cablage({ templates: liste });
    expect(await templateVarInfo(T, NOM, LANGUE)).toMatchObject({ statut: 'PENDING' });
    liste[0] = template({ status: 'APPROVED' });
    vi.setSystemTime(new Date('2026-11-18T15:00:31.000Z'));
    // Le cache de cinq minutes tient encore l’ancienne lecture : c’est lui que la garde ne doit pas croire.
    expect(await templateVarInfo(T, NOM, LANGUE)).toMatchObject({ statut: 'PENDING' });
    expect(await deps.sendTemplate(T, W, NOM, LANGUE, [])).toEqual({ messageId: MESSAGE_ID });
    expect(appels).toHaveLength(1);
    // Et la relecture a rafraîchi le cache.
    expect(await templateVarInfo(T, NOM, LANGUE)).toMatchObject({ statut: 'APPROVED' });
    vi.useRealTimers();
  });

  it('une lecture de moins de trente secondes vaut relecture : le refus tient sans relire Meta', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-18T15:00:00.000Z'));
    const liste = [template({ status: 'PENDING' })];
    const { deps, templateVarInfo } = cablage({ templates: liste });
    await templateVarInfo(T, NOM, LANGUE);
    const avant = compteurDeListes.n;
    vi.setSystemTime(new Date('2026-11-18T15:00:20.000Z'));
    expect(await deps.sendTemplate(T, W, NOM, LANGUE, [])).toContain('en validation chez Meta');
    expect(compteurDeListes.n - avant).toBe(0);
    vi.useRealTimers();
  });

  it('un statut absent ne bloque pas : Meta tranche, comme avant la garde', async () => {
    const { envois, appels } = monter({ templateVarInfo: vi.fn(async () => ({ ...LECTURE, statut: '' })) });
    expect(await envois.sendTemplate(T, W, NOM, LANGUE, [])).toEqual({ messageId: MESSAGE_ID });
    expect(appels).toHaveLength(1);
  });
});

describe('🔴 la relecture fraîche de la garde est bornée (relecture de 3a, jaune 1)', () => {
  it('cinquante envois d’un template en validation ne relisent pas cinquante fois la liste de Meta', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-18T15:00:00.000Z'));
    const { deps, templateVarInfo } = cablage({ templates: [template({ status: 'PENDING' })] });
    expect(await templateVarInfo(T, NOM, LANGUE)).toMatchObject({ statut: 'PENDING' });
    vi.setSystemTime(new Date('2026-11-18T15:00:31.000Z'));
    const avant = compteurDeListes.n;
    for (let i = 0; i < 50; i += 1) expect(await deps.sendTemplate(T, W, NOM, LANGUE, [])).toContain('en validation chez Meta');
    // Une seule relecture fraîche pour la rafale : elle vaut trente secondes (avant la borne : cinquante).
    expect(compteurDeListes.n - avant).toBe(1);
    vi.useRealTimers();
  });
});

/**
 * LES VARIABLES D'UN PARCOURS D'ÉVÉNEMENT (lot 4, décision 28), sur le vrai envoi d'un bloc : la source `variable` choisie
 * dans le bloc lit les données de l'événement (le lien du panier), jamais la fiche ; absente, l'envoi est refusé en la
 * nommant, et rien ne part chez Meta.
 */
describe('sendTemplate : la source « variable » d’un bloc lit le parcours d’événement (lot 4)', () => {
  const variable = [{ position: 1, source: { type: 'variable' as const, key: 'checkout_url' } }];

  it('🔴 la variable du parcours arrive chez Meta', async () => {
    const { envois, appels } = monter({ templateVarInfo: vi.fn(async () => ({ ...LECTURE, count: 1 })) });
    expect(await envois.sendTemplate(T, W, NOM, LANGUE, [], undefined, variable, { checkout_url: 'https://x/c/42' })).toEqual({ messageId: MESSAGE_ID });
    expect(appels).toEqual([['sendTemplate', W, { name: NOM, language: LANGUE, components: [{ type: 'body', parameters: [{ type: 'text', text: 'https://x/c/42' }] }] }]]);
  });

  it('🔴 absente (un parcours ordinaire, ou l’événement sans elle) : refusé en la nommant, rien ne part', async () => {
    const { envois, appels } = monter({ templateVarInfo: vi.fn(async () => ({ ...LECTURE, count: 1 })) });
    expect(await envois.sendTemplate(T, W, NOM, LANGUE, [], undefined, variable)).toBe(`template « ${NOM} » : la variable du parcours « checkout_url » manque`);
    expect(await envois.sendTemplate(T, W, NOM, LANGUE, [], undefined, variable, { order_url: 'https://x/o' })).toBe(`template « ${NOM} » : la variable du parcours « checkout_url » manque`);
    expect(appels).toEqual([]);
  });
});
