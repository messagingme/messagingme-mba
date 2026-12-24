// La session d'un compte de l'application WhatsApp Business, reliée comme appareil lié. Construite sur le transport
// de wagroups (commit 526d3cc, `src/transport/baileys/transport.ts` : options du socket, sauvegarde des identifiants,
// lecture de la fermeture par la forme de l'erreur), réduite à ce que la filière application fait : le QR code, les
// conversations individuelles, l'envoi d'un texte. Les types de Baileys ne sortent pas de ce dossier.
import makeWASocket, {
  DisconnectReason, WAMessageStubType, fetchLatestBaileysVersion, generateMessageIDV2, generateWAMessageFromContent,
  normalizeMessageContent, proto, type BinaryNode, type WAMessage, type WASocket,
} from '@whiskeysockets/baileys';
import type { Pool } from 'pg';
import type { Verification } from '../interne';
import { estIndividuel, type ImageRecue, type TypeMessageApplication } from '../message';
import { codeDeconnexion } from './connexion';
import { journaliser } from '../../lib/journal';
import { correspondancesPostgres, effacerEtatAuth, etatAuthPostgres, jetonsPostgres, type Correspondances, type Jetons } from './etat-auth';
import { jetonsDeLaNotification, lireRestriction, noeudDuJeton } from './jetons';
import { resoudreDestinataire } from './resolution';

export type CauseFermeture = 'reprise' | 'banni' | 'deconnecte';

/** 403 : WhatsApp a coupé le numéro. 401 : l'appareil a été retiré depuis le téléphone. Le reste : une reprise. */
export function causeDeFermeture(code: number | undefined): CauseFermeture {
  if (code === DisconnectReason.forbidden) return 'banni';
  if (code === DisconnectReason.loggedOut) return 'deconnecte';
  return 'reprise';
}

/** Un message de l'application, sans rien de Baileys. */
export interface MessageApplication {
  id: string;
  /** La conversation : `<chiffres>@s.whatsapp.net`, `<identifiant masqué>@lid`, ou un groupe (`@g.us`). */
  jid: string;
  /** Tapé sur le téléphone du compte (ou envoyé par nous) plutôt que reçu. */
  deMoi: boolean;
  nom: string | null;
  horodatage: Date;
  type: TypeMessageApplication;
  texte: string | null;
  /** Les chiffres du numéro du contact quand WhatsApp les donne, même pour un identifiant masqué. */
  numero: string | null;
  /** Une image reçue : de quoi la lire (`src/application/capture.ts`). Le gestionnaire ne la garde que pour l'espace d'aide. */
  image?: ImageRecue;
}

export interface RappelsSession {
  qr(texte: string): void | Promise<void>;
  ouverte(jid: string): void | Promise<void>;
  message(m: MessageApplication): void | Promise<void>;
  fermee(cause: CauseFermeture, code: number | undefined): void | Promise<void>;
  /** WhatsApp refuse, dans son accusé, un message que `envoyer` a rendu parti ; `code` : son erreur, `null` si elle ne se lit pas. */
  refus(messageId: string, code: number | null): void | Promise<void>;
}

export interface Session {
  /** Envoie un texte ; rend l'identifiant du message. */
  envoyer(destinataire: string, texte: string): Promise<string>;
  /** Le numéro est-il sur WhatsApp ? Retient au passage son identifiant masqué, pour un premier message (`resolution.ts`). */
  verifier(numero: string): Promise<Verification>;
  /** Ferme la socket sans toucher à la session côté WhatsApp (sommeil, arrêt du service). */
  fermer(): void;
  /** Retire l'appareil lié côté WhatsApp, puis efface l'état : un nouvel appairage sera nécessaire. */
  retirer(): Promise<void>;
}

/**
 * Un message à nous que WhatsApp refuse dans son accusé (`handleBadAck`, Baileys 6.7.23) : le statut ERREUR, le code dans
 * `messageStubParameters`. `null` pour toute autre mise à jour (livré, lu, un message reçu).
 */
export function refusDeLaMiseAJour(
  m: { key: { id?: string | null; fromMe?: boolean | null }; update: { status?: number | null; messageStubParameters?: string[] | null } },
): { id: string; code: number | null } | null {
  if (m.update.status !== proto.WebMessageInfo.Status.ERROR || m.key.fromMe !== true || !m.key.id) return null;
  const code = Number(m.update.messageStubParameters?.[0]);
  return { id: m.key.id, code: Number.isInteger(code) && code > 0 ? code : null };
}

/** Le journal attendu par Baileys : les avertissements et les erreurs vont à la console, le reste se tait. */
type JournalBaileys = NonNullable<Parameters<typeof makeWASocket>[0]['logger']>;
function journalBaileys(compteId: string): JournalBaileys {
  const j = {
    level: 'warn',
    child: () => j,
    trace: () => undefined,
    debug: () => undefined,
    info: () => undefined,
    warn: (o: unknown, m?: string) => console.warn(`application ${compteId} :`, m ?? '', o),
    error: (o: unknown, m?: string) => console.error(`application ${compteId} :`, m ?? '', o),
  };
  return j as unknown as JournalBaileys;
}

const chiffres = (jid: string | null | undefined): string | null => {
  const avant = jid?.split('@')[0]?.split(':')[0] ?? '';
  return /^[0-9]{8,15}$/.test(avant) ? avant : null;
};

/** Le texte et le type d'un message de Baileys, ou `null` pour ce qui n'est pas un message (réaction, suppression...). */
function contenu(brut: WAMessage): { type: TypeMessageApplication; texte: string | null } | null {
  const c = normalizeMessageContent(brut.message);
  if (!c) return null;
  if (c.conversation) return { type: 'text', texte: c.conversation };
  if (c.extendedTextMessage?.text) return { type: 'text', texte: c.extendedTextMessage.text };
  if (c.imageMessage) return { type: 'image', texte: c.imageMessage.caption ?? null };
  if (c.videoMessage) return { type: 'video', texte: c.videoMessage.caption ?? null };
  if (c.audioMessage) return { type: 'audio', texte: null };
  if (c.documentMessage) return { type: 'document', texte: c.documentMessage.fileName ?? null };
  if (c.stickerMessage) return { type: 'sticker', texte: null };
  return null;
}

/**
 * Un message de Baileys en message de l'application, ou `null`.
 *
 * 🔴 Le numéro joint à un message (`senderPn`) est celui de l'EXPÉDITEUR : pour un message tapé sur le téléphone du
 * compte, c'est le nôtre (`decodeMessageNode`, Baileys 6.7.23). Il ne sert donc qu'à un message reçu ; celui d'un
 * message tapé vers un contact masqué se retrouve par `completerNumero`.
 */
export function versMessageApplication(brut: WAMessage): MessageApplication | null {
  const jid = brut.key?.remoteJid;
  const id = brut.key?.id;
  if (!jid || !id || !estIndividuel(jid)) return null;
  const c = contenu(brut);
  if (!c) return null;
  const deMoi = Boolean(brut.key.fromMe);
  const cle: Record<string, unknown> = { ...brut.key };
  const pn = typeof cle.senderPn === 'string' ? cle.senderPn : null;
  const image = deMoi ? null : normalizeMessageContent(brut.message)?.imageMessage;
  return {
    id, jid, deMoi, nom: brut.pushName ?? null,
    horodatage: new Date(Number(brut.messageTimestamp ?? 0) * 1000), type: c.type, texte: c.texte,
    numero: jid.endsWith('@s.whatsapp.net') ? chiffres(jid) : deMoi ? null : chiffres(pn),
    ...(image?.mediaKey && image.directPath
      ? { image: { cle: Buffer.from(image.mediaKey).toString('base64'), chemin: image.directPath } } : {}),
  };
}

/**
 * La trace d'un message que Baileys remet SANS CONTENU (essai 152 du 2026-10-23) : indéchiffré, ou simple marque
 * d'attente que le téléphone de l'entreprise doit compléter. Il était écarté en silence, et un message reçu pendant une
 * coupure n'est arrivé qu'à l'ouverture de ce téléphone. La trace dit ce que WhatsApp remet et quand, sans rien de
 * personnel : ni numéro, ni identifiant de contact, ni texte. `null` pour tout le reste (un message lisible, une réaction,
 * un groupe, et toute autre marque : un appel manqué n'est pas un message perdu).
 */
export function traceDuMessageSansContenu(brut: WAMessage, remise: string): string | null {
  const jid = brut.key?.remoteJid;
  if (!jid || !estIndividuel(jid) || normalizeMessageContent(brut.message)) return null;
  const n = brut.messageStubType;
  const indechiffre = n === WAMessageStubType.CIPHERTEXT;
  if (typeof n === 'number' && !indechiffre) return null;
  const marque = indechiffre ? 'CIPHERTEXT' : 'aucune';
  // La raison d'un message indéchiffré est une phrase de Baileys (vérifié dans la 6.7.23) : ni numéro, ni texte.
  const raison = indechiffre ? brut.messageStubParameters?.[0] : undefined;
  return `message ${brut.key.id ?? '?'} remis sans contenu (${remise}, marque ${marque}`
    + `${raison ? ` : ${String(raison).slice(0, 80)}` : ''}${brut.key.fromMe ? ', de moi' : ''})`;
}

/**
 * Le numéro d'un contact masqué : appris de ses messages reçus, ou de l'envoi qui lui a écrit en premier (`verifier`),
 * retrouvé quand WhatsApp ne le joint pas. Sans lui, la réponse du téléphone tomberait dans une autre conversation que le
 * message auquel elle répond, et la prise de main viserait la mauvaise ; et la première réponse d'une personne à qui l'aide
 * a écrit passerait pour celle d'un inconnu.
 */
export async function completerNumero(m: MessageApplication, c: Pick<Correspondances, 'retenir' | 'numeroDe'>): Promise<MessageApplication> {
  if (!m.jid.endsWith('@lid')) return m;
  if (!m.numero) {
    // Un message REÇU ne se perd pas sur une base muette : il garde l'identifiant masqué, comme quand rien n'est appris.
    const numero = await c.numeroDe(m.jid).catch((err: unknown) => {
      if (m.deMoi) throw err;
      console.error(`application : numéro d'un contact masqué non relu, message ${m.id} gardé sous son identifiant`, err);
      return null;
    });
    return { ...m, numero };
  }
  if (!m.deMoi) await c.retenir(m.jid, m.numero);
  return m;
}

/**
 * Les options du socket. 🔴 `emitOwnEvents: false` : sinon Baileys renvoie chacun de nos envois comme un message « de
 * moi », et chaque réponse de l'agent passerait pour une réponse tapée sur le téléphone, donc pour une prise de main.
 * Les messages tapés sur le téléphone arrivent, eux, par la réception ordinaire.
 */
export const OPTIONS_SOCKET = {
  browser: ['Messaging Me', 'Chrome', '1.0.0'] as [string, string, string],
  markOnlineOnConnect: false,
  syncFullHistory: false,
  emitOwnEvents: false,
} as const;

/**
 * LES DERNIERS MESSAGES ENVOYÉS D'UNE SESSION, gardés pour les renvoyer (essai réel du 2026-10-22). Chaque appareil du
 * client déchiffre sa propre copie ; celui qui échoue en demande un renvoi, et Baileys ne renvoie que ce que
 * `getMessage` lui rend (`sendMessagesAgain`, `Socket/messages-recv.js`, 6.7.23 ; par défaut, rien). Sans elle, une
 * réponse restait « En attente de ce message » sur le mobile et s'affichait sur l'ordinateur. En mémoire et bornée : un
 * renvoi se demande dans les secondes qui suivent, et une copie perdue au redémarrage du service n'est plus renvoyable.
 */
export interface MemoireDesEnvois {
  retenir(id: string, message: proto.IMessage): void;
  retrouver(id: string | null | undefined): proto.IMessage | undefined;
}

export function memoireDesEnvois(borne = 500): MemoireDesEnvois {
  const messages = new Map<string, proto.IMessage>();
  return {
    retenir(id, message) {
      messages.delete(id);
      messages.set(id, message);
      // Une Map garde l'ordre d'insertion : la première clé est la plus ancienne.
      if (messages.size > borne) messages.delete(messages.keys().next().value as string);
    },
    retrouver: (id) => (id ? messages.get(id) : undefined),
  };
}

/**
 * Une mémoire des envois PAR COMPTE, et non par session : le gestionnaire rouvre la session à chaque reprise (515, 428,
 * coupure réseau), et un renvoi demandé juste après doit retrouver les envois d'avant (relecture du 2026-10-22).
 */
export function memoiresDesComptes(): (compteId: string) => MemoireDesEnvois {
  const memoires = new Map<string, MemoireDesEnvois>();
  return (compteId) => {
    let m = memoires.get(compteId);
    if (!m) {
      m = memoireDesEnvois();
      memoires.set(compteId, m);
    }
    return m;
  };
}

/** Les options du socket d'une session, avec `getMessage` sur la mémoire des envois de son compte. */
export function optionsDuSocket(memoire: Pick<MemoireDesEnvois, 'retrouver'>) {
  return { ...OPTIONS_SOCKET, getMessage: async (cle: { id?: string | null }) => memoire.retrouver(cle.id) };
}

/**
 * L'ADRESSE D'UNE RÉPONSE (essai réel du 2026-10-22) : l'identifiant masqué du contact quand il nous a écrit depuis lui,
 * ou qu'une vérification avant un premier message l'a appris (`resolution.ts`), sinon son numéro. WhatsApp adresse la plupart des conversations par identifiant masqué : une réponse envoyée au numéro
 * arrivait sur l'ordinateur du contact et restait « En attente de ce message » sur son mobile ; la même, adressée à son
 * identifiant masqué, est arrivée sur les deux (mesuré sur newCompany). La conversation garde le numéro pour clé.
 */
export async function adresseDeReponse(
  destinataire: string, c: Pick<Correspondances, 'lidDe'>, monLid: string | null | undefined,
): Promise<string> {
  // Sans identifiant masqué à nous (`creds.me.lid`), Baileys 6.7.23 lève à tout envoi vers `@lid` (relecture de 8e9b3d8d).
  if (!monLid || !destinataire.endsWith('@s.whatsapp.net')) return destinataire;
  const numero = chiffres(destinataire);
  return (numero ? await c.lidDe(numero) : null) ?? destinataire;
}

/**
 * Envoie un texte à l'adresse que `adresser` choisit, avec le jeton du contact quand on l'a (`./jetons.ts`), garde le message
 * sous l'identifiant qu'il rend, et rend cet identifiant. `relayMessage` et non `sendMessage` : Baileys 6.7.23 ne laisse
 * joindre un noeud que par lui, et `sendMessage` ne fait rien d'autre pour un texte sans aperçu de lien.
 */
export function envoyeur(
  sock: Pick<WASocket, 'relayMessage'>,
  memoire: Pick<MemoireDesEnvois, 'retenir'>,
  adresser: (destinataire: string) => Promise<string>,
  jetons: Pick<Jetons, 'lire'>,
  monJid: () => string,
): (destinataire: string, texte: string) => Promise<string> {
  return async (destinataire, texte) => {
    const vers = await adresser(destinataire);
    // Un jeton illisible n'empêche pas d'écrire : sans restriction, WhatsApp accepte la réponse sans lui.
    const jeton = await jetons.lire([vers, destinataire]).catch((err: unknown) => {
      journaliser('error', 'application_jeton_illisible', { err });
      return null;
    });
    const m = generateWAMessageFromContent(vers, { extendedTextMessage: { text: texte } }, { userJid: monJid(), messageId: generateMessageIDV2(monJid()) });
    const id = m.key.id;
    if (!id || !m.message) throw new Error('WhatsApp n’a rendu aucun identifiant de message');
    await sock.relayMessage(vers, m.message, { messageId: id, additionalNodes: jeton ? [noeudDuJeton(jeton)] : [] });
    memoire.retenir(id, m.message);
    return id;
  };
}

/** Ouvre la session d'un compte sur son état enregistré (un compte neuf reçoit un QR code par `rappels.qr`). */
export async function ouvrirSession(
  compte: { id: string }, auth: { pool: Pool; cle: Buffer }, rappels: RappelsSession, envois: MemoireDesEnvois,
): Promise<Session> {
  const { state, saveCreds } = await etatAuthPostgres(auth.pool, compte.id, auth.cle);
  const correspondances = correspondancesPostgres(auth.pool, compte.id, auth.cle);
  const jetons = jetonsPostgres(auth.pool, compte.id, auth.cle);
  const { version } = await fetchLatestBaileysVersion();
  const sock: WASocket = makeWASocket({ version, auth: state, logger: journalBaileys(compte.id), ...optionsDuSocket(envois) });

  sock.ev.on('creds.update', async () => {
    try {
      await saveCreds();
    } catch (err) {
      // Des clés de Signal non sauvegardées peuvent faire perdre la session au prochain redémarrage.
      console.error(`application ${compte.id} : identifiants NON sauvegardés`, err);
    }
  });
  // Le contact ne redonne son jeton que la semaine suivante : une base occupée se retente, comme la mise en file d'un message.
  sock.ws.on('CB:notification,type:privacy_token', async (noeud: BinaryNode) => {
    for (const recu of jetonsDeLaNotification(noeud)) {
      for (const attente of [500, 2_000, null]) {
        try {
          await jetons.retenir(recu);
          break;
        } catch (err) {
          if (attente === null) console.error(`application ${compte.id} : jeton d’un contact NON gardé`, err);
          else await new Promise((r) => setTimeout(r, attente));
        }
      }
    }
  });
  const tracerLaRestriction = (): void => {
    lireRestriction(sock).then(
      (r) => journaliser(r.active ? 'warn' : 'info', 'application_restriction', { compte: compte.id, ...r }),
      (err: unknown) => journaliser('warn', 'application_restriction_illisible', { compte: compte.id, err }),
    );
  };
  sock.ev.on('connection.update', async (u) => {
    // Un rejet ici sortirait du gestionnaire d'événements et ferait tomber tout le service (relecture du lot) : il se
    // journalise, la session suivante reprendra.
    try {
      if (u.qr) await rappels.qr(u.qr);
      if (u.connection === 'open') {
        await rappels.ouverte(sock.user?.id ?? '');
        tracerLaRestriction();
      }
      // La fin de la remise de ce qui attendait pendant la coupure : l'heure à comparer aux messages tracés sans contenu.
      if (u.receivedPendingNotifications) console.warn(`application ${compte.id} : messages en attente remis`);
      if (u.connection === 'close') {
        const code = codeDeconnexion(u.lastDisconnect?.error);
        await rappels.fermee(causeDeFermeture(code), code);
      }
    } catch (err) {
      console.error(`application ${compte.id} : changement de connexion non traité`, err);
    }
  });
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    for (const brut of messages) {
      try {
        const lu = versMessageApplication(brut);
        if (!lu) {
          const trace = traceDuMessageSansContenu(brut, type);
          if (trace) console.warn(`application ${compte.id} : ${trace}`);
          continue;
        }
        const m = await completerNumero(lu, correspondances);
        await rappels.message(m);
      } catch (err) {
        console.error(`application ${compte.id} : message ${brut.key?.id ?? '?'} non traité`, err);
      }
    }
  });

  sock.ev.on('messages.update', async (majs) => {
    for (const maj of majs) {
      const refus = refusDeLaMiseAJour(maj);
      if (!refus) continue;
      if (refus.code === 463) tracerLaRestriction();
      try {
        await rappels.refus(refus.id, refus.code);
      } catch (err) {
        console.error(`application ${compte.id} : refus de WhatsApp (${refus.code ?? 'sans code'}) non traité`, err);
      }
    }
  });

  // 🔴 Notre identifiant masqué se lit sur l'état, jamais sur `sock.user` : Baileys 6.7.23 recopie son socket d'une couche à
  // l'autre (`...sock`), ce qui fige `user` à l'ouverture, et WhatsApp ne donne l'identifiant qu'une fois la connexion faite.
  // Après un QR code, chaque réponse partait donc au numéro, et l'envoi échouait (« bad-request »), jusqu'à la reprise
  // suivante de la session (vécu le 2026-12-24).
  const adresser = (destinataire: string) => adresseDeReponse(destinataire, correspondances, state.creds.me?.lid);

  return {
    envoyer: envoyeur(sock, envois, adresser, jetons, () => state.creds.me?.id ?? ''),
    async verifier(numero) {
      if (!(await resoudreDestinataire(sock, correspondances, numero)).present) return { present: false, adresse: null };
      // L'adresse que prendra l'envoi qui suit, calculée comme lui : c'est ce qu'un « En attente » sur le mobile interroge.
      const adresse = await adresser(`${numero}@s.whatsapp.net`);
      return { present: true, adresse: adresse.endsWith('@lid') ? 'lid' : 'numero' };
    },
    fermer() {
      // end() ferme la socket sans détruire la session côté WhatsApp, contrairement à logout().
      sock.end(undefined);
    },
    async retirer() {
      try {
        await sock.logout();
      } finally {
        await effacerEtatAuth(auth.pool, compte.id);
      }
    },
  };
}
