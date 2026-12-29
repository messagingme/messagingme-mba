import { test, expect, type Page } from '../aide/test';
import type { Locale } from './donnees-demo';
import { ECRAN, TEXTES, boutique, chezLeClient, cout, ia, ligneDuCompte, sansNotreNom, simulerAgence } from './agences-demo';

/**
 * LES TROIS ÉCRANS DE LA PAGE « AGENCES » DE LA VITRINE : l'Inbox d'un client, à la marque de son agence, la liste des clients de cette
 * agence, et sa facturation. L'agence et ses boutiques sont inventées (`agences-demo.ts`, qui dit aussi avec quel build les prendre).
 */
const agence = (locale: Locale) => ({
  agence: { role: 'agence' }, widgetPris: true,
  clients: [
    boutique(locale, 0, 'pro', { ia: ia('illimite', 14) }), boutique(locale, 1, 'solo', { ia: ia('budget', 20, 13) }), boutique(locale, 2, 'solo'),
    boutique(locale, 3, 'pro', { ia: ia('budget', 30) }), boutique(locale, 4, 'base', { numero: null }),
  ],
  lignes: [
    ligneDuCompte(locale, 'client', 0, 'pro', 4_900, '2027-01-14'), ligneDuCompte(locale, 'client', 1, 'solo', 1_000, '2027-01-03'),
    ligneDuCompte(locale, 'client', 2, 'solo', 1_000, '2027-01-18'), ligneDuCompte(locale, 'client', 3, 'pro', 3_000, '2027-01-21'),
    ligneDuCompte(locale, 'ligne', 0, null, 2_000, '2027-01-14'), ligneDuCompte(locale, 'widget', null, null, 900, '2027-01-09'),
  ],
  couts: [
    cout(locale, 0, 'mois', 'pro', 49), cout(locale, 0, 'mois', 'ligne', 20), cout(locale, 0, 'ia', 'agent', 14), cout(locale, 3, 'mois', 'pro', 30), cout(locale, 3, 'ia', 'agent', 21),
    cout(locale, 1, 'mois', 'solo', 10), cout(locale, 1, 'ia', 'agent', 7), cout(locale, 2, 'mois', 'solo', 10), cout(locale, null, 'mois', 'widget', 9),
  ],
});
const ecrire = (page: Page, nom: string, locale: Locale) => page.screenshot({ path: `e2e/captures/sortie/agences/${nom}${locale === 'en' ? '-en' : ''}.png` });

for (const locale of ['fr', 'en'] as Locale[]) {
  test.describe(locale, () => {
    test.use({ ...ECRAN(locale), viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5 });

    test(`l’Inbox d’un client, à la marque de son agence (${locale})`, async ({ page }) => {
      await simulerAgence(page, locale, { agence: chezLeClient() });
      await page.goto('/inbox');
      await expect(page.getByRole('img', { name: 'Boréale' }).first()).toBeVisible();
      await page.getByRole('button', { name: /Ouvrir la conversation|Open (the )?conversation/ }).first().click();
      await expect(page.getByText(TEXTES[locale].messages[1]).last()).toBeVisible();
      await sansNotreNom(page);
      await ecrire(page, 'inbox', locale);
    });

    test(`les clients de l’agence (${locale})`, async ({ page }) => {
      await simulerAgence(page, locale, agence(locale));
      await page.goto('/clients');
      await expect(page.getByTestId('clients-a-regler')).toBeVisible();
      await expect(page.getByTestId('chiffre-credit')).toBeVisible();
      await ecrire(page, 'clients', locale);
    });

    test(`la facturation de l’agence (${locale})`, async ({ page }) => {
      await simulerAgence(page, locale, agence(locale));
      await page.goto('/agence');
      await expect(page.getByTestId('agence-total')).toHaveText(/128/);
      await ecrire(page, 'facturation', locale);
    });
  });
}
