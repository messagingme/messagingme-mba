import { test, expect, type Page } from './aide/test';

/**
 * LE SOLO SUR LA PAGE OFFRE (spec du 2026-12-16, lot 2). Rien ne s'affiche tant que le Solo n'est pas en vente (ni
 * `prixSolo` ni sa colonne) ; en vente, une Free le paie sur la page de Stripe, un Solo monte au Pro (confirmé), un Pro
 * programme sa descente (confirmée), et la carte de l'abonnement dit la descente et l'annule par « Garder le Pro ».
 */
const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };
const PRO = ['inbox', 'scenarios', 'statistiques', 'email', 'console', 'assistants'];
const limites = (o: 'free' | 'solo' | 'pro') => ({
  utilisateurs: o === 'pro' ? 3 : 1, admins: o === 'pro' ? null : 1, contacts: o === 'free' ? 100 : o === 'solo' ? 250 : 1000,
  envoisModelesMois: o === 'pro' ? null : 1000, automations: o === 'pro' ? null : 10, suppressionsJour: o === 'pro' ? null : 10,
  adressesWebhook: o === 'pro' ? 5 : 1, journalWebhooksJours: o === 'pro' ? 30 : 3, conservationJours: o === 'pro' ? 60 : 30,
  badge: o === 'free', numeroInclus: o === 'pro', stockageOctets: o === 'free' ? 0 : o === 'solo' ? 25 * 1024 * 1024 : 100 * 1024 * 1024,
});
const GRILLE_EN_VENTE = {
  free: { fonctions: [], limites: limites('free') }, solo: { fonctions: PRO, limites: limites('solo') },
  pro: { fonctions: PRO, limites: limites('pro') }, entreprise: { fonctions: PRO, limites: limites('pro') },
};
const { solo: _solo, ...GRILLE_SANS_SOLO } = GRILLE_EN_VENTE;
const PRIX_SOLO = { moisCentimes: 1500, anCentimes: 15000 };
const FIN = '2027-01-16T10:00:00.000Z';
const abonnement = (formule: 'pro' | 'solo', descenteSolo = false) => ({
  statut: descenteSolo ? 'resiliation_programmee' : 'actif', formule, descenteSolo, periodicite: 'mois', debutLe: '2026-12-01T10:00:00.000Z',
  prochaineEcheanceLe: descenteSolo ? null : FIN, finPrevueLe: descenteSolo ? FIN : null, essaiFinLe: null, finiLe: null, finRaison: null,
});
const vue = (o: 'free' | 'solo' | 'pro', enVente = true, abo: unknown = null) => ({
  offre: o, fonctions: o === 'free' ? [] : PRO, limites: limites(o),
  usage: { envoisModelesMois: o === 'pro' ? null : 12, contacts: 40, automations: 1, membres: 1 },
  grille: enVente ? GRILLE_EN_VENTE : GRILLE_SANS_SOLO, prixPro: { moisCentimes: 4900, anCentimes: 49000 },
  prixSolo: enVente ? PRIX_SOLO : null, upgradeUrl: 'https://console.e2e.test/offre', abonnement: abo,
});
const CHECKOUT = 'https://checkout.stripe.com/c/pay/cs_e2e_solo';

async function monter(page: Page, offre: unknown) {
  const paiements: unknown[] = [];
  const resiliations: unknown[] = [];
  await page.route(/^https:\/\/(checkout|billing)\.stripe\.com\//, (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Stripe</h1>' }));
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname;
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (req.method() === 'POST' && chemin.endsWith('/offre/paiement')) {
      const corps = req.postDataJSON() as { formule?: string };
      paiements.push(corps);
      if (corps.formule === 'solo' && (offre as { offre: string }).offre === 'pro') return json({ url: 'https://console.e2e.test/offre?descente=programmee', portail: false, descenteLe: FIN });
      if ((offre as { offre: string }).offre === 'solo') return json({ url: 'https://console.e2e.test/offre?pro=recu', portail: false, montee: { enAttente: false } });
      return json({ url: CHECKOUT, portail: false });
    }
    if (chemin.endsWith('/offre/resiliation')) {
      resiliations.push(req.postDataJSON());
      return json({ finPrevueLe: null });
    }
    if (chemin.endsWith('/offre')) return json(offre);
    if (chemin.endsWith('/me')) return json({ email: 'admin@e2e.test', name: 'Jean Test', role: 'admin' });
    return json({});
  });
  return { paiements, resiliations };
}

const capture = (page: Page, nom: string) => page.screenshot({ path: `test-results/offre-solo-${nom}.png`, fullPage: true });

test('🔴 pas en vente : une Free ne voit rien du Solo (la page d’aujourd’hui)', async ({ page }) => {
  await monter(page, vue('free', false));
  await page.goto('/offre');
  await expect(page.getByTestId('offre-actuelle')).toHaveText('Free');
  await expect(page.getByTestId('offre-solo')).toHaveCount(0);
  await expect(page.getByTestId('offre-payer-mois')).toBeVisible();
});

test('🔴 en vente : une Free paie le Solo sur la page de Stripe, au mois', async ({ page }) => {
  const m = await monter(page, vue('free'));
  await page.goto('/offre');
  await expect(page.getByTestId('offre-solo')).toContainText('jusqu’à 250 contacts');
  await capture(page, 'free');
  await page.getByTestId('offre-solo-mois').click();
  await expect(page).toHaveURL(CHECKOUT);
  expect(m.paiements).toEqual([{ periodicite: 'mois', formule: 'solo' }]);
});

test('🔴 un Solo monte au Pro, confirmé : le corps ne porte que la périodicité (formule Pro par défaut)', async ({ page }) => {
  const m = await monter(page, vue('solo', true, abonnement('solo')));
  await page.goto('/offre');
  await expect(page.getByTestId('offre-actuelle')).toHaveText('Solo');
  // La carte de l'abonnement nomme le Solo et son prix (la grille, le tarif de Stripe étant illisible ici), jamais le Pro.
  await expect(page.getByTestId('offre-abonnement-pro')).toContainText('Votre abonnement Solo');
  await expect(page.getByTestId('offre-abonnement-formule')).toContainText('15 € HT par mois');
  await capture(page, 'solo');
  await page.getByTestId('offre-solo-passer-pro').click();
  await page.getByRole('button', { name: 'Passer en Pro', exact: true }).click();
  await expect(page.getByTestId('offre-solo-montee')).toContainText('C’est fait');
  expect(m.paiements).toEqual([{ periodicite: 'mois' }]);
});

test('🔴 un Solo résilié qui passe en Pro : la confirmation dit que sa résiliation est annulée ; un Solo qui court, non', async ({ page }) => {
  await monter(page, vue('solo', true, { ...abonnement('solo'), statut: 'resiliation_programmee', prochaineEcheanceLe: null, finPrevueLe: FIN }));
  await page.goto('/offre');
  await page.getByTestId('offre-solo-passer-pro').click();
  await expect(page.getByRole('dialog')).toContainText('Votre résiliation programmée est annulée : l’abonnement continue.');
  const p2 = await page.context().newPage();
  await monter(p2, vue('solo', true, abonnement('solo')));
  await p2.goto('/offre');
  await p2.getByTestId('offre-solo-passer-pro').click();
  await expect(p2.getByRole('dialog')).toContainText('facturée au prorata');
  await expect(p2.getByRole('dialog')).not.toContainText('résiliation');
});

test('🔴 un Pro programme sa descente, confirmée ; la carte dit la descente, et « Garder le Pro » l’annule', async ({ page }) => {
  const m = await monter(page, vue('pro', true, abonnement('pro')));
  await page.goto('/offre');
  await expect(page.getByTestId('offre-solo-descente')).toBeVisible();
  await capture(page, 'pro');
  await page.getByTestId('offre-solo-passer-solo').click();
  await expect(page.getByRole('dialog')).toContainText('un seul utilisateur');
  await page.getByRole('dialog').getByRole('button', { name: 'Passer en Solo à l’échéance' }).click();
  await expect.poll(() => m.paiements).toEqual([{ periodicite: 'mois', formule: 'solo' }]);

  const p2 = await page.context().newPage();
  const m2 = await monter(p2, vue('pro', true, abonnement('pro', true)));
  await p2.goto('/offre');
  // La carte de l'abonnement dit la descente (pas un retour en Free), et son seul bouton garde le Pro.
  await expect(p2.getByTestId('offre-abonnement-resilie')).toContainText('puis votre espace passe en formule Solo, sur la même carte');
  await expect(p2.getByTestId('offre-abonnement-resilie')).not.toContainText('Free');
  await expect(p2.getByTestId('offre-solo-descente')).toHaveCount(0);
  await capture(p2, 'descente');
  await p2.getByTestId('offre-reprendre').click();
  await expect.poll(() => m2.resiliations).toEqual([{ resilier: false }]);
});

test('🔴 un Pro ANNUEL qui descend lit le prix annuel du Solo : le Solo créé à l’échéance garde la période du Pro', async ({ page }) => {
  const m = await monter(page, vue('pro', true, { ...abonnement('pro'), periodicite: 'an' }));
  await page.goto('/offre');
  await expect(page.getByTestId('offre-solo-passer-solo')).toHaveText('Passer en Solo à l’échéance (150 € HT par an)');
  await page.getByTestId('offre-solo-passer-solo').click();
  await expect(page.getByRole('dialog')).toContainText('à 150 € HT par an, sur la même carte');
  await expect(page.getByRole('dialog')).not.toContainText('par mois');
  await page.getByRole('dialog').getByRole('button', { name: 'Passer en Solo à l’échéance' }).click();
  await expect.poll(() => m.paiements).toEqual([{ periodicite: 'an', formule: 'solo' }]);
});

test('🔴 un Solo voit la carte de son numéro fourni payé à part (le Solo ne l’inclut pas)', async ({ page }) => {
  await monter(page, vue('solo', true, abonnement('solo')));
  // Posée APRÈS `monter` : Playwright essaie la dernière route enregistrée d'abord, avant l'attrape-tout.
  await page.route('**/api/backend/tenants/*/abonnement-numero', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ etat: 'actif', finPrevueLe: null, coupureLe: null, liberationLe: null, fini: false }),
  }));
  await page.goto('/offre');
  await expect(page.getByTestId('offre-actuelle')).toHaveText('Solo');
  await expect(page.getByTestId('offre-numero-fourni')).toBeVisible();
});
