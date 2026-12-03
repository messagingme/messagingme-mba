import { test, expect, type Page } from './aide/test';

/**
 * L'INBOX AVEC LES GROUPES (plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`, lot 3, tâche 3.8) : le
 * badge « Groupe <nom> », le menu qui propose les groupes puis les personnes, le dossier de chaque groupe sous
 * « Non affecté », et la barre de réponse ouverte par le drapeau du serveur.
 *
 * ⚠️ Les règles (qui affecte, qui écrit, qui prend) sont celles du SERVEUR (`tests/http-inbox-groupes.test.ts`,
 * `tests/inbox-assignment.test.ts`) : ces tests vérifient que l'écran suit ce qu'il dit.
 */
const conv = (over: Record<string, unknown> = {}) => ({
  id: 'c1', waId: '33600000001', profileName: 'Alice Martin', lastPreview: 'coucou',
  lastMessageAt: '2026-08-21T10:00:00Z', controlOwner: 'app_workflow', unread: false,
  assignedTo: null, assignedToName: null, assignedToMe: false, assignedGroup: null, assignedGroupName: null, ...over,
});
const COMPTES = {
  tout: 3, aTraiter: 0, aTraiterNonLues: 0, urgentes: 0, signalees: 0, archivees: 0, traitees: 0, nonAffectees: 1,
  parMembre: [{ userId: 'u-agent', nom: 'Bob Agent', n: 1, nonLues: 0 }],
  parGroupe: [{ groupeId: 'g-1', nom: 'Support', n: 2, nonLues: 1 }],
};

async function monter(page: Page, o: {
  role: string; conversation?: Record<string, unknown>;
  /** Ce que rend l'envoi au groupe : la personne que sa règle a choisie, ou le groupe qui garde la conversation. */
  envoi?: { assignee: string | null; assigneeNom: string | null; groupe: { id: string; nom: string } | null };
}) {
  const patches: Array<Record<string, unknown>> = [];
  const listes: string[] = [];
  // L'état de la conversation, gardé comme le vrai serveur le garde : la liste rechargée après un geste le rend.
  const etat: Record<string, unknown> = conv(o.conversation);
  const session = { token: 'e2e-token', email: 'moi@e2e.test', role: o.role, tenantId: 't-e2e' };
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), session);
  await page.route('**/api/backend/**', async (route) => {
    const url = new URL(route.request().url());
    const chemin = url.pathname.replace('/api/backend', '');
    const method = route.request().method();
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin.endsWith('/assignee') && method === 'PATCH') {
      const corps = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
      patches.push(corps);
      if ('groupe' in corps) {
        const envoi = o.envoi ?? { assignee: null, assigneeNom: null, groupe: { id: 'g-1', nom: 'Support' } };
        Object.assign(etat, { assignedTo: envoi.assignee, assignedToName: envoi.assigneeNom, assignedGroup: envoi.groupe?.id ?? null, assignedGroupName: envoi.groupe?.nom ?? null });
        return json({ conversationId: 'c1', ...envoi });
      }
      Object.assign(etat, { assignedTo: corps.assignee ?? null, assignedToName: corps.assignee ? 'Bob Agent' : null, assignedGroup: null, assignedGroupName: null });
      return json({ conversationId: 'c1', assignee: corps.assignee ?? null });
    }
    if (chemin.endsWith('/conversations/counts')) return json(COMPTES);
    if (chemin.endsWith('/conversations/todo-count')) return json({ count: 0 });
    if (chemin.endsWith('/conversations/membres-affectables')) {
      return json({ membres: [{ id: 'u-agent', nom: 'Bob Agent' }], groupes: [{ id: 'g-1', nom: 'Support' }, { id: 'g-2', nom: 'Sinistres' }] });
    }
    if (chemin.endsWith('/conversations')) {
      listes.push(url.search);
      return json({ conversations: [etat], peutPrendre: false });
    }
    if (chemin.endsWith('/c1/messages')) {
      return json({ waId: '33600000001', windowOpen: true, lastInboundAt: '2026-08-21T10:00:00Z', controlOwner: 'app_workflow', messages: [] });
    }
    if (chemin.endsWith('/me')) return json({ email: 'moi@e2e.test', name: 'Moi', role: o.role });
    return json({});
  });
  return Object.assign(patches, { listes });
}

async function ouvrir(page: Page) {
  await page.goto('/inbox');
  await page.getByRole('button', { name: /Ouvrir la conversation|Open conversation/ }).click();
}

test.describe('Inbox : les groupes (lot 3)', () => {
  test('🔴 le menu propose les groupes PUIS les personnes ; confier au groupe envoie `{ groupe }`, et le badge dit le groupe', async ({ page }) => {
    const patches = await monter(page, { role: 'manager' });
    await ouvrir(page);
    const menu = page.getByTestId('assignment-select');
    await expect(menu.locator('option:not([hidden])')).toHaveText(['Support', 'Sinistres', 'Bob Agent']);
    await expect(menu.locator('optgroup')).toHaveAttribute('label', /Groupes|Groups/);
    await expect(page.getByTestId('assignment-badge')).toHaveText(/Non affectée|Unassigned/);

    await menu.selectOption('groupe:g-1');
    await expect.poll(() => patches.length, { timeout: 15_000 }).toBe(1);
    expect(patches[0]).toEqual({ groupe: 'g-1' });
    await expect(page.getByTestId('assignment-badge')).toHaveText(/Groupe Support|Group Support/);
  });

  test('la règle du groupe a choisi quelqu’un : le badge dit la personne, pas le groupe', async ({ page }) => {
    await monter(page, { role: 'manager', envoi: { assignee: 'u-agent', assigneeNom: 'Bob Agent', groupe: null } });
    await ouvrir(page);
    await page.getByTestId('assignment-select').selectOption('groupe:g-2');
    await expect(page.getByTestId('assignment-badge')).toHaveText('Bob Agent');
  });

  test('une conversation que garde un groupe : badge du groupe, « Désaffecter » proposé, ce groupe-là non', async ({ page }) => {
    await monter(page, { role: 'manager', conversation: { assignedGroup: 'g-1', assignedGroupName: 'Support' } });
    await ouvrir(page);
    await expect(page.getByTestId('assignment-badge')).toHaveText(/Groupe Support|Group Support/);
    const options = page.getByTestId('assignment-select').locator('option:not([hidden])');
    await expect(options).toHaveText([/Désaffecter|Unassign/, 'Sinistres', 'Bob Agent']);
  });

  test('🔴 le menu de gauche : un séparateur, puis une ligne par groupe, qui ouvre son dossier', async ({ page }) => {
    const appels = await monter(page, { role: 'manager' });
    await page.goto('/inbox');
    await expect(page.getByTestId('inbox-separateur-affectation')).toBeVisible();
    const ligne = page.getByTestId('dossier-groupe-g-1');
    await expect(ligne).toContainText(/Groupe Support|Group Support/);
    await expect(page.getByTestId('dossier-n-groupe-g-1')).toHaveText('(2)');
    // Une conversation au message pas encore ouvert : la ligne est en gras, comme celle d'un collaborateur.
    await expect(ligne).toHaveAttribute('data-non-lues', 'true');
    await ligne.click();
    await expect.poll(() => appels.listes.some((q) => new URLSearchParams(q).get('groupe') === 'g-1'), { timeout: 15_000 }).toBe(true);
    await expect(page.getByTestId('inbox-titre-dossier')).toContainText(/Groupe Support|Group Support/);
  });

  test('🔴 un agent membre du groupe : la barre de réponse est ouverte et il peut prendre la conversation', async ({ page }) => {
    await monter(page, { role: 'agent', conversation: { assignedGroup: 'g-1', assignedGroupName: 'Support', peutEcrire: true, peutPrendre: true, peutAffecter: false } });
    await ouvrir(page);
    await expect(page.getByTestId('prendre-conversation')).toBeVisible();
    await expect(page.getByTestId('assigned-elsewhere')).toHaveCount(0);
  });

  test('🔴 un agent hors du groupe : la barre de réponse dit à quel groupe la conversation est confiée', async ({ page }) => {
    await monter(page, { role: 'agent', conversation: { assignedGroup: 'g-1', assignedGroupName: 'Support', peutEcrire: false, peutPrendre: false, peutAffecter: false } });
    await ouvrir(page);
    await expect(page.getByTestId('assigned-elsewhere')).toContainText(/groupe Support|Support group/);
    await expect(page.getByTestId('prendre-conversation')).toHaveCount(0);
  });
});
