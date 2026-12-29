import { test, expect } from './aide/test';

/**
 * UN MESSAGE QUE LE CLIENT MODIFIE OU SUPPRIME (2026-12-29) : l'Inbox affichait `[edit]` et `[revoke]`. La règle est tenue par
 * `tests/messages-modifies.test.ts` ; ici, ce que l'équipe voit.
 */
const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };
const CONV = {
  id: 'c1', waId: '33600000001', profileName: 'Alice', lastPreview: 'Je viens à 10 h', lastMessageAt: '2026-12-29T10:00:00Z',
  controlOwner: 'app_human', unread: false, curseur: '2026-12-29T10:00:00Z', signaleeMain: false,
};
const recu = (n: number, id: string, o: Record<string, unknown> = {}) => ({
  id: `m-${id}`, metaMessageId: `wamid.${id}`, direction: 'in', type: 'text', body: null, buttonPayload: null, channel: 'whatsapp',
  createdAt: `2026-12-29T09:0${n}:00Z`, curseur: `2026-12-29T09:0${n}:00.000000Z`, ...o,
});
const MESSAGES = [
  recu(0, 'O', { body: 'Je viens à 9 h' }),
  recu(1, 'E', { type: 'edit', body: 'Je viens à 10 h', buttonPayload: 'wamid.O' }),
  recu(2, 'P', { body: 'Mon numéro de carte' }),
  recu(3, 'R', { type: 'revoke', body: '[supprimé]', buttonPayload: 'wamid.P' }),
  recu(4, 'S', { type: 'revoke', body: '[supprimé]', buttonPayload: 'wamid.avant-le-fil' }),
];

test('🔴 la correction à la place de l’original, la suppression dite sur son message, aucun identifiant technique à l’écran', async ({ page }) => {
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const url = route.request().url();
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (/\/conversations\/counts/.test(url)) return json({ tout: 1, aTraiter: 1, signalees: 0, archivees: 0, traitees: 0, nonAffectees: 1, parMembre: [] });
    if (url.endsWith('/c1/messages')) return json({ messages: MESSAGES, windowOpen: true, controlOwner: 'app_human' });
    if (/\/conversations\?|\/conversations$/.test(url)) return json({ conversations: [CONV] });
    if (url.includes('/users')) return json({ users: [] });
    if (url.includes('/unread-count')) return json({ count: 0 });
    if (url.endsWith('/me')) return json({ email: SESSION.email, name: 'Jean Test', role: 'admin' });
    return json({});
  });
  await page.goto('/inbox');
  await page.getByRole('button', { name: /Ouvrir la conversation|Open conversation/ }).first().click();
  const fil = page.getByTestId('fil-messages');
  await expect(fil.getByText('Je viens à 10 h')).toBeVisible();
  await expect(fil.getByTestId('message-modifie')).toHaveCount(1);
  await expect(fil.getByText('Je viens à 9 h')).toHaveCount(0);
  await expect(fil.getByText('Mon numéro de carte')).toBeVisible();
  await expect(fil.getByTestId('message-supprime')).toHaveCount(1);
  // Celle dont l'original n'est pas à l'écran garde sa ligne.
  await expect(fil.getByText(/Message supprimé par le client|Message deleted by the customer/)).toHaveCount(1);
  await expect(fil).not.toContainText(/wamid|\[edit\]|\[revoke\]|\[supprimé\]/);
});
