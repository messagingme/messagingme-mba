import { describe, expect, it } from 'vitest';
import { creerExecuteurCsm, executeurSansOutils, resultatDeLaReponse } from '../src/csm/console/executeur';
import { outilsDuCsmConsole } from '../src/csm/console/outils';
import type { DepsMcp } from '../src/mcp/outils';

/**
 * L'EXÉCUTEUR DES OUTILS DU CSM DE LA CONSOLE (lot 4, livraison 4.2) : la réponse JSON-RPC du serveur MCP lue en résultat
 * d'outil, et la liste réelle que `tools/list` rend, réduite aux outils de la console.
 */

describe('la réponse du serveur MCP, lue en résultat d’outil', () => {
  it('les blocs de texte se joignent, et le bloc de l’écran se lit à part', () => {
    const r = resultatDeLaReponse({ jsonrpc: '2.0', id: 1, result: { content: [
      { type: 'text', text: '{"id":"s1"}' }, { type: 'text', text: '{"ecran":"https://console.example/scenarios/s1"}' },
      { type: 'text', text: 'Rappel : votre abonnement' },
    ], isError: false } });
    expect(r).toEqual({ texte: '{"id":"s1"}\n{"ecran":"https://console.example/scenarios/s1"}\nRappel : votre abonnement', erreur: false, ecran: 'https://console.example/scenarios/s1' });
  });

  it('un refus métier est une erreur, une panne JSON-RPC aussi, et une image se dit sans ses octets', () => {
    expect(resultatDeLaReponse({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'refusé' }], isError: true } }))
      .toEqual({ texte: 'refusé', erreur: true, ecran: null });
    expect(resultatDeLaReponse({ jsonrpc: '2.0', id: 1, error: { code: -32603, message: 'outil cassé' } }))
      .toEqual({ texte: 'outil cassé', erreur: true, ecran: null });
    expect(resultatDeLaReponse(null)).toMatchObject({ erreur: true });
    expect(resultatDeLaReponse({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'image', data: 'AAAA', mimeType: 'image/png' }] } }).texte)
      .not.toContain('AAAA');
  });

  it('un objet à une seule clé qui n’est pas l’écran n’est pas pris pour lui', () => {
    expect(resultatDeLaReponse({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: '{"ecran":3}' }] } }).ecran).toBeNull();
    expect(resultatDeLaReponse({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: '{"id":"x"}' }] } }).ecran).toBeNull();
  });
});

describe('la liste des outils, telle que le modèle la reçoit', () => {
  it('🔴 exactement les outils de la console, avec le schéma que `tools/list` annonce', async () => {
    // `tools/list` ne lit les dépendances que pour les outils qui s'ajustent à l'instance (`selonInstance`) : un bouchon
    // qui rend un bouchon à toute lecture suffit à la liste, comme le serveur de sonde.
    const bouchon = (): unknown => new Proxy(function () {} as never, {
      get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : bouchon()),
      apply: () => bouchon(),
    });
    const liste = await creerExecuteurCsm(bouchon() as DepsMcp).lister();
    expect(liste.map((o) => o.name).sort()).toEqual([...outilsDuCsmConsole()]);
    for (const o of liste) {
      expect((o.parameters as { type?: string }).type, o.name).toBe('object');
      expect((o.parameters as { additionalProperties?: boolean }).additionalProperties, o.name).toBe(false);
    }
  });

  it('sans câblage MCP, chaque outil refuse au lieu de casser', async () => {
    expect(await executeurSansOutils.lister()).toEqual([]);
    expect(await executeurSansOutils.appeler({ tenantId: 't', userId: 'u', seanceId: 's' }, 'get_setup_state', {})).toMatchObject({ erreur: true });
  });
});
