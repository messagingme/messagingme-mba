import { test, expect, type Page } from './aide/test';

/**
 * L'HISTORIQUE DES SÉANCES DU CSM (plan `docs/superpowers/plans/2026-12-21-csm-historique.md` ; Julien : « garder
 * l'historique de ces conversations, et un bouton de recherche pour chercher à l'intérieur »). À API simulée, panneau
 * ouvert : l'icône ouvre la liste, la recherche part au serveur, un clic rouvre la séance et descend au message trouvé.
 */
const AG = 't-e2e';
const PRO = ['inbox', 'scenarios', 'statistiques', 'email', 'console', 'assistants'];
const limites = { utilisateurs: 3, admins: null, contacts: null, envoisModelesMois: null, automations: null, suppressionsJour: null, adressesWebhook: 5, journalWebhooksJours: 30, conservationJours: 90, commissionPct: 20, badge: false, numeroInclus: true };
const OFFRE = {
  offre: 'pro', fonctions: PRO, limites, usage: { envoisModelesMois: 0, contacts: 0, automations: 0, membres: 1 },
  grille: { free: { fonctions: [], limites }, pro: { fonctions: PRO, limites }, entreprise: { fonctions: PRO, limites } }, upgradeUrl: 'https://console.e2e.test/offre',
};

const LE = '2026-12-20T10:00:00.000Z';
type Entree = Record<string, unknown>;
const seance = (id: string, fil: Entree[], o: Record<string, unknown> = {}) => ({
  id, fil, fiche: null, en_cours: false, suite_due: false, accord: null,
  budget: { offert_restant_eur: 10, sur_credit: false }, prochain_outil: null, ouverte: true, ...o,
});
const client = (id: string, texte: string): Entree => ({ id, role: 'client', texte, le: LE });
const csm = (id: string, texte: string): Entree => ({ id, role: 'csm', texte, le: LE });

/** Une ancienne séance assez longue pour que son début et son bas ne tiennent pas ensemble dans le panneau. */
const ANCIENNE = [
  client('a1', 'Je veux relancer les paniers abandonnés'),
  csm('a2', 'Ouvrez les **Paramètres** de la boutique : je vous montre où.'),
  ...Array.from({ length: 30 }, (_, i) => (i % 2 === 0
    ? client(`a${i + 3}`, `Question numéro ${i + 3}, assez longue pour occuper la place d’une vraie question dans le fil du panneau.`)
    : csm(`a${i + 3}`, `Réponse numéro ${i + 3}, assez longue elle aussi pour occuper la place d’une vraie réponse du CSM dans le fil.`))),
];
const ELEMENT_ANCIEN = {
  id: 's-ancienne', titre: 'Je veux relancer les paniers abandonnés', maj_le: '2026-12-18T15:05:00.000Z', ouverte: false,
  extrait: null, entree_id: null,
};
const ELEMENT_COURANT = {
  id: 's-courante', titre: 'Un agent hors horaires', maj_le: LE, ouverte: true, extrait: null, entree_id: null,
};

async function monter(page: Page, o: {
  historique?: Array<Record<string, unknown>>; occupe?: number;
  /** La réouverture échoue ; ou la séance à l'écran est déjà fermée (rouverte ailleurs, dans un autre onglet). */
  rouvrirEchoue?: true; dejaFermee?: true;
} = {}) {
  const vu = { recherches: [] as string[], rouvertes: [] as string[] };
  let courante = o.occupe === undefined
    ? seance('s-courante', [client('c1', 'Un agent hors horaires'), csm('m1', 'Je regarde votre espace.')])
    : seance('s-courante', [client('c1', 'Un agent hors horaires')], { suite_due: true });
  let enTravail = o.occupe;
  await page.addInitScript(() => {
    window.localStorage.setItem('mba.session', JSON.stringify({ token: 't', email: 'lea@e2e.test', role: 'admin', tenantId: 't-e2e' }));
    window.sessionStorage.setItem('mm.csm.ouvert', '1');
  });
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    // ⚠️ AVANT le motif `/csm/seance`, que `/csm/seances` contient.
    if (url.includes('/csm/seances')) {
      const q = new URL(url).searchParams.get('q') ?? '';
      vu.recherches.push(q);
      const tous = o.historique ?? [ELEMENT_COURANT, ELEMENT_ANCIEN];
      if (q === '') return json({ seances: tous });
      return json({
        seances: [{ ...ELEMENT_ANCIEN, extrait: { avant: 'Ouvrez les ', trouve: 'Paramètres', apres: ' de la boutique : je vous montre où.' }, entree_id: 'a2' }],
      });
    }
    if (url.includes('/csm/seance')) {
      if (url.endsWith('/rouvrir')) {
        vu.rouvertes.push(url);
        if (o.rouvrirEchoue) return json({ error: 'La séance n’a pas pu être rouverte.' }, 500);
        courante = seance('s-ancienne', ANCIENNE);
        return json({ seance: courante });
      }
      if (url.endsWith('/fermer')) {
        courante = seance('s-neuve', []);
        return o.dejaFermee ? json({ error: 'séance introuvable ou déjà fermée', code: 'introuvable' }, 404) : route.fulfill({ status: 204 });
      }
      if (url.endsWith('/pas')) {
        if (enTravail !== undefined) {
          await new Promise((r) => setTimeout(r, enTravail));
          enTravail = undefined;
          courante = seance('s-courante', [client('c1', 'Un agent hors horaires'), csm('m1', 'Je regarde votre espace.')]);
        }
        return json({ seance: courante, suite: false });
      }
      return json({ seance: courante });
    }
    if (url.endsWith('/me')) return json({ email: 'lea@e2e.test', name: 'Léa', role: 'admin' });
    if (url.endsWith('/offre')) return json(OFFRE);
    if (url.endsWith('/demarrage')) return json({ numero: false, outil: false, scenarioOuCampagne: false, agent: false, bulle: false });
    if (url.endsWith('/account-status')) return json({ hasNumber: false, number: null });
    if (url.includes('/unread-count')) return json({ count: 0 });
    if (url.includes('/agent-requetes')) return json({ requetes: [], champs: [], catalogue: { fiche: [], contact: ['wa_id'], systeme: [], entetesReserves: [] } });
    if (url.includes('/agent-sources')) return json({ sources: [] });
    if (url.includes('/workflows')) return json({ workflows: [] });
    if (url.includes('/user-fields')) return json({ fields: [] });
    if (url.includes('/settings')) return json({ mbaEnabled: false, rcsEnabled: false, hubspotListsEnabled: false, campaignsPaused: false });
    return json({});
  });
  return vu;
}

test.describe(`L’historique des séances du CSM (${AG})`, () => {
  test('l’icône ouvre la liste, la recherche part avec q, l’extrait met le mot en gras', async ({ page }) => {
    const vu = await monter(page);
    await page.goto('/connecteurs');
    await expect(page.getByTestId('csm-message-csm').last()).toHaveText('Je regarde votre espace.');
    await page.getByTestId('csm-historique').click();
    await expect(page.getByTestId('csm-historique-element')).toHaveCount(2);
    await expect(page.getByTestId('csm-historique-element').first()).toContainText('en cours');
    await expect(page.getByTestId('csm-saisie')).toHaveCount(0);

    await page.getByTestId('csm-historique-recherche').fill('parametres');
    await expect(page.getByTestId('csm-historique-element')).toHaveCount(1);
    await expect.poll(() => vu.recherches.at(-1)).toBe('parametres');
    await expect(page.getByTestId('csm-historique-extrait').locator('strong')).toHaveText('Paramètres');
  });

  test('🔴 un clic rouvre la séance, revient au fil et descend au message trouvé, surligné', async ({ page }) => {
    const vu = await monter(page);
    await page.goto('/connecteurs');
    await expect(page.getByTestId('csm-message-csm').last()).toHaveText('Je regarde votre espace.');
    await page.getByTestId('csm-historique').click();
    await page.getByTestId('csm-historique-recherche').fill('parametres');
    await expect(page.getByTestId('csm-historique-element')).toHaveCount(1);
    await page.getByTestId('csm-historique-element').click();

    await expect.poll(() => vu.rouvertes).toEqual([expect.stringContaining('/csm/seance/s-ancienne/rouvrir')]);
    await expect(page.getByTestId('csm-historique-liste')).toHaveCount(0);
    const trouve = page.locator('[data-entree="a2"]');
    await expect(trouve).toHaveAttribute('data-trouve', '1');
    await expect(trouve).toBeInViewport();
    // Le bas du fil n'a pas pris le dessus : le dernier message est hors de la vue.
    await expect(page.locator('[data-entree="a32"]')).not.toBeInViewport();
  });

  test('🔴 l’icône est désactivée pendant un pas en vol', async ({ page }) => {
    await monter(page, { occupe: 4000 });
    await page.goto('/connecteurs');
    await expect(page.getByTestId('csm-travaille')).toBeVisible();
    await expect(page.getByTestId('csm-historique')).toBeDisabled();
    await expect(page.getByTestId('csm-travaille')).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByTestId('csm-historique')).toBeEnabled();
  });

  test('🔴 une réouverture qui échoue se voit : retour au fil, l’erreur affichée', async ({ page }) => {
    await monter(page, { rouvrirEchoue: true });
    await page.goto('/connecteurs');
    await expect(page.getByTestId('csm-message-csm').last()).toHaveText('Je regarde votre espace.');
    await page.getByTestId('csm-historique').click();
    await page.getByTestId('csm-historique-element').last().click();
    await expect(page.getByTestId('csm-erreur')).toContainText('La séance n’a pas pu être rouverte.');
    await expect(page.getByTestId('csm-message-csm').last()).toHaveText('Je regarde votre espace.');
  });

  test('🔴 « + » sur une séance déjà fermée ailleurs ouvre quand même la séance neuve', async ({ page }) => {
    await monter(page, { dejaFermee: true });
    await page.goto('/connecteurs');
    await expect(page.getByTestId('csm-message-csm').last()).toHaveText('Je regarde votre espace.');
    await page.getByTestId('csm-nouvelle').click();
    await expect(page.getByTestId('csm-message-csm')).toHaveCount(0);
    await expect(page.getByTestId('csm-erreur')).toHaveCount(0);
  });

  test('historique vide : la phrase qui le dit, avec les 30 jours', async ({ page }) => {
    await monter(page, { historique: [] });
    await page.goto('/connecteurs');
    await page.getByTestId('csm-historique').click();
    await expect(page.getByTestId('csm-historique-vide')).toContainText('effacée au bout de 30 jours');
  });
});
