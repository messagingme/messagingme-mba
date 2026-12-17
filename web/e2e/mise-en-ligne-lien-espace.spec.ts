import { test, expect } from './aide/test';

/**
 * LE LIEN DE L'E-MAIL DU SUIVI OUVRE LA PAGE DU OUI DANS SON ESPACE (`/mise-en-ligne?id=<mise en ligne>&e=<espace>`, CSM
 * virtuel, lot 6, livraison 6.3 ; plan `docs/superpowers/plans/2026-12-17-csm-lot6-3-email.md`).
 *
 * L'e-mail part à l'administrateur qui avait cliqué, qui peut être connecté à un AUTRE de ses espaces : la page bascule
 * d'abord (`EspaceDuLien`, comme le lien d'une conversation), recharge, puis lit la mise en ligne DANS l'espace du lien.
 * Un refus le dit, sans boucle ; un lien sans `e` (l'écran d'un outil) s'ouvre comme avant.
 *
 * La preuve est l'adresse appelée : la mise en ligne est lue sous `/tenants/<espace du lien>/mises-en-ligne/<id>`.
 */
const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };
const AUTRE = 't-autre';
const ID = '66666666-6666-4666-8666-666666666666';

const vue = {
  id: ID, libelle: 'Publier « Accueil »', recapitulatif: ['Publier le scénario « Accueil »'], etat: 'proposee',
  expireLe: new Date(Date.now() + 3600_000).toISOString(), accepteeLe: null, termineeLe: null,
  actions: [{ type: 'publier', nom: 'Accueil', scenario: 's1', resultat: null }],
};

async function monter(page: import('@playwright/test').Page, o: { bascule: 'ok' | 'refus' }) {
  const lectures: string[] = [];
  const bascules: string[] = [];
  await page.addInitScript((s) => {
    // Une seule fois : le rechargement qui suit la bascule doit garder la session NEUVE.
    if (!window.sessionStorage.getItem('e2e-session-posee')) {
      window.localStorage.setItem('mba.session', JSON.stringify(s));
      window.sessionStorage.setItem('e2e-session-posee', '1');
    }
  }, SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname;
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin.endsWith('/changer-espace')) {
      bascules.push(`${chemin}:${JSON.stringify(req.postDataJSON())}`);
      return o.bascule === 'ok'
        ? json({ token: 'e2e-token-autre', user: { email: SESSION.email, role: 'admin', tenantId: AUTRE } })
        : json({ error: 'espace inconnu' }, 404);
    }
    // La mise en ligne n'existe que dans l'espace du lien.
    if (chemin.includes('/mises-en-ligne/')) {
      lectures.push(chemin);
      return chemin.includes(`/tenants/${AUTRE}/`) ? json(vue) : json({ error: 'mise en ligne inconnue' }, 404);
    }
    if (chemin.endsWith('/me')) return json({ email: SESSION.email, name: 'Jean Test', role: 'admin' });
    return json({});
  });
  return { lectures, bascules };
}

test('🔴 un lien d’un autre espace bascule, recharge et lit la mise en ligne dans cet espace', async ({ page }) => {
  const { lectures, bascules } = await monter(page, { bascule: 'ok' });
  await page.goto(`/mise-en-ligne?id=${ID}&e=${AUTRE}`);
  await expect(page.getByTestId('mise-en-ligne-bouton')).toHaveText('Publier « Accueil »');
  expect(bascules).toEqual([`/api/backend/tenants/${SESSION.tenantId}/changer-espace:{"tenantId":"${AUTRE}"}`]);
  expect(await page.evaluate(() => JSON.parse(window.localStorage.getItem('mba.session') ?? '{}').tenantId)).toBe(AUTRE);
  // La page n'a rien lu dans l'ancien espace : elle attendait la bascule.
  expect(lectures).toEqual([`/api/backend/tenants/${AUTRE}/mises-en-ligne/${ID}`]);
});

test('🔴 un espace refusé le dit, sans boucle', async ({ page }) => {
  const { bascules } = await monter(page, { bascule: 'refus' });
  await page.goto(`/mise-en-ligne?id=${ID}&e=${AUTRE}`);
  await expect(page.getByTestId('mise-en-ligne-lien-refuse')).toBeVisible();
  // Laisser à une boucle éventuelle le temps de se montrer.
  await page.waitForTimeout(1500);
  expect(bascules).toHaveLength(1);
  await expect(page.getByTestId('mise-en-ligne-bouton')).toHaveCount(0);
});

test('un lien sans espace (l’écran d’un outil) s’ouvre sans bascule, dans l’espace courant', async ({ page }) => {
  const { lectures, bascules } = await monter(page, { bascule: 'ok' });
  await page.goto(`/mise-en-ligne?id=${ID}`);
  await expect(page.getByTestId('mise-en-ligne-erreur')).toBeVisible();
  expect(bascules).toEqual([]);
  expect(lectures).toEqual([`/api/backend/tenants/${SESSION.tenantId}/mises-en-ligne/${ID}`]);
});
