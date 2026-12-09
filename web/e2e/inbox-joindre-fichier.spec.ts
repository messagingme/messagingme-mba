import { test, expect } from './aide/test';

/**
 * E2E : JOINDRE UN FICHIER À UNE RÉPONSE DE L'INBOX (2026-12-09). Le trombone de la barre ouvre la fenêtre ; un PDF de la
 * médiathèque se choisit, la légende reprend le brouillon de la barre, et l'envoi poste l'adresse du fichier et la
 * légende à `.../send-file`. Backend intercepté, comme les autres specs de l'Inbox.
 */
const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };
const CONVERSATIONS = [
  { id: 'c1', waId: '33600000001', profileName: 'Alice', lastPreview: 'coucou', lastMessageAt: '2026-08-15T11:00:00Z', controlOwner: 'app_human', unread: false },
];
const PDF_URL = 'https://api.example/m/0123456789abcdefghjkmnpqrs.pdf';
const FICHIERS = [
  { id: 'f1', code: '0123456789abcdefghjkmnpqrs', mime: 'application/pdf', taille: 120_000, nom: 'Devis 42.pdf', createdAt: '2026-12-01T10:00:00Z', url: PDF_URL },
];

async function mock(page: import('@playwright/test').Page, envois: unknown[]) {
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const url = route.request().url();
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (url.includes('/conversations/unread-count')) return json({ count: 0 });
    if (/\/conversations\/c1\/send-file$/.test(url) && route.request().method() === 'POST') {
      envois.push(route.request().postDataJSON());
      return json({ messageId: 'wamid.PJ', journal: 'recorded' });
    }
    if (url.split('?')[0]!.endsWith('/rcs/media')) return json({ fichiers: FICHIERS, occupation: 120_000, quota: null });
    if (url.split('?')[0]!.endsWith('/conversations')) return json({ conversations: CONVERSATIONS });
    if (url.includes('/messages')) {
      return json({
        waId: '33600000001', windowOpen: true, lastInboundAt: '2026-08-15T11:00:00Z', controlOwner: 'app_human',
        messages: [{ id: 'm1', direction: 'in', type: 'text', body: 'coucou', buttonPayload: null, createdAt: '2026-08-15T11:00:00Z' }],
      });
    }
    if (url.includes('/templates')) return json({ templates: [] });
    if (url.endsWith('/me')) return json({ email: 'admin@e2e.test', name: 'Jean Test', role: 'admin' });
    return json({});
  });
}

test('le trombone envoie un PDF de la médiathèque avec la légende tapée dans la barre', async ({ page }) => {
  const envois: unknown[] = [];
  await mock(page, envois);
  await page.goto('/inbox');
  await page.getByRole('button', { name: /Ouvrir la conversation|Open conversation/ }).first().click();
  await page.getByTestId('zone-saisie').fill('Voici votre devis');
  // Le fil se recharge toutes les 4 s : un clic pendant un re-rendu peut se perdre, on réessaie jusqu'à voir la fenêtre.
  await expect(async () => {
    await page.getByTestId('inbox-joindre-fichier').click();
    await expect(page.getByTestId('joindre-fichier-legende')).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });

  await expect(page.getByTestId('joindre-fichier-legende')).toHaveValue('Voici votre devis');
  await expect(page.getByTestId('joindre-fichier-envoyer')).toBeDisabled();

  await page.getByTestId('joindre-fichier-mediatheque-ouvrir').click();
  await page.getByTestId('joindre-fichier-mediatheque-fichier').click();
  await expect(page.getByTestId('joindre-fichier-choisi')).toHaveText('Devis 42.pdf');

  await page.getByTestId('joindre-fichier-legende').fill('Voici votre devis n° 42');
  await page.getByTestId('joindre-fichier-envoyer').click();

  await expect.poll(() => envois.length).toBe(1);
  expect(envois[0]).toEqual({ fichier: PDF_URL, legende: 'Voici votre devis n° 42' });
  // Parti avec le fichier, le brouillon quitte la barre, et la fenêtre se ferme.
  await expect(page.getByTestId('joindre-fichier-legende')).toHaveCount(0);
  await expect(page.getByTestId('zone-saisie')).toHaveValue('');
});

test('une légende vidée dans la fenêtre laisse le brouillon dans la barre', async ({ page }) => {
  const envois: unknown[] = [];
  await mock(page, envois);
  await page.goto('/inbox');
  await page.getByRole('button', { name: /Ouvrir la conversation|Open conversation/ }).first().click();
  await page.getByTestId('zone-saisie').fill('Je vous rappelle demain');
  await expect(async () => {
    await page.getByTestId('inbox-joindre-fichier').click();
    await expect(page.getByTestId('joindre-fichier-legende')).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await page.getByTestId('joindre-fichier-mediatheque-ouvrir').click();
  await page.getByTestId('joindre-fichier-mediatheque-fichier').click();
  await page.getByTestId('joindre-fichier-legende').fill('');
  await page.getByTestId('joindre-fichier-envoyer').click();
  await expect.poll(() => envois.length).toBe(1);
  expect(envois[0]).toEqual({ fichier: PDF_URL });
  await expect(page.getByTestId('zone-saisie')).toHaveValue('Je vous rappelle demain');
});
