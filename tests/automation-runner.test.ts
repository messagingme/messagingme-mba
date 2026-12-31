import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { runAutomations, ecrivainDAccord, sourceAccordAutomation } from '../src/automation/runner';
import { depsConsentementDe, type IssueConsentement } from '../src/api/consentement';
import type { AutomationRunnerDeps } from '../src/automation/runner';
import type { AutomationRow, AutomationEvent } from '../src/automation/match';
import type { EvalContext } from '../src/workflow/conditions';
import type { TypeDeLancementAutomatisme } from '../src/workflow/lancements';
import { NumeroDelieError, NumeroSuspenduError } from '../src/meta/numero-delie';
import { CreditWhatsappRefus, CreditWhatsappRefusApresEffets } from '../src/credit-whatsapp/refus';
import { offresToutOuvert, plusAnciennesJamaisLues } from './gardes';
import { aucunAccordEcrit, refusDeDepartIgnores } from './consentement';
import { REFUS_DE_DEPART_NORMAUX, estUnRefusNormalDeDepart } from '../src/automation/refus-de-depart';
import { MOTIF_DESABONNE, MOTIF_SANS_ACCORD_MARKETING, refusDeModeleIllisible } from '../src/campaign/guardrails';
import { MOTIF_DESABONNE_RCS, REFUS_FIL_TENU_AUTOMATIQUE, REFUS_FIL_TENU_OPERATEUR, REFUS_RCS_INJOIGNABLE } from '../src/workflow/executor';
import { LimiteOffreError } from '../src/offres/refus';
import { REFUS_DEJA_NE, REFUS_EVENEMENT_EN_COURS, REFUS_SCENARIOS_HORS_OFFRE } from '../src/workflow/lancements';

/**
 * Orchestration d'un déclenchement (IO injectée).
 *
 * Ce que ces tests protègent :
 *  1. Les trois filtres sont bien composés : déclencheur, puis anti-rebond, puis condition. Sauter l'un d'eux
 *     envoie un message à un client qui ne devait pas le recevoir.
 *  2. Le marquage anti-rebond a lieu AVANT le démarrage. Sinon un scénario qui échoue à mi-chemin se
 *     re-déclenche en boucle sur le message suivant.
 *  3. Une automation qui plante n'empêche pas les autres (le job webhook est partagé).
 *  4. Le contexte contact n'est chargé QUE si une condition l'exige, et une seule fois.
 */

const T = new Date('2026-08-03T12:00:00Z').getTime();

const auto = (over: Partial<AutomationRow> = {}): AutomationRow => ({ rayon: 'general',
  id: 'a1', tenantId: 't1', name: 'A', enabled: true,
  triggerKind: 'keyword', triggerConfig: { keywords: ['rdv'] }, conditionGroup: null,
  workflowId: 'wf1', startNodeId: null, cooldownSeconds: null, maxFiresPerHour: null, possedePar: null, accordMarketing: null, ...over,
});
const ctx = (over: Partial<EvalContext> = {}): EvalContext => ({
  fields: {}, tags: [], optIn: 'unknown', name: null, phone: null, bsuid: null, analyse: null,
  now: new Date(T), timeZone: 'Europe/Paris', businessHours: {}, ...over,
});
const MSG: AutomationEvent = { kind: 'message', waId: '33611', body: 'je veux un rdv', isNewContact: false, channel: 'whatsapp' };

interface Trace {
  /** La demande que le runner construit, réduite à ce qu'on vérifie : le bloc de départ, la preuve de fenêtre, le type. */
  started: Array<{ workflowId: string; startNodeId: string | null; windowOpen: boolean; type: TypeDeLancementAutomatisme }>;
  fired: string[]; cleared: string[]; ctxCalls: number;
}

/** Les automations se surchargent membre par membre. */
type Surcharges = Partial<Omit<AutomationRunnerDeps, 'automations'>> & { automations?: Partial<AutomationRunnerDeps['automations']> };

function make(rows: AutomationRow[], over: Surcharges = {}): { deps: AutomationRunnerDeps; trace: Trace } {
  const { automations: surAutomations, ...reste } = over;
  const trace: Trace = { started: [], fired: [], cleared: [], ctxCalls: 0 };
  const deps: AutomationRunnerDeps = {
    automations: {
      listEnabled: async () => rows,
      lastFiredAt: async () => null,
      markFired: async (id) => { trace.fired.push(id); return true; },
      clearFired: async (id) => { trace.cleared.push(id); },
      plusAnciennes: plusAnciennesJamaisLues,
      ...surAutomations,
    },
    offres: offresToutOuvert,
    evalContext: async () => { trace.ctxCalls += 1; return ctx(); },
    startWorkflow: async (d) => {
      trace.started.push({ workflowId: d.workflowId, startNodeId: d.blocDeDepart, windowOpen: d.fenetreOuverte, type: d.type });
      return true;
    },
    ecrireAccord: aucunAccordEcrit,
    journaliserRefusDeDepart: refusDeDepartIgnores,
    defaultCooldownSeconds: 3600,
    now: () => T,
    ...reste,
  };
  return { deps, trace };
}

describe('runAutomations : le message déclencheur suit le parcours', () => {
  const declencheurs = (rows: AutomationRow[]) => {
    const vus: Array<string | null> = [];
    const { deps } = make(rows, { startWorkflow: async (d) => { vus.push(d.messageDeclencheur); return true; } });
    return { deps, vus };
  };

  it('un mot-clé WhatsApp transmet l’identifiant de son message', async () => {
    const { deps, vus } = declencheurs([auto()]);
    await runAutomations('t1', { ...MSG, messageId: 'wamid.K' }, deps);
    expect(vus).toEqual(['wamid.K']);
  });

  it('🔴 un mot-clé écrit dans le chat du site aussi, et le parcours peut ouvrir par un message libre', async () => {
    const surLeSite: AutomationEvent = { ...MSG, waId: 'site_0123456789abcdef0123456789abcdef', channel: 'site', messageId: 'site:1' };
    const { deps, vus } = declencheurs([auto()]);
    await runAutomations('t1', surLeSite, deps);
    expect(vus).toEqual(['site:1']);
    const { deps: d, trace } = make([auto()]);
    await runAutomations('t1', surLeSite, d);
    expect(trace.started.map((s) => s.windowOpen)).toEqual([true]);
  });

  it('en RCS, ou sans identifiant, rien n’est transmis', async () => {
    const rcs = declencheurs([auto()]);
    await runAutomations('t1', { ...MSG, channel: 'rcs', messageId: 'rcs-1' }, rcs.deps);
    expect(rcs.vus).toEqual([null]);
    const sans = declencheurs([auto()]);
    await runAutomations('t1', MSG, sans.deps);
    expect(sans.vus).toEqual([null]);
  });

  it('un déclencheur qui n’est pas un message (tag) ne transmet rien', async () => {
    const { deps, vus } = declencheurs([auto({ triggerKind: 'tag_added', triggerConfig: { tag: 'vip' } })]);
    await runAutomations('t1', { kind: 'tag_added', waId: '33611', tag: 'vip' }, deps);
    expect(vus).toEqual([null]);
  });
});

describe('runAutomations', () => {
  it('🔴 un passage en risque élevé ne charge QUE les automations « risque élevé », et démarre hors fenêtre', async () => {
    const demandes: Array<readonly string[]> = [];
    const { deps, trace } = make([auto({ triggerKind: 'risque_eleve', triggerConfig: {} })], {
      automations: {
        listEnabled: async (_t, kinds) => { demandes.push(kinds); return [auto({ triggerKind: 'risque_eleve', triggerConfig: {} })]; },
      },
    });
    expect(await runAutomations('t1', { kind: 'risque_eleve', waId: '33611' }, deps)).toBe(1);
    expect(demandes).toEqual([['risque_eleve']]);
    // Le balayage ne prouve AUCUNE fenêtre de service : le scénario garde la garde d'ouverture.
    expect(trace.started).toEqual([{ workflowId: 'wf1', startNodeId: null, windowOpen: false, type: 'automatisme_ordinaire' }]);
  });

  it('🔴 une analyse charge « conversation analysée » ET « un champ d’analyse devient », et rien d’autre', async () => {
    const demandes: Array<readonly string[]> = [];
    const { deps } = make([], {
      automations: { listEnabled: async (_t, kinds) => { demandes.push(kinds); return []; } },
    });
    await runAutomations('t1', { kind: 'analysis', waId: '33611', sentiment: 'negatif', resolved: false }, deps);
    expect(demandes).toEqual([['conversation_analyzed', 'analyse_devient']]);
  });

  it('🔴 « un champ d’analyse devient » sans réglage : 7 jours d’anti-rebond par contact', async () => {
    const dev = auto({ triggerKind: 'analyse_devient', triggerConfig: { cle: 'analyse_sentiment', op: 'in', valeur: 'negatif' } });
    const copie = {
      intention: 'reclamation' as const, sentiment: 'negatif' as const, satisfaction: 2, urgence: 8, resolue: false, sujet: 's',
      traiteePar: 'humain' as const, action: 'rappeler' as const, analyseLe: new Date(T), fenetreFin: new Date(T), conversationId: null,
    };
    const ev = { kind: 'analysis' as const, waId: '33611', sentiment: 'negatif', resolved: false, copie: { avant: null, apres: copie } };
    // Tiré il y a 6 jours : encore en anti-rebond. Il y a 8 jours : repart.
    const six = make([dev], { automations: { lastFiredAt: async () => new Date(T - 6 * 24 * 3600_000) } });
    expect(await runAutomations('t1', ev, six.deps)).toBe(0);
    const huit = make([dev], { automations: { lastFiredAt: async () => new Date(T - 8 * 24 * 3600_000) } });
    expect(await runAutomations('t1', ev, huit.deps)).toBe(1);
  });

  /**
   * 🔴 L'ANTI-REBOND DU RISQUE ÉLEVÉ EST DE 30 JOURS PAR DÉFAUT (relecture du lot 7). La grille n'a pas
   * d'hystérésis : un contact qui oscille autour du seuil repasse en élevé, et relançait le scénario à chaque fois.
   */
  it('🔴 risque élevé sans réglage : 30 jours d’anti-rebond par contact, pas l’heure de l’instance', async () => {
    const risque = auto({ triggerKind: 'risque_eleve', triggerConfig: {} });
    const JOUR = 86_400_000;
    const il10Jours = make([risque], { automations: { lastFiredAt: async () => new Date(T - 10 * JOUR) } });
    expect(await runAutomations('t1', { kind: 'risque_eleve', waId: '33611' }, il10Jours.deps)).toBe(0);
    expect(il10Jours.trace.started).toEqual([]);
    const il31Jours = make([risque], { automations: { lastFiredAt: async () => new Date(T - 31 * JOUR) } });
    expect(await runAutomations('t1', { kind: 'risque_eleve', waId: '33611' }, il31Jours.deps)).toBe(1);
  });

  it('un anti-rebond RÉGLÉ sur l’automation l’emporte sur ces 30 jours ; les autres déclencheurs gardent le défaut de l’instance', async () => {
    const DEUX_HEURES = 2 * 3600_000;
    const regle = make([auto({ triggerKind: 'risque_eleve', triggerConfig: {}, cooldownSeconds: 3600 })], { automations: { lastFiredAt: async () => new Date(T - DEUX_HEURES) } });
    expect(await runAutomations('t1', { kind: 'risque_eleve', waId: '33611' }, regle.deps)).toBe(1);
    const motCle = make([auto()], { automations: { lastFiredAt: async () => new Date(T - DEUX_HEURES) } });
    expect(await runAutomations('t1', MSG, motCle.deps)).toBe(1);
  });

  it('🔴 le plafond horaire de l’automation s’applique aussi au risque élevé', async () => {
    const { deps, trace } = make([auto({ triggerKind: 'risque_eleve', triggerConfig: {}, maxFiresPerHour: 3 })], {
      automations: {
        firedSince: async () => 3,
      },
    });
    expect(await runAutomations('t1', { kind: 'risque_eleve', waId: '33611' }, deps)).toBe(0);
    expect(trace.started).toEqual([]);
  });

  it('déclencheur qui correspond -> démarre le scénario et enregistre le tir', async () => {
    const { deps, trace } = make([auto()]);
    expect(await runAutomations('t1', MSG, deps)).toBe(1);
    expect(trace.started).toEqual([{ workflowId: 'wf1', startNodeId: null, windowOpen: true, type: 'automatisme_ordinaire' }]);
    expect(trace.fired).toEqual(['a1']);
  });

  it('déclencheur qui ne correspond pas -> rien, et AUCUNE requête d’anti-rebond', async () => {
    let lastFiredCalls = 0;
    const { deps, trace } = make([auto({ triggerConfig: { keywords: ['facture'] } })], {
      automations: {
        lastFiredAt: async () => { lastFiredCalls += 1; return null; },
      },
    });
    expect(await runAutomations('t1', MSG, deps)).toBe(0);
    expect(trace.started).toEqual([]);
    expect(lastFiredCalls).toBe(0); // le filtre pur passe AVANT toute requête
  });

  it('une automation désactivée n’est jamais déclenchée, même si le store la renvoyait', async () => {
    // Ceinture-bretelles : la requête filtre déjà `enabled`, le runner revérifie.
    const { deps, trace } = make([auto({ enabled: false })]);
    expect(await runAutomations('t1', MSG, deps)).toBe(0);
    expect(trace.started).toEqual([]);
  });

  it('contact en anti-rebond -> ne démarre pas, et ne re-marque pas le tir', async () => {
    const { deps, trace } = make([auto()], { automations: { lastFiredAt: async () => new Date(T - 60_000) } });
    expect(await runAutomations('t1', MSG, deps)).toBe(0);
    expect(trace.started).toEqual([]);
    expect(trace.fired).toEqual([]);
  });

  it('démarre à un BLOC PRÉCIS quand l’automation en cible un', async () => {
    const { deps, trace } = make([auto({ startNodeId: 'n5' })]);
    await runAutomations('t1', MSG, deps);
    expect(trace.started).toEqual([{ workflowId: 'wf1', startNodeId: 'n5', windowOpen: true, type: 'automatisme_ordinaire' }]);
  });

  describe('filtre de condition', () => {
    const withTag = auto({ conditionGroup: { match: 'all', clauses: [{ kind: 'tag', op: 'has', tag: 'vip' }] } });

    it('condition NON satisfaite -> pas de démarrage', async () => {
      const { deps, trace } = make([withTag], { evalContext: async () => ctx({ tags: [] }) });
      expect(await runAutomations('t1', MSG, deps)).toBe(0);
      expect(trace.started).toEqual([]);
    });

    it('condition satisfaite -> démarrage', async () => {
      const { deps, trace } = make([withTag], { evalContext: async () => ctx({ tags: ['vip'] }) });
      expect(await runAutomations('t1', MSG, deps)).toBe(1);
      expect(trace.started).toHaveLength(1);
    });

    it('contact introuvable -> on NE déclenche PAS (filtre invérifiable)', async () => {
      const { deps, trace } = make([withTag], { evalContext: async () => null });
      expect(await runAutomations('t1', MSG, deps)).toBe(0);
      expect(trace.started).toEqual([]);
    });

    it('aucune condition -> le contexte contact n’est JAMAIS chargé (pas de requête inutile)', async () => {
      const { deps, trace } = make([auto(), auto({ id: 'a2' })]);
      await runAutomations('t1', MSG, deps);
      expect(trace.ctxCalls).toBe(0);
    });

    it('plusieurs automations avec condition -> contexte chargé UNE seule fois', async () => {
      let calls = 0;
      const { deps } = make([withTag, { ...withTag, id: 'a2' }], {
        evalContext: async () => { calls += 1; return ctx({ tags: ['vip'] }); },
      });
      expect(await runAutomations('t1', MSG, deps)).toBe(2);
      expect(calls).toBe(1); // 2 automations conditionnées, 1 seule requête de contexte
    });

    /**
     * Les champs SYSTÈME (RC5) se lisent dans la condition d'une automation comme dans un bloc Condition : même
     * contexte, même sémantique. Le contexte est construit UNE fois pour toutes les candidates, donc il charge ce
     * que l'une d'elles demande, et rien de plus quand aucune ne le demande.
     */
    it('🔴 le dernier message reçu n’est demandé que si une candidate le teste, et il départage bien', async () => {
      const recu = { match: 'all' as const, clauses: [{ kind: 'dernier_message_recu' as const, op: 'older_than' as const, amount: 7, unit: 'days' as const }] };
      const besoins: unknown[] = [];
      const { deps, trace } = make([withTag, auto({ id: 'a2', conditionGroup: recu })], {
        evalContext: async (_t, _w, b) => { besoins.push(b); return ctx({ tags: [], dernierMessageRecu: '2026-07-01T00:00:00.000Z' }); },
      });
      expect(await runAutomations('t1', MSG, deps)).toBe(1);
      expect(trace.started).toHaveLength(1);
      expect(besoins).toEqual([{ derniereSaisie: false, dernierMessageRecu: true, langueDetectee: false, statutsConversation: false }]);

      const sans: unknown[] = [];
      const ordinaire = make([withTag], { evalContext: async (_t, _w, b) => { sans.push(b); return ctx({ tags: ['vip'] }); } });
      await runAutomations('t1', MSG, ordinaire.deps);
      expect(sans).toEqual([{ derniereSaisie: false, dernierMessageRecu: false, langueDetectee: false, statutsConversation: false }]);
    });
  });

  it('le tir est marqué AVANT le démarrage : un scénario qui échoue ne reboucle pas', async () => {
    const order: string[] = [];
    const { deps } = make([auto()], {
      automations: {
        markFired: async () => { order.push('fired'); return true; },
      },
      startWorkflow: async () => { order.push('started'); throw new Error('scénario cassé'); },
    });
    expect(await runAutomations('t1', MSG, deps)).toBe(0); // l'échec n'est pas compté comme un démarrage
    expect(order).toEqual(['fired', 'started']);
  });

  it('un scénario qui ne démarre pas (false) n’est pas compté', async () => {
    const { deps } = make([auto()], { startWorkflow: async () => false });
    expect(await runAutomations('t1', MSG, deps)).toBe(0);
  });

  it('une automation qui plante n’empêche pas les suivantes', async () => {
    const started: string[] = [];
    const { deps } = make([auto({ id: 'ko' }), auto({ id: 'ok', workflowId: 'wf2' })], {
      automations: {
        lastFiredAt: async (id) => { if (id === 'ko') throw new Error('base indisponible'); return null; },
      },
      startWorkflow: async (d) => { started.push(d.workflowId); return true; },
    });
    expect(await runAutomations('t1', MSG, deps)).toBe(1);
    expect(started).toEqual(['wf2']);
  });

  it('aucune automation active -> aucun travail', async () => {
    const { deps, trace } = make([]);
    expect(await runAutomations('t1', MSG, deps)).toBe(0);
    expect(trace.ctxCalls).toBe(0);
  });

  // --- Corrections issues de la revue du Lot E ---

  describe('fenêtre de service prouvée par l’événement', () => {
    it('déclenché par un MESSAGE -> fenêtre ouverte : le scénario peut ouvrir par un message rapide', async () => {
      // Le contact vient d'écrire, donc la fenêtre 24 h est ouverte : c'est TOUT l'intérêt du déclencheur
      // mot-clé (« rdv » -> message rapide « quel créneau ? »). Sans ce signal, la garde de l'exécuteur
      // refusait ce scénario et RIEN ne partait, en silence.
      const { deps, trace } = make([auto()]);
      await runAutomations('t1', MSG, deps);
      expect(trace.started[0]?.windowOpen).toBe(true);
    });

    it('🔴 déclenché par un message RCS -> fenêtre NON prouvée (le RCS ne passe pas par Meta)', async () => {
      // Un message reçu en RCS ne rouvre aucune fenêtre de service WhatsApp : il n est jamais passé par Meta.
      // Sans ce test, brancher les automations sur le RCS aurait fait ouvrir un scénario par un message rapide
      // chez un contact hors fenêtre, refusé en 131047. C est mot pour mot le défaut corrigé par bf0408d,
      // réintroduit par une autre porte.
      const { deps, trace } = make([auto()]);
      await runAutomations('t1', { ...MSG, channel: 'rcs' }, deps);
      expect(trace.started).toHaveLength(1); // l automation part BIEN : c est le but du branchement
      expect(trace.started[0]?.windowOpen).toBe(false); // mais sans prétendre que Meta est ouvert
    });

    it('déclenché par un TAG (fenêtre non prouvée) -> garde normale conservée', async () => {
      const a = auto({ triggerKind: 'tag_added', triggerConfig: { tag: 'vip' } });
      const { deps, trace } = make([a]);
      await runAutomations('t1', { kind: 'tag_added', waId: '33611', tag: 'vip' }, deps);
      expect(trace.started[0]?.windowOpen).toBe(false);
    });
  });

  describe('A7 : ce qui freine un scenario qui repose son propre declencheur', () => {
    it('🔴 l anti-rebond freine la seconde occurrence, PAS le marquage', async () => {
      // Le commentaire du runner a longtemps laisse croire que `markFired` protegeait de la boucle. Il ne
      // protege de rien : sans marqueur il est inconditionnel et rend toujours `true`. Le frein reel est
      // `lastFiredAt` + `isInCooldown`, et ce test le fige, parce que la garde du parcours actif qui
      // freinait ce cas par accident a ete retiree.
      const { deps, trace } = make([auto()], { automations: { lastFiredAt: async () => new Date(T - 1_000) } });
      expect(await runAutomations('t1', MSG, deps)).toBe(0);
      expect(trace.started).toEqual([]);
    });

    it('🔴 anti-rebond a ZERO : plus rien ne freine, et c est une limite CONNUE', async () => {
      // `isInCooldown` rend false des que le delai vaut 0. Un scenario qui repose son propre tag, sur une
      // automation reglee a 0 et sans plafond horaire, boucle. Ce test ne valide pas ce comportement, il
      // l ETABLIT : le jour ou quelqu un ajoute une protection, c est lui qui devra changer, pas la
      // production qui devra le decouvrir.
      const { deps, trace } = make([auto({ cooldownSeconds: 0 })], { automations: { lastFiredAt: async () => new Date(T - 1) } });
      expect(await runAutomations('t1', MSG, deps)).toBe(1);
      expect(trace.started).toHaveLength(1);
    });
  });

  describe('un parcours en cours ne bloque plus le déclenchement', () => {
    it('🔴 un run est DÉJÀ en attente -> le scénario démarre QUAND MÊME', async () => {
      // 🔴 CE TEST EXERCE LE MÊME CAS QU'AVANT ET ATTEND L'INVERSE, parce que la règle a changé le
      // 2026-09-07 : « on ne bloque personne sur un scénario, surtout quand on lance un nouveau scénario »
      // (Julien). Avant, le runner sautait le déclenchement quand un parcours attendait ; vécu en
      // production, un lien de chaîne cliqué pendant qu'un autre parcours attendait n'ouvrait jamais son
      // scénario, et la fenêtre de la garde étant de sept jours, le numéro restait muet une semaine.
      //
      // Le risque que l'ancienne garde défendait (deux parcours vivants, le plus ancien orphelin) est
      // désormais fermé À LA SOURCE : `runFrom` clôt le parcours actif avant de persister le nouveau. Le
      // runner n'a donc plus rien à vérifier, et n'a plus AUCUNE dépendance là-dessus, ce qui est le vrai
      // contenu de ce test : le contrat n'expose plus de quoi bloquer.
      const { deps, trace } = make([auto()]);
      expect(await runAutomations('t1', MSG, deps)).toBe(1);
      expect(trace.started).toEqual([{ workflowId: 'wf1', startNodeId: null, windowOpen: true, type: 'automatisme_ordinaire' }]);
      expect(trace.fired).toEqual(['a1']);
      // 🔴 LE VRAI CONTENU DU TEST : le contrat n'expose plus rien qui permette de bloquer. Un `hasWaitingRun`
      // réintroduit ailleurs redeviendrait invisible ici, alors qu'il rendrait le défaut à l'identique.
      expect('hasWaitingRun' in deps).toBe(false);
    });
  });

  describe('anti-rebond libéré quand rien n’est parti', () => {
    it('scénario NON démarré (false) -> le tir est annulé (la prochaine demande du client passera)', async () => {
      // `false` = les gardes ont refusé AVANT tout envoi (fil tenu par un opérateur, scénario supprimé).
      // Garder le tir ferait taire une vraie demande pendant toute la durée de l'anti-rebond.
      const { deps, trace } = make([auto()], { startWorkflow: async () => false });
      expect(await runAutomations('t1', MSG, deps)).toBe(0);
      expect(trace.fired).toEqual(['a1']);
      expect(trace.cleared).toEqual(['a1']);
    });

    it('scénario NON démarré avec une RAISON (chaîne) -> même traitement que `false`', async () => {
      // Une chaîne est truthy : testée comme une simple vérité, elle passait pour un succès. Le tir restait
      // alors marqué, et l'anti-rebond avalait en silence la prochaine vraie demande du client.
      const { deps, trace } = make([auto()], { startWorkflow: async () => 'la conversation est tenue par un opérateur' });
      expect(await runAutomations('t1', MSG, deps)).toBe(0);
      expect(trace.fired).toEqual(['a1']);
      expect(trace.cleared).toEqual(['a1']);
    });

    it('scénario qui LÈVE une exception -> le tir est CONSERVÉ (un envoi a pu partir)', async () => {
      const { deps, trace } = make([auto()], { startWorkflow: async () => { throw new Error('coupure réseau'); } });
      expect(await runAutomations('t1', MSG, deps)).toBe(0);
      expect(trace.fired).toEqual(['a1']);
      expect(trace.cleared).toEqual([]); // pas d'annulation : on ne sait pas si un message est parti
    });

    /**
     * 🔴 SAUF LE NUMÉRO DÉLIÉ (migration 0180) : l'exécuteur le vérifie AVANT les effets d'un parcours qui enverra
     * par WhatsApp, donc on SAIT que rien n'est parti. Garder le tir taisait le contact pendant tout l'anti-rebond :
     * le prochain tag posé, une fois le numéro relié, ne relançait rien. (L'exemple était « risque élevé », et
     * c'était le mauvais : ce déclencheur ne se publie qu'au PASSAGE en élevé, aucun événement ne suit tant que le
     * contact y reste. Relecture du 2026-09-25.) Le même chemin avec le vrai exécuteur :
     * `tests/numero-delie-parcours.test.ts`.
     */
    it('🔴 scénario refusé par le NUMÉRO DÉLIÉ -> le tir est EFFACÉ, le prochain tag posé redéclenchera', async () => {
      const tag = auto({ triggerKind: 'tag_added', triggerConfig: { tag: 'vip' } });
      const { deps, trace } = make([tag], { startWorkflow: async () => { throw new NumeroDelieError('pn1'); } });
      expect(await runAutomations('t1', { kind: 'tag_added', waId: '33611', tag: 'vip' }, deps)).toBe(0);
      expect(trace.fired).toEqual(['a1']);
      expect(trace.cleared).toEqual(['a1']);
    });

    it('🔴 scénario refusé par le NUMÉRO SUSPENDU (lot 4) -> le tir est effacé aussi', async () => {
      const tag = auto({ triggerKind: 'tag_added', triggerConfig: { tag: 'vip' } });
      const { deps, trace } = make([tag], { startWorkflow: async () => { throw new NumeroSuspenduError('pn1'); } });
      expect(await runAutomations('t1', { kind: 'tag_added', waId: '33611', tag: 'vip' }, deps)).toBe(0);
      expect(trace.cleared).toEqual(['a1']);
    });

    it('scénario refusé par le Crédit WhatsApp AVANT tout effet -> le tir est effacé, comme pour le numéro', async () => {
      const tag = auto({ triggerKind: 'tag_added', triggerConfig: { tag: 'vip' } });
      const { deps, trace } = make([tag], { startWorkflow: async () => { throw new CreditWhatsappRefus('solde', 1, 1); } });
      expect(await runAutomations('t1', { kind: 'tag_added', waId: '33611', tag: 'vip' }, deps)).toBe(0);
      expect(trace.cleared).toEqual(['a1']);
    });

    /**
     * 🔴 RELECTURE DU LOT 2 : le crédit a refusé APRÈS un effet du scénario (un e-mail, un appel d'API). Effacé, le tir
     * laisserait le prochain déclenchement refaire cet effet ; il reste, comme pour toute exception après un effet.
     */
    it('🔴 scénario refusé par le Crédit WhatsApp APRÈS un effet -> le tir reste', async () => {
      const tag = auto({ triggerKind: 'tag_added', triggerConfig: { tag: 'vip' } });
      const apres = new CreditWhatsappRefusApresEffets(new CreditWhatsappRefus('solde', 10_000, 74_760));
      const { deps, trace } = make([tag], { startWorkflow: async () => { throw apres; } });
      expect(await runAutomations('t1', { kind: 'tag_added', waId: '33611', tag: 'vip' }, deps)).toBe(0);
      expect(trace.fired).toEqual(['a1']);
      expect(trace.cleared).toEqual([]);
    });

    it('démarrage réussi -> le tir reste (c’est lui qui protège de la boucle)', async () => {
      const { deps, trace } = make([auto()]);
      await runAutomations('t1', MSG, deps);
      expect(trace.cleared).toEqual([]);
    });
  });
});

describe('plafond par automation (borne le fan-out de masse)', () => {
  // L'anti-rebond est par (automation, CONTACT) : il ne borne RIEN à l'échelle d'une population. Or un seul
  // acte d'exploitation peut produire des milliers d'événements (une campagne directe rouvre l'analyse de tous
  // ses destinataires, qui repartent ensuite en « conversation analysée »). Ce plafond est le seul garde-fou.
  it('plafond atteint -> aucun démarrage, et le tir n’est pas consommé', async () => {
    const { deps, trace } = make([auto()], { automations: { firedSince: async () => 200 }, maxFiresPerHour: 200 });
    expect(await runAutomations('t1', MSG, deps)).toBe(0);
    expect(trace.started).toEqual([]);
    expect(trace.fired).toEqual([]);
  });

  it('sous le plafond -> déclenchement normal', async () => {
    const { deps, trace } = make([auto()], { automations: { firedSince: async () => 199 }, maxFiresPerHour: 200 });
    expect(await runAutomations('t1', MSG, deps)).toBe(1);
    expect(trace.started).toHaveLength(1);
  });

  it('plafond à 0 ou dep absente -> aucun plafond (rétro-compatible)', async () => {
    const zero = make([auto()], { automations: { firedSince: async () => 10_000 }, maxFiresPerHour: 0 });
    expect(await runAutomations('t1', MSG, zero.deps)).toBe(1);
    const absent = make([auto()]); // pas de firedSince du tout
    expect(await runAutomations('t1', MSG, absent.deps)).toBe(1);
  });

  // 🔴 Le plafond de l'AUTOMATION l'emporte sur celui de l'instance, dans les DEUX SENS. Ce reglage existe
  // pour un cas precis : un lien de chaine WhatsApp, dont un seul post peut faire arriver des milliers
  // d'abonnes en quelques minutes. Desserrer le plafond GLOBAL pour lui aurait desserre la garde qui borne
  // la facture de toutes les autres automations, alors que la conversation ouverte par un abonne, elle, ne
  // coute rien (c'est lui qui ecrit le premier).
  it('🔴 le plafond de l AUTOMATION l emporte quand il est plus STRICT que celui de l instance', async () => {
    const { deps, trace } = make([auto({ maxFiresPerHour: 5 })], { automations: { firedSince: async () => 5 }, maxFiresPerHour: 200 });
    expect(await runAutomations('t1', MSG, deps)).toBe(0);
    expect(trace.started).toEqual([]);
    // Le tir n'est pas consomme : le plafond est verifie AVANT `markFired`, sinon l'anti-rebond avalerait
    // en silence la prochaine vraie demande du client.
    expect(trace.fired).toEqual([]);
  });

  it('🔴 le plafond de l AUTOMATION l emporte quand il est plus LARGE : le cas du lien de chaine', async () => {
    const { deps, trace } = make([auto({ maxFiresPerHour: 5000 })], { automations: { firedSince: async () => 250 }, maxFiresPerHour: 200 });
    expect(await runAutomations('t1', MSG, deps)).toBe(1);
    expect(trace.started).toHaveLength(1);
  });

  it('automation SANS plafond propre (null) -> celui de l instance s applique, dans les deux sens', async () => {
    const bloque = make([auto({ maxFiresPerHour: null })], { automations: { firedSince: async () => 200 }, maxFiresPerHour: 200 });
    expect(await runAutomations('t1', MSG, bloque.deps)).toBe(0);
    const passe = make([auto({ maxFiresPerHour: null })], { automations: { firedSince: async () => 199 }, maxFiresPerHour: 200 });
    expect(await runAutomations('t1', MSG, passe.deps)).toBe(1);
  });

  it('plafond propre a 0 -> aucun plafond pour CETTE automation, meme si l instance en a un', async () => {
    // Meme convention que le plafond global (« 0 desactive explicitement le garde-fou »). Le `??` ne
    // retombe pas sur le global, parce que 0 n'est pas null. C'est un choix assume, pas un effet de bord.
    const { deps } = make([auto({ maxFiresPerHour: 0 })], { automations: { firedSince: async () => 10_000 }, maxFiresPerHour: 200 });
    expect(await runAutomations('t1', MSG, deps)).toBe(1);
  });

  it('🔴 un webhook entrant n’a pas le plafond de l’instance : ses appels se comptent à la porte (décision du 2026-12-30)', async () => {
    const webhook = auto({ triggerKind: 'webhook', triggerConfig: { webhookId: 'wh1' }, maxFiresPerHour: null });
    const EV = { kind: 'webhook', waId: '33611', webhookId: 'wh1' } as const;
    const { deps } = make([webhook], { automations: { firedSince: async () => 10_000 }, maxFiresPerHour: 200 });
    expect(await runAutomations('t1', EV, deps)).toBe(1);
    // Le sien, posé à la main en base, reste une borne.
    const borne = make([{ ...webhook, maxFiresPerHour: 5 }], { automations: { firedSince: async () => 5 }, maxFiresPerHour: 200 });
    expect(await runAutomations('t1', EV, borne.deps)).toBe(0);
  });

  it('🔴 un déclenchement ignoré au plafond se dit au journal que le client lit, sans texte qui varie', async () => {
    const lignes: unknown[] = [];
    const { deps } = make([auto({ name: 'Relance devis', workflowId: 'wf9' })], {
      automations: { firedSince: async () => 200 }, maxFiresPerHour: 200, journaliserRefusDeDepart: async (e) => { lignes.push(e); },
    });
    await runAutomations('t1', MSG, deps);
    await runAutomations('t1', { ...MSG, waId: '33622' }, deps);
    // Le texte est écrit ici en toutes lettres : ni l'heure ni le contact n'y entrent, la base n'écrit qu'une ligne par heure.
    const erreur = 'automation « Relance devis » : plafond de 200 démarrages par heure atteint, les contacts suivants ne reçoivent rien '
      + 'jusqu’à ce que le compte redescende';
    expect(lignes).toEqual([
      { tenantId: 't1', waId: '33611', workflowId: 'wf9', erreur },
      { tenantId: 't1', waId: '33622', workflowId: 'wf9', erreur },
    ]);
  });

  it('le journal annonce le plafond REELLEMENT applique, pas celui de l instance', async () => {
    // Une automation n'a aucun ecran ou afficher la raison d'un saut : le log est le seul endroit ou elle
    // vit. Y annoncer 200 alors que 5 a tranche enverrait chercher le reglage au mauvais endroit.
    const lignes: string[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { lignes.push(a.map(String).join(' ')); });
    const { deps } = make([auto({ maxFiresPerHour: 5 })], { automations: { firedSince: async () => 5 }, maxFiresPerHour: 200 });
    await runAutomations('t1', MSG, deps);
    spy.mockRestore();
    expect(lignes.join('\n')).toContain('plafond de 5 déclenchements/heure');
    expect(lignes.join('\n')).not.toContain('plafond de 200');
  });
});

/**
 * Modération : un contact BLOQUÉ ne déclenche plus aucune automation.
 *
 * Son message reste enregistré et lisible dans l'historique : filtrer à la réception ferait disparaître une
 * résiliation ou une menace juridique sans que personne ne le sache. Ce qui s'arrête, c'est ce qui PART.
 */
describe('runAutomations : contact bloqué', () => {
  it('🔴 bloqué -> aucune automation ne démarre', async () => {
    const { deps, trace } = make([auto()], { contacts: { isBlockedByWaId: async () => true } });
    expect(await runAutomations('t1', MSG, deps)).toBe(0);
    expect(trace.started).toEqual([]);
    // Et rien n'est marqué comme déclenché : sinon l'anti-rebond bloquerait le contact après son déblocage.
    expect(trace.fired).toEqual([]);
  });

  it('non bloqué -> l’automation démarre normalement', async () => {
    const { deps, trace } = make([auto()], { contacts: { isBlockedByWaId: async () => false } });
    expect(await runAutomations('t1', MSG, deps)).toBe(1);
    expect(trace.started).toHaveLength(1);
  });

  it('la garde est OPTIONNELLE : sans elle, rien ne change', async () => {
    // Une instance dont le store n'expose pas la modération ne doit pas se retrouver à tout bloquer.
    const { deps, trace } = make([auto()]);
    expect(await runAutomations('t1', MSG, deps)).toBe(1);
    expect(trace.started).toHaveLength(1);
  });
});

/**
 * R10 : LE RAPPEL « AVANT DATE » NE PART PLUS DEUX FOIS.
 *
 * 🔴 CE QUE ÇA RÉPARE. La déduplication vivait UNIQUEMENT dans le balayage, qui lit le marqueur d'occurrence
 * avant de publier. Tant que l'événement publié n'était pas consommé, le balayage suivant revoyait le contact
 * comme dû et republiait. Un client avec quinze rendez-vous à la même heure suffit à faire prendre du retard à
 * la file : deux, parfois trois rappels WhatsApp IDENTIQUES, facturés, visibles du client, avec le risque de
 * note de qualité Meta. La garantie descend donc au RUNNER, seul endroit atomique.
 */
describe('runAutomations : le claim d’occurrence (avant_date)', () => {
  const AVANT_DATE: AutomationEvent = { kind: 'avant_date', waId: '33611', valeur: '2026-09-04', automationId: 'a1' };
  const autoDate = () => auto({ triggerKind: 'avant_date', triggerConfig: { fieldKey: 'rdv', delai: '1j' } });

  it('🔴 claim REFUSÉ : le scénario ne démarre pas, et rien n’est envoyé une seconde fois', async () => {
    const { deps, trace } = make([autoDate()], { automations: { markFired: async () => false } });
    expect(await runAutomations('t1', AVANT_DATE, deps)).toBe(0);
    expect(trace.started).toEqual([]);
    // Et on n'efface RIEN : le marqueur appartient au tour qui a gagné le claim, l'effacer le priverait de sa
    // protection et rouvrirait exactement le doublon qu'on ferme.
    expect(trace.cleared).toEqual([]);
  });

  it('contrôle : claim GAGNÉ -> le scénario démarre normalement', async () => {
    const { deps, trace } = make([autoDate()]);
    expect(await runAutomations('t1', AVANT_DATE, deps)).toBe(1);
    expect(trace.started).toHaveLength(1);
  });

  it('🔴 NUMÉRO DÉLIÉ sur un rappel avant_date : le tir est GARDÉ, sinon le balayage le relance chaque minute', async () => {
    // Relevé en relecture le 2026-09-25 : effacer le tir faisait disparaître le marqueur d'occurrence, le balayage
    // republiait le rappel à la minute suivante, et un scénario [e-mail puis template] renvoyait l'e-mail à
    // chaque passage pendant toute la tolérance.
    const { deps, trace } = make([autoDate()], { startWorkflow: async () => { throw new NumeroDelieError('pn1'); } });
    expect(await runAutomations('t1', AVANT_DATE, deps)).toBe(0);
    expect(trace.fired).toEqual(['a1']);
    expect(trace.cleared).toEqual([]);
  });

  it('🔴 le marqueur d’occurrence est bien la VALEUR de la date, pas juste « déjà tiré »', async () => {
    // Sans lui, un rendez-vous REPORTÉ ne redonnerait aucun rappel : c'est la même ligne en base. Cette config ne se lit
    // pas (`delai: '1j'`) : le marqueur retombe sur la date seule.
    const vus: Array<string | undefined> = [];
    const { deps } = make([autoDate()], { automations: { markFired: async (_id, _wa, m) => { vus.push(m); return true; } } });
    await runAutomations('t1', AVANT_DATE, deps);
    expect(vus).toEqual(['2026-09-04']);
  });

  it('🔴 lot D : le marqueur porte la date ET le réglage de l’automation (24 heures et 1 jour sont le même)', async () => {
    // Celui que le balayage compare (`estDu`) : sans le réglage, un délai changé ne redonnerait aucun rappel ; avec un
    // réglage écrit autrement qu'au balayage, chaque minute republierait un rappel que le claim refuse.
    const vus: Array<string | undefined> = [];
    for (const [delai, unite] of [[24, 'heures'], [1, 'jours']] as const) {
      const a = auto({ triggerKind: 'avant_date', triggerConfig: { fieldKey: 'rdv', delai, unite, sens: 'avant' } });
      const { deps } = make([a], { automations: { markFired: async (_id, _wa, m) => { vus.push(m); return true; } } });
      await runAutomations('t1', AVANT_DATE, deps);
    }
    expect(vus).toEqual(['2026-09-04|avant:1440:rdv', '2026-09-04|avant:1440:rdv']);
  });

  it('🔴 le RATTRAPAGE du balayage n’est pas cassé : scénario non démarré -> le marqueur est effacé', async () => {
    // C'est le comportement voulu, documenté dans `date-sweep.ts` : un fil momentanément tenu par un opérateur
    // doit pouvoir laisser passer le rappel une minute plus tard. Le claim ne doit pas le condamner.
    const { deps, trace } = make([autoDate()], { startWorkflow: async () => false });
    expect(await runAutomations('t1', AVANT_DATE, deps)).toBe(0);
    expect(trace.fired).toEqual(['a1']);
    expect(trace.cleared).toEqual(['a1']);
  });

  it('🔴 un déclencheur ORDINAIRE n’est pas soumis au claim : il n’a pas de marqueur', async () => {
    // Le rendre conditionnel là aussi casserait l'anti-boucle : `fired_for` y vaut toujours null, et plus
    // aucun déclenchement répété ne passerait.
    const vus: Array<string | undefined> = [];
    const { deps, trace } = make([auto()], { automations: { markFired: async (_id, _wa, m) => { vus.push(m); return true; } } });
    expect(await runAutomations('t1', MSG, deps)).toBe(1);
    expect(vus).toEqual([undefined]);
    expect(trace.started).toHaveLength(1);
  });
});

/**
 * LA RELANCE CALENDLY (pilote Calendly du CSM, lot A) : décidée par son balayage, lancée par le chemin commun. Une par
 * invitation : le marqueur est l'invitation, comme la date d'un rappel ; ni anti-rebond (le balayage écarte déjà un contact
 * relancé dans le délai), ni une autre automation de relance (l'événement désigne la sienne).
 */
describe('runAutomations : la relance Calendly (calendly_sans_rdv)', () => {
  const RELANCE: AutomationEvent = { kind: 'calendly_sans_rdv', waId: '33611', automationId: 'a1', invitationId: 'inv-1' };
  const autoRelance = (over: Partial<AutomationRow> = {}) => auto({ triggerKind: 'calendly_sans_rdv', triggerConfig: {}, ...over });

  it('🔴 le marqueur d’occurrence est l’invitation : une seconde publication de la même ne démarre rien', async () => {
    const vus: Array<string | undefined> = [];
    const deja = new Set<string>();
    const { deps, trace } = make([autoRelance()], {
      automations: { markFired: async (_id, _wa, m) => { vus.push(m); if (deja.has(m ?? '')) return false; deja.add(m ?? ''); return true; } },
    });
    expect(await runAutomations('t1', RELANCE, deps)).toBe(1);
    expect(await runAutomations('t1', RELANCE, deps)).toBe(0);
    expect(vus).toEqual(['inv-1', 'inv-1']);
    expect(trace.started).toHaveLength(1);
  });

  it('🔴 aucun anti-rebond : un contact tiré il y a une minute est relancé pour une AUTRE invitation', async () => {
    let lu = 0;
    const { deps, trace } = make([autoRelance({ cooldownSeconds: 3600 })], {
      automations: { lastFiredAt: async () => { lu += 1; return new Date(T - 60_000); } },
    });
    expect(await runAutomations('t1', { ...RELANCE, invitationId: 'inv-2' }, deps)).toBe(1);
    expect(lu).toBe(0);
    expect(trace.started).toHaveLength(1);
  });

  it('seule l’automation désignée part, jamais une autre relance de l’espace', async () => {
    const { deps, trace } = make([autoRelance({ id: 'a2' }), autoRelance()]);
    expect(await runAutomations('t1', RELANCE, deps)).toBe(1);
    expect(trace.fired).toEqual(['a1']);
  });

  it('un événement d’un autre type ne la lance pas', async () => {
    const { deps, trace } = make([autoRelance()]);
    expect(await runAutomations('t1', MSG, deps)).toBe(0);
    expect(trace.started).toEqual([]);
  });
});

/**
 * L'ACCORD D'UNE AUTOMATION ATTESTÉE (lot 3b du plan mm-hubspot du 2026-11-02, décision 8). Ce que ces tests tiennent :
 *  1. l'accord s'écrit, avec la source `automation:<id>`, pour une automation attestée SEULEMENT ;
 *  2. APRÈS l'anti-rebond, la condition et le plafond (jamais sur un contact que l'automation ne touche pas) ;
 *  3. AVANT `markFired` : une écriture qui échoue ne consomme pas l'anti-rebond, et rien ne part ;
 *  4. un STOP n'est jamais levé : le câblage passe par `appliquerConsentement` (autorité `api`), journalisé `automation`.
 */
describe('runAutomations : l’accord marketing d’une automation attestée', () => {
  const ATTESTEE = { par: 'u1', email: 'marie@exemple.fr', le: new Date(T - 86_400_000) };

  function avecAccord(rows: AutomationRow[], over: Surcharges = {}, issue: Awaited<ReturnType<AutomationRunnerDeps['ecrireAccord']>> = 'change') {
    const ordre: string[] = [];
    const accords: Array<{ tenantId: string; waId: string; source: string }> = [];
    const m = make(rows, {
      ecrireAccord: async (tenantId, waId, source) => { ordre.push('accord'); accords.push({ tenantId, waId, source }); return issue; },
      startWorkflow: async () => { ordre.push('start'); return true; },
      ...over,
      automations: { markFired: async () => { ordre.push('markFired'); return true; }, ...over.automations },
    });
    return { ...m, ordre, accords };
  }

  it('🔴 attestée : l’accord s’écrit avec sa source, AVANT markFired et le démarrage', async () => {
    const { deps, ordre, accords } = avecAccord([auto({ id: 'a7', accordMarketing: ATTESTEE })]);
    expect(await runAutomations('t1', MSG, deps)).toBe(1);
    expect(accords).toEqual([{ tenantId: 't1', waId: '33611', source: 'automation:a7' }]);
    expect(ordre).toEqual(['accord', 'markFired', 'start']);
  });

  it('🔴 non attestée : aucune écriture d’accord', async () => {
    const { deps, accords, ordre } = avecAccord([auto({ accordMarketing: null })]);
    expect(await runAutomations('t1', MSG, deps)).toBe(1);
    expect(accords).toEqual([]);
    expect(ordre).toEqual(['markFired', 'start']);
  });

  it('🔴 en anti-rebond, hors condition ou au plafond : AUCUN accord écrit', async () => {
    const attestee = auto({ accordMarketing: ATTESTEE });
    const rebond = avecAccord([attestee], { automations: { lastFiredAt: async () => new Date(T - 60_000) } });
    const condition = avecAccord([auto({ accordMarketing: ATTESTEE, conditionGroup: { match: 'all', clauses: [{ kind: 'tag', op: 'has', tag: 'vip' }] } })]);
    const plafond = avecAccord([attestee], { automations: { firedSince: async () => 200 }, maxFiresPerHour: 200 });
    for (const [nom, cas] of Object.entries({ rebond, condition, plafond })) {
      expect(await runAutomations('t1', MSG, cas.deps), nom).toBe(0);
      expect(cas.accords, nom).toEqual([]);
    }
  });

  it('🔴 une écriture qui échoue ne consomme PAS l’anti-rebond, et rien ne part', async () => {
    const { deps, trace } = make([auto({ accordMarketing: ATTESTEE })], {
      ecrireAccord: async () => { throw new Error('base indisponible'); },
    });
    expect(await runAutomations('t1', MSG, deps)).toBe(0);
    expect(trace.fired).toEqual([]);
    expect(trace.started).toEqual([]);
  });

  it('un contact désabonné (`refuse`) : le scénario part quand même, l’exécuteur l’écartera', async () => {
    const { deps, ordre } = avecAccord([auto({ accordMarketing: ATTESTEE })], {}, 'refuse');
    expect(await runAutomations('t1', MSG, deps)).toBe(1);
    expect(ordre).toEqual(['accord', 'markFired', 'start']);
  });
});

describe('ecrivainDAccord : le câblage de l’accord', () => {
  /** Un dépôt dont la méthode lit `this` : un câblage qui la détacherait lèverait ici. */
  class Fiches {
    constructor(private readonly ids: Record<string, string>) {}
    async findIdByWaId(_t: string, waId: string): Promise<string | null> { return this.ids[waId] ?? null; }
  }

  function monter(issue: IssueConsentement) {
    const ecrits: Array<{ tenantId: string; contactId: string; statut: string; source: string }> = [];
    const audits: unknown[] = [];
    const consentement = depsConsentementDe(
      { ecrireConsentementParId: async (tenantId, contactId, statut, source) => { ecrits.push({ tenantId, contactId, statut, source }); return issue; } },
      async (_t, acteur, action, cible, detail) => { audits.push({ acteur, action, cible, detail }); },
    );
    return { ecrire: ecrivainDAccord(new Fiches({ '33611': 'fiche-1' }), consentement), ecrits, audits };
  }

  it('🔴 pose `opted_in` sur la fiche du numéro, et le journal dit l’origine `automation`, pas `api`', async () => {
    const { ecrire, ecrits, audits } = monter('change');
    expect(await ecrire('t1', '33611', 'automation:a7')).toBe('change');
    expect(ecrits).toEqual([{ tenantId: 't1', contactId: 'fiche-1', statut: 'opted_in', source: 'automation:a7' }]);
    expect(audits).toEqual([{
      acteur: { userId: null, email: null }, action: 'contact.optin',
      cible: { kind: 'contact', id: 'fiche-1' }, detail: { source: 'automation', consentSource: 'automation:a7' },
    }]);
  });

  it('🔴 un STOP rend `refuse`, sans trace d’un accord', async () => {
    const { ecrire, audits } = monter('refuse');
    expect(await ecrire('t1', '33611', 'automation:a7')).toBe('refuse');
    expect(audits).toEqual([]);
  });

  it('un numéro sans fiche : `inconnu`, rien d’écrit', async () => {
    const { ecrire, ecrits } = monter('change');
    expect(await ecrire('t1', '33699', 'automation:a7')).toBe('inconnu');
    expect(ecrits).toEqual([]);
  });

  it('la source tient dans la borne d’une source de consentement (100)', () => {
    expect(sourceAccordAutomation('0b7e2c1a-4d5e-4f60-8a9b-1c2d3e4f5a6b').length).toBeLessThanOrEqual(100);
  });

  it('🔴 le worker le câble sur le consentement PARTAGÉ (`depsConsentementDe`), et son journal reçoit le détail', () => {
    // Test de source, comme `tests/v1-cablage.test.ts` : une flèche du journal à quatre paramètres compilerait et
    // avalerait le détail (l'origine `automation` et la source), en silence.
    const worker = readFileSync(new URL('../src/worker.ts', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(worker).toMatch(/ecrireAccord: ecrivainDAccord\(contactStore, depsConsentementDe\(\s*contactStore,\s*\(tenant, actor, action, target, detail\) => auditStore\.record\(tenant, actor, action, target, detail\),\s*\)\)/);
  });
});

describe('les automations non parties : la raison au journal des échecs de scénario (plan 2026-12-16)', () => {
  type Ligne = { tenantId: string; waId: string; workflowId: string; erreur: string };
  const espion = () => {
    const lignes: Ligne[] = [];
    return { lignes, journaliserRefusDeDepart: async (e: Ligne) => { lignes.push(e); } };
  };
  const BLOC_ABSENT = 'le bloc de départ n’existe plus dans le scénario';

  it('un refus de défaut s’écrit, avec l’espace, le contact, le scénario et le nom de l’automation', async () => {
    const j = espion();
    const { deps, trace } = make([auto({ name: 'Relance devis', workflowId: 'wf9' })], {
      startWorkflow: async () => BLOC_ABSENT, journaliserRefusDeDepart: j.journaliserRefusDeDepart,
    });
    expect(await runAutomations('t1', MSG, deps)).toBe(0);
    expect(j.lignes).toEqual([{ tenantId: 't1', waId: '33611', workflowId: 'wf9', erreur: `automation « Relance devis » : ${BLOC_ABSENT}` }]);
    expect(trace.cleared).toEqual(['a1']);
  });

  it('un refus normal, un départ réussi, un scénario inconnu ou une exception ne s’écrivent pas', async () => {
    for (const issue of [...REFUS_DE_DEPART_NORMAUX.map((r) => r.texte), 'tour perdu pendant les effets (bail repris)', true, false]) {
      const j = espion();
      const { deps } = make([auto()], { startWorkflow: async () => issue, journaliserRefusDeDepart: j.journaliserRefusDeDepart });
      await runAutomations('t1', MSG, deps);
      expect(j.lignes, String(issue)).toEqual([]);
    }
    const j = espion();
    const { deps } = make([auto()], {
      startWorkflow: async () => { throw new Error('scénario cassé'); }, journaliserRefusDeDepart: j.journaliserRefusDeDepart,
    });
    await runAutomations('t1', MSG, deps);
    expect(j.lignes).toEqual([]);
  });

  it('un réglage de l’espace, même composé derrière le nom du modèle, ne s’écrit pas', async () => {
    for (const issue of [
      `template « relance » : ${new LimiteOffreError('t1', 'envoisModelesMois', 5).message}`,
      'aucun numéro WhatsApp rattaché à ce workspace',
      `template « relance » : aucun numéro WhatsApp rattaché à ce workspace`,
      REFUS_RCS_INJOIGNABLE,
    ]) {
      const j = espion();
      const { deps } = make([auto()], { startWorkflow: async () => issue, journaliserRefusDeDepart: j.journaliserRefusDeDepart });
      await runAutomations('t1', MSG, deps);
      expect(j.lignes, issue).toEqual([]);
    }
  });

  it('un journal qui lève sans promesse : le tir est déjà effacé, l’automation suivante part', async () => {
    const { deps, trace } = make([auto({ id: 'ko' }), auto({ id: 'ok', workflowId: 'wf2' })], {
      startWorkflow: async (d) => (d.workflowId === 'wf1' ? BLOC_ABSENT : true),
      journaliserRefusDeDepart: () => { throw new Error('journal cassé'); },
    });
    expect(await runAutomations('t1', MSG, deps)).toBe(1);
    expect(trace.cleared).toEqual(['ko']);
  });

  it('un journal qui échoue n’empêche ni l’effacement du tir ni l’automation suivante, et le dit tel quel', async () => {
    const erreurs = vi.spyOn(console, 'error').mockImplementation(() => {});
    const started: string[] = [];
    const { deps, trace } = make([auto({ id: 'ko' }), auto({ id: 'ok', workflowId: 'wf2' })], {
      startWorkflow: async (d) => { started.push(d.workflowId); return d.workflowId === 'wf1' ? BLOC_ABSENT : true; },
      journaliserRefusDeDepart: async () => { throw new Error('base indisponible'); },
    });
    expect(await runAutomations('t1', MSG, deps)).toBe(1);
    expect(started).toEqual(['wf1', 'wf2']);
    expect(trace.cleared).toEqual(['ko']);
    // Le journal du conteneur dit ce qui a raté (le journal), pas « automation ignorée » : l'automation a bien été jugée.
    const dits = erreurs.mock.calls.map((c) => String(c[0]));
    erreurs.mockRestore();
    expect(dits.some((d) => d.includes('refus de départ non journalisé'))).toBe(true);
    expect(dits.some((d) => d.includes('ignorée'))).toBe(false);
  });

  it('la liste fermée : chaque refus normal reconnu à son texte de source, un défaut non', () => {
    // Chaque refus normal, pris à sa source et pas dans la liste testée : une entrée retirée se voit.
    for (const texte of [MOTIF_DESABONNE, MOTIF_DESABONNE_RCS, MOTIF_SANS_ACCORD_MARKETING, REFUS_FIL_TENU_OPERATEUR,
      REFUS_FIL_TENU_AUTOMATIQUE, REFUS_EVENEMENT_EN_COURS, REFUS_SCENARIOS_HORS_OFFRE, REFUS_DEJA_NE, REFUS_RCS_INJOIGNABLE]) {
      expect(estUnRefusNormalDeDepart(texte), texte).toBe(true);
    }
    expect(estUnRefusNormalDeDepart('tour perdu pendant les effets (bail repris)')).toBe(true);
    expect(estUnRefusNormalDeDepart(BLOC_ABSENT)).toBe(false);
    // Un modèle illisible chez Meta, traité comme Marketing : peut-être un modèle disparu, il s'écrit (plan 2026-12-16).
    expect(estUnRefusNormalDeDepart(refusDeModeleIllisible('relance'))).toBe(false);
    expect(estUnRefusNormalDeDepart('le scénario ouvre par un message rapide, une question ou un formulaire, impossible hors de la fenêtre de 24 h')).toBe(false);
    // Une égalité, pas un préfixe : un refus qui commencerait par le texte d'un refus normal reste écrit.
    expect(estUnRefusNormalDeDepart(`${MOTIF_DESABONNE} (et autre chose)`)).toBe(false);
  });

  it('le worker branche le journal sur l’écriture dédiée du journal des erreurs', () => {
    const worker = readFileSync(new URL('../src/worker.ts', import.meta.url), 'utf8');
    expect(worker).toMatch(/journaliserRefusDeDepart: \(e: \{[^}]*\}\) => erreursLivraison\.enregistrerRefusDeDepart\(e\)/);
  });
});
