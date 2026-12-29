import { test, expect } from '../aide/test';
import { REGLAGES_ACCUEIL, chiffresAccueil, type Locale } from './donnees-demo';
import { mockAccueil } from '../support/accueil';
import { ECRAN, LEA, OFFRE_AGENCE, TEXTES, boutique, chezLeClient, connecteEnTantQue, cout, entreeChez, etape, ia, ligneDuCompte, sansNotreNom, simulerAgence } from './agences-demo';

/**
 * « Gérer les clients de mon agence » : la liste et ce qui attend l'agence, l'espace d'un client ouvert, sa formule, son IA, la
 * recharge du crédit, puis ce qu'un client a coûté. Rien n'est changé, rien n'est payé.
 */
const CLE = 'gerer-les-clients-de-mon-agence';
const AGENCE = { role: 'agence', suspendue: false };
const compte = (locale: Locale) => ({
  number: '+33 6 39 98 01 10', verifiedName: TEXTES[locale].boutiques[0], ownerBusinessName: TEXTES[locale].boutiques[0], phoneNumberId: 'pn-demo',
  status: { dot: 'green', label: 'Compte opérationnel', reason: 'Numéro connecté, qualité verte.', en: { label: 'Account operational', reason: 'Number connected, green quality.' } },
});

/** L'agence un jour ordinaire : cinq clients, de quoi payer le mois qui vient. */
const ordinaire = (locale: Locale) => ({
  agence: AGENCE, offre: OFFRE_AGENCE,
  clients: [
    boutique(locale, 0, 'pro', { ia: ia('illimite', 14) }), boutique(locale, 1, 'solo', { ia: ia('budget', 20, 13) }), boutique(locale, 2, 'solo'),
    boutique(locale, 3, 'pro', { ia: ia('budget', 30, 9) }), boutique(locale, 4, 'base', { numero: null }),
  ],
  lignes: [
    ligneDuCompte(locale, 'client', 1, 'solo', 1_000, '2027-01-03'), ligneDuCompte(locale, 'client', 0, 'pro', 4_900, '2027-01-14'),
    ligneDuCompte(locale, 'client', 2, 'solo', 1_000, '2027-01-18'), ligneDuCompte(locale, 'client', 3, 'pro', 3_000, '2027-01-21'),
  ],
  couts: [
    cout(locale, 0, 'mois', 'pro', 49), cout(locale, 0, 'ia', 'agent', 14), cout(locale, 3, 'mois', 'pro', 30), cout(locale, 3, 'ia', 'agent', 21),
    cout(locale, 1, 'mois', 'solo', 10), cout(locale, 1, 'ia', 'agent', 7), cout(locale, 2, 'mois', 'solo', 10),
  ],
});

for (const locale of ['fr', 'en'] as Locale[]) {
  const t = TEXTES[locale];
  test.describe(locale, () => {
    test.use(ECRAN(locale));

    test(`${CLE} (${locale}) : où en est chacun`, async ({ page }) => {
      // Les cinq états du guide, un par client : en service, crédit insuffisant, IA à l'arrêt, numéro coupé, à mettre en service.
      await simulerAgence(page, locale, {
        agence: AGENCE, soldeEuros: 4, manque: { le: '2027-01-14T10:00:00.000Z', centimes: 8_500 },
        clients: [
          boutique(locale, 0, 'pro'), boutique(locale, 1, 'solo', { sansCredit: true }), boutique(locale, 2, 'solo', { ia: ia('budget', 20) }),
          boutique(locale, 3, 'pro', { numero: { numero: '+33 6 39 98 01 13', etat: 'coupe', statutMeta: 'BANNED' } }), boutique(locale, 4, 'base', { numero: null }),
        ],
        lignes: [
          ligneDuCompte(locale, 'client', 0, 'pro', 4_900, '2027-01-14'), ligneDuCompte(locale, 'client', 1, 'solo', 1_000, null, { sansCredit: true }),
          ligneDuCompte(locale, 'client', 2, 'solo', 1_000, '2027-01-18'), ligneDuCompte(locale, 'client', 3, 'pro', 3_000, '2027-01-21'),
        ],
      });
      await connecteEnTantQue(page, LEA, 'Léa Martin');
      await page.goto('/clients');
      const besoin = page.getByTestId('clients-a-regler');
      await expect(besoin.getByRole('listitem')).toHaveCount(4);
      await expect(page.getByTestId('chiffre-credit')).toBeVisible();
      // 1. « Besoin de vous », et l'état de chacun.
      await etape(page, CLE, 1, locale, besoin, { contexte: page.locator('header').first(), vue: { width: 1440, height: 900 }, curseur: null });
    });

    test(`${CLE} (${locale}) : l’espace d’un client`, async ({ page }) => {
      await mockAccueil(page, { account: compte(locale), settings: REGLAGES_ACCUEIL });
      await chiffresAccueil(page);
      await simulerAgence(page, locale, {
        agence: chezLeClient(),
        // Un espace en service : « Bien démarrer » n'a plus rien à lui proposer.
        autres: (chemin) => (chemin.endsWith('/demarrage') ? { numero: true, outil: true, scenarioOuCampagne: true, agent: true, bulle: true } : undefined),
      });
      await connecteEnTantQue(page, LEA, 'Léa Martin');
      await entreeChez(page, t.boutiques[0]);
      await page.goto('/accueil');
      const retour = page.getByTestId('bandeau-agence-retour');
      await expect(retour).toBeVisible();
      await sansNotreNom(page);
      // 2. La console du client, à la marque de l'agence, et le retour à sa liste.
      await etape(page, CLE, 2, locale, retour, { contexte: page.locator('header').first() });
    });

    test(`${CLE} (${locale}) : sa formule et son IA`, async ({ page }) => {
      await simulerAgence(page, locale, ordinaire(locale));
      await connecteEnTantQue(page, LEA, 'Léa Martin');
      await page.goto('/clients');
      await page.getByTestId('client-gerer-t-1').click();
      const fiche = page.getByTestId('client-fiche');
      await expect(fiche).toBeVisible();
      // 3. « Gérer » : la formule se change dans la liste.
      await etape(page, CLE, 3, locale, page.getByTestId('client-formule-t-1'), { contexte: fiche.locator('div.rounded-carte').first() });
      // 4. « Régler l'IA » : un budget donné une fois.
      await page.getByTestId('client-ia-regler-t-1').click();
      const fenetre = page.getByTestId('clients-ia');
      const budget = page.getByTestId('client-ia-choix-budget');
      await page.getByTestId('client-ia-montant').fill('20');
      await etape(page, CLE, 4, locale, budget.locator('xpath=../..'), { contexte: fenetre.locator('div.rounded-carte').first(), curseur: budget });
    });

    test(`${CLE} (${locale}) : le crédit et les coûts`, async ({ page }) => {
      await simulerAgence(page, locale, ordinaire(locale));
      await connecteEnTantQue(page, LEA, 'Léa Martin');
      await page.goto('/agence');
      await page.getByTestId('agence-montant-100').click();
      await expect(page.getByTestId('agence-recharger')).toBeEnabled();
      // 5. La recharge, sous ce qu'il reste.
      await etape(page, CLE, 5, locale, page.getByTestId('agence-recharger'), { contexte: page.getByTestId('agence-credit') });
      // 6. « Vos coûts », la recherche sur un client.
      await page.getByTestId('couts-mot').fill(t.boutiques[0]);
      await expect(page.getByTestId('couts-total')).toContainText('63');
      await etape(page, CLE, 6, locale, page.getByTestId('couts-mot'), { contexte: page.getByTestId('agence-couts'), vue: { width: 1440, height: 900 } });
    });
  });
}
