import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { OutilMcp, ProprieteEntree } from './outils';
import { RefusOutil, texteObligatoire } from './saisie';
import { ecriture, lecture, personneRequise, plafondCouteux } from './outils-agent';
import { jugerFichier, supprimerFichier, type RcsMediaRouteDeps } from '../http/rcs-media';
import { TAILLE_VIDEO_PDF_MAX } from '../medias/fichier';
import { TAILLE_IMAGE_MAX } from '../rcs/image';
import { LimiteOffreError, corpsRefusLimite } from '../offres/refus';
import { GRACE_SUPPRESSION_JOURS, type LieuUtilisation, type RcsMediaResume } from '../rcs/media-store.pg';
import { LISTES, adresseEcran } from './ecran';

/**
 * LA MÉDIATHÈQUE DEPUIS CLAUDE (lot 1 du CSM virtuel, B10, livraison 7e-2) : celle de Paramètres > Médias, par le MÊME
 * câblage que ses routes (`RcsMediaRouteDeps`, passé entier) et ses MÊMES contrôles (`jugerFichier`, `supprimerFichier`,
 * `src/http/rcs-media.ts`). Un fichier y entre par son adresse publique, téléchargé sous les gardes de l'en-tête d'un modèle
 * (`telechargerFichierProduction`) et sous les mêmes places de la copie : jamais en base64 dans la conversation.
 * 🔴 Ajouter et supprimer exigent une PERSONNE (catalogue) : une image de la médiathèque est servie publiquement (`/m/`),
 * sous notre adresse, et une clé branchée sur un agent qui lit des messages de clients ne doit pas pouvoir y déposer ce
 * qu'une injection lui dicte. Réservés aux offres qui ont les scénarios, comme l'écran (`toutes('scenarios')`).
 */
export interface DepsMediasMcp {
  /** Le câblage de l'écran Médias (`depsMediatheque`), passé entier. */
  depot: RcsMediaRouteDeps;
  /** Le téléchargement gardé d'une adresse saisie par un client : `telechargerFichierProduction` en production. */
  telecharger(url: string, plafond: number): Promise<{ octets: Buffer } | { refus: string }>;
  /** Les places de téléchargement de la copie (`placesDeTelechargement`), celles de l'en-tête d'un modèle. */
  places: { prendre(): (() => void) | null };
}

const CODE: ProprieteEntree = {
  type: 'string', minLength: 1, maxLength: 26, pattern: '^[0-9a-hjkmnp-tv-z]{26}$',
  description: 'The code of a file (list_media or add_media), 26 characters.',
};
const INCONNU_ICI = 'fichier introuvable dans la médiathèque de cet espace (list_media)';
const Mo = (o: number): number => Math.round(o / 1024 / 1024);
const TROP_LOURD = `fichier trop lourd : ${Mo(TAILLE_VIDEO_PDF_MAX)} Mo au plus (${Mo(TAILLE_IMAGE_MAX)} Mo pour une image)`;

/** Où un fichier sert encore, dit comme l'écran Médias le dit (`web/lib/medias.ts`, que l'image n'embarque pas). */
const LIEUX: Readonly<Record<LieuUtilisation, string>> = {
  scenario: 'le scénario', message_rcs: 'le message RCS', campagne: 'la campagne', brouillon_campagne: 'le brouillon de campagne',
};

/**
 * L'adresse de chaque fichier, celle que `send_message` prend en `link` (2026-12-09) : l'envoi la reconnaît et dépose le
 * fichier chez Meta (`mediaDeLaMediatheque`). Seule une image y est lisible publiquement (`/m/`, en jpg, png ou gif).
 */
const vue = (f: RcsMediaResume & { url: string }) => ({
  code: f.code, name: f.nom, type: f.mime, size_bytes: f.taille, created_at: f.createdAt, url: f.url,
});

/** Le nom d'un fichier donné par son adresse et sans nom : la fin de son chemin, comme le nom d'un fichier de l'ordinateur. */
function nomDeLAdresse(url: string): string | undefined {
  try {
    return decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '') || undefined;
  } catch {
    return undefined;
  }
}

export const OUTILS_MEDIAS: OutilMcp[] = [
  {
    ...ficheOutilMcp('list_media'),
    fonction: 'scenarios',
    description:
      'The workspace media library, as the console Settings > Media page shows it: the files that scenarios (quick '
      + 'message block) and RCS messages use. Each file: its code (for delete_media), its name, its type (image/jpeg, '
      + 'image/png, image/gif, video/mp4 or application/pdf), its size in bytes, its date, and url, its address: to send '
      + 'the file in a conversation, give it to send_message as link (public for an image only). used_bytes and quota_bytes give the storage used and '
      + 'the limit of the plan (null: no limit).',
    annotations: lecture('List the media library'),
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps, tenantId) {
      const l = await deps.medias.depot.lister(tenantId);
      return { files: l.fichiers.map(vue), used_bytes: l.occupation, quota_bytes: l.quota };
    },
  },
  {
    ...ficheOutilMcp('add_media'),
    fonction: 'scenarios',
    description:
      'Adds a file to the media library from its public HTTPS address, as the console Settings > Media page does from the '
      + 'computer. The server downloads it (no redirection followed, an address inside a private network refused) and '
      + 'checks it like the console: an image JPEG, PNG or GIF (2 MB at most), a video MP4 that WhatsApp can deliver (H.264; '
      + 'an iPhone MOV is refused with what to do) or a PDF (16 MB at most). The type is read from the file itself, never '
      + 'from its extension. A file already in the library (same content) is returned as it is (existing true). name: the '
      + 'file name shown in the console and, for a PDF, to the contact; absent, the end of the address. Counts toward the '
      + 'heavy operations of the workspace and its storage quota. Returns the file, with its address (see list_media).',
    annotations: ecriture('Add a file to the media library', true, true),
    entree: {
      type: 'object',
      properties: {
        url: { type: 'string', minLength: 1, maxLength: 2048, pattern: '^https://', description: 'The public HTTPS address of the file, its final one (a redirection is not followed).' },
        name: { type: 'string', minLength: 1, maxLength: 120, description: 'The file name, e.g. "Price list 2027.pdf". Absent: the end of the address.' },
      },
      required: ['url'],
      additionalProperties: false,
    },
    ecran: () => LISTES.medias,
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      const url = texteObligatoire(args, 'url', 2048);
      // Le plafond des routes coûteuses AVANT tout, comme la garde de la route de dépôt.
      await plafondCouteux(deps, tenantId);
      const rendre = deps.medias.places.prendre();
      if (rendre === null) throw new RefusOutil('trop de fichiers en cours de téléchargement, réessayez dans un instant', 'rate_limited', { reessayerDansS: 2 });
      try {
        const lu = await deps.medias.telecharger(url, TAILLE_VIDEO_PDF_MAX);
        // Trop lourd au téléchargement : les deux plafonds de l'écran, dits ensemble (une image en a un plus bas).
        if ('refus' in lu && lu.refus.startsWith('fichier trop lourd')) throw new RefusOutil(TROP_LOURD, 'too_large');
        if ('refus' in lu) throw new RefusOutil(`fichier : ${lu.refus}`, 'invalid_args');
        const juge = jugerFichier(lu.octets, typeof args.name === 'string' ? args.name : nomDeLAdresse(url));
        if ('error' in juge) throw new RefusOutil(juge.error, juge.statut === 413 ? 'too_large' : 'unsupported');
        const { media, url: adresse, existant } = await deps.medias.depot.create(tenantId, { mime: juge.mime, bytes: lu.octets, nom: juge.nom });
        return { file: vue({ ...media, url: adresse }), existing: existant };
      } catch (err) {
        // Le quota de stockage de l'offre : le refus de la route (402), avec le lien de l'offre.
        if (err instanceof LimiteOffreError) {
          const l = corpsRefusLimite(err);
          throw new RefusOutil(l.error, 'plan_limit', { cause: l.code, action: l.upgradeUrl });
        }
        throw err;
      } finally {
        rendre();
      }
    },
  },
  {
    ...ficheOutilMcp('delete_media'),
    fonction: 'scenarios',
    description:
      'Deletes a file from the media library, as the console Settings > Media page does. Refused while a scenario, an RCS '
      + `message or a campaign still uses it: the refusal names them. A deleted file stays served at its address for `
      + `${GRACE_SUPPRESSION_JOURS} days (a message already sent may fetch it late), then it is erased. A file whose name is `
      + 'French for "template header" holds the header of a template on a 360dialog number: it is not counted as used, never '
      + 'delete it while that template sends.',
    annotations: ecriture('Delete a file from the media library', true, false),
    entree: { type: 'object', properties: { code: CODE }, required: ['code'], additionalProperties: false },
    ecran: () => LISTES.medias,
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      const code = texteObligatoire(args, 'code', 26);
      const issue = await supprimerFichier(deps.medias.depot, tenantId, code);
      if (issue.issue === 'introuvable') throw new RefusOutil(INCONNU_ICI, 'not_found');
      if (issue.issue === 'utilise') {
        const ou = issue.utilisations.map((u) => `${LIEUX[u.lieu]} « ${u.nom} »`).join(', ');
        throw new RefusOutil(`ce fichier est encore utilisé par ${ou} : retirez-le d’abord de ces endroits`, 'conflict', { action: adresseEcran(LISTES.medias) });
      }
      return { code, deleted: true };
    },
  },
];
