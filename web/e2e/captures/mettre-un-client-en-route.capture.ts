import { test, expect } from '../aide/test';
import { capturer, type Locale } from './donnees-demo';
import { ECRAN, LOGO, MARQUE, TEXTES, chezLeClient, connecteEnTantQue, etape, invitation, sansNotreNom, simulerAgence } from './agences-demo';

/**
 * LE FILM a deux écrans de plus que la fiche : le guide lui-même, où se copie le message de l'étape 1, et la page de connexion à
 * l'adresse de l'agence. Ses scènes : le guide, l'e-mail, la connexion, l'Inbox, « Aide ».
 *
 * « Mettre un client en route », ce que le client voit, toujours à la marque de son agence : l'e-mail d'invitation, l'Inbox et son
 * dossier « À traiter », le menu « Aide ». L'étape 1 se passe avant le rendez-vous, hors de la console : elle n'a pas de capture
 * (`SANS_CAPTURE`, `tests/vitrine-aide.test.ts`). Rien n'est envoyé.
 */
const CLE = 'mettre-un-client-en-route';
const L = {
  fr: { aTraiter: /À traiter/, seConnecter: /^Se connecter$/, refuser: 'Tout refuser', guide: '/aide/mettre-un-client-en-route/' },
  en: { aTraiter: /To handle/, seConnecter: /^Sign in$/, refuser: /^(Reject|Decline|Refuse) all$/i, guide: '/en/help/get-a-client-started/' },
} as const;

for (const locale of ['fr', 'en'] as Locale[]) {
  const t = TEXTES[locale];
  test.describe(locale, () => {
    test.use(ECRAN(locale));

    test(`${CLE} (${locale}) : le message à copier, dans le guide (film)`, async ({ page }) => {
      // La page publiée, lue dans `site/` : elle ne part pas sur le réseau.
      await page.route('https://app.messagingme.fr/**', (route) => {
        const chemin = new URL(route.request().url()).pathname;
        return route.fulfill({ path: `../site${chemin.endsWith('/') ? `${chemin}index.html` : chemin}` });
      });
      await page.goto(`https://app.messagingme.fr${L[locale].guide}`);
      await page.getByRole('button', { name: L[locale].refuser }).click();
      const message = page.locator('#etape-1');
      await capturer(page, `films/${CLE}`, 1, locale, message, 150);
    });

    test(`${CLE} (${locale}) : l’invitation`, async ({ page }) => {
      await page.route('**/marque/logo/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: LOGO }));
      await page.setContent(invitation(locale), { waitUntil: 'load' });
      const bouton = page.locator('a[href*="/invite"]').first();
      await expect(bouton).toBeVisible();
      await sansNotreNom(page);
      // 2. L'e-mail au nom de l'agence, et le bouton qui mène au mot de passe.
      await etape(page, CLE, 2, locale, bouton, { contexte: page.locator('table table').first(), fleche: 'horizontale' });
    });

    test(`${CLE} (${locale}) : la connexion, à l’adresse de l’agence`, async ({ page }) => {
      await page.addInitScript((l) => window.localStorage.setItem('mba_locale', l), locale);
      // Sous l'adresse d'une agence, la page appelle l'API par son nom neutre (`baseDeLaPage`, `web/lib/http.ts`).
      await page.route('https://api.agences.localhost/**', async (route) => {
        const chemin = new URL(route.request().url()).pathname.replace('/api/backend', '');
        const entetes = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': '*' };
        if (chemin.includes('/marque/logo/')) return route.fulfill({ contentType: 'image/svg+xml', headers: entetes, body: LOGO });
        const corps = chemin === '/marque' ? { marque: { ...MARQUE, accueil: t.accueil } } : {};
        return route.fulfill({ status: 200, contentType: 'application/json', headers: entetes, body: JSON.stringify(corps) });
      });
      await page.goto('http://boreale.agences.localhost:3000/login');
      await expect(page.getByRole('heading', { level: 1 }).getByRole('img', { name: MARQUE.nom })).toBeVisible();
      await sansNotreNom(page);
      // Des valeurs de démonstration, jamais envoyées : le formulaire n'est pas soumis. Le film seul montre cet écran.
      await page.locator('#login-email').fill(t.client);
      await page.locator('#login-password').fill('exemple-de-demo');
      await capturer(page, `films/${CLE}`, 3, locale, undefined, 'haut', page.getByRole('button', { name: L[locale].seConnecter }));
    });

    test(`${CLE} (${locale}) : l’Inbox et l’aide`, async ({ page }) => {
      await simulerAgence(page, locale, { agence: chezLeClient({ ...MARQUE, lienAide: 'https://aide.boreale.test' }) });
      await connecteEnTantQue(page, t.client, 'Marie');
      await page.goto('/inbox');
      await expect(page.getByRole('img', { name: MARQUE.nom }).first()).toBeVisible();
      const dossier = page.getByRole('button', { name: L[locale].aTraiter }).first();
      await dossier.click();
      await page.getByRole('button', { name: /^(Ouvrir la conversation|Open (the )?conversation)$/ }).first().click();
      await expect(page.getByText(t.messages[1]).last()).toBeVisible();
      await sansNotreNom(page);
      // 3. « À traiter » : ceux qui attendent une réponse.
      await etape(page, CLE, 3, locale, dossier, { contexte: page.locator('header').first(), fleche: 'horizontale', scene: 4 });
      // 4. Le menu « Aide » de la barre du haut, ouvert.
      await page.getByTestId('menu-aide').click();
      await expect(page.getByTestId('aide-guide')).toBeVisible();
      await sansNotreNom(page);
      await etape(page, CLE, 4, locale, page.getByRole('menu'), { contexte: page.locator('header').first(), curseur: page.getByTestId('menu-aide'), scene: 5 });
    });
  });
}
