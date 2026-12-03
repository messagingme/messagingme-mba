import { test, expect, type Page } from './aide/test';

/**
 * LE BLOC « ASSIGNER À UN GROUPE/AGENT » DANS L'ÉDITEUR (plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`,
 * lot 3, tâche 3.7). Ce que le moteur fait du groupe est tenu côté serveur (`tests/workflow-engine.test.ts`,
 * `tests/controle-du-fil-cablage.test.ts`) ; ici, l'éditeur : un choix écrit une seule cible dans le graphe enregistré,
 * un groupe supprimé est dit, et les groupes sont fermés en Pro avec l'offre qui les ouvre.
 */

const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };
const PRO = ['inbox', 'scenarios', 'statistiques', 'email', 'console', 'assistants'];
const BUSINESS = [...PRO, 'agent_meta', 'aide', 'widget_personnalise', 'groupes'];
const limites = (utilisateurs: number) => ({
  utilisateurs, admins: null, contacts: 5000, envoisModelesMois: null, automations: null, suppressionsJour: null,
  adressesWebhook: 5, journalWebhooksJours: 30, conservationJours: 90, commissionPct: 15, badge: false, numeroInclus: true,
});
const GRILLE = {
  free: { fonctions: [], limites: { ...limites(1), badge: true, numeroInclus: false } },
  pro: { fonctions: PRO, limites: limites(3) },
  business: { fonctions: BUSINESS, limites: limites(5) },
  entreprise: { fonctions: BUSINESS, limites: { ...limites(5), utilisateurs: null } },
};
const vue = (offre: 'pro' | 'business') => ({
  offre, fonctions: offre === 'pro' ? PRO : BUSINESS, limites: limites(offre === 'pro' ? 3 : 5),
  usage: { envoisModelesMois: null, contacts: 10, automations: 1, membres: 2 }, grille: GRILLE,
  prixPro: { moisCentimes: 4900, anCentimes: 49000 }, suiteDuNumero: null, essai: { jours: 14, possible: false, finLe: null },
  sieges: null, prixSiege: { moisCentimes: 1500, anCentimes: 15000 }, upgradeUrl: 'https://console.e2e.test/offre',
});
const USERS = [
  { id: 'u-moi', email: 'admin@e2e.test', name: 'Moi', role: 'admin', disabled: false, pending: false, createdAt: '2026-09-01T00:00:00.000Z', lastLoginAt: null },
  { id: 'u-alice', email: 'alice@e2e.test', name: 'Alice', role: 'agent', disabled: false, pending: false, createdAt: '2026-09-02T00:00:00.000Z', lastLoginAt: null },
];
const GROUPES = [{ id: 'g-1', nom: 'Support', regle: 'tour_de_role', conversations: 0, membres: [] }];

type Donnees = Record<string, unknown>;

async function monter(page: Page, offre: 'pro' | 'business', donneesDuBloc: Donnees): Promise<Array<Record<string, unknown>>> {
  const sauvegardes: Array<Record<string, unknown>> = [];
  const graphe = {
    nodes: [
      { id: 'm', type: 'quick_message', position: { x: 0, y: 0 }, data: { body: 'Un conseiller arrive.' } },
      { id: 'h', type: 'inbox', position: { x: 320, y: 0 }, data: donneesDuBloc },
    ],
    edges: [{ id: 'e1', source: 'm', target: 'h' }],
  };
  const wf = { id: 'wf1', name: 'Scénario E2E', graph: graphe, createdAt: '', updatedAt: '' };
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname.replace('/api/backend', '');
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if ((req.method() === 'PUT' || req.method() === 'PATCH') && /\/workflows\/wf1/.test(chemin)) {
      sauvegardes.push((req.postDataJSON() ?? {}) as Record<string, unknown>);
      return json({ workflow: wf });
    }
    if (/\/workflows\/wf1$/.test(chemin)) return json({ workflow: wf });
    if (chemin.endsWith('/workflows')) return json({ workflows: [{ id: 'wf1', name: 'Scénario E2E', graph: graphe }] });
    if (chemin === '/tenants/t-e2e/offre') return json(vue(offre));
    // La route des groupes refuse en Pro, comme le serveur : l'écran ne doit même pas la lire.
    if (chemin === '/tenants/t-e2e/groupes') return offre === 'pro' ? json({ error: 'offre' }, 402) : json({ groupes: GROUPES });
    if (chemin === '/tenants/t-e2e/users') return json({ users: USERS });
    if (chemin.endsWith('/settings')) return json({ mbaEnabled: false, timezone: 'Europe/Paris', businessHours: {} });
    if (chemin.includes('/templates')) return json({ templates: [] });
    if (chemin.includes('/flows')) return json({ flows: [] });
    if (chemin.includes('/tags')) return json({ tags: [] });
    if (chemin.includes('/user-fields')) return json({ fields: [] });
    if (chemin.endsWith('/me')) return json({ email: 'admin@e2e.test', name: 'Moi', role: 'admin' });
    return json({});
  });
  await page.goto('/workflows?open=wf1');
  await page.locator('.react-flow__node[data-id="h"]').click();
  return sauvegardes;
}

/** Les données du bloc `h` dans le DERNIER graphe enregistré. */
function blocEnregistre(sauvegardes: Array<Record<string, unknown>>): Donnees {
  const g = sauvegardes[sauvegardes.length - 1]!.graph as { nodes: Array<{ id: string; data: Donnees }> };
  return g.nodes.find((n) => n.id === 'h')!.data;
}

test.describe('le bloc « Assigner à un groupe/agent » (lot 3 des groupes)', () => {
  test('🔴 choisir un groupe écrit le groupe SEUL ; revenir à un membre efface le groupe', async ({ page }) => {
    const sauvegardes = await monter(page, 'business', { assigneA: 'u-alice', assigneNom: 'Alice' });
    const choix = page.getByTestId('inbox-node-assignee');
    await expect(choix.locator('option[value="groupe:g-1"]')).toHaveText('Support');

    await choix.selectOption('groupe:g-1');
    await expect.poll(() => sauvegardes.length > 0 && blocEnregistre(sauvegardes).groupeA, { timeout: 8000 }).toBe('g-1');
    expect(blocEnregistre(sauvegardes)).toMatchObject({ groupeA: 'g-1', groupeNom: 'Support', assigneA: '', assigneNom: '' });

    await choix.selectOption('u-alice');
    await expect.poll(() => blocEnregistre(sauvegardes).assigneA, { timeout: 8000 }).toBe('u-alice');
    expect(blocEnregistre(sauvegardes)).toMatchObject({ groupeA: '', groupeNom: '', assigneA: 'u-alice', assigneNom: 'Alice' });
  });

  test('🔴 un groupe supprimé est dit : la conversation ira au pot commun', async ({ page }) => {
    await monter(page, 'business', { groupeA: 'g-9', groupeNom: 'Ventes' });
    await expect(page.getByTestId('inbox-node-assignee-parti')).toContainText(/Ventes/);
    await expect(page.getByTestId('inbox-node-assignee')).toHaveValue('');
  });

  test('en Pro : aucun groupe proposé, l’offre qui les ouvre est dite, et la route n’est pas lue', async ({ page }) => {
    const lectures: string[] = [];
    page.on('request', (r) => { if (r.url().includes('/groupes')) lectures.push(r.url()); });
    await monter(page, 'pro', {});
    await expect(page.getByTestId('inbox-node-groupes-fermes')).toContainText(/Business/);
    await expect(page.getByTestId('inbox-node-assignee').locator('option[value^="groupe:"]')).toHaveCount(0);
    await expect(page.getByTestId('inbox-node-assignee').locator('option[value="u-alice"]')).toHaveCount(1);
    expect(lectures).toEqual([]);
  });
});
