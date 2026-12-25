import { test, expect, type Page } from './aide/test';
import { pasDeDebordement } from './aide/largeur';

/**
 * L'ARABE NE COUVRE QUE L'ARRIVÉE (décision de Julien, 2026-12-25) : l'inscription, la connexion et le tunnel du numéro, de
 * droite à gauche. Le menu et l'entête restent en anglais, de gauche à droite, comme tout le reste de la console. La règle :
 * `estPartielle` (`lib/partage/langues.ts`) et `ZoneLangue` (`lib/i18n.tsx`).
 */
const ARABE = /[\u0600-\u06FF]/;
const LARGEURS = [360, 768, 1280];
/** La zone de `<main>` : son premier enfant, en `display: contents`. */
const zone = (page: Page) => page.locator('main > div[dir]').or(page.locator('div[dir]:has(> main)')).first();

async function monter(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.setItem('mba_locale', 'ar');
    window.localStorage.setItem('mba.session', JSON.stringify({ token: 't', email: 'lea@e2e.test', role: 'admin', tenantId: 't-e2e' }));
  });
  await page.route('**/api/backend/**', (route) => {
    const url = route.request().url();
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (url.endsWith('/me')) return json({ email: 'lea@e2e.test', name: 'Léa', role: 'admin' });
    if (url.endsWith('/account-status')) return json({ hasNumber: false, number: null });
    if (url.endsWith('/demarrage')) return json({ numero: false, outil: false, scenarioOuCampagne: false, agent: false, bulle: false });
    if (url.endsWith('/embedded-signup/config')) return json({ enabled: true, appId: 'app-e2e', configId: 'cfg-e2e', graphVersion: 'v25.0' });
    return json({ error: 'non simulé' }, 404);
  });
}

test.describe('un navigateur en arabe', () => {
  test.use({ locale: 'ar-SA' });

  for (const adresse of ['/signup', '/login', '/forgot']) {
    test(`🔴 ${adresse} s’ouvre en arabe, de droite à gauche, sans déborder`, async ({ page }) => {
      await page.route('**/pays', (route) => route.fulfill({ json: { pays: 'SA' } }));
      await page.route('**/api/backend/**', (route) => route.fulfill({ contentType: 'application/json', body: '{}' }));
      await page.goto(adresse);
      await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
      await expect(zone(page)).toHaveAttribute('dir', 'rtl');
      await expect(page.locator('main')).toContainText(ARABE);
      for (const width of LARGEURS) {
        await page.setViewportSize({ width, height: 900 });
        await pasDeDebordement(page);
      }
    });
  }

  test('🔴 au Maroc, la console entière en français vaut mieux qu’un tunnel en arabe suivi de l’anglais', async ({ page }) => {
    await page.route('**/pays', (route) => route.fulfill({ json: { pays: 'MA' } }));
    await page.route('**/api/backend/**', (route) => route.fulfill({ contentType: 'application/json', body: '{}' }));
    await page.goto('/signup');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(page.locator('[dir="rtl"]')).toHaveCount(0);
  });
});

test('🔴 le tunnel en arabe, de droite à gauche ; le menu et l’entête en anglais, à leur place', async ({ page }) => {
  await monter(page);
  await page.goto('/connecter-whatsapp');
  await expect(zone(page)).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('main')).toContainText(ARABE);
  await expect(page.locator('main').locator('h1, h2').first()).toHaveCSS('direction', 'rtl');
  const menu = page.locator('aside').first();
  await expect(menu).toHaveCSS('direction', 'ltr');
  await expect(menu).not.toContainText(ARABE);
  await expect(menu).toContainText('Home');
  for (const width of LARGEURS) {
    await page.setViewportSize({ width, height: 900 });
    await pasDeDebordement(page);
  }
});

test('🔴 passé l’arrivée, la console est en anglais, de gauche à droite', async ({ page }) => {
  await monter(page);
  await page.goto('/accueil');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('aside').first()).toContainText('Home');
  await expect(page.locator('main')).not.toContainText(ARABE);
  await expect(page.locator('main [dir="rtl"]')).toHaveCount(0);
});
