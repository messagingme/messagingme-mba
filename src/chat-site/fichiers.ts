import { timingSafeEqual } from 'node:crypto';
import type { Readable } from 'node:stream';
import { creerPlaces } from '../api/entete-par-url';
import { journaliser } from '../lib/journal';
import type { PlageOctets } from '../lib/magasin-objets';
import { codeDeMediatheque, type TemplateMediaDeps } from '../meta/template-media';
import type { PgRcsMediaStore } from '../rcs/media-store.pg';
import type { ContenuDuSite, FichierDuSite } from './contenu';
import { signatureDuChat } from './jeton';

/**
 * LES FICHIERS D'UN MESSAGE DU SITE. Une image du panneau ne sait pas présenter le jeton du visiteur : c'est son adresse qui
 * autorise, signée pour CE fichier de CE message de CET espace, au plus une demi-heure. L'adresse où nous lisons le fichier (la
 * médiathèque, le site du client, Meta) n'arrive jamais au navigateur.
 */

/** Une adresse vaut jusqu'à la fin du quart d'heure SUIVANT : la même tout un quart d'heure, le navigateur ne retélécharge rien. */
const QUART_MS = 15 * 60_000;

/** Les messages que nous écrivons dans un fil (`creerEcrireAuVisiteur`). */
const PREFIXE_MESSAGE = 'site:';
const NOM = /^([0-9a-f-]{36})\.(\d{1,2})\.([0-9a-z]{1,12})\.([\w-]{43})$/;

const signer = (tenantId: string, charge: string, secret: string): Buffer =>
  signatureDuChat('chat-site:fichier:v1', `${tenantId.toLowerCase()}.${charge}`, secret);

/** Le fichier du message (place 0), ou celui de sa carte `place - 1`. */
export function fichierDe(contenu: ContenuDuSite, place: number): FichierDuSite | null {
  return (place === 0 ? contenu.fichier : contenu.cartes?.[place - 1]?.fichier) ?? null;
}

function nomSigne(tenantId: string, messageId: string, place: number, secret: string, maintenant: number): string {
  const charge = `${messageId.slice(PREFIXE_MESSAGE.length)}.${place}.${((Math.floor(maintenant / QUART_MS) + 2) * QUART_MS).toString(36)}`;
  return `${charge}.${signer(tenantId, charge, secret).toString('base64url')}`;
}

/** Ce que désigne un nom de fichier du panneau, ou `null` : mal formé, retouché, périmé, d'un autre espace. */
export function lireNomDeFichier(nom: string, tenantId: string, secret: string, maintenant: number): { messageId: string; place: number } | null {
  const m = NOM.exec(nom);
  if (!m || !secret) return null;
  const [, message, place, echeance, sig] = m as unknown as [string, string, string, string, string];
  if (!timingSafeEqual(signer(tenantId, `${message}.${place}.${echeance}`, secret), Buffer.from(sig, 'base64url'))) return null;
  return parseInt(echeance, 36) > maintenant ? { messageId: `${PREFIXE_MESSAGE}${message}`, place: Number(place) } : null;
}

/** Le message tel que le panneau le reçoit : chaque fichier y porte son nom signé au lieu de l'adresse où nous le lisons. */
export function pourLePanneau(contenu: ContenuDuSite, tenantId: string, messageId: string, secret: string, maintenant: number): ContenuDuSite {
  const servi = (f: FichierDuSite, place: number): FichierDuSite => ({ ...f, adresse: nomSigne(tenantId, messageId, place, secret, maintenant) });
  return {
    ...contenu,
    ...(contenu.fichier ? { fichier: servi(contenu.fichier, 0) } : {}),
    ...(contenu.cartes ? { cartes: contenu.cartes.map((c, i) => ({ ...c, fichier: servi(c.fichier, i + 1) })) } : {}),
  };
}

/**
 * La plage qu'un navigateur demande (`Range: bytes=a-b`), une seule. `null` : il n'en demande pas, ou pas de façon lisible, et le
 * fichier part entier (RFC 9110). Sans elles, un iPhone ne lit aucune vidéo.
 */
export function plageDemandee(entete: string | undefined, taille: number): PlageOctets | 'impossible' | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(entete ?? '');
  if (!m || (m[1] === '' && m[2] === '')) return null;
  const debut = m[1] === '' ? Math.max(0, taille - Number(m[2])) : Number(m[1]);
  const fin = m[1] === '' || m[2] === '' ? taille - 1 : Math.min(Number(m[2]), taille - 1);
  return debut > fin ? 'impossible' : { debut, fin };
}

export interface DepsFichiers {
  /** Un fichier de la médiathèque de l'espace, lu par plages (`PgRcsMediaStore.ouvrirPourVisiteur`). */
  mediatheque: Pick<PgRcsMediaStore, 'ouvrirPourVisiteur'>;
  /** 🔴 Le téléchargement GARDÉ d'une adresse du client ou de Meta (`telechargerEnteteProduction`), celui de l'envoi WhatsApp. */
  telecharger: TemplateMediaDeps['telecharger'];
}

/** Un fichier prêt à être servi : son type (lu sur ses octets), son poids, et ses octets par la plage demandée. */
export interface FichierOuvert { mime: string; nom: string | null; taille: number; lire(plage: PlageOctets): Promise<Buffer | Readable | null> }

/** Ce que cette copie garde des fichiers téléchargés, et combien elle en télécharge à la fois : 16 Mo chacun au plus. */
const MEMOIRE_OCTETS = 48 * 1024 * 1024;
const MEMOIRE_MS = 5 * 60_000;
const TELECHARGEMENTS = 4;
const FORMATS = { image: 'IMAGE', video: 'VIDEO', document: 'DOCUMENT' } as const;

/**
 * Ouvre les fichiers des messages : `null` si le fichier ne se lit pas, `occupe` si trop de téléchargements sont en cours.
 *
 * Un fichier hors de la médiathèque (une adresse du client, le visuel d'un modèle chez Meta) se garde quelques minutes : une vidéo se
 * lit en plusieurs plages, et un même visuel part à tous les visiteurs d'un site. Ceux qui le demandent ensemble attendent le même
 * téléchargement.
 */
export function creerOuvreurDeFichiers(
  deps: DepsFichiers, octetsMax = MEMOIRE_OCTETS,
): (tenantId: string, f: FichierDuSite) => Promise<FichierOuvert | 'occupe' | null> {
  type Lu = { mime: string; octets: Buffer };
  const places = creerPlaces(TELECHARGEMENTS);
  const enVol = new Map<string, Promise<Lu | null>>();
  const gardes = new Map<string, Lu & { fin: number }>();

  const garder = (cle: string, lu: Lu): void => {
    gardes.set(cle, { ...lu, fin: Date.now() + MEMOIRE_MS });
    let poids = 0;
    for (const g of gardes.values()) poids += g.octets.length;
    // Du plus ancien au plus récent : ce qui est périmé, puis ce qui dépasse.
    for (const [c, g] of gardes) {
      if (g.fin > Date.now() && poids <= octetsMax) break;
      poids -= g.octets.length;
      gardes.delete(c);
    }
  };
  const telecharger = async (tenantId: string, f: FichierDuSite): Promise<Lu | null> => {
    const r = await deps.telecharger(FORMATS[f.type], f.adresse);
    if (!('refus' in r)) return r;
    journaliser('warn', 'chat_site_fichier_refuse', { tenantId, refus: r.refus });
    return null;
  };

  return async (tenantId, f) => {
    const code = codeDeMediatheque(f.adresse);
    if (code !== null) return deps.mediatheque.ouvrirPourVisiteur(tenantId, code);

    const cle = `${tenantId}|${f.adresse}`;
    const garde = gardes.get(cle);
    let lu: Lu | null = garde && garde.fin > Date.now() ? garde : null;
    if (lu === null) {
      let vol = enVol.get(cle);
      if (!vol) {
        const rendre = places.prendre();
        if (rendre === null) return 'occupe';
        vol = telecharger(tenantId, f).finally(() => { rendre(); enVol.delete(cle); });
        enVol.set(cle, vol);
      }
      lu = await vol;
      if (lu === null) return null;
      garder(cle, lu);
    }
    const { mime, octets } = lu;
    return { mime, nom: f.nom ?? null, taille: octets.length, lire: async ({ debut, fin }) => octets.subarray(debut, fin + 1) };
  };
}
