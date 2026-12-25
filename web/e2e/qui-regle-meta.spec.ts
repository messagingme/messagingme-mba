import { test, expect, type Page } from './aide/test';
import { mockAccueil } from './support/accueil';
import { GRILLE_META_FRANCE } from '../lib/partage/grille-meta-france';
import { dateDeLaGrille, prixEnEuros } from '../lib/grille-meta';

/**
 * « QUI PAIE VOS MESSAGES À META ? » (révision du Crédit WhatsApp du 2026-11-04, lot B) : les deux cartes de Connecter
 * WhatsApp et de l'Accueil, selon l'état de la ligne que le serveur rend (`GET /credit-whatsapp/etat`). La carte du
 * moyen de paiement chez Meta (son libellé et ses deux liens, lot 3a) est la voie active et ouvre le guide ; le Crédit
 * WhatsApp est grisé tant qu'il n'est pas en vente. Le serveur est simulé, rien ne part chez Stripe.
 */
const SANS_NUMERO = { hasNumber: false, phoneNumberId: null, number: null, numberStatus: null, codeVerificationStatus: null, status: { dot: 'grey', label: 'Aucun numéro', reason: 'Aucun numéro connecté.' } };
const PAGE_STRIPE = 'https://checkout.stripe.com/c/pay/cs_test_option_e2e';
const PRO = ['inbox', 'scenarios', 'statistiques', 'agent_meta', 'aide', 'assistants', 'email', 'console'];
const LIMITES = {
  utilisateurs: 3, admins: 2, contacts: 5000, envoisModelesMois: null, automations: null, suppressionsJour: null, adressesWebhook: 5,
  journalWebhooksJours: 30, conservationJours: 90, commissionPct: 20, badge: false, numeroInclus: true,
};
const ESSAI = {
  statut: 'essai', periodicite: 'mois', debutLe: '2026-11-01T09:00:00.000Z', prochaineEcheanceLe: '2099-11-15T09:00:00.000Z',
  finPrevueLe: null, essaiFinLe: '2099-11-15T09:00:00.000Z', finiLe: null, finRaison: null,
};
const vueOffre = (offre: string, abonnement: unknown = null, agence: unknown = null) => ({
  offre, agence, fonctions: PRO, limites: LIMITES, usage: { envoisModelesMois: null, contacts: 12, automations: 1, membres: 2 },
  grille: { free: { fonctions: [], limites: LIMITES }, pro: { fonctions: PRO, limites: LIMITES }, entreprise: { fonctions: PRO, limites: LIMITES } },
  prixPro: { moisCentimes: 4900, anCentimes: 49000 }, essai: null, sieges: null, suiteDuNumero: null, abonnement,
  upgradeUrl: 'https://console.e2e.test/offre', ongletCreditWhatsapp: false,
});
type Etat = { etat: string; enVente: boolean; avecApplication?: boolean; fenetrePartenaire?: boolean; numeroAvecCarte?: boolean };
/** Les deux textes validés par Julien le 2026-11-13 (version A) : l'option ne se vend plus à un numéro connecté avec sa carte. */
const NUMERO_AVEC_CARTE = 'Votre numéro est connecté avec votre carte chez Meta : la ligne de crédit ne peut pas le prendre en charge. Pour changer, écrivez au Support.';
const AVERTISSEMENT_CARTE = 'Connecté avec votre carte chez Meta, ce numéro ne pourra plus passer sur la ligne de crédit.';

/** Le serveur des cartes : l'offre, l'état de la ligne (une suite, la dernière répétée), l'option et le démarrage du Pro. */
async function simuler(page: Page, o: { offre?: string; agence?: unknown; abonnement?: unknown; etats?: Etat[]; solution?: string; soldeMicroEur?: number } = {}) {
  const options: unknown[] = [];
  const etats = [...(o.etats ?? [{ etat: 'a_prendre', enVente: false }])];
  let lecturesEtat = 0;
  let demarrages = 0;
  await page.route(`${PAGE_STRIPE}**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Stripe Checkout (e2e)</h1>' }));
  await page.route((url) => url.pathname.startsWith('/api/backend/'), async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname;
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin.endsWith('/credit-whatsapp/etat')) {
      lecturesEtat += 1;
      return json(etats.length > 1 ? etats.shift()! : etats[0]!);
    }
    // La vue de la ligne de crédit (essai 263) : le solde à zéro et les quatre recharges, que l'écran propose une fois
    // le numéro sur la ligne.
    if (chemin.endsWith('/credit-whatsapp') && req.method() === 'GET') {
      return json({
        illimite: false, soldeMicroEur: o.soldeMicroEur ?? 0, consommationDuMoisMicroEur: 0, prixFrance: null, franchiseServiceParNumero: 1000,
        achat: { disponible: true, permis: 'ok', offres: [{ offre: 'wa_50', htCentimes: 5000 }, { offre: 'wa_100', htCentimes: 10000 }, { offre: 'wa_250', htCentimes: 25000 }, { offre: 'wa_500', htCentimes: 50000 }] },
        ligneArretee: false, optionArretee: false, historique: [], serie: [],
      });
    }
    if (chemin.endsWith('/credit-whatsapp/option') && req.method() === 'POST') {
      options.push(req.postDataJSON());
      return json({ url: PAGE_STRIPE });
    }
    if (chemin.endsWith('/offre/pro/demarrer') && req.method() === 'POST') {
      demarrages += 1;
      // Plus aucune carte ne démarre la formule Pro (lot 3v) : un appel ici serait compté, et refusé par le test.
      return json({ essaiFini: true, paye: true });
    }
    // La fenêtre du partenaire (lot E) : la configuration de la connexion rend l'identifiant de la solution.
    if (o.solution !== undefined && chemin.endsWith('/embedded-signup/config')) {
      return json({ enabled: true, appId: 'app-e2e', configId: 'cfg-e2e', graphVersion: 'v25.0', solutionId: o.solution });
    }
    if (chemin.endsWith('/offre/tarif')) return json({ proHtCentimes: 4900, siegeHtCentimes: null, remise: false });
    if (chemin.endsWith('/offre')) return json(vueOffre(o.offre ?? 'pro', o.abonnement ?? null, o.agence ?? null));
    return route.fallback();
  });
  return { options, lecturesEtat: () => lecturesEtat, demarrages: () => demarrages };
}

test.describe('Connecter WhatsApp : « Qui paie vos messages à Meta ? »', () => {
  // Les deux espaces, sinon l'absence ne dirait rien : le même numéro connecté montre la ligne et son prix à un client direct.
  for (const agence of [null, { role: 'marchand', nom: 'Agence Paul' }]) {
    test(`🔴 numéro connecté, ${agence === null ? 'un client direct lit la ligne de crédit et son prix' : 'le client d’une agence ne lit ni ligne de crédit ni prix'}`, async ({ page }) => {
      await mockAccueil(page);
      await simuler(page, { agence, etats: [{ etat: 'a_prendre', enVente: true }] });
      await page.goto('/connecter-whatsapp');
      await expect(page.getByTestId('carte-meta')).toBeVisible();
      await expect(page.getByTestId('rangee-ligne')).toHaveCount(agence === null ? 1 : 0);
      if (agence === null) await expect(page.getByTestId('rangee-ligne')).toContainText('€');
      else await expect(page.getByTestId('qui-regle-meta')).not.toContainText('€');
    });
  }

  const AGENCE = { role: 'marchand', nom: 'Agence Paul' };
  test('🔴 l’agence paie la ligne : son client connecte son numéro par elle, sans carte, sans prix, sans autre voie', async ({ page }) => {
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    await simuler(page, { agence: AGENCE, etats: [{ etat: 'en_attente', enVente: true, fenetrePartenaire: true }] });
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('fil-ligne-option')).toContainText('Agence Paul paie vos messages à Meta');
    await expect(page.getByTestId('ligne-numero-mien')).toBeVisible();
    await expect(page.getByTestId('ligne-numero-notre')).toHaveCount(0);
    await expect(page.getByTestId('carte-meta-choisir')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText('€');
    await expect(page.locator('main')).not.toContainText('Messaging Me');
  });

  test('🔴 la ligne posée, il lit son solde et qui le recharge ; arrêtée, il voit avec son agence, et aucune carte ne lui est demandée', async ({ page }) => {
    await mockAccueil(page);
    await simuler(page, { agence: AGENCE, etats: [{ etat: 'active', enVente: true }], soldeMicroEur: 12_000_000 });
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('recharge-ligne-agence')).toContainText('Agence Paul qui recharge');
    await expect(page.locator('[data-testid^="recharge-ligne-wa"]')).toHaveCount(0);
    await simuler(page, { agence: AGENCE, etats: [{ etat: 'arretee', enVente: true }] });
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('ligne-arretee-agence')).toContainText('Voyez avec Agence Paul');
    await expect(page.getByTestId('rappel-carte-meta')).toHaveCount(0);
    await expect(page.getByTestId('carte-credit-wa-reprendre')).toHaveCount(0);
  });

  test('🔴 aucune voie choisie d’avance : le clic sur la carte chez Meta ouvre l’étape suivante ; hors vente, la ligne de crédit est grisée, sur demande', async ({ page }) => {
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    await simuler(page, { etats: [{ etat: 'a_prendre', enVente: false }] });
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('qui-regle-meta')).toContainText('Quelle solution pour payer vos messages Meta ?');
    // La boutade et son clin d'œil, puis ce qui reste gratuit (Julien, 2026-12-18).
    await expect(page.getByTestId('qui-regle-meta')).toContainText('Eh oui, Meta facture chaque modèle que vous envoyez 💸');
    await expect(page.getByTestId('paiement-application-gratuite')).toHaveText('Si vous utilisez l’application WhatsApp Business, tous les envois que vous ferez depuis l’application continueront toutefois d’être gratuits.');
    // 🔴 Rien de choisi, rien de la suite tant que la question n'a pas de réponse (Julien, 2026-11-17 : le bouton de la
    // carte, déjà choisi d'avance, « ne faisait rien »).
    await expect(page.getByTestId('carte-meta-choisir')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('qui-regle-meta')).toHaveAttribute('data-statut', 'en_cours');
    await expect(page.getByTestId('question-compte')).toHaveCount(0);
    await expect(page.getByTestId('tunnel-numero-meta')).toHaveCount(0);
    // Le libellé de la voie est le bouton (2026-12-17) ; à côté, ce qu'il faut savoir et ses deux liens vers la vitrine
    // (lot 3a ; « Payer Meta » depuis le lot 4b), sans redire le titre.
    const carteMeta = page.getByTestId('carte-meta');
    await expect(page.getByTestId('carte-meta-choisir')).toHaveText('Je mettrai un moyen de paiement (Visa / Mastercard) sur mon compte Meta Business');
    await expect(carteMeta).toContainText('Vous le poserez après la connexion, avant vos premiers modèles.');
    await expect(carteMeta).not.toContainText('Je mettrai un moyen de paiement');
    // Depuis le lot 2 (2026-12-17), chacun ouvre sa fenêtre, qui garde le lien de sa fiche.
    await carteMeta.getByRole('button', { name: 'Pourquoi un moyen de paiement ?' }).click();
    await expect(page.getByTestId('fenetre-paiement').getByRole('link')).toHaveAttribute('href', /\/aide\/payer-meta-poser-votre-carte\/$/);
    await page.keyboard.press('Escape');
    await carteMeta.getByRole('button', { name: 'Qu’est-ce qu’un compte Meta Business ?' }).click();
    await expect(page.getByTestId('fenetre-compte-meta').getByRole('link')).toHaveAttribute('href', /\/aide\/ce-qu-il-faut-chez-meta\/$/);
    await page.keyboard.press('Escape');
    await page.getByTestId('carte-meta-choisir').click();
    await expect(page.getByTestId('carte-meta-choisir')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('qui-regle-meta')).toHaveAttribute('data-statut', 'fait');
    // La ligne de crédit passe en retrait (Julien, 2026-11-17).
    await expect(page.getByTestId('carte-credit-wa')).toHaveClass(/opacity-60/);
    await expect(page.getByTestId('tunnel-numero-meta').getByTestId('question-compte')).toContainText('Avez-vous un compte Meta Business ?');
    await expect(page.getByTestId('carte-credit-wa-ligne')).toHaveText('Sur demande : écrivez-nous depuis le Support.');
    await expect(page.getByTestId('carte-credit-wa-ligne').getByRole('link', { name: 'Support' })).toHaveAttribute('href', '/support');
    await expect(page.getByTestId('carte-credit-wa-grisee')).toBeDisabled();
    await expect(page.getByTestId('carte-credit-wa-prendre')).toHaveCount(0);
    // Sans droit à la ligne (la fenêtre du partenaire fermée), aucun avertissement sur la voie de la carte.
    await expect(page.getByTestId('carte-meta-avertissement-ligne')).toHaveCount(0);
  });

  test('🔴 la rangée de la carte : le bouton à gauche, la phrase et les deux liens à droite (Julien, 2026-12-17 : « on sait pas sur quoi cliquer »)', async ({ page }) => {
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    await simuler(page, { etats: [{ etat: 'a_prendre', enVente: false }] });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/connecter-whatsapp');
    const rangee = page.getByTestId('rangee-meta');
    const bouton = rangee.getByTestId('carte-meta-choisir');
    const infos = rangee.getByTestId('carte-meta');
    await expect(infos.getByTestId('carte-meta-liens').getByRole('button')).toHaveCount(2);
    const [b, i] = [await bouton.boundingBox(), await infos.boundingBox()];
    expect(b !== null && i !== null && b.x + b.width <= i.x).toBe(true);
    // Au téléphone : le bouton d'abord, son long titre passe à la ligne sans déborder.
    await page.setViewportSize({ width: 375, height: 812 });
    const [bt, it] = [await bouton.boundingBox(), await infos.boundingBox()];
    expect(bt !== null && it !== null && bt.y + bt.height <= it.y).toBe(true);
    expect(await bouton.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  });

  test('🔴 en Free, pas d’étape du paiement (Julien, 2026-12-17) : la formule, puis le numéro, sans lire l’état de la ligne', async ({ page }) => {
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    const s = await simuler(page, { offre: 'free' });
    await page.goto('/connecter-whatsapp');
    const numero = page.getByTestId('tunnel-numero-meta');
    await expect(numero).toContainText('Étape 2');
    await expect(numero.getByTestId('question-compte')).toContainText('Avez-vous un compte Meta Business ?');
    await expect(page.getByTestId('tunnel-formule')).toContainText('Formule Free choisie');
    // Free n'a que la carte chez Meta : la question n'apprendrait rien, la carte se dit une fois le numéro connecté.
    await expect(page.getByTestId('qui-regle-meta')).toHaveCount(0);
    await expect(page.getByTestId('carte-credit-wa')).toHaveCount(0);
    expect(s.lecturesEtat()).toBe(0);
  });

  test('🔴 une offre illisible garde l’étape du paiement : elle ne se saute que sur un état « free » lu', async ({ page }) => {
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    await simuler(page, { etats: [{ etat: 'a_prendre', enVente: false }] });
    // Posée après `simuler`, cette route passe avant la sienne : la lecture de l'offre tombe en panne.
    await page.route((url) => url.pathname.endsWith('/offre'), (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('qui-regle-meta')).toContainText('Quelle solution pour payer vos messages Meta ?');
    await expect(page.getByTestId('carte-meta-choisir')).toBeVisible();
  });

  test('🔴 numéro connecté en Free : ce qu’il reste à faire, un moyen de paiement, à la place des rangées du paiement (2026-12-17)', async ({ page }) => {
    await mockAccueil(page);
    await simuler(page, { offre: 'free' });
    await page.goto('/connecter-whatsapp');
    const rappel = page.getByTestId('rappel-carte-meta');
    await expect(rappel).toContainText('Ce qu’il vous reste à faire pour envoyer des messages via l’API : mettre un moyen de paiement');
    await expect(rappel).toContainText('Sans carte Visa ou Mastercard chez Meta, vos modèles ne partent pas (vos réponses dans les 24 h, si).');
    // Un numéro sans l'application : rien à dire de l'application.
    await expect(page.getByTestId('rappel-carte-meta-application')).toHaveCount(0);
    // « Sois pratico pratique » (Julien, 2026-12-17) : un bouton qui ouvre le Gestionnaire WhatsApp de Meta, la suite en
    // une ligne, plus de liste de cinq étapes.
    const bouton = rappel.getByTestId('rappel-carte-meta-bouton');
    await expect(bouton).toHaveText('Mettre un moyen de paiement');
    await expect(bouton).toHaveAttribute('href', 'https://business.facebook.com/wa/manage/home/');
    await expect(bouton).toHaveAttribute('target', '_blank');
    await expect(rappel.getByTestId('rappel-carte-meta-chemin')).toHaveText('Chez Meta : ⋮ sur votre compte WhatsApp, « Gérer les paramètres du compte », « Paramètres de paiement », puis « Ajouter un moyen de paiement ».');
    await expect(rappel.locator('li')).toHaveCount(0);
    await expect(page.getByTestId('qui-regle-meta')).toHaveCount(0);
  });

  test('🔴 numéro connecté avec sa carte, hors Free : le rappel au-dessus des rangées ; sur la ligne de crédit, aucun rappel', async ({ page }) => {
    await mockAccueil(page);
    await simuler(page, { etats: [{ etat: 'a_prendre', enVente: true, numeroAvecCarte: true }] });
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('rappel-carte-meta')).toBeVisible();
    await expect(page.getByTestId('qui-regle-meta')).toBeVisible();
    const avant = await page.getByTestId('rappel-carte-meta').evaluate((r) => {
      const q = document.querySelector('[data-testid="qui-regle-meta"]');
      return q !== null && (r.compareDocumentPosition(q) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    });
    expect(avant).toBe(true);
  });

  test('🔴 numéro connecté qui garde l’application : ses messages tapés dans l’application restent gratuits (Julien, 2026-12-17)', async ({ page }) => {
    await mockAccueil(page, { account: { coexistence: true } });
    await simuler(page, { offre: 'free' });
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('rappel-carte-meta-application')).toHaveText('Les messages que vous envoyez depuis l’application WhatsApp Business restent gratuits.');
    await expect(page.getByTestId('carte-credit-wa')).toHaveCount(0);
  });

  test('numéro connecté payé par la ligne de crédit : aucun rappel de carte', async ({ page }) => {
    await mockAccueil(page);
    await simuler(page, { etats: [{ etat: 'active', enVente: true }] });
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('carte-credit-wa')).toBeVisible();
    await expect(page.getByTestId('rappel-carte-meta')).toHaveCount(0);
  });

  test('🔴 un Pro en essai prend l’option tout de suite (lot 3v) : « Prendre l’option », jamais « Démarrer la formule Pro maintenant »', async ({ page }) => {
    // Le serveur dit un Pro dans ses 14 jours `a_prendre` (V1) : l'option se paie dès le début de l'essai.
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    const s = await simuler(page, { abonnement: ESSAI, etats: [{ etat: 'a_prendre', enVente: true }] });
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('carte-credit-wa-demarrer')).toHaveCount(0);
    await page.getByTestId('carte-credit-wa-prendre').click();
    await expect(page).toHaveURL(PAGE_STRIPE);
    expect([s.demarrages(), s.options]).toEqual([0, [{ places: 1, origine: 'connecter' }]]);
  });

  test('🔴 un Business en essai, l’option en vente : la raison du serveur, jamais « Prendre l’option » (lot 3v)', async ({ page }) => {
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    const s = await simuler(page, { offre: 'business', etats: [{ etat: 'essai', enVente: true }] });
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('carte-credit-wa-ligne')).toHaveText('L’option Ligne de crédit s’ouvre quand votre formule Business est confirmée.');
    await expect(page.getByTestId('carte-credit-wa-prendre')).toHaveCount(0);
    expect(s.options).toEqual([]);
  });

  test('🔴 un Pro en retard de paiement, l’option en vente : la raison du serveur, jamais « Prendre l’option » (lot 3v)', async ({ page }) => {
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    await simuler(page, { abonnement: { ...ESSAI, statut: 'en_retard', essaiFinLe: null }, etats: [{ etat: 'essai', enVente: true }] });
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('carte-credit-wa-ligne')).toHaveText('Le paiement de votre formule Pro est en retard : réglez-le, puis prenez l’option. Mettez à jour votre carte dans l’onglet Offre.');
    await expect(page.getByTestId('carte-credit-wa-prendre')).toHaveCount(0);
  });

  test('🔴 un Pro en essai, l’option hors vente : la carte grisée, sur demande, jamais « Démarrer la formule Pro maintenant » (rouge de la relecture du lot B)', async ({ page }) => {
    // Démarrer la formule Pro pour une option qui ne se prend pas : un prélèvement sur une promesse que rien ne tient.
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    const s = await simuler(page, { abonnement: ESSAI, etats: [{ etat: 'a_prendre', enVente: false }] });
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('carte-credit-wa-ligne')).toHaveText('Sur demande : écrivez-nous depuis le Support.');
    await expect(page.getByTestId('carte-credit-wa-grisee')).toBeDisabled();
    await expect(page.getByTestId('carte-credit-wa-demarrer')).toHaveCount(0);
    await expect(page.getByTestId('carte-credit-wa-prendre')).toHaveCount(0);
    expect(s.demarrages()).toBe(0);
  });

  test('🔴 un Business en essai, l’option hors vente : sur demande, jamais « il s’ouvre dès que… »', async ({ page }) => {
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    await simuler(page, { offre: 'business', etats: [{ etat: 'essai', enVente: false }] });
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('carte-credit-wa-ligne')).toHaveText('Sur demande : écrivez-nous depuis le Support.');
    await expect(page.getByTestId('carte-credit-wa-grisee')).toBeDisabled();
  });

  test('🔴 la formule payée et l’option en vente : « Prendre l’option » pour un numéro, et l’avertissement quand tous les numéros gardent l’application', async ({ page }) => {
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    const s = await simuler(page, { etats: [{ etat: 'a_prendre', enVente: true, avecApplication: true }] });
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('carte-credit-wa-avertissement')).toContainText('la ligne de crédit n’est pas possible avec l’application');
    await page.getByTestId('carte-credit-wa-prendre').click();
    await expect(page).toHaveURL(PAGE_STRIPE);
    expect(s.options).toEqual([{ places: 1, origine: 'connecter' }]);
  });

  test('🔴 au retour de Stripe, la prise reste fermée jusqu’à l’option écrite : « Votre ligne s’ouvre sous 24 h ouvrées. »', async ({ page }) => {
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    const s = await simuler(page, { etats: [{ etat: 'a_prendre', enVente: true }, { etat: 'a_prendre', enVente: true }, { etat: 'en_attente', enVente: true }] });
    await page.goto('/connecter-whatsapp?option=recue');
    await expect(page.getByTestId('carte-credit-wa-recue')).toContainText('Paiement de l’option reçu.');
    await expect(page.getByTestId('carte-credit-wa-ligne')).toHaveText('Votre ligne s’ouvre sous 24 h ouvrées.');
    await expect(page.getByTestId('carte-credit-wa-prendre')).toHaveCount(0);
    // La fenêtre du partenaire fermée (le serveur ne la dit pas ouverte) : pas de « Connecter mon numéro ».
    await expect(page.getByTestId('carte-credit-wa-connecter-ligne')).toHaveCount(0);
    // La ligne attendue, le guide de la carte chez Meta ne s'ouvre que d'un clic.
    await expect.poll(() => s.lecturesEtat(), { timeout: 10_000 }).toBeGreaterThanOrEqual(3);
    await expect(page.getByTestId('question-compte')).toHaveCount(0);
    await page.getByTestId('carte-meta-choisir').click();
    await expect(page.getByTestId('question-compte')).toBeVisible();
    expect(s.options).toEqual([]);
  });

  test('🔴 une option reprise (arrêtée) : au retour de Stripe, la prise reste fermée et l’écran relit jusqu’à la ligne relancée (jaune 1 du lot B)', async ({ page }) => {
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    const s = await simuler(page, { etats: [{ etat: 'arretee', enVente: true }, { etat: 'arretee', enVente: true }, { etat: 'active', enVente: true }] });
    await page.goto('/connecter-whatsapp?option=recue');
    await expect(page.getByTestId('carte-credit-wa-ligne')).toHaveText('Votre ligne s’ouvre sous 24 h ouvrées.');
    await expect(page.getByTestId('carte-credit-wa-reprendre')).toHaveCount(0);
    await expect.poll(() => s.lecturesEtat(), { timeout: 10_000 }).toBeGreaterThanOrEqual(3);
    await expect(page.getByTestId('carte-credit-wa-ligne')).toHaveText('Vos messages sont payés par votre ligne de crédit.');
    expect(s.options).toEqual([]);
  });

  test('🔴 une Entreprise : son contrat, sur demande, jamais le prix de l’option ni « avec la formule Pro ou Business » (jaune 9 du lot B)', async ({ page }) => {
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    await simuler(page, { offre: 'entreprise', etats: [{ etat: 'a_prendre', enVente: false }] });
    await page.goto('/connecter-whatsapp');
    const carte = page.getByTestId('carte-credit-wa');
    await expect(carte).toContainText('Vous payez vos messages chez Messaging Me, sans carte chez Meta, selon votre contrat Entreprise.');
    await expect(page.getByTestId('carte-credit-wa-ligne')).toHaveText('Sur demande : écrivez-nous depuis le Support.');
    await expect(carte).not.toContainText('30 €');
    await expect(carte).not.toContainText('avec la formule Pro ou Business');
  });

  test('🔴 un numéro connecté payé par sa carte : la carte du moyen de paiement chez Meta est mise en avant (jaune 4 du lot B)', async ({ page }) => {
    await mockAccueil(page, { inscription: { complete: {} } });
    await simuler(page, { etats: [{ etat: 'a_prendre', enVente: true }] });
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('carte-meta')).toHaveClass(/border-ink-900/);
    await expect(page.getByTestId('carte-credit-wa')).toHaveClass(/border-ink-200/);
  });

  test('un paiement abandonné : rien n’a été débité pour l’option, et la prise se représente', async ({ page }) => {
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    await simuler(page, { etats: [{ etat: 'a_prendre', enVente: true }] });
    await page.goto('/connecter-whatsapp?option=abandon');
    await expect(page.getByTestId('carte-credit-wa-abandon')).toContainText('rien n’a été débité pour l’option');
    await expect(page.getByTestId('carte-credit-wa-prendre')).toBeVisible();
  });

  test('🔴 un numéro connecté dont l’option est arrêtée : les deux chemins, et la carte chez Meta rouvre le guide', async ({ page }) => {
    await mockAccueil(page, { inscription: { complete: {} } });
    const s = await simuler(page, { etats: [{ etat: 'arretee', enVente: true }] });
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('numero-connecte')).toBeVisible();
    await expect(page.getByTestId('carte-credit-wa-ligne')).toHaveText('Vos envois par la ligne de crédit sont arrêtés, votre solde est conservé.');
    await expect(page.getByTestId('question-compte')).toHaveCount(0);
    await page.getByTestId('carte-meta-choisir').click();
    await expect(page.getByTestId('question-compte')).toBeVisible();
    await page.getByTestId('carte-credit-wa-reprendre').click();
    await expect(page).toHaveURL(PAGE_STRIPE);
    expect(s.options).toEqual([{ places: 1, origine: 'connecter' }]);
  });

  test('🔴 un numéro connecté avec sa carte, l’option à prendre : le texte validé à la place de « Prendre l’option » (décision de Julien du 2026-11-13)', async ({ page }) => {
    // Meta refuse qu'un compte que nous servons déjà en direct repasse par la fenêtre du partenaire (#2494156) : la carte
    // ne vend plus l'option à ce numéro.
    await mockAccueil(page, { inscription: { complete: {} } });
    const s = await simuler(page, { etats: [{ etat: 'a_prendre', enVente: true, numeroAvecCarte: true }] });
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('numero-connecte')).toBeVisible();
    await expect(page.getByTestId('carte-credit-wa-ligne')).toHaveText(NUMERO_AVEC_CARTE);
    await expect(page.getByTestId('carte-credit-wa-numero-carte').getByRole('link', { name: 'Support' })).toHaveAttribute('href', '/support');
    await expect(page.getByTestId('carte-credit-wa-prendre')).toHaveCount(0);
    expect(s.options).toEqual([]);
  });

  test('🔴 un numéro connecté avec sa carte, l’option déjà payée : le texte validé, jamais « sous 24 h ouvrées » ni une reconnexion', async ({ page }) => {
    await mockAccueil(page, { inscription: { complete: {} } });
    await simuler(page, { etats: [{ etat: 'en_attente', enVente: true, numeroAvecCarte: true }] });
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('carte-credit-wa-ligne')).toHaveText(NUMERO_AVEC_CARTE);
    await expect(page.getByTestId('carte-credit-wa-connecter-ligne')).toHaveCount(0);
    await expect(page.getByTestId('ligne-numero')).toHaveCount(0);
  });

  test('un numéro connecté, l’option payée, le serveur ne le dit pas connecté avec sa carte : la ligne s’ouvre sous 24 h, comme avant', async ({ page }) => {
    await mockAccueil(page, { inscription: { complete: {} } });
    await simuler(page, { etats: [{ etat: 'en_attente', enVente: true }] });
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('carte-credit-wa-ligne')).toHaveText('Votre ligne s’ouvre sous 24 h ouvrées.');
    await expect(page.getByTestId('carte-credit-wa-numero-carte')).toHaveCount(0);
  });

  test('🔴 la ligne rechargée : les trois étapes faites, le montant chargé dit, et la recharge reste possible', async ({ page }) => {
    await mockAccueil(page, { inscription: { complete: {} } });
    await simuler(page, { etats: [{ etat: 'active', enVente: true }], soldeMicroEur: 50_000_000 });
    await page.goto('/connecter-whatsapp');
    for (const e of ['option', 'numero', 'credit']) await expect(page.getByTestId(`fil-ligne-${e}`)).toHaveAttribute('data-statut', 'fait');
    await expect(page.getByTestId('fil-ligne-credit')).toContainText('Ligne de crédit chargée : 50,00');
    await expect(page.getByTestId('recharge-ligne-wa_50')).toBeVisible();
    await expect(page.getByTestId('fil-ligne-credit')).not.toContainText('Avant vos premiers modèles');
  });

  test('🔴 un numéro connecté sur une ligne active : la confirmation, puis la recharge, plus ni l’option ni la carte chez Meta (essai 263)', async ({ page }) => {
    await mockAccueil(page, { inscription: { complete: {} } });
    await simuler(page, { etats: [{ etat: 'active', enVente: true }] });
    await page.goto('/connecter-whatsapp?option=recue');
    // Plus de bandeau qui redit l'étape (Julien, 2026-11-16) : les étapes l'une sous l'autre, la recharge dans l'étape 3.
    await expect(page.getByTestId('ligne-confirmee')).toHaveCount(0);
    await expect(page.getByTestId('carte-credit-wa-ligne')).toHaveText('Vos messages sont payés par votre ligne de crédit.');
    // La suite, recharger (Julien, 2026-11-16 : « au lieu de me reparler de l'option que j'ai payée »).
    await expect(page.getByTestId('fil-ligne-credit')).toContainText('Avant vos premiers modèles');
    await expect(page.getByTestId('fil-ligne-credit').getByTestId('recharge-ligne')).toBeVisible();
    await expect(page.getByTestId('recharge-ligne-solde')).toContainText('Solde : 0,00');
    await expect(page.getByTestId('recharge-ligne-wa_50')).toHaveText('Recharger 50 € HT');
    await expect(page.getByTestId('recharge-ligne-wa_500')).toBeVisible();
    // Le fil : l'option et le numéro faits, la recharge en cours.
    await expect(page.getByTestId('fil-ligne-numero')).toHaveAttribute('data-statut', 'fait');
    await expect(page.getByTestId('fil-ligne-credit')).toHaveAttribute('data-statut', 'en_cours');
    await expect(page.getByTestId('carte-credit-wa-recue')).toHaveCount(0);
    await expect(page.getByTestId('carte-meta')).toHaveCount(0);
    await expect(page.getByTestId('carte-meta-choisir')).toHaveCount(0);
    await expect(page.getByTestId('question-compte')).toHaveCount(0);
  });

  test('🔴 garder l’application après la carte : deux lignes, sans la note du moyen de paiement (Julien, 2026-12-17)', async ({ page }) => {
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    await simuler(page);
    await page.goto('/connecter-whatsapp');
    await page.getByTestId('carte-meta-choisir').click();
    await page.getByTestId('question-compte-non').click();
    await page.getByTestId('question-application-oui').click();
    await page.getByTestId('question-meme-numero-oui').click();
    // On y vient en ayant choisi la carte : la note qui le redisait est partie avec le blabla.
    await expect(page.getByTestId('note-carte-application')).toHaveCount(0);
    await expect(page.getByTestId('coexistence-sans-compte')).toBeVisible();
    await expect(page.getByTestId('coexistence-numero')).toBeVisible();
  });
});

/**
 * LA FENÊTRE DU PARTENAIRE (lot E du Crédit WhatsApp) : « Connecter mon numéro » ouvre la fenêtre de Meta avec
 * la solution du partenaire, que la configuration de la connexion rend à cet espace. Le faux SDK retient les options de
 * `FB.login` ; la fin dit au serveur que la connexion s'est faite par la ligne. Textes validés par Julien le 2026-11-09.
 */
const SDK_QUI_RETIENT = 'window.FB={init:function(){},login:function(cb,o){window.__optionsFb=o;setTimeout(function(){cb({authResponse:{code:"code-e2e"}})},10)}};';
const CONNECTE = { connected: true, wabaId: 'w-e2e', phoneNumberId: 'pn-e2e', displayPhoneNumber: '+33 6 00 00 00 00' };

test('🔴 « Pourquoi un moyen de paiement ? » : les trois catégories aux prix de la grille, les 1 000 réponses, sa date (lot 2)', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  await simuler(page, { etats: [{ etat: 'a_prendre', enVente: true }] });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-liens').getByRole('button', { name: 'Pourquoi un moyen de paiement ?' }).click();
  const f = page.getByTestId('fenetre-paiement');
  const p = GRILLE_META_FRANCE.prix;
  // Les prix de la copie de la grille, jamais écrits à la main.
  await expect(f.getByTestId('fenetre-paiement-marketing')).toContainText(prixEnEuros(p.marketing, 'fr'));
  await expect(f.getByTestId('fenetre-paiement-utility')).toContainText(prixEnEuros(p.utility, 'fr'));
  await expect(f.getByTestId('fenetre-paiement-authentication')).toContainText(prixEnEuros(p.authentication, 'fr'));
  await expect(f.getByTestId('fenetre-paiement-franchise')).toHaveText(`1 000 réponses gratuites par mois et par numéro, puis ${prixEnEuros(p.service, 'fr')} la réponse`);
  await expect(f.getByTestId('fenetre-paiement-date')).toHaveText(`Tarifs de Meta en France au ${dateDeLaGrille(GRILLE_META_FRANCE.enVigueurLe, 'fr')}.`);
  await expect(f.getByTestId('fenetre-paiement-ligne')).toBeVisible();
  await expect(f.getByRole('link', { name: 'Poser votre carte, pas à pas' })).toHaveAttribute('href', /\/aide\/payer-meta-poser-votre-carte\/$/);
  await page.keyboard.press('Escape');
  await expect(f).toHaveCount(0);
});

test('« Pourquoi un moyen de paiement ? » hors vente : la ligne de crédit n’y est pas proposée (relecture du lot 2)', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  await simuler(page, { etats: [{ etat: 'a_prendre', enVente: false }] });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-liens').getByRole('button', { name: 'Pourquoi un moyen de paiement ?' }).click();
  await expect(page.getByTestId('fenetre-paiement-franchise')).toBeVisible();
  await expect(page.getByTestId('fenetre-paiement-ligne')).toHaveCount(0);
});

test('🔴 la carte gardée dans l’onglet ne survit pas au paiement de l’option : au retour de Stripe, le fil de la ligne (relecture du lot 1, 2026-12-17)', async ({ page }) => {
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
  await simuler(page, { etats: [{ etat: 'a_prendre', enVente: true }] });
  await page.goto('/connecter-whatsapp');
  await page.getByTestId('carte-meta-choisir').click();
  await expect(page.getByTestId('question-compte')).toBeVisible();
  // Il change d'avis et prend l'option : Stripe revient, l'option payée, la fenêtre du partenaire ouverte.
  await simuler(page, { etats: [{ etat: 'en_attente', enVente: true, fenetrePartenaire: true }] });
  await page.goto('/connecter-whatsapp?option=recue');
  await expect(page.getByTestId('fil-ligne-numero')).toBeVisible();
  await expect(page.getByTestId('tunnel-numero-meta')).toHaveCount(0);
  await expect(page.getByTestId('carte-meta-avertissement-ligne')).toHaveCount(0);
});

test.describe('Connecter WhatsApp : la fenêtre du partenaire', () => {
  test('🔴 l’option payée : « Connecter mon numéro » ouvre la fenêtre de Meta par la solution, et la fin le dit au serveur', async ({ page }) => {
    await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_QUI_RETIENT }));
    const posts: unknown[] = [];
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: CONNECTE, posts } });
    await simuler(page, { etats: [{ etat: 'en_attente', enVente: true, fenetrePartenaire: true }], solution: 'sol-e2e' });
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('carte-credit-wa-ligne')).toHaveText('Connectez votre numéro, Meta ne vous facturera pas. Votre ligne s’ouvre ensuite sous 24 h ouvrées.');
    // 🔴 L'option payée, la voie de la carte chez Meta n'est plus proposée (Julien, 2026-11-16, essai 263 : « pourquoi tu
    // laisses encore le choix alors qu'on vient de la choisir ») : ni son bouton, ni son guide, ni son avertissement.
    await expect(page.getByTestId('carte-meta-choisir')).toHaveCount(0);
    await expect(page.getByTestId('carte-meta')).toHaveCount(0);
    await expect(page.getByTestId('question-compte')).toHaveCount(0);
    await expect(page.getByTestId('carte-meta-avertissement-ligne')).toHaveCount(0);
    // « Votre numéro, ou le nôtre ? » (lot 3v) : le sien reçoit la phrase validée de Julien AVANT la fenêtre.
    // L'option payée (essai 263) : la confirmation, puis l'étape suivante en titre.
    await expect(page.getByTestId('ligne-confirmee')).toHaveCount(0);
    // Le tunnel visible (Julien, 2026-11-16) : l'option faite, le numéro en cours, la recharge à venir.
    await expect(page.getByTestId('fil-ligne-option')).toHaveAttribute('data-statut', 'fait');
    await expect(page.getByTestId('fil-ligne-option')).toContainText('Option ligne de crédit payée');
    await expect(page.getByTestId('fil-ligne-numero')).toHaveAttribute('data-statut', 'en_cours');
    await expect(page.getByTestId('fil-ligne-credit')).toHaveAttribute('data-statut', 'a_venir');
    await expect(page.getByTestId('fil-ligne-numero').getByTestId('ligne-numero')).toContainText('Quel numéro voulez-vous connecter ?');
    // Les réponses disent ce que la personne a ou n'a pas (Julien, 2026-11-13).
    await expect(page.getByTestId('ligne-numero-mien')).toHaveText('J’utilise un numéro existant');
    await expect(page.getByTestId('ligne-numero-notre')).toHaveText('J’ai besoin d’un numéro');
    await expect(page.getByTestId('carte-credit-wa-connecter-ligne')).toHaveCount(0);
    await page.getByTestId('ligne-numero-mien').click();
    await expect(page.getByTestId('ligne-numero-application')).toHaveText('Votre numéro sert déjà dans WhatsApp ou dans l’application WhatsApp Business ? Avec la ligne de crédit, il n’y marchera plus : vos clients vous écriront dans Messaging Me, et vous leur répondrez là (la console ou votre IA). Pour garder l’application : « Je mettrai un moyen de paiement (Visa / Mastercard) sur mon compte Meta Business », ou un numéro de chez nous.');
    await expect(page.getByTestId('ligne-numero-application')).not.toContainText('quitter');
    // Ce qu'il faut chez Meta, comme sur les autres voies : le compte Meta Business sans carte, et son numéro avec le
    // téléphone qui reçoit le code (jaune de la relecture du lot 4a-3).
    const prerequis = page.getByTestId('prerequis-meta');
    await expect(prerequis).toContainText('Avant de commencer, chez Meta');
    await expect(prerequis.locator('li')).toHaveCount(3);
    await expect(prerequis.locator('li').nth(0)).toContainText('sans carte chez Meta');
    await expect(prerequis.locator('li').nth(2)).toHaveText('Votre numéro, et le téléphone qui le porte : Meta y envoie un code, par SMS ou par appel.');
    const bouton = page.getByTestId('carte-credit-wa-connecter-ligne');
    await expect(bouton).toHaveText('Connecter mon numéro');
    await expect(bouton).toBeEnabled();
    await bouton.click();
    // L'écoute attend 6 s un message de la fenêtre avant d'envoyer le code seul.
    await expect.poll(() => posts.length, { timeout: 15_000 }).toBe(1);
    expect(posts[0]).toEqual({ code: 'code-e2e', parLaLigne: true });
    const options = await page.evaluate(() => (window as unknown as { __optionsFb?: { extras?: unknown } }).__optionsFb);
    expect(options?.extras).toEqual({ setup: { solutionID: 'sol-e2e' }, featureType: '', sessionInfoVersion: '3' });
  });

  // Une Entreprise connectée en direct, avec sa carte chez Meta : Meta refuse qu'elle se reconnecte par la fenêtre du
  // partenaire (#2494156, essai 257). L'ancien lien de notre équipe (`?reconnexion=entreprise`) ne propose plus rien
  // (décision de Julien du 2026-11-13).
  test('🔴 une Entreprise connectée avec sa carte : le texte validé, plus de « sur demande » ni de reconnexion, même par l’ancien lien de notre équipe', async ({ page }) => {
    await mockAccueil(page, { inscription: { complete: {} } });
    await simuler(page, { offre: 'entreprise', etats: [{ etat: 'a_prendre', enVente: false, numeroAvecCarte: true }], solution: 'sol-e2e' });
    await page.goto('/connecter-whatsapp?reconnexion=entreprise');
    await expect(page.getByTestId('numero-connecte')).toBeVisible();
    await expect(page.getByTestId('carte-credit-wa-ligne')).toHaveText(NUMERO_AVEC_CARTE);
    await expect(page.getByTestId('carte-credit-wa-connecter-ligne')).toHaveCount(0);
    await expect(page.getByTestId('carte-credit-wa-grisee')).toHaveCount(0);
  });

  test('une Entreprise connectée que le serveur ne dit pas connectée avec sa carte (une API d’avant, une lecture du numéro en panne) : « sur demande », comme avant', async ({ page }) => {
    await mockAccueil(page, { inscription: { complete: {} } });
    await simuler(page, { offre: 'entreprise', etats: [{ etat: 'a_prendre', enVente: false }], solution: 'sol-e2e' });
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('numero-connecte')).toBeVisible();
    await expect(page.getByTestId('carte-credit-wa-ligne')).toHaveText('Sur demande : écrivez-nous depuis le Support.');
    await expect(page.getByTestId('carte-credit-wa-numero-carte')).toHaveCount(0);
  });

  test('🔴 la fenêtre du partenaire ouverte : l’autre réponse ne démonte pas la connexion en cours', async ({ page }) => {
    // Un SDK dont la fenêtre ne rend jamais la main : la connexion reste en cours (jaune de la relecture du lot 3v-1).
    await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.FB={init:function(){},login:function(){}};' }));
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: CONNECTE, posts: [] } });
    await simuler(page, { etats: [{ etat: 'en_attente', enVente: true, fenetrePartenaire: true }], solution: 'sol-e2e' });
    await page.goto('/connecter-whatsapp');
    await page.getByTestId('ligne-numero-mien').click();
    await expect(page.getByTestId('ligne-numero-notre')).toBeEnabled();
    await page.getByTestId('carte-credit-wa-connecter-ligne').click();
    await expect(page.getByTestId('carte-credit-wa-connecter-ligne')).toBeDisabled();
    // Fenêtre ouverte : les gestes qui démonteraient « J’utilise un numéro existant » sont fermés, et son parcours reste monté.
    await expect(page.getByTestId('ligne-numero-notre')).toBeDisabled();
    await expect(page.getByTestId('ligne-numero-mien')).toBeDisabled();
    await expect(page.getByTestId('ligne-numero-mien-suite')).toBeVisible();
  });

  test('🔴 une Entreprise sans numéro : son texte, la même question, sans la voie de la carte chez Meta, et « J’utilise un numéro existant » mène à la fenêtre du partenaire', async ({ page }) => {
    await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_QUI_RETIENT }));
    const posts: unknown[] = [];
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: CONNECTE, posts } });
    await simuler(page, { offre: 'entreprise', etats: [{ etat: 'a_prendre', enVente: false, fenetrePartenaire: true }], solution: 'sol-e2e' });
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('carte-credit-wa-ligne')).toHaveText('Connectez votre numéro, Meta ne vous facturera pas. Votre ligne s’ouvre ensuite sous 24 h ouvrées.');
    await expect(page.getByTestId('ligne-numero')).toBeVisible();
    await expect(page.getByTestId('carte-credit-wa-grisee')).toHaveCount(0);
    // Sa ligne comprise dans son contrat : la confirmation, et plus de voie de la carte chez Meta (essai 263).
    await expect(page.getByTestId('fil-ligne-option')).toContainText('Ligne de crédit comprise dans votre contrat');
    await expect(page.getByTestId('carte-meta-choisir')).toHaveCount(0);
    await expect(page.getByTestId('question-compte')).toHaveCount(0);
    await page.getByTestId('ligne-numero-mien').click();
    const bouton = page.getByTestId('carte-credit-wa-connecter-ligne');
    await expect(bouton).toBeEnabled();
    await bouton.click();
    await expect.poll(() => posts.length, { timeout: 15_000 }).toBe(1);
    expect(posts[0]).toEqual({ code: 'code-e2e', parLaLigne: true });
  });
});

test.describe('Connecter WhatsApp : le numéro fourni par la fenêtre du partenaire (lot 3v)', () => {
  test('🔴 « J’ai besoin d’un numéro » : le numéro fourni, la fenêtre de Meta ouverte par la solution du partenaire, la fin par la ligne', async ({ page }) => {
    await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_QUI_RETIENT }));
    const posts: unknown[] = [];
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: CONNECTE, posts } });
    await simuler(page, { etats: [{ etat: 'en_attente', enVente: true, fenetrePartenaire: true }], solution: 'sol-e2e' });
    // Le numéro fourni, déjà attribué (inclus en Pro), et le code que l'Asterisk a capté.
    const json = (b: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    await page.route('**/api/backend/tenants/*/connexion-numero', (route) => route.fulfill(json({
      etat: { fourni: '+441235619343', code: null, connecte: null, abonnement: null, inclusDansLePro: true }, empreinte: '0123456789abcdef',
    })));
    await page.route('**/api/backend/tenants/*/numero-fourni**', (route) => route.fulfill(json({ numero: '+441235619343', code: '345679', codeRecuLe: '2026-11-10T10:00:00.000Z' })));
    await page.goto('/connecter-whatsapp');
    await page.getByTestId('ligne-numero-notre').click();
    await expect(page.getByTestId('numero-fourni')).toHaveText('+441235619343');
    // Ni la phrase du sien, ni la voie de la carte chez Meta : un seul parcours écoute la fenêtre.
    await expect(page.getByTestId('ligne-numero-application')).toHaveCount(0);
    await expect(page.getByTestId('question-compte')).toHaveCount(0);
    // Les conditions chez Meta, sans la carte que la ligne remplace (jaune 4 de la relecture du lot 3v).
    const prerequis = page.getByTestId('prerequis-meta');
    await expect(prerequis).toContainText('sans carte chez Meta');
    await expect(prerequis).not.toContainText('votre carte');
    await expect(prerequis).not.toContainText('moyen de paiement');
    const bouton = page.getByTestId('ouvrir-fenetre-meta');
    await expect(bouton).toBeEnabled();
    await bouton.click();
    await expect.poll(() => posts.length, { timeout: 15_000 }).toBe(1);
    expect(posts[0]).toEqual({ code: 'code-e2e', parLaLigne: true });
    const options = await page.evaluate(() => (window as unknown as { __optionsFb?: { extras?: unknown } }).__optionsFb);
    expect(options?.extras).toEqual({ setup: { solutionID: 'sol-e2e' }, featureType: '', sessionInfoVersion: '3' });
  });

  test('🔴 « J’ai besoin d’un numéro », sa fenêtre ouverte : « J’utilise un numéro existant » ne démonte pas son parcours', async ({ page }) => {
    await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.FB={init:function(){},login:function(){}};' }));
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: CONNECTE, posts: [] } });
    await simuler(page, { etats: [{ etat: 'en_attente', enVente: true, fenetrePartenaire: true }], solution: 'sol-e2e' });
    const json = (b: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    await page.route('**/api/backend/tenants/*/connexion-numero', (route) => route.fulfill(json({
      etat: { fourni: '+441235619343', code: null, connecte: null, abonnement: null, inclusDansLePro: true }, empreinte: '0123456789abcdef',
    })));
    await page.route('**/api/backend/tenants/*/numero-fourni**', (route) => route.fulfill(json({ numero: '+441235619343', code: null, codeRecuLe: null })));
    await page.goto('/connecter-whatsapp');
    await page.getByTestId('ligne-numero-notre').click();
    await page.getByTestId('ouvrir-fenetre-meta').click();
    await expect(page.getByTestId('ouvrir-fenetre-meta')).toBeDisabled();
    await expect(page.getByTestId('ligne-numero-mien')).toBeDisabled();
    await expect(page.getByTestId('numero-fourni')).toHaveText('+441235619343');
  });
});

test('🔴 au retour de Stripe d’un numéro fourni payé, « J’ai besoin d’un numéro » reprend, par la ligne (jaune 6 de la relecture du lot 3v)', async ({ page }) => {
  await page.route('https://connect.facebook.net/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_QUI_RETIENT }));
  const posts: unknown[] = [];
  await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: CONNECTE, posts } });
  await simuler(page, { offre: 'business', etats: [{ etat: 'en_attente', enVente: true, fenetrePartenaire: true }], solution: 'sol-e2e' });
  const json = (b: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
  await page.route('**/api/backend/tenants/*/connexion-numero', (route) => route.fulfill(json({
    etat: { fourni: '+441235619343', code: null, connecte: null, abonnement: { statut: 'actif', periodeFin: null } }, empreinte: '0123456789abcdef',
  })));
  await page.route('**/api/backend/tenants/*/numero-fourni**', (route) => route.fulfill(json({ numero: '+441235619343', code: '345679', codeRecuLe: '2026-11-10T10:00:00.000Z' })));
  // Une variante d'avant gardée dans l'onglet ne fait pas sortir le numéro par l'application.
  await page.addInitScript(() => { try { window.localStorage.setItem('mba.numero-variante.t-e2e', 'fourni_application'); } catch { /* rien */ } });
  await page.goto('/connecter-whatsapp?abonnement=recu');
  await expect(page.getByTestId('ligne-numero-notre')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('numero-fourni')).toHaveText('+441235619343');
  await expect(page.getByTestId('question-compte')).toHaveCount(0);
  await page.getByTestId('ouvrir-fenetre-meta').click();
  await expect.poll(() => posts.length, { timeout: 15_000 }).toBe(1);
  expect(posts[0]).toEqual({ code: 'code-e2e', parLaLigne: true });
});

test.describe('Accueil : « Qui paie vos messages à Meta ? »', () => {
  test('🔴 sans numéro : une seule carte, « Continuer la mise en service », ni la question du paiement ni la fenêtre de Meta (2026-11-17)', async ({ page }) => {
    await mockAccueil(page, { account: SANS_NUMERO, inscription: { complete: {} } });
    await simuler(page, { etats: [{ etat: 'a_prendre', enVente: true }] });
    await page.goto('/accueil');
    await expect(page.getByTestId('continuer-mise-en-service')).toHaveAttribute('href', '/connecter-whatsapp');
    await expect(page.getByTestId('qui-regle-meta')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Connecter mon compte WhatsApp' })).toHaveCount(0);
    await expect(page.getByTestId('connecter-coexistence')).toHaveCount(0);
    await page.getByTestId('continuer-mise-en-service').click();
    await expect(page.getByTestId('qui-regle-meta')).toHaveAttribute('data-statut', 'en_cours');
  });

  test('un numéro connecté : pas de cartes sur l’Accueil', async ({ page }) => {
    await mockAccueil(page, { inscription: { complete: {} } });
    await simuler(page);
    await page.goto('/accueil');
    await expect(page.getByTestId('qui-regle-meta')).toHaveCount(0);
  });
});
