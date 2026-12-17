import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { alerterAuPlafondDeLaCleMaison, RETENUE_ALERTE_CLE_MAISON_MS } from '../src/agent/llm/alerte-cle-maison';
import type { GatewayChatClient, ReponseChat } from '../src/agent/llm/chat-client';
import { LlmApiError, PlafondModeleAtteint } from '../src/llm/errors';
import { CompteurDebitMemoire } from '../src/db/debit.memoire';
import type { CompteurDebit } from '../src/db/debit';

/**
 * 🔴 L'ALERTE AU PREMIER REFUS DE LA CLÉ MAISON (CSM virtuel, lot 6, livraison 6.3 ; décision de Julien du 2026-12-17).
 * `gatewayAide` paie le CSM de la console, sa correction du suivi, l'aide et les deux assistants, sur NOTRE clé : son plafond
 * atteint chez Vercel, ils se taisent pour tous les clients. La veille horaire du worker prévient avant (80 et 95 %) ; ce
 * client enveloppé prévient au premier refus, au plus une fois par demi-heure pour toutes les copies (le compteur partagé),
 * et relance l'erreur telle quelle : ceux qui l'appellent la traitent comme avant.
 */

type Entree = Parameters<GatewayChatClient['completer']>[0];
const ENTREE: Entree = { tenantId: '', modele: 'm', messages: [{ role: 'user', content: 'bonjour' }] };
const REPONSE: ReponseChat = { texte: 'ok', appelsOutils: [], finish: 'stop', usage: { tokensIn: 1, tokensOut: 1, tokensCaches: 0, coutDollars: 0 }, generationId: null };

/** Un client en classe dont `completer` lit `this` : l'enveloppe doit l'appeler sur son objet. */
class ClientDeTest {
  appels = 0;
  constructor(private readonly issue: () => ReponseChat) {}
  async completer(_i: Entree): Promise<ReponseChat> {
    this.appels += 1;
    return this.issue();
  }
}

function monter(issue: () => ReponseChat, compteur?: CompteurDebit) {
  let t = Date.UTC(2026, 11, 17, 10, 1);
  const alertes: string[] = [];
  const client = new ClientDeTest(issue);
  const enveloppe = alerterAuPlafondDeLaCleMaison(client, {
    compteur: compteur ?? new CompteurDebitMemoire(() => t),
    alerter: (texte) => { alertes.push(texte); },
  });
  return { enveloppe, client, alertes, aller: (ms: number) => { t += ms; } };
}

describe('🔴 l’alerte au premier refus de la clé maison', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('un plafond atteint alerte, puis l’erreur repart TELLE QUELLE', async () => {
    const refus = new PlafondModeleAtteint(429, 'plafond de credit atteint pour cet espace');
    const m = monter(() => { throw refus; });
    const err = await m.enveloppe.completer(ENTREE).catch((e: unknown) => e);
    expect(err).toBe(refus);
    expect(m.alertes).toHaveLength(1);
    expect(m.alertes[0]).toContain('clé maison');
    expect(m.alertes[0]).toContain('le CSM, l’aide et les assistants de tous les clients');
    expect(m.alertes[0]).toContain('AI Gateway, Budgets & Spend');
    expect(m.alertes[0]).not.toMatch(/[\u2013\u2014]/);
  });

  it('🔴 deux refus dans la demi-heure n’alertent qu’une fois ; la demi-heure passée, il se redit', async () => {
    const m = monter(() => { throw new PlafondModeleAtteint(429, 'x'); });
    await m.enveloppe.completer(ENTREE).catch(() => undefined);
    await m.enveloppe.completer(ENTREE).catch(() => undefined);
    expect(m.alertes).toHaveLength(1);
    expect(RETENUE_ALERTE_CLE_MAISON_MS).toBe(30 * 60_000);
    m.aller(RETENUE_ALERTE_CLE_MAISON_MS);
    await m.enveloppe.completer(ENTREE).catch(() => undefined);
    expect(m.alertes).toHaveLength(2);
  });

  it('🔴 toute autre erreur passe sans alerte, telle quelle', async () => {
    for (const erreur of [new LlmApiError(500, 'panne', true), new LlmApiError(401, 'clé refusée', false), new Error('réseau')]) {
      const m = monter(() => { throw erreur; });
      expect(await m.enveloppe.completer(ENTREE).catch((e: unknown) => e)).toBe(erreur);
      expect(m.alertes, erreur.message).toEqual([]);
    }
  });

  it('une réponse passe telle quelle, sans alerte, l’appel fait une seule fois sur son objet', async () => {
    const m = monter(() => REPONSE);
    expect(await m.enveloppe.completer(ENTREE)).toBe(REPONSE);
    expect(m.client.appels).toBe(1);
    expect(m.alertes).toEqual([]);
  });

  it('🔴 un compteur muet ne remplace jamais l’erreur d’origine, et ne fait pas alerter', async () => {
    const journal = vi.spyOn(console, 'error').mockImplementation(() => {});
    const refus = new PlafondModeleAtteint(402, 'x');
    const muet: CompteurDebit = {
      compter: async () => { throw new Error('base indisponible'); },
      lister: async () => [],
    };
    const m = monter(() => { throw refus; }, muet);
    expect(await m.enveloppe.completer(ENTREE).catch((e: unknown) => e)).toBe(refus);
    expect(m.alertes).toEqual([]);
    expect(String(journal.mock.calls[0]?.[0])).toContain('cle_maison_alerte_impossible');
  });

  it('🔴 une alerte qui lève ne remplace pas non plus l’erreur d’origine', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const refus = new PlafondModeleAtteint(402, 'x');
    const enveloppe = alerterAuPlafondDeLaCleMaison(new ClientDeTest(() => { throw refus; }), {
      compteur: new CompteurDebitMemoire(),
      alerter: () => { throw new Error('telegram'); },
    });
    expect(await enveloppe.completer(ENTREE).catch((e: unknown) => e)).toBe(refus);
  });
});

/** Le câblage, lu dans l'API. Les commentaires retirés : une explication qui CITE le bon code ne doit pas le remplacer. */
describe('🔴 `gatewayAide` est le client enveloppé, sur la seule clé maison', () => {
  const source = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
  const sansCommentaires = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

  it('l’enveloppe autour du client construit avec la seule clé maison, le compteur partagé, le canal des alertes de l’API', () => {
    expect(sansCommentaires).toMatch(
      /const gatewayAide = config\.AI_GATEWAY_API_KEY\s*\?\s*alerterAuPlafondDeLaCleMaison\(new GatewayChatClient\(config\.AI_GATEWAY_API_KEY\), \{\s*compteur: compteurDebit,\s*alerter: \(texte\) => \{ void sendTelegram\(`\[mba-\$\{NOM_API\}\] \$\{texte\}`\); \},\s*\}\)\s*:\s*null;/,
    );
  });
});
