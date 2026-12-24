import { PassThrough, Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { ACCEPTE, codeDePiece, identifiantDePiece, lireDepot, nomDePiece, typeDePiece } from '../src/chat-site/pieces';
import { lireMediaRecu, MediaExpire, mediasRecusParEspace } from '../src/inbox/media-entrant';

/** CE QU'UN VISITEUR DU SITE PEUT JOINDRE : jugé sur les octets, jamais sur le nom ni sur le type que son navigateur annonce. */
const texte = (t: string): Buffer => Buffer.from(t, 'latin1');
const hexa = (h: string, suite = ''): Buffer => Buffer.concat([Buffer.from(h, 'hex'), texte(suite)]);
const boite = (marque: string): Buffer => hexa('00000020', `ftyp${marque}\0\0\0\0isom`);
const zip = (...noms: string[]): Buffer => Buffer.concat(noms.map((n) => hexa('504b0304', `${'\0'.repeat(26)}${n}\0\x01`)));
/** Un MP4 entier : sa marque, puis le genre de chacune de ses pistes. */
const bloc = (nom: string, ...dedans: Buffer[]): Buffer => {
  const taille = Buffer.alloc(4);
  taille.writeUInt32BE(dedans.reduce((n, b) => n + b.length, 8));
  return Buffer.concat([taille, texte(nom), ...dedans]);
};
const mp4 = (marque: string, ...pistes: ('vide' | 'soun')[]): Buffer => Buffer.concat([bloc('ftyp', texte(`${marque}\0\0\0\0isom`)), bloc('moov', ...pistes.map((genre) =>
  bloc('trak', bloc('mdia', bloc('hdlr', texte(`${'\0'.repeat(8)}${genre}${'\0'.repeat(12)}`)), bloc('minf', bloc('stbl', bloc('stsd', texte('\0\0\0\0\0\0\0\x01'), bloc('mp4a', Buffer.alloc(28)))))))))]);
const ole = (flux: string): Buffer => Buffer.concat([hexa('d0cf11e0a1b11ae1', '\0'.repeat(600)), Buffer.from(flux, 'utf16le')]);

describe('le type d’une pièce', () => {
  const CAS: [string, Buffer, string, string][] = [
    ['photo', hexa('ffd8ffe0'), 'image image/jpeg', 'jpg'], ['PNG', hexa('89504e470d0a1a0a'), 'image image/png', 'png'], ['GIF', texte('GIF89a..'), 'image image/gif', 'gif'],
    ['WebP', texte('RIFF\x10\0\0\0WEBPVP8 '), 'image image/webp', 'webp'],
    ['MP4', boite('isom'), 'video video/mp4', 'mp4'], ['vidéo d’iPhone', boite('qt  '), 'video video/quicktime', 'mov'],
    ['MP3 étiqueté', texte('ID3\x04'), 'audio audio/mpeg', 'mp3'], ['MP3 nu', hexa('fffb9064'), 'audio audio/mpeg', 'mp3'], ['mémo d’iPhone', boite('M4A '), 'audio audio/mp4', 'm4a'],
    ['vocal d’Android', mp4('mp42', 'soun'), 'audio audio/mp4', 'm4a'], ['vocal d’Android, marque 3GP', mp4('3gp4', 'soun'), 'audio audio/mp4', 'm4a'],
    ['vidéo d’Android', mp4('mp42', 'soun', 'vide'), 'video video/mp4', 'mp4'],
    ['OGG', texte('OggS\0'), 'audio audio/ogg', 'ogg'], ['WAV', texte('RIFF\x10\0\0\0WAVEfmt '), 'audio audio/wav', 'wav'],
    ['PDF', texte('%PDF-1.7'), 'document application/pdf', 'pdf'], ['texte', Buffer.from('Référence : 12\r\n\tDélai', 'utf8'), 'document text/plain', 'txt'],
    ['Word', zip('[Content_Types].xml', 'word/document.xml'), 'document application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx'],
    ['Excel', zip('[Content_Types].xml', 'xl/workbook.xml'), 'document application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx'],
    ['PowerPoint', zip('[Content_Types].xml', 'ppt/presentation.xml'), 'document application/vnd.openxmlformats-officedocument.presentationml.presentation', 'pptx'],
    ['PowerPoint dont un graphique porte son classeur', zip('[Content_Types].xml', 'xl/workbook.xml', 'ppt/presentation.xml'), 'document application/vnd.openxmlformats-officedocument.presentationml.presentation', 'pptx'],
    ['Word qui porte un classeur', zip('[Content_Types].xml', 'xl/workbook.xml', 'word/document.xml'), 'document application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx'],
    ['vieux Word', ole('WordDocument'), 'document application/msword', 'doc'], ['vieil Excel', ole('Workbook'), 'document application/vnd.ms-excel', 'xls'],
    ['vieux PowerPoint', ole('PowerPoint Document'), 'document application/vnd.ms-powerpoint', 'ppt'],
    ...([['text', 'odt'], ['spreadsheet', 'ods'], ['presentation', 'odp']] as const).map(([genre, ext]): [string, Buffer, string, string] =>
      [ext, zip(`mimetypeapplication/vnd.oasis.opendocument.${genre}PK`), `document application/vnd.oasis.opendocument.${genre}`, ext]),
  ];

  it('🔴 se lit sur ses octets', () => {
    for (const [nom, octets, attendu, extension] of CAS) {
      const t = typeDePiece(octets);
      expect(t && [`${t.type} ${t.mime}`, t.extension], nom).toEqual([attendu, extension]);
    }
  });

  it('🔴 le sélecteur du panneau propose tout ce que la porte prend ; ni `image/*` ni HEIC, pour qu’un iPhone convertisse ses photos', () => {
    const proposes = ACCEPTE.split(',');
    for (const [nom, octets] of CAS) {
      const { mime, extension } = typeDePiece(octets)!;
      expect(proposes.includes(mime) || proposes.includes(`.${extension}`), nom).toBe(true);
    }
    expect(ACCEPTE).not.toMatch(/\*|hei[cf]/i);
  });

  it('🔴 le reste est refusé : un programme, une archive, un installeur, une photo HEIC, un fichier vide', () => {
    const REFUS: [string, Buffer][] = [
      ['programme', texte('MZ\x90\0\x03')], ['archive', zip('contrat.pdf')], ['archive qui imite Word', zip('word/document.xml')], ['installeur', ole('Property')],
      ['vidéo 3GP', mp4('3gp4', 'vide')], ['HEIC', boite('heic')], ['AVIF', boite('avif')], ['vide', Buffer.alloc(0)], ['texte en UTF-16', Buffer.from('\ufeffBonjour', 'utf16le')], ['données', hexa('00010203')],
    ];
    for (const [nom, octets] of REFUS) expect(typeDePiece(octets), nom).toBeNull();
  });

  it('🔴 son extension est celle de ce qu’elle EST : un script renommé, ou une page, s’enregistre en .txt', () => {
    const nom = (brut: unknown, octets: Buffer): string => nomDePiece(brut, typeDePiece(octets)!);
    expect(nom('facture.bat', texte('@echo off'))).toBe('facture.txt');
    expect(nom('page.html', texte('<script>alert(1)</script>'))).toBe('page.txt');
    expect(nom('C:\\Users\\moi\\Devis n°3.PDF', texte('%PDF-1.7'))).toBe('Devis n°3.pdf');
    expect(nom('v1.2 finale', texte('%PDF-1.7'))).toBe('v1.2 finale.pdf');
    for (const vide of ['', '.exe', undefined, 12]) expect(nom(vide, texte('%PDF-1.7')), String(vide)).toBe('fichier.pdf');
  });
});

describe('lire un dépôt', () => {
  const lire = (flux: Readable, max = 4, delais: { totalMs?: number; silenceMs?: number } = {}) => lireDepot(flux, max, { totalMs: 1_000, silenceMs: 1_000, ...delais });

  it('🔴 jamais plus que le poids permis, ni plus longtemps que le délai', async () => {
    const de = (...m: string[]) => Readable.from(m.map((x) => Buffer.from(x)));
    expect(await lire(de('ab', 'cd'))).toEqual(Buffer.from('abcd'));
    expect(await lire(de())).toEqual(Buffer.alloc(0));
    const lourd = de('ab', 'cd', 'e', 'f');
    expect([await lire(lourd), lourd.destroyed]).toEqual(['fichier_lourd', true]);
    const lent = new PassThrough();
    const goutte = setInterval(() => lent.write('a'), 5);
    expect(await lire(lent, 1_000, { totalMs: 30 })).toBe('fichier_lent');
    clearInterval(goutte);
  });

  it('🔴 lent mais régulier, il arrive entier : seul un silence le coupe', async () => {
    vi.useFakeTimers();
    try {
      const flux = new PassThrough();
      const lu = lire(flux, 4, { totalMs: 60_000, silenceMs: 30_000 });
      for (let i = 0; i < 3; i += 1) {
        flux.write('a');
        await vi.advanceTimersByTimeAsync(19_000);
      }
      flux.end();
      expect(await lu).toEqual(Buffer.from('aaa'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('🔴 muet ou coupé en route, il rend sa place sans attendre le délai', async () => {
    const muet = new PassThrough();
    muet.write('ab');
    expect([await lire(muet, 4, { silenceMs: 20 }), muet.destroyed]).toEqual(['fichier_lent', true]);
    const coupe = new PassThrough();
    coupe.write('ab');
    setTimeout(() => coupe.destroy(new Error('coupé')), 5);
    expect(await lire(coupe)).toBe('fichier_lent');
  });
});

describe('relire une pièce reçue', () => {
  const M = `site:site_${'a'.repeat(32)}:abcdefgh`;

  it('son identifiant dérive du message, et ne se confond pas avec celui d’un média de Meta ni d’un PDF de HubSpot', () => {
    const { code, mediaId } = identifiantDePiece(M);
    expect(identifiantDePiece(M)).toEqual({ code, mediaId });
    expect(identifiantDePiece(`${M}i`).code).not.toBe(code);
    expect(codeDePiece(mediaId)).toBe(code);
    for (const autre of ['1234567890', code, `site:doc_${'0'.repeat(32)}`, `${mediaId}/..`, 'site:']) expect(codeDePiece(autre), autre).toBeNull();
  });

  it('🔴 elle se lit là où elle est, dans l’espace du message ; absente, elle est « expirée » ; les autres médias suivent leur chemin', async () => {
    const appels: unknown[][] = [];
    let piece: Buffer | null = Buffer.from('x');
    const chez = (nom: string) => ({ telechargerEntrant: async (id: string, max: number) => { appels.push([nom, id, max]); return { bytes: Buffer.from('m'), mime: null }; } });
    const media = mediasRecusParEspace({
      cle360dialog: async (t) => (t === 't360' ? 'cle' : null), global: chez('meta'), pour360dialog: () => chez('360'),
      pieces: { lirePiece: async (t, code, max) => { appels.push(['pièce', t, code, max]); return piece; } },
    });
    const { code, mediaId } = identifiantDePiece(M);
    expect(await media.telechargerEntrant(mediaId, 9, 't360')).toEqual({ bytes: piece, mime: null });
    piece = null;
    await expect(media.telechargerEntrant(mediaId, 9, 't1')).rejects.toEqual(new MediaExpire(mediaId));
    await media.telechargerEntrant('123', 9, 't1');
    await media.telechargerEntrant('123', 9, 't360');
    expect(appels).toEqual([['pièce', 't360', code, 9], ['pièce', 't1', code, 9], ['meta', '123', 9], ['360', '123', 9]]);
  });

  it('trop vieille, elle n’est « plus disponible » : WhatsApp n’y est pour rien ; un média de WhatsApp, lui, le dit encore', async () => {
    const lire = (mediaId: string) => lireMediaRecu({
      messages: { lireMessagePourTranscription: async () => ({ mediaId, mediaMime: null, mediaNom: null, mediaExpire: true }) },
      media: { telechargerEntrant: async () => { throw new Error('à ne pas appeler'); } }, tailleMaxOctets: 9,
    }, 't1', 'm');
    await expect(lire(identifiantDePiece(M).mediaId)).rejects.toThrow(/^ce fichier n'est plus disponible \(conservation de 7 jours\)$/);
    await expect(lire('123')).rejects.toThrow(/^ce fichier n'est plus disponible chez WhatsApp \(conservation de 7 jours\)$/);
  });
});
