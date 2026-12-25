import { couleurDesBoutons, type Signature } from '../agences/signature';
import { escapeHtml } from '../crm/render';
import type { AssistantDansEmail } from '../emails-produit/assistant';
import { sensDe, type Langue } from '../../web/lib/partage/langues';

/**
 * Gabarits d'email HTML à la marque, en fonctions pures. `renderBrandedEmail` rend un shell générique : tables et
 * styles en ligne pour Gmail et Outlook, ~600px, en-tête aux trois couleurs, bouton construit en table (pas de
 * <button>), pied discret.
 * Gmail retire les <img> hors PNG/JPG et bloque souvent les images : l'identité tient sans image (wordmark et barre
 * d'accent en table). Le logo PNG est un bonus, sur une cellule à fond blanc explicite pour le mode sombre.
 */

// Couleurs de marque (icon.svg) : navy, bleu, vert.
const NAVY = '#181C40';
const BLUE = '#009AFE';
const GREEN = '#17C74E';
const INK = '#2b2f36'; // texte courant
const MUTED = '#6b7280'; // texte secondaire / pied
const PAGE_BG = '#f4f6fb'; // fond de page
const CARD_BG = '#ffffff';
const BORDER = '#e6e9f0';
const ENCADRE_BG = '#e0f2ff'; // `brand-50`, l'encadré d'aide de la console
const FONT = "-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

/**
 * URL publique du logo rasterisé (PNG, servi par la console sur Vercel). Gmail rend le PNG ; l'alt couvre le blocage
 * d'images. Jamais sur `mba.messagingme.app`, supprimé avant la bascule Scaleway (lot 7) : chaque e-mail perdrait son logo.
 */
const LOGO_URL = 'https://console.messagingme.app/logo.png';

/** Un film dans un e-mail : une affiche JPG ou PNG qui ouvre la vidéo, et le même lien en clair dessous. */
export interface FilmDansEmail {
  affiche: string;
  libelle: string;
  url: string;
  autre?: { libelle: string; url: string };
}

export interface BrandedEmailInput {
  /** Titre affiché en gros dans le corps (déjà lisible en clair, sera échappé). */
  title: string;
  /** Corps HTML déjà échappé et construit par l'appelant (peut contenir des <p>, <strong>...). */
  bodyHtml: string;
  /** Libellé du bouton d'action (sera échappé). Le bouton n'est rendu qu'avec son libellé ET son adresse. */
  ctaLabel?: string;
  /** URL cible du bouton (sera échappée en attribut). */
  ctaUrl?: string;
  /** Texte de prévisualisation (aperçu dans la boîte de réception). Facultatif. */
  preheader?: string;
  /** Ligne de pied additionnelle (ex. durée de validité du lien). Facultatif, sera échappée. */
  footnote?: string;
  /** La langue de l'e-mail : celle du document, et de la phrase sous le bouton. */
  langue: Langue;
  /** La mention du pied, échappée. */
  pied: string;
  /** Un lien de désinscription en pied (e-mails commerciaux et de transfert, lot 7). Texte et adresse échappés. */
  desinscription?: { texte: string; url: string };
  /**
   * Une ligne sous le bouton, vers la page publique qui montre le geste pas à pas (e-mails du produit, lot 5 de l'aide à
   * la connexion). Libellé et adresse échappés. Absente : rien ne change.
   */
  lienAide?: { libelle: string; url: string };
  /** L'encadré qui mène à notre assistant WhatsApp, sous le bouton. Tout est échappé. Absent : rien ne change. */
  assistant?: AssistantDansEmail;
  /** Le film qui montre le geste, entre le corps et le bouton. Tout est échappé. Absent : rien ne change. */
  film?: FilmDansEmail;
  /** L'agence qui signe (marque blanche) : sa couleur, son logo et son nom à la place des nôtres. Absente ou `null` : rien ne change. */
  signature?: Signature | null;
}

/** La phrase au-dessus du lien écrit en clair, sous chaque bouton. */
const SECOURS: Readonly<Record<Langue, string>> = {
  fr: 'Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :',
  en: 'If the button does not work, copy this link into your browser:',
  es: 'Si el botón no funciona, copie este enlace en su navegador:',
  pt: 'Se o botão não funcionar, copie este link no seu navegador:',
  de: 'Wenn die Schaltfläche nicht funktioniert, kopieren Sie diesen Link in Ihren Browser:',
  it: 'Se il pulsante non funziona, copi questo link nel suo browser:',
  tr: 'Düğme çalışmazsa bu bağlantıyı tarayıcınıza kopyalayın:',
  id: 'Jika tombol tidak berfungsi, salin tautan ini ke browser Anda:',
  ar: 'إذا لم يعمل الزر، فانسخ هذا الرابط في متصفحك:',
};

/**
 * Shell HTML à la marque. 🔴 `bodyHtml` est inséré tel quel : l'appelant échappe les données non fiables qu'il y met
 * (`escapeHtml`). Aucune ligne sous « Messaging Me » : « Business Agent » est le nom du produit de Meta, que la console
 * configure sans le porter (décision de Julien du 2026-11-11).
 */
export function renderBrandedEmail(input: BrandedEmailInput): string {
  const { title, bodyHtml, ctaLabel, ctaUrl, preheader, footnote } = input;
  const safeTitle = escapeHtml(title);
  const pre = preheader ? escapeHtml(preheader) : '';
  const foot = footnoteBlock(footnote);
  const s = input.signature ?? null;
  // Aussi sur la table du corps : Gmail retire <html>, et l'e-mail arabe s'y lirait de gauche à droite.
  const dir = sensDe(input.langue) === 'rtl' ? ' dir="rtl"' : '';
  const [accent1, accent2, accent3] = s === null ? [NAVY, BLUE, GREEN] : Array<string>(3).fill(couleurDesBoutons(s)) as [string, string, string];
  const bouton = ctaLabel && ctaUrl ? blocBouton(escapeHtml(ctaLabel), escapeHtml(ctaUrl), SECOURS[input.langue], s === null ? BLUE : accent1) : '';
  const film = input.film ? blocFilm(input.film) : '';
  const assistant = input.assistant ? blocAssistant(input.assistant) : '';
  const aide = input.lienAide ? blocAide(escapeHtml(input.lienAide.libelle), escapeHtml(input.lienAide.url)) : '';
  const desinscription = input.desinscription
    ? `<p style="margin:8px 0 0 0;font-family:${FONT};font-size:12px;line-height:18px;color:${MUTED};"><a href="${escapeHtml(input.desinscription.url)}" target="_blank" style="color:${MUTED};text-decoration:underline;">${escapeHtml(input.desinscription.texte)}</a></p>`
    : '';

  return `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" lang="${input.langue}"${dir}>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta http-equiv="X-UA-Compatible" content="IE=edge" />
<title>${safeTitle}</title>
</head>
<body style="margin:0;padding:0;background-color:${PAGE_BG};">
${pre ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${pre}</div>` : ''}
<table role="presentation"${dir} width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${PAGE_BG};">
  <tr>
    <td align="center" style="padding:24px 12px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background-color:${CARD_BG};border:1px solid ${BORDER};border-radius:14px;overflow:hidden;">
        <!-- Barre d'accent 3 couleurs -->
        <tr>
          <td style="padding:0;font-size:0;line-height:0;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td width="33.33%" height="6" style="height:6px;background-color:${accent1};font-size:0;line-height:0;">&nbsp;</td>
                <td width="33.33%" height="6" style="height:6px;background-color:${accent2};font-size:0;line-height:0;">&nbsp;</td>
                <td width="33.34%" height="6" style="height:6px;background-color:${accent3};font-size:0;line-height:0;">&nbsp;</td>
              </tr>
            </table>
          </td>
        </tr>
        <!-- En-tête : logo + wordmark -->
        <tr>
          <td style="padding:28px 32px 8px 32px;background-color:${CARD_BG};">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0">
              <tr>
${enTete(s)}              </tr>
            </table>
          </td>
        </tr>
        <!-- Corps -->
        <tr>
          <td style="padding:16px 32px 8px 32px;">
            <h1 style="margin:0 0 16px 0;font-family:${FONT};font-size:22px;line-height:28px;font-weight:700;color:${NAVY};">${safeTitle}</h1>
            <div style="font-family:${FONT};font-size:15px;line-height:23px;color:${INK};">${bodyHtml}</div>
          </td>
        </tr>
${film}${bouton}${assistant}${aide}
        <!-- Pied -->
        <tr>
          <td style="padding:20px 32px 28px 32px;border-top:1px solid ${BORDER};background-color:${CARD_BG};">
            ${foot}
            <p style="margin:0;font-family:${FONT};font-size:12px;line-height:18px;color:${MUTED};">${escapeHtml(input.pied)}</p>
            ${desinscription}
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}

/** Le logo et le nom, en tête. Celui d'une agence garde ses proportions (sa taille n'est pas connue) : la hauteur seule est fixée. */
function enTete(s: Signature | null): string {
  const logo = s === null
    ? `<img src="${LOGO_URL}" width="48" height="24" alt="Messaging Me" style="display:block;border:0;outline:none;text-decoration:none;width:48px;height:24px;" />`
    : s.logo === null ? null : `<img src="${escapeHtml(s.logo)}" height="32" alt="" style="display:block;border:0;outline:none;text-decoration:none;height:32px;width:auto;max-width:180px;" />`;
  return `${logo === null ? '' : `                <td valign="middle" style="padding-right:12px;">
                  ${logo}
                </td>
`}                <td valign="middle">
                  <div style="font-family:${FONT};font-size:18px;line-height:20px;font-weight:700;color:${NAVY};letter-spacing:-0.2px;">${s === null ? 'Messaging Me' : escapeHtml(s.nom)}</div>
                </td>
`;
}

/** Le bouton (en table, pas de <button>) et son repli en lien clair. Les trois valeurs arrivent échappées. */
function blocBouton(safeCtaLabel: string, safeCtaUrl: string, secours: string, couleur: string): string {
  return `        <!-- Bouton CTA (table-based) -->
        <tr>
          <td style="padding:20px 32px 8px 32px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td align="center" style="border-radius:10px;background-color:${couleur};">
                  <a href="${safeCtaUrl}" target="_blank" style="display:inline-block;padding:13px 26px;font-family:${FONT};font-size:15px;line-height:18px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px;">${safeCtaLabel}</a>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <!-- Repli lien en clair -->
        <tr>
          <td style="padding:12px 32px 24px 32px;">
            <p style="margin:0;font-family:${FONT};font-size:12px;line-height:18px;color:${MUTED};">${secours}<br /><a href="${safeCtaUrl}" target="_blank" style="color:${couleur};text-decoration:underline;word-break:break-all;">${safeCtaUrl}</a></p>
          </td>
        </tr>`;
}

/**
 * L'affiche cliquable (le rond de lecture est dans l'image) et ses liens en clair : Gmail et Outlook masquent souvent les
 * images, et l'e-mail doit alors mener à la vidéo quand même. Finit par un saut de ligne, pour qu'un e-mail sans film reste
 * identique.
 */
function blocFilm(f: FilmDansEmail): string {
  const lien = (l: { libelle: string; url: string }, style: string) =>
    `<a href="${escapeHtml(l.url)}" target="_blank" style="color:${BLUE};${style}">${escapeHtml(l.libelle)}</a>`;
  return `        <!-- Film du geste -->
        <tr>
          <td style="padding:4px 32px 8px 32px;">
            <a href="${escapeHtml(f.url)}" target="_blank" style="text-decoration:none;"><img src="${escapeHtml(f.affiche)}" width="536" alt="${escapeHtml(f.libelle)}" style="display:block;border:0;outline:none;width:100%;max-width:536px;height:auto;border-radius:10px;" /></a>
            <p style="margin:10px 0 0 0;font-family:${FONT};font-size:15px;line-height:22px;color:${INK};">${lien(f, 'font-weight:700;text-decoration:underline;')}${f.autre ? `<br />${lien(f.autre, 'font-size:13px;text-decoration:underline;')}` : ''}</p>
          </td>
        </tr>
`;
}

/** L'encadré de l'assistant WhatsApp : le numéro en gras, cliquable. Commence par un saut de ligne, comme la ligne d'aide. */
function blocAssistant(a: AssistantDansEmail): string {
  return `
        <!-- Assistant WhatsApp -->
        <tr>
          <td style="padding:0 32px 20px 32px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td style="padding:12px 16px;border-radius:10px;background-color:${ENCADRE_BG};">
                  <p style="margin:0;font-family:${FONT};font-size:15px;line-height:22px;color:${INK};">${escapeHtml(a.invite)} <a dir="ltr" href="${escapeHtml(a.url)}" target="_blank" style="color:${NAVY};font-weight:700;text-decoration:underline;white-space:nowrap;">${escapeHtml(a.numero)}</a></p>
                  <p style="margin:4px 0 0 0;font-family:${FONT};font-size:13px;line-height:18px;color:${INK};">${escapeHtml(a.precision)}</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>`;
}

/**
 * La ligne d'aide sous le bouton (ou sous le corps, sans bouton) : un lien vers une page publique, sur sa propre ligne.
 * Les deux valeurs arrivent échappées ; elle commence par un saut de ligne, pour qu'un e-mail sans elle reste identique.
 */
function blocAide(safeLibelle: string, safeUrl: string): string {
  return `
        <!-- Aide pas à pas -->
        <tr>
          <td style="padding:4px 32px 24px 32px;">
            <p style="margin:0;font-family:${FONT};font-size:14px;line-height:20px;color:${INK};"><a href="${safeUrl}" target="_blank" style="color:${BLUE};text-decoration:underline;">${safeLibelle}</a></p>
          </td>
        </tr>`;
}

/** Bloc de note de pied (durée de validité...) : rendu seulement si fourni. */
function footnoteBlock(note?: string): string {
  if (!note || note.trim() === '') return '';
  return `<p style="margin:0 0 8px 0;font-family:${FONT};font-size:12px;line-height:18px;color:${MUTED};">${escapeHtml(note)}</p>`;
}
