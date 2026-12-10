import { test, expect } from './aide/test';

/**
 * DEUX SYSTÈMES, ET CHAQUE APPEL CHEZ LE SIEN (Julien, 2026-11-11, en branchant un système de production à côté
 * de son système d'essai : « c'est pas clair putain »).
 *
 * Ce qui le trompait, et que ces tests empêchent de revenir :
 *  - les appels du système déplié flottaient SOUS son cadre, et le système suivant, collé dessous, se lisait
 *    comme l'un d'eux : les appels semblaient passer d'un système à l'autre ;
 *  - le titre disait « Appels API » sans dire de quel système ;
 *  - le bloc « Appel API » d'un scénario listait deux appels de même nom et de même chemin, l'un vers l'essai,
 *    l'autre vers la production, sans rien pour les distinguer.
 */
const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };

const ESSAI = '22222222-2222-4222-8222-222222222222';
const PROD = '44444444-4444-4444-8444-444444444444';
const source = (id: string, label: string, baseUrl: string) => ({
  id, kind: 'http', label, baseUrl, authKind: 'header', authHeaderName: 'ApiKey', aAuthentification: true,
  status: 'active', lastOkAt: null, lastError: null, outilsActifs: 0, agents: 0,
});
const SOURCES = [source(PROD, 'connection T9 prod', 'https://t9.example'), source(ESSAI, 'test webhook', 'https://webhook.example')];
const requete = (id: string, sourceId: string, label: string, scenarios: string[]) => ({
  id, tenantId: 't-e2e', sourceId, label, methode: 'POST', chemin: '/api/data/t9-kal-whatsapp-asb-post',
  parametres: [], entetes: [], corps: { mode: 'aucun' }, variables: [], outputPaths: [], valeursTest: {},
  outils: 0, scenarios, updatedAt: '2026-11-11T00:00:00.000Z',
});
const RQ_ESSAI = '33333333-3333-4333-8333-333333333333';
const RQ_PROD = '55555555-5555-4555-8555-555555555555';
const REQUETES = [requete(RQ_ESSAI, ESSAI, 'declarer l’appel', ['main']), requete(RQ_PROD, PROD, 'déclarer l’appel', [])];

type Graph = { nodes: Array<Record<string, unknown>>; edges: Array<Record<string, unknown>> };
const GRAPHE: Graph = {
  nodes: [{ id: 'n1', type: 'http', position: { x: 0, y: 0 }, data: { wfType: 'http', requestId: RQ_ESSAI, requeteLabel: 'declarer l’appel' } }],
  edges: [],
};

async function mock(page: import('@playwright/test').Page) {
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  const wf = { id: 'wf1', name: 'main', graph: GRAPHE, createdAt: '', updatedAt: '' };
  await page.route('**/api/backend/**', async (route) => {
    const url = route.request().url();
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (url.includes('/agent-requetes')) return json({ requetes: REQUETES, champs: [], catalogue: { fiche: [], contact: ['wa_id'], systeme: [], entetesReserves: [] } });
    if (url.includes('/agent-sources')) return json({ sources: SOURCES });
    if (/\/workflows\/wf1$/.test(url)) return json({ workflow: wf });
    if (url.endsWith('/workflows')) return json({ workflows: [{ id: 'wf1', name: 'main', graph: GRAPHE }] });
    if (url.includes('/email/accounts')) return json({ accounts: [] });
    if (url.includes('/email/templates')) return json({ templates: [] });
    if (url.includes('/templates')) return json({ templates: [] });
    if (url.includes('/flows')) return json({ flows: [] });
    if (url.includes('/tags')) return json({ tags: [] });
    if (url.includes('/user-fields/usage')) return json({ total: 0, parChamp: {} });
    if (url.includes('/user-fields')) return json({ fields: [] });
    if (url.includes('/settings')) return json({ mbaEnabled: false, rcsEnabled: false, hubspotListsEnabled: false, campaignsPaused: false });
    if (url.endsWith('/me')) return json({ email: 'admin@e2e.test', name: 'Jean Test', role: 'admin' });
    return json({});
  });
}

test.describe('Connecteurs : chaque appel chez son système', () => {
  test('🔴 les appels du système déplié sont DANS son cadre, sous un titre qui le nomme', async ({ page }) => {
    await mock(page);
    await page.goto('/connecteurs');

    // Le système de production : son appel est dans son cadre, et le système d'essai rangé dessous n'en fait pas partie.
    await page.getByTestId(`source-ligne-${PROD}`).click();
    const cadreProd = page.getByTestId(`source-cadre-${PROD}`);
    await expect(cadreProd.getByTestId('requetes-titre')).toHaveText('Appels API de « connection T9 prod »');
    await expect(cadreProd.getByTestId(`requete-${RQ_PROD}`)).toBeVisible();
    await expect(cadreProd.getByTestId(`source-ligne-${ESSAI}`)).toHaveCount(0);
    await expect(page.getByTestId(`requete-${RQ_ESSAI}`)).toHaveCount(0);

    // Le système d'essai : son appel est dans SON cadre, et pas ailleurs.
    await page.getByTestId(`source-ligne-${ESSAI}`).click();
    const cadreEssai = page.getByTestId(`source-cadre-${ESSAI}`);
    await expect(cadreEssai.getByTestId('requetes-titre')).toHaveText('Appels API de « test webhook »');
    await expect(cadreEssai.getByTestId(`requete-${RQ_ESSAI}`)).toBeVisible();
    await expect(page.getByTestId(`requete-${RQ_PROD}`)).toHaveCount(0);

    // La ligne compte ce qui se sert du système, scénarios compris.
    await expect(page.getByTestId(`source-usage-${ESSAI}`)).toContainText('1 appel(s), 1 scénario(s)');
    await expect(page.getByTestId(`source-usage-${PROD}`)).toContainText('1 appel(s)');
    await expect(page.getByTestId(`source-usage-${PROD}`)).not.toContainText('scénario');
  });

  test('🔴 4.4 e : `?source=` déplie CE système, dont l’adresse, l’authentification et le champ de la clé sont désignables', async ({ page }) => {
    await mock(page);
    await page.goto(`/connecteurs?source=${ESSAI}`);
    // Le système demandé est déplié, l'autre non.
    await expect(page.getByTestId(`source-${ESSAI}`)).toBeVisible();
    await expect(page.getByTestId(`source-${PROD}`)).toHaveCount(0);
    await expect(page.getByTestId(`connecteur-adresse-${ESSAI}`)).toHaveText('https://webhook.example');
    await expect(page.getByTestId(`connecteur-authentification-${ESSAI}`)).toContainText('ApiKey');
    await expect(page.getByTestId(`source-secret-${ESSAI}`)).toBeVisible();
  });

  test('🔴 4.4 e : `?appel=` déplie le système de l’appel et l’ouvre en édition, son « Essayer » et ses valeurs d’essai désignables', async ({ page }) => {
    await mock(page);
    await page.goto(`/connecteurs?appel=${RQ_ESSAI}`);
    await expect(page.getByTestId(`source-${ESSAI}`)).toBeVisible();
    await expect(page.getByTestId(`appel-essayer-${RQ_ESSAI}`)).toBeVisible();
    await expect(page.getByTestId(`appel-essayer-${RQ_ESSAI}`)).toContainText('Essayer');
    await expect(page.getByTestId(`appel-valeurs-${RQ_ESSAI}`)).toBeVisible();
    await expect(page.getByTestId(`source-${PROD}`)).toHaveCount(0);
  });

  test('🔴 4.4 e : sans clé enregistrée, le bouton dit « Enregistrer la clé », et Entrée enregistre', async ({ page }) => {
    await mock(page);
    const patches: unknown[] = [];
    // La dernière route posée l'emporte : ce système-là n'a pas encore de clé.
    await page.route('**/api/backend/**/agent-sources**', async (route) => {
      if (route.request().method() === 'PATCH') { patches.push(route.request().postDataJSON()); return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }); }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sources: [{ ...SOURCES[1], aAuthentification: false }] }) });
    });
    await page.goto(`/connecteurs?source=${ESSAI}`);
    await expect(page.getByTestId(`connecteur-cle-enregistrer-${ESSAI}`)).toHaveText('Enregistrer la clé');
    await page.getByTestId(`source-secret-${ESSAI}`).fill('cle-d-essai');
    await page.getByTestId(`source-secret-${ESSAI}`).press('Enter');
    await expect.poll(() => patches.length).toBe(1);
    expect(patches[0]).toMatchObject({ authSecret: 'cle-d-essai' });
    // L'aide sous le champ nomme le même bouton (relecture de la 4.4 e : elle disait encore « Remplacer »).
    await expect(page.getByTestId(`source-secret-aide-${ESSAI}`)).toContainText('« Enregistrer la clé »');
  });

  test('🔴 4.4 f : `?appel=` ne déplie qu’une fois : le système que la personne déplie ensuite reste ouvert après une écriture', async ({ page }) => {
    await mock(page);
    await page.goto(`/connecteurs?appel=${RQ_ESSAI}`);
    // Le contenu d'un système (`source-<id>`) n'existe que déplié ; son cadre, toujours.
    await expect(page.getByTestId(`source-${ESSAI}`)).toBeVisible();
    await page.getByTestId(`source-ligne-${PROD}`).click();
    await expect(page.getByTestId(`source-${PROD}`)).toBeVisible();
    await page.getByTestId(`requete-editer-${RQ_PROD}`).click();
    await page.getByTestId('requete-enregistrer').click();
    // Après l'écriture, la page relit ses appels (et leurs systèmes) : l'adresse ne redéplie pas le système d'essai.
    await page.waitForTimeout(800);
    await expect(page.getByTestId(`source-${PROD}`)).toBeVisible();
    await expect(page.getByTestId(`source-${ESSAI}`)).toHaveCount(0);
  });

  test('🔴 4.4 f : une clé déjà enregistrée ne se remplace pas par Entrée, seulement par « Remplacer »', async ({ page }) => {
    await mock(page);
    const patches: unknown[] = [];
    await page.route('**/api/backend/**/agent-sources**', async (route) => {
      if (route.request().method() === 'PATCH') { patches.push(route.request().postDataJSON()); return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }); }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sources: [SOURCES[1]] }) });
    });
    await page.goto(`/connecteurs?source=${ESSAI}`);
    await expect(page.getByTestId(`connecteur-cle-enregistrer-${ESSAI}`)).toHaveText('Remplacer');
    await page.getByTestId(`source-secret-${ESSAI}`).fill('une-autre-cle');
    await page.getByTestId(`source-secret-${ESSAI}`).press('Enter');
    await page.waitForTimeout(800);
    expect(patches).toEqual([]);
    await page.getByTestId(`connecteur-cle-enregistrer-${ESSAI}`).click();
    await expect.poll(() => patches.length).toBe(1);
  });

  test('🔴 le bloc « Appel API » nomme le système de chaque appel', async ({ page }) => {
    await mock(page);
    await page.goto('/workflows?open=wf1');
    await page.locator('.react-flow__node').first().click();
    const choix = page.getByTestId('http-node-requete');
    await expect(choix.locator(`option[value="${RQ_ESSAI}"]`)).toHaveText('declarer l’appel (test webhook, POST /api/data/t9-kal-whatsapp-asb-post)');
    await expect(choix.locator(`option[value="${RQ_PROD}"]`)).toHaveText('déclarer l’appel (connection T9 prod, POST /api/data/t9-kal-whatsapp-asb-post)');
  });
});
