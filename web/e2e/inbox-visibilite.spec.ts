import { test, expect, type Page } from './aide/test';

/**
 * L'INBOX SELON CE QUE CHAQUE RÔLE VOIT (plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`, lot 4, tâche
 * 4.5) : la section « Affectation » s'ouvre à tous les rôles quand l'API dit ce que chacun voit, ne montre que les lignes
 * que le serveur rend, et « Non affecté » seulement pour qui voit le pot commun ; « Je m'en occupe » pose aussitôt le nom.
 *
 * ⚠️ Le filtre est celui du SERVEUR (`tests/integration/inbox-visibilite.integration.test.ts`,
 * `tests/inbox-visibilite-routes.test.ts`) : ces tests vérifient que l'écran suit ce qu'il rend.
 */
const conv = (over: Record<string, unknown> = {}) => ({
  id: 'c1', waId: '33600000001', profileName: 'Alice Martin', lastPreview: 'coucou',
  lastMessageAt: '2026-08-21T10:00:00Z', controlOwner: 'app_human', unread: false,
  assignedTo: null, assignedToName: null, assignedToMe: false, assignedGroup: null, assignedGroupName: null, ...over,
});
const BASE = { tout: 2, aTraiter: 0, aTraiterNonLues: 0, urgentes: 0, signalees: 0, archivees: 0, traitees: 0, nonAffectees: 1 };
const MOI = { userId: 'u-moi', nom: 'Moi Agent', n: 1, nonLues: 0 };

async function monter(page: Page, o: { compteurs: Record<string, unknown>; conversation?: Record<string, unknown>; peutPrendre?: boolean }) {
  const prises: string[] = [];
  // L'état de la conversation, gardé comme le vrai serveur le garde : la liste rechargée après un geste le rend.
  const etat: Record<string, unknown> = conv(o.conversation);
  const session = { token: 'e2e-token', email: 'agent@e2e.test', role: 'agent', tenantId: 't-e2e' };
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), session);
  await page.route('**/api/backend/**', async (route) => {
    const url = new URL(route.request().url());
    const chemin = url.pathname.replace('/api/backend', '');
    const method = route.request().method();
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin.endsWith('/c1/assignee/moi') && method === 'POST') {
      prises.push(chemin);
      Object.assign(etat, { assignedTo: 'u-moi', assignedToName: 'Moi Agent', assignedToMe: true, peutPrendre: false, peutEcrire: true });
      return json({ conversationId: 'c1', assignee: 'u-moi', assigneeNom: 'Moi Agent' });
    }
    if (chemin.endsWith('/conversations/counts')) return json({ ...BASE, parMembre: [], parGroupe: [], ...o.compteurs });
    if (chemin.endsWith('/conversations/todo-count')) return json({ count: 0 });
    if (chemin.endsWith('/conversations')) {
      // Comme le vrai serveur : prise, elle quitte « Non affecté », et ce dossier rechargé ne la rend plus.
      const pot = url.searchParams.get('affectee') === 'aucune';
      return json({ conversations: pot && etat.assignedTo !== null ? [] : [etat], peutPrendre: o.peutPrendre ?? false });
    }
    if (chemin.endsWith('/c1/messages')) {
      return json({ waId: '33600000001', windowOpen: true, lastInboundAt: '2026-08-21T10:00:00Z', controlOwner: 'app_human', messages: [] });
    }
    if (chemin.endsWith('/me')) return json({ email: 'agent@e2e.test', name: 'Moi Agent', role: 'agent' });
    return json({});
  });
  return prises;
}

const lignesMembres = (page: Page) => page.getByTestId('inbox-dossiers').locator('[data-testid^="dossier-membre-"]');
const lignesGroupes = (page: Page) => page.getByTestId('inbox-dossiers').locator('[data-testid^="dossier-groupe-"]');

test.describe('Inbox : ce que voit chaque rôle (lot 4)', () => {
  test('🔴 un agent en « les siennes », sans le pot commun : son nom seul, ni « Non affecté » ni séparateur', async ({ page }) => {
    await monter(page, { compteurs: { voitNonAffectees: false, nonAffectees: 0, parMembre: [MOI] } });
    await page.goto('/inbox');
    await expect(page.getByTestId('inbox-titre-affectation')).toBeVisible();
    await expect(page.getByTestId('dossier-membre-u-moi')).toContainText('Moi Agent');
    await expect(lignesMembres(page)).toHaveCount(1);
    await expect(lignesGroupes(page)).toHaveCount(0);
    await expect(page.getByTestId('dossier-nonAffectees')).toHaveCount(0);
    await expect(page.getByTestId('inbox-separateur-affectation')).toHaveCount(0);
  });

  test('un agent en « collègues », pot commun coché : « Non affecté », son groupe, ses collègues', async ({ page }) => {
    await monter(page, {
      compteurs: {
        voitNonAffectees: true,
        parMembre: [MOI, { userId: 'u-coll', nom: 'Chloé Collègue', n: 2, nonLues: 1 }],
        parGroupe: [{ groupeId: 'g-1', nom: 'Support', n: 1, nonLues: 0 }],
      },
    });
    await page.goto('/inbox');
    await expect(page.getByTestId('dossier-nonAffectees')).toBeVisible();
    await expect(page.getByTestId('inbox-separateur-affectation')).toBeVisible();
    await expect(page.getByTestId('dossier-groupe-g-1')).toContainText(/Groupe Support|Group Support/);
    await expect(lignesMembres(page)).toHaveCount(2);
  });

  test('🔴 d’une API d’avant la visibilité, un agent ne voit pas la section : elle rendrait la charge de toute l’équipe', async ({ page }) => {
    await monter(page, { compteurs: { parMembre: [MOI, { userId: 'u-autre', nom: 'Autre Agent', n: 3, nonLues: 0 }] } });
    await page.goto('/inbox');
    await expect(page.getByTestId('inbox-titre-conversations')).toBeVisible();
    await expect(page.getByTestId('inbox-titre-affectation')).toHaveCount(0);
    await expect(lignesMembres(page)).toHaveCount(0);
  });

  test('🔴 « Je m’en occupe » depuis « Non affecté » : son nom tout de suite, et la réponse reste ouverte', async ({ page }) => {
    const prises = await monter(page, {
      compteurs: { voitNonAffectees: true, parMembre: [MOI] },
      conversation: { peutPrendre: true, peutEcrire: true },
      peutPrendre: true,
    });
    await page.goto('/inbox');
    await page.getByTestId('dossier-nonAffectees').click();
    await page.getByRole('button', { name: /Ouvrir la conversation|Open conversation/ }).click();
    await expect(page.getByTestId('assignment-badge')).toHaveText(/Non affectée|Unassigned/);

    await page.getByTestId('prendre-conversation').click();
    await expect.poll(() => prises.length, { timeout: 15_000 }).toBe(1);
    // Elle a quitté « Non affecté » : la liste rechargée ne la rend plus, l'écran garde son nouvel état.
    await expect(page.getByTestId('assignment-badge')).toHaveText('Moi Agent');
    await expect(page.getByTestId('assigned-elsewhere')).toHaveCount(0);
  });
});
