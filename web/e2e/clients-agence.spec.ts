import { test, expect, type Page } from './aide/test';

/**
 * LES CLIENTS D'UNE AGENCE (0367) : l'onglet n'existe que chez une agence ; elle crée un client, l'invite, entre dans son
 * espace et en revient ; son client, lui, ne lit aucun prix nulle part et apprend à qui s'adresser. Les règles (qui tient
 * quel espace, la suspension, le plafond de clients en Free) sont au serveur : ici, ses réponses sont recopiées à la main.
 */
const EMAIL = 'paul@e2e.test';
const SESSION = { token: 'jeton-agence', email: EMAIL, role: 'admin', tenantId: 't-agence' };
const FONCTIONS = ['console', 'inbox', 'scenarios', 'statistiques', 'agent_meta', 'aide', 'assistants', 'email'];
const limites = (utilisateurs: number, contacts: number) => ({
  utilisateurs, admins: 1, contacts, envoisModelesMois: null, automations: null, suppressionsJour: 10, adressesWebhook: 1,
  journalWebhooksJours: 3, conservationJours: 90, commissionPct: 50, badge: false, numeroInclus: false,
});
const GRILLE = {
  free: { fonctions: [], limites: limites(1, 100) },
  solo: { fonctions: FONCTIONS, limites: limites(1, 1000) },
  pro: { fonctions: FONCTIONS, limites: limites(3, 5000) },
  entreprise: { fonctions: FONCTIONS, limites: limites(99, 99999) },
};
const vue = (offre: 'free' | 'solo' | 'pro', agence: unknown) => ({
  offre, agence, fonctions: GRILLE[offre].fonctions, limites: GRILLE[offre].limites,
  usage: { envoisModelesMois: 3, contacts: 10, automations: 1, membres: 1 }, grille: GRILLE,
  prixPro: { moisCentimes: 4900, anCentimes: 49000 }, prixSolo: { moisCentimes: 1500, anCentimes: 15000 },
  prixBusiness: { moisCentimes: 14900, siegeMoisCentimes: 1500 }, ongletCreditWhatsapp: true,
  upgradeUrl: 'https://console.e2e.test/offre',
});
const AGENCE = { role: 'agence' };
const MARCHAND = { role: 'marchand', nom: 'Agence Paul' };
const boulangerie = {
  id: 't-marie', code: 'mar1e2', nom: 'Boutique Marie', formule: 'solo',
  numero: { numero: '+33 6 00 00 00 01', etat: 'relie', statutMeta: 'CONNECTED' }, ia: { mode: 'budget', donneMicroEur: 10_000_000, resteMicroEur: 2_500_000, coutDuMoisMicroEur: 7_500_000 }, creditMessagesMicroEur: 0, utilisateurs: 2,
};

type Ecriture = { methode: string; chemin: string; corps: unknown };
async function monter(page: Page, o: { agence?: unknown; offre?: 'free' | 'solo' | 'pro'; clients?: unknown[]; ia?: unknown; suspendue?: boolean; refus?: { status: number; corps: unknown } } = {}) {
  const ecritures: Ecriture[] = [];
  let clients = o.clients ?? [boulangerie];
  await page.addInitScript((s) => {
    if (!window.localStorage.getItem('mba.session')) window.localStorage.setItem('mba.session', JSON.stringify(s));
  }, SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname.replace('/api/backend', '');
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    const tenant = /^\/tenants\/([^/]+)/.exec(chemin)?.[1] ?? '';
    if (req.method() !== 'GET') ecritures.push({ methode: req.method(), chemin, corps: req.postData() ? req.postDataJSON() : null });
    if (chemin.endsWith('/offre')) {
      return json(tenant === 't-marie' ? vue('solo', MARCHAND) : vue(o.offre ?? 'pro', o.agence === undefined ? AGENCE : o.agence));
    }
    if (chemin === '/tenants/t-agence/clients') {
      if (req.method() === 'GET') return json({ agence: { nom: 'Agence Paul', plafondFree: 20, suspendue: o.suspendue === true }, clients });
      if (o.refus) return json(o.refus.corps, o.refus.status);
      const { nom, formule, ia } = req.postDataJSON() as { nom: string; formule: string; ia: { mode: string } };
      clients = [...clients, { ...boulangerie, id: 't-neuf', code: 'neuf01', nom, formule, numero: null, ia: { mode: ia.mode, donneMicroEur: 0, resteMicroEur: 0, coutDuMoisMicroEur: 0 }, utilisateurs: 1 }];
      return json({ id: 't-neuf', nom, formule }, 201);
    }
    if (chemin.endsWith('/invitations')) return json({ emailSent: true }, 201);
    if (chemin === '/tenants/t-agence/clients/t-marie/ia') {
      const { mode, euros } = req.postDataJSON() as { mode: string; euros?: number };
      clients = [{ ...boulangerie, ia: { mode, donneMicroEur: 10_000_000 + (euros ?? 0) * 1_000_000, resteMicroEur: 2_500_000 + (euros ?? 0) * 1_000_000, coutDuMoisMicroEur: 7_500_000 } }];
      return json({ id: 't-marie', ia: mode });
    }
    if (chemin.endsWith('/agents/solde')) {
      return json({ soldeMicroEur: null, illimite: false, consommationDuMoisMicroEur: 0, plafondAtteint: false, agence: o.ia ?? null });
    }
    if (chemin.endsWith('/clients/marque')) return json({ proposee: null, validee: null, domaine: null });
    if (chemin.startsWith('/tenants/t-agence/clients/')) {
      const { formule } = req.postDataJSON() as { formule: string };
      clients = clients.map((c) => ({ ...(c as object), formule }));
      return json({ formule });
    }
    if (chemin.endsWith('/changer-espace')) {
      const vers = (req.postDataJSON() as { tenantId: string }).tenantId;
      return json({ token: `jeton-${vers}`, user: { email: EMAIL, role: 'admin', tenantId: vers } });
    }
    if (chemin.endsWith('/espaces')) {
      return json({ espaces: [['t-agence', 'Agence Paul'], ['t-marie', 'Boutique Marie']].map(([tenantId, tenantName]) => ({ tenantId, tenantName, role: 'admin', actuel: tenantId === tenant })) });
    }
    if (chemin.endsWith('/users')) {
      const membre = (id: string, name: string, agence: boolean) => ({ id, email: `${id}@e2e.test`, name, role: 'admin', disabled: false, pending: false, createdAt: '2026-12-01T10:00:00Z', lastLoginAt: null, agence });
      return json({ users: [membre('paul', 'Paul', true), membre('marie', 'Marie', false)] });
    }
    if (chemin.endsWith('/nom') || /^\/tenants\/[^/]+$/.test(chemin)) return json({ nom: 'Boutique Marie', name: 'Boutique Marie' });
    if (chemin.endsWith('/me')) return json({ email: EMAIL, name: 'Paul', role: 'admin' });
    return json({});
  });
  return { ecritures };
}

/** L'espace de la session du navigateur. Le changement d'espace recharge la page : pendant ce temps, rien à lire. */
const espaceActuel = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => (JSON.parse(window.localStorage.getItem('mba.session') ?? '{}') as { tenantId?: string }).tenantId).catch(() => undefined);

test.describe('L’onglet « Clients »', () => {
  test('🔴 une agence crée un client, sans formule ni IA pré-choisie, puis l’invite', async ({ page }) => {
    const { ecritures } = await monter(page);
    await page.goto('/clients');
    await expect(page.getByTestId('client-t-marie')).toContainText('Boutique Marie');
    await expect(page.getByTestId('client-t-marie')).toContainText('+33 6 00 00 00 01');
    await expect(page.getByRole('link', { name: 'Clients', exact: true })).toBeVisible();

    await page.getByTestId('clients-creer').click();
    await page.getByTestId('client-nom').fill('Boutique Léa');
    await expect(page.getByTestId('client-creation-valider')).toBeDisabled();
    await page.getByTestId('client-choix-base').check();
    // L'IA se choisit aussi, et un budget sans montant ne part pas.
    await expect(page.getByTestId('client-creation-valider')).toBeDisabled();
    await page.getByTestId('client-ia-choix-budget').check();
    await expect(page.getByTestId('client-creation-valider')).toBeDisabled();
    await page.getByTestId('client-ia-montant').fill('2,5');
    await expect(page.getByTestId('client-ia-montant-refus')).toBeVisible();
    await page.getByTestId('client-ia-montant').fill('20');
    await page.getByTestId('client-creation-valider').click();
    await expect(page.getByTestId('clients-fait')).toContainText('Boutique Léa');
    await expect(page.getByTestId('client-t-neuf')).toContainText('Pas encore connecté');

    await page.getByTestId('client-inviter-t-neuf').click();
    await page.getByTestId('invite-email').fill('lea@e2e.test');
    await page.getByTestId('invite-valider').click();
    await expect(page.getByTestId('clients-fait')).toContainText('Invitation envoyée à lea@e2e.test');
    expect(ecritures).toEqual([
      { methode: 'POST', chemin: '/tenants/t-agence/clients', corps: { nom: 'Boutique Léa', formule: 'base', ia: { mode: 'budget', euros: 20 } } },
      { methode: 'POST', chemin: '/tenants/t-agence/clients/t-neuf/invitations', corps: { email: 'lea@e2e.test' } },
    ]);
  });

  test('🔴 l’IA d’un client : ce qui reste de son budget, et de quoi en rajouter', async ({ page }) => {
    const { ecritures } = await monter(page);
    await page.goto('/clients');
    await expect(page.getByTestId('client-ia-t-marie')).toContainText(/Reste 2,50\s€ sur 10,00\s€/);
    await expect(page.getByTestId('client-ia-t-marie')).toContainText(/7,50\s€ ce mois-ci/);
    await page.getByTestId('client-ia-regler-t-marie').click();
    // Le réglage en place est coché, et ne s'enregistre pas tel quel.
    await expect(page.getByTestId('client-ia-choix-budget')).toBeChecked();
    await expect(page.getByTestId('client-ia-valider')).toBeDisabled();
    await page.getByTestId('client-ia-choix-illimite').check();
    await expect(page.getByTestId('client-ia-perte')).toBeVisible();
    await page.getByTestId('client-ia-choix-budget').check();
    await page.getByTestId('client-ia-montant').fill('5');
    await page.getByTestId('client-ia-valider').click();
    await expect(page.getByTestId('clients-fait')).toContainText('L’IA de Boutique Marie est réglée');
    await expect(page.getByTestId('client-ia-t-marie')).toContainText(/Reste 7,50\s€ sur 15,00\s€/);
    expect(ecritures).toEqual([{ methode: 'PUT', chemin: '/tenants/t-agence/clients/t-marie/ia', corps: { mode: 'budget', euros: 5 } }]);
  });

  test('🔴 « Entrer » ouvre l’espace du client, et le menu du compte en ramène', async ({ page }) => {
    await monter(page);
    await page.goto('/clients');
    await page.getByTestId('client-entrer-t-marie').click();
    await expect.poll(() => espaceActuel(page)).toBe('t-marie');
    // Chez le client, l'onglet n'existe pas : ce n'est pas une agence.
    await page.getByTestId('menu-compte').click();
    await expect(page.getByTestId('menu-espace-actuel')).toHaveText('Boutique Marie');
    await expect(page.locator('a[href="/clients"]')).toHaveCount(0);
    await page.getByTestId('menu-espace-t-agence').click();
    await expect.poll(() => espaceActuel(page)).toBe('t-agence');
  });

  test('la formule se change après confirmation ; le refus du serveur s’affiche dans la création', async ({ page }) => {
    const { ecritures } = await monter(page, { refus: { status: 409, corps: { error: 'Vous avez atteint votre limite de 20 clients en Free : choisissez une autre formule.', code: 'plafond_free', max: 20 } } });
    await page.goto('/clients');
    await page.getByTestId('client-formule-t-marie').selectOption('pro');
    await page.getByRole('button', { name: 'Changer la formule' }).click();
    await expect(page.getByTestId('clients-fait')).toContainText('Boutique Marie est maintenant en Pro');
    expect(ecritures).toEqual([{ methode: 'PATCH', chemin: '/tenants/t-agence/clients/t-marie', corps: { formule: 'pro' } }]);
    await page.getByTestId('clients-creer').click();
    await page.getByTestId('client-nom').fill('Boutique Léa');
    await page.getByTestId('client-choix-base').check();
    await page.getByTestId('client-ia-choix-aucune').check();
    await page.getByTestId('client-creation-valider').click();
    await expect(page.getByTestId('client-creation-erreur')).toContainText('limite de 20 clients en Free');
  });

  test('une agence suspendue lit sa liste et n’y change rien', async ({ page }) => {
    await monter(page, { offre: 'free', suspendue: true });
    await page.goto('/clients');
    await expect(page.getByTestId('clients-suspendue')).toBeVisible();
    await expect(page.getByTestId('client-t-marie')).toBeVisible();
    await expect(page.getByTestId('clients-creer')).toHaveCount(0);
    await expect(page.getByTestId('client-inviter-t-marie')).toHaveCount(0);
    await expect(page.getByTestId('client-ia-regler-t-marie')).toHaveCount(0);
    await expect(page.getByTestId('client-formule-t-marie')).toBeDisabled();
  });

  test('🔴 un client direct n’a pas l’onglet', async ({ page }) => {
    await monter(page, { agence: null });
    await page.goto('/contacts');
    await expect(page.locator('a[href="/contacts"]').first()).toBeVisible();
    await expect(page.locator('a[href="/clients"]')).toHaveCount(0);
  });
});

test.describe('Chez le client d’une agence', () => {
  test('🔴 la page Offre ne montre aucun prix, aucune autre offre, et nomme l’agence', async ({ page }) => {
    await monter(page, { agence: MARCHAND, offre: 'pro', ia: { nom: 'Agence Paul', mode: 'budget', pourcentUtilise: 75, ouverte: true } });
    await page.goto('/offre?fonction=analyse');
    await expect(page.getByTestId('offre-actuelle')).toHaveText('Pro');
    await expect(page.getByTestId('offre-agence')).toHaveText(/voyez avec Agence Paul/);
    await expect(page.getByTestId('offre-raison')).toContainText('Voyez avec Agence Paul');
    await expect(page.getByTestId('offre-colonne-pro')).toBeVisible();
    await expect(page.getByTestId('offre-colonne-free')).toHaveCount(0);
    await expect(page.getByTestId('mba-tab-whatsapp')).toHaveCount(0);
    await expect(page.locator('a[href="/parametres/factures"]')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText('€');

    await page.getByTestId('mba-tab-credit').click();
    await expect(page.getByTestId('credit-agence')).toContainText('Agence Paul');
    await expect(page.getByTestId('credit-agence-pourcent')).toContainText('75 %');
    await expect(page.getByTestId('credit-agence-arretee')).toHaveCount(0);
    await expect(page.locator('[data-testid^="credit-offre-"]')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText('€');
  });

  test('🔴 l’IA arrêtée : il voit avec son agence, sans montant ni recharge', async ({ page }) => {
    await monter(page, { agence: MARCHAND, offre: 'pro', ia: { nom: 'Agence Paul', mode: 'illimite', pourcentUtilise: null, ouverte: false } });
    await page.goto('/offre?tab=credit');
    await expect(page.getByTestId('credit-agence-arretee')).toContainText('Voyez avec Agence Paul');
    await expect(page.getByTestId('credit-recharger')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText('€');
  });

  test('🔴 en Free, l’accueil renvoie à l’agence, jamais à une offre', async ({ page }) => {
    await monter(page, { agence: MARCHAND, offre: 'free' });
    await page.goto('/accueil');
    await expect(page.getByTestId('accueil-free-agence')).toContainText('voyez avec Agence Paul');
    await expect(page.getByTestId('accueil-free-lien-pro')).toHaveCount(0);
  });

  test('🔴 Équipe : les comptes de l’agence se lisent, ils ne se gèrent pas', async ({ page }) => {
    await monter(page, { agence: MARCHAND, offre: 'pro' });
    await page.goto('/admin');
    const paul = page.locator('tr', { has: page.getByTestId('membre-agence-paul') });
    await expect(paul).toContainText('Agence Paul');
    await expect(paul.getByRole('button')).toHaveCount(0);
    await expect(page.getByTestId('membre-nom-marie')).toBeVisible();
    await expect(page.getByTestId('roles-explication')).not.toContainText('Business');
  });

  test('🔴 connecter WhatsApp : ni question de paiement, ni numéro fourni', async ({ page }) => {
    await monter(page, { agence: MARCHAND, offre: 'free' });
    await page.goto('/connecter-whatsapp?suite=demarrer');
    await expect(page.getByTestId('tunnel-numero-meta')).toBeVisible();
    await expect(page.getByTestId('qui-regle-meta')).toHaveCount(0);
    await expect(page.getByTestId('changer-formule')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText('fourni');
    // Les deux voies sautent « Souhaitez-vous qu'on vous fournisse un numéro ? » : la suite s'ouvre comme après un « non ».
    await page.getByTestId('question-compte-non').click();
    await page.getByTestId('question-application-non').click();
    await page.getByTestId('question-deploiement-application').click();
    await expect(page.getByTestId('issue-installer')).toBeVisible();
    await expect(page.getByTestId('question-fournir')).toHaveCount(0);
    await page.getByTestId('question-deploiement-api').click();
    await expect(page.getByTestId('question-sert')).toBeVisible();
    await expect(page.getByTestId('question-numero')).toHaveCount(0);
  });
});
