import { test, expect } from '../aide/test';
import { NAVIGATEUR, REGLAGES_DEMO, capturer, communs, langue, type Locale } from './donnees-demo';

/**
 * « Suivre la performance de mon équipe » : l'écran Team performance ouvert par le menu, une personne choisie dans les cartes
 * du haut, la case « Déduire le temps En attente » décochée, la carte des demandes, puis le tableau par personne.
 */
const CLE = 'suivre-la-performance-de-mon-equipe';
const MIN = 60_000;
const temps = (moyenne: number, mediane: number, n: number) => ({ moyenne: moyenne * MIN, mediane: mediane * MIN, n });
const personne = (userId: string, nom: string, chiffres: Record<string, unknown>) => ({ qui: { genre: 'collaborateur', userId, nom }, ...chiffres });

/** Les totaux sont la somme des trois personnes ; closes, closes sans réponse, sans clôture et en cours font les demandes. */
const EQUIPE = {
  mesureDepuis: '2026-09-29T08:30:00.000Z', mode: 'ouvre', fuseau: 'Europe/Paris',
  total: {
    affectees: 128, prises: 116, revenues: 27, closes: 86, closesSansReponse: 6, sansCloture: 11, enCoursDeLaPeriode: 13, enCours: 14, enAttente: 5,
    reponse: temps(14, 6, 104), clotureBrute: temps(310, 150, 86), clotureHorsAttente: temps(190, 100, 86),
  },
  parPersonne: [
    personne('u2', 'Inès Petit', {
      affectees: 49, prises: 45, revenues: 12, closes: 35, closesSansReponse: 2, sansCloture: 4, enCoursDeLaPeriode: 4, enCours: 4, enAttente: 2,
      reponse: temps(9, 5, 42), clotureBrute: temps(265, 120, 35), clotureHorsAttente: temps(140, 75, 35),
    }),
    personne('u1', 'Léa Martin', {
      affectees: 31, prises: 27, revenues: 6, closes: 20, closesSansReponse: 1, sansCloture: 3, enCoursDeLaPeriode: 3, enCours: 3, enAttente: 1,
      reponse: temps(12, 6, 24), clotureBrute: temps(290, 140, 20), clotureHorsAttente: temps(185, 95, 20),
    }),
    personne('u3', 'Tom Lefèvre', {
      affectees: 48, prises: 44, revenues: 9, closes: 31, closesSansReponse: 3, sansCloture: 4, enCoursDeLaPeriode: 6, enCours: 7, enAttente: 2,
      reponse: temps(21, 9, 38), clotureBrute: temps(375, 190, 31), clotureHorsAttente: temps(250, 130, 31),
    }),
  ],
};

for (const locale of ['fr', 'en'] as Locale[]) {
  test.describe(locale, () => {
    test.use({ ...NAVIGATEUR[locale], deviceScaleFactor: 2 });

    test(`${CLE} (${locale})`, async ({ page }) => {
      await langue(page, locale);
      await page.route('**/api/backend/**', async (route) => {
        const chemin = new URL(route.request().url()).pathname;
        const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
        if (chemin.endsWith('/stats/equipe')) return json(EQUIPE);
        if (chemin.endsWith('/settings')) return json(REGLAGES_DEMO);
        return json({});
      });
      await communs(page);
      await page.goto('/dashboard/equipe');
      await expect(page.getByTestId('equipe-affectees')).toHaveText('128');

      // 1. L'écran, par le menu de gauche.
      await capturer(page, CLE, 1, locale, undefined, 'haut', page.locator('nav a[href="/dashboard/equipe"]').first(), true);

      // 2. Les trois chiffres du haut.
      const cartes = page.getByTestId('equipe-affectees').locator('xpath=../..');
      await capturer(page, CLE, 2, locale, undefined, 'haut', cartes, true, cartes);

      // 3. La case décochée : la clôture passe au temps total.
      await page.getByTestId('equipe-deduire').uncheck();
      await expect(page.getByTestId('equipe-cloture-moyenne')).toHaveText('5 h 10');
      await capturer(page, CLE, 3, locale, undefined, 'haut', page.getByTestId('equipe-deduire'), 'horizontale', cartes);
      await page.getByTestId('equipe-deduire').check();

      // 4. Ce que deviennent les demandes.
      await capturer(page, CLE, 4, locale, undefined, 'haut', page.getByTestId('equipe-prises'), true, page.getByTestId('equipe-prises').locator('xpath=..'));

      // 5. Une ligne par personne.
      await capturer(page, CLE, 5, locale, undefined, 'haut', page.getByTestId('equipe-ligne-u2'), true, page.getByTestId('equipe-personnes').locator('xpath=../..'));
    });
  });
}
