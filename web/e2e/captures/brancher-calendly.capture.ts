import { test, expect } from '../aide/test';
import { NAVIGATEUR, REGLAGES_DEMO, capturer, communs, langue, type Locale } from './donnees-demo';
import { bloc, centrer, ouvrir, simulerEditeur } from './editeur-demo';

/**
 * « Brancher Calendly » : le volet Calendly de Tools > Intégrations et son guide (étape 1), le jeton collé juste avant
 * « Brancher Calendly » (étape 2), le lien Calendly dans le bouton d'un message rapide (étape 3, à part : la simulation de
 * l'éditeur répond à toutes les requêtes), puis l'automation « un rendez-vous Calendly est pris » (étape 4). Les états sont ceux
 * de la carte (`web/lib/api-calendly.ts`) ; rien n'est branché, rien n'est envoyé, le jeton est inventé.
 */
const CLE = 'brancher-calendly';
const VIDE = { disponible: true, comptes: [] };
/** Un compte d'organisation branché depuis trois jours, qui reçoit des réservations. */
const BRANCHE = {
  disponible: true,
  comptes: [{
    compteId: '6b0f5c2e-3a41-4d8e-9c1a-2f7d8e9b4a10', nom: 'Votre école', portee: 'organization', abonnementEtat: 'actif',
    jetonRefuse: false, brancheLe: '2026-12-01T09:00:00.000Z', derniereReceptionLe: '2026-12-04T10:12:00.000Z',
    rdvSeptJours: 12, ignores: 0, dernierIgnoreLe: null,
  }],
};
const SCENARIO = { id: 'wf-rdv', name: { fr: 'Confirmer le rendez-vous', en: 'Confirm the meeting' }, graph: { nodes: [], edges: [] } };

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
        if (chemin.endsWith('/integrations/calendly') && req.method() === 'GET') return json(etat);
        if (chemin.endsWith('/integrations/calendly')) return json(etat);
        if (chemin.endsWith('/automations')) return json({ automations: [] });
        if (chemin.endsWith('/workflows')) return json({ workflows: [{ ...SCENARIO, name: SCENARIO.name[locale] }] });
        if (chemin.endsWith('/settings')) return json({ ...REGLAGES_DEMO, hubspotPortalConnecte: false, hubspotChoixValideLe: null });
        if (chemin.endsWith('/account-status')) return json({ hasNumber: true, hubspotPortal: { connected: false } });
        if (chemin.endsWith('/integrations/batch')) return json({ branche: false });
        if (chemin.endsWith('/user-fields')) return json({ fields: [] });
        if (chemin.endsWith('/templates')) return json({ templates: [] });
        return json({});
      });
      await communs(page);
      await page.goto('/integrations#integration-calendly');
      const carte = page.getByTestId('integration-calendly');
      await expect(carte.getByTestId('calendly-jeton')).toBeVisible();

      // 1. Le volet Calendly déplié, sans compte : le guide qui dit où créer le jeton et quels droits cocher.
      await capturer(page, CLE, 1, locale, page.getByTestId('volet-calendly'), 'haut', carte.getByTestId('calendly-guide'));

      // 2. Le jeton collé (inventé), juste avant « Brancher Calendly ». Rien n'est branché.
      await carte.getByTestId('calendly-jeton').fill('eyJraWQiOiJkZW1vIiwidHlwIjoiUEFUIn0.jeton-de-demonstration-invente');
      const brancher = carte.getByTestId('calendly-brancher');
      await expect(brancher).toBeEnabled();
      await capturer(page, CLE, 2, locale, carte, 'bas', brancher);

      // 4. Automations : « un rendez-vous Calendly est pris » lance le scénario qui confirme le rendez-vous. Le choix
      // n'est offert qu'avec un compte branché.
      etat = BRANCHE;
      await page.goto('/automations');
      await page.getByTestId('automation-add').click();
      const formulaire = page.getByTestId('automation-form');
      await page.getByTestId('automation-name').fill(locale === 'fr' ? 'Confirmation du rendez-vous' : 'Meeting confirmation');
      const declencheur = page.getByTestId('automation-trigger');
      await expect(declencheur.locator('option[value="calendly_rdv_pris"]')).toHaveCount(1);
      await declencheur.selectOption('calendly_rdv_pris');
      await page.getByTestId('automation-workflow').selectOption('wf-rdv');
      await capturer(page, CLE, 4, locale, formulaire, 'haut', declencheur);
    });
  });
}

/** L'étape 3 : le message rapide qui porte le lien Calendly dans son bouton, la marque s'y ajoute à l'envoi. */
const LIEN = {
  fr: { corps: 'Merci ! Choisissez votre créneau avec votre conseiller.', texte: 'Prendre rendez-vous', nom: 'Prise de rendez-vous' },
  en: { corps: 'Thank you! Pick your slot with your adviser.', texte: 'Book a meeting', nom: 'Meeting booking' },
} as const;
const URL_CALENDLY = 'https://calendly.com/votre-ecole/entretien';

for (const locale of ['fr', 'en'] as Locale[]) {
  test.describe(`${locale} (étape 3)`, () => {
    // Double densité : la capture est cadrée sur 640 x 400 autour de sa flèche (`capturer`), soit 1 280 x 800 pixels.
    test.use({ ...NAVIGATEUR[locale], deviceScaleFactor: 2 });

    test(`${CLE} étape 3 (${locale})`, async ({ page }) => {
      const l = LIEN[locale];
      await langue(page, locale);
      await simulerEditeur(page, {
        nodes: [bloc('n1', 'quick_message', 0, 80, { body: l.corps, lienActif: true, lienTexte: l.texte, lienUrl: URL_CALENDLY, quickReplies: [] })],
        edges: [],
      }, l.nom);
      await ouvrir(page);
      const adresse = page.getByTestId('quick-node-lien-url');
      await centrer(adresse);
      await capturer(page, CLE, 3, locale, undefined, 'haut', adresse, true);
    });
  });
}
