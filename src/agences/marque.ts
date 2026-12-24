import { z } from 'zod';
import { octetsDepuisDataUrl, typeImage } from '../rcs/image';

/** Les règles de la marque d'une agence (0377), sans la base. */

/** Le logo part dans chaque page et chaque e-mail ; l'écran le réduit avant l'envoi. */
export const LOGO_MAX = 512 * 1024;
/** Une icône d'onglet s'affiche en 32 pixels. Les deux ensemble tiennent dans le corps d'une requête (1 Mo). */
export const ICONE_MAX = 128 * 1024;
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

/** Contrôle, format et largeur nulle (`src/user/nom-espace.ts`) : un texte invisible ou à l'envers. Le retour à la ligne reste permis. */
const INVISIBLE = /(?!\n)[<>\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u115F\u1160\u3164\uFFA0]/u;
/**
 * 🔴 Une messagerie rend CLIQUABLE un nom de domaine nu (« connexion-espace.com »), sans `https` ni barre. Le nom et le mot de l'agence
 * partent dans des e-mails de NOTRE domaine d'envoi : aucun `mot.mot` n'y entre, quitte à refuser « prêt.Merci » sans espace.
 */
const LIEN = /https?:|www[.。．｡]|[\p{L}\p{N}-]{2,}[.。．｡]\p{L}{2,}/iu;

/** Un texte facultatif : vide, il n'y en a pas. */
const facultatif = (max: number, trop: string) => z.string().trim().max(max, trop)
  .refine((v) => !INVISIBLE.test(v), 'Ce texte contient un caractère interdit.').nullable().default(null).transform((v) => v || null);

/**
 * Ce que l'agence publie. `logo` absent : le logo d'avant reste ; `null` : plus de logo. Chaque message est lu tel quel par
 * l'agence sous son formulaire.
 */
export const saisieMarque = z.object({
  nom: z.string().trim().min(1, 'Donnez le nom à afficher.').max(60, 'Le nom affiché tient en 60 caractères.')
    .refine((v) => !INVISIBLE.test(v) && !v.includes('\n'), 'Le nom affiché contient un caractère interdit.')
    .refine((v) => !LIEN.test(v), 'Le nom affiché ne porte pas d’adresse de site : écrivez « Paul », pas « paul.fr ».')
    .refine((v) => !USURPE.test(v), 'Ce nom est celui d’une autre marque : prenez celui de votre agence.'),
  couleur: z.string().trim().toLowerCase().regex(/^#[0-9a-f]{6}$/, 'La couleur s’écrit comme #0066aa.')
    .refine((v) => contrasteSurBlanc(v) >= CONTRASTE_MIN, 'Cette couleur est trop claire : un texte blanc ne s’y lit pas. Prenez-en une plus foncée.'),
  emailSupport: z.string().trim().toLowerCase().max(254, 'L’e-mail de support est trop long.').pipe(z.email('L’e-mail de support n’est pas une adresse valide.')),
  sousDomaine: z.string().trim().toLowerCase()
    .regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, 'L’adresse prend de 3 à 40 lettres sans accent, chiffres ou tirets, sans tiret au début ni à la fin.')
    .refine((v) => !v.startsWith('xn--') && !RESERVES.has(v) && !USURPE.test(v), 'Cette adresse est réservée : choisissez-en une autre.'),
  logo: z.string().nullable().optional(),
  icone: z.string().nullable().optional(),
  accueil: facultatif(160, 'La phrase d’accueil tient en 160 caractères.'),
  invitation: facultatif(400, 'Le mot de l’invitation tient en 400 caractères.')
    .refine((v) => v === null || !LIEN.test(v), 'Le mot de l’invitation ne porte ni lien, ni adresse de site, ni e-mail : l’e-mail a déjà le bouton pour entrer.'),
  menuFonce: z.boolean().default(false),
  lienAide: facultatif(500, 'Le lien d’aide est trop long.')
    .refine((v) => v === null || (v.startsWith('https://') && z.url().safeParse(v).success), 'Le lien d’aide est une adresse complète, qui commence par https://'),
}).strict();
export type SaisieMarque = z.infer<typeof saisieMarque>;

/** Le logo, ou l'icône, d'une data URL, jugé sur ses OCTETS, ou la phrase du refus. */
export function lireLogo(dataUrl: string, quoi: 'Le logo' | 'L’icône' = 'Le logo'): { bytes: Buffer; mime: MimeLogo } | string {
  const bytes = octetsDepuisDataUrl(dataUrl);
  const mime = bytes === null ? null : typeImage(bytes);
  if (bytes === null || (mime !== 'image/png' && mime !== 'image/jpeg')) return `${quoi} doit être une image PNG ou JPEG.`;
  if (quoi === 'Le logo' && bytes.length > LOGO_MAX) return 'Le logo est trop lourd : 512 Ko au plus.';
  if (quoi === 'L’icône' && bytes.length > ICONE_MAX) return 'L’icône est trop lourde : 128 Ko au plus.';
  return { bytes, mime };
}

/** Le sous-domaine d'un hôte du domaine des agences, ou `null`. Un domaine vide n'en reconnaît aucun. */
export function sousDomaineDe(hote: string, domaine: string): string | null {
  const h = hote.trim().toLowerCase();
  if (domaine === '' || !h.endsWith(`.${domaine}`)) return null;
  const s = h.slice(0, -(domaine.length + 1));
  return /^[a-z0-9-]{3,40}$/.test(s) ? s : null;
}
