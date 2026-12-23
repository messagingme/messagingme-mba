import { test, expect, type Page } from './aide/test';
import { mockAccueil } from './support/accueil';

/**
 * LA MESURE DES PAGES D'ENTRÉE DE LA CONSOLE (plan docs/superpowers/plans/2026-12-22-mesure-des-inscriptions.md).
 *
 * 🔴 CE QUE CES TESTS TIENNENT : la console ne pose AUCUNE question sur les cookies (Julien, 2026-12-23) ; le clic qui crée
 * l'espace vaut accord, et une ligne sous le bouton le dit ; avant ce clic, sans accord de la vitrine, rien ne part chez Google
 * ni chez Meta ; créer son espace l'emporte sur un refus d'avant ; revenir chez soi n'accorde rien ; l'accord se retire au pied de la page ; et le cadre ne reçoit
 * jamais le secret d'une adresse. Le contenu du cadre : `tests/mesure-entree.test.ts`.
 */

const VITRINE = 'https://app.messagingme.fr/';
const SESSION = { token: 'jeton-console', email: 'a@b.co', role: 'admin', tenantId: 't1' };
const TIERS = /googletagmanager\.com|google-analytics\.com|connect\.facebook\.net|facebook\.com/;

/** Les tiers simulés, et la liste de ce qui leur est demandé. */
async function monter(page: Page, espaceNeuf = true): Promise<{ tiers: string[]; corps: Array<{ chemin: string; corps: Record<string, unknown> }> }> {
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
      : chemin === '/auth/google' ? { ...SESSION, user: { email: 'a@b.co', role: 'admin', tenantId: 't1' }, isNew: espaceNeuf } : {};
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

/** Un espace qui n'a pas encore de numéro : la page du numéro est la suite de son inscription. */
const SANS_NUMERO = { account: { hasNumber: false, phoneNumberId: null, number: null, numberStatus: null, codeVerificationStatus: null, status: { dot: 'grey', label: 'Aucun numéro', reason: 'Aucun numéro' } } };

/** L'écran tourne dans le navigateur, et pas seulement tel que le serveur l'a rendu : une ABSENCE lue avant ne prouve rien. */
async function ecranVivant(page: Page, chemin: string): Promise<void> {
  if (chemin.startsWith('/signup/confirm')) await expect(page.getByTestId('mention-conditions')).toBeVisible();
  else if (chemin === '/connecter-whatsapp') await expect(page.getByTestId('menu-aide')).toBeVisible();
  else await expect(page.getByTestId('google-simule')).toBeVisible();
}

/** Un accord complet, gardé avant l'arrivée sur la page. */
const accepterDAvance = (page: Page) => page.addInitScript(() => {
  window.localStorage.setItem('mm-consentement', JSON.stringify({ mesure: true, pub: true, le: new Date().toISOString(), v: 2 }));
});
/** Le choix gardé dans ce navigateur, `null` s'il n'y en a pas. */
const choixGarde = (page: Page) => page.evaluate(() => JSON.parse(window.localStorage.getItem('mm-consentement') ?? 'null') as { mesure: boolean; pub: boolean } | null);
const cadre = (page: Page) => page.locator('iframe[data-mesure]');

test.describe('La mesure des pages d’entrée', () => {
  for (const chemin of ['/signup', '/signup?offre=pro', '/signup/confirm/jeton-tres-secret', '/login', '/connecter-whatsapp']) {
    test(`🔴 ${chemin} : sans accord, aucune question, aucune case, et rien ne part avant le clic`, async ({ page }) => {
      const { tiers } = await monter(page);
      if (chemin === '/connecter-whatsapp') await mockAccueil(page, SANS_NUMERO);
      await page.goto(chemin, { referer: VITRINE });
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await ecranVivant(page, chemin);
      await expect(page.locator('input[type="checkbox"]')).toHaveCount(0);
      await expect(page.getByTestId('question-mesure')).toHaveCount(0);
      await expect(page.getByTestId('gerer-cookies')).toHaveCount(0);
      await expect(cadre(page)).toHaveCount(0);
      expect(tiers).toEqual([]);
    });
  }

  test('🔴 /signup : une case à remplir, un bouton, et une ligne qui dit tout ce que le clic accepte', async ({ page }) => {
    await monter(page);
    await page.goto('/signup');
    await expect(page.locator('form input')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Créer mon espace' })).toBeVisible();
    const mention = page.getByTestId('mention-conditions');
    await expect(mention).toContainText('En continuant, vous acceptez nos conditions d’utilisation et les cookies de Google et Meta.');
    for (const [nom, adresse] of [['Conditions', /conditions-d-utilisation/], ['Confidentialité', /politique-de-confidentialite/], ['Cookies', /politique-de-cookies/]] as const) {
      await expect(mention.getByRole('link', { name: nom, exact: true })).toHaveAttribute('href', adresse);
    }
  });

  test('🔴 le clic par e-mail vaut accord : les deux outils se chargent à ce moment, et « Gérer les cookies » apparaît', async ({ page }) => {
    const { tiers } = await monter(page);
    await page.route('**/api/backend/auth/signup', (route) => route.fulfill({ status: 202, contentType: 'application/json', body: '{"lienEnvoye":true}' }));
    await page.goto('/signup');
    await page.locator('input[type="email"]').fill('a@b.co');
    expect(tiers).toEqual([]);
    await page.getByRole('button', { name: 'Créer mon espace' }).click();
    await expect(cadre(page)).toHaveCount(1);
    await expect.poll(() => tiers.map((u) => new URL(u).hostname).sort()).toEqual(['connect.facebook.net', 'www.googletagmanager.com']);
    await expect(page.getByTestId('gerer-cookies')).toBeVisible();
  });

  test('🔴 le clic par Google vaut accord : il part avec le compte', async ({ page }) => {
    const { corps } = await monter(page);
    await page.goto('/signup');
    await page.getByTestId('google-simule').click();
    await expect.poll(() => corps.find((c) => c.chemin === '/auth/google')?.corps).toEqual({
      idToken: 'jeton-google-e2e', langue: 'fr', provenance: 'direct | /signup', pub: { accord: true, banniere: true },
    });
  });

  test('🔴 /login : Google crée aussi un espace, la ligne le dit à qui n’en a pas, et l’accord part et se garde', async ({ page }) => {
    const { tiers, corps } = await monter(page);
    await page.goto('/login');
    await expect(page.getByTestId('mention-conditions')).toContainText('Pas encore d’espace ? Ce bouton en crée un. En continuant, vous acceptez nos conditions d’utilisation et les cookies de Google et Meta.');
    expect(tiers).toEqual([]);
    await page.getByTestId('google-simule').click();
    await expect.poll(() => corps.find((c) => c.chemin === '/auth/google')?.corps.pub).toEqual({ accord: true, banniere: true });
    await expect.poll(() => choixGarde(page)).toMatchObject({ mesure: true, pub: true });
  });

  for (const [chemin, refus] of [['/login', false], ['/login', true], ['/signup', true]] as const) {
    test(`🔴 ${chemin} : un client qui revient par Google n’accorde rien${refus ? ', et son refus tient' : ''}`, async ({ page }) => {
      const { tiers } = await monter(page, false);
      await page.goto(chemin);
      if (refus) {
        // Posé une seule fois : un script d'arrivée le reposerait à chaque page et cacherait un accord écrit au retour de Google.
        await page.evaluate(() => window.localStorage.setItem('mm-consentement', JSON.stringify({ mesure: false, pub: false, le: new Date().toISOString(), v: 2 })));
        await page.reload();
      }
      await page.getByTestId('google-simule').click();
      await expect(page).toHaveURL(/\/accueil/);
      if (refus) expect(await choixGarde(page)).toMatchObject({ mesure: false, pub: false });
      else expect(await choixGarde(page)).toBeNull();
      expect(tiers).toEqual([]);
    });
  }

  test('🔴 le lien ouvert dans un autre navigateur : la même ligne sous le bouton, et le clic vaut accord ; dans le même, rien de plus', async ({ page }) => {
    const { corps } = await monter(page);
    const remplir = async () => {
      await page.getByPlaceholder('Mon entreprise').fill('Mon espace');
      await page.locator('input[type="password"]').fill('mot-de-passe-du-clic');
    };
    await page.goto('/signup/confirm/jeton-tres-secret');
    await expect(page.getByTestId('mention-conditions')).toContainText('cookies de Google et Meta');
    await remplir();
    await page.getByRole('button', { name: 'Créer mon espace' }).click();
    await expect.poll(() => corps.find((c) => c.chemin === '/auth/signup/confirm')?.corps.pub).toEqual({ accord: true, banniere: true });
    await page.goto('/signup/confirm/jeton-tres-secret');
    await expect(page.getByRole('button', { name: 'Créer mon espace' })).toBeVisible();
    await expect(cadre(page)).toHaveCount(1);
    await expect(page.getByTestId('mention-conditions')).toHaveCount(0);
    // Un refus gardé dans ce navigateur : le bouton l'emporte, donc la ligne le dit.
    await page.evaluate(() => window.localStorage.setItem('mm-consentement', JSON.stringify({ mesure: false, pub: false, le: new Date().toISOString(), v: 2 })));
    await page.reload();
    await expect(page.getByTestId('mention-conditions')).toContainText('cookies de Google et Meta');
  });

  test('🔴 après un refus sur la vitrine, créer son espace vaut accord : la ligne le dit en entier, et rien ne part avant', async ({ page }) => {
    const { tiers, corps } = await monter(page);
    await page.goto('/signup?accord=0', { referer: VITRINE });
    await expect(page.getByTestId('mention-conditions')).toContainText('En continuant, vous acceptez nos conditions d’utilisation et les cookies de Google et Meta.');
    await expect(page.getByTestId('google-simule')).toBeVisible();
    expect(tiers).toEqual([]);
    await page.getByTestId('google-simule').click();
    await expect.poll(() => corps.find((c) => c.chemin === '/auth/google')?.corps).toEqual({
      idToken: 'jeton-google-e2e', langue: 'fr', provenance: 'app.messagingme.fr | /signup', pub: { accord: true, banniere: true },
    });
    await expect.poll(() => choixGarde(page)).toMatchObject({ mesure: true, pub: true });
  });

  test('🔴 l’accord donné sur la vitrine vaut ici : les deux outils se chargent, l’accord part avec le compte, et l’adresse ne le garde pas', async ({ page }) => {
    const { tiers, corps } = await monter(page);
    await page.goto('/signup?offre=pro&accord=mp&src=google.com%20%7C%20%2Ftarifs%2F&fbp=fb.1.1793300000000.42', { referer: VITRINE });
    await expect(cadre(page)).toHaveAttribute('src', /fbp=fb\.1\.1793300000000\.42/);
    await expect.poll(() => tiers.map((u) => new URL(u).hostname).sort()).toEqual(['connect.facebook.net', 'www.googletagmanager.com']);
    await expect(page).toHaveURL(/\/signup\?offre=pro&fbp=/);
    expect(page.url()).not.toContain('accord=');
    await page.getByTestId('google-simule').click();
    await expect.poll(() => corps.find((c) => c.chemin === '/auth/google')?.corps).toMatchObject({
      provenance: 'google.com | /tarifs/', pub: { accord: true, banniere: true, fbp: 'fb.1.1793300000000.42' },
    });
  });

  test('🔴 qui a accepté retire son accord au pied de la page : le cadre disparaît, et rien ne se redemande', async ({ page }) => {
    await monter(page);
    await page.goto('/signup?accord=mp', { referer: VITRINE });
    await expect(cadre(page)).toHaveCount(1);
    await expect(page.getByTestId('question-mesure')).toHaveCount(0);
    await page.getByTestId('gerer-cookies').click();
    await page.getByRole('button', { name: 'Tout refuser' }).click();
    await expect(cadre(page)).toHaveCount(0);
    await expect(page.getByTestId('question-mesure')).toHaveCount(0);
    await page.reload();
    // Le lien reste : c'est par lui que l'accord se redonne. La ligne aussi, entière : créer son espace le redonnerait.
    await expect(page.getByTestId('gerer-cookies')).toBeVisible();
    await expect(page.getByTestId('mention-conditions')).toContainText('cookies de Google et Meta');
    await expect(cadre(page)).toHaveCount(0);
  });

  test('🔴 « Tout refuser » une fois le compte créé : l’accord gardé avec le compte est retiré aussi ; un échec se dit', async ({ page }) => {
    await accepterDAvance(page);
    await monter(page);
    await mockAccueil(page, SANS_NUMERO);
    const retraits: unknown[] = [];
    let panne = true;
    await page.route('**/api/backend/tenants/*/moi/partage-meta', (route) => {
      retraits.push(route.request().postDataJSON());
      return panne ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"panne"}' })
        : route.fulfill({ status: 200, contentType: 'application/json', body: '{"accord":false,"depuis":null}' });
    });
    await page.goto('/connecter-whatsapp');
    await page.getByTestId('gerer-cookies').click();
    await page.getByRole('button', { name: 'Tout refuser' }).click();
    await expect(page.getByTestId('question-mesure').getByRole('alert')).toBeVisible();
    await expect(cadre(page)).toHaveCount(0);
    panne = false;
    await page.getByRole('button', { name: 'Tout refuser' }).click();
    await expect(page.getByTestId('question-mesure')).toHaveCount(0);
    expect(retraits).toEqual([{ accord: false }, { accord: false }]);
  });

  test('🔴 avant le clic, un accord écrit par un autre site ne vaut rien ; un refus de la vitrine non plus', async ({ page }) => {
    const { tiers } = await monter(page);
    for (const [adresse, referer] of [['/signup?accord=mp', 'https://exemple.fr/'], ['/signup?accord=0', VITRINE]] as const) {
      await page.goto(adresse, { referer });
      await ecranVivant(page, adresse);
      await expect(cadre(page)).toHaveCount(0);
    }
    expect(tiers).toEqual([]);
  });

  test('🔴 le jeton d’un lien d’inscription n’entre pas dans le cadre', async ({ page }) => {
    await monter(page);
    await page.goto('/signup/confirm/jeton-tres-secret?accord=mp', { referer: VITRINE });
    await expect(cadre(page)).toHaveAttribute('src', '/mesure.html?page=%2Fsignup%2Fconfirm');
    await expect(cadre(page)).toHaveAttribute('referrerpolicy', 'no-referrer');
  });

  test('🔴 au téléphone, tout tient dans l’écran : l’adresse, le bouton, Google et la ligne des conditions', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await monter(page);
    await page.goto('/signup');
    await expect(page.getByTestId('google-simule')).toBeInViewport({ ratio: 1 });
    for (const cible of [page.locator('input[type="email"]'), page.getByRole('button', { name: 'Créer mon espace' }), page.getByTestId('mention-conditions')]) {
      await expect(cible).toBeInViewport({ ratio: 1 });
    }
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
    await mockAccueil(page, SANS_NUMERO);
    await page.goto('/connecter-whatsapp');
    await expect(cadre(page)).toHaveAttribute('src', '/mesure.html?page=%2Fconnecter-whatsapp');
    await page.goto('/accueil');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(cadre(page)).toHaveCount(0);
  });
});
