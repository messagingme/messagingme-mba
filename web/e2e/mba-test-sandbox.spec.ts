import { test, expect } from './aide/test';
import { mockMba, appelsMba } from './support/mba';

test.describe('MBA Paramètres : bac à sable', () => {
  test('🔴 le fil de conversation est SUIVI d’un message à l’autre', async ({ page }) => {
    // Sans réutilisation du `conversation_id` rendu par Meta, chaque message repartirait de zéro et on ne
    // testerait jamais ce qui compte : la tenue d'un fil (« et pour les vélos ? » après « les chiens ? »).
    let n = 0;
    const calls = await mockMba(page, {
      custom: async (route, method, url) => {
        if (method === 'POST' && url.includes('/mba/') && url.endsWith('/test')) {
          n += 1;
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ agent_response: `réponse ${n}`, conversation_id: 'conv-42' }),
          });
          return true;
        }
        return false;
      },
    });
    await page.goto('/mba/parametres?tab=test');

    await page.getByTestId('mba-test-input').fill('Les chiens sont-ils admis ?');
    await page.getByTestId('mba-test-send').click();
    await expect(page.getByTestId('mba-test-thread')).toContainText('réponse 1');
    expect(appelsMba(calls, 'POST', '/test')[0]?.body).toEqual({ message: 'Les chiens sont-ils admis ?' });

    await page.getByTestId('mba-test-input').fill('Et pour les vélos ?');
    await page.getByTestId('mba-test-send').click();
    await expect(page.getByTestId('mba-test-thread')).toContainText('réponse 2');
    await expect.poll(() => appelsMba(calls, 'POST', '/test')[1]?.body)
      .toEqual({ message: 'Et pour les vélos ?', conversationId: 'conv-42' });
  });

  test('le passage à un humain est signalé à l’écran', async ({ page }) => {
    await mockMba(page, { testReply: { agent_response: 'Je passe la main.', conversation_id: 'c1', handoff_reason: 'customer_request' } });
    await page.goto('/mba/parametres?tab=test');
    await page.getByTestId('mba-test-input').fill('Je veux parler à un conseiller.');
    await page.getByTestId('mba-test-send').click();
    await expect(page.getByTestId('mba-test-note')).toContainText('customer_request');
  });

  test('« nouvelle conversation » repart sans le fil précédent', async ({ page }) => {
    const calls = await mockMba(page);
    await page.goto('/mba/parametres?tab=test');
    await page.getByTestId('mba-test-input').fill('Bonjour');
    await page.getByTestId('mba-test-send').click();
    await expect(page.getByTestId('mba-test-thread')).toContainText('Bonjour');

    await page.getByTestId('mba-test-reset').click();
    await page.getByTestId('mba-test-input').fill('Rebonjour');
    await page.getByTestId('mba-test-send').click();
    await expect.poll(() => appelsMba(calls, 'POST', '/test').at(-1)?.body).toEqual({ message: 'Rebonjour' });
  });

  test('les essais précédents s’affichent au retour sur l’onglet, groupés par conversation', async ({ page }) => {
    // Du plus récent au plus ancien, comme le serveur les rend : la conversation c2, puis les deux tours de c1.
    const essai = (id: string, conversationId: string, message: string, reponse: string | null, raisonPassage: string | null = null) =>
      ({ id, conversationId, message, reponse, raisonPassage, raisonSansReponse: null, createdAt: '2026-12-04T10:00:00.000Z' });
    await mockMba(page, { essaisTest: [
      essai('e3', 'c2', 'Et le prix ?', '12 € par mois'),
      essai('e2', 'c1', 'Je veux un conseiller', null, 'customer_request'),
      essai('e1', 'c1', 'Bonjour', 'Bonjour, que puis-je faire ?'),
    ] });
    await page.goto('/mba/parametres?tab=test');

    const conversations = page.getByTestId('mba-test-conversation');
    await expect(conversations).toHaveCount(2);
    await expect(conversations.nth(0)).toContainText('Et le prix ?');
    await expect(conversations.nth(0)).toContainText('12 € par mois');
    // Les tours d'une conversation dans l'ordre joué, et la note du passage à un humain rejouée.
    await expect(conversations.nth(1)).toContainText(/Bonjour.*Je veux un conseiller/s);
    await expect(conversations.nth(1).getByTestId('mba-test-historique-note')).toContainText('customer_request');
    // La conversation en cours repart vide : on ne reprend pas une ancienne conversation chez Meta.
    await expect(page.getByTestId('mba-test-thread')).toContainText('Écrivez un message pour commencer.');
  });

  test('🔴 sans la route de l’historique (la console part chez Vercel avant l’API), l’onglet marche et ne dit rien', async ({ page }) => {
    await mockMba(page, {
      custom: async (route, _method, url) => {
        if (!url.includes('/test/essais')) return false;
        await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Route not found' }) });
        return true;
      },
    });
    await page.goto('/mba/parametres?tab=test');
    await page.getByTestId('mba-test-input').fill('Bonjour');
    await page.getByTestId('mba-test-send').click();
    await expect(page.getByTestId('mba-test-thread')).toContainText('Bonjour, comment puis-je aider ?');
    await expect(page.getByTestId('mba-test-error')).toHaveCount(0);
    await expect(page.getByTestId('mba-test-historique')).toHaveCount(0);
  });

  test('« nouvelle conversation » relit l’historique, sans rien effacer', async ({ page }) => {
    const calls = await mockMba(page);
    await page.goto('/mba/parametres?tab=test');
    await expect.poll(() => appelsMba(calls, 'GET', '/test/essais').length).toBe(1);
    await page.getByTestId('mba-test-input').fill('Bonjour');
    await page.getByTestId('mba-test-send').click();
    await expect(page.getByTestId('mba-test-thread')).toContainText('Bonjour, comment puis-je aider ?');

    await page.getByTestId('mba-test-reset').click();
    await expect.poll(() => appelsMba(calls, 'GET', '/test/essais').length).toBe(2);
    // Aucune route d'effacement n'existe, et l'écran n'en appelle aucune.
    expect(calls.filter((c) => c.method === 'DELETE')).toEqual([]);
  });
});
