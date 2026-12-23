import { test, expect } from './aide/test';

/** LA MARQUE D'UNE AGENCE (0377) : elle la propose dans « Clients », l'exploitation la relit et la valide dans `/ops`. Les règles sont au serveur. */
const V1 = { nom: 'Agence Paul', couleur: '#0066aa', emailSupport: 'aide@paul.test', sousDomaine: 'paul', logo: null, version: 'v1', le: '2026-12-23T10:00:00Z', par: null };
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('🔴 l’agence propose sa marque : son logo part en PNG, un refus du serveur garde la saisie, et l’envoi attend la validation', async ({ page }) => {
  const envois: Array<Record<string, unknown>> = [];
  let refuser = true;
  await page.addInitScript(() => window.localStorage.setItem('mba.session', JSON.stringify({ token: 'j', email: 'paul@e2e.test', role: 'admin', tenantId: 't-agence' })));
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname.replace('/api/backend', '');
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin === '/tenants/t-agence/clients') return json({ agence: { nom: 'Agence Paul', plafondFree: 20, suspendue: false }, clients: [] });
    if (chemin === '/tenants/t-agence/clients/marque') {
      if (req.method() === 'GET') return json({ proposee: null, validee: null, domaine: 'agences.exemple' });
      envois.push(req.postDataJSON() as Record<string, unknown>);
      if (refuser) { refuser = false; return json({ error: 'Cette adresse est réservée : choisissez-en une autre.' }, 400); }
      return json({ proposee: V1, validee: null });
    }
    return json({});
  });
  await page.goto('/clients');
  await page.getByRole('tab', { name: 'Ma marque' }).click();
  await expect(page.getByLabel('Nom affiché')).toHaveValue('Agence Paul');
  await expect(page.getByTestId('marque-domaine')).toHaveText('.agences.exemple');
  await expect(page.getByTestId('marque-envoyer')).toBeDisabled();
  await page.getByLabel('E-mail de support').fill('aide@paul.test');
  await page.getByLabel('Adresse de la console de vos clients').fill('API');
  await page.getByTestId('marque-logo').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PIXEL });
  await expect(page.getByTestId('marque-apercu').getByRole('img', { name: 'Agence Paul' })).toBeVisible();
  await page.getByTestId('marque-envoyer').click();
  await expect(page.getByTestId('marque-refus')).toContainText('réservée');
  await page.getByLabel('Adresse de la console de vos clients').fill('paul');
  await page.getByTestId('marque-envoyer').click();
  await expect(page.getByTestId('marque-etat')).toContainText('attend notre validation');
  expect(envois.map((e) => e.sousDomaine)).toEqual(['api', 'paul']);
  expect(envois[1]).toMatchObject({ nom: 'Agence Paul', couleur: '#0066aa', emailSupport: 'aide@paul.test', logo: expect.stringMatching(/^data:image\/png;base64,/) });
});

test('🔴 /ops valide la version affichée, avec une note ; l’ancienne reste à côté de la nouvelle', async ({ page }) => {
  const envois: unknown[] = [];
  let marque: unknown = { proposee: { ...V1, nom: 'Paul neuf', version: 'v2' }, validee: V1 };
  await page.addInitScript(() => window.localStorage.setItem('mba.sessionOps', JSON.stringify({ token: 's', email: 'exploitant@e2e.test' })));
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname.replace('/api/backend', '');
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin === '/ops/duplication/espaces') return json({ espaces: [] });
    if (chemin === '/ops/agences') {
      return json({ domaine: 'agences.exemple', agences: [{ id: 'a1', tenantId: 't-paul', nom: 'Agence Paul', plafondFree: 20, suspendueLe: null, espace: 'Espace de Paul', abonnementVivant: false, clients: [], marque }] });
    }
    if (chemin === '/ops/agences/t-paul/marque/validation') {
      envois.push(req.postDataJSON());
      marque = { proposee: { ...V1, nom: 'Paul neuf', version: 'v2' }, validee: { ...V1, nom: 'Paul neuf', version: 'v2' } };
      return json({ ok: true });
    }
    return json({});
  });
  await page.goto('/ops?tab=agences');
  const bloc = page.getByTestId('ops-marque-t-paul');
  await expect(bloc).toContainText('paul.agences.exemple');
  await expect(bloc).toContainText('À valider');
  await expect(bloc).toContainText('Validée');
  await expect(page.getByTestId('ops-marque-t-paul-valider')).toBeDisabled();
  await page.getByTestId('ops-marque-t-paul-note').fill('logo relu');
  await page.getByTestId('ops-marque-t-paul-valider').click();
  await expect(bloc).not.toContainText('À valider');
  await expect(page.getByTestId('ops-agences-fait')).toContainText('validée');
  expect(envois).toEqual([{ version: 'v2', note: 'logo relu' }]);
});
