import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { pageTraduite } from '../scripts/vitrine/anglais';
import { morceauxTraduits } from '../scripts/vitrine/entete';
import { traduireFragments, type EntreeDe } from '../scripts/vitrine/fragments';
import { JUMELLES } from '../scripts/vitrine/jumelles-en';
import { CLES_TRADUITES, LANGUES, TRADUITES, type LangueTraduite } from '../scripts/vitrine/langues-traduites';
import type { LangueDuSite } from '../scripts/vitrine/prix';
import { lire } from './vitrine-lecture';

/**
 * LE GÉNÉRATEUR DES LANGUES (plan 2026-12-29-vitrine-neuf-langues.md, lot 2). Les pages en ligne prouvent le moteur sur
 * l'anglais et le portugais ; ici, ce qu'elles ne montrent pas : une langue sans gabarit d'en-tête, comme toutes celles à
 * venir, et ce qu'une langue doit apporter pour être ouverte.
 */

type Es = EntreeDe<'es'>;
const ENTREES: Es[] = [
  { fr: 'Tarifs', es: 'Precios' },
  { fr: 'Se connecter', es: 'Iniciar sesión' },
  { fr: 'Salesforce', es: 'Salesforce ES' },
  { fr: 'Retour sur messagingme.fr', es: 'Volver a messagingme.fr' },
  { fr: 'Site institutionnel', es: 'Sitio corporativo' },
  { contexte: 'aria-label="Langue du site : Français"', es: 'aria-label="Idioma del sitio: Español"' },
];
/** L'espagnol comme si `/tarifs/` était sa seule page traduite. Les types ne connaissent que les langues ouvertes. */
const ESPAGNOL = {
  cle: 'es', nom: 'Español', hreflang: 'es', drapeau: '<svg/>', dictionnaires: 'espagnol', jumelles: { '/tarifs/': '/es/precios/' }, repli: JUMELLES,
  lang: 'es', locale: 'es_ES', inLanguage: 'es', francais: /[èùîûœ]|\b(?:vous|votre|avec|pour)\b/i,
} as unknown as LangueTraduite<'pt'>;
const entrees = ENTREES as unknown as EntreeDe<'pt'>[];

describe('une langue sans gabarit d’en-tête', () => {
  const { morceaux: { entete, pied, retour }, servies, restes } = morceauxTraduits(ESPAGNOL, entrees);

  it('reçoit le menu français passé par ses dictionnaires, lignes générées comprises', () => {
    expect(entete).toContain('>Precios</a>');
    expect(entete).toContain('Iniciar sesión</a>');
    expect(entete).toContain('<strong>Salesforce ES</strong>');
    expect(entete).toContain('aria-label="Idioma del sitio: Español"');
    expect(servies.size).toBe(ENTREES.length);
  });

  it('🔴 mène à ses pages, à défaut aux anglaises, jamais à une française, et ouvre la console dans sa langue', () => {
    expect(entete).toContain('href="/es/precios/"');
    expect(entete).toContain('href="/en/get-started/"');
    const internes = [...(entete + pied).matchAll(/(?:href|data-page)="(\/[^"]*)"/g)].map((m) => m[1]!);
    expect(internes.length).toBeGreaterThan(80);
    expect(internes.filter((a) => !/^\/(en|es)\//.test(a))).toEqual([]);
    for (const [, u] of (entete + pied).matchAll(/href="(https:\/\/console\.messagingme\.app[^"]*)"/g)) expect(u).toContain('lang=es');
    expect(retour).toContain('<a href="https://www.messagingme.fr/en/" hreflang="en">');
    expect(retour).toContain('Volver a messagingme.fr');
  });

  it('dit ce qui reste de français, dans l’en-tête et dans la ligne de retour, et garde ses repères', () => {
    expect(restes).toContain('Avec votre IA');
    expect(entete).toContain('{{page}}');
    expect(entete.match(/\{\{langues\}\}/g)).toHaveLength(2);
    const sansRetour = entrees.filter((e) => !('fr' in e) || e.fr !== 'Retour sur messagingme.fr');
    const sur = { ...ESPAGNOL, francais: /Retour sur/ } as typeof ESPAGNOL;
    expect(morceauxTraduits(sur, sansRetour).restes).toEqual(['Retour sur messagingme.fr']);
  });
});

describe('le remplacement des fragments', () => {
  const passer = (html: string, e: Es[]): { h: string; servies: number } => { const s = new Set<Es>(); return { h: traduireFragments(html, e, 'es', s), servies: s.size }; };

  it('un fragment vaut pour un nœud entier, aux blancs près, et la première entrée d’un même texte gagne', () => {
    const e: Es[] = [{ fr: 'Un mot', es: 'Una palabra' }, { fr: 'Un mot', es: 'autre' }, { fr: 'mot', es: 'palabra' }];
    expect(passer('<p>\n  Un\n  mot </p><p>Un mot de plus</p><i>mot</i>', e)).toEqual({ h: '<p>\n  Una palabra </p><p>Un mot de plus</p><i>palabra</i>', servies: 2 });
  });

  it('un fragment à balises passe avant ses morceaux', () => {
    const e: Es[] = [{ fr: 'Bonjour', es: 'MAL' }, { fr: 'Bonjour <b>vous</b>', es: 'Hola <b>usted</b>' }];
    expect(passer('<p>Bonjour <b>vous</b></p>', e)).toEqual({ h: '<p>Hola <b>usted</b></p>', servies: 1 });
  });

  it('🔴 le JSON-LD se traduit sauf `@type` ; un autre script, un style ou un commentaire, jamais', () => {
    const e: Es[] = [{ fr: 'Question', es: 'Pregunta' }];
    const ld = '<script type="application/ld+json">{"@type": "Question", "name": "Question"}</script>';
    expect(passer(ld, e).h).toBe(ld.replace('"name": "Question"', '"name": "Pregunta"'));
    const intacts = '<script>x = "Question"</script><style>a{content:"Question"}</style><!-- <p>Question</p> -->';
    expect(passer(intacts, e)).toEqual({ h: intacts, servies: 0 });
  });

  it('un `$` dans une traduction reste un `$`', () => expect(passer('<p>Prix</p>', [{ fr: 'Prix', es: '$& $1' }]).h).toBe('<p>$& $1</p>'));
});

describe('ce qu’une langue apporte pour être ouverte', () => {
  /** Les textes que `site.js` lit dans `window.MM_TEXTES` : ceux d'une langue d'après le portugais, dans `site/textes/`. */
  const phrases = (...cles: string[]) => Object.fromEntries(cles.map((c) => [c, 'string']));
  const DEMOS = [...lire('site.js').split('} : EN ? {')[1]!.split('} : {')[0]!.matchAll(/^ {4}'([\w-]+)':/gm)].map((m) => m[1]!);
  const FORME = {
    demos: phrases(...DEMOS), demoShopify: 'string', demo: 'string', aide: 'string', erreurs: phrases('champs', 'trop', 'envoi'),
    cookies: { ...phrases('texte', 'avis', 'politique', 'lien', 'refuser', 'accepter', 'personnaliser', 'enregistrer'), usages: [['mesure', 'string', 'string'], ['pub', 'string', 'string']] },
  };
  /** Les mêmes clés, chaque phrase remplacée par son type ; la clé d'un usage de cookies, qui n'est pas une phrase, reste. */
  const forme = (v: unknown): unknown => Array.isArray(v) ? v.map(forme) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, forme(x)]))
    : v === 'mesure' || v === 'pub' || v === '' ? v : typeof v;
  const SANS_FICHIER: readonly LangueDuSite[] = ['fr', 'en', 'pt'];

  it('la forme elle-même est lue : au moins les onze démos du premier jour', () => expect(DEMOS.length).toBeGreaterThanOrEqual(11));

  it('site.js ne lit de `MM_TEXTES` que ce que cette forme promet', () => {
    const js = lire('site.js');
    const lus = [...js.matchAll(/\bL\.(\w+)|MM_TEXTES\.(\w+)/g)].map((m) => m[1] ?? m[2]!);
    expect(new Set(lus)).toEqual(new Set(Object.keys(FORME)));
  });

  it('🔴 une page d’une langue à venir charge ses textes avant site.js ; l’anglais et le portugais, non', () => {
    const html = lire('tarifs/index.html').replace(/<table data-grille>[\s\S]*?<\/table>/, '');
    expect(pageTraduite(html, '/tarifs/', entrees, ESPAGNOL).html).toContain('<script src="/textes/es.js" defer></script>\n<script src="/site.js"');
    for (const p of ['en/pricing/index.html', 'pt/precos/index.html']) expect(lire(p)).not.toContain('/textes/');
  });

  it('🔴 chaque langue du site a son test, ses textes, et une balise dont les deux premières lettres sont sa clé (le cookie de la planète)', () => {
    for (const { cle, hreflang } of LANGUES) expect(hreflang.slice(0, 2)).toBe(cle);
    for (const cle of CLES_TRADUITES) {
      expect(readFileSync(new URL(`./vitrine-${TRADUITES[cle].dictionnaires}.test.ts`, import.meta.url), 'utf8'), cle).toContain(`verifierLangue('${cle}')`);
      if (SANS_FICHIER.includes(cle)) continue;
      const window: { MM_TEXTES?: Record<string, unknown> } = {};
      runInNewContext(lire(`textes/${cle}.js`), { window });
      expect(forme(window.MM_TEXTES), cle).toEqual(FORME);
      expect(window.MM_TEXTES!.demo, cle).toContain('{demo}');
      expect(window.MM_TEXTES!.aide, cle).toContain('{page}');
    }
  });
});
