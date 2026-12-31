import { describe, it, expect, vi, afterEach } from 'vitest';
import { CAUSE_FIN_D_ATTENTE, CAUSE_REOUVERTURE } from '../src/inbox/fil';
import { repriseDue } from '../src/inbox/delai-reprise';
import { runControlSweep } from '../src/inbox/control-sweep';
import { poserEnAttente } from '../src/inbox/en-attente';
import { handleWebhookJob, type WebhookJobDeps } from '../src/webhooks/handler';
import { bancDuFil, type EtatDuFil, type OptionsBanc } from './banc-du-fil';
import { aucunEchoCoexistence, aucuneCoupureCoexistence, aucunEspacePlein, aucunNumeroDelie, aucunRoutagePub, aucunSignalReponse, aucuneArriveePub } from './webhook-fixtures';
import { aucunStop } from './consentement';

/**
 * « EN ATTENTE » ET LE FIL (0398, cadrage du 2026-12-31) : tant que l'équipe attend le client, aucun robot ne prend la
 * conversation, et la réponse du client revient à l'équipe quel que soit le temps écoulé. Le module réel
 * (`src/inbox/fil.ts`) sur le banc ; ce que la base écrit : `tests/integration/inbox-en-attente.integration.test.ts`.
 */
afterEach(() => { vi.restoreAllMocks(); });

const HEURE = 3600_000;
const TROIS_JOURS = 72 * HEURE;
const MSG = 'Voici le document demandé';
const il = (ms: number): Date => new Date(Date.now() - ms);
/** Le fil `w`, à l'équipe depuis trois jours : son délai de reprise (deux heures) est échu depuis longtemps. */
const equipe = (o: Omit<OptionsBanc, 'conversations'> = {}, fil: Partial<EtatDuFil> = {}) =>
  bancDuFil({ ...o, conversations: { w: { owner: 'app_human', changedAt: il(TROIS_JOURS), ...fil } } });

describe('le délai de reprise ne court pas sur une conversation « En attente »', () => {
  it('🔴 jamais échu, quel que soit le temps écoulé, daté ou non', () => {
    for (const depuisMs of [0, 2 * HEURE, TROIS_JOURS, null]) {
      expect(repriseDue({ owner: 'app_human', depuisMs, escaladee: false, enAttente: true }, 2 * HEURE), String(depuisMs)).toBe(false);
    }
    expect(repriseDue({ owner: 'app_human', depuisMs: TROIS_JOURS, escaladee: false, enAttente: false }, 2 * HEURE)).toBe(true);
  });

  const balayer = (b: ReturnType<typeof bancDuFil>, enAttente: boolean) => runControlSweep({
    inbox: { listHeldControl: async () => [{ tenantId: 't1', waId: 'w', owner: 'app_human', changedAt: il(TROIS_JOURS), lastMessageAt: il(HEURE), escaladee: false, enAttente }] },
    reglages: { modesParTenant: async () => new Map([['t1', 'mba' as const]]) },
    timeouts: { app_human: 2 * HEURE },
    fil: b.fil,
  });

  it('🔴 le balayage la saute', async () => {
    const b = equipe({}, { enAttente: true });
    expect(await balayer(b, true)).toBe(0);
    expect(b.appels).toEqual([]);
    expect(b.etat('w')?.owner).toBe('app_human');
  });

  it('🔴 mise en attente APRÈS la lecture du lot : rien chez Meta, le fil et le statut restent', async () => {
    const b = equipe({}, { enAttente: true });
    expect(await balayer(b, false)).toBe(0);
    expect(b.appels).toEqual([]);
    expect(b.etat('w')).toMatchObject({ owner: 'app_human', enAttente: true });
    // Témoin : la même conversation sans le statut est rendue.
    const t = equipe();
    expect(await balayer(t, false)).toBe(1);
    expect(t.etat('w')?.owner).toBe('mba');
  });

  it('🔴 mise en attente pendant qu’on attendait l’accusé de la fin d’un scénario : l’agent de Meta ne la prend pas', async () => {
    const b = equipe({}, { enAttente: true, marque: 'wamid.A' });
    await b.fil.remettreSurAccuse('wamid.A');
    expect(b.appels).toEqual([]);
    expect(b.etat('w')?.owner).toBe('app_human');
  });

  /**
   * 🔴 LA POSE ARRIVE ENTRE LA LECTURE ET L'ÉCRITURE (`saufEnAttente`) : la relecture est déjà passée, seule la garde de
   * l'écriture reste. Vérifié dans les deux sens : la garde retirée du geste, le fil part au robot et le statut saute.
   */
  it('🔴 posée pendant l’appel à Meta de la fin d’un scénario : le fil et le statut restent à l’équipe', async () => {
    const b = equipe({ auMeta: (acte) => { if (acte === 'release') b.etat('w')!.enAttente = true; } }, { marque: 'wamid.A' });
    await b.fil.remettreSurAccuse('wamid.A');
    expect(b.appels).toContain('release:w');
    expect(b.etat('w')).toMatchObject({ owner: 'app_human', enAttente: true });
  });

  it('🔴 posée pendant qu’un message au délai échu cherche son robot : aucun robot ne part, le fil reste à l’équipe', async () => {
    const b = equipe({
      mode: 'agent', repondeurAgentId: 'ag-1',
      // Lue après la garde du délai, juste avant la reprise du fil.
      campagne: () => { b.etat('w')!.enAttente = true; return null; },
    });
    await b.fil.remettreSiPersonneNeSuit('t1', 'w', MSG, { rouverte: false });
    expect(b.demarrages).toEqual([]);
    expect(b.etat('w')).toMatchObject({ owner: 'app_human', enAttente: true });
  });
});

/**
 * 🔴 POINT 1 DU PLAN. L'écriture du message efface le statut AVANT que la remise ne lise le fil : c'est elle qui dit
 * `attenteLevee`. Vérifié dans les deux sens : la branche retirée de `remettreSiPersonneNeSuit`, ces cas échouent (le
 * message est confié à un robot, aucune demande).
 */
describe('le client répond à une conversation « En attente »', () => {
  const REPONDEURS: Array<{ nom: string; o: Omit<OptionsBanc, 'conversations'> }> = [
    { nom: 'agent de Meta', o: {} },
    { nom: 'agent IA', o: { mode: 'agent', repondeurAgentId: 'ag-1' } },
    { nom: 'scénario', o: { mode: 'scenario', repondeurWorkflowId: 'wf-1' } },
    { nom: 'équipe', o: { mode: 'equipe' } },
    { nom: 'répondeur désigné par une campagne', o: { campagne: { cible: 'agent', agentId: 'ag-2', nom: 'Rentrée' } } },
  ];
  it.each(REPONDEURS)('🔴 délai écoulé depuis trois jours, répondeur « $nom » : le fil reste à l’équipe, une demande s’ouvre', async ({ o }) => {
    const b = equipe(o);
    await b.fil.remettreSiPersonneNeSuit('t1', 'w', MSG, { rouverte: false, attenteLevee: true });
    expect(b.appels).toEqual([]);
    expect(b.demarrages).toEqual([]);
    expect(b.reclamations).toEqual([]);
    expect(b.etat('w')?.owner).toBe('app_human');
    expect(b.demandes).toEqual([{ waId: 'w', cause: CAUSE_FIN_D_ATTENTE }]);
  });

  it('la demande pose l’escalade : le message suivant reste à l’équipe tant que personne n’a répondu', async () => {
    const b = equipe();
    await b.fil.remettreSiPersonneNeSuit('t1', 'w', MSG, { rouverte: false, attenteLevee: true });
    b.etat('w')!.changedAt = il(TROIS_JOURS);
    await b.fil.remettreSiPersonneNeSuit('t1', 'w', 'Vous l’avez reçu ?', { rouverte: false });
    expect(b.appels).toEqual([]);
    expect(b.etat('w')?.owner).toBe('app_human');
  });

  it('un message qui rouvre et lève à la fois n’ouvre qu’une demande', async () => {
    const b = equipe();
    await b.fil.remettreSiPersonneNeSuit('t1', 'w', MSG, { rouverte: true, attenteLevee: true });
    expect(b.demandes).toHaveLength(1);
    expect(CAUSE_FIN_D_ATTENTE).not.toBe(CAUSE_REOUVERTURE);
  });

  it('un robot a repris le fil entre l’écriture et la remise : la remise suit son cours, sans demande', async () => {
    const b = bancDuFil({ conversations: { w: { owner: 'app_workflow' } } });
    await b.fil.remettreSiPersonneNeSuit('t1', 'w', MSG, { rouverte: false, attenteLevee: true });
    expect(b.demandes).toEqual([]);
    expect(b.etat('w')?.owner).toBe('mba');
  });

  it('🔴 le message rendu par un parcours d’événement emporte l’information', async () => {
    const b = equipe({ mode: 'agent', repondeurAgentId: 'ag-1', enAttente: true });
    expect(await b.fil.remettreLeClicHorsParcours('t1', 'w', 'wamid.C', { rouverte: false, attenteLevee: true, redelivre: false })).toBe('confie');
    expect(b.demandes).toEqual([{ waId: 'w', cause: CAUSE_FIN_D_ATTENTE }]);
    expect(b.demarrages).toEqual([]);
  });

  /** Du webhook à la demande, sur le vrai job : `attentesLevees` retiré du passage à la remise, le premier cas échoue. */
  const WA = '33612345678';
  const job = async (message: Record<string, unknown>) => {
    const b = bancDuFil({ conversations: { [WA]: { owner: 'app_human', changedAt: il(TROIS_JOURS) } } });
    const avances: Array<boolean | undefined> = [];
    const deps: WebhookJobDeps = {
      store: { insertEvent: async () => true },
      inbox: { recordInbound: async () => ({ rouverte: false, attenteLevee: true }), phoneNumberTenant: async () => 't1' },
      arriveesPub: aucuneArriveePub, routagePub: aucunRoutagePub, signalReponse: aucunSignalReponse, numerosDelies: aucunNumeroDelie,
      espacesPleins: aucunEspacePlein, inboundOptOut: aucunStop, detenteur: b.fil, echosCoexistence: aucunEchoCoexistence, coupuresCoexistence: aucuneCoupureCoexistence,
      listeALArrivee: { standbyPourNous: async () => true, presents: (t, w) => b.liste.presents(t, w) },
      workflowAdvance: { advance: async (_t, _w, _m, _b, entrant) => { avances.push(entrant.attenteLevee); return false; } },
      remiseMbaEntrant: { remettre: b.fil.remettreSiPersonneNeSuit },
    };
    await handleWebhookJob({
      entry: [{ id: 'waba1', changes: [{ field: 'messages', value: { metadata: { phone_number_id: 'pn1' }, contacts: [{ wa_id: WA }], messages: [{ from: WA, timestamp: '1789465356', ...message }] } }] }],
    }, deps);
    return { b, avances };
  };

  it('🔴 sur le vrai job : l’avance et la remise le savent, l’équipe garde le client', async () => {
    const { b, avances } = await job({ id: 'wamid.1', type: 'text', text: { body: MSG } });
    expect(avances).toEqual([true]);
    expect(b.demandes).toEqual([{ waId: WA, cause: CAUSE_FIN_D_ATTENTE }]);
    expect(b.appels).toEqual([]);
    expect(b.etat(WA)?.owner).toBe('app_human');
  });
});

describe('poserEnAttente : prendre le fil, puis poser', () => {
  const CONV = '00000000-0000-4000-8000-0000000000c1';
  const PAR = { collaborateur: 'u1' };
  const monter = (
    o: OptionsBanc, issue: 'fait' | 'inconnue' | 'pas_a_l_equipe' | 'client_a_ecrit' = 'fait', refus: 'client_a_ecrit' | null = null,
  ) => {
    const b = bancDuFil(o);
    const poses: unknown[][] = [];
    const lus: unknown[] = [];
    const deps = {
      conversations: {
        avantMiseEnAttente: async (t: string, id: string, vu?: string) => { lus.push(vu); return id === CONV && t === 't1' ? { waId: 'w', refus } : null; },
        // Le détenteur au moment de poser : la prise doit être faite.
        mettreEnAttente: async (...a: unknown[]) => { poses.push([...a, b.etat('w')?.owner]); return issue; },
      },
      fil: b.fil,
    };
    return { b, poses, lus, poser: (id = CONV, t = 't1', vu?: string) => poserEnAttente(deps as Parameters<typeof poserEnAttente>[0], t, id, PAR, vu) };
  };

  it('🔴 un fil de robot : pris d’abord, signé de la personne, puis posé', async () => {
    for (const owner of ['app_workflow', 'mba'] as const) {
      const m = monter({ conversations: { w: { owner } }, surLaListe: ['w'] });
      expect(await m.poser(), owner).toBe('fait');
      expect(m.b.appels, owner).toEqual(['retrait:w']);
      expect(m.b.ecritures.map((e) => [e.owner, e.opts?.par]), owner).toEqual([['app_human', PAR]]);
      expect(m.poses, owner).toEqual([['t1', CONV, true, PAR, undefined, 'app_human']]);
    }
  });

  it('🔴 Meta refuse la prise : rien n’est posé', async () => {
    const m = monter({ conversations: { w: { owner: 'mba' } }, surLaListe: ['w'], retrait: ['refuse'] });
    expect(await m.poser()).toBe('prise_refusee');
    expect(m.poses).toEqual([]);
    expect(m.b.etat('w')?.owner).toBe('mba');
  });

  it('un scénario reprend le fil entre la prise et la pose : une prise refusée', async () => {
    expect(await monter({ conversations: { w: { owner: 'app_workflow' } } }, 'pas_a_l_equipe').poser()).toBe('prise_refusee');
  });

  it('🔴 un fil déjà à l’équipe : aucun appel à Meta, sauf si le contact est resté sur la liste de son agent', async () => {
    const m = monter({ conversations: { w: { owner: 'app_human' } } });
    expect(await m.poser()).toBe('fait');
    expect(m.b.appels).toEqual([]);
    expect(m.b.ecritures).toEqual([]);
    const reste = monter({ conversations: { w: { owner: 'app_human' } }, surLaListe: ['w'] });
    expect(await reste.poser()).toBe('fait');
    expect(reste.b.appels).toEqual(['retrait:w']);
  });

  it('🔴 le client a écrit depuis : refusé AVANT toute prise, rien chez Meta ni chez nous', async () => {
    const VU = '2026-12-31T10:00:00.000000Z';
    const m = monter({ conversations: { w: { owner: 'mba' } }, surLaListe: ['w'] }, 'fait', 'client_a_ecrit');
    expect(await m.poser(CONV, 't1', VU)).toBe('client_a_ecrit');
    expect(m.lus).toEqual([VU]);
    expect(m.b.appels).toEqual([]);
    expect(m.b.ecritures).toEqual([]);
    expect(m.poses).toEqual([]);
    // Il écrit pendant la prise : l'écriture, qui reçoit la même précondition, le voit et le dit.
    const pendant = monter({ conversations: { w: { owner: 'mba' } } }, 'client_a_ecrit');
    expect(await pendant.poser(CONV, 't1', VU)).toBe('client_a_ecrit');
    expect(pendant.poses[0]![4]).toBe(VU);
  });

  it('une conversation inconnue, ou d’un autre espace : rien n’est pris', async () => {
    const m = monter({ conversations: { w: { owner: 'mba' } }, surLaListe: ['w'] });
    expect(await m.poser('00000000-0000-4000-8000-0000000000ff')).toBe('inconnue');
    expect(await m.poser(CONV, 't2')).toBe('inconnue');
    expect(m.b.appels).toEqual([]);
    expect(m.poses).toEqual([]);
  });
});
