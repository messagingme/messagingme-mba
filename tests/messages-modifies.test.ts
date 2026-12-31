import { describe, it, expect } from 'vitest';
import { extractInbound } from '../src/webhooks/inbound';
import { handleWebhookJob } from '../src/webhooks/handler';
import { memoireDuFil, nonLusApresLaReponse, type MessageDuFil } from '../src/agent/memoire';
import { estUnStop } from '../src/crm/consentement';
import { texteATraduire } from '../src/traduction/fil';
import { newTestToken } from '../src/workflow/test-token';
import { etatsDesMessages, type MessageCorrigeable } from '../web/lib/partage/corrections';
import {
  aucunEchoCoexistence, aucuneCoupureCoexistence, aucunEspacePlein, agentEteintALArrivee, aucunNumeroDelie, aucuneCorrectionDuDetenteur,
  aucuneArriveePub, aucunRoutagePub, aucunSignalReponse,
} from './webhook-fixtures';

/**
 * UN MESSAGE QUE LE CLIENT MODIFIE OU SUPPRIME (2026-12-29). L'Inbox n'en montrait que `[edit]` et `[revoke]`, et l'agent IA lisait toujours
 * l'ancien texte. Les formes sont celles de la doc de Meta (`webhooks/reference/messages/edit` et `/revoke`), relevées aussi en production.
 */
const WA = '33600000001';
const payload = (messages: unknown[]) => ({
  entry: [{ id: 'waba1', changes: [{ field: 'messages', value: { metadata: { phone_number_id: 'pn1' }, messages } }] }],
});
const correction = (message: unknown) => ({ id: 'wamid.E', from: WA, timestamp: '1798549520', type: 'edit', edit: { original_message_id: 'wamid.O', message } });
const SUPPRESSION = { id: 'wamid.R', from: WA, timestamp: '1798549530', type: 'revoke', revoke: { original_message_id: 'wamid.O' } };
const lu = (m: unknown) => { const { body, buttonPayload, type, media } = extractInbound(payload([m]))[0]!; return { type, body, buttonPayload, media }; };

describe('ce que la réception garde', () => {
  it('🔴 une correction porte son nouveau texte, et le message qu’elle vise', () => {
    expect(lu(correction({ type: 'text', text: { body: 'à 10 h' } }))).toEqual({ type: 'edit', body: 'à 10 h', buttonPayload: 'wamid.O', media: undefined });
    expect(lu(correction({ type: 'image', image: { id: 'm1', caption: 'la bonne photo' } })).body).toBe('la bonne photo');
  });

  it('une correction sans contenu lisible n’invente rien, et ne laisse pas l’identifiant du message visé tenir lieu de texte', () => {
    expect(lu(correction(undefined))).toMatchObject({ body: null, buttonPayload: null });
  });

  it('🔴 une suppression a un corps : sans lui, l’aperçu et HubSpot afficheraient l’identifiant du message visé', () => {
    expect(lu(SUPPRESSION)).toMatchObject({ body: '[supprimé]', buttonPayload: 'wamid.O' });
    expect(texteATraduire({ direction: 'in', body: '[supprimé]' } as Parameters<typeof texteATraduire>[0])).toBeNull();
  });

  it('🔴 un message corrigé en STOP désabonne, une correction ordinaire non', () => {
    expect(estUnStop({ waId: WA, type: 'edit', body: 'STOP' })).toBe(true);
    expect(estUnStop({ waId: WA, type: 'edit', body: 'à 10 h' })).toBe(false);
    expect(estUnStop({ waId: WA, type: 'interactive', body: 'Stopper la simulation' })).toBe(false);
  });

  it('🔴 le jeton d’un lien de test, corrigé, ne relance pas le scénario', async () => {
    const jeton = newTestToken();
    const partis: string[] = [];
    const recevoir = (m: unknown) => handleWebhookJob(payload([m]), {
      store: { insertEvent: async () => true },
      inbox: { phoneNumberTenant: async () => 't1', recordInbound: async () => ({ rouverte: false, attenteLevee: false }) },
      arriveesPub: aucuneArriveePub, routagePub: aucunRoutagePub, signalReponse: aucunSignalReponse,
      numerosDelies: aucunNumeroDelie, espacesPleins: aucunEspacePlein, inboundOptOut: async () => null, detenteur: aucuneCorrectionDuDetenteur,
      listeALArrivee: agentEteintALArrivee, echosCoexistence: aucunEchoCoexistence, coupuresCoexistence: aucuneCoupureCoexistence,
      testTokens: {
        findByTestToken: async () => ({ workflowId: 'w1', tenantId: 't1' }),
        startTestRun: async (_t, _w, waId) => { partis.push(waId); return true; },
        apresLAgent: () => undefined,
      },
    });
    await recevoir(correction({ type: 'text', text: { body: jeton } }));
    expect(partis).toEqual([]);
    await recevoir({ id: 'wamid.T', from: WA, timestamp: '1798549520', type: 'text', text: { body: jeton } });
    expect(partis).toEqual([WA]);
  });
});

/** Un fil court : `o` l'original, `e` sa correction, `r` sa suppression, `n` notre réponse. */
const o = (body: string, id = 'wamid.O', type = 'text'): MessageCorrigeable => ({ direction: 'in', type, body, metaMessageId: id, buttonPayload: null });
const e = (body: string | null, vise = 'wamid.O', id = 'wamid.E'): MessageCorrigeable => ({ direction: 'in', type: 'edit', body, metaMessageId: id, buttonPayload: vise });
const r = (vise = 'wamid.O'): MessageCorrigeable => ({ direction: 'in', type: 'revoke', body: '[supprimé]', metaMessageId: 'wamid.R', buttonPayload: vise });
const n: MessageCorrigeable = { direction: 'out', type: 'text', body: 'Noté', metaMessageId: 'wamid.N' };

describe('etatsDesMessages : le fil comme sur le téléphone du client', () => {
  it('🔴 la correction prend la place de l’original ; une seconde, celle de la première', () => {
    expect(etatsDesMessages([o('9 h'), e('10 h')])).toEqual(['masque', null]);
    expect(etatsDesMessages([o('9 h'), e('10 h'), e('11 h', 'wamid.O', 'wamid.E2')])).toEqual(['masque', 'masque', null]);
  });

  it('🔴 l’original reste si nous avons répondu entre les deux, ou s’il portait un fichier', () => {
    expect(etatsDesMessages([o('9 h'), n, e('10 h')])).toEqual([null, null, null]);
    expect(etatsDesMessages([o('[image]', 'wamid.O', 'image'), e('la bonne photo')])).toEqual([null, null]);
  });

  it('un message du client entre les deux n’y change rien, et seul le message visé cède sa place', () => {
    expect(etatsDesMessages([o('9 h'), o('merci', 'wamid.P'), e('10 h')])).toEqual(['masque', null, null]);
  });

  it('🔴 une suppression marque le message, et ses versions restées à l’écran ; sa propre ligne disparaît', () => {
    expect(etatsDesMessages([o('9 h'), r()])).toEqual(['supprime', 'masque']);
    expect(etatsDesMessages([o('9 h'), e('10 h'), r()])).toEqual(['masque', 'supprime', 'masque']);
    expect(etatsDesMessages([o('9 h'), n, e('10 h'), r()])).toEqual(['supprime', null, 'supprime', 'masque']);
  });

  it('sans l’original dans le fil, sans texte, ou écrite par une API d’avant ce lot, la ligne reste', () => {
    expect(etatsDesMessages([e('10 h'), r('wamid.ailleurs')])).toEqual([null, null]);
    expect(etatsDesMessages([o('9 h'), e(null)])).toEqual([null, null]);
    expect(etatsDesMessages([o('9 h'), { direction: 'in', type: 'edit', body: null, buttonPayload: null }, { direction: 'in', type: 'revoke', body: null }])).toEqual([null, null, null]);
  });
});

describe('ce que l’agent IA lit', () => {
  const heure = (i: number) => `2026-12-29T10:00:0${i}.000Z`;
  const fil = (...m: MessageCorrigeable[]) => memoireDuFil(m.map((x, i): MessageDuFil => ({ ...x, body: x.body ?? '', templateName: null, at: heure(i) })));

  it('🔴 la correction, jamais les deux', () => {
    expect(fil(o('Je viens à 9 h'), e('Je viens à 10 h'))).toEqual([{ role: 'contact', texte: 'Je viens à 10 h', at: heure(1) }]);
  });

  it('🔴 rien d’un message supprimé, même quand l’original est hors de la mémoire', () => {
    expect(fil(o('Bonjour', 'wamid.P'), o('9 h'), r()).map((x) => x.texte)).toEqual(['Bonjour']);
    expect(fil(r('wamid.ailleurs'))).toEqual([]);
  });

  it('🔴 une correction arrivée pendant que l’agent répondait passe après sa réponse : elle n’est pas tenue pour traitée', () => {
    const lus = nonLusApresLaReponse(fil(o('Je viens à 9 h'), e('Je viens à 10 h'), n), { texte: 'Noté', lu: heure(0) }) as Array<{ texte: string }>;
    expect(lus.map((x) => x.texte)).toEqual(['Noté', 'Je viens à 10 h']);
  });
});
