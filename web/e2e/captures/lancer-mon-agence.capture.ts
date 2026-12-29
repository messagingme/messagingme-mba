import { writeFile } from 'node:fs/promises';
import { test, expect } from '../aide/test';
import { capturer, type Locale } from './donnees-demo';
import { ECRAN, LEA, LOGO, MARQUE, OFFRE_AGENCE, TEXTES, chezLeClient, connecteEnTantQue, entreeChez, etape, sansNotreNom, simulerAgence, type EspaceDemo } from './agences-demo';

/**
 * « Lancer mon agence » : l'offre et son bouton, « Ma marque » remplie, la première recharge, la création du premier client, puis son
 * espace ouvert par l'agence, à sa marque : « Connecter WhatsApp » et la carte Shopify. Rien n'est enregistré, rien n'est payé, aucun
 * numéro n'est connecté.
 *
 * LE FILM a une scène de plus que la fiche : « Ma marque » s'y voit d'abord par le haut (le nom, le logo, la couleur, l'aperçu), puis par son
 * bouton.
 */
const CLE = 'lancer-mon-agence';
const AGENCE = { role: 'agence', suspendue: false };
const SANS_NUMERO = { hasNumber: false, phoneNumberId: null, number: null, numberStatus: null, codeVerificationStatus: null, status: { dot: 'grey', label: 'Aucun numéro', reason: 'Aucun numéro connecté.' } };
/** Ce que « Connecter WhatsApp » et Tools > Intégrations lisent en plus, dans l'espace d'un client neuf. */
const CHEZ_UN_CLIENT_NEUF: NonNullable<EspaceDemo['autres']> = (chemin) => {
  if (chemin.endsWith('/account-status')) return SANS_NUMERO;
  if (chemin.endsWith('/connexion-numero')) return { etat: { fourni: null, code: null, connecte: null, abonnement: null, inclusDansLePro: false }, empreinte: '0123456789abcdef' };
  if (chemin.endsWith('/embedded-signup/config')) return { enabled: true, appId: 'app-demo', configId: 'cfg-demo', graphVersion: 'v25.0' };
  if (chemin.endsWith('/integrations/shopify')) return { boutique: null, compteurs: {}, paniers: { relances: {}, fermesATemps: 0, enAttente: 0 }, pageApps: null, lignes: [] };
  return undefined;
};

for (const locale of ['fr', 'en'] as Locale[]) {
  const t = TEXTES[locale];
  test.describe(locale, () => {
    test.use(ECRAN(locale));

    test(`${CLE} (${locale}) : ouvrir l’agence`, async ({ page }) => {
      await simulerAgence(page, locale, { agence: null });
      await connecteEnTantQue(page, LEA, 'Léa Martin');
      await page.goto('/agence');
      // 1. L'offre, ce que coûte un client, et le bouton qui ouvre l'agence.
      await expect(page.getByTestId('agence-ouvrir')).toBeVisible();
      await etape(page, CLE, 1, locale, page.getByTestId('agence-ouvrir'), { contexte: page.locator('header').first(), fleche: 'horizontale' });
    });

    test(`${CLE} (${locale}) : la marque`, async ({ page }, info) => {
      await simulerAgence(page, locale, { agence: AGENCE, marque: null, soldeEuros: 0 });
      await connecteEnTantQue(page, LEA, 'Léa Martin');
      await page.goto('/clients/marque');
      await page.locator('#marque-nom').fill(MARQUE.nom);
      const logo = info.outputPath('logo-boreale.svg');
      await writeFile(logo, LOGO);
      await page.getByTestId('marque-logo').setInputFiles(logo);
      await expect(page.getByTestId('marque-apercu').getByRole('img', { name: MARQUE.nom })).toBeVisible();
      await page.locator('#marque-couleur').fill(MARQUE.couleur);
      await page.locator('#marque-email').fill(MARQUE.emailSupport);
      await page.locator('#marque-adresse').fill('boreale');
      await page.locator('#marque-accueil').fill(t.accueil);
      await page.locator('#marque-invitation').fill(t.invitation);
      // 2. « Ma marque » remplie, prête à partir en ligne.
      const enregistrer = page.getByTestId('marque-envoyer');
      await expect(enregistrer).toBeEnabled();
      await capturer(page, `films/${CLE}`, 2, locale);
      await etape(page, CLE, 2, locale, enregistrer, { contexte: page.locator('header').first(), vue: { width: 1920, height: 1200 }, fleche: 'horizontale', scene: 3 });
    });

    test(`${CLE} (${locale}) : le crédit`, async ({ page }) => {
      await simulerAgence(page, locale, { agence: AGENCE, soldeEuros: 0, options: false });
      await connecteEnTantQue(page, LEA, 'Léa Martin');
      await page.goto('/agence');
      await page.getByTestId('agence-montant-50').click();
      // 3. La première recharge : un montant choisi, « Recharger » prêt.
      await expect(page.getByTestId('agence-recharger')).toBeEnabled();
      await etape(page, CLE, 3, locale, page.getByTestId('agence-recharger'), { contexte: page.getByTestId('agence-credit'), scene: 4 });
    });

    test(`${CLE} (${locale}) : le premier client`, async ({ page }) => {
      await simulerAgence(page, locale, { agence: AGENCE, offre: OFFRE_AGENCE, soldeEuros: 50 });
      await connecteEnTantQue(page, LEA, 'Léa Martin');
      await page.goto('/clients');
      await page.getByTestId('clients-creer').click();
      await page.getByTestId('client-nom').fill(t.boutiques[0]);
      await page.getByTestId('client-choix-solo').check();
      await page.getByTestId('client-ia-choix-illimite').check();
      // 4. La fenêtre de création, lue depuis le haut : le nom, puis la formule choisie et son prix.
      await page.getByTestId('client-nom').evaluate((e) => { for (let p = e.parentElement; p; p = p.parentElement) if (p.scrollTop > 0) p.scrollTop = 0; });
      const solo = page.getByTestId('client-choix-solo');
      await etape(page, CLE, 4, locale, solo.locator('xpath=..'), { contexte: page.locator('header').first(), curseur: solo, scene: 5 });
    });

    test(`${CLE} (${locale}) : dans l’espace du client`, async ({ page }) => {
      // Celui de l'étape 4 : en formule Solo, encore sans numéro.
      await simulerAgence(page, locale, { agence: chezLeClient(), offre: { ...OFFRE_AGENCE, offre: 'solo', limites: OFFRE_AGENCE.grille.solo.limites }, autres: CHEZ_UN_CLIENT_NEUF });
      await connecteEnTantQue(page, LEA, 'Léa Martin');
      await entreeChez(page, t.boutiques[0]);
      await page.goto('/connecter-whatsapp');
      const question = page.getByTestId('question-compte');
      await expect(page.getByTestId('bandeau-agence')).toBeVisible();
      await expect(question).toBeVisible();
      await sansNotreNom(page);
      // 5. « Connecter WhatsApp », dans son espace, à la marque de l'agence : la première question, avant la fenêtre de Meta.
      await etape(page, CLE, 5, locale, question, { contexte: page.locator('header').first(), curseur: page.getByTestId('question-compte-oui'), scene: 6 });
      // 6. Tools > Intégrations : Shopify, puis WooCommerce.
      await page.goto('/integrations');
      const shopify = page.getByTestId('volet-shopify').locator('summary');
      await expect(shopify).toBeVisible();
      await sansNotreNom(page);
      await etape(page, CLE, 6, locale, shopify, { contexte: page.locator('header').first(), scene: 7 });
    });
  });
}
