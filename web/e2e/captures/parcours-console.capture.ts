import { test, expect } from '../aide/test';
import { mockAccueil } from '../support/accueil';
import { NAVIGATEUR, REGLAGES_ACCUEIL, capturer, communs, langue, type Locale } from './donnees-demo';

/**
 * LES ÉTAPES DE LA CONSOLE de « Prendre un numéro fourni » et de « Garder mon application WhatsApp Business » (Julien,
 * 2026-11-16 : « Montre les vrais écrans quand la personne est dans la console »). Elles s'écrivent `etape-<n>-console`,
 * à côté des étapes de Claude Code de la même fiche. Rien n'est connecté, rien n'est payé.
 *
 * Et LA PAGE DU LIEN que donne une IA (`/brancher`, plan 2026-12-25) : elle pose les mêmes questions, sans la coquille de la
 * console. Elle sert l'étape 2 du numéro fourni et l'étape 1 de l'application gardée, voie IA.
 */
const FOURNI = 'numero-fourni-par-messaging-me';
const GARDER = 'garder-mon-application-whatsapp-business';
const SANS_NUMERO = {
  hasNumber: false, phoneNumberId: null, number: null, numberStatus: null, codeVerificationStatus: null,
  status: { dot: 'grey', label: 'Aucun numéro', reason: 'Aucun numéro connecté.' },
};
/** Un lien à la forme d'un JWT, sans nom d'IA (la page dit alors « votre IA ») : la page lit sa charge, rien ne la vérifie ici. */
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const LIEN = `/brancher#${b64({ alg: 'HS256' })}.${b64({ kind: 'lien_numero', tenantId: 'aaaaaaaa-0000-4000-8000-000000000001', userId: 'u-1', exp: 4102444800 })}.signature`;

for (const locale of ['fr', 'en'] as Locale[]) {
  test.describe(locale, () => {
    test.use(NAVIGATEUR[locale]);

    test(`console (${locale}) : l'Accueil sans numéro`, async ({ page }) => {
      await langue(page, locale);
      await mockAccueil(page, { account: SANS_NUMERO, settings: REGLAGES_ACCUEIL });
      await communs(page);
      await page.reload();
      // 1. « Continuer la mise en service », la seule carte de l'Accueil sans numéro (2026-11-17).
      const lien = page.getByTestId('continuer-mise-en-service');
      await expect(lien).toBeVisible();
      await capturer(page, FOURNI, '1-console', locale, page.getByTestId('reprendre-mise-en-service'), 'haut', lien);
    });

    test(`console (${locale}) : la page Connecter WhatsApp`, async ({ page }) => {
      await langue(page, locale);
      const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      await page.route('**/api/backend/**', (route) => route.fulfill(json({})));
      await page.route('**/api/backend/tenants/*/connexion-numero', (route) => route.fulfill(json({
        etat: { fourni: null, code: null, connecte: null, abonnement: null, inclusDansLePro: true }, empreinte: '0123456789abcdef',
      })));
      await communs(page);
      await page.goto('/connecter-whatsapp');
      await page.getByTestId('carte-meta-choisir').click();
      await page.getByTestId('question-compte-oui').click();
      await page.locator('main').evaluate((m) => { (m as HTMLElement).style.paddingBottom = '320px'; });
      // 2. « Oui, Messaging Me fournit un numéro » : pas l'application, l'API, puis la réponse qui ouvre le numéro sous les
      // questions (suivi du lot 1, 2026-12-17). La question et sa suite, dans le même cadre.
      await page.getByTestId('question-application-non').click();
      await page.getByTestId('question-deploiement-api').click();
      await page.getByTestId('question-numero-oui').click();
      const fourni = page.getByTestId('issue-fourni');
      await expect(fourni).toBeVisible();
      await capturer(page, FOURNI, '2-console', locale, page.getByTestId('tunnel-numero-meta'), 'bas', page.getByTestId('question-numero-oui'));
      // Garder : « Oui » à l'application, « Oui » à ce numéro-là, puis le bouton qui ouvre la fenêtre de Meta.
      await page.getByTestId('question-application-oui').click();
      await page.getByTestId('question-meme-numero-oui').click();
      const garder = page.getByTestId('choix-coexistence-ouvert');
      await expect(garder).toBeVisible();
      await capturer(page, GARDER, '1-console', locale, garder, 'haut', page.getByTestId('ouvrir-fenetre-coexistence'));
    });

    test(`lien (${locale}) : la page ouverte par une IA`, async ({ page }) => {
      await langue(page, locale);
      const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.FB={init:function(){},login:function(){}};' }));
      await page.route('**/api/backend/**', (route) => route.fulfill(json({})));
      await page.route('**/api/backend/tenants/*/embedded-signup/config', (route) => route.fulfill(json({ enabled: true, appId: 'app-demo', configId: 'cfg-demo', graphVersion: 'v25.0' })));
      await page.route('**/api/backend/tenants/*/connexion-numero', (route) => route.fulfill(json({
        etat: { fourni: null, code: null, connecte: null, abonnement: null, inclusDansLePro: true }, empreinte: '0123456789abcdef',
      })));
      await page.goto(LIEN);
      await page.getByTestId('question-compte-oui').click();
      await page.locator('main').evaluate((m) => { (m as HTMLElement).style.paddingBottom = '320px'; });
      await page.getByTestId('question-application-non').click();
      await page.getByTestId('question-deploiement-api').click();
      await page.getByTestId('question-numero-oui').click();
      await expect(page.getByTestId('issue-fourni')).toBeVisible();
      await capturer(page, FOURNI, 2, locale, page.getByTestId('question-deploiement'), 24, page.getByTestId('question-numero-oui'));
      await page.getByTestId('question-application-oui').click();
      await page.getByTestId('question-meme-numero-oui').click();
      const ouvrir = page.getByTestId('ouvrir-fenetre-coexistence');
      await expect(ouvrir).toBeEnabled();
      await capturer(page, GARDER, 1, locale, page.getByTestId('question-meme-numero'), 60, ouvrir);
    });
  });
}
