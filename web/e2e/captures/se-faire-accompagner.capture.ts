import { test, expect, type Page } from '../aide/test';
import { mockAccueil } from '../support/accueil';
import { NAVIGATEUR, REGLAGES_ACCUEIL, capturer, chiffresAccueil, communs, langue, type Locale } from './donnees-demo';

/**
 * « SE FAIRE ACCOMPAGNER » (lot 4 du CSM virtuel, livraison 4.6 b) : les captures de la fiche du même nom. Quatre étapes :
 * le panneau ouvert par « Me faire accompagner », le cadre et la flèche tirés d'une phrase du CSM, l'accord qu'il demande,
 * et le bouton de rendez-vous sous une demande à l'équipe. Une séance simulée : rien n'est construit, rien n'est envoyé.
 */
const CLE = 'se-faire-accompagner';
const LE = '2026-12-10T10:00:00.000Z';
const SANS_NUMERO = {
  hasNumber: false, phoneNumberId: null, number: null, numberStatus: null, codeVerificationStatus: null,
  status: { dot: 'grey', label: 'Aucun numéro', reason: 'Aucun numéro connecté.' },
};

/** Les textes de la séance, dans la langue de la capture. */
const TEXTES: Readonly<Record<Locale, {
  demande: string; question: string; guide: string; accord: string; equipe: string; solution: string; horsCatalogue: string;
}>> = {
  fr: {
    demande: 'Je voudrais que mes clients prennent rendez-vous sur WhatsApp.',
    horsCatalogue: 'Je voudrais relier mon logiciel de caisse à WhatsApp.',
    question: 'Bonne idée. Une question pour commencer : vos clients réservent-ils déjà en ligne, avec un outil comme Calendly ?',
    guide: 'Tout part de votre numéro : [branchez votre numéro WhatsApp](repere:brancher_numero), puis je vous montre la suite.',
    accord: 'J’ai lu vos derniers messages : je prépare le scénario de rendez-vous, avec votre accord.',
    equipe: 'C’est parti à l’équipe Messaging Me, avec votre besoin. Vous pouvez aussi prendre rendez-vous avec elle, juste en dessous.',
    solution: 'Prise de rendez-vous sur WhatsApp',
  },
  en: {
    demande: 'I would like my customers to book appointments on WhatsApp.',
    horsCatalogue: 'I would like to connect my point-of-sale software to WhatsApp.',
    question: 'Good idea. One question to start: do your customers already book online, with a tool like Calendly?',
    guide: 'Everything starts with your number: [connect your WhatsApp number](repere:brancher_numero), then I will show you what comes next.',
    accord: 'I read your latest messages: I am preparing the appointment scenario, with your consent.',
    equipe: 'It went to the Messaging Me team, with your need. You can also book a meeting with them, just below.',
    solution: 'Appointment booking on WhatsApp',
  },
};

const client = (id: string, texte: string) => ({ id, role: 'client', texte, le: LE });
const csm = (id: string, texte: string) => ({ id, role: 'csm', texte, le: LE });
const outil = (id: string, nom: string, o: Record<string, unknown> = {}) => ({
  id, role: 'outil', outil: nom, etat: 'fait', erreur: false, ecran: null, emmener: null, montrer: null, le: LE, ...o,
});

/** La séance que le panneau lit à son ouverture, et rien d'autre : aucun pas ne part. */
async function seance(page: Page, locale: Locale, fil: unknown[], accord: unknown = null, horsCatalogue = false): Promise<void> {
  // Un besoin hors du catalogue n'a ni solution proposée ni choisie : la fiche n'en porte que la demande.
  const fiche = horsCatalogue
    ? { demande: TEXTES[locale].horsCatalogue, niveaux_proposes: [], niveau_choisi: null }
    : { demande: TEXTES[locale].demande, niveaux_proposes: [{ titre: TEXTES[locale].solution }], niveau_choisi: 1 };
  await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
  await page.route('**/api/backend/**', async (route) => {
    const url = route.request().url();
    if (!url.includes('/csm/seance')) return route.fallback();
    return route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({
        seance: {
          id: 's-demo', fil, fiche, en_cours: false, suite_due: false, accord,
          budget: { offert_restant_eur: 8.4, sur_credit: false }, prochain_outil: null, ouverte: true,
        },
      }),
    });
  });
}

async function accueil(page: Page, locale: Locale): Promise<void> {
  await langue(page, locale);
  await mockAccueil(page, { account: SANS_NUMERO, settings: REGLAGES_ACCUEIL });
  await chiffresAccueil(page);
}

for (const locale of ['fr', 'en'] as Locale[]) {
  const T = TEXTES[locale];
  test.describe(locale, () => {
    test.use(NAVIGATEUR[locale]);

    test(`${CLE} (${locale}) : le panneau ouvert`, async ({ page }) => {
      await accueil(page, locale);
      await seance(page, locale, [client('c1', T.demande), csm('m1', T.question)]);
      await communs(page);
      await page.goto('/accueil');
      await expect(page.getByTestId('csm-message-csm')).toBeVisible();
      // 1. « Aide », en haut à droite, et « Me faire accompagner » coché : le panneau à côté de l'écran, une question à la fois.
      await page.getByTestId('menu-aide').click();
      await capturer(page, CLE, 1, locale, undefined, 'haut', page.getByTestId('bouton-csm'));
    });

    test(`${CLE} (${locale}) : le cadre tiré de sa phrase`, async ({ page }) => {
      await accueil(page, locale);
      await seance(page, locale, [client('c1', T.demande), csm('m1', T.guide)]);
      await communs(page);
      await page.goto('/accueil');
      await expect(page.getByTestId('accueil-sans-numero')).toBeVisible();
      // La phrase liée entoure la carte et tire la flèche, comme à l'arrivée du message.
      await page.getByTestId('csm-message-csm').locator('[data-repere="brancher_numero"]').click();
      await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', 'accueil-sans-numero');
      // 2. L'endroit exact, entouré, la flèche partie de la phrase du CSM.
      await capturer(page, CLE, 2, locale, undefined, 'haut', page.getByTestId('accueil-sans-numero'));
    });

    test(`${CLE} (${locale}) : l’accord`, async ({ page }) => {
      await accueil(page, locale);
      await seance(page, locale, [client('c1', T.demande), csm('m1', T.accord)], {
        appel_id: 'a1', outil: 'create_scenario', arguments: '{"name":"Rendez-vous WhatsApp"}', destination: null,
        raison: 'ecriture_apres_lecture', fiche_jointe: null,
      });
      await communs(page);
      await page.goto('/accueil');
      await expect(page.getByTestId('csm-accord')).toBeVisible();
      // 3. L'accord : « Autoriser » ou « Refuser », le détail de ce qui partira.
      await capturer(page, CLE, 3, locale, undefined, 'haut', page.getByTestId('csm-accorder'));
    });

    test(`${CLE} (${locale}) : l’équipe et le rendez-vous`, async ({ page }) => {
      await accueil(page, locale);
      await seance(page, locale, [
        client('c1', T.horsCatalogue),
        outil('o1', 'contact_support', { rendez_vous: 'https://rdv.exemple.test/equipe' }),
        csm('m1', T.equipe),
      ], null, true);
      await communs(page);
      await page.goto('/accueil');
      await expect(page.getByTestId('csm-rendez-vous')).toBeVisible();
      // 4. Un besoin hors du catalogue : la demande partie à l'équipe, et le bouton de rendez-vous.
      await capturer(page, CLE, 4, locale, undefined, 'haut', page.getByTestId('csm-rendez-vous'));
    });
  });
}
