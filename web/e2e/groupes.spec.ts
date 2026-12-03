import { test, expect, type Page } from './aide/test';
import { repondre } from './aide/confirmation';

/**
 * LA CARTE GROUPES DE COMPTE & ÉQUIPE (plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`, lot 2).
 *
 * ⚠️ Le refus réel (admins seulement, Business et Entreprise) vient du SERVEUR (`tests/http-groupes.test.ts`). Ces tests
 * vérifient que l'écran dit la vérité : fermé en Pro, absent tant que l'API ne connaît pas la route, et chaque geste
 * envoyé tel que le serveur l'attend.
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
  entreprise: { fonctions: [...BUSINESS, 'analyse', 'publicites', 'chaines', 'crm', 'rcs', 'performance_lab'], limites: { ...limites(5), utilisateurs: null } },
};
const vue = (offre: 'pro' | 'business') => ({
  offre, fonctions: offre === 'pro' ? PRO : BUSINESS, limites: limites(offre === 'pro' ? 3 : 5),
  usage: { envoisModelesMois: null, contacts: 10, automations: 1, membres: 3 }, grille: GRILLE,
  prixPro: { moisCentimes: 4900, anCentimes: 49000 }, suiteDuNumero: null, essai: { jours: 14, possible: false, finLe: null },
  sieges: null, prixSiege: { moisCentimes: 1500, anCentimes: 15000 }, upgradeUrl: 'https://console.e2e.test/offre',
});
const USERS = [
  { id: 'u-moi', email: 'admin@e2e.test', name: 'Moi', role: 'admin', disabled: false, pending: false, createdAt: '2026-09-01T00:00:00.000Z', lastLoginAt: null },
  { id: 'u-agent', email: 'alice@e2e.test', name: 'Alice', role: 'agent', disabled: false, pending: false, createdAt: '2026-09-02T00:00:00.000Z', lastLoginAt: null },
  { id: 'u-manager', email: 'marc@e2e.test', name: 'Marc', role: 'manager', disabled: false, pending: false, createdAt: '2026-09-03T00:00:00.000Z', lastLoginAt: null },
];

interface Groupe { id: string; nom: string; regle: string; conversations: number; membres: Array<{ userId: string; nom: string; role: string; poids: number; desactive: boolean }> }

async function monter(page: Page, o: { offre?: 'pro' | 'business'; groupes?: Groupe[]; routeAbsente?: boolean } = {}) {
  const appels: Array<{ methode: string; chemin: string; corps: unknown }> = [];
  const lectures: string[] = [];
  const groupes: Groupe[] = structuredClone(o.groupes ?? []);
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname.replace('/api/backend', '');
    const methode = req.method();
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin.startsWith('/tenants/t-e2e/groupes')) {
      if (methode === 'GET') lectures.push(chemin);
      if (o.routeAbsente) return json({ error: 'Not Found' }, 404);
      const corps = methode === 'GET' || methode === 'DELETE' ? null : req.postDataJSON();
      if (methode !== 'GET') appels.push({ methode, chemin, corps });
      const [, , , , id, , userId] = chemin.split('/');
      if (methode === 'POST') {
        const g = { id: `g-${groupes.length + 1}`, nom: (corps as { nom: string }).nom, regle: 'aucune', conversations: 0, membres: [] };
        groupes.push(g);
        return json({ groupe: g }, 201);
      }
      const g = groupes.find((x) => x.id === id);
      if (methode === 'PUT' && g && userId) {
        const u = USERS.find((x) => x.id === userId)!;
        const poids = (corps as { poids?: number }).poids;
        const deja = g.membres.find((m) => m.userId === userId);
        if (deja) { if (poids !== undefined) deja.poids = poids; } else g.membres.push({ userId, nom: u.name, role: u.role, poids: poids ?? 100, desactive: false });
        return json({ groupeId: id, userId });
      }
      if (methode === 'DELETE' && g && userId) { g.membres = g.membres.filter((m) => m.userId !== userId); return json({ groupeId: id, userId }); }
      if (methode === 'DELETE' && g) { groupes.splice(groupes.indexOf(g), 1); return json({ groupeId: id, conversationsRendues: g.conversations }); }
      if (methode === 'PATCH' && g) { Object.assign(g, corps); return json({ groupe: g }); }
      return json({ groupes });
    }
    if (chemin === '/tenants/t-e2e/offre') return json(vue(o.offre ?? 'business'));
    if (chemin === '/tenants/t-e2e/users') return json({ users: USERS });
    if (chemin === '/tenants/t-e2e/nom') return json({ nom: 'Espace E2E' });
    if (chemin.endsWith('/me')) return json({ email: 'admin@e2e.test', name: 'Moi', role: 'admin' });
    return json({});
  });
  return Object.assign(appels, { lectures });
}

const GROUPE: Groupe = {
  id: 'g-1', nom: 'Sinistres', regle: 'hasard', conversations: 3,
  membres: [
    { userId: 'u-agent', nom: 'Alice', role: 'agent', poids: 100, desactive: false },
    { userId: 'u-manager', nom: 'Marc', role: 'manager', poids: 100, desactive: false },
  ],
};

test.describe('Compte & équipe : les groupes', () => {
  test('en Business, un admin crée un groupe, puis y met un agent', async ({ page }) => {
    const appels = await monter(page);
    await page.goto('/admin');
    await page.getByTestId('groupe-creer-nom').fill('  Sinistres ');
    await page.getByTestId('groupe-creer').click();
    await expect(page.getByTestId('groupe-g-1')).toContainText('Sinistres');
    expect(appels[0]).toEqual({ methode: 'POST', chemin: '/tenants/t-e2e/groupes', corps: { nom: 'Sinistres' } });
    await expect(page.getByTestId('groupes-fait')).toContainText('Modifier');
    await page.getByTestId('groupe-g-1').getByTestId('groupe-modifier').click();
    await page.getByTestId('groupe-membre-u-agent').getByRole('switch').check();
    // Rien ne part avant « Enregistrer ».
    expect(appels.length).toBe(1);
    await page.getByTestId('groupe-enregistrer').click();
    await expect.poll(() => appels.length).toBe(2);
    expect(appels[1]).toEqual({ methode: 'PUT', chemin: '/tenants/t-e2e/groupes/g-1/membres/u-agent', corps: {} });
    await expect(page.getByTestId('groupe-g-1')).toContainText('1 membre(s)');
    await expect(page.getByTestId('groupes-fait')).toContainText('« Sinistres » enregistré');
    await expect(page.getByTestId('groupe-edition')).toHaveCount(0);
  });

  test('🔴 en « Au hasard », un poids en face des seuls agents, et il part au serveur', async ({ page }) => {
    const appels = await monter(page, { groupes: [GROUPE] });
    await page.goto('/admin');
    await page.getByTestId('groupe-g-1').getByTestId('groupe-modifier').click();
    await expect(page.getByTestId('groupe-poids-u-agent')).toBeVisible();
    await expect(page.getByTestId('groupe-poids-u-manager')).toHaveCount(0);
    await page.getByTestId('groupe-poids-u-agent').fill('50');
    await page.getByTestId('groupe-enregistrer').click();
    await expect.poll(() => appels.length).toBe(1);
    expect(appels[0]).toEqual({ methode: 'PUT', chemin: '/tenants/t-e2e/groupes/g-1/membres/u-agent', corps: { poids: 50 } });
  });

  test('changer la règle envoie la règle, et « Chacun son tour » retire les poids', async ({ page }) => {
    const appels = await monter(page, { groupes: [GROUPE] });
    await page.goto('/admin');
    await page.getByTestId('groupe-g-1').getByTestId('groupe-modifier').click();
    await page.getByTestId('groupe-regle-tour_de_role').click();
    await expect(page.getByTestId('groupe-poids-u-agent')).toHaveCount(0);
    await page.getByTestId('groupe-nom').fill('Sinistres auto');
    await page.getByTestId('groupe-enregistrer').click();
    await expect.poll(() => appels.length).toBe(1);
    // Le nom et la règle partent dans le même envoi.
    expect(appels[0]).toEqual({ methode: 'PATCH', chemin: '/tenants/t-e2e/groupes/g-1', corps: { nom: 'Sinistres auto', regle: 'tour_de_role' } });
  });

  test('🔴 supprimer : la confirmation dit combien de conversations reviennent au pot commun', async ({ page }) => {
    const appels = await monter(page, { groupes: [GROUPE] });
    await page.goto('/admin');
    // « Supprimer » est sur la ligne du groupe, sans l'ouvrir.
    await page.getByTestId('groupe-g-1').getByTestId('groupe-supprimer').click();
    await repondre(page, true, '3 conversation(s)');
    await expect.poll(() => appels.length).toBe(1);
    expect(appels[0]).toMatchObject({ methode: 'DELETE', chemin: '/tenants/t-e2e/groupes/g-1' });
    await expect(page.getByTestId('groupe-g-1')).toHaveCount(0);
  });

  test('« Annuler » oublie le brouillon : rien n’est envoyé, le groupe reste tel quel', async ({ page }) => {
    const appels = await monter(page, { groupes: [GROUPE] });
    await page.goto('/admin');
    await page.getByTestId('groupe-g-1').getByTestId('groupe-modifier').click();
    await page.getByTestId('groupe-membre-u-agent').getByRole('switch').uncheck();
    await page.getByTestId('groupe-regle-aucune').click();
    await page.getByTestId('groupe-annuler').click();
    await expect(page.getByTestId('groupe-edition')).toHaveCount(0);
    await expect(page.getByTestId('groupe-g-1')).toContainText('2 membre(s)');
    expect(appels.length).toBe(0);
  });

  test('🔴 en Pro, la carte est fermée avec le lien vers l’offre, et la route n’est pas appelée', async ({ page }) => {
    const appels = await monter(page, { offre: 'pro' });
    await page.goto('/admin');
    await expect(page.getByTestId('carte-groupes-fermee')).toContainText('Business');
    await expect(page.getByTestId('carte-groupes')).toHaveCount(0);
    expect(appels.length).toBe(0);
    expect(appels.lectures).toEqual([]);
  });

  test('une API qui ne connaît pas encore la route : la carte ne s’affiche pas', async ({ page }) => {
    await monter(page, { routeAbsente: true });
    await page.goto('/admin');
    await expect(page.getByTestId('membre-nom-u-agent')).toBeVisible();
    await expect(page.getByTestId('carte-groupes')).toHaveCount(0);
    await expect(page.getByTestId('groupes-erreur')).toHaveCount(0);
  });
});
