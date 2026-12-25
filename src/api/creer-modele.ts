import {
  creerUnModele,
  lireStatutsModele,
  verifierCreationModele,
  type DepsGestionModeles,
} from '../templates/gestion';
import { MetaApiError } from '../meta/errors';
import { MediaUploadError } from '../meta/media';
import { isValidTemplateLanguage } from '../../web/lib/partage/langues-modeles';
import type { CodeApi } from './erreurs';
import { classerErreurMeta } from './refus-meta';
import { versModeleConsole, type ModeleMeta } from './modele-meta';
import type { FormatEntete } from './entete-par-url';
import { POSITION_ENTETE, SOURCE_DOCUMENT_API } from '../documents/entete';
import { journaliser } from '../lib/journal';
import { texteDe } from '../lib/erreur';

/**
 * LES MODÈLES PAR L'API ET PAR CLAUDE (lot 13, domaine 3) : `POST /v1/templates` et l'outil `create_template` partagent
 * CE chemin, qui ne fait que traduire et déposer l'en-tête, puis passe par `creerUnModele`, la création de l'écran
 * Modèles. Aucune garde ici que la console n'aurait pas : une garde ajoutée l'est dans `creerUnModele`.
 */

export interface DepsCreationModele {
  /** Les dépendances de l'écran Modèles, le MÊME objet (`src/index.ts`). */
  modeles: DepsGestionModeles;
  /** Le fichier d'une adresse saisie par un client (`lireFichierDonne`) : la médiathèque de l'espace, sinon le téléchargement gardé. */
  telechargerEntete(format: FormatEntete, url: string, tenantId: string): Promise<{ octets: Buffer; mime: string } | { refus: string }>;
  /**
   * Le dépôt de l'en-tête, qui rend le `header_handle` : le `uploadImage` de l'écran Modèles. L'espace décide où : chez Meta
   * (upload résumable), ou, pour un compte 360dialog, la médiathèque de l'espace (une adresse publique).
   */
  deposerEntete(octets: Buffer, mime: string, tenantId: string): Promise<string>;
  /**
   * Les places d'en-tête de la copie (`placesDeTelechargement`) : une place est TENUE du téléchargement à la fin du dépôt
   * chez Meta, le fichier (jusqu'à 16 Mo) restant en mémoire jusque-là. `null` : toutes prises.
   */
  placesEntete: { prendre(): (() => void) | null };
}

/**
 * Un refus, rendu par la route en `{ error, code }` et par l'outil en `RefusOutil`. `reessayerDansS` : un refus
 * passager, que la route accompagne d'un `Retry-After` (sans lui, un client réessaie aussitôt).
 */
export interface RefusModele {
  statut: number; code: CodeApi; message: string; reessayerDansS?: number;
  /** Sur `meta_rejected` : le numéro d'erreur de Meta, `null` s'il n'en donne pas (lot 17). */
  metaCode?: number | null;
}

export interface ModeleCree {
  id: string;
  name: string;
  language: string;
  /** Celle de Meta, en minuscules : il peut reclasser un utility en marketing. */
  category: string;
  /** `pending`, `approved` ou `rejected` à la création. */
  status: string;
  /**
   * La marque « un document par destinataire », telle qu'elle est ENREGISTRÉE : `false` si elle a été demandée et n'a
   * pas pu s'écrire (le modèle, lui, est déjà chez Meta), à poser alors par `PATCH /v1/templates/{name}`.
   */
  perRecipientDocument: boolean;
}

/** Ce que la marque « un document par destinataire » a fait, ou pourquoi elle ne se pose pas. */
export type IssueMarque = 'posee' | 'retiree' | 'inchangee' | 'champ_de_fiche';

/**
 * Pose ou retire la marque « un document par destinataire » d'un modèle (la position 0 de ses indices,
 * `SOURCE_DOCUMENT_API`), sans toucher aux sources de ses variables ni rien envoyer à Meta. Le store REMPLACE toutes les
 * sources d'un modèle : elles sont relues, puis réécrites avec ou sans la position 0.
 * 🔴 `champ_de_fiche` : la position 0 porte le champ de fiche choisi dans la console (le document vient d'un scénario).
 * Elle n'est ni écrasée ni retirée d'ici : ce modèle est déjà « un document par destinataire », réglé ailleurs.
 */
export async function marquerDocumentParDestinataire(
  indices: DepsGestionModeles['indices'], tenantId: string, name: string, language: string, marque: boolean,
): Promise<IssueMarque> {
  const existantes = await indices.get(tenantId, name, language);
  const zero = existantes.find((h) => h.position === POSITION_ENTETE);
  if (zero?.source.type === 'field') return 'champ_de_fiche';
  if (marque === (zero !== undefined)) return 'inchangee';
  const variables = existantes.filter((h) => h.position !== POSITION_ENTETE);
  await indices.save(tenantId, name, language, marque ? [...variables, { position: POSITION_ENTETE, source: SOURCE_DOCUMENT_API }] : variables);
  return marque ? 'posee' : 'retiree';
}

/**
 * Ce qu'une erreur de Meta veut dire pour l'appelant, ou `null` (une panne inconnue, qui reste une erreur du serveur) :
 *  - le JETON de l'espace refusé (401, code 190) : le modèle n'y est pour rien, le compte est à reconnecter ;
 *  - un refus PASSAGER (limite, panne de Meta, dépôt sans handle) : à réessayer, avec son délai ;
 *  - un refus du CONTENU (4xx terminal) : son motif, le lisible de Meta (`error_user_msg`) d'abord.
 */
export function refusDeMeta(err: unknown): RefusModele | null {
  if (err instanceof MediaUploadError) {
    return { statut: 429, code: 'rate_limited', message: 'le dépôt du fichier d’en-tête chez Meta a échoué : réessayez dans un instant', reessayerDansS: 30 };
  }
  if (!(err instanceof MetaApiError)) return null;
  // Le classement commun à toute l'API (`src/api/refus-meta.ts`) ; seules les phrases sont propres aux modèles.
  const c = classerErreurMeta(err);
  if (c.code === 'meta_auth_failed') {
    return { statut: c.statut, code: c.code, message: 'Meta refuse le jeton de l’espace : reconnectez le compte WhatsApp depuis la console' };
  }
  if (c.code === 'rate_limited') {
    return { statut: c.statut, code: c.code, message: 'Meta ne répond pas pour l’instant (limite ou panne passagère) : réessayez dans un instant', reessayerDansS: c.reessayerDansS };
  }
  if (err.httpStatus >= 400 && err.httpStatus < 500) {
    return { statut: c.statut, code: c.code, metaCode: c.metaCode, message: `Meta a refusé le modèle : ${(err.userMessage ?? err.message).slice(0, 300)}` };
  }
  return null;
}

const AUCUN_COMPTE: RefusModele = { statut: 409, code: 'no_whatsapp_number', message: 'aucun compte WhatsApp n’est relié à cet espace' };
const OCCUPE: RefusModele = {
  statut: 429, code: 'rate_limited', message: 'trop de fichiers d’en-tête en cours de dépôt, réessayez dans un instant', reessayerDansS: 2,
};

/** Un refus du pré-contrôle commun, sous un code public. Un 422 est une panne de lecture : à réessayer. */
function refusDeLaConsole(r: { statut: 400 | 422; error: string }): RefusModele {
  if (r.statut === 400) return { statut: 400, code: 'invalid_body', message: r.error };
  return { statut: 429, code: 'rate_limited', message: r.error, reessayerDansS: 5 };
}

/** Télécharge l'en-tête et le dépose chez Meta en tenant une place de la copie : le handle, ou un refus. */
async function deposerLEntete(deps: DepsCreationModele, tenantId: string, format: FormatEntete, url: string): Promise<{ handle: string } | { refus: RefusModele }> {
  const rendre = deps.placesEntete.prendre();
  if (rendre === null) return { refus: OCCUPE };
  try {
    const fichier = await deps.telechargerEntete(format, url, tenantId);
    if ('refus' in fichier) return { refus: { statut: 422, code: 'invalid_header_media', message: `en-tête : ${fichier.refus}` } };
    return { handle: await deps.deposerEntete(fichier.octets, fichier.mime, tenantId) };
  } finally {
    rendre();
  }
}

/** D'où vient le document d'un modèle « un document par destinataire » : de chaque envoi, ou d'un champ de la fiche. */
export type SourceDuDocument = typeof SOURCE_DOCUMENT_API | { type: 'field'; key: string };

/**
 * Crée le modèle, corps déjà validé par `schemaModeleMeta`. Une erreur de Meta connue devient un refus, une panne lève.
 * `document` (`perRecipientDocument` de `POST /v1/templates`, ou le champ de fiche que `create_template` nomme, déjà jugés :
 * en-tête DOCUMENT seulement) : la marque « un document par destinataire » est posée une fois le modèle accepté par Meta.
 * Écrite ICI et pas par les indices de `creerUnModele`, dont l'écriture en échec se tait : la réponse dit ce qui est
 * réellement enregistré.
 */
export async function creerModeleDepuisMeta(
  deps: DepsCreationModele, tenantId: string, lu: ModeleMeta, document: SourceDuDocument | null = null,
): Promise<{ refus: RefusModele } | { modele: ModeleCree }> {
  const { input, enteteMedia } = versModeleConsole(lu);
  // Avant de télécharger quoi que ce soit : le même pré-contrôle que la création finale (compte, champs et Flow).
  const avant = await verifierCreationModele(deps.modeles, tenantId, input);
  if (avant) {
    if (avant.motif === 'compte') return { refus: AUCUN_COMPTE };
    if (avant.motif === 'champs') return { refus: refusDeLaConsole(avant) };
    return { refus: { statut: avant.statut, code: 'invalid_body', message: avant.error } };
  }
  try {
    let complet = input;
    if (enteteMedia) {
      const depot = await deposerLEntete(deps, tenantId, enteteMedia.format, enteteMedia.url);
      if ('refus' in depot) return depot;
      complet = { ...input, header: { format: enteteMedia.format, handle: depot.handle } };
    }
    const issue = await creerUnModele(deps.modeles, tenantId, complet);
    if (!('res' in issue)) {
      if (issue.motif === 'compte') return { refus: AUCUN_COMPTE };
      if (issue.motif === 'champs') return { refus: refusDeLaConsole(issue) };
      return { refus: { statut: issue.statut, code: issue.statut === 400 ? 'invalid_body' : 'template_rejected', message: issue.error } };
    }
    let marquee = false;
    if (document !== null) {
      try {
        // Un modèle neuf : `champ_de_fiche` ne se présente que si des indices d'un homonyme traînent, et il est alors
        // déjà « un document par destinataire ». Un champ nommé ici, lui, remplace ce qui traîne.
        if (document.type === 'field') {
          const variables = (await deps.modeles.indices.get(tenantId, input.name, input.language)).filter((h) => h.position !== POSITION_ENTETE);
          await deps.modeles.indices.save(tenantId, input.name, input.language, [...variables, { position: POSITION_ENTETE, source: document }]);
        } else {
          await marquerDocumentParDestinataire(deps.modeles.indices, tenantId, input.name, input.language, true);
        }
        marquee = true;
      } catch (err) {
        // Le modèle est chez Meta, on ne peut plus le défaire : la réponse dit `perRecipientDocument: false`.
        journaliser('error', 'modele_marque_non_ecrite', { tenantId, modele: input.name, langue: input.language, raison: texteDe(err).slice(0, 200) });
      }
    }
    return {
      modele: {
        id: issue.res.id, name: input.name, language: input.language,
        category: issue.res.category.toLowerCase(), status: issue.res.status.toLowerCase(),
        perRecipientDocument: marquee,
      },
    };
  } catch (err) {
    const refus = refusDeMeta(err);
    if (refus !== null) return { refus };
    throw err;
  }
}

/** Ce que `PATCH /v1/templates/{name}` rend : la marque telle qu'elle est enregistrée. */
export interface MarqueModele { name: string; language: string; perRecipientDocument: boolean }

/**
 * Pose ou retire la marque « un document par destinataire » d'une langue d'un modèle EXISTANT (plan du 2026-12-18 :
 * les modèles déjà soumis). Rien ne part chez Meta : le modèle y est seulement LU, quel que soit son statut, pour
 * savoir qu'il existe dans cet espace (404 sinon) et qu'il a un en-tête DOCUMENT (422 pour la poser ; la retirer est
 * toujours permis, un modèle dont l'en-tête a changé ne doit pas rester marqué).
 */
export async function marquerModele(
  deps: Pick<DepsCreationModele, 'modeles'>, tenantId: string, name: string, e: { language: string; perRecipientDocument: boolean },
): Promise<{ refus: RefusModele } | MarqueModele> {
  const inconnu: RefusModele = { statut: 404, code: 'template_not_found', message: 'modèle inconnu dans cette langue' };
  if (!estNomDeModele(name)) return { refus: inconnu };
  const wabaId = await deps.modeles.repo.getTenantWabaId(tenantId);
  if (!wabaId) return { refus: AUCUN_COMPTE };
  let modele;
  try {
    const liste = await (await deps.modeles.meta.templateClientForTenant(tenantId)).list(wabaId);
    modele = liste.find((t) => t.name === name && t.language === e.language);
  } catch (err) {
    const refus = refusDeMeta(err);
    if (refus !== null) return { refus };
    throw err;
  }
  if (!modele) return { refus: inconnu };
  if (e.perRecipientDocument && (modele.headerFormat !== 'DOCUMENT' || modele.carousel || modele.isCarousel)) {
    return { refus: { statut: 422, code: 'template_rejected', message: 'perRecipientDocument : seulement sur un modèle à en-tête DOCUMENT' } };
  }
  const issue = await marquerDocumentParDestinataire(deps.modeles.indices, tenantId, name, e.language, e.perRecipientDocument);
  if (issue === 'champ_de_fiche') {
    return { refus: { statut: 422, code: 'template_rejected', message: 'ce modèle prend déjà son document sur un champ de la fiche du contact, choisi dans la console : il ne part que d’un scénario, et ce réglage se change dans la console' } };
  }
  return { name, language: e.language, perRecipientDocument: e.perRecipientDocument };
}

/** Le statut d'une langue, tel que l'API et Claude le rendent. */
export interface StatutLangue { language: string; status: string; category: string | null; rejectedReason: string | null }

/** Un nom de modèle tel que Meta les accepte : un autre ne peut pas exister, il est donc inconnu. */
export const estNomDeModele = (n: string): boolean => /^[a-z0-9_]{1,512}$/.test(n);

/** Le statut de chaque langue d'un modèle, ou un refus (aucun compte, modèle inconnu, langue hors liste, Meta). */
export async function statutsDuModele(
  deps: Pick<DepsCreationModele, 'modeles'>,
  tenantId: string,
  name: string,
  language?: string,
): Promise<{ refus: RefusModele } | { name: string; languages: StatutLangue[] }> {
  if (language !== undefined && !isValidTemplateLanguage(language)) {
    return { refus: { statut: 400, code: 'invalid_body', message: 'language : langue hors de la liste WhatsApp (fr, en_US, es…)' } };
  }
  const inconnu: RefusModele = { statut: 404, code: 'template_not_found', message: 'modèle inconnu' };
  if (!estNomDeModele(name)) return { refus: inconnu };
  let tous;
  try {
    const lecture = await lireStatutsModele(deps.modeles, tenantId, name);
    if (!lecture.compteLie) return { refus: AUCUN_COMPTE };
    tous = lecture.statuts;
  } catch (err) {
    const refus = refusDeMeta(err);
    if (refus !== null) return { refus };
    throw err;
  }
  const retenus = tous.filter((s) => language === undefined || s.language === language);
  if (retenus.length === 0) return { refus: inconnu };
  return {
    name,
    languages: retenus.map((s) => ({
      language: s.language, status: s.status.toLowerCase(), category: s.category?.toLowerCase() ?? null, rejectedReason: s.rejectedReason,
    })),
  };
}
