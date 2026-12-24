import { createHash } from 'node:crypto';
import type { Readable } from 'node:stream';
import { EXTENSION, estSonSeul, nomDeFichier, TAILLE_VIDEO_PDF_MAX, typeFichier } from '../medias/fichier';

/**
 * CE QU'UN VISITEUR JOINT À UN MESSAGE. Son navigateur en dit un nom et un type : ni l'un ni l'autre ne compte. 🔴 Le type se lit sur
 * les octets, et l'extension en découle : un script est aussi du texte, et l'équipe qui l'enregistrerait sous son nom l'exécuterait.
 */
export interface TypeDePiece { type: 'image' | 'video' | 'document' | 'audio'; mime: string; extension: string }

/** 16 Mo, comme une vidéo ou un PDF de la médiathèque. */
export const POIDS_MAX = TAILLE_VIDEO_PDF_MAX;

/**
 * Ce que propose le sélecteur de fichiers du panneau. ⚠️ Des types nommés, sans le HEIC : un iPhone convertit alors ses photos, que la
 * porte refuserait. Ce n'est qu'une aide : seul `typeDePiece` décide.
 */
export const ACCEPTE = 'image/jpeg,image/png,image/gif,image/webp,video/mp4,video/quicktime,'
  + '.mp3,.m4a,.ogg,.wav,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.txt,.csv';

/**
 * Les octets d'un dépôt, ou pourquoi il n'y en a pas : plus lourds que `max`, ou plus longs à venir que `totalMs`. ⚠️ Quitter la boucle
 * laisse la connexion ouverte : il reste de quoi répondre. Muet pendant `silenceMs`, il est coupé : plus personne ne l'envoie.
 */
export async function lireDepot(flux: Readable, max: number, { totalMs, silenceMs }: { totalMs: number; silenceMs: number }): Promise<Buffer | 'fichier_lourd' | 'fichier_lent'> {
  const morceaux: Buffer[] = [];
  let poids = 0;
  const fin = Date.now() + totalMs;
  const silence = setTimeout(() => flux.destroy(), silenceMs);
  try {
    for await (const m of flux as AsyncIterable<Buffer>) {
      silence.refresh();
      poids += m.length;
      if (poids > max) return 'fichier_lourd';
      if (Date.now() > fin) return 'fichier_lent';
      morceaux.push(m);
    }
    return Buffer.concat(morceaux);
  } catch {
    return 'fichier_lent';
  } finally {
    clearTimeout(silence);
  }
}

/**
 * Word, PowerPoint, Excel : ce qui les distingue, dans leur format d'aujourd'hui (une archive), puis dans l'ancien. ⚠️ Excel en dernier :
 * un document ou une présentation porte le classeur de chacun de ses graphiques.
 */
const OFFICE = [
  ['word/document', 'wordprocessingml.document', 'docx', 'WordDocument', 'msword', 'doc'],
  ['ppt/presentation', 'presentationml.presentation', 'pptx', 'PowerPoint Document', 'vnd.ms-powerpoint', 'ppt'],
  ['xl/workbook', 'spreadsheetml.sheet', 'xlsx', 'Workbook', 'vnd.ms-excel', 'xls'],
] as const;
const OPENDOCUMENT: Readonly<Record<string, string>> = { text: 'odt', spreadsheet: 'ods', presentation: 'odp' };

/** Ce qu'est cette pièce, ou `null` si le chat ne la prend pas : un programme, une archive, une photo HEIC, tout ce qu'on ne sait nommer. */
export function typeDePiece(octets: Buffer): TypeDePiece | null {
  const a = (debut: number, fin: number): string => octets.toString('latin1', debut, fin);
  const rendre = (type: TypeDePiece['type'], mime: string, extension: string): TypeDePiece => ({ type, mime, extension });

  if (a(4, 8) === 'ftyp') {
    const marque = a(8, 12);
    if (marque === 'qt  ') return rendre('video', 'video/quicktime', 'mov');
    if (marque === 'M4A ' || marque === 'M4B ' || estSonSeul(octets)) return rendre('audio', 'audio/mp4', 'm4a');
    // Une photo HEIC ou AVIF a la même enveloppe qu'une vidéo MP4.
    if (/^(hei|hev|mif|msf|avi)/.test(marque)) return null;
  }
  const connu = typeFichier(octets);
  if (connu) return rendre(connu === 'application/pdf' ? 'document' : connu === 'video/mp4' ? 'video' : 'image', connu, EXTENSION[connu]);

  if (a(0, 4) === 'RIFF' && a(8, 12) === 'WEBP') return rendre('image', 'image/webp', 'webp');
  if (a(0, 4) === 'RIFF' && a(8, 12) === 'WAVE') return rendre('audio', 'audio/wav', 'wav');
  if (a(0, 4) === 'OggS') return rendre('audio', 'audio/ogg', 'ogg');
  // Un MP3 commence par son étiquette, ou par une trame « couche III ».
  if (a(0, 3) === 'ID3' || (octets[0] === 0xff && (octets[1]! & 0xe6) === 0xe2)) return rendre('audio', 'audio/mpeg', 'mp3');

  if (a(0, 4) === 'PK\x03\x04') {
    const libre = /^mimetypeapplication\/vnd\.oasis\.opendocument\.(text|spreadsheet|presentation)/.exec(a(30, 100));
    if (libre) return rendre('document', `application/vnd.oasis.opendocument.${libre[1]!}`, OPENDOCUMENT[libre[1]!]!);
    const office = octets.includes('[Content_Types].xml') ? OFFICE.find(([partie]) => octets.includes(partie)) : undefined;
    return office ? rendre('document', `application/vnd.openxmlformats-officedocument.${office[1]}`, office[2]) : null;
  }
  // L'enveloppe d'un vieux document est aussi celle d'un installeur Windows.
  if (a(0, 8) === '\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1') {
    const office = OFFICE.find(([, , , flux]) => octets.includes(flux, 0, 'utf16le'));
    return office ? rendre('document', `application/${office[4]}`, office[5]) : null;
  }
  const lisible = (o: number): boolean => (o >= 32 && o !== 127) || o === 9 || o === 10 || o === 13;
  return octets.length > 0 && octets.every(lisible) ? rendre('document', 'text/plain', 'txt') : null;
}

/** Le nom sous lequel elle s'enregistre : le sien, sans chemin, avec l'extension de ce qu'elle est. */
export function nomDePiece(brut: unknown, { extension }: TypeDePiece): string {
  const base = (nomDeFichier(brut) ?? '').replace(/\.[a-z0-9]{1,8}$/i, '').trim();
  return `${base || 'fichier'}.${extension}`;
}

/**
 * Une pièce se range sous un code qui dérive du message (un envoi renvoyé la retrouve), et son message la désigne par un identifiant de
 * média, à la place de celui de Meta : `site:chat_…`, que rien d'autre ne porte.
 */
export function identifiantDePiece(messageId: string): { code: string; mediaId: string } {
  const code = `chat_${createHash('sha256').update(messageId).digest('hex').slice(0, 40)}`;
  return { code, mediaId: `site:${code}` };
}

/** Le code d'une pièce du site ; `null` : un média de WhatsApp. */
export function codeDePiece(mediaId: string): string | null {
  return /^site:(chat_[0-9a-f]{40})$/.exec(mediaId)?.[1] ?? null;
}
