import { test, expect, type Page } from './aide/test';
import { pasDeDebordement } from './aide/largeur';
import { LANGUES } from '../lib/partage/langues';

/**
 * L'ÉQUIPE EN DIRECT (`docs/superpowers/specs/2026-12-24-live-chat-lot-4-equipe-en-direct-design.md`), côté console : la cloche de l'Inbox,
 * le nombre dans l'onglet du navigateur, et la présence d'un visiteur du site.
 */
const V = 'site_3f9a0633000001abcdef0123456789ab';
const LE = '2026-12-24T10:00:00.000Z';
const conv = (id: string, waId: string, profileName: string | null = null) => ({
  id, waId, profileName, lastPreview: 'bonjour', lastMessageAt: LE, curseur: LE, controlOwner: 'app_human', unread: true, urgente: false, traitee: false,
});
interface Attente { id: string; nom: string | null; waId: string; apercu: string | null; depuis: string }
interface Etat {
  /** Ce que la route rend. `attente` absente : une API d'avant la cloche. */
  count: number; attente?: Attente | null;
  presence?: { enLigne: boolean; vuIlYaS: number; page: string | null };
  /** Les appels de la pastille, dans l'ordre. */
  appels: string[];
}
const CLAIRE: Attente = { id: 'c-wa', nom: 'Claire', waId: '33600000002', apercu: 'Vous livrez en Suisse ?', depuis: '2026-12-25T10:00:00.000Z' };
const VISITEUR: Attente = { id: 'c-site', nom: null, waId: V, apercu: 'Il reste du bleu ?', depuis: '2026-12-25T10:01:00.000Z' };

/** Le navigateur de la personne : ce qu'il joue et ce qu'il montre se lit dans la page (`window.dit`). */
interface Dit { notes: number; notifications: Array<{ titre: string; corps: string; clic: () => void }>; demandes: number }
const dit = (page: Page) => page.evaluate(() => {
  const d = (window as unknown as { dit: Dit }).dit;
  return { notes: d.notes, demandes: d.demandes, notifications: d.notifications.map((n) => `${n.titre} | ${n.corps}`) };
});

async function monter(page: Page, etat: Etat, reponse: 'granted' | 'denied' = 'granted'): Promise<void> {
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), { token: 'e2e-token', email: 'moi@e2e.test', role: 'admin', tenantId: 't-e2e' });
  await page.addInitScript((accord) => {
    const d = { notes: 0, demandes: 0, notifications: [] as Array<{ titre: string; corps: string; clic: () => void }> };
    Object.assign(window, { dit: d });
    class FausseNotification {
      static get permission() { return window.localStorage.getItem('permission') ?? 'default'; }
      static requestPermission() { d.demandes += 1; window.localStorage.setItem('permission', accord); return Promise.resolve(accord); }
      onclick: (() => void) | null = null;
      constructor(titre: string, o: { body: string }) { d.notifications.push({ titre, corps: o.body, clic: () => this.onclick?.() }); }
      close() {}
    }
    Object.assign(window, { Notification: FausseNotification });
    const vrai = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function creer(this: AudioContext) { d.notes += 1; return vrai.call(this); };
  }, reponse);
  await page.route('**/api/backend/**', async (route) => {
    const adresse = new URL(route.request().url());
    const chemin = adresse.pathname;
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin.endsWith('/unread-count')) {
      etat.appels.push(adresse.search);
      return json({ count: etat.count, ...(etat.attente !== undefined && adresse.searchParams.has('attente') ? { attente: etat.attente } : {}) });
    }
    if (chemin.endsWith('/conversations/counts')) return json({ tout: 2, aTraiter: 2, aTraiterNonLues: etat.count, urgentes: 0, signalees: 0, archivees: 0, traitees: 0, nonAffectees: 2, parMembre: [], parGroupe: [] });
    if (chemin.endsWith('/conversations')) return json({ conversations: [conv('c-site', V), conv('c-wa', '33600000002', 'Claire')] });
    if (chemin.endsWith('/c-site/messages')) return json({ windowOpen: true, lastInboundAt: LE, controlOwner: 'app_human', messages: [], ...(etat.presence ? { visiteur: etat.presence } : {}) });
    if (chemin.endsWith('/messages')) return json({ windowOpen: true, lastInboundAt: LE, controlOwner: 'app_human', messages: [] });
    if (chemin.endsWith('/contacts')) return json({ contacts: [], total: 0 });
    if (chemin.endsWith('/settings')) return json({ businessHours: {}, timezone: 'Europe/Paris' });
    if (chemin.endsWith('/user-fields')) return json({ fields: [], tenantCode: 'abc' });
    if (chemin.endsWith('/tags')) return json({ tags: [] });
    if (chemin.endsWith('/me')) return json({ email: 'moi@e2e.test', name: 'Moi', role: 'admin' });
    return json({});
  });
}
const ouvrir = (page: Page, id: string) => page.getByTestId(`inbox-ligne-${id}`).getByRole('button', { name: 'Ouvrir la conversation' }).click();
/** Relit tout de suite, sans attendre le minuteur : ce que fait l'Inbox quand elle marque un fil lu. */
const relire = (page: Page) => page.evaluate(() => { window.dispatchEvent(new Event('mba:unread-changed')); });
const cloche = (page: Page) => page.getByTestId('inbox-cloche');

test.describe('La cloche de l’Inbox', () => {
  test('🔴 allumée d’un clic, elle sonne et notifie sur une autre page, une seule fois, et un clic ouvre la conversation', async ({ page }) => {
    const etat: Etat = { count: 0, attente: null, appels: [] };
    await monter(page, etat);
    await page.goto('/inbox');
    await expect(cloche(page)).toHaveText('Me prévenir');
    await cloche(page).click();
    await expect(page.getByTestId('inbox-cloche-dit')).toContainText('même quand la console est derrière un autre onglet');
    await expect(cloche(page)).toHaveAccessibleName('Ne plus me prévenir');
    await expect.poll(() => dit(page)).toEqual({ notes: 2, demandes: 1, notifications: ['Vous serez prévenu ici | Dès qu’une conversation entre dans « À traiter ».'] });

    etat.appels.length = 0;
    await page.goto('/contacts');
    await expect.poll(() => etat.appels).toEqual(['?attente=1']);
    await expect(page).toHaveTitle('Messaging Me');
    // Refusé, le worker laisserait la place à un minuteur de la page, que rien d'autre ne distingue ici.
    await expect.poll(() => page.workers().map((w) => new URL(w.url()).pathname)).toEqual(['/guet.js']);
    Object.assign(etat, { count: 1, attente: CLAIRE });
    // Rien ne la presse : c'est lui, toutes les dix secondes, qui l'entend.
    await expect.poll(async () => (await dit(page)).notifications, { timeout: 15_000 }).toEqual(['À traiter : Claire | Vous livrez en Suisse ?']);
    await expect(page).toHaveTitle('(1) Inbox');
    await relire(page);
    await relire(page);
    await expect.poll(() => etat.appels.length).toBeGreaterThanOrEqual(4);
    expect((await dit(page)).notifications).toHaveLength(1);

    await page.evaluate(() => (window as unknown as { dit: Dit }).dit.notifications[0]!.clic());
    await expect(page).toHaveURL(/\/inbox\?c=c-wa/);
    await expect(page.getByTestId('conversation-entete-c-wa')).toContainText('Claire');
  });

  test('un visiteur sans nom est nommé comme dans la liste, et ce qui attendait déjà quand on l’allume ne sonne pas', async ({ page }) => {
    const etat: Etat = { count: 1, attente: CLAIRE, appels: [] };
    await monter(page, etat);
    await page.goto('/inbox');
    await cloche(page).click();
    await expect.poll(async () => (await dit(page)).notifications).toHaveLength(1);
    await relire(page);
    etat.attente = VISITEUR;
    await relire(page);
    await expect.poll(async () => (await dit(page)).notifications.slice(1)).toEqual(['À traiter : Visiteur 3f9a | Il reste du bleu ?']);
  });

  test('🔴 la conversation qu’on lit ne sonne pas ; une autre, si', async ({ page }) => {
    const etat: Etat = { count: 0, attente: null, appels: [] };
    await monter(page, etat);
    await page.goto('/inbox');
    await cloche(page).click();
    await page.mouse.click(5, 5); // referme le panneau de la cloche
    await ouvrir(page, 'c-wa');
    await expect(page.getByTestId('zone-saisie')).toBeVisible();
    const avant = (await dit(page)).notifications.length;
    etat.attente = CLAIRE;
    const lus = etat.appels.length;
    await relire(page);
    await expect.poll(() => etat.appels.length).toBeGreaterThan(lus);
    etat.attente = VISITEUR;
    await relire(page);
    await expect.poll(async () => (await dit(page)).notifications.slice(avant)).toEqual(['À traiter : Visiteur 3f9a | Il reste du bleu ?']);
  });

  test('un navigateur qui refuse les notifications garde le son, et la cloche le dit', async ({ page }) => {
    const etat: Etat = { count: 0, attente: null, appels: [] };
    await monter(page, etat, 'denied');
    await page.goto('/inbox');
    await cloche(page).click();
    await expect(page.getByTestId('inbox-cloche-dit')).toContainText('Votre navigateur bloque les notifications de la console');
    etat.attente = CLAIRE;
    await relire(page);
    await expect.poll(() => dit(page)).toEqual({ notes: 4, demandes: 1, notifications: [] });
  });

  test('🔴 éteinte, ou devant une API d’avant : rien ne sonne, la pastille se lit comme avant, et le nombre reste dans l’onglet', async ({ page }) => {
    const etat: Etat = { count: 3, attente: null, appels: [] };
    await monter(page, etat);
    await page.goto('/inbox');
    await cloche(page).click();
    await page.mouse.click(5, 5);
    await cloche(page).click();
    await expect(cloche(page)).toHaveText('Me prévenir');
    await expect.poll(() => etat.appels.at(-1)).toBe('');
    Object.assign(etat, { attente: CLAIRE });
    etat.appels.length = 0;
    await relire(page);
    await expect.poll(() => etat.appels).toEqual(['']);
    await expect(page).toHaveTitle('(3) Inbox');
    expect((await dit(page)).notifications).toHaveLength(1); // l'exemple montré en l'allumant

    etat.attente = undefined;
    await page.goto('/inbox');
    await expect(page).toHaveTitle('(3) Inbox');
    await expect(cloche(page)).toHaveCount(0);

    etat.count = 0;
    await relire(page);
    await expect(page).toHaveTitle('Messaging Me');
  });

  test('chez un client qu’on observe, pas de cloche : elle n’y sonnerait pas', async ({ page }) => {
    const etat: Etat = { count: 1, attente: CLAIRE, appels: [] };
    await monter(page, etat);
    await page.addInitScript(() => {
      const session = JSON.parse(window.localStorage.getItem('mba.session')!) as object;
      window.localStorage.setItem('mba.session', JSON.stringify({ ...session, observation: 'Maison Lin' }));
      window.localStorage.setItem('mm.cloche', '1');
    });
    await page.goto('/inbox');
    await expect(page).toHaveTitle('(1) Inbox');
    await expect(cloche(page)).toHaveCount(0);
    expect((await dit(page)).notifications).toEqual([]);
    expect(etat.appels.filter((a) => a !== '')).toEqual([]);
  });

  test('l’en-tête de la liste tient sur une ligne, dans les sept langues, du téléphone à l’ordinateur', async ({ page }) => {
    const etat: Etat = { count: 0, attente: null, appels: [] };
    await monter(page, etat);
    for (const langue of LANGUES) {
      await page.addInitScript((l) => window.localStorage.setItem('mba_locale', l), langue);
      await page.goto('/inbox');
      if (langue !== 'fr') await expect(cloche(page)).not.toHaveText('Me prévenir'); // le dictionnaire est arrivé
      for (const width of [360, 768, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        await pasDeDebordement(page);
        const boites = await Promise.all([page.getByTestId('inbox-titre-dossier'), cloche(page)].map((x) => x.boundingBox()));
        expect(boites[0]!.x + boites[0]!.width, `${langue}, ${width} px : le titre et la cloche ne se touchent pas`).toBeLessThanOrEqual(boites[1]!.x);
        expect(boites[1]!.height, `${langue}, ${width} px : la cloche sur une ligne`).toBeLessThanOrEqual(24);
        const coupe = await page.getByTestId('inbox-titre-dossier').evaluate((e) => e.scrollWidth - e.clientWidth);
        expect(coupe, `${langue}, ${width} px : « Tout » n’est pas coupé`).toBeLessThanOrEqual(0);
      }
    }
  });
});

test.describe('La présence d’un visiteur du site', () => {
  test('🔴 en ligne : sa page ; parti : depuis quand, et une ligne au-dessus de la réponse. Rien pour un numéro WhatsApp', async ({ page }) => {
    const etat: Etat = { count: 0, attente: null, appels: [], presence: { enLigne: true, vuIlYaS: 4, page: '/canapes/lin' } };
    await monter(page, etat);
    await page.goto('/inbox');
    await ouvrir(page, 'c-site');
    const entete = page.getByTestId('conversation-entete-c-site');
    await expect(entete.getByTestId('presence-visiteur')).toHaveText('En lignesur : /canapes/lin');
    await expect(page.getByTestId('visiteur-parti')).toHaveCount(0);

    etat.presence = { enLigne: false, vuIlYaS: 730, page: '/canapes/lin' };
    await expect(entete.getByTestId('presence-visiteur')).toHaveText('Parti il y a 12 minsur : /canapes/lin', { timeout: 10_000 });
    await expect(page.getByTestId('visiteur-parti')).toHaveText('Parti il y a 12 min : il lira votre réponse à son retour.');
    await expect(page.getByTestId('zone-saisie')).toBeEnabled();

    await ouvrir(page, 'c-wa');
    await expect(page.getByTestId('conversation-entete-c-wa')).toBeVisible();
    await expect(page.getByTestId('presence-visiteur')).toHaveCount(0);
    await expect(page.getByTestId('visiteur-parti')).toHaveCount(0);
  });

  test('une API d’avant, ou un visiteur jamais vu : rien ne s’affiche', async ({ page }) => {
    await monter(page, { count: 0, appels: [] });
    await page.goto('/inbox');
    await ouvrir(page, 'c-site');
    await expect(page.getByTestId('zone-saisie')).toBeVisible();
    await expect(page.getByTestId('presence-visiteur')).toHaveCount(0);
  });

  test('au téléphone : dans le menu de la conversation, et la ligne au-dessus de la réponse', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await monter(page, { count: 0, appels: [], presence: { enLigne: false, vuIlYaS: 240, page: `/${'tres-longue-page/'.repeat(11)}` } });
    await page.goto('/inbox');
    await ouvrir(page, 'c-site');
    await expect(page.getByTestId('visiteur-parti')).toBeVisible();
    const [ligne, saisie] = await Promise.all([page.getByTestId('visiteur-parti'), page.getByTestId('zone-saisie')].map((x) => x.boundingBox()));
    expect(ligne!.y + ligne!.height).toBeLessThanOrEqual(saisie!.y);
    await expect(page.getByTestId('presence-visiteur').first()).toBeHidden();
    await page.getByTestId('fil-menu').click();
    await expect(page.getByTestId('fil-tiroir').getByTestId('presence-visiteur')).toContainText('Parti il y a 4 min');
    await pasDeDebordement(page);
  });
});
