import { test, expect, type Page } from './aide/test';
import { mockAccueil } from './support/accueil';
import { nombreOutilsMcp, nombrePointsApi } from '../lib/outils-par-formule';
import { DEVISES, TARIFS_HT, type Devise } from '../lib/partage/devises';

/**
 * LA FORMULE D'ABORD (lot 3b, Julien, 2026-11-09) : le premier écran d'un espace neuf en Free
 * (`/connecter-whatsapp?suite=demarrer`) pose « Quelle formule voulez-vous ? » et ses quatre cartes, avant « Qui paie vos
 * messages à Meta ? ». Free continue ; Pro ouvre la page de Stripe, mensuelle, avec l'essai, puis revient au numéro
 * (décision du 2026-11-10) ; Business et Entreprise vont au formulaire de contact. Le serveur est simulé, rien ne part
 * chez Stripe.
 */
const SANS_NUMERO = { hasNumber: false, phoneNumberId: null, number: null, numberStatus: null, codeVerificationStatus: null, status: { dot: 'grey', label: 'Aucun numéro', reason: 'Aucun numéro connecté.' } };
const PAGE_STRIPE = 'https://checkout.stripe.com/c/pay/cs_test_pro_e2e';
const PRO = ['inbox', 'scenarios', 'statistiques', 'agent_meta', 'aide', 'assistants', 'email', 'console'];
const LIMITES = {
  utilisateurs: 3, admins: 2, contacts: 5000, envoisModelesMois: null, automations: null, suppressionsJour: null, adressesWebhook: 5,
  journalWebhooksJours: 30, conservationJours: 90, commissionPct: 20, badge: false, numeroInclus: true,
};
type Option = {
  offre?: string; prixPro?: unknown; essaiPossible?: boolean; paiement?: { status: number; body: unknown }; solo?: boolean;
  /** L'API de l'essai sans carte (2026-12-17) : la vue porte `joursSolo`, et `POST /offre/essai` existe. */
  sansCarte?: boolean; essaiEnCours?: { formule: 'solo' | 'pro'; finLe: string | null };
  /** Aucun numéro rattaché : l'essai choisi attend sa connexion (2026-12-18), sans fin, et sa formule se change. */
  attente?: boolean;
  /** Plusieurs devises en vente (2026-12-26) : celle de l'espace. Absente, l'API d'avant, en euros. */
  devise?: Devise; refusDevise?: { status: number; body: unknown };
};
/** À midi UTC, dans `n` jours : le même jour du calendrier pour le navigateur et pour ce fichier, quel que soit le fuseau. */
const dans = (n: number): string => {
  const d = new Date(Date.now() + n * 86_400_000);
  d.setUTCHours(12, 0, 0, 0);
  return d.toISOString();
};
const jour = (iso: string): string => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
/** Le Solo en vente (spec du 2026-12-16) : sa colonne dans la grille et ses prix, que le serveur ne rend qu'avec eux. */
const LIMITES_SOLO = { ...LIMITES, utilisateurs: 1, admins: 1, contacts: 1000, numeroInclus: false };
const enCentimes = (t: { mois: number; an: number }) => ({ moisCentimes: t.mois, anCentimes: t.an });
const vueOffre = (o: Option) => ({
  offre: o.offre ?? 'base', fonctions: (o.offre ?? 'base') === 'base' ? [] : PRO, limites: LIMITES,
  usage: { envoisModelesMois: null, contacts: 0, automations: 0, membres: 1 },
  grille: {
    free: { fonctions: [], limites: LIMITES }, pro: { fonctions: PRO, limites: LIMITES }, entreprise: { fonctions: PRO, limites: LIMITES },
    ...(o.solo ? { solo: { fonctions: PRO, limites: LIMITES_SOLO } } : {}),
  },
  prixPro: o.prixPro === undefined ? enCentimes(TARIFS_HT[o.devise ?? 'eur'].pro) : o.prixPro,
  prixSolo: o.solo ? enCentimes(TARIFS_HT[o.devise ?? 'eur'].solo) : null,
  ...(o.devise ? { devise: { code: o.devise, figee: false, enVente: DEVISES } } : {}),
  essai: o.essaiEnCours && o.essaiEnCours.finLe === null
    ? { jours: 14, joursSolo: 7, possible: true, finLe: null, formule: o.essaiEnCours.formule, enAttente: true }
    : o.essaiEnCours
    ? { jours: 14, joursSolo: 7, possible: false, finLe: o.essaiEnCours.finLe, formule: o.essaiEnCours.formule }
    : { jours: 14, possible: o.essaiPossible ?? true, finLe: null, ...(o.sansCarte ? { joursSolo: 7, formule: null } : {}) },
  sieges: null, suiteDuNumero: null, abonnement: null,
  upgradeUrl: 'https://console.e2e.test/offre', ongletCreditWhatsapp: false,
});

/** Le serveur de l'offre et du paiement du Pro ; le reste, celui de l'Accueil (`mockAccueil`, posé avant). */
async function simuler(page: Page, depart: Option = {}) {
  let o = depart;
  const paiements: unknown[] = [];
  const essais: unknown[] = [];
  const abandons: unknown[] = [];
  const devises: unknown[] = [];
  await page.route(`${PAGE_STRIPE}**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Stripe Checkout (e2e)</h1>' }));
  await page.route((url) => url.pathname.startsWith('/api/backend/'), async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname;
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin.endsWith('/offre/essai') && req.method() === 'POST') {
      const corps = req.postDataJSON() as { formule: 'solo' | 'pro' };
      essais.push(corps);
      const finLe = o.attente ? null : dans(corps.formule === 'solo' ? 7 : 14);
      o = { ...o, offre: corps.formule, essaiEnCours: { formule: corps.formule, finLe } };
      return json({ formule: corps.formule, finLe, nouveau: true });
    }
    if (chemin.endsWith('/offre/essai') && req.method() === 'DELETE') {
      abandons.push(1);
      o = { ...o, offre: 'base', essaiEnCours: undefined };
      return json({ abandonne: true });
    }
    if (chemin.endsWith('/offre/devise') && req.method() === 'POST') {
      const corps = req.postDataJSON() as { devise: Devise; choisie: boolean };
      devises.push(corps);
      if (corps.choisie && o.refusDevise) return json(o.refusDevise.body, o.refusDevise.status);
      o = { ...o, devise: corps.devise };
      return json({ devise: corps.devise });
    }
    if (chemin.endsWith('/offre/paiement') && req.method() === 'POST') {
      paiements.push(req.postDataJSON());
      return o.paiement ? json(o.paiement.body, o.paiement.status) : json({ url: PAGE_STRIPE, portail: false, essaiJours: 14 });
    }
    if (chemin.endsWith('/credit-whatsapp/etat')) return json({ etat: 'a_prendre', enVente: false });
    if (chemin.endsWith('/offre/tarif')) return json({ proHtCentimes: 4900, siegeHtCentimes: null, remise: false });
    if (chemin.endsWith('/offre')) return json(vueOffre(o));
    return route.fallback();
  });
  return { paiements, essais, abandons, devises };
}

async function monter(page: Page, o: Option = {}) {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  return simuler(page, o);
}

test('🔴 un espace neuf en Free voit d’abord la formule ; Free mène au numéro, sans l’étape du paiement (2026-12-17), et l’onglet s’en souvient', async ({ page }) => {
  await monter(page);
  await page.goto('/connecter-whatsapp?suite=demarrer');
  await expect(page.getByTestId('choix-offre')).toContainText('Quelle formule voulez-vous ?');
  for (const f of ['free', 'pro', 'business', 'entreprise']) await expect(page.getByTestId(`carte-offre-${f}`)).toBeVisible();
  // L'essai du Pro, en tête de sa carte (« on comprend rien sinon »), et le bouton qui le dit.
  await expect(page.getByTestId('carte-offre-pro').getByTestId('carte-offre-essai')).toHaveText('14 jours d’essai gratuit');
  await expect(page.getByTestId('offre-choisir-pro')).toHaveText('Essayer Pro 14 jours');
  await expect(page.getByTestId('carte-offre-pro')).toContainText('49 €');
  await expect(page.getByTestId('carte-offre-pro')).toContainText('par mois');
  // Free : d'où elle se pilote, avec les logos, et sa durée en tête de carte (Julien, 2026-12-23).
  const free = page.getByTestId('carte-offre-free');
  for (const x of ['Claude Code', 'Codex', 'Cursor', 'MCP', 'clé API']) await expect(free).toContainText(x);
  await expect(free.getByTestId('formule-duree')).toHaveText('sans limite de durée');
  // Avant la réponse, rien de la suite.
  await expect(page.getByTestId('qui-regle-meta')).toHaveCount(0);
  await expect(page.getByTestId('question-compte')).toHaveCount(0);
  await expect(page.getByTestId('offre-comparer')).toHaveAttribute('href', 'https://app.messagingme.fr/tarifs/');
  await page.getByTestId('offre-choisir-free').click();
  await expect(page.getByTestId('choix-offre')).toHaveCount(0);
  // Free n'a que la carte chez Meta : plus d'étape du paiement (Julien, 2026-12-17), le numéro tout de suite.
  await expect(page.getByTestId('qui-regle-meta')).toHaveCount(0);
  await expect(page.getByTestId('tunnel-numero-meta').getByTestId('question-compte')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('tunnel-numero-meta')).toBeVisible();
  await expect(page.getByTestId('choix-offre')).toHaveCount(0);
});

test('🔴 « Changer de formule » sur l’étape faite rouvre les quatre cartes, dans le tunnel comme hors de lui (Julien, 2026-12-17)', async ({ page }) => {
  await monter(page);
  await page.goto('/connecter-whatsapp?suite=demarrer');
  await page.getByTestId('offre-choisir-free').click();
  await expect(page.getByTestId('tunnel-formule')).toContainText('Formule Free choisie');
  await page.getByTestId('changer-formule').click();
  await expect(page.getByTestId('choix-offre')).toBeVisible();
  await expect(page.getByTestId('tunnel-numero-meta')).toHaveCount(0);
  // Hors du tunnel de /demarrer : l'étape dit la formule de l'espace, et le même bouton rouvre les cartes.
  await page.goto('/connecter-whatsapp');
  await expect(page.getByTestId('tunnel-formule')).toContainText('Formule Free choisie');
  await page.getByTestId('changer-formule').click();
  await expect(page.getByTestId('choix-offre')).toBeVisible();
  // Pro mène à Stripe, comme au premier écran.
  await page.getByTestId('offre-choisir-pro').click();
  await expect(page).toHaveURL(/checkout\.stripe\.com/);
});

test('🔴 Pro ouvre la page de Stripe, mensuelle, avec l’essai (décision de Julien du 2026-11-10)', async ({ page }) => {
  const { paiements } = await monter(page);
  await page.goto('/connecter-whatsapp?suite=demarrer');
  await page.getByTestId('offre-choisir-pro').click();
  await expect(page).toHaveURL(/checkout\.stripe\.com/);
  expect(paiements).toEqual([{ periodicite: 'mois' }]);
});

test('Business et Entreprise mènent au formulaire de contact de la console, leur sujet prérempli', async ({ page }) => {
  await monter(page);
  await page.goto('/connecter-whatsapp?suite=demarrer');
  await expect(page.getByTestId('offre-choisir-entreprise')).toHaveAttribute('href', '/support?sujet=entreprise');
  await expect(page.getByTestId('offre-choisir-business')).toHaveAttribute('href', '/support?sujet=business');
  // Le formulaire de contact, à l'adresse du lien : son sujet prérempli.
  await page.goto('/support?sujet=business');
  await expect(page.getByTestId('support-sujet')).toHaveValue('Passer en Business');
});

test('un Pro pas en vente se demande au Support ; sans droit à l’essai, « Passer en Pro »', async ({ page }) => {
  await monter(page, { prixPro: null });
  await page.goto('/connecter-whatsapp?suite=demarrer');
  await expect(page.getByTestId('offre-choisir-pro-support')).toHaveAttribute('href', '/support?sujet=pro');
  await expect(page.getByTestId('offre-choisir-pro')).toHaveCount(0);
});

test('un espace qui a déjà eu son essai lit « Passer en Pro », et un refus du paiement se dit', async ({ page }) => {
  await monter(page, { essaiPossible: false, paiement: { status: 409, body: { error: 'Votre espace est en offre Business : la formule Pro ne lui ajouterait rien.', code: 'deja_business' } } });
  await page.goto('/connecter-whatsapp?suite=demarrer');
  await expect(page.getByTestId('offre-choisir-pro')).toHaveText('Passer en Pro');
  // Sans droit à l'essai, ni pastille ni promesse (jaune 2 de la relecture).
  await expect(page.getByTestId('carte-offre-essai')).toHaveCount(0);
  await page.getByTestId('offre-choisir-pro').click();
  await expect(page.getByTestId('choix-offre')).toContainText('Votre espace est en offre Business : la formule Pro ne lui ajouterait rien.');
  await expect(page).toHaveURL(/\/connecter-whatsapp/);
});

test('🔴 le retour de Stripe ramène au numéro, l’essai dit, même si l’offre se lit encore Free', async ({ page }) => {
  await monter(page);
  // Le premier écran pose la suite dans l'onglet ; Stripe revient ensuite sur la page de l'offre.
  await page.goto('/connecter-whatsapp?suite=demarrer');
  await expect(page.getByTestId('choix-offre')).toBeVisible();
  await page.goto('/offre?pro=recu');
  await expect(page).toHaveURL(/\/connecter-whatsapp\?suite=demarrer&pro=recu/);
  // L'étape 1 du tunnel, faite (Julien, 2026-11-17), à la place du bandeau d'avant.
  await expect(page.getByTestId('tunnel-formule')).toContainText('Formule Pro souscrite');
  await expect(page.getByTestId('tunnel-formule')).toHaveAttribute('data-statut', 'fait');
  await expect(page.getByTestId('choix-offre')).toHaveCount(0);
  await expect(page.getByTestId('qui-regle-meta')).toBeVisible();
});

test('un paiement abandonné repose la question de la formule', async ({ page }) => {
  await monter(page);
  await page.goto('/connecter-whatsapp?suite=demarrer');
  await expect(page.getByTestId('choix-offre')).toBeVisible();
  await page.goto('/offre?pro=abandon');
  await expect(page).toHaveURL(/\/connecter-whatsapp\?suite=demarrer&pro=abandon/);
  await expect(page.getByTestId('essai-pro-abandonne')).toContainText('rien n’a été prélevé');
  await expect(page.getByTestId('choix-offre')).toBeVisible();
});

test('🔴 un espace venu du choix du Pro entre dans le tunnel : après Stripe, la connexion de son numéro', async ({ page }) => {
  await monter(page);
  await page.goto('/offre?fonction=console&suite=demarrer');
  await expect(page.getByTestId('offre-raison')).toBeVisible();
  await page.goto('/offre?pro=recu');
  await expect(page).toHaveURL(/\/connecter-whatsapp\?suite=demarrer&pro=recu/);
  await expect(page.getByTestId('tunnel-formule')).toContainText('Formule Pro souscrite');
});

test('hors du tunnel, ni la question ni le renvoi : la page de l’offre reste la page de l’offre', async ({ page }) => {
  await monter(page);
  await page.goto('/connecter-whatsapp');
  // En Free, pas d'étape du paiement (2026-12-17) : l'écran se lit à l'étape du numéro.
  await expect(page.getByTestId('tunnel-numero-meta')).toBeVisible();
  await expect(page.getByTestId('choix-offre')).toHaveCount(0);
  await page.goto('/offre?pro=recu');
  await expect(page).toHaveURL(/\/offre\?pro=recu/);
});

test('un espace déjà en Pro, dans le tunnel, ne repasse pas par la formule', async ({ page }) => {
  await monter(page, { offre: 'pro' });
  await page.goto('/connecter-whatsapp?suite=demarrer');
  await expect(page.getByTestId('qui-regle-meta')).toBeVisible();
  await expect(page.getByTestId('choix-offre')).toHaveCount(0);
});

test('🔴 un statut de compte illisible rend l’écran d’avant, jamais un écran vide (jaune 1 de la relecture)', async ({ page }) => {
  await monter(page);
  await page.route((url) => url.pathname.endsWith('/account-status'), (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"panne"}' }));
  await page.goto('/connecter-whatsapp?suite=demarrer');
  // En Free, pas d'étape du paiement (2026-12-17) : l'écran d'avant est celui du numéro.
  await expect(page.getByTestId('tunnel-numero-meta')).toBeVisible();
  await expect(page.getByTestId('choix-offre')).toHaveCount(0);
});

test('🔴 un Pro payé ne revoit pas les cartes dans l’onglet, même si l’offre se lit encore Free (jaune 4 de la relecture)', async ({ page }) => {
  await monter(page);
  await page.goto('/connecter-whatsapp?suite=demarrer');
  // Le premier écran a posé la suite dans l'onglet avant que Stripe ne revienne sur la page de l'offre.
  await expect(page.getByTestId('choix-offre')).toBeVisible();
  await page.goto('/offre?pro=recu');
  await expect(page.getByTestId('tunnel-formule')).toContainText('Formule Pro souscrite');
  // « Plus tard », puis « Connecter mon numéro » : le tunnel sans le retour de Stripe, l'offre toujours lue Free.
  await page.goto('/connecter-whatsapp?suite=demarrer');
  await expect(page.getByTestId('qui-regle-meta')).toBeVisible();
  await expect(page.getByTestId('choix-offre')).toHaveCount(0);
});

test('🔴 le Solo en vente : sa carte entre la Free et le Pro, payée sur la page de Stripe (Julien, 2026-12-17)', async ({ page }) => {
  const { paiements } = await monter(page, { solo: true });
  await page.goto('/connecter-whatsapp?suite=demarrer');
  const solo = page.getByTestId('carte-offre-solo');
  await expect(solo).toContainText('Solo');
  await expect(solo).toContainText('15 €');
  await expect(solo).toContainText('par mois');
  await expect(solo).toContainText('Pour un seul utilisateur');
  // L'ordre de la vitrine : Free, Solo, Pro, puis Business et Entreprise.
  const ordre = await page.locator('[data-testid^="carte-offre-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  expect(ordre.filter((x) => x !== 'carte-offre-essai')).toEqual(['carte-offre-free', 'carte-offre-solo', 'carte-offre-pro', 'carte-offre-business', 'carte-offre-entreprise']);
  // 🔴 En carrousel (Julien, 2026-12-17) : Free, Solo et Pro dans le cadre, Business et Entreprise hors du cadre, à droite.
  const cadre = (await page.getByTestId('offre-carrousel').boundingBox())!;
  for (const f of ['free', 'solo', 'pro']) {
    const b = (await page.getByTestId(`carte-offre-${f}`).boundingBox())!;
    expect(b.x + b.width, f).toBeLessThanOrEqual(cadre.x + cadre.width + 1);
  }
  for (const f of ['business', 'entreprise']) expect((await page.getByTestId(`carte-offre-${f}`).boundingBox())!.x, f).toBeGreaterThanOrEqual(cadre.x + cadre.width);
  // En faisant défiler, elles viennent.
  await page.getByTestId('carte-offre-entreprise').scrollIntoViewIfNeeded();
  await expect(page.getByTestId('carte-offre-entreprise')).toBeInViewport();
  await page.getByTestId('offre-choisir-solo').click();
  await expect(page).toHaveURL(/checkout\.stripe\.com/);
  expect(paiements).toEqual([{ periodicite: 'mois', formule: 'solo' }]);
});

test('🔴 le premier écran accueille et propose la langue, juste sous le titre ; ensuite le tunnel reprend sa place (Julien, 2026-12-23)', async ({ page }) => {
  await monter(page, { solo: true, sansCarte: true });
  await page.goto('/connecter-whatsapp?suite=demarrer');
  await expect(page.getByTestId('accueil-tunnel')).toContainText('Bienvenue sur Messaging Me');
  const langues = page.getByTestId('choix-langue');
  await expect(langues).toBeVisible();
  // Dans l'ordre : le bonjour, le titre, la langue, les formules.
  const y = async (l: ReturnType<Page['locator']>) => (await l.boundingBox())!.y;
  const ordre = [await y(page.getByTestId('accueil-tunnel')), await y(page.getByRole('heading', { level: 1 })), await y(langues), await y(page.getByTestId('choix-offre'))];
  expect(ordre).toEqual([...ordre].sort((a, b) => a - b));
  await langues.getByRole('button', { name: 'English' }).click();
  await expect(page.getByTestId('accueil-tunnel')).toContainText('Welcome to Messaging Me');
  await expect(page.getByTestId('choix-offre')).toContainText('Everything in Free, plus:');
  await page.getByTestId('offre-choisir-free').click();
  await expect(page.getByTestId('tunnel-numero-meta')).toBeVisible();
  await expect(page.getByTestId('accueil-tunnel')).toHaveCount(0);
});

for (const essaiPossible of [true, false]) {
  test(`🔴 les prix sur une même ligne et les cartes de la même hauteur, ${essaiPossible ? 'avec' : 'sans'} l’essai (Julien, 2026-12-23)`, async ({ page }) => {
    await monter(page, { solo: true, sansCarte: true, essaiPossible });
    await page.goto('/connecter-whatsapp?suite=demarrer');
    await expect(page.getByTestId('choix-offre')).toBeVisible();
    const mesures = async (prefixe: string) => page.locator(`[data-testid^="${prefixe}"]`).evaluateAll((els) => els
      .filter((e) => e.getAttribute('data-testid') !== 'carte-offre-essai')
      .map((e) => { const r = e.getBoundingClientRect(); return { y: Math.round(r.y), h: Math.round(r.height) }; }));
    const prix = await mesures('formule-prix-');
    expect(prix).toHaveLength(5);
    expect(new Set(prix.map((p) => p.y)).size, JSON.stringify(prix)).toBe(1);
    const cartes = await mesures('carte-offre-');
    expect(new Set(cartes.map((c) => c.h)).size, JSON.stringify(cartes)).toBe(1);
  });
}

test('🔴 au survol, le détail chiffré de la formule, lu dans la grille de l’API, sans que rien ne bouge (Julien, 2026-12-23)', async ({ page }) => {
  await monter(page, { solo: true, sansCarte: true });
  await page.goto('/connecter-whatsapp?suite=demarrer');
  const detail = page.getByTestId('formule-detail-solo');
  await expect(detail).toHaveCSS('opacity', '0');
  // En vue d'abord : le survol ferait sinon défiler la page, et la mesure dirait un mouvement qui n'est pas celui de la carte.
  await page.getByTestId('carte-offre-solo').scrollIntoViewIfNeeded();
  const avant = await page.getByTestId('carte-offre-solo').boundingBox();
  await page.getByTestId('carte-offre-solo').hover();
  await expect(detail).toHaveCSS('opacity', '1');
  await expect(detail).toContainText(/1\s000/);
  await expect(detail).toContainText('90 jours');
  await expect(page.getByTestId('formule-detail-pro')).toHaveCSS('opacity', '0');
  expect(await page.getByTestId('carte-offre-solo').boundingBox()).toEqual(avant);
  // Sans souris (le clavier, le doigt) : « Le détail » fait le même échange, et le défait.
  const voir = page.getByTestId('formule-voir-detail-pro');
  await voir.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('formule-detail-pro')).toHaveCSS('opacity', '1');
  await expect(voir).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('formule-detail-pro')).toHaveCSS('opacity', '0');
});

test('🔴 les outils MCP et les points d’API de chaque formule, et leur tableau sans quitter le tunnel (Julien, 2026-12-24)', async ({ page }) => {
  await monter(page, { solo: true, sansCarte: true });
  await page.goto('/connecter-whatsapp?suite=demarrer');
  const plus = nombreOutilsMcp('solo') - nombreOutilsMcp('free');
  expect(plus).toBeGreaterThan(0);
  // Sans rien survoler : Claude Code reste dans le Solo, et y fait plus (Julien, 2026-12-24).
  await expect(page.getByTestId('formule-outils-avantage')).toHaveText(`Claude Code : ${nombreOutilsMcp('solo')} outils contre ${nombreOutilsMcp('free')}`);
  await expect(page.getByTestId('carte-offre-solo')).not.toContainText('sans IDE');
  await page.getByTestId('carte-offre-solo').hover();
  const detail = page.getByTestId('formule-detail-solo');
  await expect(detail).toHaveCSS('opacity', '1');
  await expect(detail).toContainText(`Outils MCP+${plus}${nombreOutilsMcp('solo')}`);
  await expect(detail).toContainText(`${nombrePointsApi('solo')}`);
  await page.getByTestId('formule-outils-mcp-solo').click();
  const fenetre = page.getByTestId('fenetre-outils');
  await expect(fenetre.getByRole('columnheader')).toHaveText(['Free', 'Solo', 'Pro', 'Business', 'Entreprise']);
  const FORMULES = ['free', 'solo', 'pro', 'business', 'entreprise'] as const;
  await expect(fenetre.getByTestId('outils-total-mcp').getByRole('cell')).toHaveText(FORMULES.map((f) => String(nombreOutilsMcp(f))));
  await expect(fenetre.getByTestId('outils-total-api').getByRole('cell')).toHaveText(FORMULES.map((f) => String(nombrePointsApi(f))));
  // Une famille s'ouvre sur ses outils, rangés sous la plus petite formule qui les ouvre.
  await expect(fenetre.getByText('list_hubspot_lines')).toHaveCount(0);
  await fenetre.getByRole('button', { name: 'HubSpot' }).click();
  await expect(fenetre.getByText('list_hubspot_lines')).toBeVisible();
  await expect(fenetre.getByText('Dès Business')).toBeVisible();
  await page.screenshot({ path: 'test-results/outils-par-formule.png' });
  await page.keyboard.press('Escape');
  await expect(fenetre).toHaveCount(0);
  await expect(page.getByTestId('carte-offre-solo')).toBeVisible();
  await expect(page).toHaveURL(/connecter-whatsapp/);
});

// Deux largeurs qui se cassent autrement : un petit téléphone (une carte et le bord de la suivante), un téléphone couché ou
// une tablette (deux cartes et le bord de la troisième).
for (const [nom, viewport] of [['un téléphone', { width: 360, height: 640 }], ['une tablette', { width: 768, height: 1024 }]] as const) {
  test.describe(nom, () => {
    test.use({ viewport, isMobile: true, hasTouch: true });
    test(`🔴 sur ${nom}, dans chaque langue : rien ne déborde, les prix restent alignés, et « Le détail » s’ouvre au doigt (Julien, 2026-12-23)`, async ({ page }) => {
      // En livres turques, les prix les plus longs, avec le menu des devises sous les cartes.
      await monter(page, { solo: true, sansCarte: true, devise: 'try' });
      await page.goto('/connecter-whatsapp?suite=demarrer');
      const voir = page.getByTestId('formule-voir-detail-free');
      await voir.tap();
      await expect(page.getByTestId('formule-detail-free')).toHaveCSS('opacity', '1');
      // Le tableau des outils s'ouvre au doigt et tient dans l'écran : ses colonnes défilent dans leur cadre.
      await page.getByTestId('formule-outils-mcp-free').tap();
      const fenetre = page.getByTestId('fenetre-outils');
      await fenetre.getByRole('button', { name: 'HubSpot' }).tap();
      const outil = await fenetre.getByText('list_hubspot_lines').boundingBox();
      expect(outil!.x + outil!.width).toBeLessThanOrEqual(viewport.width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
      await page.screenshot({ path: `test-results/outils-par-formule-${viewport.width}.png` });
      await page.getByTestId('modale-fermer').tap();
      await voir.tap();
      await expect(page.getByTestId('formule-detail-free')).toHaveCSS('opacity', '0');
      // Le détail fermé ne se voit pas : l'appui à sa place tombe sur la liste, il n'ouvre rien.
      const ligne = (await page.getByTestId('formule-outils-mcp-free').boundingBox())!;
      await page.touchscreen.tap(ligne.x + 10, ligne.y + ligne.height / 2);
      await expect(fenetre).toHaveCount(0);
      for (const langue of ['en', 'es', 'pt', 'de', 'it', 'tr', 'id', 'ar', 'fr']) {
        await page.getByTestId(`choix-langue-${langue}`).tap();
        await expect(page.locator('html')).toHaveAttribute('lang', new RegExp(`^${langue}`));
        await expect(page.getByTestId('formule-prix-business')).toContainText('₺');
        await expect(page.getByTestId('choix-devise-menu')).toBeVisible();
        const m = await page.evaluate(() => {
          const cartes = [...document.querySelectorAll('[data-carte-offre]')];
          return {
            deborde: document.documentElement.scrollWidth - window.innerWidth,
            prix: new Set([...document.querySelectorAll('[data-testid^="formule-prix-"]')].map((e) => Math.round(e.getBoundingClientRect().y))).size,
            largeur: Math.min(...cartes.map((c) => c.getBoundingClientRect().width)),
            sortis: cartes.flatMap((c) => [...c.querySelectorAll('p, li, dt, dd, button, a')]
              .filter((e) => e.getBoundingClientRect().right > c.getBoundingClientRect().right + 1 || e.getBoundingClientRect().left < c.getBoundingClientRect().left - 1).map((e) => e.textContent)),
          };
        });
        expect(m.deborde, langue).toBe(0);
        expect(m.prix, langue).toBe(1);
        expect(m.largeur, langue).toBeGreaterThan(270);
        expect(m.sortis, langue).toEqual([]);
      }
    });
  });
}

test('🔴 depuis la Turquie, les cartes sont en livres turques dès leur arrivée ; le menu dessous les passe en dollars (Julien, 2026-12-26)', async ({ page }) => {
  const { devises } = await monter(page, { solo: true, sansCarte: true, devise: 'eur' });
  await page.route('**/pays', (route) => route.fulfill({ json: { pays: 'TR' } }));
  // Aucun prix en euros ne passe sous les yeux de la personne avant la livre.
  await page.addInitScript(() => {
    new MutationObserver(() => {
      if ([...document.querySelectorAll('[data-carte-offre]')].some((c) => c.textContent?.includes('€'))) (window as unknown as { euro?: boolean }).euro = true;
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  await page.goto('/connecter-whatsapp?suite=demarrer');
  const prix = (f: string) => page.getByTestId(`formule-prix-${f}`);
  await expect(prix('solo')).toHaveText(/899\s₺/);
  await expect(prix('pro')).toHaveText(/2\s990\s₺/);
  await expect(prix('business')).toHaveText(/20\s990\s₺/);
  for (const carte of await page.locator('[data-carte-offre]').all()) await expect(carte).not.toContainText('€');
  expect(await page.evaluate(() => (window as unknown as { euro?: boolean }).euro)).toBeUndefined();
  expect(devises).toEqual([{ devise: 'try', choisie: false }]);
  await page.screenshot({ path: 'test-results/devise-try.png', fullPage: true });
  const menu = page.getByTestId('choix-devise-menu');
  await expect(menu).toHaveValue('try');
  await expect(menu.locator('option')).toHaveCount(DEVISES.length);
  await menu.selectOption('usd');
  await expect(prix('pro')).toHaveText(/59\s\$US/);
  await expect(menu).toHaveValue('usd');
  expect(devises).toHaveLength(2);
  expect(devises[1]).toEqual({ devise: 'usd', choisie: true });
  // Un choix fait ne se repropose pas à la page suivante.
  await page.reload();
  await expect(prix('pro')).toHaveText(/59\s\$US/);
  expect(devises).toHaveLength(2);
});

test('🔴 un choix refusé (un abonnement vient de figer la devise) se dit, et les prix restent ceux de l’espace', async ({ page }) => {
  await monter(page, { solo: true, sansCarte: true, devise: 'eur', refusDevise: { status: 409, body: { error: 'Vos abonnements se paient déjà dans une devise.', code: 'devise_figee' } } });
  await page.goto('/connecter-whatsapp?suite=demarrer');
  await page.getByTestId('choix-devise-menu').selectOption('gbp');
  await expect(page.getByTestId('choix-devise-erreur')).toContainText('déjà dans une devise');
  await expect(page.getByTestId('choix-devise-menu')).toHaveValue('eur');
  await expect(page.getByTestId('formule-prix-pro')).toHaveText(/49\s€/);
});

test('l’euro seul en vente : ni menu, ni pays demandé pour les prix, ni écriture', async ({ page }) => {
  const { devises } = await monter(page, { solo: true, sansCarte: true });
  await page.goto('/connecter-whatsapp?suite=demarrer');
  await expect(page.getByTestId('formule-prix-pro')).toHaveText(/49\s€/);
  await expect(page.getByTestId('choix-devise')).toHaveCount(0);
  expect(devises).toEqual([]);
});

test('🔴 « Voir Business et Entreprise » amène les deux dernières formules, et le même bouton ramène', async ({ page }) => {
  await monter(page, { solo: true, sansCarte: true });
  await page.goto('/connecter-whatsapp?suite=demarrer');
  await page.getByTestId('offre-defiler').click();
  await expect(page.getByTestId('carte-offre-entreprise')).toBeInViewport({ ratio: 0.9 });
  await expect(page.getByTestId('offre-defiler')).toHaveText('Revenir aux premières formules');
  await page.getByTestId('offre-defiler').click();
  await expect(page.getByTestId('carte-offre-free')).toBeInViewport({ ratio: 0.9 });
});

test('🔴 sur une fenêtre moyenne, le même bouton passe par Pro au lieu de le sauter (relecture du 2026-12-23)', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 1000 });
  await monter(page, { solo: true, sansCarte: true });
  await page.goto('/connecter-whatsapp?suite=demarrer');
  await page.getByTestId('offre-defiler').click();
  await expect(page.getByTestId('offre-choisir-pro')).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('offre-choisir-business')).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('offre-defiler')).toHaveText('Voir Business et Entreprise');
  await page.getByTestId('offre-defiler').click();
  await expect(page.getByTestId('offre-choisir-entreprise')).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('offre-defiler')).toHaveText('Revenir aux premières formules');
});

test('le Solo hors vente : pas de carte', async ({ page }) => {
  await monter(page);
  await page.goto('/connecter-whatsapp?suite=demarrer');
  await expect(page.getByTestId('carte-offre-pro')).toBeVisible();
  await expect(page.getByTestId('carte-offre-solo')).toHaveCount(0);
  // Pro se dit alors par rapport à Free : « Tout Solo » nommerait une formule que l'écran ne montre pas.
  await expect(page.getByTestId('carte-offre-pro')).toContainText('Tout Free, et en plus :');
  await expect(page.getByTestId('carte-offre-pro')).toContainText('Toute la console Messaging Me');
});

test('🔴 l’essai sans carte (2026-12-17) : « Essayer Pro 14 jours » n’ouvre aucune page de Stripe, la carte devient l’étape 1, sa fin dite', async ({ page }) => {
  const { paiements, essais } = await monter(page, { solo: true, sansCarte: true });
  await page.goto('/connecter-whatsapp?suite=demarrer');
  // Les deux essais se lisent sur leurs cartes, sans carte bancaire.
  await expect(page.getByTestId('carte-offre-pro')).toContainText('14 jours d’essai gratuit');
  await expect(page.getByTestId('carte-offre-solo')).toContainText('7 jours d’essai gratuit');
  await expect(page.getByTestId('carte-offre-pro').getByTestId('offre-sans-carte')).toHaveText('Sans carte bancaire');
  await expect(page.getByTestId('offre-choisir-solo')).toHaveText('Essayer Solo 7 jours');
  await page.screenshot({ path: 'test-results/choix-offre-essais.png', fullPage: true });
  await page.getByTestId('offre-choisir-pro').click();
  const etape = page.getByTestId('tunnel-formule');
  await expect(etape).toContainText(`Formule Pro, essai gratuit jusqu’au ${jour(dans(14))}`);
  await expect(page.getByTestId('choix-offre')).toHaveCount(0);
  await expect(page).toHaveURL(/\/connecter-whatsapp/);
  expect(essais).toEqual([{ formule: 'pro' }]);
  expect(paiements).toEqual([]);
  await page.screenshot({ path: 'test-results/choix-offre-essai-pro-etape.png', fullPage: true });
  // L'onglet rechargé : l'étape vient de l'offre relue, pas d'une mémoire de l'onglet.
  await page.reload();
  await expect(page.getByTestId('tunnel-formule')).toContainText('essai gratuit jusqu’au');
  // « Changer de formule », pendant un essai : la page Offre, où la formule se paie ou se change.
  await page.getByTestId('changer-formule').click();
  await expect(page).toHaveURL(/\/offre/);
});

test('🔴 l’essai démarre à la connexion du numéro : avant, « Changer de formule » rouvre les cartes, Solo, Pro, puis Free (Julien, 2026-12-18)', async ({ page }) => {
  const { paiements, essais, abandons } = await monter(page, { solo: true, sansCarte: true, attente: true });
  await page.goto('/connecter-whatsapp?suite=demarrer');
  await page.getByTestId('offre-choisir-solo').click();
  const etape = page.getByTestId('tunnel-formule');
  await expect(etape).toContainText('Formule Solo, essai gratuit de 7 jours dès la connexion de votre numéro');
  await expect(page.getByTestId('bandeau-essai')).toContainText('démarrera à la connexion de votre numéro WhatsApp');
  // Le numéro pas encore connecté : les cartes reviennent, sur la même page.
  await page.getByTestId('changer-formule').click();
  await expect(page.getByTestId('choix-offre')).toBeVisible();
  await expect(page).toHaveURL(/\/connecter-whatsapp/);
  await page.getByTestId('offre-choisir-pro').click();
  await expect(etape).toContainText('Formule Pro, essai gratuit de 14 jours dès la connexion de votre numéro');
  expect(essais).toEqual([{ formule: 'solo' }, { formule: 'pro' }]);
  // Et la Free : l'essai en attente s'efface chez le serveur.
  await page.getByTestId('changer-formule').click();
  await page.getByTestId('offre-choisir-free').click();
  await expect(etape).toContainText('Formule Free choisie');
  expect(abandons).toHaveLength(1);
  await expect(page.getByTestId('bandeau-essai')).toHaveCount(0);
  expect(paiements).toEqual([]);
});

test('🔴 « Essayer Solo 7 jours » : l’essai du Solo, un seul appel, l’étape 1', async ({ page }) => {
  const { paiements, essais } = await monter(page, { solo: true, sansCarte: true });
  await page.goto('/connecter-whatsapp?suite=demarrer');
  await page.getByTestId('offre-choisir-solo').click();
  await expect(page.getByTestId('tunnel-formule')).toContainText(`Formule Solo, essai gratuit jusqu’au ${jour(dans(7))}`);
  expect(essais).toEqual([{ formule: 'solo' }]);
  expect(paiements).toEqual([]);
});

test('🔴 l’essai déjà pris, sur l’API de l’essai sans carte : « Passer en Pro » et « Passer en Solo » paient chez Stripe', async ({ page }) => {
  const { paiements, essais } = await monter(page, { solo: true, sansCarte: true, essaiPossible: false });
  await page.goto('/connecter-whatsapp?suite=demarrer');
  await expect(page.getByTestId('offre-choisir-pro')).toHaveText('Passer en Pro');
  await expect(page.getByTestId('offre-choisir-solo')).toHaveText('Passer en Solo');
  await expect(page.getByTestId('offre-sans-carte')).toHaveCount(0);
  await page.getByTestId('offre-choisir-solo').click();
  await expect(page).toHaveURL(/checkout\.stripe\.com/);
  expect(essais).toEqual([]);
  expect(paiements).toEqual([{ periodicite: 'mois', formule: 'solo' }]);
});

test('un refus de l’essai se dit sur la carte, et rien ne bouge', async ({ page }) => {
  await monter(page, { solo: true, sansCarte: true });
  await page.route((url) => url.pathname.endsWith('/offre/essai'), (route) => route.fulfill({
    status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'Votre espace a déjà eu son essai gratuit : la formule se paie depuis la page Offre.', code: 'essai_deja_pris' }),
  }));
  await page.goto('/connecter-whatsapp?suite=demarrer');
  await page.getByTestId('offre-choisir-pro').click();
  await expect(page.getByTestId('choix-offre')).toContainText('déjà eu son essai gratuit');
  await expect(page.getByTestId('offre-choisir-pro')).toBeEnabled();
});
