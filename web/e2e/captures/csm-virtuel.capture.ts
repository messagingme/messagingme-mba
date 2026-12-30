import { mkdir, writeFile } from 'node:fs/promises';
import { test, expect, type Locator, type Page } from '../aide/test';
import { mockAccueil } from '../support/accueil';
import { CHEMIN_CSM, TESTID_CSM } from '../../lib/partage/cibles-console';
import { NAVIGATEUR, OFFRE_PRO, REGLAGES_ACCUEIL, chiffresAccueil, communs, langue, type Locale } from './donnees-demo';

/**
 * LA PAGE « CSM VIRTUEL » DE LA VITRINE : les écrans de son film et ses trois images (`propose`, `montre`, `oui`). Une boutique
 * inventée, sa boutique Shopify branchée, un numéro de la plage réservée à la fiction. La séance est SIMULÉE (aucun modèle
 * appelé), la console est la VRAIE : la fausse API rend, pas après pas, ce que le serveur rend, et c'est la console qui ouvre
 * l'écran, entoure la ligne, tire la flèche et demande l'accord.
 *
 * L'ordre des gestes est celui du serveur : `set_shopify_message` avec `active: false` règle la relance SANS accord et ouvre
 * son écran ; l'allumer attend toujours l'accord (`allumeUnMessage`, `src/csm/console/fil.ts`).
 *
 * Sorties : `e2e/captures/sortie/csm-virtuel/` (ou `FILM_SORTIE`), chaque PNG avec, à côté, le `.json` des
 * boîtes que le film vise ; `saisie-<nom>-<n>.png`, le champ du panneau pendant qu'une phrase s'y tape.
 */
const SORTIE = process.env.FILM_SORTIE ?? 'e2e/captures/sortie/csm-virtuel';
const LE = '2026-12-29T09:30:00.000Z';
const PANIER = 'checkout_abandoned';
const LIGNE_PANIER = TESTID_CSM.shopifyAutomation(PANIER);

const T = {
  fr: {
    boutique: 'Maison Colline', email: 'lea@maison-colline.test', domaine: 'maison-colline.myshopify.test', agent: 'Conseils déco',
    // Deux plages réservées à la fiction, jamais attribuées (ARCEP, Ofcom).
    numero: '+33 6 39 98 01 20', prefixe: '+336399802', tag: 'fideles',
    clients: [
      'Hugo Bernard', 'Inès Petit', 'Lucas Moreau', 'Chloé Garnier', 'Nathan Roux', 'Camille Faure', 'Jules Mercier', 'Manon Leroy', 'Louis Fontaine', 'Sarah Benali',
      'Paul Girard', 'Emma Lambert', 'Théo Rousseau', 'Alice Morin', 'Karim Haddad', 'Zoé Blanchard', 'Adam Perrin', 'Lina Marchand', 'Gabriel Colin', 'Jeanne Robin',
    ],
    demande: 'Relance les clients qui laissent leur panier.',
    propose: 'Votre boutique est branchée. Je propose une relance une heure après, avec un bouton qui rouvre le panier : je la prépare ?',
    oui: 'Oui',
    montre: 'La voici, prête à partir une heure après. Il ne manque que votre accord.',
    fait: 'C’est en ligne : la relance part toute seule, une heure après.',
    autres: [
      'Mets-moi un agent IA qui répond le soir et le week-end.',
      'Prépare une campagne pour ceux qui ont commandé ce mois-ci.',
      'Je veux que mes clients prennent rendez-vous sur WhatsApp.',
    ],
    messages: {
      order_paid: 'Bonjour {{1}}, merci pour votre commande {{2}} de {{3}}.\nÀ très vite !',
      order_fulfilled: 'Bonjour {{1}}, votre commande {{2}} est en route.\nÀ très vite !',
      checkout_abandoned: 'Bonjour {{1}}, vous avez laissé des articles dans votre panier.\nIl vous attend : reprenez-le en un clic.\nÀ très vite !',
    },
    pied: 'Répondez STOP pour ne plus recevoir ces messages',
  },
  en: {
    boutique: 'Hillside Home', email: 'lea@hillside-home.test', domaine: 'hillside-home.myshopify.test', agent: 'Decor advice',
    numero: '+44 7700 900120', prefixe: '+4477009002', tag: 'loyal',
    clients: [
      'Oliver Hughes', 'Amelia Clarke', 'Jack Turner', 'Grace Bennett', 'Harry Collins', 'Ella Morgan', 'Noah Walker', 'Ruby Foster', 'Leo Barnes', 'Aisha Khan',
      'George Palmer', 'Sophie Reed', 'Arthur Wells', 'Isla Murray', 'Daniel Price', 'Chloe Wood', 'Ethan Shaw', 'Maya Patel', 'Oscar Doyle', 'Lucy Grant',
    ],
    demande: 'Remind the customers who leave their cart.',
    propose: 'Your store is connected. I suggest a reminder one hour later, with a button that reopens the cart: shall I prepare it?',
    oui: 'Yes',
    montre: 'Here it is, ready to go out one hour later. All it needs is your go-ahead.',
    fait: 'It’s live: the reminder goes out on its own, one hour later.',
    autres: [
      'Set up an AI agent that replies in the evening.',
      'Prepare a campaign for customers who ordered this month.',
      'I want my customers to book appointments on WhatsApp.',
    ],
    messages: {
      order_paid: 'Hello {{1}}, thank you for your order {{2}} of {{3}}.\nSee you soon!',
      order_fulfilled: 'Hello {{1}}, your order {{2}} is on its way.\nSee you soon!',
      checkout_abandoned: 'Hello {{1}}, you left items in your cart.\nIt is waiting for you: pick it up in one click.\nSee you soon!',
    },
    pied: 'Reply STOP to stop these messages',
  },
} as const;

type Entree = Record<string, unknown> & { id: string };
const csm = (id: string, texte: string): Entree => ({ id, role: 'csm', texte, le: LE });
const outil = (id: string, nom: string, o: Record<string, unknown> = {}): Entree =>
  ({ id, role: 'outil', outil: nom, etat: 'fait', erreur: false, ecran: null, emmener: null, montrer: null, le: LE, ...o });
/** `set_shopify_message` fait : il ouvre l'écran Automation > Shopify et montre la ligne du panier (`cibles.ts`). */
const SUR_LA_LIGNE = { ecran: CHEMIN_CSM.automationsShopify, emmener: CHEMIN_CSM.automationsShopify, montrer: LIGNE_PANIER };

/** Ce qu'un pas du serveur ajoute au fil ; `prochain` : l'outil qu'il s'apprête à lancer. */
interface Pas { fait: (s: Seance) => void; prochain?: string; fin?: true }
interface Seance { fil: Entree[]; accord: unknown; suite: boolean; prochain: string | null; allumee: boolean }

/** La console de la boutique, et sa séance : chaque pas attend `laisser()`, le temps d'une photo. */
async function monter(page: Page, locale: Locale): Promise<{ laisser: () => void }> {
  const t = T[locale];
  const s: Seance = { fil: [], accord: null, suite: false, prochain: null, allumee: false };
  const pas: Pas[] = [
    // La personne a dit sa demande : l'état de l'espace, la boutique, puis la proposition et UNE question.
    { fait: (x) => { x.fil.push(outil('o1', 'get_setup_state')); }, prochain: 'get_shopify_state' },
    { fait: (x) => { x.fil.push(outil('o2', 'get_shopify_state')); } },
    { fait: (x) => { x.fil.push(csm('m1', t.propose)); }, fin: true },
    // « Oui » : la relance réglée ÉTEINTE (aucun accord demandé), son écran ouvert, sa ligne entourée.
    { fait: (x) => { x.fil.push(outil('o3', 'set_shopify_message', SUR_LA_LIGNE)); } },
    { fait: (x) => { x.fil.push(csm('m2', t.montre)); }, prochain: 'set_shopify_message' },
    // L'allumer attend l'accord.
    { fait: (x) => {
      x.fil.push(outil('o4', 'set_shopify_message', { etat: 'a_accorder' }));
      x.accord = {
        appel_id: 'a1', outil: 'set_shopify_message', arguments: JSON.stringify({ event: PANIER, template: 'panier_abandonne', language: locale }),
        destination: null, raison: 'allumage', attestation: false, fiche_jointe: null,
        // Le serveur nomme l'automation en français dans les deux langues (`executeur.ts`) : le film anglais montre l'accord sans elle.
        ...(locale === 'fr' ? { objet: 'Panier abandonné (Shopify)' } : {}),
      };
    }, fin: true },
    // Accordé : elle est allumée, l'écran se relit.
    { fait: (x) => { x.allumee = true; x.fil = x.fil.map((e) => (e.id === 'o4' ? { ...e, etat: 'fait', ...SUR_LA_LIGNE } : e)); } },
    { fait: (x) => { x.fil.push(csm('m3', t.fait)); }, fin: true },
  ];
  let permis = 0;
  const attente: Array<() => void> = [];
  const laisser = (): void => { const f = attente.shift(); if (f) f(); else permis += 1; };
  const passer = (): Promise<void> => (permis > 0 ? (permis -= 1, Promise.resolve()) : new Promise((r) => { attente.push(r); }));

  const ligne = (evenement: keyof typeof t.messages, actif: boolean) => ({
    evenement, actif, workflowId: `wf-${evenement}`, scenario: evenement, modele: `${evenement}_demo`, langue: locale, etatChezMeta: 'APPROVED',
    blocs: 1, versionProgrammee: false,
    apercu: { corps: t.messages[evenement], pied: evenement === PANIER ? t.pied : null, exemples: ['Camille', '#1002', '42,00 €'], donnees: [], enValidation: false },
  });
  const boutique = {
    domaine: t.domaine, nom: t.boutique, etat: 'connectee', dernierEvenementLe: '2026-12-29T09:12:00.000Z', delaiPanierMinutes: 60, origine: 'console', pauseLe: null,
  };
  const clients = t.clients.map((nom, i) => ({
    id: `c${i}`, phoneE164: `${t.prefixe}${String(i + 10)}`, bsuid: null, profileName: nom, tags: i % 3 === 0 ? [t.tag] : [], optInStatus: 'opted_in',
    fields: { prenom: nom.split(' ')[0] }, createdAt: '2026-12-14T09:30:00.000Z',
  }));
  const { grille } = OFFRE_PRO;
  const offre = {
    ...OFFRE_PRO, offre: 'solo', usage: { envoisModelesMois: 86, contacts: 214, automations: 2, membres: 1 },
    limites: { ...grille.free.limites, contacts: 250, commissionPct: 50, badge: false, appelsHeure: 250, appelsJour: 5000, appelsMois: 50_000, numeros: 2 },
  };

  await langue(page, locale);
  await mockAccueil(page, {
    account: {
      number: t.numero, verifiedName: t.boutique, ownerBusinessName: t.boutique,
      status: { dot: 'green', label: 'Compte opérationnel', reason: 'Numéro connecté, qualité verte.', en: { label: 'Account operational', reason: 'Number connected, green quality.' } },
    },
    settings: REGLAGES_ACCUEIL,
    canaux: { shopify: { boutique } },
  });
  await chiffresAccueil(page);
  await communs(page);
  await page.addInitScript((x) => window.localStorage.setItem('mba.session', JSON.stringify(x)), { token: 'demo', email: t.email, role: 'admin', tenantId: 't-demo' });
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname;
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin.includes('/csm/seance')) {
      const rendre = (b: Record<string, unknown> = {}) => json({
        seance: {
          id: 's-demo', fil: s.fil, fiche: null, en_cours: false, suite_due: s.suite, accord: s.accord,
          budget: { offert_restant_eur: 10, sur_credit: false }, prochain_outil: s.prochain, ouverte: true,
        }, ...b,
      });
      if (chemin.endsWith('/message')) {
        const { texte } = req.postDataJSON() as { texte: string };
        s.fil.push({ id: `c${s.fil.length}`, role: 'client', texte, le: LE });
        s.suite = true;
        s.prochain = s.fil.length === 1 ? 'get_setup_state' : 'set_shopify_message';
        return rendre();
      }
      if (chemin.endsWith('/accord')) {
        s.fil = s.fil.map((e) => (e.id === 'o4' ? { ...e, etat: 'accorde' } : e));
        Object.assign(s, { accord: null, suite: true, prochain: 'set_shopify_message' });
        return rendre();
      }
      if (chemin.endsWith('/pas')) {
        await passer();
        const p = pas.shift();
        p?.fait(s);
        Object.assign(s, { prochain: p?.prochain ?? null, suite: p !== undefined && p.fin !== true });
        return rendre({ suite: s.suite });
      }
      return rendre();
    }
    if (chemin.endsWith('/integrations/shopify')) {
      return json({
        boutique, compteurs: {}, paniers: { relances: {}, fermesATemps: 0, enAttente: 0 }, pageApps: null,
        attestation: { coche: true, le: '2026-12-01T09:12:00.000Z', email: t.email, texte: 'J’atteste…' },
        lignes: [ligne('order_paid', true), ligne('order_fulfilled', true), ligne(PANIER, s.allumee)],
      });
    }
    // Le mini-CRM, d'où part l'image « propose ».
    if (chemin.endsWith('/contacts/count')) return json({ total: 236, count: 236 });
    if (chemin.endsWith('/contacts')) return json({ contacts: clients, total: 236 });
    if (chemin.endsWith('/tags')) return json({ tags: [t.tag] });
    if (chemin.endsWith('/user-fields')) return json({ fields: [] });
    if (chemin.endsWith('/agents')) return json({ agents: [{ id: 'a-deco', label: t.agent, status: 'active', sorties: [], modele: '' }], repondeurAgentId: null });
    if (chemin.endsWith('/offre')) return json(offre);
    // Une boutique déjà en route : les cinq étapes de « Bien démarrer » sont faites, sa carte n'est plus là.
    if (chemin.endsWith('/demarrage')) return json({ numero: true, outil: true, scenarioOuCampagne: true, agent: true, bulle: true });
    if (chemin.endsWith('/me')) return json({ email: t.email, name: 'Léa Martin', role: 'admin' });
    return route.fallback();
  });
  return { laisser };
}

const boite = async (l: Locator) => {
  const b = await l.first().boundingBox();
  return b && { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) };
};

/** La photo de l'écran, et les boîtes de ce que le film vise, mesurées dans l'état exact de la photo. */
async function prendre(page: Page, nom: string, locale: Locale, boites: Record<string, Locator> = {}): Promise<void> {
  // Un pas retenu garde une requête ouverte : le calme du réseau est attendu sans être exigé.
  await page.waitForLoadState('networkidle', { timeout: 1_500 }).catch(() => undefined);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  // Hors de tout bouton : aucun survol sur la photo. Puis le défilement et la flèche (relus toutes les 400 ms) se posent.
  await page.mouse.move(640, 2);
  await page.waitForTimeout(1_100);
  await mkdir(SORTIE, { recursive: true });
  const base = `${SORTIE}/${nom}${locale === 'en' ? '-en' : ''}`;
  await page.screenshot({ path: `${base}.png`, animations: 'disabled' });
  await writeFile(`${base}.json`, JSON.stringify(Object.fromEntries(await Promise.all(Object.entries(boites).map(async ([cle, l]) => [cle, await boite(l)])))));
}

/** Une phrase tapée dans le panneau : une image du champ (et de son bouton) toutes les deux lettres. */
async function taper(page: Page, nom: string, phrase: string, locale: Locale): Promise<void> {
  const formulaire = page.locator('form', { has: page.getByTestId('csm-saisie') });
  const b = (await formulaire.boundingBox())!;
  const clip = { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) };
  const base = `${SORTIE}/saisie-${nom}${locale === 'en' ? '-en' : ''}`;
  await mkdir(SORTIE, { recursive: true });
  await page.getByTestId('csm-saisie').click();
  await page.waitForTimeout(250);
  let n = 0;
  await page.screenshot({ path: `${base}-${n}.png`, clip, animations: 'disabled' });
  for (let i = 0; i < phrase.length; i += 2) {
    await page.keyboard.type(phrase.slice(i, i + 2));
    n += 1;
    await page.screenshot({ path: `${base}-${n}.png`, clip, animations: 'disabled' });
  }
  await writeFile(`${base}.json`, JSON.stringify({ x: clip.x, y: clip.y, w: clip.width, h: clip.height, n: n + 1 }));
}

const zones = (page: Page) => ({
  panneau: page.getByTestId('colonne-csm'), fil: page.getByTestId('csm-fil'), saisie: page.getByTestId('csm-saisie'), envoyer: page.getByTestId('csm-envoyer'),
});
const surLaLigne = (page: Page) => ({
  ...zones(page), ligne: page.getByTestId(LIGNE_PANIER), interrupteur: page.getByTestId(`automations-shopify-interrupteur-${PANIER}`),
  delai: page.getByTestId('automations-shopify-delai'), action: page.getByTestId('csm-outil').last(),
});

for (const locale of ['fr', 'en'] as Locale[]) {
  const t = T[locale];

  /** Toute la mise en place, d'une phrase à la relance allumée. `photo` est appelée à chaque état que le film ou la page montre. */
  const derouler = async (page: Page, photo: (nom: string, boites: Record<string, Locator>) => Promise<void>, frappe: boolean, depart = '/accueil'): Promise<void> => {
    const { laisser } = await monter(page, locale);
    await page.goto(depart);
    await expect(page.getByTestId('menu-aide')).toBeVisible();
    await photo('accueil', { aide: page.getByTestId('menu-aide') });
    await page.getByTestId('menu-aide').click();
    await expect(page.getByTestId('bouton-csm')).toBeVisible();
    await photo('menu', { aide: page.getByTestId('menu-aide'), csm: page.getByTestId('bouton-csm') });
    await page.getByTestId('bouton-csm').click();
    await expect(page.getByTestId('csm-saisie')).toBeEnabled();
    await photo('panneau', zones(page));
    // Les phrases du dernier plan, dans le même panneau vide.
    if (frappe) {
      for (const [i, phrase] of t.autres.entries()) {
        await taper(page, `autre-${i + 1}`, phrase, locale);
        await page.getByTestId('csm-saisie').fill('');
      }
      await taper(page, 'demande', t.demande, locale);
    } else await page.getByTestId('csm-saisie').fill(t.demande);

    await page.getByTestId('csm-envoyer').click();
    laisser();
    await expect(page.getByTestId('csm-outil')).toHaveCount(1);
    await photo('regarde', zones(page));
    laisser();
    laisser();
    await expect(page.getByTestId('csm-message-csm')).toContainText(t.propose);
    await expect(page.getByTestId('csm-saisie')).toBeEnabled();
    await photo('propose', { ...zones(page), message: page.getByTestId('csm-message-csm').last() });
    if (frappe) await taper(page, 'oui', t.oui, locale);
    else await page.getByTestId('csm-saisie').fill(t.oui);

    await page.getByTestId('csm-envoyer').click();
    laisser();
    await page.waitForURL(`**${CHEMIN_CSM.automationsShopify}`);
    await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', LIGNE_PANIER);
    await expect(page.getByTestId('csm-fleche')).toBeVisible();
    await expect(page.getByTestId(`automations-shopify-interrupteur-${PANIER}`)).toHaveAttribute('aria-pressed', 'false');
    laisser();
    await expect(page.getByTestId('csm-message-csm')).toHaveCount(2);
    await photo('montre', { ...surLaLigne(page), message: page.getByTestId('csm-message-csm').last() });
    laisser();
    await expect(page.getByTestId('csm-accord')).toBeVisible();
    await photo('accord', { ...surLaLigne(page), accord: page.getByTestId('csm-accord'), geste: page.getByTestId('csm-accord').locator('p').nth(1), accorder: page.getByTestId('csm-accorder') });
    await page.getByTestId('csm-accorder').click();
    laisser();
    await expect(page.getByTestId(`automations-shopify-interrupteur-${PANIER}`)).toHaveAttribute('aria-pressed', 'true');
    laisser();
    await expect(page.getByTestId('csm-message-csm')).toHaveCount(3);
    await photo('allumee', { ...surLaLigne(page), message: page.getByTestId('csm-message-csm').last() });
  };

  test.describe(`le CSM virtuel (${locale})`, () => {
    test.use({ ...NAVIGATEUR[locale], baseURL: process.env.BASE_CAPTURES ?? 'http://127.0.0.1:3000', deviceScaleFactor: 2 });
    test.setTimeout(240_000);

    test.describe('le film', () => {
      // Triple densité : la caméra du film s'approche à l'échelle 3.
      test.use({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 3 });
      test(`d’une phrase à la relance en ligne (${locale})`, async ({ page }) => {
        await derouler(page, (nom, boites) => prendre(page, nom, locale, boites), true);
      });
    });

    test.describe('les images de la page', () => {
      // Depuis le mini-CRM : le panneau s'ouvre sur tout écran, et l'Accueil d'une formule Solo nomme les autres offres.
      // 1280 × 846 sous la barre de navigateur (`encadrer-navigateur.cjs`), puis réduit : 1100 × 780.
      test.use({ viewport: { width: 1280, height: 846 } });
      test(`il propose, il montre, vous dites oui (${locale})`, async ({ page }) => {
        const images: Readonly<Record<string, string>> = { propose: 'page-propose', montre: 'page-montre', accord: 'page-oui' };
        await derouler(page, async (nom, boites) => { if (images[nom]) await prendre(page, images[nom], locale, boites); }, false, '/contacts');
      });
    });
  });
}
