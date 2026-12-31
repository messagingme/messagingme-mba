import { test, expect, type Page } from './aide/test';
import { CHEMIN_CSM, OBJETS_CSM, TESTID_CSM } from '../lib/partage/cibles-console';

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

/** La fiche que le CSM écrit (parité des deux CSM, lot 7) : un champ créé rempli, bloquée. */
const FICHE_CSM = {
  id: '0f8c2a4e-1b3d-4c5e-8f9a-0b1c2d3e4f5a', phoneE164: '+33612345678', bsuid: null, externalId: null, profileName: 'Anna Vip',
  optInStatus: 'opted_in', fields: { ville: 'Paris' }, tags: ['vip'], createdAt: '2026-01-01T00:00:00.000Z', blockedAt: LE,
};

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
  /** Les réponses de la route du clic transmis (lot 6), dans l'ordre ; absente : une API d'avant (404). */
  ouis?: Pas[];
  /** Les mises en ligne de la page du oui (lot 6), par identifiant ; leur clic les fait passer à `faite`. */
  misesEnLigne?: Record<string, Record<string, unknown>>;
  /** Le scénario `wf1`, un brouillon à publier, pour l'éditeur que le CSM ouvre (lot 6) ; `wf2` aussi, un second. */
  scenario?: boolean;
  /**
   * Le clic sur une page du oui (relecture du lot 6) : refusé (son statut et son corps), ou `en_cours`, relu ensuite une
   * fois en cours, puis fait. Absent : fait tout de suite.
   */
  clics?: Record<string, { status: number; body: unknown } | 'en_cours'>;
  /** La liste des contacts (relecture du lot 7 : une fiche que la personne ouvre elle-même) ; absente, vide. */
  contacts?: unknown[];
  /** Les publicités de l'espace, d'après le nombre de pas joués (lot 8) : ce que l'écran relit après chaque écriture. */
  publicites?: (pas: number) => unknown[];
  /** Les formulaires WhatsApp de l'espace (relecture du lot 8 : une correction en cours dans le constructeur). */
  formulaires?: unknown[];
} = {}) {
  /** `instants` : quand chaque pas est demandé (la pause après une action montrée, 4.4 c). */
  const vu = {
    messages: [] as unknown[], accords: [] as unknown[], lectures: 0, ouvertures: 0, pas: 0, instants: [] as number[],
    ouis: [] as unknown[], depots: [] as Array<{ dataUrl: string; nom: string }>, acceptes: [] as string[], publications: 0,
    relecturesEnCours: 0, offres: 0,
  };
  const ouis = [...(o.ouis ?? [])];
  const mises = structuredClone(o.misesEnLigne ?? {});
  const relecturesEnCours: Record<string, number> = {};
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
      if (url.endsWith('/oui')) {
        vu.ouis.push(req.postDataJSON());
        const r = ouis.shift();
        if (r === undefined) return json({ message: 'Route POST:/oui not found', error: 'Not Found', statusCode: 404 }, 404);
        if (r.status === 200) courante = (r.body as { seance: Seance }).seance;
        return json(r.body, r.status);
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
    if (url.endsWith('/offre')) {
      vu.offres += 1;
      const offre = OFFRE(o.offre ?? 'pro');
      return json(o.publicites === undefined ? offre : { ...offre, fonctions: [...offre.fonctions, 'publicites'] });
    }
    // Les bouchons de l'Accueil, ceux de `accueil-bienvenue.spec.ts` : un espace sans numéro, rien de fait.
    if (url.endsWith('/demarrage')) return json({ numero: false, outil: false, scenarioOuCampagne: false, agent: false, bulle: false });
    if (url.endsWith('/account-status')) return json({ hasNumber: false, number: null });
    if (url.endsWith('/conversations/unread-count') || url.includes('/unread-count')) return json({ count: 0 });
    // L'écran Campagnes, où le CSM emmène : les bouchons dont il a besoin pour se rendre (comme `aide-console.spec.ts`).
    if (url.includes('/contacts/count')) return json({ total: 0 });
    // La fiche d'un contact par son identifiant (parité des deux CSM, lot 7), celle que le CSM vient d'écrire ; son résumé
    // absent (une fiche sans conversation).
    const fiche = /\/contacts\/([^/?]+)\/(fiche|resume)$/.exec(url);
    if (fiche) return fiche[2] === 'fiche' && fiche[1] === FICHE_CSM.id ? json({ contact: FICHE_CSM }) : json({ error: 'contact inconnu' }, 404);
    if (url.includes('/contacts')) return json({ contacts: o.contacts ?? [], total: (o.contacts ?? []).length });
    if (url.includes('/template-params')) return json({ hints: [] });
    if (url.includes('/campaign-drafts')) return json({ drafts: [] });
    if (url.includes('/campaigns')) return json({ campaigns: [] });
    if (url.includes('/phone-numbers')) return json({ phoneNumbers: [] });
    if (url.includes('/templates')) return json({ templates: [] });
    // L'éditeur du scénario que le CSM ouvre pour sa publication (lot 6) : un brouillon attend, « Publier » est là.
    if (o.scenario && /\/workflows\/wf[12]\/publish$/.test(url)) {
      vu.publications += 1;
      return json({ id: 'wf1', graph: { nodes: [], edges: [] }, publishedAt: LE });
    }
    if (o.scenario && /\/workflows\/wf[12]$/.test(url)) {
      const wid = url.endsWith('wf2') ? 'wf2' : 'wf1';
      if (req.method() === 'PATCH') return json({ id: wid, brouillon: true });
      const graphe = { nodes: [{ id: 't', type: 'template', position: { x: 0, y: 0 }, data: { templateName: 'promo' } }], edges: [] };
      return json({ workflow: { id: wid, name: wid === 'wf1' ? 'Parcours Noël' : 'Parcours Soldes', graph: graphe, draftGraph: graphe, publishedAt: null, createdAt: '', updatedAt: '' } });
    }
    if (url.endsWith('/workflows')) return json({ workflows: [] });
    // La médiathèque (lot 6) : le dépôt du panneau, par la route de l'écran Médiathèque.
    if (url.endsWith('/rcs/media') && req.method() === 'POST') {
      const corps = req.postDataJSON() as { dataUrl: string; nom: string };
      vu.depots.push(corps);
      return json({ media: { id: 'md1', code: 'abc', mime: 'application/pdf', taille: 12, nom: corps.nom, createdAt: LE }, url: 'https://api.e2e.test/m/abc.pdf' });
    }
    if (url.includes('/user-fields')) return json({ fields: [] });
    if (url.includes('/tags')) return json({ tags: [] });
    if (o.formulaires !== undefined && url.endsWith('/flows')) return json({ flows: o.formulaires });
    if (o.publicites !== undefined && url.includes('/pubs')) {
      if (url.includes('/pubs/connexion')) {
        return json({
          configure: true, configId: 'cfg', appId: 'app', graphVersion: 'v23.0', compte: { statut: 1, raisonDesactivation: 0, moyenPaiement: true },
          connexion: { comptePubId: '111', compteNom: 'GMC', pageId: 'p1', pageNom: 'Page', devise: 'EUR', fuseau: 'Europe/Paris', pageLiee: 'oui', connectePar: 'u1', connecteLe: LE, jetonRejeteLe: null },
        });
      }
      return json(url.includes('/pubs/brouillons') ? { brouillons: [] } : { publicites: o.publicites(vu.pas) });
    }
    if (url.includes('/integrations/klaviyo')) return json(KLAVIYO_BRANCHE);
    // Webhooks sortants, sans aucune adresse (essai 417) : l'encadré « Nouvelle adresse » est là.
    if (url.endsWith('/evenements/adresses')) return json({ adresses: [], limite: null, types: [], typesParDefaut: [], chiffrementPret: true });
    if (url.endsWith('/settings')) return json({ mbaEnabled: false, hubspotListsEnabled: false, campaignsPaused: false, autoRetryEnabled: false, controlHandbackSeconds: null, mbaHandoffMode: null, timezone: 'Europe/Paris', businessHours: {} });
    // La page du oui (4.4 f) : une mise en ligne introuvable, que la page dit sans tomber ; celles du test, lues et cliquées.
    if (url.includes('/mises-en-ligne/')) {
      const id = /\/mises-en-ligne\/([^/?]+)/.exec(url)?.[1] ?? '';
      const m = mises[id];
      if (m === undefined) return json({ error: 'mise en ligne introuvable' }, 404);
      if (url.endsWith('/accepter')) {
        vu.acceptes.push(id);
        const clic = o.clics?.[id];
        if (clic !== undefined && clic !== 'en_cours') return json(clic.body, clic.status);
        if (clic === 'en_cours') {
          relecturesEnCours[id] = 1;
          mises[id] = { ...m, etat: 'en_cours', accepteeLe: LE };
          return json(mises[id]);
        }
        mises[id] = { ...m, etat: 'faite', accepteeLe: LE, termineeLe: LE };
      } else if ((relecturesEnCours[id] ?? 0) > 0) {
        // Encore en cours à la première relecture qui suit le clic ; faite à la suivante.
        relecturesEnCours[id] = 0;
        vu.relecturesEnCours += 1;
        const lue = mises[id]!;
        mises[id] = { ...m, etat: 'faite', termineeLe: LE };
        return json(lue);
      }
      return json(mises[id]);
    }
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
    await page.getByTestId('menu-aide').click();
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

  test('🔴 la carte de l’Accueil ouvre le CSM, la demande écrite dans sa saisie et jamais envoyée ; un mot à soi n’est pas remplacé', async ({ page }) => {
    const vu = await monter(page, {});
    await page.goto('/accueil');
    await page.getByTestId('carte-csm-panier').click();
    await expect(page.getByTestId('colonne-csm')).toBeVisible();
    await expect(page.getByTestId('csm-saisie')).toHaveValue('Je veux relancer les clients qui laissent leur panier.');
    await expect(page.getByTestId('csm-saisie')).toBeFocused();
    // Une autre proposition remplace la première ; ce que la personne a écrit, jamais.
    await page.getByTestId('carte-csm-campagne').click();
    await expect(page.getByTestId('csm-saisie')).toHaveValue('Je veux lancer une campagne.');
    await page.getByTestId('csm-saisie').fill('Je veux vendre mes cours de yoga');
    await page.getByTestId('carte-csm-soir').click();
    await expect(page.getByTestId('csm-saisie')).toHaveValue('Je veux vendre mes cours de yoga');
    expect(vu.messages).toEqual([]);
    // Masquée, la carte ne revient pas au chargement suivant.
    await page.getByTestId('carte-csm-masquer').click();
    await page.reload();
    await expect(page.getByTestId('csm-saisie')).toBeVisible();
    await expect(page.getByTestId('carte-csm')).toHaveCount(0);
  });

  test('un écran encore vide propose de le faire avec le CSM ; en Free, ni carte ni lien', async ({ page }) => {
    await monter(page, {});
    await page.goto('/campaigns');
    await page.getByTestId('lien-csm').click();
    await expect(page.getByTestId('csm-saisie')).toHaveValue('Je veux lancer une campagne.');
    // Fermé puis rouvert par le menu « Aide », il ne réécrit pas la demande d'avant.
    await page.getByTestId('csm-fermer').click();
    await page.getByTestId('menu-aide').click();
    await page.getByTestId('bouton-csm').click();
    await expect(page.getByTestId('csm-saisie')).toBeEnabled();
    await expect(page.getByTestId('csm-saisie')).toHaveValue('');
    await monter(page, { offre: 'free' });
    await page.goto('/accueil');
    await expect(page.getByTestId('menu-aide')).toBeVisible();
    await expect(page.getByTestId('carte-csm')).toHaveCount(0);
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

  test('🔴 essai du 2026-12-27 : l’accord d’une automation se lit sans ouvrir le détail, noms compris ; le détail garde l’appel', async ({ page }) => {
    const scenario = '3e1f0c52-0000-4000-8000-000000000001';
    const args = JSON.stringify({
      name: 'Relance <b>de</b> devis', trigger_kind: 'avant_date', trigger_config: { fieldKey: 'devis_envoye_le', delai: 3, unite: 'jours', sens: 'apres' }, scenario_id: scenario,
    });
    await monter(page, {
      depart: seance([client('c1', 'Relancez mes devis')], {
        accord: {
          appel_id: 'a1', outil: 'create_automation', arguments: args, destination: null, raison: 'ecriture_apres_lecture', objet: null,
          noms: { [scenario]: 'Relance avec le PDF', devis_envoye_le: 'Devis envoyé le' },
        },
      }),
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    const lignes = page.getByTestId('csm-accord-lignes');
    await expect(lignes.locator('dt')).toHaveText(['Nom', 'Déclencheur', 'Scénario', 'État']);
    await expect(lignes.locator('dd')).toHaveText(['Relance <b>de</b> devis', '3 jours après « Devis envoyé le »', 'Relance avec le PDF', 'éteinte, rien ne part']);
    // Repliés, les arguments restent là, entiers : l'admin accorde ce qu'il peut vérifier.
    await expect(page.getByTestId('csm-accord-arguments')).toBeHidden();
    await expect(page.getByTestId('csm-accord-arguments')).toHaveText(args);
    await expect(page.getByTestId('csm-accorder')).toBeVisible();
  });

  test('🔴 relecture du lot : un réglage que le modèle a mal écrit ne fait pas tomber la console, « Refuser » reste', async ({ page }) => {
    // Un nombre et un filtre vide, là où l'outil attend des textes : aucun serveur ne les a encore refusés.
    const args = JSON.stringify({ name: 'Mécontents', trigger_kind: 'conversation_analyzed', trigger_config: { filtres: [null, { cle: 'satisfaction', op: 'lte', valeur: 3 }] } });
    await monter(page, {
      depart: seance([client('c1', 'Prévenez-moi des mécontents')], {
        accord: { appel_id: 'a1', outil: 'create_automation', arguments: args, destination: null, raison: 'ecriture_apres_lecture', objet: null, noms: {} },
      }),
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await expect(page.getByTestId('csm-accord-lignes').locator('dt')).toHaveText(['Nom', 'Déclencheur', 'État']);
    await expect(page.getByTestId('csm-refuser')).toBeVisible();
  });

  test('🔴 un panneau qui ne peut pas s’afficher laisse l’écran d’à côté, et se ferme', async ({ page }) => {
    // Un message sans texte : ce que rend un serveur qui se trompe.
    await monter(page, { depart: seance([{ ...client('c1', 'x'), role: 'csm', texte: null } as never]) });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await expect(page.getByTestId('csm-tombe')).toBeVisible();
    await expect(page.getByTestId('ecran-tombe')).toHaveCount(0);
    await page.getByTestId('csm-tombe-fermer').click();
    await expect(page.getByTestId('colonne-csm')).toHaveCount(0);
    await expect(page.locator('main')).toBeVisible();
  });

  test('🔴 un écran qui ne peut pas s’afficher le dit, et le menu reste', async ({ page }) => {
    // Une ligne vide dans la liste.
    await monter(page, { ouvrir: 'absente', contacts: [null] });
    await page.goto('/contacts');
    await expect(page.getByTestId('ecran-tombe')).toBeVisible();
    await expect(page.getByTestId('ecran-tombe-recharger')).toBeEnabled();
    await page.locator('a[href="/accueil"]').first().click();
    await expect(page).toHaveURL(/\/accueil/);
    await expect(page.getByTestId('ecran-tombe')).toHaveCount(0);
  });

  test('🔴 parité, lot 7 : l’accord d’une transcription dit son coût, sur le crédit IA, avant de partir', async ({ page }) => {
    const c1 = client('c1', 'Transcrivez mon dernier vocal');
    await monter(page, {
      depart: seance([c1], {
        accord: { appel_id: 'a1', outil: 'transcribe_message', arguments: '{"conversation_id":"c","message_id":"wamid.x"}', destination: null, raison: 'cout' },
      }),
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    const accord = page.getByTestId('csm-accord');
    await expect(accord).toContainText('payé sur le crédit IA de votre espace, sauf s’il est déjà transcrit');
    await expect(accord).toContainText('Je transcris le vocal, sur votre crédit IA');
    await expect(accord).not.toContainText('a lu des messages');
    await expect(page.getByTestId('csm-accorder')).toBeVisible();
  });

  test('🔴 relecture du lot 7 : l’accord d’un champ posé en masse dit qu’il remplace des valeurs, sans retour arrière', async ({ page }) => {
    const c1 = client('c1', 'Mettez Paris dans la ville de tous mes VIP');
    await monter(page, {
      depart: seance([c1], {
        accord: { appel_id: 'a1', outil: 'set_contact_field', arguments: '{"key":"ville","value":"Paris","tags":["vip"]}', destination: null, raison: 'ecrasement' },
      }),
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    const accord = page.getByTestId('csm-accord');
    await expect(accord).toContainText('remplace ou vide des valeurs sur des fiches de contacts, sans retour arrière');
    await expect(accord).toContainText('Je remplis un champ de fiche');
    await expect(accord).not.toContainText('a lu des messages');
  });

  for (const [nom, args, dit, ligne] of [
    ['update_whatsapp_form', '{"form_id":"1234567890"}', 'remplace tout le contenu du brouillon de ce formulaire', 'Je remplace le brouillon du formulaire'],
    ['update_rcs_message', '{"id":"x"}', 'remplace le nom et tout le contenu de ce message RCS', 'Je remplace le message RCS'],
    ['update_email_template', '{"template_id":"x","body":"y"}', 'Si un scénario l’envoie, rien ne changera avant un second clic de votre part', 'Je modifie le modèle d’e-mail'],
    ['update_ad_draft', '{"draft_id":"x","title":null}', 'vide au moins un champ de ce brouillon de publicité', 'Je règle le brouillon de publicité'],
    ['update_scenario_report', '{"report":"x","measures":["n1|sent"]}', 'remplace toutes les mesures de ce tableau', 'Je règle le tableau'],
  ] as const) {
    test(`🔴 parité, lot 8 : l’accord de ${nom} dit ce qu’il remplace, jamais des fiches de contacts`, async ({ page }) => {
      await monter(page, {
        depart: seance([client('c1', 'Changez-le')], { accord: { appel_id: 'a1', outil: nom, arguments: args, destination: null, raison: 'ecrasement', objet: 'Devis <b>été</b>' } }),
      });
      await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
      await page.goto('/accueil');
      const accord = page.getByTestId('csm-accord');
      await expect(accord).toContainText(dit);
      await expect(accord).toContainText('sans retour arrière');
      await expect(accord).toContainText(ligne);
      await expect(accord).not.toContainText('fiches de contacts');
      // L'objet se nomme, en texte seul : l'appel n'en porte que l'identifiant (relecture du lot 8).
      await expect(page.getByTestId('csm-accord-objet')).toHaveText('Nom actuel : « Devis <b>été</b> »');
      await expect(page.getByTestId('csm-accorder')).toBeVisible();
    });
  }

  for (const [nom, args, dit, ligne] of [
    ['update_meta_agent_business_info', '{"return_policy":"30 jours"}', 'un champ vide l’efface', 'Je complète les informations du Meta Business Agent'],
    ['update_meta_agent_faq', '{"faq_id":"71","answer":"Oui"}', 'remplace cette question de la FAQ du Meta Business Agent, ou sa réponse', 'Je corrige une question de la FAQ'],
    ['update_meta_agent_skill', '{"skill_id":"71","skill":"Saluer"}', 'remplace cette consigne du Meta Business Agent', 'Je corrige une consigne'],
    ['update_meta_agent_interactive_message', '{"message_id":"71","content":"x"}', 'remplace le contenu de ce message interactif', 'Je règle un message interactif'],
    ['update_meta_agent_tool', '{"tool_id":"71","tag":"vip"}', 'un agent IA qui partage l’outil change aussi', 'Je règle un outil du Meta Business Agent'],
    ['update_meta_agent_settings', '{"never_say_phrases":["prix"]}', 'remplace les phrases que le Meta Business Agent ne doit jamais dire', 'Je règle le Meta Business Agent'],
    ['set_meta_agent_budget', '{"remove_cap":true}', 'remplace d’un coup tous les plafonds de votre Business Manager chez Meta', 'Je règle le plafond du Meta Business Agent'],
  ] as const) {
    test(`🔴 parité, lot 9 : l’accord de ${nom} dit ce qui est remplacé chez Meta, jamais des fiches de contacts`, async ({ page }) => {
      await monter(page, {
        depart: seance([client('c1', 'Changez-le')], { accord: { appel_id: 'a1', outil: nom, arguments: args, destination: null, raison: 'ecrasement' } }),
      });
      await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
      await page.goto('/accueil');
      const accord = page.getByTestId('csm-accord');
      await expect(accord).toContainText(dit);
      await expect(accord).toContainText(ligne);
      await expect(accord).not.toContainText('fiches de contacts');
      await expect(page.getByTestId('csm-accord-destination')).toHaveCount(0);
      await expect(page.getByTestId('csm-accorder')).toBeVisible();
    });
  }

  test('🔴 parité, lot 9 : l’import d’une FAQ dit en UNE phrase qu’il remplace et que notre serveur lira l’adresse, qui s’affiche', async ({ page }) => {
    await monter(page, {
      depart: seance([client('c1', 'Importez ma FAQ')], { accord: {
        appel_id: 'a1', outil: 'import_meta_agent_faq', arguments: '{"url":"https://exemple.fr/faq.csv"}', destination: 'https://exemple.fr/faq.csv', raison: 'ecrasement',
      } }),
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    const accord = page.getByTestId('csm-accord');
    await expect(accord).toContainText('les réponses changées remplacent celles qui y sont. Quand une adresse est donnée, notre serveur la lira');
    await expect(page.getByTestId('csm-accord-destination')).toHaveText('https://exemple.fr/faq.csv');
  });

  for (const [nom, args, raison, dit, ligne] of [
    ['set_shopify_message', '{"event":"order_paid","language":"fr"}', 'allumage', 'il part ensuite tout seul à vos clients, à chaque événement, et Meta facture chaque envoi', 'Je règle le message automatique de votre boutique Shopify'],
    ['set_shopify_message', '{"event":"checkout_abandoned","language":"fr","customers_consent_attested":true}', 'allumage', 'Si l’autre relance de panier est allumée, elle s’éteint', 'Je règle le message automatique de votre boutique Shopify'],
    ['set_woocommerce_automation', '{"automation":"order_paid","active":true}', 'allumage', 'il part ensuite tout seul à vos clients', 'Je règle le message automatique de votre boutique WooCommerce'],
    ['set_hubspot_line', '{"line_id":"x","active":true}', 'allumage', 'il part ensuite tout seul à vos clients', 'Je règle l’automation HubSpot'],
    ['set_hubspot_line', '{"line_id":"x","template":"relance"}', 'ecrasement', 'remplace le premier message de cette automation HubSpot', 'Je règle l’automation HubSpot'],
    ['set_shopify_message', '{"event":"order_paid","language":"fr","template":"x","active":false}', 'ecrasement', 'la laisse éteinte', 'Je règle le message automatique de votre boutique Shopify'],
    ['set_hubspot_fields', '{"fields":[]}', 'ecrasement', 'remplace toute la liste des champs HubSpot importés', 'Je choisis les champs HubSpot à importer'],
    ['set_hubspot_features', '{"create_tasks":false}', 'ecrasement', 'pour tout le portail HubSpot', 'Je règle ce qui est branché entre Messaging Me et HubSpot'],
    ['withdraw_shopify_consent', '{}', 'ecrasement', 'retire l’attestation de votre boutique Shopify', 'Je retire l’attestation de votre boutique Shopify'],
    ['set_woocommerce_automation', '{"customers_consent_attested":false}', 'ecrasement', 'retire l’attestation de votre boutique WooCommerce', 'Je règle le message automatique de votre boutique WooCommerce'],
    ['set_woocommerce_automation', '{"customers_consent_attested":true}', 'attestation', 'sans allumer de message', 'Je règle le message automatique de votre boutique WooCommerce'],
  ] as const) {
    test(`🔴 parité, lot 10 : l’accord de ${nom} ${args} dit son effet, l’automation visée et l’attestation qu’il vaut`, async ({ page }) => {
      const attestation = args.includes('"customers_consent_attested":true');
      const message = nom !== 'set_hubspot_fields' && nom !== 'set_hubspot_features' && nom !== 'withdraw_shopify_consent';
      await monter(page, {
        depart: seance([client('c1', 'Réglez-le')], { accord: {
          appel_id: 'a1', outil: nom, arguments: args, destination: null, raison, attestation, ...(message ? { objet: 'Commande payée' } : {}),
        } }),
      });
      await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
      await page.goto('/accueil');
      const accord = page.getByTestId('csm-accord');
      await expect(accord).toContainText(dit);
      await expect(accord).toContainText(ligne);
      await expect(accord).not.toContainText('fiches de contacts, sans retour');
      await expect(accord).not.toContainText('a lu des messages');
      if (message) await expect(accord).toContainText('Automation : « Commande payée »');
      // L'attestation seule se dit dans la phrase de l'accord, jamais deux fois.
      await expect(page.getByTestId('csm-accord-attestation')).toHaveCount(attestation && raison !== 'attestation' ? 1 : 0);
      if (raison === 'attestation') await expect(accord).toContainText('l’attestation que les clients de votre boutique ont accepté vos messages');
      await expect(page.getByTestId('csm-accord-relance')).toHaveCount(args.includes('checkout_abandoned') ? 1 : 0);
      await expect(page.getByTestId('csm-accorder')).toBeVisible();
    });
  }

  for (const [autre, args, relance, modele] of [
    [true, '{"event":"checkout_abandoned","language":"fr","template":"panier"}', 'Votre autre relance de panier s’éteint', true],
    [false, '{"event":"checkout_abandoned","language":"fr"}', null, false],
    [null, '{"event":"checkout_abandoned","language":"fr"}', 'Si l’autre relance de panier est allumée', false],
  ] as const) {
    test(`🔴 l’accord d’une relance de panier ne dit que ce qui est vrai : autre relance ${autre}, modèle donné ${modele}`, async ({ page }) => {
      await monter(page, {
        depart: seance([client('c1', 'Allumez-la')], { accord: { appel_id: 'a1', outil: 'set_shopify_message', arguments: args, destination: null, raison: 'allumage', objet: 'Panier abandonné (Shopify)', autre_relance: autre } }),
      });
      await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
      await page.goto('/accueil');
      await expect(page.getByTestId('csm-accord')).toContainText('Meta facture chaque envoi');
      if (relance === null) await expect(page.getByTestId('csm-accord-relance')).toHaveCount(0);
      else await expect(page.getByTestId('csm-accord-relance')).toContainText(relance);
      if (modele) await expect(page.getByTestId('csm-accord')).toContainText('Le modèle donné remplace son premier message');
      else await expect(page.getByTestId('csm-accord')).not.toContainText('modèle');
    });
  }

  test('🔴 en anglais, l’accord nomme l’automation en anglais', async ({ page }) => {
    const accord = (outil: string, objet: string) => ({ appel_id: 'a1', outil, arguments: '{}', destination: null, raison: 'allumage', objet });
    await monter(page, {
      depart: seance([client('c1', 'Turn it on')], { accord: accord('set_shopify_message', 'Commande payée (Shopify)') }),
      apresAccord: seance([client('c1', 'Turn it on')], { accord: { ...accord('set_hubspot_line', 'Rendez-vous, 2 h avant'), appel_id: 'a2' } }),
    });
    await page.addInitScript(() => { window.sessionStorage.setItem('mm.csm.ouvert', '1'); window.localStorage.setItem('mba_locale', 'en'); });
    await page.goto('/accueil');
    await expect(page.getByTestId('csm-accord-objet')).toHaveText('Automation: “Order paid (Shopify)”');
    await page.getByTestId('csm-accorder').click();
    // Le nom que l'équipe a écrit reste le sien.
    await expect(page.getByTestId('csm-accord-objet')).toHaveText('Automation: “Rendez-vous, 2 h avant”');
  });

  test('relecture du lot 8 : sans nom lisible, ou depuis une API d’avant, l’accord s’affiche sans nom', async ({ page }) => {
    const accord = { appel_id: 'a1', outil: 'update_rcs_message', arguments: '{"id":"x"}', destination: null, raison: 'ecrasement' };
    const vu = await monter(page, { depart: seance([client('c1', 'Changez-le')], { accord }), apresAccord: seance([client('c1', 'Changez-le')], { accord: { ...accord, appel_id: 'a2', objet: null } }) });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await expect(page.getByTestId('csm-accord')).toContainText('de ce message RCS');
    await expect(page.getByTestId('csm-accord-objet')).toHaveCount(0);
    await page.getByTestId('csm-accorder').click();
    await expect.poll(() => vu.accords.length).toBe(1);
    await expect(page.getByTestId('csm-accord')).toBeVisible();
    await expect(page.getByTestId('csm-accord-objet')).toHaveCount(0);
  });

  test('🔴 relecture du lot 8 : une correction du constructeur de formulaire, son écran quitté, retient la page ; rien n’est perdu', async ({ page }) => {
    const ecran = (title: string, label: string) => ({ title, elements: [{ kind: 'field', key: label.toLowerCase(), label, type: 'text', required: true }] });
    const formulaire = { id: '1234567890', name: 'Devis', status: 'DRAFT', fields: [], screens: [ecran('Vous', 'Ville'), ecran('Projet', 'Budget')], ref: 'r1', mapping: {}, cta: null, createdAt: LE };
    const [c1, c2] = [client('c1', 'Bonjour'), client('c2', 'Renommez mon scénario')];
    // Une écriture d'un autre écran (il s'ouvrirait), puis une écriture de CET écran (il se relirait, le constructeur fermé).
    const ailleurs = outil('o1', 'rename_scenario', { ecran: '/workflows', emmener: CHEMIN_CSM.scenario(FICHE_CSM.id), montrer: TESTID_CSM.scenarioLigne(FICHE_CSM.id) });
    const ici = outil('o2', 'duplicate_whatsapp_form', { ecran: '/flows', emmener: '/flows', montrer: TESTID_CSM.formulaireCarte('999') });
    await monter(page, {
      depart: seance([c1]), formulaires: [formulaire],
      apresMessage: seance([c1, c2], { suite_due: true }),
      pas: [ok(seance([c1, c2, ailleurs], { suite_due: true }), true), ok(seance([c1, c2, ailleurs, ici, csm('m1', 'C’est fait.')]), false)],
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/flows');
    await page.getByTestId(TESTID_CSM.formulaireCarte('1234567890')).getByRole('button', { name: 'Modifier' }).click();
    // Ouvert tel quel, rien à perdre : le constructeur ne déclare aucun changement.
    const declare = page.locator('[data-saisie-non-enregistree]');
    await expect(page.getByTestId('flow-nom')).toHaveValue('Devis');
    await expect(declare).toHaveCount(0);
    const question = page.getByPlaceholder('Libellé du champ (ex. Email)');
    await expect(question).toHaveValue('Ville');
    await question.fill('Votre ville');
    // L'écran 2 : le champ corrigé a quitté la page, la correction reste déclarée.
    await page.getByRole('button', { name: 'Projet', exact: true }).click();
    await expect(question).toHaveValue('Budget');
    await expect(declare).toHaveCount(1);
    await page.getByTestId('csm-saisie').fill('Renommez mon scénario');
    await page.getByTestId('csm-envoyer').click();
    await expect(page.getByTestId('csm-message-csm')).toContainText('C’est fait', { timeout: 15_000 });
    // Ni quittée, ni remontée : la page propose de se recharger, comme pour une saisie en cours.
    await expect(page).toHaveURL(/\/flows$/);
    await expect(page.getByTestId('csm-a-recharger')).toBeVisible();
    await page.getByRole('button', { name: 'Vous', exact: true }).click();
    await expect(question).toHaveValue('Votre ville');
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

  test('🔴 parité, lot 12 : une action à payer montre le bouton qui ouvre la page de Stripe, dans un autre onglet ; jamais une adresse hors https', async ({ page }) => {
    await monter(page, {
      depart: seance([
        client('c1', 'Rechargez mon crédit de 5 euros'),
        outil('o1', 'buy_credit', { page_stripe: 'https://checkout.stripe.com/c/pay/cs_test_1#fid' }),
        csm('m1', 'Cliquez sur « Ouvrir la page de Stripe ».'),
        outil('o2', 'take_credit_line', { page_stripe: 'javascript:alert(1)' }),
        // Une page que Stripe ne sert plus, ou une API d'avant : aucun bouton.
        outil('o3', 'subscribe_pro', { page_stripe: null }),
        outil('o4', 'manage_number_subscription'),
      ]),
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    const bouton = page.getByTestId('csm-page-stripe');
    await expect(bouton).toHaveCount(1);
    await expect(bouton).toHaveText('Ouvrir la page de Stripe');
    await expect(bouton).toHaveAttribute('href', 'https://checkout.stripe.com/c/pay/cs_test_1#fid');
    await expect(bouton).toHaveAttribute('target', '_blank');
    await expect(bouton).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(page.getByTestId('csm-outil').first()).toContainText('Je prépare la recharge, à payer sur la page de Stripe');
  });

  test('🔴 parité, lot 12 : un geste qui change l’offre la fait relire, l’écran ne montre pas celle d’avant', async ({ page }) => {
    const c1 = client('c1', 'Démarrez mon essai du Pro');
    const vu = await monter(page, {
      depart: seance([]),
      apresMessage: seance([c1], { suite_due: true }),
      pas: [ok(seance([c1, outil('o1', 'subscribe_pro', { ecran: '/offre', emmener: '/offre', montrer: 'offre-essai-en-cours' }), csm('m1', 'Votre essai est ouvert.')]), false)],
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await expect(page.getByTestId('csm-saisie')).toBeVisible();
    await expect.poll(() => vu.offres).toBe(1);
    await page.getByTestId('csm-saisie').fill('Démarrez mon essai du Pro');
    await page.getByTestId('csm-envoyer').click();
    await expect(page).toHaveURL(/\/offre$/);
    await expect.poll(() => vu.offres).toBeGreaterThan(1);
  });

  for (const [cas, args, phrase] of [
    ['garder son numéro', '{"rendre":false}', '3,50 € HT par mois'],
    ['rendre son numéro', '{"rendre":true}', 'sera rendu à la fin de votre formule Pro'],
  ] as const) {
    test(`🔴 parité, lot 12 : l’accord dit ce que coûte ${cas}`, async ({ page }) => {
      const c1 = client('c1', 'Allez-y');
      await monter(page, { depart: seance([c1], { accord: { appel_id: 'a1', outil: 'return_number_at_plan_end', arguments: args, destination: null, raison: 'abonnement' } }) });
      await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
      await page.goto('/accueil');
      await expect(page.getByTestId('csm-accord')).toContainText(phrase);
      await expect(page.getByTestId('csm-accord')).not.toContainText('crédit IA');
    });
  }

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
    // La page défile en douceur jusqu'au bouton, et le cadre le suit à une image près : les deux se lisent au même instant,
    // et l'écart se juge une fois le défilement fini (mesuré le 2026-12-30 : 42 px au départ, 0 au bout de 155 ms).
    await expect.poll(() => page.evaluate(() => {
      const haut = (t: string): number => document.querySelector(`[data-testid="${t}"]`)?.getBoundingClientRect().top ?? Number.NaN;
      return Math.abs(haut('csm-cadre') - haut('accueil-sans-numero'));
    })).toBeLessThan(2);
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

  test('🔴 parité, lot 7 : une fiche écrite s’ouvre par son identifiant, et son cadre passe au-dessus de la fenêtre', async ({ page }) => {
    const c1 = client('c1', 'Mettez Paris dans le champ ville de ma fiche');
    // Le pas l'a posée telle que la table la cible : la fiche par son identifiant, LA ligne du champ écrit (essai 406).
    const ligne = TESTID_CSM.ficheChamp(FICHE_CSM.id, 'ville');
    const ecrit = outil('o1', 'set_contact_field', { emmener: CHEMIN_CSM.contact(FICHE_CSM.id), montrer: ligne });
    // L'écriture suivante attend l'accord (relecture du lot 7) : il se donne fiche ouverte.
    const accord = { appel_id: 'a2', outil: 'block_contact', arguments: `{"contact_id":"${FICHE_CSM.id}","blocked":false}`, destination: null, raison: 'ecriture_apres_lecture' };
    const vu = await monter(page, {
      depart: seance([c1], { suite_due: true }),
      pas: [ok(seance([c1, ecrit], { suite_due: true }), true), ok(seance([c1, ecrit, csm('m1', 'Votre fiche dit Paris. Je la débloque ?')], { accord }), false)],
      apresAccord: seance([c1, ecrit, csm('m1', 'Votre fiche dit Paris. Je la débloque ?')]),
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await expect(page).toHaveURL(new RegExp(`/contacts\\?contact=${FICHE_CSM.id}$`));
    // La fiche s'ouvre, lue par son identifiant : la liste, vide, n'en a pas la ligne.
    await expect(page.getByRole('dialog', { name: 'Anna Vip' })).toBeVisible();
    const section = page.getByTestId(ligne);
    await expect(section).toContainText('Paris');
    await expect(page.getByTestId(TESTID_CSM.ficheModeration(FICHE_CSM.id))).toContainText('bloqué');
    const cadre = page.getByTestId('csm-cadre');
    await expect(cadre).toHaveAttribute('data-cible', ligne);
    // 🔴 La fenêtre (z-60) couvre la page ET le panneau : le cadre passe au-dessus d'elle, rendu sur le document. Laissé dans
    // le panneau, il serait peint sous elle, invisible.
    expect(await cadre.evaluate((el) => el.parentElement === document.body)).toBe(true);
    await expect(cadre).toHaveCSS('z-index', '61');
    await expect.poll(async () => {
      const [c, s] = [await cadre.boundingBox(), await section.boundingBox()];
      return c !== null && s !== null && Math.abs(c.y - s.y) < 4 && Math.abs(c.x - s.x) < 4;
    }).toBe(true);
    // 🔴 Relecture du lot 7 : la fenêtre ouverte par le CSM laisse son panneau AU-DESSUS de son voile. L'accord suivant se
    // clique, et ce clic ne ferme pas la fiche.
    const colonne = page.getByTestId('colonne-csm');
    await expect(colonne).toHaveCSS('z-index', '65');
    await page.getByTestId('csm-accorder').click();
    await expect.poll(() => vu.accords.length).toBe(1);
    await expect(page.getByRole('dialog', { name: 'Anna Vip' })).toBeVisible();
    // Fermée, la fiche emporte `?contact=` de l'adresse (sans entrée d'historique) : un remontage ne la rouvrirait pas.
    await page.getByTestId('modale-fermer').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(/\/contacts$/);
    await expect(colonne).not.toHaveCSS('z-index', '65');
  });

  test('🔴 parité, lot 8 : une publicité mise en pause puis archivée reste entourée, à la même adresse : ses archivées se déplient', async ({ page }) => {
    const PUB = '0f8c2a4e-1b3d-4c5e-8f9a-0b1c2d3e4f5a';
    const pub = (archiveeLe: string | null) => ({
      id: PUB, campagneId: 'c-1', ensembleId: 'e-1', creaId: 'cr-1', pubId: 'ad-1', nom: 'Rentrée 2026', etat: 'publiee', statutMeta: 'PAUSED',
      motifRefus: null, budgetTotal: 150, debut: '2026-09-01T00:00:00.000Z', fin: '2099-10-31T23:00:00.000Z', destination: 'scenario',
      workflowId: 'wf-1', tagQualification: null, automationId: null, depense: 12, clics: 4, luLe: LE, creeLe: LE, archiveeLe,
    });
    const c1 = client('c1', 'Arrêtez cette publicité et rangez-la');
    const cible = { ecran: CHEMIN_CSM.publicites, emmener: CHEMIN_CSM.publicite(PUB), montrer: TESTID_CSM.pubLigne(PUB) };
    const pause = outil('o1', 'pause_ad', cible);
    const range = outil('o2', 'set_ad_archived', cible);
    await monter(page, {
      depart: seance([c1], { suite_due: true }),
      pas: [ok(seance([c1, pause], { suite_due: true }), true), ok(seance([c1, pause, range, csm('m1', 'C’est rangé.')]), false)],
      publicites: (n) => [pub(n >= 2 ? LE : null)],
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await expect(page).toHaveURL(new RegExp(`/publicites\\?id=${PUB}$`));
    const ligne = page.getByTestId(TESTID_CSM.pubLigne(PUB));
    const cadre = page.getByTestId('csm-cadre');
    await expect(page.getByTestId('pubs-groupe-en-cours').getByTestId(TESTID_CSM.pubLigne(PUB))).toBeVisible();
    await expect(cadre).toHaveAttribute('data-cible', TESTID_CSM.pubLigne(PUB));
    // La seconde écriture vise la même adresse : l'écran se relit, la publicité est passée sous le volet, qui s'ouvre.
    await expect(page.getByTestId('pubs-groupe-archivees').getByTestId(TESTID_CSM.pubLigne(PUB))).toBeVisible({ timeout: 15_000 });
    await expect(cadre).toBeVisible();
    await expect.poll(async () => {
      const [c, l] = [await cadre.boundingBox(), await ligne.boundingBox()];
      return c !== null && l !== null && Math.abs(c.y - l.y) < 4 && Math.abs(c.x - l.x) < 4;
    }).toBe(true);
  });

  test('relecture du lot 7 : une fiche que la personne ouvre elle-même couvre tout, comme toujours ; un clic à côté la ferme', async ({ page }) => {
    await monter(page, { depart: seance([client('c1', 'Bonjour')]), contacts: [FICHE_CSM] });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/contacts');
    await page.getByTestId(TESTID_CSM.contactLigne(FICHE_CSM.id)).getByText('Anna Vip').click();
    await expect(page.getByRole('dialog', { name: 'Anna Vip' })).toBeVisible();
    const colonne = page.getByTestId('colonne-csm');
    await expect(colonne).not.toHaveCSS('z-index', '65');
    expect(await page.evaluate(() => document.body.hasAttribute('data-fenetre-du-csm'))).toBe(false);
    // Le panneau est sous le voile : un clic à son endroit tombe sur le voile, qui ferme la fiche.
    const boite = (await colonne.boundingBox())!;
    await page.mouse.click(boite.x + boite.width / 2, boite.y + boite.height / 2);
    await expect(page.getByRole('dialog')).toHaveCount(0);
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

  test('🔴 essais 406 et 413 : le résumé d’une action NOMME un écran sans prendre celui de l’action ni son cadre ; son clic l’ouvre', async ({ page }) => {
    const c1 = client('c1', 'Mettez Paris dans le champ ville de ma fiche');
    const ligne = TESTID_CSM.ficheChamp(FICHE_CSM.id, 'ville');
    const ecrit = outil('o1', 'set_contact_field', { emmener: CHEMIN_CSM.contact(FICHE_CSM.id), montrer: ligne });
    const resume = 'Votre fiche dit Paris. La définition du champ est dans [Champs](objet:ecran:fields).';
    await monter(page, {
      depart: seance([c1], { suite_due: true }),
      pas: [ok(seance([c1, ecrit], { suite_due: true }), true), ok(seance([c1, ecrit, csm('m1', resume)]), false)],
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await expect(page.getByTestId('csm-message-csm')).toContainText('Votre fiche dit Paris', { timeout: 15_000 });
    // Une navigation d'office, ou un cadre repris par le menu, partirait à l'arrivée du message : une seconde suffit à le voir.
    await page.waitForTimeout(1000);
    await expect(page).toHaveURL(new RegExp(`/contacts\\?contact=${FICHE_CSM.id}$`));
    await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', ligne);
    // La mention reste un lien : son clic mène où elle dit.
    await page.locator('[data-fleche-source="m1:0"]').click();
    await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', TESTID_CSM.entreeDuMenu('fields'));
  });

  test('🔴 essai 413 : entourer une entrée du menu ne fait pas défiler la page', async ({ page }) => {
    await monter(page, { depart: seance([client('c1', 'Où sont les intégrations ?'), csm('m1', 'Dans [Intégrations](objet:ecran:integrations).')]) });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    // Une fenêtre basse et une page longue : centrer l'entrée du menu descendait la page.
    await page.setViewportSize({ width: 1440, height: 520 });
    await page.goto('/integrations');
    await expect(page.getByTestId('volet-klaviyo')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeGreaterThan(200);
    await page.locator('[data-fleche-source="m1:0"]').click();
    await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', TESTID_CSM.entreeDuMenu('integrations'));
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('🔴 essai 417 : ce que la personne crée elle-même s’entoure exactement, et sa ligne ne s’affiche pas comme une panne', async ({ page }) => {
    const c1 = client('c1', 'Créez mon webhook sortant');
    const cible = OBJETS_CSM.creation.cible('webhook_sortant');
    const refus = outil('o1', 'create_webhook_endpoint', { erreur: true, resultat: 'Pas par vous…', emmener: cible.chemin, montrer: cible.testid });
    await monter(page, {
      depart: seance([c1], { suite_due: true }),
      pas: [ok(seance([c1, refus], { suite_due: true }), true), ok(seance([c1, refus, csm('m1', 'Collez l’adresse, puis [« Créer l’adresse »](objet:creation:webhook_sortant).')]), false)],
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await expect(page).toHaveURL(/\/developers\/evenements$/);
    await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', cible.testid!);
    await expect(page.getByTestId('csm-outil')).toContainText('Je vous montre où créer l’adresse');
    await expect(page.getByTestId('csm-outil')).not.toHaveClass(/text-danger-700/);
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
    await page.getByTestId('menu-aide').click();
    await page.getByTestId('bouton-csm').click();
    await expect(page.getByTestId('colonne-csm')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('colonne-csm')).toBeVisible();
    await page.getByTestId('csm-fermer').click();
    await expect(page.getByTestId('colonne-csm')).toHaveCount(0);
    await page.reload();
    await page.getByTestId('menu-aide').click();
    await expect(page.getByTestId('bouton-csm')).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('colonne-csm')).toHaveCount(0);
  });

  test('🔴 le panneau ouvert ne cache pas le menu « Aide » : il s’y referme, et la bulle s’y ouvre', async ({ page }) => {
    await monter(page);
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    for (const largeur of [1100, 1440, 390]) {
      await page.setViewportSize({ width: largeur, height: 800 });
      await page.goto('/accueil');
      await expect(page.getByTestId('colonne-csm')).toBeVisible();
      await page.getByTestId('menu-aide').click();
      await expect(page.getByTestId('bouton-csm')).toHaveAttribute('aria-checked', 'true');
      await page.getByTestId('aide-question-menu').click();
      await expect(page.getByTestId('aide-panneau')).toBeVisible();
      await page.getByTestId('aide-panneau').getByRole('button', { name: 'Fermer' }).click();
      await page.getByTestId('menu-aide').click();
      await page.getByTestId('bouton-csm').click();
      await expect(page.getByTestId('colonne-csm')).toHaveCount(0);
    }
  });

  test('un membre qui n’est pas administrateur n’a pas le bouton', async ({ page }) => {
    await monter(page, { role: 'agent' });
    await page.goto('/contacts');
    await expect(page.getByTestId('onglets')).toBeVisible();
    await page.getByTestId('menu-aide').click();
    await expect(page.getByTestId('aide-guide')).toBeVisible();
    await expect(page.getByTestId('bouton-csm')).toHaveCount(0);
  });

  test('la Free n’a pas le bouton', async ({ page }) => {
    await monter(page, { offre: 'free' });
    await page.goto('/accueil');
    await expect(page.getByTestId('onglets')).toBeVisible();
    await page.getByTestId('menu-aide').click();
    await expect(page.getByTestId('aide-guide')).toBeVisible();
    await expect(page.getByTestId('bouton-csm')).toHaveCount(0);
  });
});

/**
 * LES RETOURS DE L'ESSAI 401 (parité des deux CSM, lot 6) : la campagne de bout en bout jouée par Julien dans la console.
 * Les adresses du CSM se cliquent, la page du oui suivante s'ouvre vraiment, le bouton du résumé se grise une fois cliqué,
 * le clic revient au CSM qui enchaîne, un document entre dans la médiathèque depuis le panneau, et une publication ouvre
 * l'éditeur du scénario, son « Publier » entouré.
 */
test.describe(`Le panneau du CSM, les retours de l’essai 401 (${AG})`, () => {
  const A = '0f8c2a4e-1b3d-4c5e-8f9a-0b1c2d3e4f5a';
  const B = '7d1e9b2c-3a4f-4b5c-9d6e-1f2a3b4c5d6e';
  const mise = (id: string, etat: string, nom: string) => ({
    id, libelle: `Envoyer à 1 contact (${nom})`, recapitulatif: [`La campagne « ${nom} »`], etat,
    expireLe: new Date(Date.now() + 3600_000).toISOString(), accepteeLe: null, termineeLe: null,
    actions: [{ type: 'campagne', nom, resultat: null }],
  });
  const preparee = (id: string, go: string) => outil(id, 'prepare_campaign', { emmener: `/mise-en-ligne?id=${go}`, montrer: 'mise-en-ligne-bouton', go_live: go });

  test('🔴 retour 2 : les adresses du CSM se cliquent, celles de la console à côté du panneau, les autres dans un nouvel onglet', async ({ page, baseURL }) => {
    const texte = `Votre bouton :\n${baseURL}/campaigns .\nOu /mise-en-ligne?id=${A}, et la doc : https://exemple.fr/doc. Tapez /mcp dans Claude Code.`;
    await monter(page, { depart: seance([client('c1', 'Où ?'), csm('m1', texte)]), misesEnLigne: { [A]: mise(A, 'proposee', 'Essai') } });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    const liens = page.getByTestId('csm-lien');
    await expect(liens).toHaveCount(2);
    await expect(liens.nth(0)).toHaveAttribute('href', '/campaigns');
    await expect(liens.nth(1)).toHaveAttribute('href', `/mise-en-ligne?id=${A}`);
    const externe = page.getByTestId('csm-lien-externe');
    await expect(externe).toHaveAttribute('href', 'https://exemple.fr/doc');
    await expect(externe).toHaveAttribute('target', '_blank');
    await expect(page.getByTestId('csm-message-csm')).toContainText('Tapez /mcp dans Claude Code.');
    await liens.nth(1).click();
    await expect(page).toHaveURL(new RegExp(`/mise-en-ligne\\?id=${A}$`));
    await expect(page.getByTestId('mise-en-ligne-bouton')).toHaveText('Envoyer à 1 contact (Essai)');
    await expect(page.getByTestId('colonne-csm')).toBeVisible();
  });

  test('🔴 retour 5 : depuis une page du oui déjà cliquée, la suivante s’ouvre vraiment, son bouton entouré', async ({ page }) => {
    const c1 = client('c1', 'Envoie-la-moi en test');
    await monter(page, {
      depart: seance([c1, preparee('o1', A), csm('m1', 'C’est publié.')], { suite_due: true }),
      pas: [ok(seance([c1, preparee('o1', A), csm('m1', 'C’est publié.'), preparee('o2', B)], { suite_due: true }), true),
        ok(seance([c1, preparee('o1', A), csm('m1', 'C’est publié.'), preparee('o2', B), csm('m2', 'Voici l’envoi d’essai.')]), false)],
      misesEnLigne: { [A]: { ...mise(A, 'faite', 'Publication'), accepteeLe: LE, termineeLe: LE }, [B]: mise(B, 'proposee', 'Essai') },
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto(`/mise-en-ligne?id=${A}`);
    await expect(page.getByTestId('mise-en-ligne-faite')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/mise-en-ligne\\?id=${B}$`), { timeout: 15_000 });
    // La page a relu la mise en ligne de la nouvelle adresse : son récapitulatif, son bouton, entouré par le CSM.
    await expect(page.getByTestId('mise-en-ligne-recapitulatif')).toHaveText('La campagne « Essai »');
    await expect(page.getByTestId('mise-en-ligne-bouton')).toHaveText('Envoyer à 1 contact (Essai)');
    await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', 'mise-en-ligne-bouton');
    await expect(page.getByTestId('mise-en-ligne-faite')).toHaveCount(0);
  });

  test('🔴 retours 4 et 6 : cliqué, le bouton du résumé se grise, le clic part une fois au CSM, qui enchaîne seul', async ({ page }) => {
    const c1 = client('c1', 'En test');
    const fil = [c1, preparee('o1', A), csm('m1', `Cliquez « Envoyer à 1 contact » : /mise-en-ligne?id=${A}`)];
    const transmis = { id: 'q1', role: 'oui', go_live: A, scenario: null, bouton: 'Envoyer à 1 contact (Essai)', etat: 'faite', le: LE };
    const vu = await monter(page, {
      depart: seance(fil, { fiche: { demande: 'Une campagne de Noël', actions: [{ quoi: 'La campagne d’essai', etat: 'construit' }] } }),
      misesEnLigne: { [A]: mise(A, 'proposee', 'Essai') },
      ouis: [ok(seance([...fil, transmis], { suite_due: true }), true)],
      pas: [ok(seance([...fil, transmis, csm('m2', 'C’est parti à votre téléphone. Passons à l’audience.')]), false)],
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto(`/mise-en-ligne?id=${A}`);
    await expect(page.getByTestId('csm-oui')).toHaveAttribute('href', `/mise-en-ligne?id=${A}`);
    const bouton = page.getByTestId('mise-en-ligne-bouton');
    await expect(bouton).toBeEnabled();
    await bouton.click();
    await expect(page.getByTestId('mise-en-ligne-faite')).toBeVisible();
    await expect.poll(() => vu.ouis).toEqual([{ go_live_id: A }]);
    await expect(page.getByTestId('csm-oui-transmis')).toHaveText('Vous avez cliqué « Envoyer à 1 contact (Essai) » : c’est fait.');
    // Le CSM enchaîne de lui-même, sans que la personne le relance.
    await expect(page.getByTestId('csm-message-csm').last()).toHaveText('C’est parti à votre téléphone. Passons à l’audience.');
    expect(vu.messages).toEqual([]);
    const resume = page.getByTestId('csm-oui');
    await expect(resume).toHaveAttribute('aria-disabled', 'true');
    await expect(resume).toHaveText('Mise en ligne faite');
    // Jamais deux fois pour le même clic.
    await page.waitForTimeout(1000);
    expect(vu.ouis).toHaveLength(1);
  });

  for (const forme of ['absent', 'null'] as const) test(`🔴 retour 6 face à une API ou une ligne d’avant (go_live ${forme}) : aucun clic transmis, rien en erreur, le bouton se grise quand même`, async ({ page, baseURL }) => {
    // Une API d'avant le lot 6 (`go_live` absent), ou une ligne écrite avant lui (`null`) : le bouton du résumé se replie
    // sur `propose_go_live`, et aucun clic ne part.
    const avant: Entree = {
      id: 'o1', role: 'outil', outil: 'propose_go_live', etat: 'fait', erreur: false, ecran: `${baseURL}/mise-en-ligne?id=${A}`, emmener: `/mise-en-ligne?id=${A}`, le: LE,
      ...(forme === 'null' ? { go_live: null } : {}),
    };
    const fil = [client('c1', 'Publie-le'), avant, csm('m1', 'Cliquez le bouton.')];
    const vu = await monter(page, { depart: seance(fil, { fiche: { demande: 'Un parcours' } }), misesEnLigne: { [A]: mise(A, 'proposee', 'Essai') } });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto(`/mise-en-ligne?id=${A}`);
    await expect(page.getByTestId('csm-oui')).toHaveAttribute('href', `/mise-en-ligne?id=${A}`);
    await expect(page.getByTestId('mise-en-ligne-bouton')).toBeEnabled();
    await page.getByTestId('mise-en-ligne-bouton').click();
    await expect(page.getByTestId('csm-oui')).toHaveText('Mise en ligne faite');
    await page.waitForTimeout(1000);
    expect(vu.ouis).toEqual([]);
    await expect(page.getByTestId('csm-erreur')).toHaveCount(0);
    await expect(page.getByTestId('csm-note')).toHaveCount(0);
  });

  test('🔴 relecture du lot 6 : un clic refusé par la page part au CSM avec son code', async ({ page }) => {
    const fil = [client('c1', 'En test'), preparee('o1', A), csm('m1', 'Cliquez.')];
    const vu = await monter(page, {
      depart: seance(fil), misesEnLigne: { [A]: mise(A, 'proposee', 'Essai') },
      clics: { [A]: { status: 409, body: { error: 'ce bouton a expiré', code: 'expiree' } } },
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto(`/mise-en-ligne?id=${A}`);
    await expect(page.getByTestId('mise-en-ligne-bouton')).toBeEnabled();
    await page.getByTestId('mise-en-ligne-bouton').click();
    await expect(page.getByTestId('mise-en-ligne-erreur')).toContainText('expiré');
    await expect.poll(() => vu.ouis).toEqual([{ go_live_id: A, refus: 'expiree' }]);
  });

  test('🔴 relecture du lot 6 : un clic encore en cours est relu jusqu’à son état final avant de partir au CSM', async ({ page }) => {
    const fil = [client('c1', 'Lance'), preparee('o2', B), csm('m1', 'Cliquez.')];
    const vu = await monter(page, { depart: seance(fil), misesEnLigne: { [B]: mise(B, 'proposee', 'Campagne') }, clics: { [B]: 'en_cours' } });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto(`/mise-en-ligne?id=${B}`);
    await expect(page.getByTestId('mise-en-ligne-bouton')).toBeEnabled();
    await page.getByTestId('mise-en-ligne-bouton').click();
    await expect(page.getByTestId('mise-en-ligne-faite')).toBeVisible({ timeout: 10_000 });
    expect(vu.relecturesEnCours).toBe(1);
    await expect.poll(() => vu.ouis).toEqual([{ go_live_id: B }]);
  });

  test('🔴 relecture du lot 6 : le bouton du résumé vise le dernier bouton qui ATTEND encore, pas le plus récent déjà cliqué', async ({ page }) => {
    const fil = [client('c1', 'Publie puis teste'), preparee('o1', A), preparee('o2', B), csm('m1', 'Deux boutons.')];
    await monter(page, {
      depart: seance(fil, { fiche: { demande: 'Une campagne' } }),
      misesEnLigne: { [A]: mise(A, 'proposee', 'Publication'), [B]: { ...mise(B, 'faite', 'Essai'), accepteeLe: LE, termineeLe: LE } },
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await expect(page.getByTestId('csm-oui')).toHaveAttribute('href', `/mise-en-ligne?id=${A}`);
    await expect(page.getByTestId('csm-oui')).toHaveText('Ouvrir la page de mise en ligne');
  });

  test('🔴 relecture du lot 6 : un clic transmis qui a échoué dit « refusée », jamais « faite »', async ({ page }) => {
    const fil = [client('c1', 'Lance'), preparee('o1', A), csm('m1', 'Cliquez.'), { id: 'q1', role: 'oui', go_live: A, scenario: null, bouton: 'Envoyer', etat: 'echouee', le: LE }];
    await monter(page, { depart: seance(fil, { fiche: { demande: 'Une campagne' } }), misesEnLigne: { [A]: mise(A, 'proposee', 'Essai') } });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await expect(page.getByTestId('csm-oui')).toHaveText('Mise en ligne refusée');
  });

  test('🔴 relecture du lot 6 : une page du oui dont le bouton attend ne se quitte pas d’office ; la même page, si', async ({ page }) => {
    const c1 = client('c1', 'Et après ?');
    await monter(page, {
      depart: seance([c1, preparee('o1', A), csm('m1', 'Cliquez.')], { suite_due: true }),
      pas: [ok(seance([c1, preparee('o1', A), csm('m1', 'Cliquez.'), outil('o2', 'emmener', { emmener: '/campaigns' })]), false)],
      misesEnLigne: { [A]: mise(A, 'proposee', 'Essai') },
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto(`/mise-en-ligne?id=${A}`);
    await expect(page.getByTestId('csm-outil').last()).toContainText('J’ouvre l’écran à côté', { timeout: 15_000 });
    await page.waitForTimeout(1000);
    await expect(page).toHaveURL(new RegExp(`/mise-en-ligne\\?id=${A}$`));
    await expect(page.getByTestId('mise-en-ligne-bouton')).toBeVisible();
  });

  test('🔴 relecture du lot 6 : `?open=` d’un autre scénario remplace l’éditeur ouvert, sauf pendant une saisie, et jamais plus tard', async ({ page }) => {
    const vu = await monter(page, { scenario: true });
    await page.goto('/workflows?open=wf1');
    await expect(page.getByRole('heading', { name: 'Parcours Noël' })).toBeVisible();
    // Une saisie dans la page (le focus sur un champ) : le lien vers wf2 est ignoré.
    await page.getByTestId('workflow-messages-en-entier').focus();
    // L'adresse change sans rechargement (le routeur de Next relit `pushState`), comme quand le CSM l'ouvre à côté.
    await page.evaluate(() => window.history.pushState(null, '', '/workflows?open=wf2'));
    await page.waitForTimeout(800);
    await expect(page.getByRole('heading', { name: 'Parcours Noël' })).toBeVisible();
    // Retour à la liste : rien ne s'ouvre après coup.
    await page.getByTestId('workflow-retour').click();
    await page.waitForTimeout(800);
    await expect(page.getByRole('heading', { name: 'Parcours Soldes' })).toHaveCount(0);
    expect(vu.publications).toBe(0);
  });

  test('🔴 relecture du lot 6 : sans saisie, `?open=` d’un autre scénario l’ouvre à la place de l’éditeur ouvert', async ({ page }) => {
    const c1 = client('c1', 'Publie le second');
    const publication = outil('o1', 'propose_go_live', { emmener: '/workflows?open=wf2', montrer: 'scenario-publier-wf2', go_live: B });
    await monter(page, { scenario: true, depart: seance([c1], { suite_due: true }), pas: [ok(seance([c1, publication]), false)], delaiPas: 1500 });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/workflows?open=wf1');
    await expect(page.getByRole('heading', { name: 'Parcours Noël' })).toBeVisible();
    await expect(page).toHaveURL(/\/workflows\?open=wf2$/, { timeout: 15_000 });
    await expect(page.getByRole('heading', { name: 'Parcours Soldes' })).toBeVisible();
    await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', 'scenario-publier-wf2');
  });

  test('🔴 retour 6 : un bouton que le CSM n’a pas préparé dans la séance ne lui est jamais transmis', async ({ page }) => {
    const vu = await monter(page, { depart: seance([client('c1', 'Bonjour'), csm('m1', 'Bonjour.')]), misesEnLigne: { [A]: mise(A, 'proposee', 'Essai') } });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto(`/mise-en-ligne?id=${A}`);
    await expect(page.getByTestId('mise-en-ligne-bouton')).toBeEnabled();
    await page.getByTestId('mise-en-ligne-bouton').click();
    await expect(page.getByTestId('mise-en-ligne-faite')).toBeVisible();
    await page.waitForTimeout(1000);
    expect(vu.ouis).toEqual([]);
  });

  test('🔴 retour 1 : un document du poste entre dans la médiathèque depuis le panneau, et le CSM reçoit son adresse', async ({ page }) => {
    const vu = await monter(page, { depart: seance([client('c1', 'Le PDF ?'), csm('m1', 'Ajoutez-le à la médiathèque.')]) });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await expect(page.getByTestId('csm-mediatheque')).toHaveText('Ajouter un document à la médiathèque');
    // Un type que la médiathèque refuse : dit, et rien ne part.
    await page.getByTestId('csm-mediatheque-fichier').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
    await expect(page.getByTestId('csm-note')).toContainText('« notes.txt » : Format non accepté');
    expect(vu.depots).toEqual([]);
    await page.getByTestId('csm-mediatheque-fichier').setInputFiles({ name: 'menu.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 x') });
    await expect.poll(() => vu.depots.length).toBe(1);
    expect(vu.depots[0]!.nom).toBe('menu.pdf');
    expect(vu.depots[0]!.dataUrl.startsWith('data:application/pdf;base64,')).toBe(true);
    await expect.poll(() => vu.messages).toEqual([{
      texte: 'J’ai ajouté « menu.pdf » à la médiathèque, à cette adresse : https://api.e2e.test/m/abc.pdf', ecran: { cle: 'accueil', chemin: '/accueil' },
    }]);
  });

  test('🔴 retour 3 : la publication d’un scénario ouvre son éditeur, « Publier » entouré ; son clic revient au CSM', async ({ page }) => {
    const c1 = client('c1', 'Je le publie');
    const publication = outil('o1', 'propose_go_live', { emmener: '/workflows?open=wf1', montrer: 'scenario-publier-wf1', go_live: B });
    const fil = [c1, publication, csm('m1', `Cliquez « Publier », ou la page du oui : /mise-en-ligne?id=${B}`)];
    const vu = await monter(page, {
      scenario: true,
      depart: seance([c1], { suite_due: true }),
      pas: [ok(seance([c1, publication], { suite_due: true }), true), ok(seance(fil), false)],
      ouis: [ok(seance([...fil, { id: 'q1', role: 'oui', go_live: B, scenario: 'wf1', bouton: 'Publier', etat: 'publie', le: LE }]), false)],
    });
    await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
    await page.goto('/accueil');
    await expect(page).toHaveURL(/\/workflows\?open=wf1$/, { timeout: 15_000 });
    await expect(page.getByTestId('workflow-publier')).toBeVisible();
    await expect(page.getByTestId('csm-cadre')).toHaveAttribute('data-cible', 'scenario-publier-wf1');
    await expect(page.getByTestId('csm-fleche')).toHaveAttribute('data-cible', 'scenario-publier-wf1');
    await page.getByTestId('workflow-publier').click();
    await expect.poll(() => vu.publications).toBe(1);
    await expect.poll(() => vu.ouis).toEqual([{ scenario_id: 'wf1' }]);
    await expect(page.getByTestId('csm-oui-transmis')).toHaveText('Vous avez cliqué « Publier » : c’est fait.');
  });
});
