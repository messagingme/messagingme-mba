import { test, expect, type Page } from './aide/test';
import { mockAccueil } from './support/accueil';

/**
 * LE MÊME TUNNEL DU NUMÉRO, QUELLE QUE SOIT L'IA QUI L'OUVRE (plan 2026-12-25-tunnel-numero-tous-assistants, lot 1) : un
 * lien SANS mode pose les questions de la console, et chaque suite de réponses demande à Meta la même fenêtre sur les deux
 * pages. Le serveur et Meta sont simulés : ce qui est vérifié, c'est ce que la page affiche, envoie, et demande à `FB.login`.
 */
const ESPACE_LIEN = 'aaaaaaaa-0000-4000-8000-000000000001';
const SANS_NUMERO = { hasNumber: false, phoneNumberId: null, number: null, numberStatus: null, codeVerificationStatus: null, status: { dot: 'grey', label: 'Aucun numéro', reason: 'Aucun numéro connecté.' } };
const NUMERO = '+441235619343';
const NUMERO_AIDE = '+33 6 12 34 56 78';

type Charge = { mode?: string; ia?: unknown; sansVente?: true };
/** Un jeton à la forme d'un JWT : la page lit sa charge, le serveur (simulé) le vérifie. */
function jeton(charge: Charge = {}): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256' })}.${b64({ kind: 'lien_numero', tenantId: ESPACE_LIEN, userId: 'u-1', exp: 4102444800, ...charge })}.signature`;
}

/** Le faux Meta retient ce qu'on lui demande et ne rend jamais la main : la personne est encore dans sa fenêtre. */
const META_QUI_NOTE = 'window.__demandes=[];window.FB={init:function(){},login:function(cb,o){window.__demandes.push(JSON.parse(JSON.stringify(o)))}};';
/** Le même, mais il rend sans code et sans rien annoncer : le contact perdu. */
const META_CONTACT_PERDU = 'window.__demandes=[];window.FB={init:function(){},login:function(cb,o){window.__demandes.push(o);setTimeout(function(){cb({})},10)}};';
const demandes = (page: Page) => page.evaluate(() => (window as unknown as { __demandes?: Array<Record<string, unknown>> }).__demandes ?? []);
const fenetre = (extras: Record<string, unknown>) => ({ config_id: 'cfg-e2e', response_type: 'code', override_default_response_type: true, extras });
const FENETRES = {
  api: fenetre({ setup: {} }),
  garde: fenetre({ setup: {}, featureType: 'whatsapp_business_app_onboarding', sessionInfoVersion: '3' }),
  ligne: fenetre({ setup: { solutionID: 'sol-e2e' }, featureType: '', sessionInfoVersion: '3' }),
} as const;

interface Serveur {
  numero: string | null;
  destination?: 'api' | 'application';
  abonnement: 'actif' | null;
  connecte: { chiffres: string; aActiver: boolean; coexistence?: true; coupee?: true } | null;
  refuse: boolean;
  /** Tant qu'elles sont posées, la route attend : ce que la page montre avant la réponse. */
  configAttend?: Promise<void>;
  etatAttend?: Promise<void>;
  destinations: unknown[];
}

/** Les routes de la connexion, les mêmes pour les deux pages ; le reste revient au support de la console, ou à un 404. */
async function simuler(page: Page, o: Partial<Serveur> & { config?: Record<string, unknown>; meta?: string } = {}): Promise<Serveur> {
  const s: Serveur = { numero: null, abonnement: 'actif', connecte: null, refuse: false, destinations: [], ...o };
  await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: o.meta ?? META_QUI_NOTE }));
  await page.route('**/api/backend/tenants/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname;
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (s.refuse) return json({ error: 'lien révoqué' }, 401);
    if (chemin.endsWith('/embedded-signup/config')) {
      await s.configAttend;
      return json({ enabled: true, appId: 'app-e2e', configId: 'cfg-e2e', graphVersion: 'v25.0', ...o.config });
    }
    if (chemin.includes('/embedded-signup/')) return route.fulfill({ status: 204, body: '' });
    if (chemin.endsWith('/connexion-numero')) {
      await s.etatAttend;
      return json({
        etat: {
          fourni: s.numero, code: null, connecte: s.connecte, abonnement: s.abonnement ? { statut: s.abonnement, periodeFin: null } : null,
          ...(s.destination ? { destination: s.destination } : {}),
        },
        empreinte: '0123456789abcdef',
      });
    }
    if (chemin.endsWith('/numero-fourni/destination')) {
      const corps = req.postDataJSON() as { destination: 'api' | 'application' };
      s.destinations.push(corps);
      s.destination = corps.destination;
      return json(corps);
    }
    if (chemin.endsWith('/numero-fourni/abandonner')) { s.numero = null; return json({ rendu: true }); }
    if (chemin.endsWith('/numero-fourni')) {
      if (req.method() === 'POST') { s.numero = NUMERO; return json({ numero: NUMERO }); }
      return json({ numero: s.numero, code: null, codeRecuLe: null });
    }
    return route.fallback();
  });
  return s;
}

const PAGES = ['/brancher', '/connecter-whatsapp'] as const;
/** Ouvre l'une des deux pages, prête à répondre ; la console passe d'abord par sa question du paiement. */
async function ouvrir(page: Page, adresse: (typeof PAGES)[number], o: Parameters<typeof simuler>[1] = {}, charge: Charge = { ia: 'Muse' }, recherche = ''): Promise<Serveur> {
  if (adresse === '/connecter-whatsapp') await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  const s = await simuler(page, o);
  await page.goto(`${adresse}${recherche}${adresse === '/brancher' ? `#${jeton(charge)}` : ''}`);
  // Un numéro déjà en route reprend sans la question du paiement.
  if (adresse === '/connecter-whatsapp' && s.numero === null && recherche === '') await page.getByTestId('carte-meta-choisir').click();
  return s;
}

/** Chaque suite de réponses après le compte Meta Business, et la fenêtre qu'elle doit ouvrir. */
const SUITE: ReadonlyArray<{ reponses: string[]; fenetre: 'api' | 'garde'; destination?: 'api' | 'application' }> = [
  { reponses: ['deploiement-application', 'fournir-oui'], fenetre: 'garde', destination: 'application' },
  { reponses: ['deploiement-application', 'fournir-non'], fenetre: 'garde' },
  { reponses: ['deploiement-api', 'numero-oui'], fenetre: 'api', destination: 'api' },
  { reponses: ['deploiement-api', 'numero-non', 'sert-libre'], fenetre: 'api' },
  { reponses: ['deploiement-api', 'numero-non', 'sert-business'], fenetre: 'garde' },
  { reponses: ['deploiement-api', 'numero-non', 'sert-whatsapp'], fenetre: 'garde' },
];
const APRES_LE_COMPTE = [
  { reponses: ['application-oui', 'meme-numero-oui'], fenetre: 'garde' as const, destination: undefined },
  ...SUITE.map((x) => ({ ...x, destination: x.destination, reponses: ['application-oui', 'meme-numero-non', ...x.reponses] })),
  ...SUITE.map((x) => ({ ...x, destination: x.destination, reponses: ['application-non', ...x.reponses] })),
];
const CHEMINS = ['compte-oui', 'compte-non', 'compte-nsp'].flatMap((compte) => APRES_LE_COMPTE.map((x) => ({ ...x, reponses: [compte, ...x.reponses] })));

/** Répond jusqu'à la fenêtre de Meta, et rend ce que la page a montré en chemin. `parti` : l'onglet lui-même part chez Meta. */
async function suivre(page: Page, reponses: readonly string[], conseil = '', parti = false): Promise<string[]> {
  const vus: string[] = [];
  for (const r of reponses) {
    const question = page.getByTestId(`question-${r.slice(0, r.lastIndexOf('-'))}`);
    await expect(question).toBeVisible();
    vus.push(await question.innerText());
    await page.getByTestId(`question-${r}`).click();
  }
  const bouton = page.getByTestId('ouvrir-fenetre-meta').or(page.getByTestId('ouvrir-fenetre-coexistence'));
  await expect(bouton.or(page.getByTestId('obtenir-numero'))).toBeVisible();
  // Le conseil du téléphone paraît un instant après le bouton : lire la page sans l'attendre rougissait au hasard.
  if (conseil !== '') await expect(page.locator('main')).toContainText(conseil);
  vus.push(await page.locator('main').innerText());
  if (await page.getByTestId('obtenir-numero').isVisible()) {
    await page.getByTestId('obtenir-numero').click();
    await expect(page.getByTestId('numero-fourni')).toHaveText(NUMERO);
    vus.push(await page.locator('main').innerText());
  }
  await expect(bouton).toBeEnabled();
  await bouton.click();
  if (parti) await expect(page).toHaveURL(/facebook\.com\/v25\.0\/dialog\/oauth/);
  else await expect.poll(async () => (await demandes(page)).length).toBe(1);
  return vus;
}

for (const c of CHEMINS) {
  test(`🔴 ${c.reponses.join(' > ')} : la fenêtre « ${c.fenetre} », la même par le lien et dans la console`, async ({ page, context }) => {
    const console_ = await context.newPage();
    const vus: string[][] = [];
    for (const [adresse, p] of [['/brancher', page], ['/connecter-whatsapp', console_]] as const) {
      const s = await ouvrir(p, adresse);
      vus.push(await suivre(p, c.reponses));
      expect(await demandes(p), adresse).toEqual([FENETRES[c.fenetre]]);
      // La voie d'un numéro fourni est retenue par le serveur, sans quoi le code de l'application resterait caché.
      expect(s.destinations, adresse).toEqual(c.destination ? [{ destination: c.destination }] : []);
    }
    // Les mêmes questions, aux mêmes mots.
    expect(vus[0]!.slice(0, c.reponses.length)).toEqual(vus[1]!.slice(0, c.reponses.length));
    expect(vus[0]!.join('\n')).not.toContain('Claude');
  });
}

test('la table couvre l’arbre entier : 39 chemins, tous différents', () => {
  expect(new Set(CHEMINS.map((c) => c.reponses.join('>'))).size).toBe(39);
});

test.describe('sur un téléphone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  for (const c of CHEMINS.slice(0, APRES_LE_COMPTE.length)) {
    const garde = c.fenetre === 'garde';
    test(`🔴 ${c.reponses.join(' > ')} : ${garde ? 'l’onglet part chez Meta' : 'la fenêtre de Meta'}, la même demande par le lien et dans la console`, async ({ page, context }) => {
      const console_ = await context.newPage();
      for (const [adresse, p] of [['/brancher', page], ['/connecter-whatsapp', console_]] as const) {
        const departs: string[] = [];
        await p.route('https://www.facebook.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Chez Meta</h1>' }));
        await ouvrir(p, adresse);
        await p.route('**/api/backend/tenants/*/embedded-signup/lien**', (route) => {
          departs.push(new URL(route.request().url()).search);
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ url: 'https://www.facebook.com/v25.0/dialog/oauth?state=e2e' }) });
        });
        const vus = (await suivre(p, c.reponses, garde && c.destination === undefined ? 'Avant de partir chez Meta : 4 étapes à retenir' : '', garde)).join('\n');
        expect(departs, adresse).toEqual(garde ? ['?coexistence=1'] : []);
        if (!garde) expect(await demandes(p), adresse).toEqual([FENETRES.api]);
        expect(vus, adresse).not.toMatch(/Claude|depuis un ordinateur/);
      }
    });
  }

  /** Le départ a raté dans cet onglet : la fenêtre de Meta y sert de nouveau, et le conseil de l'ordinateur avec elle. */
  const departRate = (page: Page) => page.addInitScript(() => { window.sessionStorage.setItem('mm.redirection.coupee', '1'); });

  for (const [ia, dit] of [['Muse', 'Demandez à Muse, depuis votre ordinateur, un nouveau lien'], [undefined, 'Demandez à votre IA, depuis votre ordinateur']] as const) {
    test(`un départ raté : le conseil de l’ordinateur, ${ia ?? 'sans nom'}`, async ({ page }) => {
      await departRate(page);
      await ouvrir(page, '/brancher', {}, { mode: 'coexistence', ...(ia ? { ia } : {}) });
      await expect(page.getByTestId('conseil-ordinateur')).toContainText(dit);
      await expect(page.getByTestId('copier-adresse-page')).toHaveCount(0);
      await page.getByTestId('ouvrir-fenetre-coexistence').click();
      await expect.poll(() => demandes(page)).toEqual([FENETRES.garde]);
    });
  }
});

test.describe('la ligne de crédit déjà payée', () => {
  const PAYEE = { config: { solutionId: 'sol-e2e' } };

  test('🔴 la seule question de la console pour cette ligne, sans réponse d’avance ; le mien passe par la solution', async ({ page }) => {
    const s = await ouvrir(page, '/brancher', PAYEE);
    await expect(page.getByTestId('ligne-numero')).toContainText('Votre numéro, ou le nôtre ?');
    await expect(page.getByTestId('question-compte')).toHaveCount(0);
    for (const r of ['mien', 'notre']) await expect(page.getByTestId(`ligne-numero-${r}`)).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('prerequis-meta')).toHaveCount(0);
    await page.getByTestId('ligne-numero-mien').click();
    await expect(page.getByTestId('ligne-numero-application')).toContainText('vous leur répondrez là (la console ou votre IA). Pour garder l’application, Meta se règle par carte : ce choix se fait dans la console, page Connecter WhatsApp.');
    // Ni la carte de la question du paiement, ni un numéro de chez nous : cette page ne les propose pas là.
    await expect(page.getByTestId('ligne-numero-application')).not.toContainText('un numéro de chez nous');
    await page.getByTestId('carte-credit-wa-connecter-ligne').click();
    await expect.poll(() => demandes(page)).toEqual([FENETRES.ligne]);
    // La fenêtre ouverte, l'autre réponse ne démonte pas la connexion en cours.
    await expect(page.getByTestId('ligne-numero-notre')).toBeDisabled();
    expect(s.destinations).toEqual([]);
    await expect(page.locator('main')).not.toContainText('Claude');
  });

  test('🔴 le nôtre passe aussi par la solution, et sa voie est retenue', async ({ page }) => {
    const s = await ouvrir(page, '/brancher', PAYEE);
    await page.getByTestId('ligne-numero-notre').click();
    await page.getByTestId('obtenir-numero').click();
    await page.getByTestId('ouvrir-fenetre-meta').click();
    await expect.poll(() => demandes(page)).toEqual([FENETRES.ligne]);
    expect(s.destinations).toEqual([{ destination: 'api' }]);
  });

  test('🔴 un choix et des réponses gardés d’avant le paiement sont oubliés', async ({ page }) => {
    await page.addInitScript((cle) => {
      if (sessionStorage.getItem('e2e.pose')) return;
      sessionStorage.setItem('e2e.pose', '1');
      sessionStorage.setItem(cle, JSON.stringify({
        v: 2, carte: true, ligne: null, choix: 'apporte',
        reponses: [{ question: 'compte', reponse: 'oui' }, { question: 'application', reponse: 'non' }, { question: 'deploiement', reponse: 'api' }],
      }));
    }, `mba.tunnel-numero.${ESPACE_LIEN}`);
    await ouvrir(page, '/brancher', PAYEE);
    await expect(page.getByTestId('ligne-numero')).toBeVisible();
    await expect(page.getByTestId('ouvrir-fenetre-meta')).toHaveCount(0);
    await expect(page.getByTestId('question-compte')).toHaveCount(0);
    expect(JSON.parse((await page.evaluate((cle) => sessionStorage.getItem(cle), `mba.tunnel-numero.${ESPACE_LIEN}`))!)).toMatchObject({ choix: null, reponses: [] });
    // La réponse à CETTE question, elle, survit au rechargement.
    await page.getByTestId('ligne-numero-mien').click();
    await page.reload();
    await expect(page.getByTestId('ligne-numero-mien')).toHaveAttribute('aria-pressed', 'true');
  });

  test('🔴 rien avant d’avoir lu la configuration : ni l’arbre général, ni la question de la ligne', async ({ page }) => {
    let lire = () => {};
    await ouvrir(page, '/brancher', { ...PAYEE, configAttend: new Promise<void>((r) => { lire = r; }) });
    // Le lien est accepté (l'état lu), la configuration pas encore.
    await expect(page.locator('main')).toContainText('ouverte par Muse');
    await expect(page.locator('[data-testid^="question-"], [data-testid^="ligne-numero"], [data-testid="connexion-sans-carte"]')).toHaveCount(0);
    lire();
    await expect(page.getByTestId('ligne-numero')).toBeVisible();
  });

  test('🔴 sans vente : pas de question, son numéro par la ligne tout de suite', async ({ page }) => {
    await ouvrir(page, '/brancher', PAYEE, { ia: 'ChatGPT', sansVente: true });
    await expect(page.getByTestId('ligne-numero-mien-suite')).toBeVisible();
    await expect(page.getByTestId('ligne-numero')).toHaveCount(0);
    await page.getByTestId('carte-credit-wa-connecter-ligne').click();
    await expect.poll(() => demandes(page)).toEqual([FENETRES.ligne]);
  });

  test('un numéro déjà attribué reprend sans reposer la question, par la solution même s’il allait dans l’application', async ({ page }) => {
    await ouvrir(page, '/brancher', { ...PAYEE, numero: NUMERO, destination: 'application' });
    await expect(page.getByTestId('numero-fourni')).toHaveText(NUMERO);
    await page.getByTestId('ouvrir-fenetre-meta').click();
    await expect.poll(() => demandes(page)).toEqual([FENETRES.ligne]);
  });
});

test.describe('un numéro déjà attribué, rouvert ailleurs', () => {
  for (const adresse of PAGES) {
    test(`🔴 ${adresse}, navigateur neuf : destiné à l’application, il s’ouvre par la fenêtre qui la garde`, async ({ page }) => {
      await ouvrir(page, adresse, { numero: NUMERO, destination: 'application' });
      await expect(page.getByTestId('numero-fourni')).toHaveText(NUMERO);
      await expect(page.getByTestId('question-compte')).toHaveCount(0);
      await page.getByTestId('ouvrir-fenetre-coexistence').click();
      await expect.poll(() => demandes(page)).toEqual([FENETRES.garde]);
    });

    test(`🔴 ${adresse} : destiné à l’API, la mémoire d’un ancien choix ne l’envoie pas dans l’application`, async ({ page }) => {
      await page.addInitScript((espaces) => { for (const e of espaces) localStorage.setItem(`mba.numero-variante.${e}`, 'fourni_application'); }, [ESPACE_LIEN, 't-e2e']);
      await ouvrir(page, adresse, { numero: NUMERO, destination: 'api' });
      await page.getByTestId('ouvrir-fenetre-meta').click();
      await expect.poll(() => demandes(page)).toEqual([FENETRES.api]);
    });

    test(`🔴 ${adresse}, retour de Stripe avant le numéro : la voie retenue par le serveur, pas celle du navigateur`, async ({ page }) => {
      await ouvrir(page, adresse, { abonnement: null, destination: 'application' }, { ia: 'Muse' }, '?abonnement=recu');
      await expect(page.getByTestId('etapes-a-venir')).toContainText('Vous l’ajoutez dans l’application');
    });
  }
});

test('🔴 sans vente : la question du numéro fourni ne se pose pas, ni par l’API ni par l’application', async ({ page }) => {
  await ouvrir(page, '/brancher', {}, { ia: 'ChatGPT', sansVente: true });
  await page.getByTestId('question-compte-oui').click();
  await page.getByTestId('question-application-non').click();
  await page.getByTestId('question-deploiement-api').click();
  await expect(page.getByTestId('question-sert')).toBeVisible();
  await expect(page.getByTestId('question-numero')).toHaveCount(0);
  await page.getByTestId('question-deploiement-application').click();
  await expect(page.getByTestId('issue-installer')).toBeVisible();
  await expect(page.getByTestId('question-fournir')).toHaveCount(0);
});

test('🔴 un lien d’avant, avec son mode : son étape, sans question, et la route neuve n’est jamais appelée', async ({ page }) => {
  const s = await ouvrir(page, '/brancher', {}, { mode: 'fourni' });
  await expect(page.getByTestId('choix-fourni-ouvert')).toBeVisible();
  await expect(page.getByTestId('question-compte')).toHaveCount(0);
  await page.getByTestId('obtenir-numero').click();
  await page.getByTestId('ouvrir-fenetre-meta').click();
  await expect.poll(() => demandes(page)).toEqual([FENETRES.api]);
  expect(s.destinations).toEqual([]);
});

test.describe('le nom de l’IA', () => {
  for (const [ia, dit] of [['Muse', 'Muse'], ['通义千问', '通义千问'], [undefined, 'votre IA'], ['exemple.com', 'votre IA']] as const) {
    test(`🔴 ${ia ?? 'aucun nom'} : ouverte par ${dit}, puis « connecté » sans mode, puis où retourner`, async ({ page }) => {
      const s = await ouvrir(page, '/brancher', {}, { ia });
      await expect(page.locator('main')).toContainText(`ouverte par ${dit}.`);
      s.connecte = { chiffres: '441235619343', aActiver: true };
      await expect(page.getByTestId('brancher-a-activer')).toContainText(ia === dit ? `${dit} vous dira comment la terminer` : 'Votre IA vous dira comment la terminer', { timeout: 10_000 });
      s.connecte = { chiffres: '441235619343', aActiver: false };
      await expect(page.getByTestId('brancher-connecte')).toContainText(ia === dit ? `retournez dans ${dit}.` : 'retournez voir votre IA.', { timeout: 10_000 });
    });
  }

  test('🔴 un lien que le serveur refuse n’affiche JAMAIS le nom qu’il porte, avant comme après le refus', async ({ page }) => {
    let repondre = () => {};
    const s = await ouvrir(page, '/brancher', { etatAttend: new Promise<void>((r) => { repondre = r; }) }, { ia: 'Support Officiel' });
    await expect(page.locator('main')).toContainText('ouverte par votre IA.');
    await expect(page.locator('main')).not.toContainText('Support Officiel');
    repondre();
    await expect(page.locator('main')).toContainText('ouverte par Support Officiel.');
    s.refuse = true;
    await expect(page.getByTestId('brancher-sans-lien')).toHaveText('Ce lien a expiré ou ne vaut plus. Redemandez-en un à votre IA : elle vous en donnera un nouveau.', { timeout: 10_000 });
    await expect(page.locator('main')).not.toContainText('Support Officiel');
  });

  test('🔴 un lien fabriqué, refusé dès la première lecture : son nom n’est écrit à aucun moment', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __vu: boolean };
      w.__vu = false;
      new MutationObserver(() => { if (document.body?.innerText.includes('Support Officiel')) w.__vu = true; }).observe(document, { childList: true, subtree: true, characterData: true });
    });
    await ouvrir(page, '/brancher', { refuse: true }, { ia: 'Support Officiel' });
    await expect(page.getByTestId('brancher-sans-lien')).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __vu: boolean }).__vu)).toBe(false);
  });

  for (const [ia, qui] of [['Muse', 'Muse'], [undefined, 'votre IA']] as const) {
    test(`le numéro rendu : « demandez à ${qui} de le résilier »`, async ({ page }) => {
      await ouvrir(page, '/brancher', { numero: NUMERO, destination: 'api' }, { ia });
      await page.getByTestId('abandonner-numero').click();
      await page.getByTestId('question-compte-oui').click();
      await page.getByTestId('question-application-non').click();
      await page.getByTestId('question-deploiement-api').click();
      await page.getByTestId('question-numero-oui').click();
      await expect(page.getByTestId('numero-rendu')).toContainText(`demandez à ${qui} de le résilier`);
    });
  }
});

test('🔴 une coexistence coupée par Meta n’est pas « connectée » : le lien ouvre la fenêtre qui la refait', async ({ page }) => {
  await ouvrir(page, '/brancher', { connecte: { chiffres: '441235619343', aActiver: false, coexistence: true, coupee: true } }, { mode: 'coexistence' });
  await expect(page.locator('main')).toContainText('ouverte par votre IA.');
  await page.getByTestId('ouvrir-fenetre-coexistence').click();
  await expect.poll(() => demandes(page)).toEqual([FENETRES.garde]);
  await expect(page.getByTestId('brancher-connecte')).toHaveCount(0);
});

for (const adresse of PAGES) {
  for (const numeroAide of [NUMERO_AIDE, null]) {
    test(`🔴 ${adresse}, « Reprendre la connexion » ${numeroAide ? 'porte notre numéro WhatsApp' : 'sans numéro d’aide : rien de plus'}`, async ({ page }) => {
      await ouvrir(page, adresse, { meta: META_CONTACT_PERDU, config: { numeroAide } });
      await page.getByTestId('question-compte-oui').click();
      await page.getByTestId('question-application-oui').click();
      await page.getByTestId('question-meme-numero-oui').click();
      await page.getByTestId('ouvrir-fenetre-coexistence').click();
      await expect(page.getByTestId('contact-perdu')).toBeVisible({ timeout: 10_000 });
      const aide = page.getByTestId('contact-perdu').getByTestId('contact-perdu-aide');
      if (numeroAide) await expect(aide.getByRole('link', { name: numeroAide })).toHaveAttribute('href', /^https:\/\/wa\.me\/33612345678\?text=/);
      else await expect(aide).toHaveCount(0);
    });
  }
}
