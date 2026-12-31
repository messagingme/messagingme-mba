import { test, expect } from './aide/test';

/**
 * QUANTITATIF > TEAM PERFORMANCE : le traitement des conversations affectées, par personne (cadrage du 2026-12-31).
 *
 * 🔴 CE QUE CE FICHIER PROTÈGE : l'écran juge des personnes. Un temps inconnu s'écrit « non disponible », jamais 0 ; les
 * cartes montrent bien la personne choisie ; la case de l'attente change la clôture et elle seule, sans nouvel appel. Et la
 * console part AVANT l'API : sans la route, l'écran dit « pas encore disponible ». Le calcul : `tests/stats-equipe.test.ts`.
 */
const ADMIN = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };
const MIN = 60_000;
const RIEN = { moyenne: null, mediane: null, n: 0 };

const MARIE = {
  affectees: 52, prises: 55, revenues: 11, closes: 44, closesSansReponse: 2, sansCloture: 5, enCoursDeLaPeriode: 4, enCours: 3, enAttente: 1,
  reponse: { moyenne: 9 * MIN, mediane: 5 * MIN, n: 50 },
  clotureBrute: { moyenne: 200 * MIN, mediane: 100 * MIN, n: 44 },
  clotureHorsAttente: { moyenne: 140 * MIN, mediane: 70 * MIN, n: 44 },
};
// Une personne qui n'a encore répondu à rien : ses temps sont INCONNUS, pas nuls.
const PAUL = {
  affectees: 6, prises: 3, revenues: 0, closes: 0, closesSansReponse: 1, sansCloture: 0, enCoursDeLaPeriode: 2, enCours: 2, enAttente: 0,
  reponse: RIEN, clotureBrute: RIEN, clotureHorsAttente: RIEN,
};
const EQUIPE = {
  mesureDepuis: '2026-09-29T08:30:00.000Z', mode: 'ouvre', fuseau: 'Europe/Paris',
  total: {
    affectees: 61, prises: 60, revenues: 12, closes: 46, closesSansReponse: 3, sansCloture: 5, enCoursDeLaPeriode: 6, enCours: 7, enAttente: 4,
    reponse: { moyenne: 14 * MIN, mediane: 6 * MIN, n: 52 },
    clotureBrute: { moyenne: 250 * MIN, mediane: 130 * MIN, n: 46 },
    clotureHorsAttente: { moyenne: 190 * MIN, mediane: 100 * MIN, n: 46 },
  },
  parPersonne: [
    { qui: { genre: 'collaborateur', userId: 'u-marie', nom: 'Marie' }, ...MARIE },
    { qui: { genre: 'collaborateur', userId: 'u-paul', nom: 'Paul' }, ...PAUL },
    { qui: { genre: 'ancien' }, ...PAUL },
  ],
};

async function mock(page: import('@playwright/test').Page, opts: { equipe?: unknown; statut?: number } = {}) {
  const appels: string[] = [];
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), ADMIN);
  await page.route('**/api/backend/**', async (route) => {
    const url = route.request().url();
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (url.includes('/stats/equipe')) {
      appels.push(url);
      // Le 404 du ROUTEUR, celui d'une API qui ne connaît pas encore la route.
      if (opts.statut === 404) return json({ message: 'Route GET:/tenants/t-e2e/stats/equipe not found', error: 'Not Found', statusCode: 404 }, 404);
      return json(opts.equipe ?? EQUIPE);
    }
    if (url.includes('/unread-count')) return json({ count: 0 });
    if (url.endsWith('/me')) return json({ email: ADMIN.email, name: 'Jean Test', role: 'admin' });
    if (url.endsWith('/settings')) return json({ mbaEnabled: false, hubspotListsEnabled: false, campaignsPaused: false, autoRetryEnabled: false, controlHandbackSeconds: null, mbaHandoffMode: null, timezone: 'Europe/Paris', businessHours: {} });
    return json({});
  });
  return { appels };
}

test.describe('Quantitatif > Team performance', () => {
  test('les cartes de l’équipe, les compteurs, le tableau, et la phrase qui dit comment on compte', async ({ page }) => {
    await mock(page);
    await page.goto('/dashboard/equipe');
    await expect(page.getByTestId('equipe-affectees')).toHaveText('61');
    await expect(page.getByTestId('equipe-reponse-moyenne')).toHaveText('14 min');
    await expect(page.getByTestId('equipe-reponse-mediane')).toHaveText('6 min');
    await expect(page.getByTestId('equipe-cloture-moyenne')).toHaveText('3 h 10');
    await expect(page.getByTestId('equipe-cloture-mediane')).toHaveText('1 h 40');
    await expect(page.getByTestId('equipe-prises')).toHaveText('Demandes 60, dont 12 revenues');
    await expect(page.getByTestId('equipe-closes')).toHaveText('46');
    await expect(page.getByTestId('equipe-closes-sans-reponse')).toHaveText('3');
    await expect(page.getByTestId('equipe-sans-cloture')).toHaveText('5');
    // La période et « en ce moment » sont deux comptes : 6 en cours commencées dans la période, 7 toutes dates.
    await expect(page.getByTestId('equipe-ouvertes-periode')).toHaveText('6');
    await expect(page.getByTestId('equipe-maintenant')).toContainText('7 en cours, 4 en attente');
    await expect(page.getByTestId('equipe-ligne-u-marie').locator('td')).toHaveText(['Marie', '52', '55', '9 min', '44', '2 h 20', '3', '1']);
    await expect(page.getByTestId('equipe-ligne-ancien')).toContainText('Ancien collaborateur');
    await expect(page.getByTestId('equipe-mode')).toContainText('heures d’ouverture');
    await expect(page.getByTestId('equipe-mesure-depuis')).toContainText('Mesuré depuis le');
    // Le nombre et la durée ne portent plus presque le même nom.
    await expect(page.getByTestId('equipe-personnes').locator('th')).toHaveText(['Personne', 'Affectées', 'Demandes', 'Prise en charge', 'Closes', 'Clôture', 'En cours', 'En attente']);
    for (const dit of [
      'Un message écrit depuis l’application WhatsApp Business, ou une réponse par e-mail, ne compte pas',
      'n’est mesuré que depuis la mise en service de ce statut',
      '« En cours » ne compte pas les conversations « En attente »',
      'ne compte que les conversations affectées à une personne',
    ]) await expect(page.getByTestId('equipe-explication')).toContainText(dit);
    await expect(page.locator('nav a[href="/dashboard/equipe"]').first()).toBeVisible();
  });

  test('🔴 choisir une personne ramène les cartes à SA ligne, et « Toute l’équipe » les rend', async ({ page }) => {
    const { appels } = await mock(page);
    await page.goto('/dashboard/equipe');
    await expect(page.getByTestId('equipe-affectees')).toHaveText('61');
    const avant = appels.length;
    await page.getByTestId('equipe-personne').selectOption({ label: 'Marie' });
    await expect(page.getByTestId('equipe-affectees')).toHaveText('52');
    await expect(page.getByTestId('equipe-reponse-moyenne')).toHaveText('9 min');
    await expect(page.getByTestId('equipe-cloture-moyenne')).toHaveText('2 h 20');
    await expect(page.getByTestId('equipe-prises')).toContainText('55');
    await expect(page.getByTestId('equipe-maintenant')).toContainText('3 en cours, 1 en attente');
    await page.getByTestId('equipe-personne').selectOption('');
    await expect(page.getByTestId('equipe-affectees')).toHaveText('61');
    expect(appels.length).toBe(avant);
  });

  test('🔴 la case « Déduire le temps En attente », cochée d’office, change la clôture seule et sans nouvel appel', async ({ page }) => {
    const { appels } = await mock(page);
    await page.goto('/dashboard/equipe');
    await expect(page.getByTestId('equipe-deduire')).toBeChecked();
    await expect(page.getByTestId('equipe-cloture-moyenne')).toHaveText('3 h 10');
    const avant = appels.length;
    await page.getByTestId('equipe-deduire').uncheck();
    await expect(page.getByTestId('equipe-cloture-moyenne')).toHaveText('4 h 10');
    await expect(page.getByTestId('equipe-cloture-mediane')).toHaveText('2 h 10');
    await expect(page.getByTestId('equipe-ligne-u-marie')).toContainText('3 h 20');
    await expect(page.getByTestId('equipe-reponse-moyenne')).toHaveText('14 min');
    expect(appels.length).toBe(avant);
  });

  test('🔴 un temps INCONNU s’écrit « non disponible », jamais 0, dans les cartes comme dans le tableau', async ({ page }) => {
    await mock(page);
    await page.goto('/dashboard/equipe');
    await expect(page.getByTestId('equipe-ligne-u-paul').locator('td')).toHaveText(['Paul', '6', '3', 'non disponible', '0', 'non disponible', '2', '0']);
    await page.getByTestId('equipe-personne').selectOption({ label: 'Paul' });
    for (const id of ['equipe-reponse-moyenne', 'equipe-reponse-mediane', 'equipe-cloture-moyenne', 'equipe-cloture-mediane']) {
      await expect(page.getByTestId(id)).toHaveText('non disponible');
    }
  });

  test('🔴 la route absente (404, API pas encore déployée) : « pas encore disponible », pas une erreur', async ({ page }) => {
    await mock(page, { statut: 404 });
    await page.goto('/dashboard/equipe');
    await expect(page.getByTestId('equipe-indisponible')).toBeVisible();
    await expect(page.getByTestId('equipe-affectees')).toHaveCount(0);
  });

  test('🔴 une réponse d’une autre forme : « pas lisible », jamais des zéros', async ({ page }) => {
    await mock(page, { equipe: { ...EQUIPE, total: { affectees: 3 } } });
    await page.goto('/dashboard/equipe');
    await expect(page.getByTestId('equipe-illisible')).toBeVisible();
    await expect(page.getByTestId('equipe-affectees')).toHaveCount(0);
  });

  test('un espace sans heures d’ouverture et sans affectation : temps brut dit, et une phrase à la place du tableau', async ({ page }) => {
    await mock(page, { equipe: { ...EQUIPE, mode: 'brut', mesureDepuis: null, parPersonne: [] } });
    await page.goto('/dashboard/equipe');
    await expect(page.getByTestId('equipe-mode')).toContainText('temps brut');
    await expect(page.getByTestId('equipe-mesure-depuis')).toContainText('non disponible');
    await expect(page.getByTestId('equipe-vide')).toBeVisible();
    await expect(page.getByTestId('equipe-personnes')).toHaveCount(0);
  });

  test('🔴 la période change : nouvelle lecture, et une personne sans ligne ne prête pas son nom aux chiffres de l’équipe', async ({ page }) => {
    const { appels } = await mock(page);
    await page.goto('/dashboard/equipe');
    await page.getByTestId('equipe-personne').selectOption({ label: 'Marie' });
    await page.getByTestId('equipe-deduire').uncheck();
    const du = (u: string): string | null => /from=(\d{4}-\d{2}-\d{2})/.exec(u)?.[1] ?? null;
    const premier = du(appels[0] ?? '');
    expect(premier).not.toBeNull();
    // La plus récente des routes l'emporte : sur la nouvelle période, Marie n'a aucune ligne.
    await page.route('**/stats/equipe**', async (route) => {
      appels.push(route.request().url());
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...EQUIPE, parPersonne: EQUIPE.parPersonne.slice(1) }) });
    });
    await page.getByTestId('range-bar').getByRole('button', { name: /^7 / }).click();
    await expect.poll(() => appels.map(du).some((d) => d !== null && d > premier!)).toBe(true);
    await expect(page.getByTestId('equipe-personne')).toHaveValue('');
    await expect(page.getByTestId('equipe-affectees')).toHaveText('61');
    // La case, elle, survit au changement de période.
    await expect(page.getByTestId('equipe-deduire')).not.toBeChecked();
  });
});
