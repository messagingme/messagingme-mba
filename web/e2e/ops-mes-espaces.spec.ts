import { test, expect } from './aide/test';

/**
 * LES ESPACES DE L'EXPLOITANT CONNECTÉ, distingués des autres dans trois onglets de `/ops` : Clients, Activation et
 * Connexions (route `GET /ops/mes-espaces`, tenue côté serveur par `tests/ops-activation.test.ts`).
 *
 * Ce que ces tests protègent à l'écran : la marque « à moi » et le choix « Les miens / Les autres » dans chaque onglet,
 * Activation ouverte sur les autres, et une API plus ancienne qui laisse les onglets comme avant.
 */
const SESSION_OPS = { token: 'session-ops-e2e', email: 'moi@e2e.test' };
const VIDE = { numero: null, agent: null, scenario: null, automation: null, bulle: null, modele: null, conversation: null };
const NOMS = { 't-moi': 'Mon essai', 't-equipe': 'Essai d’un collègue', 't-client': 'Boulangerie Martin' };
const ESPACES = Object.entries(NOMS).map(([id, nom]) => ({ id, nom }));

/** L'offre de chaque espace dans l'onglet Clients (2026-12-27) ; absente d'une API d'avant. */
const OFFRES: Record<string, string> = { 't-moi': 'base', 't-equipe': 'pro', 't-client': 'solo' };

async function ouvrir(page: import('@playwright/test').Page, onglet: string, o: { sansRoute?: boolean; sansOffre?: boolean } = {}) {
  await page.addInitScript((s) => window.localStorage.setItem('mba.sessionOps', JSON.stringify(s)), SESSION_OPS);
  await page.route('**/api/backend/**', async (route) => {
    const chemin = new URL(route.request().url()).pathname;
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin.endsWith('/ops/mes-espaces')) {
      return o.sansRoute ? json({ message: 'Route not found' }, 404) : json({ adresse: SESSION_OPS.email, espaces: ['t-moi'] });
    }
    if (chemin.endsWith('/ops/overview')) {
      return json({
        tenants: ESPACES.map(({ id, nom }) => ({
          id, name: nom, code: id, createdAt: '2026-12-01T00:00:00Z', ...(o.sansOffre ? {} : { offre: OFFRES[id] }), mbaEnabled: false, users: 1, contacts: 0, messages: 0,
          templatesUsed: 0, lastSendAt: null, phone: null, phoneStatus: null, quality: null, emails: [],
        })),
        daily: [], queues: [], worker: null,
      });
    }
    if (chemin.endsWith('/ops/activation')) {
      return json({
        jours: 90, genereLe: '2026-12-20T12:00:00.000Z', tronquee: false,
        espaces: ESPACES.map(({ id, nom }) => ({
          id, code: id, nom, creeLe: '2026-12-01T09:00:00.000Z', offre: 'base', notre: id !== 't-client', numeroStatut: null,
          essai: { etat: 'aucun', finLe: null }, etapes: VIDE,
        })),
      });
    }
    if (chemin.endsWith('/ops/parcours-connexion')) {
      return json({
        tronquee: false,
        espaces: ESPACES.map(({ id, nom }) => ({
          tenantId: id, nom, debutLe: '2026-12-15T18:08:10.000Z', dernierLe: '2026-12-15T18:22:49.000Z',
          derniere: 'numero.connecte', connecteLe: '2026-12-15T18:22:49.000Z', echecs: 0, passages: ['console'],
        })),
      });
    }
    if (chemin.endsWith('/ops/inscriptions-sans-suite')) return json({ tronquee: false, adresses: [] });
    return json({});
  });
  await page.goto(`/ops?tab=${onglet}`);
}

const LIGNES = { clients: 'observe-', connexions: 'ops-connexions-ligne-', activation: 'ops-activation-ligne-' };

test.describe('Ops : mes espaces et les autres', () => {
  for (const onglet of ['clients', 'connexions'] as const) {
    test(`🔴 ${onglet} : tout est montré, les miens marqués ; puis les miens seuls, puis les autres seuls`, async ({ page }) => {
      await ouvrir(page, onglet);
      const ligne = (id: string) => page.getByTestId(`${LIGNES[onglet]}${id}`);
      await expect(page.getByTestId('a-moi-t-moi')).toHaveText('à moi');
      await expect(page.getByTestId('a-moi-t-client')).toHaveCount(0);
      await expect(ligne('t-client')).toBeVisible();
      await page.getByTestId('ops-choix-espaces').selectOption({ label: 'Les miens (moi@e2e.test)' });
      await expect(ligne('t-client')).toHaveCount(0);
      await expect(ligne('t-moi')).toBeVisible();
      await page.getByTestId('ops-choix-espaces').selectOption({ label: 'Les autres' });
      await expect(ligne('t-moi')).toHaveCount(0);
      await expect(ligne('t-client')).toBeVisible();
      await expect(ligne('t-equipe')).toBeVisible();
    });
  }

  test('🔴 clients : chaque espace dit son offre, Solo compris, et le choix de l’offre ne garde que les siens', async ({ page }) => {
    await ouvrir(page, 'clients');
    await expect(page.getByTestId('offre-de-t-client')).toHaveText('Solo');
    await expect(page.getByTestId('offre-de-t-moi')).toHaveText('Free');
    await expect(page.getByTestId('ops-filtre-offre').locator('option')).toHaveText(['Toutes', 'Free (1)', 'Solo (1)', 'Pro (1)', 'Business (0)', 'Entreprise (0)']);
    await page.getByTestId('ops-filtre-offre').selectOption('solo');
    await expect(page.getByTestId('observe-t-client')).toBeVisible();
    await expect(page.getByTestId('observe-t-moi')).toHaveCount(0);
    await expect(page.getByTestId('observe-t-equipe')).toHaveCount(0);
    // La fenêtre de l'offre dit où il en est en ligne.
    await page.getByTestId('offre-t-client').click();
    await expect(page.getByTestId('offre-modale')).toBeVisible();
  });

  test('une API d’avant, sans l’offre des espaces : ni nom ni choix, la liste reste entière', async ({ page }) => {
    await ouvrir(page, 'clients', { sansOffre: true });
    await expect(page.getByTestId('observe-t-client')).toBeVisible();
    await expect(page.getByTestId('offre-de-t-client')).toHaveCount(0);
    await expect(page.getByTestId('ops-filtre-offre')).toHaveCount(0);
  });

  test('🔴 activation : ouverte sur les autres sans l’équipe ; les miens se montrent sans décocher l’équipe', async ({ page }) => {
    await ouvrir(page, 'activation');
    const ligne = (id: string) => page.getByTestId(`${LIGNES.activation}${id}`);
    await expect(page.getByTestId('ops-choix-espaces')).toHaveValue('autres');
    await expect(ligne('t-client')).toBeVisible();
    await expect(ligne('t-moi')).toHaveCount(0);
    await expect(ligne('t-equipe')).toHaveCount(0);
    await page.getByTestId('ops-choix-espaces').selectOption('miens');
    await expect(ligne('t-moi')).toBeVisible();
    await expect(page.getByTestId('a-moi-t-moi')).toBeVisible();
    await expect(ligne('t-client')).toHaveCount(0);
    await expect(page.getByTestId('ops-activation-etape-inscription')).toContainText(/1\s·\s100\s?%/);
    await page.getByTestId('ops-choix-espaces').selectOption('tous');
    await expect(ligne('t-client')).toBeVisible();
    await expect(ligne('t-equipe')).toHaveCount(0);
    await page.getByTestId('ops-activation-masquer').uncheck();
    await expect(ligne('t-equipe')).toBeVisible();
  });

  test('une API plus ancienne (404) : ni choix ni marque, la liste entière', async ({ page }) => {
    const refus = page.waitForResponse((r) => r.url().endsWith('/ops/mes-espaces') && r.status() === 404);
    await ouvrir(page, 'clients', { sansRoute: true });
    await refus;
    await expect(page.getByTestId('observe-t-moi')).toBeVisible();
    await expect(page.getByTestId('observe-t-client')).toBeVisible();
    await expect(page.getByTestId('ops-choix-espaces')).toHaveCount(0);
    await expect(page.getByTestId('a-moi-t-moi')).toHaveCount(0);
  });
});
