import { test, expect, type Page } from './aide/test';

/**
 * UN LIEN OUVERT SANS SESSION RAMÈNE À SA PAGE (essai réel, 2026-12-29). Le lien que donne une IA, ou celui d'un e-mail, s'ouvre
 * souvent là où personne n'est connecté, ou dont la session a expiré : la connexion menait à l'accueil, et la page demandée était
 * perdue. Elle voyage dans `vers`, avec son espace dans `e` (`connexionPuisIci`), et la connexion ne suit qu'un chemin de la console.
 */
const EMAIL = 'paul@e2e.test';
const AGENCE = { tenantId: 't-agence', tenantName: 'Agence Paul', role: 'admin' };
const MARIE = { tenantId: 't-marie', tenantName: 'Boutique Marie', role: 'admin' };
const ouverte = (tenantId: string) => ({ token: `jeton-${tenantId}`, user: { email: EMAIL, role: 'admin', tenantId } });
const CHOIX = { choiceToken: 'jeton-choix', workspaces: [AGENCE, MARIE] };
const LIEN_CHEZ_MARIE = `/ouvrir?${new URLSearchParams({ e: 't-marie', de: 't-agence', vers: '/tags' }).toString()}`;

/** `entree` : ce que rend le serveur une fois l'identité prouvée. `expiree` : une session rangée, qu'il refuse jusque-là. */
async function monter(page: Page, { entree = ouverte('t-agence') as unknown, expiree = false, google = false } = {}): Promise<{ espaces: string[] }> {
  const espaces: string[] = [];
  let entre = !expiree;
  if (expiree) {
    await page.addInitScript((s) => {
      if (window.sessionStorage.getItem('deja')) return;
      window.sessionStorage.setItem('deja', '1');
      window.localStorage.setItem('mba.session', s);
    }, JSON.stringify({ token: 'jeton-perime', email: EMAIL, role: 'admin', tenantId: 't-agence' }));
  }
  await page.route('**/api/backend/**', async (route) => {
    const chemin = new URL(route.request().url()).pathname.replace('/api/backend', '');
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin === '/auth/config') return json({ googleClientId: google ? 'client-e2e' : '', googleEnabled: google });
    if (chemin === '/auth/login') return json({ mfaToken: 'jeton-mfa' });
    if (chemin === '/auth/google' || chemin === '/auth/mfa/verifier') { entre = true; return json(entree); }
    if (chemin === '/auth/choose-workspace') {
      const { tenantId } = route.request().postDataJSON() as { tenantId: string };
      espaces.push(tenantId);
      return json(ouverte(tenantId));
    }
    if (!entre) return json({ error: 'jeton expiré' }, 401);
    if (chemin.endsWith('/espaces')) return json({ espaces: [{ ...MARIE, actuel: true }] });
    if (chemin.endsWith('/me')) return json({ email: EMAIL, name: 'Paul', role: 'admin' });
    if (chemin.endsWith('/tags')) return json({ tags: [] });
    return json({});
  });
  // Google Identity Services, simulé comme dans `e2e/inscription-pro.spec.ts` : un bouton qui rend un jeton d'identité.
  await page.route('https://accounts.google.com/gsi/client', (route) => route.fulfill({
    contentType: 'application/javascript',
    body: `window.google = { accounts: { id: {
      initialize: function (cfg) { window.__rappelGoogle = cfg.callback; },
      renderButton: function (el) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = 'Google (simulé)';
        b.setAttribute('data-testid', 'google-simule');
        b.onclick = function () { window.__rappelGoogle({ credential: 'jeton-google-e2e' }); };
        el.appendChild(b);
      },
    } } };`,
  }));
  return { espaces };
}

async function seConnecter(page: Page): Promise<void> {
  await page.waitForURL('**/login**');
  await page.getByLabel('Email').fill(EMAIL);
  await page.locator('input[type="password"]').fill('motdepasse-long');
  await page.getByRole('button', { name: /^(Se connecter|Sign in)$/ }).click();
  await page.getByTestId('code-connexion').fill('123456');
  await page.getByRole('button', { name: /^(Valider|Confirm)$/ }).click();
}

test('🔴 personne de connecté : la page demandée s’ouvre après la connexion, avec sa recherche', async ({ page }) => {
  await monter(page);
  await page.goto('/tags?q=vip');
  await seConnecter(page);
  await page.waitForURL('**/tags?q=vip');
});

test('🔴 le lien d’une IA vers l’espace d’un client : ni l’accueil, ni la liste des espaces', async ({ page }) => {
  const { espaces } = await monter(page, { entree: CHOIX });
  await page.goto(LIEN_CHEZ_MARIE);
  await seConnecter(page);
  await page.waitForURL('**/tags');
  expect(espaces).toEqual(['t-marie']);
  await expect(page.getByTestId('bandeau-agence')).toContainText('Boutique Marie');
});

for (const [cas, entree, lien, arrivee] of [
  ['un seul espace', ouverte('t-agence'), '/tags?q=vip', '**/tags?q=vip'],
  ['plusieurs espaces', CHOIX, LIEN_CHEZ_MARIE, '**/tags'],
] as const) {
  test(`🔴 par Google aussi, avec ${cas}`, async ({ page }) => {
    await monter(page, { entree, google: true });
    await page.goto(lien);
    await page.getByTestId('google-simule').click();
    await page.waitForURL(arrivee);
  });
}

test('le lien nomme un espace qui n’est pas le sien : la question reste posée', async ({ page }) => {
  const { espaces } = await monter(page, { entree: { ...CHOIX, workspaces: [AGENCE, { ...MARIE, tenantId: 't-autre' }] } });
  await page.goto(LIEN_CHEZ_MARIE);
  await seConnecter(page);
  await expect(page.getByTestId('choix-espace')).toBeVisible();
  expect(espaces).toEqual([]);
});

test('🔴 session expirée : « Reconnecter » ramène à la même page, dans le même espace, sans le redemander', async ({ page }) => {
  const { espaces } = await monter(page, { expiree: true, entree: CHOIX });
  await page.goto('/tags?q=vip');
  await page.getByTestId('session-expiree-reconnecter').click();
  await seConnecter(page);
  await page.waitForURL('**/tags?q=vip');
  expect(espaces).toEqual(['t-agence']);
});

test('🔴 session expirée sur le lien d’une IA : la connexion, jamais « votre compte ne peut pas ouvrir cet espace »', async ({ page }) => {
  await monter(page, { expiree: true, entree: ouverte('t-marie') });
  await page.goto(LIEN_CHEZ_MARIE);
  await seConnecter(page);
  await page.waitForURL('**/tags');
});

test('🔴 une adresse qui sortirait de la console n’est jamais suivie', async ({ page }) => {
  await monter(page);
  for (const vers of ['https://exemple.test/', '//exemple.test/x', '/\\exemple.test', '/.//exemple.test']) {
    await page.goto(`/login?${new URLSearchParams({ vers }).toString()}`);
    await seConnecter(page);
    await page.waitForURL((u) => u.pathname !== '/login');
    expect(page.url()).toMatch(/^http:\/\/localhost:\d+\/accueil$/);
  }
});
