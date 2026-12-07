import { test, expect } from '../aide/test';
import { NAVIGATEUR, REGLAGES_DEMO, capturer, communs, langue, type Locale } from './donnees-demo';

/**
 * « Brancher ma boutique WooCommerce » : l'adresse tapée dans le volet WooCommerce de Tools > Intégrations (étape 1), la
 * carte de la boutique branchée (étape 2), l'attestation à cocher dans Scénario > Automation > WooCommerce (étape 3), puis
 * les deux messages, l'un allumé avec sa bulle, l'autre prêt (étape 4). Les états sont ceux que rend la route
 * (`web/lib/api-woocommerce.ts`) ; rien n'est branché, rien n'est envoyé, la boutique est inventée. L'écran « Approuver »
 * de WordPress n'est pas capturé : il porte la marque de WooCommerce, qui ne paraît nulle part chez nous.
 */
const CLE = 'brancher-ma-boutique-woocommerce';
/** La boutique inventée, par langue : son adresse, son nom, l'adresse de qui atteste. */
const BOUTIQUE = {
  fr: { adresse: 'https://votre-marque.fr', nom: 'Votre marque', email: 'camille@votre-marque.fr' },
  en: { adresse: 'https://your-brand.com', nom: 'Your brand', email: 'camille@your-brand.com' },
} as const;
const VIDE = { branchable: true, boutique: null, demande: null, attestation: null, lignes: [] };
const BRANCHEE = (locale: Locale) => ({
  ...VIDE,
  boutique: { adresse: BOUTIQUE[locale].adresse, nom: BOUTIQUE[locale].nom, etat: 'connectee', brancheeLe: '2026-12-07T09:12:00.000Z', webhooksOk: true },
  attestation: { coche: false, email: null, le: null, adresse: null },
});
const TEXTES = {
  fr: {
    payee: 'Bonjour {{1}}, merci pour votre commande {{2}} de {{3}}.\nNous la préparons et vous prévenons dès son expédition.\nÀ très vite !',
    expediee: 'Bonjour {{1}}, votre commande {{2}} est en route.\nMerci pour votre confiance.\nÀ très vite !',
    total: '42,00 €',
  },
  en: {
    payee: 'Hello {{1}}, thank you for your order {{2}} of {{3}}.\nWe are preparing it and will let you know as soon as it ships.\nSee you soon!',
    expediee: 'Hello {{1}}, your order {{2}} is on its way.\nThank you for your trust.\nSee you soon!',
    total: '€42.00',
  },
} as const;
const apercu = (corps: string, exemples: string[]) => ({ corps, pied: null, exemples, donnees: [], enValidation: false });
/** Juste après l'attestation et la validation de Meta : la commande payée allumée, l'expédition prête à l'être. */
const EN_SERVICE = (locale: Locale) => ({
  ...BRANCHEE(locale),
  attestation: { coche: true, email: BOUTIQUE[locale].email, le: '2026-12-07T09:20:00.000Z', adresse: BOUTIQUE[locale].adresse },
  lignes: [
    {
      evenement: 'commande_payee', actif: true, workflowId: 'wf-payee', modele: 'commande_payee_demo', etatChezMeta: 'APPROVED',
      versionProgrammee: false, apercu: apercu(TEXTES[locale].payee, ['Camille', '#1002', TEXTES[locale].total]),
    },
    {
      evenement: 'commande_expediee', actif: false, workflowId: 'wf-expediee', modele: 'commande_expediee_demo', etatChezMeta: 'APPROVED',
      versionProgrammee: false, apercu: apercu(TEXTES[locale].expediee, ['Camille', '#1002']),
    },
  ],
});

for (const locale of ['fr', 'en'] as Locale[]) {
  test.describe(locale, () => {
    test.use(NAVIGATEUR[locale]);

    test(`${CLE} (${locale})`, async ({ page }) => {
      await langue(page, locale);
      let etat: Record<string, unknown> = VIDE;
      await page.route('**/api/backend/**', async (route) => {
        const req = route.request();
        const chemin = new URL(req.url()).pathname;
        const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
        if (chemin.endsWith('/integrations/woocommerce') && req.method() === 'GET') return json(etat);
        if (chemin.includes('/integrations/woocommerce')) return json({});
        if (chemin.endsWith('/automations')) return json({ automations: [] });
        if (chemin.endsWith('/workflows')) return json({ workflows: [] });
        if (chemin.endsWith('/settings')) return json({ ...REGLAGES_DEMO, hubspotPortalConnecte: false, hubspotChoixValideLe: null });
        if (chemin.endsWith('/account-status')) return json({ hasNumber: true, hubspotPortal: { connected: false } });
        if (chemin.endsWith('/integrations/batch')) return json({ branche: false });
        if (chemin.endsWith('/user-fields')) return json({ fields: [] });
        if (chemin.endsWith('/templates')) return json({ templates: [] });
        return json({});
      });
      await communs(page);
      await page.goto('/integrations#integration-woocommerce');
      const carte = page.getByTestId('integration-woocommerce');
      await expect(carte.getByTestId('woocommerce-adresse')).toBeVisible();

      // 1. Le volet WooCommerce déplié, l'adresse tapée, juste avant « Brancher la boutique ». Rien n'est branché.
      await carte.getByTestId('woocommerce-adresse').fill(BOUTIQUE[locale].adresse);
      const brancher = carte.getByTestId('woocommerce-brancher');
      await expect(brancher).toBeEnabled();
      await capturer(page, CLE, 1, locale, page.getByTestId('volet-woocommerce'), 'haut', brancher);

      // 2. Après « Approuver » dans WordPress : la boutique, sa date de branchement, et ses commandes qui arrivent.
      // La même adresse ne recharge pas la page : sans `reload`, la carte resterait celle de l'étape 1.
      etat = BRANCHEE(locale);
      await page.reload();
      await expect(carte.getByTestId('woocommerce-webhooks')).toBeVisible();
      await capturer(page, CLE, 2, locale, page.getByTestId('volet-woocommerce'), 'haut', carte.getByTestId('woocommerce-webhooks'));

      // 3. Scénario > Automation > WooCommerce, l'attestation à cocher en tête ; les deux messages restent à créer.
      await page.goto('/automations/woocommerce');
      const section = page.getByTestId('automations-woocommerce');
      await expect(section.getByTestId('automations-woocommerce-attestation')).toBeVisible();
      await capturer(page, CLE, 3, locale, section, 'haut', section.getByTestId('automations-woocommerce-attestation'));

      // 4. L'attestation donnée et les messages validés par Meta : la commande payée allumée (sa bulle au survol),
      // l'expédition prête à l'être.
      etat = EN_SERVICE(locale);
      await page.goto('/automations/woocommerce');
      await expect(section.getByTestId('automations-woocommerce-ligne-commande_payee')).toBeVisible();
      await section.getByTestId('automations-woocommerce-ligne-commande_payee').hover();
      await expect(section.getByTestId('automations-woocommerce-apercu-commande_payee')).toBeVisible();
      await capturer(page, CLE, 4, locale, section, 'haut', section.getByTestId('automations-woocommerce-ligne-commande_payee'));
    });
  });
}
