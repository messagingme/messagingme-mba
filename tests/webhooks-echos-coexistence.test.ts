import { describe, it, expect, vi, afterEach } from 'vitest';
import { lireLesEchosCoexistence, traiterEchosCoexistence, type DepsEchosCoexistence } from '../src/webhooks/echos-coexistence';
import { lireLesBascules } from '../src/webhooks/handover';
import { ecarterLesNumerosDelies } from '../src/webhooks/numeros-delies';
import type { ReponseTelephone } from '../src/evenements/reponse-telephone';

/**
 * CE QUE LE MARCHAND TAPE DANS SON APPLICATION WHATSAPP BUSINESS (coexistence, lot 2, tâche 5 du plan
 * `docs/superpowers/plans/2026-10-24-coexistence.md`). Signalé par un client le 2026-12-14 : ses réponses tapées dans
 * l'application n'apparaissaient ni dans l'Inbox ni dans `GET /v1/conversations/{id}/messages`. Gabarit : la doc de Meta
 * (`tests/webhooks-coexistence-abonnement.test.ts`).
 */
const NUMERO = '106540352242922';
const CLIENT = '16505551234';
const payload = (...echos: Array<Record<string, unknown>>) => ({
  object: 'whatsapp_business_account',
  entry: [{
    id: '102290129340398',
    changes: [{
      value: {
        messaging_product: 'whatsapp',
        metadata: { display_phone_number: '15550783881', phone_number_id: NUMERO },
        message_echoes: echos.map((e) => ({ from: '15550783881', to: CLIENT, timestamp: '1739321024', ...e })),
      },
      field: 'smb_message_echoes',
    }],
  }],
});
const texte = (id: string, body: string) => ({ id, type: 'text', text: { body } });

function banc(o: { dejaRecus?: string[]; inscrits?: string[]; plein?: boolean; gele?: boolean; reprise?: 'pris' | 'refuse'; ecritureEnPanne?: string; envoiEnPanne?: boolean } = {}) {
  const vu: string[] = [];
  /** Ce qui part vers l'application du client, à part : les cas d'avant décrivent l'Inbox. */
  const envoyes: ReponseTelephone[] = [];
  const deps: DepsEchosCoexistence = {
    dejaRecu: async (_t, id) => (o.dejaRecus ?? []).includes(id),
    espacesPleins: {
      refuses: async (_t, waIds) => (o.plein ? { waIds: new Set(waIds), limite: 100, cause: 'plein' } : o.gele ? { waIds: new Set(waIds), cause: 'gele' } : null),
      prevenir: async (t, limite) => { vu.push(`prevenu:${t}:${limite}`); },
    },
    ficheDuDestinataire: async (t, w) => { vu.push(`fiche:${t}:${w}`); },
    inbox: {
      recordOutboundByWaId: async (t, w, m) => {
        if (m.messageId === o.ecritureEnPanne) throw new Error('base indisponible');
        vu.push(`sortant:${t}:${w}:${m.origine}:${m.type}:${m.body}`);
      },
      corrigerMessageEnvoye: async (t, id, corps) => {
        if (!(o.inscrits ?? []).includes(id)) return false;
        vu.push(`corrige:${t}:${id}:${corps}`);
        return true;
      },
    },
    reprendreLaMain: async (t, w, par) => { vu.push(`reprise:${t}:${w}:${JSON.stringify(par)}`); return o.reprise ?? 'pris'; },
    prevenirApplication: async (_t, m) => {
      envoyes.push(m);
      if (o.envoiEnPanne) throw new Error('base indisponible');
    },
  };
  return { deps, vu, envoyes };
}
const espaceDe = async (pn: string) => (pn === NUMERO ? 't1' : null);
const traiter = async (p: unknown, deps: DepsEchosCoexistence) => traiterEchosCoexistence(await lireLesEchosCoexistence(p, espaceDe), deps);

afterEach(() => { vi.restoreAllMocks(); });

describe('les échos de l’application WhatsApp Business', () => {
  it('🔴 un texte tapé dans l’application : la fiche, un message sortant humain, PUIS le fil à l’équipe', async () => {
    const { deps, vu } = banc();
    await traiter(payload(texte('wamid.A', 'Bonjour, votre chauffeur arrive')), deps);
    expect(vu).toEqual([
      `fiche:t1:${CLIENT}`,
      `sortant:t1:${CLIENT}:humain:text:Bonjour, votre chauffeur arrive`,
      `reprise:t1:${CLIENT}:{"collaborateur":null}`,
    ]);
  });

  it('🔴 un client qui masque son numéro : Meta le désigne par `to_user_id`, sans `to`, et la réponse ne se perd plus', async () => {
    const { deps, vu } = banc();
    await traiter(payload({ ...texte('wamid.M', 'Bonjour'), to: undefined, to_user_id: 'FR.123' }), deps);
    expect(vu.slice(0, 2)).toEqual(['fiche:t1:FR.123', 'sortant:t1:FR.123:humain:text:Bonjour']);
  });

  it('un écho redélivré (déjà dans une conversation de l’espace) ne refait rien', async () => {
    const { deps, vu } = banc({ dejaRecus: ['wamid.A'] });
    await traiter(payload(texte('wamid.A', 'déjà là'), texte('wamid.B', 'neuf')), deps);
    expect(vu.filter((l) => l.startsWith('sortant'))).toEqual([`sortant:t1:${CLIENT}:humain:text:neuf`]);
    expect(vu.filter((l) => l.startsWith('reprise'))).toHaveLength(1);
  });

  it('🔴 un inconnu à un espace plein : rien n’est enregistré, ni fiche, et les administrateurs sont prévenus', async () => {
    const { deps, vu } = banc({ plein: true });
    await traiter(payload(texte('wamid.A', 'Bonjour')), deps);
    expect(vu).toEqual(['prevenu:t1:100']);
  });

  it('🔴 un inconnu à un espace gelé (comptes) : rien n’est enregistré, et personne n’est prévenu d’un « espace plein »', async () => {
    const { deps, vu } = banc({ gele: true });
    await traiter(payload(texte('wamid.A', 'Bonjour')), deps);
    expect(vu).toEqual([]);
  });

  it('la porte d’un espace plein illisible laisse passer l’écho, comme un entrant', async () => {
    const { deps, vu } = banc();
    deps.espacesPleins.refuses = async () => { throw new Error('base indisponible'); };
    await traiter(payload(texte('wamid.A', 'Bonjour')), deps);
    expect(vu.filter((l) => l.startsWith('sortant'))).toEqual([`sortant:t1:${CLIENT}:humain:text:Bonjour`]);
  });

  it('🔴 le marchand corrige son message : celui de l’Inbox change de texte, sans nouvelle ligne ni reprise du fil', async () => {
    const { deps, vu } = banc({ inscrits: ['wamid.X'] });
    await traiter(payload({ id: 'wamid.E', type: 'edit', edit: { original_message_id: 'wamid.X', message: { type: 'text', text: { body: 'à 10 h' } } } }), deps);
    expect(vu).toEqual(['corrige:t1:wamid.X:à 10 h']);
  });

  it('un retrait, une réaction, ou la modification d’un message que nous n’avons pas : rien d’autre qu’une ligne de journal', async () => {
    const { deps, vu } = banc();
    await traiter(payload(
      { id: 'wamid.R', type: 'revoke', revoke: { original_message_id: 'wamid.X' } },
      { id: 'wamid.E', type: 'edit', edit: { original_message_id: 'wamid.X', message: { type: 'text', text: { body: 'corrigé' } } } },
      { id: 'wamid.Q', type: 'reaction', reaction: { message_id: 'wamid.X', emoji: '👍' } },
    ), deps);
    expect(vu).toEqual([]);
  });

  it('un média : sa légende, sinon son type entre crochets, sans téléchargement', async () => {
    const { deps, vu } = banc();
    await traiter(payload(
      { id: 'wamid.I', type: 'image', image: { caption: 'Votre reçu', id: '1' } },
      { id: 'wamid.D', type: 'document', document: { id: '2', filename: 'facture.pdf' } },
    ), deps);
    expect(vu.filter((l) => l.startsWith('sortant'))).toEqual([
      `sortant:t1:${CLIENT}:humain:image:Votre reçu`,
      `sortant:t1:${CLIENT}:humain:document:[document]`,
    ]);
  });

  it('🔴 Meta refuse de retirer le contact de la liste de son agent : le message reste inscrit, rien ne lève', async () => {
    const { deps, vu } = banc({ reprise: 'refuse' });
    await expect(traiter(payload(texte('wamid.A', 'Bonjour')), deps)).resolves.toBeUndefined();
    expect(vu.some((l) => l.startsWith('sortant'))).toBe(true);
  });

  it('🔴 la réponse part vers l’application du client, avec son texte et l’heure du téléphone', async () => {
    const { deps, envoyes } = banc();
    await traiter(payload(
      texte('wamid.A', 'Votre chauffeur arrive'),
      { id: 'wamid.I', type: 'image', image: { caption: 'Votre reçu', id: '1' } },
      { id: 'wamid.D', type: 'document', document: { id: '2', filename: 'facture.pdf' } },
    ), deps);
    const le = '2025-02-12T00:43:44.000Z';
    expect(envoyes).toEqual([
      { waId: CLIENT, messageId: 'wamid.A', type: 'text', texte: 'Votre chauffeur arrive', le },
      { waId: CLIENT, messageId: 'wamid.I', type: 'image', texte: 'Votre reçu', le },
      // Jamais nos mentions entre crochets : l'application lit `message_type`.
      { waId: CLIENT, messageId: 'wamid.D', type: 'document', texte: null, le },
    ]);
  });

  it('🔴 rien ne part pour un écho déjà reçu, un espace plein, une modification, un retrait ou une réaction', async () => {
    const deja = banc({ dejaRecus: ['wamid.A'] });
    await traiter(payload(texte('wamid.A', 'x')), deja.deps);
    const plein = banc({ plein: true });
    await traiter(payload(texte('wamid.A', 'x')), plein.deps);
    const autres = banc({ inscrits: ['wamid.X'] });
    await traiter(payload(
      { id: 'wamid.R', type: 'revoke', revoke: { original_message_id: 'wamid.X' } },
      { id: 'wamid.E', type: 'edit', edit: { original_message_id: 'wamid.X', message: { type: 'text', text: { body: 'corrigé' } } } },
      { id: 'wamid.Q', type: 'reaction', reaction: { message_id: 'wamid.X', emoji: '👍' } },
    ), autres.deps);
    expect([...deja.envoyes, ...plein.envoyes, ...autres.envoyes]).toEqual([]);
  });

  it('🔴 un envoi en panne ne retient ni le message, ni la remise du fil, ni l’écho suivant', async () => {
    const { deps, vu } = banc({ envoiEnPanne: true });
    await traiter(payload(texte('wamid.A', 'un'), texte('wamid.B', 'deux')), deps);
    expect(vu.filter((l) => l.startsWith('sortant'))).toHaveLength(2);
    expect(vu.filter((l) => l.startsWith('reprise'))).toHaveLength(2);
  });

  it('un écho en échec n’emporte pas les suivants du même payload', async () => {
    const { deps, vu } = banc({ ecritureEnPanne: 'wamid.A' });
    await traiter(payload(texte('wamid.A', 'perdu'), texte('wamid.B', 'gardé')), deps);
    expect(vu.filter((l) => l.startsWith('sortant'))).toEqual([`sortant:t1:${CLIENT}:humain:text:gardé`]);
  });

  it('un numéro inconnu, ou un écho sans destinataire : journalisé, rien d’écrit', async () => {
    const { deps, vu } = banc();
    const inconnu = JSON.parse(JSON.stringify(payload(texte('wamid.A', 'x')))) as { entry: Array<{ changes: Array<{ value: { metadata: { phone_number_id: string } } }> }> };
    inconnu.entry[0]!.changes[0]!.value.metadata.phone_number_id = '999';
    await traiter(inconnu, deps);
    await traiter(payload({ id: 'wamid.B', to: undefined, type: 'text', text: { body: 'x' } }), deps);
    expect(vu).toEqual([]);
  });

  it('🔴 un écho de l’application n’est ni une bascule ni un message de l’agent de Meta, et l’écho de l’agent n’en est pas un', async () => {
    expect(await lireLesBascules(payload(texte('wamid.A', 'x')), espaceDe)).toEqual([]);
    const agent = {
      entry: [{ changes: [{ field: 'standby', value: { metadata: { phone_number_id: NUMERO }, standby: { message_echoes: [{ id: 'wamid.M', message: { to: CLIENT, type: 'text', text: { body: 'agent' } } }] } } }] }],
    };
    expect(await lireLesEchosCoexistence(agent, espaceDe)).toEqual([]);
  });

  it('un numéro délié : l’écho est retiré du payload avant toute étape', () => {
    const { payload: reste, ecartes } = ecarterLesNumerosDelies(payload(texte('wamid.A', 'x')), new Set([NUMERO]));
    expect(ecartes).toEqual([{ phoneNumberId: NUMERO, elements: 1 }]);
    expect(JSON.stringify(reste)).not.toContain('wamid.A');
  });
});
