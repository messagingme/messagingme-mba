import { test, expect, type Page } from './aide/test';

/**
 * L'OUVERTURE D'UNE AGENCE EN LIBRE-SERVICE (0380) : de l'inscription (`/signup?offre=agence`) au paiement, puis l'attente du
 * paiement confirmé et les quatre étapes de démarrage. Les réponses sont celles de `src/http/agence.ts`, recopiées à la main.
 */
const SESSION = { token: 'jeton-agence', email: 'paul@e2e.test', role: 'admin', tenantId: 't-agence' };
const PRIX = { agence: 15_000, solo: 1_000, pro: 3_000 };
const NEUVE = { enVente: true, prix: PRIX, agence: null, abonnement: null, refus: null };
const ABONNEMENT = { statut: 'actif', solo: 2, pro: 1, totalCentimes: 20_000, periodeFin: '2027-01-24T10:00:00.000Z', finPrevueLe: null, coupureLe: null };
const OUVERTE = { ...NEUVE, agence: { nom: 'Agence Paul', suspendue: false, parNous: false }, abonnement: ABONNEMENT, refus: { error: 'déjà', code: 'deja_agence' } };
const limites = { utilisateurs: 3, admins: 1, contacts: 5000, envoisModelesMois: null, automations: null, suppressionsJour: 10, adressesWebhook: 1, journalWebhooksJours: 3, conservationJours: 90, commissionPct: 50, badge: false, numeroInclus: false };
const GRILLE = { free: { fonctions: [], limites }, solo: { fonctions: ['console'], limites }, pro: { fonctions: ['console'], limites }, entreprise: { fonctions: ['console'], limites } };
const MARIE = {
  id: 't-marie', code: 'mar1e2', nom: 'Boutique Marie', formule: 'solo', numero: null,
  ia: { mode: 'aucune', donneMicroEur: 0, resteMicroEur: 0, coutDuMoisMicroEur: 0 }, creditMessagesMicroEur: 0, utilisateurs: 1,
};

async function monter(page: Page, o: { vues?: unknown[]; clients?: unknown[]; marque?: unknown; solde?: number; role?: 'agence' } = {}) {
  const ecritures: string[] = [];
  const vues = [...(o.vues ?? [NEUVE])];
  await page.addInitScript((s) => { window.localStorage.setItem('mba.session', JSON.stringify(s)); }, SESSION);
  await page.route('https://checkout.stripe.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Stripe</h1>' }));
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname.replace('/api/backend', '');
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (req.method() !== 'GET') ecritures.push(`${req.method()} ${chemin}`);
    if (chemin.endsWith('/agence/paiement') || chemin.endsWith('/agence/portail')) return json({ url: 'https://checkout.stripe.com/c/1' });
    // Chaque lecture avance d'une vue ; la dernière reste.
    if (chemin.endsWith('/agence')) return json(vues.length > 1 ? vues.shift() : vues[0]);
    if (chemin.endsWith('/clients')) return json({ agence: { nom: 'Agence Paul', plafondFree: 20, suspendue: false }, clients: o.clients ?? [] });
    if (chemin.endsWith('/clients/marque')) return json({ proposee: null, validee: o.marque ?? null, domaine: null });
    if (chemin.endsWith('/agents/solde')) return json({ soldeMicroEur: o.solde ?? 0, illimite: false, consommationDuMoisMicroEur: 0, plafondAtteint: false, agence: null });
    if (chemin.endsWith('/offre')) {
      return json({ offre: o.role ? 'pro' : 'free', agence: o.role ? { role: o.role } : null, fonctions: o.role ? ['console'] : [], limites, usage: { envoisModelesMois: 0, contacts: 0, automations: 0, membres: 1 }, grille: GRILLE, prixPro: null, upgradeUrl: 'https://console.e2e.test/offre' });
    }
    if (chemin.endsWith('/me')) return json({ email: SESSION.email, name: 'Paul', role: 'admin' });
    return json({});
  });
  return { ecritures };
}

test.describe('Ouvrir son agence', () => {
  test('🔴 l’offre dit ses prix, et le bouton mène au paiement', async ({ page }) => {
    const { ecritures } = await monter(page);
    await page.goto('/agence');
    const offre = page.getByTestId('agence-offre');
    await expect(offre).toContainText('150');
    await expect(offre).toContainText('10');
    await expect(offre).toContainText('30');
    await page.getByTestId('agence-payer').click();
    await page.waitForURL('https://checkout.stripe.com/**');
    expect(ecritures).toContain('POST /tenants/t-agence/agence/paiement');
  });

  test('🔴 au retour du paiement, la page attend seule et ouvre l’agence, sans jamais reproposer de payer', async ({ page }) => {
    await monter(page, { vues: [NEUVE, NEUVE, OUVERTE] });
    await page.goto('/agence?paiement=recu');
    await expect(page.getByTestId('agence-attente')).toBeVisible();
    await expect(page.getByTestId('agence-payer')).toHaveCount(0);
    await expect(page.getByTestId('agence-ouverte')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('agence-total')).toContainText('200');
    await expect(page.getByTestId('agence-clients')).toBeVisible();
  });

  test('🔴 le retour d’une recharge du Crédit IA ramène à la facturation de l’agence', async ({ page }) => {
    await monter(page, { vues: [OUVERTE], solde: 12_000_000, role: 'agence' });
    await page.goto('/parametres/credit?paiement=recu');
    await page.waitForURL('**/agence?credit=recu#credit');
    await expect(page.getByTestId('agence-total')).toContainText('200');
    await expect(page.getByTestId('credit-recharger')).toBeVisible();
  });

  test('un espace qui ne peut pas devenir une agence lit pourquoi', async ({ page }) => {
    await monter(page, { vues: [{ ...NEUVE, refus: { error: 'Cet espace paie déjà une formule.', code: 'deja_abonne' } }] });
    await page.goto('/agence');
    await expect(page.getByTestId('agence-refus')).toContainText('paie déjà une formule');
    await expect(page.getByTestId('agence-payer')).toHaveCount(0);
  });

  test('🔴 un impayé dit la date de coupure, et la carte se change ici', async ({ page }) => {
    await monter(page, { vues: [{ ...OUVERTE, abonnement: { ...ABONNEMENT, statut: 'en_retard', coupureLe: '2027-01-15T10:00:00.000Z' } }] });
    await page.goto('/agence');
    await expect(page.getByTestId('agence-impaye')).toContainText('15 janvier 2027');
    await page.getByTestId('agence-portail').click();
    await page.waitForURL('https://checkout.stripe.com/**');
  });

  test('🔴 l’offre pas encore en vente ne propose aucun paiement', async ({ page }) => {
    await monter(page, { vues: [{ ...NEUVE, enVente: false }] });
    await page.goto('/agence');
    await expect(page.getByTestId('agence-bientot')).toBeVisible();
    await expect(page.getByTestId('agence-payer')).toHaveCount(0);
  });
});

test.describe('Les quatre étapes de démarrage', () => {
  const faite = (page: Page, cle: string) => page.getByTestId(`demarrage-etape-${cle}`);

  test('🔴 une agence neuve commence par sa marque, un seul geste à la fois', async ({ page }) => {
    await monter(page);
    await page.goto('/clients');
    for (const cle of ['marque', 'client', 'numero', 'credit']) await expect(faite(page, cle)).toHaveAttribute('data-faite', 'non');
    await expect(page.getByTestId('demarrage-client')).toHaveCount(0);
    await page.getByTestId('demarrage-marque').click();
    await page.waitForURL('**/clients/marque');
  });

  test('un client sans numéro : l’étape suivante mène chez lui', async ({ page }) => {
    await monter(page, { marque: { version: 'v1' }, clients: [MARIE] });
    await page.goto('/clients');
    await expect(faite(page, 'marque')).toHaveAttribute('data-faite', 'oui');
    await expect(faite(page, 'client')).toHaveAttribute('data-faite', 'oui');
    await expect(page.getByTestId('demarrage-numero')).toContainText('Boutique Marie');
  });

  test('🔴 tout fait, le bloc disparaît', async ({ page }) => {
    await monter(page, { marque: { version: 'v1' }, solde: 5_000_000, clients: [{ ...MARIE, numero: { numero: '+33 6 00 00 00 01', etat: 'relie', statutMeta: 'CONNECTED' } }] });
    await page.goto('/clients');
    await expect(page.getByTestId('client-t-marie')).toBeVisible();
    await expect(page.getByTestId('demarrage-agence')).toHaveCount(0);
  });
});
