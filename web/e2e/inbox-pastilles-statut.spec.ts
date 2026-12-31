import { test, expect } from './aide/test';

/**
 * 🔴 UN GESTE DE RANGEMENT SE VOIT DANS L'EN-TÊTE DE LA CONVERSATION (Julien, 2026-11-10 : « quand on met Traité dans
 * une conversation, il faut qu'on voie un badge Traité, sinon on a l'impression qu'il ne s'est rien passé »).
 *
 * Ce que seul un test de bout en bout voit : le menu « Ranger dans… » retombe sur son libellé, et depuis « À traiter »
 * la conversation QUITTE la liste rechargée, qui ne peut donc plus rien dire d'elle. Le faux serveur suit l'état comme
 * le vrai : une conversation traitée ou archivée sort des dossiers qui l'excluent.
 */
const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };
const CONV = {
  id: 'c1', waId: '33600000001', profileName: 'Alice', lastPreview: 'bonjour',
  lastMessageAt: '2026-11-10T10:00:00Z', controlOwner: 'app_human', unread: false,
  curseur: '2026-11-10T10:00:00Z',
};

async function monter(page: import('@playwright/test').Page, dossier?: string) {
  const etat = { traitee: false, urgente: false, signaleeMain: false, archivee: false, enAttente: false, aTraiter: true };
  let owner = 'app_human';
  /** Le fil. `clientEcrit` y ajoute un message et lève les statuts, dans la même écriture, comme le serveur. */
  const message = (id: string, minute: string, body: string, type = 'text') => ({
    id, direction: 'in', type, body, buttonPayload: null, createdAt: `2026-11-10T10:${minute}:00.000Z`, curseur: `2026-11-10T10:${minute}:00.000001Z`,
  });
  const fil = [message('m1', '00', 'bonjour')];
  const clientEcrit = (body: string, type = 'text'): void => {
    fil.push(message(`m${fil.length + 1}`, String(fil.length).padStart(2, '0'), body, type));
    if (type !== 'reaction') { etat.enAttente = false; etat.traitee = false; etat.aTraiter = true; }
  };
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (/\/conversations\/counts/.test(url)) return json({ tout: 1, aTraiter: 1, enAttente: 0, signalees: 0, archivees: 0, nonAffectees: 1, parMembre: [] });
    if (req.method() === 'POST' && /\/c1\/traiter$/.test(url)) { etat.traitee = true; etat.urgente = false; etat.enAttente = false; etat.aTraiter = false; return json({ traitee: true }); }
    if (req.method() === 'POST' && /\/c1\/signaler$/.test(url)) { etat.signaleeMain = true; return json({ signalee: true }); }
    if (req.method() === 'POST' && /\/c1\/urgent$/.test(url)) { etat.urgente = true; return json({ urgente: true }); }
    if (req.method() === 'POST' && /\/c1\/archive$/.test(url)) { etat.archivee = true; etat.urgente = false; etat.enAttente = false; etat.aTraiter = false; return json({ archived: true }); }
    // « En attente » (0398) : elle retire « Traité », sort d'« À traiter », et garde l'urgence. Rendre le fil la lève.
    if (req.method() === 'POST' && /\/c1\/mettre-en-attente$/.test(url)) { etat.enAttente = true; etat.traitee = false; etat.aTraiter = false; return json({ enAttente: true }); }
    if (req.method() === 'POST' && /\/c1\/release$/.test(url)) { etat.enAttente = false; owner = 'app_workflow'; return json({ controlOwner: owner }); }
    if (/\/c1\/messages(\?|$)/.test(url)) {
      const apres = new URL(url).searchParams.get('afterId');
      return json({ messages: apres === null ? fil : fil.slice(fil.findIndex((m) => m.id === apres) + 1), windowOpen: true, controlOwner: owner });
    }
    if (/\/conversations\?|\/conversations$/.test(url)) {
      // « À traiter » exclut les traitées, tout dossier ordinaire exclut les archivées : la conversation SORT de la liste.
      const exclue = etat.archivee || (url.includes('aTraiter=1') && !etat.aTraiter) || (url.includes('enAttente=1') && !etat.enAttente);
      const visible = { traitee: etat.traitee, urgente: etat.urgente, signaleeMain: etat.signaleeMain, enAttente: etat.enAttente, aTraiter: etat.aTraiter };
      return json({ conversations: exclue ? [] : [{ ...CONV, controlOwner: owner, ...visible }] });
    }
    if (url.includes('/users')) return json({ users: [] });
    if (url.includes('/unread-count')) return json({ count: 0 });
    if (url.endsWith('/me')) return json({ email: SESSION.email, name: 'Jean Test', role: 'admin' });
    return json({});
  });
  await page.goto('/inbox');
  if (dossier) await page.getByTestId(`dossier-${dossier}`).click();
  await page.getByRole('button', { name: /Ouvrir la conversation|Open conversation/ }).first().click();
  await page.getByTestId('ranger-dans').waitFor();
  return { clientEcrit };
}

test.describe('Inbox : la pastille du statut dans l’en-tête', () => {
  test('🔴 « Traité » depuis « À traiter » : la conversation quitte la liste, sa pastille apparaît quand même', async ({ page }) => {
    await monter(page, 'aTraiter');
    await expect(page.getByTestId('thread-traitee')).toHaveCount(0);
    await page.getByTestId('ranger-dans').selectOption('traiter');
    await expect(page.getByTestId('thread-traitee')).toBeVisible();
    // Le menu propose désormais le geste inverse, plus « Traité » une seconde fois.
    const options = (await page.getByTestId('ranger-dans').locator('option').allTextContents()).slice(1);
    expect(options).toContain('Ne plus marquer traité');
    expect(options).not.toContain('Traité');
  });

  test('« Signalé » et « Marquer urgent » posent chacun leur pastille', async ({ page }) => {
    await monter(page);
    await page.getByTestId('ranger-dans').selectOption('signaler');
    await expect(page.getByTestId('thread-signalee')).toBeVisible();
    await page.getByTestId('ranger-dans').selectOption('urgent');
    await expect(page.getByTestId('thread-urgente')).toBeVisible();
    await expect(page.getByTestId('thread-signalee')).toBeVisible();
  });

  test('🔴 « En attente » depuis « À traiter » : pastille dans l’en-tête, plus « À traiter », et l’urgence reste', async ({ page }) => {
    await monter(page, 'aTraiter');
    await page.getByTestId('ranger-dans').selectOption('urgent');
    await expect(page.getByTestId('thread-urgente')).toBeVisible();
    await page.getByTestId('ranger-dans').selectOption('attente');
    await expect(page.getByTestId('thread-enAttente')).toHaveText('En attente');
    await expect(page.getByTestId('thread-aTraiter')).toHaveCount(0);
    await expect(page.getByTestId('thread-urgente')).toBeVisible();
    const options = (await page.getByTestId('ranger-dans').locator('option').allTextContents()).slice(1);
    expect(options).toContain('Ne plus mettre en attente');
    expect(options).not.toContain('En attente');
  });

  test('🔴 « En attente » et « Traité » s’excluent, dans les deux sens, sur la ligne comme dans l’en-tête', async ({ page }) => {
    await monter(page);
    await page.getByTestId('ranger-dans').selectOption('attente');
    await expect(page.getByTestId('inbox-enAttente-c1')).toHaveText('En attente');
    await page.getByTestId('ranger-dans').selectOption('traiter');
    await expect(page.getByTestId('thread-traitee')).toBeVisible();
    await expect(page.getByTestId('thread-enAttente')).toHaveCount(0);
    await expect(page.getByTestId('inbox-enAttente-c1')).toHaveCount(0);
    await page.getByTestId('ranger-dans').selectOption('attente');
    await expect(page.getByTestId('thread-enAttente')).toBeVisible();
    await expect(page.getByTestId('thread-traitee')).toHaveCount(0);
  });

  test('🔴 « Rendre la main » lève « En attente », même depuis son dossier, que la conversation quitte', async ({ page }) => {
    // Une conversation « En attente » est toujours tenue par l'équipe : la pastille à côté d'un robot serait un mensonge.
    await monter(page);
    await page.getByTestId('ranger-dans').selectOption('attente');
    await expect(page.getByTestId('thread-enAttente')).toBeVisible();
    await page.getByTestId('dossier-enAttente').click();
    await expect(page.getByTestId('inbox-ligne-c1')).toBeVisible();
    await page.getByTestId('inbox-rendre-la-main').click();
    await expect(page.getByTestId('inbox-ligne-c1')).toHaveCount(0);
    await expect(page.getByTestId('thread-enAttente')).toHaveCount(0);
  });

  test('🔴 le client répond pendant qu’on lit depuis « En attente » : la pastille et le menu suivent, une réaction ne change rien', async ({ page }) => {
    // Le parcours normal de ce statut. La conversation quitte le dossier : la liste rechargée ne peut plus rien en dire.
    const { clientEcrit } = await monter(page);
    await page.getByTestId('ranger-dans').selectOption('attente');
    await page.getByTestId('dossier-enAttente').click();
    await expect(page.getByTestId('thread-enAttente')).toBeVisible();
    clientEcrit('👍', 'reaction');
    await expect(page.getByTestId('fil-messages')).toContainText('👍', { timeout: 10_000 });
    await expect(page.getByTestId('thread-enAttente')).toBeVisible();

    clientEcrit('voici la photo');
    await expect(page.getByText('voici la photo')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('thread-enAttente')).toHaveCount(0);
    await expect(page.getByTestId('thread-aTraiter')).toBeVisible();
    const options = (await page.getByTestId('ranger-dans').locator('option').allTextContents()).slice(1);
    expect(options).toContain('En attente');
    expect(options).not.toContain('Ne plus mettre en attente');
  });

  test('🔴 rangée EN LOT pendant qu’elle est ouverte, la conversation prend aussi son état', async ({ page }) => {
    await monter(page, 'aTraiter');
    await page.getByTestId('cocher-c1').check();
    await page.getByTestId('inbox-ranger-selection').selectOption('attente');
    await expect(page.getByTestId('inbox-ligne-c1')).toHaveCount(0);
    await expect(page.getByTestId('thread-enAttente')).toBeVisible();
    await expect(page.getByTestId('thread-aTraiter')).toHaveCount(0);
  });

  test('« Archivé » depuis « Tout » : pastille, et « Désarchiver » proposé', async ({ page }) => {
    await monter(page);
    await page.getByTestId('ranger-dans').selectOption('archiver');
    await expect(page.getByTestId('thread-archivee')).toBeVisible();
    const options = (await page.getByTestId('ranger-dans').locator('option').allTextContents()).slice(1);
    expect(options).toContain('Désarchiver');
  });
});
