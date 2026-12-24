import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { creerEnvoiApplication } from '../src/application/envoi';
import { buildRecipients } from '../src/campaign/build';
import { MetaClient } from '../src/meta/client';

/**
 * 🔴 RIEN NE PART VERS UN VISITEUR DU SITE PAR UN TÉLÉPHONE, QUEL QUE SOIT LE CHEMIN QUI Y MÈNE.
 *
 * Il n'y a que trois sorties vers une personne : l'API de Meta, le RCS, l'application WhatsApp Business. Chacune se ferme chez
 * elle, sur l'adresse, donc aucun de leurs appelants n'a à y penser ; ce fichier prouve les trois fermetures, et que personne
 * ne les contourne. Les méthodes de Meta se lisent sur le client lui-même : une neuve, sans exemple ici, rend ce test rouge.
 */
const V = 'site_0123456789abcdef0123456789abcdef';
const W = '33612345678';

/** Chaque fichier de `src/` avec son texte. */
const sources = (readdirSync(new URL('../src', import.meta.url), { recursive: true }) as string[])
  .filter((f) => f.endsWith('.ts'))
  .map((f) => ({ f: `src/${f.replaceAll('\\', '/')}`, texte: readFileSync(new URL(`../src/${f.replaceAll('\\', '/')}`, import.meta.url), 'utf8') }));

describe('l’API de Meta', () => {
  /** Ce qui suit le destinataire, pour chaque méthode d'envoi : de quoi l'appeler pour de vrai. */
  const SUITE: Record<string, unknown[]> = {
    sendMessage: [{ type: 'text', text: { body: 'x' } }],
    sendText: ['x'],
    sendInteractive: ['x', [{ text: 'Oui' }]],
    sendCtaUrl: ['x', { texte: 'Voir', url: 'https://exemple.fr' }],
    sendList: ['x', 'Choisir', [{ title: 'A' }]],
    sendMedia: [{ type: 'image', id: 'm1' }],
    sendFlowMessage: [{ body: 'x', flowId: 'f1', cta: 'Ouvrir' }],
    sendTemplate: [{ name: 'promo', language: 'fr' }],
  };
  const methodes = Object.getOwnPropertyNames(MetaClient.prototype).filter((m) => m.startsWith('send'));

  it('chaque méthode d’envoi refuse un visiteur avant tout appel, et envoie à un numéro', async () => {
    expect(methodes.sort()).toEqual([...Object.keys(SUITE), 'sendMarketing'].sort());
    for (const [m, suite] of Object.entries(SUITE)) {
      const appels: string[] = [];
      const client = new MetaClient({
        token: 't', phoneNumberId: 'pn1',
        transport: { post: async (url) => { appels.push(url); return { status: 200, json: { messages: [{ id: 'wamid.1' }] }, headers: {} }; } },
      });
      const envoyer = (a: string): Promise<unknown> =>
        (client as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>)[m]!(a, ...suite);
      await expect(envoyer(V), m).rejects.toThrow('un visiteur du site ne reçoit rien par WhatsApp');
      expect(appels, m).toEqual([]);
      await envoyer(W);
      expect(appels, m).toHaveLength(1);
    }
  });

  it('`sendMarketing` reçoit une cible déjà résolue : chaque appelant la tire de `messagingTarget`, qui refuse', () => {
    const appelants = sources.filter(({ f }) => !f.startsWith('src/meta/')).flatMap(({ f, texte }) =>
      [...texte.matchAll(/\.sendMarketing\((.{0,40})/g)].map((m) => ({ f, suite: m[1]! })));
    expect(appelants.length).toBeGreaterThan(1);
    expect(appelants.filter((a) => !a.suite.startsWith('{ ...messagingTarget('))).toEqual([]);
  });

  it('l’enveloppe d’un message de Meta ne s’écrit que dans son client', () => {
    expect(sources.filter(({ texte }) => texte.includes("{ messaging_product: 'whatsapp'")).map(({ f }) => f).sort()).toEqual([
      'src/mba/client.ts', // rendre la main à l'agent de Meta, jamais un message (un visiteur n'y arrive pas : `tests/fil-visiteur.test.ts`)
      'src/meta/client.ts',
      'src/meta/embedded-signup.ts', // relier un numéro
    ]);
  });
});

describe('le RCS et l’application WhatsApp Business', () => {
  it('le fournisseur RCS n’est appelé que par `RcsSender`, qui saute un visiteur (`tests/canaux.test.ts`)', () => {
    expect(sources.filter(({ texte }) => /provider\.send\(/.test(texte)).map(({ f }) => f)).toEqual(['src/rcs/sender.ts']);
  });

  it('l’application refuse un visiteur sans rien demander au service de connexions', async () => {
    const envois: string[] = [];
    const envoi = creerEnvoiApplication({
      comptes: { parEspace: async () => ({ id: 'c1', statut: 'relie' }) as never, filiereDe: async () => 'application' },
      client: { envoyer: async (_id: string, dest: string) => { envois.push(dest); return { ok: true, messageId: 'WA1' }; } } as never,
    });
    expect(await envoi.envoyer('t1', V, 'Bonjour')).toEqual({ ok: false, raison: 'refuse' });
    expect(envois).toEqual([]);
    await envoi.envoyer('t1', W, 'Bonjour');
    expect(envois).toEqual([`${W}@s.whatsapp.net`]);
  });
});

it('une campagne ne retient aucun visiteur, marketing ou service, WhatsApp ou RCS : il n’a ni numéro ni BSUID', () => {
  const fiche = (id: string, phone_e164: string | null) => ({ id, phone_e164, bsuid: null, profile_name: 'Léa', fields: {}, optInStatus: 'opted_in' as const });
  for (const categorie of ['marketing', 'utility'] as const) {
    for (const canal of ['whatsapp', 'rcs'] as const) {
      const { recipients } = buildRecipients(categorie, [], [fiche('visiteur', null), fiche('client', '+33612345678')], undefined, canal);
      expect(recipients.map((r) => r.contactId), `${categorie} ${canal}`).toEqual(['client']);
    }
  }
});
