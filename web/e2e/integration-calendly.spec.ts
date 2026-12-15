import { test, expect, type Page } from './aide/test';

/**
 * TOOLS > INTÉGRATIONS > CALENDLY, CE QUE LES RELANCES ONT DÉCIDÉ (pilote Calendly du CSM, lot E), devant un serveur simulé :
 * le résumé sur sept jours et les relances à regarder, dits en clair. La route qui le rend est prouvée côté serveur
 * (`tests/http-integration-calendly.test.ts`) ; ici, ce que la carte MONTRE, et rien quand l'API n'en dit rien.
 */
const ADMIN = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };
const COMPTE = {
  compteId: '6b0f5c2e-3a41-4d8e-9c1a-2f7d8e9b4a10', nom: 'Cabinet Martin', portee: 'organization', abonnementEtat: 'actif',
  jetonRefuse: false, brancheLe: '2026-12-01T09:00:00.000Z', derniereReceptionLe: '2026-12-14T10:12:00.000Z',
  rdvSeptJours: 4, ignores: 0, dernierIgnoreLe: null,
};
const RELANCES = {
  parEtat: [
    { etat: 'relancee', motif: null, nombre: 3 },
    { etat: 'ignoree', motif: 'a_reserve', nombre: 2 },
    { etat: 'suspendue', motif: 'jeton_refuse', nombre: 1 },
  ],
  aRegarder: [{
    automationId: 'a1', automationNom: 'Relance sans RDV', contactId: 'c-42', contactNom: 'Marie Durand', contactNumero: '+33612345678',
    invitationLe: '2026-12-14T09:00:00.000Z', echeanceLe: '2026-12-15T09:00:00.000Z', etat: 'suspendue', motif: 'jeton_refuse',
    tentatives: 2, decideLe: '2026-12-15T09:03:00.000Z',
  }],
};

async function monter(page: Page, vue: Record<string, unknown>): Promise<void> {
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), ADMIN);
  await page.route('**/api/backend/**', async (route) => {
    const chemin = new URL(route.request().url()).pathname;
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin.endsWith('/integrations/calendly')) return json(vue);
    if (chemin.endsWith('/integrations/batch')) return json({ branche: false });
    if (chemin.endsWith('/settings')) return json({ timezone: 'Europe/Paris' });
    if (chemin.endsWith('/unread-count')) return json({ count: 0 });
    if (chemin.endsWith('/me')) return json({ email: ADMIN.email, name: 'Jean Test', role: 'admin' });
    return json({});
  });
}

test.describe('Calendly : ce que les relances ont décidé', () => {
  test('🔴 le résumé sur sept jours et la relance à regarder, dits en clair, le contact avec son numéro', async ({ page }) => {
    await monter(page, { disponible: true, comptes: [COMPTE], relances: RELANCES });
    await page.goto('/integrations#integration-calendly');
    const relances = page.getByTestId('integration-calendly').getByTestId('calendly-relances');
    await expect(relances.getByTestId('calendly-relances-decisions')).toHaveText(
      'Sur sept jours : 3 relancées · 2 écartées (a réservé depuis l’invitation) · 1 suspendue (Calendly refuse le jeton)',
    );
    const ligne = relances.getByTestId('calendly-relance-a-regarder');
    await expect(ligne).toHaveCount(1);
    await expect(ligne).toContainText('Marie Durand (+33612345678) · « Relance sans RDV » · suspendue : Calendly refuse le jeton · échéance le');
  });

  test('aucune décision, ou une API d’avant le lot E : la carte ne parle pas des relances', async ({ page }) => {
    await monter(page, { disponible: true, comptes: [COMPTE], relances: { parEtat: [], aRegarder: [] } });
    await page.goto('/integrations#integration-calendly');
    const carte = page.getByTestId('integration-calendly');
    await expect(carte.getByTestId('calendly-compte')).toBeVisible();
    await expect(carte.getByTestId('calendly-relances')).toHaveCount(0);
  });

  test('une API plus ancienne que l’écran (sans le champ) : rien non plus, et la carte reste entière', async ({ page }) => {
    await monter(page, { disponible: true, comptes: [COMPTE] });
    await page.goto('/integrations#integration-calendly');
    const carte = page.getByTestId('integration-calendly');
    await expect(carte.getByTestId('calendly-compte')).toBeVisible();
    await expect(carte.getByTestId('calendly-relances')).toHaveCount(0);
  });
});
