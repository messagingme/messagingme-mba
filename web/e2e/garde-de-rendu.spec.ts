import { test, expect, type Page } from './aide/test';

/**
 * Le filet de rendu (`components/GardeDeRendu.tsx`) : un écran qui lève le dit, le menu reste, et la suite se relève. Le reste
 * (le panneau du CSM, le contenu de l'écran Contacts) est dans `csm-panneau.spec.ts`.
 */
const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };
const AGENT = { id: '3e1f0c52-0000-4000-8000-0000000000aa', label: 'Conseiller séjours', status: 'draft', sorties: [], modele: 'anthropic/claude-haiku-4.5' };

async function monter(page: Page, agents: () => unknown[]) {
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const url = new URL(route.request().url());
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (url.pathname.endsWith('/agents')) return json({ agents: agents() });
    if (url.pathname.endsWith('/me')) return json({ email: 'admin@e2e.test', name: 'Jean Test', role: 'admin' });
    return json({});
  });
}

test.describe('Le filet de rendu', () => {
  test('🔴 la garde se relève quand seule la fin de l’adresse change, et l’erreur reste signalée au navigateur', async ({ page }) => {
    const erreurs: string[] = [];
    page.on('pageerror', (e) => erreurs.push(e.message));
    let casse = true;
    // Un nom qui n'est pas un texte : ce que rend un serveur qui se trompe.
    await monter(page, () => [casse ? { ...AGENT, label: { fr: 'x' } } : AGENT]);
    await page.goto('/agents?tab=construction');
    await expect(page.getByTestId('ecran-tombe')).toBeVisible();
    // D'autres essais jugent un écran planté à cette erreur : attrapée, elle ne doit pas se taire.
    await expect.poll(() => erreurs.length).toBeGreaterThan(0);
    casse = false;
    await page.locator('a[href="/agents"]').first().click();
    await expect(page).toHaveURL(/\/agents$/);
    await expect(page.getByTestId('ecran-tombe')).toHaveCount(0);
    await expect(page.getByText('Conseiller séjours').first()).toBeVisible();
  });

  test('🔴 la bulle d’aide qui tombe disparaît seule, l’écran reste', async ({ page }) => {
    await page.addInitScript((cle) => window.sessionStorage.setItem(cle, JSON.stringify([{ question: 'Où est l’Inbox ?', reponse: null }])), 'mba.aide.fil.t-e2e');
    await monter(page, () => [AGENT]);
    await page.goto('/agents');
    await expect(page.getByText('Conseiller séjours').first()).toBeVisible();
    await page.getByRole('button', { name: 'Poser une question' }).click();
    await expect(page.getByRole('button', { name: 'Poser une question' })).toHaveCount(0);
    await expect(page.getByTestId('ecran-tombe')).toHaveCount(0);
    await expect(page.getByText('Conseiller séjours').first()).toBeVisible();
  });
});
