import { test, expect, type Page } from './aide/test';
import { OBJETS_CSM, TESTID_CSM } from '../lib/partage/cibles-console';

/**
 * LE CSM MONTRE OÙ RÉPONDRE À UN CONTACT, DANS SA CONVERSATION (plan `2026-12-24-csm-gestes-inbox.md`) : ce que seul un test de
 * bout en bout voit. Le trombone et la barre entourés sont ceux de LA conversation désignée ; d'une conversation à l'autre,
 * l'Inbox déjà ouverte change bien ; et le même lien, suivi de nouveau après un choix à la main, y ramène.
 */
const LE = '2026-12-24T10:00:00.000Z';
/** L'assistant ne s'ouvre qu'avec sa fonction (`assistants`). */
const PRO = ['inbox', 'scenarios', 'statistiques', 'email', 'console', 'assistants'];
const limites = {
  utilisateurs: 3, admins: null, contacts: null, envoisModelesMois: null, automations: null, suppressionsJour: null, adressesWebhook: 5,
  journalWebhooksJours: 30, conservationJours: 90, commissionPct: 20, badge: false, numeroInclus: true,
};
const OFFRE = {
  offre: 'pro', fonctions: PRO, limites, usage: { envoisModelesMois: 0, contacts: 0, automations: 0, membres: 1 },
  grille: { free: { fonctions: [], limites }, pro: { fonctions: PRO, limites }, entreprise: { fonctions: PRO, limites } },
  upgradeUrl: 'https://console.e2e.test/offre',
};
const ALICE = '0b0e6f3e-7a55-4c57-9d3b-3a5d5c0f8a11';
const BRUNO = '1c1f7a4f-8b66-4d68-8e4c-4b6e6d1a9b22';
const conversation = (id: string, nom: string, waId: string) => ({
  id, waId, profileName: nom, lastPreview: 'coucou', lastMessageAt: LE, controlOwner: 'app_human', unread: false,
});
const LISTE = [conversation(ALICE, 'Alice', '33600000001')];
/** Hors de la première page : l'Inbox va la chercher par son identifiant. */
const ANCIENNE = conversation(BRUNO, 'Bruno', '33600000002');

type Entree = Record<string, unknown>;
const client: Entree = { id: 'c1', role: 'client', texte: 'Envoyez-lui mon devis en PDF', le: LE };
const refuse = (id: string, nom: string, cible: { chemin: string; testid: string | null }): Entree =>
  ({ id, role: 'outil', outil: nom, etat: 'fait', erreur: true, ecran: null, emmener: cible.chemin, montrer: cible.testid, le: LE });
const csm = (id: string, texte: string): Entree => ({ id, role: 'csm', texte, le: LE });

/** Une conversation que l'API ne rend pas : contact bloqué, ou conversation que ce membre ne voit pas. */
const INCONNUE = '2d2a8b5a-9c77-4e79-9f5d-5c7f7e2bac33';

async function monter(page: Page, pas: Entree[][], o: { fenetre?: boolean; attendre?: Promise<void>; pas?: Promise<void>; csm?: boolean; message?: string } = {}): Promise<void> {
  let fil: Entree[] = [client];
  const seance = () => ({
    id: 's1', fil, fiche: null, en_cours: false, suite_due: pas.length > 0, accord: null,
    budget: { offert_restant_eur: 10, sur_credit: false }, prochain_outil: null, ouverte: true,
  });
  await page.addInitScript(({ s, csm: ouvert }) => {
    window.localStorage.setItem('mba.session', JSON.stringify(s));
    if (ouvert) window.sessionStorage.setItem('mm.csm.ouvert', '1');
  }, { s: { token: 'e2e-token', email: 'moi@e2e.test', role: 'admin', tenantId: 't-e2e' }, csm: o.csm ?? true });
  await page.route('**/api/backend/**', async (route) => {
    const url = new URL(route.request().url());
    const chemin = url.pathname;
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin.includes('/csm/seance')) {
      if (!chemin.endsWith('/pas')) return json({ seance: seance() });
      await o.pas;
      fil = pas.shift() ?? fil;
      return json({ seance: seance(), suite: pas.length > 0 });
    }
    if (chemin.endsWith('/unread-count')) return json({ count: 0 });
    if (chemin.endsWith('/conversations')) {
      const id = url.searchParams.get('id');
      if (id === BRUNO) await o.attendre;
      return json({ conversations: id === BRUNO ? [ANCIENNE] : id === INCONNUE ? [] : LISTE });
    }
    if (chemin.endsWith('/messages')) {
      return json({
        waId: '33600000001', windowOpen: o.fenetre ?? true, lastInboundAt: LE, controlOwner: 'app_human',
        messages: [{ id: 'm1', direction: 'in', type: 'text', body: o.message ?? 'coucou', buttonPayload: null, createdAt: LE }],
      });
    }
    if (chemin.endsWith('/offre')) return json(OFFRE);
    if (chemin.endsWith('/demarrage')) return json({ numero: false, outil: false, scenarioOuCampagne: false, agent: false, bulle: false });
    if (chemin.endsWith('/account-status')) return json({ hasNumber: false, number: null });
    if (chemin.endsWith('/settings')) return json({ mbaEnabled: false, rcsEnabled: true, hubspotListsEnabled: false, campaignsPaused: false });
    if (chemin.endsWith('/me')) return json({ email: 'moi@e2e.test', name: 'Moi', role: 'admin' });
    return json({});
  });
}

const trombone = OBJETS_CSM.conversation_joindre.cible(ALICE);
const barre = OBJETS_CSM.conversation_repondre.cible(BRUNO);
const modele = OBJETS_CSM.conversation_modele.cible(ALICE);
const entete = (page: Page, id: string) => page.getByTestId(TESTID_CSM.conversationEntete(id));
const ouvrirAlice = (page: Page) => page.getByTestId('inbox-liste').getByRole('button', { name: /^Ouvrir la conversation/ }).last().click();
/** Un lien suivi sans quitter l'écran, comme « voir » : le routeur de Next reprend `pushState`. */
const suivre = (page: Page, id: string) => page.evaluate((c) => window.history.pushState(null, '', `/inbox?c=${c}`), id);

test('🔴 le trombone de la conversation, puis la barre d’une autre sans quitter l’Inbox', async ({ page }) => {
  const un = refuse('o1', 'send_message', trombone);
  const deux = refuse('o2', 'reply_in_open_window', barre);
  await monter(page, [[client, un], [client, un, deux], [client, un, deux, csm('m1', 'À vous.')]]);
  await page.goto('/inbox');
  const cadre = page.getByTestId('csm-cadre');
  await expect(cadre).toHaveAttribute('data-cible', trombone.testid!, { timeout: 15_000 });
  await expect(page.getByTestId(trombone.testid!).getByTestId('inbox-joindre-fichier')).toBeVisible();
  // Ni en rouge, ni « je fais un réglage » : la ligne dit ce que la personne va faire.
  await expect(page.getByTestId('csm-outil').first()).toContainText('Je vous montre où l’envoyer');

  // L'Inbox est déjà ouverte : la seconde conversation, absente de la liste, s'ouvre quand même.
  await expect(cadre).toHaveAttribute('data-cible', barre.testid!, { timeout: 15_000 });
  await expect(page.getByTestId(TESTID_CSM.conversationEntete(BRUNO))).toContainText('Bruno');
  await expect(page.getByTestId(barre.testid!).getByTestId('zone-saisie')).toBeVisible();
  await expect(page.getByTestId(trombone.testid!)).toHaveCount(0);
});

test('🔴 un contact cherché à la loupe ne retient pas l’Inbox : la conversation montrée s’ouvre quand même', async ({ page }) => {
  let rendre = (): void => {};
  const deux = refuse('o2', 'reply_in_open_window', barre);
  await monter(page, [[client], [client, deux]], { pas: new Promise<void>((r) => { rendre = r; }) });
  await page.goto('/inbox');
  await page.getByTestId('inbox-recherche').fill('Alice');
  // La question part du panneau, dont le champ se ferme pendant que l'assistant travaille : le focus n'est nulle part, et le
  // texte de la loupe reste.
  await page.getByTestId('inbox-recherche').blur();
  rendre();
  await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', barre.testid!, { timeout: 15_000 });
  await expect(entete(page, BRUNO)).toBeVisible();
});

test('🔴 le même lien, suivi de nouveau après un autre choix, ramène à sa conversation', async ({ page }) => {
  await monter(page, []);
  await page.goto(`/inbox?c=${BRUNO}`);
  await expect(page.getByTestId(TESTID_CSM.conversationEntete(BRUNO))).toBeVisible({ timeout: 15_000 });
  await ouvrirAlice(page);
  await expect(page.getByTestId(TESTID_CSM.conversationEntete(ALICE))).toBeVisible();
  // L'adresse ne désigne plus la conversation quittée.
  await expect(page).toHaveURL(/\/inbox$/);
  await suivre(page, BRUNO);
  await expect(page.getByTestId(TESTID_CSM.conversationEntete(BRUNO))).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId(TESTID_CSM.conversationEntete(ALICE))).toHaveCount(0);
});

test('🔴 une conversation choisie pendant qu’un lien se cherche reste ouverte : sa réponse arrive trop tard', async ({ page }) => {
  let rendre = (): void => {};
  await monter(page, [], { attendre: new Promise<void>((r) => { rendre = r; }) });
  const cherchee = page.waitForRequest((r) => r.url().includes(`id=${BRUNO}`));
  await page.goto(`/inbox?c=${BRUNO}`);
  await cherchee;
  await ouvrirAlice(page);
  await expect(entete(page, ALICE)).toBeVisible();
  const rendue = page.waitForResponse((r) => r.url().includes(`id=${BRUNO}`));
  rendre();
  await (await rendue).finished();
  await page.waitForTimeout(500);
  await expect(entete(page, ALICE)).toBeVisible();
  await expect(entete(page, BRUNO)).toHaveCount(0);
});

test('🔴 un lien vers une conversation introuvable referme celle qui était ouverte', async ({ page }) => {
  await monter(page, []);
  await page.goto('/inbox');
  await ouvrirAlice(page);
  await expect(entete(page, ALICE)).toBeVisible();
  await suivre(page, INCONNUE);
  // La laisser sous l'adresse d'une autre ferait répondre au mauvais contact.
  await expect(entete(page, ALICE)).toHaveCount(0);
});

test('fenêtre de 24 heures fermée : le cadre entoure ce qui remplace le trombone', async ({ page }) => {
  const un = refuse('o1', 'send_message', trombone);
  await monter(page, [[client, un], [client, un, csm('m1', 'Un modèle, alors.')]], { fenetre: false });
  await page.goto('/inbox');
  await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', trombone.testid!, { timeout: 15_000 });
  await expect(page.getByTestId(trombone.testid!).getByRole('button', { name: 'Envoyer un template' })).toBeVisible();
});

for (const fenetre of [true, false]) {
  test(`🔴 « Envoyer un template » s’entoure, seul, fenêtre de 24 heures ${fenetre ? 'ouverte' : 'fermée'} (essai 426)`, async ({ page }) => {
    await monter(page, [[client, csm('m1', `Cliquez sur [« Envoyer un template »](objet:conversation_modele:${ALICE}).`)]], { fenetre });
    await page.goto('/inbox');
    await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', modele.testid!, { timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Envoyer un template', exact: true })).toHaveAttribute('data-testid', modele.testid!);
  });
}

/** Le bord droit et le haut d'un élément, à l'écran. */
const place = async (page: Page, testid: string) => (await page.getByTestId(testid).boundingBox())!;

for (const [width, height] of [[1440, 900], [1280, 800]] as const) {
  test(`🔴 à côté du CSM, toute la barre de réponse reste visible (${width} px, essai 426)`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await monter(page, []);
    await page.goto(`/inbox?c=${ALICE}`);
    await expect(page.getByTestId('bouton-envoyer')).toBeVisible({ timeout: 15_000 });
    const panneau = await place(page, 'colonne-csm');
    for (const id of ['zone-saisie', 'bouton-traduire', 'bouton-envoyer', trombone.testid!, modele.testid!]) {
      const b = await place(page, id);
      expect(b.x + b.width, id).toBeLessThanOrEqual(panneau.x);
      expect(b.y + b.height, id).toBeLessThanOrEqual(height);
    }
    // Le champ garde de quoi écrire, et les gestes de l'en-tête restent à l'écran eux aussi.
    expect((await place(page, 'zone-saisie')).width).toBeGreaterThanOrEqual(100);
    const haut = await page.getByTestId(TESTID_CSM.conversationEntete(ALICE)).boundingBox();
    expect(haut!.x + haut!.width).toBeLessThanOrEqual(panneau.x);
  });
}

test('🔴 une longue adresse reste dans sa bulle et ne pousse pas « Envoyer » sous le CSM', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  // Sans tiret ni barre : un jeton signé, que le navigateur ne coupe pas de lui-même.
  const lien = `https://exemple.test/${'a1B2c3D4'.repeat(16)}`;
  await monter(page, [], { message: lien });
  await page.goto(`/inbox?c=${ALICE}`);
  const bulle = page.getByText(lien);
  await expect(bulle).toBeVisible({ timeout: 15_000 });
  expect(await bulle.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
  // Et elle n'élargit pas la conversation, qui repasserait sous le panneau.
  const envoyer = await place(page, 'bouton-envoyer');
  expect(envoyer.x + envoyer.width).toBeLessThanOrEqual((await place(page, 'colonne-csm')).x);
});

test('sans le CSM, la barre de réponse tient sur une seule ligne', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await monter(page, [], { csm: false });
  await page.goto(`/inbox?c=${ALICE}`);
  await expect(page.getByTestId('bouton-envoyer')).toBeVisible({ timeout: 15_000 });
  const champ = await place(page, 'zone-saisie');
  const envoyer = await place(page, 'bouton-envoyer');
  expect(Math.abs(champ.y + champ.height / 2 - (envoyer.y + envoyer.height / 2))).toBeLessThan(4);
  expect(champ.x + champ.width).toBeLessThan(envoyer.x);
});

test.describe('au téléphone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('🔴 le retour après un lien suivi depuis la liste ramène à la liste, il ne quitte pas l’Inbox', async ({ page }) => {
    await monter(page, []);
    await page.goto('/inbox');
    await expect(page.getByTestId('inbox-liste').getByText('Alice')).toBeVisible();
    await suivre(page, BRUNO);
    await expect(entete(page, BRUNO)).toBeVisible();
    await page.goBack();
    await expect(page.getByTestId('inbox-liste').getByText('Alice')).toBeVisible();
    await expect(entete(page, BRUNO)).toHaveCount(0);
    await expect(page).toHaveURL(/\/inbox$/);
  });
});
