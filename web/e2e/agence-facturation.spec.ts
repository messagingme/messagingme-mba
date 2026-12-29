import { test, expect, type Locator, type Page } from './aide/test';

/**
 * L'OUVERTURE D'UNE AGENCE EN LIBRE-SERVICE (0380, gratuite depuis la 0384) : un clic, puis son crédit dans « Facturation » (0389), dont se
 * déduit chaque mois ce que coûtent ses clients, et les quatre étapes de démarrage. Les réponses sont celles de `src/http/agence.ts`.
 */
const SESSION = { token: 'jeton-agence', email: 'paul@e2e.test', role: 'admin', tenantId: 't-agence' };
const PRIX = { agence: 0, solo: 1_000, pro: 3_000, ligne: 2_000, premier: { solo: 1_500, pro: 4_900 } };
const NEUVE = { enVente: true, prix: PRIX, agence: null, compte: null, refus: null };
/** Le compte tel que le serveur le rend (`compteDeLAgence`) : une ligne par chose payée, chacune à sa date. */
const compteLigne = (o: object) => ({ objet: 'client', clientId: null, nom: null, formule: null, premier: false, centimes: 0, payeJusquAu: null, arretee: false, sansCredit: false, ...o });
const LIGNES = [
  compteLigne({ clientId: 't-marie', nom: 'Boutique Marie', formule: 'solo', premier: true, centimes: 1_500, payeJusquAu: '2027-01-10T10:00:00.000Z' }),
  compteLigne({ clientId: 't-zoe', nom: 'Café Zoé', formule: 'pro', centimes: 3_000, payeJusquAu: '2027-01-24T10:00:00.000Z' }),
  compteLigne({ clientId: 't-lea', nom: 'Léa Mode', formule: 'solo', centimes: 1_000, sansCredit: true }),
];
const COMPTE = { soldeCentimes: 5_250, totalCentimes: 5_500, lignes: LIGNES, manque: null };
const FACTURE = {
  id: 'in_1', numero: 'MM-0007', le: '2026-12-02T10:00:00.000Z', objet: 'recharge_credit_ia', libelle: null, totalCentimes: 7_800, totalHtCentimes: 6_500, devise: 'eur',
  statut: 'payee', urlPage: 'https://invoice.stripe.com/i/1', urlPdf: 'https://pay.stripe.com/invoice/1/pdf',
};
const ligne = (id: string, at: string, action: string, o: object = {}) => ({ id, at, action, client: null, detail: {}, microEur: null, par: null, ...o });
const MARIE_ICI = { id: 't-marie', nom: 'Boutique Marie' };
const HISTORIQUE = [
  ligne('h4', '2026-12-10T10:00:00.000Z', 'agence.client_cree', { client: { id: 't-zoe', nom: 'Café Zoé' }, detail: { formule: 'pro' }, par: 'paul@e2e.test' }),
  ligne('h3', '2026-12-10T10:01:00.000Z', 'agence.mois_debite', { client: MARIE_ICI, detail: { centimes: 1_500, objet: 'client', formule: 'solo', premier: true, jusquAu: '2027-01-10T10:00:00.000Z' } }),
  ligne('h2', '2026-12-10T10:00:00.000Z', 'agence.formule_changee', { client: MARIE_ICI, detail: { formuleAvant: 'base', formule: 'solo' }, par: 'paul@e2e.test' }),
  ligne('h1', '2026-12-02T10:00:00.000Z', 'credit.achat', { microEur: 65_000_000 }),
];
const cout = (client: object | null, famille: string, poste: string, microEur: number) => ({ client, famille, poste, microEur });
/** `coutsDeLAgence` : ce que chaque client a coûté sur la période. */
const COUTS = [
  cout({ id: 't-zoe', nom: 'Café Zoé' }, 'mois', 'pro', 30_000_000), cout({ id: 't-zoe', nom: 'Café Zoé' }, 'messages', 'messages', 90_000),
  cout(MARIE_ICI, 'ia', 'agent', 2_310_000), cout(MARIE_ICI, 'mois', 'solo', 15_000_000), cout(MARIE_ICI, 'ia', 'traduction', 4_000),
  cout(null, 'mois', 'support', 100_000_000),
];
const AGENCE = { nom: 'Agence Paul', suspendue: false };
const VIDE = { ...NEUVE, agence: AGENCE, compte: { soldeCentimes: 0, totalCentimes: 0, lignes: [], manque: null } };
const OUVERTE = { ...NEUVE, agence: AGENCE, compte: COMPTE };
/** Un mouvement de son crédit (`/agents/mouvements`). */
const mouvement = (id: string, raison: string, deltaMicroEur: number, o: object = {}) => ({ id, raison, deltaMicroEur, jour: null, at: new Date().toISOString(), ...o });
const limites = { utilisateurs: 3, admins: 1, contacts: 5000, envoisModelesMois: null, automations: null, suppressionsJour: 10, adressesWebhook: 1, journalWebhooksJours: 3, conservationJours: 90, commissionPct: 50, badge: false, numeroInclus: false };
const GRILLE = { free: { fonctions: [], limites }, solo: { fonctions: ['console'], limites }, pro: { fonctions: ['console'], limites }, entreprise: { fonctions: ['console'], limites } };
const MARIE = {
  id: 't-marie', code: 'mar1e2', nom: 'Boutique Marie', formule: 'solo', numero: null,
  ia: { mode: 'aucune', donneMicroEur: 0, resteMicroEur: 0, coutDuMoisMicroEur: 0 }, creditMessagesMicroEur: 0, utilisateurs: 1,
};

async function monter(page: Page, o: { vues?: unknown[]; clients?: unknown[]; marque?: unknown; solde?: number; role?: 'agence'; mouvements?: unknown[][]; refusOption?: object; sansCouts?: 404 | 500 } = {}) {
  let role = o.role;
  const ecritures: string[] = [];
  const lectures: string[] = [];
  const corps: unknown[] = [];
  const vues = [...(o.vues ?? [NEUVE])];
  const mouvements = [...(o.mouvements ?? [[]])];
  await page.addInitScript((s) => { window.localStorage.setItem('mba.session', JSON.stringify(s)); }, SESSION);
  await page.route('https://checkout.stripe.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Stripe</h1>' }));
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname.replace('/api/backend', '');
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (req.method() !== 'GET') ecritures.push(`${req.method()} ${chemin}`);
    if (chemin.endsWith('/credit/paiement')) { corps.push(req.postDataJSON()); return json({ url: 'https://checkout.stripe.com/c/1' }); }
    if (chemin.endsWith('/agence/options')) { corps.push(req.postDataJSON()); return o.refusOption ? json(o.refusOption, 409) : json({}); }
    if (chemin.endsWith('/agents/mouvements')) return json({ mouvements: mouvements.length > 1 ? mouvements.shift() : mouvements[0], serie: [] });
    if (chemin.endsWith('/agence/ouvrir')) { role = 'agence'; return json({ ouverte: true }); }
    if (chemin.endsWith('/agence/historique')) { lectures.push(new URL(req.url()).search); return json({ entries: HISTORIQUE, suite: null }); }
    if (chemin.endsWith('/agence/couts')) { lectures.push(`couts${new URL(req.url()).search}`); return o.sansCouts ? json({ error: 'panne' }, o.sansCouts) : json({ couts: COUTS }); }
    if (chemin.endsWith('/offre/factures')) return json({ factures: [FACTURE], plusSurStripe: false });
    // Chaque lecture avance d'une vue ; la dernière reste.
    if (chemin.endsWith('/agence')) return json(vues.length > 1 ? vues.shift() : vues[0]);
    if (chemin.endsWith('/clients')) return json({ agence: { nom: 'Agence Paul', plafondFree: 20, suspendue: false }, clients: o.clients ?? [] });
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
  test('🔴 gratuite : les prix de ses clients, ce qu’il faut charger, un clic, et elle est chez ses clients', async ({ page }) => {
    const { ecritures } = await monter(page);
    await page.goto('/agence');
    await expect(page.getByTestId('agence-offre')).toContainText('gratuit');
    await expect(page.getByTestId('agence-offre')).toContainText(/15\s€ suffisent pour démarrer le premier en Solo, et jusqu’à 20 clients sont gratuits en Free/);
    const lignes = page.getByTestId('agence-grille').getByRole('row');
    await expect(lignes.nth(2)).toHaveText(/Solo\s*15\s€\s*10\s€/);
    await expect(lignes.nth(3)).toHaveText(/Pro\s*49\s€\s*30\s€/);
    await page.getByTestId('agence-ouvrir').click();
    await page.waitForURL('**/clients');
    await expect(page.getByTestId('onglets-agence').getByRole('link')).toHaveText(['Clients', 'Ma marque', 'Facturation', 'Équipe']);
    expect(ecritures).toEqual(['POST /tenants/t-agence/agence/ouvrir']);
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

  test('🔴 elle charge le montant qu’elle veut : 15 € pour démarrer, 10 € ensuite, rien en Free ; hors des tranches, le bouton attend', async ({ page }) => {
    const { corps } = await monter(page, { vues: [VIDE], role: 'agence' });
    await page.goto('/agence');
    await expect(page.getByTestId('agence-solde')).toHaveText(/^0\s€$/);
    await expect(page.getByTestId('agence-credit-regle')).toContainText(/premier client en Solo coûte 15\s€ par mois, les suivants 10\s€.*rien si tous vos clients sont en Free/);
    const [montant, recharger] = [page.getByTestId('agence-montant'), page.getByTestId('agence-recharger')];
    await expect(recharger).toBeDisabled();
    for (const faux of ['12', '0', '7,5', '5005']) {
      await montant.fill(faux);
      await expect(page.getByTestId('agence-montant-refus')).toBeVisible();
      await expect(recharger).toBeDisabled();
    }
    await page.getByTestId('agence-montant-50').click();
    await expect(montant).toHaveValue('50');
    await montant.fill('65');
    await recharger.click();
    await page.waitForURL('https://checkout.stripe.com/**');
    expect(corps).toEqual([{ euros: 65 }]);
  });

  test('🔴 de retour de Stripe, la page attend seule le crédit, puis le débit qui rend sa formule au client', async ({ page }) => {
    const servie = { ...COMPTE, soldeCentimes: 4_250, lignes: LIGNES.map((l) => ({ ...l, sansCredit: false, payeJusquAu: '2027-01-25T10:00:00.000Z' })) };
    await monter(page, { vues: [OUVERTE, OUVERTE, { ...OUVERTE, compte: servie }], mouvements: [[], [mouvement('m1', 'achat', 65_000_000)]], role: 'agence' });
    await page.goto('/agence?paiement=recu');
    await expect(page.getByTestId('agence-attente')).toBeVisible();
    await expect(page.getByTestId('agence-toute-free')).toContainText('Léa Mode');
    await expect(page.getByTestId('agence-recharge-recue')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('agence-attente')).toHaveCount(0);
    await expect(page.getByTestId('agence-solde')).toHaveText(/42,50\s€/, { timeout: 15_000 });
    await expect(page.getByTestId('agence-toute-free')).toHaveCount(0);
  });

  test('un paiement abandonné se dit ; l’ancien retour du crédit ramène à cette page', async ({ page }) => {
    await monter(page, { vues: [OUVERTE], role: 'agence' });
    await page.goto('/parametres/credit?paiement=abandon');
    await page.waitForURL('**/agence?paiement=abandon#credit');
    await expect(page.getByTestId('agence-abandon')).toContainText('rien n’a été débité');
  });

  test('🔴 un crédit trop court dit combien il manque et pour quel jour, avant la coupure', async ({ page }) => {
    await monter(page, { vues: [{ ...OUVERTE, compte: { ...COMPTE, manque: { le: '2027-01-24T10:00:00.000Z', centimes: 3_050 } } }], role: 'agence' });
    await page.goto('/agence');
    await expect(page.getByTestId('agence-manque')).toContainText(/Il manque 30,50\s€.*24 janv.*passent en Free/);
  });

  test('🔴 chaque client, son prix et SA date ; un client arrêté reste écrit, à 0 €, jusqu’au bout de son mois', async ({ page }) => {
    const lignes = [...LIGNES, compteLigne({ objet: 'ligne', clientId: 't-zoe', nom: 'Café Zoé', centimes: 2_000, payeJusquAu: '2027-01-24T10:00:00.000Z' }),
      compteLigne({ clientId: 't-ex', formule: 'pro', payeJusquAu: '2027-01-15T10:00:00.000Z', arretee: true })];
    await monter(page, { vues: [{ ...OUVERTE, compte: { ...COMPTE, lignes, totalCentimes: 7_500 } }], role: 'agence' });
    await page.goto('/agence');
    await expect(page.getByTestId('agence-solde')).toHaveText(/52,50\s€/);
    await expect(page.getByTestId('agence-mois').getByRole('row')).toHaveCount(6);
    await expect(page.getByTestId('compte-client-t-marie')).toHaveText(/Boutique Marie.*premier client.*Solo.*10 janv.*15\s€/);
    await expect(page.getByTestId('compte-client-t-zoe')).toHaveText(/Café Zoé.*Pro.*24 janv.*30\s€/);
    await expect(page.getByTestId('compte-client-t-lea')).toContainText('Crédit insuffisant');
    await expect(page.getByTestId('compte-ligne-t-zoe')).toHaveText(/Café Zoé.*Ligne de crédit.*20\s€/);
    await expect(page.getByTestId('compte-client-t-ex')).toHaveText(/Ancien client.*Pro.*S’arrête le 15 janv.*0\s€/);
    await expect(page.getByTestId('agence-total')).toHaveText(/75\s€/);
    await expect(page.getByTestId('agence-regle')).toContainText('Tout mois entamé est dû');
    const csv = await telecharger(page, 'mois-csv');
    expect(csv).toMatch(/Café Zoé,Pro,"?24 janv[^,]*,30\.00/);
    expect(csv).toMatch(/Ancien client,Pro,"?S’arrête le 15 janv[^,]*,0\.00/);
  });

  test('🔴 une option : son prix et la règle avant de confirmer, puis sa fin quand elle est arrêtée', async ({ page }) => {
    const FIN = '2027-01-24T10:00:00.000Z';
    const vue = (o: object) => ({ ...OUVERTE, options: [{ option: 'support', centimes: 10_000, prise: false, payee: false, payeJusquAu: null, ...o }] });
    const { corps, lectures } = await monter(page, { role: 'agence', vues: [vue({}), vue({ prise: true, payee: true, payeJusquAu: FIN }), vue({ payee: true, payeJusquAu: FIN })] });
    await page.goto('/agence');
    const geste = page.getByTestId('option-support-geste');
    await expect(page.getByTestId('option-support')).toContainText(/100\s€ HT par mois/);
    await geste.click();
    await expect(page.getByTestId('confirmation-message')).toContainText(/100\s€ HT débités de votre crédit dès maintenant.*Tout mois entamé est dû/);
    await page.getByTestId('confirmation-non').click();
    expect(corps).toEqual([]);
    await geste.click();
    await page.getByTestId('confirmation-oui').click();
    await expect(geste).toHaveText('Arrêter');
    await geste.click();
    await expect(page.getByTestId('confirmation-message')).toContainText('24 janv');
    await page.getByTestId('confirmation-oui').click();
    await expect(page.getByTestId('option-support-fin')).toContainText('24 janv');
    // Prise, puis arrêtée : les coûts et l'historique se relisent à chaque fois, sans recharger la page.
    await expect.poll(() => lectures.filter((l) => l.startsWith('couts')).length).toBe(3);
    expect(corps).toEqual([{ option: 'support', prise: true }, { option: 'support', prise: false }]);
  });

  test('🔴 une option refusée faute de crédit dit combien il manque', async ({ page }) => {
    const option = { option: 'widget', centimes: 900, prise: false, payee: false, payeJusquAu: null };
    await monter(page, { vues: [{ ...VIDE, options: [option] }], role: 'agence', refusOption: { error: 'Il manque 9 €.', code: 'credit_insuffisant', manque_centimes: 900 } });
    await page.goto('/agence');
    await page.getByTestId('option-widget-geste').click();
    await page.getByTestId('confirmation-oui').click();
    await expect(page.getByTestId('options-erreur')).toContainText(/Il manque 9\s€ de crédit/);
  });

  test('🔴 suspendue par nous : plus de recharge ni d’option, son compte, ses factures et son historique restent', async ({ page }) => {
    await monter(page, { vues: [{ ...OUVERTE, agence: { ...AGENCE, suspendue: true }, options: [{ option: 'support', centimes: 10_000, prise: false, payee: false, payeJusquAu: null }] }], role: 'agence' });
    await page.goto('/agence');
    await expect(page.getByTestId('agence-suspendue')).toBeVisible();
    for (const absent of ['agence-credit', 'agence-options']) await expect(page.getByTestId(absent)).toHaveCount(0);
    for (const la of ['agence-compte', 'offre-factures', 'agence-historique']) await expect(page.getByTestId(la)).toBeVisible();
  });

  test('🔴 ses factures : hors taxe et TTC dans le CSV, chaque facture avec son PDF', async ({ page }) => {
    await monter(page, { vues: [OUVERTE], role: 'agence' });
    await page.goto('/agence');
    await expect(page.getByTestId('offre-facture')).toHaveText(/Recharge de votre crédit.*MM-0007.*78,00\s€.*Payée/);
    expect(await telecharger(page, 'offre-factures-csv')).toContain('2026-12-02,MM-0007,Recharge de votre crédit,65.00,78.00,EUR,Payée,https://pay.stripe.com/invoice/1/pdf');
  });

  test('🔴 ses coûts : chaque client, ses mois et son IA, les totaux ; un mot garde ce qu’il nomme, et le CSV dit ce qui est à l’écran', async ({ page }) => {
    await monter(page, { vues: [OUVERTE], role: 'agence' });
    await page.goto('/agence');
    const [marie, zoe, elle] = ['t-marie', 't-zoe', 'agence'].map((c) => page.getByTestId(`couts-client-${c}`)) as [Locator, Locator, Locator];
    await expect(marie.getByRole('row')).toHaveText([/Boutique Marie\s*Formule Solo\s*15\s€/, /Agents IA\s*2,31\s€/, /Traduction des conversations \(IA\)\s*< 0,01\s€/, /Total\s*17,31\s€/]);
    await expect(zoe).toHaveText(/Café Zoé\s*Formule Pro\s*30\s€\s*Messages WhatsApp \(ligne de crédit\)\s*0,09\s€/);
    await expect(elle).toHaveText(/Votre agence\s*Support prioritaire\s*100\s€/);
    // Une date dans une phrase s'écrit en entier, même celle d'aujourd'hui.
    await expect(page.getByTestId('couts-recherche')).toHaveText(/^Du 1 \S+ \d{4} au \d+ \S+ \d{4}$/);
    await expect(page.getByTestId('couts-mois')).toHaveText(/^145\s€$/);
    await expect(page.getByTestId('couts-ia')).toHaveText(/^2,31\s€$/);
    await expect(page.getByTestId('couts-messages')).toHaveText(/^0,09\s€$/);
    await expect(page.getByTestId('couts-total')).toHaveText(/^147,40\s€$/);
    const mot = page.getByTestId('couts-mot');
    await mot.fill('ia');
    await expect(marie.getByRole('row')).toHaveCount(3);
    for (const autre of [zoe, elle, page.getByTestId('couts-messages')]) await expect(autre).toHaveCount(0);
    await expect(page.getByTestId('couts-total')).toHaveText(/^2,31\s€$/);
    const csv = await telecharger(page, 'couts-csv');
    expect(csv).toContain('Boutique Marie,Agents IA,2.31');
    expect(csv).toContain('Boutique Marie,Traduction des conversations (IA),0.004');
    expect(csv).not.toContain('Solo');
    await mot.fill('cafe zoe');
    await expect(zoe).toBeVisible();
    await expect(marie).toHaveCount(0);
    await mot.fill('rien de tel');
    await expect(page.getByTestId('couts-vide')).toContainText('« rien de tel »');
    await expect(page.getByTestId('couts-csv')).toBeDisabled();
    await expect(page.getByTestId('historique-vide')).toContainText('ne correspond');
  });

  test('🔴 l’historique : une phrase par ligne, la période et le mot des coûts, et l’export dit ce qui est à l’écran', async ({ page }) => {
    const { lectures } = await monter(page, { vues: [OUVERTE], role: 'agence' });
    await page.goto('/agence');
    const lignes = page.getByTestId('historique-lignes').getByRole('row');
    await expect(lignes).toHaveCount(5);
    await expect(lignes.nth(1)).toHaveText(/Client ajouté, en Pro.*Café Zoé.*paul@e2e\.test/);
    await expect(lignes.nth(2)).toHaveText(/Solo : un mois débité, payé jusqu’au 10 janv.*Boutique Marie.*-15\s€/);
    await expect(lignes.nth(4)).toHaveText(/Crédit rechargé : 65\s€/);
    // Ouverte sur le mois en cours, pour les coûts comme pour l'historique.
    await expect(page.getByTestId('couts-periode-mois')).toHaveAttribute('aria-pressed', 'true');
    expect(lectures.filter((l) => /depuis=.*jusqua=/.test(l)).map((l) => l.startsWith('couts')).sort()).toEqual([false, true]);
    await page.getByTestId('couts-mot').fill('Boutique Marie');
    await expect(lignes).toHaveCount(3);
    const csv = await telecharger(page, 'historique-csv');
    expect(csv).toContain('Formule : Free → Solo,Boutique Marie,,paul@e2e.test');
    expect(csv).not.toContain('Café Zoé');
    await page.getByTestId('couts-periode-tout').click();
    await expect.poll(() => lectures.slice(-2).sort()).toEqual(['?', 'couts?'].map((l) => l.replace('?', '')).sort());
    await page.getByTestId('couts-du').fill('2026-12-05');
    await expect.poll(() => lectures.at(-1)).toMatch(/depuis=2026-12-0[45]T/);
    await page.getByTestId('couts-au').fill('2026-12-01');
    await expect(page.getByTestId('couts-erreur')).toContainText('Période illisible');
    await expect(page.getByTestId('agence-historique')).toHaveCount(0);
  });

  for (const statut of [404, 500] as const) {
    test(`des coûts illisibles (${statut}) laissent l’historique`, async ({ page }) => {
      await monter(page, { vues: [OUVERTE], role: 'agence', sansCouts: statut });
      await page.goto('/agence');
      await expect(page.getByTestId('historique-lignes').getByRole('row')).toHaveCount(5);
      for (const absent of ['couts-lignes', 'couts-vide']) await expect(page.getByTestId(absent)).toHaveCount(0);
      await expect(page.getByTestId('couts-erreur')).toHaveCount(statut === 500 ? 1 : 0);
    });
  }
});

test.describe('Les quatre étapes de démarrage', () => {
  const faite = (page: Page, cle: string) => page.getByTestId(`demarrage-etape-${cle}`);

  test('🔴 une agence neuve commence par sa marque, un seul geste à la fois', async ({ page }) => {
    await monter(page, { role: 'agence' });
    await page.goto('/clients');
    for (const cle of ['marque', 'credit', 'client', 'numero']) await expect(faite(page, cle)).toHaveAttribute('data-faite', 'non');
    await expect(page.getByTestId('demarrage-client')).toHaveCount(0);
    await expect(page.getByTestId('demarrage-film')).toHaveAttribute('href', /\/aide\/lancer-mon-agence\/$/);
    await expect(page.getByTestId('demarrage-guide-marque')).toHaveAttribute('href', /\/aide\/lancer-mon-agence\/#etape-2$/);
    await expect(page.getByTestId('demarrage-guide-credit')).toHaveCount(0);
    await page.getByTestId('demarrage-marque').click();
    await page.waitForURL('**/clients/marque');
  });

  test('🔴 son crédit ensuite, à 15 € pour un premier client en Solo ; créer un client en Free ne l’attend pas', async ({ page }) => {
    await monter(page, { role: 'agence', marque: { version: 'v1' } });
    await page.goto('/clients');
    await expect(faite(page, 'credit')).toContainText(/il faut 15\s€ pour démarrer votre premier client en Solo.*Rien à charger si tous vos clients sont en Free/);
    await page.getByTestId('demarrage-client').click();
    await expect(page.getByTestId('client-choix-solo')).toBeEnabled();
    await page.keyboard.press('Escape');
    await page.getByTestId('demarrage-credit').click();
    await page.waitForURL('**/agence#credit');
  });

  test('un client sans numéro : l’étape suivante mène chez lui', async ({ page }) => {
    await monter(page, { role: 'agence', marque: { version: 'v1' }, solde: 15_000_000, clients: [MARIE] });
    await page.goto('/clients');
    for (const cle of ['marque', 'credit', 'client']) await expect(faite(page, cle)).toHaveAttribute('data-faite', 'oui');
    await expect(page.getByTestId('demarrage-numero')).toContainText('Boutique Marie');
  });

  test('🔴 tout fait, le bloc disparaît, même quand le crédit est passé dans le premier mois ou qu’un client en Free n’en demande pas', async ({ page }) => {
    await monter(page, { role: 'agence', marque: { version: 'v1' }, solde: 0, clients: [{ ...MARIE, numero: { numero: '+33 6 00 00 00 01', etat: 'relie', statutMeta: 'CONNECTED' } }] });
    await page.goto('/clients');
    await expect(page.getByTestId('client-t-marie')).toBeVisible();
    await expect(page.getByTestId('demarrage-agence')).toHaveCount(0);
  });
});
