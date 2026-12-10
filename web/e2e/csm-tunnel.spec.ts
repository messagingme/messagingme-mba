import { test, expect, type Page } from './aide/test';
import { mockAccueil } from './support/accueil';

/**
 * LA PAGE « CONNECTER WHATSAPP » ACCOMPAGNÉE PAR LE CSM (lot 4 du CSM virtuel, livraison 4.5 ; décision de Julien du
 * 2026-12-10 : le CSM n'y repose pas les questions dans le panneau, il accompagne la page question par question). À API
 * simulée : la page annonce chaque question affichée, le panneau la transmet quand le CSM accompagne la page, et le lien du
 * CSM vers une réponse l'entoure ; une page parcourue sans lui ne lui transmet rien.
 */
const PRO = ['inbox', 'scenarios', 'statistiques', 'email', 'console', 'assistants'];
const limites = { utilisateurs: 3, admins: null, contacts: null, envoisModelesMois: null, automations: null, suppressionsJour: null, adressesWebhook: 5, journalWebhooksJours: 30, conservationJours: 90, commissionPct: 20, badge: false, numeroInclus: true };
const OFFRE = {
  offre: 'pro', fonctions: PRO, limites, usage: { envoisModelesMois: 0, contacts: 0, automations: 0, membres: 1 },
  grille: { free: { fonctions: [], limites }, pro: { fonctions: PRO, limites }, entreprise: { fonctions: PRO, limites } }, upgradeUrl: 'https://console.e2e.test/offre',
};
const SANS_NUMERO = {
  hasNumber: false, phoneNumberId: null, number: null, numberStatus: null, codeVerificationStatus: null,
  status: { dot: 'grey', label: 'Aucun numéro', reason: 'Aucun numéro connecté.' },
};

const LE = '2026-12-10T10:00:00.000Z';
type Entree = Record<string, unknown>;
type Seance = Record<string, unknown> & { fil: Entree[]; suite_due: boolean };
const seance = (fil: Entree[], o: Record<string, unknown> = {}): Seance => ({
  id: 's1', fil, fiche: null, en_cours: false, suite_due: false, accord: null,
  budget: { offert_restant_eur: 10, sur_credit: false }, prochain_outil: null, ouverte: true, ...o,
});
const client = (id: string, texte: string): Entree => ({ id, role: 'client', texte, le: LE });
const csm = (id: string, texte: string): Entree => ({ id, role: 'csm', texte, le: LE });
const emmene = (id: string, vers: string): Entree => ({ id, role: 'outil', outil: 'emmener', etat: 'fait', erreur: false, ecran: null, emmener: vers, le: LE });

/**
 * `reponse(etape)` : ce que le CSM répond à l'étape transmise (son message, avec ses liens) ; `apresMessage` : à un message
 * de la personne. `etatLigne` : l'état de la ligne de crédit que le serveur rend ; `refusTunnel` : les N premières étapes
 * reçues sont refusées (409 `occupee`, un autre onglet travaille).
 */
async function monter(page: Page, o: {
  depart: Entree[]; reponse: (etape: string) => Entree[]; apresMessage?: () => Entree[];
  etatLigne?: Record<string, unknown>; refusTunnel?: number;
}) {
  const vu = {
    etapes: [] as Array<{ etape: string; question: { texte: string; precision: string | null; reponses: Array<{ zone: string }> } | null; deja: Record<string, string> }>,
    pas: 0, refus: 0,
  };
  await mockAccueil(page, { account: SANS_NUMERO });
  await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
  let courante = seance(o.depart);
  /** Ce que le prochain pas ajoute : la réponse à l'étape, ou au message. */
  let apres: Entree[] = [];
  // Posée APRÈS celle de l'Accueil, cette route passe en premier : le CSM et l'offre ici, le reste à l'Accueil.
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (url.endsWith('/offre')) return json(OFFRE);
    if (o.etatLigne !== undefined && url.endsWith('/credit-whatsapp/etat')) return json(o.etatLigne);
    if (!url.includes('/csm/seance')) return route.fallback();
    if (url.endsWith('/tunnel')) {
      if (vu.refus < (o.refusTunnel ?? 0)) {
        vu.refus += 1;
        return json({ code: 'occupee', message: 'Une étape est déjà en cours.' }, 409);
      }
      const b = req.postDataJSON() as (typeof vu.etapes)[number];
      vu.etapes.push(b);
      courante = seance([...courante.fil, { id: `t${vu.etapes.length}`, role: 'tunnel', etape: b.etape, question: b.question?.texte ?? null, le: LE }], { suite_due: true });
      apres = o.reponse(b.etape);
      return json({ seance: courante });
    }
    if (url.endsWith('/message')) {
      courante = seance([...courante.fil, client(`c${courante.fil.length + 1}`, String((req.postDataJSON() as { texte?: unknown }).texte))], { suite_due: true });
      apres = o.apresMessage?.() ?? [];
      return json({ seance: courante });
    }
    if (url.endsWith('/pas')) {
      vu.pas += 1;
      if (courante.suite_due) courante = seance([...courante.fil, ...apres]);
      apres = [];
      return json({ seance: courante, suite: false });
    }
    return json({ seance: courante });
  });
  return vu;
}

const OUVERTE_PAR_LE_CSM = (): Entree[] => [client('c1', 'Je veux brancher mon numéro'), csm('m1', 'J’ouvre la page du numéro à côté.'), emmene('o1', '/connecter-whatsapp')];

test.describe('La page « Connecter WhatsApp » accompagnée par le CSM', () => {
  test('🔴 ouverte par le CSM, la page lui transmet chaque question ; son lien entoure LA réponse, et la suivante lui parvient', async ({ page }) => {
    const vu = await monter(page, {
      depart: [client('c1', 'Je veux brancher mon numéro'), csm('m1', 'J’ouvre la page du numéro à côté.'), emmene('o1', '/connecter-whatsapp')],
      reponse: (etape) => (etape === 'paiement'
        ? [csm('m2', 'Le plus simple : [payer avec votre carte chez Meta](objet:tunnel:paiement-carte).')]
        : [csm('m3', 'Si vous avez déjà fait de la publicité sur Facebook, c’est sans doute [« Oui »](objet:tunnel:compte-oui).')]),
    });
    await page.goto('/connecter-whatsapp');
    // La première question, transmise d'elle-même : sa question et ses réponses, par leur clé de zone.
    await expect.poll(() => vu.etapes[0]?.etape).toBe('paiement');
    expect(vu.etapes[0]!.question?.reponses.map((r) => r.zone)).toEqual(['paiement-carte', 'paiement-ligne']);
    await expect(page.getByTestId('csm-tunnel').first()).toContainText('La page vous demande');
    // Le lien du CSM entoure LA réponse, et la flèche part de sa phrase.
    await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', 'carte-meta-choisir', { timeout: 15_000 });
    await expect(page.getByTestId('csm-fleche')).toHaveAttribute('data-cible', 'carte-meta-choisir');
    // La personne répond sur la page : la question suivante parvient au CSM, toujours accompagné (son message la liait).
    await page.getByTestId('carte-meta-choisir').click();
    await expect.poll(() => vu.etapes.find((e) => e.etape === 'compte')?.question?.texte).toBe('Avez-vous un compte Meta Business ?');
    await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', 'question-compte-oui', { timeout: 15_000 });
    // Une seule fois par étape : rien n'est transmis deux fois.
    await page.waitForTimeout(800);
    expect(vu.etapes.map((e) => e.etape)).toEqual(['paiement', 'compte']);
  });

  test('🔴 une étape ne part qu’une fois par séance, même quand la réponse du CSM la lie encore', async ({ page }) => {
    const vu = await monter(page, {
      depart: [client('c1', 'Je veux brancher mon numéro'), csm('m1', 'J’ouvre la page du numéro à côté.'), emmene('o1', '/connecter-whatsapp')],
      reponse: () => [csm('m2', 'Le plus simple : [payer avec votre carte chez Meta](objet:tunnel:paiement-carte).')],
    });
    await page.goto('/connecter-whatsapp');
    await expect.poll(() => vu.etapes.length).toBe(1);
    await expect(page.getByTestId('csm-message-csm').last()).toContainText('Le plus simple', { timeout: 15_000 });
    // La boucle finie, ce qui attend est relu : la même étape, déjà transmise, ne repart pas (sinon elle repartirait sans fin).
    await page.waitForTimeout(1500);
    expect(vu.etapes.map((e) => e.etape)).toEqual(['paiement']);
    expect(vu.pas).toBe(1);
  });

  test('🔴 une page parcourue sans le CSM ne lui transmet rien, et ne coûte aucun pas', async ({ page }) => {
    const vu = await monter(page, {
      depart: [client('c1', 'Bonjour'), csm('m1', 'Voici vos campagnes.')],
      reponse: () => [csm('m2', 'jamais')],
    });
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('carte-meta-choisir')).toBeVisible();
    await page.getByTestId('carte-meta-choisir').click();
    await expect(page.getByTestId('question-compte')).toBeVisible();
    await page.waitForTimeout(1000);
    expect(vu.etapes).toEqual([]);
    expect(vu.pas).toBe(0);
  });

  test('🔴 un message qui lie les deux réponses d’une question entoure la question entière, sans choisir pour la personne (relecture de la 4.5)', async ({ page }) => {
    const vu = await monter(page, {
      depart: OUVERTE_PAR_LE_CSM(),
      reponse: () => [csm('m2', 'Deux voies : [votre carte chez Meta](objet:tunnel:paiement-carte), ou [la ligne de crédit](objet:tunnel:paiement-ligne).')],
    });
    await page.goto('/connecter-whatsapp');
    await expect.poll(() => vu.etapes[0]?.etape).toBe('paiement');
    await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', 'qui-regle-meta', { timeout: 15_000 });
    await expect(page.getByTestId('csm-fleche')).toHaveAttribute('data-cible', 'qui-regle-meta');
    // Ce que ses deux rangées affichent part avec la question : le CSM n'a rien à dire de mémoire.
    expect(vu.etapes[0]!.question?.precision).toContain('Ligne de crédit');
    expect(vu.etapes[0]!.question?.precision).toContain('Meta vous facture vos modèles');
  });

  test('🔴 « Votre numéro, ou le nôtre ? » à la place des deux rangées : la question du paiement n’est pas annoncée (relecture de la 4.5)', async ({ page }) => {
    const vu = await monter(page, {
      depart: OUVERTE_PAR_LE_CSM(),
      reponse: () => [csm('m2', 'jamais')],
      etatLigne: { etat: 'en_attente', enVente: true, fenetrePartenaire: true },
    });
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('ligne-numero')).toBeVisible();
    await page.waitForTimeout(1000);
    expect(vu.etapes).toEqual([]);
    expect(vu.pas).toBe(0);
  });

  test('🔴 l’étape d’une page quittée ne part pas, même quand le CSM l’ouvre ensuite et qu’une saisie retient l’écran (relecture de la 4.5)', async ({ page }) => {
    const vu = await monter(page, {
      depart: [client('c1', 'Bonjour'), csm('m1', 'Voici votre espace.')],
      reponse: () => [csm('m9', 'jamais')],
      apresMessage: () => [csm('m2', 'J’ouvre la page du numéro à côté.'), emmene('o2', '/connecter-whatsapp')],
    });
    // La page parcourue seule : elle annonce sa question, que personne n'accompagne.
    await page.goto('/connecter-whatsapp');
    await expect(page.getByTestId('carte-meta-choisir')).toBeVisible();
    // Puis l'Accueil sans recharger (le module du panneau garde ce qui attend), un brouillon qui retient l'écran.
    await page.locator('a[href="/accueil"]').first().click();
    await expect(page).toHaveURL(/\/accueil$/);
    await page.evaluate(() => {
      const d = document.createElement('div');
      d.setAttribute('data-saisie-non-enregistree', '');
      document.body.appendChild(d);
    });
    await page.getByTestId('csm-saisie').fill('Je veux brancher mon numéro');
    await page.getByTestId('csm-envoyer').click();
    await expect(page.getByTestId('csm-message-csm').last()).toContainText('J’ouvre la page', { timeout: 15_000 });
    await page.waitForTimeout(1000);
    await expect(page).toHaveURL(/\/accueil$/);
    expect(vu.etapes).toEqual([]);
  });

  test('🔴 une étape refusée (un autre onglet travaille) repart à l’occasion suivante (relecture de la 4.5)', async ({ page }) => {
    const vu = await monter(page, {
      depart: OUVERTE_PAR_LE_CSM(),
      reponse: () => [csm('m3', 'Le plus simple : [payer avec votre carte chez Meta](objet:tunnel:paiement-carte).')],
      apresMessage: () => [csm('m2', 'Je regarde [la première question](objet:tunnel:paiement).')],
      refusTunnel: 1,
    });
    await page.goto('/connecter-whatsapp');
    await expect.poll(() => vu.refus).toBe(1);
    expect(vu.etapes).toEqual([]);
    // La personne écrit ; la réponse du CSM lie encore la page, et l'étape refusée repart à la fin de son tour.
    await page.getByTestId('csm-saisie').fill('Je suis sur la page');
    await page.getByTestId('csm-envoyer').click();
    await expect.poll(() => vu.etapes.map((e) => e.etape), { timeout: 15_000 }).toEqual(['paiement']);
  });
});
