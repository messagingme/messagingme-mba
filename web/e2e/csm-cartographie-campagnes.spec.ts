import { test, expect } from './aide/test';
import { cleDEtiquette, TESTID_CSM } from '../lib/partage/cibles-console';

/**
 * LES REPÈRES DE LA CARTOGRAPHIE DES CAMPAGNES (parité des deux CSM, plan `2026-12-17-parite-cartographie-campagnes.md`,
 * décision 4) : ce que le CSM de la console ouvre et entoure. Une campagne par `?id=` (dans les archivées avec
 * `&archivee=1`), un segment enregistré par `?segment=` (les filtres ouverts, le segment appliqué), une étiquette par sa
 * clé dérivée de son nom.
 *
 * 🔴 Les paramètres se relisent à CHAQUE changement d'adresse, pas seulement au montage : le panneau emmène sans recharger
 * la page. Le changement se fait ici par `history.pushState`, que le routeur de Next suit comme une navigation du panneau.
 */
const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };

const counts = { total: 3, pending: 3, sending: 0, sent: 0, failed: 0, skipped: 0 };
const campagne = (id: string, name: string, o: Record<string, unknown> = {}) => ({
  id, name, category: 'marketing', status: 'draft', phoneNumberId: 'pn1', templateName: 'offre', templateLanguage: 'fr',
  workflowName: null, createdAt: '2026-12-10T09:00:00.000Z', scheduledAt: null, archivedAt: null, counts, ...o,
});
const ACTIVE = campagne('c-active', 'Offre de Noël');
/** Une campagne au fil de l'eau, en cours : la seule qui porte « Arrêter ». */
const AU_FIL = campagne('c-fil', 'Bienvenue aux inscrits', { status: 'running', webhookId: 'wh1', webhookName: 'Inscriptions' });
const ARCHIVEE = campagne('c-archivee', 'Soldes d’été', {
  status: 'completed', archivedAt: '2026-12-01T00:00:00.000Z', counts: { ...counts, pending: 0, sent: 3 },
});

/** Les listes que la page a demandées : `1` pour les archivées, `''` pour les actives. */
async function mockCampagnes(page: import('@playwright/test').Page): Promise<string[]> {
  const lectures: string[] = [];
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const url = new URL(route.request().url());
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    // La liste seule : la route du coût (`/stats/cost/campaigns`) finit aussi par `/campaigns`.
    if (url.pathname.endsWith('/tenants/t-e2e/campaigns')) {
      const archivees = url.searchParams.get('archived') === '1';
      lectures.push(archivees ? '1' : '');
      return json({ campaigns: archivees ? [ARCHIVEE] : [ACTIVE, AU_FIL] });
    }
    if (url.pathname.endsWith('/campaign-drafts')) return json({ drafts: [] });
    if (url.pathname.endsWith('/conversations/todo-count')) return json({ count: 0 });
    if (url.pathname.endsWith('/me')) return json({ email: 'admin@e2e.test', name: 'Jean Test', role: 'admin' });
    return json({});
  });
  return lectures;
}

test.describe('CSM : la campagne que l’adresse désigne', () => {
  test('🔴 une archivée s’ouvre dans la liste des archivées, sans lire d’abord les actives ; sa ligne et son bouton portent son id', async ({ page }) => {
    const lectures = await mockCampagnes(page);
    await page.goto('/campaigns?id=c-archivee&archivee=1');
    await expect(page.getByTestId(TESTID_CSM.campagneLigne('c-archivee'))).toBeVisible();
    await expect(page.getByRole('heading', { name: /Campagnes archivées/ })).toBeVisible();
    await expect(page.getByTestId(TESTID_CSM.campagneRestaurer('c-archivee'))).toHaveText('Restaurer');
    expect(lectures.length).toBeGreaterThan(0);
    expect(lectures.every((l) => l === '1')).toBe(true);
  });

  test('🔴 l’« Arrêter » d’une campagne au fil de l’eau : son cadre porte son id, le bouton garde son campaign-stop', async ({ page }) => {
    await mockCampagnes(page);
    await page.goto('/campaigns?id=c-fil');
    const cadre = page.getByTestId(TESTID_CSM.campagneArreter('c-fil'));
    await expect(cadre).toBeVisible();
    await expect(cadre.getByTestId('campaign-stop')).toHaveText('Arrêter');
    // Une seule campagne au fil de l'eau : un seul « Arrêter », et aucun cadre pour une autre campagne.
    await expect(page.getByTestId('campaign-stop')).toHaveCount(1);
    await expect(page.getByTestId(TESTID_CSM.campagneArreter('c-active'))).toHaveCount(0);
  });

  test('🔴 un changement d’adresse sans rechargement bascule d’une liste à l’autre, une fois par valeur', async ({ page }) => {
    await mockCampagnes(page);
    await page.goto('/campaigns');
    const active = page.getByTestId(TESTID_CSM.campagneLigne('c-active'));
    await expect(active).toBeVisible();
    // Un brouillon jamais envoyé : son « Lancer » et son « Supprimer » portent son id.
    await expect(page.getByTestId(TESTID_CSM.campagneLancer('c-active'))).toHaveText('Lancer');
    await expect(page.getByTestId(TESTID_CSM.campagneSupprimer('c-active'))).toHaveText('Supprimer');

    await page.evaluate(() => window.history.pushState(null, '', '/campaigns?id=c-archivee&archivee=1'));
    await expect(page.getByTestId(TESTID_CSM.campagneLigne('c-archivee'))).toBeVisible();
    await expect(active).toHaveCount(0);

    // La personne rebascule à la main : la même adresse ne la ramène pas de force.
    await page.getByRole('button', { name: 'Voir les campagnes actives' }).click();
    await expect(active).toBeVisible();

    // Une campagne active désignée ensuite : la liste des actives, sans paramètre d'archive.
    await page.getByRole('button', { name: 'Voir les archivées' }).click();
    await expect(page.getByTestId(TESTID_CSM.campagneLigne('c-archivee'))).toBeVisible();
    await page.evaluate(() => window.history.pushState(null, '', '/campaigns?id=c-active'));
    await expect(active).toBeVisible();
  });
});

const CONTACT = {
  id: 'ct1', profileName: 'Anna Vip', phoneE164: '+33600000001', bsuid: null, optInStatus: 'opted_in',
  tags: ['vip'], fields: {}, createdAt: '2026-01-01T00:00:00Z',
};
const SEGMENTS = [
  { id: 'sg-vip', nom: 'Clientes VIP', filtres: { tags: ['vip'] } },
  { id: 'sg-salon', nom: 'Salon', filtres: { tags: ['salon'] } },
];

/**
 * `segments` : les segments enregistrés que chaque lecture rend (par son rang, depuis 1) ; `retard` : combien de
 * millisecondes elle attend avant de répondre.
 */
async function mockContacts(
  page: import('@playwright/test').Page, segments: (lecture: number) => unknown[] = () => SEGMENTS,
  retard: (lecture: number) => number = () => 0,
): Promise<URLSearchParams[]> {
  const requetes: URLSearchParams[] = [];
  let lectures = 0;
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const url = new URL(route.request().url());
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (url.pathname.endsWith('/contacts/segments-enregistres')) {
      lectures += 1;
      const lecture = lectures;
      await new Promise((r) => setTimeout(r, retard(lecture)));
      return json({ segments: segments(lecture) });
    }
    if (url.pathname.endsWith('/conversations/todo-count')) return json({ count: 0 });
    if (url.pathname.endsWith('/contacts')) { requetes.push(url.searchParams); return json({ contacts: [CONTACT], total: 1 }); }
    if (url.pathname.endsWith('/user-fields')) return json({ fields: [] });
    if (url.pathname.endsWith('/tags')) return json({ tags: [] });
    if (url.pathname.endsWith('/me')) return json({ email: 'admin@e2e.test', name: 'Jean Test', role: 'admin' });
    return json({});
  });
  return requetes;
}

test.describe('CSM : le segment enregistré que l’adresse désigne', () => {
  test('🔴 au montage : les filtres s’ouvrent, le segment s’applique, son cadre et ses boutons portent son id', async ({ page }) => {
    const requetes = await mockContacts(page);
    await page.goto('/contacts?segment=sg-vip');
    const cadre = page.getByTestId(TESTID_CSM.segmentApplique('sg-vip'));
    await expect(cadre).toBeVisible();
    await expect(cadre.getByTestId('segment-choisi')).toContainText('Clientes VIP');
    await expect(page.getByTestId(TESTID_CSM.segmentRenommer('sg-vip'))).toHaveText('Renommer');
    await expect(page.getByTestId(TESTID_CSM.segmentSupprimer('sg-vip'))).toHaveText('Supprimer');
    // Le filtre est PARTI : sans ça, un cadre dessiné sur un segment jamais appliqué passerait le test.
    await expect.poll(() => requetes.some((q) => q.get('tags') === 'vip')).toBe(true);
  });

  test('🔴 un changement d’adresse sans rechargement ouvre les filtres et applique le segment, une fois par valeur', async ({ page }) => {
    const requetes = await mockContacts(page);
    await page.goto('/contacts');
    await expect(page.getByTestId('segments-enregistres')).toHaveCount(0);

    await page.evaluate(() => window.history.pushState(null, '', '/contacts?segment=sg-salon'));
    await expect(page.getByTestId(TESTID_CSM.segmentApplique('sg-salon'))).toBeVisible();
    await expect.poll(() => requetes.some((q) => q.get('tags') === 'salon')).toBe(true);

    // Une autre valeur : l'autre segment.
    await page.evaluate(() => window.history.pushState(null, '', '/contacts?segment=sg-vip'));
    await expect(page.getByTestId(TESTID_CSM.segmentApplique('sg-vip'))).toBeVisible();
    await expect.poll(() => requetes.at(-1)?.get('tags')).toBe('vip');

    // Consommée, la demande ne revient pas à la réouverture des filtres par-dessus ce que la personne pose ensuite.
    await page.getByTestId('contacts-toggle-filters').click();
    await page.getByTestId('contacts-toggle-filters').click();
    await expect(page.getByTestId('segments-enregistres')).toBeVisible();
    await expect(page.getByTestId(TESTID_CSM.segmentApplique('sg-vip'))).toHaveCount(0);
  });

  test('🔴 un segment que la première lecture n’a pas encore (le CSM vient de le créer) : la liste se relit, puis il s’applique', async ({ page }) => {
    const NEUF = { id: 'sg-neuf', nom: 'Cliqueurs du mois', filtres: { tags: ['cliqueurs'] } };
    // La relecture traîne : la page se redessine avant elle (la liste des contacts arrive), et l'absence ne se conclut
    // pas avant elle. Mesuré : sans cette garde, le segment arrivait dans la liste sans être appliqué.
    const requetes = await mockContacts(page, (lecture) => (lecture === 1 ? SEGMENTS : [...SEGMENTS, NEUF]), (lecture) => (lecture === 1 ? 0 : 1500));
    await page.goto('/contacts?segment=sg-neuf');
    await expect(page.getByTestId(TESTID_CSM.segmentApplique('sg-neuf'))).toBeVisible({ timeout: 10_000 });
    await expect.poll(() => requetes.some((q) => q.get('tags') === 'cliqueurs')).toBe(true);
  });
});

test.describe('CSM : une étiquette par sa clé', () => {
  test('🔴 la ligne et ses boutons portent la clé dérivée du nom, quels que soient ses caractères', async ({ page }) => {
    const NOMS = ['Clients : VIP', 'été', 'ete'];
    await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
    await page.route('**/api/backend/**', async (route) => {
      const url = new URL(route.request().url());
      const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
      if (url.pathname.endsWith('/tags')) return json({ tags: NOMS.map((tag, i) => ({ tag, count: i })) });
      if (url.pathname.endsWith('/conversations/todo-count')) return json({ count: 0 });
      if (url.pathname.endsWith('/me')) return json({ email: 'admin@e2e.test', name: 'Jean Test', role: 'admin' });
      return json({});
    });
    await page.goto('/tags');
    for (const nom of NOMS) {
      const ligne = page.getByTestId(TESTID_CSM.etiquetteLigne(cleDEtiquette(nom)));
      await expect(ligne, nom).toContainText(nom);
      await expect(ligne.getByTestId(TESTID_CSM.etiquetteSupprimer(cleDEtiquette(nom))), nom).toHaveText('Supprimer');
      await expect(ligne.getByTestId(TESTID_CSM.etiquetteRenommer(cleDEtiquette(nom))), nom).toHaveText('Renommer');
    }
    // « été » et « ete » : deux lignes, deux clés.
    await expect(page.locator('[data-testid^="etiquette-ligne-"]')).toHaveCount(3);
  });
});
