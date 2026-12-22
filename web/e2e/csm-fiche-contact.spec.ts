import { test, expect } from './aide/test';
import { TESTID_CSM } from '../lib/partage/cibles-console';

/**
 * LA FICHE QUE L'ADRESSE DÉSIGNE (parité des deux CSM, lot 7, plan `2026-12-21-parite-contacts-champs-inbox.md`) : le CSM
 * de la console écrit une fiche (son nom, un champ, son blocage) puis l'ouvre, `?contact=<identifiant>`, et y entoure la
 * section écrite. La fiche se lit par son identifiant : la liste n'en montre qu'une page, et une fiche ancienne n'y a pas
 * de ligne (ici, la liste est vide).
 *
 * 🔴 Le paramètre se relit à CHAQUE changement d'adresse, pas seulement au montage : le panneau emmène sans recharger la
 * page. Le changement se fait ici par `history.pushState`, que le routeur de Next suit comme une navigation du panneau.
 */
const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };
const ANNA = '0f8c2a4e-1b3d-4c5e-8f9a-0b1c2d3e4f5a';
const BRUNO = '7d1e9b2c-3a4f-4b5c-9d6e-1f2a3b4c5d6e';
const fiche = (id: string, nom: string, o: Record<string, unknown> = {}) => ({
  id, phoneE164: '+33612345678', bsuid: null, externalId: null, profileName: nom, optInStatus: 'opted_in', fields: {},
  tags: [], createdAt: '2026-01-01T00:00:00.000Z', blockedAt: null, ...o,
});
const FICHES: Record<string, unknown> = {
  [ANNA]: fiche(ANNA, 'Anna Vip', { fields: { ville: 'Paris' } }),
  [BRUNO]: fiche(BRUNO, 'Bruno Martin', { blockedAt: '2026-12-21T10:00:00.000Z' }),
};

/** Les fiches lues par leur identifiant ; `routeFiche: false` : une API d'avant la route (404 de Fastify). */
async function mockContacts(page: import('@playwright/test').Page, o: { routeFiche?: boolean } = {}): Promise<string[]> {
  const lectures: string[] = [];
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const url = new URL(route.request().url());
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    const lue = /\/contacts\/([^/]+)\/fiche$/.exec(url.pathname);
    if (lue) {
      lectures.push(lue[1]!);
      if (o.routeFiche === false) return json({ message: `Route GET:${url.pathname} not found`, error: 'Not Found', statusCode: 404 }, 404);
      const c = FICHES[lue[1]!];
      return c === undefined ? json({ error: 'contact inconnu' }, 404) : json({ contact: c });
    }
    // Une fiche sans conversation : pas de résumé.
    if (/\/contacts\/[^/]+\/resume$/.test(url.pathname)) return json({ error: 'contact inconnu' }, 404);
    if (url.pathname.endsWith('/conversations/todo-count')) return json({ count: 0 });
    if (url.pathname.endsWith('/contacts')) return json({ contacts: [], total: 0 });
    if (url.pathname.endsWith('/user-fields')) return json({ fields: [{ key: 'ville', label: 'Ville', type: 'text' }] });
    if (url.pathname.endsWith('/tags')) return json({ tags: [] });
    if (url.pathname.endsWith('/me')) return json({ email: 'admin@e2e.test', name: 'Jean Test', role: 'admin' });
    return json({});
  });
  return lectures;
}

test.describe('CSM : la fiche que l’adresse désigne', () => {
  test('🔴 au montage : la fiche s’ouvre par son identifiant, hors de la liste ; ses sections nomment leur contact', async ({ page }) => {
    const lectures = await mockContacts(page);
    await page.goto(`/contacts?contact=${ANNA}`);
    await expect(page.getByRole('dialog', { name: 'Anna Vip' })).toBeVisible();
    await expect(page.getByTestId(TESTID_CSM.ficheChamps(ANNA))).toContainText('Paris');
    await expect(page.getByTestId(TESTID_CSM.ficheBase(ANNA))).toContainText('Nom WhatsApp');
    await expect(page.getByTestId(TESTID_CSM.ficheModeration(ANNA))).toContainText('bloquer ce contact');
    // Les testids que visent les e2e de la fiche restent, dans leurs enveloppes.
    await expect(page.getByTestId(TESTID_CSM.ficheBase(ANNA)).getByTestId('fiche-champs-base')).toBeVisible();
    await expect(page.getByTestId(TESTID_CSM.ficheChamps(ANNA)).getByTestId('fiche-bloc-champs')).toBeVisible();
    expect(lectures).toEqual([ANNA]);
  });

  test('🔴 un changement d’adresse sans rechargement ouvre l’autre fiche, une fois par valeur', async ({ page }) => {
    const lectures = await mockContacts(page);
    await page.goto(`/contacts?contact=${ANNA}`);
    await expect(page.getByRole('dialog', { name: 'Anna Vip' })).toBeVisible();
    await page.evaluate((id) => window.history.pushState(null, '', `/contacts?contact=${id}`), BRUNO);
    await expect(page.getByRole('dialog', { name: 'Bruno Martin' })).toBeVisible();
    await expect(page.getByTestId(TESTID_CSM.ficheModeration(BRUNO))).toContainText('bloqué');
    // 🔴 La fiche d'un autre contact n'est jamais entourée à sa place : chaque section nomme le sien.
    await expect(page.getByTestId(TESTID_CSM.ficheModeration(ANNA))).toHaveCount(0);
    // 🔴 La personne la ferme : l'adresse perd `?contact=` (relecture du lot 7), et la fiche ne revient pas d'elle-même.
    await page.getByTestId('modale-fermer').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(/\/contacts$/);
    await page.waitForTimeout(600);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // Désignée de nouveau ensuite, elle se rouvre.
    await page.evaluate((id) => window.history.pushState(null, '', `/contacts?contact=${id}`), BRUNO);
    await expect(page.getByRole('dialog', { name: 'Bruno Martin' })).toBeVisible();
    expect(lectures).toEqual([ANNA, BRUNO, BRUNO]);
  });

  test('une API d’avant la route (404) : aucune fiche, la liste reste ; un identifiant illisible n’est pas lu', async ({ page }) => {
    const lectures = await mockContacts(page, { routeFiche: false });
    await page.goto(`/contacts?contact=${ANNA}`);
    await expect.poll(() => lectures).toEqual([ANNA]);
    await page.waitForTimeout(600);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText(/Aucun contact pour l’instant/)).toBeVisible();
    await page.evaluate(() => window.history.pushState(null, '', '/contacts?contact=pas-un-uuid'));
    await page.waitForTimeout(600);
    expect(lectures).toEqual([ANNA]);
  });
});
