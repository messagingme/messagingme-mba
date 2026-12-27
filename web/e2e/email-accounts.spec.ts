import { test, expect } from './aide/test';
import { repondre } from './aide/confirmation';

/**
 * Écran « SMTP email » (menu Tools > SMTP email, admin-only) : un admin connecte une boîte SMTP, la voit
 * listée, l'édite sans jamais voir le mot de passe pré-rempli, envoie un test, et supprime une boîte. Backend
 * intercepté, aucune base (même pattern que les autres E2E de la console, cf. workflow-rcs-node.spec.ts).
 */
const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };

type Account = Record<string, unknown>;

function baseAccount(over: Partial<Account> = {}): Account {
  return {
    id: 'a1', label: 'Support', host: 'ssl0.ovh.net', port: 465, secure: true, username: 'support@exemple.fr',
    fromAddress: 'support@exemple.fr', fromName: null, replyTo: null, verifiedAt: null,
    createdAt: '2026-08-01T00:00:00.000Z', hasPassword: true,
    ...over,
  };
}

async function mockPage(page: import('@playwright/test').Page, accounts: Account[], o: { reponsesDisponibles?: boolean; offre?: unknown } = {}) {
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  const created: Account[] = [];
  const patched: Array<{ id: string; body: Record<string, unknown> }> = [];
  const deletedIds: string[] = [];
  const tested: Array<{ id: string; to: string }> = [];
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });

    if (req.method() === 'POST' && /\/email\/accounts$/.test(path)) {
      const body = (req.postDataJSON() ?? {}) as Record<string, unknown>;
      const acc = baseAccount({ id: `a${accounts.length + 1}`, verifiedAt: null, ...body });
      delete acc.password; // le serveur ne le renvoie jamais
      created.push(acc);
      accounts.push(acc);
      return json(acc);
    }
    if (req.method() === 'POST' && /\/test$/.test(path)) {
      const id = path.split('/').slice(-2)[0]!;
      const body = (req.postDataJSON() ?? {}) as { to: string };
      tested.push({ id, to: body.to });
      return json({ ok: true });
    }
    if (req.method() === 'PATCH' && /\/email\/accounts\//.test(path)) {
      const id = path.split('/').pop()!;
      const body = (req.postDataJSON() ?? {}) as Record<string, unknown>;
      patched.push({ id, body });
      const idx = accounts.findIndex((a) => a.id === id);
      if (idx >= 0) accounts[idx] = { ...accounts[idx], ...body };
      return json(accounts[idx] ?? {});
    }
    if (req.method() === 'DELETE' && /\/email\/accounts\//.test(path)) {
      const id = path.split('/').pop()!;
      deletedIds.push(id);
      return json({ ok: true });
    }
    if (path.includes('/email/accounts')) return json({ accounts, ...(o.reponsesDisponibles ? { reponsesDisponibles: true } : {}) });
    if (o.offre !== undefined && path.endsWith('/offre')) return json(o.offre);
    if (path.endsWith('/me')) return json({ email: 'admin@e2e.test', name: 'Jean Test', role: 'admin' });
    return json({});
  });
  return { created, patched, deletedIds, tested };
}

test.describe('Réglages : boîtes email (SMTP)', () => {
  test('un admin connecte une boîte SMTP et la voit listée', async ({ page }) => {
    const accounts: Account[] = [];
    const { created } = await mockPage(page, accounts);

    await page.goto('/settings/email');
    await expect(page.getByText('Aucune boîte connectée')).toBeVisible();

    await page.getByRole('button', { name: /Connecter une boîte/i }).click();
    await page.getByTestId('email-account-label').fill('Support');
    await page.getByTestId('email-account-host').fill('ssl0.ovh.net');
    await page.getByTestId('email-account-port').fill('465');
    await page.getByTestId('email-account-username').fill('support@exemple.fr');
    await page.getByTestId('email-account-password').fill('s3cret');
    await page.getByTestId('email-account-from').fill('support@exemple.fr');
    await page.getByTestId('email-account-save').click();

    await expect.poll(() => created.length).toBe(1);
    expect(created[0]).toMatchObject({ label: 'Support', host: 'ssl0.ovh.net', username: 'support@exemple.fr', fromAddress: 'support@exemple.fr' });
    expect(created[0]).not.toHaveProperty('password');
    // La CELLULE du tableau, pas « le texte Support quelque part » : cette page porte aussi un lien
    // « Support » dans le menu et une adresse « support@exemple.fr », donc trois éléments correspondent.
    // La ligne apparaissant APRÈS le reste, le localisateur large passait ou violait le mode strict selon
    // l'instant où il s'évaluait : un test rouge une fois sur trois, sans rien à voir avec le code.
    await expect(page.getByRole('cell', { name: 'Support', exact: true })).toBeVisible();
    await expect(page.getByText('Non testée')).toBeVisible();
  });

  test('éditer une boîte existante ne pré-remplit jamais le mot de passe, et l’omet si laissé vide', async ({ page }) => {
    const accounts: Account[] = [baseAccount()];
    const { patched } = await mockPage(page, accounts);

    await page.goto('/settings/email');
    // Cf. plus haut : la cellule, et elle seule. Attendre la ligne du tableau est bien ce qu'on veut ici,
    // c'est le localisateur qui était ambigu.
    await page.getByRole('cell', { name: 'Support', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Modifier' }).click();

    await expect(page.getByTestId('email-account-password')).toHaveValue('');

    await page.getByTestId('email-account-label').fill('Support (renommé)');
    await page.getByTestId('email-account-save').click();

    await expect.poll(() => patched.length).toBe(1);
    expect(patched[0]!.body).not.toHaveProperty('password');
    expect(patched[0]!.body).toMatchObject({ label: 'Support (renommé)' });
  });

  test('un mot de passe saisi à l’édition part bien dans la requête', async ({ page }) => {
    const accounts: Account[] = [baseAccount()];
    const { patched } = await mockPage(page, accounts);

    await page.goto('/settings/email');
    await page.getByRole('button', { name: 'Modifier' }).click();
    await page.getByTestId('email-account-password').fill('nouveau-secret');
    await page.getByTestId('email-account-save').click();

    await expect.poll(() => patched.length).toBe(1);
    expect(patched[0]!.body).toMatchObject({ password: 'nouveau-secret' });
  });

  test('envoyer un test appelle la route de test et affiche la confirmation', async ({ page }) => {
    const accounts: Account[] = [baseAccount()]; // verifiedAt: null -> pastille « Non testée » au départ
    const { tested } = await mockPage(page, accounts);

    await page.goto('/settings/email');
    await page.getByRole('button', { name: 'Tester' }).click();
    await page.getByPlaceholder('vous@exemple.fr').fill('julien@exemple.fr');
    await page.getByRole('button', { name: 'Envoyer' }).click();

    await expect.poll(() => tested.length).toBe(1);
    expect(tested[0]).toEqual({ id: 'a1', to: 'julien@exemple.fr' });
    await expect(page.getByText('Email de test envoyé.')).toBeVisible();
  });

  test('échec d’envoi de test : le message d’erreur du serveur est affiché, pas un crash', async ({ page }) => {
    const accounts: Account[] = [baseAccount()];
    await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
    await page.route('**/api/backend/**', async (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
      if (req.method() === 'POST' && /\/test$/.test(path)) return json({ error: 'envoi de test échoué' }, 422);
      if (path.includes('/email/accounts')) return json({ accounts });
      if (path.endsWith('/me')) return json({ email: 'admin@e2e.test', name: 'Jean Test', role: 'admin' });
      return json({});
    });

    await page.goto('/settings/email');
    await page.getByRole('button', { name: 'Tester' }).click();
    await page.getByPlaceholder('vous@exemple.fr').fill('julien@exemple.fr');
    await page.getByRole('button', { name: 'Envoyer' }).click();

    await expect(page.getByText('envoi de test échoué')).toBeVisible();
  });

  test('supprimer une boîte demande confirmation puis appelle la suppression', async ({ page }) => {
    const accounts: Account[] = [baseAccount()];
    const { deletedIds } = await mockPage(page, accounts);
    await page.goto('/settings/email');
    await page.getByRole('button', { name: 'Supprimer' }).click();
    await repondre(page, true);

    await expect.poll(() => deletedIds.length).toBe(1);
    expect(deletedIds[0]).toBe('a1');
  });

});

/** Une boîte Gmail connectée par « Connecter Gmail » (plan 2026-12-06-gmail-smtp-email.md). */
function boiteGmail(over: Partial<Account> = {}): Account {
  return baseAccount({
    id: 'g1', fournisseur: 'gmail', accesRetireLe: null, label: 'ventes@exemple.fr', host: 'gmail.googleapis.com', port: 443,
    username: 'ventes@exemple.fr', fromAddress: 'ventes@exemple.fr', ...over,
  });
}

/** Le backend de l'écran, Gmail compris : la liste dit si Gmail est disponible, l'autorisation et la connexion sont notées. */
async function mockGmail(page: import('@playwright/test').Page, accounts: Account[], gmailDisponible: boolean) {
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  const autorisations: Array<Record<string, unknown>> = [];
  const connexions: Array<Record<string, unknown>> = [];
  const patched: Array<Record<string, unknown>> = [];
  await page.route('https://accounts.google.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<p>Google</p>' }));
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (req.method() === 'POST' && path.endsWith('/email/gmail/autorisation')) {
      autorisations.push((req.postDataJSON() ?? {}) as Record<string, unknown>);
      return json({ adresse: 'https://accounts.google.com/o/oauth2/v2/auth?state=e2e' });
    }
    if (req.method() === 'POST' && path.endsWith('/email/gmail/connexion')) {
      connexions.push((req.postDataJSON() ?? {}) as Record<string, unknown>);
      const b = boiteGmail();
      accounts.push(b);
      return json(b);
    }
    if (req.method() === 'PATCH' && /\/email\/accounts\//.test(path)) {
      patched.push((req.postDataJSON() ?? {}) as Record<string, unknown>);
      return json({ ...accounts[0], ...(req.postDataJSON() as Record<string, unknown>) });
    }
    if (path.includes('/email/accounts')) return json({ accounts, gmailDisponible });
    if (path.endsWith('/me')) return json({ email: 'admin@e2e.test', name: 'Jean Test', role: 'admin' });
    return json({});
  });
  return { autorisations, connexions, patched };
}

test.describe('Réglages : boîtes email (Gmail)', () => {
  test('« Connecter Gmail » ne s’affiche que si l’instance a Gmail, et part chez Google', async ({ page }) => {
    const sans = await mockGmail(page, [], false);
    await page.goto('/settings/email');
    await expect(page.getByRole('button', { name: /Connecter une boîte SMTP/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Connecter Gmail' })).toHaveCount(0);
    expect(sans.autorisations).toHaveLength(0);
  });

  test('le clic sur « Connecter Gmail » demande l’adresse de Google pour cette origine, puis y va', async ({ page }) => {
    const { autorisations } = await mockGmail(page, [], true);
    await page.goto('/settings/email');
    await page.getByRole('button', { name: 'Connecter Gmail' }).click();
    await page.waitForURL(/accounts\.google\.com/);
    expect(autorisations).toHaveLength(1);
    expect(String(autorisations[0]!.origine)).toMatch(/^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
  });

  test('la page de retour passe code, état et origine UNE fois, puis revient à la liste avec un mot de confirmation', async ({ page }) => {
    const { connexions } = await mockGmail(page, [], true);
    await page.goto('/settings/email/gmail?code=code-e2e&state=etat-e2e&scope=x');
    await page.waitForURL(/\/settings\/email(\?|$)/);
    await expect(page.getByText('Boîte Gmail connectée')).toBeVisible();
    await expect(page.getByText('ventes@exemple.fr').first()).toBeVisible();
    expect(connexions).toHaveLength(1);
    expect(connexions[0]).toMatchObject({ code: 'code-e2e', etat: 'etat-e2e' });
    expect(String(connexions[0]!.origine)).toMatch(/^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
  });

  test('un refus chez Google (ou un Workspace qui bloque l’application) se dit, avec le chemin du retour', async ({ page }) => {
    const { connexions } = await mockGmail(page, [], true);
    await page.goto('/settings/email/gmail?error=access_denied&state=etat-e2e');
    await expect(page.getByText(/Google n’a pas donné l’accès à la boîte/)).toBeVisible();
    await expect(page.getByText(/administrateur de votre Google Workspace/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Revenir à SMTP email' })).toBeVisible();
    expect(connexions).toHaveLength(0);
  });

  test('une boîte Gmail : la pastille, « Reconnecter », et « Modifier » sans serveur ni mot de passe', async ({ page }) => {
    const { patched, autorisations } = await mockGmail(page, [boiteGmail()], true);
    await page.goto('/settings/email');
    await expect(page.getByText('Gmail', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Modifier' }).click();
    await expect(page.getByTestId('email-account-host')).toHaveCount(0);
    await expect(page.getByTestId('email-account-password')).toHaveCount(0);
    await expect(page.getByTestId('email-account-from')).toBeDisabled();
    await page.getByTestId('email-account-label').fill('Ventes');
    await page.getByTestId('email-account-save').click();
    await expect.poll(() => patched.length).toBe(1);
    expect(patched[0]).toEqual({ label: 'Ventes', fromName: null, replyTo: null });

    await page.getByRole('button', { name: 'Reconnecter' }).click();
    await page.waitForURL(/accounts\.google\.com/);
    expect(autorisations[0]).toMatchObject({ boiteId: 'g1' });
  });

  test('🔴 « Supprimer » reste dans la carte sur chaque ligne, même avec « Reconnecter » d’une boîte Gmail', async ({ page }) => {
    // Les valeurs de l'écran où le défaut a été vu (essai réel 349) : des adresses longues élargissent la table.
    await mockGmail(page, [
      boiteGmail({ label: 'duplicataprobtp@gmail.com', username: 'duplicataprobtp@gmail.com', fromAddress: 'duplicataprobtp@gmail.com', verifiedAt: '2026-12-07T08:15:28.540Z' }),
      baseAccount({ id: 'a2', label: 'SMTP Gmail julien', username: 'julien@messagingme.fr', fromAddress: 'julien@messagingme.fr', verifiedAt: '2026-11-30T12:59:29.171Z' }),
    ], true);
    await page.setViewportSize({ width: 1365, height: 900 });
    await page.goto('/settings/email');
    const carte = await page.locator('div.rounded-carte:has(table)').boundingBox();
    expect(carte).not.toBeNull();
    const boutons = page.getByRole('button', { name: 'Supprimer' });
    await expect(boutons).toHaveCount(2);
    for (let i = 0; i < 2; i += 1) {
      const b = await boutons.nth(i).boundingBox();
      expect(b).not.toBeNull();
      expect(b!.x + b!.width).toBeLessThanOrEqual(carte!.x + carte!.width + 1);
    }
  });

  test('une boîte dont Google a retiré l’accès l’affiche', async ({ page }) => {
    await mockGmail(page, [boiteGmail({ accesRetireLe: '2026-12-06T09:00:00.000Z' })], true);
    await page.goto('/settings/email');
    await expect(page.getByText('Accès retiré')).toBeVisible();
  });
});

/** Une vue d'offre où « Recevoir les réponses dans l'Inbox » ouvre au Business, comme le serveur la rend. */
const PRO_F = ['inbox', 'scenarios', 'statistiques', 'email', 'console', 'assistants'];
const BUSINESS_F = [...PRO_F, 'agent_meta', 'aide', 'widget_personnalise', 'groupes', 'hubspot', 'analyse', 'tableaux', 'email_aller_retour'];
const LIMITES = {
  utilisateurs: 5, admins: null, contacts: 5000, widgets: null, tableaux: 0, envoisModelesMois: null, automations: null, suppressionsJour: null,
  adressesWebhook: 10, journalWebhooksJours: 30, conservationJours: 90, badge: false, numeroInclus: true,
};
const GRILLE = {
  free: { fonctions: [], limites: LIMITES }, pro: { fonctions: PRO_F, limites: LIMITES }, business: { fonctions: BUSINESS_F, limites: LIMITES },
  entreprise: { fonctions: [...BUSINESS_F, 'analyse_avancee', 'publicites', 'chaines', 'crm', 'rcs', 'performance_lab'], limites: LIMITES },
};
const vueOffre = (offre: 'pro' | 'business') => ({
  offre, ...GRILLE[offre], usage: { envoisModelesMois: null, contacts: 10, automations: 1, membres: 2 }, grille: GRILLE, upgradeUrl: 'https://console.e2e.test/offre',
});

test.describe('Recevoir les réponses dans l’Inbox (2026-12-27)', () => {
  test('🔴 une boîte neuve en Business part avec le réglage allumé ; sur une boîte en place, il ne part que si on le change', async ({ page }) => {
    const accounts: Account[] = [baseAccount({ reponsesDansInbox: false })];
    const { created, patched } = await mockPage(page, accounts, { reponsesDisponibles: true, offre: vueOffre('business') });
    await page.goto('/settings/email');
    await page.getByRole('cell', { name: 'Support', exact: true }).waitFor();
    await expect(page.getByTestId('boite-reponses-a1')).toHaveCount(0);

    // Éditer sans y toucher : le réglage ne part pas avec le reste du formulaire.
    await page.getByRole('button', { name: 'Modifier' }).click();
    await expect(page.getByTestId('email-account-reponses-toggle')).toHaveAttribute('aria-pressed', 'false');
    await page.getByTestId('email-account-label').fill('Support (renommé)');
    await page.getByTestId('email-account-save').click();
    await expect.poll(() => patched.length).toBe(1);
    expect(patched[0]!.body).not.toHaveProperty('reponsesDansInbox');

    // L'allumer : il part, et la liste le dit.
    await page.getByRole('button', { name: 'Modifier' }).click();
    await page.getByTestId('email-account-reponses-toggle').click();
    await page.getByTestId('email-account-save').click();
    await expect.poll(() => patched.length).toBe(2);
    expect(patched[1]!.body).toMatchObject({ reponsesDansInbox: true });
    await expect(page.getByTestId('boite-reponses-a1')).toBeVisible();

    // Une boîte neuve : allumé d'office.
    await page.getByRole('button', { name: /Connecter une boîte/i }).click();
    await expect(page.getByTestId('email-account-reponses-toggle')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('email-account-label').fill('Ventes');
    await page.getByTestId('email-account-host').fill('ssl0.ovh.net');
    await page.getByTestId('email-account-username').fill('ventes@exemple.fr');
    await page.getByTestId('email-account-password').fill('s3cret');
    await page.getByTestId('email-account-from').fill('ventes@exemple.fr');
    await page.getByTestId('email-account-save').click();
    await expect.poll(() => created.length).toBe(1);
    expect(created[0]).toMatchObject({ label: 'Ventes', reponsesDansInbox: true });
  });

  test('🔴 hors du Business, le réglage ne s’allume pas et dit la formule qui l’ouvre ; sans réception sur l’instance, il n’existe pas', async ({ page }) => {
    await mockPage(page, [baseAccount({ reponsesDansInbox: false })], { reponsesDisponibles: true, offre: vueOffre('pro') });
    await page.goto('/settings/email');
    await page.getByRole('cell', { name: 'Support', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Modifier' }).click();
    await expect(page.getByTestId('email-account-reponses-toggle')).toBeDisabled();
    await expect(page.getByTestId('hors-offre-email_aller_retour')).toContainText('Business');

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await mockPage(page, [baseAccount()], { offre: vueOffre('business') });
    await page.goto('/settings/email');
    await page.getByRole('cell', { name: 'Support', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Modifier' }).click();
    await expect(page.getByTestId('email-account-label')).toBeVisible();
    await expect(page.getByTestId('email-account-reponses')).toHaveCount(0);
  });
});
