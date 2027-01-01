import { test, expect, type Page } from './aide/test';
import { mockAccueil } from './support/accueil';

/**
 * « Connecter WhatsApp » (lot 3b) : le numéro fourni par la réserve, puis le code que l'Asterisk capte quand Meta
 * appelle ce numéro. Le serveur est simulé : la page attribue, affiche, puis lit le code en boucle.
 */
const SANS_NUMERO = { hasNumber: false, phoneNumberId: null, number: null, numberStatus: null, codeVerificationStatus: null, status: { dot: 'grey', label: 'Aucun numéro', reason: 'Aucun numéro connecté.' } };

/** Le numéro fourni côté serveur : rien d'attribué au départ, puis le code arrive au bout de `lecturesAvantCode` lectures. */
async function simulerNumeroFourni(page: Page, o: {
  lecturesAvantCode?: number; abonnement?: 'actif' | 'resilie' | null;
  /** Le délai de la lecture du numéro, selon le numéro attribué à ce moment (la course de « Remplacer »). */
  delaiLecture?: (numero: string) => number;
  /** Le code que rend la lecture de ce numéro, à la place du code qui arrive au fil des lectures. */
  codeDe?: (numero: string) => string | null;
  /** « Abandonner » programme la fin de l'abonnement chez Stripe (lot 4, livraison B) ; absent = une API plus ancienne. */
  finProgrammee?: boolean;
  /** Un Pro vivant inclut le numéro (lot 6, B2b) ; absent = une API plus ancienne. */
  inclusDansLePro?: boolean;
  /** La route de la voie répond 404 : une API d'avant le lot 3 du 2026-11-17, la console déjà publiée. */
  sansRouteDeLaVoie?: boolean;
} = {}) {
  const etat = {
    numero: null as string | null, lectures: 0, gestes: [] as string[],
    abonnement: (o.abonnement === undefined ? 'actif' : o.abonnement) as 'actif' | 'resilie' | null, retours: [] as string[],
    /** Le corps de chaque `POST …/numero-fourni/destination` (lot 3 du 2026-11-17), à part des gestes. */
    destinations: [] as unknown[],
  };
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  // L'état de la connexion (lot 3c) : l'abonnement du numéro, et le numéro attribué.
  await page.route('**/api/backend/tenants/*/connexion-numero', (route) => route.fulfill(json({
    etat: {
      fourni: etat.numero, code: null, connecte: null, abonnement: etat.abonnement ? { statut: etat.abonnement, periodeFin: null } : null,
      ...(o.inclusDansLePro === undefined ? {} : { inclusDansLePro: o.inclusDansLePro }),
    },
    empreinte: '0123456789abcdef',
  })));
  await page.route('**/api/backend/tenants/*/numero-fourni**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname;
    if (req.method() === 'POST' && chemin.endsWith('/abonnement')) {
      etat.gestes.push('payer');
      etat.retours.push((req.postDataJSON() as { retour: string }).retour);
      // Une adresse de la page elle-même : le test ne quitte pas l'application pour Stripe.
      return route.fulfill(json({ url: '/connecter-whatsapp?abonnement=recu' }));
    }
    if (req.method() === 'POST' && chemin.endsWith('/portail')) {
      etat.gestes.push('portail');
      return route.fulfill(json({ url: '/connecter-whatsapp?portail=ouvert' }));
    }
    if (req.method() === 'POST' && chemin.endsWith('/abandonner')) {
      etat.gestes.push('abandonner');
      const rendu = etat.numero !== null;
      etat.numero = null;
      return route.fulfill(json(o.finProgrammee === undefined ? { rendu } : { rendu, finProgrammee: o.finProgrammee }));
    }
    if (req.method() === 'POST' && chemin.endsWith('/numero-fourni')) {
      etat.gestes.push('obtenir');
      etat.numero = '+441235619343';
      return route.fulfill(json({ numero: etat.numero }));
    }
    if (req.method() === 'POST' && chemin.endsWith('/remplacer')) {
      etat.gestes.push('remplacer');
      etat.numero = '+442071234567';
      etat.lectures = 0;
      return route.fulfill(json({ numero: etat.numero }));
    }
    if (req.method() === 'POST' && chemin.endsWith('/destination')) {
      // La voie choisie dans l'arbre : la fenêtre de Meta (`api`) ou l'application. Le serveur rend celle qu'il retient.
      const corps = req.postDataJSON() as { destination: string };
      etat.destinations.push(corps);
      if (o.sansRouteDeLaVoie) return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Not Found' }) });
      return route.fulfill(json({ destination: corps.destination }));
    }
    if (req.method() === 'GET') {
      if (etat.numero === null) return route.fulfill(json({ numero: null, code: null, codeRecuLe: null }));
      etat.lectures += 1;
      // La réponse décrit le serveur au moment de la LECTURE : une réponse lente arrive avec l'état d'avant.
      const numero = etat.numero;
      const code = o.codeDe ? o.codeDe(numero) : etat.lectures > (o.lecturesAvantCode ?? 1) ? '345679' : null;
      const delai = o.delaiLecture?.(numero) ?? 0;
      if (delai > 0) await new Promise((r) => setTimeout(r, delai));
      return route.fulfill(json({ numero, code, codeRecuLe: code ? '2026-10-06T10:00:00.000Z' : null })).catch(() => {});
    }
    return route.fulfill(json({}));
  });
  return etat;
}

/**
 * Le chemin du numéro fourni par la fenêtre de Meta depuis le 2026-12-17 : « Oui » au compte Meta Business ne mène plus
 * à l'API (Julien), on y arrive par « Non » à l'application, « Par l'API », puis « Oui, Messaging Me fournit un numéro »,
 * qui ouvre le numéro tout de suite (le suivi du lot 1, le même jour : plus de carte qui le redemande).
 */
async function allerAuNumeroFourni(page: Page): Promise<void> {
  await page.getByTestId('question-compte-oui').click();
  await page.getByTestId('question-application-non').click();
  await page.getByTestId('question-deploiement-api').click();
  await page.getByTestId('question-numero-oui').click();
}

test('🔴 les réponses ont l’air de boutons avant d’être choisies, et le compte Meta Business s’explique à côté (Julien, 2026-12-17)', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  await simulerNumeroFourni(page, { abonnement: null });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  const oui = page.getByTestId('question-compte-oui');
  // Un bord de 2 px de la couleur de la marque (celle du bouton principal de la carte, choisie), un texte en gras. La
  // souris écartée : sous elle, le bouton prend la couleur du survol.
  await page.mouse.move(0, 0);
  const carte = page.getByTestId('carte-meta-choisir');
  await expect(carte).toHaveCSS('background-color', 'rgb(0, 102, 170)');
  await expect(oui).toHaveCSS('border-top-width', '2px');
  await expect(oui).toHaveCSS('border-top-color', 'rgb(0, 102, 170)');
  expect(Number(await oui.evaluate((e) => getComputedStyle(e).fontWeight))).toBeGreaterThanOrEqual(600);
  // « Qu’est-ce qu’un compte Meta Business ? » à côté des réponses, vers la fiche (une fenêtre au lot 2).
  const lien = page.getByTestId('question-compte').getByTestId('compte-meta-quoi');
  await expect(lien).toHaveText('Qu’est-ce qu’un compte Meta Business ?');
  // Il ouvre sa fenêtre (lot 2) : la capture d'un compte, et le lien de la fiche.
  await lien.click();
  await expect(page.getByTestId('fenetre-compte-meta').getByRole('link', { name: 'Ce qu’il faut chez Meta' })).toHaveAttribute('href', /\/aide\/ce-qu-il-faut-chez-meta\/$/);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('fenetre-compte-meta')).toHaveCount(0);
  // Choisie, la réponse est pleine ; les autres restent des boutons, en retrait.
  await oui.click();
  await expect(oui).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(0, 0);
  await expect(oui).toHaveCSS('background-color', 'rgb(0, 102, 170)');
  await expect(page.getByTestId('question-compte-non')).toHaveClass(/opacity-60/);
});

test('🔴 « Qu’est-ce qu’un compte Meta Business ? » montre un vrai compte : la capture, son rond, sa flèche, trois lignes (lot 2)', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  await simulerNumeroFourni(page, { abonnement: null });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-liens').getByRole('button', { name: 'Qu’est-ce qu’un compte Meta Business ?' }).click();
  const f = page.getByTestId('fenetre-compte-meta');
  await expect(f.getByRole('img')).toHaveAttribute('src', '/aide/compte-meta-business.webp');
  await expect(f.getByTestId('repere-portefeuille')).toBeVisible();
  await expect(f.getByTestId('repere-menu')).toBeVisible();
  await expect(f.locator('li')).toHaveCount(3);
  await expect(f.locator('li').nth(1)).toHaveText('Il réunit votre page Facebook, votre Instagram, vos publicités et votre compte WhatsApp.');
});

test('🔴 « Utilisez-vous l’application WhatsApp Business ? » : l’iPhone à côté, WhatsApp barrée, WA Business entourée (lot 2)', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  await simulerNumeroFourni(page, { abonnement: null });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await page.getByTestId('question-compte-non').click();
  const question = page.getByTestId('question-application');
  const iphone = question.getByTestId('iphone-whatsapp-business');
  await expect(iphone).toBeVisible();
  await expect(iphone).toContainText('L’icône avec un + : WhatsApp Business');
  await expect(iphone).toContainText('Pas WhatsApp, l’application ordinaire');
  // À côté des réponses sur l'ordinateur ; dessous au téléphone, sans déborder.
  const [r, i] = [await question.getByTestId('question-application-oui').boundingBox(), await iphone.boundingBox()];
  expect(r !== null && i !== null && i.x > r.x + r.width).toBe(true);
  await page.setViewportSize({ width: 375, height: 812 });
  // D'un seul regard, et répété : mesurés l'un après l'autre, un défilement ou une mise en page en cours les décalait (instable en CI).
  await expect.poll(() => question.evaluate((q) => {
    const y = (id: string): number => q.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect().y;
    return y('iphone-whatsapp-business') - y('question-application-oui');
  })).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test('🔴 « Voir » sous la carte de l’API : deux téléphones, le numéro d’un côté, le nom de l’autre (lot 2)', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  await simulerNumeroFourni(page, { abonnement: null });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await page.getByTestId('question-compte-non').click();
  await page.getByTestId('question-application-non').click();
  await page.getByTestId('deploiement-api').getByRole('button', { name: 'Voir' }).click();
  const f = page.getByTestId('fenetre-nom-affiche');
  await expect(f.getByTestId('telephone-application')).toContainText('+33 6 39 98 12 34');
  await expect(f.getByTestId('telephone-api')).toContainText('Boulangerie Martin');
  await expect(f).toContainText('Le nom affiché se choisit chez Meta, qui le relit.');
});

/** Jusqu'à « Voulez-vous utiliser ce numéro-là ? » : la carte chez Meta, pas de compte Meta Business, l'application. */
async function jusquAuMemeNumero(page: Page, inscription: { complete: unknown; config?: Record<string, unknown> } = { complete: {} }): Promise<void> {
  await mockAccueil(page, { account: SANS_NUMERO, inscription });
  await simulerNumeroFourni(page, { abonnement: null });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await page.getByTestId('question-compte-non').click();
  await page.getByTestId('question-application-oui').click();
  await expect(page.getByTestId('question-meme-numero')).toBeVisible();
}

test('🔴 les réponses survivent à un aller-retour sur la page Support (Julien, 2026-12-17 : « ça recommence tout »)', async ({ page }) => {
  await jusquAuMemeNumero(page);
  await page.goto('/support');
  await expect(page).toHaveURL(/\/support/);
  await page.goto('/connecter-whatsapp');
  await expect(page.getByTestId('question-meme-numero')).toBeVisible();
  await expect(page.getByTestId('question-application-oui')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('question-compte-non')).toHaveAttribute('aria-pressed', 'true');
});

test('un nouvel onglet repart de zéro', async ({ page, context }) => {
  await jusquAuMemeNumero(page);
  const autre = await context.newPage();
  await mockAccueil(autre, { account: SANS_NUMERO, inscription: { complete: {} } });
  await simulerNumeroFourni(autre, { abonnement: null });
  await autre.goto('/connecter-whatsapp');
  // Ni la voie de la carte, ni les réponses : l'onglet neuf n'a rien gardé.
  await expect(autre.getByTestId('question-compte')).toHaveCount(0);
  await autre.getByTestId('carte-meta-choisir').click();
  for (const r of ['oui', 'non', 'nsp']) await expect(autre.getByTestId(`question-compte-${r}`)).toHaveAttribute('aria-pressed', 'false');
  await expect(autre.getByTestId('question-application')).toHaveCount(0);
});

// Le SDK rend une réponse vide sans que Meta annonce de fermeture (le contact perdu, 2026-12-15).
const SDK_CONTACT_PERDU = 'window.FB={init:function(){},login:function(cb){setTimeout(function(){cb({})},10)}};';

test('🔴 la fenêtre de Meta rendue sans code : « Reprendre la connexion » vient à l’écran, sans défiler (Julien, 2026-12-17)', async ({ page }) => {
  await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_CONTACT_PERDU }));
  await jusquAuMemeNumero(page, { complete: { connected: true, wabaId: 'w-e2e', phoneNumberId: 'pn-e2e', displayPhoneNumber: '+33 6 00 00 00 00' } });
  await page.getByTestId('question-meme-numero-oui').click();
  await page.getByTestId('ouvrir-fenetre-coexistence').click();
  const reprendre = page.getByTestId('reprendre-connexion');
  await expect(reprendre).toBeVisible({ timeout: 10_000 });
  // Visible sans que la personne cherche : la page l'amène à l'écran (« il faut parfois scroller pour le voir »).
  await expect(reprendre).toBeInViewport();
});

test('🔴 notre numéro WhatsApp, sous le bouton de Meta : le message est prêt, et rien n’est demandé au client (Julien, 2026-12-24)', async ({ page }) => {
  await jusquAuMemeNumero(page, { complete: {}, config: { numeroAide: '+33 6 12 34 56 78' } });
  // Avant le bouton de Meta, que des questions : rien à montrer.
  await expect(page.getByTestId('aide-whatsapp-connexion')).toHaveCount(0);
  await page.getByTestId('question-meme-numero-oui').click();
  const aide = page.getByTestId('aide-whatsapp-connexion');
  await expect(aide).toContainText('Besoin d’aide ? Écrivez-nous sur WhatsApp : +33 6 12 34 56 78');
  const lien = aide.getByRole('link');
  await expect(lien).toHaveAttribute('href', /^https:\/\/wa\.me\/33612345678\?text=/);
  expect(decodeURIComponent((await lien.getAttribute('href'))!)).toContain('je n’arrive pas à relier mon numéro WhatsApp');
  await expect(aide.getByRole('textbox')).toHaveCount(0);
});

test('🔴 il se montre aussi à qui ne garde pas l’application, sous la fenêtre de Meta de son chemin', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {}, config: { numeroAide: '+33 6 12 34 56 78' } } });
  await simulerNumeroFourni(page, { abonnement: null });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await page.getByTestId('question-compte-non').click();
  await page.getByTestId('question-application-non').click();
  await page.getByTestId('question-deploiement-api').click();
  await page.getByTestId('question-numero-non').click();
  await page.getByTestId('question-sert-libre').click();
  await expect(page.getByTestId('ouvrir-fenetre-meta')).toBeVisible();
  await expect(page.getByTestId('aide-whatsapp-connexion').getByRole('link')).toBeVisible();
});

test('sans numéro relié côté serveur, ou avec une API d’avant, la page se passe de lui', async ({ page }) => {
  // `aideWhatsApp` : ce que l'API d'avant rend encore, le temps d'un déploiement.
  await jusquAuMemeNumero(page, { complete: {}, config: { aideWhatsApp: true } });
  await page.getByTestId('question-meme-numero-oui').click();
  // Actif : la configuration est lue, le numéro n'est donc pas « pas encore arrivé ».
  await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toBeEnabled();
  await expect(page.getByTestId('aide-whatsapp-connexion')).toHaveCount(0);
});

test('🔴 numéro fourni : il s’affiche, puis le code capté apparaît sans rien recharger', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  const etat = await simulerNumeroFourni(page, { lecturesAvantCode: 1 });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();

  await allerAuNumeroFourni(page);
  // 🔴 La voie retenue chez le serveur (lot 3 du 2026-11-17) : la fenêtre de Meta, jamais l'application.
  await expect.poll(() => etat.destinations).toEqual([{ destination: 'api' }]);
  await page.getByTestId('obtenir-numero').click();
  await expect(page.getByTestId('numero-fourni')).toHaveText('+441235619343');
  // 🔴 L'appel, pas le SMS (lot 2c) : l'étape en gras est celle de « Phone call », l'exception dite à part, en petit.
  const appel = page.getByTestId('etapes-numero-fourni').locator('li[data-insiste]');
  await expect(appel).toHaveCount(1);
  await expect(appel).toContainText('choisissez « Appel téléphonique » (« Phone call » si la fenêtre est en anglais), surtout pas « Message texte »');
  await expect(appel).toHaveCSS('font-weight', '600');
  await expect(page.getByTestId('si-seul-text-message')).toContainText('ne propose que « Message texte » (« Text message »), prenez-le');
  await expect(page.getByTestId('code-capte')).toContainText('En attente du code de Meta');
  // La page lit le code toutes les 3 secondes : il arrive sans geste du client.
  await expect(page.getByTestId('code-capte')).toContainText('345679', { timeout: 12_000 });
  await expect(page.getByTestId('ouvrir-fenetre-meta')).toBeEnabled();
  expect(etat.gestes).toEqual(['obtenir']);
});

test('« Meta refuse ce numéro » : un autre numéro remplace le premier', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  const etat = await simulerNumeroFourni(page, { lecturesAvantCode: 100 });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await allerAuNumeroFourni(page);
  await page.getByTestId('obtenir-numero').click();
  await expect(page.getByTestId('numero-fourni')).toHaveText('+441235619343');
  await page.getByTestId('remplacer-numero').click();
  await expect(page.getByTestId('numero-fourni')).toHaveText('+442071234567');
  expect(etat.gestes).toEqual(['obtenir', 'remplacer']);
});

test('un numéro déjà attribué reprend où il en était au retour sur la page', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  const etat = await simulerNumeroFourni(page);
  etat.numero = '+441235619343';
  await page.goto('/connecter-whatsapp');
  await expect(page.getByTestId('numero-fourni')).toHaveText('+441235619343');
  expect(etat.gestes).toEqual([]);
});

test('🔴 sans abonnement : le prix et « Payer », puis la page de paiement ; aucun numéro avant', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  const etat = await simulerNumeroFourni(page, { abonnement: null });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await allerAuNumeroFourni(page);
  await expect(page.getByTestId('obtenir-numero')).toHaveCount(0);
  await expect(page.getByTestId('payer-numero')).toContainText('3,50');
  await page.getByTestId('payer-numero').click();
  await expect(page).toHaveURL(/abonnement=recu/);
  expect(etat.gestes).toEqual(['payer']);
  expect(etat.retours).toEqual(['console']);
});

test('🔴 en Pro (lot 6, B2b) : le numéro est inclus, « Obtenir mon numéro » sans jamais « Payer »', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  const etat = await simulerNumeroFourni(page, { abonnement: null, inclusDansLePro: true });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await page.getByTestId('question-compte-oui').click();
  await page.getByTestId('question-application-non').click();
  await page.getByTestId('question-deploiement-api').click();
  await page.getByTestId('question-numero-oui').click();
  await expect(page.getByTestId('numero-inclus')).toHaveText('Inclus dans votre offre : rien à payer.');
  // Dit une fois : pas aussi en ligne de prix au-dessus (suivi du lot 1).
  await expect(page.getByTestId('prix-numero-fourni')).toHaveCount(0);
  await expect(page.getByTestId('payer-numero')).toHaveCount(0);
  await page.getByTestId('obtenir-numero').click();
  await expect(page.getByText('+441235619343').first()).toBeVisible();
  expect(etat.gestes).toEqual(['obtenir']);
});

test('🔴 retour de Stripe avant le webhook : « confirmation en cours », et pas de second paiement', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  const etat = await simulerNumeroFourni(page, { abonnement: null });
  await page.goto('/connecter-whatsapp?abonnement=recu');
  // 🟡 Le parcours s'ouvre de lui-même sur le numéro fourni : le client vient de le payer, il ne le rechoisit pas.
  await expect(page.getByTestId('question-compte')).toHaveCount(0);
  await expect(page.getByTestId('paiement-en-confirmation')).toBeVisible();
  await expect(page.getByTestId('payer-numero')).toHaveCount(0);
  // Le webhook passe : l'abonnement est actif et le numéro attribué ; la page le montre sans rien recharger.
  etat.abonnement = 'actif';
  etat.numero = '+441235619343';
  await expect(page.getByTestId('numero-fourni')).toHaveText('+441235619343', { timeout: 12_000 });
  expect(etat.gestes).toEqual([]);
});

test('🟡 retour de Stripe, mais l’abonnement est résilié : « Payer » revient', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  await simulerNumeroFourni(page, { abonnement: 'resilie' });
  await page.goto('/connecter-whatsapp?abonnement=recu');
  await expect(page.getByTestId('payer-numero')).toBeVisible();
  await expect(page.getByTestId('paiement-en-confirmation')).toHaveCount(0);
});

test('🟡 « Abandonner » pendant que l’abonnement court : un texte qui le dit, pas « en préparation »', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  const etat = await simulerNumeroFourni(page, { abonnement: 'actif', lecturesAvantCode: 100 });
  etat.numero = '+441235619343';
  await page.goto('/connecter-whatsapp');
  await expect(page.getByTestId('numero-fourni')).toHaveText('+441235619343');
  await page.getByTestId('abandonner-numero').click();
  // Le numéro rendu ramène aux questions du tunnel.
  await allerAuNumeroFourni(page);
  await expect(page.getByTestId('numero-rendu')).toBeVisible();
  await expect(page.getByTestId('numero-en-preparation')).toHaveCount(0);
  await expect(page.getByTestId('gerer-abonnement')).toBeVisible();
  expect(etat.gestes).toEqual(['abandonner']);
});

test('🔴 « Abandonner » qui programme la fin chez Stripe (lot 4, B) : la page dit que l’abonnement prend fin', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  const etat = await simulerNumeroFourni(page, { abonnement: 'actif', lecturesAvantCode: 100, finProgrammee: true });
  etat.numero = '+441235619343';
  await page.goto('/connecter-whatsapp');
  await expect(page.getByTestId('numero-fourni')).toHaveText('+441235619343');
  await page.getByTestId('abandonner-numero').click();
  // Le numéro rendu ramène aux questions du tunnel.
  await allerAuNumeroFourni(page);
  await expect(page.getByTestId('numero-rendu')).toContainText(/prend fin/);
  await expect(page.getByTestId('numero-rendu')).not.toContainText(/continue/);
});

test('🟡 le portail de Stripe s’ouvre depuis la console', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  const etat = await simulerNumeroFourni(page, { abonnement: 'actif' });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await allerAuNumeroFourni(page);
  await page.getByTestId('gerer-abonnement').click();
  await expect(page).toHaveURL(/portail=ouvert/);
  expect(etat.gestes).toEqual(['portail']);
});

test('🟡 sans abonnement, pas de bouton du portail', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  await simulerNumeroFourni(page, { abonnement: null });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await allerAuNumeroFourni(page);
  await expect(page.getByTestId('payer-numero')).toBeVisible();
  await expect(page.getByTestId('gerer-abonnement')).toHaveCount(0);
});

test('🟡 « Remplacer » : une lecture partie avant ne réaffiche pas l’ancien numéro ni son code', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  const A = '+441235619343';
  const B = '+442071234567';
  // Les lectures de A sont lentes et portent le code de A ; celles de B, plus lentes encore, n'en ont pas.
  const etat = await simulerNumeroFourni(page, {
    abonnement: 'actif',
    codeDe: (n) => (n === A ? '111111' : null),
    delaiLecture: (n) => (n === A ? 2_500 : 8_000),
  });
  etat.numero = A;
  await page.goto('/connecter-whatsapp');
  await expect(page.getByTestId('numero-fourni')).toHaveText(A, { timeout: 10_000 });
  // Une lecture du code de A part ; « Remplacer » est cliqué pendant qu'elle est en route.
  const lente = page.waitForResponse((r) => r.request().method() === 'GET' && /\/numero-fourni$/.test(new URL(r.url()).pathname), { timeout: 15_000 });
  await page.waitForRequest((r) => r.method() === 'GET' && /\/numero-fourni$/.test(new URL(r.url()).pathname), { timeout: 15_000 });
  await page.getByTestId('remplacer-numero').click();
  await expect(page.getByTestId('numero-fourni')).toHaveText(B);
  await lente;
  await page.waitForTimeout(500);
  await expect(page.getByTestId('numero-fourni')).toHaveText(B);
  await expect(page.getByTestId('code-capte')).not.toContainText('111111');
  await expect(page.getByTestId('code-capte')).toContainText('En attente du code de Meta');
});

test('payé, mais la réserve était vide : « en préparation »', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  await simulerNumeroFourni(page, { abonnement: 'actif' });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await allerAuNumeroFourni(page);
  await expect(page.getByTestId('numero-en-preparation')).toBeVisible();
});

test('espace déjà connecté : la page le dit, aucun choix', async ({ page }) => {
  await mockAccueil(page);
  await page.goto('/connecter-whatsapp');
  await expect(page.getByTestId('numero-connecte')).toBeVisible();
  await expect(page.getByTestId('question-compte')).toHaveCount(0);
});

test('🟡 espace connecté avec un numéro fourni payé : « Gérer mon abonnement »', async ({ page }) => {
  await mockAccueil(page);
  const etat = await simulerNumeroFourni(page, { abonnement: 'actif' });
  await page.goto('/connecter-whatsapp');
  await expect(page.getByTestId('numero-connecte')).toBeVisible();
  await page.getByTestId('gerer-abonnement').click();
  await expect(page).toHaveURL(/portail=ouvert/);
  expect(etat.gestes).toEqual(['portail']);
});

/*
 * LES QUESTIONS DU TUNNEL DE LA VITRINE (2026-10-30, plan `docs/superpowers/plans/2026-10-30-tunnel-numero-console-plugin.md`) :
 * le compte Meta Business, puis l'application WhatsApp Business. Plus aucune voie par QR code. Avec l'application (lot 3
 * du plan `docs/superpowers/plans/2026-11-17-numero-fourni-application-et-essai.md`) : un numéro y fonctionne-t-il, est-ce
 * celui-là ? Puis, au lot 4 du même plan, « Comment voulez-vous utiliser WhatsApp ? » : sans l'application (à installer
 * d'abord si on la choisit), avec elle sans numéro dedans, ou pour un 2e compte. L'application mène à « Souhaitez-vous
 * qu'on vous fournisse un numéro ? », l'API à « Avez-vous déjà un numéro que vous pourriez utiliser ? », dont « Oui » ne
 * propose plus que le sien.
 */
test('🔴 sans compte Meta Business ni application, par l’API, avec un numéro : le numéro API, sans rien à télécharger (2026-11-12, lot 4)', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  await simulerNumeroFourni(page, { abonnement: null });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await expect(page.getByTestId('question-compte')).toContainText('Avez-vous un compte Meta Business ?');
  // Rien n'est choisi tant qu'on n'a pas répondu.
  await expect(page.getByTestId('choix-issue-fourni')).toHaveCount(0);
  await page.getByTestId('question-compte-non').click();
  await expect(page.getByTestId('note-compte')).toContainText('la fenêtre de Meta vous le fera créer en chemin');
  // Le titre tel qu'il se lit : la bulle de « WhatsApp Business », fermée, est dans le texte de la page mais pas à
  // l'écran (`useInnerText` ne lit que ce qui s'affiche).
  await expect(page.getByTestId('question-application')).toContainText('Utilisez-vous l’application WhatsApp Business ?', { useInnerText: true });
  await page.getByTestId('question-application-non').click();
  // Sans l'application, comment utiliser WhatsApp (lot 4) : la question du numéro ne vient qu'avec l'API.
  await expect(page.getByTestId('question-deploiement')).toBeVisible();
  await expect(page.getByTestId('question-numero')).toHaveCount(0);
  await page.getByTestId('question-deploiement-api').click();
  // 🔴 Par l'API, rien à télécharger : ni « installez d'abord », ni magasins à l'écran.
  // 🔴 La même question que sur l'application, des réponses qui disent ce qu'elles font (Julien, 2026-12-17 : « on sait
  // pas si vraiment on propose de fournir ou pas un numéro »).
  await expect(page.getByTestId('question-numero')).toContainText('Souhaitez-vous qu’on vous fournisse un numéro ?');
  await expect(page.getByTestId('question-numero')).toContainText('Un numéro britannique dédié, relié à l’API officielle de WhatsApp.');
  await expect(page.getByTestId('question-numero-oui')).toHaveText('Oui, Messaging Me fournit un numéro');
  await expect(page.getByTestId('question-numero-non')).toHaveText('Non merci, je fournis moi-même un numéro');
  await expect(page.getByTestId('note-installer-application')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(/télécharger|Téléchargez|App Store|Google Play/, { useInnerText: true });
  await expect(page.getByTestId('choix-apporte-ouvert')).toHaveCount(0);
  await page.getByTestId('question-numero-non').click();
  // 🔴 Son numéro : d'abord où il sert déjà (Julien, 2026-12-17 : la question se pose, comme Claude la pose), rien
  // d'ouvert avant la réponse.
  const sert = page.getByTestId('question-sert');
  await expect(sert).toContainText('Votre numéro sert-il déjà dans WhatsApp ?');
  await expect(page.getByTestId('question-sert-libre')).toHaveText('Non, il est libre');
  await expect(page.getByTestId('question-sert-business')).toHaveText('Oui, dans WhatsApp Business');
  await expect(page.getByTestId('question-sert-whatsapp')).toHaveText('Oui, dans WhatsApp');
  await expect(page.getByTestId('choix-apporte-ouvert')).toHaveCount(0);
  await expect(page.getByTestId('ouvrir-fenetre-meta')).toHaveCount(0);
  await page.getByTestId('question-sert-libre').click();
  // Libre : la fenêtre de Meta tout de suite, sans carte qui redemande « J’ai déjà un numéro » (suivi du lot 1).
  await expect(page.getByTestId('choix-apporte-ouvert')).toContainText('Dans la fenêtre de Meta, choisissez votre entreprise');
  await expect(page.getByTestId('ouvrir-fenetre-meta')).toBeVisible();
  await expect(page.getByTestId('choix-apporte')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText('Votre numéro API');
  await expect(page.getByTestId('choix-coexistence')).toHaveCount(0);
  await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(/QR|télécharger|Téléchargez/);
  // 🔴 L'historique reste au-dessus (Julien, 2026-12-17 : « toute l'étape 2 disparaît ») : chaque réponse en évidence, et
  // plus de « Retour », une autre réponse change la suite.
  await expect(page.getByRole('button', { name: 'Retour' })).toHaveCount(0);
  await expect(page.getByTestId('question-compte-non')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('question-compte-oui')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('question-application-non')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('question-deploiement-api')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('question-numero-non')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('question-sert-libre')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('question-application-oui').click();
  await expect(page.getByTestId('question-deploiement')).toHaveCount(0);
  await expect(page.getByTestId('question-numero')).toHaveCount(0);
  await expect(page.getByTestId('question-sert')).toHaveCount(0);
  await expect(page.getByTestId('choix-apporte-ouvert')).toHaveCount(0);
  // Avec l'application, ce numéro-là ? (Julien, 2026-12-17 : qui l'utilise y a un numéro) : rien ne s'ouvre avant la
  // réponse.
  await expect(page.getByTestId('question-meme-numero')).toBeVisible();
  await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toHaveCount(0);
  await page.getByTestId('question-meme-numero-oui').click();
  await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toBeVisible();
  await expect(page.getByTestId('whatsapp-ordinaire')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Retour' })).toHaveCount(0);
});

test('« Je ne sais pas » : où le vérifier, puis l’application gardée', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  await simulerNumeroFourni(page, { abonnement: null });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await page.getByTestId('question-compte-nsp').click();
  await expect(page.getByTestId('note-compte').getByRole('link', { name: 'business.facebook.com' })).toHaveAttribute('href', 'https://business.facebook.com/');
  await page.getByTestId('question-application-oui').click();
  await page.getByTestId('question-meme-numero-oui').click();
  await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toBeVisible();
  await expect(page.locator('main')).not.toContainText(/télécharger|Téléchargez/);
  // 🔴 Deux lignes et un gros bouton (Julien, 2026-12-17 : « c'est quoi ce blabla indigeste ») : sans compte, qu'il se crée
  // en chemin ; dans tous les cas, où saisir son numéro.
  const carte = page.getByTestId('choix-coexistence-ouvert');
  await expect(carte.getByTestId('coexistence-sans-compte')).toHaveText('Pas encore de compte Meta Business ? La fenêtre de Meta permettra de le créer en chemin.');
  await expect(carte.getByTestId('coexistence-numero')).toHaveText('Saisissez votre numéro dans « Saisir un nouveau numéro de téléphone », puis suivez les écrans.');
  // Rien d'autre à lire : ni ce que l'application perd, ni le moyen de paiement (Claude les dit).
  await expect(carte).not.toContainText(/listes de diffusion|appareils liés|moyen de paiement/);
  await expect(carte.getByTestId('note-carte-application')).toHaveCount(0);
  await expect(carte.getByTestId('ouvrir-fenetre-coexistence')).toHaveClass(/text-base/);
});

test('🔴 avec un compte Meta Business : la question de l’application, et l’application gardée possible (Julien, 2026-12-17)', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  await simulerNumeroFourni(page, { abonnement: null });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await page.getByTestId('question-compte-oui').click();
  // Plus de raccourci vers l'API : comme sans compte, la question de l'application, et rien de l'API avant elle.
  await expect(page.getByTestId('question-application')).toBeVisible();
  await expect(page.getByTestId('choix-apporte-ouvert')).toHaveCount(0);
  await page.getByTestId('question-application-oui').click();
  await page.getByTestId('question-meme-numero-oui').click();
  await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toBeVisible();
  // Un compte déjà là : seule la ligne du numéro.
  await expect(page.getByTestId('coexistence-sans-compte')).toHaveCount(0);
  await expect(page.getByTestId('coexistence-numero')).toBeVisible();
  // Changer la réponse au compte garde la suite : elle ne fait que préparer.
  await page.getByTestId('question-compte-non').click();
  await expect(page.getByTestId('question-compte-non')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('question-meme-numero-oui')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toBeVisible();
});

test('🔴 par l’API avec son numéro qui sert déjà : l’application gardée, WhatsApp ordinaire compris, sous les questions (Julien, 2026-12-17)', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  await simulerNumeroFourni(page, { abonnement: null });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await page.getByTestId('question-compte-oui').click();
  await page.getByTestId('question-application-non').click();
  await page.getByTestId('question-deploiement-api').click();
  await page.getByTestId('question-numero-non').click();
  // Dans WhatsApp, l'application ordinaire : WhatsApp Business d'abord sur le même téléphone, puis on la garde.
  await page.getByTestId('question-sert-whatsapp').click();
  await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toBeVisible();
  await expect(page.getByTestId('ouvrir-fenetre-meta')).toHaveCount(0);
  await expect(page.getByTestId('whatsapp-ordinaire')).toContainText('elle vous propose de reprendre ce numéro, avec vos conversations');
  // WhatsApp Business s'installe sur le même téléphone : ses deux magasins, avec leur icône, sous la phrase.
  const ordinaire = page.getByTestId('whatsapp-ordinaire');
  await expect(ordinaire.getByRole('link', { name: 'App Store (iPhone)' })).toHaveAttribute('href', /id1386412985/);
  await expect(ordinaire.getByRole('link', { name: 'Google Play (Android)' })).toHaveAttribute('href', /com\.whatsapp\.w4b/);
  await expect(ordinaire.getByRole('link').locator('svg')).toHaveCount(2);
  // Dans WhatsApp Business : on la garde, sans rien à installer.
  await page.getByTestId('question-sert-business').click();
  await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toBeVisible();
  await expect(page.getByTestId('whatsapp-ordinaire')).toHaveCount(0);
  // Les questions restent au-dessus, la réponse en évidence ; une autre réponse change la suite.
  await expect(page.getByTestId('question-numero-non')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('choix-apporte-ouvert')).toHaveCount(0);
  await page.getByTestId('question-numero-oui').click();
  await expect(page.getByTestId('choix-coexistence-ouvert')).toHaveCount(0);
  await expect(page.getByTestId('question-sert')).toHaveCount(0);
  await expect(page.getByTestId('issue-fourni')).toBeVisible();
  // Et « Non merci » repose où il sert, sans rien d'ouvert.
  await page.getByTestId('question-numero-non').click();
  await expect(page.getByTestId('issue-fourni')).toHaveCount(0);
  await expect(page.getByTestId('question-sert-libre')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('choix-apporte-ouvert')).toHaveCount(0);
  await expect(page.getByTestId('choix-coexistence-ouvert')).toHaveCount(0);
});

test('🔴 sans compte ni application, par l’API, sans numéro : un numéro de chez nous, relié par la fenêtre de Meta, jamais dans l’application (2026-11-12, lot 4)', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  const etat = await simulerNumeroFourni(page, { abonnement: 'actif', lecturesAvantCode: 100 });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await page.getByTestId('question-compte-non').click();
  await page.getByTestId('question-application-non').click();
  await page.getByTestId('question-deploiement-api').click();
  await page.getByTestId('question-numero-oui').click();
  const issue = page.getByTestId('issue-fourni');
  await expect(issue).toContainText('Un numéro de chez nous, relié par Meta');
  await expect(issue).toContainText('la fenêtre de Meta le relie à l’API officielle de WhatsApp');
  // 🔴 Rien sur l'application : ni à télécharger, ni à garder, ni ses magasins.
  await expect(issue).not.toContainText(/application|Téléchargez|App Store|Google Play/);
  await expect(page.getByTestId('choix-apporte-ouvert')).toHaveCount(0);
  // 🔴 Plus de « Fournissez-moi un numéro » après « Oui, Messaging Me fournit un numéro » (suivi du lot 1).
  await expect(page.getByTestId('choix-issue-fourni')).toHaveCount(0);
  await expect(page.getByTestId('question-numero-oui')).toHaveAttribute('aria-pressed', 'true');
  // 🔴 La voie retenue chez le serveur (lot 3 du 2026-11-17) : la fenêtre de Meta, jamais l'application.
  await expect.poll(() => etat.destinations).toEqual([{ destination: 'api' }]);
  await expect(page.getByTestId('choix-fourni-ouvert').getByTestId('issue-fourni')).toContainText('la fenêtre de Meta le relie');
  // 🔴 Le tunnel de la console n'a pas l'encadré « Avant de commencer » : les questions le disent une à une (2026-11-17).
  await expect(page.getByTestId('prerequis-meta')).toHaveCount(0);
  await page.getByTestId('obtenir-numero').click();
  await expect(page.getByTestId('numero-fourni')).toHaveText('+441235619343');
  // Par la fenêtre de Meta, le code par l'appel (lot 2c), jamais dans l'application.
  await expect(page.getByTestId('etapes-numero-fourni').locator('li[data-insiste]')).toContainText('Phone call');
  await expect(page.getByTestId('code-capte')).toContainText('En attente du code de Meta');
  await expect(page.getByTestId('ouvrir-fenetre-meta')).toBeVisible();
  await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toHaveCount(0);
  await expect(page.getByTestId('suite-fourni-application')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(/QR/);
  expect(etat.gestes).toEqual(['obtenir']);
  // 🔴 Un rechargement reprend le numéro par la fenêtre de Meta : la mémoire de l'onglet dit `fourni`.
  await page.reload();
  await expect(page.getByTestId('numero-fourni')).toHaveText('+441235619343');
  await expect(page.getByTestId('ouvrir-fenetre-meta')).toBeVisible();
  await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toHaveCount(0);
});

test('🔴 la reprise d’un numéro fourni mis dans l’application : sa variante, ses étapes, puis la garder', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  // L'onglet a gardé la variante (`fourni_application`), et le numéro est déjà attribué.
  await page.addInitScript(() => { window.localStorage.setItem('mba.numero-variante.t-e2e', 'fourni_application'); });
  const etat = await simulerNumeroFourni(page, { abonnement: 'actif', lecturesAvantCode: 100 });
  etat.numero = '+441235619343';
  await page.goto('/connecter-whatsapp');
  await expect(page.getByTestId('numero-fourni')).toHaveText('+441235619343');
  await expect(page.getByTestId('etapes-numero-fourni')).toContainText('créez le compte avec ce numéro');
  await expect(page.getByTestId('code-capte')).toContainText('En attente du code de WhatsApp');
  await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toBeVisible();
  await expect(page.getByTestId('ouvrir-fenetre-meta')).toHaveCount(0);
  await expect(page.getByTestId('suite-fourni-application')).toContainText('Dès le premier jour');
  await expect(page.getByTestId('suite-fourni-application')).not.toContainText('Meta refuse');
  await expect(page.locator('main')).not.toContainText(/QR/);
  expect(etat.gestes).toEqual([]);
});

test('🟡 avec l’application et ce numéro-là, aucune autre question ni numéro proposé', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  await simulerNumeroFourni(page, { abonnement: null });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await page.getByTestId('question-compte-nsp').click();
  await page.getByTestId('question-application-oui').click();
  await page.getByTestId('question-meme-numero-oui').click();
  await expect(page.getByTestId('question-deploiement')).toHaveCount(0);
  await expect(page.getByTestId('question-numero')).toHaveCount(0);
  await expect(page.getByTestId('question-fournir')).toHaveCount(0);
  await expect(page.getByTestId('issue-fourni')).toHaveCount(0);
  await expect(page.getByTestId('issue-fourni-application')).toHaveCount(0);
  await expect(page.getByTestId('issue-installer')).toHaveCount(0);
  await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toBeVisible();
});

/**
 * LE CAS 4 (Julien, 2026-11-08, lot 3a), revu aux lots 3 et 4 du 2026-11-17 : l'application WhatsApp Business, un numéro
 * dedans, mais pas celui-là. « Comment voulez-vous utiliser WhatsApp ? » propose alors un 2e compte dans l'application
 * (deux au plus) ou l'API ; l'application demande s'il faut fournir un numéro. Oui, un numéro de chez nous mis DANS
 * l'application, puis la fenêtre de Meta la garde (`fourni_application`), et la console retient la voie de l'application
 * chez le serveur.
 */
test('🔴 le cas 4 : l’application, pas ce numéro-là, un 2e compte, un numéro de chez nous mis dans l’application, puis la garder (lots 3 et 4)', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  const etat = await simulerNumeroFourni(page, { lecturesAvantCode: 100 });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await page.getByTestId('question-compte-non').click();
  await page.getByTestId('question-application-oui').click();
  await expect(page.getByTestId('question-meme-numero')).toContainText('Voulez-vous utiliser ce numéro-là ?');
  await expect(page.getByTestId('question-meme-numero')).toContainText('Celui de votre application WhatsApp Business.');
  // Ses deux cartes à puces (2026-12-17) : ce qu'on garde, ce qu'on n'a pas, et ce que fait Messaging Me.
  const ceNumero = page.getByTestId('meme-numero-oui');
  for (const l of [
    'Oui, ce numéro-là', 'Vous continuez à parler à vos clients depuis l’application WhatsApp Business.',
    'Vous automatisez aussi vos messages (envois et réponses) avec Messaging Me.', NUMERO_VU,
    'Messaging Me relie votre numéro de l’application à l’API officielle de WhatsApp, par la coexistence de Meta.',
  ]) await expect(ceNumero).toContainText(l);
  await expect(page.getByTestId('meme-numero-non')).toContainText('Vous choisirez ensuite : un 2e compte dans l’application, ou l’API officielle.');
  await expect(page.getByTestId('question-deploiement')).toHaveCount(0);
  await expect(page.getByTestId('question-fournir')).toHaveCount(0);
  await page.getByTestId('question-meme-numero-non').click();
  // Pas ce numéro-là (lot 4) : un 2e compte dans l'application, ou l'API. Rien d'autre avant la réponse.
  await expect(page.getByTestId('question-deploiement')).toHaveAttribute('data-variante', 'second');
  await expect(page.getByTestId('deploiement-application')).toContainText('Un 2e compte dans l’application WhatsApp Business');
  await expect(page.getByTestId('question-fournir')).toHaveCount(0);
  await expect(page.getByTestId('question-numero')).toHaveCount(0);
  await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toHaveCount(0);
  await page.getByTestId('question-deploiement-application').click();
  const fournir = page.getByTestId('question-fournir');
  await expect(fournir).toContainText('Souhaitez-vous qu’on vous fournisse un numéro ?');
  await expect(fournir).toContainText('Un numéro britannique dédié, que vous mettez dans votre application WhatsApp Business.');
  // Le 2e compte se crée dans l'application qu'on a déjà : rien à installer.
  await expect(page.getByTestId('note-installer-application')).toHaveCount(0);
  await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toHaveCount(0);
  await expect(page.getByTestId('question-fournir-oui')).toHaveText('Oui, Messaging Me fournit un numéro');
  await expect(page.getByTestId('question-fournir-non')).toHaveText('Non merci, je fournis moi-même un numéro');
  await page.getByTestId('question-fournir-oui').click();
  const issue = page.getByTestId('issue-fourni-application');
  await expect(issue).toContainText('Un numéro de chez nous, dans votre application WhatsApp Business');
  await expect(issue).toContainText('inclus en formule Pro');
  // Son prix selon l'espace (lot 5 du 2026-11-17) : une Free le lit avec la formule Pro qui l'inclut.
  await expect(issue.getByTestId('prix-numero-fourni')).toHaveText('Ce numéro coûte 3,50 € par mois en formule Free, et il est inclus en formule Pro.');
  await expect(issue).toContainText('le code de vérification s’affiche sur la page de connexion');
  await expect(issue).toContainText('appuyez sur le bouton « Ouvrir la fenêtre de Meta », qui relie ainsi votre application à Messaging Me');
  // Comme chaque voie qui garde l'application : Meta se paie avec sa carte.
  await expect(issue.getByTestId('note-carte-application')).toHaveText('Vous payez Meta avec votre carte : la ligne de crédit n’est pas possible avec l’application.');
  await expect(page.getByTestId('issue-installer')).toHaveCount(0);
  await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toHaveCount(0);
  // Les questions restent : « Oui » à ce numéro-là rouvre la carte de l'application, « Non » repose « Comment voulez-vous
  // utiliser WhatsApp ? », sans réponse ni suite.
  await expect(page.getByTestId('question-meme-numero-non')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('question-meme-numero-oui').click();
  await expect(page.getByTestId('question-deploiement')).toHaveCount(0);
  await expect(page.getByTestId('question-fournir')).toHaveCount(0);
  await expect(page.getByTestId('issue-fourni-application')).toHaveCount(0);
  await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toBeVisible();
  await page.getByTestId('question-meme-numero-non').click();
  await expect(page.getByTestId('question-deploiement-application')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('question-deploiement-api')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('question-fournir')).toHaveCount(0);
  await page.getByTestId('question-deploiement-application').click();
  await expect(page.getByTestId('question-fournir-oui')).toHaveAttribute('aria-pressed', 'false');
  await page.getByTestId('question-fournir-oui').click();
  // 🔴 La voie de l'application, retenue chez le serveur dès la réponse : sans elle, il ne montrerait pas le code de
  // l'application. Deux fois « Oui », deux fois retenue.
  await expect.poll(() => etat.destinations).toEqual([{ destination: 'application' }, { destination: 'application' }]);
  // Ce qu'est ce numéro, dit une fois en tête de sa carte, sous les questions.
  await expect(page.getByTestId('choix-fourni-ouvert').getByTestId('issue-fourni-application')).toContainText('Vous l’ajoutez dans votre application WhatsApp Business');
  // 🔴 Le tunnel de la console n'a pas l'encadré « Avant de commencer » : les questions le disent une à une (2026-11-17).
  await expect(page.getByTestId('prerequis-meta')).toHaveCount(0);
  await page.getByTestId('obtenir-numero').click();
  await expect(page.getByTestId('numero-fourni')).toHaveText('+441235619343');
  // Le numéro mis dans l'application : ses étapes et son code, puis la fenêtre qui garde l'application, jamais celle du
  // numéro API.
  await expect(page.getByTestId('etapes-numero-fourni')).toContainText('créez le compte avec ce numéro');
  await expect(page.getByTestId('code-capte')).toContainText('En attente du code de WhatsApp');
  await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toBeVisible();
  await expect(page.getByTestId('ouvrir-fenetre-meta')).toHaveCount(0);
  await expect(page.getByTestId('suite-fourni-application')).toContainText('Dès le premier jour');
  await expect(page.getByTestId('suite-fourni-application')).not.toContainText('Meta refuse');
  await expect(page.getByTestId('suite-fourni-application').getByTestId('note-carte-application')).toBeVisible();
  await expect(page.locator('main')).not.toContainText(/QR/);
  expect(etat.gestes).toEqual(['obtenir']);
  // 🔴 Un rechargement reprend le numéro dans l'application : la mémoire de l'onglet dit `fourni_application`.
  await page.reload();
  await expect(page.getByTestId('numero-fourni')).toHaveText('+441235619343');
  await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toBeVisible();
  await expect(page.getByTestId('ouvrir-fenetre-meta')).toHaveCount(0);
});

test('🔴 la voie de l’application refusée par le serveur (une API d’avant la route) : rien n’avance, la page le dit (relecture du lot 3)', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  const etat = await simulerNumeroFourni(page, { sansRouteDeLaVoie: true });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await page.getByTestId('question-compte-non').click();
  await page.getByTestId('question-application-oui').click();
  await page.getByTestId('question-meme-numero-non').click();
  await page.getByTestId('question-deploiement-application').click();
  await page.getByTestId('question-fournir-oui').click();
  await expect.poll(() => etat.destinations).toEqual([{ destination: 'application' }]);
  // Sans la voie retenue, le code de l'application serait caché : la page ne mène pas au paiement du numéro.
  await expect(page.getByTestId('erreur-connexion')).toContainText('Ce choix n’a pas pu être enregistré. Réessayez dans quelques minutes.');
  await expect(page.getByTestId('choix-fourni-ouvert')).toHaveCount(0);
  await expect(page.getByTestId('issue-fourni-application')).toHaveCount(0);
  expect(etat.gestes).toEqual([]);
});

test('🔴 pas ce numéro-là, « Avec l’application » : « Non » au numéro fourni, un numéro à vous à y installer, puis la garder (lots 3 et 4)', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  const etat = await simulerNumeroFourni(page, { abonnement: null });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await page.getByTestId('question-compte-non').click();
  await page.getByTestId('question-application-oui').click();
  await page.getByTestId('question-meme-numero-non').click();
  // Pas ce numéro-là : comment utiliser WhatsApp (lot 4), puis, avec l'application (un 2e compte), la question du numéro
  // fourni.
  await expect(page.getByTestId('question-deploiement')).toHaveAttribute('data-variante', 'second');
  await expect(page.getByTestId('question-fournir')).toHaveCount(0);
  await page.getByTestId('question-deploiement-application').click();
  await expect(page.getByTestId('question-fournir')).toContainText('Souhaitez-vous qu’on vous fournisse un numéro ?');
  await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toHaveCount(0);
  await page.getByTestId('question-fournir-non').click();
  const installer = page.getByTestId('issue-installer');
  // 🔴 Un avertissement d'une ligne, avec son point d'exclamation (Julien, 2026-12-17 : « et puis c'est tout ») : ni titre
  // ni paragraphes.
  await expect(installer.getByTestId('avertissement-installer')).toHaveText('Avant d’appuyer sur « Ouvrir la fenêtre de Meta », assurez-vous que votre numéro est enregistré sur votre application WhatsApp Business.');
  await expect(installer.getByTestId('avertissement-installer').locator('svg')).toHaveCount(1);
  await expect(installer).not.toContainText(/Mettez un numéro à vous|une ligne mobile|qui relie ainsi votre application/);
  // Sous l'avertissement, la carte qui garde l'application : ses deux lignes et son bouton, ni magasins ni QR code.
  await expect(installer.getByTestId('choix-coexistence-ouvert')).toBeVisible();
  await expect(installer.getByTestId('ouvrir-fenetre-coexistence')).toBeVisible();
  await expect(installer.getByTestId('note-carte-application')).toHaveCount(0);
  await expect(page.getByTestId('whatsapp-ordinaire')).toHaveCount(0);
  await expect(installer).not.toContainText(/QR|scann|App Store|Google Play/);
  await expect(page.getByTestId('issue-fourni-application')).toHaveCount(0);
  // « Oui » au numéro fourni : le numéro de chez nous mis dans l'application, à la place (« Oui », « Non », « Avec
  // l’application », « Oui »).
  await page.getByTestId('question-fournir-oui').click();
  await expect(page.getByTestId('issue-installer')).toHaveCount(0);
  await expect(page.getByTestId('issue-fourni-application')).toBeVisible();
  // Ce numéro-là, finalement : on garde l'application, et la suite de l'autre réponse s'efface.
  await page.getByTestId('question-meme-numero-oui').click();
  await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toBeVisible();
  await expect(page.getByTestId('question-deploiement')).toHaveCount(0);
  await expect(page.getByTestId('question-fournir')).toHaveCount(0);
  await expect(page.getByTestId('issue-fourni-application')).toHaveCount(0);
  await expect(page.getByTestId('choix-fourni-ouvert')).toHaveCount(0);
  // Répondre n'attribue ni ne fait payer rien : seul le bouton du numéro le fait. « Oui » a retenu la voie.
  expect(etat.gestes).toEqual([]);
  expect(etat.destinations).toEqual([{ destination: 'application' }]);
});

/*
 * LE LOT 4 DU 2026-11-17 (même plan, après l'essai de la console par Julien) : « Comment voulez-vous utiliser
 * WhatsApp ? » et ses trois variantes, « Oui » au numéro qui ne propose plus que le sien, la bulle de « WhatsApp
 * Business », les étapes à venir sous le paiement du numéro fourni, et le défilement de l'arbre.
 */

/** Le numéro, pas le nom : la puce grise des cartes de l'application (validée par Julien le 2026-12-17). */
const NUMERO_VU = 'Vos clients voient votre numéro, pas le nom de votre entreprise.';

/**
 * Les deux cartes à puces de « Comment voulez-vous utiliser WhatsApp ? » (2026-12-17), au mot près : le titre, les puces
 * et le pied de chacune ; la carte de l'application mène à sa fiche, et plus aucune bulle « Ce que ça change ».
 */
async function cartesDeploiement(page: Page, application: { titre: string; pied?: string }) {
  const app = page.getByTestId('deploiement-application');
  for (const l of [
    application.titre, 'Vous utilisez l’application au quotidien pour répondre et envoyer vos messages.',
    'Vous automatisez aussi vos envois et vos réponses avec Messaging Me.', NUMERO_VU, ...(application.pied ? [application.pied] : []),
  ]) await expect(app).toContainText(l);
  await expect(app.getByRole('link', { name: 'En savoir plus' })).toHaveAttribute('href', /\/aide\/garder-mon-application-whatsapp-business\/$/);
  const api = page.getByTestId('deploiement-api');
  for (const l of [
    'Directement par l’API officielle', 'Toutes vos réponses et vos envois se font dans Messaging Me.',
    'Le nom de votre entreprise s’affiche à la place du numéro.', 'Pas d’application pour répondre depuis votre téléphone.',
  ]) await expect(api).toContainText(l);
  await expect(page.getByTestId('question-deploiement')).not.toContainText('Ce que ça change');
}

test('🔴 « Non » à l’application, « Par l’API », « Non merci » au numéro fourni : le sien seul, la fenêtre de Meta tout de suite (lot 4, suivi du lot 1)', async ({ page }) => {
  // Julien, 2026-11-17 : à qui répond avoir un numéro qu'il pourrait utiliser, « il ne faut pas lui proposer de lui
  // fournir un numéro ».
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  const etat = await simulerNumeroFourni(page, { abonnement: null });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await page.getByTestId('question-compte-non').click();
  await page.getByTestId('question-application-non').click();
  await page.getByTestId('question-deploiement-api').click();
  await page.getByTestId('question-numero-non').click();
  await page.getByTestId('question-sert-libre').click();
  const issue = page.getByTestId('choix-apporte-ouvert');
  await expect(issue.getByTestId('ouvrir-fenetre-meta')).toBeVisible();
  await expect(page.getByTestId('issue-fourni')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText('Fournissez-moi un numéro');
  // Son numéro passe par la fenêtre de Meta : rien n'est attribué, payé ni retenu.
  expect(etat.gestes).toEqual([]);
  expect(etat.destinations).toEqual([]);
});

test('🔴 sans l’application : « Comment voulez-vous utiliser WhatsApp ? », deux cartes à puces, et l’application à installer d’abord (lot 4, 2026-12-17)', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  const etat = await simulerNumeroFourni(page, { abonnement: null });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await page.getByTestId('question-compte-non').click();
  await expect(page.getByTestId('question-deploiement')).toHaveCount(0);
  await page.getByTestId('question-application-non').click();
  // La souris hors de l'arbre : seul le geste du test ouvre une bulle.
  await page.mouse.move(0, 0);
  const question = page.getByTestId('question-deploiement');
  await expect(question).toHaveAttribute('data-variante', 'sans');
  await expect(question).toContainText('Comment voulez-vous utiliser WhatsApp ?');
  await expect(question).toContainText('Deux façons de relier votre numéro à Messaging Me.');
  await cartesDeploiement(page, { titre: 'Avec l’application WhatsApp Business' });
  // Rien de choisi d'avance, rien de la suite.
  await expect(page.getByTestId('question-deploiement-application')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('question-deploiement-api')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('note-installer-application')).toHaveCount(0);
  await expect(page.getByTestId('question-fournir')).toHaveCount(0);
  await expect(page.getByTestId('question-numero')).toHaveCount(0);


  // L'application : l'installer d'abord, elle est gratuite, ses deux magasins ; puis faut-il fournir un numéro ?
  await page.getByTestId('question-deploiement-application').click();
  await expect(page.getByTestId('question-deploiement-application')).toHaveAttribute('aria-pressed', 'true');
  const note = page.getByTestId('note-installer-application');
  await expect(note).toContainText('Installez d’abord WhatsApp Business sur votre téléphone : elle est gratuite.');
  await expect(note.getByRole('link', { name: 'App Store (iPhone)' })).toHaveAttribute('href', 'https://apps.apple.com/app/whatsapp-business/id1386412985');
  await expect(note.getByRole('link', { name: 'Google Play (Android)' })).toHaveAttribute('href', 'https://play.google.com/store/apps/details?id=com.whatsapp.w4b');
  await expect(page.getByTestId('question-fournir')).toContainText('Souhaitez-vous qu’on vous fournisse un numéro ?');
  await expect(page.getByTestId('question-numero')).toHaveCount(0);
  // L'API, finalement : rien à installer ni de numéro fourni à demander, la question de son numéro.
  await page.getByTestId('question-deploiement-api').click();
  await expect(page.getByTestId('note-installer-application')).toHaveCount(0);
  await expect(page.getByTestId('question-fournir')).toHaveCount(0);
  await expect(page.getByTestId('question-numero')).toContainText('Souhaitez-vous qu’on vous fournisse un numéro ?');
  // Répondre ne retient ni n'attribue rien.
  expect(etat.gestes).toEqual([]);
  expect(etat.destinations).toEqual([]);
});

test('🔴 pour un autre numéro que celui de l’application : rien à installer, et « un 2e compte, deux au plus » (lot 4)', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  await simulerNumeroFourni(page, { abonnement: null });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await page.getByTestId('question-compte-nsp').click();
  await page.getByTestId('question-application-oui').click();
  await expect(page.getByTestId('question-deploiement')).toHaveCount(0);
  // Pas ce numéro-là : un 2e compte dans la même application, qui en porte deux au plus. La souris hors de l'arbre : seul
  // le geste du test ouvre une bulle.
  await page.getByTestId('question-meme-numero-non').click();
  await page.mouse.move(0, 0);
  await expect(page.getByTestId('question-deploiement')).toHaveAttribute('data-variante', 'second');
  await cartesDeploiement(page, {
    titre: 'Un 2e compte dans l’application WhatsApp Business',
    pied: 'Une application WhatsApp Business porte deux comptes au plus.',
  });
  // La question n'a pas encore de réponse.
  await expect(page.getByTestId('question-deploiement-application')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('question-fournir')).toHaveCount(0);
  await page.getByTestId('question-deploiement-application').click();
  await expect(page.getByTestId('question-fournir')).toBeVisible();
  await expect(page.getByTestId('note-installer-application')).toHaveCount(0);
  // L'API, pour cet autre numéro : la question de son numéro.
  await page.getByTestId('question-deploiement-api').click();
  await expect(page.getByTestId('question-fournir')).toHaveCount(0);
  await expect(page.getByTestId('question-numero')).toBeVisible();
});

test('🟡 la bulle de « WhatsApp Business » : le logo de l’application, ce qu’elle est, et ses deux magasins (lot 4)', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  await simulerNumeroFourni(page, { abonnement: null });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await page.getByTestId('question-compte-non').click();
  // La souris hors de l'arbre : seul le geste du test ouvre la bulle.
  await page.mouse.move(0, 0);
  const question = page.getByTestId('question-application');
  const terme = question.getByTestId('bulle-whatsapp-business');
  const bulle = question.getByTestId('bulle-whatsapp-business-bulle');
  // Le terme du titre ouvre la bulle ; fermée, elle n'ajoute rien à ce qu'on lit.
  await expect(terme).toHaveText('WhatsApp Business');
  await expect(question).toContainText('Utilisez-vous l’application WhatsApp Business ?', { useInnerText: true });
  await expect(bulle).toBeHidden();
  await expect(terme).toHaveAttribute('aria-expanded', 'false');
  await terme.hover();
  await expect(bulle).toBeVisible();
  await expect(terme).toHaveAttribute('aria-expanded', 'true');
  await expect(bulle).toContainText('L’application WhatsApp des professionnels, gratuite : son logo est la bulle verte de WhatsApp, marquée d’un +. Elle est distincte de WhatsApp, l’application ordinaire.');
  // Le logo de l'application, celui de la vitrine, et il se charge : un fichier oublié dans `web/public/` laisserait un
  // cadre vide.
  const logo = bulle.locator('img');
  await expect(logo).toHaveAttribute('src', '/logos/whatsapp-business.png');
  await expect(logo).toBeVisible();
  await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  // Ses deux magasins, avec leur icône.
  await expect(bulle.getByRole('link', { name: 'App Store (iPhone)' })).toHaveAttribute('href', 'https://apps.apple.com/app/whatsapp-business/id1386412985');
  await expect(bulle.getByRole('link', { name: 'Google Play (Android)' })).toHaveAttribute('href', 'https://play.google.com/store/apps/details?id=com.whatsapp.w4b');
  await expect(bulle.getByRole('link').locator('svg')).toHaveCount(2);
  await page.mouse.move(0, 0);
  await expect(bulle).toBeHidden();
  // Au doigt : un clic seul, sans survol ni focus, l'ouvre aussi (le cas de l'ancienne bulle « Ce que ça change »).
  await terme.dispatchEvent('click');
  await expect(bulle).toBeVisible();
  // Au clavier : le focus l'ouvre, il passe à ses liens sans la fermer, et Échap la ferme.
  await terme.focus();
  await expect(bulle).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(bulle.getByRole('link', { name: 'App Store (iPhone)' })).toBeFocused();
  await expect(bulle).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(bulle).toBeHidden();
  // La bulle n'est pas une réponse : la question attend toujours la sienne.
  await expect(page.getByTestId('question-application-oui')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('question-application-non')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('question-deploiement')).toHaveCount(0);
});

/** Les étapes à venir du numéro fourni : la première en cours (en gras), les suivantes grisées. */
async function etapesAVenir(page: Page, premiere: string, suivantes: readonly string[]) {
  const etapes = page.getByTestId('choix-fourni-ouvert').getByTestId('etapes-a-venir').locator('li');
  await expect(etapes).toHaveText([premiere, ...suivantes]);
  await expect(etapes.first()).toHaveAttribute('aria-current', 'step');
  await expect(etapes.first()).not.toHaveClass(/text-ink-400/);
  for (let i = 1; i <= suivantes.length; i += 1) {
    await expect(etapes.nth(i)).not.toHaveAttribute('aria-current');
    await expect(etapes.nth(i)).toHaveClass(/text-ink-400/);
  }
}
/** Après le numéro fourni par la fenêtre de Meta, puis après le numéro mis dans l'application. */
const ETAPES_FENETRE_META = ['Votre numéro s’affiche, et son code quand Meta l’appelle', 'La fenêtre de Meta : vous y saisissez le numéro et le code'];
const ETAPES_APPLICATION = ['Vous l’ajoutez dans l’application : son code s’affiche ici', 'La fenêtre de Meta garde votre application'];

test.describe('les étapes à venir, grisées, sous le paiement du numéro fourni (lot 4)', () => {
  test('🟡 par la fenêtre de Meta : « Payer le numéro » en cours, puis le numéro et son code, puis la fenêtre de Meta', async ({ page }) => {
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    await simulerNumeroFourni(page, { abonnement: null });
    await page.goto('/connecter-whatsapp');
    await page.getByTestId('carte-meta-choisir').click();
    await page.getByTestId('question-compte-non').click();
    await page.getByTestId('question-application-non').click();
    await page.getByTestId('question-deploiement-api').click();
    await page.getByTestId('question-numero-oui').click();
    await expect(page.getByTestId('payer-numero')).toBeVisible();
    await etapesAVenir(page, 'Payer le numéro', ETAPES_FENETRE_META);
  });

  test('🟡 mis dans l’application : « Payer le numéro » en cours, puis l’y ajouter, puis la fenêtre de Meta qui la garde', async ({ page }) => {
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    const etat = await simulerNumeroFourni(page, { abonnement: null });
    await page.goto('/connecter-whatsapp');
    await page.getByTestId('carte-meta-choisir').click();
    await page.getByTestId('question-compte-non').click();
    await page.getByTestId('question-application-non').click();
    await page.getByTestId('question-deploiement-application').click();
    await page.getByTestId('question-fournir-oui').click();
    await expect.poll(() => etat.destinations).toEqual([{ destination: 'application' }]);
    await expect(page.getByTestId('payer-numero')).toBeVisible();
    await etapesAVenir(page, 'Payer le numéro', ETAPES_APPLICATION);
  });

  test('🟡 le numéro inclus dans le Pro : « Obtenir le numéro » en cours, puis les étapes du numéro une fois obtenu', async ({ page }) => {
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    await simulerNumeroFourni(page, { abonnement: null, inclusDansLePro: true, lecturesAvantCode: 100 });
    await page.goto('/connecter-whatsapp');
    await page.getByTestId('carte-meta-choisir').click();
    await allerAuNumeroFourni(page);
    await expect(page.getByTestId('numero-inclus')).toBeVisible();
    await etapesAVenir(page, 'Obtenir le numéro', ETAPES_FENETRE_META);
    // Le numéro obtenu, ses propres étapes prennent la place des étapes à venir.
    await page.getByTestId('obtenir-numero').click();
    await expect(page.getByTestId('numero-fourni')).toHaveText('+441235619343');
    await expect(page.getByTestId('etapes-a-venir')).toHaveCount(0);
    await expect(page.getByTestId('etapes-numero-fourni')).toBeVisible();
  });
});

test.describe('l’arbre de la console défile seul (lot 4)', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test('🟡 après chaque réponse, la suite vient entière à l’écran, sans défiler à la main', async ({ page }) => {
    // Julien, 2026-11-17 : « on est obligé de scroller à la main pour descendre à la dernière question ».
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    await simulerNumeroFourni(page, { abonnement: null });
    await page.goto('/connecter-whatsapp');
    await page.getByTestId('carte-meta-choisir').click();
    // Chaque réponse, et ce qui doit venir à l'écran. Hors la première et celle qui remonte changer de branche, chaque
    // réponse se clique dans ce qui vient d'arriver : Playwright n'a pas à défiler pour elle, seul le parcours l'a amenée.
    // « Entière » à l'arrondi du défilement près (95 %) : sans le défilement, la suite apparaît coupée par le bas de
    // l'écran.
    const etapes: Array<[string, string]> = [
      ['question-compte-non', 'question-application'],
      ['question-application-non', 'question-deploiement'],
      ['question-deploiement-api', 'question-numero'],
      // La dernière réponse ouvre sa suite sous les questions : elle vient à l'écran elle aussi (suivi du lot 1).
      ['question-numero-non', 'question-sert'],
      ['question-sert-libre', 'choix-apporte-ouvert'],
      // Une réponse plus haut change de branche : l'application, pas ce numéro-là, un 2e compte, un numéro fourni.
      ['question-application-oui', 'question-meme-numero'],
      ['question-meme-numero-non', 'question-deploiement'],
      ['question-deploiement-application', 'question-fournir'],
      ['question-fournir-oui', 'issue-fourni-application'],
    ];
    for (const [reponse, suite] of etapes) {
      await page.getByTestId(reponse).click();
      // La souris hors de l'arbre : le défilement ne la fait passer sur aucune bulle, qui couvrirait le bouton suivant.
      await page.mouse.move(0, 0);
      await expect(page.getByTestId(suite), `après ${reponse}`).toBeInViewport({ ratio: 0.95 });
    }
  });
});

// --- « Écrivez-nous » pendant la connexion (lot 4 du tunnel, spec § 10) ---

/** L'issue « son propre numéro, par la fenêtre de Meta » ouverte : le lien « Écrivez-nous » est dessous. */
async function ouvrirUneIssue(page: Page): Promise<void> {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  await simulerNumeroFourni(page, { abonnement: null });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await page.getByTestId('question-compte-non').click();
  await page.getByTestId('question-application-non').click();
  await page.getByTestId('question-deploiement-api').click();
  // Le lien n'existe pas tant qu'il n'y a que des questions à lire.
  await expect(page.getByTestId('ecrire-au-support')).toHaveCount(0);
  await page.getByTestId('question-numero-non').click();
  await page.getByTestId('question-sert-libre').click();
  await expect(page.getByTestId('choix-apporte-ouvert')).toBeVisible();
}

/** La route du support : ce qu'elle a reçu, et ce qu'elle répond. */
async function simulerSupportConnexion(page: Page, reponse: { status: number; body: unknown } = { status: 200, body: { ok: true, reponseA: 'admin@e2e.test' } }) {
  const recus: Array<{ message: string; captures: Array<{ donnees: string }>; contexte: Record<string, string> }> = [];
  await page.route('**/api/backend/tenants/*/support/connexion', (route) => {
    recus.push(route.request().postDataJSON() as (typeof recus)[number]);
    return route.fulfill({ status: reponse.status, contentType: 'application/json', body: JSON.stringify(reponse.body) });
  });
  return recus;
}

/** Une vraie image PNG, fabriquée par le navigateur du test : `largeur` × `hauteur`, en base64 nu. */
function pngDeTest(page: Page, largeur: number, hauteur: number): Promise<string> {
  return page.evaluate(([l, h]) => {
    const toile = document.createElement('canvas');
    toile.width = l!;
    toile.height = h!;
    const d = toile.getContext('2d')!;
    d.fillStyle = '#25d366';
    d.fillRect(0, 0, l!, h!);
    d.fillStyle = '#111111';
    d.fillRect(20, 20, l! / 2, h! / 3);
    return toile.toDataURL('image/png').split(',')[1]!;
  }, [largeur, hauteur]);
}

/** Colle une image dans la fenêtre, comme Ctrl+V après une capture d'écran. */
async function collerUneImage(page: Page, base64: string): Promise<void> {
  // Les octets décodés sur place : un `fetch('data:…')` serait refusé par la CSP de la console, à raison.
  await page.getByTestId('support-connexion-zone').evaluate((zone, b64) => {
    const octets = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const presse = new DataTransfer();
    presse.items.add(new File([octets], 'Capture d’écran.png', { type: 'image/png' }));
    zone.dispatchEvent(new ClipboardEvent('paste', { clipboardData: presse, bubbles: true, cancelable: true }));
  }, base64);
}

test('🔴 « Écrivez-nous » : le message part avec les captures réduites et ce que la page sait, et dit où la réponse arrivera (lot 4)', async ({ page }) => {
  await ouvrirUneIssue(page);
  const recus = await simulerSupportConnexion(page);
  await page.getByTestId('ecrire-au-support').click();
  const fenetre = page.getByTestId('support-connexion');
  await expect(fenetre).toContainText('Réponse sous 4 h ouvrées');
  // Rien à envoyer tant que rien n'est écrit.
  await expect(page.getByTestId('support-connexion-envoyer')).toBeDisabled();

  // Ce qui part avec le message se lit avant l'envoi, en clair : jamais les clés que l'équipe reçoit.
  const joint = page.getByTestId('support-connexion-joint');
  await joint.locator('summary').click();
  await expect(joint.locator('li')).toHaveText([
    'Vos réponses aux questions de cette page, et le chemin que vous avez ouvert.',
    'Le dernier état de la connexion : une erreur affichée, par exemple.',
    'La page, la langue, la taille de votre écran et votre navigateur.',
    'Votre formule, l’état de votre numéro et l’historique de votre connexion sur 30 jours.',
  ]);
  await expect(joint).toContainText('Aucun mot de passe, aucun code de vérification.');
  await expect(joint).not.toContainText('compte=non');

  // Une capture collée, une choisie : deux vignettes. Le retrait en enlève une.
  const grande = await pngDeTest(page, 3200, 1800);
  await collerUneImage(page, grande);
  await expect(page.getByTestId('support-connexion-capture')).toHaveCount(1);
  const petite = Buffer.from(await pngDeTest(page, 400, 300), 'base64');
  await page.getByTestId('support-connexion-fichier').setInputFiles({ name: 'ecran.png', mimeType: 'image/png', buffer: petite });
  await expect(page.getByTestId('support-connexion-capture')).toHaveCount(2);
  await page.getByTestId('support-connexion-retirer').first().click();
  await expect(page.getByTestId('support-connexion-capture')).toHaveCount(1);
  // Un fichier qui n'est pas une image est refusé, et le dit.
  await page.getByTestId('support-connexion-fichier').setInputFiles({ name: 'faux.png', mimeType: 'image/png', buffer: Buffer.from('<html>pas une image</html>') });
  await expect(page.getByTestId('support-connexion-erreur')).toContainText('n’est pas une image');
  await expect(page.getByTestId('support-connexion-capture')).toHaveCount(1);
  // Trois au plus : la quatrième est refusée, le bouton se ferme.
  await collerUneImage(page, grande);
  await collerUneImage(page, grande);
  await expect(page.getByTestId('support-connexion-capture')).toHaveCount(3);
  await expect(page.getByTestId('support-connexion-ajouter')).toBeDisabled();
  await collerUneImage(page, grande);
  await expect(page.getByTestId('support-connexion-erreur')).toHaveText('Trois captures au plus.');
  await expect(page.getByTestId('support-connexion-capture')).toHaveCount(3);

  await page.getByTestId('support-connexion-message').fill('  La fenêtre de Meta se ferme après le code.  ');
  await page.getByTestId('support-connexion-envoyer').click();
  await expect(page.getByTestId('support-connexion-envoye')).toHaveText('Message envoyé. Nous vous répondons sous 4 h ouvrées, à admin@e2e.test.');

  expect(recus).toHaveLength(1);
  const recu = recus[0]!;
  expect(recu.message).toBe('La fenêtre de Meta se ferme après le code.');
  expect(Object.keys(recu).sort()).toEqual(['captures', 'contexte', 'message']);
  expect(recu.captures).toHaveLength(3);
  // Chaque capture est un JPEG (ses premiers octets), sans nom ni type déclaré, et la grande a été ramenée à 1 600 px.
  for (const c of recu.captures) {
    expect(Object.keys(c)).toEqual(['donnees']);
    expect(Buffer.from(c.donnees, 'base64').subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
  }
  const tailles = await page.evaluate(async (captures) => Promise.all(captures.map(async (c) => {
    const octets = Uint8Array.from(atob(c.donnees), (x) => x.charCodeAt(0));
    const image = await createImageBitmap(new Blob([octets], { type: 'image/jpeg' }));
    return `${image.width}x${image.height}`;
  })), recu.captures);
  expect(tailles).toEqual(['400x300', '1600x900', '1600x900']);
  expect(recu.contexte).toMatchObject({
    reponses: 'compte=non, application=non, deploiement=api, numero=non, sert=libre', cas: 'apporte (filière api)', page: '/connecter-whatsapp', langue: 'fr',
  });
  expect(recu.contexte.ecran).toMatch(/^\d+x\d+$/);
  expect(recu.contexte.navigateur).toContain('Mozilla');
  // La formule n'est pas déclarée par le navigateur : le serveur la lit.
  expect(recu.contexte).not.toHaveProperty('formule');

  await page.getByTestId('support-connexion-fermer').click();
  await expect(fenetre).toHaveCount(0);
  // Le parcours n'a pas bougé : l'issue est toujours ouverte.
  await expect(page.getByTestId('choix-apporte-ouvert')).toBeVisible();
});

test('🔴 « Écrivez-nous » : un refus se dit sans perdre le message ni les captures, et le second essai part (lot 4)', async ({ page }) => {
  await ouvrirUneIssue(page);
  let refuse = true;
  const recus: unknown[] = [];
  await page.route('**/api/backend/tenants/*/support/connexion', (route) => {
    recus.push(route.request().postDataJSON());
    if (refuse) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: 'envoi impossible pour le moment, réessayez plus tard' }) });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, reponseA: null }) });
  });
  await page.getByTestId('ecrire-au-support').click();
  await collerUneImage(page, await pngDeTest(page, 800, 600));
  await page.getByTestId('support-connexion-message').fill('Je ne reçois pas le code.');
  await page.getByTestId('support-connexion-envoyer').click();
  await expect(page.getByTestId('support-connexion-erreur')).toHaveText('Votre message n’est pas parti. Réessayez dans quelques minutes.');
  await expect(page.getByTestId('support-connexion-message')).toHaveValue('Je ne reçois pas le code.');
  await expect(page.getByTestId('support-connexion-capture')).toHaveCount(1);
  // Un message écrit ne se perd pas d'un clic à côté de la fenêtre.
  await page.mouse.click(5, 5);
  await expect(page.getByTestId('support-connexion-message')).toHaveValue('Je ne reçois pas le code.');
  refuse = false;
  await page.getByTestId('support-connexion-envoyer').click();
  // Sans adresse rendue par le serveur, la phrase reste vraie.
  await expect(page.getByTestId('support-connexion-envoye')).toHaveText('Message envoyé. Nous vous répondons sous 4 h ouvrées, à l’adresse de votre compte.');
  expect(recus).toHaveLength(2);
});

test('🔴 « Écrivez-nous » sur une API d’avant la route (404) : la page Support prend le relais, le message reste affiché (lot 4)', async ({ page }) => {
  await ouvrirUneIssue(page);
  await simulerSupportConnexion(page, { status: 404, body: { error: 'Not Found' } });
  await page.getByTestId('ecrire-au-support').click();
  await page.getByTestId('support-connexion-message').fill('Bloqué à l’étape du code.');
  await page.getByTestId('support-connexion-envoyer').click();
  const relais = page.getByTestId('support-connexion-ancienne');
  await expect(relais).toContainText('Copiez votre message');
  await expect(relais.getByRole('link', { name: 'la page Support' })).toHaveAttribute('href', '/support');
  await expect(page.getByTestId('support-connexion-message')).toHaveValue('Bloqué à l’étape du code.');
  await expect(page.getByTestId('support-connexion-envoye')).toHaveCount(0);
});

test('🔴 le lien « la page Support » de la bulle d’aide ouvre la fenêtre sans quitter la page, une fois une issue ouverte (lot 4)', async ({ page }) => {
  await ouvrirUneIssue(page);
  // L'aide en panne : le panneau propose le recours humain.
  await page.route('**/api/backend/tenants/*/aide', (route) => route.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"x"}' }));
  await page.getByTestId('aide-bouton').click();
  await page.getByTestId('aide-question').fill('je suis bloqué');
  await page.getByTestId('aide-envoyer').click();
  await page.getByTestId('aide-recours').click();
  await expect(page.getByTestId('support-connexion')).toBeVisible();
  await expect(page).toHaveURL(/\/connecter-whatsapp/);
});

// --- La fenêtre de Meta accompagnée (lot 3 du tunnel, spec § 9) ---

/** Un SDK de Meta dont la fenêtre reste ouverte jusqu'à ce que le test la ferme (`window.__fermerMeta(réponse)`). */
const SDK_FENETRE_TENUE = 'window.FB={init:function(){},login:function(cb){window.__fermerMeta=function(r){cb(r)}}};';

test('🔴 la fenêtre de Meta accompagnée : bouton orange, panneau à gauche avec le code en direct, puis rouge et le panneau reste (lot 3)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_FENETRE_TENUE }));
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  await simulerNumeroFourni(page, { lecturesAvantCode: 1 });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await allerAuNumeroFourni(page);
  await page.getByTestId('obtenir-numero').click();
  const bouton = page.getByTestId('ouvrir-fenetre-meta');
  await expect(bouton).toHaveAttribute('data-etat', 'a_faire');
  // Avant la fenêtre : le panneau se consulte sur demande, il ne s'impose pas.
  await expect(page.getByTestId('mode-operatoire')).toHaveCount(0);
  await expect(page.getByTestId('revoir-etapes-meta')).toBeVisible();

  await bouton.click();
  await expect(bouton).toHaveAttribute('data-etat', 'ouverte');
  await expect(bouton).toHaveText('Fenêtre de Meta ouverte…');
  const panneau = page.getByTestId('mode-operatoire');
  await expect(panneau).toBeVisible();
  await expect(panneau).toHaveAttribute('data-cas', 'fourni');
  await expect(page.getByTestId('mode-operatoire-derriere')).toContainText('barre des tâches');
  // À gauche de l'écran, sur toute la hauteur.
  const boite = (await panneau.boundingBox())!;
  expect(boite.x).toBe(0);
  expect(boite.height).toBeGreaterThanOrEqual(850);
  // Tous les écrans dépliés, dans l'ordre ; le numéro rappelé, le geste en gras.
  await expect(panneau.locator('li[data-testid^="mode-operatoire-ecran-"]')).toHaveCount(7);
  await expect(page.getByTestId('mode-operatoire-numero')).toHaveText('+441235619343');
  await expect(page.getByTestId('mode-operatoire-ecran-numero').locator('strong', { hasText: '« Appel téléphonique »' })).toHaveCount(1);
  await expect(panneau.getByTestId('mode-operatoire-repere').first()).toBeAttached();
  // Le code arrive dans le panneau, sans un clic.
  await expect(page.getByTestId('mode-operatoire-code')).toContainText('345679', { timeout: 12_000 });
  // Fenêtre ouverte, rien à cliquer dans le panneau pour lire : pas de « Voir en grand ».
  await expect(panneau.getByText('Voir en grand')).toHaveCount(0);

  // La fenêtre rend sans code (le contact perdu) : un seul geste, « Reprendre la connexion » dans son encadré ; le bouton
  // rouge, qui ferait la même chose, s'efface (Julien, 2026-12-18). Le panneau reste pour réessayer guidé.
  await page.evaluate(() => (window as unknown as { __fermerMeta(r: unknown): void }).__fermerMeta({}));
  const reprendre = page.getByTestId('reprendre-connexion');
  await expect(reprendre).toBeVisible();
  await expect(bouton).toHaveCount(0);
  await expect(page.getByText('Rouvrir la fenêtre de Meta')).toHaveCount(0);
  await expect(panneau).toBeVisible();
  // Fenêtre fermée, le panneau revient dans la page : il ne couvre pas « Reprendre la connexion ».
  await expect(panneau).toHaveCSS('position', 'static');
  await reprendre.click({ trial: true });
  await expect(panneau.getByText('Voir en grand').first()).toBeVisible();

  // « Masquer », puis « Revoir les étapes de Meta ».
  await page.getByTestId('mode-operatoire-masquer').click();
  await expect(panneau).toHaveCount(0);
  await page.getByTestId('revoir-etapes-meta').click();
  await expect(page.getByTestId('mode-operatoire')).toBeVisible();
  // Son pied ouvre « Écrivez-nous » (lot 4).
  await page.getByTestId('mode-operatoire-ecrire').click();
  await expect(page.getByTestId('support-connexion')).toBeVisible();
});

test('🔴 l’application gardée : le panneau de la coexistence, avec le code QR ; au téléphone, il est dans la page (lot 3)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_FENETRE_TENUE }));
  await jusquAuMemeNumero(page);
  await page.getByTestId('question-meme-numero-oui').click();
  await page.getByTestId('ouvrir-fenetre-coexistence').click();
  const panneau = page.getByTestId('mode-operatoire');
  await expect(panneau).toHaveAttribute('data-cas', 'coexistence');
  await expect(page.getByTestId('mode-operatoire-ecran-qr')).toBeVisible();
  await expect(page.getByTestId('mode-operatoire-code')).toHaveCount(0);
  await expect(panneau).toHaveCSS('position', 'static');
});

test('🔴 en anglais, le panneau montre les écrans de Meta en anglais, tous servis ; les écrans pas encore filmés restent', async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('mba_locale', 'en'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_FENETRE_TENUE }));
  await jusquAuMemeNumero(page);
  await page.getByTestId('question-meme-numero-oui').click();
  await page.getByTestId('ouvrir-fenetre-coexistence').click();
  const image = (cle: string) => page.getByTestId(`mode-operatoire-ecran-${cle}`).locator('img');
  await expect(image('numero')).toHaveAttribute('src', '/mode-operatoire/numero-application.en.webp');
  await expect(image('qr')).toHaveAttribute('src', '/mode-operatoire/qr.webp');
  for (const img of await page.getByTestId('mode-operatoire').locator('img').all()) {
    expect((await page.request.get((await img.getAttribute('src'))!)).ok()).toBe(true);
  }
});

test('🔴 dix minutes dans la fenêtre de Meta : le panneau dit en tête quoi faire au code QR, même masqué (2026-12-22)', async ({ page }) => {
  await page.clock.install();
  await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_FENETRE_TENUE }));
  await jusquAuMemeNumero(page, { complete: {}, config: { numeroAide: '+33 6 12 34 56 78' } });
  await page.getByTestId('question-meme-numero-oui').click();
  // Sur un ordinateur, ce qu'il faut sous la main se dit AVANT d'ouvrir la fenêtre.
  await expect(page.getByTestId('coexistence-a-portee')).toContainText('votre téléphone avec WhatsApp Business');
  await expect(page.getByTestId('coexistence-apres-le-code')).toHaveText('Après le code QR, WhatsApp vous dira de finir dans Messaging Me. Revenez d’abord sur la fenêtre de Meta et allez jusqu’au bout : votre numéro s’affichera ensuite ici, connecté.');
  await page.getByTestId('ouvrir-fenetre-coexistence').click();
  await expect(page.getByTestId('mode-operatoire')).toBeVisible();
  // Le panneau est alors ce que la personne a sous les yeux : notre numéro WhatsApp y est aussi, après les étapes.
  await expect(page.getByTestId('mode-operatoire-whatsapp').getByRole('link')).toHaveText('+33 6 12 34 56 78');
  await page.clock.fastForward('09:30');
  await expect(page.getByTestId('toujours-la')).toHaveCount(0);
  await page.getByTestId('mode-operatoire-masquer').click();
  await expect(page.getByTestId('mode-operatoire')).toHaveCount(0);
  await page.clock.fastForward('00:40');
  const aide = page.getByTestId('toujours-la');
  await expect(aide).toBeInViewport({ ratio: 1 });
  await expect(aide).toContainText('scannez le code QR');
  await expect(aide).toContainText('code d’accès');
  await aide.getByTestId('toujours-la-ecrire').click();
  await expect(page.getByTestId('support-connexion')).toBeVisible();
  // La fenêtre finie sans retour : l'aide laisse la place à « Reprendre la connexion ».
  await page.evaluate(() => (window as unknown as { __fermerMeta(r: unknown): void }).__fermerMeta({}));
  await page.clock.runFor(2_000);
  await expect(page.getByTestId('reprendre-connexion')).toBeVisible();
  await expect(page.getByTestId('toujours-la')).toHaveCount(0);
  await expect(page.getByTestId('mode-operatoire-whatsapp')).toHaveCount(0);
  await expect(page.getByTestId('aide-whatsapp-connexion')).toBeVisible();
});

test('🔴 « Oui » à « ce numéro-là » : la carte qui garde l’application porte aussi « Écrivez-nous » (lot 4, vu au lot 3)', async ({ page }) => {
  await jusquAuMemeNumero(page);
  await expect(page.getByTestId('ecrire-au-support')).toHaveCount(0);
  await page.getByTestId('question-meme-numero-oui').click();
  await expect(page.getByTestId('ecrire-au-support')).toBeVisible();
});

test.describe('le script de Facebook bloqué, sur un ordinateur (2026-12-23)', () => {
  /** L'application gardée, le script refusé par le navigateur : ce que la page signale, et si l'onglet part. */
  async function preparer(page: Page, lien: { status: number }) {
    const vu = { signaux: [] as Array<Record<string, unknown>>, departs: 0 };
    await page.route('https://connect.facebook.net/**', (route) => route.abort('blockedbyclient'));
    await page.route('https://www.facebook.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Chez Meta</h1>' }));
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    await simulerNumeroFourni(page, { abonnement: null });
    await page.route('**/api/backend/tenants/*/embedded-signup/etape', (route) => {
      const s = route.request().postDataJSON() as Record<string, unknown>;
      if (s.etape !== 'page_ouverte') vu.signaux.push(s);
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    await page.route('**/api/backend/tenants/*/embedded-signup/lien**', (route) => {
      vu.departs += 1;
      return route.fulfill({ status: lien.status, contentType: 'application/json', body: JSON.stringify(lien.status === 200 ? { url: 'https://www.facebook.com/v25.0/dialog/oauth?state=e2e' } : { error: 'non configuré' }) });
    });
    return vu;
  }
  const jusquAuBouton = async (page: Page, adresse: string) => {
    await page.goto(adresse);
    await page.getByTestId('carte-meta-choisir').click();
    await page.getByTestId('question-compte-oui').click();
    await page.getByTestId('question-application-oui').click();
    await page.getByTestId('question-meme-numero-oui').click();
    return page.getByTestId('ouvrir-fenetre-coexistence');
  };

  test('🔴 la page dit quoi faire, et l’onglet ne part pas chez Meta (essai 378 : sans code au bout)', async ({ page }) => {
    const vu = await preparer(page, { status: 200 });
    await (await jusquAuBouton(page, '/connecter-whatsapp')).click();
    await expect(page.getByTestId('erreur-connexion')).toContainText('dans un autre navigateur');
    await expect.poll(() => vu.signaux.map((s) => s.etape)).toEqual(['fenetre_ouverte', 'fenetre_non_ouverte']);
    expect(vu.signaux[1]).toMatchObject({ cause: 'sdk_bloque' });
    expect(vu.departs).toBe(0);
    await expect(page).toHaveURL(/connecter-whatsapp/);
  });

  test('🔴 sous la marque d’essai, l’onglet part chez Meta, l’échec de la fenêtre déjà dit', async ({ page }) => {
    const vu = await preparer(page, { status: 200 });
    await (await jusquAuBouton(page, '/connecter-whatsapp?essai=redirection')).click();
    await expect(page).toHaveURL(/facebook\.com\/v25\.0\/dialog\/oauth/);
    // L'ordre compte : une ouverture suivie d'une ouverture se lirait « restée sans issue », et alerterait.
    expect(vu.signaux.map((s) => s.etape)).toEqual(['fenetre_ouverte', 'fenetre_non_ouverte', 'fenetre_ouverte']);
    expect(vu.signaux[2]).toMatchObject({ coexistence: true, redirection: true, reprise: false });
  });

  test('sous la marque d’essai, un départ refusé ne se rejoue pas : le clic suivant dit quoi faire', async ({ page }) => {
    const vu = await preparer(page, { status: 503 });
    const bouton = await jusquAuBouton(page, '/connecter-whatsapp?essai=redirection');
    await bouton.click();
    await expect(page.getByTestId('erreur-connexion')).toContainText('touchez de nouveau le bouton');
    // Le client HTTP rejoue lui-même un GET en 503 : on compare avant et après le second clic, on ne compte pas les requêtes.
    const demandes = vu.departs;
    expect(demandes).toBeGreaterThan(0);
    await bouton.click();
    await expect(page.getByTestId('erreur-connexion')).toContainText('dans un autre navigateur');
    expect(vu.departs).toBe(demandes);
  });

  test('🔴 sous la marque d’essai, un numéro sans application ne part pas : son code s’affiche sur cette page', async ({ page }) => {
    const vu = await preparer(page, { status: 200 });
    await page.goto('/connecter-whatsapp?essai=redirection');
    await page.getByTestId('carte-meta-choisir').click();
    await page.getByTestId('question-compte-non').click();
    await page.getByTestId('question-application-non').click();
    await page.getByTestId('question-deploiement-api').click();
    await page.getByTestId('question-numero-non').click();
    await page.getByTestId('question-sert-libre').click();
    await page.getByTestId('choix-apporte-ouvert').getByTestId('ouvrir-fenetre-meta').click();
    await expect(page.getByTestId('erreur-connexion')).toContainText('dans un autre navigateur');
    expect(vu.departs).toBe(0);
  });
});

test.describe('sur un téléphone, par la redirection (2026-12-22)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  for (const [reponse, consigne] of [['oui', 'Choisissez votre compte Meta Business'], ['non', 'Créez votre compte Meta Business']] as const) {
    test(`🔴 compte Meta « ${reponse} » : l’encart dit quoi faire, son film est servi, et l’onglet part chez Meta`, async ({ page }) => {
      const departs: string[] = [];
      await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_FENETRE_TENUE }));
      await page.route('https://www.facebook.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Chez Meta</h1>' }));
      await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
      await simulerNumeroFourni(page, { abonnement: null });
      await page.route('**/api/backend/tenants/*/embedded-signup/lien**', (route) => {
        departs.push(new URL(route.request().url()).search);
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ url: 'https://www.facebook.com/v25.0/dialog/oauth?state=e2e' }) });
      });
      await page.goto('/connecter-whatsapp');
      await page.getByTestId('carte-meta-choisir').click();
      await page.getByTestId(`question-compte-${reponse}`).click();
      await page.getByTestId('question-application-oui').click();
      await page.getByTestId('question-meme-numero-oui').click();
      const encart = page.getByTestId('preparation-code-acces');
      await expect(encart.getByRole('listitem')).toHaveCount(4);
      await expect(encart.getByRole('listitem').first()).toContainText(consigne);
      // Après le code, WhatsApp renvoie vers nous : la dernière étape dit de finir chez Meta d'abord (Julien, 2026-12-29).
      const derniere = encart.getByRole('listitem').last();
      await expect(derniere).toContainText('Revenez sur la fenêtre de Meta');
      await expect(derniere).toContainText('WhatsApp vous dira de finir dans Messaging Me.');
      await expect(derniere).toContainText('Vous reviendrez alors sur Messaging Me, et votre numéro sera connecté.');
      await expect(page.getByTestId('conseil-ordinateur')).toHaveCount(0);
      await expect(page.getByTestId('voir-film-connexion')).toContainText('Voir la vidéo');
      await page.getByTestId('voir-film-connexion').click();
      await expect(page.getByTestId('film-connexion-telephone')).toBeVisible();
      // Le bouton lance le film, il ne le montre pas seulement.
      await expect.poll(() => page.getByTestId('film-connexion-telephone').evaluate((v: HTMLVideoElement) => v.autoplay || !v.paused || v.error !== null)).toBe(true);
      const film = await page.request.get((await page.getByTestId('film-connexion-telephone').getAttribute('src'))!);
      expect(film.ok()).toBe(true);
      const bouton = page.getByTestId('ouvrir-fenetre-coexistence');
      await expect(bouton).toHaveText('J’ai compris, aller chez Meta');
      await bouton.click();
      await expect(page).toHaveURL(/facebook\.com\/v25\.0\/dialog\/oauth/);
      expect(departs).toEqual(['?coexistence=1']);
    });
  }

  test('🔴 l’onglet de départ, retrouvé après une connexion faite dans un autre, montre le numéro sans rechargement', async ({ page }) => {
    let relie = false;
    await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_FENETRE_TENUE }));
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    await simulerNumeroFourni(page, { abonnement: null });
    await page.route('**/api/backend/tenants/*/account-status', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify(relie ? { ...SANS_NUMERO, hasNumber: true, phoneNumberId: 'pn1', number: '+447700900123', numberStatus: 'CONNECTED', coexistence: true } : SANS_NUMERO),
    }));
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('carte-meta-choisir')).toBeVisible();
    // Il revient AVANT la fin : la relecture du retour ne voit rien, une des suivantes trouve le numéro.
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForTimeout(500);
    await expect(page.getByTestId('numero-connecte')).toHaveCount(0);
    relie = true;
    await expect(page.getByTestId('numero-connecte')).toContainText('+447700900123', { timeout: 8_000 });
  });

  test('🔴 le temps de lire le statut chez Meta, aucune question : un numéro déjà connecté ne se voit jamais demander de tout refaire', async ({ page }) => {
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    await simulerNumeroFourni(page, { abonnement: null });
    await page.route('**/api/backend/tenants/*/account-status', async (route) => {
      await new Promise((r) => setTimeout(r, 1_500));
      await route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ ...SANS_NUMERO, hasNumber: true, phoneNumberId: 'pn1', number: '+447700900123', numberStatus: 'CONNECTED', coexistence: true }),
      });
    });
    // Un éclair suffit à inquiéter : la première question est guettée à chaque changement de la page, pas à un instant choisi.
    await page.addInitScript(() => {
      const w = window as unknown as { questionVue: boolean };
      w.questionVue = false;
      new MutationObserver(() => {
        if (document.querySelector('[data-testid="carte-meta-choisir"], [data-testid="question-compte"]')) w.questionVue = true;
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('compte-en-lecture')).toBeVisible();
    await expect(page.getByTestId('numero-connecte')).toContainText('+447700900123');
    expect(await page.evaluate(() => (window as unknown as { questionVue: boolean }).questionVue)).toBe(false);
  });

  test('un numéro sans application garde la fenêtre de Meta : l’onglet ne part pas', async ({ page }) => {
    const departs: string[] = [];
    await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_FENETRE_TENUE }));
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    await simulerNumeroFourni(page, { abonnement: null });
    await page.route('**/api/backend/tenants/*/embedded-signup/lien**', (route) => {
      departs.push(route.request().url());
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ url: 'https://www.facebook.com/e2e' }) });
    });
    await page.goto('/connecter-whatsapp');
    await page.getByTestId('carte-meta-choisir').click();
    await page.getByTestId('question-compte-non').click();
    await page.getByTestId('question-application-non').click();
    await page.getByTestId('question-deploiement-api').click();
    await page.getByTestId('question-numero-non').click();
    await page.getByTestId('question-sert-libre').click();
    const ouverture = page.waitForRequest((r) => r.url().includes('/embedded-signup/etape') && (r.postData() ?? '').includes('fenetre_ouverte'));
    await page.getByTestId('choix-apporte-ouvert').getByTestId('ouvrir-fenetre-meta').click();
    expect((await ouverture).postData()).not.toContain('redirection');
    await expect(page).toHaveURL(/connecter-whatsapp/);
    expect(departs).toEqual([]);
  });

  test('au retour, plusieurs numéros possibles : la page dit de finir depuis un ordinateur', async ({ page }) => {
    await mockAccueil(page, { account: SANS_NUMERO });
    await page.goto('/connecter-whatsapp?connexion=echec&cause=plusieurs_comptes');
    await expect(page.getByTestId('retour-meta')).toContainText('depuis un ordinateur');
    await expect(page).toHaveURL(/connecter-whatsapp$/);
  });
});

test.describe('reprendre ses anciennes conversations (2026-12-24)', () => {
  const RELIE = { connected: true, wabaId: 'w-e2e', phoneNumberId: 'pn-e2e', displayPhoneNumber: '+33 6 00 00 00 00' };
  const SDK_AVEC_CODE = 'window.FB={init:function(){},login:function(cb){setTimeout(function(){cb({authResponse:{code:"code-e2e"}})},10)}};';

  for (const [reponse, attendu] of [['oui', true], ['non', undefined]] as const) {
    test(`🔴 « ${reponse} » part avec la connexion ; la question vient avant la fenêtre de Meta, sans réponse choisie d’avance`, async ({ page }) => {
      const posts: unknown[] = [];
      await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_AVEC_CODE }));
      await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: RELIE, posts, config: { historique: { places: 80, jours: 30 } } } });
      await simulerNumeroFourni(page, { abonnement: null });
      await page.goto('/connecter-whatsapp');
      await page.getByTestId('carte-meta-choisir').click();
      await page.getByTestId('question-compte-non').click();
      await page.getByTestId('question-application-oui').click();
      await expect(page.getByTestId('question-historique')).toHaveCount(0);
      await page.getByTestId('question-meme-numero-oui').click();
      const question = page.getByTestId('question-historique');
      // Ce qui sera repris, et la place que cela prend dans la formule : dits avant de répondre.
      await expect(question).toContainText('Jusqu’à 80 clients des 30 derniers jours');
      await expect(question).toContainText('compte dans votre formule');
      for (const r of ['oui', 'non']) await expect(page.getByTestId(`question-historique-${r}`)).toHaveAttribute('aria-pressed', 'false');
      // Une étape à la fois : pas de fenêtre de Meta tant que la réponse n'est pas donnée.
      await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toHaveCount(0);
      await page.getByTestId(`question-historique-${reponse}`).click();
      await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toBeInViewport();
      await expect(page.getByTestId('historique-a-accepter')).toHaveCount(reponse === 'oui' ? 1 : 0);
      await page.getByTestId('ouvrir-fenetre-coexistence').click();
      await expect.poll(() => posts.length, { timeout: 15_000 }).toBe(1);
      expect((posts[0] as { historique?: boolean }).historique).toBe(attendu);
    });
  }

  test('🔴 un numéro à installer dans l’application n’a rien à reprendre : pas de question', async ({ page }) => {
    await jusquAuMemeNumero(page, { complete: {}, config: { historique: { places: 80, jours: 30 } } });
    await page.getByTestId('question-meme-numero-non').click();
    await page.getByTestId('question-deploiement-application').click();
    await page.getByTestId('question-fournir-non').click();
    await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toBeVisible();
    await expect(page.getByTestId('question-historique')).toHaveCount(0);
  });

  test('plus aucune place, ou une API d’avant : la fenêtre de Meta s’ouvre comme avant', async ({ page }) => {
    await jusquAuMemeNumero(page, { complete: {}, config: { historique: null } });
    await page.getByTestId('question-meme-numero-oui').click();
    await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toBeEnabled();
    await expect(page.getByTestId('question-historique')).toHaveCount(0);
  });

  test.describe('sur un téléphone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('🔴 le « Oui » part avec la redirection', async ({ page }) => {
      const departs: string[] = [];
      await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_FENETRE_TENUE }));
      await page.route('https://www.facebook.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Chez Meta</h1>' }));
      await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {}, config: { historique: { places: 200, jours: 30 } } } });
      await simulerNumeroFourni(page, { abonnement: null });
      await page.route('**/api/backend/tenants/*/embedded-signup/lien**', (route) => {
        departs.push(new URL(route.request().url()).search);
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ url: 'https://www.facebook.com/v25.0/dialog/oauth?state=e2e' }) });
      });
      await page.goto('/connecter-whatsapp');
      await page.getByTestId('carte-meta-choisir').click();
      await page.getByTestId('question-compte-oui').click();
      await page.getByTestId('question-application-oui').click();
      await page.getByTestId('question-meme-numero-oui').click();
      await page.getByTestId('question-historique-oui').click();
      await page.getByTestId('ouvrir-fenetre-coexistence').click();
      await expect(page).toHaveURL(/facebook\.com\/v25\.0\/dialog\/oauth/);
      expect(departs).toEqual(['?coexistence=1&historique=1']);
    });
  });

  const AVEC_NUMERO = { hasNumber: true, phoneNumberId: 'pn1', number: '+33600000000', numberStatus: 'CONNECTED', coexistence: true, status: { dot: 'green', label: 'Actif', reason: 'Actif.' } };
  for (const [etat, texte] of [
    [{ etat: 'en_cours', conversations: 0, horsPlace: 0 }, 'en cours'],
    [{ etat: 'finie', conversations: 80, horsPlace: 12 }, '80 conversations reprises de WhatsApp. 12 autres n’ont pas eu de place dans votre formule. Voir les offres'],
    [{ etat: 'finie', conversations: 1, horsPlace: 0 }, '1 conversation reprise de WhatsApp.'],
    [{ etat: 'refusee', conversations: 0, horsPlace: 0 }, 'refusé sur le téléphone'],
    [{ etat: 'echouee', conversations: 0, horsPlace: 0 }, 'Meta ne les a pas envoyées'],
  ] as const) {
    test(`le numéro relié dit où en est la reprise : ${etat.etat}, ${etat.conversations}`, async ({ page }) => {
      await mockAccueil(page, { account: { ...AVEC_NUMERO, historiqueWhatsapp: etat } });
      await page.goto('/connecter-whatsapp');
      await expect(page.getByTestId('numero-connecte').getByTestId('reprise-historique')).toContainText(texte);
    });
  }
});
