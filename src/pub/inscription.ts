import { z } from 'zod';
import { journaliser } from '../lib/journal';
import { ipIndicative } from '../ops/tentatives';
import type { ChampPub } from './conversions-meta.pg';
import type { Fait } from './conversions-meta';

/**
 * L'ACCORD DONNÉ À LA CRÉATION D'UN COMPTE, ET L'INSCRIPTION QUI EN DÉCOULE (lot 2 du plan pixel). Les routes de
 * création (`/auth/signup` pour une adresse connue, `/auth/signup/confirm` au clic sur le lien d'une adresse neuve,
 * `/auth/google`, `/oauth/consentement/google`) appellent `apresEntree` une fois l'entrée réussie. La console envoie
 * `pub: { accord: true, fbc?, fbp? }` avec l'accord, rien sinon. `banniere: true`, toujours posé par la console depuis le
 * 2026-12-23 : l'accord vient de la bannière de la vitrine, ou du clic qui crée l'espace (écrit sous le bouton) ; il ne vaut que pour l'identité qui NAÎT de cette entrée. Sans cette garde, une
 * personne qui a coupé « Partager avec Meta » le rouvrirait en se connectant par Google depuis un navigateur qui a accepté.
 *
 * 🔴 PAS D'ACCORD DANS LE CORPS, RIEN NE PART : sans `pub.accord === true`, rien ne s'écrit et rien ne part. Une entrée Google
 * ou un clic sur le lien marquent seulement l'adresse comme prouvée, ce qui ne fait rien partir à lui seul.
 */

/** Le format des identifiants de Meta (`fb.<version>.<horodatage>.<valeur>`), borné : tout le reste est ignoré. */
const IDENTIFIANT_META = /^fb\.[0-9]+\.[0-9]+\.[A-Za-z0-9_.-]+$/;
const identifiant = z.string().max(500).regex(IDENTIFIANT_META);

/** Un identifiant de Meta (`fbc`, `fbp`) valide, ou `null` : toute autre valeur est ignorée, jamais refusée. */
export function identifiantMeta(v: unknown): string | null {
  const lu = identifiant.safeParse(v);
  return lu.success ? lu.data : null;
}
const corpsPub = z.object({
  pub: z.object({ accord: z.literal(true), fbc: z.unknown().optional(), fbp: z.unknown().optional(), banniere: z.unknown().optional() }),
}).loose();

/** L'accord d'un corps vient-il de la bannière des pages d'entrée (et non de la case cochée) ? */
export function parLaBanniere(corps: unknown): boolean {
  const lu = corpsPub.safeParse(corps);
  return lu.success && lu.data.pub.banniere === true;
}

/**
 * Lit le champ `pub` d'un corps non fiable. `null` sans accord explicite. `fbc` et `fbp` se valident un par un : une
 * valeur invalide est omise, elle ne fait pas perdre l'accord.
 */
export function lireChampPub(corps: unknown): ChampPub | null {
  const lu = corpsPub.safeParse(corps);
  if (!lu.success) return null;
  const champ: ChampPub = {};
  const fbc = identifiant.safeParse(lu.data.pub.fbc);
  const fbp = identifiant.safeParse(lu.data.pub.fbp);
  if (fbc.success) champ.fbc = fbc.data;
  if (fbp.success) champ.fbp = fbp.data;
  return champ;
}

/** Le navigateur d'une requête (`User-Agent`), `null` s'il est absent ou vide. */
export function navigateurDe(requete: { headers: Record<string, unknown> }): string | null {
  const ua = requete.headers['user-agent'];
  return typeof ua === 'string' && ua !== '' ? ua : null;
}

export interface DepsPubInscription {
  enregistrerConsentement(adresse: string, pub: ChampPub, navigateur: string | null): Promise<void>;
  marquerAdresseProuvee(adresse: string): Promise<void>;
  signaler(f: Fait): Promise<void>;
}

/**
 * Après une entrée réussie. `nouvelle` : un espace vient de naître pour une adresse sans compte ouvert ; `identiteNeuve` :
 * son identité aussi, ce qui n'est pas la même chose (une personne retirée de son dernier espace garde la sienne, et le
 * partage qu'elle a coupé) ; `prouvee` : Google, ou le lien reçu dans la boîte, a prouvé l'adresse ; `requete` : celle de l'entrée, dont l'IP (`CF-Connecting-IP`, comme les
 * plafonds) et le navigateur sont ceux de la personne. 🔴 Ne lève jamais : l'entrée a réussi, une panne ici ne la
 * défait pas.
 */
export async function apresEntree(d: DepsPubInscription, e: {
  adresse: string;
  corps: unknown;
  nouvelle: boolean;
  identiteNeuve: boolean;
  prouvee: boolean;
  requete: { ip: string; headers: Record<string, unknown> };
}): Promise<void> {
  try {
    // D'abord la preuve, qui efface un accord donné avant elle ; puis l'accord de CETTE entrée, s'il est donné.
    if (e.prouvee) await d.marquerAdresseProuvee(e.adresse);
    const pub = lireChampPub(e.corps);
    if (pub === null || (!e.identiteNeuve && parLaBanniere(e.corps))) return;
    const navigateur = navigateurDe(e.requete);
    await d.enregistrerConsentement(e.adresse, pub, navigateur);
    if (e.nouvelle) {
      await d.signaler({
        evenement: 'CompleteRegistration', adresse: e.adresse, ip: ipIndicative(e.requete),
        ...(navigateur === null ? {} : { navigateur }),
      });
    }
  } catch (err) {
    journaliser('warn', 'pub_entree_echec', { err });
  }
}
