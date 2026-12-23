import { test, expect, type Page } from './aide/test';

/**
 * LE MENU « AIDE » DE LA BARRE DU HAUT (demande de Julien, 2026-12-23) : un seul bouton, qui ouvre « Guide et mode
 * d'emploi » (la page du centre d'aide de l'écran courant, dans la langue de la console, ou l'accueil du centre) et « Me
 * faire accompagner » (`csm-panneau.spec.ts`). Sur l'Inbox, dont le coin bas droit est pris, la bulle s'ouvre d'ici aussi.
 */
const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };

async function mock(page: Page, locale: 'fr' | 'en' = 'fr') {
  await page.addInitScript(([s, l]) => {
    window.localStorage.setItem('mba.session', s);
    window.localStorage.setItem('mba_locale', l);
  }, [JSON.stringify(SESSION), locale] as const);
  await page.route('**/api/backend/**', async (route) => {
    const url = route.request().url();
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    // Les bouchons dont les écrans Campagnes et Webhooks ont besoin pour se rendre (voir `aide-console.spec.ts`).
    if (url.includes('/contacts/count')) return json({ total: 0 });
    if (url.includes('/contacts')) return json({ contacts: [], total: 0 });
    if (url.includes('/template-params')) return json({ hints: [] });
    if (url.includes('/unread-count')) return json({ count: 0 });
    if (url.includes('/campaign-drafts')) return json({ drafts: [] });
    if (url.includes('/campaigns')) return json({ campaigns: [] });
    if (url.includes('/phone-numbers')) return json({ phoneNumbers: [] });
    if (url.includes('/templates')) return json({ templates: [] });
    if (url.endsWith('/workflows')) return json({ workflows: [] });
    if (url.includes('/user-fields')) return json({ fields: [] });
    if (url.includes('/tags')) return json({ tags: [] });
    if (url.includes('/webhook')) return json({ endpoints: [], deliveries: [] });
    if (url.endsWith('/me')) return json({ email: 'admin@e2e.test', name: 'Jean Test', role: 'admin' });
    return json({});
  });
}

test.describe('Le menu « Aide »', () => {
  test('🔴 sur Campagnes, le guide ouvre « Lancer une campagne » dans un nouvel onglet', async ({ page }) => {
    await mock(page);
    await page.goto('/campaigns');
    await page.getByRole('button', { name: 'Aide', exact: true }).click();
    const lien = page.getByRole('menuitem', { name: 'Guide et mode d’emploi (nouvel onglet)' });
    await expect(lien).toHaveAttribute('href', 'https://app.messagingme.fr/aide/lancer-une-campagne/');
    await expect(lien).toHaveAttribute('target', '_blank');
    await expect(lien).toHaveAttribute('rel', 'noopener');
  });

  test('en anglais, il mène à la page anglaise', async ({ page }) => {
    await mock(page, 'en');
    await page.goto('/campaigns');
    await page.getByRole('button', { name: 'Help', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'Guide and how-tos (opens in a new tab)' }))
      .toHaveAttribute('href', 'https://app.messagingme.fr/en/help/launch-a-campaign/');
  });

  test('🔴 sur Connecteurs API, qui n’a pas de page, il ouvre l’accueil du centre d’aide', async ({ page }) => {
    await mock(page);
    await page.goto('/connecteurs');
    await page.getByTestId('menu-aide').click();
    await expect(page.getByTestId('aide-guide')).toHaveAttribute('href', 'https://app.messagingme.fr/aide/');
    // Ailleurs que sur l'Inbox, la bulle ronde flotte déjà : elle n'est pas proposée deux fois.
    await expect(page.getByTestId('aide-bouton')).toBeVisible();
    await expect(page.getByTestId('aide-question-menu')).toHaveCount(0);
  });

  test('🔴 sur l’Inbox, la bulle s’ouvre depuis le menu, sans bouton rond sur « Envoyer »', async ({ page }) => {
    await mock(page);
    await page.goto('/inbox');
    await page.getByTestId('menu-aide').click();
    await expect(page.getByTestId('aide-bouton')).toHaveCount(0);
    await page.getByTestId('aide-question-menu').click();
    await expect(page.getByTestId('aide-panneau')).toBeVisible();
    await expect(page.getByTestId('aide-question-menu')).toHaveCount(0);
    await expect(page.getByTestId('aide-question'), 'le clavier est dans la question').toBeFocused();
    // La visite de la console montre alors le menu, là où la bulle ne flotte pas.
    await page.getByTestId('aide-visite').click();
    for (let i = 0; i < 8 && !(await page.getByTestId('visite-bulle').innerText()).includes('L’aide :'); i++) {
      await page.getByTestId('visite-bulle').getByRole('button', { name: 'Suivant' }).click();
    }
    await expect(page.getByTestId('visite-bulle')).toContainText('L’aide : posez une question');
  });

  test('🔴 sur un téléphone étroit, le menu tient en entier dans l’écran', async ({ page }) => {
    await mock(page);
    for (const largeur of [320, 360, 390]) {
      await page.setViewportSize({ width: largeur, height: 700 });
      await page.goto('/campaigns');
      await page.getByTestId('menu-aide').click();
      const menu = (await page.getByRole('menu').boundingBox())!;
      expect(menu.x, `${largeur} px : coupé à gauche`).toBeGreaterThanOrEqual(0);
      expect(menu.x + menu.width, `${largeur} px : coupé à droite`).toBeLessThanOrEqual(largeur);
    }
  });

  test('la barre du haut : Aide, la planète, puis le compte, et Échap ferme le menu', async ({ page }) => {
    await mock(page);
    await page.goto('/campaigns');
    const x = async (id: string): Promise<number> => (await page.getByTestId(id).boundingBox())!.x;
    expect(await x('menu-aide')).toBeLessThan(await x('langue-console'));
    const planete = (await page.getByTestId('langue-console').boundingBox())!;
    const ecart = (await x('menu-compte')) - (planete.x + planete.width);
    expect(ecart, 'la planète est juste à gauche du compte').toBeGreaterThanOrEqual(0);
    expect(ecart).toBeLessThan(16);
    await page.getByTestId('menu-aide').click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
  });
});
