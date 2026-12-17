import { test, expect, type Page } from './aide/test';

/**
 * L'ESSAI GRATUIT SANS CARTE DANS LA CONSOLE (spec `docs/superpowers/specs/2026-12-17-essai-sans-carte-design.md`, lot B) :
 * formule Solo 7 jours, formule Pro 14 jours, sans carte ni page de Stripe. La page Offre l'ouvre d'un clic, puis dit sa
 * fin et où payer ; un bandeau le rappelle sur toutes les pages. Une API d'avant l'essai sans carte (la vue sans
 * `joursSolo`) garde la page d'avant. Le serveur est simulé, rien ne part chez Stripe.
 */
const TENANT = 't-e2e';
const session = (role: 'admin' | 'member') => ({ token: 'e2e-token', email: `${role}@e2e.test`, role, tenantId: TENANT });
const PRO = ['inbox', 'scenarios', 'statistiques', 'email', 'console', 'assistants'];
const limites = (o: 'free' | 'solo' | 'pro') => ({
  utilisateurs: o === 'pro' ? 3 : 1, admins: o === 'pro' ? null : 1, contacts: o === 'free' ? 100 : o === 'solo' ? 250 : 1000,
  envoisModelesMois: o === 'pro' ? null : 1000, automations: o === 'pro' ? null : 10, suppressionsJour: o === 'pro' ? null : 10,
  adressesWebhook: o === 'pro' ? 5 : 1, journalWebhooksJours: o === 'pro' ? 30 : 3, conservationJours: o === 'pro' ? 60 : 30,
  badge: o === 'free', numeroInclus: o === 'pro', stockageOctets: o === 'free' ? 0 : o === 'solo' ? 25 * 1024 * 1024 : 100 * 1024 * 1024,
});
const GRILLE = {
  free: { fonctions: [], limites: limites('free') }, solo: { fonctions: PRO, limites: limites('solo') },
  pro: { fonctions: PRO, limites: limites('pro') }, entreprise: { fonctions: PRO, limites: limites('pro') },
};
/** À midi UTC, dans `n` jours : le même jour du calendrier pour le navigateur et pour ce fichier, quel que soit le fuseau. */
const dans = (n: number): string => {
  const d = new Date(Date.now() + n * 86_400_000);
  d.setUTCHours(12, 0, 0, 0);
  return d.toISOString();
};
const jour = (iso: string): string => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
type Essai = { possible: boolean; finLe: string | null; formule: 'solo' | 'pro' | null };
const vue = (o: 'free' | 'solo' | 'pro', essai: Essai | 'api-d-avant') => ({
  offre: o, fonctions: o === 'free' ? [] : PRO, limites: limites(o),
  usage: { envoisModelesMois: o === 'pro' ? null : 12, contacts: 40, automations: 1, membres: 1 },
  grille: GRILLE, prixPro: { moisCentimes: 4900, anCentimes: 49000 }, prixSolo: { moisCentimes: 1500, anCentimes: 15000 },
  upgradeUrl: 'https://console.e2e.test/offre', abonnement: null, sieges: null, suiteDuNumero: null,
  essai: essai === 'api-d-avant' ? { jours: 14, possible: true, finLe: null } : { jours: 14, joursSolo: 7, ...essai },
});
const CHECKOUT = 'https://checkout.stripe.com/c/pay/cs_e2e_essai';

/** Le serveur : l'offre (qui change quand l'essai s'ouvre), l'essai, le paiement. */
async function monter(page: Page, depart: ReturnType<typeof vue>, role: 'admin' | 'member' = 'admin') {
  let offre = depart;
  const essais: unknown[] = [];
  const paiements: unknown[] = [];
  await page.route(/^https:\/\/(checkout|billing)\.stripe\.com\//, (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Stripe</h1>' }));
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), session(role));
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname;
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (req.method() === 'POST' && chemin.endsWith('/offre/essai')) {
      const corps = req.postDataJSON() as { formule: 'solo' | 'pro' };
      essais.push(corps);
      const finLe = dans(corps.formule === 'solo' ? 7 : 14);
      offre = vue(corps.formule, { possible: false, finLe, formule: corps.formule });
      return json({ formule: corps.formule, finLe, nouveau: true });
    }
    if (req.method() === 'POST' && chemin.endsWith('/offre/paiement')) {
      paiements.push(req.postDataJSON());
      return json({ url: CHECKOUT, portail: false });
    }
    if (chemin.endsWith('/offre')) return json(offre);
    if (chemin.endsWith('/me')) return json({ email: `${role}@e2e.test`, name: 'Jean Test', role });
    return json({});
  });
  return { essais, paiements };
}

const capture = (page: Page, nom: string) => page.screenshot({ path: `test-results/essai-sans-carte-${nom}.png`, fullPage: true });

test('🔴 une Free qui y a droit essaie la formule Pro d’un clic, sans page de Stripe, puis lit la fin de son essai et où payer', async ({ page }) => {
  const m = await monter(page, vue('free', { possible: true, finLe: null, formule: null }));
  await page.goto('/offre');
  // L'essai remplace le paiement : le serveur ouvrirait l'essai de toute façon, la page le dit.
  await expect(page.getByTestId('offre-essayer-pro')).toHaveText('Essayer Pro 14 jours');
  await expect(page.getByTestId('offre-essai')).toContainText('sans carte');
  await expect(page.getByTestId('offre-payer-mois')).toHaveCount(0);
  await capture(page, 'offre-free');
  await page.getByTestId('offre-essayer-pro').click();
  const bloc = page.getByTestId('offre-essai-en-cours');
  await expect(bloc).toContainText(`Essai gratuit de la formule Pro jusqu’au ${jour(dans(14))}`);
  await expect(bloc).toContainText('Free');
  expect(m.essais).toEqual([{ formule: 'pro' }]);
  expect(m.paiements).toEqual([]);
  await expect(page).toHaveURL(/\/offre/);
  await expect(page.getByTestId('offre-actuelle')).toHaveText('Pro');
  // Rien d'un abonnement Stripe qui n'existe pas : ni « le premier paiement a lieu ce jour-là », ni le portail.
  await expect(page.getByTestId('offre-essai-fin')).toHaveCount(0);
  await expect(page.getByTestId('offre-portail')).toHaveCount(0);
  await capture(page, 'offre-essai-pro');
  // Payer, au mois ou à l'année : la page de Stripe.
  await bloc.getByTestId('offre-essai-payer-an').click();
  await expect(page).toHaveURL(/checkout\.stripe\.com/);
  expect(m.paiements).toEqual([{ periodicite: 'an' }]);
});

test('🔴 le Solo s’essaie 7 jours ; pendant son essai, payer le Solo ou passer en Pro mènent chez Stripe', async ({ page }) => {
  const m = await monter(page, vue('free', { possible: true, finLe: null, formule: null }));
  await page.goto('/offre');
  await expect(page.getByTestId('offre-solo')).not.toContainText('sans essai');
  await expect(page.getByTestId('offre-solo-essayer')).toHaveText('Essayer Solo 7 jours');
  await expect(page.getByTestId('offre-solo-mois')).toHaveCount(0);
  await page.getByTestId('offre-solo-essayer').click();
  const bloc = page.getByTestId('offre-essai-en-cours');
  await expect(bloc).toContainText(`Essai gratuit de la formule Solo jusqu’au ${jour(dans(7))}`);
  expect(m.essais).toEqual([{ formule: 'solo' }]);
  // La montée au prorata demande un abonnement : pendant l'essai, elle ne se propose pas.
  await expect(page.getByTestId('offre-solo-passer-pro')).toHaveCount(0);
  await capture(page, 'offre-essai-solo');
  await bloc.getByTestId('offre-essai-payer-mois').click();
  await expect(page).toHaveURL(/checkout\.stripe\.com/);
  expect(m.paiements).toEqual([{ periodicite: 'mois', formule: 'solo' }]);
  await page.goBack();
  await page.getByTestId('offre-essai-en-cours').getByTestId('offre-essai-autre').click();
  await expect(page).toHaveURL(/checkout\.stripe\.com/);
  expect(m.paiements).toEqual([{ periodicite: 'mois', formule: 'solo' }, { periodicite: 'mois' }]);
});

test('🔴 le bandeau de l’essai, sur toutes les pages : sa fin, et « Payer la formule » pour un administrateur', async ({ page }) => {
  const fin = dans(5);
  await monter(page, vue('pro', { possible: false, finLe: fin, formule: 'pro' }));
  await page.goto('/contacts');
  const bandeau = page.getByTestId('bandeau-essai');
  await expect(bandeau).toContainText(`Essai gratuit de la formule Pro jusqu’au ${jour(fin)}`);
  await expect(bandeau.getByTestId('bandeau-essai-payer')).toHaveText('Payer la formule Pro');
  await capture(page, 'bandeau');
  await bandeau.getByTestId('bandeau-essai-payer').click();
  await expect(page).toHaveURL(/\/offre#payer$/);
  await expect(page.getByTestId('offre-essai-en-cours')).toBeVisible();
});

test('un membre lit le bandeau sans le bouton ; hors essai, ou l’essai fini, aucun bandeau', async ({ page }) => {
  await monter(page, vue('solo', { possible: false, finLe: dans(3), formule: 'solo' }), 'member');
  await page.goto('/contacts');
  await expect(page.getByTestId('bandeau-essai')).toContainText('formule Solo');
  await expect(page.getByTestId('bandeau-essai-payer')).toHaveCount(0);

  const sans = await page.context().newPage();
  await monter(sans, vue('free', { possible: false, finLe: dans(-1), formule: null }));
  await sans.goto('/offre');
  await expect(sans.getByTestId('offre-actuelle')).toHaveText('Free');
  await expect(sans.getByTestId('bandeau-essai')).toHaveCount(0);
});

test('🔴 une API d’avant l’essai sans carte garde la page d’avant : le paiement, et l’essai avec carte annoncé', async ({ page }) => {
  const m = await monter(page, vue('free', 'api-d-avant'));
  await page.goto('/offre');
  await expect(page.getByTestId('offre-payer-mois')).toBeVisible();
  await expect(page.getByTestId('offre-essayer-pro')).toHaveCount(0);
  await expect(page.getByTestId('offre-solo-mois')).toBeVisible();
  await expect(page.getByTestId('offre-solo-essayer')).toHaveCount(0);
  await expect(page.getByTestId('offre-essai')).toContainText('la carte est demandée');
  await expect(page.getByTestId('bandeau-essai')).toHaveCount(0);
  expect(m.essais).toEqual([]);
});

test('🔴 au retour d’un paiement fait pendant l’essai, la page ne propose pas de payer une seconde fois (relecture du lot B)', async ({ page }) => {
  // Le webhook n'a pas encore fini l'essai : la vue le dit toujours en cours.
  const m = await monter(page, vue('pro', { possible: false, finLe: dans(6), formule: 'pro' }));
  await page.goto('/offre?pro=recu');
  await expect(page.getByTestId('offre-paiement-recu')).toBeVisible();
  await expect(page.getByTestId('offre-essai-en-cours')).toHaveCount(0);
  await expect(page.getByTestId('offre-essai-payer-mois')).toHaveCount(0);
  expect(m.paiements).toEqual([]);
});

test('un essai déjà pris, revenu en Free : le paiement, sans essai', async ({ page }) => {
  await monter(page, vue('free', { possible: false, finLe: null, formule: null }));
  await page.goto('/offre');
  await expect(page.getByTestId('offre-payer-mois')).toBeVisible();
  await expect(page.getByTestId('offre-essayer-pro')).toHaveCount(0);
  await expect(page.getByTestId('offre-essai')).toHaveCount(0);
  await expect(page.getByTestId('offre-solo-mois')).toBeVisible();
});

/**
 * L'ESSAI TERMINÉ SANS PAIEMENT (2026-12-18, Julien : « quand on arrive à la date tout se bloque, et là faudra déterminer
 * l'ux/ui qui permet au mec d'aller payer pour débloquer »). L'espace est revenu en formule Free, sa console est fermée :
 * à la place du verrou ordinaire, l'écran dit que l'essai est terminé, que rien n'est effacé, et fait payer d'un clic.
 */
const terminee = (formule: 'solo' | 'pro', finLe: string) => {
  const v = vue('free', { possible: false, finLe: null, formule: null });
  return { ...v, usage: { ...v.usage, contacts: 420 }, essai: { ...v.essai, termine: { formule, finLe } } };
};

test('🔴 l’essai terminé : la console fermée dit « Votre essai est terminé », rien n’est effacé, et le paiement est à un clic', async ({ page }) => {
  const fin = dans(-3);
  const m = await monter(page, terminee('pro', fin) as never);
  await page.goto('/inbox');
  const ecran = page.getByTestId('essai-termine');
  await expect(ecran).toContainText('Votre essai de la formule Pro est terminé');
  await expect(ecran).toContainText(`Depuis le ${jour(fin)}`);
  await expect(ecran).toContainText('Rien n’est effacé');
  await expect(ecran).toContainText('420 contacts');
  // Le verrou ordinaire (« Cet écran fait partie de l'offre Pro ») ne se montre pas à sa place, ni le bandeau en double.
  await expect(page.getByTestId('encart-offre')).toHaveCount(0);
  await expect(page.getByTestId('bandeau-essai')).toHaveCount(0);
  await expect(ecran.getByTestId('essai-termine-free')).toHaveAttribute('href', '/accueil');
  await capture(page, 'termine-ecran');
  await ecran.getByTestId('essai-termine-payer-an').click();
  await expect(page).toHaveURL(/checkout\.stripe\.com/);
  expect(m.paiements).toEqual([{ periodicite: 'an' }]);
});

test('🔴 l’essai Solo terminé : payer le Solo, ou passer en Pro ; un membre est invité à prévenir un administrateur', async ({ page }) => {
  const fin = dans(-1);
  const m = await monter(page, terminee('solo', fin) as never);
  await page.goto('/contacts');
  const ecran = page.getByTestId('essai-termine');
  await expect(ecran).toContainText('Votre essai de la formule Solo est terminé');
  await ecran.getByTestId('essai-termine-payer-mois').click();
  await expect(page).toHaveURL(/checkout\.stripe\.com/);
  expect(m.paiements).toEqual([{ periodicite: 'mois', formule: 'solo' }]);

  const membre = await page.context().newPage();
  await monter(membre, terminee('pro', fin) as never, 'member');
  await membre.goto('/inbox');
  await expect(membre.getByTestId('essai-termine')).toContainText('administrateur');
  await expect(membre.getByTestId('essai-termine-payer-mois')).toHaveCount(0);
});

test('🔴 l’essai terminé, sur les pages restées ouvertes : le bandeau le dit et mène au paiement de la page Offre', async ({ page }) => {
  const fin = dans(-3);
  await monter(page, terminee('pro', fin) as never);
  await page.goto('/offre');
  const bandeau = page.getByTestId('bandeau-essai');
  await expect(bandeau).toHaveAttribute('data-etat', 'termine');
  await expect(bandeau).toContainText(`Votre essai de la formule Pro s’est terminé le ${jour(fin)}`);
  await expect(bandeau.getByTestId('bandeau-essai-payer')).toHaveText('Reprendre la formule Pro');
  // La page Offre : le paiement ordinaire d'une Free (mensuel, annuel), sous l'ancre du bandeau.
  await bandeau.getByTestId('bandeau-essai-payer').click();
  await expect(page).toHaveURL(/\/offre#payer$/);
  await expect(page.locator('#payer').getByTestId('offre-payer-mois')).toBeVisible();
  await capture(page, 'termine-offre');
});

test('🔴 un écran que la formule essayée n’ouvrirait pas garde le verrou ordinaire ; le bandeau se tait trente jours après la fin', async ({ page }) => {
  await monter(page, terminee('pro', dans(-3)) as never);
  // Les publicités ne sont pas dans la formule Pro de cette grille : « reprenez la formule Pro » n'y promettrait rien.
  await page.goto('/publicites');
  await expect(page.getByTestId('encart-offre')).toBeVisible();
  await expect(page.getByTestId('essai-termine')).toHaveCount(0);
  await expect(page.getByTestId('bandeau-essai')).toHaveAttribute('data-etat', 'termine');

  const ancien = await page.context().newPage();
  await monter(ancien, terminee('pro', dans(-40)) as never);
  await ancien.goto('/offre');
  await expect(ancien.getByTestId('offre-actuelle')).toHaveText('Free');
  await expect(ancien.getByTestId('bandeau-essai')).toHaveCount(0);
  // L'écran d'une page fermée, lui, reste : il remplace un verrou par plus utile, il ne relance personne.
  await ancien.goto('/inbox');
  await expect(ancien.getByTestId('essai-termine')).toBeVisible();
});

test('un espace en Free qui n’a jamais eu d’essai garde le verrou ordinaire, sans bandeau', async ({ page }) => {
  await monter(page, vue('free', { possible: true, finLe: null, formule: null }));
  await page.goto('/inbox');
  await expect(page.getByTestId('encart-offre')).toBeVisible();
  await expect(page.getByTestId('essai-termine')).toHaveCount(0);
  await expect(page.getByTestId('bandeau-essai')).toHaveCount(0);
});
