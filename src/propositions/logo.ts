import { lireCorpsBorne, lireOctetsBornes } from '../lib/corps-borne';
import { MAX_PAGE_OCTETS, ouvrirDistant, urlRecuperable, type OptionsDistantes } from '../lib/page-distante';
import { typeImage, type MimeImage } from '../rcs/image';
import { LOGO_MAX } from '../../web/lib/partage/proposition';

/**
 * LE LOGO D'UNE ENTREPRISE, cherché sur son site ou déposé à la main. 🔴 Il s'affiche sur la page d'un client, et vient d'un
 * site qui n'est pas à nous : son type se lit dans ses octets, jamais dans ce que le site annonce, et un SVG, qui peut
 * porter du script, ne s'affiche que dans une balise image.
 */
export type TypeLogo = MimeImage | 'image/webp' | 'image/x-icon' | 'image/svg+xml';

export interface Logo {
  octets: Buffer;
  type: TypeLogo;
}

/** Un document SVG : sa déclaration, ses commentaires et son DOCTYPE peuvent précéder la balise. */
const DEBUT_SVG = /^\ufeff?\s*(?:(?:<\?xml[^>]*>|<!--(?:(?!-->)[\s\S])*-->|<!DOCTYPE svg(?:[^>[]|\[[^\]]*\])*>)\s*)*<svg[\s>]/i;

/** Le type réel d'une image, ou `null` : une page d'erreur rendue en 200 n'en est pas une. */
export function typeLogo(octets: Buffer): TypeLogo | null {
  const connu = typeImage(octets);
  if (connu) return connu;
  if (octets.toString('latin1', 0, 4) === 'RIFF' && octets.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (octets.length > 4 && octets.readUInt32BE(0) === 0x00000100) return 'image/x-icon';
  return DEBUT_SVG.test(octets.toString('utf8', 0, 4_096)) ? 'image/svg+xml' : null;
}

/** Images essayées au plus : la page d'un site peut en déclarer des dizaines. */
const ESSAIS_MAX = 8;

/** Une balise plus longue n'est pas un logo : la borne tient aussi la lecture d'une page faite pour la ralentir. */
const BALISES = /<(link|meta|base)\b([^<>]{0,2000})>/gi;
/** Un nom ne se cherche que depuis son début : depuis chaque lettre, mille balises d'un nom interminable figeaient le serveur. */
const ATTRIBUTS = /(?<![\w:-])([a-z][a-z:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=]+))/gi;

/**
 * Les images d'un site, la meilleure d'abord : icône Apple, icône du site, image de partage. Celles que sa page désigne, et les
 * deux adresses où elles se rangent d'habitude : l'icône Apple y mesure 180 pixels, bien mieux qu'une petite icône déclarée.
 */
function imagesDuSite(html: string, adresse: string): string[] {
  const trouvees = [
    { url: new URL('/apple-touch-icon.png', adresse).href, rang: 1, taille: 180 },
    { url: new URL('/favicon.ico', adresse).href, rang: 3, taille: 0 },
  ];
  let base = adresse;
  for (const [, balise, corps] of html.matchAll(BALISES)) {
    const a: Record<string, string> = {};
    for (const [, nom, d, s, nu] of corps!.matchAll(ATTRIBUTS)) a[nom!.toLowerCase()] ??= (d ?? s ?? nu)!.replace(/&amp;/gi, '&').trim();
    const nature = balise!.toLowerCase();
    if (nature === 'base') base = URL.parse(a.href ?? '', adresse)?.href ?? base;
    else if (nature === 'meta') {
      if ((a.property ?? a.name)?.toLowerCase() === 'og:image' && a.content) trouvees.push({ url: a.content, rang: 2, taille: 0 });
    } else if (a.href) {
      const rel = a.rel?.toLowerCase() ?? '';
      // `sizes` vaut « 180x180 », plusieurs tailles, ou « any » pour un dessin vectoriel.
      const vectoriel = a.sizes?.toLowerCase() === 'any' || a.type === 'image/svg+xml' || /\.svg(\?|$)/i.test(a.href);
      const taille = vectoriel ? Infinity : Math.max(0, ...(a.sizes?.match(/\d+/g) ?? []).map(Number));
      if (/\bapple-touch-icon\b/.test(rel)) trouvees.push({ url: a.href, rang: 0, taille });
      else if (/\bicon\b/.test(rel)) trouvees.push({ url: a.href, rang: 1, taille });
    }
  }
  return trouvees
    .sort((x, y) => x.rang - y.rang || (x.taille === y.taille ? 0 : y.taille - x.taille))
    .flatMap(({ url }) => URL.parse(url, base)?.href ?? []);
}

/**
 * Le logo trouvé sur le site d'une entreprise, ou `null` : pas de logo, site injoignable, ou qui refuse les programmes. Ne
 * lève jamais. `echeance` borne le tout : quelqu'un attend devant l'écran.
 */
export async function chercherLogo(site: string, echeance: AbortSignal, options: OptionsDistantes = {}): Promise<Logo | null> {
  if (!urlRecuperable(site)) return null;
  const ouvrir = (url: string, accept: string) =>
    ouvrirDistant(url, { timeoutMs: 6_000, ...options, accept, signal: echeance }).catch(() => null);

  const accueil = await ouvrir(site, 'text/html,*/*;q=0.8');
  if (!accueil) return null;
  // Une page de blocage ou d'hébergeur a sa propre icône : rendue en erreur, elle ne désigne rien. Restent les adresses habituelles.
  const html = (await lireCorpsBorne(accueil.res, MAX_PAGE_OCTETS)).texte;
  const candidates = [...new Set(imagesDuSite(accueil.res.ok ? html : '', accueil.adresse))].filter(urlRecuperable);
  for (const url of candidates.slice(0, ESSAIS_MAX)) {
    const image = await ouvrir(url, 'image/*');
    if (!image) continue;
    if (!image.res.ok) {
      await image.res.body?.cancel().catch(() => undefined);
      continue;
    }
    const { octets } = await lireOctetsBornes(image.res, LOGO_MAX);
    const type = octets && typeLogo(octets);
    if (octets && type) return { octets, type };
  }
  return null;
}
