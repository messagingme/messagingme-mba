import { test, expect, type Page } from './aide/test';
import { inscrireUneAdresseConnue, signupAdresseConnue } from './aide/inscription';
import { pasDeDebordement } from './aide/largeur';

/**
 * LE CONSENTEMENT DE CLAUDE (`/autoriser`, spec `docs/superpowers/specs/2026-10-03-oauth-mcp-design.md`, section 3).
 *
 * 🔴 CE QUE CES TESTS TIENNENT : le client, l'hôte de retour, les droits et la phrase sur Anthropic s'affichent AVANT
 * tout bouton ; aucun appel d'autorisation ne part avant un clic ; le bouton direct n'existe que pour une session
 * admin ; après Google, un bouton par espace où la personne est admin ; au clic, la page part vers l'adresse rendue,
 * et seulement si elle vise l'hôte montré ; aucun 401 ne vide la session de la console. Les décisions (rôle relu,
 * preuve liée à la demande) sont au serveur, `tests/http-oauth.test.ts` : ici, ses réponses sont recopiées à la main.
 */

type Appel = { chemin: string; methode: string; corps: Record<string, unknown> | null; autorisation?: string };
type Reponse = { status?: number; body: unknown };

const DEMANDE = { client: 'Claude Code', hoteDeRetour: 'localhost', droits: ['mcp:read', 'mcp:write'], outilsMasques: [] as string[] };
const RETOUR = 'http://localhost:5555/callback?code=mbc_e2e&state=etat-e2e&iss=https%3A%2F%2Fapi.e2e.test';
const SESSION_ADMIN = { token: 'jeton-console', email: 'admin@e2e.test', role: 'admin', tenantId: 't1' };

async function monter(page: Page, repondeur: (chemin: string, methode: string) => Reponse | undefined): Promise<Appel[]> {
  const appels: Appel[] = [];
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname.replace('/api/backend', '');
    appels.push({ chemin, methode: req.method(), corps: req.postData() ? (req.postDataJSON() as Record<string, unknown>) : null, autorisation: req.headers().authorization });
    const r = repondeur(chemin, req.method())
      ?? (chemin === '/auth/config' ? { body: { googleClientId: 'client-e2e', googleEnabled: true } } : { body: {} });
    return route.fulfill({ status: r.status ?? 200, contentType: 'application/json', body: JSON.stringify(r.body) });
  });
  // Google Identity Services, simulé : un bouton qui rend un jeton d'identité au composant de la console.
  await page.route('https://accounts.google.com/gsi/client', (route) => route.fulfill({
    contentType: 'application/javascript',
    body: `window.google = { accounts: { id: {
      initialize: function (cfg) { window.__rappelGoogle = cfg.callback; },
      renderButton: function (el) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = 'Google (simulé)';
        b.setAttribute('data-testid', 'google-simule');
        b.onclick = function () { window.__rappelGoogle({ credential: 'jeton-google-e2e' }); };
        el.appendChild(b);
      },
    } } };`,
  }));
  // L'adresse de retour de Claude Code, simulée : la page y navigue au clic.
  await page.route('http://localhost:5555/**', (route) => route.fulfill({ contentType: 'text/html', body: '<p>callback</p>' }));
  return appels;
}

async function avecSession(page: Page, session: Record<string, unknown>): Promise<void> {
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), session);
}
const stockage = (page: Page, cle: string): Promise<string | null> => page.evaluate((c) => window.localStorage.getItem(c), cle);
const autorisations = (appels: Appel[]): Appel[] => appels.filter((a) => a.chemin.endsWith('/autoriser'));

test.describe('Autoriser Claude : ce que la page montre', () => {
  test('🔴 sans demande dans l’adresse : la page le dit, et rien n’est appelé', async ({ page }) => {
    const appels = await monter(page, () => undefined);
    await page.goto('/autoriser');
    await expect(page.getByTestId('autoriser-absente')).toContainText(/Relancez la connexion depuis votre application/);
    expect(appels).toEqual([]);
  });

  test('🔴 demande expirée : « relancez la connexion depuis votre application », et aucun bouton', async ({ page }) => {
    await monter(page, (chemin) => (chemin === '/oauth/consentement/demande'
      ? { status: 400, body: { error: 'demande expirée ou invalide : relancez la connexion depuis Claude', code: 'demande_expiree' } }
      : undefined));
    await page.goto('/autoriser?demande=d-perimee');
    await expect(page.getByTestId('autoriser-expiree')).toContainText(/relancez la connexion depuis votre application/);
    await expect(page.getByRole('button', { name: /Autoriser/ })).toHaveCount(0);
  });
});

/**
 * 🔴 LOT 15 : UN AUTRE CLIENT QUE CLAUDE. Son nom se dit tel qu'il est établi (publié par son domaine, ou non vérifié),
 * avec un avertissement, et la phrase sur l'éditeur ne parle plus d'Anthropic. Claude, lui, n'a ni marque ni avertissement.
 */
test.describe('Autoriser un autre client MCP', () => {
  for (const [nom, demande, marque, editeur] of [
    ['une fiche d’identité', { ...DEMANDE, client: 'ChatGPT', marque: 'domaine', domaine: 'chatgpt.com', hoteDeRetour: 'chatgpt.com' }, 'ChatGPT, publié par chatgpt.com', 'traitées par son éditeur (chatgpt.com)'],
    ['un client enregistré', { ...DEMANDE, client: 'Cursor', marque: 'declaree', domaine: null, hoteDeRetour: '127.0.0.1' }, 'Cursor (non vérifié)', 'traitées par son éditeur.'],
  ] as const) {
    test(`🔴 ${nom} : sa marque, l’avertissement, et pas d’Anthropic`, async ({ page }) => {
      await avecSession(page, SESSION_ADMIN);
      await monter(page, (chemin) => {
        if (chemin === '/oauth/consentement/demande') return { body: demande };
        if (chemin === '/tenants/t1/nom') return { body: { nom: 'Mon espace' } };
        return undefined;
      });
      await page.goto('/autoriser?demande=d-e2e');
      await expect(page.getByTestId('autoriser-marque')).toHaveText(marque);
      await expect(page.getByTestId('autoriser-avertissement')).toContainText('Vérifiez que vous venez de lancer cette connexion');
      await expect(page.getByTestId('autoriser-droits')).toContainText(editeur);
      await expect(page.getByTestId('autoriser-droits')).not.toContainText('Anthropic');
    });
  }

  test('Claude n’a ni marque ni avertissement', async ({ page }) => {
    await avecSession(page, SESSION_ADMIN);
    await monter(page, (chemin) => (chemin === '/oauth/consentement/demande' ? { body: { ...DEMANDE, marque: 'epingle', domaine: null } } : undefined));
    await page.goto('/autoriser?demande=d-e2e');
    await expect(page.getByTestId('autoriser-droits')).toContainText('traitées par Anthropic');
    await expect(page.getByTestId('autoriser-avertissement')).toHaveCount(0);
  });
});

/**
 * LA LISTE COMPLÈTE (2026-12-28) : repliée au départ, chargée au premier clic, rangée par famille. Ce qu'elle contient est tenu
 * par `tests/consentement-outils.test.ts` (contre le serveur) et `lib/consentement.test.ts` ; ici, le geste et la mise en page.
 */
test.describe('Autoriser : la liste complète', () => {
  const ouvrir = async (page: Page, demande: Record<string, unknown>): Promise<void> => {
    await avecSession(page, SESSION_ADMIN);
    await monter(page, (chemin) => {
      if (chemin === '/oauth/consentement/demande') return { body: { ...DEMANDE, client: 'ChatGPT', marque: 'domaine', domaine: 'chatgpt.com', hoteDeRetour: 'chatgpt.com', ...demande } };
      if (chemin === '/tenants/t1/nom') return { body: { nom: 'Mon espace' } };
      return undefined;
    });
    await page.goto('/autoriser?demande=d-e2e');
    await expect(page.getByRole('button', { name: 'Autoriser dans Mon espace' })).toBeVisible();
  };

  test.describe('au téléphone', () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test('🔴 repliée puis dépliée, rien ne déborde, et le bouton « Autoriser » ne descend que de la hauteur du cadre', async ({ page }) => {
      await ouvrir(page, {});
      const bouton = page.getByRole('button', { name: 'Voir tout ce que ChatGPT pourra faire' });
      await expect(bouton).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByTestId('autoriser-liste')).toBeHidden();
      await pasDeDebordement(page);
      const direct = page.getByRole('button', { name: 'Autoriser dans Mon espace' });
      const hautDe = async (): Promise<number> => (await direct.boundingBox())!.y + await page.evaluate(() => window.scrollY);
      const avant = await hautDe();

      await bouton.click();
      await expect(bouton).toHaveAttribute('aria-expanded', 'true');
      const liste = page.getByTestId('autoriser-liste');
      const familles = liste.locator('summary');
      await expect(familles.first()).toHaveText('Mise en service et offre');
      expect(await familles.count()).toBeGreaterThan(20);
      await familles.filter({ hasText: 'Contacts et campagnes' }).click();
      await expect(liste.getByText('En lecture', { exact: true }).filter({ visible: true })).toHaveCount(1);
      await expect(liste.getByText('En action', { exact: true }).filter({ visible: true })).toHaveCount(1);
      await expect(liste.getByText('Supprimer la sélection, sur l’accord de la personne', { exact: false })).toBeVisible();
      await pasDeDebordement(page);
      expect(await liste.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
      // Le cadre défile : le bouton ne descend que de sa hauteur (et de sa marge), pas de celle de la liste.
      const cadre = (await liste.boundingBox())!.height;
      expect(cadre).toBeLessThan(812 / 2);
      expect(await liste.evaluate((e) => e.scrollHeight)).toBeGreaterThan(cadre * 2);
      expect(await hautDe() - avant).toBeLessThanOrEqual(cadre + 16);

      await bouton.click();
      await expect(liste).toBeHidden();
      await expect(bouton).toHaveAttribute('aria-expanded', 'false');
    });
  });

  test('🔴 lecture seule : « pourra lire », et aucune action dans la liste', async ({ page }) => {
    await ouvrir(page, { droits: ['mcp:read'] });
    await expect(page.getByTestId('autoriser-droits')).not.toContainText('à votre place');
    await page.getByRole('button', { name: 'Voir tout ce que ChatGPT pourra lire' }).click();
    await expect(page.getByTestId('autoriser-liste')).toContainText('En lecture');
    await expect(page.getByTestId('autoriser-liste')).not.toContainText('En action');
  });

  test('🔴 des outils masqués par le serveur : ni dans la liste, ni achat dans la phrase', async ({ page }) => {
    await ouvrir(page, { outilsMasques: ['subscribe_pro', 'buy_credit'] });
    await expect(page.getByTestId('autoriser-droits')).not.toContainText('achat');
    await page.getByTestId('autoriser-tout-voir').click();
    await expect(page.getByTestId('autoriser-liste')).toContainText('Renommer l’espace');
    await expect(page.getByTestId('autoriser-liste')).not.toContainText('Ouvrir le paiement d’une recharge');
  });

  test('🔴 l’API d’avant, qui ne dit pas ce qu’elle masque : le texte court, sans liste, et on peut autoriser', async ({ page }) => {
    await ouvrir(page, { outilsMasques: undefined });
    await expect(page.getByTestId('autoriser-droits')).toContainText('ChatGPT pourra lire votre espace');
    await expect(page.getByTestId('autoriser-droits')).not.toContainText('achat');
    await expect(page.getByTestId('autoriser-tout-voir')).toHaveCount(0);
    await expect(page.getByTestId('autoriser-direct')).toBeEnabled();
  });

  test('la liste n’arrive pas (réseau) : le cadre le dit, le consentement reste, et rouvrir réessaie', async ({ page }) => {
    await ouvrir(page, {});
    await page.route('**/_next/static/chunks/**', (route) => route.abort());
    const bouton = page.getByTestId('autoriser-tout-voir');
    await bouton.click();
    await expect(page.getByTestId('autoriser-liste').getByRole('alert')).toContainText('La liste n’a pas pu être chargée');
    await expect(page.getByTestId('autoriser-direct')).toBeVisible();
    await page.unroute('**/_next/static/chunks/**');
    await bouton.click();
    await bouton.click();
    await expect(page.getByTestId('autoriser-liste')).toContainText('Mise en service et offre');
  });
});

test.describe('Autoriser Claude : avec la session de la console', () => {
  test('🔴 tout est affiché avant le bouton, rien ne part avant le clic, puis la page part vers Claude', async ({ page }) => {
    await avecSession(page, SESSION_ADMIN);
    const appels = await monter(page, (chemin) => {
      if (chemin === '/oauth/consentement/demande') return { body: DEMANDE };
      if (chemin === '/tenants/t1/nom') return { body: { nom: 'Mon espace' } };
      if (chemin === '/tenants/t1/oauth/autoriser') return { body: { adresse: RETOUR } };
      return undefined;
    });
    await page.goto('/autoriser?demande=d-e2e');

    await expect(page.getByRole('heading', { name: 'Claude Code demande l’accès à votre espace' })).toBeVisible();
    await expect(page.getByTestId('autoriser-hote')).toHaveText('localhost');
    await expect(page.getByTestId('autoriser-droits')).toContainText('Claude Code pourra lire votre espace : conversations, contacts');
    await expect(page.getByTestId('autoriser-droits')).toContainText('Claude Code pourra agir à votre place : répondre à un client');
    await expect(page.getByTestId('autoriser-droits')).toContainText('attend votre clic dans la console');
    await expect(page.getByTestId('autoriser-droits')).toContainText('gérer et supprimer vos contacts');
    await expect(page.getByTestId('autoriser-droits')).toContainText('traitées par Anthropic');
    await expect(page.getByRole('link', { name: 'Notre politique de confidentialité' }))
      .toHaveAttribute('href', 'https://www.messagingme.fr/politique-de-confidentialite-messaging-me/');
    const direct = page.getByRole('button', { name: 'Autoriser dans Mon espace' });
    await expect(direct).toBeVisible();
    // Google reste offert, pour un autre espace, et le dit ; l'inscription et la connexion, non : on est déjà entré.
    await expect(page.getByTestId('google-simule')).toBeVisible();
    await expect(page.getByText('Pas encore de compte ? Il sera créé avec votre adresse Google.')).toBeVisible();
    await expect(page.getByTestId('autoriser-sans-google')).toHaveCount(0);
    expect(autorisations(appels)).toEqual([]);

    await direct.click();
    await page.waitForURL(/localhost:5555\/callback/);
    expect(page.url()).toBe(RETOUR);
    expect(autorisations(appels)).toEqual([
      { chemin: '/tenants/t1/oauth/autoriser', methode: 'POST', corps: { demande: 'd-e2e' }, autorisation: 'Bearer jeton-console' },
    ]);
  });

  test('🔴 une session qui n’est pas admin n’a pas de bouton direct, et son espace n’est même pas lu', async ({ page }) => {
    await avecSession(page, { ...SESSION_ADMIN, role: 'agent' });
    const appels = await monter(page, (chemin) => (chemin === '/oauth/consentement/demande' ? { body: DEMANDE } : undefined));
    await page.goto('/autoriser?demande=d-e2e');
    await expect(page.getByTestId('google-simule')).toBeVisible();
    await expect(page.getByTestId('autoriser-direct')).toHaveCount(0);
    // Revenu de la connexion avec ce compte, il saurait pourquoi il n'a pas de bouton.
    await expect(page.getByTestId('autoriser-pas-admin')).toContainText('admin@e2e.test');
    await expect(page.getByTestId('autoriser-pas-admin')).toContainText('seul un administrateur peut y connecter Claude Code');
    expect(appels.filter((a) => a.chemin.startsWith('/tenants/'))).toEqual([]);
  });

  test('🔴 le refus du serveur s’affiche et la page reste ; une session expirée n’est pas vidée', async ({ page }) => {
    await avecSession(page, SESSION_ADMIN);
    let reponse: Reponse = { status: 403, body: { error: 'seul un administrateur de l’espace peut autoriser Claude' } };
    await monter(page, (chemin) => {
      if (chemin === '/oauth/consentement/demande') return { body: DEMANDE };
      if (chemin === '/tenants/t1/nom') return { body: { nom: 'Mon espace' } };
      if (chemin === '/tenants/t1/oauth/autoriser') return reponse;
      return undefined;
    });
    await page.goto('/autoriser?demande=d-e2e');
    await page.getByTestId('autoriser-direct').click();
    await expect(page.getByTestId('autoriser-refus')).toHaveText('seul un administrateur de l’espace peut autoriser Claude');
    await expect(page).toHaveURL(/\/autoriser\?demande=d-e2e$/);

    reponse = { status: 401, body: { error: 'token invalide ou expiré' } };
    await page.getByTestId('autoriser-direct').click();
    await expect(page.getByTestId('autoriser-refus')).toHaveText('Votre session de la console a expiré : continuez avec Google.');
    await expect(page.getByTestId('autoriser-direct')).toHaveCount(0);
    await expect(page.getByTestId('google-simule')).toBeVisible();
    expect(JSON.parse((await stockage(page, 'mba.session')) ?? '{}')).toEqual(SESSION_ADMIN);
  });

  test('🔴 une adresse de retour qui ne vise pas l’hôte montré : la page n’y va pas', async ({ page }) => {
    await avecSession(page, SESSION_ADMIN);
    await monter(page, (chemin) => {
      if (chemin === '/oauth/consentement/demande') return { body: DEMANDE };
      if (chemin === '/tenants/t1/nom') return { body: { nom: 'Mon espace' } };
      if (chemin === '/tenants/t1/oauth/autoriser') return { body: { adresse: 'https://evil.e2e.test/callback?code=mbc_e2e' } };
      return undefined;
    });
    await page.goto('/autoriser?demande=d-e2e');
    await page.getByTestId('autoriser-direct').click();
    await expect(page.getByTestId('autoriser-refus')).toContainText('ne correspond pas à celle annoncée');
    await expect(page).toHaveURL(/\/autoriser\?demande=d-e2e$/);
  });
});

/**
 * 🔴 SANS COMPTE GOOGLE (2026-10-27) : l'inscription par e-mail et la connexion par mot de passe partent de la page avec
 * la demande et y reviennent, la session ouverte, sur le bouton direct. Le consentement reste un clic : rien n'est
 * autorisé au retour.
 */
test.describe('Autoriser Claude : sans compte Google', () => {
  const SESSION_OUVERTE = { token: 'jeton-console', user: { email: 'lea@exemple.fr', role: 'admin', tenantId: 't1' } };
  const repondeur = (chemin: string): Reponse | undefined => {
    if (chemin === '/oauth/consentement/demande') return { body: DEMANDE };
    if (chemin === '/auth/signup') return { status: 201, body: SESSION_OUVERTE };
    if (chemin === '/auth/login') return { body: SESSION_OUVERTE };
    if (chemin === '/tenants/t1/nom') return { body: { nom: 'Mon espace' } };
    if (chemin === '/tenants/t1/oauth/autoriser') return { body: { adresse: RETOUR } };
    return undefined;
  };

  test('🔴 l’inscription par e-mail ramène au consentement, et l’autorisation attend le clic', async ({ page }) => {
    // Une adresse neuve reçoit un lien (lot identité B) : la page du lien, ouverte dans ce navigateur, range la session ;
    // « Continuer », resté dans cet onglet, ramène sur le bouton direct.
    const appels = await monter(page, (chemin) => (chemin === '/auth/signup' ? { status: 202, body: { lienEnvoye: true } } : repondeur(chemin)));
    await page.goto('/autoriser?demande=d-e2e');
    await page.getByRole('link', { name: 'Créer mon espace avec mon adresse e-mail' }).click();

    await page.waitForURL('**/signup?demande=d-e2e');
    // Google est resté sur la page d'autorisation : ici, il ouvrirait la console et perdrait la demande. Le lien de
    // retour est rendu À LA PLACE du bouton : sa présence prouve la branche, l'absence du bouton seule dépendrait du délai.
    await expect(page.getByRole('button', { name: 'Créer mon espace' })).toBeVisible();
    await expect(page.getByTestId('retour-google').getByRole('link')).toHaveAttribute('href', '/autoriser?demande=d-e2e');
    await expect(page.getByTestId('google-simule')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Se connecter' })).toHaveAttribute('href', '/login?demande=d-e2e');
    await page.locator('input[type="email"]').fill('lea@exemple.fr');
    await page.getByRole('button', { name: 'Créer mon espace' }).click();
    await expect(page.getByText('Ouvrez le lien sur cet ordinateur', { exact: false })).toBeVisible();
    expect(appels.find((a) => a.chemin === '/auth/signup')?.corps).toMatchObject({ email: 'lea@exemple.fr', application: true });
    // La page du lien, dans un autre onglet du même navigateur, a rangé la session.
    await page.evaluate((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), { token: 'jeton-console', email: 'lea@exemple.fr', role: 'admin', tenantId: 't1' });
    await page.getByRole('button', { name: 'Continuer' }).click();

    await page.waitForURL('**/autoriser?demande=d-e2e');
    const direct = page.getByRole('button', { name: 'Autoriser dans Mon espace' });
    await expect(direct).toBeVisible();
    expect(autorisations(appels)).toEqual([]);

    await direct.click();
    await page.waitForURL(/localhost:5555\/callback/);
    expect(autorisations(appels)).toEqual([
      { chemin: '/tenants/t1/oauth/autoriser', methode: 'POST', corps: { demande: 'd-e2e' }, autorisation: 'Bearer jeton-console' },
    ]);
  });

  test('🔴 la connexion par mot de passe ramène au consentement, sans nouvel onglet ni rechargement', async ({ page }) => {
    const appels = await monter(page, repondeur);
    await page.goto('/autoriser?demande=d-e2e');
    const lien = page.getByRole('link', { name: 'Connectez-vous' });
    await expect(lien).not.toHaveAttribute('target', '_blank');
    await lien.click();

    await page.waitForURL('**/login?demande=d-e2e');
    await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
    await expect(page.getByTestId('retour-google').getByRole('link')).toHaveAttribute('href', '/autoriser?demande=d-e2e');
    await expect(page.getByTestId('google-simule')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Créer un espace' })).toHaveAttribute('href', '/signup?demande=d-e2e');
    await page.getByLabel('Email').fill('lea@exemple.fr');
    await page.locator('input[type="password"]').fill('motdepasse-long');
    await page.getByRole('button', { name: 'Se connecter' }).click();

    await page.waitForURL('**/autoriser?demande=d-e2e');
    await expect(page.getByRole('button', { name: 'Autoriser dans Mon espace' })).toBeVisible();
    expect(autorisations(appels)).toEqual([]);
  });

  test('une étape du second facteur expirée après l’inscription renvoie à la connexion avec la demande', async ({ page }) => {
    const signup = signupAdresseConnue({ status: 201, body: { enrolToken: 'jeton-enrol' } });
    await monter(page, (chemin) => {
      if (chemin === '/oauth/consentement/demande') return { body: DEMANDE };
      if (chemin === '/auth/signup') return signup();
      if (chemin === '/auth/mfa/enroler') return { status: 401, body: { error: 'Cette étape a expiré, reconnectez-vous.' } };
      return undefined;
    });
    await page.goto('/signup?demande=d-e2e');
    await inscrireUneAdresseConnue(page, { email: 'lea@exemple.fr', motDePasse: 'motdepasse-long', espace: 'Mon espace' });
    await expect(page.getByTestId('etape-interrompue').getByRole('link')).toHaveAttribute('href', '/login?demande=d-e2e');
  });
});

test.describe('Autoriser Claude : avec Google', () => {
  test('🔴 un bouton par espace admin, les autres « demandez à un administrateur », le nouvel espace est dit', async ({ page }) => {
    const appels = await monter(page, (chemin) => {
      if (chemin === '/oauth/consentement/demande') return { body: DEMANDE };
      if (chemin === '/oauth/consentement/google') {
        return { body: { choix: 'preuve-e2e', nouveau: true, espaces: [
          { tenantId: 't9', nom: 'Espace de Léa', admin: true },
          { tenantId: 't8', nom: 'Agence', admin: false },
        ] } };
      }
      if (chemin === '/oauth/consentement/autoriser') return { body: { adresse: RETOUR } };
      return undefined;
    });
    await page.goto('/autoriser?demande=d-e2e');
    // Sans session, Google est la seule porte : pas de bouton direct.
    await expect(page.getByTestId('autoriser-direct')).toHaveCount(0);
    await expect(page.getByText('Pas encore de compte ? Il sera créé avec votre adresse Google.')).toBeVisible();
    await page.getByTestId('google-simule').click();

    await expect(page.getByTestId('autoriser-nouvel-espace')).toBeVisible();
    await expect(page.getByTestId('espace-non-admin-t8')).toContainText('Agence');
    await expect(page.getByTestId('espace-non-admin-t8')).toContainText('demandez à un administrateur');
    await expect(page.getByRole('button', { name: /Agence/ })).toHaveCount(0);
    const bouton = page.getByRole('button', { name: 'Autoriser dans Espace de Léa' });
    await expect(bouton).toBeVisible();
    // La langue de la page part avec (aide à la connexion, lot 2b) : le navigateur des e2e est en `fr-FR`.
    expect(appels.find((a) => a.chemin === '/oauth/consentement/google')?.corps).toEqual({ demande: 'd-e2e', idToken: 'jeton-google-e2e', langue: 'fr', provenance: 'direct | /autoriser', pub: { accord: true, banniere: true } });
    expect(autorisations(appels)).toEqual([]);

    await bouton.click();
    await page.waitForURL(/localhost:5555\/callback/);
    expect(autorisations(appels).map((a) => a.corps)).toEqual([{ demande: 'd-e2e', choix: 'preuve-e2e', tenantId: 't9' }]);
    // Google ne pose aucune session de la console : la page de consentement n'ouvre pas la console.
    expect(await page.evaluate(() => window.localStorage.getItem('mba.session'))).toBeNull();
  });

  test('🔴 la preuve Google expirée (401) ramène au bouton Google, avec la raison', async ({ page }) => {
    await monter(page, (chemin) => {
      if (chemin === '/oauth/consentement/demande') return { body: DEMANDE };
      if (chemin === '/oauth/consentement/google') return { body: { choix: 'preuve-e2e', nouveau: false, espaces: [{ tenantId: 't9', nom: 'Espace de Léa', admin: true }] } };
      if (chemin === '/oauth/consentement/autoriser') return { status: 401, body: { error: 'connexion Google expirée : reconnectez-vous' } };
      return undefined;
    });
    await page.goto('/autoriser?demande=d-e2e');
    await page.getByTestId('google-simule').click();
    await page.getByRole('button', { name: 'Autoriser dans Espace de Léa' }).click();
    await expect(page.getByTestId('autoriser-refus')).toHaveText('connexion Google expirée : reconnectez-vous');
    await expect(page.getByTestId('autoriser-espaces')).toHaveCount(0);
    await expect(page.getByTestId('google-simule')).toBeVisible();
  });
});

test.describe('Autoriser Claude : avec Google, depuis un navigateur anglais', () => {
  test.use({ locale: 'en-US' });

  test('🔴 la page en anglais envoie `en` avec le jeton : l’espace et les e-mails naissent en anglais (lot 2b)', async ({ page }) => {
    const appels = await monter(page, (chemin) => {
      if (chemin === '/oauth/consentement/demande') return { body: DEMANDE };
      if (chemin === '/oauth/consentement/google') return { body: { choix: 'preuve-e2e', nouveau: true, espaces: [{ tenantId: 't9', nom: 'Lea’s workspace', admin: true }] } };
      return undefined;
    });
    await page.goto('/autoriser?demande=d-e2e');
    await page.getByTestId('google-simule').click();
    await expect(page.getByRole('button', { name: /Lea’s workspace/ })).toBeVisible();
    expect(appels.find((a) => a.chemin === '/oauth/consentement/google')?.corps).toEqual({ demande: 'd-e2e', idToken: 'jeton-google-e2e', langue: 'en', provenance: 'direct | /autoriser', pub: { accord: true, banniere: true } });
  });
});

/**
 * 🔴 LE DOUBLE-CLIC PIÉGÉ (passage 2 de l'audit, 2026-11-17) : une page tierce ferme une petite fenêtre au premier appui,
 * et le second tombe sur le bouton révélé, juste après le retour du focus. Le bouton se désarme dès que la page perd le
 * focus, et ne se réarme qu'une demi-seconde après son retour ; le geste relit l'armement sans attendre le rendu.
 */
test.describe('Autoriser Claude : un clic piégé n’accorde rien', () => {
  const repondeur = (chemin: string): Reponse | undefined => {
    if (chemin === '/oauth/consentement/demande') return { body: DEMANDE };
    if (chemin === '/tenants/t1/nom') return { body: { nom: 'Mon espace' } };
    if (chemin === '/tenants/t1/oauth/autoriser') return { body: { adresse: RETOUR } };
    return undefined;
  };

  test('🔴 page sans le focus : bouton désactivé, un clic forcé n’envoie rien ; au retour, il se réarme et part', async ({ page }) => {
    await avecSession(page, SESSION_ADMIN);
    const appels = await monter(page, repondeur);
    await page.goto('/autoriser?demande=d-e2e');
    const direct = page.getByRole('button', { name: 'Autoriser dans Mon espace' });
    await expect(direct).toBeEnabled();
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await expect(direct).toBeDisabled();
    await direct.click({ force: true });
    expect(autorisations(appels)).toEqual([]);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(direct).toBeEnabled();
    await direct.click();
    await page.waitForURL(/localhost:5555\/callback/);
    expect(autorisations(appels)).toHaveLength(1);
  });

  test('🔴 l’appui qui suit le retour du focus, avant même le rendu, ne part pas', async ({ page }) => {
    await avecSession(page, SESSION_ADMIN);
    const appels = await monter(page, repondeur);
    await page.goto('/autoriser?demande=d-e2e');
    const direct = page.getByRole('button', { name: 'Autoriser dans Mon espace' });
    await expect(direct).toBeEnabled();
    // Perte puis retour du focus, et l'appui dans le même instant : le bouton est encore actif à l'écran.
    await page.evaluate(() => {
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new Event('focus'));
      (document.querySelector('[data-testid="autoriser-direct"]') as HTMLButtonElement).click();
    });
    await page.waitForTimeout(300);
    expect(autorisations(appels)).toEqual([]);
  });
});
