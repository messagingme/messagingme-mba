import { test, expect } from './aide/test';

/**
 * LE LIEN D'UNE CONVERSATION OUVRE SON ESPACE (`?c=<fil>&e=<espace>`, plan
 * `docs/superpowers/plans/2026-12-01-lien-conversation.md`, tâche 5).
 *
 * Le lien sort de la console (champ de la fiche, API, MCP, webhooks, e-mails) : il est ouvert par quelqu'un qui peut être
 * connecté à un AUTRE de ses espaces. L'écran bascule alors par la route du menu du compte, recharge, et ouvre le fil
 * DANS l'espace du lien. Un refus le dit, sans boucle ; un lien sans `e` (ceux d'avant) s'ouvre comme avant.
 *
 * La preuve est l'adresse appelée : le fil est demandé sous `/tenants/<espace du lien>/conversations/<fil>/messages`.
 */
const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };
const AUTRE = 't-autre';

const conv = (id: string) => ({
  id, waId: '33600000001', profileName: 'Alice Martin', lastPreview: 'bonjour', lastMessageAt: new Date().toISOString(),
  curseur: new Date().toISOString(), controlOwner: 'app_human', unread: false, urgente: false, traitee: false,
});

async function monter(page: import('@playwright/test').Page, o: { bascule: 'ok' | 'refus' }) {
  const appels: string[] = [];
  const bascules: string[] = [];
  await page.addInitScript((s) => {
    // Une seule fois : le rechargement qui suit la bascule doit garder la session NEUVE.
    if (!window.sessionStorage.getItem('e2e-session-posee')) {
      window.localStorage.setItem('mba.session', JSON.stringify(s));
      window.sessionStorage.setItem('e2e-session-posee', '1');
    }
  }, SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const chemin = new URL(url).pathname;
    appels.push(chemin);
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin.endsWith('/changer-espace')) {
      bascules.push(`${chemin}:${JSON.stringify(req.postDataJSON())}`);
      return o.bascule === 'ok'
        ? json({ token: 'e2e-token-autre', user: { email: SESSION.email, role: 'admin', tenantId: AUTRE } })
        : json({ error: 'espace inconnu' }, 404);
    }
    if (/\/conversations\/counts/.test(chemin)) {
      return json({ tout: 1, aTraiter: 1, urgentes: 0, signalees: 0, archivees: 0, traitees: 0, nonAffectees: 1, parMembre: [] });
    }
    if (/\/conversations\/[^/]+\/messages$/.test(chemin)) {
      return json({ waId: '33600000001', windowOpen: true, lastInboundAt: null, controlOwner: 'app_human', messages: [] });
    }
    // Chaque espace a son fil : celui du lien n'existe que dans l'autre espace.
    if (/\/conversations$/.test(chemin)) return json({ conversations: [conv(chemin.includes(`/tenants/${AUTRE}/`) ? 'c-lien' : 'c-ici')] });
    if (chemin.includes('/unread-count')) return json({ count: 0 });
    if (chemin.endsWith('/me')) return json({ email: SESSION.email, name: 'Jean Test', role: 'admin' });
    return json({});
  });
  return { appels, bascules };
}

test('🔴 un lien d’un autre espace bascule, recharge et ouvre le fil dans cet espace', async ({ page }) => {
  const { appels, bascules } = await monter(page, { bascule: 'ok' });
  await page.goto(`/inbox?c=c-lien&e=${AUTRE}`);
  await expect.poll(() => appels.some((c) => c === `/api/backend/tenants/${AUTRE}/conversations/c-lien/messages`)).toBe(true);
  expect(bascules).toEqual([`/api/backend/tenants/${SESSION.tenantId}/changer-espace:{"tenantId":"${AUTRE}"}`]);
  expect(await page.evaluate(() => JSON.parse(window.localStorage.getItem('mba.session') ?? '{}').tenantId)).toBe(AUTRE);
  // L'Inbox n'a rien lu dans l'ancien espace (ni liste, ni compteurs, ni fil) : elle attendait la bascule. Seul le
  // badge des non-lus du menu, qui appartient à la coquille de la console et suit la session en cours, a pu partir avant.
  expect(appels.filter((c) => c.includes(`/tenants/${SESSION.tenantId}/conversations`) && !c.endsWith('/unread-count'))).toEqual([]);
});

test('🔴 un espace refusé le dit, garde l’Inbox actuelle, et ne boucle pas', async ({ page }) => {
  const { bascules } = await monter(page, { bascule: 'refus' });
  await page.goto(`/inbox?c=c-lien&e=${AUTRE}`);
  await expect(page.getByTestId('inbox-lien-refuse')).toBeVisible();
  await expect(page.getByTestId('inbox-ligne-c-ici')).toBeVisible();
  // Laisser à une boucle éventuelle le temps de se montrer.
  await page.waitForTimeout(1500);
  expect(bascules).toHaveLength(1);
});

test('le lien de l’espace courant, et un lien d’avant sans espace, s’ouvrent sans bascule', async ({ page }) => {
  const { appels, bascules } = await monter(page, { bascule: 'ok' });
  await page.goto(`/inbox?c=c-ici&e=${SESSION.tenantId}`);
  await expect.poll(() => appels.includes(`/api/backend/tenants/${SESSION.tenantId}/conversations/c-ici/messages`)).toBe(true);
  await page.goto('/inbox?c=c-ici');
  await expect(page.getByTestId('inbox-ligne-c-ici')).toBeVisible();
  expect(bascules).toEqual([]);
  await expect(page.getByTestId('inbox-lien-refuse')).toHaveCount(0);
});
