import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import QRCode from 'qrcode';

/**
 * L'OUTIL GRATUIT « LIEN, QR CODE ET BULLE WHATSAPP » (2026-12-15, /outils/lien-whatsapp/). Le script de la page encode
 * lui-même le QR code, sans dépendance : un QR code faux s'imprime sur des flyers et ne s'ouvre jamais. Il est donc
 * comparé, module par module, à la bibliothèque `qrcode` du dépôt, sur toutes les versions (1 à 40), à masque égal
 * (les deux bibliothèques ne notent pas les masques pareil, et tout masque est valide).
 */
type Outils = {
  qrMatrice(texte: string, masque?: number, niveau?: 'L' | 'M' | 'Q' | 'H'): { version: number; niveau: string; masque: number; modules: boolean[][] };
  qrSvg(modules: boolean[][], options?: { couleur?: string; logo?: { trace?: string; fond?: string; image?: string } | null }): string;
  contrasteSurBlanc(hex: string): number;
  numeroInternational(saisie: string, indicatif?: string): string | null;
  PAYS: [string, string][];
  paysParDefaut(langues: readonly string[], languePage: string): string;
  lienWhatsApp(numero: string, message?: string): string;
  codeBulle(lien: string, libelle: string, icone: string, mention: { lien: string; texte: string }): string;
  numeroAffiche(chiffres: string): string;
  miseEnForme(texte: string): string;
};
const module_ = { exports: {} as Outils };
runInNewContext(readFileSync(new URL('../site/outils/lien-whatsapp.js', import.meta.url), 'utf8'), { module: module_, TextEncoder });
const outils = module_.exports;

const textes = [
  'a',
  'https://wa.me/33612345678',
  `https://wa.me/33612345678?text=${encodeURIComponent('Bonjour, je voudrais un devis pour mon déménagement à Lyon 🚚')}`,
  // Des pas plus petits que l'écart de capacité entre deux versions voisines (12 octets au moins jusqu'à la 10, 36 au-delà),
  // pour que chaque version passe : le test compte les quarante.
  ...Array.from({ length: 22 }, (_, i) => 'x'.repeat(1 + i * 11)),
  ...Array.from({ length: 70 }, (_, i) => 'x'.repeat(241 + i * 30)),
  ...Array.from({ length: 12 }, (_, i) => 'é😀'.repeat(1 + i * 32)),
];

describe('le QR code de l’outil', () => {
  // Les quatre niveaux de correction (2026-12-15) : M par défaut, H quand un logo cache le centre du QR code.
  it.each(['L', 'M', 'Q', 'H'] as const)('vaut celui de la bibliothèque qrcode, module par module, de la version 1 à la 40, en correction %s', (niveau) => {
    const versions = new Set<number>();
    // Le masque est imposé, tour à tour, pour que les huit passent ; le choix automatique a son propre cas, plus bas.
    // La capacité d'une version dépend du niveau : pour chacune des quarante, le texte le plus court qui la demande
    // (cherché par dichotomie), plus les textes accentués et les emoji qui passent à ce niveau.
    const version = (n: number): number => { try { return outils.qrMatrice('x'.repeat(n), 0, niveau).version; } catch { return 41; } };
    const parVersion: string[] = [];
    for (let v = 1, bas = 1; v <= 40; v++) {
      let haut = 3000;
      while (bas < haut) { const mil = (bas + haut) >> 1; if (version(mil) >= v) haut = mil; else bas = mil + 1; }
      parVersion.push('x'.repeat(bas));
    }
    const portes = [...parVersion, ...textes.slice(0, 3), ...textes.slice(-12)].filter((t) => { try { outils.qrMatrice(t, 0, niveau); return true; } catch { return false; } });
    portes.forEach((t, i) => {
      const mien = outils.qrMatrice(t, i % 8, niveau);
      expect(mien.niveau).toBe(niveau);
      const ref = QRCode.create([{ data: Buffer.from(t, 'utf8'), mode: 'byte' }], { errorCorrectionLevel: niveau, maskPattern: mien.masque as QRCode.QRCodeMaskPattern });
      expect(mien.version, t.slice(0, 30)).toBe(ref.version);
      const n = ref.modules.size;
      // Comparées en texte (une ligne de 0 et de 1 par rangée) : un toEqual sur des tableaux imbriqués coûte des secondes.
      const attendu = Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => (ref.modules.data[y * n + x] ? 1 : 0)).join('')).join('\n');
      expect(mien.modules.map((l) => l.map((c) => (c ? 1 : 0)).join('')).join('\n'), `${t.length} caractères`).toBe(attendu);
      versions.add(mien.version);
    });
    expect(versions.size).toBe(40);
  });

  it('refuse un niveau de correction inconnu', () => {
    expect(() => outils.qrMatrice('a', 0, 'X' as 'L')).toThrow();
  });

  it('choisit lui-même un masque, et le QR code reste celui de la bibliothèque', () => {
    for (const t of textes.slice(0, 12)) {
      const mien = outils.qrMatrice(t);
      expect(mien.masque).toBeGreaterThanOrEqual(0);
      expect(mien.masque).toBeLessThan(8);
      expect(outils.qrMatrice(t, mien.masque).modules).toEqual(mien.modules);
    }
  });

  it('refuse un texte trop long plutôt que de rendre un QR code tronqué', () => {
    expect(() => outils.qrMatrice('x'.repeat(2332))).toThrow();
  });

  it('se dessine avec sa marge blanche de quatre modules', () => {
    const svg = outils.qrSvg(outils.qrMatrice('a').modules);
    expect(svg).toContain('viewBox="0 0 29 29"');
  });

  /**
   * LA COULEUR ET LE LOGO (2026-12-15). Le logo cache le centre : aucun module n'y est dessiné, et c'est la correction H
   * qui rend ces mots. Ce que la page passe (couleur, tracé, image choisie par le visiteur) n'entre dans le SVG que s'il
   * a la forme attendue.
   */
  const modulesDessines = (svg: string) => [...svg.matchAll(/M(\d+),(\d+)h1v1h-1z/g)].map((m) => [Number(m[1]) - 4, Number(m[2]) - 4] as const);
  const matrice = outils.qrMatrice('https://wa.me/33612345678', 0, 'H').modules;
  const t = matrice.length;

  it('teint les modules de la couleur choisie, et ignore une couleur d’une autre forme', () => {
    expect(outils.qrSvg(matrice, { couleur: '#1a2b3c' })).toContain('<path fill="#1a2b3c" d="M');
    expect(outils.qrSvg(matrice, { couleur: 'red" onload="x' })).toContain('<path fill="#000" d="M');
  });

  it('laisse le centre vide sous le logo, et dessine tout le reste', () => {
    const tous = modulesDessines(outils.qrSvg(matrice));
    const avecLogo = modulesDessines(outils.qrSvg(matrice, { logo: { trace: 'M0,0L256,256Z', fond: '#25D366' } }));
    const centre = (t - 1) / 2;
    expect(avecLogo.some(([x, y]) => x === centre && y === centre)).toBe(false);
    expect(avecLogo.length).toBeLessThan(tous.length);
    // Rien d'autre ne manque que le carré du centre, et il reste petit devant ce que H récupère (30 % des mots).
    const manquants = tous.filter(([x, y]) => !avecLogo.some(([a, b]) => a === x && b === y));
    for (const [x, y] of manquants) expect(Math.max(Math.abs(x - centre), Math.abs(y - centre)), `${x},${y}`).toBeLessThanOrEqual(Math.ceil(t * 0.15));
    expect(manquants.length / tous.length).toBeLessThan(0.1);
  });

  it('pose le symbole sur son disque, ou l’image du visiteur', () => {
    expect(outils.qrSvg(matrice, { logo: { trace: 'M0,0L256,256Z', fond: '#25D366' } })).toMatch(/<circle [^>]*fill="#25D366"\/><svg [^>]*viewBox="0 0 256 256"><path fill="#fff" d="M0,0L256,256Z"\/><\/svg><\/svg>$/);
    expect(outils.qrSvg(matrice, { logo: { image: 'data:image/png;base64,iVBORw0KGgo=' } })).toContain('href="data:image/png;base64,iVBORw0KGgo="/>');
  });

  it.each([
    'javascript:alert(1)',
    'https://exemple.fr/logo.png',
    'data:text/html;base64,PHNjcmlwdD4=',
    'data:image/png;base64,AAA" onload="alert(1)',
  ])('refuse « %s » comme image : le QR code sort sans logo', (image) => {
    const svg = outils.qrSvg(matrice, { logo: { image } });
    expect(svg).not.toContain('<image');
    expect(modulesDessines(svg)).toHaveLength(modulesDessines(outils.qrSvg(matrice)).length);
  });

  it('refuse un tracé qui ne serait pas un tracé', () => {
    expect(outils.qrSvg(matrice, { logo: { trace: 'M0,0"/><script>' } })).not.toContain('<circle');
  });

  it.each([['#000000', 21], ['#ffffff', 1]])('le contraste de %s sur blanc vaut %d', (c, n) => expect(outils.contrasteSurBlanc(c)).toBeCloseTo(n, 1));
  it('le vert de WhatsApp est trop clair pour des modules, un bleu nuit passe', () => {
    expect(outils.contrasteSurBlanc('#25D366')).toBeLessThan(4);
    expect(outils.contrasteSurBlanc('#010630')).toBeGreaterThan(4);
  });
});

describe('le numéro et le lien', () => {
  it.each([
    ['+33 6 12 34 56 78', '33612345678'],
    ['0033 6 12 34 56 78', '33612345678'],
    ['06 12 34 56 78', '33612345678'],
    ['+1 (415) 555-0100', '14155550100'],
    ['+212 6 12 34 56 78', '212612345678'],
  ])('%s se lit %s', (saisie, attendu) => expect(outils.numeroInternational(saisie)).toBe(attendu));

  it.each(['', '12', 'bonjour', '+0 6 12 34 56 78', '+33 6 12 34 56 78 90 12 34'])('« %s » n’est pas un numéro', (s) =>
    expect(outils.numeroInternational(s)).toBeNull());

  // Le sélecteur d'indicatif (2026-12-15) : l'indicatif du pays choisi se pose devant un numéro national.
  it.each([
    ['612345678', '33', '33612345678'],
    ['07911 123456', '44', '447911123456'],
    ['0151 12345678', '49', '4915112345678'],
    ['(415) 555-0100', '1', '14155550100'],
    // L'Italie garde son zéro, et un mobile en 39… reste national s'il est court.
    ['06 1234 5678', '39', '390612345678'],
    ['391 234 5678', '39', '393912345678'],
    // Un numéro qui porte déjà son indicatif, avec ou sans +, ne prend pas celui du pays choisi.
    ['+33 6 12 34 56 78', '44', '33612345678'],
    ['0033 6 12 34 56 78', '1', '33612345678'],
    ['33612345678', '33', '33612345678'],
    ['447911123456', '44', '447911123456'],
    // Le Brésil (pilote portugais, 2026-12-16) : un numéro national y fait 10 ou 11 chiffres, et l'indicatif régional
    // (DDD) 55 existe. « (55) 99123-4567 » commence par 55 et compte 9 chiffres après : il reste national.
    ['(55) 99123-4567', '55', '5555991234567'],
    ['(55) 3222-1234', '55', '555532221234'],
    ['(11) 91234-5678', '55', '5511912345678'],
    ['5511912345678', '55', '5511912345678'],
    ['555532221234', '55', '555532221234'],
  ])('%s avec +%s se lit %s', (saisie, indicatif, attendu) => expect(outils.numeroInternational(saisie, indicatif)).toBe(attendu));

  it('chaque pays du sélecteur a un code ISO unique et un indicatif de un à trois chiffres', () => {
    const iso = outils.PAYS.map((p) => p[0]);
    expect(new Set(iso).size).toBe(iso.length);
    for (const [i, c] of outils.PAYS) { expect(i).toMatch(/^[A-Z]{2}$/); expect(c).toMatch(/^[1-9]\d{0,2}$/); }
    expect(outils.PAYS[0]).toEqual(['FR', '33']);
  });

  it.each([
    [['fr-BE', 'fr'], 'fr', 'BE'],
    [['en-US'], 'en', 'US'],
    [['fr'], 'fr', 'FR'],
    [['en'], 'en', 'GB'],
    [['xx-ZZ', 'de-CH'], 'fr', 'CH'],
    [[], 'fr', 'FR'],
    [['es'], 'es', 'ES'],
    [['tr'], 'tr', 'TR'],
    [[], 'pt-BR', 'BR'],
  ])('les langues %j sur une page %s proposent %s', (langues, page, pays) => expect(outils.paysParDefaut(langues, page)).toBe(pays));

  // Les drapeaux (2026-12-16) : ceux de flag-icons (MIT), un par pays de la liste, servis par la vitrine elle-même.
  it('chaque pays a son drapeau, et aucun drapeau n’embarque de script ni d’adresse extérieure', () => {
    for (const [iso] of outils.PAYS) {
      const svg = readFileSync(new URL(`../site/img/drapeaux/${iso.toLowerCase()}.svg`, import.meta.url), 'utf8');
      expect(svg, iso).toMatch(/^<svg[\s>]/);
      expect(svg, iso).not.toMatch(/<script|<foreignObject|\son[a-z]+=|href="(?!#)|url\((?!#)/i);
    }
  });

  it('le message part encodé, et un message vide ne laisse pas de paramètre', () => {
    expect(outils.lienWhatsApp('33612345678', 'Bonjour & merci ?')).toBe('https://wa.me/33612345678?text=Bonjour%20%26%20merci%20%3F');
    expect(outils.lienWhatsApp('33612345678', '   ')).toBe('https://wa.me/33612345678');
  });

  const mention = { lien: 'https://app.messagingme.fr/outils/lien-whatsapp/?utm_source=bulle-whatsapp&utm_medium=referral', texte: 'Propulsé par Messaging Me' };

  it('la bulle échappe ce qu’elle reçoit : un libellé ou une mention ne cassent pas le code', () => {
    const code = outils.codeBulle('https://wa.me/1?text=a%22b', 'Écrivez-nous "ici" <b>', 'M0,0Z', { lien: mention.lien, texte: 'A <b> & B' });
    expect(code).toContain('aria-label="Écrivez-nous &quot;ici&quot; &lt;b>"');
    expect(code).toContain('>A &lt;b> &amp; B</a>');
    expect(code).not.toContain('<script');
  });

  it('la bulle porte l’icône choisie et la mention « Propulsé par Messaging Me », qui mène à l’outil', () => {
    const code = outils.codeBulle('https://wa.me/33612345678', 'Nous écrire sur WhatsApp', 'M10,10L20,20Z', mention);
    expect(code).toContain('<path d="M10,10L20,20Z"/>');
    expect(code).toContain('<a href="https://app.messagingme.fr/outils/lien-whatsapp/?utm_source=bulle-whatsapp&amp;utm_medium=referral"');
    expect(code).toMatch(/>Propulsé par Messaging Me<\/a><\/div>$/);
  });
});

/**
 * L'APERÇU DU TÉLÉPHONE (2026-12-15) montre le message comme WhatsApp l'affichera. Il est posé en `innerHTML` : le texte
 * du visiteur doit en sortir échappé, et seules les quatre mises en forme de WhatsApp deviennent des balises.
 */
describe('l’aperçu du téléphone', () => {
  it.each([
    ['33612345678', '+33 6 12 34 56 78'],
    ['14155550100', '+14155550100'],
  ])('%s s’affiche %s', (chiffres, attendu) => expect(outils.numeroAffiche(chiffres)).toBe(attendu));

  it.each([
    ['*Bonjour* _vous_ ~prix~', '<b>Bonjour</b> <i>vous</i> <s>prix</s>'],
    ['Code : ```*A12*```', 'Code : <code>*A12*</code>'],
    ['*_les deux_*', '<b><i>les deux</i></b>'],
    ['(*entre parenthèses*).', '(<b>entre parenthèses</b>).'],
    ['à _Lyon_🚚', 'à <i>Lyon</i>🚚'],
    ['2*3*4 et snake_case_ici', '2*3*4 et snake_case_ici'],
    ['* pas gras *', '* pas gras *'],
    ['ligne 1\nligne 2', 'ligne 1<br>ligne 2'],
  ])('« %s »', (texte, attendu) => expect(outils.miseEnForme(texte)).toBe(attendu));

  it('échappe le texte avant toute balise : le visiteur ne peut pas écrire de HTML', () => {
    const html = outils.miseEnForme('<img src=x onerror=alert(1)> *<b>* ```<script>```');
    expect(html).not.toMatch(/<(img|script)/);
    expect(html).toBe('&lt;img src=x onerror=alert(1)> <b>&lt;b></b> <code>&lt;script></code>');
  });
});

/**
 * LA PAGE DONNE AU SCRIPT CE QU'IL LIT : une icône par choix (`#oi-<valeur>`, son tracé), la mention et sa cible, dans
 * les deux langues. Une valeur sans symbole rendrait une bulle sans icône, en silence.
 */
describe('la page de l’outil', () => {
  for (const [page, cible] of [
    ['../site/outils/lien-whatsapp/index.html', 'https://app.messagingme.fr/outils/lien-whatsapp/?'],
    ['../site/en/tools/whatsapp-link/index.html', 'https://app.messagingme.fr/en/tools/whatsapp-link/?'],
    // Une page par recherche (2026-12-15) : le même outil, la mention de la bulle mène à la page qui l'a donnée.
    ['../site/outils/qr-code-whatsapp/index.html', 'https://app.messagingme.fr/outils/qr-code-whatsapp/?'],
    ['../site/en/tools/whatsapp-qr-code/index.html', 'https://app.messagingme.fr/en/tools/whatsapp-qr-code/?'],
    ['../site/outils/widget-whatsapp/index.html', 'https://app.messagingme.fr/outils/widget-whatsapp/?'],
    ['../site/en/tools/whatsapp-widget/index.html', 'https://app.messagingme.fr/en/tools/whatsapp-widget/?'],
  ] as const) {
    it(page.split('/site/')[1]!, () => {
      const html = readFileSync(new URL(page, import.meta.url), 'utf8');
      const valeurs = [...html.matchAll(/name="o-icone" value="([a-z]+)"/g)].map((m) => m[1]!);
      expect(valeurs.length).toBeGreaterThanOrEqual(4);
      for (const v of valeurs) expect(html, v).toMatch(new RegExp(`<symbol id="oi-${v}" viewBox="0 0 256 256"><path d="M[^"]+"/></symbol>`));
      expect(html.match(/name="o-icone"[^>]* checked/g)).toHaveLength(1);
      const lien = /data-o="mention" href="([^"]+)"[^>]*>([^<]+)</.exec(html);
      expect(lien?.[1]).toContain(cible);
      expect(lien?.[2]).toMatch(/Messaging Me$/);
      // La barre pose les quatre marqueurs de WhatsApp, et l'aperçu a ses deux sorties.
      expect([...html.matchAll(/data-format="([^"]+)"/g)].map((m) => m[1])).toEqual(['*', '_', '~', '```']);
      expect(html).toMatch(/<button type="button" id="o-indicatif" data-o="indicatif" data-pays="FR" aria-haspopup="listbox"[^>]*><img src="\/img\/drapeaux\/fr.svg"/);
      expect(html).toMatch(/<ul id="o-indicatif-liste" class="outil-pays-liste" role="listbox"[^>]*data-o="indicatif-liste" hidden><\/ul>/);
      for (const o of ['tel-numero', 'tel-message', 'qr-couleur', 'qr-fichier', 'qr-fichier-bloc', 'qr-note-logo', 'qr-alerte', 'qr-fichier-erreur']) expect(html).toContain(`data-o="${o}"`);
      // Le logo WhatsApp du centre lit le symbole de la bulle : il doit être dans la page.
      expect([...html.matchAll(/name="o-logo" value="([a-z]*)"/g)].map((m) => m[1])).toEqual(['', 'whatsapp', 'image']);
      expect(html).toContain('<symbol id="oi-whatsapp"');
    });
  }
});
