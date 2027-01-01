import { test, expect } from './aide/test';

/**
 * RANGER LA CONVERSATION OUVERTE dans un dossier (2026-09-09, demande de Julien).
 *
 * 🔴 CE QUE SEUL UN TEST DE BOUT EN BOUT PEUT VOIR ICI. Les routes sont tenues par `tests/http-inbox.test.ts`
 * et l'union SQL par un test d'intégration. Ce qui reste est la seule chose qui se décide À L'ÉCRAN : QUELLES
 * destinations sont proposées, et quand. Un menu qui les offre toutes en permanence passerait tous les autres
 * tests tout en proposant de ranger une conversation là où elle est déjà.
 *
 * ⚠️ Le point le plus délicat : « À traiter » et le bouton « Rendre la main » sont les deux moitiés d'une
 * BASCULE. Ils ne doivent jamais être visibles ensemble, sinon l'écran offre deux fois le même choix, et le
 * dépôt a déjà payé ce défaut sur le contrôle du fil.
 */
const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };

const CONV = {
  id: 'c1', waId: '33600000001', profileName: 'Alice', lastPreview: 'bonjour',
  lastMessageAt: '2026-09-09T10:00:00Z', controlOwner: 'app_workflow', unread: false,
  curseur: '2026-09-09T10:00:00Z', signaleeMain: false,
};
const THREAD = { messages: [], windowOpen: true, controlOwner: 'app_workflow' };
const COMPTEURS = { tout: 1, aTraiter: 0, signalees: 0, archivees: 0, nonAffectees: 1, parMembre: [] };

async function monter(page: import('@playwright/test').Page, opts: {
  controlOwner?: string; signaleeMain?: boolean; traitee?: boolean; urgente?: boolean; dossier?: string; appels?: string[];
  /** Absent : une API d'avant « En attente » (0398), qui ne rend ni le champ ni le compteur. */
  enAttente?: boolean;
  /** Le fil affiché, et ce que le serveur répond à « En attente » quand il la refuse (409). */
  messages?: unknown[]; refus?: string;
  /** Le chargement du fil échoue : rien ne s'affiche, et le menu « Ranger dans… » est pourtant là. */
  filEnPanne?: boolean;
  /** Ce que répond l'envoi d'un message quand il échoue. */
  envoiRefuse?: string;
  /** Les corps postés sur `mettre-en-attente`. */
  corps?: unknown[];
  /**
   * Le fil n'a-t-il AUCUN message ? C'est l'etat d'un fil qu'un operateur vient d'ouvrir depuis la fiche
   * d'un contact (lot 6) : l'apercu est nul, parce que personne n'a encore parle.
   */
  sansMessage?: boolean;
} = {}) {
  const appels = opts.appels ?? [];
  const owner = opts.controlOwner ?? 'app_workflow';
  // 🔴 LE FAUX SERVEUR SE SOUVIENT DE « TRAITÉ ». Après le geste, l'écran recharge la liste, et la conversation ouverte la suit
  // (`ouverteApresRechargement`) : une liste qui rendrait encore l'ancien état retirerait la pastille posée par le geste, qui ne
  // vivrait alors que le temps de ce rechargement, et l'essai passerait ou non selon la vitesse de la machine.
  let traitee = opts.traitee === true;
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const url = req.url();
    appels.push(`${req.method()} ${url}`);
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (/\/conversations\/counts/.test(url)) return json(COMPTEURS);
    if (/\/(signaler|ne-plus-signaler)$/.test(url)) return json({ signalee: true });
    if (/\/(urgent|ne-plus-urgent)$/.test(url)) return json({ urgente: true });
    if (/\/(traiter|ne-plus-traiter)$/.test(url)) { traitee = /\/traiter$/.test(url); return json({ traitee: true }); }
    if (/\/prendre$/.test(url)) return json({ controlOwner: 'app_human' });
    if (/\/(archive|unarchive)$/.test(url)) return json({ archived: true });
    if (/\/mettre-en-attente$/.test(url)) {
      opts.corps?.push(req.postDataJSON());
      if (opts.refus === undefined) return json({ enAttente: true });
      return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: opts.refus, code: 'client_a_ecrit' }) });
    }
    if (/\/ne-plus-attendre$/.test(url)) return json({ enAttente: false });
    if (opts.envoiRefuse !== undefined && /\/c1\/reply$/.test(url)) {
      return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: opts.envoiRefuse }) });
    }
    if (opts.filEnPanne === true && /\/c1\/messages(\?|$)/.test(url)) return route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"panne"}' });
    if (/\/c1\/messages(\?|$)/.test(url)) return json({ ...THREAD, controlOwner: owner, messages: url.includes('afterId') ? [] : opts.messages ?? [] });
    if (/\/conversations\?|\/conversations$/.test(url)) {
      return json({ conversations: [{
        ...CONV, controlOwner: owner, signaleeMain: opts.signaleeMain === true, traitee,
        urgente: opts.urgente === true,
        ...(opts.enAttente === undefined ? {} : { enAttente: opts.enAttente }),
        ...(opts.sansMessage === true ? { lastPreview: null } : {}),
      }] });
    }
    if (url.includes('/users')) return json({ users: [] });
    if (url.includes('/unread-count')) return json({ count: 0 });
    if (url.endsWith('/me')) return json({ email: SESSION.email, name: 'Jean Test', role: 'admin' });
    return json({});
  });
  await page.goto('/inbox');
  if (opts.dossier) await page.getByTestId(`dossier-${opts.dossier}`).click();
  await page.getByRole('button', { name: /Ouvrir la conversation|Open conversation/ }).first().click();
  await page.getByTestId('ranger-dans').waitFor();
  return appels;
}

/** Les libellés réellement proposés, sans l'entrée-titre du menu. */
async function destinations(page: import('@playwright/test').Page, testid = 'ranger-dans'): Promise<string[]> {
  const tous = await page.getByTestId(testid).locator('option').allTextContents();
  return tous.slice(1);
}

test.describe('Inbox : ranger la conversation ouverte', () => {
  test('🔴 le scénario tient le fil : « À traiter » est proposé, et le bouton « Rendre la main » est ABSENT', async ({ page }) => {
    const appels = await monter(page);
    // « Traité » s'est ajouté le 2026-09-19 (migration 0160), juste après « À traiter » ; « Marquer urgent » le
    // 2026-10-06 (RC2, migration 0216), à côté du signalement.
    expect(await destinations(page)).toEqual(['À traiter', 'Traité', 'Marquer urgent', 'Signalé', 'Archivé']);
    await expect(page.getByTestId('inbox-rendre-la-main')).toHaveCount(0);

    await page.getByTestId('ranger-dans').selectOption('a-traiter');
    await expect.poll(() => appels.filter((a) => /POST .*\/prendre$/.test(a)).length, { timeout: 10_000 }).toBe(1);
  });

  test('🔴 un fil SANS AUCUN MESSAGE ne propose pas « À traiter », qui n y ferait rien', async ({ page }) => {
    // Un fil qu'un opérateur vient d'ouvrir depuis une fiche contact est `app_workflow` par défaut, donc
    // l'option s'affichait ; la prise du fil RÉUSSISSAIT, et le fil n'entrait pourtant pas dans « À
    // traiter », que ce dossier exclut faute de message (arbitrage du 2026-09-23). L'écran annonçait donc
    // un succès sans effet visible : c'est le motif « offert-et-inerte » que ce produit s'interdit ailleurs.
    await monter(page, { sansMessage: true });
    expect(await destinations(page)).toEqual(['Traité', 'Marquer urgent', 'Signalé', 'Archivé']);
  });

  test('🔴 un opérateur tient le fil : « À traiter » DISPARAÎT du menu, le bouton prend le relais', async ({ page }) => {
    // La preuve inverse, et c'est elle qui empêche les deux endroits pour le même choix : sans elle, un menu
    // qui proposerait toujours « À traiter » passerait le cas ci-dessus.
    await monter(page, { controlOwner: 'app_human' });
    expect(await destinations(page)).toEqual(['Traité', 'Marquer urgent', 'Signalé', 'Archivé']);
    await expect(page.getByTestId('inbox-rendre-la-main')).toBeVisible();
  });

  test('🔴 le menu DIT si le signalement est manuel, il ne le devine pas', async ({ page }) => {
    // Sur une conversation signalée par le MODÈLE, `signaleeMain` reste faux et l'écran propose « Signalé »,
    // pas « Ne plus signaler » : ce dernier n'aurait aucun effet visible, et l'opérateur cliquerait deux fois
    // avant de conclure que l'écran est cassé.
    await monter(page, { signaleeMain: true });
    expect(await destinations(page)).toContain('Ne plus signaler');
    expect(await destinations(page)).not.toContain('Signalé');
  });

  test('signaler poste sur la bonne adresse', async ({ page }) => {
    const appels = await monter(page);
    await page.getByTestId('ranger-dans').selectOption('signaler');
    await expect.poll(() => appels.filter((a) => /POST .*\/signaler$/.test(a)).length, { timeout: 10_000 }).toBe(1);
  });

  test('🔴 depuis le dossier Archivé, le menu propose DÉSARCHIVER, pas archiver', async ({ page }) => {
    const appels = await monter(page, { dossier: 'archivees' });
    expect(await destinations(page)).toContain('Désarchiver');
    expect(await destinations(page)).not.toContain('Archivé');

    await page.getByTestId('ranger-dans').selectOption('desarchiver');
    await expect.poll(() => appels.filter((a) => /POST .*\/unarchive$/.test(a)).length, { timeout: 10_000 }).toBe(1);
  });

  test('archiver depuis la conversation ouverte, sans repasser par la liste', async ({ page }) => {
    // Le geste existait, mais SEULEMENT en cochant une case dans la liste : sur la conversation ouverte, il
    // fallait revenir en arrière pour ranger ce qu'on venait de finir de lire.
    const appels = await monter(page);
    await page.getByTestId('ranger-dans').selectOption('archiver');
    await expect.poll(() => appels.filter((a) => /POST .*\/archive$/.test(a)).length, { timeout: 10_000 }).toBe(1);
  });

  test('🔴 « Traité » poste sur la bonne adresse', async ({ page }) => {
    const appels = await monter(page, { controlOwner: 'app_human' });
    await page.getByTestId('ranger-dans').selectOption('traiter');
    await expect.poll(() => appels.filter((a) => /POST .*\/c1\/traiter$/.test(a)).length, { timeout: 10_000 }).toBe(1);
  });

  test('🔴 une conversation TRAITÉE propose son contraire, et jamais « À traiter »', async ({ page }) => {
    // « À traiter » y serait une prise du fil SANS effet visible : le dossier exclut ce qui est traité. Même
    // si le scénario tient le fil, c'est « Ne plus marquer traité » qui la rend à son dossier.
    const appels = await monter(page, { traitee: true });
    expect(await destinations(page)).toEqual(['Ne plus marquer traité', 'Signalé', 'Archivé']);
    await page.getByTestId('ranger-dans').selectOption('ne-plus-traiter');
    await expect.poll(() => appels.filter((a) => /POST .*\/c1\/ne-plus-traiter$/.test(a)).length, { timeout: 10_000 }).toBe(1);
  });

  test('🔴 « Marquer urgent » poste sur la bonne adresse', async ({ page }) => {
    const appels = await monter(page);
    await page.getByTestId('ranger-dans').selectOption('urgent');
    await expect.poll(() => appels.filter((a) => /POST .*\/c1\/urgent$/.test(a)).length, { timeout: 10_000 }).toBe(1);
  });

  test('🔴 une conversation URGENTE propose « Plus urgent », pas « Marquer urgent »', async ({ page }) => {
    const appels = await monter(page, { urgente: true });
    expect(await destinations(page)).toContain('Plus urgent');
    expect(await destinations(page)).not.toContain('Marquer urgent');
    await expect(page.getByTestId('thread-urgente')).toBeVisible();
    await page.getByTestId('ranger-dans').selectOption('ne-plus-urgent');
    await expect.poll(() => appels.filter((a) => /POST .*\/c1\/ne-plus-urgent$/.test(a)).length, { timeout: 10_000 }).toBe(1);
  });

  test('🔴 depuis Archivé, l’urgence n’est pas proposée : le dossier « Urgent » exclut les archivées', async ({ page }) => {
    await monter(page, { dossier: 'archivees' });
    const dest = await destinations(page);
    expect(dest).not.toContain('Marquer urgent');
    expect(dest).not.toContain('Plus urgent');
  });

  test('« En attente » se propose juste avant « Traité », et son contraire quand elle l’est déjà', async ({ page }) => {
    await monter(page, { controlOwner: 'app_human', enAttente: false });
    expect(await destinations(page)).toEqual(['En attente', 'Traité', 'Marquer urgent', 'Signalé', 'Archivé']);
  });

  test('🔴 « Ne plus mettre en attente » poste sur la bonne adresse', async ({ page }) => {
    const appels = await monter(page, { controlOwner: 'app_human', enAttente: true });
    expect(await destinations(page)).toEqual(['Ne plus mettre en attente', 'Traité', 'Marquer urgent', 'Signalé', 'Archivé']);
    await page.getByTestId('ranger-dans').selectOption('ne-plus-attendre');
    await expect.poll(() => appels.filter((a) => /POST .*\/c1\/ne-plus-attendre$/.test(a)).length, { timeout: 10_000 }).toBe(1);
  });

  test('🔴 « En attente » dit au serveur jusqu’où le FIL a été lu, pas la liste, et rouvre la main à l’équipe', async ({ page }) => {
    // Le fil se rafraîchit toutes les 4 s, la liste toutes les 15 : l'instant de la liste ferait refuser le geste sur un
    // message que l'opérateur a pourtant sous les yeux.
    const corps: unknown[] = [];
    await monter(page, {
      enAttente: false, corps, messages: [
        { id: 'm1', direction: 'in', type: 'text', body: 'bonjour', buttonPayload: null, createdAt: '2026-09-09T10:00:00.000Z', curseur: '2026-09-09T10:00:00.000001Z' },
        { id: 'm2', direction: 'in', type: 'text', body: 'vous êtes là ?', buttonPayload: null, createdAt: '2026-09-09T10:05:00.123Z', curseur: '2026-09-09T10:05:00.123456Z' },
      ],
    });
    await expect(page.getByText('vous êtes là ?')).toBeVisible();
    await expect(page.getByTestId('inbox-rendre-la-main')).toHaveCount(0);
    await page.getByTestId('ranger-dans').selectOption('attente');
    await expect.poll(() => corps, { timeout: 10_000 }).toEqual([{ vuJusqua: '2026-09-09T10:05:00.123456Z' }]);
    // Le serveur a pris le fil : le bouton inverse le dit sans attendre le tour suivant.
    await expect(page.getByTestId('inbox-rendre-la-main')).toBeVisible();
  });

  for (const filEnPanne of [false, true]) {
    test(`🔴 ${filEnPanne ? 'un fil qui n’a pas pu se charger' : 'un fil sans message affiché'} : le geste dit l’instant de la LISTE, jamais rien`, async ({ page }) => {
      // Sans instant, le serveur ne vérifie rien : un message arrivé depuis la liste, jamais affiché, serait caché.
      const corps: unknown[] = [];
      await monter(page, { enAttente: false, corps, filEnPanne });
      await page.getByTestId('ranger-dans').selectOption('attente');
      await expect.poll(() => corps, { timeout: 10_000 }).toEqual([{ vuJusqua: CONV.curseur }]);
    });
  }

  test('🔴 ranger n’efface pas un échec d’ENVOI encore affiché, seulement son propre refus', async ({ page }) => {
    await monter(page, { controlOwner: 'app_human', enAttente: false, envoiRefuse: 'Le numéro est suspendu.' });
    await page.getByTestId('zone-saisie').fill('Bonjour');
    await page.getByTestId('bouton-envoyer').click();
    await expect(page.getByText('Le numéro est suspendu.')).toBeVisible();
    await page.getByTestId('ranger-dans').selectOption('traiter');
    await expect(page.getByTestId('thread-traitee')).toBeVisible();
    await expect(page.getByText('Le numéro est suspendu.')).toBeVisible();
  });

  test('🔴 un refus du serveur se LIT, et rien ne dit que la conversation est en attente', async ({ page }) => {
    // Un échec de rangement se tait d'ordinaire ici ; celui-ci dit quoi faire (relire), il ne peut pas se perdre.
    const refus = 'Le contact vient d’écrire : relisez la conversation avant de la mettre en attente.';
    await monter(page, { controlOwner: 'app_human', enAttente: false, refus });
    await page.getByTestId('ranger-dans').selectOption('attente');
    await expect(page.getByText(refus)).toBeVisible();
    await expect(page.getByTestId('thread-enAttente')).toHaveCount(0);
    expect(await destinations(page)).toContain('En attente');
    // Le geste suivant efface le refus : il ne parle plus de ce qu'on vient de faire.
    await page.getByTestId('ranger-dans').selectOption('signaler');
    await expect(page.getByText(refus)).toHaveCount(0);
  });

  test('🔴 depuis Archivé, la conversation ouverte garde ses gestes, sans « En attente » que le serveur refuserait', async ({ page }) => {
    // Seule la SÉLECTION s'y réduit à « Désarchiver » (`destinationsEnLot`).
    await monter(page, { dossier: 'archivees', enAttente: false });
    expect(await destinations(page)).toEqual(['À traiter', 'Signalé', 'Désarchiver']);
  });

  test('depuis Archivé, une conversation signalée à la main propose « Ne plus signaler »', async ({ page }) => {
    await monter(page, { dossier: 'archivees', enAttente: false, controlOwner: 'app_human', signaleeMain: true });
    expect(await destinations(page)).toEqual(['Ne plus signaler', 'Désarchiver']);
  });

  test('🔴 une API d’avant « En attente » : ni geste ni pastille, « Traité » compris', async ({ page }) => {
    // La console peut servir une API revenue en arrière : elle n'a pas la route, proposer le geste mènerait à un échec.
    await monter(page, { controlOwner: 'app_human' });
    expect(await destinations(page)).toEqual(['Traité', 'Marquer urgent', 'Signalé', 'Archivé']);
    await page.getByTestId('ranger-dans').selectOption('traiter');
    await expect(page.getByTestId('ranger-dans')).toBeEnabled();
    expect((await destinations(page)).filter((d) => /attente/.test(d))).toEqual([]);
    await expect(page.getByTestId('thread-enAttente')).toHaveCount(0);
  });

  test('le menu retombe TOUJOURS sur son libellé : il déclenche une action, il ne porte pas un état', async ({ page }) => {
    // Laisser l'option choisie affichée ferait croire à un réglage, et re-choisir la même ne ferait rien.
    await monter(page);
    await page.getByTestId('ranger-dans').selectOption('signaler');
    await expect(page.getByTestId('ranger-dans')).toHaveValue('');
  });
});

/**
 * RANGER UNE SÉLECTION (2026-09-09, seconde demande de Julien le même jour).
 *
 * 🔴 CE QUE SEUL UN TEST DE BOUT EN BOUT PEUT VOIR ICI, et c'est DIFFÉRENT du menu ci-dessus. Une sélection
 * est HÉTÉROGÈNE : ses destinations se déduisent du DOSSIER, pas de l'état de chaque ligne. Le choix des
 * options est tenu par `tests/web-inbox-rangement.test.ts` (module pur) ; ce qui se joue ici, c'est le
 * CÂBLAGE : que le geste parte pour CHAQUE ligne cochée, et pour elles seules.
 */
const DEUX = [
  { ...CONV, id: 'c1', waId: '33600000001', profileName: 'Alice' },
  { ...CONV, id: 'c2', waId: '33600000002', profileName: 'Bruno' },
];

async function monterListe(page: import('@playwright/test').Page, opts: {
  dossier?: string; conversations?: Array<(typeof DEUX)[number] & { traitee?: boolean; enAttente?: boolean }>; appels?: string[];
  /** Le refus (409) opposé à « En attente », par conversation ; et les corps postés, par conversation. */
  refus?: Record<string, string>; corps?: Record<string, unknown>;
} = {}) {
  const appels = opts.appels ?? [];
  const liste = opts.conversations ?? DEUX;
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const url = req.url();
    appels.push(`${req.method()} ${url}`);
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (/\/conversations\/counts/.test(url)) return json({ ...COMPTEURS, tout: liste.length });
    if (/\/(signaler|ne-plus-signaler)$/.test(url)) return json({ signalee: true });
    if (/\/(traiter|ne-plus-traiter)$/.test(url)) return json({ traitee: true });
    if (/\/prendre$/.test(url)) return json({ controlOwner: 'app_human' });
    if (/\/(archive|unarchive)$/.test(url)) return json({ archived: true });
    const pose = /\/conversations\/(\w+)\/mettre-en-attente$/.exec(url)?.[1];
    if (pose !== undefined) {
      if (opts.corps) opts.corps[pose] = req.postDataJSON();
      const refus = opts.refus?.[pose];
      if (refus === undefined) return json({ enAttente: true });
      return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: refus, code: 'client_a_ecrit' }) });
    }
    if (/\/ne-plus-attendre$/.test(url)) return json({ enAttente: false });
    if (/\/conversations\?|\/conversations$/.test(url)) return json({ conversations: liste });
    if (url.includes('/users')) return json({ users: [] });
    if (url.includes('/unread-count')) return json({ count: 0 });
    if (url.endsWith('/me')) return json({ email: SESSION.email, name: 'Jean Test', role: 'admin' });
    return json({});
  });
  await page.goto('/inbox');
  if (opts.dossier) await page.getByTestId(`dossier-${opts.dossier}`).click();
  for (const c of liste) await page.getByTestId(`cocher-${c.id}`).check();
  await page.getByTestId('inbox-ranger-selection').waitFor();
  return appels;
}

/**
 * 🔴 ATTENDRE LA FIN DU GESTE AVANT DE COMPTER LES APPELS, et c'est une leçon PAYÉE.
 *
 * Ces tests comptaient d'abord avec `expect.poll(...).toBe(1)` juste après le clic. Les rangements partent
 * SÉQUENTIELLEMENT : le compteur passe par 1 avant d'atteindre 2, et un `poll` s'arrête à la première
 * évaluation vraie. L'assertion passait donc AUSSI sur du code sans filtrage, qui postait sur les deux
 * lignes. Vérifié par mutation : douze tests sur douze au vert avec le défaut en place.
 *
 * La barre disparaît quand le rangement est TERMINÉ (la sélection est vidée à la fin, pas avant) : c'est le
 * seul instant où compter a un sens, et le compte est alors FIGÉ, donc `expect` et non `expect.poll`.
 */
async function finDuRangement(page: import('@playwright/test').Page): Promise<void> {
  await expect(page.getByTestId('inbox-ranger-selection')).toHaveCount(0, { timeout: 10_000 });
}

test.describe('Inbox : ranger une SÉLECTION', () => {
  test('🔴 le menu offre les trois destinations, là où il n’y avait que « Archiver »', async ({ page }) => {
    await monterListe(page);
    expect(await destinations(page, 'inbox-ranger-selection')).toEqual(['À traiter', 'Traité', 'Signalé', 'Archivé']);
  });

  test('🔴 le geste part pour CHAQUE ligne cochée, pas seulement la première', async ({ page }) => {
    // La garde du câblage : une boucle qui sortirait au premier tour, ou un appel posé hors boucle, passerait
    // un test qui se contente de vérifier qu'« un » appel est parti.
    const appels = await monterListe(page);
    await page.getByTestId('inbox-ranger-selection').selectOption('a-traiter');
    await finDuRangement(page);
    expect(appels.filter((a) => /POST .*\/prendre$/.test(a)).length).toBe(2);
    expect(appels.some((a) => /POST .*\/c1\/prendre$/.test(a))).toBe(true);
    expect(appels.some((a) => /POST .*\/c2\/prendre$/.test(a))).toBe(true);
  });

  test('🔴 depuis « Signalé », « Ne plus signaler » est ABSENT quand seul le MODÈLE a signalé', async ({ page }) => {
    // Le constat de l'analyse n'est pas effaçable à la main : proposer le geste ferait cliquer deux fois
    // avant de conclure que l'écran est cassé. C'est la même règle que sur la conversation ouverte.
    await monterListe(page, { dossier: 'signalees' });
    const dest = await destinations(page, 'inbox-ranger-selection');
    expect(dest).not.toContain('Ne plus signaler');
    expect(dest).not.toContain('Signalé');
  });

  test('🔴 sélection MIXTE : le geste ne part que sur la ligne signalée à la main', async ({ page }) => {
    // La preuve inverse du cas précédent, ET la garde du filtrage. Sans elle, « ne plus signaler » partirait
    // aussi sur la ligne du modèle : l'appel réussirait, la ligne resterait dans le dossier, et on aurait
    // écrit pour rien.
    const mixte = [{ ...DEUX[0], signaleeMain: true }, { ...DEUX[1], signaleeMain: false }];
    const appels = await monterListe(page, { dossier: 'signalees', conversations: mixte });
    expect(await destinations(page, 'inbox-ranger-selection')).toContain('Ne plus signaler');

    await page.getByTestId('inbox-ranger-selection').selectOption('ne-plus-signaler');
    await finDuRangement(page);
    expect(appels.filter((a) => /POST .*\/ne-plus-signaler$/.test(a)).length).toBe(1);
    expect(appels.some((a) => /POST .*\/c1\/ne-plus-signaler$/.test(a))).toBe(true);
    expect(appels.some((a) => /POST .*\/c2\/ne-plus-signaler$/.test(a))).toBe(false);
  });

  test('🔴 sélection MIXTE dans « Tout » : « Ne plus marquer traité » ne part que sur la ligne traitée', async ({ page }) => {
    // Même garde que pour le signalement : sans le filtrage, l'appel partirait aussi sur la ligne qui ne
    // l'est pas, réussirait, et n'aurait rien changé.
    const mixte = [{ ...DEUX[0], traitee: true }, { ...DEUX[1], traitee: false }];
    const appels = await monterListe(page, { conversations: mixte });
    expect(await destinations(page, 'inbox-ranger-selection')).toEqual(['À traiter', 'Traité', 'Ne plus marquer traité', 'Signalé', 'Archivé']);

    await page.getByTestId('inbox-ranger-selection').selectOption('ne-plus-traiter');
    await finDuRangement(page);
    expect(appels.filter((a) => /POST .*\/ne-plus-traiter$/.test(a)).length).toBe(1);
    expect(appels.some((a) => /POST .*\/c1\/ne-plus-traiter$/.test(a))).toBe(true);
  });

  test('🔴 « À traiter » en lot épargne les lignes TRAITÉES, comme la conversation ouverte', async ({ page }) => {
    // Prendre le fil d'une conversation traitée ne la ferait pas entrer dans un dossier qui l'exclut.
    const mixte = [{ ...DEUX[0], traitee: true }, { ...DEUX[1], traitee: false }];
    const appels = await monterListe(page, { conversations: mixte });
    await page.getByTestId('inbox-ranger-selection').selectOption('a-traiter');
    await finDuRangement(page);
    expect(appels.filter((a) => /POST .*\/prendre$/.test(a)).length).toBe(1);
    expect(appels.some((a) => /POST .*\/c2\/prendre$/.test(a))).toBe(true);
    // Et la ligne laissée de côté est DITE : l'opérateur ne doit pas croire avoir pris toute sa sélection.
    await expect(page.getByText(/laissée\(s\) de côté/)).toBeVisible();
  });

  test('🔴 une sélection ENTIÈREMENT traitée ne se voit pas proposer « À traiter »', async ({ page }) => {
    // Sur elle, le geste ne ferait rien : on ne propose que ce qui se voit.
    const traitees = [{ ...DEUX[0], traitee: true }, { ...DEUX[1], traitee: true }];
    await monterListe(page, { conversations: traitees });
    const dest = await destinations(page, 'inbox-ranger-selection');
    expect(dest).not.toContain('À traiter');
    // Ni « Traité » : sur des lignes déjà traitées, il ne changerait rien à l'écran.
    expect(dest).not.toContain('Traité');
  });

  test('« Traité » en lot part pour CHAQUE ligne cochée', async ({ page }) => {
    const appels = await monterListe(page);
    await page.getByTestId('inbox-ranger-selection').selectOption('traiter');
    await finDuRangement(page);
    expect(appels.filter((a) => /POST .*\/traiter$/.test(a) && !/ne-plus-traiter$/.test(a)).length).toBe(2);
  });

  test('🔴 « En attente » en lot : chaque ligne part avec l’instant que la LISTE porte pour elle, sauf celles qui le sont déjà', async ({ page }) => {
    const corps: Record<string, unknown> = {};
    const liste = [
      { ...DEUX[0], enAttente: false, curseur: '2026-09-09T10:00:00.111111Z' },
      { ...DEUX[1], enAttente: false, curseur: '2026-09-09T09:00:00.222222Z' },
      { ...CONV, id: 'c3', waId: '33600000003', profileName: 'Chloé', enAttente: true },
    ];
    await monterListe(page, { conversations: liste, corps });
    expect(await destinations(page, 'inbox-ranger-selection')).toEqual(['À traiter', 'En attente', 'Ne plus mettre en attente', 'Traité', 'Signalé', 'Archivé']);
    await page.getByTestId('inbox-ranger-selection').selectOption('attente');
    await finDuRangement(page);
    expect(corps).toEqual({ c1: { vuJusqua: '2026-09-09T10:00:00.111111Z' }, c2: { vuJusqua: '2026-09-09T09:00:00.222222Z' } });
  });

  test('🔴 une ligne refusée n’arrête pas les autres : elle est comptée à part, avec la raison du serveur', async ({ page }) => {
    const raison = 'Le contact vient d’écrire : relisez la conversation avant de la mettre en attente.';
    const corps: Record<string, unknown> = {};
    await monterListe(page, { conversations: DEUX.map((c) => ({ ...c, enAttente: false })), corps, refus: { c1: raison } });
    await page.getByTestId('inbox-ranger-selection').selectOption('attente');
    await finDuRangement(page);
    expect(Object.keys(corps)).toEqual(['c1', 'c2']);
    await expect(page.getByText(`1 conversation(s) laissée(s) de côté. ${raison}`)).toBeVisible();
    // Un refus n'est pas une panne : le compte des échecs ne s'y ajoute pas.
    await expect(page.getByText(/n’ont pas pu être rangées/)).toHaveCount(0);
  });

  test('deux refus de raisons différentes : le compte, et où lire chacune', async ({ page }) => {
    await monterListe(page, { conversations: DEUX.map((c) => ({ ...c, enAttente: false })), refus: { c1: 'Raison une.', c2: 'Raison deux.' } });
    await page.getByTestId('inbox-ranger-selection').selectOption('attente');
    await finDuRangement(page);
    await expect(page.getByText('2 conversation(s) laissée(s) de côté. Mettez-les en attente une par une : la raison y est affichée.')).toBeVisible();
    await expect(page.getByText(/Raison/)).toHaveCount(0);
  });

  test('🔴 « À traiter » en lot épargne les lignes EN ATTENTE, et le dit', async ({ page }) => {
    const appels = await monterListe(page, { conversations: [{ ...DEUX[0], enAttente: true }, { ...DEUX[1], enAttente: false }] });
    await page.getByTestId('inbox-ranger-selection').selectOption('a-traiter');
    await finDuRangement(page);
    expect(appels.filter((a) => /POST .*\/prendre$/.test(a)).map((a) => /(c\d)\/prendre$/.exec(a)?.[1])).toEqual(['c2']);
    await expect(page.getByText(/1 conversation\(s\) « En attente » laissée\(s\) de côté/)).toBeVisible();
  });

  test('« Ne plus mettre en attente » en lot ne part que sur les lignes qui le sont', async ({ page }) => {
    const appels = await monterListe(page, { conversations: [{ ...DEUX[0], enAttente: true }, { ...DEUX[1], enAttente: false }] });
    await page.getByTestId('inbox-ranger-selection').selectOption('ne-plus-attendre');
    await finDuRangement(page);
    expect(appels.filter((a) => /POST .*\/ne-plus-attendre$/.test(a)).map((a) => /(c\d)\/ne-plus-attendre$/.exec(a)?.[1])).toEqual(['c1']);
  });

  test('le menu de la sélection retombe lui aussi sur son libellé', async ({ page }) => {
    await monterListe(page);
    await page.getByTestId('inbox-ranger-selection').selectOption('signaler');
    await expect(page.getByTestId('inbox-ranger-selection')).toHaveValue('');
  });
});
