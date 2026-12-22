import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  creerBoutonApresParcours, DELAI_BOUTON_APRES_PARCOURS_MS, DOUBLE_APPUI_MS, type ContexteDuClic, type DepsBoutonApresParcours,
} from '../src/workflow/bouton-apres-parcours';
import { CreditWhatsappRefus, CreditWhatsappRefusApresEffets } from '../src/credit-whatsapp/refus';
import type { EntrantAvance, WorkflowExecutorDeps } from '../src/workflow/executor';
import { WorkflowExecutor } from '../src/workflow/executor';
import type { WorkflowGraph, WorkflowNodeType } from '../src/workflow/graph';
import { creerLancements, type DemandeDeLancement } from '../src/workflow/lancements';
import type { NodeEvent } from '../src/workflow/node-events.pg';
import type { ControlOwner } from '../src/inbox/store.pg';
import { DROITS } from '../src/offres/offres';
import { avecGardesDEtatInertes, depsInertes } from './executeur-inerte';
import { bancDuFil, ESPACE } from './banc-du-fil';
import { jamaisDesabonne, toujoursDAccord } from './consentement';

/**
 * 🔴 L'ANCIEN BOUTON D'UN MODÈLE REJOUE SA BRANCHE, UNE FOIS SON PARCOURS FINI (MUTAC, 2026-12-17, plan
 * `docs/superpowers/plans/2026-12-18-bouton-apres-parcours.md`). Le cas réel : `relance_pdf`, `btn:0` « Prendre RDV » vers le
 * lien d'agenda, `btn:1` « Vous avez une question ? » vers « Je vous écoute ? » puis « Envoyer au MBA ». Le client clique
 * `btn:1`, le parcours finit ; douze secondes plus tard il clique `btn:0`, et le clic partait chez l'agent de Meta comme le
 * texte « Prendre RDV ».
 */

const n = (id: string, type: WorkflowNodeType, data: Record<string, unknown> = {}) => ({ id, type, position: { x: 0, y: 0 }, data });

/** Le scénario `devis_avec_pdf`, tel que le cas le décrit. */
const DEVIS: WorkflowGraph = {
  nodes: [
    n('tpl', 'template', { templateName: 'relance_pdf', language: 'fr' }),
    n('lien', 'quick_message', { body: 'Prenez rendez-vous : https://agenda.exemple.fr' }),
    n('ecoute', 'quick_message', { body: 'Je vous écoute ?' }),
  ],
  edges: [
    { id: 'e0', source: 'tpl', target: 'lien', sourceHandle: 'btn:0' },
    { id: 'e1', source: 'tpl', target: 'ecoute', sourceHandle: 'btn:1' },
  ],
};

const MAINTENANT = new Date('2026-12-17T10:00:12Z');
const WA = '33612345678';
const CLIC: EntrantAvance = { reaction: false, formulaire: false, type: 'button', messageCite: 'wamid.RELANCE' };

function contexte(o: Partial<ContexteDuClic> = {}): ContexteDuClic {
  return {
    workflowId: 'wf-devis', nodeId: 'tpl', envoyeLe: new Date(MAINTENANT.getTime() - 60_000), modele: 'relance_pdf',
    parcoursEnCours: false, scenarioDEvenement: false, prisRecemment: false, ...o,
  };
}

function banc(o: {
  ctx?: ContexteDuClic | null; graphe?: WorkflowGraph | null; issue?: true | string | null | Error; mesureEchoue?: boolean;
} = {}) {
  const lectures: string[] = [];
  const demandes: Array<Extract<DemandeDeLancement, { type: 'bouton_apres_parcours' }>> = [];
  const mesures: NodeEvent[] = [];
  const graphes: string[] = [];
  const deps: DepsBoutonApresParcours = {
    contexteDuClic: async (t, w, cite, bouton, doubleAppuiMs) => {
      lectures.push(`${t}/${w}/${cite}/${bouton}/${doubleAppuiMs}`);
      return o.ctx === undefined ? contexte() : o.ctx;
    },
    graphePublie: async (t, id) => { graphes.push(`${t}/${id}`); return o.graphe === undefined ? DEVIS : o.graphe; },
    lancer: async (d) => {
      demandes.push(d);
      if (o.issue instanceof Error) throw o.issue;
      return o.issue === undefined ? true : o.issue;
    },
    mesurer: async (e) => { if (o.mesureEchoue) throw new Error('mesure en panne'); mesures.push(e); },
    now: () => MAINTENANT,
  };
  return { relancer: creerBoutonApresParcours(deps), lectures, demandes, mesures, graphes };
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('l’ancien bouton d’un modèle dont le parcours est fini', () => {
  it('🔴 le cas MUTAC : la branche de CE bouton part depuis la cible de sa flèche, le clic inscrit comme déjà reçu, puis mesuré', async () => {
    const b = banc();
    expect(await b.relancer(ESPACE, WA, 'wamid.CLIC2', 'btn:0', CLIC)).toBe(true);
    // Le double appui se juge sur CE bouton, dans le délai décidé (2 minutes).
    expect(b.lectures).toEqual([`${ESPACE}/${WA}/wamid.RELANCE/btn:0/${DOUBLE_APPUI_MS}`]);
    expect(DOUBLE_APPUI_MS).toBe(120_000);
    expect(b.graphes).toEqual([`${ESPACE}/wf-devis`]);
    expect(b.demandes).toEqual([{
      type: 'bouton_apres_parcours', tenantId: ESPACE, workflowId: 'wf-devis', waId: WA, noeudId: 'lien', messageDeclencheur: 'wamid.CLIC2',
    }]);
    expect(b.mesures).toEqual([{ tenantId: ESPACE, workflowId: 'wf-devis', nodeId: 'tpl', waId: WA, kind: 'reply_button', handle: 'btn:0' }]);
  });

  it('le bouton d’une carte de carrousel aussi', async () => {
    const graphe: WorkflowGraph = { ...DEVIS, edges: [{ id: 'c', source: 'tpl', target: 'lien', sourceHandle: 'card:1:btn:0' }] };
    const b = banc({ graphe });
    expect(await b.relancer(ESPACE, WA, 'M', 'card:1:btn:0', CLIC)).toBe(true);
    expect(b.demandes[0]?.noeudId).toBe('lien');
  });

  it('un nom de modèle écrit avec des espaces autour se lit comme l’envoi l’a journalisé', async () => {
    const graphe: WorkflowGraph = { ...DEVIS, nodes: DEVIS.nodes.map((x) => (x.id === 'tpl' ? n('tpl', 'template', { templateName: ' relance_pdf ' }) : x)) };
    expect(await banc({ graphe }).relancer(ESPACE, WA, 'M', 'btn:0', CLIC)).toBe(true);
  });

  describe('ce qui n’est pas un clic sur un bouton de modèle : le chemin d’avant, sans rien lire', () => {
    const cas: Array<[string, string | null, EntrantAvance]> = [
      ['un texte', null, CLIC],
      ['une ligne de menu d’une Question', 'row:0', CLIC],
      ['une sortie d’agent', 'sortie:humain', CLIC],
      ['un clic qui ne cite aucun message', 'btn:0', { reaction: false }],
      ['une réaction', 'btn:0', { ...CLIC, reaction: true }],
      ['un formulaire renvoyé', 'btn:0', { ...CLIC, formulaire: true }],
      ['un message que Meta redélivre', 'btn:0', { ...CLIC, redelivre: true }],
      ['l’accusé de livraison d’un modèle', 'btn:0', { ...CLIC, livraison: { issue: 'livre', bloc: { workflowId: 'wf-devis', nodeId: 'tpl' } } }],
      ['le clic sur un lien tracé', 'btn:0', { ...CLIC, clicLien: { bloc: { workflowId: 'wf-devis', nodeId: 'tpl' } } }],
    ];
    for (const [libelle, bouton, entrant] of cas) {
      it(libelle, async () => {
        const b = banc();
        expect(await b.relancer(ESPACE, WA, 'M', bouton, entrant)).toBe(false);
        expect(b.lectures).toEqual([]);
        expect(b.demandes).toEqual([]);
      });
    }
  });

  describe('les gardes du clic : faux, rien ne part, rien n’est mesuré', () => {
    const cas: Array<[string, Parameters<typeof banc>[0], string]> = [
      ['un message qu’aucun bloc n’a envoyé à ce contact', { ctx: null }, 'btn:0'],
      ['🔴 envoyé il y a plus de 30 jours (décision de Julien)', { ctx: contexte({ envoyeLe: new Date(MAINTENANT.getTime() - DELAI_BOUTON_APRES_PARCOURS_MS - 1) }) }, 'btn:0'],
      ['🔴 un parcours du contact en cours garde le clic (décision de Julien)', { ctx: contexte({ parcoursEnCours: true }) }, 'btn:0'],
      ['🔴 un scénario d’événement : ses variables ne renaissent pas', { ctx: contexte({ scenarioDEvenement: true }) }, 'btn:0'],
      ['le scénario n’existe plus', { graphe: null }, 'btn:0'],
      ['le bloc n’existe plus dans la version publiée', { graphe: { ...DEVIS, nodes: DEVIS.nodes.filter((x) => x.id !== 'tpl') } }, 'btn:0'],
      // Le même nom de modèle resté dans ses données : seul le type le refuse.
      ['le bloc n’est plus un bloc template', { graphe: { ...DEVIS, nodes: DEVIS.nodes.map((x) => (x.id === 'tpl' ? n('tpl', 'quick_message', { body: 'x', templateName: 'relance_pdf' }) : x)) } }, 'btn:0'],
      ['🔴 republié avec un autre modèle : ses boutons ne sont plus ceux du message reçu (décision de Julien)', { graphe: { ...DEVIS, nodes: DEVIS.nodes.map((x) => (x.id === 'tpl' ? n('tpl', 'template', { templateName: 'relance_pdf_v2' }) : x)) } }, 'btn:0'],
      ['le modèle parti est inconnu', { ctx: contexte({ modele: null }) }, 'btn:0'],
      ['aucune flèche ne part de ce bouton', {}, 'btn:2'],
    ];
    for (const [libelle, o, bouton] of cas) {
      it(libelle, async () => {
        const b = banc(o);
        expect(await b.relancer(ESPACE, WA, 'M', bouton, CLIC)).toBe(false);
        expect(b.demandes).toEqual([]);
        expect(b.mesures).toEqual([]);
      });
    }

    it('à 30 jours tout juste, la branche part encore', async () => {
      const b = banc({ ctx: contexte({ envoyeLe: new Date(MAINTENANT.getTime() - DELAI_BOUTON_APRES_PARCOURS_MS) }) });
      expect(await b.relancer(ESPACE, WA, 'M', 'btn:0', CLIC)).toBe(true);
    });
  });

  describe('le lancement refusé (un conseiller tient la conversation, l’offre, le désabonnement) : faux, la remise décide', () => {
    for (const issue of ['la conversation est tenue par un opérateur', null] as const) {
      it(`issue ${issue ?? 'scénario inconnu'}`, async () => {
        const b = banc({ issue });
        expect(await b.relancer(ESPACE, WA, 'M', 'btn:0', CLIC)).toBe(false);
        expect(b.mesures).toEqual([]);
      });
    }
  });

  it('🔴 le double appui (décision de Julien) : le même bouton pris depuis moins de 2 minutes est PRIS, et rien ne part ni n’est mesuré', async () => {
    const b = banc({ ctx: contexte({ prisRecemment: true }) });
    expect(await b.relancer(ESPACE, WA, 'M', 'btn:0', CLIC)).toBe(true);
    expect(b.demandes).toEqual([]);
    expect(b.mesures).toEqual([]);
  });

  it('le double appui d’une branche que les gardes refusent suit le chemin d’avant (seule une branche qui rejouerait est ignorée)', async () => {
    const b = banc({ ctx: contexte({ prisRecemment: true, parcoursEnCours: true }) });
    expect(await b.relancer(ESPACE, WA, 'M', 'btn:0', CLIC)).toBe(false);
  });

  it('🔴 le crédit WhatsApp refuse APRÈS un effet de la branche : le message est pris (l’agent de Meta ne parle pas par-dessus)', async () => {
    const apres = new CreditWhatsappRefusApresEffets(new CreditWhatsappRefus('solde', 10, 20));
    const b = banc({ issue: apres });
    expect(await b.relancer(ESPACE, WA, 'M', 'btn:0', CLIC)).toBe(true);
    expect(b.mesures).toEqual([]);
  });

  it('toute autre erreur du lancement remonte (journal des échecs d’avance), le message suivra la remise', async () => {
    await expect(banc({ issue: new Error('numéro délié') }).relancer(ESPACE, WA, 'M', 'btn:0', CLIC)).rejects.toThrow('numéro délié');
  });

  it('une mesure en panne ne change rien : la branche est partie, le message est pris', async () => {
    expect(await banc({ mesureEchoue: true }).relancer(ESPACE, WA, 'M', 'btn:0', CLIC)).toBe(true);
  });
});

/**
 * LE CAS MUTAC DE BOUT EN BOUT, sur le VRAI exécuteur, la VRAIE entrée des lancements (`creerLancements`) et le VRAI contrôle
 * du fil (`bancDuFil` : `src/inbox/fil.ts` sur un faux Meta). Seule la lecture en base est simulée.
 */
function bancReel(detenteur: ControlOwner, offre: 'entreprise' | 'base' = 'entreprise') {
  const b = bancDuFil({ surLaListe: [WA], conversations: { [WA]: { owner: detenteur } } });
  const envois: string[] = [];
  const deps: WorkflowExecutorDeps = {
    ...depsInertes,
    estDesabonne: jamaisDesabonne,
    aAccordMarketing: toujoursDAccord,
    runs: avecGardesDEtatInertes({
      start: async () => ({ id: 'r1' }),
      findWaitingByWaId: async () => null,
      setState: async () => {},
      closeActiveByWaId: async () => [],
    }),
    getGraph: async () => null,
    applyTag: async () => true,
    setField: async () => {},
    removeTag: async () => {},
    clearField: async () => {},
    sendTemplate: async (_t, _w, nom) => { envois.push(`tpl:${nom}`); },
    sendQuickMessage: async (_t, _w, texte) => { envois.push(`qm:${texte}`); },
    sendFlow: async () => {},
    sendQuestion: async () => {},
    emitTagAdded: async () => {},
    mayAct: b.fil.peutAgir,
    reclaimControl: b.fil.reprendrePourLApp,
    // L'espace de MUTAC : l'agent de Meta répond au client, et la fin d'un parcours lui rend le fil (le vrai câblage).
    mbaActifPour: async () => true,
    releaseToMba: b.fil.rendreApresParcours,
  };
  const lancements = creerLancements({
    executor: new WorkflowExecutor(deps),
    scenarios: { getById: async (id) => (id === 'wf-devis' ? { graph: DEVIS, draftGraph: null, rayon: 'hubspot' } : null) },
    contacts: { findIdByWaId: async () => 'c-aidara' },
    offres: { offreDe: async () => ({ offre, droits: DROITS[offre], retourEnBaseLe: null, agence: null }) },
  });
  const relancer = creerBoutonApresParcours({
    contexteDuClic: async () => contexte(),
    graphePublie: async () => DEVIS,
    lancer: (d) => lancements.lancer(d),
    mesurer: async () => {},
    now: () => MAINTENANT,
  });
  return { b, envois, relancer };
}

describe('🔴 le cas MUTAC sur le vrai exécuteur et le vrai contrôle du fil', () => {
  it('l’agent de Meta tient le fil (la fin du parcours le lui a rendu) : repris, et le lien d’agenda part, pas « Je vous écoute ? »', async () => {
    const m = bancReel('mba');
    expect(await m.relancer(ESPACE, WA, 'wamid.CLIC2', 'btn:0', CLIC)).toBe(true);
    expect(m.envois).toEqual(['qm:Prenez rendez-vous : https://agenda.exemple.fr']);
    // La reprise du fil retire le contact de la liste de l'agent de Meta : il ne répond plus par-dessus la branche.
    // Puis la branche finie lui rend le fil, comme la fin de tout parcours : le contact revient sur sa liste.
    const retrait = m.b.appels.indexOf(`retrait:${WA}`);
    expect(retrait).toBeGreaterThanOrEqual(0);
    expect(m.b.appels.indexOf(`ajout:${WA}`, retrait)).toBeGreaterThan(retrait);
    expect(m.b.etat(WA)?.owner).toBe('mba');
  });

  it('🔴 un conseiller tient la conversation : il la garde, rien ne part, le clic va à la remise (décision de Julien)', async () => {
    const m = bancReel('app_human');
    expect(await m.relancer(ESPACE, WA, 'wamid.CLIC2', 'btn:0', CLIC)).toBe(false);
    expect(m.envois).toEqual([]);
  });

  it('un espace en Base : les scénarios du client ne démarrent plus, le clic va à la remise', async () => {
    const m = bancReel('mba', 'base');
    expect(await m.relancer(ESPACE, WA, 'wamid.CLIC2', 'btn:0', CLIC)).toBe(false);
    expect(m.envois).toEqual([]);
  });
});
