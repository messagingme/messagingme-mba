import { z } from 'zod';
import { octetsDepuisDataUrl, typeImage } from '../rcs/image';

/** Les règles de la marque d'une agence (0377), sans la base. */

/** Le logo part dans chaque page et chaque e-mail ; l'écran le réduit avant l'envoi. */
export const LOGO_MAX = 512 * 1024;
export type MimeLogo = 'image/png' | 'image/jpeg';

/** Des noms que nos propres services portent ou porteront sur le domaine des agences. */
const RESERVES = new Set([
  'admin', 'aide', 'api', 'app', 'assets', 'auth', 'cdn', 'connexion', 'console', 'dns', 'docs', 'email', 'ftp', 'help', 'login', 'mail', 'mcp',
  'mta-sts', 'ops', 'send', 'smtp', 'static', 'status', 'support', 'test', 'webhook', 'webhooks', 'widget', 'www',
]);

/**
 * 🔴 La marque part en ligne sans relecture : ni son nom ni son adresse ne se font passer pour WhatsApp, pour Meta ou pour nous.
 * Le reste se retire après coup dans `/ops`.
 */
const USURPE = /whats\s*-?app|facebook|instagram|messaging\s*-?me|^meta$/i;

const canal = (v: number): number => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
/** Le contraste WCAG d'une couleur `#rrggbb` avec le blanc : un bouton porte un texte blanc sur elle. */
export function contrasteSurBlanc(couleur: string): number {
  const n = Number.parseInt(couleur.slice(1), 16);
  return 1.05 / (0.2126 * canal(n >> 16) + 0.7152 * canal((n >> 8) & 255) + 0.0722 * canal(n & 255) + 0.05);
}
export const CONTRASTE_MIN = 4.5;

/**
 * Ce que l'agence publie. `logo` absent : le logo d'avant reste ; `null` : plus de logo. Chaque message est lu tel quel par
 * l'agence sous son formulaire.
 */
export const saisieMarque = z.object({
  nom: z.string().trim().min(1, 'Donnez le nom à afficher.').max(60, 'Le nom affiché tient en 60 caractères.')
    .refine((v) => !/[\p{Cc}<>]/u.test(v), 'Le nom affiché contient un caractère interdit.')
    .refine((v) => !USURPE.test(v), 'Ce nom est celui d’une autre marque : prenez celui de votre agence.'),
  couleur: z.string().trim().toLowerCase().regex(/^#[0-9a-f]{6}$/, 'La couleur s’écrit comme #0066aa.')
    .refine((v) => contrasteSurBlanc(v) >= CONTRASTE_MIN, 'Cette couleur est trop claire : un texte blanc ne s’y lit pas. Prenez-en une plus foncée.'),
  emailSupport: z.string().trim().toLowerCase().max(254, 'L’e-mail de support est trop long.').pipe(z.email('L’e-mail de support n’est pas une adresse valide.')),
  sousDomaine: z.string().trim().toLowerCase()
    .regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, 'L’adresse prend de 3 à 40 lettres sans accent, chiffres ou tirets, sans tiret au début ni à la fin.')
    .refine((v) => !v.startsWith('xn--') && !RESERVES.has(v) && !USURPE.test(v), 'Cette adresse est réservée : choisissez-en une autre.'),
  logo: z.string().nullable().optional(),
}).strict();
export type SaisieMarque = z.infer<typeof saisieMarque>;

/** Le logo d'une data URL, jugé sur ses OCTETS, ou la phrase du refus. */
export function lireLogo(dataUrl: string): { bytes: Buffer; mime: MimeLogo } | string {
  const bytes = octetsDepuisDataUrl(dataUrl);
  const mime = bytes === null ? null : typeImage(bytes);
  if (bytes === null || (mime !== 'image/png' && mime !== 'image/jpeg')) return 'Le logo doit être une image PNG ou JPEG.';
  if (bytes.length > LOGO_MAX) return 'Le logo est trop lourd : 512 Ko au plus.';
  return { bytes, mime };
}

/** Le sous-domaine d'un hôte du domaine des agences, ou `null`. Un domaine vide n'en reconnaît aucun. */
export function sousDomaineDe(hote: string, domaine: string): string | null {
  const h = hote.trim().toLowerCase();
  if (domaine === '' || !h.endsWith(`.${domaine}`)) return null;
  const s = h.slice(0, -(domaine.length + 1));
  return /^[a-z0-9-]{3,40}$/.test(s) ? s : null;
}
