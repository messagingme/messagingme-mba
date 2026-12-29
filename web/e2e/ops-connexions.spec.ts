import { test, expect } from './aide/test';

/**
 * L'ONGLET « CONNEXIONS » DE `/ops` (le parcours de connexion disséqué ; routes `GET /ops/parcours-connexion` et
 * `/ops/parcours-connexion/:tenantId`, tenues côté serveur par `tests/parcours-connexion.test.ts` et
 * `tests/integration/parcours-connexion.integration.test.ts`).
 *
 * Ce que ces tests protègent à l'écran : la liste avec ses passages et ses échecs, la frise ouverte d'un clic avec les
 * attentes de Claude regroupées, la fenêtre demandée à la route, et une API plus ancienne qui dit « pas encore disponible ».
 */
const SESSION_OPS = { token: 'session-ops-e2e', email: 'exploitant@e2e.test' };
const P1XEL = {
  tenantId: 'aaaaaaaa-0000-4000-8000-000000000001', nom: 'p1xel', debutLe: '2026-12-15T18:08:10.000Z',
  dernierLe: '2026-12-15T18:22:49.000Z', derniere: 'numero.connecte', connecteLe: '2026-12-15T18:22:49.000Z', echecs: 1,
  passages: ['console'],
};
/** Né d'un outil d'IA (q385vs, 2026-12-24) : aucun numéro commencé, il paraît quand même. */
const OUTIL = {
  tenantId: 'aaaaaaaa-0000-4000-8000-000000000002', nom: 'Espace d’un outil', debutLe: '2026-12-24T10:26:42.000Z',
  dernierLe: '2026-12-24T10:26:42.000Z', derniere: 'espace.ne_d_un_outil', connecteLe: null, echecs: 0,
  passages: ['claude'], outil: { nom: 'Outil tiers' },
};
const JAMAIS = { ...OUTIL, tenantId: 'aaaaaaaa-0000-4000-8000-000000000003', nom: 'Espace sans accord', outil: { nom: null } };
/** Relié puis déconnecté (na6q6t, 2026-12-29), et un numéro repris sans trace au journal. */
const PARTI = {
  tenantId: 'aaaaaaaa-0000-4000-8000-000000000004', nom: 'Espace parti', debutLe: '2026-12-28T23:02:51.000Z',
  dernierLe: '2026-12-28T23:30:28.000Z', derniere: 'numero.deconnecte', connecteLe: '2026-12-28T23:09:26.000Z', echecs: 0,
  passages: ['console'], numeroParti: { le: '2026-12-28T23:30:28.000Z' },
};
const REPRIS = { ...PARTI, tenantId: 'aaaaaaaa-0000-4000-8000-000000000005', nom: 'Numéro repris', derniere: 'numero.connecte', numeroParti: { le: null } };
const FRISE_OUTIL = {
  tronquee: false,
  etapes: [
    { at: '2026-12-24T10:26:42.000Z', action: 'espace.ne_d_un_outil', passage: 'claude', detail: {} },
    { at: '2026-12-24T10:26:49.000Z', action: 'oauth.autorise', passage: 'claude', detail: { client: 'Outil tiers', scopes: ['mcp:read'] }, appareil: 'Windows · Edge' },
  ],
};
const FRISE = {
  tronquee: false,
  etapes: [
    { at: '2026-12-15T17:08:04.000Z', action: 'numero.fenetre_ouverte', passage: 'console', detail: {} },
    { at: '2026-12-15T18:08:10.000Z', action: 'numero.fenetre_annulee', passage: 'console', detail: { ecran: 'PHONE_NUMBER_SETUP' } },
    { at: '2026-12-15T18:10:00.000Z', action: 'mcp.watch_whatsapp_connection', passage: 'claude', detail: { ecran: '/connecter-whatsapp' }, repetitions: 12, jusqua: '2026-12-15T18:15:00.000Z' },
    { at: '2026-12-15T18:19:28.000Z', action: 'numero.contact_perdu', passage: 'console', detail: {}, appareil: 'iPhone · Safari' },
    { at: '2026-12-15T18:22:49.000Z', action: 'numero.connecte', passage: 'console', detail: { coexistence: true } },
  ],
};

async function ouvrir(page: import('@playwright/test').Page, o: { status?: number } = {}) {
  const demandes: string[] = [];
  await page.addInitScript((s) => window.localStorage.setItem('mba.sessionOps', JSON.stringify(s)), SESSION_OPS);
  await page.route('**/api/backend/**', async (route) => {
    const url = new URL(route.request().url());
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (url.pathname.endsWith('/ops/parcours-connexion')) {
      demandes.push(`liste ${url.searchParams.get('jours') ?? ''}`);
      return o.status ? json({ error: 'non' }, o.status) : json({ espaces: [OUTIL, JAMAIS, P1XEL, PARTI, REPRIS], tronquee: false });
    }
    if (url.pathname.includes('/ops/parcours-connexion/')) {
      demandes.push('frise');
      return json(url.pathname.endsWith(OUTIL.tenantId) ? FRISE_OUTIL : FRISE);
    }
    return json({});
  });
  await page.goto('/ops?tab=connexions');
  return demandes;
}

test.describe('Ops : l’onglet Connexions', () => {
  test('🔴 la liste dit par où et combien d’échecs ; un clic ouvre la frise, les attentes de Claude regroupées', async ({ page }) => {
    const demandes = await ouvrir(page);
    await expect(page.getByTestId('mba-tab-connexions')).toHaveAttribute('aria-selected', 'true');
    const ligne = page.getByTestId(`ops-connexions-ligne-${P1XEL.tenantId}`);
    await expect(ligne).toContainText('p1xel');
    await expect(ligne).toContainText('console');
    await expect(ligne).toContainText('Numéro WhatsApp connecté');
    await ligne.click();
    const frise = page.getByTestId(`ops-frise-${P1XEL.tenantId}`);
    await expect(frise.getByTestId('ops-frise-etape')).toHaveCount(5);
    // Une heure et six secondes : Meta a coupé sa fenêtre, le client ne l'a pas fermée (2026-12-22).
    await expect(frise.getByTestId('ops-frise-fin')).toHaveText(['coupée par Meta au bout d’une heure']);
    await expect(frise).toContainText('L’outil d’IA attend la connexion × 12');
    await expect(frise).toContainText('Fenêtre de Meta sans retour');
    await expect(frise).toContainText('ecran=PHONE_NUMBER_SETUP');
    // L'appareil de l'étape, quand le journal l'a (2026-12-21) ; aucune étape n'est restée sans réponse ici.
    await expect(frise.getByTestId('ops-frise-appareil')).toHaveText(['iPhone · Safari']);
    await expect(frise.getByTestId('ops-frise-sans-reponse')).toHaveCount(0);
    // L'écran de la console sur une ligne de Claude ne s'affiche pas (essai 383).
    await expect(frise).not.toContainText('/connecter-whatsapp');
    expect(demandes).toEqual(['liste 7', 'frise']);
    await page.getByTestId('ops-connexions-jours').selectOption('30');
    // La liste rechargée remonte la frise encore ouverte, qui se redemande APRÈS elle : la dernière demande est souvent
    // « frise » (3 échecs sur 5 mesurés le 2026-12-17). Ce qui compte : la liste de 30 jours a été demandée.
    await expect.poll(() => demandes).toContain('liste 30');
  });

  test('🔴 un espace né d’un outil d’IA paraît sans numéro commencé, avec le nom de l’outil ; sa frise dit l’accord', async ({ page }) => {
    await ouvrir(page);
    const ligne = page.getByTestId(`ops-connexions-ligne-${OUTIL.tenantId}`);
    await expect(ligne.getByTestId('ops-connexions-outil')).toHaveText('venu par Outil tiers');
    await expect(ligne).toContainText('Numéro pas commencé');
    await expect(ligne).toContainText('outil d’IA (MCP)');
    await expect(ligne).toContainText('pas encore');
    await expect(page.getByTestId(`ops-connexions-ligne-${JAMAIS.tenantId}`).getByTestId('ops-connexions-outil'))
      .toHaveText('venu par un outil d’IA, sans l’autoriser');
    // Un espace né dans la console (ou lu par une API plus ancienne) n'a pas cette ligne.
    await expect(page.getByTestId(`ops-connexions-ligne-${P1XEL.tenantId}`).getByTestId('ops-connexions-outil')).toHaveCount(0);
    await ligne.click();
    const frise = page.getByTestId(`ops-frise-${OUTIL.tenantId}`);
    await expect(frise.getByTestId('ops-frise-etape')).toHaveCount(2);
    await expect(frise).toContainText('Espace né d’un outil d’IA');
    await expect(frise).toContainText('Outil d’IA autorisé');
    await expect(frise).toContainText('client=Outil tiers');
  });

  test('🔴 un numéro parti se dit : la date de sa déconnexion, ou « n’a plus de numéro » ; un numéro en place, rien', async ({ page }) => {
    await ouvrir(page);
    const parti = page.getByTestId(`ops-connexions-ligne-${PARTI.tenantId}`);
    await expect(parti).toContainText('Numéro WhatsApp déconnecté de l’espace');
    await expect(parti.getByTestId('ops-connexions-parti')).toContainText('déconnecté le');
    await expect(page.getByTestId(`ops-connexions-ligne-${REPRIS.tenantId}`).getByTestId('ops-connexions-parti')).toHaveText('n’a plus de numéro');
    await expect(page.getByTestId(`ops-connexions-ligne-${P1XEL.tenantId}`).getByTestId('ops-connexions-parti')).toHaveCount(0);
  });

  test('une API plus ancienne : l’onglet dit que la vue n’est pas encore là', async ({ page }) => {
    await ouvrir(page, { status: 404 });
    await expect(page.getByTestId('ops-connexions-erreur')).toContainText('pas encore disponible');
  });
});
