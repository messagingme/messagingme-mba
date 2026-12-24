import { test, expect, type Page } from './aide/test';
import { CHEMIN_CSM, cleDeReglageReserve, cleDObjetASupprimer, OBJETS_CSM, TESTID_CSM } from '../lib/partage/cibles-console';

/**
 * LES DERNIERS GESTES DE LA PERSONNE À RECEVOIR LEUR FLÈCHE (2026-12-24, plan `2026-12-24-fleches-et-demandes-floues.md`) :
 * ce que seul un navigateur voit. Quatre de ces boutons n'existent pas à l'arrivée sur leur page (un menu fermé, un détail
 * replié, une fiche pliée, des contacts pas cochés) : l'adresse que le CSM ouvre doit les faire apparaître. 🔴 Aucun de ces
 * gestes ne supprime rien de lui-même : la personne clique, et sa confirmation reste.
 */
const LE = '2026-12-24T10:00:00.000Z';
const A = '0b0e6f3e-7a55-4c57-9d3b-3a5d5c0f8a11';
const B = '1c1f7a4f-8b66-4d68-8e4c-4b6e6d1a9b22';
const INCONNU = '2d2a8b50-9c77-4e79-9f5d-5c7f7e2bac33';
const scenario = (id: string, name: string) => ({ id, name, nodeCount: 2, createdAt: LE, updatedAt: LE });
const contact = (id: string, nom: string) => ({
  id, phoneE164: '+33612345678', bsuid: null, externalId: null, profileName: nom, optInStatus: 'opted_in', fields: {}, tags: [], createdAt: LE, blockedAt: null,
});
const WEBHOOK = {
  id: A, name: 'Devis du site', enabled: true, code: 'ab12cd34', url: 'https://exemple.fr/w/ab12cd34', hasSecret: true, mapping: [], createContact: true,
  workflowId: null, startNodeId: null, cooldownSeconds: null, optIn: true, lastPayload: { tel: '+33612345678' }, lastReceivedAt: LE, contactsCreated: 0, createdAt: LE,
};
const AGENT = {
  id: A, label: 'Conseiller', status: 'draft', mentionIa: 'Assistant automatique.', modele: 'modele-test', maxTours: 8, maxAppelsOutils: 12,
  budgetMicroEur: 30000, inactiviteMinutes: 30, contactInconnu: 'lecture_seule', ficheVersion: 1,
  contenu: { nom: '', objectif: '', ton: '', personnalite: '', reglesTransfert: '', sorties: [] },
};
const fiche = (id: string, titre: string) => ({ id, titre, corps: 'Du lundi au vendredi.', source: { type: 'manuel' }, sourceUrl: null, derniereLectureAt: null, updatedAt: LE });
const membre = (id: string, name: string, o: object = {}) => ({ id, email: `${name}@e2e.test`, name, role: 'agent', disabled: false, pending: false, createdAt: LE, lastLoginAt: null, ...o });

/** Rend chaque appel qui n'est pas une lecture : un geste montré n'en fait partir aucun. */
async function monter(page: Page): Promise<string[]> {
  const ecritures: string[] = [];
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), { token: 'e2e-token', email: 'moi@e2e.test', role: 'admin', tenantId: 't-e2e' });
  await page.route('**/api/backend/**', async (route) => {
    const chemin = new URL(route.request().url()).pathname;
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (route.request().method() !== 'GET' && !/\/(ecran|journal|trace)/.test(chemin)) ecritures.push(`${route.request().method()} ${chemin}`);
    if (chemin.endsWith('/workflows')) return json({ workflows: [scenario(A, 'Relance devis'), scenario(B, 'Accueil')] });
    if (chemin.endsWith(`/workflows/${B}`)) return json({ workflow: { ...scenario(B, 'Accueil'), graph: { nodes: [], edges: [] } }, departs: null });
    if (chemin.endsWith('/webhooks')) return json({ webhooks: [WEBHOOK] });
    if (chemin.endsWith('/user-fields')) return json({ fields: [] });
    if (chemin.endsWith('/templates')) return json({ templates: [] });
    if (chemin.endsWith('/flows')) return json({ flows: [] });
    if (chemin.endsWith('/tags')) return json({ tags: [] });
    const lue = /\/contacts\/([^/]+)\/fiche$/.exec(chemin);
    if (lue) return lue[1] === A ? json({ contact: contact(A, 'Anna Vip') }) : lue[1] === B ? json({ contact: contact(B, 'Bruno Martin') }) : json({ error: 'contact inconnu' }, 404);
    if (chemin.endsWith('/contacts/count')) return json({ count: 40 });
    if (chemin.endsWith('/contacts')) return json({ contacts: [contact(B, 'Bruno Martin')], total: 40 });
    if (chemin.endsWith('/knowledge')) return json({ fiches: [fiche(INCONNU, 'Nos tarifs'), fiche(B, 'Nos horaires')] });
    if (chemin.endsWith('/tools')) return json({ outils: [], catalogue: [] });
    if (chemin.endsWith(`/agents/${A}`)) return json({ agent: AGENT });
    if (chemin.endsWith('/agents')) return json({ agents: [{ id: A, label: 'Conseiller', status: 'draft', sorties: [], modele: 'modele-test' }] });
    if (chemin.endsWith('/nom')) return json({ nom: 'Espace E2E' });
    if (chemin.endsWith('/groupes')) return json({ groupes: [] });
    if (chemin.endsWith('/users')) return json({ users: [membre(A, 'alice'), membre(B, 'bob', { disabled: true })] });
    if (chemin.endsWith('/me')) return json({ email: 'moi@e2e.test', name: 'Moi', role: 'admin' });
    return json({});
  });
  return ecritures;
}

/** Le panneau du CSM change d'adresse sans recharger la page (`router.push`) : ce qui est resté ouvert doit suivre. */
const aller = (page: Page, chemin: string): Promise<void> => page.evaluate((c) => window.history.pushState(null, '', c), chemin);

test.describe('CSM : les derniers gestes de la personne', () => {
  test('🔴 un scénario : son menu ⋯ s’ouvre à l’arrivée et « Supprimer » porte le repère ; refermé, c’est le ⋯, et il ne se rouvre pas', async ({ page }) => {
    const ecritures = await monter(page);
    const cible = OBJETS_CSM.objet_supprimer.cible(cleDObjetASupprimer('scenario', A));
    await page.goto(cible.chemin);
    const repere = page.getByTestId(cible.testid!);
    await expect(repere).toHaveCount(1);
    await expect(repere).toHaveText('Supprimer');
    await expect(repere).toBeVisible();
    // L'autre ligne garde le sien sur son ⋯ : jamais le menu d'un autre scénario.
    await expect(page.getByTestId(TESTID_CSM.scenarioSupprimer(B))).toHaveText('⋯');
    await page.mouse.click(5, 400);
    await expect(repere).toHaveText('⋯');
    await page.waitForTimeout(500);
    await expect(repere).toHaveText('⋯');
    expect(ecritures).toEqual([]);
  });

  test('🔴 un scénario, depuis l’éditeur d’un autre : l’éditeur se referme sur la liste, menu ouvert', async ({ page }) => {
    await monter(page);
    await page.goto(`/workflows?open=${B}`);
    await expect(page.getByTestId('workflow-retour')).toBeVisible();
    const cible = OBJETS_CSM.objet_supprimer.cible(cleDObjetASupprimer('scenario', A));
    await aller(page, cible.chemin);
    await expect(page.getByTestId('workflow-retour')).toHaveCount(0);
    await expect(page.getByTestId(cible.testid!)).toHaveText('Supprimer');
  });

  test('🔴 un webhook entrant : son détail s’ouvre par l’adresse, le secret, son retrait et le contenu reçu y sont', async ({ page }) => {
    await monter(page);
    await page.goto(CHEMIN_CSM.webhooks);
    await expect(page.getByTestId(TESTID_CSM.webhookSupprimer(A))).toHaveText('Supprimer');
    await expect(page.getByTestId(TESTID_CSM.webhookSecret(A))).toHaveCount(0);
    await page.goto(CHEMIN_CSM.webhook(A));
    await expect(page.getByTestId(TESTID_CSM.webhookSecret(A))).toHaveText('Régénérer le secret');
    await expect(page.getByTestId(TESTID_CSM.webhookSecretRetirer(A))).toHaveText('Retirer le secret');
    await expect(page.getByTestId(TESTID_CSM.webhookOublier(A))).toHaveText('oublier ce contenu');
    // « Supprimez-le », ensuite : son bouton n'existe que dans la liste.
    await aller(page, CHEMIN_CSM.webhooks);
    await expect(page.getByTestId(TESTID_CSM.webhookSupprimer(A))).toBeVisible();
    // Refermé à la main, l'adresse le quitte : le même lien le rouvre.
    await aller(page, CHEMIN_CSM.webhook(A));
    await page.getByText('Tous les webhooks').click();
    await expect(page).toHaveURL(/\/webhooks$/);
    await expect(page.getByTestId(TESTID_CSM.webhookSupprimer(A))).toBeVisible();
  });

  test('🔴 une fiche de connaissance : dépliée par l’adresse, sa croix est là, et celle d’une autre non', async ({ page }) => {
    const ecritures = await monter(page);
    const cible = OBJETS_CSM.objet_supprimer.cible(cleDObjetASupprimer('connaissance', `${A}_${B}`));
    await page.goto(cible.chemin);
    await expect(page.getByTestId(cible.testid!)).toBeVisible();
    await expect(page.getByTestId(cible.testid!)).toHaveAttribute('title', 'Supprimer cette fiche');
    await expect(page.getByTestId(TESTID_CSM.connaissanceSupprimer(INCONNU))).toHaveCount(0);
    // Repliée à la main, l'adresse la quitte : le même lien la rouvre.
    await page.getByTestId(`kb-ouvrir-${B}`).click();
    await expect(page.getByTestId(cible.testid!)).toHaveCount(0);
    await expect(page).toHaveURL(/tab=connaissance$/);
    await aller(page, cible.chemin);
    await expect(page.getByTestId(cible.testid!)).toBeVisible();
    expect(ecritures).toEqual([]);
  });

  test('🔴 des contacts : cochés par l’adresse et nommés, même hors de la page affichée ; un inconnu ne l’est pas ; rien ne part', async ({ page }) => {
    const ecritures = await monter(page);
    const cible = OBJETS_CSM.objet_supprimer.cible(cleDObjetASupprimer('contacts', `${A}_${B}_${INCONNU}`));
    await page.goto(cible.chemin);
    await expect(page.getByTestId(cible.testid!)).toBeVisible();
    await expect(page.getByText('2 sélectionné(s)')).toBeVisible();
    await expect(page.getByTestId('contacts-coches-noms')).toHaveText('Anna Vip, Bruno Martin');
    // Décoché à la main, il quitte la liste des noms : ce qui est écrit est ce qui partirait.
    await page.getByRole('row', { name: /Bruno Martin/ }).getByRole('checkbox').uncheck();
    await expect(page.getByTestId('contacts-coches-noms')).toHaveText('Anna Vip');
    await page.getByTestId(cible.testid!).click();
    await page.getByTestId('contacts-action-delete').click();
    await expect(page.getByTestId('bulk-submit')).toBeDisabled();
    expect(ecritures).toEqual([]);
  });

  test('🔴 des contacts cochés par l’adresse : un de plus à la main est compté, et tout désélectionner vide aussi l’adresse', async ({ page }) => {
    await monter(page);
    await page.goto(CHEMIN_CSM.contactsCoches([A]));
    await expect(page.getByTestId('contacts-coches-noms')).toHaveText('Anna Vip');
    await page.getByRole('row', { name: /Bruno Martin/ }).getByRole('checkbox').check();
    await expect(page.getByTestId('contacts-coches-noms')).toHaveText('Anna Vip + 1');
    await page.getByText('Tout désélectionner').click();
    await expect(page.getByTestId(TESTID_CSM.contactsAction)).toHaveCount(0);
    await expect(page).toHaveURL(/\/contacts$/);
    await aller(page, CHEMIN_CSM.contactsCoches([A]));
    await expect(page.getByTestId('contacts-coches-noms')).toHaveText('Anna Vip');
  });

  test('🔴 l’équipe : le nom, le rôle, l’accès et la suppression d’UN membre, chacun sur sa ligne', async ({ page }) => {
    await monter(page);
    await page.goto(CHEMIN_CSM.equipe);
    const vise = (genre: Parameters<typeof cleDeReglageReserve>[0], id: string) => page.getByTestId(OBJETS_CSM.reglage_reserve.cible(cleDeReglageReserve(genre, id)).testid!);
    await expect(vise('nom', A)).toHaveValue('alice');
    await expect(vise('role', A)).toBeVisible();
    await expect(vise('acces', A)).toHaveText('Révoquer');
    await expect(vise('acces', B)).toHaveText('Réactiver');
    await expect(page.getByTestId(TESTID_CSM.membreSupprimer(B))).toHaveText('Supprimer');
  });
});
