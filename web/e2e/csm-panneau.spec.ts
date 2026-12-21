import { test, expect, type Page } from './aide/test';
import { CHEMIN_CSM, TESTID_CSM } from '../lib/partage/cibles-console';

/**
 * LE PANNEAU DU CSM DE LA CONSOLE (lot 4 du CSM virtuel, livraison 4.3), à API simulée. Ce que seul un test de bout en bout
 * voit : le bouton est dans l'entête de n'importe quel écran pour un administrateur (et pour lui seul), le panneau mène les
 * pas jusqu'au bout en disant l'activité, l'écran où le CSM emmène s'ouvre et le panneau le suit, un 409 « occupée » se
 * relit puis reprend, l'accord part avec l'appel qu'il vise, et une route absente dit que l'accompagnement n'est pas ouvert.
 */
const AG = 't-e2e';
const PRO = ['inbox', 'scenarios', 'statistiques', 'email', 'console', 'assistants'];
const limites = (o: string) => ({
  utilisateurs: o === 'free' ? 1 : 3, admins: o === 'free' ? 1 : null, contacts: o === 'free' ? 100 : null, envoisModelesMois: null,
  automations: null, suppressionsJour: null, adressesWebhook: 5, journalWebhooksJours: 30, conservationJours: 90, commissionPct: 20,
  badge: o === 'free', numeroInclus: o !== 'free',
});
const GRILLE = { free: { fonctions: [], limites: limites('free') }, pro: { fonctions: PRO, limites: limites('pro') }, entreprise: { fonctions: PRO, limites: limites('entreprise') } };
const OFFRE = (o: string) => ({
  offre: o, fonctions: o === 'free' ? [] : PRO, limites: limites(o),
  usage: { envoisModelesMois: 0, contacts: 0, automations: 0, membres: 1 }, grille: GRILLE, upgradeUrl: 'https://console.e2e.test/offre',
});

type Entree = Record<string, unknown>;
type Seance = Record<string, unknown> & { fil: Entree[] };
const LE = '2026-12-09T10:00:00.000Z';
const client = (id: string, texte: string): Entree => ({ id, role: 'client', texte, le: LE });
const csm = (id: string, texte: string): Entree => ({ id, role: 'csm', texte, le: LE });
const outil = (id: string, nom: string, o: Entree = {}): Entree => ({ id, role: 'outil', outil: nom, etat: 'fait', erreur: false, ecran: null, emmener: null, le: LE, ...o });
const seance = (fil: Entree[], o: Record<string, unknown> = {}): Seance => ({
  id: 's1', fil, fiche: null, en_cours: false, suite_due: false, accord: null,
  budget: { offert_restant_eur: 10, sur_credit: false }, prochain_outil: null, ouverte: true, ...o,
});

type Pas = { status: number; body: unknown };

/** Klaviyo branché (Tools > Intégrations), sans segment lu : la carte porte ses segments (parité des deux CSM, lot 5). */
const KLAVIYO_BRANCHE = {
  branchee: true, etat: 'branchee', brancheeLe: LE, attestation: null, texteAttestation: { fr: '', en: '' },
  synchro: { synchroLe: LE, enCours: false, refus: null, profilsLus: 0, fichesCreees: 0 }, segments: [], segmentsMax: 20, signaux: null,
};

async function monter(page: Page, o: {
  role?: 'admin' | 'agent'; offre?: string; depart?: Seance; ouvrir?: 'absente'; apresMessage?: Seance; pas?: Pas[]; apresAccord?: Seance;
  /** L'accord répond après ce délai : le temps de voir ses boutons désactivés. */
  delaiAccord?: number;
  /** Chaque pas rend `suite: true`, sans fin : la borne du panneau doit l'arrêter. */
  pasSansFin?: boolean;
  /** Un pas répond après ce délai : le temps de marquer l'écran avant qu'un outil ne l'écrive. */
  delaiPas?: number;
} = {}) {
  /** `instants` : quand chaque pas est demandé (la pause après une action montrée, 4.4 c). */
  const vu = { messages: [] as unknown[], accords: [] as unknown[], lectures: 0, ouvertures: 0, pas: 0, instants: [] as number[] };
  let courante: Seance = o.depart ?? seance([]);
  const pas = [...(o.pas ?? [])];
  await page.addInitScript((r) => window.localStorage.setItem('mba.session', JSON.stringify({ token: 't', email: 'lea@e2e.test', role: r, tenantId: 't-e2e' })), o.role ?? 'admin');
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (url.includes('/csm/seance')) {
      if (url.endsWith('/csm/seance')) {
        vu.ouvertures += 1;
        if (o.ouvrir === 'absente') return json({ message: `Route POST:/tenants/${AG}/csm/seance not found`, error: 'Not Found', statusCode: 404 }, 404);
        return json({ seance: courante });
      }
      if (url.endsWith('/message')) {
        vu.messages.push(req.postDataJSON());
        courante = o.apresMessage ?? courante;
        return json({ seance: courante });
      }
      if (url.endsWith('/accord')) {
        vu.accords.push(req.postDataJSON());
        if (o.delaiAccord) await new Promise((r) => setTimeout(r, o.delaiAccord));
        courante = o.apresAccord ?? courante;
        return json({ seance: courante });
      }
      if (url.endsWith('/pas')) {
        vu.pas += 1;
        vu.instants.push(Date.now());
        if (o.delaiPas) await new Promise((r) => setTimeout(r, o.delaiPas));
        if (o.pasSansFin) return json({ seance: { ...courante, suite_due: true }, suite: true });
        const p = pas.shift();
        if (p === undefined) return json({ seance: { ...courante, suite_due: false }, suite: false });
        if (p.status === 200) courante = (p.body as { seance: Seance }).seance;
        return json(p.body, p.status);
      }
      vu.lectures += 1;
      return json({ seance: courante });
    }
    if (url.endsWith('/me')) return json({ email: 'lea@e2e.test', name: 'Léa', role: o.role ?? 'admin' });
    if (url.endsWith('/offre')) return json(OFFRE(o.offre ?? 'pro'));
    // Les bouchons de l'Accueil, ceux de `accueil-bienvenue.spec.ts` : un espace sans numéro, rien de fait.
    if (url.endsWith('/demarrage')) return json({ numero: false, outil: false, scenarioOuCampagne: false, agent: false, bulle: false });
    if (url.endsWith('/account-status')) return json({ hasNumber: false, number: null });
    if (url.endsWith('/conversations/unread-count') || url.includes('/unread-count')) return json({ count: 0 });
    // L'écran Campagnes, où le CSM emmène : les bouchons dont il a besoin pour se rendre (comme `aide-console.spec.ts`).
    if (url.includes('/contacts/count')) return json({ total: 0 });
    if (url.includes('/contacts')) return json({ contacts: [], total: 0 });
    if (url.includes('/template-params')) return json({ hints: [] });
    if (url.includes('/campaign-drafts')) return json({ drafts: [] });
    if (url.includes('/campaigns')) return json({ campaigns: [] });
    if (url.includes('/phone-numbers')) return json({ phoneNumbers: [] });
    if (url.includes('/templates')) return json({ templates: [] });
    if (url.endsWith('/workflows')) return json({ workflows: [] });
    if (url.includes('/user-fields')) return json({ fields: [] });
    if (url.includes('/tags')) return json({ tags: [] });
    if (url.includes('/integrations/klaviyo')) return json(KLAVIYO_BRANCHE);
    if (url.endsWith('/settings')) return json({ mbaEnabled: false, hubspotListsEnabled: false, campaignsPaused: false, autoRetryEnabled: false, controlHandbackSeconds: null, mbaHandoffMode: null, timezone: 'Europe/Paris', businessHours: {} });
    // La page du oui (4.4 f) : une mise en ligne introuvable, que la page dit sans tomber.
    if (url.includes('/mises-en-ligne/')) return json({ error: 'mise en ligne introuvable' }, 404);
    return json({});
  });
  return vu;
}

const ok = (s: Seance, suite: boolean): Pas => ({ status: 200, body: { seance: s, suite } });

test.describe(`Le panneau du CSM (${AG})`, () => {
  test('🔴 un message, les pas jusqu’au bout, l’écran où il emmène, et le panneau qui suit', async ({ page }) => {
    const c1 = client('c1', 'Je veux un agent IA');
    const lecture = outil('o1', 'get_setup_state');
    const vu = await monter(page, {
      apresMessage: seance([c1], { suite_due: true }),
      pas: [
        ok(seance([c1], { suite_due: true, prochain_outil: 'get_setup_state' }), true),
        ok(seance([c1, lecture], { suite_due: true }), true),
        ok(seance([c1, lecture, csm('m1', 'Je vous emmène sur vos campagnes.')], { suite_due: true, prochain_outil: 'emmener' }), true),
        ok(seance([c1, lecture, csm('m1', 'Je vous emmène sur vos campagnes.'), outil('o2', 'emmener', { emmener: '/campaigns' })], { suite_due: true }), true),
        ok(seance([c1, lecture, csm('m1', 'Je vous emmène sur vos campagnes.'), outil('o2', 'emmener', { emmener: '/campaigns' }), csm('m2', 'Voici vos campagnes.')]), false),
      ],
    });
    await page.goto('/accueil');
    await page.getByTestId('bouton-csm').click();
    await expect(page.getByTestId('colonne-csm')).toBeVisible();
    await expect(page.getByTestId('csm-budget')).toHaveText(/10,00 € restants/);
    await page.getByTestId('csm-saisie').fill('Je veux un agent IA');
    await page.getByTestId('csm-envoyer').click();
    await expect.poll(() => vu.messages[0]).toEqual({ texte: 'Je veux un agent IA', ecran: { cle: 'accueil', chemin: '/accueil' } });
    await expect(page).toHaveURL(/\/campaigns/);
    // Le panneau a suivi l'écran : la coquille de Campagnes le remonte ouvert, il relit la séance au serveur.
    await expect(page.getByTestId('colonne-csm')).toBeVisible();
    // L'action montrée reste trois secondes à l'écran avant le pas suivant (4.4 c) : la réponse arrive après.
    await expect(page.getByTestId('csm-message-csm').last()).toHaveText('Voici vos campagnes.', { timeout: 15_000 });
    await expect(page.getByTestId('csm-outil').first()).toContainText('Je lis votre espace');
    expect(vu.pas).toBe(5);
  });

  test('🔴 un 409 « occupée » se relit, puis la boucle reprend', async ({ page }) => {
    const c1 = client('c1', 'Continuez');
    const vu = await monter(page, {
      depart: seance([c1], { suite_due: true, en_cours: true }),
      pas: [
        { status: 409, body: { error: 'le CSM travaille encore', code: 'occupee' } },
        ok(seance([c1, csm('m1', 'Fait.')]), false),
      ],
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await expect(page.getByTestId('csm-message-csm')).toHaveText('Fait.');
    expect(vu.lectures).toBeGreaterThanOrEqual(1);
    await expect(page.getByTestId('csm-erreur')).toHaveCount(0);
  });

  test('🔴 l’accord montre la destination, et part avec l’appel qu’il vise', async ({ page }) => {
    const c1 = client('c1', 'Lisez mon site');
    const vu = await monter(page, {
      depart: seance([c1], {
        accord: { appel_id: 'a1', outil: 'preview_site', arguments: '{"url":"https://exemple.fr"}', destination: 'https://exemple.fr', raison: 'sortie' },
      }),
      apresAccord: seance([c1], { suite_due: true, prochain_outil: 'preview_site' }),
      pas: [ok(seance([c1, outil('o1', 'preview_site'), csm('m1', 'Votre site parle de rendez-vous.')]), false)],
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await expect(page.getByTestId('csm-accord')).toContainText('hors de Messaging Me');
    await expect(page.getByTestId('csm-accord-destination')).toHaveText('https://exemple.fr');
    await expect(page.getByTestId('csm-accord-fiche')).toHaveCount(0);
    await page.getByTestId('csm-accorder').click();
    await expect.poll(() => vu.accords).toEqual([{ appel_id: 'a1', accorde: true }]);
    await expect(page.getByTestId('csm-message-csm')).toHaveText('Votre site parle de rendez-vous.');
    await expect(page.getByTestId('csm-accord')).toHaveCount(0);
  });

  test('🔴 parité, lot 5 : l’accord d’un import dit son effet en clair, et l’attestation qu’il enregistre quand il en porte une', async ({ page }) => {
    const c1 = client('c1', 'Rattrapez mes commandes');
    const args = '{"customers_consent_attested":true}';
    await monter(page, {
      depart: seance([c1], {
        accord: { appel_id: 'a1', outil: 'import_shopify_order_history', arguments: args, destination: null, raison: 'import', attestation: true },
      }),
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    const accord = page.getByTestId('csm-accord');
    await expect(accord).toContainText('Cet import crée ou complète des fiches de contacts');
    await expect(accord).toContainText('prennent des places de votre offre');
    await expect(accord).toContainText('Je rattrape les commandes passées de votre boutique Shopify');
    // Ni la phrase des lectures de tiers, ni celle des sorties.
    await expect(accord).not.toContainText('a lu des messages');
    await expect(page.getByTestId('csm-accord-attestation')).toContainText('l’attestation que les clients de votre boutique ont accepté');
  });

  test('parité, lot 5 : sans attestation portée par l’appel, l’accord d’un import n’en annonce aucune', async ({ page }) => {
    const c1 = client('c1', 'Importez mes clients');
    await monter(page, {
      depart: seance([c1], {
        accord: { appel_id: 'a1', outil: 'import_shopify_customers', arguments: '{"max_contacts":50}', destination: null, raison: 'import', attestation: false },
      }),
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await expect(page.getByTestId('csm-accord')).toContainText('Cet import crée ou complète des fiches de contacts');
    await expect(page.getByTestId('csm-accord-attestation')).toHaveCount(0);
  });

  test('🔴 4.6 a : une demande au Support partie montre le bouton de rendez-vous de l’équipe, dans un autre onglet ; jamais une adresse hors https', async ({ page }) => {
    await monter(page, {
      depart: seance([
        client('c1', 'Je veux relier ma caisse'),
        outil('o1', 'contact_support', { rendez_vous: 'https://rdv.example/equipe' }),
        csm('m1', 'C’est parti à l’équipe : vous pouvez aussi prendre rendez-vous.'),
        outil('o2', 'contact_support', { rendez_vous: 'javascript:alert(1)' }),
        outil('o3', 'contact_support', { rendez_vous: 'http://rdv.example/equipe' }),
      ]),
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await expect(page.getByTestId('csm-message-csm')).toContainText('C’est parti à l’équipe');
    const bouton = page.getByTestId('csm-rendez-vous');
    await expect(bouton).toHaveCount(1);
    await expect(bouton).toHaveText('Prendre rendez-vous avec l’équipe');
    await expect(bouton).toHaveAttribute('href', 'https://rdv.example/equipe');
    await expect(bouton).toHaveAttribute('target', '_blank');
    await expect(bouton).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(page.getByTestId('csm-outil').first()).toContainText('J’écris à l’équipe Messaging Me');
  });

  test('🔴 4.6 a : l’accord d’une demande au Support dit que la fiche de besoin part avec, et la montre (relecture de la 4.6 a)', async ({ page }) => {
    const c1 = client('c1', 'Lisez mes messages puis écrivez à l’équipe');
    await monter(page, {
      depart: seance([c1], {
        accord: {
          appel_id: 'a1', outil: 'contact_support', arguments: '{"sujet":"Caisse","message":"Relier sa caisse"}', destination: null,
          raison: 'ecriture_apres_lecture', fiche_jointe: 'Demande : relier la caisse\nPlan :\n- Un connecteur vers la caisse',
        },
      }),
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await expect(page.getByTestId('csm-accord')).toContainText('J’écris à l’équipe Messaging Me');
    await expect(page.getByTestId('csm-accord-fiche')).toHaveText('La fiche de besoin de cet accompagnement part avec la demande : elle est dans le détail.');
    // `exact` : la phrase au-dessus contient aussi « le détail » (deux noms emboîtés, strict mode).
    await page.getByTestId('csm-accord').getByText('Le détail', { exact: true }).click();
    await expect(page.getByTestId('csm-accord-fiche-texte')).toContainText('Un connecteur vers la caisse');
  });

  test('4.6 a : une demande au Support sans fiche n’annonce aucune fiche', async ({ page }) => {
    await monter(page, {
      depart: seance([client('c1', 'Écrivez à l’équipe')], {
        accord: {
          appel_id: 'a1', outil: 'contact_support', arguments: '{"sujet":"Caisse","message":"Relier sa caisse"}', destination: null,
          raison: 'ecriture_apres_lecture', fiche_jointe: null,
        },
      }),
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await expect(page.getByTestId('csm-accord')).toContainText('J’écris à l’équipe Messaging Me');
    await expect(page.getByTestId('csm-accord-fiche')).toHaveCount(0);
    await expect(page.getByTestId('csm-accord-fiche-texte')).toHaveCount(0);
  });

  test('pendant la réponse à un accord, ses deux boutons sont désactivés : un seul accord part', async ({ page }) => {
    const c1 = client('c1', 'Lisez mon site');
    const vu = await monter(page, {
      depart: seance([c1], {
        accord: { appel_id: 'a1', outil: 'preview_site', arguments: '{"url":"https://exemple.fr"}', destination: 'https://exemple.fr', raison: 'sortie' },
      }),
      apresAccord: seance([c1], { suite_due: true }),
      delaiAccord: 1500,
      pas: [ok(seance([c1, csm('m1', 'Lu.')]), false)],
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await page.getByTestId('csm-accorder').click();
    await expect(page.getByTestId('csm-accorder')).toBeDisabled();
    await expect(page.getByTestId('csm-refuser')).toBeDisabled();
    await page.getByTestId('csm-accorder').click({ force: true });
    await expect(page.getByTestId('csm-message-csm')).toHaveText('Lu.');
    expect(vu.accords).toHaveLength(1);
    await expect(page.getByTestId('csm-erreur')).toHaveCount(0);
  });

  test('une boucle qui ne finit pas s’arrête à sa borne et le dit, avec « Réessayer »', async ({ page }) => {
    const vu = await monter(page, { depart: seance([client('c1', 'Allez-y')], { suite_due: true }), pasSansFin: true });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await expect(page.getByTestId('csm-erreur')).toContainText('pause');
    await expect(page.getByTestId('csm-erreur').getByRole('button', { name: 'Réessayer' })).toBeVisible();
    expect(vu.pas).toBe(60);
  });

  test('une colonne qui resserre l’écran au-delà de 1280 px, un volet posé sur le bord en dessous', async ({ page }) => {
    await monter(page);
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    const position = () => page.getByTestId('colonne-csm').evaluate((el) => getComputedStyle(el).position);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/accueil');
    await expect.poll(position).toBe('sticky');
    await page.setViewportSize({ width: 1100, height: 900 });
    await expect.poll(position).toBe('fixed');
    const largeur = await page.getByTestId('colonne-csm').evaluate((el) => el.getBoundingClientRect().width);
    expect(largeur).toBe(384);
  });

  test('le texte du CSM se lit mis en forme : gras et listes, même collées à leur phrase, sans astérisques', async ({ page }) => {
    // Le modèle colle sa liste à la phrase qui l'annonce et numérote ses étapes (`blocsDuCsm`).
    const texte = 'Je vois **trois** pistes :\n- un agent IA\n- un scénario\n\n1. Brancher\n2. Tester';
    await monter(page, { depart: seance([client('c1', 'Que proposez-vous ?'), csm('m1', texte)]) });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    const message = page.getByTestId('csm-message-csm');
    await expect(message.locator('strong')).toHaveText('trois');
    await expect(message.locator('ul > li')).toHaveText(['un agent IA', 'un scénario']);
    await expect(message.locator('ol > li')).toHaveText(['Brancher', 'Tester']);
    await expect(message).not.toContainText('**');
  });

  test('🔴 la ligne d’une campagne dit ce que le CSM a fait : un arrêt refusé montre son bouton, ce n’est pas une pause', async ({ page }) => {
    const arret = outil('o1', 'control_campaign', {
      erreur: true, emmener: '/campaigns?id=c1', montrer: 'campagne-arreter-c1', resultat: 'Pas par vous : `control_campaign`…',
    });
    const fil = [client('c1', 'Arrêtez la campagne'), arret, outil('o2', 'control_campaign'), outil('o3', 'launch_campaign'), csm('m1', 'Voici.')];
    await monter(page, { depart: seance(fil) });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await expect(page.getByTestId('csm-outil')).toHaveText([
      /Je vous montre le bouton qui arrête la campagne/,
      /Je mets la campagne en pause, la déprogramme ou prépare sa reprise/,
      /Je relis le lancement de la campagne, ou je reprends un envoi coupé/,
    ]);
  });

  test('les lignes de la recherche d’un outil et des savoirs disent ce que le CSM lit (parité des deux CSM, lot 2)', async ({ page }) => {
    const fil = [client('c1', 'Pourquoi un numéro britannique ?'), outil('o1', 'chercher_outils'), outil('o2', 'lire_outil'),
      outil('o3', 'lire_faq'), outil('o4', 'lire_regles'), outil('o5', 'lire_fiche'), csm('m1', 'Voici.')];
    await monter(page, { depart: seance(fil) });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await expect(page.getByTestId('csm-outil')).toHaveText([
      /Je cherche l’outil qu’il faut/, /Je lis le mode d’emploi d’un outil/, /Je relis la FAQ de Messaging Me/,
      /Je relis les règles de WhatsApp/, /Je relis la fiche d’aide/,
    ]);
  });

  test('le guide « Bien démarrer » s’efface sous le panneau ouvert, et revient à sa fermeture', async ({ page }) => {
    await monter(page);
    await page.addInitScript(() => {
      window.sessionStorage.setItem('mba.guide', JSON.stringify({ parcours: 'agent', etape: 0, replie: false, fini: false }));
      window.sessionStorage.setItem('mm.csm.ouvert', '1');
    });
    await page.goto('/accueil');
    await expect(page.getByTestId('colonne-csm')).toBeVisible();
    const guide = page.locator('[data-testid="guide-carte"], [data-testid="guide-pastille"]');
    await expect(guide).toHaveCount(0);
    await page.getByTestId('csm-fermer').click();
    await expect(guide.first()).toBeVisible();
  });

  test('un parcours « Bien démarrer » lancé panneau ouvert ferme le panneau et montre sa carte', async ({ page }) => {
    await monter(page);
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await expect(page.getByTestId('colonne-csm')).toBeVisible();
    // Ce que fait `lancerParcours` (la checklist « Bien démarrer ») : l'état dans l'onglet, puis l'événement.
    await page.evaluate(() => {
      window.sessionStorage.setItem('mba.guide', JSON.stringify({ parcours: 'agent', etape: 0, replie: false, fini: false }));
      window.dispatchEvent(new CustomEvent('mba:guide', { detail: 'agent' }));
    });
    await expect(page.getByTestId('colonne-csm')).toHaveCount(0);
    await expect(page.locator('[data-testid="guide-carte"], [data-testid="guide-pastille"]').first()).toBeVisible();
    expect(await page.evaluate(() => window.sessionStorage.getItem('mm.csm.ouvert'))).toBeNull();
  });

  test('🔴 montrer entoure le bouton d’un cadre, même après le changement d’écran, et le cadre s’efface au clic', async ({ page }) => {
    const c1 = client('c1', 'Comment je branche mon numéro ?');
    const montre = outil('o1', 'montrer', { emmener: '/accueil', montrer: 'accueil-sans-numero' });
    await monter(page, {
      depart: seance([c1], { suite_due: true }),
      pas: [ok(seance([c1, montre, csm('m1', 'Cliquez dans le cadre.')]), false)],
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    // Parti de Campagnes : `montrer` ouvre l'Accueil, la coquille se remonte, et le cadre la suit.
    await page.goto('/campaigns');
    await expect(page).toHaveURL(/\/accueil$/);
    const cadre = page.getByTestId('csm-cadre');
    await expect(cadre).toBeVisible();
    await expect(cadre).toHaveAttribute('data-cible', 'accueil-sans-numero');
    const cible = await page.getByTestId('accueil-sans-numero').boundingBox();
    const boite = await cadre.boundingBox();
    expect(Math.abs((boite?.y ?? 0) - (cible?.y ?? 0))).toBeLessThan(2);
    await page.getByTestId('accueil-sans-numero').click({ position: { x: 3, y: 3 } });
    await expect(cadre).toHaveCount(0);
  });

  /** Marque l'élément `<main>` affiché : un remontage de la page le remplace, la marque disparaît avec lui. */
  const marquerLaPage = (page: Page) => page.evaluate(() => { document.querySelector('main')!.dataset.marque = 'avant'; });
  const pageMarquee = (page: Page) => page.evaluate(() => document.querySelector('main')?.dataset.marque ?? null);

  test('🔴 une phrase du CSM liée à une zone de l’écran tire une flèche jusqu’à elle, et l’entoure', async ({ page }) => {
    const c1 = client('c1', 'Où en est mon numéro ?');
    // Une clé inconnue d'abord : elle reste du texte, et la flèche part de la première phrase liée CONNUE.
    const texte = 'Voyez [ceci](repere:inconnu). Votre espace n’a pas encore de numéro : [branchez-le depuis l’Accueil](repere:brancher_numero).';
    await monter(page, {
      depart: seance([c1], { suite_due: true }),
      pas: [ok(seance([c1, csm('m1', texte)]), false)],
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    const fleche = page.getByTestId('csm-fleche');
    await expect(fleche).toBeVisible();
    await expect(fleche).toHaveAttribute('data-cible', 'accueil-sans-numero');
    await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', 'accueil-sans-numero');
    // La phrase liée est un bouton du message ; la flèche part d'elle.
    await expect(page.locator('[data-fleche-source="m1:0"]')).toHaveText('branchez-le depuis l’Accueil');
    // La clé inconnue : son libellé reste du texte, sans bouton.
    await expect(page.getByTestId('csm-message-csm')).toContainText('Voyez ceci.');
    await expect(page.locator('[data-repere="inconnu"]')).toHaveCount(0);
    await page.getByTestId('accueil-sans-numero').click({ position: { x: 3, y: 3 } });
    await expect(fleche).toHaveCount(0);
  });

  test('une phrase liée à une zone absente de l’écran ne pose rien d’office, et son clic le dit', async ({ page }) => {
    const c1 = client('c1', 'Et l’activation ?');
    // `activer-numero` ne s'affiche que pour un numéro branché non activé : l'espace simulé n'a pas de numéro.
    const texte = 'Le numéro s’active [depuis l’Accueil](repere:activer_numero).';
    await monter(page, {
      depart: seance([c1], { suite_due: true }),
      pas: [
        ok(seance([c1, outil('o1', 'montrer', { emmener: '/accueil', montrer: 'accueil-sans-numero' })], { suite_due: true }), true),
        ok(seance([c1, outil('o1', 'montrer', { emmener: '/accueil', montrer: 'accueil-sans-numero' }), csm('m1', texte)]), false),
      ],
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await expect(page.getByTestId('csm-message-csm')).toBeVisible({ timeout: 15_000 });
    // Le cadre de `montrer` reste, et sa flèche part de la ligne de l'outil (4.4 c) : le message neuf ne les a pas remplacés
    // par un cadre invisible.
    await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', 'accueil-sans-numero');
    await expect(page.getByTestId('csm-fleche')).toHaveAttribute('data-cible', 'accueil-sans-numero');
    await page.locator('[data-fleche-source="m1:0"]').click();
    await expect(page.getByTestId('csm-note')).toContainText('pas affichée');
    await expect(page).toHaveURL(/\/accueil$/);
  });

  test('🔴 4.4 c : une écriture ouvre l’écran où elle se fait, entoure ce qu’elle a fait, tire la flèche de sa ligne, et laisse le temps de le voir', async ({ page }) => {
    const c1 = client('c1', 'Branchez mon numéro');
    // L'écriture telle que le pas l'a posée (son écran, sa cible) : la carte de l'Accueil d'un espace sans numéro.
    const ecrit = outil('o1', 'request_number_code', { emmener: '/accueil', montrer: 'accueil-sans-numero' });
    const vu = await monter(page, {
      depart: seance([c1], { suite_due: true }),
      pas: [ok(seance([c1, ecrit], { suite_due: true }), true), ok(seance([c1, ecrit, csm('m1', 'Le code arrive sur votre numéro.')]), false)],
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/campaigns');
    await expect(page).toHaveURL(/\/accueil$/);
    await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', 'accueil-sans-numero');
    await expect(page.getByTestId('csm-fleche')).toHaveAttribute('data-cible', 'accueil-sans-numero');
    await expect(page.locator('[data-fleche-source="outil:o1"]')).toBeVisible();
    await expect(page.getByTestId('csm-message-csm')).toContainText('Le code arrive', { timeout: 15_000 });
    // La pause : le pas suivant n'est parti qu'une fois l'action restée à l'écran (trois secondes), même à travers le
    // changement d'écran qui remonte le panneau.
    expect(vu.instants).toHaveLength(2);
    expect(vu.instants[1]! - vu.instants[0]!).toBeGreaterThanOrEqual(2500);
  });

  test('🔴 parité, lot 5 : sur l’écran déjà ouvert, une écriture dont la ligne est dans un volet replié le déplie, puis l’entoure', async ({ page }) => {
    const c1 = client('c1', 'Suivez mon segment Klaviyo VIP');
    // Le pas l'a posée telle que la table la cible : la carte Klaviyo, par son ancre, et sa liste de segments.
    const ecrit = outil('o1', 'sync_klaviyo_segments', { emmener: CHEMIN_CSM.integration('klaviyo'), montrer: TESTID_CSM.klaviyoSegments });
    await monter(page, {
      depart: seance([c1], { suite_due: true }),
      pas: [ok(seance([c1, ecrit], { suite_due: true }), true), ok(seance([c1, ecrit, csm('m1', 'Le segment VIP est suivi.')]), false)],
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    // L'écran Intégrations ouvert SANS ancre : tous les volets repliés. Le routeur change ensuite l'ancre sans la dire au
    // volet ; c'est le cadre qui le déplie.
    await page.goto('/integrations');
    await expect(page.getByTestId('volet-klaviyo')).toHaveAttribute('open', '');
    const ligne = page.getByTestId(TESTID_CSM.klaviyoSegments);
    await expect(ligne).toBeVisible();
    const cadre = page.getByTestId('csm-cadre');
    await expect(cadre).toHaveAttribute('data-cible', TESTID_CSM.klaviyoSegments);
    // 🔴 Le cadre est SUR la ligne : Chromium mesure le contenu d'un volet replié comme s'il était affiché, et un cadre se
    // posait sur du vide, volet fermé (mesuré). Le défilement vers la ligne le fait suivre.
    await expect.poll(async () => {
      const [c, l] = [await cadre.boundingBox(), await ligne.boundingBox()];
      return c !== null && l !== null && Math.abs(c.y - l.y) < 4 && Math.abs(c.x - l.x) < 4;
    }).toBe(true);
    // Un seul volet déplié : celui de l'élément entouré.
    await expect(page.getByTestId('volet-shopify')).not.toHaveAttribute('open', /.*/);
    // 🔴 La personne referme le volet : il reste fermé (le cadre ne le déplie qu'à la première apparition), et le cadre
    // s'efface avec la ligne qu'il cachait, au lieu de se poser sur du vide.
    await page.getByTestId('volet-klaviyo').locator('summary').click();
    await page.waitForTimeout(1200);
    await expect(page.getByTestId('volet-klaviyo')).not.toHaveAttribute('open', /.*/);
    await expect(cadre).toHaveCount(0);
  });

  test('🔴 4.4 c : une écriture ne quitte pas une page où la personne a saisi quelque chose, même sans le focus ; le « voir » reste', async ({ page }) => {
    const c1 = client('c1', 'Branchez mon numéro');
    const ecrit = outil('o1', 'request_number_code', { emmener: '/accueil', montrer: 'accueil-sans-numero' });
    const vu = await monter(page, {
      depart: seance([c1]),
      apresMessage: seance([c1, client('c2', 'Et maintenant ?')], { suite_due: true }),
      pas: [ok(seance([c1, client('c2', 'Et maintenant ?'), ecrit], { suite_due: true }), true), ok(seance([c1, client('c2', 'Et maintenant ?'), ecrit, csm('m1', 'Le code arrive.')]), false)],
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    // La page Support (son formulaire) : la personne y écrit, puis écrit au panneau, et le focus quitte la page.
    await page.goto('/support');
    await page.getByTestId('support-sujet').fill('Un brouillon à ne pas perdre');
    await page.getByTestId('csm-saisie').fill('Et maintenant ?');
    await page.getByTestId('csm-envoyer').click();
    await expect(page.getByTestId('csm-message-csm')).toContainText('Le code arrive', { timeout: 15_000 });
    // L'écran est resté, la saisie aussi ; la ligne de l'action porte son « voir ».
    await expect(page).toHaveURL(/\/support$/);
    await expect(page.getByTestId('support-sujet')).toHaveValue('Un brouillon à ne pas perdre');
    await expect(page.getByTestId('csm-outil-voir')).toBeVisible();
    expect(vu.pas).toBe(2);
  });

  test('🔴 4.4 e : un message neuf qui nomme ce qu’un AUTRE écran montre l’ouvre et l’entoure d’office', async ({ page }) => {
    const c1 = client('c1', 'Et mon numéro ?');
    const texte = 'Votre numéro se branche [depuis l’Accueil](repere:brancher_numero).';
    await monter(page, { depart: seance([c1], { suite_due: true }), pas: [ok(seance([c1, csm('m1', texte)]), false)] });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/campaigns');
    await expect(page).toHaveURL(/\/accueil$/);
    await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', 'accueil-sans-numero');
    await expect(page.getByTestId('csm-fleche')).toHaveAttribute('data-cible', 'accueil-sans-numero');
  });

  test('🔴 4.4 e : un champ vidé (une clé enregistrée) ne retient plus l’écran d’une écriture', async ({ page }) => {
    const c1 = client('c1', 'Branchez mon numéro');
    const ecrit = outil('o1', 'request_number_code', { emmener: '/accueil', montrer: 'accueil-sans-numero' });
    await monter(page, {
      depart: seance([c1]),
      apresMessage: seance([c1, client('c2', 'C’est fait')], { suite_due: true }),
      pas: [ok(seance([c1, client('c2', 'C’est fait'), ecrit], { suite_due: true }), true), ok(seance([c1, client('c2', 'C’est fait'), ecrit, csm('m1', 'Le code arrive.')]), false)],
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/support');
    // Tapé puis vidé, comme le champ d'une clé après « Enregistrer la clé » : plus rien à perdre.
    await page.getByTestId('support-sujet').fill('une clé');
    await page.getByTestId('support-sujet').fill('');
    await page.getByTestId('csm-saisie').fill('C’est fait');
    await page.getByTestId('csm-envoyer').click();
    await expect(page).toHaveURL(/\/accueil$/, { timeout: 15_000 });
    await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', 'accueil-sans-numero');
  });

  test('🔴 4.4 f : un message neuf ouvre d’office le lien du GESTE, avant une simple mention', async ({ page }) => {
    const c1 = client('c1', 'Et maintenant ?');
    // Le scénario est nommé d'abord (sa liste est sur /workflows) ; le geste demandé vient ensuite, sur l'Accueil.
    const texte = 'Votre [scénario](objet:scenario:0f8c2a4e-1b3d-4c5e-8f9a-0b1c2d3e4f5a) est prêt ; il reste à [brancher votre numéro](repere:brancher_numero).';
    await monter(page, { depart: seance([c1], { suite_due: true }), pas: [ok(seance([c1, csm('m1', texte)]), false)] });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/campaigns');
    await expect(page).toHaveURL(/\/accueil$/);
    await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', 'accueil-sans-numero');
    await expect(page.getByTestId('csm-fleche')).toHaveAttribute('data-cible', 'accueil-sans-numero');
    await expect(page.locator('[data-fleche-source="m1:1"]')).toHaveText('brancher votre numéro');
  });

  test('🔴 4.4 f : un message qu’un outil suit n’ouvre rien d’office : l’outil ouvre son propre écran', async ({ page }) => {
    const c1 = client('c1', 'Et maintenant ?');
    const m1 = csm('m1', 'Il reste à [brancher votre numéro](repere:brancher_numero) ; je relis d’abord votre espace.');
    const vu = await monter(page, {
      depart: seance([c1], { suite_due: true }),
      pas: [ok(seance([c1, m1], { suite_due: true, prochain_outil: 'get_setup_state' }), true), ok(seance([c1, m1, outil('o1', 'get_setup_state')]), false)],
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/campaigns');
    await expect(page.getByTestId('csm-outil')).toContainText('Je lis votre espace', { timeout: 15_000 });
    expect(vu.pas).toBeGreaterThanOrEqual(2);
    await expect(page).toHaveURL(/\/campaigns$/);
  });

  test('🔴 4.4 f : depuis la page du oui, un message n’emmène pas ailleurs', async ({ page }) => {
    const c1 = client('c1', 'Je clique ?');
    await monter(page, {
      depart: seance([c1], { suite_due: true }),
      pas: [ok(seance([c1, csm('m1', 'Avant, [branchez votre numéro](repere:brancher_numero).')]), false)],
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/mise-en-ligne?id=0f8c2a4e-1b3d-4c5e-8f9a-0b1c2d3e4f5a');
    await expect(page.getByTestId('csm-message-csm')).toBeVisible({ timeout: 15_000 });
    // Une navigation d'office partirait à l'arrivée du message : une seconde suffit à la voir.
    await page.waitForTimeout(1000);
    await expect(page).toHaveURL(/\/mise-en-ligne\?id=/);
  });

  test('4.4 f : une zone ouverte d’office qui n’arrive pas à l’écran le dit, au lieu d’attendre en silence', async ({ page }) => {
    const c1 = client('c1', 'Et l’activation ?');
    // `activer-numero` ne s'affiche que pour un numéro branché non activé : l'espace simulé n'en a pas.
    await monter(page, {
      depart: seance([c1], { suite_due: true }),
      pas: [ok(seance([c1, csm('m1', 'Le numéro s’active [depuis l’Accueil](repere:activer_numero).')]), false)],
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/campaigns');
    await expect(page).toHaveURL(/\/accueil$/);
    await expect(page.getByTestId('csm-note')).toContainText('pas affiché', { timeout: 20_000 });
    await expect(page.getByTestId('csm-cadre')).toHaveCount(0);
  });

  test('🔴 4.4 c : le « voir » d’une action la remontre, son écran rouvert et sa flèche tirée de sa ligne', async ({ page }) => {
    const ecrit = outil('o1', 'request_number_code', { emmener: '/accueil', montrer: 'accueil-sans-numero' });
    await monter(page, { depart: seance([client('c1', 'Branchez mon numéro'), ecrit, csm('m1', 'C’est prêt.')]) });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/campaigns');
    // Une action déjà là au chargement ne se rejoue pas d'elle-même.
    await expect(page.getByTestId('csm-outil-voir')).toBeVisible();
    await expect(page.getByTestId('csm-fleche')).toHaveCount(0);
    await page.getByTestId('csm-outil-voir').click();
    await expect(page).toHaveURL(/\/accueil$/);
    await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', 'accueil-sans-numero');
    await expect(page.getByTestId('csm-fleche')).toHaveAttribute('data-cible', 'accueil-sans-numero');
  });

  test('🔴 une phrase liée à une zone d’un AUTRE écran : son clic l’ouvre, puis la flèche et le cadre la trouvent', async ({ page }) => {
    const texte = 'Votre numéro se branche [depuis l’Accueil](repere:brancher_numero).';
    await monter(page, { depart: seance([client('c1', 'Mon numéro ?'), csm('m1', texte)]) });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/campaigns');
    // Un message déjà là au chargement ne tire pas sa flèche de lui-même.
    await expect(page.locator('[data-fleche-source="m1:0"]')).toBeVisible();
    await expect(page.getByTestId('csm-fleche')).toHaveCount(0);
    await page.locator('[data-fleche-source="m1:0"]').click();
    await expect(page).toHaveURL(/\/accueil$/);
    await expect(page.getByTestId('csm-fleche')).toBeVisible();
    await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', 'accueil-sans-numero');
  });

  test('🔴 un outil qui a écrit l’objet de l’écran affiché remet la page à jour sous les yeux', async ({ page }) => {
    const c1 = client('c1', 'Créez la campagne');
    await monter(page, {
      depart: seance([c1], { suite_due: true }),
      delaiPas: 1500,
      pas: [ok(seance([c1, outil('o1', 'create_scenario', { ecran: '/campaigns' }), csm('m1', 'Créée.')]), false)],
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/campaigns');
    await expect(page.getByTestId('colonne-csm')).toBeVisible();
    await marquerLaPage(page);
    await expect(page.getByTestId('csm-ecran-a-jour')).toBeVisible();
    // La page a été remontée (un nouvel élément `<main>`, qui relit ses données) ; la coquille et le panneau sont restés.
    await expect.poll(() => pageMarquee(page)).toBeNull();
    await expect(page.getByTestId('csm-message-csm')).toHaveText('Créée.');
  });

  test('pendant une saisie dans la page, l’écran écrit n’est pas remonté : le panneau propose de le recharger', async ({ page }) => {
    const c1 = client('c1', 'Créez la campagne');
    await monter(page, {
      depart: seance([c1], { suite_due: true }),
      delaiPas: 1500,
      pas: [ok(seance([c1, outil('o1', 'create_scenario', { ecran: '/campaigns' }), csm('m1', 'Créée.')]), false)],
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/campaigns');
    await expect(page.getByTestId('colonne-csm')).toBeVisible();
    await marquerLaPage(page);
    // Un champ de la page, en cours de saisie : ce qui n'est pas enregistré ne doit pas disparaître sans un geste.
    await page.evaluate(() => {
      const champ = document.createElement('input');
      champ.setAttribute('data-testid', 'champ-de-la-page');
      document.querySelector('main')!.appendChild(champ);
      champ.focus();
    });
    await page.getByTestId('champ-de-la-page').pressSequentially('pas encore enregistré');
    await expect(page.getByTestId('csm-recharger-ecran')).toBeVisible();
    expect(await pageMarquee(page)).toBe('avant');
    await page.getByTestId('csm-recharger-ecran').click();
    await expect.poll(() => pageMarquee(page)).toBeNull();
    await expect(page.getByTestId('csm-ecran-a-jour')).toBeVisible();
    await expect(page.getByTestId('csm-a-recharger')).toHaveCount(0);
  });

  test('un outil qui a écrit l’objet d’un AUTRE écran ne touche pas à la page affichée', async ({ page }) => {
    const c1 = client('c1', 'Créez le scénario');
    await monter(page, {
      depart: seance([c1], { suite_due: true }),
      delaiPas: 1500,
      pas: [ok(seance([c1, outil('o1', 'create_scenario', { ecran: '/workflows/s1' }), csm('m1', 'Créé.')]), false)],
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/campaigns');
    await expect(page.getByTestId('colonne-csm')).toBeVisible();
    await marquerLaPage(page);
    await expect(page.getByTestId('csm-message-csm')).toHaveText('Créé.');
    expect(await pageMarquee(page)).toBe('avant');
    await expect(page.getByTestId('csm-ecran-a-jour')).toHaveCount(0);
  });

  test('une route absente dit que l’accompagnement n’est pas encore ouvert', async ({ page }) => {
    await monter(page, { ouvrir: 'absente' });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await expect(page.getByTestId('csm-erreur')).toContainText('pas encore ouvert');
  });

  test('fermé, il reste fermé d’un écran à l’autre ; ouvert, il reste ouvert', async ({ page }) => {
    await monter(page);
    await page.goto('/accueil');
    await expect(page.getByTestId('colonne-csm')).toHaveCount(0);
    await page.getByTestId('bouton-csm').click();
    await expect(page.getByTestId('colonne-csm')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('colonne-csm')).toBeVisible();
    await page.getByTestId('csm-fermer').click();
    await expect(page.getByTestId('colonne-csm')).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('bouton-csm')).toBeVisible();
    await expect(page.getByTestId('colonne-csm')).toHaveCount(0);
  });

  test('un membre qui n’est pas administrateur n’a pas le bouton', async ({ page }) => {
    await monter(page, { role: 'agent' });
    await page.goto('/contacts');
    await expect(page.getByTestId('onglets')).toBeVisible();
    await expect(page.getByTestId('bouton-csm')).toHaveCount(0);
  });

  test('la Free n’a pas le bouton', async ({ page }) => {
    await monter(page, { offre: 'free' });
    await page.goto('/accueil');
    await expect(page.getByTestId('onglets')).toBeVisible();
    await expect(page.getByTestId('bouton-csm')).toHaveCount(0);
  });
});
