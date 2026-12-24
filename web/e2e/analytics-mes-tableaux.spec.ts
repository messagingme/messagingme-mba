import { test, expect } from './aide/test';
import { CHEMIN_CSM, TESTID_CSM } from '../lib/partage/cibles-console';

/**
 * E2E « Analytics > Mes tableaux ».
 *
 * Ce que le test regarde : que les blocs apparaissent DANS L'ORDRE DU PARCOURS, que ceux qui n'envoient pas de
 * message soient inertes, que le choix des mesures compose le tableau, et surtout qu'une mesure sans donnée
 * s'affiche à ZÉRO au lieu de disparaître. Une mesure choisie qui vaut zéro est une information ; la masquer
 * laisserait croire à un oubli de configuration.
 */
const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };

// Positions DISTINCTES, comme dans un vrai scenario : le canevas les respecte, et des blocs empiles au meme
// point se recouvriraient (le clic irait au dernier rendu, pas a celui qu'on vise).
const GRAPH = {
  nodes: [
    { id: 'tag1', type: 'action', position: { x: 0, y: 400 }, data: { actionKind: 'add_tag', tag: 'vu' } },
    { id: 'n1', type: 'template', position: { x: 0, y: 0 }, data: { templateName: 'promo', language: 'fr' } },
    { id: 'n2', type: 'quick_message', position: { x: 0, y: 200 }, data: { body: 'Ça te va ?', quickReplies: [{ text: 'Oui' }, { text: 'Non' }] } },
  ],
  edges: [
    { id: 'e0', source: 'n1', target: 'n2' },
    { id: 'e1', source: 'n2', target: 'tag1', sourceHandle: 'btn:0' },
  ],
};

const COUNTS = [
  { nodeId: 'n1', kind: 'sent', handle: null, count: 40, contacts: 40 },
  { nodeId: 'n2', kind: 'reply_button', handle: 'btn:0', count: 12, contacts: 9 },
];

async function monter(page: import('@playwright/test').Page, o: {
  reports?: unknown[]; adresse?: string;
  /** Combien de millisecondes la lecture des compteurs traîne. */
  lenteur?: number;
  /** L'offre de l'espace ; absente, elle est inconnue et rien n'est grisé. */
  offre?: unknown;
  /** L'écran fermé par l'offre : son contenu ne s'affiche pas. */
  ferme?: boolean;
} = {}) {
  const sauvegardes: Array<Record<string, unknown>> = [];
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const url = route.request().url();
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (url.includes('/workflow-reports')) {
      if (route.request().method() === 'POST') {
        const b = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
        sauvegardes.push(b);
        return json({ report: { id: b.id ?? 'rp1', workflowId: b.workflowId, name: b.name, mesures: b.mesures, updatedAt: '2026-08-19T10:00:00.000Z' } });
      }
      return json({ reports: o.reports ?? [] });
    }
    if (o.offre !== undefined && url.endsWith('/offre')) return json(o.offre);
    if (url.includes('/stats/workflow/')) {
      await new Promise((r) => setTimeout(r, o.lenteur ?? 0));
      return json({ counts: COUNTS });
    }
    if (/\/workflows\/wf-1(\?|$)/.test(url)) return json({ workflow: { id: 'wf-1', name: 'Parcours promo', graph: GRAPH } });
    if (url.split('?')[0]!.endsWith('/workflows')) return json({ workflows: [{ id: 'wf-1', name: 'Parcours promo', graph: GRAPH }, { id: 'wf-hs', name: 'Devis HubSpot', rayon: 'hubspot', graph: GRAPH }] });
    if (url.endsWith('/settings')) return json({ mbaEnabled: false, hubspotListsEnabled: false, campaignsPaused: false, autoRetryEnabled: false, controlHandbackSeconds: null, timezone: 'Europe/Paris', businessHours: {} });
    if (url.endsWith('/me')) return json({ email: 'admin@e2e.test', name: 'Jean Test', role: 'admin' });
    return json({});
  });
  await page.goto(o.adresse ?? '/dashboard/tableaux');
  await expect(page.getByTestId(o.ferme ? 'encart-offre' : 'tableaux-scenario')).toBeVisible({ timeout: 15_000 });
  return { sauvegardes };
}

test.describe('Analytics : Mes tableaux', () => {
  test('un scénario HubSpot se choisit aussi, sous son groupe (Julien, 2026-11-26)', async ({ page }) => {
    await monter(page);
    const select = page.getByTestId('tableaux-scenario');
    await expect(select.locator('optgroup[label="Builder"] option', { hasText: 'Parcours promo' })).toHaveCount(1);
    await expect(select.locator('optgroup[label="HubSpot"] option', { hasText: 'Devis HubSpot' })).toHaveCount(1);
  });

  test('🔴 le SCENARIO s’affiche tel qu’il est dessine, et les non-messages sont grises', async ({ page }) => {
    // Le canevas rend les blocs a leurs positions d'origine, avec leurs fleches : l'operateur retrouve son
    // scenario au lieu d'en lire une transcription. L'ORDRE du parcours, lui, n'est plus une propriete du DOM :
    // il sert au regroupement du tableau, et il est couvert par les tests de `mesures-scenario`.
    await monter(page);
    await page.getByTestId('tableaux-scenario').selectOption('wf-1');
    await expect(page.getByTestId('scenario-canvas')).toBeVisible({ timeout: 15_000 });

    await expect(page.getByTestId('bloc-mesurable')).toHaveCount(2);
    await expect(page.getByTestId('bloc-grise')).toHaveCount(1);
    // Les fleches du scenario sont bien dessinees : sans elles, ce ne serait plus le scenario.
    await expect(page.locator('.react-flow__edge')).toHaveCount(2);
  });

  test('🔴 cliquer un bloc GRISE n’ouvre rien', async ({ page }) => {
    // Un bloc qui n'envoie pas de message n'a rien a mesurer. Le laisser ouvrir un panneau vide ferait chercher
    // une configuration qui n'existe pas.
    await monter(page);
    await page.getByTestId('tableaux-scenario').selectOption('wf-1');
    await expect(page.getByTestId('scenario-canvas')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('bloc-grise').click();
    await expect(page.getByTestId('bloc-mesures')).toHaveCount(0);
  });

  test('🔴 choisir des mesures compose le tableau, et un choix est nommé par son TEXTE', async ({ page }) => {
    await monter(page);
    await page.getByTestId('tableaux-scenario').selectOption('wf-1');
    await expect(page.getByTestId('scenario-canvas')).toBeVisible({ timeout: 15_000 });

    await page.getByTestId('bloc-mesurable').first().click();
    await page.getByTestId('mesure-sent').check();
    await expect(page.getByTestId('barre')).toHaveCount(1);
    await expect(page.getByTestId('tableaux-graphe')).toContainText('40');

    // 2e bloc : le clic sur « Oui » est propose sous son texte, pas sous `btn:0`.
    await page.getByTestId('bloc-mesurable').nth(1).click();
    await expect(page.getByText('A cliqué « Oui »')).toBeVisible();
    await page.getByTestId('mesure-reply_button').first().check();
    await expect(page.getByTestId('barre')).toHaveCount(2);
    // 12 clics pour 9 personnes : les deux chiffres sont montres, parce qu'ils different.
    await expect(page.getByTestId('tableaux-graphe')).toContainText('12');
    await expect(page.getByTestId('tableaux-graphe')).toContainText('9');
  });

  test('🔴 une mesure SANS donnée s’affiche à zéro, elle ne disparaît pas', async ({ page }) => {
    // « Lus » n'existe pas dans les compteurs de ce scenario. La barre doit quand meme apparaitre a 0 : c'est
    // une reponse (« personne »), pas une absence de configuration.
    await monter(page);
    await page.getByTestId('tableaux-scenario').selectOption('wf-1');
    await expect(page.getByTestId('scenario-canvas')).toBeVisible({ timeout: 15_000 });

    await page.getByTestId('bloc-mesurable').first().click();
    await page.getByTestId('mesure-read').check();
    await expect(page.getByTestId('barre')).toHaveCount(1);
    await expect(page.getByTestId('tableaux-graphe')).toContainText('0');
  });

  test('🔴 l’écran dit que les mesures ne sont pas rétroactives', async ({ page }) => {
    // Sans cette phrase, une periode anterieure a la mise en service se lit comme une panne.
    await monter(page);
    await page.getByTestId('tableaux-scenario').selectOption('wf-1');
    await page.getByTestId('bloc-mesurable').first().click();
    await page.getByTestId('mesure-sent').check();
    await expect(page.getByText(/démarrent à la mise en service/)).toBeVisible();
  });

  test('changer de scénario repart d’un tableau vide', async ({ page }) => {
    await monter(page);
    await page.getByTestId('tableaux-scenario').selectOption('wf-1');
    await page.getByTestId('bloc-mesurable').first().click();
    await page.getByTestId('mesure-sent').check();
    await expect(page.getByTestId('barre')).toHaveCount(1);

    await page.getByTestId('tableaux-scenario').selectOption('');
    await expect(page.getByTestId('barre')).toHaveCount(0);
  });
});

test.describe('Mes tableaux : l’histogramme', () => {
  test('🔴 UNE seule ligne d’abscisse pour tout le tableau', async ({ page }) => {
    // C'est elle qui dit que les groupes appartiennent au meme parcours. Un axe par bloc donnerait trois
    // graphes cote a cote, et on ne compare pas trois graphes.
    await monter(page);
    await page.getByTestId('tableaux-scenario').selectOption('wf-1');
    await page.getByTestId('bloc-mesurable').first().click();
    await page.getByTestId('mesure-sent').check();
    await page.getByTestId('bloc-mesurable').nth(1).click();
    await page.getByTestId('mesure-sent').check();
    await expect(page.getByTestId('barre')).toHaveCount(2);
    await expect(page.getByTestId('tableaux-graphe').locator('svg line')).toHaveCount(1);
  });

  test('🔴 une MEME nature garde la meme couleur d’un bloc a l’autre', async ({ page }) => {
    // C'est ce qui permet de comparer « envoyes » du bloc 1 a « envoyes » du bloc 2 sans relire la legende.
    await monter(page);
    await page.getByTestId('tableaux-scenario').selectOption('wf-1');
    await page.getByTestId('bloc-mesurable').first().click();
    await page.getByTestId('mesure-sent').check();
    await page.getByTestId('bloc-mesurable').nth(1).click();
    await page.getByTestId('mesure-sent').check();

    const couleurs = await page.getByTestId('barre').locator('rect').evaluateAll((n) => n.map((r) => r.getAttribute('fill')));
    expect(couleurs[0]).toBe(couleurs[1]);
    // Et la legende ne repete pas deux fois « Envoyes » : c'est une cle de lecture, pas une liste de barres.
    await expect(page.getByTestId('tableau-legende').getByText('Envoyés')).toHaveCount(1);
  });

  test('une barre a ZERO reste dessinee, avec sa valeur', async ({ page }) => {
    await monter(page);
    await page.getByTestId('tableaux-scenario').selectOption('wf-1');
    await page.getByTestId('bloc-mesurable').first().click();
    await page.getByTestId('mesure-read').check();
    await expect(page.getByTestId('barre')).toHaveCount(1);
    await expect(page.getByTestId('tableaux-graphe')).toContainText('0');
  });

  test('🔴 dans un bloc les barres sont JOINTIVES, entre deux blocs elles restent separees', async ({ page }) => {
    // Les barres d'une meme etape decrivent UNE etape : collees, le groupe se lit comme un bloc. L'ecart ne
    // subsiste qu'entre blocs, sinon on ne sait plus ou l'un finit et ou l'autre commence.
    await monter(page);
    await page.getByTestId('tableaux-scenario').selectOption('wf-1');
    await page.getByTestId('bloc-mesurable').first().click();
    await page.getByTestId('mesure-sent').check();
    await page.getByTestId('mesure-read').check();
    await page.getByTestId('bloc-mesurable').nth(1).click();
    await page.getByTestId('mesure-sent').check();

    const geo = await page.getByTestId('barre').locator('rect').evaluateAll((n) => n.map((r) => ({
      x: Number(r.getAttribute('x')), largeur: Number(r.getAttribute('width')),
    })));
    expect(geo).toHaveLength(3);
    expect(geo[1]!.x).toBe(geo[0]!.x + geo[0]!.largeur);
    expect(geo[2]!.x).toBeGreaterThan(geo[1]!.x + geo[1]!.largeur);
  });
});

/**
 * LE TABLEAU QUE L'ADRESSE DÉSIGNE (`?tableau=`, parité des deux CSM, lot 8) : le CSM l'ouvre après l'avoir enregistré ou
 * réglé, et entoure ses barres. La page n'a pas de liste des tableaux, seulement un choix déroulant.
 */
test.describe('CSM : le tableau que l’adresse désigne', () => {
  const T1 = '0f8c2a4e-1b3d-4c5e-8f9a-0b1c2d3e4f5a';
  const T2 = '7d1e9b2c-3a4f-4b5c-9d6e-1f2a3b4c5d6e';
  const mesure = (cle: string, kind: string, label: string) => ({ cle, kind, handle: null, label });
  const REPORTS = [
    { id: T1, workflowId: 'wf-1', name: 'Entonnoir promo', mesures: [mesure('n1|sent', 'sent', 'Envoyés')], updatedAt: '2026-12-22T10:00:00.000Z' },
    { id: T2, workflowId: 'wf-1', name: 'Lectures', mesures: [mesure('n1|sent', 'sent', 'Envoyés'), mesure('n1|read', 'read', 'Lus')], updatedAt: '2026-12-21T10:00:00.000Z' },
  ];

  test('🔴 au montage : le tableau s’ouvre avec ses mesures, son cadre porte son identifiant, et rien ne s’enregistre', async ({ page }) => {
    const { sauvegardes } = await monter(page, { reports: REPORTS, adresse: CHEMIN_CSM.tableau(T1) });
    const cadre = page.getByTestId(TESTID_CSM.tableauOuvert(T1));
    await expect(cadre).toContainText('Entonnoir promo');
    await expect(cadre.getByTestId('barre')).toHaveCount(1);
    await expect(page.getByTestId('tableaux-enregistres')).toHaveValue(T1);
    expect(sauvegardes).toEqual([]);
  });

  test('🔴 un changement d’adresse sans rechargement ouvre l’autre ; un tableau choisi à la main sort le premier de l’adresse', async ({ page }) => {
    await monter(page, { reports: REPORTS });
    // Sans tableau ouvert, aucun cadre ne porte d'identifiant.
    await expect(page.locator('[data-testid^="tableau-ouvert-"]')).toHaveCount(0);
    await page.evaluate((a) => window.history.pushState(null, '', a), CHEMIN_CSM.tableau(T1));
    await expect(page.getByTestId(TESTID_CSM.tableauOuvert(T1)).getByTestId('barre')).toHaveCount(1);
    await page.evaluate((a) => window.history.pushState(null, '', a), CHEMIN_CSM.tableau(T2));
    await expect(page.getByTestId(TESTID_CSM.tableauOuvert(T2)).getByTestId('barre')).toHaveCount(2);
    await expect(page.getByTestId(TESTID_CSM.tableauOuvert(T1))).toHaveCount(0);

    await page.getByTestId('tableaux-enregistres').selectOption(T1);
    await expect(page.getByTestId(TESTID_CSM.tableauOuvert(T1)).getByTestId('barre')).toHaveCount(1);
    await expect(page).toHaveURL(/\/dashboard\/tableaux$/);
    await page.waitForTimeout(600);
    await expect(page.getByTestId(TESTID_CSM.tableauOuvert(T1))).toHaveCount(1);
  });

  test('🔴 un second tableau du même scénario choisi pendant une lecture lente : ses mesures à lui, et c’est elles qui s’enregistrent', async ({ page }) => {
    const { sauvegardes } = await monter(page, { reports: REPORTS, lenteur: 1500 });
    await page.getByTestId('tableaux-enregistres').selectOption(T1);
    await page.getByTestId('tableaux-enregistres').selectOption(T2);
    const cadre = page.getByTestId(TESTID_CSM.tableauOuvert(T2));
    await expect(cadre).toContainText('Lectures', { timeout: 10_000 });
    await expect(cadre.getByTestId('barre')).toHaveCount(2);
    await page.getByTestId('tableau-enregistrer').click();
    await expect.poll(() => sauvegardes.length).toBe(1);
    expect(sauvegardes[0]).toMatchObject({ id: T2, name: 'Lectures' });
    expect((sauvegardes[0]!.mesures as Array<{ cle: string }>).map((m) => m.cle)).toEqual(['n1|sent', 'n1|read']);
  });

  test('🔴 changer la période garde les barres du tableau ouvert', async ({ page }) => {
    await monter(page, { reports: REPORTS, adresse: CHEMIN_CSM.tableau(T2) });
    const cadre = page.getByTestId(TESTID_CSM.tableauOuvert(T2));
    await expect(cadre.getByTestId('barre')).toHaveCount(2);
    const relus = page.waitForResponse((r) => r.url().includes('/stats/workflow/'));
    await page.getByRole('button', { name: /^7/ }).click();
    await relus;
    await expect(cadre.getByTestId('barre')).toHaveCount(2);
    await page.waitForTimeout(400);
    await expect(cadre.getByTestId('barre')).toHaveCount(2);
  });

  test('🔴 enregistrer avec `?tableau=` dans l’adresse garde « Tableau enregistré. » : l’adresse ne rouvre pas le tableau', async ({ page }) => {
    const { sauvegardes } = await monter(page, { reports: REPORTS, adresse: CHEMIN_CSM.tableau(T1) });
    await expect(page.getByTestId(TESTID_CSM.tableauOuvert(T1)).getByTestId('barre')).toHaveCount(1);
    await page.getByTestId('tableau-enregistrer').click();
    await expect.poll(() => sauvegardes.length).toBe(1);
    await expect(page.getByTestId('tableau-etat')).toHaveText('Tableau enregistré.');
    await page.waitForTimeout(600);
    await expect(page.getByTestId('tableau-etat')).toHaveText('Tableau enregistré.');
  });

  test('🔴 la page déclare une sélection ou un nom qui diffèrent du tableau ouvert : le CSM ne la remonte pas ; ouvert tel quel ou enregistré, rien', async ({ page }) => {
    await monter(page, { reports: REPORTS, adresse: CHEMIN_CSM.tableau(T1) });
    const declare = page.locator('[data-saisie-non-enregistree]');
    await expect(page.getByTestId(TESTID_CSM.tableauOuvert(T1)).getByTestId('barre')).toHaveCount(1);
    await expect(declare).toHaveCount(0);
    // Une mesure cochée de plus, puis décochée.
    await page.getByTestId('bloc-mesurable').first().click();
    await page.getByTestId('mesure-read').check();
    await expect(declare).toHaveCount(1);
    await page.getByTestId('mesure-read').uncheck();
    await expect(declare).toHaveCount(0);
    // Un nom changé, puis enregistré.
    await page.getByTestId('tableau-nom').fill('Entonnoir de Noël');
    await expect(declare).toHaveCount(1);
    await page.getByTestId('tableau-enregistrer').click();
    await expect(page.getByTestId('tableau-etat')).toHaveText('Tableau enregistré.');
    await expect(declare).toHaveCount(0);
    // Sans tableau ouvert, une sélection commencée compte ; un scénario seulement choisi, non.
    await page.getByTestId('tableaux-enregistres').selectOption('');
    await expect(declare).toHaveCount(0);
    await page.getByTestId('mesure-sent').check();
    await expect(declare).toHaveCount(1);
  });

  test('un tableau inconnu (supprimé, d’un autre espace) n’ouvre rien : la page reste', async ({ page }) => {
    await monter(page, { reports: REPORTS, adresse: CHEMIN_CSM.tableau('11111111-1111-4111-8111-111111111111') });
    await expect(page.getByTestId('tableaux-enregistres')).toHaveValue('');
    await expect(page.locator('[data-testid^="tableau-ouvert-"]')).toHaveCount(0);
  });
});

/** Une vue d'offre où « Mes tableaux » ouvre au Business (4 tableaux), comme le serveur la rend. */
const PRO_F = ['inbox', 'scenarios', 'statistiques', 'email', 'console', 'assistants'];
const BUSINESS_F = [...PRO_F, 'agent_meta', 'aide', 'widget_personnalise', 'groupes', 'hubspot', 'analyse', 'tableaux'];
const limitesDe = (tableaux: number | null) => ({
  utilisateurs: 5, admins: null, contacts: 5000, widgets: null, tableaux, envoisModelesMois: null, automations: null, suppressionsJour: null,
  adressesWebhook: 10, journalWebhooksJours: 30, conservationJours: 90, badge: false, numeroInclus: true,
});
const GRILLE_OFFRE = {
  free: { fonctions: [], limites: limitesDe(0) }, pro: { fonctions: PRO_F, limites: limitesDe(0) },
  business: { fonctions: BUSINESS_F, limites: limitesDe(4) },
  entreprise: { fonctions: [...BUSINESS_F, 'analyse_avancee', 'publicites', 'chaines', 'crm', 'rcs', 'performance_lab'], limites: limitesDe(null) },
};
const vueOffre = (offre: 'pro' | 'business' | 'entreprise') => ({
  offre, ...GRILLE_OFFRE[offre], usage: { envoisModelesMois: null, contacts: 10, automations: 1, membres: 2 },
  grille: GRILLE_OFFRE, upgradeUrl: 'https://console.e2e.test/offre',
});
const enregistres = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `rp${i}`, workflowId: 'wf-1', name: `Tableau ${i}`, mesures: [], updatedAt: '2026-12-24T10:00:00.000Z' }));

test.describe('Mes tableaux selon la formule (2026-12-24)', () => {
  test('🔴 le Business ouvre la page et dit combien de tableaux il reste ; plein, il dit d’en supprimer un', async ({ page }) => {
    await monter(page, { offre: vueOffre('business'), reports: enregistres(3) });
    await expect(page.getByTestId('tableaux-limite')).toHaveText('3 sur 4 tableaux enregistrés.');
    await expect(page.getByTestId('nav-verrou-dashboard-tableaux')).toHaveCount(0);
    await expect(page.getByTestId('nav-verrou-perf-synthese')).toHaveCount(1);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await monter(page, { offre: vueOffre('business'), reports: enregistres(4) });
    await expect(page.getByTestId('tableaux-limite')).toHaveText('Votre formule garde 4 tableaux : supprimez-en 1 pour en créer un autre.');
  });

  test('l’Entreprise n’a pas de limite à dire', async ({ page }) => {
    await monter(page, { offre: vueOffre('entreprise'), reports: enregistres(6) });
    await expect(page.getByTestId('tableaux-enregistres')).toBeVisible();
    await expect(page.getByTestId('tableaux-limite')).toHaveCount(0);
  });

  test('🔴 en Pro, l’écran est fermé et mène au Business', async ({ page }) => {
    await monter(page, { offre: vueOffre('pro'), ferme: true });
    await expect(page.getByTestId('encart-offre')).toContainText('Business');
    await expect(page.getByTestId('encart-offre')).toContainText('Tableaux de bord personnalisés');
  });
});

test.describe('Mes tableaux : enregistrement', () => {
  test('🔴 nommer puis enregistrer envoie le scénario ET la sélection', async ({ page }) => {
    const { sauvegardes } = await monter(page);
    await page.getByTestId('tableaux-scenario').selectOption('wf-1');
    await page.getByTestId('bloc-mesurable').first().click();
    await page.getByTestId('mesure-sent').check();

    await page.getByTestId('tableau-nom').fill('Entonnoir Randstad');
    await page.getByTestId('tableau-enregistrer').click();

    await expect.poll(() => sauvegardes.length).toBe(1);
    expect(sauvegardes[0]).toMatchObject({ workflowId: 'wf-1', name: 'Entonnoir Randstad' });
    expect((sauvegardes[0]!.mesures as unknown[])).toHaveLength(1);
    await expect(page.getByTestId('tableau-etat')).toContainText(/enregistré/i);
  });

  test('🔴 le bouton reste INACTIF sans nom', async ({ page }) => {
    // Un tableau sans nom serait introuvable dans le sélecteur : autant ne pas le laisser créer.
    await monter(page);
    await page.getByTestId('tableaux-scenario').selectOption('wf-1');
    await page.getByTestId('bloc-mesurable').first().click();
    await page.getByTestId('mesure-sent').check();
    await expect(page.getByTestId('tableau-enregistrer')).toBeDisabled();
  });

  test('la zone d’enregistrement n’apparaît qu’une fois une mesure choisie', async ({ page }) => {
    await monter(page);
    await page.getByTestId('tableaux-scenario').selectOption('wf-1');
    await expect(page.getByTestId('tableau-nom')).toHaveCount(0);
    await page.getByTestId('bloc-mesurable').first().click();
    await page.getByTestId('mesure-sent').check();
    await expect(page.getByTestId('tableau-nom')).toBeVisible();
  });

  test('🔴 « Échecs » et « Délivrés » ne sont proposés que sur le 1er bloc de message', async ({ page }) => {
    await monter(page);
    await page.getByTestId('tableaux-scenario').selectOption('wf-1');

    await page.getByTestId('bloc-mesurable').first().click();
    await expect(page.getByTestId('mesure-failed')).toHaveCount(1);
    await expect(page.getByTestId('mesure-delivered')).toHaveCount(1);

    // Un SEUL panneau est ouvert a la fois : ouvrir le 2e bloc referme le 1er.
    await page.getByTestId('bloc-mesurable').nth(1).click();
    const panneau = page.getByTestId('bloc-mesures');
    await expect(panneau).toHaveCount(1);
    await expect(panneau.getByTestId('mesure-failed')).toHaveCount(0);
    await expect(panneau.getByTestId('mesure-delivered')).toHaveCount(0);
    // Le reste est bien la : on n'a pas vide le panneau par accident.
    await expect(panneau.getByTestId('mesure-sent')).toHaveCount(1);
    await expect(panneau.getByTestId('mesure-read')).toHaveCount(1);
  });
});
