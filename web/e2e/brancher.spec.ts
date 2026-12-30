import { test, expect, type Locator, type Page } from './aide/test';

/**
 * « /brancher » (lot 3c, livraison A) : la page de connexion du numéro que l'IA du client ouvre par un lien, SANS la
 * console. Le jeton du lien voyage après le `#` ; la page le garde dans l'onglet, l'efface de l'adresse, et l'envoie
 * en Bearer sur chaque appel. Le serveur est simulé : ce qui est vérifié ici, c'est ce que la page envoie et affiche.
 */
const TENANT = 'aaaaaaaa-0000-4000-8000-000000000001';

/** Un jeton à la forme d'un JWT : la page lit l'espace et le mode dans sa charge, le serveur (simulé ici) le vérifie. */
function jeton(mode: 'fourni' | 'apporte' | 'fourni_application' | 'coexistence' | null = 'fourni', ia?: string): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256' })}.${b64({ kind: 'lien_numero', tenantId: TENANT, userId: 'u-1', ...(mode ? { mode } : {}), ...(ia ? { ia } : {}), exp: 4102444800 })}.signature`;
}

/** Le serveur de la page : le numéro fourni, la fenêtre de Meta et l'état. Chaque en-tête Authorization est gardé. */
async function simuler(page: Page, o: { refus401?: boolean; refus403?: boolean; connecte?: boolean; aActiver?: boolean; lecturesAvantCode?: number; abonnement?: 'actif' | null; solution?: string; finiChezMeta?: boolean; historique?: { places: number; jours: number };
  /** L'heure du lien passe : ce jeton-ci n'est accepté que jusqu'au départ chez Meta, `neuf` toujours. La lecture de l'état le donne. */
  prolonge?: { ancien: string; neuf: string };
  /** Le statut du départ par redirection (`GET /embedded-signup/lien`) ; absent, la route n'existe pas (404). */
  depart?: 200 | 401 | 403 } = {}) {
  const s = {
    departs: [] as string[],
    numero: null as string | null, lectures: 0, autorisations: [] as string[], connecte: o.connecte === true, retours: [] as string[], fins: [] as unknown[],
    /** Les signalements d'une fenêtre de Meta rendue sans code (`POST /embedded-signup/contact-perdu`), avec leur autorité. */
    sansRetour: [] as string[],
    /** Les étapes de la fenêtre de Meta signalées pour le journal du parcours (`POST /embedded-signup/etape`). */
    etapes: [] as Array<Record<string, unknown>>,
    /** Un code posé par le test (date de réception comprise), à la place du code qui arrive au fil des lectures. */
    code: null as { code: string; recuLe: string } | null,
  };
  const abonnement = o.abonnement === undefined ? { statut: 'actif', periodeFin: null } : (o.abonnement ? { statut: o.abonnement, periodeFin: null } : null);
  const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname;
    s.autorisations.push(req.headers().authorization ?? '(aucune)');
    if (o.refus401 || (o.prolonge && s.departs.length > 0 && req.headers().authorization === `Bearer ${o.prolonge.ancien}`)) return route.fulfill(json({ error: 'lien révoqué : redemandez-en un à votre IA' }, 401));
    if (o.refus403) return route.fulfill(json({ error: 'réservé aux admins de l’espace' }, 403));
    // La solution du partenaire (lot 3v-2b) : la configuration ne la rend qu'à un espace qui a payé l'option, sans numéro.
    if (chemin.endsWith('/embedded-signup/config')) return route.fulfill(json({ enabled: true, appId: 'app-e2e', configId: 'cfg-e2e', graphVersion: 'v25.0', ...(o.solution ? { solutionId: o.solution } : {}), ...(o.historique ? { historique: o.historique } : {}) }));
    if (req.method() === 'POST' && chemin.endsWith('/embedded-signup/contact-perdu')) {
      s.sansRetour.push(req.headers().authorization ?? '(aucune)');
      return route.fulfill({ status: 204, body: '' });
    }
    if (req.method() === 'POST' && chemin.endsWith('/embedded-signup/etape')) {
      s.etapes.push(req.postDataJSON() as Record<string, unknown>);
      return route.fulfill({ status: 204, body: '' });
    }
    if (o.depart !== undefined && chemin.endsWith('/embedded-signup/lien')) {
      s.departs.push(new URL(req.url()).search);
      return route.fulfill(o.depart === 200 ? json({ url: 'https://www.facebook.com/v25.0/dialog/oauth?state=e2e' }) : json({ error: 'token invalide ou expiré' }, o.depart));
    }
    if (req.method() === 'POST' && chemin.endsWith('/embedded-signup/complete')) {
      s.fins.push(req.postDataJSON());
      return route.fulfill(json({ connected: true, wabaId: 'w-e2e', phoneNumberId: 'pn-e2e', displayPhoneNumber: '+33 6 00 00 00 00' }));
    }
    if (chemin.endsWith('/connexion-numero')) {
      const relie = s.connecte || o.aActiver === true;
      return route.fulfill(json({ etat: { fourni: s.numero, code: null, connecte: relie ? { chiffres: '441235619343', aActiver: o.aActiver === true } : null, abonnement, ...(o.finiChezMeta ? { finiChezMeta: '2026-12-26T10:00:00.000Z' } : {}) }, empreinte: '0123456789abcdef', ...(o.prolonge && req.headers().authorization === `Bearer ${o.prolonge.ancien}` ? { lien: o.prolonge.neuf } : {}) }));
    }
    if (req.method() === 'POST' && chemin.endsWith('/numero-fourni/abonnement')) {
      s.retours.push((req.postDataJSON() as { retour: string }).retour);
      return route.fulfill(json({ url: '/brancher?abonnement=recu' }));
    }
    if (req.method() === 'POST' && chemin.endsWith('/numero-fourni')) {
      s.numero = '+441235619343';
      return route.fulfill(json({ numero: s.numero }));
    }
    if (req.method() === 'GET' && chemin.endsWith('/numero-fourni')) {
      if (s.numero === null) return route.fulfill(json({ numero: null, code: null, codeRecuLe: null }));
      s.lectures += 1;
      if (s.code) return route.fulfill(json({ numero: s.numero, code: s.code.code, codeRecuLe: s.code.recuLe }));
      const code = s.lectures > (o.lecturesAvantCode ?? 1) ? '345679' : null;
      return route.fulfill(json({ numero: s.numero, code, codeRecuLe: code ? '2026-10-06T10:00:00.000Z' : null }));
    }
    return route.fulfill(json({ error: `route non simulée : ${chemin}` }, 404));
  });
  return s;
}

test('🔴 le jeton est lu, effacé de l’adresse, et part en Bearer sur CHAQUE appel', async ({ page }) => {
  const s = await simuler(page);
  const j = jeton();
  await page.goto(`/brancher#${j}`);
  await expect(page.getByTestId('choix-fourni-ouvert')).toBeVisible();
  await expect(page).toHaveURL(/\/brancher$/);
  // Le premier appel part après l'affichage : sans l'attendre, le test comptait parfois zéro.
  await expect.poll(() => s.autorisations.length).toBeGreaterThan(0);
  expect(new Set(s.autorisations)).toEqual(new Set([`Bearer ${j}`]));
});

test('🔴 tout est fait chez Meta : l’encadré, au-dessus du bouton qu’il cite, sauf pendant une fenêtre de cette page', async ({ page }) => {
  await simuler(page, { finiChezMeta: true });
  // Une fenêtre de Meta qui reste ouverte jusqu'à ce que le test la ferme.
  await page.route('https://connect.facebook.net/**', (route) => route.fulfill({
    status: 200, contentType: 'application/javascript', body: 'window.FB={init:function(){},login:function(cb){window.__fermerMeta=function(){cb({})}}};',
  }));
  await page.goto(`/brancher#${jeton('coexistence')}`);
  const encadre = page.getByTestId('fini-chez-meta');
  const bouton = page.getByTestId('ouvrir-fenetre-coexistence');
  await expect(encadre).toContainText('« Ouvrir la fenêtre de Meta »');
  expect((await encadre.boundingBox())!.y).toBeLessThan((await bouton.boundingBox())!.y);
  await bouton.click();
  await expect(bouton).toHaveAttribute('data-etat', 'ouverte');
  await expect(encadre).toHaveCount(0);
  await page.waitForFunction(() => '__fermerMeta' in window);
  await page.evaluate(() => (window as unknown as { __fermerMeta(): void }).__fermerMeta());
  await expect(encadre).toContainText('« Reprendre la connexion »');
});

test('🔴 une API d’avant n’a pas le champ : aucun encadré', async ({ page }) => {
  await simuler(page);
  const lue = page.waitForResponse((r) => r.url().endsWith('/connexion-numero'));
  await page.goto(`/brancher#${jeton('coexistence')}`);
  await lue;
  await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toBeVisible();
  await expect(page.getByTestId('fini-chez-meta')).toHaveCount(0);
});

test('🔴 un navigateur qui porte AUSSI une session de la console : seul le jeton du lien part', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('mba.session', JSON.stringify({ token: 'session-de-la-console', tenantId: 'autre', role: 'admin', email: 'x@e2e.test' }));
  });
  const s = await simuler(page);
  const j = jeton();
  await page.goto(`/brancher#${j}`);
  await page.getByTestId('obtenir-numero').click();
  await expect(page.getByTestId('numero-fourni')).toHaveText('+441235619343');
  expect(s.autorisations).not.toContain('Bearer session-de-la-console');
  expect(new Set(s.autorisations)).toEqual(new Set([`Bearer ${j}`]));
});

test('le parcours fourni : le numéro, puis le code capté, sans rien recharger', async ({ page }) => {
  await simuler(page, { lecturesAvantCode: 1 });
  await page.goto(`/brancher#${jeton('fourni')}`);
  await page.getByTestId('obtenir-numero').click();
  await expect(page.getByTestId('numero-fourni')).toHaveText('+441235619343');
  await expect(page.getByTestId('code-capte')).toContainText('345679', { timeout: 12_000 });
  await expect(page.getByTestId('ouvrir-fenetre-meta')).toBeEnabled();
});

test('🔴 sans abonnement, le lien paie avec SON jeton et revient sur /brancher, qui garde le jeton de l’onglet', async ({ page }) => {
  const s = await simuler(page, { abonnement: null });
  const j = jeton();
  await page.goto(`/brancher#${j}`);
  await page.getByTestId('payer-numero').click();
  await expect(page).toHaveURL(/\/brancher\?abonnement=recu/);
  await expect(page.getByTestId('paiement-en-confirmation')).toBeVisible();
  expect(s.retours).toEqual(['brancher']);
  expect(new Set(s.autorisations)).toEqual(new Set([`Bearer ${j}`]));
});

test('🟡 le lien de Claude Code n’a pas le portail de Stripe, même abonné : c’est un outil de Claude', async ({ page }) => {
  await simuler(page, { abonnement: 'actif' });
  await page.goto(`/brancher#${jeton('fourni')}`);
  await expect(page.getByTestId('numero-en-preparation')).toBeVisible();
  await expect(page.getByTestId('gerer-abonnement')).toHaveCount(0);
});

test('🔴 le numéro fourni mis dans l’application (2026-10-31) : les étapes de l’application, son code, puis la garder', async ({ page }) => {
  await simuler(page, { lecturesAvantCode: 1 });
  await page.goto(`/brancher#${jeton('fourni_application')}`);
  await expect(page.getByTestId('choix-fourni-ouvert')).toContainText('que vous ajouterez dans l’application WhatsApp Business');
  await page.getByTestId('obtenir-numero').click();
  await expect(page.getByTestId('numero-fourni')).toHaveText('+441235619343');
  await expect(page.getByTestId('etapes-numero-fourni')).toContainText('créez le compte avec ce numéro');
  await expect(page.getByTestId('code-capte')).toContainText('345679', { timeout: 12_000 });
  // Pas la fenêtre de Meta du numéro fourni, ni le QR code : la même fenêtre qu’en coexistence.
  await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toBeEnabled();
  await expect(page.getByTestId('ouvrir-fenetre-meta')).toHaveCount(0);
  await expect(page.getByTestId('suite-fourni-application')).toContainText('Dès le premier jour');
  await expect(page.getByTestId('suite-fourni-application')).toContainText('Dès le premier jour');
  await expect(page.getByTestId('suite-fourni-application')).not.toContainText('Meta refuse');
  await expect(page.locator('main')).not.toContainText(/QR/);
});

test('le mode apporté ouvre directement la fenêtre de Meta', async ({ page }) => {
  await simuler(page);
  await page.goto(`/brancher#${jeton('apporte')}`);
  await expect(page.getByTestId('ouvrir-fenetre-meta')).toBeVisible();
  await expect(page.getByTestId('obtenir-numero')).toHaveCount(0);
});

test('un rechargement sans le # garde le jeton de l’onglet', async ({ page }) => {
  const s = await simuler(page);
  const j = jeton();
  await page.goto(`/brancher#${j}`);
  await expect(page.getByTestId('choix-fourni-ouvert')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('choix-fourni-ouvert')).toBeVisible();
  expect(new Set(s.autorisations)).toEqual(new Set([`Bearer ${j}`]));
});

test('numéro connecté : retourner dans l’IA qui a donné le lien, ou « votre IA » pour un lien d’avant, sans nom', async ({ page, context }) => {
  await simuler(page, { connecte: true });
  await page.goto(`/brancher#${jeton('fourni', 'Claude Code')}`);
  await expect(page.getByTestId('brancher-connecte')).toContainText('retournez dans Claude Code.');
  const autre = await context.newPage();
  await simuler(autre, { connecte: true });
  await autre.goto(`/brancher#${jeton()}`);
  await expect(autre.getByTestId('brancher-connecte')).toContainText('retournez voir votre IA.');
});

test('sans jeton : redemander le lien à son IA, et aucun appel', async ({ page }) => {
  const s = await simuler(page);
  await page.goto('/brancher');
  await expect(page.getByTestId('brancher-sans-lien')).toContainText('Redemandez-en un à votre IA');
  expect(s.autorisations).toEqual([]);
});

test('🔴 auteur rétrogradé ou espace suspendu (403) : redemander le lien, pas un bouton grisé sans un mot', async ({ page }) => {
  await simuler(page, { refus403: true });
  await page.goto(`/brancher#${jeton()}`);
  await expect(page.getByTestId('brancher-sans-lien')).toContainText('Redemandez-en un à votre IA');
});

test('🔴 relié mais pas encore activé par Meta : ni « connecté », ni « retournez voir votre IA »', async ({ page }) => {
  await simuler(page, { aActiver: true });
  await page.goto(`/brancher#${jeton()}`);
  await expect(page.getByTestId('brancher-a-activer')).toBeVisible();
  await expect(page.getByTestId('brancher-connecte')).toHaveCount(0);
});

test('lien refusé par le serveur (401) : redemander le lien à son IA', async ({ page }) => {
  await simuler(page, { refus401: true });
  await page.goto(`/brancher#${jeton()}`);
  await expect(page.getByTestId('brancher-sans-lien')).toContainText('Redemandez-en un à votre IA');
});

/**
 * La filière application WhatsApp Business (2026-10-22) : son propre numéro, déjà préparé par Claude. La page ouvre la
 * session du compte, montre le QR code à la place de la fenêtre de Meta, puis dit « connecté » quand le compte est relié.
 */
test('🔴 filière application : le QR code à la place de la fenêtre de Meta, puis « connecté »', async ({ page }) => {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const j = `${b64({ alg: 'HS256' })}.${b64({ kind: 'lien_numero', tenantId: TENANT, userId: 'u-1', mode: 'apporte', filiere: 'application', exp: 4102444800 })}.signature`;
  const s = { relier: 0, relie: false, autorisations: [] as string[] };
  const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
  const QR = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>').toString('base64');
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname;
    s.autorisations.push(req.headers().authorization ?? '(aucune)');
    if (chemin.endsWith('/embedded-signup/config')) return route.fulfill(json({ enabled: true, appId: 'app-e2e', configId: 'cfg-e2e', graphVersion: 'v25.0' }));
    if (req.method() === 'POST' && chemin.endsWith('/application/relier')) { s.relier += 1; return route.fulfill(json({ ok: true })); }
    if (chemin.endsWith('/application/qr')) {
      return route.fulfill(json(s.relie ? { statut: 'relie', qr: null, relie: true } : { statut: 'en_attente', qr: QR, relie: false }));
    }
    if (chemin.endsWith('/connexion-numero')) {
      return route.fulfill(json({
        etat: {
          fourni: null, code: null, abonnement: null,
          connecte: s.relie ? { chiffres: '447700900000', aActiver: false } : null,
          application: { statut: s.relie ? 'relie' : 'en_attente', numero: '447700900000' },
        },
        empreinte: '0123456789abcdef',
      }));
    }
    if (req.method() === 'GET' && chemin.endsWith('/numero-fourni')) return route.fulfill(json({ numero: null, code: null, codeRecuLe: null }));
    return route.fulfill(json({ error: `route non simulée : ${chemin}` }, 404));
  });
  await page.goto(`/brancher#${j}`);
  await expect(page.getByTestId('qr-application-image')).toHaveAttribute('src', QR);
  await expect(page.getByTestId('prerequis-meta')).toHaveCount(0);
  await expect(page.getByTestId('ouvrir-fenetre-meta')).toHaveCount(0);
  expect(s.relier).toBe(1);
  s.relie = true;
  await expect(page.getByTestId('brancher-connecte')).toBeVisible();
  expect(new Set(s.autorisations)).toEqual(new Set([`Bearer ${j}`]));
});

/**
 * LA CONNEXION SANS CARTE DEPUIS LE LIEN DE CLAUDE (lot 3v-2b) : l'espace a payé l'option Crédit WhatsApp et n'a pas de
 * numéro, la configuration du lien rend la solution du partenaire, et la page ouvre d'elle-même la fenêtre de Meta par
 * elle, en « apporte » comme en « fourni ». Le faux SDK retient les options de `FB.login`.
 */
const SDK_QUI_RETIENT = 'window.FB={init:function(){},login:function(cb,o){window.__optionsFb=o;setTimeout(function(){cb({authResponse:{code:"code-e2e"}})},10)}};';
const optionsFb = (page: Page) => page.evaluate(() => (window as unknown as { __optionsFb?: { extras?: unknown } }).__optionsFb);

test('🔴 l’option payée, son numéro : les conditions sans carte, la fenêtre par la solution, la fin par la ligne', async ({ page }) => {
  await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_QUI_RETIENT }));
  const s = await simuler(page, { solution: 'sol-e2e' });
  await page.goto(`/brancher#${jeton('apporte')}`);
  await expect(page.getByTestId('connexion-sans-carte')).toHaveText('Sans carte chez Meta : vos messages se paieront par votre ligne de crédit.');
  const prerequis = page.getByTestId('prerequis-meta');
  await expect(prerequis.locator('li')).toHaveCount(3);
  await expect(prerequis.locator('li').nth(0)).toContainText('sans carte chez Meta');
  await expect(prerequis.locator('li').nth(2)).toHaveText('Votre numéro, et le téléphone qui le porte : Meta y envoie un code, par SMS ou par appel.');
  await expect(prerequis).not.toContainText('votre carte');
  await page.getByTestId('ouvrir-fenetre-meta').click();
  await expect.poll(() => s.fins.length, { timeout: 15_000 }).toBe(1);
  expect(s.fins[0]).toEqual({ code: 'code-e2e', parLaLigne: true });
  expect((await optionsFb(page))?.extras).toEqual({ setup: { solutionID: 'sol-e2e' }, featureType: '', sessionInfoVersion: '3' });
});

test('🔴 l’option payée, le numéro fourni : les conditions sans carte, sans celle d’un numéro à soi', async ({ page }) => {
  await simuler(page, { solution: 'sol-e2e' });
  await page.goto(`/brancher#${jeton('fourni')}`);
  await expect(page.getByTestId('connexion-sans-carte')).toBeVisible();
  const prerequis = page.getByTestId('prerequis-meta');
  await expect(prerequis.locator('li')).toHaveCount(2);
  await expect(prerequis.locator('li').nth(0)).toContainText('sans carte chez Meta');
});

test('🔴 sans l’option : la fenêtre de Meta et les conditions de la carte, comme avant', async ({ page }) => {
  await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_QUI_RETIENT }));
  const s = await simuler(page);
  await page.goto(`/brancher#${jeton('apporte')}`);
  await expect(page.getByTestId('prerequis-meta').locator('li').nth(0)).toContainText('votre carte');
  await expect(page.getByTestId('connexion-sans-carte')).toHaveCount(0);
  await page.getByTestId('ouvrir-fenetre-meta').click();
  await expect.poll(() => s.fins.length, { timeout: 15_000 }).toBe(1);
  expect(s.fins[0]).toEqual({ code: 'code-e2e' });
  expect((await optionsFb(page))?.extras).toEqual({ setup: {} });
});

test('🔴 l’option payée, mais le numéro fourni mis dans l’application : la fenêtre de Meta, le crédit ne le paie pas', async ({ page }) => {
  await simuler(page, { solution: 'sol-e2e' });
  await page.goto(`/brancher#${jeton('fourni_application')}`);
  await expect(page.getByTestId('choix-fourni-ouvert')).toBeVisible();
  await expect(page.getByTestId('connexion-sans-carte')).toHaveCount(0);
  await expect(page.getByTestId('prerequis-meta')).not.toContainText('sans carte chez Meta');
});

/**
 * LES RETOURS DE L'ESSAI 263 (2026-11-16). La fenêtre de Meta est un faux SDK qui ne rend jamais la main (le client y est
 * encore), ou qui se ferme sur l'erreur #2388386 en l'annonçant par `postMessage`, comme Meta (un `MessageEvent` d'origine facebook.com : un `postMessage` de la page porterait la sienne).
 */
const SDK_QUI_ATTEND = 'window.FB={init:function(){},login:function(){}};';
const SDK_LIMITE_NUMEROS = 'window.FB={init:function(){},login:function(cb){window.dispatchEvent(new MessageEvent("message",{origin:"https://www.facebook.com",data:JSON.stringify({type:"WA_EMBEDDED_SIGNUP",event:"CANCEL",data:{error_message:"Pour utiliser ce numéro de téléphone…",error_id:"2388386",session_id:"s-e2e"}})}));setTimeout(function(){cb({})},50)}};';

test('🔴 la fenêtre de Meta rouverte, le code d’avant disparaît, et seul un code reçu depuis s’affiche', async ({ page }) => {
  await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_QUI_ATTEND }));
  const s = await simuler(page);
  s.code = { code: '416746', recuLe: '2026-11-16T09:00:00.000Z' };
  await page.goto(`/brancher#${jeton('fourni')}`);
  await page.getByTestId('obtenir-numero').click();
  await expect(page.getByTestId('code-capte')).toContainText('416746', { timeout: 12_000 });
  await expect(page.getByTestId('code-capte')).toContainText('Le code s’affichera ici');
  await page.getByTestId('ouvrir-fenetre-meta').click();
  await expect(page.getByTestId('code-capte')).toContainText('En attente du code de Meta');
  // Plusieurs lectures plus tard, le même code (même date de réception) reste caché.
  await page.waitForTimeout(7_000);
  await expect(page.getByTestId('code-capte')).not.toContainText('416746');
  s.code = { code: '582913', recuLe: '2026-11-16T09:05:00.000Z' };
  await expect(page.getByTestId('code-capte')).toContainText('582913', { timeout: 12_000 });
});

test('🔴 la fenêtre de Meta fermée sur l’erreur #2388386 : la page dit la limite de deux numéros et ses trois sorties', async ({ page }) => {
  await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_LIMITE_NUMEROS }));
  await simuler(page);
  await page.goto(`/brancher#${jeton('fourni')}`);
  await page.getByTestId('obtenir-numero').click();
  await page.getByTestId('ouvrir-fenetre-meta').click();
  const aide = page.getByTestId('aide-erreur-meta');
  await expect(aide).toBeVisible({ timeout: 10_000 });
  await expect(aide).toHaveAttribute('data-code', '2388386');
  await expect(aide).toContainText('déjà ses deux numéros');
  await expect(aide.locator('li')).toHaveCount(3);
});

// Le SDK rend une réponse vide sans que Meta annonce de fermeture (le lien coupé par une page de Meta, 2026-12-15), puis,
// à la seconde ouverture, le code.
const SDK_CONTACT_PERDU = 'window.__ouvertures=0;window.FB={init:function(){},login:function(cb,o){window.__ouvertures++;window.__optionsFb=o;var n=window.__ouvertures;setTimeout(function(){cb(n===1?{}:{authResponse:{code:"code-e2e"}})},10)}};';
const SDK_ANNULE = 'window.FB={init:function(){},login:function(cb){window.dispatchEvent(new MessageEvent("message",{origin:"https://www.facebook.com",data:JSON.stringify({type:"WA_EMBEDDED_SIGNUP",event:"CANCEL",data:{current_step:"PHONE_NUMBER_SETUP"}})}));setTimeout(function(){cb({})},50)}};';

test('🔴 la fenêtre de Meta rend sans code et sans annonce : la page dit de reprendre, jamais « annulée », et Reprendre finit la connexion', async ({ page }) => {
  await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_CONTACT_PERDU }));
  const s = await simuler(page);
  await page.goto(`/brancher#${jeton('fourni')}`);
  await page.getByTestId('obtenir-numero').click();
  await page.getByTestId('ouvrir-fenetre-meta').click();
  await expect(page.getByTestId('contact-perdu')).toContainText('Reprendre la connexion', { timeout: 10_000 });
  await expect(page.getByTestId('erreur-connexion')).toHaveCount(0);
  // Le serveur en est prévenu (trace et alerte à Julien, 2026-12-15), avec le jeton du lien de Claude Code.
  await expect.poll(() => s.sansRetour.length).toBe(1);
  expect(s.sansRetour[0]).toMatch(/^Bearer /);
  await page.getByTestId('reprendre-connexion').click();
  await expect.poll(() => s.fins.length, { timeout: 15_000 }).toBe(1);
  expect(s.fins[0]).toEqual({ code: 'code-e2e' });
  await expect(page.getByTestId('contact-perdu')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __ouvertures: number }).__ouvertures)).toBe(2);
  // Le journal du parcours : la page montrée, puis deux ouvertures, la seconde dite reprise.
  expect(s.etapes.some((e) => e.etape === 'page_ouverte')).toBe(true);
  expect(s.etapes.filter((e) => e.etape === 'fenetre_ouverte').map((e) => e.reprise)).toEqual([false, true]);
});

test('la fenêtre de Meta fermée par le client (Meta l’annonce) : « annulée », sans proposer de reprendre', async ({ page }) => {
  await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_ANNULE }));
  const s = await simuler(page);
  await page.goto(`/brancher#${jeton('fourni')}`);
  await page.getByTestId('obtenir-numero').click();
  await page.getByTestId('ouvrir-fenetre-meta').click();
  await expect(page.getByTestId('erreur-connexion')).toContainText('annulée', { timeout: 10_000 });
  await expect(page.getByTestId('contact-perdu')).toHaveCount(0);
  // Une annulation annoncée par Meta n'alerte personne ; le journal du parcours garde l'écran où elle l'a été.
  expect(s.sansRetour).toEqual([]);
  await expect.poll(() => s.etapes.find((e) => e.etape === 'fenetre_annulee')).toEqual({ etape: 'fenetre_annulee', ecran: 'PHONE_NUMBER_SETUP' });
});

test('🔴 la fenêtre de Meta fermée sur un succès : la page dit la validation de la connexion le temps que le serveur finisse', async ({ page }) => {
  await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_QUI_RETIENT }));
  const s = await simuler(page);
  await page.goto(`/brancher#${jeton('fourni')}`);
  await page.getByTestId('obtenir-numero').click();
  await page.getByTestId('ouvrir-fenetre-meta').click();
  // Sans les identifiants du compte, la page les attend quelques secondes avant de finir : la validation se voit.
  await expect(page.getByTestId('validation-connexion')).toContainText('nous finalisons la connexion');
  // Entière à l'écran, sans avoir à la chercher (Julien, 2026-12-29), et sans le mode d'emploi de la fenêtre par-dessus.
  await expect(page.getByTestId('validation-connexion')).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('mode-operatoire')).toHaveCount(0);
  await expect(page.getByTestId('ouvrir-fenetre-meta')).toHaveText('Validation de la connexion…');
  await expect.poll(() => s.fins.length, { timeout: 15_000 }).toBe(1);
  await expect(page.getByTestId('validation-connexion')).toHaveCount(0);
});

/**
 * LE NUMÉRO DE L'APPLICATION OUVERT SUR LE CHEMIN API (#3441072, lot D du plan 2026-12-17-tunnel-fenetre-meta) : la
 * première fenêtre se ferme sur l'erreur, la page l'explique, et « Garder mon application » rouvre la fenêtre EN
 * COEXISTENCE (le `featureType` de Meta). Le faux SDK garde les options de chaque ouverture.
 */
const SDK_NUMERO_DE_L_APPLICATION = 'window.__options=[];window.FB={init:function(){},login:function(cb,o){window.__options.push(o);if(window.__options.length===1){window.dispatchEvent(new MessageEvent("message",{origin:"https://www.facebook.com",data:JSON.stringify({type:"WA_EMBEDDED_SIGNUP",event:"CANCEL",data:{error_message:"This number is on the WhatsApp Business app",error_id:"3441072",session_id:"s-e2e"}})}));}setTimeout(function(){cb({})},50)}};';

test('🔴 la fenêtre fermée sur #3441072 : la page dit que le numéro sert dans l’application, et « Garder mon application » rouvre en coexistence', async ({ page }) => {
  await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_NUMERO_DE_L_APPLICATION }));
  await simuler(page);
  await page.goto(`/brancher#${jeton('apporte')}`);
  await page.getByTestId('ouvrir-fenetre-meta').click();
  const aide = page.getByTestId('aide-erreur-meta');
  await expect(aide).toBeVisible({ timeout: 10_000 });
  await expect(aide).toHaveAttribute('data-code', '3441072');
  await expect(aide).toContainText('application WhatsApp Business');
  await page.getByTestId('garder-application-apres-erreur').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __options: unknown[] }).__options.length), { timeout: 10_000 }).toBe(2);
  const options = await page.evaluate(() => (window as unknown as { __options: Array<{ extras?: { featureType?: string } }> }).__options);
  expect(options[0]?.extras?.featureType).toBeUndefined();
  expect(options[1]?.extras?.featureType).toBe('whatsapp_business_app_onboarding');
});

test('🔴 « Garder mon application » après #3441072 pose d’abord la question de la reprise, et un second clic ne la saute pas', async ({ page }) => {
  await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_NUMERO_DE_L_APPLICATION }));
  await simuler(page, { historique: { places: 80, jours: 30 } });
  await page.goto(`/brancher#${jeton('apporte')}`);
  await page.getByTestId('ouvrir-fenetre-meta').click();
  await page.getByTestId('garder-application-apres-erreur').click();
  await expect(page.getByTestId('question-historique')).toBeInViewport();
  await expect(page.getByTestId('garder-application-apres-erreur')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __options: unknown[] }).__options.length)).toBe(1);
  await page.getByTestId('question-historique-oui').click();
  await page.getByTestId('ouvrir-fenetre-coexistence').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __options: Array<{ extras?: { featureType?: string } }> }).__options.at(-1)?.extras?.featureType), { timeout: 10_000 }).toBe('whatsapp_business_app_onboarding');
});

test.describe('sur un téléphone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  /**
   * Meta renvoie l'onglet sur la page, comme le fait notre route de retour, AVEC le fragment que Facebook ajoute (`#_=_`) et
   * que les redirections gardent. L'onglet est le même : son jeton l'attend.
   */
  const metaRenvoie = async (page: Page, vers: string) => {
    const origine = new URL(page.url()).origin;
    await page.route('https://www.facebook.com/**', (route) => route.fulfill({
      status: 200, contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(`${origine}${vers}#_=_`)})</script>`,
    }));
  };

  /** Un petit téléphone : le geste doit s'y voir sans défiler. */
  const PETIT = { width: 375, height: 667 };
  const fond = (l: Locator) => l.evaluate((e) => getComputedStyle(e).backgroundColor);
  /** Le rouge d'une connexion à reprendre : dans le bleu de l'encart, le bouton ne se voyait pas (Julien, 2026-12-29). */
  const ROUGE = 'rgb(201, 69, 47)';
  /** Le bouton, à l'écran sans défiler, d'une autre couleur que l'encart des étapes, qui vient en dessous de lui. */
  const boutonAvantLesEtapes = async (page: Page, testid: string) => {
    const bouton = page.getByTestId(testid);
    const etapes = page.getByTestId('preparation-code-acces');
    await expect(bouton).toHaveText('Reprendre la connexion');
    await expect(etapes.getByRole('listitem')).toHaveCount(4);
    // Le défilement qu'une page s'offre en arrivant est animé : on le laisse finir avant de juger.
    await page.waitForTimeout(600);
    await expect(bouton).toBeInViewport({ ratio: 1 });
    expect((await bouton.boundingBox())!.y).toBeLessThan((await etapes.boundingBox())!.y);
    expect(await fond(bouton)).toBe(ROUGE);
    expect(await fond(etapes)).not.toBe(ROUGE);
  };

  test('🔴 garder l’application, l’aller-retour : la préparation, le départ avec le jeton, et « connecté » au retour', async ({ page }) => {
    const s = await simuler(page, { depart: 200 });
    const j = jeton('coexistence', 'Muse');
    await page.goto(`/brancher#${j}`);
    await expect(page.getByTestId('preparation-code-acces').getByRole('listitem')).toHaveCount(4);
    await expect(page.getByTestId('conseil-ordinateur')).toHaveCount(0);
    await metaRenvoie(page, '/brancher?connexion=ok');
    await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toHaveText('J’ai compris, aller chez Meta');
    // Au premier départ, les étapes d'abord : c'est à la reprise seulement que le bouton passe devant.
    expect((await page.getByTestId('preparation-code-acces').boundingBox())!.y).toBeLessThan((await page.getByTestId('ouvrir-fenetre-coexistence').boundingBox())!.y);
    s.connecte = true;
    await page.getByTestId('ouvrir-fenetre-coexistence').click();
    await expect(page.getByTestId('brancher-connecte')).toContainText('retournez dans Muse.');
    await expect(page.getByTestId('retour-meta')).toHaveCount(0);
    await expect(page).toHaveURL(/\/brancher$/);
    expect(s.departs).toEqual(['?coexistence=1']);
    expect(s.etapes.find((e) => e.etape === 'fenetre_ouverte')).toMatchObject({ coexistence: true, redirection: true });
    expect(new Set(s.autorisations)).toEqual(new Set([`Bearer ${j}`]));
  });

  test('🔴 le « Oui » aux anciennes conversations part avec le lien', async ({ page }) => {
    const s = await simuler(page, { depart: 200, historique: { places: 80, jours: 30 } });
    await page.goto(`/brancher#${jeton('coexistence')}`);
    await metaRenvoie(page, '/brancher?connexion=annulee');
    await page.getByTestId('question-historique-oui').click();
    await page.getByTestId('ouvrir-fenetre-coexistence').click();
    await expect.poll(() => s.departs).toEqual(['?coexistence=1&historique=1']);
  });

  test('🔴 revenu sans être allé au bout, le même onglet : l’issue, puis le bouton pour reprendre, puis les étapes', async ({ page }) => {
    await page.setViewportSize(PETIT);
    const s = await simuler(page, { depart: 200 });
    await page.goto(`/brancher#${jeton('coexistence')}`);
    await metaRenvoie(page, '/brancher?connexion=annulee');
    await page.getByTestId('ouvrir-fenetre-coexistence').click();
    await expect(page.getByTestId('retour-meta')).toHaveText('La connexion chez Meta n’est pas allée au bout. Reprenez la connexion ci-dessous.');
    await expect(page.getByTestId('ouvrir-fenetre-coexistence')).toBeEnabled();
    await expect(page.getByTestId('brancher-sans-lien')).toHaveCount(0);
    await boutonAvantLesEtapes(page, 'ouvrir-fenetre-coexistence');
    // La même page que sans le lien : ni les conditions d'avant le départ, ni une seconde carte avec son bouton.
    await expect(page.getByTestId('prerequis-meta')).toHaveCount(0);
    await expect(page.getByTestId('choix-coexistence-ouvert')).toHaveCount(0);
    await page.getByTestId('ouvrir-fenetre-coexistence').click();
    await expect.poll(() => s.departs.length).toBe(2);
  });

  test('🔴 le même onglet, un lien qui pose les questions : le bouton reste à l’écran, la reprise des conversations n’est pas redemandée', async ({ page }) => {
    await page.setViewportSize(PETIT);
    const s = await simuler(page, { depart: 200, historique: { places: 80, jours: 30 } });
    await page.goto(`/brancher#${jeton(null)}`);
    for (const q of ['question-compte-oui', 'question-application-oui', 'question-meme-numero-oui', 'question-historique-oui']) await page.getByTestId(q).click();
    await metaRenvoie(page, '/brancher?connexion=annulee');
    await page.getByTestId('ouvrir-fenetre-coexistence').click();
    await expect(page.getByTestId('retour-meta')).toContainText('n’est pas allée au bout');
    await boutonAvantLesEtapes(page, 'ouvrir-fenetre-coexistence');
    await expect(page.getByTestId('historique-a-accepter')).toBeVisible();
    // La marque dit que la page a vraiment changé : le message du retour, lui, est déjà sur celle qu'on quitte.
    await page.evaluate(() => { document.documentElement.dataset.avant = '1'; });
    await page.getByTestId('ouvrir-fenetre-coexistence').click();
    await expect(page.locator('html[data-avant]')).toHaveCount(0);
    expect(s.departs).toEqual(['?coexistence=1&historique=1', '?coexistence=1&historique=1']);
    // Les questions restent dessous : y répondre de nouveau rend l'ordre du premier départ.
    await expect(page.getByTestId('reprise-en-tete')).toBeVisible();
    await page.getByTestId('question-historique-non').click();
    await expect(page.getByTestId('reprise-en-tete')).toHaveCount(0);
    await expect(page.getByTestId('choix-coexistence-ouvert').getByTestId('ouvrir-fenetre-coexistence')).toHaveText('J’ai compris, aller chez Meta');
  });

  test('🔴 un départ qui s’ouvre HORS de l’onglet (Android) : la page retrouvée dit quoi faire, prévient le serveur une fois, et repart', async ({ page }) => {
    await page.setViewportSize(PETIT);
    const s = await simuler(page, { depart: 200 });
    // Une réponse 204 ne change pas de page : l'onglet reste là, comme quand le téléphone ouvre Meta ailleurs.
    await page.route('https://www.facebook.com/**', (route) => route.fulfill({ status: 204, body: '' }));
    await page.goto(`/brancher#${jeton('coexistence')}`);
    const bouton = page.getByTestId('ouvrir-fenetre-coexistence');
    await bouton.click();
    await expect.poll(() => s.departs.length).toBe(1);
    const passer = (etat: 'hidden' | 'visible') => page.evaluate((e) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => e });
      document.dispatchEvent(new Event('visibilitychange'));
    }, etat);
    await passer('hidden');
    await expect(bouton).toBeDisabled();
    await passer('visible');
    const encadre = page.getByTestId('contact-perdu');
    await expect(encadre).toContainText('Votre numéro n’est pas encore connecté : il reste à finir chez Meta.');
    await expect(encadre).toContainText('Si la fenêtre de Meta est encore ouverte, revenez dessus et allez jusqu’au bout.');
    await expect(encadre).not.toContainText('Nous n’avons pas reçu');
    // Un seul bouton chez Meta : le bouton gris s'efface, « Reprendre la connexion » est actif.
    await expect(bouton).toHaveCount(0);
    const reprendre = page.getByTestId('reprendre-connexion');
    await expect(reprendre).toBeEnabled();
    await expect(reprendre).toHaveText('Reprendre la connexion');
    // La page amène l'encadré à l'écran : son bouton se voit sans défiler.
    await expect(reprendre).toBeInViewport({ ratio: 1 });
    expect(await fond(reprendre)).toBe(ROUGE);
    // Les étapes de Meta restent dessous, sans le conseil d'un ordinateur : un téléphone n'a pas de barre des tâches.
    await expect(page.getByTestId('mode-operatoire')).toBeVisible();
    await expect(page.getByTestId('mode-operatoire-derriere')).toHaveCount(0);
    // Aller et venir entre les applications ne le redit pas ; ce n'est pas un contact perdu, qui alerterait.
    await passer('hidden');
    await passer('visible');
    const retrouvees = () => s.etapes.filter((e) => e.etape === 'page_retrouvee').length;
    await expect.poll(retrouvees).toBe(1);
    expect(s.sansRetour).toEqual([]);
    await reprendre.click();
    await expect.poll(() => s.departs.length).toBe(2);
    await expect(encadre).toHaveCount(0);
    await passer('hidden');
    await passer('visible');
    await expect(encadre).toBeVisible();
    await expect.poll(retrouvees).toBe(2);
    expect(s.etapes.filter((e) => e.etape === 'fenetre_ouverte').map((e) => e.reprise)).toEqual([false, true]);
  });

  for (const fin of ['la page restée ouverte', 'le même onglet, au retour'] as const) {
    test(`🔴 l’heure du lien passe pendant la fenêtre de Meta (${fin}) : « connecté », jamais « ce lien a expiré »`, async ({ page }) => {
      const ancien = jeton('coexistence', 'Muse');
      const neuf = `${ancien}-neuf`;
      const s = await simuler(page, { depart: 200, prolonge: { ancien, neuf } });
      if (fin === 'la page restée ouverte') await page.route('https://www.facebook.com/**', (route) => route.fulfill({ status: 204, body: '' }));
      await page.goto(`/brancher#${ancien}`);
      if (fin === 'le même onglet, au retour') await metaRenvoie(page, '/brancher?connexion=annulee');
      await expect.poll(() => s.autorisations).toContain(`Bearer ${neuf}`);
      await page.getByTestId('ouvrir-fenetre-coexistence').click();
      await expect.poll(() => s.departs.length).toBe(1);
      // Pas allé au bout : il peut reprendre, avec le lien que la page a rangé dans l'onglet.
      if (fin === 'le même onglet, au retour') await expect(page.getByTestId('retour-meta')).toHaveText('La connexion chez Meta n’est pas allée au bout. Reprenez la connexion ci-dessous.');
      s.connecte = true;
      await expect(page.getByTestId('brancher-connecte')).toContainText('retournez dans Muse.');
      await expect(page.getByTestId('brancher-sans-lien')).toHaveCount(0);
    });
  }

  test('🔴 la page retrouvée, le numéro déjà relié : rien à reprendre, et rien à dire à l’IA', async ({ page }) => {
    const s = await simuler(page, { depart: 200, aActiver: true });
    await page.route('https://www.facebook.com/**', (route) => route.fulfill({ status: 204, body: '' }));
    await page.goto(`/brancher#${jeton('coexistence')}`);
    const bouton = page.getByTestId('ouvrir-fenetre-coexistence');
    await bouton.click();
    await expect.poll(() => s.departs.length).toBe(1);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(bouton).toBeEnabled();
    await page.waitForTimeout(500);
    await expect(page.getByTestId('contact-perdu')).toHaveCount(0);
    expect(s.etapes.filter((e) => e.etape === 'page_retrouvee')).toEqual([]);
  });

  test('🔴 revenu dans une AUTRE page, sans jeton : « Reprendre la connexion », qui repart avec l’état, puis les quatre étapes', async ({ page }) => {
    await page.setViewportSize(PETIT);
    const s = await simuler(page);
    const reprises: string[] = [];
    await page.route('**/embedded-signup/reprendre**', (route) => {
      reprises.push(new URL(route.request().url()).search);
      return route.fulfill({ status: 204, body: '' });
    });
    for (const [issue, fait] of [
      ['annulee', 'La connexion chez Meta n’est pas allée au bout.'], ['echec', 'La connexion n’a pas pu se terminer.'],
      ['sans_numero', 'Votre compte WhatsApp est relié, sans numéro pour l’instant.'],
    ] as const) {
      await page.goto(`/brancher?connexion=${issue}#charge.signature`);
      await expect(page.getByTestId('retour-meta'), issue).toHaveText(`${fait} Reprenez la connexion ci-dessous.`);
      await boutonAvantLesEtapes(page, 'reprendre-chez-meta');
      await expect(page).toHaveURL(/\/brancher$/);
      await expect(page.getByTestId('brancher-sans-lien')).toHaveCount(0);
    }
    await page.getByTestId('reprendre-chez-meta').click();
    await expect.poll(() => reprises).toEqual(['?state=charge.signature']);
    // L'état n'est pas le jeton du lien : il n'est ni rangé dans l'onglet, ni envoyé à une route de l'espace.
    expect(s.autorisations).toEqual([]);
    expect(await page.evaluate(() => JSON.stringify(window.sessionStorage))).not.toContain('charge.signature');
    // Ce que l'état ne reprend pas garde sa suite.
    await page.goto('/brancher?connexion=lien_invalide#charge.signature');
    await expect(page.getByTestId('retour-meta')).toHaveText('Ce retour de Meta n’est plus valable. Demandez un nouveau lien de connexion à votre IA.');
    await expect(page.getByTestId('reprendre-chez-meta')).toHaveCount(0);
  });

  for (const depart of [401, 403] as const) {
    test(`🔴 une API qui n’ouvre pas encore le départ au lien (${depart}) : la fenêtre d’avant, jamais « ce lien a expiré »`, async ({ page }) => {
      await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_QUI_RETIENT }));
      const s = await simuler(page, { depart });
      await page.goto(`/brancher#${jeton('coexistence')}`);
      const bouton = page.getByTestId('ouvrir-fenetre-coexistence');
      await bouton.click();
      await expect(page.getByTestId('erreur-connexion')).toContainText('touchez de nouveau le bouton');
      await bouton.click();
      await expect.poll(() => s.fins.length, { timeout: 15_000 }).toBe(1);
      expect((await optionsFb(page))?.extras).toMatchObject({ featureType: 'whatsapp_business_app_onboarding' });
      expect(s.departs).toEqual(['?coexistence=1']);
      await expect(page.getByTestId('brancher-sans-lien')).toHaveCount(0);
      // La suite de l'onglet garde la fenêtre, avec le conseil qui va avec elle.
      await page.reload();
      await expect(page.getByTestId('conseil-ordinateur')).toContainText('un nouveau lien de connexion');
    });
  }
});

/** Meta rend la main dans un AUTRE onglet, ou après l'heure du lien : l'issue est dans l'adresse, le jeton n'est plus là. */
test('🔴 au retour sans jeton, relié : « connecté », retourner voir son IA, et aucun appel', async ({ page }) => {
  const s = await simuler(page);
  await page.goto('/brancher?connexion=ok#_=_');
  await expect(page.getByTestId('brancher-connecte')).toContainText('retournez voir votre IA.');
  await expect(page.getByTestId('brancher-sans-lien')).toHaveCount(0);
  await expect(page).toHaveURL(/\/brancher$/);
  expect(s.autorisations).toEqual([]);
});

test('🔴 au retour sans jeton ni état, pas relié : l’issue seule et un nouveau lien à demander, jamais « ce lien a expiré »', async ({ page }) => {
  await simuler(page);
  for (const [issue, fait] of [
    ['annulee', 'La connexion chez Meta n’est pas allée au bout.'], ['echec', 'La connexion n’a pas pu se terminer.'],
    ['sans_numero', 'Votre compte WhatsApp est relié, sans numéro pour l’instant.'], ['lien_invalide', 'Ce retour de Meta n’est plus valable.'],
  ] as const) {
    await page.goto(`/brancher?connexion=${issue}`);
    await expect(page.getByTestId('retour-meta'), issue).toHaveText(`${fait} Demandez un nouveau lien de connexion à votre IA.`);
    await expect(page.getByTestId('brancher-sans-lien')).toHaveCount(0);
    await expect(page.getByTestId('reprendre-chez-meta')).toHaveCount(0);
  }
  await page.goto('/brancher?connexion=a_activer');
  await expect(page.getByTestId('brancher-a-activer')).toContainText('Votre IA vous dira comment la terminer.');
  await expect(page.getByTestId('brancher-sans-lien')).toHaveCount(0);
});

test('🔴 le lien échu pendant le parcours : relié reste relié, et un échec demande un nouveau lien', async ({ page }) => {
  await simuler(page, { refus401: true });
  await page.goto(`/brancher#${jeton('coexistence', 'Muse')}`);
  await expect(page.getByTestId('brancher-sans-lien')).toBeVisible();
  await page.goto('/brancher?connexion=ok');
  await expect(page.getByTestId('brancher-connecte')).toContainText('retournez voir votre IA.');
  await page.goto('/brancher?connexion=echec&cause=echange_code');
  await expect(page.getByTestId('retour-meta')).toContainText('Demandez un nouveau lien de connexion à votre IA.');
  await expect(page.locator('main')).not.toContainText(/a expiré|Muse|echange_code/);
});

test('🔴 sur un ordinateur, la fenêtre de Meta comme avant : ni conseil, ni préparation, ni départ', async ({ page }) => {
  await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_QUI_RETIENT }));
  const s = await simuler(page, { depart: 200 });
  await page.goto(`/brancher#${jeton('coexistence')}`);
  await page.getByTestId('ouvrir-fenetre-coexistence').click();
  await expect.poll(() => s.fins.length, { timeout: 15_000 }).toBe(1);
  expect(s.departs).toEqual([]);
  await expect(page.getByTestId('conseil-ordinateur')).toHaveCount(0);
  await expect(page.getByTestId('preparation-code-acces')).toHaveCount(0);
});
