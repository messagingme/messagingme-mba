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
const faux = vi.hoisted(() => ({ envois: [] as string[], ev: null as unknown as { emit(e: string, u: unknown): boolean }, etat: null as unknown }));

vi.mock('@whiskeysockets/baileys', async (original) => ({
  ...(await original<typeof import('@whiskeysockets/baileys')>()),
  fetchLatestBaileysVersion: async () => ({ version: [2, 3000, 0], isLatest: true }),
  default: ({ auth }: { auth: Etat }) => {
    const ev = new EventEmitter();
    // Comme `Socket/socket.js` : chaque mise à jour des identifiants se fond dans l'état qu'on lui a donné.
    ev.on('creds.update', (u: object) => { Object.assign(auth.creds, u); });
    faux.ev = ev;
    faux.etat = auth;
    const base = {
      ev,
      get user() { return auth.creds.me; },
      sendMessage: async (jid: string) => { faux.envois.push(jid); return { key: { id: '3EB0D' } }; },
      onWhatsApp: async (jid: string) => [{ jid, exists: true }],
    };
    return { ...base };
  },
}));

import { memoireDesEnvois, ouvrirSession } from '../src/application/transport/session';
import { correspondancesPostgres } from '../src/application/transport/etat-auth';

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
  beforeEach(() => { faux.envois.length = 0; });

  it('🔴 juste après un QR code, sans redémarrage, la réponse part à l’identifiant masqué du contact et non à son numéro', async () => {
    const pool = table();
    const cle = randomBytes(32);
    await correspondancesPostgres(pool, COMPTE, cle).retenir(LID, '33633921577');
    const session = await ouvrirSession({ id: COMPTE }, { pool, cle }, muets, memoireDesEnvois());
    // L'appairage, puis la connexion faite : WhatsApp donne enfin notre identifiant, dans un objet NEUF.
    faux.ev.emit('creds.update', { me: { id: MOI } });
    faux.ev.emit('creds.update', { me: { ...(faux.etat as Etat).creds.me, lid: '241914855080103:9@lid' } });

    expect(await session.envoyer(PN, 'Réponse')).toBe('3EB0D');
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
