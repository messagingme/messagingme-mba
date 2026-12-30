import { test, expect } from './aide/test';

/**
 * L'ONGLET « APPELS » DE `/ops` (demande de Julien du 2026-12-27 ; route `GET /ops/appels`, tenue côté serveur par
 * `tests/ops-appels.test.ts`).
 *
 * Ce que ces tests protègent à l'écran : la ligne d'un espace avec ses appels du jour, sa moyenne, son pic et ses
 * plafonds ; un espace qui a atteint un plafond ressort d'un coup d'œil ; un espace sans jour plein le dit au lieu
 * d'afficher zéro ; la fenêtre vide dit que les chiffres s'accumulent ; et une API plus ancienne dit « pas encore
 * disponible » au lieu d'une erreur brute (la console est publiée avant l'API).
 */
const SESSION_OPS = { token: 'session-ops-e2e', email: 'exploitant@e2e.test' };
const BASE = { genereLe: '2026-12-30T11:00:00.000Z', jour: '2026-12-30', depuis: '2026-12-23', jusqua: '2026-12-29', plafondsDesLe: null, suiviEteint: false };
const GROS = {
  code: 'gros01', nom: 'Transferts du Nord', offre: 'base', plafondHeure: 100, plafondJour: 1000,
  aujourdhui: 1000, moyenneJour: 4300, joursComptes: 7, picHeure: 100, picHeureLe: '2026-12-29T08:00:00.000Z', joursAuPlafond: 2, heuresAuPlafond: 31,
  plafondMois: 10_000, ceMois: 10_420,
};
const SAGE = {
  code: 'sage02', nom: 'Atelier Céramique', offre: 'solo', plafondHeure: 250, plafondJour: 5000,
  aujourdhui: 12, moyenneJour: 40, joursComptes: 3, picHeure: 18, picHeureLe: '2026-12-28T14:00:00.000Z', joursAuPlafond: 0, heuresAuPlafond: 0,
  plafondMois: 50_000, ceMois: 310,
};
const NEUF = {
  code: 'neuf03', nom: 'Espace du jour', offre: 'pro', plafondHeure: 1000, plafondJour: null,
  aujourdhui: 64, moyenneJour: null, joursComptes: 0, picHeure: 64, picHeureLe: '2026-12-30T10:00:00.000Z', joursAuPlafond: 0, heuresAuPlafond: 0,
};

async function ouvrir(page: import('@playwright/test').Page, o: { status?: number; body?: unknown } = {}) {
  let lectures = 0;
  await page.addInitScript((s) => window.localStorage.setItem('mba.sessionOps', JSON.stringify(s)), SESSION_OPS);
  await page.route('**/api/backend/**', async (route) => {
    const url = new URL(route.request().url());
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (url.pathname.endsWith('/ops/appels')) {
      lectures += 1;
      return json(o.body ?? { ...BASE, espaces: [GROS, NEUF, SAGE] }, o.status ?? 200);
    }
    return json({});
  });
  await page.goto('/ops?tab=appels');
  return () => lectures;
}

test.describe('Ops : l’onglet Appels', () => {
  test('🔴 la ligne d’un espace : ses appels du jour, sa moyenne, son pic, ses plafonds, et le plafond atteint qui ressort', async ({ page }) => {
    await ouvrir(page);
    await expect(page.getByTestId('mba-tab-appels')).toHaveAttribute('aria-selected', 'true');
    const gros = page.getByTestId('ops-appels-ligne-gros01');
    await expect(gros).toContainText('Transferts du Nord');
    await expect(gros).toContainText('gros01 · Free');
    await expect(gros).toContainText(/4\s300/);
    await expect(gros).toContainText(/100 par heure/);
    await expect(gros).toContainText(/1\s000 par jour/);
    // Le mois (2026-12-30) : son compte, son plafond, et le mois atteint qui ressort avec les jours et les heures.
    await expect(gros).toContainText(/10\s000 par mois/);
    await expect(page.getByTestId('ops-appels-mois-gros01')).toHaveText(/10\s420/);
    await expect(page.getByTestId('ops-appels-mois-sage02')).toHaveText('310');
    await expect(gros).toHaveAttribute('data-au-plafond', 'oui');
    await expect(gros.getByTestId('ops-appels-atteint')).toHaveText('le mois · 2 jour(s) · 31 heure(s)');
    // Un espace sous ses plafonds ne ressort pas, et sa moyenne dit sur combien de jours elle porte.
    const sage = page.getByTestId('ops-appels-ligne-sage02');
    await expect(sage).toHaveAttribute('data-au-plafond', 'non');
    await expect(sage).toContainText('sage02 · Solo');
    await expect(sage).toContainText('sur 3 j');
    await expect(sage.getByTestId('ops-appels-atteint')).toHaveCount(0);
    await expect(page.getByTestId('ops-appels-bilan')).toContainText('3 espace(s), dont 1 ont atteint un plafond');
  });

  test('un espace sans jour plein le dit, et une formule sans plafond du jour aussi', async ({ page }) => {
    await ouvrir(page);
    const neuf = page.getByTestId('ops-appels-ligne-neuf03');
    await expect(neuf).toContainText('pas encore de jour plein');
    await expect(neuf).toContainText('aucun par jour');
    // Une API d'avant le plafond du mois ne rend pas ces deux champs : la ligne tient quand même.
    await expect(page.getByTestId('ops-appels-mois-neuf03')).toHaveText('sans plafond');
    await expect(neuf).toContainText(/1\s000 par heure/);
  });

  test('avant la date d’application, l’écran dit quand les plafonds s’appliquent ; le levier tiré, que plus rien ne se compte', async ({ page }) => {
    await ouvrir(page, { body: { ...BASE, plafondsDesLe: '2026-12-29', suiviEteint: true, espaces: [SAGE] } });
    await expect(page.getByTestId('ops-appels-date-des-plafonds')).toContainText('29 déc.');
    await expect(page.getByTestId('ops-appels-eteint')).toContainText('API_PLAFOND_JOUR=0');
  });

  test('aucun appel compté : l’écran dit que les chiffres s’accumulent depuis le déploiement', async ({ page }) => {
    await ouvrir(page, { body: { ...BASE, espaces: [] } });
    await expect(page.getByTestId('ops-appels-vide')).toContainText('s’accumulent depuis le déploiement');
    await expect(page.getByTestId('ops-appels-bilan')).toHaveCount(0);
  });

  test('🔴 une API plus ancienne (404) : « pas encore disponible », pas une erreur brute', async ({ page }) => {
    const lectures = await ouvrir(page, { status: 404, body: { message: 'Route GET:/ops/appels not found' } });
    await expect(page.getByTestId('ops-appels-erreur')).toContainText('n’est pas encore disponible');
    await expect(page.getByTestId('ops-appels-erreur')).not.toContainText('Route GET');
    await expect(page.getByTestId('ops-appels-table')).toHaveCount(0);
    expect(lectures()).toBeGreaterThan(0);
  });

  test('une lecture en échec (503) le dit, sans tableau', async ({ page }) => {
    await ouvrir(page, { status: 503, body: { error: 'appels illisibles pour le moment' } });
    await expect(page.getByTestId('ops-appels-erreur')).toContainText('Appels illisibles');
    await expect(page.getByTestId('ops-appels-table')).toHaveCount(0);
  });
});
