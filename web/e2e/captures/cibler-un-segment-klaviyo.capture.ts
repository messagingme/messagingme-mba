import { test, expect } from '../aide/test';
import { NAVIGATEUR, capturer, communs, langue, type Locale } from './donnees-demo';
import { CLE_PRIVEE_DEMO, NON_BRANCHE, branche, simulerKlaviyo } from './klaviyo-demo';

/**
 * « Cibler un segment Klaviyo » : le champ de la clé privée et, sous lui, le chemin chez Klaviyo (étape 1), la clé collée
 * et l'attestation cochée juste avant « Brancher Klaviyo » (étape 2), un segment de plus coché juste avant « Enregistrer
 * les segments suivis » (étape 3), puis « Cibler » dans le volet Klaviyo des filtres des contacts (étape 4). Fléchées, en
 * double densité ; rien n'est branché ni enregistré, la clé est inventée (`klaviyo-demo.ts`).
 */
const CLE = 'cibler-un-segment-klaviyo';

for (const locale of ['fr', 'en'] as Locale[]) {
  test.describe(locale, () => {
    test.use({ ...NAVIGATEUR[locale], deviceScaleFactor: 2 });

    test(`${CLE} (${locale})`, async ({ page }) => {
      await langue(page, locale);
      let etat: unknown = NON_BRANCHE;
      await simulerKlaviyo(page, locale, () => etat);
      await communs(page);
      await page.goto('/integrations#integration-klaviyo');
      const volet = page.getByTestId('volet-klaviyo');
      await expect(volet.getByTestId('klaviyo-cle')).toBeVisible();

      // 1. Le champ de la clé privée, et sous lui le chemin chez Klaviyo et les droits à donner.
      const formulaire = volet.getByTestId('klaviyo-cle-formulaire');
      const chemin = volet.getByText(/Settings > API keys > Create Private API Key/);
      await capturer(page, CLE, 1, locale, undefined, 'haut', chemin, true, formulaire);

      // 2. La clé collée (inventée, masquée) et l'attestation cochée, juste avant « Brancher Klaviyo ».
      await volet.getByTestId('klaviyo-cle').fill(CLE_PRIVEE_DEMO);
      await volet.getByTestId('klaviyo-attestation').check();
      const brancher = volet.getByTestId('klaviyo-brancher');
      await expect(brancher).toBeEnabled();
      await capturer(page, CLE, 2, locale, undefined, 'haut', brancher, true, formulaire);

      // 3. Branché : deux segments suivis et lus, « VIP » coché en plus, juste avant « Enregistrer les segments suivis ».
      etat = branche(locale);
      await page.reload();
      const segments = volet.getByTestId('klaviyo-segment');
      await expect(segments).toHaveCount(4);
      await segments.nth(3).check();
      const enregistrer = volet.getByTestId('klaviyo-segments-enregistrer');
      await expect(enregistrer).toBeVisible();
      await capturer(page, CLE, 3, locale, undefined, 'haut', enregistrer, true, volet.getByTestId('klaviyo-segments'));

      // 4. Contacts : le volet Klaviyo des filtres, déplié ; « Cibler » sur le segment des paniers abandonnés.
      await page.goto('/contacts');
      await page.getByTestId('contacts-toggle-filters').click();
      await page.getByTestId('filtres-klaviyo-titre').click();
      const cibler = page.getByTestId('segment-klaviyo-cibler').first();
      await expect(cibler).toBeVisible();
      await capturer(page, CLE, 4, locale, undefined, 'haut', cibler, true, page.getByTestId('filtres-klaviyo'));
    });
  });
}
