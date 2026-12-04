import { test, expect, type Page } from './aide/test';

/**
 * SCÉNARIO > AUTOMATION > KLAVIYO (lot A de l'intégration Klaviyo) : la page fabrique ce qu'un marchand colle dans
 * l'action Webhook d'un flow Klaviyo. La forme du corps est prouvée contre le serveur par `tests/klaviyo-flow-corps.test.ts` ;
 * ici, ce que l'écran propose et montre. Le serveur est simulé.
 */
const TENANT = 'tenant-e2e';
const LIMITES = {
  utilisateurs: 3, admins: 2, contacts: 5000, envoisModelesMois: null, automations: null, suppressionsJour: null, adressesWebhook: 5,
  journalWebhooksJours: 30, conservationJours: 90, commissionPct: 20, badge: false, numeroInclus: true,
};
const PRO = ['inbox', 'scenarios', 'statistiques', 'email', 'console', 'assistants'];
const modele = (id: string, name: string, status: string, body: string) => ({
  id, name, status, category: 'MARKETING', language: 'fr', body, headerFormat: null, isCarousel: false,
});

async function monter(page: Page, o: { cles?: unknown[] } = {}) {
  const creations: unknown[] = [];
  await page.addInitScript((s) => { window.localStorage.setItem('mba.session', JSON.stringify(s)); },
    { token: 'e2e-token', email: 'x@e2e.test', role: 'admin', tenantId: TENANT });
  const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/api/backend/**', async (route) => {
    const chemin = new URL(route.request().url()).pathname;
    if (chemin.endsWith(`/tenants/${TENANT}/offre`)) {
      return route.fulfill(json({
        offre: 'pro', fonctions: PRO, limites: LIMITES, usage: { envoisModelesMois: null, contacts: 12, automations: 1, membres: 2 },
        grille: { free: { fonctions: [], limites: LIMITES }, pro: { fonctions: PRO, limites: LIMITES }, entreprise: { fonctions: PRO, limites: LIMITES } },
        prixPro: null, essai: null, sieges: null, suiteDuNumero: null, abonnement: null, upgradeUrl: 'https://console.e2e.test/offre',
      }));
    }
    if (chemin.endsWith(`/tenants/${TENANT}/templates`)) {
      return route.fulfill(json({ templates: [
        modele('111', 'relance_panier', 'APPROVED', 'Bonjour {{1}}, votre panier vous attend : {{2}}'),
        // Sans identifiant Meta, ou pas approuvé : pas proposé.
        modele('', 'ancien', 'APPROVED', 'Bonjour'),
        modele('333', 'refuse', 'REJECTED', 'Bonjour'),
      ] }));
    }
    if (chemin.endsWith(`/tenants/${TENANT}/workflows`)) {
      const publie = '2026-12-01T10:00:00Z';
      return route.fulfill(json({ workflows: [
        { id: 'w1', name: 'Bienvenue', code: 'scn_bienvenue', publishedAt: publie, campaignEligible: true, canalOuverture: 'whatsapp' },
        // Pas proposés : sans code, jamais publié, ouvert par un message libre, ouvert en RCS.
        { id: 'w2', name: 'Sans code', code: null, publishedAt: publie, campaignEligible: true, canalOuverture: 'whatsapp' },
        { id: 'w3', name: 'Brouillon', code: 'scn_brouillon', publishedAt: null, campaignEligible: true, canalOuverture: 'whatsapp' },
        { id: 'w4', name: 'Message libre', code: 'scn_libre', publishedAt: publie, campaignEligible: false, canalOuverture: null },
        { id: 'w5', name: 'RCS', code: 'scn_rcs', publishedAt: publie, campaignEligible: true, canalOuverture: 'rcs' },
      ] }));
    }
    if (chemin.endsWith(`/tenants/${TENANT}/api-keys`)) {
      if (route.request().method() === 'POST') {
        creations.push(route.request().postDataJSON());
        return route.fulfill(json({ id: 'k-neuve', key: 'mba_cle_de_test', name: 'Klaviyo', scopes: ['sends:create'] }, 201));
      }
      return route.fulfill(json({ keys: o.cles ?? [] }));
    }
    return route.fulfill(json({}));
  });
  return creations;
}

test('🔴 un modèle à deux variables : le corps relie le prénom et la donnée de l’événement, la clé se crée au seul droit d’envoi', async ({ page }) => {
  const creations = await monter(page);
  await page.goto('/automations/klaviyo');
  const liste = page.getByTestId('klaviyo-modele');
  await expect(liste.locator('option')).toHaveText(['Choisissez un modèle approuvé', 'relance_panier (fr)']);
  await liste.selectOption('111');
  // La seconde variable attend son chemin : pas de corps tant qu'il manque.
  await expect(page.getByTestId('klaviyo-corps')).toHaveCount(0);
  await page.getByPlaceholder('extra.checkout_url').fill('extra.checkout_url');
  const corps = page.getByTestId('klaviyo-corps');
  await expect(corps).toContainText(/"idempotencyKey": "klaviyo:\{\{ person\.phone_number \}\}:111:[0-9a-f]{8}"/);
  await expect(corps).toContainText('"value": "{{ person.first_name }}"');
  await expect(corps).toContainText('"value": "{{ event.extra.checkout_url }}"');
  await expect(corps).not.toContainText('consent');
  await expect(page.getByTestId('klaviyo-adresse')).toHaveText(/\/v1\/sends$/);
  // 🔴 Le type du corps d'abord : Klaviyo ne le pose pas, et l'API refuserait chaque appel en 415.
  await expect(page.getByTestId('klaviyo-entete-type-nom')).toHaveText('Content-Type');
  await expect(page.getByTestId('klaviyo-entete-type-valeur')).toHaveText('application/json');
  await expect(page.getByTestId('klaviyo-entete-nom')).toHaveText('Authorization');
  await page.getByTestId('klaviyo-creer-cle').click();
  await expect(page.getByTestId('klaviyo-entete-valeur')).toHaveText('Bearer mba_cle_de_test');
  expect(creations).toEqual([{ name: 'Klaviyo', scopes: ['sends:create'] }]);
  if (process.env.E2E_CAPTURE) await page.screenshot({ path: process.env.E2E_CAPTURE, fullPage: true });
});

test('un chemin d’événement mal écrit est signalé, et le corps n’est pas montré', async ({ page }) => {
  await monter(page);
  await page.goto('/automations/klaviyo');
  await page.getByTestId('klaviyo-modele').selectOption('111');
  await page.getByPlaceholder('extra.checkout_url').fill('extra checkout');
  await expect(page.getByText('Des mots séparés par des points, sans espace ni accolade : extra.checkout_url')).toBeVisible();
  await expect(page.getByTestId('klaviyo-corps')).toHaveCount(0);
});

test('une clé « Klaviyo » active existe déjà : la page propose d’en créer une nouvelle', async ({ page }) => {
  await monter(page, { cles: [{ id: 'k1', name: 'Klaviyo', scopes: ['sends:create'], createdAt: '2026-12-01T10:00:00Z', lastUsedAt: null, revokedAt: null }] });
  await page.goto('/automations/klaviyo');
  await expect(page.getByTestId('klaviyo-creer-cle')).toHaveText('Créer une nouvelle clé');
});

test('🔴 un scénario : seuls ceux qui peuvent partir à froid, son code, la catégorie marketing et l’accord attesté', async ({ page }) => {
  await monter(page);
  await page.goto('/automations/klaviyo');
  await page.getByRole('radio', { name: 'Un scénario' }).check();
  const liste = page.getByTestId('klaviyo-scenario');
  await expect(liste.locator('option')).toHaveText(['Choisissez un scénario', 'Bienvenue']);
  await liste.selectOption('scn_bienvenue');
  await page.getByTestId('klaviyo-marketing').check();
  const corps = page.getByTestId('klaviyo-corps');
  await expect(corps).toContainText('"scenario": "scn_bienvenue"');
  await expect(corps).toContainText('"category": "marketing"');
  await expect(corps).toContainText('"consent": "opted_in"');
  await expect(corps).toContainText('"consentSource": "klaviyo"');
  await expect(corps).not.toContainText('params');
});
