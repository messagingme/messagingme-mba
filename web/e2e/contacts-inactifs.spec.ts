import { test, expect, type Page } from './aide/test';
import { repondre } from './aide/confirmation';

/**
 * « EFFACER LES CONTACTS SANS MESSAGE DEPUIS X JOURS » DANS PARAMÈTRES (décision de Julien du 2026-12-07). La section
 * n'existe qu'en Business et en Entreprise ; l'activer ou changer X passe par une confirmation qui dit l'irréversible et le
 * nombre de contacts qui partiront dans l'heure, l'éteindre non.
 */
const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };

async function monter(page: Page, o: { possible: boolean; jours?: number | null; aEffacer?: number }) {
  const patches: unknown[] = [];
  const apercus: string[] = [];
  let jours = o.jours ?? null;
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const chemin = url.pathname.replace('/api/backend', '');
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin === '/tenants/t-e2e/settings/contacts-inactifs') {
      if (req.method() === 'PATCH') {
        patches.push(req.postDataJSON());
        jours = (req.postDataJSON() as { jours: number | null }).jours;
        return json({ jours });
      }
      const demande = url.searchParams.get('jours');
      if (demande !== null) apercus.push(demande);
      return json({ jours, possible: o.possible, max: 90, ...(demande !== null ? { aEffacer: o.aEffacer ?? 0 } : {}) });
    }
    if (chemin === '/tenants/t-e2e/settings/contacts-remplacer-anciens') return json({ actif: false, possible: o.possible });
    if (chemin === '/tenants/t-e2e/settings') return json({ mbaEnabled: false, autoRetryEnabled: false, timezone: 'Europe/Paris', businessHours: {} });
    if (chemin === '/tenants/t-e2e/settings/agents-peuvent-prendre') return json({ actif: false });
    if (chemin === '/tenants/t-e2e/contacts/blocked') return json({ contacts: [] });
    if (chemin.endsWith('/me')) return json({ email: 'admin@e2e.test', name: 'Moi', role: 'admin' });
    return json({});
  });
  return { patches, apercus };
}

test.describe('🔴 Paramètres : effacer les contacts sans message', () => {
  test('un Business : l’activer annonce le nombre de contacts qui partent ; annulée, rien ne part', async ({ page }) => {
    const { patches, apercus } = await monter(page, { possible: true, aEffacer: 12 });
    await page.goto('/parametres');
    await expect(page.getByTestId('param-contacts-inactifs-jours')).toHaveValue('30');
    const toggle = page.getByTestId('param-contacts-inactifs-toggle');
    await toggle.click();
    await repondre(page, false, '12 contacts seront effacés dans l’heure');
    expect(patches).toEqual([]);
    await toggle.click();
    await repondre(page, true, 'Aucun contact n’est protégé');
    await expect.poll(() => patches.length).toBe(1);
    expect(patches[0]).toEqual({ jours: 30 });
    expect(apercus).toEqual(['30', '30']);
  });

  test('active : changer X passe par la confirmation, avec le nouveau X', async ({ page }) => {
    const { patches, apercus } = await monter(page, { possible: true, jours: 30, aEffacer: 1 });
    await page.goto('/parametres');
    const champ = page.getByTestId('param-contacts-inactifs-jours');
    await expect(champ).toHaveValue('30');
    await champ.fill('7');
    await page.getByTestId('param-contacts-inactifs-enregistrer').click();
    await repondre(page, true, '1 contact sera effacé dans l’heure');
    await expect.poll(() => patches.length).toBe(1);
    expect(patches[0]).toEqual({ jours: 7 });
    expect(apercus).toEqual(['7']);
  });

  test('l’éteindre se fait sans confirmation ; un X hors bornes ne s’enregistre pas', async ({ page }) => {
    const { patches } = await monter(page, { possible: true, jours: 30 });
    await page.goto('/parametres');
    await page.getByTestId('param-contacts-inactifs-jours').fill('91');
    await expect(page.getByTestId('param-contacts-inactifs-enregistrer')).toBeDisabled();
    await page.getByTestId('param-contacts-inactifs-toggle').click();
    await expect.poll(() => patches.length).toBe(1);
    expect(patches[0]).toEqual({ jours: null });
    await expect(page.getByTestId('confirmation')).toHaveCount(0);
  });

  test('un X plus long que la conservation (elle a raccourci) : la règle se dit suspendue', async ({ page }) => {
    await monter(page, { possible: true, jours: 120 });
    await page.goto('/parametres');
    await expect(page.getByTestId('param-contacts-inactifs-suspendue')).toContainText('Suspendue : 120 jours dépasse');
  });

  test('🔴 un Pro ou une Free : la section n’existe pas', async ({ page }) => {
    await monter(page, { possible: false });
    await page.goto('/parametres');
    await expect(page.getByTestId('param-prise-agents')).toBeVisible();
    await expect(page.getByTestId('param-contacts-inactifs')).toHaveCount(0);
  });
});
