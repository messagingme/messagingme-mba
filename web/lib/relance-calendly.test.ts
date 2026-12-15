import { describe, expect, it } from 'vitest';
import type { WorkflowGraph } from './api';
import {
  RELANCE_PAR_DEFAUT, blocsDInvitation, configDeRelance, decisionLisible, delaiDeRelanceValide, etatARegarder, idsDuScenario,
  memeRelance, reglageDeRelance,
} from './relance-calendly';

/**
 * LA RELANCE CALENDLY DANS LA CONSOLE (pilote Calendly du CSM, lot E) : ce que le formulaire propose, ce qu'il envoie, et ce
 * que la carte Calendly dit des décisions.
 */
const graphe = (nodes: Array<{ id: string; type: string; data?: Record<string, unknown> }>, edges: Array<{ source: string; target: string }> = []) =>
  ({ nodes, edges }) as unknown as WorkflowGraph;

describe('blocsDInvitation', () => {
  it('🔴 seuls les modèles et les messages rapides, ceux dont le bouton Calendly porte la marque du contact', () => {
    const g = graphe([
      { id: 'n1', type: 'template', data: { templateName: 'invitation_rdv' } },
      { id: 'n2', type: 'tag' },
      { id: 'n3', type: 'quick_message', data: { body: 'Choisissez votre créneau' } },
      { id: 'n4', type: 'question', data: { body: 'Votre jour ?' } },
      { id: 'n5', type: 'email' },
    ], [{ source: 'n1', target: 'n2' }, { source: 'n2', target: 'n3' }, { source: 'n3', target: 'n4' }, { source: 'n4', target: 'n5' }]);
    expect(blocsDInvitation(g, null, 'fr')).toEqual([
      { id: 'n1', titre: 'invitation_rdv', brouillon: false, calendly: null },
      { id: 'n3', titre: 'Choisissez votre créneau', brouillon: false, calendly: false },
    ]);
  });

  it('ceux de la version publiée d’abord, puis ceux du seul brouillon, sans doublon', () => {
    const publie = graphe([{ id: 'n1', type: 'template', data: { templateName: 'invitation_rdv' } }]);
    const brouillon = graphe([
      { id: 'n1', type: 'template', data: { templateName: 'invitation_rdv_v2' } },
      { id: 'n9', type: 'quick_message', data: { body: 'Nouveau lien' } },
    ]);
    expect(blocsDInvitation(publie, brouillon, 'fr')).toEqual([
      { id: 'n1', titre: 'invitation_rdv', brouillon: false, calendly: null },
      { id: 'n9', titre: 'Nouveau lien', brouillon: true, calendly: false },
    ]);
  });

  it('le message rapide dont le bouton ouvre une page Calendly se signale ; un autre lien, ou l’API de Calendly, non', () => {
    const g = graphe([
      { id: 'q1', type: 'quick_message', data: { body: 'Réservez', lienUrl: 'https://calendly.com/cabinet/30min' } },
      { id: 'q2', type: 'quick_message', data: { body: 'Notre site', lienUrl: 'https://exemple.fr/rdv' } },
      { id: 'q3', type: 'quick_message', data: { body: 'API', lienUrl: 'https://api.calendly.com/x' } },
    ]);
    expect(blocsDInvitation(g, null, 'fr').map((b) => [b.id, b.calendly])).toEqual([['q1', true], ['q2', false], ['q3', false]]);
  });

  it('le nom donné au bloc l’emporte ; deux blocs au même titre se distinguent par leur code, sinon par leur rang', () => {
    const g = graphe([
      { id: 'a', type: 'template', data: { templateName: 'invitation_rdv', code: 'B1' } },
      { id: 'b', type: 'template', data: { templateName: 'invitation_rdv', code: 'B4' } },
      { id: 'c', type: 'template', data: { templateName: 'invitation_rdv', name: 'Invitation du lundi' } },
      { id: 'd', type: 'quick_message', data: { body: 'Réservez' } },
      { id: 'e', type: 'quick_message', data: { body: 'Réservez' } },
    ]);
    expect(blocsDInvitation(g, null, 'fr').map((b) => b.titre)).toEqual([
      'invitation_rdv · B1', 'invitation_rdv · B4', 'Invitation du lundi', 'Réservez · 1', 'Réservez · 2',
    ]);
  });

  it('les identifiants de tous les blocs, publiés et du brouillon, de tout type', () => {
    expect(idsDuScenario(graphe([{ id: 'n1', type: 'template' }, { id: 'n2', type: 'tag' }]), graphe([{ id: 'n2', type: 'tag' }, { id: 'n3', type: 'question' }])))
      .toEqual(['n1', 'n2', 'n3']);
    expect(idsDuScenario(null, undefined)).toEqual([]);
  });

  it('un graphe absent ou illisible ne propose rien', () => {
    expect(blocsDInvitation(undefined, null, 'fr')).toEqual([]);
    expect(blocsDInvitation({} as WorkflowGraph, undefined, 'fr')).toEqual([]);
  });
});

describe('le délai', () => {
  it('🔴 les bornes du serveur : de 5 minutes à 30 jours, un entier positif', () => {
    expect(delaiDeRelanceValide(5, 'minutes')).toBe(true);
    expect(delaiDeRelanceValide(4, 'minutes')).toBe(false);
    expect(delaiDeRelanceValide(30, 'jours')).toBe(true);
    expect(delaiDeRelanceValide(31, 'jours')).toBe(false);
    expect(delaiDeRelanceValide(720, 'heures')).toBe(true);
    expect(delaiDeRelanceValide(721, 'heures')).toBe(false);
    expect(delaiDeRelanceValide(0, 'heures')).toBe(false);
    expect(delaiDeRelanceValide(1.5, 'heures')).toBe(false);
    expect(delaiDeRelanceValide(Number.NaN, 'heures')).toBe(false);
  });
});

describe('le réglage', () => {
  it('relu d’une automation, puis renvoyé avec les quatre clés que la route juge, rien d’autre', () => {
    const lu = reglageDeRelance({ invitationWorkflowId: 'wf-inv', invitationNodeId: 'n1', delai: 10, unite: 'minutes', autre: 1 });
    expect(lu).toEqual({ invitationWorkflowId: 'wf-inv', invitationNodeId: 'n1', delai: 10, unite: 'minutes' });
    expect(configDeRelance(lu)).toEqual({ invitationWorkflowId: 'wf-inv', invitationNodeId: 'n1', delai: 10, unite: 'minutes' });
  });

  it('un réglage illisible prend les valeurs d’une relance neuve (24 heures)', () => {
    expect(reglageDeRelance({ delai: -3, unite: 'semaines' })).toEqual(RELANCE_PAR_DEFAUT);
  });

  it('🔴 « 24 heures » vaut « 1 jour » ; un autre délai, un autre bloc ou un autre scénario ne relancent pas pareil', () => {
    const a = { invitationWorkflowId: 'WF-INV', invitationNodeId: 'n1', delai: 24, unite: 'heures' as const };
    expect(memeRelance(a, { ...a, invitationWorkflowId: 'wf-inv', delai: 1, unite: 'jours' })).toBe(true);
    expect(memeRelance(a, { ...a, delai: 2 })).toBe(false);
    expect(memeRelance(a, { ...a, invitationNodeId: 'n2' })).toBe(false);
    expect(memeRelance(a, { ...a, invitationWorkflowId: 'wf-autre' })).toBe(false);
  });
});

describe('les décisions dites en clair', () => {
  it('le nombre, l’état accordé, et la cause', () => {
    expect(decisionLisible({ etat: 'relancee', motif: null, nombre: 2 }, 'fr')).toBe('2 relancées');
    expect(decisionLisible({ etat: 'suspendue', motif: 'jeton_refuse', nombre: 1 }, 'fr')).toBe('1 suspendue (Calendly refuse le jeton)');
    expect(decisionLisible({ etat: 'ignoree', motif: 'a_reserve', nombre: 3 }, 'en')).toBe('3 skipped (booked since the invitation)');
  });

  it('un état inconnu (une API plus récente que l’écran) est laissé de côté ; une cause inconnue se dit telle quelle', () => {
    expect(decisionLisible({ etat: 'nouvel_etat', motif: null, nombre: 1 }, 'fr')).toBeNull();
    expect(decisionLisible({ etat: 'suspendue', motif: 'nouvelle_cause', nombre: 1 }, 'fr')).toBe('1 suspendue (nouvelle_cause)');
  });

  it('une relance à regarder dit son état et sa cause', () => {
    expect(etatARegarder('suspendue', 'abonnement_inactif', 'fr')).toBe('suspendue : l’abonnement aux réservations est coupé');
    expect(etatARegarder('abandonnee', null, 'fr')).toBe('abandonnée : cause inconnue');
    expect(etatARegarder('non_partie', null, 'fr')).toContain('plafond par heure');
  });
});
