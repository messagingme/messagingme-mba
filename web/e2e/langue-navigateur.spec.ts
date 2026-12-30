import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type Page } from './aide/test';

/**
 * LA LANGUE À L'OUVERTURE DE LA CONSOLE (aide à la connexion, lot 2, puis plan 2026-12-22-console-six-langues) : la langue du
 * navigateur si c'est l'une des nôtres, sinon celle du pays de l'IP, sinon l'anglais. Un lien `?lang=` et un choix mémorisé
 * l'emportent, et ni le navigateur ni le pays ne sont JAMAIS mémorisés (la règle : `langueInitiale`, `lib/locale.ts`). La
 * page de choix : `/autoriser` sans demande, qui s'affiche sans aucun appel à l'API.
 */
const FR = 'Relancez la connexion depuis votre application';
const EN = 'Start the connection again from your application';
/** D'autres écrans finissent par la même phrase : c'est son début qui désigne celle de cette page. */
const DEBUT = 'This page opens from your application';

/** Le texte de la page dans une langue neuve, lu dans son dictionnaire : le test suit une traduction retouchée. */
function traduit(langue: 'es' | 'pt' | 'de' | 'it' | 'tr' | 'id'): string {
  const dico = JSON.parse(readFileSync(join(__dirname, '..', 'lib', 'langues', `${langue}.json`), 'utf8')) as Record<string, string>;
  const cle = Object.keys(dico).find((k) => k.startsWith(DEBUT) && k.includes(EN));
  if (!cle) throw new Error(`« ${DEBUT}… ${EN} » n’est pas traduit en ${langue}`);
  return dico[cle]!;
}
async function pays(page: Page, code: string | null): Promise<void> {
  await page.route('**/pays', (route) => route.fulfill({ json: { pays: code } }));
}

async function ouvrir(page: Page, adresse = '/autoriser'): Promise<void> {
  await page.route('**/api/backend/**', (route) => route.fulfill({ contentType: 'application/json', body: '{}' }));
  await page.goto(adresse);
}
const memorisee = (page: Page): Promise<string | null> => page.evaluate(() => window.localStorage.getItem('mba_locale'));

test.describe('un navigateur en anglais', () => {
  test.use({ locale: 'en-US' });

  test('🔴 l’écran d’autorisation s’ouvre en anglais, le document se déclare anglais, et rien n’est mémorisé', async ({ page }) => {
    await ouvrir(page);
    await expect(page.getByTestId('autoriser-absente')).toContainText(EN);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    expect(await memorisee(page)).toBeNull();
  });

  test('un choix mémorisé en français l’emporte sur le navigateur', async ({ page }) => {
    await page.addInitScript(() => window.localStorage.setItem('mba_locale', 'fr'));
    await ouvrir(page);
    await expect(page.getByTestId('autoriser-absente')).toContainText(FR);
  });

  test('un lien `?lang=fr` l’emporte aussi, devient le choix mémorisé, puis quitte l’adresse', async ({ page }) => {
    await ouvrir(page, '/autoriser?lang=fr');
    await expect(page.getByTestId('autoriser-absente')).toContainText(FR);
    expect(await memorisee(page)).toBe('fr');
    // Resté dans l'adresse, il contredirait une bascule ultérieure (jaune A2 de la relecture du lot 2).
    await expect(page).toHaveURL(/\/autoriser$/);
    // Et le français tient au rechargement, porté par le choix mémorisé.
    await page.reload();
    await expect(page.getByTestId('autoriser-absente')).toContainText(FR);
  });
});

test.describe('un navigateur en allemand', () => {
  test.use({ locale: 'de-DE' });

  test('🔴 l’allemand, sans demander le pays, et rien n’est mémorisé', async ({ page }) => {
    let demandes = 0;
    await page.route('**/pays', (route) => { demandes += 1; return route.fulfill({ json: { pays: 'FR' } }); });
    await ouvrir(page);
    await expect(page.getByTestId('autoriser-absente')).toContainText(traduit('de'));
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    expect(demandes).toBe(0);
    expect(await memorisee(page)).toBeNull();
  });
});

// Une langue que la vitrine ne parle pas encore (`VITRINE`, `lib/locale.ts`) : l'anglais du lien y est subi, pas choisi. Le jour où elle a son site, prendre la suivante.
test.describe('un navigateur en turc', () => {
  test.use({ locale: 'tr-TR' });

  test('🔴 venu de la vitrine anglaise (`?lang=en`), il lit le turc, et le paramètre quitte l’adresse', async ({ page }) => {
    await ouvrir(page, '/autoriser?lang=en');
    await expect(page.getByTestId('autoriser-absente')).toContainText(traduit('tr'));
    await expect(page).toHaveURL(/\/autoriser$/);
    expect(await memorisee(page)).toBeNull();
  });
});

test.describe('un navigateur dans une langue que la console ne parle pas', () => {
  test.use({ locale: 'nl-NL' });

  test('🔴 au Brésil, le portugais, sans rien mémoriser', async ({ page }) => {
    await pays(page, 'BR');
    await ouvrir(page);
    await expect(page.getByTestId('autoriser-absente')).toContainText(traduit('pt'));
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
    expect(await memorisee(page)).toBeNull();
  });

  test('🔴 en Turquie, le turc', async ({ page }) => {
    await pays(page, 'TR');
    await ouvrir(page);
    await expect(page.getByTestId('autoriser-absente')).toContainText(traduit('tr'));
    await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
  });

  test('🔴 en Indonésie, l’indonésien', async ({ page }) => {
    await pays(page, 'ID');
    await ouvrir(page);
    await expect(page.getByTestId('autoriser-absente')).toContainText(traduit('id'));
    await expect(page.locator('html')).toHaveAttribute('lang', 'id');
  });

  test('🔴 aux Pays-Bas, l’anglais', async ({ page }) => {
    await pays(page, 'NL');
    await ouvrir(page);
    await expect(page.getByTestId('autoriser-absente')).toContainText(EN);
  });

  test('🔴 un pays inconnu ou une route en panne : l’anglais', async ({ page }) => {
    await page.route('**/pays', (route) => route.abort());
    await ouvrir(page);
    await expect(page.getByTestId('autoriser-absente')).toContainText(EN);
  });

  test('la vraie route du pays, hors de Vercel, ne dit rien, et n’est jamais gardée en cache', async ({ page }) => {
    const r = await page.request.get('/pays');
    expect(await r.json()).toEqual({ pays: null });
    expect(r.headers()['cache-control']).toContain('no-store');
  });
});

test.describe('un navigateur en français (celui de la configuration)', () => {
  test('le français, et rien n’est mémorisé', async ({ page }) => {
    await ouvrir(page);
    await expect(page.getByTestId('autoriser-absente')).toContainText(FR);
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    expect(await memorisee(page)).toBeNull();
  });
});
