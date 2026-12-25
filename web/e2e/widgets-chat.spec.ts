import { test, expect, type Page } from './aide/test';

/**
 * LE CHAT DU SITE RÉGLÉ DANS LE FORMULAIRE D'UN WIDGET (lot 2 de `docs/superpowers/specs/2026-12-23-live-chat-site-design.md`). Le
 * serveur ne l'ouvre qu'à certains espaces, et refuse ces deux champs par leur nom partout ailleurs : ce que l'écran montre et ce qu'il
 * envoie suivent donc ce que le serveur a dit, et rien d'autre.
 */
const LE = '2026-12-24T10:00:00.000Z';
const ESSAI = 'https://api.exemple.fr/chat/w8k2p/essai';
const REGLAGE = { nom: 'Boutique X', accueil: 'Que cherchez-vous ?', phrases: ['Un devis'], whatsapp: false, confidentialite: null };
const WIDGET = {
  id: '0b0e6f3e-7a55-4c57-9d3b-3a5d5c0f8a11', code: 'w8k2p', nom: 'Accueil du site', phrase: 'Live Chat, réf. 1a2b3c4d', devenir: null, workflowId: null,
  couleur: '#25d366', position: 'bas_droite', libelle: null, avatarUrl: null, badge: true, actif: true, maxParHeure: null, createdAt: LE, updatedAt: LE,
  adresseScript: 'https://api.exemple.fr/widget/w8k2p.js', balise: '<script async></script>', waMeUrl: null, scenarioSupprime: false,
};
const noeud = (type: string, data: Record<string, unknown> = {}) => ({ id: 'n1', type, data });
const champ = { kind: 'field', key: 'ville', label: 'Ville', type: 'text', required: true };
const formulaire = (id: string, screens: unknown) => ({ id, name: id, status: 'PUBLISHED', fields: [], screens, createdAt: LE });

/** La console d'un espace ; `chat` et `whatsapp` : ce que le serveur dit du chat et du numéro. Rend les corps envoyés aux widgets, dans l'ordre. */
async function monter(page: Page, o: { chat?: true; whatsapp?: true; widgets?: unknown[] } = {}): Promise<unknown[]> {
  const envoyes: unknown[] = [];
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), { token: 'e2e-token', email: 'moi@e2e.test', role: 'admin', tenantId: 't-e2e' });
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname;
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (/\/widgets(\/[^/]+)?$/.test(chemin)) {
      if (req.method() === 'GET') return json({ widgets: o.widgets ?? [], limite: null, ...(o.chat ? { chat: true } : {}), ...(o.whatsapp ? { whatsapp: true } : {}) });
      envoyes.push(req.postDataJSON());
      return json({ widget: WIDGET }, req.method() === 'POST' ? 201 : 200);
    }
    if (chemin.endsWith('/workflows')) return json({ workflows: [{ id: 'wf-devis', name: 'Devis', nodeCount: 2 }, { id: 'wf-form', name: 'Dossier', nodeCount: 2 }, { id: 'wf-json', name: 'Écrit en JSON', nodeCount: 2 }] });
    if (chemin.endsWith('/flows')) return json({ flows: [formulaire('f-ecrans', [{ elements: [champ] }]), formulaire('f-json', null)] });
    if (chemin.endsWith('/workflows/wf-devis')) return json({ workflow: { id: 'wf-devis', name: 'Devis', graph: { nodes: [noeud('quick_message')], edges: [] }, createdAt: LE, updatedAt: LE } });
    if (chemin.endsWith('/workflows/wf-form')) return json({ workflow: { id: 'wf-form', name: 'Dossier', graph: { nodes: [noeud('flow', { flowId: 'f-ecrans' })], edges: [] }, createdAt: LE, updatedAt: LE } });
    if (chemin.endsWith('/workflows/wf-json')) return json({ workflow: { id: 'wf-json', name: 'Écrit en JSON', graph: { nodes: [noeud('flow', { flowId: 'f-ecrans' }), noeud('flow', { flowId: 'f-json' })], edges: [] }, createdAt: LE, updatedAt: LE } });
    if (chemin.endsWith('/account-status')) return json({ hasNumber: false, phoneNumberId: null });
    if (chemin.endsWith('/unread-count')) return json({ count: 0 });
    if (chemin.endsWith('/me')) return json({ email: 'moi@e2e.test', name: 'Moi', role: 'admin' });
    return json({});
  });
  await page.goto('/widgets');
  return envoyes;
}

test.describe('Widgets : le Live Chat', () => {
  test('🔴 un espace où le chat est fermé (ou une API d’avant) : l’écran n’en montre rien, et n’en envoie rien', async ({ page }) => {
    const envoyes = await monter(page);
    await page.getByTestId('widget-nouveau').click();
    await page.getByTestId('widget-nom').fill('Blog');
    await expect(page.getByTestId('widget-ouvre-site')).toHaveCount(0);
    await expect(page.getByTestId('widget-enregistrer')).toBeDisabled();
    await page.getByTestId('widget-phrase').fill('Je viens du blog');
    await page.getByTestId('widget-enregistrer').click();
    await expect(page.getByTestId('widget-formulaire')).toHaveCount(0);
    expect(envoyes).toHaveLength(1);
    expect(envoyes[0]).toMatchObject({ nom: 'Blog', phrase: 'Je viens du blog' });
    expect(envoyes[0]).not.toHaveProperty('ouvre');
    expect(envoyes[0]).not.toHaveProperty('chat');
  });

  test('créer un Live Chat seul : l’aperçu suit la saisie, le message pré-rempli ne se demande plus, et tout le réglage part', async ({ page }) => {
    const envoyes = await monter(page, { chat: true });
    await page.getByTestId('widget-nouveau').click();
    await page.getByTestId('widget-nom').fill('Accueil');
    await expect(page.getByTestId('widget-chat')).toHaveCount(0);
    await page.getByTestId('widget-ouvre-site').check();
    // Aucun numéro relié, ou une API d'avant : l'icône WhatsApp ne se propose pas.
    await expect(page.getByTestId('widget-ouvre-site-whatsapp')).toHaveCount(0);
    await expect(page.getByTestId('widget-chat')).toContainText('personne n’est identifié');
    await page.getByTestId('widget-chat-nom').fill('Boutique X');
    await page.getByTestId('widget-chat-accueil').fill('Que cherchez-vous ?');
    await page.getByTestId('widget-chat-phrase-2').fill('Un devis');
    const apercu = page.getByTestId('widget-apercu-chat');
    await expect(apercu).toContainText('Boutique X');
    await expect(apercu).toContainText('Que cherchez-vous ?');
    await expect(apercu).toContainText('Un devis');
    await expect(apercu).not.toContainText('WhatsApp');
    await expect(page.getByTestId('widget-phrase')).toHaveCount(0);
    await page.getByTestId('widget-enregistrer').click();
    await expect(page.getByTestId('widget-formulaire')).toHaveCount(0);
    expect(envoyes).toHaveLength(1);
    expect(envoyes[0]).toMatchObject({ nom: 'Accueil', ouvre: 'site', chat: { ...REGLAGE, phrases: ['Un devis'] } });
    expect((envoyes[0] as { phrase: string }).phrase).toMatch(/^Live Chat, réf\. [0-9a-f]{8}$/);
  });

  test('🔴 un numéro relié : le troisième choix met l’icône WhatsApp dans le chat, avec son message à écrire ; y renoncer l’enlève', async ({ page }) => {
    const envoyes = await monter(page, { chat: true, whatsapp: true });
    await page.getByTestId('widget-nouveau').click();
    await page.getByTestId('widget-nom').fill('Accueil');
    await expect(page.getByTestId('widget-ouvre-whatsapp')).toBeChecked();
    // Comme dans le chat servi : un bouton sous l'en-tête, logo et texte.
    const icone = page.getByTestId('widget-apercu-chat').getByText('Continuer sur WhatsApp');
    await page.getByRole('radio', { name: 'Ouvrir le Live Chat, avec une icône WhatsApp' }).check();
    await expect(page.getByTestId('widget-formulaire')).toContainText('Le visiteur commence sur votre site et continue sur WhatsApp quand il veut.');
    await expect(icone).toBeVisible();
    await expect(page.getByTestId('widget-formulaire')).toContainText('Il sert au visiteur qui touche l’icône WhatsApp avant d’avoir écrit dans le Live Chat.');
    await expect(page.getByTestId('widget-enregistrer')).toBeDisabled();
    await page.getByTestId('widget-phrase').fill('Je viens de l’accueil');

    await page.getByTestId('widget-ouvre-site').check();
    await expect(icone).toHaveCount(0);
    await expect(page.getByTestId('widget-phrase')).toHaveCount(0);
    await page.getByTestId('widget-ouvre-site-whatsapp').check();
    await expect(page.getByTestId('widget-ouvre-site')).not.toBeChecked();
    await expect(page.getByTestId('widget-phrase')).toHaveValue('Je viens de l’accueil');
    await page.getByTestId('widget-enregistrer').click();
    await expect(page.getByTestId('widget-formulaire')).toHaveCount(0);
    expect(envoyes).toEqual([expect.objectContaining({ ouvre: 'site', phrase: 'Je viens de l’accueil', chat: expect.objectContaining({ whatsapp: true }) })]);
  });

  test('🔴 un chat avec son icône : la carte le dit et montre son message ; le numéro délié, l’icône s’en va et son réglage reste', async ({ page }) => {
    const chat = { ouvre: 'site', reglage: { ...REGLAGE, whatsapp: true }, essai: ESSAI };
    const widget = { ...WIDGET, phrase: 'Je viens de l’accueil', chat };
    await monter(page, { chat: true, whatsapp: true, widgets: [{ ...widget, waMeUrl: 'https://wa.me/33600000000?text=x' }] });
    const carte = page.getByTestId('widget-w8k2p');
    await expect(carte).toContainText('Ouvre le Live Chat sur votre site, avec une icône WhatsApp.');
    await expect(carte).toContainText('Je viens de l’accueil');
    await carte.getByRole('button', { name: 'Modifier' }).click();
    await expect(page.getByTestId('widget-ouvre-site-whatsapp')).toBeChecked();

    const envoyes = await monter(page, { chat: true, widgets: [widget] });
    await expect(carte).toContainText('Ouvre le Live Chat sur votre site.');
    await expect(carte).not.toContainText('Je viens de l’accueil');
    await carte.getByRole('button', { name: 'Modifier' }).click();
    await expect(page.getByTestId('widget-ouvre-site')).toBeChecked();
    await expect(page.getByTestId('widget-ouvre-site-whatsapp')).toHaveCount(0);
    await page.getByTestId('widget-nom').fill('Blog');
    await page.getByTestId('widget-enregistrer').click();
    await expect(page.getByTestId('widget-formulaire')).toHaveCount(0);
    expect(envoyes).toEqual([{ nom: 'Blog' }]);
  });

  test('🔴 un formulaire que le chat ne sait pas afficher : l’écran prévient, pour lui seul et pour le chat seul', async ({ page }) => {
    await monter(page, { chat: true });
    await page.getByTestId('widget-nouveau').click();
    await page.getByTestId('widget-ouvre-site').check();
    await page.getByTestId('widget-devenir-scenario').check();
    await page.getByTestId('widget-scenario').selectOption('wf-json');
    await expect(page.getByTestId('widget-chat-formulaire')).toBeVisible();
    // L'avertissement disparaît au changement, puis se décide à la lecture du scénario et des formulaires : c'est après elle qu'on regarde.
    for (const sain of ['wf-devis', 'wf-form']) {
      const lus = Promise.all([sain, '/flows'].map((bout) => page.waitForResponse((r) => r.url().endsWith(bout)).then((r) => r.finished())));
      await page.getByTestId('widget-scenario').selectOption(sain);
      await lus;
      await page.waitForTimeout(200);
      await expect(page.getByTestId('widget-chat-formulaire')).toHaveCount(0);
    }
    await page.getByTestId('widget-scenario').selectOption('wf-json');
    await expect(page.getByTestId('widget-chat-formulaire')).toBeVisible();
    await page.getByTestId('widget-ouvre-whatsapp').check();
    await expect(page.getByTestId('widget-chat-formulaire')).toHaveCount(0);
  });

  test('la carte d’un Live Chat seul mène à son essai, sans numéro à réclamer ni message à montrer ; éteint, elle n’y mène plus', async ({ page }) => {
    const chat = { ouvre: 'site', reglage: REGLAGE, essai: ESSAI };
    await monter(page, { chat: true, widgets: [{ ...WIDGET, chat }, { ...WIDGET, id: 'w2', code: 'eteint', actif: false, chat }] });
    const carte = page.getByTestId('widget-w8k2p');
    await expect(carte.getByTestId('widget-voir-le-chat')).toHaveAttribute('href', ESSAI);
    await expect(carte).not.toContainText('Live Chat, réf.');
    await expect(carte.getByTestId('widget-sans-numero')).toHaveCount(0);
    await expect(page.getByTestId('widget-eteint').getByTestId('widget-voir-le-chat')).toHaveCount(0);
  });

  test('retoucher un champ du chat ne renvoie que le chat', async ({ page }) => {
    const envoyes = await monter(page, { chat: true, widgets: [{ ...WIDGET, chat: { ouvre: 'site', reglage: REGLAGE, essai: ESSAI } }] });
    await page.getByTestId('widget-w8k2p').getByRole('button', { name: 'Modifier' }).click();
    await page.getByTestId('widget-chat-nom').fill('Boutique Y');
    await page.getByTestId('widget-enregistrer').click();
    await expect(page.getByTestId('widget-formulaire')).toHaveCount(0);
    expect(envoyes).toEqual([{ chat: { ...REGLAGE, nom: 'Boutique Y' } }]);
  });
});
