import { test, expect } from './aide/test';

/**
 * L'IMPORT CSV DIT QU'IL TOURNE, PUIS QU'IL EST FAIT, ET NE PROPOSE PAS DE LE RELANCER (demande de Julien du 2026-11-30).
 * Sur un gros fichier, l'attente dure : le bouton « Importer » restait à l'écran sans autre signe, puis reprenait la main
 * à côté du résultat, ce qui invitait à recliquer et à importer deux fois.
 */
const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };
const APERCU = {
  headers: ['Nom', 'Téléphone'], sampleRows: [{ Nom: 'Léa', Téléphone: '+33639980101' }], rowCount: 2,
  mapping: { columns: { Nom: { target: 'name' }, Téléphone: { target: 'phone' } } },
};

test('🔴 pendant l’import : un écran d’attente sans bouton ; après : le résultat en vert, sans bouton pour relancer', async ({ page }) => {
  let imports = 0;
  let libererImport: () => void = () => {};
  const importRetenu = new Promise<void>((r) => { libererImport = r; });
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const chemin = new URL(route.request().url()).pathname.replace('/api/backend', '');
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin === '/tenants/t-e2e/contacts/import/preview') return json(APERCU);
    if (chemin === '/tenants/t-e2e/contacts/import') {
      imports++;
      await importRetenu;
      return json({ created: 1, updated: 1, skipped: 0, errors: [] });
    }
    if (chemin === '/tenants/t-e2e/contacts') return json({ contacts: [], total: 0 });
    if (chemin.endsWith('/me')) return json({ email: 'admin@e2e.test', name: 'Moi', role: 'admin' });
    return json({});
  });

  await page.goto('/contacts');
  await page.getByTestId('contacts-ajouter-menu').click();
  await page.getByTestId('contact-importer-csv').click();
  await page.getByText(/coller le texte/i).click();
  await page.locator('textarea').first().fill('Nom,Téléphone\nLéa,+33639980101\nHugo,+33639980102');
  await page.getByRole('button', { name: /Analyser/ }).click();
  await page.getByRole('button', { name: /^Importer/ }).click();

  const attente = page.getByTestId('import-en-cours');
  await expect(attente).toContainText('Import en cours');
  await expect(attente).toContainText('gardez cette page ouverte');
  await expect(page.getByRole('button', { name: /^Importer/ })).toHaveCount(0);

  libererImport();
  const fini = page.getByTestId('import-termine');
  await expect(fini).toContainText('Votre import a été réalisé');
  await expect(fini).toContainText('1 créés, 1 mis à jour, 0 ignorés.');
  await expect(page.getByTestId('import-en-cours')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Importer/ })).toHaveCount(0);
  expect(imports).toBe(1);
});
