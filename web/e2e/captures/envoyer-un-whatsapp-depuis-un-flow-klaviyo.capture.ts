import { test, expect } from '../aide/test';
import { NAVIGATEUR, capturer, communs, langue, type Locale } from './donnees-demo';
import { MODELE_PANIER_ID, branche, simulerKlaviyo } from './klaviyo-demo';

/**
 * « Envoyer un WhatsApp depuis un flow Klaviyo », la page Scénario > Automation > Klaviyo : le modèle de la relance du
 * panier choisi, l'envoi marketing attesté (étape 1), ses deux variables reliées (étape 2), la clé d'envoi créée et montrée
 * une fois (étape 3), puis le corps à coller dans « Body » (étape 4). Fléchées, en double densité ; la clé est inventée et
 * rien ne part (`klaviyo-demo.ts`).
 */
const CLE = 'envoyer-un-whatsapp-depuis-un-flow-klaviyo';
const REPLI = { fr: 'cher client', en: 'there' } as const;

for (const locale of ['fr', 'en'] as Locale[]) {
  test.describe(locale, () => {
    test.use({ ...NAVIGATEUR[locale], deviceScaleFactor: 2 });

    test(`${CLE} (${locale})`, async ({ page }) => {
      await langue(page, locale);
      await simulerKlaviyo(page, locale, () => branche(locale));
      await communs(page);
      await page.goto('/automations/klaviyo');
      const modele = page.getByTestId('klaviyo-modele');
      await expect(modele.locator('option')).toHaveCount(2);

      // 1. Ce qui part : le modèle de la relance du panier, l'envoi marketing coché.
      await modele.selectOption(MODELE_PANIER_ID);
      await page.getByTestId('klaviyo-marketing').check();
      await capturer(page, CLE, 1, locale, undefined, 'haut', modele, true, page.getByTestId('klaviyo-envoi'));

      // 2. Les variables : le prénom du profil (« cher client » s'il manque), le lien du panier lu dans l'événement.
      const variables = page.getByTestId('klaviyo-variables');
      await variables.getByPlaceholder(locale === 'fr' ? 'Si vide' : 'If empty').first().fill(REPLI[locale]);
      const chemin = variables.getByPlaceholder('extra.checkout_url');
      await chemin.fill('extra.checkout_url');
      await capturer(page, CLE, 2, locale, undefined, 'haut', chemin, true, variables);

      // 3. « Créer la clé Klaviyo » : la clé d'envoi (inventée), montrée une fois dans le second en-tête.
      await page.getByTestId('klaviyo-creer-cle').click();
      const valeur = page.getByTestId('klaviyo-entete-valeur');
      await expect(valeur).toContainText('Bearer');
      await capturer(page, CLE, 3, locale, undefined, 'haut', valeur, true, page.getByTestId('klaviyo-entete-nom'));

      // 4. Le corps, à coller dans « Body » de l'action Webhook, sous l'adresse et les deux en-têtes.
      const corps = page.getByTestId('klaviyo-corps');
      await expect(corps).toContainText('extra.checkout_url');
      await capturer(page, CLE, 4, locale, undefined, 'haut', corps, true, corps);
    });
  });
}
