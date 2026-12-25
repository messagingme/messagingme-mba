import { lireFichierDonne, telechargerEnteteProduction, type LireDeLaMediatheque } from '../api/entete-par-url';
import { journaliser } from '../lib/journal';
import { texteDe } from '../lib/erreur';
import type { ChampsGroupes } from '../hubspot-workflow/champs';
import { CHAMP_DOCUMENT } from './store.pg';

/**
 * LA RECOPIE D'UN PDF PROPRE AU CONTACT (lot B1 du plan `docs/superpowers/plans/2026-11-12-pdf-par-contact-hubspot.md`).
 * Le connecteur HubSpot envoie, dans le calculé `document`, une adresse à COURTE VIE (fichier privé de HubSpot, ou PDF
 * d'un devis). mba la télécharge tout de suite, range le fichier, et la fiche ne reçoit que le CODE de la copie : une
 * adresse signée ne s'écrit nulle part et ne se journalise jamais.
 */

/** Ce que la recopie demande : télécharger un PDF par son adresse, puis le ranger pour ce numéro. */
export interface DepsRecopie {
  /** Un PDF de la médiathèque de l'espace, lu par son code : il n'a pas d'adresse publique. */
  lireFichier: LireDeLaMediatheque;
  /** `plafond` : une borne en octets plus basse que celle du format (16 Mo), posée par la recopie d'un PDF donné par l'API. */
  telecharger(url: string, plafond?: number): Promise<{ octets: Buffer; mime: string } | { refus: string }>;
  deposer(e: { tenantId: string; waId: string; nom: string; octets: Buffer }): Promise<string>;
}

/** La recopie d'un PDF que HubSpot envoie : son adresse n'est jamais celle de la médiathèque. */
export type DepsRecopieHubspot = Omit<DepsRecopie, 'lireFichier'>;

/**
 * Le téléchargement de production : `telechargerEnteteProduction` au format DOCUMENT porte déjà toutes les gardes d'une
 * adresse venue de l'extérieur (https, hôte public vérifié, connexion vérifiée, aucune redirection suivie, 16 Mo au plus,
 * signature `%PDF-`), et il est inventorié par `tests/lib-adresse-privee.test.ts`.
 */
export const telechargerDocumentProduction = (url: string, plafond?: number) => telechargerEnteteProduction('DOCUMENT', url, plafond);

/**
 * Le plafond d'un PDF donné par l'API publique (`recipients[0].document`, décision de Julien du 2026-12-18) : il est
 * téléchargé PENDANT l'appel, sous une place de téléchargement. La recopie depuis HubSpot garde le plafond du format.
 */
export const PLAFOND_DOCUMENT_API = 5 * 1024 * 1024;

/**
 * Un nom de fichier que le client verra : sans caractère de contrôle ni de chemin, en `.pdf` ; null s'il n'en reste rien.
 * 🔴 Ni marque de sens d'écriture (U+200E, U+200F, U+202A à U+202E, U+2066 à U+2069) : « facture », U+202E puis
 * « fdp.exe » s'afficherait « factureexe.pdf », un nom donné par l'appelant ferait passer un fichier pour un autre.
 */
function nomPropre(brut: string): string | null {
  const propre = brut.replace(/[\u0000-\u001f\u200e\u200f\u202a-\u202e\u2066-\u2069\\/:*?"<>|]/g, '').trim().slice(0, 120);
  if (propre === '') return null;
  return /\.pdf$/i.test(propre) ? propre : `${propre}.pdf`;
}

/**
 * Le nom d'origine du fichier, lu dans le dernier segment du chemin de l'adresse (les adresses de fichiers de HubSpot
 * le portent), sans extension doublée ; `document.pdf` quand il ne se lit pas. Il part au client comme nom du document.
 */
export function nomDuDocument(url: string): string {
  let segment = '';
  try {
    segment = decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '');
  } catch {
    segment = '';
  }
  return nomPropre(segment) ?? 'document.pdf';
}

/** Le nom sous lequel un PDF donné arrive : celui de l'appelant, nettoyé, sinon celui que porte l'adresse. */
export function nomDuDocumentDonne(url: string, nom?: string): string {
  return (nom === undefined ? null : nomPropre(nom)) ?? nomDuDocument(url);
}

/**
 * Recopie le PDF donné pour UN destinataire (plan `docs/superpowers/plans/2026-12-18-pdf-par-destinataire-api.md`) : par un
 * appel de l'API publique, par le oui d'un envoi de Claude, ou par l'adresse que porte sa fiche au moment où un scénario lui
 * envoie son modèle. Lu dans la médiathèque de l'espace quand il en vient, téléchargé par le transport gardé sinon, rangé pour
 * ce numéro ; seuls son code `doc_…` et son nom voyagent ensuite. Un refus (adresse interne, trop lourd, pas un PDF, délai) est
 * RENDU avec son motif ; une panne du rangement lève. 🔴 Rien n'est journalisé ici : l'adresse peut être signée.
 */
export async function recopierDocumentDonne(
  deps: DepsRecopie,
  e: { tenantId: string; waId: string; url: string; nom?: string },
): Promise<{ code: string; nom: string } | { refus: string }> {
  const lu = await lireFichierDonne(
    { lireFichier: (t, code) => deps.lireFichier(t, code), telecharger: (_format, url, plafond) => deps.telecharger(url, plafond) },
    e.tenantId, 'DOCUMENT', e.url, PLAFOND_DOCUMENT_API,
  );
  if ('refus' in lu) return { refus: lu.refus };
  // Le nom donné, sinon celui de la médiathèque (son adresse n'est qu'un code), sinon celui que porte l'adresse.
  const nom = nomDuDocumentDonne(e.url, e.nom ?? lu.nom ?? undefined);
  return { code: await deps.deposer({ tenantId: e.tenantId, waId: e.waId, nom, octets: lu.octets }), nom };
}

/**
 * Remplace, dans les champs reçus, l'adresse du calculé `document` par le code de la copie. Rien à faire quand le champ
 * n'est pas DÉCLARÉ dans l'espace (aucun téléchargement pour une valeur qu'on n'écrirait pas) ou quand il arrive vide.
 * Un refus ou une panne rend `''` : le champ est RETIRÉ de la fiche (décision 3 du cadrage, jamais un message « voici
 * votre devis » sur un ancien devis), la cause part au journal, jamais l'adresse.
 */
export async function recopierDocumentRecu(
  deps: DepsRecopieHubspot,
  tenantId: string,
  waId: string,
  champs: ChampsGroupes,
  declares: ReadonlyArray<{ readonly key: string }>,
): Promise<ChampsGroupes> {
  const url = champs.calcules?.document;
  if (url === undefined || url === '' || !declares.some((d) => d.key === CHAMP_DOCUMENT)) return champs;
  const avec = (valeur: string): ChampsGroupes => ({ ...champs, calcules: { ...champs.calcules, document: valeur } });
  try {
    const lu = await deps.telecharger(url);
    if ('refus' in lu) {
      journaliser('warn', 'hubspot_document_refuse', { tenantId, raison: lu.refus });
      return avec('');
    }
    return avec(await deps.deposer({ tenantId, waId, nom: nomDuDocument(url), octets: lu.octets }));
  } catch (err) {
    journaliser('error', 'hubspot_document_en_echec', { tenantId, raison: texteDe(err).slice(0, 200) });
    return avec('');
  }
}
