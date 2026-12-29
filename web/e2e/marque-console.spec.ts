import { test, expect, type Page } from './aide/test';
import { FONCTIONS_OFFRE, lireVueOffre } from '../lib/offre';

/**
 * LA CONSOLE SOUS L'ADRESSE D'UNE AGENCE (marque blanche, lot 2). `*.localhost` mène à cette machine dans Chromium : la page est
 * vraiment servie sous un autre nom, et c'est le build qui choisit l'API, la politique de sécurité et les redirections.
 * ⚠️ Seulement avec la topologie `vercel`, dont le build porte `NEXT_PUBLIC_DOMAINE_AGENCES` (`playwright.config.ts`).
 */
test.skip(process.env.E2E_TOPOLOGIE !== 'vercel', 'le build de cette topologie n’a pas de domaine d’agence');

const PAUL = 'http://paul.agences.localhost:3000';
const API = 'https://api.agences.localhost';
const MARQUE = { nom: 'Agence Paul', couleur: '#8a1c5b', emailSupport: 'aide@paul.test', logo: null };
const NOTRE_NOM = /messaging ?me/i;
/** Les pages que `next.config.mjs` ferme sous l'adresse d'une agence : un lien vers elles ramènerait à l'accueil. */
const FERMEES = /^\/(ops|signup|demarrer|paiement-recu|tuto-|llms|developers\/(api|mcp))/;
const LIMITES = {
  utilisateurs: 5, admins: 5, contacts: 10000, envoisModelesMois: null, automations: null, suppressionsJour: null, adressesWebhook: 5,
  journalWebhooksJours: 30, conservationJours: 365, badge: false, numeroInclus: false,
};
// Tout ouvert : un écran fermé par l'offre ne montrerait rien, donc ne prouverait rien.
const LIGNE = { fonctions: [...FONCTIONS_OFFRE], limites: LIMITES };
const offre = (agence: unknown, free = false) => ({
  offre: free ? 'free' : 'pro', agence, ...LIGNE, ...(free ? { fonctions: [] } : {}), usage: { envoisModelesMois: 3, contacts: 10, automations: 1, membres: 1 },
  grille: { free: LIGNE, solo: LIGNE, pro: LIGNE, entreprise: LIGNE }, upgradeUrl: 'https://console.e2e.test/offre',
});

/**
 * Ce que l'API rend à ces pages, avec du contenu : `{}` à la place d'une liste fait planter la page, et une page plantée ne montre ni
 * notre nom ni un prix, donc l'essai la croyait juste.
 */
const LE = '2026-12-01T09:00:00.000Z';
const REPONSES: Readonly<Record<string, unknown>> = {
  '/campaigns': { campaigns: [{ id: 'c1', name: 'Soldes d’hiver', category: 'marketing', status: 'completed', phoneNumberId: 'pn-1', templateName: 'soldes', templateLanguage: 'fr', workflowName: null, webhookId: null, webhookName: null, createdAt: LE, scheduledAt: null, archivedAt: null, counts: { total: 12, pending: 0, sent: 12, delivered: 11, read: 8, failed: 1, skipped: 0 } }] },
  '/campaign-drafts': { drafts: [] },
  '/stats/templates': { templates: [] },
  '/stats/cost/campaigns': { campaigns: [] },
  '/templates': { templates: [{ id: 'm1', name: 'soldes', status: 'APPROVED', category: 'MARKETING', language: 'fr', body: 'Bonjour, les soldes commencent.', headerFormat: null }] },
  '/dossiers': { dossiers: [], rangement: {} },
  '/automations': { automations: [{ id: 'a1', name: 'Mot-clé promo', enabled: true, triggerKind: 'keyword', triggerConfig: { keywords: ['promo'], match: 'contains' }, conditionGroup: null, workflowId: 'w1', startNodeId: null, cooldownSeconds: null }] },
  '/automations/actions-agent': { actions: [] },
  '/workflows': { workflows: [{ id: 'w1', name: 'Bienvenue', status: 'published', updatedAt: LE }] },
  '/user-fields': { fields: [] },
  '/champs-fiche': { champs: [] },
  '/tags': { tags: [] },
  '/agents': { agents: [{ id: 'ag1', label: 'Agent boutique', status: 'active', sorties: [], modele: 'zai/glm-4.7-flash' }] },
  '/agents/modeles': { parDefaut: 'zai/glm-4.7-flash', modeles: [] },
  '/users': { users: [{ id: 'u1', email: 'marie@e2e.test', name: 'Marie', role: 'admin', disabled: false, pending: false, createdAt: LE, lastLoginAt: LE }, { id: 'u2', email: 'paul@paul.test', name: 'Paul', role: 'admin', disabled: false, pending: false, agence: true, createdAt: LE, lastLoginAt: LE }] },
  '/groupes': { groupes: [] },
  '/nom': { nom: 'Boutique de Marie' },
  '/second-facteur': { exigePourLesAdmins: false },
  '/api-keys': { keys: [{ id: 'k1', name: 'Mon site', scopes: ['contacts:write', 'sends:create'], createdAt: LE, lastUsedAt: null, revokedAt: null }] },
  '/oauth/autorisations': { autorisations: [] },
  '/evenements/adresses': { adresses: [{ id: 'e1', url: 'https://marie.test/webhook', description: 'Mon site', types: ['message.received'], active: true, creeLe: LE, ancienSecretJusqua: null, derniereLivraisonLe: LE, enReessai: 0, echecs: 0 }], limite: 5, types: ['message.received', 'contact.opted_out'], typesParDefaut: ['message.received'], chiffrementPret: true },
  '/connexion-numero': { etat: { fourni: null, code: null, connecte: null, abonnement: null }, empreinte: '0123456789abcdef' },
};

async function api(page: Page, base: string, o: { marque?: unknown; agence?: unknown; free?: boolean } = {}) {
  const demandes: string[] = [];
  await page.route(`${base}/**`, async (route) => {
    const chemin = new URL(route.request().url()).pathname.replace('/api/backend', '');
    demandes.push(chemin);
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': '*' }, body: JSON.stringify(b) });
    if (chemin === '/marque') return json({ marque: o.marque ?? null });
    if (chemin.endsWith('/offre')) return json(offre(o.agence ?? null, o.free));
    return json(REPONSES[chemin.replace(/^\/tenants\/[^/]+/, '')] ?? {});
  });
  return demandes;
}
const session = (page: Page, tenantId = 't-marie') => page.addInitScript((t) => window.localStorage.setItem('mba.session', JSON.stringify({ token: 'j', email: 'marie@e2e.test', role: 'admin', tenantId: t })), tenantId);
const accent = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--brand-600').trim());

test('l’offre factice est lisible par la console, sinon tout ce qui suit jugerait des écrans vides', () => {
  expect(lireVueOffre(offre({ role: 'marchand', nom: 'Agence Paul', marque: MARQUE }))?.agence?.role).toBe('marchand');
});

test('🔴 la connexion : la marque de l’agence, ni la nôtre, ni Google, ni inscription ; la page appelle l’API neutre', async ({ page }) => {
  const demandes = await api(page, API, { marque: MARQUE });
  const reponse = await page.goto(`${PAUL}/login`);
  expect(await reponse!.text()).not.toMatch(/Messaging Me/);
  await expect(page.getByRole('heading', { level: 1 }).getByRole('img', { name: 'Agence Paul' })).toBeVisible();
  await expect(page).toHaveTitle('Agence Paul');
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
  await expect(page.getByText('Créer un espace')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(NOTRE_NOM);
  expect(demandes).toEqual(['/marque']);
  expect(await accent(page)).toBe('138 28 91');
});

test('🔴 sans marque validée, la page est neutre, jamais la nôtre', async ({ page }) => {
  await api(page, API);
  await page.goto(`${PAUL}/login`);
  await expect(page.getByRole('heading', { level: 1 }).getByRole('img', { name: 'Console' })).toBeVisible();
  await expect(page).toHaveTitle('Console');
  await expect(page.locator('body')).not.toContainText(NOTRE_NOM);
  expect(await accent(page)).toBe('0 102 170');
});

const CONSOLE = ['/accueil', '/inbox', '/contacts', '/campaigns', '/templates', '/automations', '/agents', '/integrations', '/widgets', '/offre', '/admin', '/compte', '/support', '/securite', '/connecter-whatsapp', '/webhooks', '/developers/keys', '/developers/evenements'];
/** Ce que la formule Free garde de la console, et un écran qu'elle ferme : la plupart des clients d'une agence y commencent. */
const FREE = ['/accueil', '/contacts', '/offre', '/compte', '/support', '/developers/keys', '/developers/evenements'];
for (const [chemin, free] of [...CONSOLE.map((c) => [c, false] as const), ...FREE.map((c) => [c, true] as const)]) {
  test(`🔴 ${chemin}${free ? ', en formule Free' : ''} : un marchand n’y lit jamais notre nom, ni n’y suit un lien vers nos sites`, async ({ page }) => {
    // Une page qui plante est vide : elle passerait tout ce qui suit sans rien prouver.
    const erreurs: string[] = [];
    page.on('pageerror', (e) => erreurs.push(e.message));
    await session(page);
    const demandes = await api(page, API, { marque: MARQUE, agence: { role: 'marchand', nom: 'Agence Paul', marque: MARQUE }, free });
    await page.goto(`${PAUL}${chemin}`);
    await expect(page.getByRole('img', { name: 'Agence Paul' }).first()).toBeAttached();
    await page.waitForLoadState('networkidle');
    // Les appels portant la session ont abouti : sans eux, l'écran serait vide et ne prouverait rien.
    expect(demandes.some((d) => d.endsWith('/offre'))).toBe(true);
    expect(new URL(page.url()).pathname.startsWith(chemin), page.url()).toBe(true);
    expect(await page.locator('body').innerText()).not.toMatch(NOTRE_NOM);
    // Ce qui se voit sans être un texte : exemples grisés, infobulles, images ; et où mènent les liens.
    const vus = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.checkVisibility()).map((e) => ({
      attributs: ['placeholder', 'title', 'aria-label', 'alt', 'src', 'poster'].map((a) => e.getAttribute(a) ?? '').join(' '),
      lien: e instanceof HTMLAnchorElement ? e.getAttribute('href') ?? '' : '',
    })));
    expect(vus.filter((v) => NOTRE_NOM.test(`${v.attributs} ${v.lien}`))).toEqual([]);
    expect(vus.map((v) => v.lien).filter((l) => FERMEES.test(l))).toEqual([]);
    // Ni aucun de nos prix : c'est son agence qui lui vend, même quand un état ne se lit pas (`{}` ici).
    expect(await page.locator('body').innerText()).not.toMatch(/\d\s*€/);
    await expect(page).toHaveTitle('Agence Paul');
    expect(erreurs).toEqual([]);
  });
}

test('🔴 « Utiliser avec Claude / ChatGPT » : l’adresse neutre, et aucune commande à notre nom', async ({ page }) => {
  await session(page);
  await api(page, API, { marque: MARQUE, agence: { role: 'marchand', nom: 'Agence Paul', marque: MARQUE } });
  await page.goto(`${PAUL}/contacts`);
  await page.getByTestId('utiliser-avec-ia').click();
  const fenetre = page.getByTestId('fenetre-utiliser-avec-ia');
  await expect(fenetre.getByTestId('ia-adresse-claude')).toHaveText(`${API}/mcp`);
  expect(await fenetre.innerText()).not.toMatch(NOTRE_NOM);
  await fenetre.getByRole('tab', { name: 'ChatGPT' }).click();
  await expect(fenetre.getByTestId('ia-adresse-chatgpt')).toHaveText(`${API}/mcp`);
  expect(await fenetre.innerText()).not.toMatch(NOTRE_NOM);
  // Notre guide illustré est sur notre site : l'adresse d'un lien ne se voit pas dans le texte, elle se vérifie à part.
  await expect(fenetre.getByTestId('ia-guide-chatgpt')).toHaveCount(0);
  await fenetre.getByRole('tab', { name: 'Claude Code' }).click();
  await expect(fenetre.getByTestId('ia-onglet-claude-code')).toContainText(`claude mcp add --transport http console ${API}/mcp`);
  expect(await fenetre.innerText()).not.toMatch(NOTRE_NOM);
  // Le quatrième onglet (plan 2026-12-25, lot 4) donne la même adresse neutre.
  await fenetre.getByRole('tab', { name: 'Une autre IA' }).click();
  await expect(fenetre.getByTestId('ia-adresse-autre')).toHaveText(`${API}/mcp`);
  expect(await fenetre.innerText()).not.toMatch(NOTRE_NOM);
  await expect(fenetre.getByRole('link')).toHaveCount(0);
});

test('🔴 l’accueil d’un marchand en formule Free : les quatre onglets, à l’adresse neutre, sans notre plugin ni notre clé', async ({ page }) => {
  await session(page);
  await api(page, API, { marque: MARQUE, agence: { role: 'marchand', nom: 'Agence Paul', marque: MARQUE }, free: true });
  await page.goto(`${PAUL}/accueil`);
  const accueil = page.getByTestId('accueil-free');
  await expect(accueil.getByTestId('ia-adresse-claude')).toHaveText(`${API}/mcp`);
  for (const onglet of ['Claude', 'ChatGPT', 'Claude Code', 'Une autre IA']) {
    await accueil.getByRole('tab', { name: onglet, exact: true }).click();
    await expect(accueil).toContainText(`${API}/mcp`);
    expect(await accueil.innerText(), onglet).not.toMatch(NOTRE_NOM);
  }
});

test.describe('au téléphone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('🔴 connecter WhatsApp : ni notre film, ni la capture de notre compte Meta', async ({ page }) => {
    await session(page);
    await api(page, API, { marque: MARQUE, agence: { role: 'marchand', nom: 'Agence Paul', marque: MARQUE } });
    await page.goto(`${PAUL}/connecter-whatsapp`);
    await page.getByTestId('compte-meta-quoi').click();
    const fenetre = page.getByTestId('fenetre-compte-meta');
    await expect(fenetre.getByRole('listitem').first()).toBeVisible();
    await expect(fenetre.getByRole('img')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByTestId('question-compte-oui').click();
    await page.getByTestId('question-application-oui').click();
    await page.getByTestId('question-meme-numero-oui').click();
    const encart = page.getByTestId('preparation-code-acces');
    await expect(encart.getByRole('listitem')).toHaveCount(4);
    await expect(encart).toContainText('Vous reviendrez alors ici, et votre numéro sera connecté.');
    await expect(encart).not.toContainText('Messaging Me');
    await expect(page.getByTestId('voir-film-connexion')).toHaveCount(0);
  });
});

test('🔴 sur un ordinateur, la suite du code QR ne nous nomme pas non plus chez le client d’une agence', async ({ page }) => {
  await session(page);
  await api(page, API, { marque: MARQUE, agence: { role: 'marchand', nom: 'Agence Paul', marque: MARQUE } });
  await page.goto(`${PAUL}/connecter-whatsapp`);
  for (const q of ['question-compte-oui', 'question-application-oui', 'question-meme-numero-oui']) await page.getByTestId(q).click();
  await expect(page.getByTestId('coexistence-apres-le-code')).toHaveText('Après le code QR, WhatsApp vous dira de finir ailleurs. Revenez d’abord sur la fenêtre de Meta et allez jusqu’au bout : votre numéro s’affichera ensuite ici, connecté.');
});

test('🔴 ce que l’agence a réglé en plus : la phrase de la connexion, le menu à sa couleur, et « Aide » vers sa page', async ({ page }) => {
  const plus = { ...MARQUE, accueil: 'Bienvenue chez Paul', menuFonce: true, lienAide: 'https://paul.test/aide' };
  await api(page, API, { marque: plus, agence: { role: 'marchand', nom: 'Agence Paul', marque: plus } });
  await page.goto(`${PAUL}/login`);
  await expect(page.getByTestId('accueil-agence')).toHaveText('Bienvenue chez Paul');
  await session(page);
  await page.goto(`${PAUL}/contacts`);
  // La 900 de sa couleur, sous une ligne claire.
  await expect(page.locator('aside.menu-marque')).toHaveCSS('background-color', 'rgb(44, 9, 29)');
  await expect(page.locator('aside.menu-marque a').first()).toHaveCSS('color', /rgb\((2[0-9]{2}), (2[0-9]{2}|19\d), (2[0-9]{2})\)/);
  await page.getByTestId('menu-aide').click();
  await expect(page.getByTestId('aide-guide')).toHaveAttribute('href', 'https://paul.test/aide');
});

for (const [forme, largeur, attendu] of [['carré', 40, true], ['large, qui porte déjà le nom', 200, false]] as const) {
  test(`l’en-tête de la console : à côté d’un logo ${forme}, le nom de l’agence ${attendu ? 's’écrit' : 'ne se répète pas'}`, async ({ page }) => {
    const avecLogo = { ...MARQUE, logo: '/marque/logo/paul.png' };
    await api(page, API, { marque: avecLogo, agence: { role: 'marchand', nom: 'Agence Paul', marque: avecLogo } });
    await page.route(`${API}/marque/logo/**`, (route) => route.fulfill({
      status: 200, contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*' },
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${largeur}" height="40"><rect width="${largeur}" height="40" fill="#8a1c5b"/></svg>`,
    }));
    await session(page);
    await page.goto(`${PAUL}/contacts`);
    const logo = page.locator('header img[alt="Agence Paul"]:visible');
    await expect(logo).toHaveJSProperty('complete', true);
    await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(largeur);
    await expect(page.getByTestId('nom-agence')).toHaveCount(attendu ? 1 : 0);
    if (attendu) await expect(page.getByTestId('nom-agence')).toHaveText('Agence Paul');
  });
}

test('🔴 le domaine propre d’une agence ne sert aucune page : tout y renvoie à l’adresse neutre, chemin et question gardés', async ({ request }) => {
  const aller = async (chemin: string, host: string) => {
    const r = await request.get(`http://127.0.0.1:3000${chemin}`, { headers: { host }, maxRedirects: 0 });
    // Relue comme une adresse : Next rend la racine sans sa barre finale.
    const vers = r.headers().location;
    return [r.status(), vers === undefined ? undefined : new URL(vers, 'http://ici.test').href];
  };
  for (const chemin of ['/', '/login', '/inbox', '/signup', '/ops', '/brancher', '/mesure.html', '/icon.svg', '/api/backend/health']) {
    expect(await aller(chemin, 'app.paul.fr'), chemin).toEqual([307, `https://connexion.agences.localhost${chemin}`]);
  }
  expect(await aller('/offre?tab=credit', 'app.paul.fr')).toEqual([307, 'https://connexion.agences.localhost/offre?tab=credit']);
  // Ni le domaine nu, ni un nom qui ne fait que ressembler au nôtre ou à celui des agences.
  for (const host of ['agences.localhost', 'a.paul.agences.localhost', 'console.messagingme.app.hostile.test']) expect((await aller('/login', host))[0], host).toBe(307);
  for (const host of ['paul.agences.localhost', 'connexion.agences.localhost', 'console.messagingme.app', 'x.vercel.app']) expect((await aller('/login', host))[0], host).toBe(200);
});

test('🔴 nos propres pages ne s’ouvrent pas sous l’adresse d’une agence', async ({ request }) => {
  for (const chemin of ['/ops', '/signup', '/demarrer', '/developers/api/quickstart', '/developers/mcp', '/tuto-hubspot', '/llms.txt']) {
    const r = await request.get(`http://127.0.0.1:3000${chemin}`, { headers: { host: 'paul.agences.localhost' }, maxRedirects: 0 });
    expect([r.status(), r.headers().location], chemin).toEqual([307, '/accueil']);
  }
  // Et chez nous, rien ne bouge.
  for (const host of ['console.messagingme.app', '127.0.0.1:3000']) expect((await request.get('http://127.0.0.1:3000/signup', { headers: { host }, maxRedirects: 0 })).status(), host).toBe(200);
  expect((await request.get('http://127.0.0.1:3000/icon.svg', { headers: { host: 'paul.agences.localhost' }, maxRedirects: 0 })).headers().location).toBe('/icone-neutre.svg');
});

test('🔴 par notre adresse, un marchand voit la marque de son agence, et un client direct garde la nôtre', async ({ page }) => {
  await session(page);
  await api(page, 'http://127.0.0.1:3000/api/backend', { agence: { role: 'marchand', nom: 'Agence Paul', marque: MARQUE } });
  await page.goto('/contacts');
  await expect(page.getByRole('img', { name: 'Agence Paul' }).first()).toBeVisible();
  await expect(page).toHaveTitle('Agence Paul');
  // L'adresse qu'il copie chez Klaviyo est la neutre, même entré par notre console.
  await page.goto('/automations/klaviyo');
  await expect(page.getByTestId('klaviyo-adresse')).toHaveText(`${API}/v1/sends`);
  await page.unroute('http://127.0.0.1:3000/api/backend/**');
  await api(page, 'http://127.0.0.1:3000/api/backend');
  await page.goto('/contacts');
  await expect(page.getByRole('img', { name: 'Messaging Me' }).first()).toBeVisible();
  await expect(page).toHaveTitle('Messaging Me');
  expect(await accent(page)).toBe('0 102 170');
});

/** L'offre de l'espace, retenue jusqu'à l'appel rendu : ce qu'une page montre AVANT de savoir à qui est l'espace. */
async function retenirLOffre(page: Page): Promise<() => void> {
  let rendre = (): void => {};
  const attente = new Promise<void>((r) => { rendre = r; });
  await page.route('http://127.0.0.1:3000/api/backend/tenants/*/offre', async (route) => { await attente; await route.fallback(); });
  return rendre;
}

test('🔴 par notre adresse, nos formules ne passent jamais sous les yeux d’un marchand, pas même le temps que son offre soit lue', async ({ page }) => {
  await session(page);
  await api(page, 'http://127.0.0.1:3000/api/backend', { agence: { role: 'marchand', nom: 'Agence Paul', marque: MARQUE } });
  const rendre = await retenirLOffre(page);
  // Un passage, même d'une image : le tableau se montrait une seconde puis disparaissait, ce qu'aucune attente sur l'état final ne voit.
  await page.addInitScript(() => {
    const w = window as unknown as { formulesVues: boolean };
    w.formulesVues = false;
    new MutationObserver(() => { if (document.querySelector('[data-testid="outils-par-formule"]')) w.formulesVues = true; }).observe(document, { childList: true, subtree: true });
  });
  // Le lien des tarifs de notre site, suivi dans un navigateur qui tient la session d'un marchand.
  await page.goto('/developers/mcp#par-formule');
  await expect(page.getByTestId('mcp-adresse')).toBeVisible();
  rendre();
  await expect(page).toHaveTitle('Agence Paul');
  expect(await page.evaluate(() => (window as unknown as { formulesVues: boolean }).formulesVues)).toBe(false);
});

test('🔴 par notre adresse, un client direct arrive sur le tableau de nos formules dès que son offre est lue', async ({ page }) => {
  await session(page);
  await api(page, 'http://127.0.0.1:3000/api/backend');
  const rendre = await retenirLOffre(page);
  await page.goto('/developers/mcp#par-formule');
  await expect(page.getByTestId('mcp-adresse')).toBeVisible();
  rendre();
  // Le tableau n'existait pas quand la page a cherché son ancre : elle la suit de nouveau à son arrivée.
  await expect(page.getByTestId('outils-par-formule')).toBeInViewport();
});
