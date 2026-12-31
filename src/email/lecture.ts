import PostalMime, { type Attachment, type Email } from 'postal-mime';
import { decoder } from '../agent/scrape';
import { estMotDArretSeul } from '../crm/consentement';

/**
 * CE QU'ON LIT D'UN E-MAIL REÇU. 🔴 Son HTML ne s'affiche jamais : on en tire du texte. Rien de ce qu'il porte ne décide de quoi que ce
 * soit (ni l'expéditeur, ni le nom ou le type d'une pièce) : l'espace et la conversation viennent du jeton de l'adresse.
 */

/** Un texte plus long est coupé : la conversation n'est pas une archive. */
export const TEXTE_EMAIL_MAX = 20_000;
export const PIECES_EMAIL_MAX = 5;
const SUJET_MAX = 500;
/** Ce qu'on lit d'un HTML : la mise en forme d'un long fil ne vaut pas de bloquer l'API. */
const HTML_LU_MAX = 1_000_000;

export interface EmailLu {
  sujet: string;
  /** L'adresse écrite dans « De », ou `null`. Affichée, et destinataire de la réponse de l'équipe. */
  expediteur: string | null;
  /** Ce que la personne vient d'écrire, sans l'historique cité. */
  texte: string;
  /** Le message complet, seulement quand on en a coupé une partie. */
  texteEntier: string | null;
  messageId: string | null;
  /** La chaine à reprendre dans `References` pour que la réponse arrive dans le même fil. */
  chaine: string | null;
  /** Une réponse d'absence, un accusé, un envoi en liste : personne ne l'a écrite. */
  automatique: boolean;
  /** Les pièces jointes dans l'ordre, images de signature écartées. `enTrop` : le nom de celles laissées de côté. */
  pieces: Array<{ nom: string | null; octets: Buffer }>;
  enTrop: Array<string | null>;
}

const BLOC = /^\/?(p|div|li|tr|h[1-6]|table|ul|ol|blockquote|pre)$/;
const SANS_TEXTE = new Set(['script', 'style', 'head', 'title', 'template', 'noscript', 'svg']);

/** Le texte d'un HTML, en un seul passage : aucune expression régulière ne peut s'y emballer. */
export function texteDuHtml(html: string): string {
  const source = html.slice(0, HTML_LU_MAX);
  const minuscules = source.toLowerCase();
  let sortie = '';
  let i = 0;
  while (i < source.length) {
    const ouvre = source.indexOf('<', i);
    if (ouvre < 0) { sortie += source.slice(i); break; }
    sortie += source.slice(i, ouvre);
    if (source.startsWith('<!--', ouvre)) {
      const fin = source.indexOf('-->', ouvre);
      if (fin < 0) break;
      i = fin + 3;
      continue;
    }
    const ferme = source.indexOf('>', ouvre);
    if (ferme < 0) break;
    const nom = minuscules.slice(ouvre + 1, Math.min(ferme, ouvre + 20)).split(/[\s/>]/, 2).join('/').replace(/\/$/, '');
    const balise = nom.startsWith('/') ? nom : nom.split('/')[0]!;
    i = ferme + 1;
    if (SANS_TEXTE.has(balise)) {
      const fin = minuscules.indexOf(`</${balise}`, i);
      if (fin < 0) break;
      i = fin;
    } else if (balise === 'br' || BLOC.test(balise)) sortie += '\n';
  }
  return decoder(sortie).replace(/[ \t\r\u00a0]+/g, ' ').replace(/ ?\n[ \n]*/g, '\n').trim();
}

/** « Le lun. 5 janv. 2026 à 10:00, Léa <lea@…> a écrit : », en français, en anglais et en portugais, sur trois lignes au plus. */
const CITATION = /^(le|on|em)\b.{5,300}\b(a écrit|wrote|escreveu)\s*:$/i;
const TRAIT_OUTLOOK = /^(_{10,}|-{2,}\s*(message d['’]origine|message transféré|original message|mensagem original)\s*-{2,})$/i;
const EN_TETE_OUTLOOK = /^\*?(de|from)\s*:\*?\s*\S/i;
const SUITE_OUTLOOK = /^\*?(envoyé|sent|enviado|date|à|to|para|objet|subject|assunto)\s*:/i;

/** Où commence l'historique cité, ou -1. */
function debutDeLaCitation(lignes: readonly string[]): number {
  for (let i = 0; i < lignes.length; i += 1) {
    const l = lignes[i]!.trim();
    if (TRAIT_OUTLOOK.test(l)) return i;
    if (EN_TETE_OUTLOOK.test(l) && lignes.slice(i + 1, i + 4).filter((x) => SUITE_OUTLOOK.test(x.trim())).length >= 2) return i;
    if (/^(le|on|em)\b/i.test(l)) {
      for (let n = 1; n <= 3; n += 1) {
        if (CITATION.test(lignes.slice(i, i + n).join(' ').replace(/\s+/g, ' ').trim())) return i;
      }
    }
    if (l.startsWith('>')) return i;
  }
  return -1;
}

/**
 * Le texte neuf, séparé de l'historique. 🔴 Dans le doute, tout est gardé : une réponse écrite au milieu ou sous le texte cité (« > »)
 * serait perdue avec lui.
 */
export function separerLHistorique(entier: string): { texte: string; coupe: boolean } {
  const lignes = entier.split('\n');
  const debut = debutDeLaCitation(lignes);
  if (debut < 0) return { texte: entier, coupe: false };
  const avant = lignes.slice(0, debut).join('\n').trim();
  if (avant === '') return { texte: entier, coupe: false };
  const suite = lignes.slice(debut);
  const premiereCitee = suite.findIndex((l) => l.trim().startsWith('>'));
  if (premiereCitee >= 0 && suite.slice(premiereCitee).some((l) => l.trim() !== '' && !l.trim().startsWith('>'))) return { texte: entier, coupe: false };
  return { texte: avant, coupe: true };
}

const borner = (s: string, max: number): string => (s.length > max ? Array.from(s.slice(0, max)).slice(0, -1).join('') : s);
const valeur = (m: Email, nom: string): string => m.headers.find((h) => h.key === nom)?.value.trim().toLowerCase() ?? '';

function estAutomatique(m: Email): boolean {
  const auto = valeur(m, 'auto-submitted');
  return (auto !== '' && !auto.startsWith('no')) || valeur(m, 'x-autoreply') !== '' || valeur(m, 'x-autorespond') !== ''
    || /^(bulk|junk|list|auto_reply)/.test(valeur(m, 'precedence'));
}

/** Une image posée dans le corps du message, le plus souvent le logo d'une signature. */
const estDecorative = (p: Attachment): boolean => p.related === true && p.disposition !== 'attachment';

/** Un identifiant de message sur une ligne, `null` s'il est illisible : il repart dans nos en-têtes. */
const identifiant = (brut: string | undefined): string | null => /<[^<>\s]{1,400}>/.exec(brut ?? '')?.[0] ?? null;

const sansNul = (t: string): string => t.replaceAll('\u0000', '');
const nomSansNul = <N extends string | null | undefined>(nom: N): N => (typeof nom === 'string' ? sansNul(nom) as N : nom);

export async function lireEmail(brut: Buffer): Promise<EmailLu> {
  const m = await PostalMime.parse(brut, { attachmentEncoding: 'arraybuffer' });
  // Sans caractère nul : Postgres le refuse dans un texte, et le message serait rejoué sans fin.
  const entier = borner(sansNul((m.text ?? '').trim().replace(/\r\n?/g, '\n') || texteDuHtml(m.html ?? '')), TEXTE_EMAIL_MAX);
  const { texte, coupe } = separerLHistorique(entier);
  const jointes = m.attachments.filter((p) => !estDecorative(p));
  const messageId = identifiant(sansNul(m.messageId ?? ''));
  const references = [...sansNul(m.references ?? '').matchAll(/<[^<>\s]{1,400}>/g)].map((r) => r[0]).filter((r) => r !== messageId).slice(-10);
  return {
    sujet: borner(sansNul(m.subject ?? '').replace(/\s+/g, ' ').trim(), SUJET_MAX),
    expediteur: sansNul(m.from?.address ?? '').trim().slice(0, 320) || null,
    texte,
    texteEntier: coupe ? entier : null,
    messageId,
    chaine: [...references, ...(messageId === null ? [] : [messageId])].join(' ') || null,
    automatique: estAutomatique(m),
    pieces: jointes.slice(0, PIECES_EMAIL_MAX).map((p) => ({
      nom: nomSansNul(p.filename), octets: typeof p.content === 'string' ? Buffer.from(p.content) : Buffer.from(p.content as ArrayBuffer),
    })),
    enTrop: jointes.slice(PIECES_EMAIL_MAX, PIECES_EMAIL_MAX + 20).map((p) => nomSansNul(p.filename)),
  };
}

/** 🔴 CANCELAR n'y vaut pas refus : en tête d'une réponse, il annule plutôt un rendez-vous ou une commande.
 *  Le mot STOP, ou celui d'une langue de la console, seul sur la première ligne : « Stop à la livraison du mardi » est une demande, pas un refus. */
export function estUnStopParEmail(texte: string): boolean {
  const ligne = texte.split('\n')[0]!.trim();
  return /^(stopp?|unsubscribe|d[ée]sabonner|arr[êe]t)[\s.!]*$/i.test(ligne) || (estMotDArretSeul(ligne) && !/^cancelar/i.test(ligne));
}
