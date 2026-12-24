import { test, expect, type Page } from './aide/test';

/**
 * L'OUVERTURE D'UNE AGENCE EN LIBRE-SERVICE (0380, gratuite depuis la 0384) : un clic, puis sa carte dans « Facturation », l'attente
 * de Stripe et les cinq étapes de démarrage. Les réponses sont celles de `src/http/agence.ts`, recopiées à la main.
 */
const SESSION = { token: 'jeton-agence', email: 'paul@e2e.test', role: 'admin', tenantId: 't-agence' };
const PRIX = { agence: 0, solo: 1_000, pro: 3_000, ligne: 2_000, premier: { solo: 1_500, pro: 4_900 } };
const NEUVE = { enVente: true, prix: PRIX, agence: null, abonnement: null, refus: null };
const ABONNEMENT = { statut: 'actif', premier: 'solo', solo: 2, pro: 1, totalCentimes: 6_500, libreCentimes: 1_000, periodeFin: '2027-01-24T10:00:00.000Z', finPrevueLe: null, coupureLe: null };
const PAYES = [
  { id: 't-marie', nom: 'Boutique Marie', formule: 'solo', premier: true, depuis: '2026-12-02T10:00:00.000Z', centimes: 1_500 },
  { id: 't-zoe', nom: 'Café Zoé', formule: 'pro', premier: false, depuis: '2026-12-10T10:00:00.000Z', centimes: 3_000 },
  { id: 't-lea', nom: 'Léa Mode', formule: 'solo', premier: false, depuis: '2026-12-11T10:00:00.000Z', centimes: 1_000 },
];
const FACTURE = {
  id: 'in_1', numero: 'MM-0007', le: '2026-12-02T10:00:00.000Z', objet: 'agence', libelle: null, totalCentimes: 1_800, totalHtCentimes: 1_500, devise: 'eur',
  statut: 'payee', urlPage: 'https://invoice.stripe.com/i/1', urlPdf: 'https://pay.stripe.com/invoice/1/pdf',
};
const ligne = (id: string, at: string, action: string, o: object = {}) => ({ id, at, action, client: null, detail: {}, microEur: null, par: null, ...o });
const MARIE_ICI = { id: 't-marie', nom: 'Boutique Marie' };
const HISTORIQUE = [
  ligne('h4', '2026-12-10T10:00:00.000Z', 'agence.client_cree', { client: { id: 't-zoe', nom: 'Café Zoé' }, detail: { formule: 'pro' }, par: 'paul@e2e.test' }),
  ligne('h3', '2026-12-05T10:00:00.000Z', 'credit.achat', { microEur: 20_000_000 }),
  ligne('h2', '2026-12-02T10:01:00.000Z', 'agence.facture_payee', { detail: { centimes: 1_800 } }),
  ligne('h1', '2026-12-02T10:00:00.000Z', 'agence.formule_changee', { client: MARIE_ICI, detail: { formuleAvant: 'base', formule: 'solo' }, par: 'paul@e2e.test' }),
];
const SANS_CARTE = { ...NEUVE, agence: { nom: 'Agence Paul', suspendue: false, parNous: false, carteRequise: true } };
const OUVERTE = { ...NEUVE, agence: { nom: 'Agence Paul', suspendue: false, parNous: false, carteRequise: false }, abonnement: ABONNEMENT, clients: PAYES };
const limites = { utilisateurs: 3, admins: 1, contacts: 5000, envoisModelesMois: null, automations: null, suppressionsJour: 10, adressesWebhook: 1, journalWebhooksJours: 3, conservationJours: 90, commissionPct: 50, badge: false, numeroInclus: false };
const GRILLE = { free: { fonctions: [], limites }, solo: { fonctions: ['console'], limites }, pro: { fonctions: ['console'], limites }, entreprise: { fonctions: ['console'], limites } };
const MARIE = {
  id: 't-marie', code: 'mar1e2', nom: 'Boutique Marie', formule: 'solo', numero: null,
  ia: { mode: 'aucune', donneMicroEur: 0, resteMicroEur: 0, coutDuMoisMicroEur: 0 }, creditMessagesMicroEur: 0, utilisateurs: 1,
};

async function monter(page: Page, o: { vues?: unknown[]; clients?: unknown[]; marque?: unknown; solde?: number; role?: 'agence'; carteRequise?: boolean } = {}) {
  let role = o.role;
  const ecritures: string[] = [];
  const lectures: string[] = [];
  const corps: unknown[] = [];
  const vues = [...(o.vues ?? [NEUVE])];
  await page.addInitScript((s) => { window.localStorage.setItem('mba.session', JSON.stringify(s)); }, SESSION);
  await page.route('https://checkout.stripe.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Stripe</h1>' }));
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname.replace('/api/backend', '');
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (req.method() !== 'GET') ecritures.push(`${req.method()} ${chemin}`);
    if (chemin.endsWith('/agence/paiement') || chemin.endsWith('/agence/portail')) return json({ url: 'https://checkout.stripe.com/c/1' });
    if (chemin.endsWith('/agence/options')) { corps.push(req.postDataJSON()); return json({}); }
    if (chemin.endsWith('/agence/ouvrir')) { role = 'agence'; return json({ ouverte: true }); }
    if (chemin.endsWith('/agence/historique')) { lectures.push(new URL(req.url()).search); return json({ entries: HISTORIQUE, suite: null }); }
    if (chemin.endsWith('/offre/factures')) return json({ factures: [FACTURE], plusSurStripe: false });
    // Chaque lecture avance d'une vue ; la dernière reste.
    if (chemin.endsWith('/agence')) return json(vues.length > 1 ? vues.shift() : vues[0]);
    if (chemin.endsWith('/clients')) return json({ agence: { nom: 'Agence Paul', plafondFree: 20, suspendue: false, carteRequise: o.carteRequise ?? false }, clients: o.clients ?? [] });
    if (chemin.endsWith('/clients/marque')) return json({ proposee: null, validee: o.marque ?? null, domaine: null });
    if (chemin.endsWith('/agents/solde')) return json({ soldeMicroEur: o.solde ?? 0, illimite: false, consommationDuMoisMicroEur: 0, plafondAtteint: false, agence: null });
    if (chemin.endsWith('/offre')) {
      // L'espace d'une agence est en Free.
      return json({ offre: 'free', agence: role ? { role, suspendue: false } : null, fonctions: [], limites, usage: { envoisModelesMois: 0, contacts: 0, automations: 0, membres: 1 }, grille: GRILLE, prixPro: null, upgradeUrl: 'https://console.e2e.test/offre' });
    }
    if (chemin.endsWith('/me')) return json({ email: SESSION.email, name: 'Paul', role: 'admin' });
    return json({});
  });
  return { ecritures, lectures, corps };
}

test.describe('Ouvrir son agence', () => {
  test('🔴 gratuite : les prix de ses clients, un clic, et elle est chez ses clients, sans carte ni Stripe', async ({ page }) => {
    const { ecritures } = await monter(page, { carteRequise: true });
    await page.goto('/agence');
    await expect(page.getByTestId('agence-offre')).toContainText('gratuit');
    const lignes = page.getByTestId('agence-grille').getByRole('row');
    await expect(lignes.nth(2)).toHaveText(/Solo\s*15\s€\s*10\s€/);
    await expect(lignes.nth(3)).toHaveText(/Pro\s*49\s€\s*30\s€/);
    await page.getByTestId('agence-ouvrir').click();
    await page.waitForURL('**/clients');
    await expect(page.getByTestId('onglets-agence').getByRole('link')).toHaveText(['Clients', 'Ma marque', 'Facturation', 'Équipe']);
    expect(ecritures).toEqual(['POST /tenants/t-agence/agence/ouvrir']);
  });

  test('🔴 sa carte : rien à payer aujourd’hui, et le bouton mène chez Stripe', async ({ page }) => {
    const { ecritures } = await monter(page, { vues: [SANS_CARTE], role: 'agence' });
    await page.goto('/agence');
    await expect(page.getByTestId('agence-carte')).toContainText('Rien n’est débité aujourd’hui');
    await page.getByTestId('agence-payer').click();
    await page.waitForURL('https://checkout.stripe.com/**');
    expect(ecritures).toContain('POST /tenants/t-agence/agence/paiement');
  });

  test('🔴 au retour de Stripe, la page attend seule sa carte, sans jamais la redemander', async ({ page }) => {
    await monter(page, { vues: [SANS_CARTE, SANS_CARTE, OUVERTE], role: 'agence' });
    await page.goto('/agence?paiement=recu');
    await expect(page.getByTestId('agence-attente')).toBeVisible();
    await expect(page.getByTestId('agence-payer')).toHaveCount(0);
    await expect(page.getByTestId('agence-ouverte')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('agence-mois').getByRole('row').nth(1)).toHaveText(/Boutique Marie.*premier client.*Solo.*15\s€/);
    await expect(page.getByTestId('agence-total')).toContainText(/65\s€/);
    await expect(page.getByTestId('agence-clients')).toBeVisible();
  });

  test('🔴 le retour d’une recharge du Crédit IA ramène à la facturation de l’agence', async ({ page }) => {
    await monter(page, { vues: [OUVERTE], solde: 12_000_000, role: 'agence' });
    await page.goto('/parametres/credit?paiement=recu');
    await page.waitForURL('**/agence?credit=recu#credit');
    await expect(page.getByTestId('agence-total')).toContainText(/65\s€/);
    await expect(page.getByTestId('credit-recharger')).toBeVisible();
  });

  test('un espace qui ne peut pas devenir une agence lit pourquoi', async ({ page }) => {
    await monter(page, { vues: [{ ...NEUVE, refus: { error: 'Cet espace est celui du client d’une agence.', code: 'espace_marchand' } }] });
    await page.goto('/agence');
    await expect(page.getByTestId('agence-refus')).toContainText('client d’une agence');
    await expect(page.getByTestId('agence-ouvrir')).toHaveCount(0);
    await expect(page.getByTestId('agence-nouvel-espace')).toHaveCount(0);
  });

  test('🔴 un espace qui a déjà son numéro garde sa console, et mène à l’espace de l’agence', async ({ page }) => {
    await monter(page, { vues: [{ ...NEUVE, refus: { error: 'Cet espace a déjà son numéro WhatsApp ou sa formule.', code: 'espace_occupe' } }] });
    await page.goto('/agence');
    await expect(page.getByTestId('agence-refus')).toContainText('déjà son numéro');
    await expect(page.getByTestId('agence-ouvrir')).toHaveCount(0);
    await expect(page.getByTestId('agence-nouvel-espace')).toHaveAttribute('href', '/signup?offre=agence');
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
    await expect(page.getByTestId('agence-ouvrir')).toHaveCount(0);
  });
});

test.describe('La facturation de l’agence', () => {
  const telecharger = async (page: Page, bouton: string) => {
    const [fichier] = await Promise.all([page.waitForEvent('download'), page.getByTestId(bouton).click()]);
    const morceaux: Buffer[] = [];
    for await (const m of await fichier.createReadStream()) morceaux.push(m as Buffer);
    return Buffer.concat(morceaux).toString('utf8');
  };

  test('🔴 ce mois-ci : chaque client, son prix, la place déjà payée, et la règle du mois entamé', async ({ page }) => {
    await monter(page, { vues: [{ ...OUVERTE, clients: PAYES.slice(0, 2), abonnement: { ...ABONNEMENT, libreCentimes: 2_000 } }], role: 'agence' });
    await page.goto('/agence');
    await expect(page.getByTestId('agence-mois').getByRole('row')).toHaveCount(4);
    await expect(page.getByTestId('agence-place-libre')).toHaveText(/déjà payée.*20\s€/);
    await expect(page.getByTestId('agence-total')).toHaveText(/65\s€/);
    await expect(page.getByTestId('agence-regle')).toContainText('Tout mois entamé est dû');
    const csv = await telecharger(page, 'mois-csv');
    expect(csv).toContain('Café Zoé,Pro,2026-12-10,30.00');
    expect(csv).toContain('20.00');
  });

  test('🔴 la ligne de crédit d’un client se lit à part, une ligne arrêtée reste due jusqu’à la facture, au tableau comme au CSV', async ({ page }) => {
    const clients = [PAYES[0], { ...PAYES[1], ligne: true }];
    await monter(page, { vues: [{ ...OUVERTE, clients, abonnement: { ...ABONNEMENT, totalCentimes: 8_500, libreCentimes: 0, lignesFiniesCentimes: 2_000 } }], role: 'agence' });
    await page.goto('/agence');
    await expect(page.getByTestId('mois-ligne-t-zoe')).toHaveText(/Ligne de crédit, Café Zoé.*20\s€/);
    await expect(page.getByTestId('mois-ligne-t-marie')).toHaveCount(0);
    await expect(page.getByTestId('agence-lignes-finies')).toHaveText(/arrêtée.*20\s€/);
    await expect(page.getByTestId('agence-total')).toHaveText(/85\s€/);
    const csv = await telecharger(page, 'mois-csv');
    expect(csv).toContain('"Ligne de crédit, Café Zoé",Option,,20.00');
  });

  test('🔴 une option : son prix et la règle avant de confirmer, son montant dans le mois, puis sa fin quand elle est arrêtée', async ({ page }) => {
    const option = (o: object) => ({ option: 'support', centimes: 10_000, enVente: true, prise: false, payee: false, ...o });
    const vue = (o: object, totalCentimes = 16_500) => ({ ...OUVERTE, abonnement: { ...ABONNEMENT, totalCentimes }, options: [option(o)] });
    const { corps } = await monter(page, { vues: [vue({}, 6_500), vue({ prise: true, payee: true }), vue({ payee: true })], role: 'agence' });
    await page.goto('/agence');
    const geste = page.getByTestId('option-support-geste');
    const total = page.getByTestId('agence-total');
    await expect(page.getByTestId('option-support')).toContainText(/100\s€ HT par mois/);
    await expect(total).toHaveText(/^65\s€/);
    await geste.click();
    await expect(page.getByTestId('confirmation-message')).toContainText(/100\s€ HT par mois.*Tout mois entamé est dû/);
    await page.getByTestId('confirmation-non').click();
    expect(corps).toEqual([]);
    await geste.click();
    await page.getByTestId('confirmation-oui').click();
    await expect(total).toHaveText(/^165\s€/);
    await expect(page.getByTestId('mois-option-support')).toBeVisible();
    await expect(geste).toHaveText('Arrêter');
    await geste.click();
    await expect(page.getByTestId('confirmation-message')).toContainText('24 janv');
    await page.getByTestId('confirmation-oui').click();
    await expect(page.getByTestId('option-support-fin')).toContainText('24 janv');
    await expect(total).toHaveText(/^165\s€/);
    expect(corps).toEqual([{ option: 'support', prise: true }, { option: 'support', prise: false }]);
  });

  test('🔴 la première chose payante est débitée le jour même, et s’arrête sans rien payer tant qu’elle n’est pas facturée', async ({ page }) => {
    const option = (prise: boolean) => ({ option: 'support', centimes: 10_000, enVente: true, prise, payee: false });
    const vue = (prise: boolean) => ({ ...OUVERTE, clients: [], abonnement: { ...ABONNEMENT, premier: null, solo: 0, pro: 0, totalCentimes: prise ? 10_000 : 0, libreCentimes: 0 }, options: [option(prise)] });
    await monter(page, { vues: [vue(false), vue(true)], role: 'agence' });
    await page.goto('/agence');
    await page.getByTestId('option-support-geste').click();
    await expect(page.getByTestId('confirmation-message')).toContainText('débités dès aujourd’hui');
    await page.getByTestId('confirmation-oui').click();
    await expect(page.getByTestId('option-support-geste')).toHaveText('Arrêter');
    await page.getByTestId('option-support-geste').click();
    await expect(page.getByTestId('confirmation-message')).toContainText('sans rien payer');
  });

  test('🔴 ses factures : hors taxe et TTC dans le CSV, chacune avec son PDF', async ({ page }) => {
    await monter(page, { vues: [OUVERTE], role: 'agence' });
    await page.goto('/agence');
    await expect(page.getByTestId('offre-facture')).toHaveText(/Vos clients.*MM-0007.*18,00\s€.*Payée/);
    expect(await telecharger(page, 'offre-factures-csv')).toContain('2026-12-02,MM-0007,Vos clients,15.00,18.00,EUR,Payée,https://pay.stripe.com/invoice/1/pdf');
  });

  test('🔴 l’historique : une phrase par ligne, par client et par période, et l’export dit ce qui est à l’écran', async ({ page }) => {
    const { lectures } = await monter(page, { vues: [OUVERTE], role: 'agence' });
    await page.goto('/agence');
    const lignes = page.getByTestId('historique-lignes').getByRole('row');
    await expect(lignes).toHaveCount(5);
    await expect(lignes.nth(1)).toHaveText(/Client ajouté, en Pro.*Café Zoé.*paul@e2e\.test/);
    await expect(lignes.nth(3)).toHaveText(/Facture d’abonnement payée.*18\s€/);
    await page.getByTestId('historique-client').selectOption('t-marie');
    await expect(lignes).toHaveCount(2);
    const csv = await telecharger(page, 'historique-csv');
    expect(csv).toContain('Formule : Free → Solo,Boutique Marie,,paul@e2e.test');
    expect(csv).not.toContain('Café Zoé');
    await page.getByTestId('historique-du').fill('2026-12-01');
    await expect.poll(() => lectures.some((l) => l.includes('depuis=2026-'))).toBe(true);
  });
});

test.describe('Les cinq étapes de démarrage', () => {
  const faite = (page: Page, cle: string) => page.getByTestId(`demarrage-etape-${cle}`);

  test('🔴 une agence neuve commence par sa marque, un seul geste à la fois', async ({ page }) => {
    await monter(page, { role: 'agence', carteRequise: true });
    await page.goto('/clients');
    for (const cle of ['marque', 'client', 'carte', 'numero', 'credit']) await expect(faite(page, cle)).toHaveAttribute('data-faite', 'non');
    await expect(page.getByTestId('demarrage-client')).toHaveCount(0);
    await page.getByTestId('demarrage-marque').click();
    await page.waitForURL('**/clients/marque');
  });

  test('🔴 un client créé, sans carte : l’étape mène à la carte, et ni Solo, ni Pro, ni invitation d’ici là', async ({ page }) => {
    const { ecritures } = await monter(page, { role: 'agence', carteRequise: true, marque: { version: 'v1' }, clients: [{ ...MARIE, formule: 'base' }] });
    await page.goto('/clients');
    await page.getByTestId('clients-creer').click();
    for (const f of ['solo', 'pro']) await expect(page.getByTestId(`client-choix-${f}`)).toBeDisabled();
    await expect(page.getByTestId('sans-carte')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByTestId('client-gerer-t-marie').click();
    await page.getByTestId('client-inviter-t-marie').click();
    await expect(page.getByTestId('clients-invitation').getByTestId('sans-carte')).toBeVisible();
    await expect(page.getByTestId('invite-email')).toHaveCount(0);
    expect(ecritures).toEqual([]);
    await page.goto('/clients');
    await page.getByTestId('demarrage-carte').click();
    await page.waitForURL('**/agence');
  });

  test('un client sans numéro : l’étape suivante mène chez lui', async ({ page }) => {
    await monter(page, { role: 'agence', marque: { version: 'v1' }, clients: [MARIE] });
    await page.goto('/clients');
    await expect(faite(page, 'marque')).toHaveAttribute('data-faite', 'oui');
    await expect(faite(page, 'client')).toHaveAttribute('data-faite', 'oui');
    await expect(page.getByTestId('demarrage-numero')).toContainText('Boutique Marie');
  });

  test('🔴 tout fait, le bloc disparaît', async ({ page }) => {
    await monter(page, { role: 'agence', marque: { version: 'v1' }, solde: 5_000_000, clients: [{ ...MARIE, numero: { numero: '+33 6 00 00 00 01', etat: 'relie', statutMeta: 'CONNECTED' } }] });
    await page.goto('/clients');
    await expect(page.getByTestId('client-t-marie')).toBeVisible();
    await expect(page.getByTestId('demarrage-agence')).toHaveCount(0);
  });
});
