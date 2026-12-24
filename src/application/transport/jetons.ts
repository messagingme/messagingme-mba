// LE JETON D'UN CONTACT (vécu le 2026-12-24). Quand quelqu'un nous écrit, WhatsApp nous remet un jeton à joindre à nos
// réponses : la preuve que la conversation existe. Un numéro sous restriction ne peut écrire QU'AVEC lui ; sans jeton, la
// réponse est comptée comme un premier message à un inconnu, et refusée (463). L'application officielle le joint toujours ;
// Baileys ne le fait qu'à partir de la version 7 (`Utils/tc-token-utils.js`), dont ces règles sont reprises.
import {
  getBinaryNodeChild, getBinaryNodeChildren, isLidUser, jidNormalizedUser, type BinaryNode, type WASocket,
} from '@whiskeysockets/baileys';
import { executeWMexQuery } from '@whiskeysockets/baileys/lib/Socket/mex.js';

/** Un jeton reçu, et toutes les adresses sous lesquelles sa conversation peut se retrouver (identifiant masqué, numéro). */
export interface JetonRecu { adresses: string[]; jeton: Uint8Array; emisLe: number }

const SEMAINE_S = 7 * 24 * 3600;
/** WhatsApp compte par semaines calendaires et garde les quatre dernières : un jeton plus vieux fait échouer l'envoi. */
export const jetonPerime = (emisLe: number, maintenant = Date.now()): boolean =>
  emisLe < (Math.floor(maintenant / 1000 / SEMAINE_S) - 3) * SEMAINE_S;

/** Les jetons d'une notification `privacy_token`. L'attribut `jid` d'un jeton est NOTRE appareil : le contact est l'expéditeur. */
export function jetonsDeLaNotification(noeud: BinaryNode): JetonRecu[] {
  const de = jidNormalizedUser(noeud.attrs.from);
  const masque = jidNormalizedUser(noeud.attrs.sender_lid);
  const adresses = [...new Set([de, isLidUser(masque) ? masque : ''])].filter((a) => a !== '');
  const recus: JetonRecu[] = [];
  for (const { attrs, content } of getBinaryNodeChildren(getBinaryNodeChild(noeud, 'tokens'), 'token')) {
    const emisLe = Number(attrs.t);
    // Sans date, un jeton est périmé d'office.
    if (attrs.type === 'trusted_contact' && content instanceof Uint8Array && content.length > 0 && emisLe > 0) {
      recus.push({ adresses, jeton: content, emisLe });
    }
  }
  return adresses.length > 0 ? recus : [];
}

/** Le noeud à joindre à un message individuel. */
export const noeudDuJeton = (jeton: Uint8Array): BinaryNode => ({ tag: 'tctoken', attrs: {}, content: jeton });

/**
 * La restriction que WhatsApp pose sur un numéro, et sa fin : la question que pose l'application officielle (la requête de
 * Baileys 7, `fetchAccountReachoutTimelock`). Pour le journal : rien n'en dépend.
 */
export async function lireRestriction(sock: Pick<WASocket, 'query' | 'generateMessageTag'>): Promise<{ active: boolean; type: string | null; fin: string | null }> {
  const r = await executeWMexQuery<{ is_active?: boolean; enforcement_type?: string; time_enforcement_ends?: string } | null>(
    {}, '23983697327930364', 'xwa2_fetch_account_reachout_timelock', sock.query, sock.generateMessageTag,
  );
  const fin = Number(r?.time_enforcement_ends ?? 0);
  return { active: r?.is_active === true, type: r?.enforcement_type ?? null, fin: fin > 0 ? new Date(fin * 1000).toISOString() : null };
}
