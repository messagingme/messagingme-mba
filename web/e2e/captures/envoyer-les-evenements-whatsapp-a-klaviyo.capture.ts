import { test, expect } from '../aide/test';
import { NAVIGATEUR, capturer, communs, langue, type Locale } from './donnees-demo';
import { CLE_PRIVEE_DEMO, branche, simulerKlaviyo } from './klaviyo-demo';

/**
 * « Envoyer les événements WhatsApp à Klaviyo » : « Remplacer la clé » ouvert, une clé avec le droit Events collée
 * (étape 1), l'envoi allumé et le résumé joint (étape 2), puis les comptes de la carte quelques jours plus tard
 * (étape 3). Fléchées, en double densité ; rien n'est remplacé ni envoyé, la clé est inventée (`klaviyo-demo.ts`).
 */
const CLE = 'envoyer-les-evenements-whatsapp-a-klaviyo';
const ALLUMES = { actifs: true, resume: true, refus: null, envoyes: 0, envoyesLe: null, sansProfil: 0, sansProfilLe: null };
const EN_SERVICE = { ...ALLUMES, envoyes: 312, envoyesLe: '2026-12-05T09:42:00.000Z', sansProfil: 14, sansProfilLe: '2026-12-05T09:10:00.000Z' };

for (const locale of ['fr', 'en'] as Locale[]) {
  test.describe(locale, () => {
    test.use({ ...NAVIGATEUR[locale], deviceScaleFactor: 2 });

    test(`${CLE} (${locale})`, async ({ page }) => {
      await langue(page, locale);
      let etat: unknown = branche(locale);
      await simulerKlaviyo(page, locale, () => etat);
      await communs(page);
      await page.goto('/integrations#integration-klaviyo');
      const section = page.getByTestId('volet-klaviyo').getByTestId('klaviyo-evenements');
      await expect(section).toBeVisible();

      // 1. « Remplacer la clé » ouvert : une clé avec Events en accès complet (inventée, masquée) collée et l'attestation
      // cochée, juste avant de remplacer.
      await section.getByTestId('klaviyo-evenements-remplacer').click();
      await section.getByTestId('klaviyo-cle').fill(CLE_PRIVEE_DEMO);
      await section.getByTestId('klaviyo-attestation').check();
      const remplacer = section.getByTestId('klaviyo-brancher');
      await expect(remplacer).toBeEnabled();
      await capturer(page, CLE, 1, locale, undefined, 'haut', remplacer, true, section);

      // 2. L'envoi allumé, le résumé des conversations joint.
      etat = branche(locale, { signaux: ALLUMES });
      await page.reload();
      const actifs = section.getByTestId('klaviyo-evenements-actifs');
      await expect(actifs).toBeChecked();
      // Le cadre entoure la case ET sa phrase : l'étiquette qui les porte, parente de la case.
      await capturer(page, CLE, 2, locale, undefined, 'haut', actifs.locator('xpath=..'), true, section);

      // 3. Quelques jours plus tard : les événements envoyés, le dernier, et les signaux de contacts sans profil relié.
      etat = branche(locale, { signaux: EN_SERVICE });
      await page.reload();
      const comptes = section.getByTestId('klaviyo-evenements-comptes');
      await expect(comptes).toContainText('312');
      await capturer(page, CLE, 3, locale, undefined, 'haut', comptes, true, section);
    });
  });
}
