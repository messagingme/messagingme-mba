import { test, expect, type Page } from './aide/test';
import { mockAccueil } from './support/accueil';

/**
 * LA MESURE DES PAGES D'ENTRÉE DE LA CONSOLE (plan docs/superpowers/plans/2026-12-22-mesure-des-inscriptions.md).
 *
 * 🔴 CE QUE CES TESTS TIENNENT : rien ne part chez Google ni chez Meta avant l'accord ; celui de la vitrine vaut, le même
 * écrit par un autre site non ; un client qui ouvre sa console ne voit rien ; la question ne recouvre pas un bouton au
 * téléphone ; et le cadre ne reçoit jamais le secret d'une adresse. Le contenu du cadre : `tests/mesure-entree.test.ts`.
 */
test.use({ mesure: 'a_poser' });

const VITRINE = 'https://app.messagingme.fr/';
const SESSION = { token: 'jeton-console', email: 'a@b.co', role: 'admin', tenantId: 't1' };
const TIERS = /googletagmanager\.com|google-analytics\.com|connect\.facebook\.net|facebook\.com/;

/** Les tiers simulés, et la liste de ce qui leur est demandé. */
async function monter(page: Page): Promise<{ tiers: string[]; corps: Array<{ chemin: string; corps: Record<string, unknown> }> }> {
  const tiers: string[] = [];
  const corps: Array<{ chemin: string; corps: Record<string, unknown> }> = [];
  await page.route(TIERS, (route) => {
    tiers.push(route.request().url());
    return route.fulfill({ contentType: 'application/javascript', body: '' });
  });
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname.replace('/api/backend', '');
    if (req.postData()) corps.push({ chemin, corps: req.postDataJSON() as Record<string, unknown> });
    const reponse = chemin === '/auth/config' ? { googleClientId: 'client-e2e', googleEnabled: true }
      : chemin === '/auth/google' ? { ...SESSION, user: { email: 'a@b.co', role: 'admin', tenantId: 't1' }, isNew: true } : {};
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(reponse) });
  });
  await page.route('https://accounts.google.com/gsi/client', (route) => route.fulfill({
    contentType: 'application/javascript',
    body: `window.google = { accounts: { id: { initialize: function (c) { window.__g = c.callback; }, renderButton: function (el) {
      var b = document.createElement('button'); b.type = 'button'; b.textContent = 'Google (simulé)'; b.setAttribute('data-testid', 'google-simule');
      b.onclick = function () { window.__g({ credential: 'jeton-google-e2e' }); }; el.appendChild(b); } } } };`,
  }));
  return { tiers, corps };
}

/** Un accord complet, gardé avant l'arrivée sur la page. */
const accepterDAvance = (page: Page) => page.addInitScript(() => {
  window.localStorage.setItem('mm-consentement', JSON.stringify({ mesure: true, pub: true, le: new Date().toISOString(), v: 2 }));
});
const question = (page: Page) => page.getByTestId('question-mesure');
const cadre = (page: Page) => page.locator('iframe[data-mesure]');
const caseMeta = (page: Page) => page.getByTestId('case-partage-meta');

test.describe('La mesure des pages d’entrée', () => {
  test('🔴 sans réponse : la question se pose, rien ne part ; « Tout refuser » la ferme et rien ne part non plus', async ({ page }) => {
    const { tiers } = await monter(page);
    await page.goto('/signup');
    await expect(question(page)).toBeVisible();
    await expect(caseMeta(page)).toBeVisible();
    await expect(cadre(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Tout refuser' }).click();
    await expect(question(page)).toHaveCount(0);
    await expect(cadre(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('gerer-cookies')).toBeVisible();
    await expect(question(page)).toHaveCount(0);
    expect(tiers).toEqual([]);
  });

  test('🔴 « Tout accepter » : les deux outils se chargent, la case disparaît, et l’accord part avec le compte, dit « bannière »', async ({ page }) => {
    const { tiers, corps } = await monter(page);
    await page.goto('/signup');
    await page.getByRole('button', { name: 'Tout accepter' }).click();
    await expect(cadre(page)).toHaveAttribute('src', '/mesure.html?page=%2Fsignup');
    await expect.poll(() => tiers.map((u) => new URL(u).hostname).sort()).toEqual(['connect.facebook.net', 'www.googletagmanager.com']);
    await expect(caseMeta(page)).toHaveCount(0);
    await page.getByTestId('google-simule').click();
    await expect.poll(() => corps.find((c) => c.chemin === '/auth/google')?.corps).toEqual({
      idToken: 'jeton-google-e2e', langue: 'fr', provenance: 'direct | /signup', pub: { accord: true, banniere: true },
    });
  });

  test('🔴 l’accord donné sur la vitrine vaut ici : pas de seconde question, et l’adresse ne le garde pas', async ({ page }) => {
    const { tiers } = await monter(page);
    await page.goto('/signup?offre=pro&accord=mp&src=google.com%20%7C%20%2Ftarifs%2F&fbp=fb.1.1793300000000.42', { referer: VITRINE });
    await expect(cadre(page)).toHaveAttribute('src', /fbp=fb\.1\.1793300000000\.42/);
    await expect(question(page)).toHaveCount(0);
    await expect.poll(() => tiers.length).toBe(2);
    await expect(page).toHaveURL(/\/signup\?offre=pro&fbp=/);
    expect(page.url()).not.toContain('accord=');
  });

  test('🔴 le même accord écrit par un autre site ne vaut rien : la question se pose et rien ne part', async ({ page }) => {
    const { tiers } = await monter(page);
    await page.goto('/signup?accord=mp', { referer: 'https://exemple.fr/' });
    await expect(question(page)).toBeVisible();
    await expect(cadre(page)).toHaveCount(0);
    expect(tiers).toEqual([]);
  });

  test('un refus sur la vitrine vaut ici : pas de question, rien ne part, et la case reste proposée', async ({ page }) => {
    const { tiers } = await monter(page);
    await page.goto('/signup?accord=0', { referer: VITRINE });
    await expect(caseMeta(page)).toBeVisible();
    await expect(question(page)).toHaveCount(0);
    expect(tiers).toEqual([]);
  });

  test('🔴 /login : aucune question à qui ouvre sa console ; un visiteur venu du site, si', async ({ page }) => {
    await monter(page);
    await page.goto('/login');
    await expect(page.locator('input[type="password"]')).toBeVisible();
    await expect(question(page)).toHaveCount(0);
    await page.goto('/login', { referer: VITRINE });
    await expect(question(page)).toBeVisible();
  });

  test('🔴 le jeton d’un lien d’inscription n’entre pas dans le cadre', async ({ page }) => {
    await monter(page);
    await page.goto('/signup/confirm/jeton-tres-secret?accord=mp', { referer: VITRINE });
    await expect(cadre(page)).toHaveAttribute('src', '/mesure.html?page=%2Fsignup%2Fconfirm');
    await expect(cadre(page)).toHaveAttribute('referrerpolicy', 'no-referrer');
  });

  test('🔴 au téléphone, la question ne prend pas la place du bouton d’inscription', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await monter(page);
    await page.goto('/signup');
    await expect(question(page)).toBeVisible();
    await page.locator('input[type="email"]').fill('a@b.co');
    // Un clic à blanc échoue si un autre élément recouvre le bouton.
    await page.getByRole('button', { name: /^Continuer$/ }).click({ trial: true });
    await page.getByTestId('google-simule').click({ trial: true });
  });

  test('🔴 un espace dont le numéro est connecté n’est jamais mesuré, même avec un accord', async ({ page }) => {
    await accepterDAvance(page);
    const { tiers } = await monter(page);
    await mockAccueil(page);
    await page.goto('/connecter-whatsapp');
    await expect(page.getByText(/Votre numéro WhatsApp est connecté/)).toBeVisible();
    await expect(cadre(page)).toHaveCount(0);
    await expect(page.getByTestId('gerer-cookies')).toHaveCount(0);
    expect(tiers).toEqual([]);
  });

  test('un espace sans numéro l’est sur la page du numéro, et plus dès qu’il en sort', async ({ page }) => {
    await accepterDAvance(page);
    await monter(page);
    await mockAccueil(page, { account: { hasNumber: false, phoneNumberId: null, number: null, numberStatus: null, codeVerificationStatus: null, status: { dot: 'grey', label: 'Aucun numéro', reason: 'Aucun numéro' } } });
    await page.goto('/connecter-whatsapp');
    await expect(cadre(page)).toHaveAttribute('src', '/mesure.html?page=%2Fconnecter-whatsapp');
    await page.goto('/accueil');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(cadre(page)).toHaveCount(0);
  });
});
