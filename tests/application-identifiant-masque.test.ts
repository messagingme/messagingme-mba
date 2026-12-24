import { beforeEach, describe, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { Pool } from 'pg';

/**
 * NOTRE PROPRE IDENTIFIANT MASQUÉ, JUSTE APRÈS UN QR CODE (vécu le 2026-12-24). WhatsApp ne le donne qu'à la connexion
 * faite, et le socket de Baileys 6.7.23 fige `user` à l'ouverture : ses couches se recopient (`{ ...sock }`), ce qui évalue
 * le lecteur `get user()` une seule fois (`Socket/chats.js`, `messages-send.js`...). Le faux socket fait pareil.
 */
interface Etat { creds: { me?: { id: string; lid?: string } } }
const faux = vi.hoisted(() => ({ envois: [] as string[], noeuds: [] as unknown[][], ws: null as unknown as { emit(e: string, n: unknown): boolean }, ev: null as unknown as { emit(e: string, u: unknown): boolean }, etat: null as unknown }));

vi.mock('@whiskeysockets/baileys', async (original) => ({
  ...(await original<typeof import('@whiskeysockets/baileys')>()),
  fetchLatestBaileysVersion: async () => ({ version: [2, 3000, 0], isLatest: true }),
  default: ({ auth }: { auth: Etat }) => {
    const ev = new EventEmitter();
    // Comme `Socket/socket.js` : chaque mise à jour des identifiants se fond dans l'état qu'on lui a donné.
    ev.on('creds.update', (u: object) => { Object.assign(auth.creds, u); });
    const ws = new EventEmitter();
    faux.ev = ev;
    faux.ws = ws;
    faux.etat = auth;
    const base = {
      ev,
      ws,
      get user() { return auth.creds.me; },
      relayMessage: async (jid: string, _m: unknown, o: { additionalNodes: unknown[] }) => { faux.envois.push(jid); faux.noeuds.push(o.additionalNodes); return 'x'; },
      generateMessageTag: () => '1',
      query: async () => ({ tag: 'iq', attrs: {} }),
      onWhatsApp: async (jid: string) => [{ jid, exists: true }],
    };
    return { ...base };
  },
}));

import { memoireDesEnvois, ouvrirSession } from '../src/application/transport/session';
import { correspondancesPostgres, jetonsPostgres } from '../src/application/transport/etat-auth';

const COMPTE = 'd2307af6-4612-4a2f-afb7-82607acd10c9';
const LID = '70291652927652@lid';
const PN = '33633921577@s.whatsapp.net';
const MOI = '33600000001:9@s.whatsapp.net';

/** La table des clés en mémoire : l'écriture par lot, la suppression, la lecture d'une clé. */
function table(): Pool {
  const lignes = new Map<string, string>();
  return {
    query: async (sql: string, p: unknown[]) => {
      if (sql.trimStart().startsWith('insert')) {
        const [c, cat, cle, v] = p as string[][];
        cat!.forEach((x, i) => lignes.set(`${c![i]}|${x}|${cle![i]}`, v![i]!));
        return { rows: [] };
      }
      if (sql.trimStart().startsWith('delete')) return { rows: [] };
      const valeur = lignes.get((p as string[]).join('|'));
      return { rows: valeur === undefined ? [] : [{ valeur }] };
    },
  } as unknown as Pool;
}

const muets = { qr: () => undefined, ouverte: () => undefined, message: () => undefined, fermee: () => undefined, refus: () => undefined };

describe('notre identifiant masqué, reçu après l’ouverture', () => {
  beforeEach(() => { faux.envois.length = 0; faux.noeuds.length = 0; });

  it('🔴 juste après un QR code, sans redémarrage, la réponse part à l’identifiant masqué du contact et non à son numéro', async () => {
    const pool = table();
    const cle = randomBytes(32);
    await correspondancesPostgres(pool, COMPTE, cle).retenir(LID, '33633921577');
    const session = await ouvrirSession({ id: COMPTE }, { pool, cle }, muets, memoireDesEnvois());
    // L'appairage, puis la connexion faite : WhatsApp donne enfin notre identifiant, dans un objet NEUF.
    faux.ev.emit('creds.update', { me: { id: MOI } });
    faux.ev.emit('creds.update', { me: { ...(faux.etat as Etat).creds.me, lid: '241914855080103:9@lid' } });

    await session.envoyer(PN, 'Réponse');
    expect(faux.envois).toEqual([LID]);
    expect(await session.verifier('33633921577')).toEqual({ present: true, adresse: 'lid' });
  });

  it('avant que WhatsApp le donne, la réponse reste au numéro (Baileys lèverait sinon)', async () => {
    const pool = table();
    const cle = randomBytes(32);
    await correspondancesPostgres(pool, COMPTE, cle).retenir(LID, '33633921577');
    const session = await ouvrirSession({ id: COMPTE }, { pool, cle }, muets, memoireDesEnvois());
    faux.ev.emit('creds.update', { me: { id: MOI } });
    await session.envoyer(PN, 'Réponse');
    expect(faux.envois).toEqual([PN]);
  });
});

/**
 * LE JETON DU CONTACT (vécu le 2026-12-24) : un numéro sous restriction ne peut répondre qu'en joignant le jeton que WhatsApp
 * remet quand le contact écrit. Baileys 6.7.23 le reçoit et l'oublie : la réponse était refusée (463).
 */
describe('la réponse porte le jeton du contact', () => {
  const MAINTENANT = Math.floor(Date.now() / 1000);
  const jeton = (octets: number[], t = MAINTENANT, type = 'trusted_contact') => ({ tag: 'token', attrs: { jid: MOI, type, t: String(t) }, content: Buffer.from(octets) });
  const notification = (attrs: Record<string, string>, tokens: unknown[]) => ({ tag: 'notification', attrs: { type: 'privacy_token', ...attrs }, content: [{ tag: 'tokens', attrs: {}, content: tokens }] });
  const tick = () => new Promise((r) => setTimeout(r, 5));
  const portes = () => faux.noeuds.map((n) => n.map((x) => [(x as { tag: string }).tag, [...(x as { content: Uint8Array }).content]]));

  async function relie(pool = table(), cle = randomBytes(32)) {
    await correspondancesPostgres(pool, COMPTE, cle).retenir(LID, '33633921577');
    const session = await ouvrirSession({ id: COMPTE }, { pool, cle }, muets, memoireDesEnvois());
    faux.ev.emit('creds.update', { me: { id: MOI, lid: '241914855080103:9@lid' } });
    return { session, pool, cle };
  }
  beforeEach(() => { faux.envois.length = 0; faux.noeuds.length = 0; });

  it('🔴 le contact écrit, WhatsApp remet son jeton : la réponse le porte, même après un redémarrage du service', async () => {
    const { session, pool, cle } = await relie();
    faux.ws.emit('CB:notification,type:privacy_token', notification({ from: LID }, [jeton([1, 2, 3])]));
    await tick();
    await session.envoyer(PN, 'Réponse');
    await (await relie(pool, cle)).session.envoyer(PN, 'Encore');
    expect(faux.envois).toEqual([LID, LID]);
    expect(portes()).toEqual([[['tctoken', [1, 2, 3]]], [['tctoken', [1, 2, 3]]]]);
  });

  it('🔴 une notification adressée par le numéro, son identifiant masqué à côté, se retrouve aussi', async () => {
    const { session } = await relie();
    faux.ws.emit('CB:notification,type:privacy_token', notification({ from: PN, sender_lid: LID }, [jeton([4])]));
    await tick();
    await session.envoyer(PN, 'Réponse');
    expect(portes()).toEqual([[['tctoken', [4]]]]);
  });

  it('🔴 une notification remise en retard ne remplace pas un jeton plus récent', async () => {
    const { session } = await relie();
    faux.ws.emit('CB:notification,type:privacy_token', notification({ from: LID }, [jeton([6])]));
    await tick();
    faux.ws.emit('CB:notification,type:privacy_token', notification({ from: LID }, [jeton([5], MAINTENANT - 60)]));
    await tick();
    await session.envoyer(PN, 'Réponse');
    expect(portes()).toEqual([[['tctoken', [6]]]]);
  });

  it('🔴 la base occupée à l’arrivée du jeton : il se retente, et une lecture en échec n’empêche pas de répondre', async () => {
    const journal = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const vraie = table();
    let ecritures = 0;
    let lecturesCassees = false;
    const pool = { query: async (sql: string, p: unknown[]) => {
      const duJeton = JSON.stringify(p).includes('jeton-du-contact');
      if (duJeton && sql.trimStart().startsWith('insert') && ++ecritures === 1) throw new Error('base occupée');
      if (duJeton && lecturesCassees) throw new Error('base occupée');
      return (vraie.query as (s: string, q: unknown[]) => unknown)(sql, p);
    } } as unknown as Pool;
    const { session } = await relie(pool);
    faux.ws.emit('CB:notification,type:privacy_token', notification({ from: LID }, [jeton([3])]));
    await vi.waitFor(() => expect(ecritures).toBe(2), { timeout: 3000 });
    await tick();
    await session.envoyer(PN, 'Réponse');
    lecturesCassees = true;
    await session.envoyer(PN, 'Encore');
    expect(portes()).toEqual([[['tctoken', [3]]], []]);
    journal.mockRestore();
  });

  it('sans jeton, périmé ou d’un autre type, le message part nu, comme avant', async () => {
    const { session } = await relie();
    await session.envoyer(PN, 'Sans');
    faux.ws.emit('CB:notification,type:privacy_token', notification({ from: LID }, [jeton([7], MAINTENANT - 40 * 24 * 3600), jeton([8], MAINTENANT, 'autre')]));
    await tick();
    await session.envoyer(PN, 'Périmé');
    expect(portes()).toEqual([[], []]);
  });

  it('🔴 le numéro du contact n’est jamais en clair dans la table', async () => {
    const lignes: string[] = [];
    const vraie = table();
    const pool = { query: async (sql: string, p: unknown[]) => { if (sql.trimStart().startsWith('insert')) lignes.push(JSON.stringify(p)); return (vraie.query as (s: string, q: unknown[]) => unknown)(sql, p); } } as unknown as Pool;
    await jetonsPostgres(pool, COMPTE, randomBytes(32)).retenir({ adresses: [PN, LID], jeton: Buffer.from([9]), emisLe: MAINTENANT });
    expect(lignes).toHaveLength(1);
    expect(lignes[0]).toContain('jeton-du-contact');
    expect(lignes[0]).not.toContain('33633921577');
  });
});
