import { test, expect, type Page } from './aide/test';
import { LANGUES } from '../lib/partage/langues';

/**
 * UN VISITEUR DU SITE DANS LA CONSOLE (lot 2 de `docs/superpowers/specs/2026-12-23-live-chat-site-design.md`). Il arrive dans la même
 * Inbox que WhatsApp, et l'écran ne lui propose que ce qui existe pour lui. La conversation WhatsApp d'à côté est le témoin : rien n'y
 * change. Un espace où le chat est fermé n'en voit pas un mot.
 */
const V = 'site_3f9a0633000001abcdef0123456789ab';
const LE = '2026-12-24T10:00:00.000Z';
const conv = (id: string, waId: string) => ({
  id, waId, profileName: null, lastPreview: 'bonjour', lastMessageAt: LE, curseur: LE, controlOwner: 'app_workflow', unread: false, urgente: false, traitee: false,
});
const fiche = (o: Record<string, unknown>) => ({
  id: 'ct', phoneE164: null, bsuid: null, profileName: null, optInStatus: 'unknown', fields: {}, tags: [], createdAt: LE, ...o,
});
const FICHE_V = fiche({ id: 'ct-v', visiteurId: V });
const FICHE_W = fiche({ id: 'ct-w', phoneE164: '+33600000002' });

const SCENARIO = {
  id: 'wf1', name: 'Accueil', createdAt: LE, updatedAt: LE,
  graph: { nodes: [{ id: 'q', type: 'quick_message', position: { x: 0, y: 0 }, data: { text: 'Bonjour' } }], edges: [] },
};

/** Les critères de champ d'une requête de contacts (son paramètre `fields`). */
const criteres = (url: string): unknown[] => JSON.parse(new URL(url).searchParams.get('fields') ?? '[]') as unknown[];

/** La console, l'agent de Meta en répondeur et le RCS allumé : tout ce qu'un visiteur ne doit PAS se voir proposer. */
async function monter(page: Page, o: { chat: boolean; contacts?: string[]; envois?: unknown[]; clauses?: unknown[]; messages?: unknown[]; partie?: boolean }): Promise<void> {
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), { token: 'e2e-token', email: 'moi@e2e.test', role: 'admin', tenantId: 't-e2e' });
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname;
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin.endsWith('/champs-fiche')) return json({ champs: [], ...(o.chat ? { visiteurs: true } : {}) });
    if (chemin.endsWith('/conversations/counts')) return json({ tout: 2, aTraiter: 2, urgentes: 0, signalees: 0, archivees: 0, traitees: 0, nonAffectees: 2, parMembre: [] });
    if (chemin.endsWith('/conversations')) return json({ conversations: [conv('c-site', V), conv('c-wa', '33600000002')] });
    if (o.partie && chemin.includes('/c-site/')) return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'conversation inconnue' }) });
    if (chemin.endsWith('/messages')) return json({ windowOpen: true, lastInboundAt: LE, controlOwner: 'app_workflow', messages: o.messages ?? [] });
    if (chemin.endsWith('/reply')) { o.envois?.push(req.postDataJSON()); return json({ messageId: 'm1', journal: 'recorded' }); }
    if (chemin.endsWith('/workflows/wf1')) {
      for (const n of (req.postDataJSON() as { graph?: { nodes: Array<{ data: { clauses?: unknown[] } }> } } | null)?.graph?.nodes ?? []) o.clauses?.push(...(n.data.clauses ?? []));
      return json(req.method() === 'PATCH' ? { ok: true } : { workflow: SCENARIO });
    }
    if (chemin.endsWith('/workflows')) return json({ workflows: [SCENARIO] });
    if (chemin.endsWith('/templates')) return json({ templates: [] });
    if (chemin.endsWith('/flows')) return json({ flows: [] });
    if (chemin.endsWith('/contacts/count')) return json({ total: 2 });
    if (chemin.endsWith('/contacts')) {
      o.contacts?.push(req.url());
      const seulementLui = criteres(req.url()).length > 0;
      return json({ contacts: seulementLui ? [FICHE_V] : o.chat ? [FICHE_V, FICHE_W] : [FICHE_W], total: seulementLui ? 1 : 2 });
    }
    if (chemin.endsWith('/settings')) return json({ mbaEnabled: true, repondeurMode: 'mba', rcsEnabled: true, businessHours: {}, timezone: 'Europe/Paris' });
    if (chemin.endsWith('/user-fields')) return json({ fields: [], tenantCode: 'abc' });
    if (chemin.endsWith('/tags')) return json({ tags: [] });
    if (chemin.endsWith('/unread-count')) return json({ count: 0 });
    if (chemin.endsWith('/me')) return json({ email: 'moi@e2e.test', name: 'Moi', role: 'admin' });
    return json({});
  });
}

const ouvrir = (page: Page, id: string) => page.getByTestId(`inbox-ligne-${id}`).getByRole('button', { name: 'Ouvrir la conversation' }).click();

test.describe('Un visiteur du site', () => {
  test('🔴 dans l’Inbox, il porte un nom et une pastille, et sa conversation n’offre ni modèle, ni fichier, ni RCS, ni agent de Meta', async ({ page }) => {
    const envois: unknown[] = [];
    await monter(page, { chat: true, envois });
    await page.goto('/inbox');
    await expect(page.getByTestId('open-contact-c-site')).toHaveText('Visiteur 3f9a');
    await expect(page.getByTestId('inbox-ligne-c-site').getByRole('img', { name: 'Live Chat' })).toBeVisible();
    await expect(page.getByTestId('open-contact-c-wa')).toHaveText('+33600000002');
    await expect(page.getByTestId('inbox-ligne-c-wa').getByTestId('pastille-site')).toHaveCount(0);

    await ouvrir(page, 'c-site');
    const saisie = page.getByTestId('zone-saisie');
    await expect(saisie).toHaveAttribute('placeholder', 'Répondre au visiteur…');
    await expect(page.getByTestId('conversation-entete-c-site')).toContainText('Visiteur 3f9a');
    await expect(page.getByTestId('conversation-entete-c-site')).not.toContainText('site_');
    for (const absent of ['inbox-joindre-fichier', 'inbox-open-rcs', 'inbox-rendre-la-main']) await expect(page.getByTestId(absent), absent).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Envoyer un template' })).toHaveCount(0);
    await page.getByTestId('inbox-open-scenario').click();
    await expect(page.getByText('Le scénario s’affiche dans votre Live Chat.')).toBeVisible();
    await page.keyboard.press('Escape');
    await saisie.fill('Bonjour, je regarde');
    await page.getByTestId('bouton-envoyer').click();
    await expect.poll(() => envois.length).toBe(1);

    // Le témoin : la conversation WhatsApp garde tout.
    await ouvrir(page, 'c-wa');
    await expect(saisie).toHaveAttribute('placeholder', 'Répondre (fenêtre de service 24 h)…');
    for (const present of ['inbox-joindre-fichier', 'inbox-open-rcs', 'inbox-rendre-la-main']) await expect(page.getByTestId(present), present).toBeVisible();
    await expect(page.getByRole('button', { name: 'Envoyer un template' })).toBeVisible();
  });

  test('🔴 il a continué sur WhatsApp : dans cette conversation, ce qui vient du site le dit, et rien d’autre', async ({ page }) => {
    const message = (id: string, channel: string, body: string, o: Record<string, unknown> = {}) => ({ id, direction: 'in', type: 'text', body, buttonPayload: null, createdAt: LE, channel, ...o });
    await monter(page, {
      chat: true,
      messages: [message('m1', 'site', 'Le lin'), message('m2', 'site', 'Pour quelle pièce ?', { direction: 'out', senderName: 'Moi' }), message('m3', 'whatsapp', 'Le salon'), message('m4', 'rcs', 'Merci', { direction: 'out' })],
    });
    await page.goto('/inbox');
    await ouvrir(page, 'c-wa');
    const fil = page.getByTestId('fil-messages');
    await expect(fil).toContainText('Le salon');
    await expect(fil.getByTestId('message-live-chat')).toHaveText(['Live Chat ·', 'Live Chat ·']);
    await expect(fil).toContainText(/Pour quelle pièce \?\s*Live Chat · Moi · /);
    // Un visiteur n'a que ce canal : son en-tête le dit une fois pour toutes.
    await ouvrir(page, 'c-site');
    await expect(fil).toContainText('Le salon');
    await expect(fil.getByTestId('message-live-chat')).toHaveCount(0);
  });

  test('🔴 il continue sur WhatsApp pendant qu’on lui parle, avec un numéro déjà client : l’écran dit où le retrouver', async ({ page }) => {
    const etat = { chat: true, partie: false };
    await monter(page, etat);
    await page.goto('/inbox');
    await ouvrir(page, 'c-site');
    await page.getByTestId('zone-saisie').fill('Je regarde le stock');
    etat.partie = true;
    await expect(page.getByText('Cette conversation n’est plus ici. Si le visiteur l’a continuée sur WhatsApp, elle est dans la liste, avec tous ses messages.')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('zone-saisie')).toHaveValue('Je regarde le stock');
  });

  test('🔴 dans la liste, au téléphone comme sur l’ordinateur et dans les sept langues, le signe ne prend au nom qu’une largeur fixe', async ({ page }) => {
    await monter(page, { chat: true });
    // Le même nom des deux côtés, trop long pour la ligne : l'écart entre les deux est ce que prend le signe, quelle que soit la police.
    const pareil = { aTraiter: true, urgente: true, profileName: 'Marie-Charlotte de la Tour-Fontaine-Montmorency' };
    await page.route(/\/conversations(\?|$)/, (r) => r.fulfill({ json: { conversations: [{ ...conv('c-site', V), ...pareil }, { ...conv('c-wa', '33600000002'), ...pareil }] } }));
    for (const langue of LANGUES) {
      await page.addInitScript((l) => window.localStorage.setItem('mba_locale', l), langue);
      await page.goto('/inbox');
      const ligne = page.getByTestId('inbox-ligne-c-site');
      await expect(ligne.getByTestId('pastille-site')).toBeVisible();
      if (langue !== 'fr') await expect(ligne).not.toContainText('À traiter'); // le dictionnaire est arrivé
      for (const width of [375, 1280]) {
        await page.setViewportSize({ width, height: 812 });
        const [site, whatsapp, nom, temoin] = await Promise.all([ligne, page.getByTestId('inbox-ligne-c-wa'), page.getByTestId('open-contact-c-site'), page.getByTestId('open-contact-c-wa')].map((x) => x.boundingBox()));
        expect(site!.height, `${langue}, ${width} px : une seule ligne`).toBe(whatsapp!.height);
        expect(temoin!.width - nom!.width, `${langue}, ${width} px : ce que le signe prend au nom`).toBeLessThanOrEqual(24);
      }
    }
  });

  test('sa fiche s’ouvre depuis la conversation, par son identifiant, et le montre en lecture seule', async ({ page }) => {
    const contacts: string[] = [];
    await monter(page, { chat: true, contacts });
    await page.goto('/inbox');
    await page.getByTestId('open-contact-c-site').click();
    await expect(page.getByTestId('fiche-identifiant-visiteur')).toHaveText(V);
    await expect(page.getByText('Identifiant du visiteur')).toBeVisible();
    await expect(page.getByText('Nom affiché')).toBeVisible();
    await expect(page.getByText('Nom WhatsApp')).toHaveCount(0);
    expect(contacts.map(criteres)).toEqual([[{ key: 'visiteur_id', op: 'eq', value: V }]]);
  });

  test('dans les contacts : son nom, sa pastille, et le filtre « Visiteurs du site » qui part au serveur', async ({ page }) => {
    const contacts: string[] = [];
    await monter(page, { chat: true, contacts });
    await page.goto('/contacts');
    await expect(page.getByRole('cell', { name: 'Visiteur 3f9a' }).getByTestId('pastille-site')).toBeVisible();
    await expect(page.getByTestId('pastille-site')).toHaveCount(1);

    await page.getByTestId('contacts-toggle-filters').click();
    const choix = page.getByTestId('filtre-visiteurs');
    await choix.selectOption('not_empty');
    await expect.poll(() => criteres(contacts.at(-1)!)).toEqual([{ key: 'visiteur_id', op: 'not_empty', value: '' }]);
    // Il ne se lit pas comme un filtre de champ perso, un autre critère posé après le garde, et « tous les contacts » le retire seul.
    await expect(page.getByText('Filtre de champ')).toHaveCount(0);
    const email = { key: 'email', op: 'not_empty', value: '' };
    await page.locator('label').filter({ hasText: /^Email/ }).locator('select').selectOption('not_empty');
    await expect.poll(() => criteres(contacts.at(-1)!)).toEqual([email, { key: 'visiteur_id', op: 'not_empty', value: '' }]);
    await choix.selectOption('');
    await expect.poll(() => criteres(contacts.at(-1)!)).toEqual([email]);

    await page.goto('/fields');
    await expect(page.getByTestId('champ-visiteur')).toContainText('Identifiant du visiteur');
  });

  test('dans un scénario, « est un visiteur du site » se choisit parmi les coordonnées, et s’enregistre', async ({ page }) => {
    const clauses: unknown[] = [];
    await monter(page, { chat: true, clauses });
    await page.goto('/workflows?open=wf1');
    await page.getByTestId('add-node-condition').click();
    await page.getByRole('button', { name: /Ajouter une condition/ }).click();
    await page.locator('select').filter({ has: page.locator('option[value="identity"]') }).last().selectOption('identity');
    await page.locator('select').filter({ has: page.locator('option[value="has_visitor_id"]') }).selectOption('has_visitor_id');
    await expect.poll(() => clauses.at(-1), { timeout: 10_000 }).toEqual({ kind: 'identity', op: 'has_visitor_id' });
  });

  test('🔴 un espace où le chat est fermé, ou une API d’avant : ni filtre, ni champ de base', async ({ page }) => {
    await monter(page, { chat: false });
    await page.goto('/contacts');
    await page.getByTestId('contacts-toggle-filters').click();
    await expect(page.getByTestId('filtre-joignabilite')).toBeVisible();
    await expect(page.getByTestId('filtre-visiteurs')).toHaveCount(0);
    await page.goto('/fields');
    await expect(page.getByText('non supprimable').first()).toBeVisible();
    await expect(page.getByTestId('champ-visiteur')).toHaveCount(0);
  });
});
