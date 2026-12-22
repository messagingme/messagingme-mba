import { test, expect } from './aide/test';

/**
 * LE MODE SIMPLE DE L'AGENT IA (plan `docs/superpowers/plans/2026-12-21-agent-ia-mode-simple.md`, tâche 7) : l'écran de
 * choix, les trois questions, et ce que la console envoie à la fin. L'API est simulée ; l'essai réel du plan reste dû.
 */
const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };
const FICHE_VIDE = { nom: '', objectif: '', ton: '', personnalite: '', reglesTransfert: '', sorties: [] };
const AGENT = {
  id: 'ag1', label: 'Assistant Boutique Lumière', status: 'draft',
  mentionIa: 'Vous échangez avec un assistant automatique.', modele: 'anthropic/claude-haiku-4.5',
  maxTours: 8, maxAppelsOutils: 12, budgetMicroEur: 30000, inactiviteMinutes: 30,
  contactInconnu: 'lecture_seule', transfertMode: null, contenu: FICHE_VIDE, ficheVersion: 1,
};
const FIN_ATTENDUE = 'Votre agent est prêt et actif. Il répondra à vos clients dès que vous l’aurez placé dans un scénario ou désigné comme répondeur.';

interface Options { creationRefusee?: boolean; sansFiche?: boolean; apiAncienne?: boolean; reglagesEnPanne?: boolean }

async function monter(page: import('@playwright/test').Page, o: Options = {}) {
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  const cap = { terminer: [] as unknown[], imports: 0 };
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (req.method() === 'POST' && /\/agents\/simple$/.test(url)) {
      if (o.apiAncienne) return json({ error: 'Not Found' }, 404);
      if (o.creationRefusee) {
        return json({ error: 'crédit insuffisant pour créer un agent : il en faut au moins l’équivalent de 1 $. Rechargez le crédit des agents IA, puis réessayez.' }, 422);
      }
      return json({ agent: AGENT, boutique: { plateforme: 'shopify', adresse: 'https://lumiere.example' }, champsHubspot: ['Statut client'] }, 201);
    }
    if (req.method() === 'POST' && /\/knowledge\/apercu$/.test(url)) {
      return json({ url: 'https://lumiere.example/', portee: 'site', plafondAtteint: false, pages: [{ url: 'https://lumiere.example/', fiches: 3, caracteres: 900 }], ecartees: [] });
    }
    if (req.method() === 'POST' && /\/knowledge\/import$/.test(url)) {
      cap.imports++;
      return json({ url: 'https://lumiere.example/', retirees: 0, ecrites: 3, plafond: 200 });
    }
    if (/\/agents\/ag1\/knowledge$/.test(url)) {
      const vide = o.sansFiche === true || cap.imports === 0;
      return json({ fiches: vide ? [] : [{ id: 'f1', titre: 'Livraison', corps: 'c', source: { type: 'page', url: 'https://lumiere.example/' }, sourceUrl: null, derniereLectureAt: null, updatedAt: '2026-12-21T00:00:00Z' }] });
    }
    if (req.method() === 'POST' && /\/agents\/ag1\/simple\/terminer$/.test(url)) {
      cap.terminer.push(req.postDataJSON());
      return json({ agent: { ...AGENT, status: 'active' } });
    }
    if (/\/settings$/.test(url)) {
      if (o.reglagesEnPanne) return json({ error: 'panne' }, 500);
      return json({ timezone: 'Europe/Paris', businessHours: { 1: { closed: false, open: '09:00', close: '18:00' } } });
    }
    if (/\/agents\/modeles$/.test(url)) return json({ modeles: [], parDefaut: 'zai/glm-4.7-flash' });
    if (/\/agents(\?|$)/.test(url)) return json({ agents: [] });
    if (url.endsWith('/me')) return json({ email: 'admin@e2e.test', name: 'Jean Test', role: 'admin' });
    return json({});
  });
  return cap;
}

test.describe('Agents IA : le mode Simple', () => {
  test('🔴 de l’écran de choix au message de fin, et ce que la console envoie', async ({ page }) => {
    const cap = await monter(page);
    await page.goto('/agents');
    await expect(page.getByTestId('agent-choix')).toBeVisible();
    // « Toutes les options » garde le parcours d'avant.
    await expect(page.getByTestId('agent-creer')).toBeVisible();
    await page.getByTestId('agent-simple-commencer').click();

    // Question 1 : le site de la boutique, coché d'office.
    await expect(page.getByTestId('simple-boutique')).toBeChecked();
    await expect(page.getByText('https://lumiere.example')).toBeVisible();
    await page.getByTestId('simple-continuer').click();

    // Question 2 : les cartes de ce que l'agent lira, dont le lien de suivi d'une boutique Shopify.
    await expect(page.getByTestId('simple-cartes-donnees')).toBeVisible();
    await expect(page.getByText('Le lien de suivi de son colis')).toBeVisible();
    await expect(page.getByText('Statut client')).toBeVisible();
    await page.getByTestId('simple-donnees-oui').click();

    // Question 3 : transférer, lesquelles, et quand.
    await page.getByTestId('simple-transfert-oui').click();
    await expect(page.getByTestId('simple-terminer')).toBeDisabled();
    await page.getByTestId('simple-quand').fill('Les réclamations et les remboursements.');
    await page.getByTestId('simple-terminer').click();

    await expect(page.getByTestId('simple-fin')).toContainText(FIN_ATTENDUE);
    expect(cap.terminer).toEqual([{ donnees: true, transfert: { mode: 'business_hours', quand: 'Les réclamations et les remboursements.' } }]);
  });

  test('la branche « non » envoie la consigne de réclamation telle quelle', async ({ page }) => {
    const cap = await monter(page);
    await page.goto('/agents');
    await page.getByTestId('agent-simple-commencer').click();
    await page.getByTestId('simple-continuer').click();
    await page.getByTestId('simple-donnees-non').click();
    await page.getByTestId('simple-transfert-non').click();
    await page.getByTestId('simple-reclamation').fill('Écrivez à sav@lumiere.example.');
    await page.getByTestId('simple-terminer').click();
    await expect(page.getByTestId('simple-fin')).toBeVisible();
    expect(cap.terminer).toEqual([{ donnees: false, transfert: { mode: 'never', reclamation: 'Écrivez à sav@lumiere.example.' } }]);
  });

  test('« Continuer » ne passe pas tant que la base est vide', async ({ page }) => {
    await monter(page, { sansFiche: true });
    await page.goto('/agents');
    await page.getByTestId('agent-simple-commencer').click();
    await page.getByTestId('simple-boutique').uncheck();
    await page.getByTestId('simple-continuer').click();
    await expect(page.getByTestId('simple-erreur')).toContainText('base de connaissance est encore vide');
    await expect(page.getByTestId('simple-cartes-donnees')).toHaveCount(0);
  });

  test('un refus de crédit au premier clic s’affiche avec « Recharger »', async ({ page }) => {
    await monter(page, { creationRefusee: true });
    await page.goto('/agents');
    await page.getByTestId('agent-simple-commencer').click();
    await expect(page.getByTestId('simple-erreur')).toContainText('crédit insuffisant');
    await expect(page.getByRole('link', { name: 'Recharger le crédit IA' })).toHaveAttribute('href', '/offre?tab=credit');
  });

  test('une API d’avant le mode Simple (404) : une attente, pas une panne', async ({ page }) => {
    await monter(page, { apiAncienne: true });
    await page.goto('/agents');
    await page.getByTestId('agent-simple-commencer').click();
    await expect(page.getByTestId('simple-erreur')).toContainText('Le mode Simple arrive dans quelques minutes');
  });

  test('🔴 des horaires illisibles n’ouvrent aucun éditeur : aucun défaut ne peut écraser les vrais', async ({ page }) => {
    await monter(page, { reglagesEnPanne: true });
    await page.goto('/agents');
    await page.getByTestId('agent-simple-commencer').click();
    await page.getByTestId('simple-continuer').click();
    await page.getByTestId('simple-donnees-oui').click();
    await page.getByTestId('simple-transfert-oui').click();
    await expect(page.getByTestId('simple-horaires-illisibles')).toBeVisible();
    await expect(page.getByTestId('simple-horaires-modifier')).toHaveCount(0);
    await expect(page.getByTestId('param-hours')).toHaveCount(0);
  });
});
