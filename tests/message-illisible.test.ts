import { describe, it, expect } from 'vitest';
import { handleWebhookJob, type WebhookJobDeps } from '../src/webhooks/handler';
import { estUneAnnonceDAlbum, extractInbound, type InboundMessage } from '../src/webhooks/inbound';
import { texteATraduire } from '../src/traduction/fil';
import {
  aucunEchoCoexistence, aucuneCoupureCoexistence, aucunEspacePlein, agentEteintALArrivee, aucunNumeroDelie, aucuneCorrectionDuDetenteur,
  aucuneArriveePub, aucunRoutagePub, aucunSignalReponse,
} from './webhook-fixtures';
import { aucunStop } from './consentement';

/**
 * CE QUE WHATSAPP ENVOIE SANS TEXTE (2026-12-29). Deux contacts d'un client ont écrit à son agent IA un message que Meta ne
 * sait pas transmettre (`unsupported`) : corps nul, donc un tour sans rien à lire, un échec, et aucune réponse. Les formes
 * ci-dessous sont celles relevées en production sur trente jours.
 */
const WA = '33600000001';
const payload = (messages: unknown[]) => ({
  entry: [{ id: 'waba1', changes: [{ field: 'messages', value: { metadata: { phone_number_id: 'pn1' }, messages } }] }],
});
const message = (type: string, corps: Record<string, unknown> = {}) => ({ id: `wamid.${type}`, from: WA, timestamp: '1798549510', type, ...corps });
const nonTransmis = (sous: string, code: number) =>
  message('unsupported', { errors: [{ code, title: 'Message type unknown' }], unsupported: { type: sous, raw_type: sous } });

const INDISPONIBLE = nonTransmis('unknown', 131060);
const INCONNU = nonTransmis('unknown', 131051);
const ALBUM = nonTransmis('album', 131051);
const PHOTO = message('image', { image: { id: 'media-1', mime_type: 'image/jpeg' } });
/** Le corps que chacun laisse dans l'Inbox : `tests/messages-modifies.test.ts` tient ce qu'on en fait. */
const CORPS = { edit: 'le 13', revoke: '[supprimé]', system: null };
const NON_PAROLES = {
  edit: message('edit', { edit: { original_message_id: 'wamid.o', message: { type: 'text', text: { body: 'le 13' } } } }),
  revoke: message('revoke', { revoke: { original_message_id: 'wamid.o' } }),
  system: message('system', { system: { type: 'user_changed_number', body: 'a changé de numéro', wa_id: '33600000002' } }),
};

/** La réception, avec ce que chaque étape qui peut faire PARLER l'espace a reçu, et ce que l'Inbox a enregistré. */
async function recevoir(...messages: unknown[]) {
  const vus = { enregistres: [] as string[], automations: [] as string[], mots: [] as Array<string | null>, avances: [] as string[], remises: [] as string[] };
  const deps: WebhookJobDeps = {
    store: { insertEvent: async () => true },
    inbox: {
      phoneNumberTenant: async () => 't1',
      recordInbound: async (_t: string, m: InboundMessage) => { vus.enregistres.push(`${m.type}:${m.body}`); return { rouverte: false, attenteLevee: false }; },
    },
    arriveesPub: aucuneArriveePub, routagePub: aucunRoutagePub, signalReponse: aucunSignalReponse,
    numerosDelies: aucunNumeroDelie, espacesPleins: aucunEspacePlein, inboundOptOut: aucunStop, detenteur: aucuneCorrectionDuDetenteur,
    listeALArrivee: agentEteintALArrivee, echosCoexistence: aucunEchoCoexistence, coupuresCoexistence: aucuneCoupureCoexistence,
    inboundContactUpsert: async () => 'created',
    triggers: {
      run: async (_t, e) => {
        if (e.kind !== 'message') throw new Error(`inattendu : ${e.kind}`);
        vus.automations.push(`${e.messageId}:${e.isNewContact}`);
        vus.mots.push(e.body);
        return 0;
      },
    },
    workflowAdvance: { advance: async (_t, _w, id) => { vus.avances.push(id); } },
    remiseMbaEntrant: { remettre: async (_t, _w, contenu) => { vus.remises.push(contenu); } },
  };
  await handleWebhookJob(payload(messages), deps);
  return vus;
}

describe('un message que WhatsApp ne sait pas transmettre a un corps', () => {
  it('🔴 « indisponible » et « type inconnu » : l’agent a quelque chose à lire, donc quelque chose à répondre', async () => {
    for (const m of [INDISPONIBLE, INCONNU, nonTransmis('list', 131051), message('unsupported')]) {
      const vus = await recevoir(m);
      expect(vus.enregistres).toEqual(['unsupported:[illisible]']);
      expect(vus.remises).toEqual(['[illisible]']);
      expect(vus.avances).toEqual(['wamid.unsupported']);
    }
  });

  it('🔴 une fiche de contact, une commande et un type que Meta ajouterait ne sont jamais muets', () => {
    const corps = (m: unknown) => extractInbound(payload([m]))[0]!.body;
    expect(corps(message('contacts', { contacts: [{ name: { formatted_name: 'Léa' } }] }))).toBe('[contacts]');
    expect(corps(message('order', { order: { catalog_id: 'c' } }))).toBe('[commande]');
    expect(corps(message('type_de_demain'))).toBe('[illisible]');
  });

  it('🔴 un libellé n’est pas un mot du contact : « commande » en mot-clé ne part pas sur un panier, une photo reste comparée comme avant', async () => {
    const vus = await recevoir(message('order', { order: { catalog_id: 'c' } }), message('contacts', { contacts: [] }), INCONNU, PHOTO);
    expect(vus.mots).toEqual([null, null, null, '[image]']);
  });

  it('ces libellés ne se traduisent pas, comme `[image]` (un appel payé pour rien)', () => {
    for (const body of ['[illisible]', '[contacts]', '[commande]']) {
      expect(texteATraduire({ direction: 'in', body } as Parameters<typeof texteATraduire>[0]), body).toBeNull();
    }
  });
});

describe('l’annonce d’un album n’est pas un message', () => {
  it('🔴 seule la photo compte : une bulle, une avance, et « nouveau contact » ne part pas sur l’annonce', async () => {
    const vus = await recevoir(ALBUM, PHOTO);
    expect(vus.enregistres).toEqual(['image:[image]']);
    expect(vus.automations).toEqual(['wamid.image:true']);
    expect(vus.avances).toEqual(['wamid.image']);
    expect(vus.remises).toEqual(['[image]']);
  });
});

it('🔴 seule l’annonce d’album est écartée, pas les autres messages que Meta ne transmet pas (l’import de l’historique lit la même règle)', () => {
  expect([ALBUM, INCONNU, INDISPONIBLE, PHOTO, nonTransmis('list', 131051)].map(estUneAnnonceDAlbum)).toEqual([true, false, false, false, false]);
});

describe('ce que Meta range parmi les messages sans que le contact ait parlé', () => {
  for (const [type, m] of Object.entries(NON_PAROLES)) {
    it(`🔴 « ${type} » entre dans l’Inbox et ne fait parler ni automation, ni parcours, ni répondeur`, async () => {
      const vus = await recevoir(m);
      expect(vus.enregistres).toEqual([`${type}:${CORPS[type as keyof typeof CORPS]}`]);
      expect([vus.automations, vus.avances, vus.remises]).toEqual([[], [], []]);
    });
  }

  it('🔴 dans le même lot qu’un vrai message, seul le vrai message compte', async () => {
    const vus = await recevoir(NON_PAROLES.system, message('text', { text: { body: 'Bonjour' } }));
    expect(vus.automations).toEqual(['wamid.text:true']);
    expect(vus.avances).toEqual(['wamid.text']);
    expect(vus.remises).toEqual(['Bonjour']);
  });
});
