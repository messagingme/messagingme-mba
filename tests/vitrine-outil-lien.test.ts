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
  qrMatrice(texte: string, masque?: number): { version: number; masque: number; modules: boolean[][] };
  qrSvg(modules: boolean[][]): string;
  numeroInternational(saisie: string): string | null;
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
  it('vaut celui de la bibliothèque qrcode, module par module, de la version 1 à la 40', () => {
    const versions = new Set<number>();
    // Le masque est imposé, tour à tour, pour que les huit passent ; le choix automatique a son propre cas, plus bas.
    textes.forEach((t, i) => {
      const mien = outils.qrMatrice(t, i % 8);
      const ref = QRCode.create([{ data: Buffer.from(t, 'utf8'), mode: 'byte' }], { errorCorrectionLevel: 'M', maskPattern: mien.masque as QRCode.QRCodeMaskPattern });
      expect(mien.version, t.slice(0, 30)).toBe(ref.version);
      const n = ref.modules.size;
      // Comparées en texte (une ligne de 0 et de 1 par rangée) : un toEqual sur des tableaux imbriqués coûte des secondes.
      const attendu = Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => (ref.modules.data[y * n + x] ? 1 : 0)).join('')).join('\n');
      expect(mien.modules.map((l) => l.map((c) => (c ? 1 : 0)).join('')).join('\n'), `${t.length} caractères`).toBe(attendu);
      versions.add(mien.version);
    });
    expect(versions.size).toBe(40);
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
      for (const o of ['tel-numero', 'tel-message']) expect(html).toContain(`data-o="${o}"`);
    });
  }
});
