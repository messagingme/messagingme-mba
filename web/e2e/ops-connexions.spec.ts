import { test, expect } from './aide/test';

/**
 * L'ONGLET « CONNEXIONS » DE `/ops` (le parcours de connexion disséqué ; routes `GET /ops/parcours-connexion` et
 * `/ops/parcours-connexion/:tenantId`, tenues côté serveur par `tests/parcours-connexion.test.ts` et
 * `tests/integration/parcours-connexion.integration.test.ts`).
 *
 * Ce que ces tests protègent à l'écran : la liste avec ses passages et ses échecs, la frise ouverte d'un clic avec les
 * attentes de Claude regroupées, la fenêtre demandée à la route, et une API plus ancienne qui dit « pas encore disponible ».
 */
const SESSION_OPS = { token: 'session-ops-e2e', email: 'exploitant@e2e.test' };
const P1XEL = {
  tenantId: 'aaaaaaaa-0000-4000-8000-000000000001', nom: 'p1xel', debutLe: '2026-12-15T18:08:10.000Z',
  dernierLe: '2026-12-15T18:22:49.000Z', derniere: 'numero.connecte', connecteLe: '2026-12-15T18:22:49.000Z', echecs: 1,
  passages: ['console'],
};
const FRISE = {
  tronquee: false,
  etapes: [
    { at: '2026-12-15T17:08:04.000Z', action: 'numero.fenetre_ouverte', passage: 'console', detail: {} },
    { at: '2026-12-15T18:08:10.000Z', action: 'numero.fenetre_annulee', passage: 'console', detail: { ecran: 'PHONE_NUMBER_SETUP' } },
    { at: '2026-12-15T18:10:00.000Z', action: 'mcp.watch_whatsapp_connection', passage: 'claude', detail: { ecran: '/connecter-whatsapp' }, repetitions: 12, jusqua: '2026-12-15T18:15:00.000Z' },
    { at: '2026-12-15T18:19:28.000Z', action: 'numero.contact_perdu', passage: 'console', detail: {}, appareil: 'iPhone · Safari' },
    { at: '2026-12-15T18:22:49.000Z', action: 'numero.connecte', passage: 'console', detail: { coexistence: true } },
  ],
};

async function ouvrir(page: import('@playwright/test').Page, o: { status?: number } = {}) {
  const demandes: string[] = [];
  await page.addInitScript((s) => window.localStorage.setItem('mba.sessionOps', JSON.stringify(s)), SESSION_OPS);
  await page.route('**/api/backend/**', async (route) => {
    const url = new URL(route.request().url());
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (url.pathname.endsWith('/ops/parcours-connexion')) {
      demandes.push(`liste ${url.searchParams.get('jours') ?? ''}`);
      return o.status ? json({ error: 'non' }, o.status) : json({ espaces: [P1XEL], tronquee: false });
    }
    if (url.pathname.includes('/ops/parcours-connexion/')) {
      demandes.push('frise');
      return json(FRISE);
    }
    return json({});
  });
  await page.goto('/ops?tab=connexions');
  return demandes;
}

test.describe('Ops : l’onglet Connexions', () => {
  test('🔴 la liste dit par où et combien d’échecs ; un clic ouvre la frise, les attentes de Claude regroupées', async ({ page }) => {
    const demandes = await ouvrir(page);
    await expect(page.getByTestId('mba-tab-connexions')).toHaveAttribute('aria-selected', 'true');
    const ligne = page.getByTestId(`ops-connexions-ligne-${P1XEL.tenantId}`);
    await expect(ligne).toContainText('p1xel');
    await expect(ligne).toContainText('console');
    await expect(ligne).toContainText('Numéro WhatsApp connecté');
    await ligne.click();
    const frise = page.getByTestId(`ops-frise-${P1XEL.tenantId}`);
    await expect(frise.getByTestId('ops-frise-etape')).toHaveCount(5);
    // Une heure et six secondes : Meta a coupé sa fenêtre, le client ne l'a pas fermée (2026-12-22).
    await expect(frise.getByTestId('ops-frise-fin')).toHaveText(['coupée par Meta au bout d’une heure']);
    await expect(frise).toContainText('Claude attend la connexion × 12');
    await expect(frise).toContainText('Fenêtre de Meta sans retour');
    await expect(frise).toContainText('ecran=PHONE_NUMBER_SETUP');
    // L'appareil de l'étape, quand le journal l'a (2026-12-21) ; aucune étape n'est restée sans réponse ici.
    await expect(frise.getByTestId('ops-frise-appareil')).toHaveText(['iPhone · Safari']);
    await expect(frise.getByTestId('ops-frise-sans-reponse')).toHaveCount(0);
    // L'écran de la console sur une ligne de Claude ne s'affiche pas (essai 383).
    await expect(frise).not.toContainText('/connecter-whatsapp');
    expect(demandes).toEqual(['liste 7', 'frise']);
    await page.getByTestId('ops-connexions-jours').selectOption('30');
    // La liste rechargée remonte la frise encore ouverte, qui se redemande APRÈS elle : la dernière demande est souvent
    // « frise » (3 échecs sur 5 mesurés le 2026-12-17). Ce qui compte : la liste de 30 jours a été demandée.
    await expect.poll(() => demandes).toContain('liste 30');
  });

  test('une API plus ancienne : l’onglet dit que la vue n’est pas encore là', async ({ page }) => {
    await ouvrir(page, { status: 404 });
    await expect(page.getByTestId('ops-connexions-erreur')).toContainText('pas encore disponible');
  });
});
