import { test, expect } from '../aide/test';
import { CONTACTS_DEMO, NAVIGATEUR, REGLAGES_DEMO, TAGS_DEMO, capturer, communs, langue, type Locale } from './donnees-demo';

/**
 * « Brancher ma boutique WooCommerce » : l'adresse tapée dans le volet WooCommerce de Tools > Intégrations (étape 1), la
 * carte de la boutique branchée (étape 2), l'attestation à cocher dans Scénario > Automation > WooCommerce (étape 3), puis
 * les deux messages, l'un allumé avec sa bulle, l'autre prêt (étape 4), l'aperçu du rattrapage des commandes passées
 * (étape 5) et le volet WooCommerce des filtres de Contacts (étape 6, lot 3). Les états sont ceux que rend la route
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

/** L'aperçu du rattrapage (étape 5) : ce qu'il compte, sans rien écrire, sur 24 mois (offre Pro). */
const APERCU_RATTRAPAGE = {
  fenetreDebut: '2024-12-07T00:00:00.000Z', lues: 214, deja: 38, rattachables: 168, fichesACreer: 121, horsPlafond: 0, placesLibres: 4812,
  remplitLesPlaces: false, sansFiche: 9, sansNumero: 31, ecartees: 6, complet: true, fenetre: { longue: true, limite: null },
};
/** Le suivi des commandes (étape 6) : la boutique WooCommerce, ses critères de commande, aucun critère propre à Shopify. */
const SEGMENTS = {
  boutique: { plateforme: 'woocommerce', devise: 'EUR', commandesDepuis: '2026-12-05T09:00:00.000Z', coupeeLe: null, rattrapeesDepuis: '2024-12-07T00:00:00.000Z' },
  activiteCompleteDepuis: '2026-10-03', produits: true, collections: false, etiquettesShopify: false, segmentsShopify: false,
};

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
        if (chemin.endsWith('/integrations/woocommerce/commandes/apercu')) return json(APERCU_RATTRAPAGE);
        if (chemin.endsWith('/integrations/woocommerce/commandes/rattrapage')) return json({ reprise: null });
        if (chemin.endsWith('/contacts/segments/produits')) {
          return json({ produits: [
            { produitId: '41', sku: 'TS-BIO', titre: locale === 'fr' ? 'T-shirt coton bio' : 'Organic cotton T-shirt', varianteTitre: null, commandes: 57 },
            { produitId: '42', sku: 'SW-01', titre: locale === 'fr' ? 'Sweat à capuche' : 'Hoodie', varianteTitre: null, commandes: 31 },
          ] });
        }
        if (chemin.endsWith('/contacts/segments')) return json(SEGMENTS);
        if (chemin.endsWith('/contacts') && req.method() === 'GET') return json({ contacts: CONTACTS_DEMO, total: 1284 });
        if (chemin.endsWith('/tags')) return json({ tags: TAGS_DEMO });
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

      // 5. Le rattrapage des commandes passées : l'aperçu compte, puis « Lancer le rattrapage ». Rien ne part.
      await page.goto('/integrations#integration-woocommerce');
      await page.getByTestId('integration-woocommerce-rattraper').click();
      await expect(page.getByTestId('woocommerce-rattrapage-apercu')).toBeVisible();
      await capturer(page, CLE, 5, locale, page.getByTestId('woocommerce-rattrapage'), 'haut', page.getByTestId('woocommerce-rattrapage-lancer'));

      // 6. Contacts, le volet « WooCommerce » des filtres, déplié : au moins 2 commandes en 90 jours.
      await page.goto('/contacts');
      await page.getByTestId('contacts-toggle-filters').click();
      await page.getByTestId('filtres-shopify-titre').click();
      await page.getByTestId('filtre-commandes-min').fill('2');
      await page.getByTestId('filtre-commandes-jours').fill('90');
      await expect(page.getByTestId('filtres-shopify-titre')).toContainText('WooCommerce');
      await capturer(page, CLE, 6, locale, page.getByTestId('filtres-shopify'), 'haut', page.getByTestId('filtre-commandes-min'));
    });
  });
}
