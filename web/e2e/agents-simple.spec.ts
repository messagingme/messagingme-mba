import { test, expect } from './aide/test';

/**
 * LE MODE SIMPLE DE L'AGENT IA (plan `docs/superpowers/plans/2026-12-21-agent-ia-mode-simple.md`, tâche 7) : l'écran de
 * choix, les quatre questions, et ce que la console envoie à la fin. L'API est simulée ; l'essai réel du plan reste dû.
 */
const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };
const FICHE_VIDE = { nom: '', objectif: '', ton: '', personnalite: '', reglesTransfert: '', sorties: [] };
const AGENT = {
  id: 'ag1', label: 'Assistant Boutique Lumière', status: 'draft',
  mentionIa: 'Vous échangez avec un assistant automatique.', modele: 'anthropic/claude-haiku-4.5',
  maxTours: 8, maxAppelsOutils: 12, budgetMicroEur: 30000, inactiviteMinutes: 30,
  contactInconnu: 'lecture_seule', transfertMode: null, contenu: FICHE_VIDE, ficheVersion: 1,
};
/** Tout coché : ce que l'espace branchera demain y entre aussi. */
const TOUT = ['champs:*', 'etiquettes', 'hubspot:*', 'champ:shopify_lien_suivi', 'commandes', 'echanges'];
const FIN_ATTENDUE = 'Votre agent est prêt et actif. Il répondra à vos clients dès que vous l’aurez placé dans un scénario ou désigné comme répondeur.';

interface Options { creationRefusee?: boolean; sansFiche?: boolean; nomPris?: string; reglagesEnPanne?: boolean; champsEnPanne?: boolean; boutiqueFermee?: boolean }

/** Le message de `src/agent/connaissance.ts`, tel que la route le rend. */
const BOUTIQUE_FERMEE = 'rien à importer : cette boutique n’est pas encore ouverte au public (protégée par un mot de passe ou en « bientôt disponible »), l’agent n’y lirait que la page d’attente. Ouvrez-la, ou ajoutez une autre source : un document, un texte, une question et sa réponse';

async function monter(page: import('@playwright/test').Page, o: Options = {}) {
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  const cap = { creations: [] as unknown[], terminer: [] as unknown[], imports: 0 };
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (req.method() === 'POST' && /\/agents\/simple$/.test(url)) {
      cap.creations.push(req.postDataJSON());
      if (o.nomPris !== undefined && (req.postDataJSON() as { label: string }).label === o.nomPris) return json({ error: 'un agent porte déjà ce nom' }, 409);
      if (o.creationRefusee) {
        return json({ error: 'crédit insuffisant pour créer un agent : il en faut au moins l’équivalent de 1 $. Rechargez le crédit des agents IA, puis réessayez.' }, 422);
      }
      return json({ agent: AGENT, boutique: { plateforme: 'shopify', adresse: 'https://lumiere.example' } }, 201);
    }
    if (/\/user-fields(\?|$)/.test(url)) {
      if (o.champsEnPanne) return json({ error: 'panne' }, 500);
      return json({ fields: [
        { key: 'ville', label: 'Ville', type: 'text' }, { key: 'hs_contact_statut', label: 'Statut client', type: 'text' },
        { key: 'shopify_lien_suivi', label: 'Lien de suivi', type: 'text' },
      ] });
    }
    if (req.method() === 'POST' && /\/knowledge\/apercu$/.test(url)) {
      if (o.boutiqueFermee) return json({ error: BOUTIQUE_FERMEE }, 422);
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

async function nommer(page: import('@playwright/test').Page) {
  await page.goto('/agents');
  await page.getByTestId('agent-simple-commencer').click();
  await page.getByTestId('agent-nouveau-label').fill('Conseiller boutique');
  await page.getByTestId('agent-creer').click();
}

async function jusquAuxDonnees(page: import('@playwright/test').Page) {
  await nommer(page);
  await page.getByTestId('simple-continuer').click();
}

test.describe('Agents IA : le mode Simple', () => {
  test('🔴 de l’écran de choix au message de fin, et ce que la console envoie', async ({ page }) => {
    const cap = await monter(page);
    await page.goto('/agents');
    await expect(page.getByTestId('agent-choix')).toBeVisible();
    await nommer(page);
    expect(cap.creations).toEqual([{ label: 'Conseiller boutique' }]);

    // Question 2 : le site de la boutique, coché d'office.
    await expect(page.getByTestId('simple-boutique')).toBeChecked();
    await expect(page.getByText('https://lumiere.example')).toBeVisible();
    await page.getByTestId('simple-continuer').click();

    // Question 3 : tout ce que l'agent peut lire, coché, dont le lien de suivi d'une boutique Shopify.
    await expect(page.getByTestId('donnee-champ:shopify_lien_suivi')).toBeChecked();
    await expect(page.getByTestId('donnee-champ:hs_contact_statut')).toBeChecked();
    await expect(page.getByTestId('donnee-champ:prenom')).toBeChecked();
    await page.getByTestId('simple-donnees-continuer').click();

    // Question 4 : transférer, lesquelles, et quand.
    await page.getByTestId('simple-transfert-oui').click();
    await expect(page.getByTestId('simple-terminer')).toBeDisabled();
    await page.getByTestId('simple-quand').fill('Les réclamations et les remboursements.');
    await page.getByTestId('simple-terminer').click();

    await expect(page.getByTestId('simple-fin')).toContainText(FIN_ATTENDUE);
    expect(cap.terminer).toEqual([{ donnees: TOUT, transfert: { mode: 'business_hours', quand: 'Les réclamations et les remboursements.' } }]);
  });

  test('la branche « non » envoie la consigne de réclamation telle quelle', async ({ page }) => {
    const cap = await monter(page);
    await jusquAuxDonnees(page);
    await page.getByTestId('simple-donnees-continuer').click();
    await page.getByTestId('simple-transfert-non').click();
    await page.getByTestId('simple-reclamation').fill('Écrivez à sav@lumiere.example.');
    await page.getByTestId('simple-terminer').click();
    await expect(page.getByTestId('simple-fin')).toBeVisible();
    expect(cap.terminer).toEqual([{ donnees: TOUT, transfert: { mode: 'never', reclamation: 'Écrivez à sav@lumiere.example.' } }]);
  });

  test('« Continuer » ne passe pas tant que la base est vide', async ({ page }) => {
    await monter(page, { sansFiche: true });
    await nommer(page);
    await page.getByTestId('simple-boutique').uncheck();
    await page.getByTestId('simple-continuer').click();
    await expect(page.getByTestId('simple-erreur')).toContainText('base de connaissance est encore vide');
    await expect(page.getByTestId('donnees-lues')).toHaveCount(0);
  });

  test('🔴 une boutique fermée : la raison se lit en entier, et on n’avance pas', async ({ page }) => {
    await monter(page, { boutiqueFermee: true, sansFiche: true });
    await nommer(page);
    await page.getByTestId('simple-continuer').click();
    const sources = page.getByTestId('simple-sources');
    await expect(sources).toContainText('ajoutez une autre source');
    await expect(page.getByTestId('simple-erreur')).toContainText('base de connaissance est encore vide');
    await expect(page.getByTestId('donnees-lues')).toHaveCount(0);
    // Longue de deux lignes : à côté du nom de la source, elle sortait du cadre et l'écrasait.
    expect(await sources.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    await expect(sources.getByText('lumiere.example', { exact: false }).first()).toBeVisible();
  });

  test('un refus de crédit à la création s’affiche avec « Recharger »', async ({ page }) => {
    await monter(page, { creationRefusee: true });
    await nommer(page);
    await expect(page.getByTestId('simple-erreur')).toContainText('crédit insuffisant');
    await expect(page.getByRole('link', { name: 'Recharger le crédit IA' })).toHaveAttribute('href', '/offre?tab=credit');
  });

  test('un nom déjà pris se corrige sur place, sans perdre la saisie', async ({ page }) => {
    const cap = await monter(page, { nomPris: 'Service client' });
    await page.goto('/agents');
    await page.getByTestId('agent-simple-commencer').click();
    await page.getByTestId('agent-nouveau-label').fill('Service client');
    await page.getByTestId('agent-creer').click();
    await expect(page.getByTestId('simple-erreur')).toContainText('un agent porte déjà ce nom');
    await expect(page.getByTestId('agent-nouveau-label')).toHaveValue('Service client');
    await page.getByTestId('agent-nouveau-label').fill('Service client 2');
    await page.getByTestId('agent-creer').click();
    await expect(page.getByTestId('simple-boutique')).toBeVisible();
    expect(cap.creations).toEqual([{ label: 'Service client' }, { label: 'Service client 2' }]);
  });

  test('🔴 le client décoche ce que l’agent ne doit pas lire, et seul le reste part', async ({ page }) => {
    const cap = await monter(page);
    await jusquAuxDonnees(page);
    await expect(page.getByTestId('donnees-compte')).toContainText('9 sur 9');
    await page.getByTestId('donnee-champ:email').uncheck();
    await page.getByTestId('donnee-champ:shopify_lien_suivi').uncheck();
    await page.getByTestId('donnee-echanges').uncheck();
    await expect(page.getByTestId('donnees-compte')).toContainText('6 sur 9');
    await page.getByTestId('simple-donnees-continuer').click();
    await expect(page.getByText('6 données sur 9')).toBeVisible();
    await page.getByTestId('simple-transfert-non').click();
    await page.getByTestId('simple-terminer').click();
    await expect(page.getByTestId('simple-fin')).toBeVisible();
    expect((cap.terminer[0] as { donnees: string[] }).donnees).toEqual([
      'champ:prenom', 'champ:nom_de_famille', 'champ:ville', 'hubspot:*', 'etiquettes', 'commandes',
    ]);
  });

  test('« Tout décocher » : l’agent ne lira rien, et le bouton le dit', async ({ page }) => {
    const cap = await monter(page);
    await jusquAuxDonnees(page);
    await page.getByTestId('donnees-tout').click();
    await expect(page.getByTestId('donnees-compte')).toContainText('0 sur 9');
    await expect(page.getByTestId('simple-donnees-continuer')).toHaveText('Continuer sans lire la fiche');
    await page.getByTestId('simple-donnees-continuer').click();
    await expect(page.getByText('Rien de sa fiche')).toBeVisible();
    await page.getByTestId('simple-transfert-non').click();
    await page.getByTestId('simple-terminer').click();
    await expect(page.getByTestId('simple-fin')).toBeVisible();
    expect((cap.terminer[0] as { donnees: string[] }).donnees).toEqual([]);
  });

  test('des champs illisibles : aucun choix proposé à l’aveugle, on réessaie', async ({ page }) => {
    const panne = { champsEnPanne: true };
    await monter(page, panne);
    await jusquAuxDonnees(page);
    await expect(page.getByTestId('donnees-illisibles')).toBeVisible();
    await expect(page.getByTestId('simple-donnees-continuer')).toBeDisabled();
    panne.champsEnPanne = false;
    await page.getByRole('button', { name: 'Réessayer' }).click();
    await expect(page.getByTestId('donnees-compte')).toContainText('9 sur 9');
  });

  test('🔴 les deux cartes ont la même taille, un seul bouton, et la même première question', async ({ page }) => {
    const cap = await monter(page);
    await page.goto('/agents');
    const cartes = page.getByTestId('agent-choix').locator(':scope > div');
    await expect(cartes).toHaveCount(2);
    const [a, b] = [await cartes.nth(0).boundingBox(), await cartes.nth(1).boundingBox()];
    expect(Math.abs(a!.width - b!.width)).toBeLessThan(2);
    expect(Math.abs(a!.height - b!.height)).toBeLessThan(2);
    await expect(page.getByTestId('agent-choix').getByRole('button')).toHaveCount(2);
    await expect(page.getByTestId('agent-nouveau-label')).toHaveCount(0);

    await page.getByTestId('agent-options-commencer').click();
    await expect(page.getByTestId('agent-options')).toContainText('Nommez cet agent IA');
    await expect(page.getByTestId('agent-creer')).toBeDisabled();
    await page.getByTestId('simple-quitter').click();
    await page.getByTestId('agent-simple-commencer').click();
    await expect(page.getByTestId('agent-simple')).toContainText('Nommez cet agent IA');
    // Rien n'est créé tant que l'agent n'a pas de nom.
    expect(cap.creations).toEqual([]);
  });

  test('🔴 des horaires illisibles n’ouvrent aucun éditeur : aucun défaut ne peut écraser les vrais', async ({ page }) => {
    await monter(page, { reglagesEnPanne: true });
    await jusquAuxDonnees(page);
    await page.getByTestId('simple-donnees-continuer').click();
    await page.getByTestId('simple-transfert-oui').click();
    await expect(page.getByTestId('simple-horaires-illisibles')).toBeVisible();
    await expect(page.getByTestId('simple-horaires-modifier')).toHaveCount(0);
    await expect(page.getByTestId('param-hours')).toHaveCount(0);
  });
});
