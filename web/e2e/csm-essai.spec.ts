import { test, expect, type Page } from './aide/test';

/**
 * L'ESSAI D'UN APPEL REMONTE AU CSM (lot 4 du CSM virtuel, livraison 4.4 f ; Julien : « quand j'appuie sur Essayer, le
 * mieux serait que le CSM voie lui-même le résultat au lieu de demander ce que je vois »). À API simulée, sur la page des
 * connecteurs, panneau ouvert : le clic sur « Essayer » d'un appel que le dernier message du CSM lie part au CSM (sans les
 * en-têtes ni le corps envoyés), et le CSM répond aussitôt ; un appel qu'il n'a pas lié ne part pas ; des changements non
 * enregistrés de l'appel retiennent l'écran, et l'essai le lui dit.
 */
const AG = 't-e2e';
const SYS = '22222222-2222-4222-8222-222222222222';
const RQ = '33333333-3333-4333-8333-333333333333';
const PRO = ['inbox', 'scenarios', 'statistiques', 'email', 'console', 'assistants'];
const limites = { utilisateurs: 3, admins: null, contacts: null, envoisModelesMois: null, automations: null, suppressionsJour: null, adressesWebhook: 5, journalWebhooksJours: 30, conservationJours: 90, commissionPct: 20, badge: false, numeroInclus: true };
const OFFRE = {
  offre: 'pro', fonctions: PRO, limites, usage: { envoisModelesMois: 0, contacts: 0, automations: 0, membres: 1 },
  grille: { free: { fonctions: [], limites }, pro: { fonctions: PRO, limites }, entreprise: { fonctions: PRO, limites } }, upgradeUrl: 'https://console.e2e.test/offre',
};
const SOURCE = {
  id: SYS, kind: 'http', label: 'Mon CRM', baseUrl: 'https://crm.example', authKind: 'bearer', aAuthentification: true,
  status: 'active', lastOkAt: null, lastError: null, outilsActifs: 0, agents: 0,
};
const REQUETE = {
  id: RQ, tenantId: AG, sourceId: SYS, label: 'Créer la demande', methode: 'POST', chemin: '/demandes',
  parametres: [], entetes: [], corps: { mode: 'aucun' }, variables: [], outputPaths: [], valeursTest: {},
  outils: 0, scenarios: [], updatedAt: '2026-12-10T00:00:00.000Z',
};
/** Ce que la route d'essai rend : ce qui est parti (corps et en-têtes compris), que le CSM ne doit jamais recevoir. */
const RESULTAT = {
  ok: true, httpStatus: 201, dureeMs: 87,
  envoye: { url: 'https://crm.example/demandes', methode: 'POST', corps: { note: 'NE-PART-PAS' }, entetes: { 'X-Trace': 'NE-PART-PAS' } },
  apercu: '{"id":"d-42"}', chemins: ['id'], risqueMinimum: 'write',
};

const LE = '2026-12-10T10:00:00.000Z';
type Entree = Record<string, unknown>;
const seance = (fil: Entree[], o: Record<string, unknown> = {}) => ({
  id: 's1', fil, fiche: null, en_cours: false, suite_due: false, accord: null,
  budget: { offert_restant_eur: 10, sur_credit: false }, prochain_outil: null, ouverte: true, ...o,
});
const client = (id: string, texte: string): Entree => ({ id, role: 'client', texte, le: LE });
const csm = (id: string, texte: string): Entree => ({ id, role: 'csm', texte, le: LE });
const essai = (id: string): Entree => ({ id, role: 'essai', nom: 'Créer la demande', ok: true, statut: 201, le: LE });

async function monter(page: Page, o: {
  dernier: string; apresEssai: Entree[]; apresMessage?: Entree[];
  /** Le CSM travaille encore au chargement : son premier pas dure ce temps, puis rend le message `dernier`. */
  occupe?: number;
}) {
  const vu = { essais: [] as unknown[], pas: 0 };
  const depart = [client('c1', 'On essaie ?'), csm('m1', o.dernier)];
  let courante = o.occupe === undefined ? seance(depart) : seance([client('c1', 'On essaie ?')], { suite_due: true });
  let enTravail = o.occupe;
  /** Ce que le prochain pas ajoute : la réponse à l'essai, ou au message. */
  let apres: Entree[] = [];
  await page.addInitScript(() => {
    window.localStorage.setItem('mba.session', JSON.stringify({ token: 't', email: 'lea@e2e.test', role: 'admin', tenantId: 't-e2e' }));
    window.sessionStorage.setItem('mm.csm.ouvert', '1');
  });
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (url.includes('/csm/seance')) {
      if (url.endsWith('/essai')) {
        vu.essais.push(req.postDataJSON());
        courante = seance([...depart, essai('e1')], { suite_due: true });
        apres = o.apresEssai;
        return json({ seance: courante });
      }
      if (url.endsWith('/message')) {
        courante = seance([...courante.fil, client('c2', String((req.postDataJSON() as { texte?: unknown }).texte))], { suite_due: true });
        apres = o.apresMessage ?? [];
        return json({ seance: courante });
      }
      if (url.endsWith('/pas')) {
        vu.pas += 1;
        if (enTravail !== undefined) {
          // Le pas en cours au chargement : la personne clique « Essayer » pendant qu'il tourne.
          await new Promise((r) => setTimeout(r, enTravail));
          enTravail = undefined;
          courante = seance(depart);
          return json({ seance: courante, suite: false });
        }
        if (courante.suite_due) courante = seance([...courante.fil, ...apres]);
        return json({ seance: courante, suite: false });
      }
      return json({ seance: courante });
    }
    if (url.endsWith('/agent-requetes/test') && req.method() === 'POST') return json(RESULTAT);
    if (url.includes(`/agent-requetes/${RQ}`) && req.method() === 'PATCH') return json({ requete: { ...REQUETE, ...req.postDataJSON() } });
    if (url.includes('/agent-requetes')) return json({ requetes: [REQUETE], champs: [], catalogue: { fiche: [], contact: ['wa_id'], systeme: [], entetesReserves: [] } });
    if (url.includes('/agent-sources')) return json({ sources: [SOURCE] });
    if (url.endsWith('/me')) return json({ email: 'lea@e2e.test', name: 'Léa', role: 'admin' });
    if (url.endsWith('/offre')) return json(OFFRE);
    if (url.endsWith('/demarrage')) return json({ numero: false, outil: false, scenarioOuCampagne: false, agent: false, bulle: false });
    if (url.endsWith('/account-status')) return json({ hasNumber: false, number: null });
    if (url.includes('/unread-count')) return json({ count: 0 });
    if (url.includes('/workflows')) return json({ workflows: [] });
    if (url.includes('/user-fields')) return json({ fields: [] });
    if (url.includes('/settings')) return json({ mbaEnabled: false, rcsEnabled: false, hubspotListsEnabled: false, campaignsPaused: false });
    return json({});
  });
  return vu;
}

test.describe(`L’essai d’un appel remonte au CSM (${AG})`, () => {
  test('🔴 « Essayer » d’un appel que le CSM vient de lier lui transmet le résultat, sans en-têtes ni corps, et il répond aussitôt', async ({ page }) => {
    const vu = await monter(page, {
      dernier: `Cliquez [« Essayer »](objet:appel_essayer:${RQ}) : je lirai la réponse.`,
      apresEssai: [csm('m2', 'La demande d-42 est créée : l’appel marche.')],
    });
    await page.goto(`/connecteurs?appel=${RQ}`);
    await page.getByTestId('requete-essayer').click();
    await expect.poll(() => vu.essais[0]).toEqual({
      requete_id: RQ, nom: 'Créer la demande', non_enregistre: false,
      resultat: { ok: true, httpStatus: 201, dureeMs: 87, envoye: { url: 'https://crm.example/demandes', methode: 'POST' }, apercu: '{"id":"d-42"}', chemins: ['id'] },
    });
    expect(JSON.stringify(vu.essais)).not.toContain('NE-PART-PAS');
    await expect(page.getByTestId('csm-essai')).toContainText('Essai de « Créer la demande » transmis au CSM : réponse (201).');
    await expect(page.getByTestId('csm-message-csm').last()).toHaveText('La demande d-42 est créée : l’appel marche.');
  });

  test('🔴 4.5 : un essai cliqué pendant que le CSM travaille part dès qu’il a fini, s’il le demande alors (relecture de la 4.4 f)', async ({ page }) => {
    const vu = await monter(page, {
      dernier: `Cliquez [« Essayer »](objet:appel_essayer:${RQ}) : je lirai la réponse.`,
      apresEssai: [csm('m2', 'La demande d-42 est créée.')],
      occupe: 4000,
    });
    await page.goto(`/connecteurs?appel=${RQ}`);
    await expect(page.getByTestId('csm-travaille')).toBeVisible();
    await page.getByTestId('requete-essayer').click();
    // Rien ne part tant qu'il travaille ; à la fin de son pas, son message demande l'essai : il part alors.
    expect(vu.essais).toEqual([]);
    await expect.poll(() => vu.essais.length, { timeout: 15_000 }).toBe(1);
    await expect(page.getByTestId('csm-message-csm').last()).toHaveText('La demande d-42 est créée.');
  });

  test('un appel que le dernier message du CSM ne lie pas : son essai ne part pas', async ({ page }) => {
    const vu = await monter(page, { dernier: 'Votre système est branché.', apresEssai: [] });
    await page.goto(`/connecteurs?appel=${RQ}`);
    await page.getByTestId('requete-essayer').click();
    await expect(page.getByTestId('onglet-reponse')).toBeVisible();
    await page.waitForTimeout(1000);
    expect(vu.essais).toEqual([]);
    expect(vu.pas).toBe(0);
  });

  test('🔴 des changements non enregistrés de l’appel retiennent l’écran, et l’essai le dit au CSM ; enregistrés, ils ne retiennent plus rien', async ({ page }) => {
    // La réponse du CSM à l'essai : une écriture qui ouvrirait l'Accueil, si rien ne retenait l'écran.
    const ecrit: Entree = { id: 'o1', role: 'outil', outil: 'request_number_code', etat: 'fait', erreur: false, ecran: null, emmener: '/accueil', montrer: 'accueil-sans-numero', le: LE };
    const vu = await monter(page, {
      dernier: `Changez la méthode, puis [« Essayer »](objet:appel_essayer:${RQ}).`,
      apresEssai: [ecrit, csm('m2', 'Bon : il reste à l’enregistrer.')],
    });
    await page.goto(`/connecteurs?appel=${RQ}`);
    // Une liste, que la garde des champs touchés ne compte plus : seul le brouillon déclaré par l'appel retient l'écran.
    await page.getByTestId('requete-methode').selectOption('PUT');
    await page.getByTestId('requete-essayer').click();
    await expect.poll(() => (vu.essais[0] as { non_enregistre?: boolean } | undefined)?.non_enregistre).toBe(true);
    await expect(page.getByTestId('csm-message-csm').last()).toHaveText('Bon : il reste à l’enregistrer.', { timeout: 15_000 });
    await expect(page).toHaveURL(/\/connecteurs\?appel=/);
    await expect(page.getByTestId('csm-outil-voir')).toBeVisible();
    await expect(page.locator('[data-saisie-non-enregistree]')).toHaveCount(1);
    await page.getByTestId('requete-enregistrer').click();
    await expect(page.locator('[data-saisie-non-enregistree]')).toHaveCount(0);
  });

  test('🔴 sur un écran aux changements non enregistrés, le bouton que le CSM montre s’entoure quand même : rien ne quitte la page (relecture de la 4.5)', async ({ page }) => {
    const montre: Entree = { id: 'o1', role: 'outil', outil: 'montrer', etat: 'fait', erreur: false, ecran: null, emmener: null, montrer: 'requete-enregistrer', le: LE };
    const vu = await monter(page, {
      dernier: `Changez la méthode, puis [« Essayer »](objet:appel_essayer:${RQ}).`,
      apresEssai: [montre, csm('m2', 'Bon : il reste à l’enregistrer.')],
    });
    await page.goto(`/connecteurs?appel=${RQ}`);
    await page.getByTestId('requete-methode').selectOption('PUT');
    // Le bouton est sur l'écran affiché : `montrer` l'ouvre à son adresse, la même.
    const ici = new URL(page.url());
    montre.emmener = `${ici.pathname}${ici.search}`;
    await page.getByTestId('requete-essayer').click();
    await expect.poll(() => (vu.essais[0] as { non_enregistre?: boolean } | undefined)?.non_enregistre).toBe(true);
    await expect(page.getByTestId('csm-message-csm').last()).toHaveText('Bon : il reste à l’enregistrer.', { timeout: 15_000 });
    await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', 'requete-enregistrer');
    await expect(page).toHaveURL(/\/connecteurs\?appel=/);
    await expect(page.locator('[data-saisie-non-enregistree]')).toHaveCount(1);
  });

  test('🔴 un champ enregistré ne retient plus l’écran : l’écriture suivante du CSM l’ouvre', async ({ page }) => {
    const ecrit: Entree = { id: 'o1', role: 'outil', outil: 'request_number_code', etat: 'fait', erreur: false, ecran: null, emmener: '/accueil', montrer: 'accueil-sans-numero', le: LE };
    await monter(page, {
      dernier: `Renommez [l’appel](objet:appel:${RQ}), enregistrez-le, puis dites-le-moi.`,
      apresEssai: [],
      apresMessage: [ecrit, csm('m2', 'Parfait : passons au numéro.')],
    });
    await page.goto(`/connecteurs?appel=${RQ}`);
    await page.getByTestId('requete-label').fill('Créer la demande v2');
    await page.getByTestId('requete-enregistrer').click();
    await expect(page.locator('[data-saisie-non-enregistree]')).toHaveCount(0);
    await page.getByTestId('csm-saisie').fill('C’est enregistré');
    await page.getByTestId('csm-envoyer').click();
    // Le nom tapé reste dans son champ, mais il est enregistré : rien ne retient plus l'écran.
    await expect(page).toHaveURL(/\/accueil$/, { timeout: 15_000 });
    await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', 'accueil-sans-numero');
  });
});

test.describe(`Essai 371 : chaque flèche au bon endroit (${AG})`, () => {
  test('🔴 deux gestes demandés dans un message : deux cadres, deux flèches, chacune tirée de sa phrase', async ({ page }) => {
    // Le message arrive APRÈS le chargement (`occupe`) : un message déjà là au chargement ne tire rien d'office.
    await monter(page, {
      dernier: `Faites l’essai.\n1. Regardez [les valeurs d’essai](objet:appel_valeurs:${RQ}).\n2. [Cliquez « Essayer »](objet:appel_essayer:${RQ}).`,
      apresEssai: [],
      occupe: 1500,
    });
    await page.goto(`/connecteurs?appel=${RQ}`);
    await expect(page.getByTestId('csm-message-csm').last()).toContainText('Faites l’essai', { timeout: 15_000 });
    const cadres = page.getByTestId('csm-cadre');
    await expect(cadres).toHaveCount(2);
    await expect(page.locator(`[data-testid="csm-cadre"][data-cible="appel-valeurs-${RQ}"]`)).toBeVisible();
    await expect(page.locator(`[data-testid="csm-cadre"][data-cible="appel-essayer-${RQ}"]`)).toBeVisible();
    await expect(page.getByTestId('csm-fleche')).toHaveCount(2);
    await expect(page.locator(`[data-testid="csm-fleche"][data-cible="appel-essayer-${RQ}"]`)).toBeVisible();
    // Deux pointes, deux identifiants : une page n'en porte jamais deux pareils.
    const pointes = await page.locator('[data-testid="csm-fleche"] marker').evaluateAll((m) => m.map((e) => e.id));
    expect(new Set(pointes).size).toBe(2);
    // Le geste fait efface SON cadre, l'autre reste : les valeurs d'essai touchées (dans leur coin, sans rien y changer),
    // puis « Essayer ». Pas l'inverse : l'essai bascule sur l'onglet de la réponse, qui masque les valeurs.
    await page.getByTestId(`appel-valeurs-${RQ}`).click({ position: { x: 2, y: 2 } });
    await expect(page.locator(`[data-testid="csm-cadre"][data-cible="appel-valeurs-${RQ}"]`)).toHaveCount(0);
    await expect(page.locator(`[data-testid="csm-cadre"][data-cible="appel-essayer-${RQ}"]`)).toBeVisible();
    await page.getByTestId('requete-essayer').click();
    await expect(page.locator(`[data-testid="csm-cadre"][data-cible="appel-essayer-${RQ}"]`)).toHaveCount(0);
  });

  test('🔴 une fonction en général se montre par l’entrée de son écran dans le menu, sans quitter le système déplié', async ({ page }) => {
    await monter(page, {
      dernier: 'D’accord, un CRM maison : on le branche par notre [connecteur d’API](objet:ecran:connecteurs).',
      apresEssai: [],
      occupe: 1500,
    });
    await page.goto(`/connecteurs?source=${SYS}`);
    await expect(page.getByTestId('csm-message-csm').last()).toContainText('CRM maison', { timeout: 15_000 });
    await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', 'nav-entree-connecteurs');
    await expect(page.getByTestId('csm-fleche')).toHaveAttribute('data-cible', 'nav-entree-connecteurs');
    // Le cadre entoure l'entrée « Connecteurs API » du menu, et la page reste sur le système déplié.
    await expect(page.getByTestId('nav-entree-connecteurs')).toContainText('Connecteurs API');
    await expect(page).toHaveURL(new RegExp(`/connecteurs\\?source=${SYS}$`));
  });
});
