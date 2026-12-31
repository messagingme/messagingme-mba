import { describe, it, expect } from 'vitest';
import { bancDuFil, type OptionsBanc } from './banc-du-fil';
import { creerDemarreurRepondeur } from '../src/repondeur/demarrer';
import { runControlSweep } from '../src/inbox/control-sweep';
import { ficheVide } from '../src/agent/fiche';

/**
 * « QUI RÉPOND AU CLIENT » S'APPLIQUE QUEL QUE SOIT LE CANAL D'ENTRÉE (décision de Julien du 2026-12-23) : un visiteur du
 * site suit le même réglage qu'un contact WhatsApp. Une seule différence, imposée par Meta : son agent ne parle que sur
 * WhatsApp. Pour un visiteur, il se lit donc éteint, comme hors de l'offre, et la conversation va à l'équipe.
 *
 * Chaque cas porte son témoin WhatsApp : la même situation, le même appel, sur un numéro.
 */

const T = 't1';
const W = '33611223344';
const V = 'site_0123456789abcdef0123456789abcdef';
const MSG = 'Bonjour, je voudrais un devis';

const libres = { conversations: { [W]: { owner: 'app_workflow' as const }, [V]: { owner: 'app_workflow' as const } } };
const remettre = (b: ReturnType<typeof bancDuFil>, waId: string) =>
  b.fil.remettreSiPersonneNeSuit(T, waId, MSG, { rouverte: false, messageDeclencheur: 'm-1' });

describe('un visiteur que personne ne tient, mode par mode', () => {
  it('agent IA, scénario, application : le même robot part, sur le même message', async () => {
    const modes: OptionsBanc[] = [
      { mode: 'agent', repondeurAgentId: 'ag-1' },
      { mode: 'scenario', repondeurWorkflowId: 'wf-1' },
      { mode: 'application', repondeurAdresseId: 'ad-1' },
    ];
    for (const o of modes) {
      const b = bancDuFil({ ...libres, ...o });
      await remettre(b, W);
      await remettre(b, V);
      const partis = [...b.demarrages, ...b.lancementsScenario, ...b.demandesApplication];
      expect(partis.map((p) => p.waId), o.mode).toEqual([W, V]);
      expect({ ...partis[1], waId: W }, o.mode).toEqual(partis[0]);
      expect(b.appels, o.mode).toEqual([]);
    }
  });

  it('équipe : la même demande et la même marque', async () => {
    const b = bancDuFil({ ...libres, mode: 'equipe' });
    await remettre(b, W);
    await remettre(b, V);
    expect(b.ecritures).toHaveLength(2);
    expect({ ...b.ecritures[1], waId: W }).toEqual(b.ecritures[0]);
  });

  it('🔴 agent de Meta : WhatsApp lui est confié, le visiteur va à l’équipe, sans un appel à Meta', async () => {
    const b = bancDuFil({ ...libres, mode: 'mba' });
    await remettre(b, V);
    expect(b.appels).toEqual([]);
    expect(b.etat(V)?.owner).toBe('app_human');
    expect(b.etat(V)?.escaladeeLe).not.toBeNull();
    await remettre(b, W);
    expect(b.appels).toEqual([`ajout:${W}`, `release:${W}`, `evenement:${W}`]);
    expect(b.etat(W)?.owner).toBe('mba');
  });

  it('🔴 aucun numéro, ou un numéro suspendu : WhatsApp se tait, le site répond', async () => {
    for (const o of [{ numero: null }, { numeroBloque: true }]) {
      const b = bancDuFil({ ...libres, mode: 'agent', repondeurAgentId: 'ag-1', ...o });
      await remettre(b, W);
      expect(b.demarrages, JSON.stringify(o)).toEqual([]);
      await remettre(b, V);
      expect(b.demarrages.map((d) => d.waId), JSON.stringify(o)).toEqual([V]);
    }
  });

  it('un visiteur bloqué n’est confié à aucun robot, comme sur WhatsApp', async () => {
    const b = bancDuFil({ ...libres, mode: 'agent', repondeurAgentId: 'ag-1', bloques: [W, V] });
    await remettre(b, W);
    await remettre(b, V);
    expect(b.demarrages).toEqual([]);
  });

  it('un opérateur dans son délai garde le visiteur ; délai écoulé, le robot le reprend', async () => {
    const b = bancDuFil({ mode: 'agent', repondeurAgentId: 'ag-1', conversations: { [V]: { owner: 'app_human' } } });
    await remettre(b, V);
    expect(b.demarrages).toEqual([]);
    b.lignes.get(V)!.changedAt = null;
    await remettre(b, V);
    expect(b.demarrages).toHaveLength(1);
  });
});

describe('les autres gestes, l’agent de Meta étant le répondeur', () => {
  it('🔴 « Rendre la main » : WhatsApp revient à l’agent de Meta, le visiteur aux robots de la console', async () => {
    const b = bancDuFil({ mode: 'mba', conversations: { [W]: { owner: 'app_human' }, [V]: { owner: 'app_human' } } });
    expect(await b.fil.rendreLaMain(T, V, { collaborateur: 'u1' })).toBe('app_workflow');
    expect(await b.fil.rendreLaMainSousConsentement(T, V, { collaborateur: 'u1' })).toBe('app_workflow');
    expect(b.appels).toEqual([]);
    expect(await b.fil.rendreLaMain(T, W, { collaborateur: 'u1' })).toBe('mba');
  });

  it('🔴 le bloc « Envoyer au MBA » : le visiteur va à l’équipe, et rien ne prétend que l’agent de Meta est éteint', async () => {
    const b = bancDuFil({ ...libres, mode: 'mba' });
    expect(await b.fil.envoyerAuMba(T, V, { contenu: MSG, cause: 'automatique : scénario Devis' })).toBe('hors_whatsapp');
    expect(b.appels).toEqual([]);
    expect(b.indisponibles).toEqual([]);
    expect(b.ecritures).toMatchObject([{ waId: V, owner: 'app_human', opts: { escalade: true, ouvreUneDemande: true, par: { cause: 'automatique : scénario Devis' } } }]);
    expect(await b.fil.envoyerAuMba(T, W, { contenu: MSG, cause: 'automatique : scénario Devis' })).toBe('confie');
  });

  it('🔴 le balayage : un fil inactif de WhatsApp va à l’agent de Meta, celui d’un visiteur aux robots', async () => {
    const b = bancDuFil({ mode: 'mba', conversations: { [W]: { owner: 'app_human' }, [V]: { owner: 'app_human' } } });
    const ilYAUneHeure = new Date(Date.now() - 3600_000);
    const rendues = await runControlSweep({
      inbox: { listHeldControl: async () => [W, V].map((waId) => ({ tenantId: T, waId, owner: 'app_human' as const, changedAt: ilYAUneHeure, lastMessageAt: ilYAUneHeure, escaladee: false, enAttente: false })) },
      timeouts: { app_human: 60_000 },
      reglages: { modesParTenant: async () => new Map([[T, 'mba' as const]]) },
      fil: b.fil,
    });
    expect(rendues).toBe(2);
    expect(b.etat(W)?.owner).toBe('mba');
    expect(b.etat(V)?.owner).toBe('app_workflow');
    expect(b.appels.some((a) => a.includes(V))).toBe(false);
  });
});

describe('le démarreur du répondeur', () => {
  it('🔴 la ligne de crédit à sec arrête l’agent sur WhatsApp, pas sur le site : rien n’y passe', async () => {
    const lances: string[] = [];
    const d = creerDemarreurRepondeur({
      agents: { complet: async () => ({ id: 'ag-1', status: 'active' as const, contenu: ficheVide() }) },
      acces: { acces: async () => 'ok' as const },
      scenarios: { assurerScenarioSysteme: async () => 'w-sys' },
      lancements: { lancer: (async (x: { waId: string }) => { lances.push(x.waId); return true; }) as never },
      gatewayDisponible: true,
      alerteCredit: { alerter: async () => {} },
      creditWhatsapp: { bloque: async () => true },
    });
    expect(await d.demarrer(T, W, { agentId: 'ag-1', messageDeclencheur: null })).toBe('credit_whatsapp_epuise');
    expect(await d.demarrer(T, V, { agentId: 'ag-1', messageDeclencheur: null })).toBe('parti');
    expect(lances).toEqual([V]);
  });
});
