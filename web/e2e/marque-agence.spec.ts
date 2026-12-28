import { test, expect } from './aide/test';

/** LA MARQUE D'UNE AGENCE (0377) : elle la publie seule dans « Ma marque », l'exploitation la regarde et peut la retirer dans `/ops`. Les règles sont au serveur. */
const V1 = { nom: 'Agence Paul', couleur: '#0066aa', emailSupport: 'aide@paul.test', sousDomaine: 'paul', logo: null, icone: null, accueil: null, invitation: null, menuFonce: false, lienAide: null, version: 'v1', le: '2026-12-23T10:00:00Z', par: null };
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('🔴 l’agence publie sa marque : son logo part en PNG, un refus du serveur garde la saisie, et elle est en ligne tout de suite', async ({ page }) => {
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
      return json({ proposee: V1, validee: V1 });
    }
    return json({});
  });
  await page.goto('/clients/marque');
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
  await page.getByTestId('marque-icone').setInputFiles({ name: 'icone.png', mimeType: 'image/png', buffer: PIXEL });
  await page.getByTestId('marque-menu').check();
  await page.getByLabel('Phrase d’accueil de la page de connexion').fill('Bienvenue chez Paul');
  await expect(page.getByTestId('marque-apercu')).toContainText('Bienvenue chez Paul');
  await page.getByLabel('Votre mot dans l’e-mail d’invitation').fill('À demain !');
  await page.getByLabel('Votre page d’aide, ou votre lien WhatsApp').fill('https://paul.test/aide');
  await page.getByTestId('marque-envoyer').click();
  await expect(page.getByTestId('marque-etat')).toContainText('en ligne');
  await expect(page.getByTestId('marque-etat').getByRole('link')).toHaveAttribute('href', 'https://paul.agences.exemple');
  expect(envois.map((e) => e.sousDomaine)).toEqual(['api', 'paul']);
  expect(envois[1]).toMatchObject({ nom: 'Agence Paul', couleur: '#0066aa', emailSupport: 'aide@paul.test', logo: expect.stringMatching(/^data:image\/png;base64,/),
    icone: expect.stringMatching(/^data:image\/png;base64,/), accueil: 'Bienvenue chez Paul', invitation: 'À demain !', menuFonce: true, lienAide: 'https://paul.test/aide' });
});

test('🔴 son propre domaine : l’enregistrement à copier, un DNS pas encore visible, puis ouvert vers l’adresse neutre, et retiré après confirmation', async ({ page }) => {
  const envois: string[] = [];
  let pret = false;
  await page.addInitScript(() => window.localStorage.setItem('mba.session', JSON.stringify({ token: 'j', email: 'paul@e2e.test', role: 'admin', tenantId: 't-agence' })));
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname.replace('/api/backend', '');
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin === '/tenants/t-agence/clients') return json({ agence: { nom: 'Agence Paul', plafondFree: 20, suspendue: false }, clients: [] });
    if (chemin === '/tenants/t-agence/clients/marque') return json({ proposee: V1, validee: V1, domaine: 'agences.exemple', domainePropre: null });
    if (chemin === '/tenants/t-agence/clients/domaine') {
      envois.push(`${req.method()} ${req.postData() ?? ''}`.trim());
      if (req.method() === 'DELETE') return json({ domainePropre: null });
      return pret ? json({ domainePropre: 'app.paul.fr' }) : json({ error: 'L’enregistrement n’est pas encore visible.', code: 'dns_absent' }, 409);
    }
    return json({});
  });
  await page.goto('/clients/marque');
  const bloc = page.getByTestId('domaine-propre');
  await expect(bloc).toContainText('Votre adresse mènera vos clients à paul.agences.exemple, où ils se connectent.');
  await expect(bloc.getByTestId('domaine-ouvrir')).toBeDisabled();
  await bloc.getByLabel('L’adresse que vos clients ouvriront').fill('App.paul.fr');
  await expect(bloc.getByTestId('domaine-dns')).toContainText('app.paul.fr');
  await expect(bloc.getByTestId('domaine-dns')).toContainText('paul.agences.exemple');
  await bloc.getByTestId('domaine-ouvrir').click();
  await expect(bloc.getByTestId('domaine-refus')).toContainText('pas encore visible');
  pret = true;
  await bloc.getByTestId('domaine-ouvrir').click();
  await expect(bloc.getByRole('link', { name: 'app.paul.fr' })).toHaveAttribute('href', 'https://app.paul.fr');
  await expect(bloc).toContainText('et arrivent sur paul.agences.exemple, où ils se connectent.');
  await bloc.getByRole('button', { name: 'Retirer mon domaine' }).click();
  await page.getByTestId('confirmation-oui').click();
  await expect(bloc.getByTestId('domaine-ouvrir')).toBeVisible();
  expect(envois).toEqual(['PUT {"domaine":"app.paul.fr"}', 'PUT {"domaine":"app.paul.fr"}', 'DELETE']);
});

test('🔴 /ops voit la marque en ligne et la retire, avec une note ; rien ne s’y valide', async ({ page }) => {
  const envois: unknown[] = [];
  let marque: unknown = { proposee: V1, validee: V1 };
  await page.addInitScript(() => window.localStorage.setItem('mba.sessionOps', JSON.stringify({ token: 's', email: 'exploitant@e2e.test' })));
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname.replace('/api/backend', '');
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin === '/ops/duplication/espaces') return json({ espaces: [] });
    if (chemin === '/ops/agences') {
      return json({ domaine: 'agences.exemple', agences: [{ id: 'a1', tenantId: 't-paul', nom: 'Agence Paul', plafondFree: 20, suspendueLe: null, espace: 'Espace de Paul', abonnementVivant: false, clients: [], marque }] });
    }
    if (chemin === '/ops/agences/t-paul/marque/retrait') {
      envois.push(req.postDataJSON());
      marque = { proposee: V1, validee: null };
      return json({ ok: true });
    }
    return json({});
  });
  await page.goto('/ops?tab=agences');
  const bloc = page.getByTestId('ops-marque-t-paul');
  await expect(bloc).toContainText('paul.agences.exemple');
  await expect(bloc).toContainText('En ligne');
  await expect(bloc.getByRole('button')).toHaveCount(1);
  await expect(page.getByTestId('ops-marque-t-paul-retirer')).toBeDisabled();
  await page.getByTestId('ops-marque-t-paul-note').fill('logo abusif');
  await page.getByTestId('ops-marque-t-paul-retirer').click();
  await expect(bloc).toContainText('Pas en ligne');
  await expect(page.getByTestId('ops-agences-fait')).toContainText('retirée');
  expect(envois).toEqual([{ note: 'logo abusif' }]);
});
