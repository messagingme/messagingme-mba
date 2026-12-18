import { z } from 'zod';
import type { EtatConnexion } from '../otp/etat-connexion';

/**
 * « ÉCRIVEZ-NOUS » PENDANT LA CONNEXION DU NUMÉRO (lot 4 du tunnel, spec
 * `docs/superpowers/specs/2026-12-17-tunnel-numero-accompagne-design.md` § 10). Un client bloqué écrit sans quitter la
 * page, avec jusqu'à trois captures. Ce module ne porte que ce qui se juge sans dépendance : le corps de la demande et la
 * reconnaissance d'une image.
 *
 * 🔴 Rien de ce que le client DÉCLARE ne décide : une image se reconnaît à ses premiers octets, son nom de fichier et son
 * type sont fabriqués par le serveur (le schéma refuse même qu'on les envoie), et le contexte n'est que du texte borné,
 * rendu tel quel dans un e-mail en texte brut.
 */
export const CAPTURES_MAX = 3;
/**
 * La borne du message : celle du formulaire de support (`MESSAGE_MAX`, `src/http/support.ts`), tenue égale par
 * `tests/support-connexion.test.ts`. Écrite ici pour que ce module ne dépende pas de la route, qui l'importe.
 */
export const MESSAGE_CONNEXION_MAX = 5000;
/** 2 Mo par capture, une fois décodée : la console réduit ses images à 1 600 px avant l'envoi, bien en dessous. */
export const CAPTURE_MAX_OCTETS = 2 * 1024 * 1024;
/** La même borne, en caractères de base64 (4 caractères pour 3 octets, bourrage compris). */
const CAPTURE_MAX_BASE64 = Math.ceil(CAPTURE_MAX_OCTETS / 3) * 4;
/**
 * La limite du corps de la route : trois captures au plafond, le message, le contexte et l'enveloppe JSON. Au-delà,
 * Fastify refuse (413) avant de lire.
 */
export const CORPS_MAX_OCTETS = CAPTURES_MAX * CAPTURE_MAX_BASE64 + 256 * 1024;

export type TypeImage = 'png' | 'jpeg' | 'webp';
export const TYPE_MIME: Readonly<Record<TypeImage, string>> = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' };
export const EXTENSION: Readonly<Record<TypeImage, string>> = { png: 'png', jpeg: 'jpg', webp: 'webp' };

const SIGNATURE_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Le type d'une image, lu à ses premiers octets ; `null` pour tout le reste (GIF, SVG, HTML, exécutable, fichier coupé). */
export function imageReconnue(octets: Buffer): TypeImage | null {
  if (octets.length >= SIGNATURE_PNG.length && octets.subarray(0, SIGNATURE_PNG.length).equals(SIGNATURE_PNG)) return 'png';
  if (octets.length >= 3 && octets[0] === 0xff && octets[1] === 0xd8 && octets[2] === 0xff) return 'jpeg';
  if (octets.length >= 12 && octets.toString('latin1', 0, 4) === 'RIFF' && octets.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/** Une capture reçue en base64 : son type et ses octets, ou la raison du refus. */
export function lireCapture(donnees: string): { type: TypeImage; octets: Buffer } | 'pas_une_image' | 'trop_grosse' {
  // `Buffer.from(…, 'base64')` ignore en silence ce qui n'est pas du base64 : l'alphabet se vérifie d'abord.
  if (donnees.length === 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(donnees)) return 'pas_une_image';
  const octets = Buffer.from(donnees, 'base64');
  if (octets.length > CAPTURE_MAX_OCTETS) return 'trop_grosse';
  const type = imageReconnue(octets);
  return type === null ? 'pas_une_image' : { type, octets };
}

const court = (max: number) => z.string().trim().max(max).optional();

/**
 * Ce que le navigateur déclare (spec § 10.2), donné tel quel à l'équipe : les réponses du tunnel, le cas ouvert, la
 * formule, le dernier état de la connexion, la langue, le navigateur, la taille de l'écran, la page. Chaque champ est un
 * texte borné ; une clé inconnue est refusée.
 */
export const contexteConnexion = z.object({
  reponses: court(2000),
  cas: court(100),
  formule: court(40),
  etat: court(1000),
  langue: court(10),
  navigateur: court(400),
  ecran: court(40),
  page: court(200),
}).strict();

export type ContexteConnexion = z.infer<typeof contexteConnexion>;

/** Le corps de la demande : le message, les captures (leurs données seules), le contexte. */
export const corpsConnexion = z.object({
  message: z.string().trim().min(1).max(MESSAGE_CONNEXION_MAX),
  captures: z.array(z.object({ donnees: z.string().min(1).max(CAPTURE_MAX_BASE64) }).strict()).max(CAPTURES_MAX).default([]),
  contexte: contexteConnexion.default({}),
}).strict();

/** Les libellés du contexte dans l'e-mail, dans l'ordre où l'équipe les lit. */
const LIBELLES_CONTEXTE: ReadonlyArray<readonly [keyof ContexteConnexion, string]> = [
  ['page', 'Page'], ['formule', 'Formule'], ['cas', 'Cas ouvert'], ['reponses', 'Réponses du tunnel'], ['etat', 'Dernier état de la connexion'],
  ['langue', 'Langue'], ['navigateur', 'Navigateur'], ['ecran', 'Écran'],
];

/**
 * L'état de l'espace joint à l'e-mail : son offre et la connexion de son numéro (la part de `get_setup_state` qui
 * concerne ce blocage). Chaque lecture échoue seule : l'une en panne, l'autre reste.
 * 🔴 LE CODE DE VÉRIFICATION DU NUMÉRO N'EN SORT JAMAIS (relecture du 2026-12-18) : `lireEtatConnexion` rend le code capté,
 * encore valable, et cet e-mail traverse Resend et les boîtes de l'équipe. L'équipe lit qu'un code est arrivé, et quand.
 */
export async function etatPourLeSupport(l: { offre(): Promise<string>; numero(): Promise<EtatConnexion> }): Promise<string> {
  const [offre, numero] = await Promise.all([l.offre().catch(() => null), l.numero().catch(() => null)]);
  return JSON.stringify({
    offre: offre ?? 'indisponible',
    numero: numero === null ? 'indisponible' : { ...numero, code: numero.code === null ? null : { recu: true, recuLe: numero.code.recuLe } },
  }, null, 1);
}

/**
 * Le corps de l'e-mail, en texte brut : le message du client d'abord, puis ce que son navigateur déclare, puis ce que le
 * SERVEUR a lu lui-même (l'état de l'espace, l'historique de sa connexion). Les deux provenances sont dites, pour que
 * l'équipe sache ce qu'elle peut croire sans vérifier.
 */
export function texteConnexion(e: { message: string; contexte: ContexteConnexion; captures: number; etat: string; historique: readonly string[] | null }): string {
  const declare = LIBELLES_CONTEXTE.flatMap(([cle, libelle]) => (e.contexte[cle] ? [`${libelle} : ${e.contexte[cle]}`] : []));
  return [
    e.message,
    '',
    '---',
    `Captures jointes : ${e.captures}`,
    '',
    'Déclaré par le navigateur du client :',
    ...(declare.length > 0 ? declare : ['(rien)']),
    '',
    'État de l’espace, lu par le serveur :',
    e.etat,
    '',
    'Historique de connexion sur 30 jours, lu par le serveur :',
    ...(e.historique === null ? ['indisponible (la lecture a échoué)'] : e.historique.length > 0 ? e.historique : ['(aucune étape)']),
  ].join('\n');
}
