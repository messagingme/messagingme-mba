import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { DEVISES, TARIFS_HT, deviseDuPays, prixLisible, type Devise } from '../web/lib/partage/devises';
import { LANGUES_DU_SITE, regles, table, type LangueDuSite, type Regle } from '../scripts/vitrine/prix';
import { jumelleEn } from '../scripts/vitrine/langues-traduites';
import { SITE, lire, pagesHtml } from './vitrine-lecture';

/**
 * LES PRIX DU SITE DANS LA MONNAIE DU VISITEUR (plan 2026-12-25-prix-par-devise.md, tâche 9) : les tables et les règles de Vercel
 * valent la grille du code, et le bloc de `site/site.js`, exécuté sur les vraies pages, change nos prix et rien d'autre.
 */

/** Un arbre juste assez vrai pour le bloc : des balises, des textes, et leurs voisins. */
type Noeud = { attributs?: string; enfants: Noeud[]; data?: string; parent?: Noeud };
const VIDES = new Set(['br', 'wbr', 'img', 'input', 'meta', 'link', 'source', 'hr', 'use', 'path', 'circle', 'rect', 'line']);
function arbre(html: string): Noeud {
  const racine: Noeud = { enfants: [] };
  let ici = racine;
  const corps = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>') + 7).replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1>/g, '');
  for (const [, ferme, nom, attributs, seule, brut] of corps.matchAll(/<(\/?)([\w-]+)((?:"[^"]*"|[^">])*?)(\/?)>|([^<]+)/g)) {
    if (brut !== undefined) ici.enfants.push({ data: brut.replace(/&nbsp;/g, '\u00a0'), enfants: [], parent: ici });
    else if (ferme) ici = VIDES.has(nom!) ? ici : ici.parent!;
    else {
      const n: Noeud = { attributs: attributs!, enfants: [], parent: ici };
      ici.enfants.push(n);
      if (!seule && !VIDES.has(nom!)) ici = n;
    }
  }
  expect(ici === racine, 'page mal fermée').toBe(true);
  return racine;
}
const tous = (n: Noeud, vus: Noeud[] = []): Noeud[] => { for (const e of n.enfants) { vus.push(e); tous(e, vus); } return vus; };
const textes = (n: Noeud): Noeud[] => tous(n).filter((x) => x.data !== undefined);
const texteDe = (n: Noeud): string => textes(n).map((x) => x.data).join('');

/** Joue le bloc de `site.js` sur une page, avec la table qu'aurait servie Vercel ; rend l'arbre changé et l'adresse demandée. */
async function jouer(html: string, tables: unknown, recherche = ''): Promise<{ page: Noeud; demande: string | null }> {
  const js = lire('site.js');
  const debut = js.indexOf('// Les prix dans la monnaie du visiteur');
  const fin = js.indexOf('// Les cookies de la vitrine');
  expect(debut > 0 && fin > debut, 'le bloc des prix de site.js').toBe(true);
  const page = arbre(html);
  const enveloppe = (n: Noeud) => ({
    n,
    get textContent() { return texteDe(n); },
    set textContent(t: string) { n.enfants = [{ data: t, enfants: [], parent: n }]; },
    get previousSibling() { return n.parent!.enfants[n.parent!.enfants.indexOf(n) - 1] ?? null; },
    get nextSibling() { return n.parent!.enfants[n.parent!.enfants.indexOf(n) + 1] ?? null; },
  });
  const chercher = (selecteur: string) => {
    const tests = selecteur.split(',').map((s) => (s === '[data-prix]' ? /\sdata-prix(?=[\s=]|$)/ : new RegExp(`\\sdata-offre="[^"]*${/\*="([^"]+)"/.exec(s)![1]!.replace('.', '\\.')}`)));
    return tous(page).filter((n) => n.attributs !== undefined && tests.some((t) => t.test(n.attributs!))).map(enveloppe);
  };
  let demande: string | null = null;
  const fetch = (u: string) => { demande = u; return Promise.resolve({ ok: true, json: () => Promise.resolve(tables) }); };
  runInNewContext(js.slice(debut, fin), {
    window: { fetch, location: { search: recherche } }, fetch, NodeFilter: { SHOW_TEXT: 4 },
    document: {
      documentElement: { lang: /<html lang="([^"]+)"/.exec(html)![1] },
      querySelector: (s: string) => chercher(s)[0] ?? null,
      querySelectorAll: chercher,
      createTreeWalker: (z: { n: Noeud }) => { const f = textes(z.n); return { nextNode: () => f.shift() ?? null }; },
    },
  });
  await new Promise((r) => setTimeout(r, 0));
  return { page, demande };
}

/** La devise que `vercel.json` sert à ce pays : la première règle dont les conditions tiennent. */
function servie(rewrites: Regle[], pays: string | null): string {
  const tient = (r: Regle) => (r.missing ?? []).every(() => pays === null)
    && (r.has ?? []).every((c) => pays !== null && new RegExp(`^${c.value}$`).test(pays));
  return rewrites.filter((r) => r.source === '/prix.json').find(tient)!.destination;
}

const AILLEURS = DEVISES.filter((d) => d !== 'eur');
const MONTANT = /€\d[\d.,]*|\d[\d.,\s]*\s€/g;
const PAGES_DE_PRIX = pagesHtml().filter((p) => /\sdata-prix(?=[\s>])|data-offre="[\w-]+\.(prix|siege|pack-contacts)-/.test(lire(p)));

describe('les tables et les règles de Vercel', () => {
  it('🔴 sont celles que `npm run vitrine:prix` écrit depuis la grille du code', () => {
    for (const d of DEVISES) expect(JSON.parse(lire(`prix/${d}.json`)), d).toEqual(table(d));
    const { rewrites } = JSON.parse(lire('vercel.json')) as { rewrites: Regle[] };
    expect(rewrites.filter((r) => r.source === '/prix.json')).toEqual(regles());
  });

  it('🔴 chaque pays reçoit la devise que la console et Stripe lui proposent ; sans pays, l’euro', () => {
    const { rewrites } = JSON.parse(lire('vercel.json')) as { rewrites: Regle[] };
    expect(servie(rewrites, null)).toBe('/prix/eur.json');
    const lettres = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
    for (const p of lettres.flatMap((a) => lettres.map((b) => a + b))) expect(servie(rewrites, p), p).toBe(`/prix/${deviseDuPays(p)}.json`);
    // Vercel sert un fichier avant toute règle : un `prix.json` posé là donnerait la même monnaie à tous.
    expect(existsSync(join(SITE, 'prix.json'))).toBe(false);
  });

  it('🔴 un robot n’a pas la table : il lit les pages en euros, comme leurs données structurées', () => {
    expect(lire('robots.txt')).toMatch(/^Disallow: \/prix\.json\nDisallow: \/prix\/$/m);
  });
});

describe('le bloc des prix de site.js, sur les vraies pages', () => {
  it('les pages de prix sont là, dans chaque langue du site', () => {
    for (const fr of ['/', '/tarifs/', '/demarrer/', '/buildwithyourai/', '/solutions/shopify/', '/solutions/saas-et-app-builders/']) {
      for (const l of LANGUES_DU_SITE) expect(PAGES_DE_PRIX, `${l} ${fr}`).toContain(`${jumelleEn(l, fr)!.slice(1)}index.html`);
    }
  });

  it.each(LANGUES_DU_SITE.map((l) => [`${jumelleEn(l, '/tarifs/')!.slice(1)}index.html`, l] as const))('🔴 %s : les cartes disent la grille de chaque devise', async (fichier, langue) => {
    for (const d of AILLEURS) {
      const { page } = await jouer(lire(fichier), table(d));
      const cartes = tous(page).filter((n) => /class="tarif-prix"/.test(n.attributs ?? '')).map(texteDe);
      const t = TARIFS_HT[d];
      const p = (c: number) => prixLisible(c, d, langue);
      const attendus = [[p(0)], [p(t.solo.mois), p(t.solo.an)], [p(t.pro.mois), p(t.pro.an)], [p(t.business.mois)], []];
      expect(cartes).toHaveLength(attendus.length);
      attendus.forEach((prix, i) => prix.forEach((x) => expect(cartes[i], `${d} ${i}`).toContain(x)));
      const tout = texteDe(page);
      for (const x of [t.siege.mois, t.packContacts.mois, t.numero.mois, t.ligneCredit.mois, t.siegeBusiness.mois]) expect(tout, `${d} ${x}`).toContain(p(x));
      // Les crédits offerts sont tenus en euros : ils ne bougent pas.
      expect([...tout.matchAll(MONTANT)].map((m) => m[0].replace(/[^\d]/g, ''))).toEqual(['1', '10']);
    }
  });

  it('🔴 sur chaque page, aucun prix à nous ne reste en euros, et aucun symbole ne reste seul', async () => {
    const lira = table('try');
    for (const fichier of PAGES_DE_PRIX) {
      const html = lire(fichier);
      const langue = /<html lang="(\w\w)/.exec(html)![1] as LangueDuSite;
      const { page } = await jouer(html, lira);
      const zones = tous(page).filter((n) => /\sdata-prix(?=[\s=]|$)/.test(n.attributs ?? ''));
      for (const z of zones) for (const [m] of texteDe(z).matchAll(MONTANT)) expect(Object.keys(lira[langue]!), `${fichier} : ${m}`).not.toContain(m.replace(/[€\s]|[.,]$/g, ''));
      // Un chiffre marqué que le bloc n'a pas reconnu (« 3,50 » sur une page anglaise) resterait en euros sans bruit.
      for (const c of tous(page).filter((n) => /data-offre="[\w-]+\.(prix|siege|pack-contacts)-/.test(n.attributs ?? ''))) expect(texteDe(c), `${fichier} ${c.attributs}`).toContain('₺');
      expect(texteDe(page), fichier).not.toMatch(/₺\s?[\d.,\s]*\d\s?€|€\s?₺|₺\s?€/);
    }
  });

  it('🔴 dans une zone marquée, « 10 € » est toujours le prix d’un utilisateur du Business, jamais un crédit offert', () => {
    for (const fichier of PAGES_DE_PRIX) {
      for (const z of tous(arbre(lire(fichier))).filter((n) => /\sdata-prix(?=[\s=]|$)/.test(n.attributs ?? ''))) {
        for (const m of texteDe(z).matchAll(/.{0,80}(?:€10(?![\d.,]*\d)|(?<![\d.,])10\s€).{0,30}/g)) expect(m[0], fichier).toMatch(/utilisateur|user|usuário|usuario|Benutzer|utent[ei]|pengguna/i);
      }
    }
  });

  it('en euros, ou sans réponse, la page ne change pas ; `?devise=` choisit la table', async () => {
    const html = lire('tarifs/index.html');
    expect(texteDe((await jouer(html, table('eur'))).page)).toBe(texteDe(arbre(html)));
    expect((await jouer(html, {})).demande).toBe('/prix.json');
    expect((await jouer(html, {}, '?utm_source=x&devise=try')).demande).toBe('/prix/try.json');
    expect((await jouer(html, {}, '?devise=../secret')).demande).toBe('/prix.json');
    expect((await jouer(lire('contact/index.html'), {})).demande).toBeNull();
  });

  it('🔴 un montant plus long n’est jamais coupé : « €10,000 » et « 10 000 € » restent tels quels', async () => {
    const page = (langue: string, t: string) => `<html lang="${langue}"><body><p data-prix>${t}</p></body>`;
    const d: Devise = 'usd';
    expect(texteDe((await jouer(page('en', '€10,000, €1.55, €15.'), table(d))).page)).toBe('€10,000, €1.55, $19.');
    expect(texteDe((await jouer(page('fr', '10 000 €, 1,15 €, en 2026, 15 €.'), table(d))).page)).toBe(`10 000 €, 1,15 €, en 2026, ${prixLisible(1900, d, 'fr')}.`);
  });
});
