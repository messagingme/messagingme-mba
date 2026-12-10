import { test, expect } from './aide/test';

/**
 * L'IMPORT CSV PROPOSE LES CHAMPS PERSO DE L'ESPACE, ET EN CRÉE UN À LA VOLÉE (demande de Julien du 2026-12-10).
 * « Champ perso… » n'offrait qu'une saisie libre : impossible de viser un champ existant sans retaper sa clé, et un
 * nouveau champ naissait avec sa clé pour libellé.
 */
const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };
const CHAMPS = [
  { key: 'ecole', label: 'École', type: 'text' },
  { key: 'notes', label: 'Notes JSON', type: 'json' },
];
const APERCU = {
  headers: ['ECOLE', 'Téléphone', 'Conseiller lien Calendly'],
  sampleRows: [{ ECOLE: 'Pigier Paris', Téléphone: '+33639980101', 'Conseiller lien Calendly': 'https://calendly.com/x' }],
  rowCount: 1,
  mapping: { columns: {
    ECOLE: { target: 'custom', key: 'ecole' },
    Téléphone: { target: 'phone' },
    'Conseiller lien Calendly': { target: 'custom', key: 'conseiller_lien_calendly' },
  } },
};

test('🔴 un champ perso existant est proposé et pré-choisi ; un nouveau champ est créé sous son nom avant l’import', async ({ page }) => {
  const creations: unknown[] = [];
  const recu: { import?: { mapping?: { columns: Record<string, unknown> } } } = {};
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname.replace('/api/backend', '');
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin === '/tenants/t-e2e/user-fields' && req.method() === 'POST') {
      creations.push(req.postDataJSON());
      return json({ key: 'conseiller_lien_calendly', label: 'Conseiller lien Calendly', type: 'text' });
    }
    if (chemin === '/tenants/t-e2e/user-fields') return json({ fields: CHAMPS });
    if (chemin === '/tenants/t-e2e/contacts/import/preview') return json(APERCU);
    if (chemin === '/tenants/t-e2e/contacts/import') {
      recu.import = req.postDataJSON();
      return json({ created: 1, updated: 0, skipped: 0, errors: [] });
    }
    if (chemin === '/tenants/t-e2e/contacts') return json({ contacts: [], total: 0 });
    if (chemin.endsWith('/me')) return json({ email: 'admin@e2e.test', name: 'Moi', role: 'admin' });
    return json({});
  });

  await page.goto('/contacts');
  await page.getByTestId('contacts-ajouter-menu').click();
  await page.getByTestId('contact-importer-csv').click();
  await page.getByText(/coller le texte/i).click();
  await page.locator('textarea').first().fill('ECOLE,Téléphone,Conseiller lien Calendly\nPigier Paris,+33639980101,https://calendly.com/x');
  await page.getByRole('button', { name: /Analyser/ }).click();

  const colonne = (nom: string) => page.getByTestId('import-colonne').filter({ hasText: nom });
  // Le champ existant porte le nom de la colonne : il est pré-choisi, et la colonne cochée.
  await expect(colonne('ECOLE').locator('select')).toHaveValue('champ:ecole');
  await expect(colonne('ECOLE').getByRole('checkbox')).toBeChecked();
  // Le menu liste les champs perso, sauf le JSON, qu'un import ne remplit pas.
  await expect(colonne('ECOLE').locator('option', { hasText: 'École' })).toHaveCount(1);
  await expect(colonne('ECOLE').locator('option', { hasText: 'Notes JSON' })).toHaveCount(0);

  // La colonne inconnue : décochée, puis « + Nouveau champ… » sous le nom de la colonne.
  await colonne('Conseiller lien Calendly').getByRole('checkbox').check();
  await expect(colonne('Conseiller lien Calendly').locator('select')).toHaveValue('custom');
  await expect(colonne('Conseiller lien Calendly').getByLabel('Nom du nouveau champ')).toHaveValue('Conseiller lien Calendly');

  await page.getByRole('button', { name: /^Importer/ }).click();
  await expect(page.getByTestId('import-termine')).toContainText('Votre import a été réalisé');
  expect(creations).toEqual([{ label: 'Conseiller lien Calendly', type: 'text' }]);
  expect(recu.import?.mapping?.columns).toEqual({
    ECOLE: { target: 'custom', key: 'ecole' },
    Téléphone: { target: 'phone' },
    'Conseiller lien Calendly': { target: 'custom', key: 'conseiller_lien_calendly' },
  });
});
