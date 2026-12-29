import { writeFile } from 'node:fs/promises';
import type { Locator, Page } from '@playwright/test';
import { OFFRE_PRO } from './offre-demo';

/**
 * L'ESPACE DE DÉMONSTRATION DES CAPTURES DU CENTRE D'AIDE (tâche 8 du plan du centre d'aide). Une marque INVENTÉE
 * (« Votre marque », la collection d'automne, le code AUTOMNE20), des contacts inventés, des numéros de la plage
 * réservée à la fiction : aucune donnée d'un client n'apparaît jamais dans une capture. Les réponses de l'API sont
 * simulées ; la console, elle, est la vraie.
 */

export type Locale = 'fr' | 'en';

export const SESSION_DEMO = { token: 'demo', email: 'lea@votre-marque.test', role: 'admin', tenantId: 't-demo' };

/** Les prix, l'essai et la grille de la démo : dans un module sans import, que le test de la racine lit. */
export { OFFRE_PRO, PRIX_DEMO } from './offre-demo';

/** Le modèle de la collection d'automne, avec son visuel : celui des films de la vitrine. */
export const MODELE_AUTOMNE = {
  id: 'tpl-automne', name: 'collection_automne', status: 'APPROVED', category: 'MARKETING', language: 'fr',
  body: 'Bonjour {{1}} 🍂 La collection d’automne est arrivée : -20 % avec le code AUTOMNE20.',
  headerFormat: 'IMAGE', headerMediaUrl: '/demo/automne.jpg', footer: 'Répondez STOP pour ne plus recevoir nos offres', isCarousel: false,
  buttons: [{ type: 'URL', text: 'Voir la collection', url: 'https://votre-marque.test/automne' }],
};
export const MODELE_SUIVI = {
  id: 'tpl-suivi', name: 'suivi_commande', status: 'APPROVED', category: 'UTILITY', language: 'fr',
  body: 'Bonjour {{1}}, votre commande {{2}} est en route. Livraison prévue demain.', headerFormat: null, isCarousel: false,
  buttons: [{ type: 'URL', text: 'Suivre ma commande', url: 'https://votre-marque.test/suivi' }],
};

export const TAGS_DEMO = [
  { tag: 'clientes-fideles', count: 186 }, { tag: 'newsletter', count: 412 }, { tag: 'boutique-lyon', count: 94 },
];
export const CHAMPS_DEMO = [
  { key: 'ville', label: 'Ville', type: 'text' }, { key: 'taille', label: 'Taille', type: 'text' },
];
/** Des numéros de la plage réservée à la fiction (+33 6 39 98 xx xx), jamais attribuée. */
const contact = (n: number, nom: string, prenom: string, tags: string[], ville: string, optInStatus = 'opted_in') => ({
  id: `c${n}`, phoneE164: `+336399801${String(n).padStart(2, '0')}`, bsuid: null, profileName: nom, tags, optInStatus,
  fields: { prenom, ville, email: `${prenom.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')}@exemple.test` },
  createdAt: '2026-09-14T09:30:00.000Z',
});
export const CONTACTS_DEMO = [
  contact(1, 'Léa Martin', 'Léa', ['clientes-fideles'], 'Lyon'),
  contact(2, 'Hugo Bernard', 'Hugo', ['newsletter'], 'Paris'),
  contact(3, 'Inès Petit', 'Inès', ['clientes-fideles', 'boutique-lyon'], 'Lyon'),
  contact(4, 'Lucas Moreau', 'Lucas', ['newsletter'], 'Nantes', 'opted_out'),
  contact(5, 'Chloé Garnier', 'Chloé', ['clientes-fideles'], 'Bordeaux'),
  contact(6, 'Nathan Roux', 'Nathan', ['newsletter', 'boutique-lyon'], 'Lyon'),
  contact(7, 'Camille Faure', 'Camille', ['clientes-fideles', 'newsletter'], 'Lille'),
  contact(8, 'Jules Mercier', 'Jules', [], 'Toulouse', 'unknown'),
];
/** Les réglages que lit l'Accueil, interrupteur HubSpot compris (sans lui, sa carte dit « Réglage indisponible »). */
export const REGLAGES_ACCUEIL = {
  controlHandbackSeconds: null, mbaEnabled: false, hubspotListsEnabled: false, campaignsPaused: false, autoRetryEnabled: false,
  hubspotActif: false,
};
export const NUMEROS_DEMO = [{ id: 'pn-demo', displayPhoneNumber: '+33 6 39 98 01 00', verifiedName: 'Votre marque' }];
export const REGLAGES_DEMO = {
  controlHandbackSeconds: null, mbaHandoffMode: null, mbaEnabled: true, rcsEnabled: false, hubspotListsEnabled: false,
  campaignsPaused: false, autoRetryEnabled: true, timezone: 'Europe/Paris',
  // La forme du serveur (`BusinessHours`, web/lib/api/stats.ts) : clés '0' à '6', 0 = dimanche.
  businessHours: {
    0: { closed: true, open: '09:00', close: '19:00' }, 1: { closed: false, open: '09:00', close: '19:00' },
    2: { closed: false, open: '09:00', close: '19:00' }, 3: { closed: false, open: '09:00', close: '19:00' },
    4: { closed: false, open: '09:00', close: '19:00' }, 5: { closed: false, open: '09:00', close: '19:00' },
    6: { closed: false, open: '10:00', close: '18:00' },
  },
};

/**
 * Trente jours de chiffres plausibles, déterministes (une capture refaite donne la même image) : une valeur de base,
 * une ondulation, et des pics les jours de campagne.
 */
function serie(base: number, amplitude: number, pics: Record<number, number> = {}): Array<{ date: string; count: number }> {
  const depart = Date.UTC(2026, 8, 22);
  return Array.from({ length: 30 }, (_, i) => ({
    date: new Date(depart + i * 86_400_000).toISOString().slice(0, 10),
    count: pics[i] ?? Math.max(0, Math.round(base + amplitude * Math.sin(i * 1.3) + (i % 7 === 5 ? -amplitude : 0))),
  }));
}
/** Les contacts se CUMULENT (le total du mini-CRM chaque jour) : on additionne les arrivées du jour. */
function cumul(depart: number, arrivees: Array<{ date: string; count: number }>): Array<{ date: string; count: number }> {
  let total = depart;
  return arrivees.map((p) => ({ date: p.date, count: (total += p.count) }));
}
const ARRIVEES = serie(1, 1, { 9: 14, 24: 11 });
export const STATS_DEMO = {
  contacts: cumul(186, ARRIVEES),
  contactsActifs: cumul(181, ARRIVEES),
  templates: { utility: serie(18, 6), marketing: serie(0, 0, { 9: 412, 24: 186 }) },
  exchanged: serie(64, 22, { 9: 171, 10: 132, 24: 148 }),
  service: serie(41, 15),
  serviceParOrigine: { ia: 512, scenario: 236, humain: 418, indeterminee: 0 },
  serviceIaDetail: { agent: 512, mba: 0, mcp: 0 },
};

const somme = (s: Array<{ count: number }>): number => s.reduce((n, p) => n + p.count, 0);

/**
 * Les compteurs de l'Accueil (contacts, messages échangés, modèles envoyés, coût estimé) : les mêmes trente jours que le
 * Performance Lab. Posé APRÈS le faux de l'Accueil, qu'il complète ; le reste continue vers lui.
 */
export async function chiffresAccueil(page: Page): Promise<void> {
  await page.route('**/api/backend/**', async (route) => {
    const chemin = new URL(route.request().url()).pathname;
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin.endsWith('/stats/templates')) {
      return json({ breakdown: [
        { name: MODELE_AUTOMNE.name, category: 'MARKETING', count: somme(STATS_DEMO.templates.marketing) },
        { name: MODELE_SUIVI.name, category: 'UTILITY', count: somme(STATS_DEMO.templates.utility) },
      ], pricing: null });
    }
    if (chemin.endsWith('/stats/cost')) return json({ marketing: [], utility: [], total: 41.86, hasRates: true, currency: 'EUR', nonChiffrables: 0 });
    if (chemin.endsWith('/stats')) return json(STATS_DEMO);
    return route.fallback();
  });
}

/** La langue de la console, comme la bascule FR/EN la mémorise. */
export async function langue(page: Page, locale: Locale): Promise<void> {
  await page.addInitScript((l) => window.localStorage.setItem('mba_locale', l), locale);
}

/**
 * Les réponses communes à tous les écrans : l'offre, le compte, les compteurs de la barre. Posées APRÈS les faux d'un
 * écran (Playwright essaie les routes de la dernière posée à la première) ; tout le reste continue vers eux.
 */
export async function communs(page: Page): Promise<void> {
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION_DEMO);
  await page.route('**/api/backend/**', async (route) => {
    const chemin = new URL(route.request().url()).pathname.replace('/api/backend', '');
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin.endsWith('/offre')) return json(OFFRE_PRO);
    if (chemin.endsWith('/me')) return json({ email: SESSION_DEMO.email, name: 'Léa Martin', role: 'admin' });
    if (chemin.endsWith('/conversations/unread-count')) return json({ count: 3 });
    if (chemin.endsWith('/abonnement-numero')) return json({ etat: 'aucun' });
    return route.fallback();
  });
  // Le visuel du modèle : celui de la vitrine (`site/rcs-automne.jpg`), servi localement, jamais une adresse externe.
  await page.route('**/demo/automne.jpg', (route) => route.fulfill({ path: '../site/rcs-automne.jpg' }));
}

/** La locale et le fuseau du navigateur, par langue : les dates s'écrivent comme chez un client. */
export const NAVIGATEUR: Readonly<Record<Locale, { locale: string; timezoneId: string }>> = {
  fr: { locale: 'fr-FR', timezoneId: 'Europe/Paris' },
  en: { locale: 'en-GB', timezoneId: 'Europe/Paris' },
};

/**
 * La capture d'une étape, dans `e2e/captures/sortie/<clé>/etape-<n>[-en].png` (le script de la racine en fait des
 * .webp). `zone` est l'élément que l'étape montre : la page défile pour le placer en haut, sous la barre (un nombre : à tant de
 * pixels du haut, pour une page sans la barre de la console).
 *
 * À côté, `etape-<n>[-en].json` : la boîte de `pointeur` (le geste de l'étape) et celle de `zone`, mesurées dans l'état
 * exact de la capture. Le film de la page (`~/engageme-motion/engageme-aide`) y pose son curseur et son zoom : il se
 * refait avec les captures, sans coordonnée écrite à la main.
 *
 * `fleche` (fiches des blocs de scénario, 2026-11-17) : une flèche et un cadre sur le `pointeur`, dessinés dans la page
 * juste avant la photo, APRÈS le défilement, pour qu'ils tombent sur l'élément tel qu'il est photographié. Une option :
 * les captures des autres fiches ne changent pas.
 *
 * `contexte` (fiches Klaviyo, 2026-12-05) : le bloc que la photo fléchée montre EN ENTIER autour du geste (la section, le
 * formulaire qui le porte), centré dans la fenêtre à la place de `zone`. Sans lui, une cible étroite au bord d'un bloc
 * large coupait ses lignes, et une cible près du haut faisait entrer la barre de la console dans la photo.
 *
 * `fleche` à `'horizontale'` (guides d'une agence, 2026-12-29) : elle vient droit du côté, quand du texte est écrit juste au-dessus de
 * la cible, que sa queue oblique recouvrirait.
 */
export async function capturer(
  page: Page, cle: string, numero: number | string, locale: Locale, zone?: Locator, ou: 'haut' | 'bas' | number = 'haut', pointeur?: Locator,
  fleche: boolean | 'horizontale' = false, contexte?: Locator,
): Promise<void> {
  await page.waitForLoadState('networkidle');
  // Aucun champ en cours de saisie sur une capture : le curseur et la sélection ne disent rien au lecteur.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  if (contexte) {
    await contexte.evaluate((e) => {
      const r = e.getBoundingClientRect();
      window.scrollTo(0, Math.max(0, r.top + window.scrollY - (window.innerHeight - r.height) / 2));
    });
  } else if (zone) {
    await zone.evaluate((e, place) => {
      const r = e.getBoundingClientRect();
      const cible = place === 'bas' ? r.bottom + window.scrollY - window.innerHeight + 60 : r.top + window.scrollY - (typeof place === 'number' ? place : 130);
      window.scrollTo(0, Math.max(0, cible));
    }, ou);
  } else {
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  await page.waitForTimeout(400);
  const nom = `e2e/captures/sortie/${cle}/etape-${numero}${locale === 'en' ? '-en' : ''}`;
  // La flèche cadre la photo sur ce qu'elle montre : dans la page d'aide, une capture de toute la console est réduite au
  // tiers, et l'élément visé y devient illisible. Le cadre garde le format 16:10 des autres captures.
  const vue = page.viewportSize();
  let cadre: Boite | undefined;
  if (fleche && pointeur && vue) {
    const autour = await pointeur.evaluate(poserFleche, fleche === 'horizontale');
    const bloc = contexte ? await contexte.boundingBox() : null;
    cadre = cadrer(bloc ? reunir(autour, bloc) : autour, vue);
  }
  await page.screenshot({ path: `${nom}.png`, ...(cadre ? { clip: cadre } : {}) });
  if (cadre) await page.evaluate(() => document.getElementById('fleche-capture')?.remove());
  const boite = async (l?: Locator) => {
    const b = l ? await l.boundingBox() : null;
    return b && { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) };
  };
  // `cadre` : la photo est rognée, les boîtes restent en coordonnées de la fenêtre ; un film les décale de son origine.
  await writeFile(`${nom}.json`, JSON.stringify({ pointeur: await boite(pointeur), zone: await boite(zone), ...(cadre ? { cadre } : {}) }));
}

type Boite = { x: number; y: number; width: number; height: number };

/** La plus petite boîte qui contient les deux. */
function reunir(a: Boite, b: Boite): Boite {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

/**
 * La zone photographiée autour de la flèche et de sa cible : 640 x 400 au moins (le double en pixels, le scénario
 * capturant en double densité), agrandie si la cible déborde, en 16:10, centrée sur elles et tenue dans la fenêtre.
 */
function cadrer(b: Boite, vue: { width: number; height: number }): Boite {
  const marge = 48;
  let width = Math.max(640, b.width + marge, (b.height + marge) * 1.6);
  width = Math.min(width, vue.width, vue.height * 1.6);
  const height = width / 1.6;
  const x = Math.min(Math.max(0, b.x + b.width / 2 - width / 2), vue.width - width);
  const y = Math.min(Math.max(0, b.y + b.height / 2 - height / 2), vue.height - height);
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

/**
 * Le calque de la flèche, exécuté DANS la page (il ne voit rien de ce module) : un cadre autour de l'élément, et une
 * flèche oblique venue du côté le plus libre de la fenêtre. Corail sur halo blanc : il tranche sur le bleu de la console
 * sans se lire comme une erreur de l'écran. Fixe et sans clic, retiré par `capturer` après la photo. Rend la boîte qui
 * contient la cible ET la flèche, que `cadrer` photographie.
 *
 * Une cible plus large que la moitié de la fenêtre (un champ ou une ligne sur toute la largeur) n'a que son cadre, qui
 * suffit à la désigner : la queue d'une flèche venue du côté tombait dans la barre de gauche (fiches Klaviyo, 2026-12-05).
 */
function poserFleche(cible: Element, horizontale: boolean): { x: number; y: number; width: number; height: number } {
  const r = cible.getBoundingClientRect();
  const largeur = window.innerWidth;
  const large = r.width > largeur / 2;
  const cy = r.top + r.height / 2;
  const parLaGauche = r.left + r.width / 2 > largeur / 2;
  const pointe = { x: parLaGauche ? r.left - 12 : r.right + 12, y: cy };
  const dy = horizontale ? 0 : cy - 70 < 12 ? 70 : -70;
  const queue = { x: Math.min(largeur - 12, Math.max(12, pointe.x + (parLaGauche ? -120 : 120))), y: cy + dy };
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.id = 'fleche-capture';
  svg.setAttribute('width', String(largeur));
  svg.setAttribute('height', String(window.innerHeight));
  svg.setAttribute('style', 'position:fixed;inset:0;z-index:2147483647;pointer-events:none');
  const angle = Math.atan2(pointe.y - queue.y, pointe.x - queue.x);
  const tete = (d: number, a: number) => `${pointe.x - d * Math.cos(angle - a)},${pointe.y - d * Math.sin(angle - a)}`;
  const traits = (couleur: string, epaisseur: number) => [
    `<rect x="${r.left - 6}" y="${r.top - 6}" width="${r.width + 12}" height="${r.height + 12}" rx="10" fill="none" stroke="${couleur}" stroke-width="${epaisseur}"/>`,
    ...(large ? [] : [
      `<line x1="${queue.x}" y1="${queue.y}" x2="${pointe.x}" y2="${pointe.y}" stroke="${couleur}" stroke-width="${epaisseur + 2}" stroke-linecap="round"/>`,
      `<polygon points="${pointe.x},${pointe.y} ${tete(22, 0.45)} ${tete(22, -0.45)}" fill="${couleur}" stroke="${couleur}" stroke-width="${epaisseur - 2}" stroke-linejoin="round"/>`,
    ]),
  ].join('');
  svg.innerHTML = traits('#FFFFFF', 7) + traits('#E4604A', 4);
  document.body.appendChild(svg);
  if (large) return { x: r.left - 10, y: r.top - 10, width: r.width + 20, height: r.height + 20 };
  const gauche = Math.min(r.left - 10, queue.x - 10);
  const haut = Math.min(r.top - 10, queue.y - 10);
  return { x: gauche, y: haut, width: Math.max(r.right + 10, queue.x + 10) - gauche, height: Math.max(r.bottom + 10, queue.y + 10) - haut };
}
