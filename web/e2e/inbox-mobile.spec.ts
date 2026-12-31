import { test, expect, type Page } from './aide/test';
import { TESTID_CSM } from '../lib/partage/cibles-console';

/**
 * LA CONSOLE AU TÉLÉPHONE (Julien, 2026-12-23) : l'entête ne montre que l'Inbox, la liste des conversations arrive en
 * premier, et une conversation ouverte prend tout l'écran.
 *
 * 🔴 CE QUE SEUL UN NAVIGATEUR VOIT : ce qui est réellement à l'écran (une classe `max-lg:hidden` se lit dans le code, pas
 * son effet), et le retour du téléphone, qui passe par l'historique du navigateur et le routeur de Next.
 */
const ADMIN = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };
const TELEPHONE = { width: 390, height: 844 };

const conv = (id: string, nom: string, heure: string) => ({
  id, waId: `3360000000${id.slice(1)}`, profileName: nom, lastPreview: 'bonjour', lastMessageAt: `2026-12-20T${heure}:00Z`,
  controlOwner: 'app_human', unread: false, curseur: `2026-12-20T${heure}:00Z`, signaleeMain: false,
});
const DETAIL = {
  conversationId: 'c1',
  identite: { contactId: 'ct1', waId: '33600000001', nom: 'Durand', prenom: 'Léa', telephone: '+33600000001', email: null, tags: ['vip'], desabonne: false, bloque: false },
  resume: 'Demande les horaires du samedi.', assignation: null, historique: [],
};

async function monter(page: Page, session: typeof ADMIN = ADMIN): Promise<string[]> {
  const appels: string[] = [];
  /** Rangée dans « Traité » ou « En attente » : la liste rechargée après le geste le dit, comme le serveur. */
  let traitee = false;
  let enAttente = false;
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), session);
  await page.route('**/api/backend/**', async (route) => {
    const url = route.request().url();
    appels.push(`${route.request().method()} ${url}`);
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (/\/conversations\/c1\/detail$/.test(url)) return json(DETAIL);
    if (/\/conversations\/counts/.test(url)) return json({ tout: 2, aTraiter: 1, urgentes: 0, signalees: 0, archivees: 0, traitees: 0, nonAffectees: 2, parMembre: [], parGroupe: [] });
    if (/\/conversations\/c\d\/messages/.test(url)) {
      return json({
        messages: [{ id: 'm1', direction: 'in', type: 'text', body: 'Vous êtes ouverts samedi ?', buttonPayload: null, createdAt: '2026-12-20T10:00:00Z' }],
        windowOpen: true, controlOwner: 'app_human', waId: '33600000001', lastInboundAt: '2026-12-20T10:00:00Z',
      });
    }
    if (/\/conversations\/c1\/traiter$/.test(url)) { traitee = true; enAttente = false; }
    if (/\/conversations\/c1\/mettre-en-attente$/.test(url)) { enAttente = true; traitee = false; }
    if (/\/conversations\?|\/conversations$/.test(url)) return json({ conversations: [{ ...conv('c1', 'Léa Durand', '10:00'), traitee, enAttente }, conv('c2', 'Bob Laurent', '09:00')] });
    if (url.includes('/unread-count')) return json({ count: 3 });
    if (/\/contacts\/query/.test(url) || /\/contacts(\?|$)/.test(url)) {
      return json({ contacts: [{ id: 'ct1', phoneE164: '+33600000001', waId: '33600000001', profileName: 'Léa Durand', optInStatus: 'in', tags: ['vip'], fields: {}, createdAt: '2026-09-01T10:00:00Z' }], total: 1 });
    }
    if (url.includes('/user-fields')) return json({ fields: [] });
    if (url.includes('/tags')) return json({ tags: [] });
    if (url.endsWith('/me')) return json({ email: session.email, name: 'Jean Test', role: session.role });
    return json({});
  });
  return appels;
}

/**
 * Chrome sur Android saute les entrées d'historique qu'aucun geste n'a posées : aucune ne doit naître d'un retour. Rend
 * l'événement sous lequel chacune est née.
 */
async function noterLesEntrees(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const poser = window.history.pushState;
    const nees: string[] = [];
    Object.assign(window, { __nees: nees });
    window.history.pushState = function (...a) { nees.push(window.event?.type ?? 'sans geste'); return poser.apply(this, a); };
  });
  return () => page.evaluate(() => (window as unknown as { __nees: string[] }).__nees);
}

const ligne = (page: Page, nom: string) => page.getByTestId('inbox-liste').getByText(nom);
const conversationPleinEcran = async (page: Page): Promise<void> => {
  await expect(page.getByTestId('fil-retour')).toBeVisible();
  await expect(page.getByTestId('bouton-envoyer')).toBeInViewport({ ratio: 1 });
};

test.describe('Au téléphone', () => {
  test.use({ viewport: TELEPHONE, hasTouch: true, isMobile: true });

  test('🔴 l’entête ne montre que l’Inbox ; Console et Performance Lab sont dans le menu', async ({ page }) => {
    await monter(page);
    await page.goto('/inbox');
    await expect(page.getByTestId('onglet-inbox')).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('onglet-console')).toBeHidden();
    await expect(page.getByTestId('onglet-perf')).toBeHidden();

    await page.getByRole('button', { name: 'Ouvrir le menu' }).click();
    await expect(page.getByTestId('tiroir-onglet-console')).toBeVisible();
    await expect(page.getByTestId('tiroir-onglet-inbox')).toHaveAttribute('aria-current', 'page');
    await page.getByTestId('tiroir-onglet-perf').click();
    await expect(page).toHaveURL(/\/performance$/);
    await expect(page.getByTestId('tiroir-navigation')).toHaveCount(0);
    // Depuis l'autre onglet, l'Inbox reste la seule de l'entête, et le menu porte aussi les écrans de la section.
    await expect(page.getByTestId('onglet-inbox')).toBeVisible();
    await expect(page.getByTestId('onglet-perf')).toBeHidden();
    await page.getByRole('button', { name: 'Ouvrir le menu' }).click();
    await expect(page.getByTestId('tiroir-onglet-perf')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('tiroir-navigation').locator('[data-nav]').first()).toBeVisible();
  });

  test('un opérateur, qui n’a que l’Inbox, n’a pas de menu vide', async ({ page }) => {
    await monter(page, { ...ADMIN, role: 'agent' });
    await page.goto('/inbox');
    await expect(ligne(page, 'Léa Durand')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ouvrir le menu' })).toHaveCount(0);
  });

  test('🔴 l’Inbox s’ouvre sur les conversations ; les dossiers s’ouvrent à la demande et se referment au choix', async ({ page }) => {
    const appels = await monter(page);
    await page.goto('/inbox');
    await expect(ligne(page, 'Léa Durand')).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('dossier-aTraiter')).toBeHidden();

    await page.getByTestId('inbox-ouvrir-dossiers').click();
    await expect(page.getByTestId('dossier-aTraiter')).toBeInViewport({ ratio: 1 });
    // Fermé sans choisir : au toucher hors du tiroir, et à la touche Échap.
    await page.touchscreen.tap(370, 400);
    await expect(page.getByTestId('dossier-aTraiter')).toBeHidden();
    await expect(page.getByTestId('fil-retour'), 'le toucher a traversé le voile et ouvert une conversation').toHaveCount(0);
    await page.getByTestId('inbox-ouvrir-dossiers').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('dossier-aTraiter')).toBeHidden();

    await page.getByTestId('inbox-ouvrir-dossiers').click();
    await page.getByTestId('dossier-aTraiter').click();
    await expect(page.getByTestId('inbox-titre-dossier')).toHaveText('À traiter');
    await expect(page.getByTestId('dossier-aTraiter')).toBeHidden();
    await expect.poll(() => appels.some((a) => /\/conversations\?.*aTraiter=1/.test(a))).toBe(true);
  });

  test('🔴 une conversation prend tout l’écran, un appui sur le nom comprise ; gestes et fiche sont dans son menu', async ({ page }) => {
    await monter(page);
    await page.goto('/inbox');
    const nom = await ligne(page, 'Léa Durand').boundingBox();
    await page.touchscreen.tap(nom!.x + nom!.width / 2, nom!.y + nom!.height / 2);
    await conversationPleinEcran(page);
    await expect(page.getByTestId('inbox-contact-panel')).toHaveCount(0);

    // Plein écran : rien de la console ni de la liste ne dépasse, et la conversation commence sous une barre fine.
    const enHaut = await page.evaluate(() => document.elementFromPoint(195, 10)?.closest('[data-testid^="objet:"], header')?.tagName ?? null);
    expect(enHaut, 'l’entête de la console passe devant la conversation').not.toBe('HEADER');
    const fil = (await page.getByTestId('fil-messages').boundingBox())!;
    expect(fil.y).toBeLessThanOrEqual(56);
    expect(fil.width).toBe(TELEPHONE.width);
    expect(fil.height).toBeGreaterThan(TELEPHONE.height * 0.7);
    for (const id of ['toggle-traduction', 'assignment-select', 'ranger-dans', 'inbox-rendre-la-main', TESTID_CSM.conversationEffacer('c1')]) {
      await expect(page.getByTestId(id), id).toBeHidden();
    }
    await expect(page.getByTestId('inbox-detail')).toHaveCount(0);
    // « Traduire en… » n'apparaît qu'avec un brouillon à traduire.
    await expect(page.getByTestId('bouton-traduire')).toBeHidden();
    await page.getByTestId('zone-saisie').fill('Bonjour');
    await expect(page.getByTestId('bouton-traduire')).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('bouton-envoyer')).toBeInViewport({ ratio: 1 });
    await page.getByTestId('zone-saisie').fill('');

    await page.getByTestId('fil-menu').click();
    for (const id of ['toggle-traduction', 'assignment-select', 'ranger-dans', 'inbox-rendre-la-main', TESTID_CSM.conversationEffacer('c1')]) {
      await expect(page.getByTestId(id), id).toBeInViewport({ ratio: 1 });
    }
    await expect(page.getByTestId('inbox-detail-resume')).toHaveText('Demande les horaires du samedi.');
    // Le geste se voit là où on l'a fait.
    await page.getByTestId('ranger-dans').selectOption('traiter');
    await expect(page.getByTestId('fil-tiroir-traitee')).toBeVisible();
    await page.getByTestId('ranger-dans').selectOption('attente');
    await expect(page.getByTestId('fil-tiroir-enAttente')).toBeVisible();
    await expect(page.getByTestId('fil-tiroir-traitee')).toHaveCount(0);

    // La fiche s'ouvre devant la conversation, menu fermé, et son bouton « Ouvrir la conversation » y ramène.
    await page.getByTestId('inbox-detail-fiche').click();
    await expect(page.getByTestId('fiche-ouvrir-conversation')).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('toggle-traduction')).toBeHidden();
    await page.getByTestId('fiche-ouvrir-conversation').click();
    await expect(page.getByTestId('inbox-contact-panel')).toHaveCount(0);
    await conversationPleinEcran(page);
  });

  test('🔴 la flèche et le retour du téléphone ramènent à la liste, sans quitter l’Inbox', async ({ page }) => {
    const entrees = await noterLesEntrees(page);
    await monter(page);
    await page.goto('/compte');
    await page.goto('/inbox');
    await ligne(page, 'Léa Durand').click({ force: true });
    await conversationPleinEcran(page);
    await page.getByTestId('fil-retour').click();
    await expect(page.getByTestId('fil-retour')).toHaveCount(0);
    await expect(ligne(page, 'Bob Laurent')).toBeVisible();

    // Le retour du téléphone ferme d'abord le menu, puis la conversation ; la liste est toujours celle de l'Inbox.
    await ligne(page, 'Bob Laurent').click({ force: true });
    await conversationPleinEcran(page);
    await page.getByTestId('fil-menu').click();
    await expect(page.getByTestId('toggle-traduction')).toBeVisible();
    await page.goBack();
    await expect(page.getByTestId('toggle-traduction')).toBeHidden();
    await conversationPleinEcran(page);
    await page.goBack();
    await expect(page.getByTestId('fil-retour')).toHaveCount(0);
    await expect(ligne(page, 'Léa Durand')).toBeVisible();
    await expect(page).toHaveURL(/\/inbox$/);
    expect(await entrees()).toEqual(['click', 'click', 'click']);

    // Fermé par sa croix, le menu ne laisse pas d'entrée derrière lui : un seul retour ramène à la liste.
    await ligne(page, 'Bob Laurent').click({ force: true });
    await page.getByTestId('fil-menu').click();
    await page.getByTestId('fil-menu-fermer').click();
    await expect(page.getByTestId('toggle-traduction')).toBeHidden();
    await conversationPleinEcran(page);
    await page.goBack();
    await expect(page.getByTestId('fil-retour')).toHaveCount(0);
    // Ni entrée perdue, ni entrée en trop : le retour suivant quitte l'Inbox.
    await page.goBack();
    await expect(page).toHaveURL(/\/compte$/);
  });

  test('🔴 le retour du téléphone ferme le menu des dossiers, sans quitter l’Inbox', async ({ page }) => {
    const entrees = await noterLesEntrees(page);
    await monter(page);
    await page.goto('/compte');
    await page.goto('/inbox');
    const ouvrirLesDossiers = async (): Promise<void> => {
      await page.getByTestId('inbox-ouvrir-dossiers').click();
      await expect(page.getByTestId('dossier-aTraiter')).toBeInViewport({ ratio: 1 });
    };
    const ferme = () => expect(page.getByTestId('dossier-aTraiter')).toBeHidden();

    await ouvrirLesDossiers();
    await page.goBack();
    await expect(page, 'le retour a quitté l’Inbox').toHaveURL(/\/inbox$/);
    await ferme();
    await expect(ligne(page, 'Léa Durand')).toBeVisible();

    // Fermé autrement (hors du tiroir, Échap, un dossier choisi), il ne laisse aucune entrée derrière lui.
    await ouvrirLesDossiers();
    await page.touchscreen.tap(370, 400);
    await ferme();
    await ouvrirLesDossiers();
    await page.keyboard.press('Escape');
    await ferme();
    await ouvrirLesDossiers();
    await page.getByTestId('dossier-aTraiter').click();
    await ferme();
    await expect(page.getByTestId('inbox-titre-dossier')).toHaveText('À traiter');
    expect(await entrees()).toEqual(['click', 'click', 'click', 'click']);
    await page.goBack();
    await expect(page).toHaveURL(/\/compte$/);
  });

  test('🔴 le retour du téléphone ferme le menu de la console, sans quitter la page', async ({ page }) => {
    const entrees = await noterLesEntrees(page);
    await monter(page);
    await page.goto('/compte');
    await page.goto('/inbox');
    const menu = page.getByTestId('tiroir-navigation');
    const ouvrirLeMenu = async (): Promise<void> => {
      await page.getByRole('button', { name: 'Ouvrir le menu' }).click();
      await expect(menu).toBeVisible();
    };

    await ouvrirLeMenu();
    await page.goBack();
    await expect(page, 'le retour a quitté la page').toHaveURL(/\/inbox$/);
    await expect(menu).toHaveCount(0);
    await expect(ligne(page, 'Léa Durand')).toBeVisible();

    // Un double appui à côté du menu ne recule qu'une fois ; choisir l'écran où l'on est ne fait que le fermer.
    await ouvrirLeMenu();
    await page.getByRole('button', { name: 'Fermer le menu' }).evaluate((voile: HTMLElement) => { voile.click(); voile.click(); });
    await expect(menu).toHaveCount(0);
    await ouvrirLeMenu();
    await page.getByTestId('tiroir-onglet-inbox').click();
    await expect(menu).toHaveCount(0);
    await expect(page).toHaveURL(/\/inbox$/);

    // L'écran choisi prend la place du menu : un retour ramène à l'Inbox, le suivant à la page d'avant.
    await ouvrirLeMenu();
    await page.getByTestId('tiroir-onglet-perf').click();
    await expect(page).toHaveURL(/\/performance$/);
    await expect(menu).toHaveCount(0);
    expect(await entrees()).toEqual(['click', 'click', 'click', 'click']);
    await page.goBack();
    await expect(page).toHaveURL(/\/inbox$/);
    await expect(menu).toHaveCount(0);
    await expect(ligne(page, 'Léa Durand')).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/compte$/);
  });

  test('la fiche reste à portée quand le détail ne se charge pas : le nom l’ouvre', async ({ page }) => {
    await monter(page);
    await page.route(/\/detail$/, (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"panne"}' }));
    await page.goto('/inbox');
    await ligne(page, 'Léa Durand').click({ force: true });
    await page.getByTestId('fil-menu').click();
    await expect(page.getByTestId('inbox-detail-fiche')).toHaveCount(0);
    await page.getByTestId('fil-tiroir-nom').click();
    await expect(page.getByTestId('fiche-ouvrir-conversation')).toBeInViewport({ ratio: 1 });
  });

  test('téléphone couché : le menu de la console défile, aucune entrée n’est écrasée', async ({ page }) => {
    await page.setViewportSize({ width: 740, height: 340 });
    await monter(page);
    await page.goto('/compte');
    await page.getByRole('button', { name: 'Ouvrir le menu' }).click();
    // Un clic réel : il échoue si l'entrée n'a pas de place à l'écran.
    await page.getByTestId('tiroir-navigation').locator('a[href="/campaigns"]').click();
    await expect(page).toHaveURL(/\/campaigns$/);
  });

  test('un lien direct vers une conversation : la flèche mène à la liste', async ({ page }) => {
    await monter(page);
    await page.goto('/inbox?c=c2');
    await conversationPleinEcran(page);
    await page.getByTestId('fil-retour').click();
    await expect(page.getByTestId('fil-retour')).toHaveCount(0);
    await expect(ligne(page, 'Léa Durand')).toBeVisible();
  });

  test('🔴 la session tombe pendant une conversation : « Reconnecter » reste à portée', async ({ page }) => {
    await monter(page);
    await page.goto('/inbox');
    await ligne(page, 'Léa Durand').click({ force: true });
    await conversationPleinEcran(page);
    await page.route('**/api/backend/**', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"session expirée"}' }));
    await page.getByTestId('zone-saisie').fill('Oui, dès 9 h');
    await page.getByTestId('bouton-envoyer').click();
    // Un clic réel : il échoue si la conversation couvre le bouton.
    await page.getByTestId('session-expiree-reconnecter').click();
    await expect(page).toHaveURL(/\/login/);
  });
});

test('sur ordinateur, rien ne change : les trois onglets, les dossiers, les gestes en ligne et le détail sous la liste', async ({ page }) => {
  await monter(page);
  await page.goto('/inbox');
  for (const id of ['onglet-console', 'onglet-inbox', 'onglet-perf', 'dossier-aTraiter']) await expect(page.getByTestId(id)).toBeVisible();
  await expect(page.getByTestId('inbox-ouvrir-dossiers')).toBeHidden();
  await page.getByTestId('inbox-ligne-c1').click({ position: { x: 150, y: 28 } });
  await expect(page.getByTestId('toggle-traduction')).toBeVisible();
  await expect(page.getByTestId('fil-menu')).toBeHidden();
  await expect(page.getByTestId('fil-retour')).toBeHidden();
  const liste = (await page.getByTestId('inbox-liste').boundingBox())!;
  const detail = (await page.getByTestId('inbox-detail').boundingBox())!;
  expect(detail.x).toBe(liste.x);
});
