import { test, expect, type Page } from './aide/test';

/**
 * L'ESPACE D'UNE AGENCE (0367, coquille du 2026-12-24) : quatre onglets et rien de la console ; elle crée un client, l'invite, ouvre
 * son espace et en revient ; son client, lui, ne lit aucun prix nulle part et apprend à qui s'adresser. Les règles (qui tient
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
const AGENCE = { role: 'agence', suspendue: false };
const MARCHAND = { role: 'marchand', nom: 'Agence Paul' };
const boulangerie = {
  id: 't-marie', code: 'mar1e2', nom: 'Boutique Marie', formule: 'solo',
  numero: { numero: '+33 6 00 00 00 01', etat: 'relie', statutMeta: 'CONNECTED' }, ia: { mode: 'budget', donneMicroEur: 10_000_000, resteMicroEur: 2_500_000, coutDuMoisMicroEur: 7_500_000 }, creditMessagesMicroEur: 0, utilisateurs: 2,
};

type Ecriture = { methode: string; chemin: string; corps: unknown };
async function monter(page: Page, o: { agence?: unknown; solde?: number; facture?: number; offre?: 'free' | 'solo' | 'pro'; offreClient?: 'free' | 'solo'; clients?: unknown[]; manque?: { le: string; centimes: number }; ligneEnVente?: boolean; etatLigne?: unknown; ia?: unknown; suspendue?: boolean; refus?: { status: number; corps: unknown } } = {}) {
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
      // L'espace d'une agence est en Free ; `offre` pose une autre formule.
      return json(tenant === 't-marie' ? vue(o.offreClient ?? 'solo', MARCHAND) : vue(o.offre ?? (o.agence === undefined ? 'free' : 'pro'), o.agence === undefined ? { ...AGENCE, suspendue: o.suspendue === true } : o.agence));
    }
    if (chemin === '/tenants/t-agence/clients') {
      if (req.method() === 'GET') return json({ agence: { nom: 'Agence Paul', plafondFree: 20, suspendue: o.suspendue === true }, clients, ...(o.ligneEnVente === undefined ? {} : { ligne: { enVente: o.ligneEnVente, prixCentimes: 2_000, recharges: [{ offre: 'wa_50', htCentimes: 5_000 }, { offre: 'wa_100', htCentimes: 10_000 }] } }) });
      if (o.refus) return json(o.refus.corps, o.refus.status);
      const { nom, formule, ia } = req.postDataJSON() as { nom: string; formule: string; ia: { mode: string } };
      clients = [...clients, { ...boulangerie, id: 't-neuf', code: 'neuf01', nom, formule, numero: null, ia: { mode: ia.mode, donneMicroEur: 0, resteMicroEur: 0, coutDuMoisMicroEur: 0 }, utilisateurs: 1 }];
      return json({ id: 't-neuf', nom, formule }, 201);
    }
    if (chemin === '/tenants/t-agence/agence') {
      // Son premier client payé porte le prix normal (`compteDeLAgence`).
      const lignes = (clients as Array<{ id: string; nom: string; formule: string; numero: unknown; sansCredit?: boolean }>).filter((c) => c.formule !== 'base' && c.numero !== null && !c.sansCredit)
        .map((c, i) => ({ objet: 'client', clientId: c.id, nom: c.nom, formule: c.formule, premier: i === 0, centimes: 1_500, payeJusquAu: '2027-01-10T10:00:00.000Z', arretee: false, sansCredit: false }));
      return json({ enVente: true, prix: { agence: 0, solo: 1_000, pro: 3_000, premier: { solo: 1_500, pro: 4_900 } }, agence: { nom: 'Agence Paul', suspendue: false }, refus: null,
        compte: { soldeCentimes: Math.floor((o.solde ?? 0) / 10_000), totalCentimes: o.facture ?? 1_500, lignes, manque: o.manque ?? null } });
    }
    if (chemin.endsWith('/invitations')) return json({ emailSent: true }, 201);
    if (chemin === '/tenants/t-agence/clients/t-marie/ia') {
      const { mode, euros } = req.postDataJSON() as { mode: string; euros?: number };
      clients = [{ ...boulangerie, ia: { mode, donneMicroEur: 10_000_000 + (euros ?? 0) * 1_000_000, resteMicroEur: 2_500_000 + (euros ?? 0) * 1_000_000, coutDuMoisMicroEur: 7_500_000 } }];
      return json({ id: 't-marie', ia: mode });
    }
    if (chemin.endsWith('/agents/solde')) {
      return json({ soldeMicroEur: o.solde ?? null, illimite: false, consommationDuMoisMicroEur: 0, plafondAtteint: false, agence: o.ia ?? null });
    }
    if (chemin === '/tenants/t-agence/clients/t-marie/ligne') {
      const { prise } = req.postDataJSON() as { prise: boolean };
      clients = clients.map((c) => ({ ...(c as object), ligne: { etat: prise ? 'prise' : 'arretee', jusquAu: prise ? null : '2027-01-24T10:00:00.000Z', numeroDessus: (c as { numero: unknown }).numero !== null } }));
      return json({ prise });
    }
    if (chemin.endsWith('/ligne/recharge')) return json({ url: 'https://checkout.stripe.com/c/1' });
    if (chemin.endsWith('/credit-whatsapp/etat')) return json(o.etatLigne ?? { etat: 'a_prendre', enVente: true });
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
    if (chemin.endsWith('/api-keys')) return json({ keys: [] });
    if (chemin.endsWith('/me')) return json({ email: EMAIL, name: 'Paul', role: 'admin' });
    return json({});
  });
  return { ecritures };
}

/** L'espace de la session du navigateur. Le changement d'espace recharge la page : pendant ce temps, rien à lire. */
const espaceActuel = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => (JSON.parse(window.localStorage.getItem('mba.session') ?? '{}') as { tenantId?: string }).tenantId).catch(() => undefined);

test.describe('L’espace d’une agence', () => {
  test('🔴 quatre onglets, et rien de la console : ni barre latérale, ni bulle d’aide', async ({ page }) => {
    await monter(page);
    await page.goto('/accueil');
    await page.waitForURL('**/clients');
    await expect(page.getByTestId('coquille-agence')).toContainText('for Agencies');
    await expect(page.getByTestId('onglets-agence').getByRole('link')).toHaveText(['Clients', 'Ma marque', 'Facturation', 'Équipe']);
    for (const href of ['/inbox', '/contacts', '/campagnes', '/agents']) await expect(page.locator(`a[href="${href}"]`)).toHaveCount(0);
    await expect(page.getByTestId('aide-bouton')).toHaveCount(0);
    // L'équipe est la page de la console, dans la coquille de l'agence.
    await page.getByTestId('onglet-agence-equipe').click();
    await expect(page.getByTestId('onglet-agence-equipe')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('membre-nom-marie')).toBeVisible();
    await expect(page.locator('a[href="/contacts"]')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText('Business');
  });

  test('🔴 ce qui l’attend chez ses clients, et le geste qui le règle', async ({ page }) => {
    const coupe = { ...boulangerie, id: 't-coupe', nom: 'Boutique Coupée', numero: { numero: '+33 6 00 00 00 02', etat: 'coupe', statutMeta: 'BANNED' } };
    const epuise = { ...boulangerie, id: 't-epuise', nom: 'Boutique Épuisée', ia: { mode: 'budget', donneMicroEur: 10_000_000, resteMicroEur: 0, coutDuMoisMicroEur: 10_000_000 } };
    await monter(page, { clients: [boulangerie, coupe, epuise], solde: 4_200_000, facture: 20_000 });
    await page.goto('/clients');
    await expect(page.getByTestId('chiffre-clients')).toContainText('2 avec un numéro en service');
    await expect(page.getByTestId('chiffre-mois')).toContainText(/200\s€/);
    await expect(page.getByTestId('chiffre-credit')).toContainText(/4,20\s€/);
    await expect(page.getByTestId('client-t-marie').locator('[data-etat]')).toHaveText('En service');
    await expect(page.getByTestId('client-t-coupe').locator('[data-etat]')).toHaveText('Numéro coupé');
    await expect(page.getByTestId('client-t-epuise').locator('[data-etat]')).toHaveText('IA à l’arrêt');
    await expect(page.getByTestId('clients-a-regler').getByRole('listitem')).toHaveCount(2);
    await page.getByTestId('a-regler-ia-t-epuise').getByRole('button').click();
    await expect(page.getByTestId('client-ia-choix-budget')).toBeChecked();
  });

  test('🔴 un crédit qui ne suffit plus : le client en Free se voit, ce qu’il manque aussi, et chaque ligne mène à la recharge', async ({ page }) => {
    await monter(page, { clients: [boulangerie, { ...boulangerie, id: 't-lea', nom: 'Léa Mode', sansCredit: true }], solde: 4_200_000, manque: { le: '2027-01-10T10:00:00.000Z', centimes: 1_080 } });
    await page.goto('/clients');
    await expect(page.getByTestId('client-t-lea').locator('[data-etat]')).toHaveText('Crédit insuffisant');
    await expect(page.getByTestId('client-t-marie').locator('[data-etat]')).toHaveText('En service');
    await expect(page.getByTestId('a-regler-formules')).toContainText('Léa Mode');
    await expect(page.getByTestId('a-regler-manque')).toContainText(/10,80\s€.*10 janv/);
    await page.getByTestId('a-regler-formules').getByRole('link').click();
    await page.waitForURL('**/agence#credit');
  });

  test('🔴 un choix refusé faute de crédit dit combien il manque, et mène à la recharge', async ({ page }) => {
    await monter(page, { clients: [], refus: { status: 409, corps: { error: 'Il manque 15 € de crédit pour ce choix.', code: 'credit_insuffisant', manque_centimes: 1_500 } } });
    await page.goto('/clients');
    await page.getByTestId('clients-creer').click();
    await page.getByTestId('client-nom').fill('Boutique Léa');
    await page.getByTestId('client-choix-solo').check();
    await page.getByTestId('client-ia-choix-aucune').check();
    await page.getByTestId('client-creation-valider').click();
    await expect(page.getByTestId('client-creation-erreur')).toContainText(/Il manque 15\s€ de crédit/);
    await page.getByTestId('client-creation-erreur').getByRole('link').click();
    await page.waitForURL('**/agence#credit');
  });

  test('🔴 un crédit vide arrête l’IA de tous : une ligne le dit, et mène à la recharge', async ({ page }) => {
    await monter(page, { solde: 0 });
    await page.goto('/clients');
    await expect(page.getByTestId('client-t-marie').locator('[data-etat]')).toHaveText('IA à l’arrêt');
    await page.getByTestId('a-regler-credit').getByRole('link').click();
    await page.waitForURL('**/agence#credit');
    await expect(page.getByTestId('onglet-agence-facturation')).toHaveAttribute('aria-current', 'page');
  });

  test('🔴 un espace qui payait déjà sa formule la retrouve dans le menu du compte, et un bandeau ramène à ses clients', async ({ page }) => {
    await monter(page, { offre: 'pro' });
    await page.goto('/clients');
    await page.getByTestId('menu-compte').click();
    await page.getByTestId('menu-mon-whatsapp').click();
    await page.waitForURL('**/accueil');
    await expect(page.locator('a[href="/contacts"]').first()).toBeVisible();
    await page.getByTestId('bandeau-agence-retour').click();
    await page.waitForURL('**/clients');
    await expect(page.getByTestId('client-t-marie')).toBeVisible();
    // Revenue chez ses clients, l'accueil ne rouvre plus la console.
    await page.goto('/accueil');
    await page.waitForURL('**/clients');
  });

  test('🔴 le prix de chaque formule se lit au moment de choisir : normal pour le premier client payant, au tarif agence ensuite', async ({ page }) => {
    await monter(page, { clients: [{ ...boulangerie, formule: 'base' }] });
    await page.goto('/clients');
    await page.getByTestId('clients-creer').click();
    await expect(page.getByTestId('client-prix-solo')).toContainText(/15\s€/);
    await expect(page.getByTestId('client-prix-pro')).toContainText(/49\s€/);
    await expect(page.getByTestId('client-prix-base')).toHaveCount(0);
    // Une agence neuve n'a pas de console à elle.
    await page.keyboard.press('Escape');
    await page.getByTestId('menu-compte').click();
    await expect(page.getByTestId('menu-support')).toBeVisible();
    await expect(page.getByTestId('menu-mon-whatsapp')).toHaveCount(0);
  });

  test('« IA et API » s’ouvre dans la coquille de l’agence : le droit d’agir chez ses clients ne se propose qu’à elle', async ({ page }) => {
    await monter(page);
    await page.goto('/clients');
    await page.getByTestId('menu-compte').click();
    await page.getByTestId('menu-ia-api').click();
    await page.waitForURL('**/developers/keys');
    await expect(page.getByTestId('coquille-agence')).toBeVisible();
    await expect(page.getByTestId('cles-agence')).toContainText('tous vos clients');
    await expect(page.getByText('clients:manage', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Lire la documentation' }).click();
    await expect(page.locator('h1')).toHaveText('Les clients d’une agence');
    await expect(page.getByTestId('coquille-agence')).toBeVisible();
  });

  test('🔴 avec un client qui paie déjà, le suivant est au tarif agence', async ({ page }) => {
    await monter(page);
    await page.goto('/clients');
    await page.getByTestId('clients-creer').click();
    await expect(page.getByTestId('client-prix-solo')).toContainText(/10\s€/);
    await expect(page.getByTestId('client-prix-pro')).toContainText(/30\s€/);
  });

  test('🔴 une agence crée un client, sans formule ni IA pré-choisie, puis l’invite', async ({ page }) => {
    const { ecritures } = await monter(page);
    await page.goto('/clients');
    await expect(page.getByTestId('client-t-marie')).toContainText('Boutique Marie');
    await expect(page.getByTestId('client-t-marie')).toContainText('+33 6 00 00 00 01');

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

    await page.getByTestId('client-gerer-t-neuf').click();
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
    await page.getByTestId('client-gerer-t-marie').click();
    await expect(page.getByTestId('client-ia-t-marie')).toContainText(/Reste 2,50\s€ sur 10\s€/);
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
    await page.getByTestId('client-gerer-t-marie').click();
    await expect(page.getByTestId('client-ia-t-marie')).toContainText(/Reste 7,50\s€ sur 15\s€/);
    expect(ecritures).toEqual([{ methode: 'PUT', chemin: '/tenants/t-agence/clients/t-marie/ia', corps: { mode: 'budget', euros: 5 } }]);
  });

  const SANS_LIGNE = { etat: null, jusquAu: null, numeroDessus: false };
  const SUR_LA_LIGNE = { etat: 'prise', jusquAu: null, numeroDessus: true };

  test('🔴 payer les messages d’un client : en Pro, avant son numéro, au prix confirmé ; l’invitation le rappelle tant que c’est possible', async ({ page }) => {
    const { ecritures } = await monter(page, { ligneEnVente: true, clients: [{ ...boulangerie, formule: 'pro', numero: null, ligne: SANS_LIGNE }] });
    await page.goto('/clients');
    await page.getByTestId('client-gerer-t-marie').click();
    await page.getByTestId('client-inviter-t-marie').click();
    await expect(page.getByTestId('invite-ligne')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByTestId('client-gerer-t-marie').click();
    await expect(page.getByTestId('client-ligne-t-marie')).toContainText('Votre client, avec sa carte chez Meta');
    await page.getByTestId('client-ligne-prendre-t-marie').click();
    await expect(page.getByTestId('confirmation-message')).toContainText(/20\s€ HT par mois/);
    await expect(page.getByTestId('confirmation-message')).toContainText('ne pourra pas garder l’application WhatsApp Business');
    await page.getByTestId('confirmation-oui').click();
    await expect(page.getByTestId('client-ligne-t-marie')).toContainText('Vous, par la ligne de crédit');
    await expect(page.getByTestId('client-ligne-suite-t-marie')).toBeVisible();
    // Sans numéro dessus, rien à recharger.
    await expect(page.getByTestId('client-recharge-wa_50')).toHaveCount(0);
    await page.getByTestId('client-inviter-t-marie').click();
    await expect(page.getByTestId('invite-ligne')).toHaveCount(0);
    expect(ecritures).toEqual([{ methode: 'PUT', chemin: '/tenants/t-agence/clients/t-marie/ligne', corps: { prise: true } }]);
  });

  for (const [quoi, client, enVente] of [
    ['en Solo', { formule: 'solo', numero: null }, true], ['numéro déjà connecté avec sa carte', { formule: 'pro' }, true], ['hors vente', { formule: 'pro', numero: null }, false],
  ] as const) {
    test(`🔴 la ligne de crédit ne se propose pas : ${quoi}`, async ({ page }) => {
      await monter(page, { ligneEnVente: enVente, clients: [{ ...boulangerie, ...client, ligne: SANS_LIGNE }] });
      await page.goto('/clients');
      await page.getByTestId('client-gerer-t-marie').click();
      await expect(page.getByTestId('client-ligne-t-marie')).toContainText('avec sa carte chez Meta');
      await expect(page.getByTestId('client-ligne-prendre-t-marie')).toHaveCount(0);
      await expect(page.getByTestId('client-ligne-regle-t-marie')).toHaveCount(enVente ? 1 : 0);
    });
  }

  test('🔴 un solde vide se voit dans la liste, et se recharge avec la carte de l’agence', async ({ page }) => {
    await page.route('https://checkout.stripe.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Stripe</h1>' }));
    const { ecritures } = await monter(page, { ligneEnVente: true, clients: [{ ...boulangerie, formule: 'pro', ligne: SUR_LA_LIGNE }] });
    await page.goto('/clients');
    await expect(page.getByTestId('client-t-marie').locator('[data-etat]')).toHaveText('Messages à l’arrêt');
    await page.getByTestId('a-regler-ligne-t-marie').getByRole('button').click();
    await expect(page.getByTestId('client-ligne-solde-t-marie')).toContainText('Solde à zéro');
    await page.getByTestId('client-recharge-wa_100').click();
    await page.waitForURL('https://checkout.stripe.com/**');
    expect(ecritures).toEqual([{ methode: 'POST', chemin: '/tenants/t-agence/clients/t-marie/ligne/recharge', corps: { offre: 'wa_100' } }]);
  });

  test('🔴 prise, mais le numéro connecté avec la carte du client : l’écran dit qu’elle ne paie rien et ne se facture pas', async ({ page }) => {
    await monter(page, { ligneEnVente: true, clients: [{ ...boulangerie, formule: 'pro', ligne: { etat: 'prise', jusquAu: null, numeroDessus: false } }] });
    await page.goto('/clients');
    await page.getByTestId('client-t-marie').getByRole('button').first().click();
    await expect(page.getByTestId('client-ligne-t-marie')).toContainText('Votre client, avec sa carte chez Meta');
    await expect(page.getByTestId('client-ligne-a-cote-t-marie')).toBeVisible();
    await page.getByTestId('client-ligne-arreter-t-marie').click();
    await expect(page.getByTestId('confirmation-message')).toContainText('sans rien payer');
  });

  test('🔴 de retour du paiement, la fiche du client s’ouvre et le dit ; la ligne arrêtée annonce son dernier jour', async ({ page }) => {
    await monter(page, { ligneEnVente: true, clients: [{ ...boulangerie, formule: 'pro', creditMessagesMicroEur: 50_000_000, ligne: SUR_LA_LIGNE }] });
    await page.goto('/clients?client=t-marie&credit=recu');
    await expect(page.getByTestId('client-recharge-recue')).toBeVisible();
    await expect(page.getByTestId('client-ligne-solde-t-marie')).toContainText(/50\s€/);
    await page.getByTestId('client-ligne-arreter-t-marie').click();
    await expect(page.getByTestId('confirmation-message')).toContainText('Le mois entamé est dû');
    await page.getByTestId('confirmation-oui').click();
    await expect(page.getByTestId('client-ligne-fin-t-marie')).toContainText('24 janv');
  });

  test('🔴 la formule préparée par Claude s’ouvre avec son prix et sa différence, et ne change qu’au clic', async ({ page }) => {
    const { ecritures } = await monter(page);
    await page.goto('/clients?client=t-marie&formule=pro');
    await expect(page.getByTestId('confirmation')).toContainText('Passer Boutique Marie en Pro');
    // Son seul client payé garde le prix normal.
    await expect(page.getByTestId('confirmation-message')).toContainText(/49\s€ HT par mois\. La différence.*tout de suite de votre crédit/);
    expect(ecritures).toEqual([]);
    // L'adresse a perdu la demande : recharger ne la repose pas.
    expect(new URL(page.url()).search).toBe('');
    await page.getByTestId('confirmation-oui').click();
    await expect.poll(() => ecritures.map((e) => [e.methode, e.chemin, e.corps])).toEqual([['PATCH', '/tenants/t-agence/clients/t-marie', { formule: 'pro' }]]);
  });

  test('un lien de Claude vers la ligne d’un client ouvre sa fiche ; un client inconnu n’ouvre rien', async ({ page }) => {
    await monter(page, { ligneEnVente: true, clients: [{ ...boulangerie, formule: 'pro', ligne: SANS_LIGNE }] });
    await page.goto('/clients?client=t-marie');
    await expect(page.getByTestId('client-ligne-t-marie')).toBeVisible();
    await page.goto('/clients?client=t-inconnu&formule=pro');
    await expect(page.getByTestId('client-t-marie')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('🔴 « Ouvrir » mène dans l’espace du client, un bandeau le dit et ramène à la liste', async ({ page }) => {
    await monter(page);
    await page.goto('/clients');
    await page.getByTestId('client-entrer-t-marie').click();
    await expect.poll(() => espaceActuel(page)).toBe('t-marie');
    // Chez le client, c'est sa console : aucun onglet d'agence.
    await expect(page.getByTestId('bandeau-agence')).toContainText('l’espace de Boutique Marie');
    await expect(page.locator('a[href="/clients"]')).toHaveCount(0);
    await page.getByTestId('bandeau-agence-retour').click();
    await page.waitForURL('**/clients');
    await expect.poll(() => espaceActuel(page)).toBe('t-agence');
    await expect(page.getByTestId('client-t-marie')).toBeVisible();
  });

  test('🔴 chez un client en Free, l’écran fermé dit à l’agence de changer sa formule, et l’y ramène', async ({ page }) => {
    await monter(page, { offreClient: 'free' });
    await page.goto('/clients');
    await page.getByTestId('client-entrer-t-marie').click();
    await expect.poll(() => espaceActuel(page)).toBe('t-marie');
    await page.goto('/tags');
    await expect(page.getByTestId('encart-offre')).toContainText('la formule de Boutique Marie, Free. Changez sa formule pour l’ouvrir.');
    // « Voyez avec Agence Paul » est la phrase du marchand : à l'agence, elle dirait de se voir elle-même.
    await expect(page.getByTestId('encart-offre')).not.toContainText('Voyez avec');
    await page.getByTestId('encart-offre-agence').click();
    await page.waitForURL(/\/clients/);
    await expect.poll(() => espaceActuel(page)).toBe('t-agence');
    // Sa fiche est ouverte, là où la formule se change.
    await expect(page.getByTestId('client-formule-t-marie')).toBeVisible();
  });

  test('la formule se change après confirmation ; le refus du serveur s’affiche dans la création', async ({ page }) => {
    const { ecritures } = await monter(page, { refus: { status: 409, corps: { error: 'Vous avez atteint votre limite de 20 clients en Free : choisissez une autre formule.', code: 'plafond_free', max: 20 } } });
    await page.goto('/clients');
    await page.getByTestId('client-gerer-t-marie').click();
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

  test('🔴 descendre un client dit que son mois payé est dû, et la liste dit jusqu’à quand il garde sa formule', async ({ page }) => {
    const enPro = { ...boulangerie, formule: 'pro' };
    const descendu = { ...boulangerie, id: 't-zoe', nom: 'Café Zoé', formule: 'base', formulePayee: { formule: 'pro', jusquAu: '2027-01-24T10:00:00.000Z' } };
    const { ecritures } = await monter(page, { clients: [enPro, descendu] });
    await page.goto('/clients');
    await expect(page.getByTestId('client-payee-t-zoe')).toContainText('Pro jusqu’au 24 janv');
    await expect(page.getByTestId('client-payee-t-marie')).toHaveCount(0);
    await page.getByTestId('client-gerer-t-marie').click();
    await page.getByTestId('client-formule-t-marie').selectOption('solo');
    await expect(page.getByTestId('confirmation-message')).toContainText('il garde sa formule actuelle jusqu’à la fin de ce mois');
    await expect(page.getByTestId('confirmation-message')).not.toContainText('€');
    expect(ecritures).toEqual([]);
  });

  test('une agence suspendue lit sa liste et n’y change rien', async ({ page }) => {
    await monter(page, { suspendue: true });
    await page.goto('/clients');
    await expect(page.getByTestId('clients-suspendue')).toBeVisible();
    await expect(page.getByTestId('client-t-marie')).toBeVisible();
    await expect(page.getByTestId('clients-creer')).toHaveCount(0);
    await expect(page.getByTestId('onglets-agence').getByRole('link')).toHaveText(['Clients', 'Facturation']);
    await page.getByTestId('client-gerer-t-marie').click();
    await expect(page.getByTestId('client-inviter-t-marie')).toHaveCount(0);
    await expect(page.getByTestId('client-ia-regler-t-marie')).toHaveCount(0);
    await expect(page.getByTestId('client-formule-t-marie')).toBeDisabled();
  });

  test('🔴 un client direct garde sa console, sans rien de l’agence', async ({ page }) => {
    await monter(page, { agence: null });
    await page.goto('/contacts');
    await expect(page.locator('a[href="/contacts"]').first()).toBeVisible();
    await expect(page.locator('a[href="/clients"]')).toHaveCount(0);
    await expect(page.getByTestId('bandeau-agence')).toHaveCount(0);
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
    await expect(page.getByTestId('bandeau-agence')).toHaveCount(0);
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

/**
 * LE CSM DANS L'ESPACE DE L'AGENCE (2026-12-30) : il crée ses clients et les met en route ; la facture ne change que sur son clic, et
 * l'espace d'un client ne s'ouvre que sur son clic. Ce qu'il a le droit de faire est au serveur (`tests/csm-agence.test.ts`).
 */
test.describe('Le CSM de l’agence', () => {
  type Entree = Record<string, unknown>;
  const LE = '2026-12-30T10:00:00.000Z';
  const outil = (id: string, nom: string, o: Entree = {}): Entree => ({ id, role: 'outil', outil: nom, etat: 'fait', erreur: false, ecran: null, emmener: null, le: LE, ...o });
  const dit = (id: string, texte: string): Entree => ({ id, role: 'csm', texte, le: LE });
  const PREPARE = outil('o1', 'set_client_plan', { emmener: '/clients?client=t-marie&formule=pro' });

  /** La séance de l'agence, à côté de son écran : chaque message ajoute les entrées de `pas`, un lot par pas. */
  async function poserSeance(page: Page, o: { fil?: Entree[]; pas?: Entree[][]; accord?: Entree } = {}): Promise<{ messages: string[]; espaces: string[] }> {
    const vu = { messages: [] as string[], espaces: [] as string[] };
    let fil = o.fil ?? [];
    const pas = [...(o.pas ?? [])];
    await page.route('**/csm/seance**', async (route) => {
      const req = route.request();
      const chemin = new URL(req.url()).pathname;
      vu.espaces.push(/tenants\/([^/]+)/.exec(chemin)?.[1] ?? '');
      let suite = false;
      if (chemin.endsWith('/message')) {
        const { texte } = req.postDataJSON() as { texte: string };
        vu.messages.push(texte);
        fil = [...fil, { id: `c${vu.messages.length}`, role: 'client', texte, le: LE }];
        suite = pas.length > 0;
      }
      if (chemin.endsWith('/pas')) {
        fil = [...fil, ...(pas.shift() ?? [])];
        suite = false;
      }
      const seance = { id: 's1', fil: vu.espaces.at(-1) === 't-agence' ? fil : [], fiche: null, en_cours: false, suite_due: suite, accord: o.accord ?? null, budget: { offert_restant_eur: 3, sur_credit: false }, prochain_outil: null, ouverte: true };
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(chemin.endsWith('/pas') ? { seance, suite } : { seance }) });
    });
    return vu;
  }

  test('🔴 « Mettre un client en route » : la demande s’écrit, rien ne part seul ; le client créé apparaît dans la liste, entouré', async ({ page }) => {
    await monter(page);
    let cree = false;
    await page.route('**/tenants/t-agence/clients', (route) => (route.request().method() === 'GET' && cree
      ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ agence: { nom: 'Agence Paul', plafondFree: 20, suspendue: false }, clients: [boulangerie, { ...boulangerie, id: 't-lea', nom: 'Maison Léa', formule: 'base', numero: null }] }) })
      : route.fallback()));
    const vu = await poserSeance(page, { pas: [[outil('o1', 'create_client', { ecran: '/clients', emmener: '/clients', montrer: 'client-t-lea' }), dit('m1', 'Maison Léa est créée.')]] });
    await page.goto('/clients');
    await page.getByTestId('carte-csm').getByRole('button', { name: 'Mettre un client en route' }).click();
    await expect(page.getByTestId('csm-saisie')).toHaveValue('Je veux créer un client et le mettre en route.');
    expect(vu.messages).toEqual([]);
    await expect(page.getByTestId('csm-budget')).toContainText('3,00 €');
    await expect(page.getByTestId('csm-mediatheque')).toHaveCount(0);
    cree = true;
    await page.getByTestId('csm-envoyer').click();
    await expect(page.getByTestId('client-t-lea')).toBeVisible();
    await expect(page.getByTestId('csm-outil')).toContainText('Je crée votre client');
    await expect(page.getByTestId('csm-cadre')).toBeVisible();
    // Il suit d'un onglet à l'autre.
    await page.getByTestId('onglet-agence-facturation').click();
    await page.waitForURL('**/agence');
    await expect(page.getByTestId('csm-message-csm')).toHaveText('Maison Léa est créée.');
  });

  test('🔴 la formule qu’il prépare s’ouvre à côté, avec son prix ; elle ne change qu’au clic, et ce clic lui est dit', async ({ page }) => {
    const { ecritures } = await monter(page);
    const vu = await poserSeance(page, { pas: [[PREPARE], [dit('m1', 'C’est en place.')]] });
    await page.goto('/clients');
    await page.getByTestId('menu-aide').click();
    await page.getByTestId('bouton-csm').click();
    await page.getByTestId('csm-saisie').fill('Passez Marie en Pro');
    await page.getByTestId('csm-envoyer').click();
    await expect(page.getByTestId('confirmation')).toContainText('Passer Boutique Marie en Pro');
    await expect(page.getByTestId('confirmation-message')).toContainText(/49\s€ HT par mois/);
    expect(ecritures).toEqual([]);
    // Le panneau reste utilisable, et une touche Entrée qui lui est destinée ne confirme rien.
    await expect(page.getByTestId('confirmation-oui')).not.toBeFocused();
    await page.getByTestId('csm-saisie').click();
    await expect(page.getByTestId('confirmation')).toBeVisible();
    await page.getByTestId('confirmation-oui').click();
    await expect.poll(() => vu.messages).toEqual(['Passez Marie en Pro', 'C’est confirmé : ce client est maintenant en Pro.']);
    expect(ecritures.map((e) => [e.methode, e.chemin])).toEqual([['PATCH', '/tenants/t-agence/clients/t-marie']]);
    await expect(page.getByTestId('csm-message-csm')).toHaveText('C’est en place.');
  });

  test('🔴 le client créé ailleurs entre-temps : la liste se relit, et sa confirmation s’ouvre', async ({ page }) => {
    await monter(page);
    const lea = { ...boulangerie, id: 't-lea', nom: 'Maison Léa', formule: 'base', numero: null };
    let lues = 0;
    await page.route('**/tenants/t-agence/clients', (route) => (route.request().method() !== 'GET' ? route.fallback() : route.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify({ agence: { nom: 'Agence Paul', plafondFree: 20, suspendue: false }, clients: (lues += 1) === 1 ? [boulangerie] : [boulangerie, lea] }),
    })));
    await poserSeance(page, { pas: [[outil('o1', 'set_client_plan', { emmener: '/clients?client=t-lea&formule=solo' })]] });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/clients');
    await expect(page.getByTestId('client-t-marie')).toBeVisible();
    await expect(page.getByTestId('client-t-lea')).toHaveCount(0);
    await page.getByTestId('csm-saisie').fill('Passez Léa en Solo');
    await page.getByTestId('csm-envoyer').click();
    await expect(page.getByTestId('confirmation')).toContainText('Passer Maison Léa en Solo');
  });

  test('un client introuvable : la liste se relit une fois, puis la page renonce', async ({ page }) => {
    await monter(page);
    let lues = 0;
    page.on('request', (r) => { if (r.method() === 'GET' && r.url().endsWith('/tenants/t-agence/clients')) lues += 1; });
    await page.goto('/clients?client=t-parti&formule=pro');
    await expect.poll(() => new URL(page.url()).search).toBe('');
    await expect(page.getByTestId('confirmation')).toHaveCount(0);
    expect(lues).toBe(2);
  });

  test('l’IA d’un client : l’accord dit son nom et son budget, ou qu’elle est sans limite', async ({ page }) => {
    await monter(page);
    const accord = { appel_id: 'a1', outil: 'set_client_ai', arguments: '{"client":"t-marie","ai_mode":"budget","ai_budget_eur":20}', destination: null, raison: 'cout', objet: 'Boutique Marie', autre_relance: false, attestation: false, fiche_jointe: null };
    await poserSeance(page, { fil: [dit('m0', 'Je règle son IA.')], accord });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/clients');
    await expect(page.getByTestId('csm-accord')).toContainText('avec 20 € de budget, pris sur votre crédit');
    await expect(page.getByTestId('csm-accord-objet')).toHaveText('Client : « Boutique Marie »');
    accord.arguments = '{"client":"t-marie","ai_mode":"unlimited"}';
    await page.reload();
    await expect(page.getByTestId('csm-accord')).toContainText('sans limite de budget');
    await expect(page.getByTestId('csm-accord')).not.toContainText('vocal');
  });

  test('🔴 un changement qu’il n’a pas préparé, ou qu’il sait déjà, ne lui est pas raconté', async ({ page }) => {
    await monter(page);
    // Il avait préparé la formule Solo de ce client, et il sait qu'elle est faite : la formule Pro choisie ensuite à la main n'est pas la sienne.
    const vu = await poserSeance(page, { fil: [dit('m0', 'Bonjour'), outil('o1', 'set_client_plan', { emmener: '/clients?client=t-marie&formule=solo' }),
      { id: 'c0', role: 'client', texte: 'C’est confirmé : ce client est maintenant en Solo.', le: LE }, dit('m1', 'Parfait.')] });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/clients?client=t-marie&formule=pro');
    await page.getByTestId('confirmation-oui').click();
    await expect(page.getByTestId('clients-fait')).toContainText('Boutique Marie est maintenant en Pro');
    expect(vu.messages).toEqual([]);
  });

  test('🔴 « Ouvrir » mène chez le client, dont le CSM attend avec la demande écrite, jamais envoyée', async ({ page }) => {
    await monter(page);
    const DEMANDE = 'Je veux mettre mon WhatsApp en route.';
    const vu = await poserSeance(page, { fil: [outil('o1', 'ouvrir_client', { client_a_ouvrir: { id: 't-marie', nom: 'Boutique Marie', csm: true, demande: DEMANDE, vers: null } }), dit('m1', 'Son CSM prend la suite.')] });
    await page.addInitScript(() => { if (!window.sessionStorage.getItem('deja')) { window.sessionStorage.setItem('deja', '1'); window.sessionStorage.setItem('mm.csm.ouvert', '1'); } });
    await page.goto('/clients');
    await expect(page.getByTestId('csm-ouvrir-client')).toHaveText('Ouvrir Boutique Marie');
    await expect.poll(() => espaceActuel(page)).toBe('t-agence');
    await page.getByTestId('csm-ouvrir-client').click();
    await expect.poll(() => espaceActuel(page)).toBe('t-marie');
    await expect(page.getByTestId('bandeau-agence')).toContainText('l’espace de Boutique Marie');
    await expect(page.getByTestId('csm-saisie')).toHaveValue(DEMANDE);
    expect(vu.messages).toEqual([]);
    expect(vu.espaces.at(-1)).toBe('t-marie');
    // Lue une fois : la page suivante ne la réécrit pas.
    await page.reload();
    await expect(page.getByTestId('csm-saisie')).toBeEnabled();
    await expect(page.getByTestId('csm-saisie')).toHaveValue('');
  });

  test('🔴 un client en Free n’a pas de CSM : le bouton mène à son numéro', async ({ page }) => {
    await monter(page, { offreClient: 'free' });
    await poserSeance(page, { fil: [outil('o1', 'ouvrir_client', { client_a_ouvrir: { id: 't-marie', nom: 'Boutique Marie', csm: false, demande: null, vers: '/connecter-whatsapp' } })] });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/clients');
    await page.getByTestId('csm-ouvrir-client').click();
    await page.waitForURL('**/connecter-whatsapp**');
    await expect(page.getByTestId('panneau-csm')).toHaveCount(0);
  });

  test('une agence suspendue n’en a pas', async ({ page }) => {
    await monter(page, { suspendue: true });
    await poserSeance(page);
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/clients');
    await expect(page.getByTestId('client-t-marie')).toBeVisible();
    await expect(page.getByTestId('carte-csm')).toHaveCount(0);
    await expect(page.getByTestId('panneau-csm')).toHaveCount(0);
  });

  test('au téléphone, le panneau laisse les onglets et rien ne déborde', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await monter(page);
    await poserSeance(page, { fil: [dit('m1', 'Bonjour')] });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/clients');
    await expect(page.getByTestId('csm-message-csm')).toBeVisible();
    const [onglets, panneau] = await Promise.all([page.getByTestId('onglets-agence').boundingBox(), page.getByTestId('colonne-csm').boundingBox()]);
    expect(onglets!.y + onglets!.height).toBeLessThanOrEqual(panneau!.y + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
