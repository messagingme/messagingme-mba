import { test, expect } from '../aide/test';
import { NAVIGATEUR, capturer, communs, langue, REGLAGES_DEMO, type Locale } from './donnees-demo';
import { LIMITES_DEMO, OFFRE_PRO } from './offre-demo';

/**
 * « Répartir les conversations en groupes » : la carte Groupes de Compte & équipe, le détail d'un groupe ouvert par
 * « Modifier », l'Inbox où un groupe garde une conversation, et la section « Affectation et visibilité » de Paramètres.
 * Rien n'est enregistré.
 */
const CLE = 'repartir-les-conversations-en-groupes';

const OFFRE_BUSINESS = { ...OFFRE_PRO, offre: 'business', fonctions: OFFRE_PRO.grille.business.fonctions, limites: LIMITES_DEMO.business };
const membre = (id: string, name: string, role: string) => ({
  id, email: `${name.split(' ')[0]!.toLowerCase()}@votre-marque.test`, name, role, disabled: false, pending: false,
  createdAt: '2026-09-01T00:00:00.000Z', lastLoginAt: '2026-12-01T08:00:00.000Z',
});
const USERS = [membre('u1', 'Léa Martin', 'admin'), membre('u2', 'Tom Lefèvre', 'agent'), membre('u3', 'Inès Petit', 'agent'), membre('u4', 'Hugo Bernard', 'manager')];
const dans = (u: (typeof USERS)[number], poids = 100) => ({ userId: u.id, nom: u.name, role: u.role, poids, desactive: false });
const GROUPES = [
  { id: 'g1', nom: 'Sinistres', regle: 'hasard', conversations: 2, membres: [dans(USERS[1]!), dans(USERS[2]!, 50), dans(USERS[3]!)] },
  { id: 'g2', nom: 'Résiliations', regle: 'tour_de_role', conversations: 0, membres: [dans(USERS[1]!), dans(USERS[2]!)] },
];
const REGLES = {
  agentsPeuventReaffecter: false, managersHorsGroupes: true, visibiliteAgents: 'entreprise', visibiliteAgentsNonAffectees: true,
  visibiliteManagers: 'entreprise', visibiliteManagersNonAffectees: true,
};
const conv = (id: string, nom: string, apercu: string, heure: string, autres: Record<string, unknown> = {}) => ({
  id, waId: `336399801${id.slice(1).padStart(2, '0')}`, profileName: nom, lastPreview: apercu,
  lastMessageAt: `2026-10-21T${heure}:00Z`, controlOwner: 'app_human', unread: false, curseur: `2026-10-21T${heure}:00Z`,
  signaleeMain: false, assignedTo: null, assignedToName: null, assignedGroup: null, assignedGroupName: null, ...autres,
});
const CONVERSATIONS = [
  conv('c1', 'Léa Martin', 'Je voudrais déclarer un dégât des eaux', '08:42', { unread: true, assignedGroup: 'g1', assignedGroupName: 'Sinistres' }),
  conv('c2', 'Hugo Bernard', 'Ma déclaration est-elle bien arrivée ?', '07:58', { assignedGroup: 'g1', assignedGroupName: 'Sinistres' }),
  conv('c3', 'Chloé Garnier', 'Je souhaite résilier mon contrat', '07:31', { assignedTo: 'u2', assignedToName: 'Tom Lefèvre' }),
];
const MESSAGES = [
  { id: 'm1', direction: 'in', type: 'text', body: 'Bonjour, je voudrais déclarer un dégât des eaux', buttonPayload: null, createdAt: '2026-10-21T08:40:00Z' },
  { id: 'm2', direction: 'out', type: 'text', body: 'Votre demande est transmise à notre équipe Sinistres, un conseiller vous répond.', buttonPayload: null, createdAt: '2026-10-21T08:41:00Z', status: 'read' },
  { id: 'm3', direction: 'in', type: 'text', body: 'Merci, j’ai des photos si besoin', buttonPayload: null, createdAt: '2026-10-21T08:42:00Z' },
];

for (const locale of ['fr', 'en'] as Locale[]) {
  test.describe(locale, () => {
    test.use(NAVIGATEUR[locale]);

    test(`${CLE} (${locale})`, async ({ page }) => {
      await langue(page, locale);
      await communs(page);
      await page.route('**/api/backend/**', async (route) => {
        const url = new URL(route.request().url());
        const chemin = url.pathname.replace('/api/backend', '');
        const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
        if (chemin.endsWith('/offre')) return json(OFFRE_BUSINESS);
        if (chemin.endsWith('/users')) return json({ users: USERS });
        if (chemin.endsWith('/nom')) return json({ nom: 'Votre marque' });
        if (chemin.endsWith('/groupes')) return json({ groupes: GROUPES });
        if (chemin.endsWith('/regles-affectation')) return json(REGLES);
        if (chemin.endsWith('/settings/agents-peuvent-prendre')) return json({ actif: true });
        if (chemin.endsWith('/settings')) return json(REGLAGES_DEMO);
        if (/\/conversations\/counts/.test(chemin)) {
          return json({
            tout: 3, aTraiter: 1, aTraiterNonLues: 1, urgentes: 0, signalees: 0, archivees: 0, traitees: 0, nonAffectees: 0, voitNonAffectees: true,
            parMembre: [{ userId: 'u1', nom: 'Léa Martin', n: 0, nonLues: 0 }, { userId: 'u2', nom: 'Tom Lefèvre', n: 1, nonLues: 0 },
              { userId: 'u3', nom: 'Inès Petit', n: 0, nonLues: 0 }, { userId: 'u4', nom: 'Hugo Bernard', n: 0, nonLues: 0 }],
            parGroupe: [{ groupeId: 'g2', nom: 'Résiliations', n: 0, nonLues: 0 }, { groupeId: 'g1', nom: 'Sinistres', n: 2, nonLues: 1 }],
          });
        }
        if (/\/conversations\/c1\/messages/.test(chemin)) {
          return json({ messages: MESSAGES, windowOpen: true, controlOwner: 'app_human', waId: '33639980101', lastInboundAt: '2026-10-21T08:42:00Z' });
        }
        if (/\/conversations\/membres-affectables/.test(chemin)) {
          return json({ membres: USERS.map((u) => ({ id: u.id, nom: u.name })), groupes: GROUPES.map((g) => ({ id: g.id, nom: g.nom })) });
        }
        if (/\/conversations$/.test(chemin)) return json({ conversations: CONVERSATIONS });
        return json({});
      });

      // 1. La carte Groupes de Compte & équipe : chaque groupe, sa règle, ses membres, et ses deux boutons.
      await page.goto('/admin');
      await expect(page.getByTestId('groupe-g1')).toBeVisible();
      await capturer(page, CLE, 1, locale, page.getByTestId('carte-groupes'), 'haut', page.getByTestId('groupe-creer'));

      // 2. « Modifier » : le détail du groupe, ses membres, sa règle et le poids de chaque agent.
      await page.getByTestId('groupe-g1').getByTestId('groupe-modifier').click();
      await expect(page.getByTestId('groupe-edition')).toBeVisible();
      await page.getByTestId('groupe-poids-u3').fill('70');
      await capturer(page, CLE, 2, locale, page.getByTestId('groupe-edition'), 'haut', page.getByTestId('groupe-enregistrer'));

      // 3. L'Inbox : la conversation que le groupe garde, son badge, et la ligne du groupe sous « Affectation ».
      await page.goto('/inbox');
      await expect(page.getByTestId('dossier-groupe-g1')).toBeVisible();
      await page.getByRole('button', { name: locale === 'fr' ? /^Ouvrir la conversation$/ : /^Open (the )?conversation$/ }).first().click();
      await expect(page.getByTestId('assignment-badge')).toBeVisible();
      await capturer(page, CLE, 3, locale, undefined, 'haut', page.getByTestId('assignment-badge'));

      // 4. Paramètres > Général : « Affectation et visibilité », un choix changé, prêt à enregistrer.
      await page.goto('/parametres');
      await expect(page.getByTestId('param-regles-affectation')).toBeVisible();
      await page.getByTestId('param-visibilite-agents-groupes').check();
      await capturer(page, CLE, 4, locale, page.getByTestId('param-regles-affectation'), 'haut', page.getByTestId('param-regles-enregistrer'));
    });
  });
}
