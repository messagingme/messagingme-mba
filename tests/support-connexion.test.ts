import { describe, it, expect } from 'vitest';
import { CAPTURE_MAX_OCTETS, CAPTURES_MAX, MESSAGE_CONNEXION_MAX, corpsConnexion, etatPourLeSupport, imageReconnue, lireCapture } from '../src/http/support-connexion';
import type { EtatConnexion } from '../src/otp/etat-connexion';
import { contexteConnexion } from '../src/http/support-connexion';
import * as console_ from '../web/lib/support-connexion';
import { MESSAGE_MAX } from '../src/http/support';

/**
 * LE CORPS DE « ÉCRIVEZ-NOUS » PENDANT LA CONNEXION DU NUMÉRO (lot 4 du tunnel, 2026-12-18). Un client envoie un message,
 * jusqu'à trois captures et un contexte déclaré par son navigateur : tout est borné, et une image se reconnaît à ses
 * premiers octets, jamais au type qu'il déclare.
 */
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([1, 2, 3, 4]), Buffer.from('WEBPVP8 ')]);
const b64 = (b: Buffer) => b.toString('base64');

describe('reconnaître une image à ses premiers octets', () => {
  it('🔴 PNG, JPEG et WebP sont reconnus', () => {
    expect(imageReconnue(PNG)).toBe('png');
    expect(imageReconnue(JPEG)).toBe('jpeg');
    expect(imageReconnue(WEBP)).toBe('webp');
  });

  it('🔴 tout le reste est refusé : un GIF, du HTML, un SVG, un exécutable, un PNG tronqué, un fichier vide', () => {
    for (const [nom, octets] of [
      ['gif', Buffer.from('GIF89a........')], ['html', Buffer.from('<html><script>alert(1)</script>')],
      ['svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')],
      ['exe', Buffer.from([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0])],
      ['png tronqué', PNG.subarray(0, 5)], ['riff sans webp', Buffer.concat([Buffer.from('RIFF'), Buffer.from([1, 2, 3, 4]), Buffer.from('WAVEfmt ')])],
      ['vide', Buffer.alloc(0)],
    ] as const) expect(imageReconnue(octets), nom).toBeNull();
  });
});

describe('lire une capture reçue en base64', () => {
  it('🔴 une image valide rend son type et ses octets', () => {
    expect(lireCapture(b64(PNG))).toEqual({ type: 'png', octets: PNG });
  });

  it('🔴 ce qui n’est pas une image, ou pas du base64, est refusé', () => {
    expect(lireCapture(b64(Buffer.from('<html>')))).toBe('pas_une_image');
    expect(lireCapture('ceci n’est pas du base64 !')).toBe('pas_une_image');
    expect(lireCapture('')).toBe('pas_une_image');
  });

  it('🔴 la borne se compte sur les octets DÉCODÉS : 2 Mo passent, un octet de plus non', () => {
    const juste = Buffer.concat([PNG, Buffer.alloc(CAPTURE_MAX_OCTETS - PNG.length)]);
    expect(lireCapture(b64(juste))).toMatchObject({ type: 'png' });
    expect(lireCapture(b64(Buffer.concat([juste, Buffer.from([0])])))).toBe('trop_grosse');
  });
});

describe('le corps de la demande', () => {
  const corps = (o: Record<string, unknown> = {}) => corpsConnexion.safeParse({ message: 'Je suis bloqué au code', ...o });

  it('la borne du message est celle du formulaire de support', () => {
    expect(MESSAGE_CONNEXION_MAX).toBe(MESSAGE_MAX);
  });

  it('🔴 un message, de zéro à trois captures, un contexte de textes courts', () => {
    const lu = corps({ captures: [{ donnees: b64(PNG) }], contexte: { cas: 'apporte', formule: 'free', page: '/connecter-whatsapp' } });
    expect(lu.success).toBe(true);
    expect(corps().success).toBe(true);
    expect(corps({ captures: Array.from({ length: CAPTURES_MAX }, () => ({ donnees: b64(PNG) })) }).success).toBe(true);
  });

  it('🔴 refusés : la quatrième capture, un message vide ou de 5 001 caractères, un contexte trop long ou inconnu, une clé de trop', () => {
    expect(corps({ captures: Array.from({ length: CAPTURES_MAX + 1 }, () => ({ donnees: b64(PNG) })) }).success).toBe(false);
    expect(corps({ message: '   ' }).success).toBe(false);
    expect(corps({ message: 'x'.repeat(5001) }).success).toBe(false);
    expect(corps({ message: 'x'.repeat(5000) }).success).toBe(true);
    expect(corps({ contexte: { cas: 'x'.repeat(2001) } }).success).toBe(false);
    expect(corps({ contexte: { inconnu: 'x' } }).success).toBe(false);
    expect(corps({ replyTo: 'pirate@exemple.fr' }).success).toBe(false);
    // Le nom et le type d'une capture ne se déclarent pas : le serveur les fabrique.
    expect(corps({ captures: [{ donnees: b64(PNG), nom: '../../etc/passwd' }] }).success).toBe(false);
  });
});

describe('l’état de l’espace joint à l’e-mail', () => {
  const etat = (code: EtatConnexion['code']): EtatConnexion => ({
    fourni: '+447700900123', code, destination: 'api', connecte: null, abonnement: null, inclusDansLePro: false,
  } as EtatConnexion);

  it('🔴 le code de vérification du numéro ne part JAMAIS : l’e-mail dit seulement qu’un code est arrivé, et quand (relecture du 2026-12-18)', async () => {
    const texte = await etatPourLeSupport({ offre: async () => 'base', numero: async () => etat({ code: '482913', recuLe: '2026-12-18T09:03:00.000Z' }) });
    expect(texte).not.toContain('482913');
    expect(JSON.parse(texte)).toMatchObject({ offre: 'base', numero: { fourni: '+447700900123', destination: 'api', code: { recu: true, recuLe: '2026-12-18T09:03:00.000Z' } } });
    // Sans code capté, rien d'inventé.
    expect(JSON.parse(await etatPourLeSupport({ offre: async () => 'pro', numero: async () => etat(null) })).numero.code).toBeNull();
  });

  it('🔴 une lecture en panne ne fait pas perdre l’autre', async () => {
    const sansOffre = JSON.parse(await etatPourLeSupport({ offre: async () => { throw new Error('base'); }, numero: async () => etat(null) }));
    expect(sansOffre).toMatchObject({ offre: 'indisponible', numero: { fourni: '+447700900123' } });
    const sansNumero = JSON.parse(await etatPourLeSupport({ offre: async () => 'solo', numero: async () => { throw new Error('meta'); } }));
    expect(sansNumero).toEqual({ offre: 'solo', numero: 'indisponible' });
  });
});

describe('la console et le serveur tiennent les mêmes bornes', () => {
  it('🔴 les captures et le message : la console refuse ou coupe là où le serveur refuserait', () => {
    expect(console_.CAPTURES_MAX).toBe(CAPTURES_MAX);
    expect(console_.MESSAGE_MAX).toBe(MESSAGE_CONNEXION_MAX);
    expect(console_.CAPTURE_MAX_OCTETS).toBe(CAPTURE_MAX_OCTETS);
  });

  it('🔴 chaque champ du contexte : à la borne de la console le serveur accepte, un caractère de plus il refuse', () => {
    for (const [cle, max] of Object.entries(console_.BORNES_CONTEXTE)) {
      expect(contexteConnexion.safeParse({ [cle]: 'x'.repeat(max) }).success, cle).toBe(true);
      expect(contexteConnexion.safeParse({ [cle]: 'x'.repeat(max + 1) }).success, cle).toBe(false);
    }
    // La console n'envoie pas la formule : le serveur la lit lui-même. Tout le reste du schéma est déclaré par elle.
    expect(Object.keys(contexteConnexion.shape).filter((c) => c !== 'formule').sort()).toEqual(Object.keys(console_.BORNES_CONTEXTE).sort());
  });
});
