import { createHash } from 'node:crypto';
import { nomDePiece, POIDS_MAX, typeDePiece } from '../chat-site/pieces';
import type { CompteurDebit } from '../db/debit';
import { journaliser } from '../lib/journal';
import { nomDeFichier } from '../medias/fichier';
import type { InboundOptOut } from '../webhooks/inbound';
import { FilEmailDisparu, jetonDeLAdresse, type FilEmail, type PgFilsEmail, type PieceEmail } from './fils.pg';
import { estUnStopParEmail, lireEmail, type EmailLu } from './lecture';
import type { EnveloppeEmail } from './reception-signature';

/**
 * UN E-MAIL REÇU, DE SON ADRESSE À LA CONVERSATION. 🔴 L'espace et la conversation viennent du jeton de l'adresse, jamais du message : ni
 * l'expéditeur, ni l'objet ne décident de rien.
 *
 * Une adresse déjà donnée reste reçue même si la boîte ne range plus les réponses, ou si l'offre a changé : le client, lui, a répondu.
 * Tout peut être rejoué : le Worker de réception réessaie sur une panne, et le même message ne s'inscrit qu'une fois.
 */

/** `inconnue` : l'adresse n'existe pas ou plus. `ignore` : personne ne l'a écrit. `plein` : trop de messages d'un coup. */
export type IssueEmailEntrant = 'range' | 'deja' | 'ignore' | 'inconnue' | 'plein';

/** Un répondeur qui répond à un autre tourne sans fin : au-delà, ce n'est plus une conversation. */
const PAR_FIL_ET_PAR_HEURE = 30;
const PAR_ESPACE_ET_PAR_HEURE = 2_000;
const HEURE_MS = 60 * 60 * 1000;

export interface DepsEmailEntrant {
  fils: Pick<PgFilsEmail, 'fil' | 'inscrireRecu'>;
  compteur: Pick<CompteurDebit, 'compter'>;
  /** Range une pièce ; `null` : les pièces de l'espace tiennent déjà toute leur place. Sans stockage, `null`. */
  rangerPiece: ((p: { tenantId: string; visiteurId: string; messageId: string; nom: string; mime: string; octets: Buffer }) => Promise<string | null>) | null;
  /** 🔴 Requis : un contact qui répond STOP à un e-mail ne doit plus rien recevoir. */
  optOut: InboundOptOut;
}

export async function traiterEmailEntrant(deps: DepsEmailEntrant, enveloppe: EnveloppeEmail, brut: Buffer): Promise<IssueEmailEntrant> {
  const jeton = jetonDeLAdresse(enveloppe.destinataire);
  const fil = jeton === null ? null : await deps.fils.fil(jeton);
  if (jeton === null || fil === null) return 'inconnue';
  const { accepte } = await deps.compteur.compter([
    // L'empreinte du jeton : la clé d'un compteur se lit dans `/ops`, et le jeton ouvre une conversation.
    { cle: `email.recu.fil|${createHash('sha256').update(jeton).digest('hex').slice(0, 24)}`, dureeMs: HEURE_MS, max: PAR_FIL_ET_PAR_HEURE },
    { cle: `email.recu.espace|${fil.tenantId}`, dureeMs: HEURE_MS, max: PAR_ESPACE_ET_PAR_HEURE },
  ]);
  if (!accepte) {
    journaliser('warn', 'email_entrant_plafond', { tenantId: fil.tenantId, conversationId: fil.conversationId });
    return 'plein';
  }

  const lu = await lireEmail(brut);
  if (lu.automatique) {
    // Une réponse d'absence, ou une liste de diffusion : écartée, mais retrouvable (ni adresse ni texte dans le journal).
    journaliser('info', 'email_entrant_ecarte', { tenantId: fil.tenantId, conversationId: fil.conversationId, raison: 'automatique' });
    return 'ignore';
  }
  const cle = lu.messageId ?? `sha256:${createHash('sha256').update(brut).digest('hex')}`;
  // Avant l'inscription, et une panne remonte : le message rejoué le réécrit, là où une réponse déjà inscrite ne le relirait plus.
  if (estUnStopParEmail(lu.texte)) await deps.optOut(fil.tenantId, fil.waId, `email:${cle}`);
  try {
    const neuf = await deps.fils.inscrireRecu(jeton, {
      cle, sujet: lu.sujet, texte: lu.texte, texteEntier: lu.texteEntier, expediteur: lu.expediteur ?? (enveloppe.expediteur || null),
      messageId: lu.messageId, chaine: lu.chaine, pieces: await rangerLesPieces(deps, fil, `email:${jeton}:${cle}`, lu),
    });
    return neuf ? 'range' : 'deja';
  } catch (err) {
    if (err instanceof FilEmailDisparu) return 'inconnue';
    throw err;
  }
}

/** Chaque pièce, rangée ou nommée avec la raison : l'équipe doit savoir que le client a joint quelque chose. */
async function rangerLesPieces(deps: DepsEmailEntrant, fil: FilEmail, prefixe: string, lu: EmailLu): Promise<PieceEmail[]> {
  const pieces: PieceEmail[] = [];
  for (const [rang, p] of lu.pieces.entries()) {
    const nomBrut = nomDeFichier(p.nom) ?? 'fichier';
    const type = typeDePiece(p.octets);
    if (type === null) { pieces.push({ nom: nomBrut, refus: 'type' }); continue; }
    if (p.octets.length > POIDS_MAX) { pieces.push({ nom: nomBrut, refus: 'poids' }); continue; }
    const nom = nomDePiece(p.nom, type);
    const media = await deps.rangerPiece?.({
      tenantId: fil.tenantId, visiteurId: fil.waId, messageId: `${prefixe}:${rang}`, nom, mime: type.mime, octets: p.octets,
    }) ?? null;
    pieces.push(media === null ? { nom, refus: 'place' } : { nom, type: type.type, mime: type.mime, media });
  }
  return [...pieces, ...lu.enTrop.map((nom): PieceEmail => ({ nom: nomDeFichier(nom) ?? 'fichier', refus: 'nombre' }))];
}
