import { codeDeMediatheque, type FichierPrepare } from '../meta/template-media';

/**
 * ENVOYER UN FICHIER DE LA MÉDIATHÈQUE DANS UNE CONVERSATION (demande de Julien du 2026-12-09 : « il faut qu'on puisse
 * envoyer une pièce jointe à partir de l'Inbox »).
 *
 * 🔴 UN FICHIER DE LA MÉDIATHÈQUE NE PART JAMAIS PAR SON ADRESSE. Une vidéo et un PDF n'y ont pas d'adresse publique
 * (`/m/` ne sert que les images) : donnée à Meta en `link`, l'adresse est acceptée puis le message n'est jamais livré.
 * Le fichier se lit par (espace, code) et se dépose chez Meta (`TemplateMediaPreparer.prepareFichier`, le chemin du bloc
 * « message rapide »), et c'est son identifiant qui part. Une adresse qui n'est pas une fiche de CET espace n'est jamais lue
 * en base : comme pour le bloc, elle passe par le téléchargement gardé, donc seule une adresse publique (l'image d'un autre
 * espace, dont l'adresse est publique par conception) aboutit ; une vidéo ou un PDF d'un autre espace sont refusés.
 */

/** Le dépôt d'un fichier pour l'envoi (`prepareFichier`) : `null` quand il n'a pas pu se faire. */
export type PreparerFichier = (tenantId: string, url: string) => Promise<FichierPrepare | null>;

/** Le fichier n'a pas pu être préparé : rien n'est parti. Chaque appelant le traduit en refus lisible. */
export class FichierNonPrepare extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FichierNonPrepare';
  }
}

/** La légende d'un média chez Meta : 1 024 caractères. */
export const LEGENDE_MAX = 1024;

const GENRE: Record<FichierPrepare['type'], string> = { image: 'image', video: 'vidéo', document: 'document' };

const ILLISIBLE = 'ce fichier n’a pas pu être préparé pour WhatsApp (supprimé de la médiathèque, ou d’un format refusé : JPEG, '
  + 'PNG, MP4 ou PDF) ; réessayez, ou choisissez-le de nouveau';

/**
 * Le message d'une pièce jointe envoyée depuis l'Inbox : le fichier déposé chez Meta, sa légende, et la trace que l'Inbox
 * affiche (le nom du fichier, puis la légende), pour que l'opérateur relise CE qu'il a envoyé. Lève `FichierNonPrepare`.
 */
export async function messageDePieceJointe(
  preparer: PreparerFichier,
  tenantId: string,
  url: string,
  legende: string | null,
): Promise<{ corps: Record<string, unknown>; trace: string; type: FichierPrepare['type'] }> {
  if (codeDeMediatheque(url) === null) throw new FichierNonPrepare('cette adresse n’est pas celle d’un fichier de la médiathèque');
  const f = await preparer(tenantId, url);
  if (f === null) throw new FichierNonPrepare(ILLISIBLE);
  const media: Record<string, unknown> = { id: f.mediaId };
  if (legende !== null) media.caption = legende;
  if (f.type === 'document' && f.nom !== null) media.filename = f.nom;
  const entete = `[${GENRE[f.type]}${f.nom !== null ? ` : ${f.nom}` : ''}]`;
  return { corps: { type: f.type, [f.type]: media }, trace: legende !== null ? `${entete}\n${legende}` : entete, type: f.type };
}

/**
 * Un message au format de Meta (`send_message`, `POST /v1/messages`) dont le média est une adresse de la médiathèque :
 * l'adresse est remplacée par le fichier déposé, et un document reçoit son nom s'il n'en porte pas. Toute autre adresse
 * part telle quelle, comme avant (Meta la télécharge lui-même). Lève `FichierNonPrepare`.
 */
export async function mediaDeLaMediatheque(
  preparer: PreparerFichier,
  tenantId: string,
  corps: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const type = corps.type;
  if (type !== 'image' && type !== 'video' && type !== 'document') return corps;
  const media = corps[type];
  if (typeof media !== 'object' || media === null) return corps;
  const { link, ...reste } = media as Record<string, unknown>;
  if (typeof link !== 'string' || codeDeMediatheque(link) === null) return corps;
  const f = await preparer(tenantId, link);
  if (f === null) throw new FichierNonPrepare(ILLISIBLE);
  // Le type est celui des octets, lu au dépôt : un PDF annoncé « image » partirait refusé par Meta, ou mal affiché. Un
  // document, lui, peut être n'importe quel fichier (Meta envoie une image en document) : c'était permis par le lien.
  if (type !== 'document' && f.type !== type) throw new FichierNonPrepare(`ce fichier de la médiathèque est un(e) ${GENRE[f.type]}, pas un(e) ${GENRE[type]} : envoyez-le en type « ${f.type} »`);
  const pret: Record<string, unknown> = { ...reste, id: f.mediaId };
  if (type === 'document' && pret.filename === undefined && f.nom !== null) pret.filename = f.nom;
  return { ...corps, [type]: pret };
}
