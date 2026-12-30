import { causeDeCoupure } from '../meta/raison-coupure';
import { escapeHtml } from '../crm/render';
import { DEFAULT_TIMEZONE } from '../settings/store.pg';
import { renderBrandedEmail, type FilmDansEmail } from '../support/email-templates';
import { enFrancais } from '../../web/lib/partage/aide-connexion';
import { BALISES, sensDe, type Langue } from '../../web/lib/partage/langues';
import { estDevise, prixLisible, TARIFS_HT } from '../../web/lib/partage/devises';
import { assistantEcrit, CLE_ASSISTANT, NUMERO_EXEMPLE } from './assistant';
import { variablesDe, type ModeleEmail, type TexteEmail } from './catalogue';
import { CLE_APPAREIL, CLE_VOIE, dureeLisible, SANS_APPLICATION, TELEPHONE, type FilmEmail, type FilmsDuModele } from './films';
import { ligneAide } from './traductions';

/**
 * LE RENDU D'UN E-MAIL DU PRODUIT : un texte (celui de `/ops` ou celui d'origine) et des valeurs donnent un sujet, une
 * version texte et une version HTML dans la mise en page Messaging Me.
 *
 * 🔴 Toute valeur est échappée, et le texte lui-même aussi : Julien écrit du texte, jamais du HTML (décision du
 * 2026-10-14). Les paragraphes sont séparés par une ligne vide, un retour simple devient un saut de ligne.
 * Une variable sans valeur s'écrit vide plutôt que `{{nom}}` : un e-mail ne montre jamais une accolade au client.
 */

/** Les valeurs d'un envoi. `fuseau` (facultatif) : celui de l'espace, pour écrire les dates. */
export type Valeurs = Readonly<Record<string, string>>;

/** Le fuseau des dates, lu dans les valeurs sous ce nom réservé. */
export const CLE_FUSEAU = '_fuseau';
/** La devise de l'espace, posée à l'envoi (`envoi.ts`) pour les variables de prix ; absente, l'euro. */
export const CLE_DEVISE = '_devise';

export interface Rendu {
  sujet: string;
  text: string;
  html: string;
}

export interface OptionsRendu {
  /** Le lien de désinscription de la personne, pour les catégories qui en portent un. */
  desinscription?: string;
}

/** La relance d'une inscription (`src/auth/email-inscription.ts`) reprend la phrase de désinscription. */
export const PHRASES: Record<Langue, { pied: string; desinscription: string; desinscriptionTexte: string }> = {
  fr: {
    pied: 'Messaging Me, la plateforme conversationnelle WhatsApp. Vous recevez cet e-mail en tant qu’administrateur de votre espace.',
    desinscription: 'Ne plus recevoir ces e-mails',
    desinscriptionTexte: 'Ne plus recevoir ces e-mails :',
  },
  en: {
    pied: 'Messaging Me, the WhatsApp conversational platform. You receive this e-mail as an administrator of your workspace.',
    desinscription: 'Stop receiving these e-mails',
    desinscriptionTexte: 'Stop receiving these e-mails:',
  },
  es: {
    pied: 'Messaging Me, la plataforma conversacional de WhatsApp. Recibe este correo como administrador de su espacio.',
    desinscription: 'Dejar de recibir estos correos',
    desinscriptionTexte: 'Dejar de recibir estos correos:',
  },
  pt: {
    pied: 'Messaging Me, a plataforma conversacional do WhatsApp. Você recebe este e-mail como administrador do seu espaço.',
    desinscription: 'Parar de receber estes e-mails',
    desinscriptionTexte: 'Parar de receber estes e-mails:',
  },
  de: {
    pied: 'Messaging Me, die Konversationsplattform für WhatsApp. Sie erhalten diese E-Mail als Administrator Ihres Arbeitsbereichs.',
    desinscription: 'Diese E-Mails nicht mehr erhalten',
    desinscriptionTexte: 'Diese E-Mails nicht mehr erhalten:',
  },
  it: {
    pied: 'Messaging Me, la piattaforma conversazionale per WhatsApp. Riceve questa e-mail in quanto amministratore del suo spazio.',
    desinscription: 'Non ricevere più queste e-mail',
    desinscriptionTexte: 'Non ricevere più queste e-mail:',
  },
  tr: {
    pied: 'Messaging Me, WhatsApp için konuşma platformu. Bu e-postayı çalışma alanınızın yöneticisi olduğunuz için alıyorsunuz.',
    desinscription: 'Bu e-postaları artık alma',
    desinscriptionTexte: 'Bu e-postaları artık almamak için:',
  },
  id: {
    pied: 'Messaging Me, platform percakapan untuk WhatsApp. Anda menerima email ini sebagai administrator ruang kerja Anda.',
    desinscription: 'Berhenti menerima email ini',
    desinscriptionTexte: 'Berhenti menerima email ini:',
  },
  ar: {
    pied: 'Messaging Me، منصة المحادثات على WhatsApp. تصلك هذه الرسالة بصفتك مسؤولًا عن مساحة عملك.',
    desinscription: 'إيقاف استلام هذه الرسائل',
    desinscriptionTexte: 'لإيقاف استلام هذه الرسائل:',
  },
};

/**
 * Les mots du film. Il n'existe qu'en français et en anglais : toutes les autres langues reçoivent l'anglais, et le lien le dit.
 * `autre` mène au même geste, fait depuis l'autre appareil ; `siApplication` s'écrit quand le chemin de la personne n'est pas connu.
 */
const MOTS_FILM: Record<Langue, { voir: string; siApplication: string; autre: { telephone: string; ordinateur: string } }> = {
  fr: { voir: 'Voir la vidéo ({duree})', siApplication: 'Vous gardez votre application WhatsApp Business ? Voir la vidéo ({duree})', autre: { telephone: 'Vous êtes sur un téléphone ? La vidéo pour téléphone', ordinateur: 'Vous êtes sur un ordinateur ? La vidéo pour ordinateur' } },
  en: { voir: 'Watch the video ({duree})', siApplication: 'Keeping your WhatsApp Business app? Watch the video ({duree})', autre: { telephone: 'On a phone? The video for phones', ordinateur: 'On a computer? The video for computers' } },
  es: { voir: 'Ver el vídeo (en inglés, {duree})', siApplication: '¿Mantiene su aplicación WhatsApp Business? Ver el vídeo (en inglés, {duree})', autre: { telephone: '¿Está en un teléfono? El vídeo para teléfono', ordinateur: '¿Está en un ordenador? El vídeo para ordenador' } },
  pt: { voir: 'Ver o vídeo (em inglês, {duree})', siApplication: 'Vai manter o aplicativo WhatsApp Business? Ver o vídeo (em inglês, {duree})', autre: { telephone: 'Está no celular? O vídeo para celular', ordinateur: 'Está no computador? O vídeo para computador' } },
  de: { voir: 'Video ansehen (auf Englisch, {duree})', siApplication: 'Sie behalten Ihre WhatsApp Business App? Video ansehen (auf Englisch, {duree})', autre: { telephone: 'Sie nutzen ein Telefon? Das Video für Telefone', ordinateur: 'Sie nutzen einen Computer? Das Video für Computer' } },
  it: { voir: 'Guarda il video (in inglese, {duree})', siApplication: 'Mantiene la sua app WhatsApp Business? Guarda il video (in inglese, {duree})', autre: { telephone: 'È su un telefono? Il video per telefono', ordinateur: 'È su un computer? Il video per computer' } },
  tr: { voir: 'Videoyu izleyin (İngilizce, {duree})', siApplication: 'WhatsApp Business uygulamanızı kullanmaya devam mı ediyorsunuz? Videoyu izleyin (İngilizce, {duree})', autre: { telephone: 'Telefonda mısınız? Telefon için video', ordinateur: 'Bilgisayarda mısınız? Bilgisayar için video' } },
  id: { voir: 'Tonton video (dalam bahasa Inggris, {duree})', siApplication: 'Tetap memakai aplikasi WhatsApp Business Anda? Tonton video (dalam bahasa Inggris, {duree})', autre: { telephone: 'Anda memakai ponsel? Video untuk ponsel', ordinateur: 'Anda memakai komputer? Video untuk komputer' } },
  ar: { voir: 'شاهد الفيديو (بالإنجليزية، {duree})', siApplication: 'هل ستحتفظ بتطبيق WhatsApp Business؟ شاهد الفيديو (بالإنجليزية، {duree})', autre: { telephone: 'هل تستخدم هاتفًا؟ الفيديو الخاص بالهاتف', ordinateur: 'هل تستخدم حاسوبًا؟ الفيديو الخاص بالحاسوب' } },
};

/**
 * Le film de l'appareil de la personne d'abord, l'autre en dessous : elle peut avoir changé d'appareil depuis. Celui qui
 * montre l'application gardée ne va pas à qui a pris un autre chemin ; s'il n'en reste aucun, `null`, et l'e-mail part sans.
 */
function filmEcrit(films: FilmsDuModele, langue: Langue, valeurs: Valeurs): FilmDansEmail | null {
  const l = langue === 'fr' ? 'fr' : 'en';
  const mots = MOTS_FILM[langue];
  const juste = (f: FilmEmail | undefined) => (f && !(f.application && valeurs[CLE_VOIE] === SANS_APPLICATION) ? f : undefined);
  const ordinateur = juste(films.ordinateur), telephone = juste(films.telephone);
  const surTelephone = telephone !== undefined && (valeurs[CLE_APPAREIL] === TELEPHONE || ordinateur === undefined);
  const montre = surTelephone ? telephone : ordinateur;
  if (montre === undefined) return null;
  const autre = surTelephone ? ordinateur : telephone;
  return {
    affiche: montre.affiche[l],
    libelle: mots[films.siApplication ? 'siApplication' : 'voir'].replace('{duree}', dureeLisible(montre.secondes)),
    url: montre.video[l],
    ...(autre ? { autre: { libelle: mots.autre[surTelephone ? 'ordinateur' : 'telephone'], url: autre.video[l] } } : {}),
  };
}

/** Une date ISO écrite dans la langue et le fuseau ; une valeur illisible reste telle quelle. */
export function dateLisible(iso: string, langue: Langue, fuseau: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const o: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' };
  const locale = BALISES[langue];
  // Le premier du mois s'écrit « 1er » en français ; `Intl` rend « 1 ».
  const dire = (timeZone: string): string => {
    const s = d.toLocaleDateString(locale, { ...o, timeZone });
    return langue === 'fr' ? s.replace(/^1 /, '1er ') : s;
  };
  try {
    return dire(fuseau);
  } catch {
    return dire(DEFAULT_TIMEZONE);
  }
}

/** Le jour et l'heure (heure et minutes), dans la langue et le fuseau ; une valeur illisible reste telle quelle. */
export function dateHeureLisible(iso: string, langue: Langue, fuseau: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const o: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' };
  const locale = BALISES[langue];
  try {
    return d.toLocaleString(locale, { ...o, timeZone: fuseau });
  } catch {
    return d.toLocaleString(locale, { ...o, timeZone: DEFAULT_TIMEZONE });
  }
}

/** Un montant en micro-euros, en euros à deux décimales, dans la langue ; une valeur illisible reste telle quelle. */
export function eurosLisibles(microEur: string, langue: Langue): string {
  const n = Number(microEur);
  if (!Number.isFinite(n)) return microEur;
  return new Intl.NumberFormat(BALISES[langue], { style: 'currency', currency: 'EUR' }).format(n / 1_000_000);
}

/** Les valeurs prêtes à écrire : les dates et les montants mis en forme, rien d'autre. En clair, jamais échappées. */
function valeursEcrites(m: ModeleEmail, valeurs: Valeurs, langue: Langue): Map<string, string> {
  const fuseau = valeurs[CLE_FUSEAU] || DEFAULT_TIMEZONE;
  const lue = valeurs[CLE_DEVISE];
  const devise = estDevise(lue) ? lue : 'eur';
  const permises = variablesDe(m);
  const ecrites = new Map<string, string>();
  for (const [nom, v] of Object.entries(permises)) {
    const brute = valeurs[nom] ?? '';
    if (v.prix) ecrites.set(nom, prixLisible(v.prix(TARIFS_HT[devise]), devise, langue));
    else if (brute === '') ecrites.set(nom, brute);
    else if (v.forme === 'date') ecrites.set(nom, dateLisible(brute, langue, fuseau));
    else if (v.forme === 'date_heure') ecrites.set(nom, dateHeureLisible(brute, langue, fuseau));
    else if (v.forme === 'cause_coupure') ecrites.set(nom, causeDeCoupure(brute)[langue]);
    else if (v.forme === 'euros') ecrites.set(nom, eurosLisibles(brute, langue));
    // Un numéro de téléphone dans une phrase arabe : isolé de gauche à droite, sinon son « + » et ses groupes s'inversent.
    else if (sensDe(langue) === 'rtl' && brute.startsWith('+')) ecrites.set(nom, `\u2066${brute}\u2069`);
    else ecrites.set(nom, brute);
  }
  return ecrites;
}

/** Un prix porte sa monnaie ; un texte réécrit dans `/ops` avant les devises garde son « € » à côté, retiré ici. */
const SYMBOLE_DE_TROP = [/€\s?(\{\{\s*prix_\w+\s*\}\})/g, /(\{\{\s*prix_\w+\s*\}\})\s?€/g];

/** Remplace les `{{nom}}` d'un texte en clair. Une variable inconnue ou sans valeur s'écrit vide. */
function remplir(texte: string, valeurs: ReadonlyMap<string, string>): string {
  return SYMBOLE_DE_TROP.reduce((t, s) => t.replace(s, '$1'), texte).replace(/\{\{\s*([^{}\s]+)\s*\}\}/g, (_m, nom: string) => valeurs.get(nom) ?? '');
}

/** Les paragraphes d'un corps rempli : séparés par une ligne vide, sans paragraphe vide. */
function paragraphes(corps: string): string[] {
  return corps.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p !== '');
}

/** Un texte du sujet sur une ligne : un sujet ne porte jamais de retour (en-tête de l'e-mail). */
function uneLigne(t: string): string {
  return t.replace(/[\r\n]+/g, ' ').trim();
}

export function rendre(m: ModeleEmail, texte: TexteEmail, valeurs: Valeurs, langue: Langue, options: OptionsRendu = {}): Rendu {
  const ecrites = valeursEcrites(m, valeurs, langue);
  const phrases = PHRASES[langue];
  const sujet = uneLigne(remplir(texte.sujet, ecrites));
  const paras = paragraphes(remplir(texte.corps, ecrites));
  const bouton = texte.bouton
    ? { libelle: uneLigne(remplir(texte.bouton.libelle, ecrites)), lien: remplir(texte.bouton.lien, ecrites).trim() }
    : null;
  const lisible = (lien: string): string => (langue === 'fr' ? enFrancais(lien) : lien);
  const boutonUtile = bouton && bouton.libelle !== '' && /^https?:\/\//i.test(bouton.lien) ? { ...bouton, lien: lisible(bouton.lien) } : null;
  // La ligne sous le bouton (lot 5 de l'aide à la connexion) : du modèle, jamais du texte de `/ops`.
  const ligne = m.aide ? ligneAide(m.aide, langue) : null;
  const aide = ligne ? { ...ligne, url: lisible(ligne.url) } : null;
  const film = m.film ? filmEcrit(m.film, langue, valeurs) : null;
  const assistant = m.assistant ? assistantEcrit(valeurs[CLE_ASSISTANT], langue) : null;

  const text = [
    ...paras,
    ...(film ? [`${film.libelle} : ${film.url}`, ...(film.autre ? [`${film.autre.libelle} : ${film.autre.url}`] : [])] : []),
    ...(boutonUtile ? [`${boutonUtile.libelle} : ${boutonUtile.lien}`] : []),
    ...(assistant ? [`${assistant.invite} ${assistant.numero} (${assistant.url})\n${assistant.precision}`] : []),
    ...(aide ? [`${aide.libelle} : ${aide.url}`] : []),
    ...(options.desinscription ? [`${phrases.desinscriptionTexte} ${options.desinscription}`] : []),
  ].join('\n\n');

  const bodyHtml = paras
    .map((p) => `<p style="margin:0 0 14px 0;">${escapeHtml(p).replace(/\n/g, '<br />')}</p>`)
    .join('\n');
  const html = renderBrandedEmail({
    langue,
    title: sujet,
    bodyHtml,
    ...(boutonUtile ? { ctaLabel: boutonUtile.libelle, ctaUrl: boutonUtile.lien } : {}),
    ...(assistant ? { assistant } : {}),
    ...(aide ? { lienAide: aide } : {}),
    ...(film ? { film } : {}),
    preheader: paras[1] ?? paras[0] ?? sujet,
    pied: phrases.pied,
    ...(options.desinscription ? { desinscription: { texte: phrases.desinscription, url: options.desinscription } } : {}),
  });
  return { sujet, text, html };
}

/** Les valeurs d'exemple d'un modèle, pour l'aperçu et l'essai de `/ops`. */
export function valeursExemple(m: ModeleEmail): Record<string, string> {
  const valeurs: Record<string, string> = { [CLE_FUSEAU]: DEFAULT_TIMEZONE, ...(m.assistant ? { [CLE_ASSISTANT]: NUMERO_EXEMPLE } : {}) };
  for (const [nom, v] of Object.entries(variablesDe(m))) valeurs[nom] = v.exemple;
  return valeurs;
}
