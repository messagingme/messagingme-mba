import { test, expect, type Page } from './aide/test';

/**
 * LE LIEN QUE CLAUDE DONNE À UNE AGENCE (`/ouvrir?e=<espace>&de=<espace de l'agence>&vers=<page>`, `lienDansLEspace`, `src/mcp/ecran.ts`) :
 * il entre dans l'espace nommé AVANT d'ouvrir la page, et le bandeau ramène à la liste. Refusé par le serveur, il le dit et ne bouge pas.
 */
const EMAIL = 'paul@e2e.test';
const SESSION = { token: 'jeton-agence', email: EMAIL, role: 'admin', tenantId: 't-agence' };

async function monter(page: Page): Promise<{ appels: string[] }> {
  const appels: string[] = [];
  await page.addInitScript((s) => {
    if (!window.localStorage.getItem('mba.session')) window.localStorage.setItem('mba.session', JSON.stringify(s));
  }, SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname.replace('/api/backend', '');
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    appels.push(`${req.method()} ${chemin}`);
    if (chemin.endsWith('/changer-espace')) {
      const vers = (req.postDataJSON() as { tenantId: string }).tenantId;
      return vers === 't-marie' ? json({ token: 'jeton-marie', user: { email: EMAIL, role: 'admin', tenantId: vers } }) : json({ error: 'espace inconnu' }, 404);
    }
    if (chemin.endsWith('/espaces')) return json({ espaces: [{ tenantId: 't-marie', tenantName: 'Boutique Marie', role: 'admin', actuel: true }] });
    if (chemin.endsWith('/me')) return json({ email: EMAIL, name: 'Paul', role: 'admin' });
    // La page ouverte lit une liste : sans elle, elle tombe juste après son premier rendu, et le bandeau ne se voyait qu'une fois sur deux.
    if (chemin.endsWith('/tags')) return json({ tags: [] });
    return json({});
  });
  return { appels };
}
const lien = (e: string, vers: string): string => `/ouvrir?${new URLSearchParams({ e, de: 't-agence', vers }).toString()}`;
const espaceActuel = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => (JSON.parse(window.localStorage.getItem('mba.session') ?? '{}') as { tenantId?: string }).tenantId);

test('🔴 le lien entre chez le client, ouvre la page demandée, et rien n’a été lu dans l’ancien espace', async ({ page }) => {
  const { appels } = await monter(page);
  await page.goto(lien('t-marie', '/tags'));
  await page.waitForURL('**/tags');
  expect(await espaceActuel(page)).toBe('t-marie');
  await expect(page.getByTestId('bandeau-agence')).toContainText('Boutique Marie');
  expect(appels.filter((a) => a.includes('/tenants/t-agence/'))).toEqual(['POST /tenants/t-agence/changer-espace']);
});

test('🔴 un espace qui n’est pas le sien : la page le dit, la session ne bouge pas', async ({ page }) => {
  await monter(page);
  await page.goto(lien('t-autre', '/tags'));
  await expect(page.getByTestId('ouvrir-refuse')).toBeVisible();
  expect(await espaceActuel(page)).toBe('t-agence');
});

test('🔴 une adresse qui sortirait de la console n’est jamais suivie', async ({ page }) => {
  const { appels } = await monter(page);
  for (const vers of ['https://exemple.test/', '//exemple.test/x', '/\\exemple.test']) {
    await page.goto(lien('t-marie', vers));
    await expect(page.getByTestId('ouvrir-refuse')).toBeVisible();
  }
  expect(appels.filter((a) => a.includes('changer-espace'))).toEqual([]);
});
