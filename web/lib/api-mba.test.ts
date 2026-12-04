import { describe, expect, it } from 'vitest';
import { conversationsMba, historiqueMbaIndisponible, type EssaiMba } from './api-mba';

describe('contrat des mutations MBA dans la console', () => {
  it('distingue une mutation appliquée dont seul l’historique est indisponible', () => {
    expect(historiqueMbaIndisponible({ deleted: 'f1', avertissements: ['historique_indisponible'] })).toBe(true);
    expect(historiqueMbaIndisponible({ deleted: 'f1' })).toBe(false);
    expect(historiqueMbaIndisponible(null)).toBe(false);
  });
});

describe('les essais précédents de l’onglet Tester', () => {
  const tour = (id: string, conversationId: string | null): EssaiMba => ({
    id, conversationId, message: `question ${id}`, reponse: `réponse ${id}`, raisonPassage: null, raisonSansReponse: null,
    createdAt: '2026-12-04T10:00:00.000Z',
  });
  // Du plus récent au plus ancien, comme le serveur les rend : deux conversations entremêlées et un tour sans conversation.
  const essais = [tour('e5', 'c2'), tour('e4', 'c1'), tour('e3', null), tour('e2', 'c2'), tour('e1', 'c1')];

  it('groupe par conversation, la plus récente d’abord, ses tours dans l’ordre joué', () => {
    expect(conversationsMba(essais).map((c) => [c.cle, c.tours.map((t) => t.id)])).toEqual([
      ['c2', ['e2', 'e5']],
      ['c1', ['e1', 'e4']],
      ['essai:e3', ['e3']],
    ]);
  });

  it('écarte la conversation affichée au-dessus, et rien d’autre', () => {
    expect(conversationsMba(essais, 'c2').map((c) => c.cle)).toEqual(['c1', 'essai:e3']);
    expect(conversationsMba(essais, 'inconnue')).toHaveLength(3);
  });

  it('ne modifie pas la liste reçue', () => {
    const copie = [...essais];
    conversationsMba(essais);
    expect(essais).toEqual(copie);
  });
});
