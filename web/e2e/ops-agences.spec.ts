import { test, expect } from './aide/test';

/** L'ONGLET « AGENCES » DE `/ops` (0367) : ouvrir, suspendre et reprendre, chaque geste avec sa note ; une API d'avant la route le dit. */
const SESSION_OPS = { token: 'session-ops-e2e', email: 'exploitant@e2e.test' };

test('🔴 ouvrir une agence, puis la suspendre : la note est obligatoire et part avec chaque geste', async ({ page }) => {
  const envois: unknown[] = [];
  let agences: unknown[] = [];
  await page.addInitScript((s) => window.localStorage.setItem('mba.sessionOps', JSON.stringify(s)), SESSION_OPS);
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname.replace('/api/backend', '');
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin === '/ops/duplication/espaces') return json({ espaces: [{ id: 't-paul', nom: 'Espace de Paul', waba: true }] });
    if (chemin === '/ops/agences') return json({ agences });
    if (chemin === '/ops/agences/t-paul') {
      const corps = req.postDataJSON() as { nom: string; plafondFree: number; suspendue: boolean };
      envois.push(corps);
      agences = [{ id: 'a1', tenantId: 't-paul', nom: corps.nom, plafondFree: corps.plafondFree, suspendueLe: corps.suspendue ? '2026-12-23T10:00:00Z' : null, espace: 'Espace de Paul', abonnementVivant: false, clients: [] }];
      return json({ avertissement: envois.length === 1 ? 'Cet espace a un abonnement payé encore vivant chez Stripe.' : null });
    }
    return json({});
  });
  await page.goto('/ops?tab=agences');
  await page.getByTestId('ops-agences-espace').selectOption('t-paul');
  await page.getByTestId('ops-agence-neuve-nom').fill('Agence Paul');
  await expect(page.getByTestId('ops-agence-neuve-valider')).toBeDisabled();
  await page.getByTestId('ops-agence-neuve-note').fill('contrat signé');
  await page.getByTestId('ops-agence-neuve-valider').click();
  await expect(page.getByTestId('ops-agences-avertissement')).toContainText('Stripe');
  const carte = page.getByTestId('ops-agence-t-paul');
  await expect(carte).toContainText('Agence Paul');

  await expect(page.getByTestId('ops-agence-reglage-t-paul-suspendre')).toBeDisabled();
  await page.getByTestId('ops-agence-reglage-t-paul-note').fill('impayé');
  await page.getByTestId('ops-agence-reglage-t-paul-suspendre').click();
  await expect(carte).toContainText('Suspendue');
  await expect(page.getByTestId('ops-agence-reglage-t-paul-suspendre')).toHaveText('Reprendre');
  expect(envois).toEqual([
    { nom: 'Agence Paul', plafondFree: 20, suspendue: false, note: 'contrat signé' },
    { nom: 'Agence Paul', plafondFree: 20, suspendue: true, note: 'impayé' },
  ]);
});

test('une API d’avant la route : l’onglet le dit, sans erreur', async ({ page }) => {
  await page.addInitScript((s) => window.localStorage.setItem('mba.sessionOps', JSON.stringify(s)), SESSION_OPS);
  await page.route('**/api/backend/**', (route) => (new URL(route.request().url()).pathname.endsWith('/ops/agences')
    ? route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Not Found' }) })
    : route.fulfill({ contentType: 'application/json', body: JSON.stringify({ espaces: [] }) })));
  await page.goto('/ops?tab=agences');
  await expect(page.getByTestId('ops-agences-absente')).toBeVisible();
});
