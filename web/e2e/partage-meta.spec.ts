import { test, expect, type Page } from './aide/test';
import { signupAdresseConnue } from './aide/inscription';

/**
 * L'ACCORD PUBLICITAIRE (pixel Meta, lot 3 du plan docs/superpowers/plans/2026-10-30-pixel-meta.md).
 *
 * 🔴 CE QUE CES TESTS TIENNENT : aucun écran de création de compte ne montre de case (retirée le 2026-12-23) ; le clic vaut
 * accord, écrit sous le bouton, et les trois entrées (e-mail, Google, Google du plugin) le portent, dit `banniere`, avec les
 * identifiants de Meta, même après un refus sur la vitrine (le dernier geste compte) ; « Mon compte » accorde et retire. Ce que le
 * serveur en fait (aucun envoi sans accord, pas de rattrapage) est dans `tests/auth-signup-reset.test.ts`,
 * `tests/auth-google.test.ts`, `tests/http-oauth.test.ts` et `tests/pub-conversions-meta.test.ts`.
 */

type Appel = { chemin: string; methode: string; corps: Record<string, unknown> | null };
type Reponse = { status?: number; body: unknown };

const SESSION = { token: 'jeton-console', email: 'a@b.co', role: 'admin', tenantId: 't1' };
const FBC = 'fb.1.1793300000000.essai';
const FBP = 'fb.1.1793300000000.42';

async function monter(page: Page, repondeur: (chemin: string, methode: string) => Reponse | undefined, session?: Record<string, unknown>): Promise<Appel[]> {
  const appels: Appel[] = [];
  if (session) await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), session);
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname.replace('/api/backend', '');
    appels.push({ chemin, methode: req.method(), corps: req.postData() ? (req.postDataJSON() as Record<string, unknown>) : null });
    const r = repondeur(chemin, req.method())
      ?? (chemin === '/auth/config' ? { body: { googleClientId: 'client-e2e', googleEnabled: true } } : { body: {} });
    return route.fulfill({ status: r.status ?? 200, contentType: 'application/json', body: JSON.stringify(r.body) });
  });
  // Google Identity Services, simulé comme dans `e2e/autoriser.spec.ts` : un bouton qui rend un jeton d'identité.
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
  return appels;
}

const corpsDe = (appels: Appel[], chemin: string): Record<string, unknown> | null => appels.find((a) => a.chemin === chemin)?.corps ?? null;
const VITRINE = { referer: 'https://app.messagingme.fr/' };
const cases = (page: Page) => page.locator('input[type="checkbox"]');

/** Une adresse connue (lot identité B) : l'adresse, le 409, puis l'étape du mot de passe. */
async function remplirInscription(page: Page): Promise<void> {
  await page.locator('input[type="email"]').fill('a@b.co');
  await page.getByRole('button', { name: /^(Créer mon espace|Create my workspace)$/ }).click();
  await page.getByPlaceholder(/Mon entreprise|My company/).fill('Mon espace');
  await page.locator('input[type="password"]').fill('motdepasse-long');
}

test.describe('L’accord publicitaire à l’inscription', () => {
  test('🔴 /signup après un refus sur la vitrine : aucune case, et créer l’espace vaut accord', async ({ page }) => {
    const signup = signupAdresseConnue({ status: 201, body: SESSION });
    const appels = await monter(page, (chemin) => (chemin === '/auth/signup' ? signup() : undefined));
    await page.goto(`/signup?accord=0&fbc=${FBC}&fbp=${FBP}`, VITRINE);
    await remplirInscription(page);
    await expect(cases(page)).toHaveCount(0);
    await page.getByRole('button', { name: /Ajouter l’espace|Add the workspace/ }).click();
    await expect.poll(() => appels.filter((a) => a.chemin === '/auth/signup').length).toBe(2);
    expect(appels.filter((a) => a.chemin === '/auth/signup')[1]?.corps?.pub).toEqual({ accord: true, banniere: true, fbc: FBC, fbp: FBP });
  });

  test('🔴 /signup : l’accord du clic part avec les identifiants de Meta, à la création seulement', async ({ page }) => {
    const signup = signupAdresseConnue({ status: 201, body: SESSION });
    const appels = await monter(page, (chemin) => (chemin === '/auth/signup' ? signup() : undefined));
    await page.goto(`/signup?fbc=${FBC}&fbp=${FBP}`);
    await remplirInscription(page);
    await page.getByRole('button', { name: /Ajouter l’espace|Add the workspace/ }).click();
    await expect.poll(() => appels.filter((a) => a.chemin === '/auth/signup').length).toBe(2);
    expect(appels.filter((a) => a.chemin === '/auth/signup')[1]?.corps?.pub).toEqual({ accord: true, banniere: true, fbc: FBC, fbp: FBP });
    // L'étape de l'adresse, elle, n'envoie aucun accord : les identifiants seuls, gardés avec une demande de lien.
    expect(appels.filter((a) => a.chemin === '/auth/signup')[0]?.corps).not.toHaveProperty('pub');
    expect(appels.filter((a) => a.chemin === '/auth/signup')[0]?.corps).toMatchObject({ fbc: FBC, fbp: FBP });
  });

  for (const [cas, adresse, nouveau] of [
    ['le clic vaut accord, il part avec l’entrée Google du plugin', '/autoriser?demande=d-e2e', true],
    ['même après un refus sur la vitrine', '/autoriser?demande=d-e2e&accord=0', true],
    ['un client qui revient n’accorde rien dans son navigateur', '/autoriser?demande=d-e2e', false],
  ] as const) {
    test(`🔴 /autoriser, aucune case : ${cas}`, async ({ page }) => {
      const appels = await monter(page, (chemin) => {
        if (chemin === '/oauth/consentement/demande') return { body: { client: 'Claude Code', marque: 'epingle', domaine: null, hoteDeRetour: 'localhost', droits: ['mcp:read', 'mcp:write'] } };
        if (chemin === '/oauth/consentement/google') return { body: { choix: 'preuve', nouveau, espaces: [{ tenantId: 't1', nom: 'Espace', admin: true }] } };
        return undefined;
      });
      await page.goto(adresse, VITRINE);
      await expect(page.getByTestId('mention-conditions')).toBeVisible();
      await expect(cases(page)).toHaveCount(0);
      await page.getByTestId('google-simule').click();
      await expect.poll(() => corpsDe(appels, '/oauth/consentement/google')).not.toBeNull();
      // Le serveur ne retient `banniere` que pour une identité qui naît ; le navigateur, seulement si l'espace est neuf.
      expect(corpsDe(appels, '/oauth/consentement/google')?.pub).toEqual({ accord: true, banniere: true });
      await expect(page.getByTestId('google-simule')).toHaveCount(0);
      const garde = await page.evaluate(() => JSON.parse(window.localStorage.getItem('mm-consentement') ?? 'null') as { pub?: boolean } | null);
      expect(garde?.pub ?? null).toBe(nouveau ? true : null);
    });
  }
});

test.describe('L’accord publicitaire dans « Mon compte »', () => {
  test('🔴 accorder puis retirer, aussi simplement l’un que l’autre', async ({ page }) => {
    let accord = false;
    const appels = await monter(page, (chemin, methode) => {
      if (chemin === '/tenants/t1/moi/partage-meta') {
        if (methode === 'PUT') accord = !accord;
        return { body: { accord, depuis: accord ? '2026-11-02T10:00:00.000Z' : null } };
      }
      return undefined;
    }, SESSION);
    await page.goto('/compte');
    const interrupteur = page.getByTestId('partage-meta');
    await expect(interrupteur).not.toBeChecked();
    // La case suit la RÉPONSE du serveur (comme les préférences d'e-mails) : un clic, puis l'état attendu.
    await interrupteur.click();
    await expect(interrupteur).toBeChecked();
    await expect(page.getByTestId('partage-meta-bloc')).toContainText(/Accordé le|Granted on/);
    await interrupteur.click();
    await expect(interrupteur).not.toBeChecked();
    await expect(page.getByTestId('partage-meta-bloc')).toContainText(/Rien n’est partagé|Nothing is shared/);
    expect(appels.filter((a) => a.chemin === '/tenants/t1/moi/partage-meta' && a.methode === 'PUT').map((a) => a.corps))
      .toEqual([{ accord: true }, { accord: false }]);
  });
});
