import { test, expect, type Page } from './aide/test';

/**
 * LES DEUX RÈGLES DE RÉAFFECTATION, PARAMÈTRES > GÉNÉRAL (plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`,
 * lot 3, tâche 3.9). Le serveur tient la frontière (admins, Business et Entreprise : `tests/http-groupes.test.ts`) ; ici,
 * ce que l'écran montre et envoie : une règle à la fois, retour en arrière sur un refus, fermée en Pro avec l'offre qui
 * l'ouvre, invisible d'un manager.
 */
const PRO = ['inbox', 'scenarios', 'statistiques', 'email', 'console', 'assistants'];
const BUSINESS = [...PRO, 'agent_meta', 'aide', 'widget_personnalise', 'groupes'];
const limites = (utilisateurs: number) => ({
  utilisateurs, admins: null, contacts: 5000, envoisModelesMois: null, automations: null, suppressionsJour: null,
  adressesWebhook: 5, journalWebhooksJours: 30, conservationJours: 90, commissionPct: 15, badge: false, numeroInclus: true,
});
const GRILLE = {
  free: { fonctions: [], limites: { ...limites(1), badge: true, numeroInclus: false } },
  pro: { fonctions: PRO, limites: limites(3) },
  business: { fonctions: BUSINESS, limites: limites(5) },
  entreprise: { fonctions: BUSINESS, limites: { ...limites(5), utilisateurs: null } },
};
const vue = (offre: 'pro' | 'business') => ({
  offre, fonctions: offre === 'pro' ? PRO : BUSINESS, limites: limites(offre === 'pro' ? 3 : 5),
  usage: { envoisModelesMois: null, contacts: 10, automations: 1, membres: 2 }, grille: GRILLE,
  prixPro: { moisCentimes: 4900, anCentimes: 49000 }, suiteDuNumero: null, essai: { jours: 14, possible: false, finLe: null },
  sieges: null, prixSiege: { moisCentimes: 1500, anCentimes: 15000 }, upgradeUrl: 'https://console.e2e.test/offre',
});

async function monter(page: Page, o: { role?: string; offre?: 'pro' | 'business'; refus?: boolean } = {}) {
  const role = o.role ?? 'admin';
  const patches: unknown[] = [];
  const lectures: string[] = [];
  const session = { token: 'e2e-token', email: 'moi@e2e.test', role, tenantId: 't-e2e' };
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), session);
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname.replace('/api/backend', '');
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin === '/tenants/t-e2e/regles-affectation') {
      lectures.push(req.method());
      if (req.method() === 'PATCH') {
        patches.push(req.postDataJSON());
        if (o.refus) return json({ error: 'refusé' }, 500);
        return json({ agentsPeuventReaffecter: false, managersHorsGroupes: true, ...(req.postDataJSON() as object) });
      }
      return json({ agentsPeuventReaffecter: false, managersHorsGroupes: true });
    }
    if (chemin === '/tenants/t-e2e/offre') return json(vue(o.offre ?? 'business'));
    if (chemin.endsWith('/settings/agents-peuvent-prendre')) return json({ actif: false });
    if (chemin.endsWith('/settings')) return json({ mbaEnabled: false, autoRetryEnabled: false, timezone: 'Europe/Paris', businessHours: {} });
    if (chemin.endsWith('/contacts/blocked')) return json({ contacts: [] });
    if (chemin.endsWith('/unread-count')) return json({ count: 0 });
    if (chemin.endsWith('/me')) return json({ email: 'moi@e2e.test', name: 'Moi', role });
    return json({});
  });
  await page.goto('/parametres');
  return Object.assign(patches, { lectures });
}

test.describe('Paramètres : la réaffectation des conversations (lot 3 des groupes)', () => {
  test('🔴 un admin en Business change UNE règle à la fois, telle que le serveur l’attend', async ({ page }) => {
    const patches = await monter(page);
    await expect(page.getByTestId('param-regles-affectation')).toBeVisible();
    const agents = page.getByTestId('param-agents-reaffectent-toggle');
    const managers = page.getByTestId('param-managers-hors-groupes-toggle');
    await expect(agents).toHaveAttribute('aria-pressed', 'false');
    await expect(managers).toHaveAttribute('aria-pressed', 'true');

    await agents.click();
    await expect.poll(() => patches.length, { timeout: 10_000 }).toBe(1);
    expect(patches[0]).toEqual({ agentsPeuventReaffecter: true });
    await expect(agents).toHaveAttribute('aria-pressed', 'true');

    await managers.click();
    await expect.poll(() => patches.length, { timeout: 10_000 }).toBe(2);
    expect(patches[1]).toEqual({ managersHorsGroupes: false });
  });

  test('un refus du serveur remet l’interrupteur et le dit', async ({ page }) => {
    await monter(page, { refus: true });
    const agents = page.getByTestId('param-agents-reaffectent-toggle');
    await agents.click();
    await expect(page.getByTestId('param-regles-affectation')).toContainText(/erreur|error/);
    await expect(agents).toHaveAttribute('aria-pressed', 'false');
  });

  test('🔴 en Pro : fermée avec l’offre qui l’ouvre, et la route n’est pas lue', async ({ page }) => {
    const appels = await monter(page, { offre: 'pro' });
    await expect(page.getByTestId('param-regles-affectation-fermee')).toContainText(/Business/);
    await expect(page.getByTestId('param-regles-affectation')).toHaveCount(0);
    expect(appels.lectures).toEqual([]);
  });

  test('un manager ne la voit pas : les règles sont celles des admins', async ({ page }) => {
    await monter(page, { role: 'manager' });
    await expect(page.getByTestId('param-prise-agents')).toBeVisible();
    await expect(page.getByTestId('param-regles-affectation')).toHaveCount(0);
    await expect(page.getByTestId('param-regles-affectation-fermee')).toHaveCount(0);
  });
});
