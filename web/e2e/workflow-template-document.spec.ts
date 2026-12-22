import { test, expect } from './aide/test';

/**
 * E2E builder : le PDF d'un template à en-tête Document se voit et se choisit dans le bloc « Envoi template » (plan
 * `docs/superpowers/plans/2026-12-21-pdf-du-bloc-template.md`). Demandé par Julien le 2026-12-21 : dans un scénario HubSpot,
 * il voulait envoyer un PDF toujours le même et ne pouvait le régler nulle part dans le scénario.
 */
const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };

type Graph = { nodes: Array<Record<string, unknown>>; edges: Array<Record<string, unknown>> };

const AVEC_PDF = {
  id: 'T1', name: 'proposition_msh', status: 'APPROVED', category: 'MARKETING', language: 'fr',
  headerFormat: 'DOCUMENT', headerMediaUrl: 'https://cdn.example/exemple.pdf',
  body: 'Bonjour {{1}}, voici notre proposition.', buttons: [], isCarousel: false, editable: false,
};
const PDF_DU_BLOC = 'https://fichiers.exemple.fr/m/01j7zq8h3m4n5p6q7r8s9t0v2x.pdf';

function blocTemplate(id: string, data: Record<string, unknown> = {}) {
  return {
    id, type: 'template', position: { x: 0, y: 0 },
    data: { wfType: 'template', templateName: 'proposition_msh', language: 'fr', templateButtons: [], templateCards: [], ...data },
  };
}

async function monter(page: import('@playwright/test').Page, graph: Graph, hints: unknown[]) {
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  const wf = { id: 'wf1', name: 'Scénario E2E', graph, createdAt: '', updatedAt: '' };
  await page.route('**/api/backend/**', async (route) => {
    const url = route.request().url();
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (/\/workflows\/wf1$/.test(url)) return json({ workflow: wf });
    if (url.endsWith('/workflows')) return json({ workflows: [{ id: 'wf1', name: 'Scénario E2E', graph }] });
    if (url.includes('/param-hints')) return json({ hints });
    if (url.includes('/rcs/media')) {
      return json({ fichiers: [{ id: 'f1', code: '01j7zq8h3m4n5p6q7r8s9t0v2x', mime: 'application/pdf', taille: 1000, nom: 'Proposition MSH.pdf', createdAt: '', url: PDF_DU_BLOC }], occupation: 1000, quota: null });
    }
    if (url.includes('/email/accounts')) return json({ accounts: [] });
    if (url.includes('/email/templates')) return json({ templates: [] });
    if (url.includes('/templates')) return json({ templates: [AVEC_PDF] });
    if (url.includes('/flows')) return json({ flows: [] });
    if (url.includes('/tags')) return json({ tags: [] });
    if (url.includes('/user-fields/usage')) return json({ total: 0, parChamp: {} });
    if (url.includes('/user-fields')) return json({ fields: [{ key: 'hs_calc_document', label: 'PDF joint au dernier e-mail (HubSpot)', type: 'text' }] });
    if (url.endsWith('/me')) return json({ email: 'admin@e2e.test', name: 'Jean Test', role: 'admin' });
    return json({});
  });
}

test.describe('Builder : le PDF d’un template à en-tête Document', () => {
  test('sans choix, le PDF du template part et se voit ; la carte dit « document »', async ({ page }) => {
    await monter(page, { nodes: [blocTemplate('n1')], edges: [] }, []);
    await page.goto('/workflows?open=wf1');
    const carte = page.locator('.react-flow__node[data-id="n1"]');
    await expect(carte.getByTestId('node-apercu-document')).toHaveText('document');
    await carte.click();
    const section = page.getByTestId('template-node-document');
    await expect(section.getByTestId('template-node-document-aide')).toContainText('Le PDF du template part à tous');
    await expect(section.getByTestId('template-node-document-voir')).toHaveAttribute('href', 'https://cdn.example/exemple.pdf');
    await expect(section.getByTestId('template-node-document-image-mediatheque')).toBeVisible();
  });

  test('un PDF choisi : la carte le dit, le panneau donne son nom et propose de le retirer', async ({ page }) => {
    await monter(page, { nodes: [blocTemplate('n1', { documentUrl: PDF_DU_BLOC })], edges: [] }, []);
    await page.goto('/workflows?open=wf1');
    const carte = page.locator('.react-flow__node[data-id="n1"]');
    await expect(carte.getByTestId('node-apercu-document')).toHaveText('PDF choisi dans le bloc');
    await carte.click();
    const section = page.getByTestId('template-node-document');
    await expect(section.getByTestId('template-node-document-aide')).toContainText('Ce PDF part à la place de celui du template');
    await expect(section.getByTestId('template-node-document-voir')).toHaveCount(0);
    await expect(section.getByTestId('template-node-document-nom')).toHaveText('Proposition MSH.pdf');
    await expect(section.getByTestId('template-node-document-fichier-genre')).toHaveText('PDF joint');
    await section.getByTestId('template-node-document-image-clear').click();
    await expect(section.getByTestId('template-node-document-aide')).toContainText('Le PDF du template part à tous');
    await expect(carte.getByTestId('node-apercu-document')).toHaveText('document');
  });

  test('un template qui envoie le PDF de la fiche le dit, sans proposer d’autre PDF', async ({ page }) => {
    await monter(page, { nodes: [blocTemplate('n1')], edges: [] }, [{ position: 0, source: { type: 'field', key: 'hs_calc_document' } }]);
    await page.goto('/workflows?open=wf1');
    await page.locator('.react-flow__node[data-id="n1"]').click();
    const section = page.getByTestId('template-node-document');
    await expect(section.getByTestId('template-node-document-fiche')).toContainText('PDF joint au dernier e-mail (HubSpot)');
    await expect(section.getByTestId('template-node-document-image-mediatheque')).toHaveCount(0);
  });
});
