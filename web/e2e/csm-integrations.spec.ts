import { test, expect, type Page } from './aide/test';
import { reponseDuBuilder } from './aide/routes-builder';
import { mockAccueil } from './support/accueil';
import { CHEMIN_CSM, OBJETS_CSM, TESTID_CSM } from '../lib/partage/cibles-console';

/**
 * HUBSPOT, SHOPIFY ET WOOCOMMERCE RÉGLÉS PAR LE CSM DE LA CONSOLE (parité des deux CSM, lot 10, plan
 * `2026-12-23-parite-integrations.md`) : ce que seul un test de bout en bout voit. Chaque repère de la table est à l'écran que
 * l'écriture ouvre, volet déplié, sur la bonne ligne ; une saisie pas enregistrée retient l'écran, et elle seule ; une
 * automation que le CSM allume se relit et s'entoure ; le bouton qui débranche est exactement celui que le CSM nomme.
 */
const LE = '2026-12-23T10:00:00.000Z';
const FONCTIONS = ['inbox', 'scenarios', 'statistiques', 'email', 'console', 'assistants', 'agent_meta', 'crm'];
const limites = {
  utilisateurs: 3, admins: null, contacts: null, envoisModelesMois: null, automations: null, suppressionsJour: null, adressesWebhook: 5,
  journalWebhooksJours: 30, conservationJours: 90, commissionPct: 10, badge: false, numeroInclus: true,
};
const OFFRE = {
  offre: 'entreprise', fonctions: FONCTIONS, limites, usage: { envoisModelesMois: 0, contacts: 0, automations: 0, membres: 1 },
  grille: { free: { fonctions: [], limites }, pro: { fonctions: FONCTIONS, limites }, entreprise: { fonctions: FONCTIONS, limites } },
  upgradeUrl: 'https://console.e2e.test/offre',
};
type Entree = Record<string, unknown>;
const client = (id: string, texte: string): Entree => ({ id, role: 'client', texte, le: LE });
const csm = (id: string, texte: string): Entree => ({ id, role: 'csm', texte, le: LE });
const outil = (id: string, nom: string, emmener: string, montrer: string): Entree =>
  ({ id, role: 'outil', outil: nom, etat: 'fait', erreur: false, ecran: emmener, emmener, montrer, le: LE });
const seance = (fil: Entree[], suite = false) => ({
  id: 's1', fil, fiche: null, en_cours: false, suite_due: suite, accord: null,
  budget: { offert_restant_eur: 10, sur_credit: false }, prochain_outil: null, ouverte: true,
});

const REGLAGES = {
  mbaEnabled: false, timezone: 'Europe/Paris', businessHours: {}, campaignsPaused: false, autoRetryEnabled: false, controlHandbackSeconds: null,
  hubspotActif: true, hubspotPortalConnecte: true, hubspotAnalyse: true, hubspotPassage: true, hubspotInjoignable: true, hubspotReponse: true,
  hubspotModeles: false, hubspotWorkflows: true, hubspotAutomations: true, hubspotStop: true, hubspotListsEnabled: false,
  hubspotChoixValideLe: '2026-12-01T10:00:00.000Z',
};
const COMPTE = { hasNumber: true, phoneNumberId: 'PN1', hubspotPortal: { connected: true, hubDomain: 'exemple.hubspot.com', listsScopeGranted: true, routingMode: 'mm_routing' } };
const CHAMPS = {
  proprietes: { contact: [{ nom: 'ville', libelle: 'Ville', type: 'string' }, { nom: 'metier', libelle: 'Métier', type: 'string' }], deal: [] },
  calcules: [], choisis: [{ objet: 'contact', propriete: 'ville', libelle: 'Ville' }],
};
const INBOX = { boite: 'b1', ligne: '+33 1 00 00 00 00', boites: [{ id: 'b1', nom: 'Ventes', type: null }, { id: 'b2', nom: 'Support', type: null }], affectation: true, raison: null };
const LIGNE = '0b0e6f3e-7a55-4c57-9d3b-3a5d5c0f8a11';
const automation = (id: string, actif: boolean) => ({
  id, workflowId: `wf-${id}`, famille: 'workflow', actif, scenario: 'Relance devis', modele: 'relance', langue: 'fr', etatChezMeta: 'APPROVED', blocs: 1,
  versionProgrammee: false, config: {},
});
const APERCU = { corps: 'Bonjour {{1}}, merci.', pied: null, exemples: ['Camille'], enValidation: false };
const message = (evenement: string, actif: boolean) => ({
  evenement, actif, workflowId: `wf-${evenement}`, scenario: evenement, modele: `m_${evenement}`, langue: 'fr', etatChezMeta: 'APPROVED', blocs: 1,
  versionProgrammee: false, apercu: APERCU,
});
const ATTESTEE = { coche: true, le: LE, email: 'moi@e2e.test', texte: 'J’atteste…' };
const shopify = (actif: boolean) => ({
  boutique: { domaine: 'ma-boutique.myshopify.com', nom: 'Ma Boutique', etat: 'connectee', dernierEvenementLe: null, delaiPanierMinutes: 60, origine: 'console', pauseLe: null },
  compteurs: {}, paniers: { relances: {}, fermesATemps: 0, enAttente: 0 }, pageApps: null, lignes: [message('order_paid', actif)], attestation: ATTESTEE,
});
const WOO = {
  branchable: true, demande: null, attestation: { ...ATTESTEE, adresse: 'https://boutique.exemple.fr' },
  boutique: { adresse: 'https://boutique.exemple.fr', nom: 'Boutique', etat: 'connectee', brancheeLe: LE, webhooksOk: true },
  lignes: [message('commande_payee', false), message('commande_expediee', false)],
};
const KLAVIYO = {
  branchee: true, etat: 'branchee', brancheeLe: LE, attestation: { texte: 'J’atteste…', email: 'moi@e2e.test', le: LE }, texteAttestation: { fr: 'J’atteste…', en: 'I attest…' },
  synchro: { synchroLe: null, enCours: false, refus: null, profilsLus: 0, fichesCreees: 0 }, segments: [], segmentsMax: 20,
};

/** La console d'un espace qui a tout branché ; `depart` et `pas` : la séance du CSM, `avant` écrit avant chaque pas. */
async function monter(page: Page, o: {
  reglages?: Record<string, unknown>; depart?: Entree[]; pas?: Entree[][]; avant?: (n: number) => void;
  /** Lus à chaque requête : le CSM les change entre deux pas. */
  etats?: { shopify?: () => unknown; klaviyo?: () => unknown; lignes?: () => unknown[]; reglages?: () => Record<string, unknown> };
  /** Le fil après le message de la personne : les pas ne sont dus qu'ensuite. Absent, ils le sont dès l'ouverture. */
  auMessage?: Entree[];
} = {}): Promise<void> {
  let joues = 0;
  let fil = o.depart ?? [];
  let du = o.auMessage === undefined;
  const pas = [...(o.pas ?? [])];
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), { token: 'e2e-token', email: 'moi@e2e.test', role: 'admin', tenantId: 't-e2e' });
  if (o.depart) await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = req.url().split('?')[0]!;
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin.includes('/csm/seance')) {
      if (chemin.endsWith('/pas')) {
        joues += 1;
        o.avant?.(joues);
        fil = pas.shift() ?? fil;
        return json({ seance: seance(fil, pas.length > 0), suite: pas.length > 0 });
      }
      if (chemin.endsWith('/message')) { fil = o.auMessage ?? fil; du = true; }
      return json({ seance: seance(fil, du && pas.length > 0) });
    }
    if (chemin.endsWith('/offre')) return json(OFFRE);
    if (chemin.endsWith('/hubspot/lignes')) return json({ connecte: true, lignes: o.etats?.lignes?.() ?? [automation(LIGNE, false)] });
    if (chemin.endsWith('/hubspot/champs')) return json(CHAMPS);
    if (chemin.endsWith('/hubspot/inbox')) return json(INBOX);
    if (chemin.endsWith('/hubspot/deal-stages')) return json({ connected: true, pipelines: [] });
    if (chemin.endsWith('/integrations/shopify')) return json(o.etats?.shopify?.() ?? shopify(false));
    if (chemin.endsWith('/integrations/woocommerce')) return json(WOO);
    if (chemin.endsWith('/integrations/klaviyo')) return json(o.etats?.klaviyo?.() ?? KLAVIYO);
    if (chemin.endsWith('/integrations/batch')) return json({ branche: false });
    if (chemin.endsWith('/settings/agents-peuvent-prendre')) return json({ actif: false });
    if (chemin.endsWith('/settings')) return json({ ...REGLAGES, ...o.reglages, ...o.etats?.reglages?.() });
    if (chemin.endsWith('/account-status')) return json(COMPTE);
    if (chemin.endsWith('/user-fields')) return json({ fields: [] });
    if (chemin.endsWith('/automations')) return json({ automations: [] });
    if (chemin.endsWith('/unread-count')) return json({ count: 0 });
    if (chemin.endsWith('/me')) return json({ email: 'moi@e2e.test', name: 'Moi', role: 'admin' });
    const duBuilder = req.method() === 'GET' ? reponseDuBuilder(chemin) : undefined;
    return json(duBuilder ?? {});
  });
}

/** Ce qu'une saisie de l'écran déclare au CSM : il ne quitte ni ne relit la page tant qu'elle attend. */
const declare = (page: Page) => page.locator('[data-saisie-non-enregistree]');

test.describe('CSM : HubSpot, Shopify et WooCommerce', () => {
  test('🔴 la carte HubSpot s’ouvre dépliée : chaque fonction, leur liste, les champs choisis et l’Inbox portent leur repère', async ({ page }) => {
    await monter(page);
    await page.goto(CHEMIN_CSM.integration('hubspot'));
    const liste = page.getByTestId(TESTID_CSM.hubspotFonctions);
    await expect(liste).toBeVisible();
    for (const f of ['analyse', 'passage', 'injoignable', 'reponse', 'modeles', 'workflows', 'automations', 'stop', 'listes', 'taches'] as const) {
      await expect(liste.getByTestId(TESTID_CSM.hubspotFonction(f)), f).toBeVisible();
    }
    await expect(page.getByTestId(TESTID_CSM.hubspotChamps)).toContainText('Ville');
    await expect(page.getByTestId(TESTID_CSM.hubspotInbox)).toBeVisible();
  });

  test('🔴 les automations : la ligne de chacune, l’attestation de chaque boutique, et le « Supprimer » de la ligne HubSpot', async ({ page }) => {
    await monter(page);
    await page.goto(CHEMIN_CSM.automationsHubspot);
    await expect(page.getByTestId(TESTID_CSM.hubspotAutomation(LIGNE)).getByTestId(TESTID_CSM.hubspotAutomationSupprimer(LIGNE))).toHaveText('Supprimer');
    await page.goto(CHEMIN_CSM.automationsShopify);
    await expect(page.getByTestId(TESTID_CSM.shopifyAutomation('order_paid'))).toBeVisible();
    await expect(page.getByTestId(TESTID_CSM.shopifyAutomation('checkout_abandoned'))).toBeVisible();
    await expect(page.getByTestId(TESTID_CSM.shopifyAttestation)).toBeVisible();
    await page.goto(CHEMIN_CSM.automationsWoocommerce);
    await expect(page.getByTestId(TESTID_CSM.wooAutomation('commande_payee'))).toBeVisible();
    await expect(page.getByTestId(TESTID_CSM.wooAutomation('commande_expediee'))).toBeVisible();
    await expect(page.getByTestId(TESTID_CSM.wooAttestation)).toBeVisible();
  });

  for (const outilBranche of ['shopify', 'woocommerce', 'klaviyo'] as const) {
    test(`🔴 débrancher ${outilBranche} : le volet s’ouvre, le bouton porte le mot que le CSM dit`, async ({ page }) => {
      await monter(page);
      const cible = OBJETS_CSM.integration_debrancher.cible(outilBranche);
      await page.goto(cible.chemin);
      await expect(page.getByTestId(cible.testid!)).toBeVisible();
      await expect(page.getByTestId(cible.testid!)).toHaveText('Débrancher');
    });
  }

  test('🔴 l’Accueil : la synchro nomme SON numéro, et l’interrupteur ouvre la fenêtre qui porte « Déconnexion complète »', async ({ page }) => {
    await mockAccueil(page, {
      account: { hubspotConnected: true, hubspotPortal: { connected: true, hubDomain: 'exemple.hubspot.com', listsScopeGranted: true } },
      settings: { controlHandbackSeconds: null, mbaEnabled: false, hubspotListsEnabled: false, campaignsPaused: false, autoRetryEnabled: false, hubspotActif: true },
    });
    const synchro = page.getByTestId(TESTID_CSM.hubspotSynchro('PN1'));
    await expect(synchro).toBeVisible();
    await expect(page.getByTestId(TESTID_CSM.hubspotSynchro('PN2'))).toHaveCount(0);
    const cible = OBJETS_CSM.integration_debrancher.cible('hubspot');
    expect(cible.chemin).toBe(CHEMIN_CSM.accueil);
    await synchro.getByTestId(cible.testid!).getByRole('button').click();
    await expect(page.getByTestId('hubspot-disconnect-dialog')).toContainText('Déconnexion complète');
  });

  test('🔴 synchro en pause : le repère est sur « Déconnexion complète », jamais sur l’interrupteur, qui la relancerait', async ({ page }) => {
    await mockAccueil(page, {
      account: { hubspotConnected: false, hubspotPausedAt: LE, hubspotPortal: { connected: true, hubDomain: 'exemple.hubspot.com', listsScopeGranted: true } },
      settings: { controlHandbackSeconds: null, mbaEnabled: false, hubspotListsEnabled: false, campaignsPaused: false, autoRetryEnabled: false, hubspotActif: true },
    });
    const repere = page.getByTestId(TESTID_CSM.hubspotDeconnecter);
    await expect(repere).toHaveCount(1);
    await expect(repere).toHaveText('Déconnexion complète');
    await repere.getByRole('button').click();
    const fenetre = page.getByTestId('hubspot-disconnect-dialog');
    await expect(fenetre).toContainText('Déconnecter HubSpot');
    await expect(fenetre.getByTestId('hubspot-disconnect-btn')).toBeVisible();
    await expect(fenetre.getByTestId('hubspot-pause-btn')).toHaveCount(0);
    await expect(page.getByTestId('hubspot-sync-state')).toContainText('en pause');
  });

  test('🔴 sans numéro, « Déconnexion complète » est sur la carte, et porte le même repère', async ({ page }) => {
    await mockAccueil(page, {
      account: { hasNumber: false, phoneNumberId: null, number: null, hubspotPortal: { connected: true, hubDomain: 'exemple.hubspot.com', listsScopeGranted: true } },
      settings: { controlHandbackSeconds: null, mbaEnabled: false, hubspotListsEnabled: false, campaignsPaused: false, autoRetryEnabled: false, hubspotActif: true },
    });
    await expect(page.getByTestId(TESTID_CSM.hubspotDeconnecter)).toHaveCount(1);
    await expect(page.getByTestId(TESTID_CSM.hubspotDeconnecter)).toHaveText('Déconnexion complète');
  });

  test('🔴 un champ HubSpot coché et pas enregistré retient l’écran ; recoché comme avant, plus rien', async ({ page }) => {
    await monter(page);
    await page.goto(CHEMIN_CSM.integration('hubspot'));
    const retirer = page.getByTestId(TESTID_CSM.hubspotChamps).getByRole('button', { name: 'Retirer Ville' });
    await expect(retirer).toBeVisible();
    await expect(declare(page)).toHaveCount(0);
    await retirer.click();
    await expect(declare(page)).toHaveCount(1);
    await page.getByTestId('integration-hubspot-champ-contact:ville').click();
    await expect(declare(page)).toHaveCount(0);
  });

  test('🔴 l’étape de choix de HubSpot retient l’écran dès qu’on y touche, et une fonction réglée ensuite, jamais', async ({ page }) => {
    await monter(page, { reglages: { hubspotChoixValideLe: null } });
    await page.goto(CHEMIN_CSM.integration('hubspot'));
    await expect(page.getByTestId('integration-hubspot-etape-choix')).toBeVisible();
    await expect(declare(page)).toHaveCount(0);
    await page.getByTestId('integration-hubspot-passage-toggle').click();
    await expect(declare(page)).toHaveCount(1);
  });

  test('🔴 le choix HubSpot validé ailleurs pendant qu’on y touchait : l’écran se relit et ne retient plus rien', async ({ page }) => {
    let valide: string | null = null;
    await monter(page, { etats: { reglages: () => ({ hubspotChoixValideLe: valide }) } });
    await page.goto(CHEMIN_CSM.integration('hubspot'));
    await page.getByTestId('integration-hubspot-passage-toggle').click();
    await expect(declare(page)).toHaveCount(1);
    valide = LE;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByTestId('integration-hubspot-etape-choix')).toHaveCount(0);
    await expect(declare(page)).toHaveCount(0);
  });

  test('🔴 une boîte de l’Inbox HubSpot choisie et pas enregistrée retient l’écran ; revenue à la sienne, plus rien', async ({ page }) => {
    await monter(page);
    await page.goto(CHEMIN_CSM.integration('hubspot'));
    const choix = page.getByTestId(TESTID_CSM.hubspotInbox).getByRole('combobox');
    await expect(choix).toHaveValue('b1');
    await expect(declare(page)).toHaveCount(0);
    await choix.selectOption('b2');
    await expect(declare(page)).toHaveCount(1);
    await choix.selectOption('b1');
    await expect(declare(page)).toHaveCount(0);
  });

  test('🔴 le formulaire d’une automation HubSpot ouvert retient l’écran ; refermé, plus rien', async ({ page }) => {
    await monter(page);
    await page.goto(CHEMIN_CSM.automationsHubspot);
    await expect(page.getByTestId(TESTID_CSM.hubspotAutomation(LIGNE))).toBeVisible();
    await expect(declare(page)).toHaveCount(0);
    await page.getByTestId('automations-hubspot-ajouter-workflow').click();
    await expect(declare(page)).toHaveCount(1);
    await page.getByTestId('automations-hubspot-ajout-workflow').getByRole('button', { name: 'Annuler' }).click();
    await expect(declare(page)).toHaveCount(0);
  });

  test('🔴 le CSM allume la confirmation de commande puis crée une automation HubSpot : l’écran s’ouvre, se relit, la ligne est entourée', async ({ page }) => {
    let allumee = false;
    const lignes: unknown[] = [];
    const c1 = client('c1', 'Allumez ma confirmation de commande');
    const un = outil('o1', 'set_shopify_message', CHEMIN_CSM.automationsShopify, TESTID_CSM.shopifyAutomation('order_paid'));
    const deux = outil('o2', 'create_hubspot_line', CHEMIN_CSM.automationsHubspot, TESTID_CSM.hubspotAutomation(LIGNE));
    const trois = outil('o3', 'set_hubspot_line', CHEMIN_CSM.automationsHubspot, TESTID_CSM.hubspotAutomation(LIGNE));
    await monter(page, {
      depart: [c1],
      pas: [[c1, un], [c1, un, deux], [c1, un, deux, trois], [c1, un, deux, trois, csm('m1', 'C’est réglé.')]],
      avant: (n) => {
        if (n === 1) allumee = true;
        if (n === 2) lignes.push(automation(LIGNE, false));
        if (n === 3) lignes.splice(0, 1, automation(LIGNE, true));
      },
      etats: { shopify: () => shopify(allumee), lignes: () => lignes },
    });
    await page.goto(CHEMIN_CSM.automationsShopify);
    const cadre = page.getByTestId('csm-cadre');
    // La page y était déjà : elle se relit, la ligne dit l'état que le CSM vient de poser.
    await expect(page.getByTestId(TESTID_CSM.shopifyAutomation('order_paid')).getByRole('button', { pressed: true })).toBeVisible({ timeout: 15_000 });
    await expect(cadre).toHaveAttribute('data-cible', TESTID_CSM.shopifyAutomation('order_paid'));
    await expect(page).toHaveURL(/\/automations\/hubspot$/, { timeout: 15_000 });
    await expect(cadre).toHaveAttribute('data-cible', TESTID_CSM.hubspotAutomation(LIGNE));
    // Allumée au pas suivant, à la même adresse : la ligne se relit.
    await expect(page.getByTestId(`automations-hubspot-interrupteur-${LIGNE}`)).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
    await expect(page.getByTestId('csm-message-csm')).toContainText('C’est réglé', { timeout: 15_000 });
    const l = page.getByTestId(TESTID_CSM.hubspotAutomation(LIGNE));
    await expect.poll(async () => {
      const [c, b] = [await cadre.boundingBox(), await l.boundingBox()];
      return c !== null && b !== null && c.y <= b.y && c.y + c.height >= b.y + b.height && c.height < b.height + 60;
    }).toBe(true);
  });

  // Essai 435 : la carte s'ouvrait, et la flèche visait l'entrée « Intégrations » du menu, l'écran où l'on était déjà.
  for (const branchee of [false, true]) {
    test(`🔴 la carte Klaviyo ouverte par le CSM, ${branchee ? 'déjà branchée : la carte' : 'pas encore branchée : l’encadré à remplir'} est entourée, jamais le menu`, async ({ page }) => {
      const c1 = client('c1', 'Je veux brancher Klaviyo');
      const un = outil('o1', 'emmener', '/integrations#integration-klaviyo', 'volet-klaviyo');
      const m1 = csm('m1', 'Je viens d’ouvrir [la carte Klaviyo](objet:ecran:integrations). Collez-y votre clé.');
      await monter(page, {
        depart: [c1], pas: [[c1, un], [c1, un, m1]],
        etats: { klaviyo: () => (branchee ? KLAVIYO : { ...KLAVIYO, branchee: false, etat: 'absente', brancheeLe: null, attestation: null }) },
      });
      // D'un autre écran, ou de la page elle-même : seule son ancre change alors, sans rechargement.
      await page.goto(branchee ? '/integrations' : CHEMIN_CSM.automationsShopify);
      await expect(page).toHaveURL(/\/integrations#integration-klaviyo$/, { timeout: 15_000 });
      await expect(page.getByTestId('csm-message-csm')).toContainText('la carte Klaviyo', { timeout: 15_000 });
      const vise = page.getByTestId(branchee ? 'volet-klaviyo' : TESTID_CSM.klaviyoBrancher);
      await expect(vise).toBeVisible();
      const cadre = page.getByTestId('csm-cadre');
      await expect.poll(async () => {
        const [c, b] = [await cadre.boundingBox(), await vise.boundingBox()];
        return c !== null && b !== null && Math.abs(c.y - b.y) < 2 && Math.abs(c.height - b.height) < 2 && Math.abs(c.width - b.width) < 2;
      }).toBe(true);
      await expect(page.getByTestId('csm-fleche')).toHaveAttribute('data-cible', 'volet-klaviyo');
      if (branchee) return;
      // Un clic ailleurs dans la carte ne sert pas le cadre ; dans l'encadré à remplir, si.
      await page.getByTestId('volet-klaviyo').getByText(/Vos segments Klaviyo deviennent/).click();
      await expect(cadre).toBeVisible();
      await vise.getByRole('textbox').click();
      await expect(cadre).toHaveCount(0);
    });
  }

  test('🔴 un champ HubSpot en attente : le CSM règle une fonction de la même carte, la page ne se recharge pas par-dessus', async ({ page }) => {
    const c1 = client('c1', 'Bonjour');
    const c2 = client('c2', 'Allumez les listes');
    const fait = outil('o1', 'set_hubspot_features', CHEMIN_CSM.integration('hubspot'), TESTID_CSM.hubspotFonction('listes'));
    await monter(page, { depart: [c1], auMessage: [c1, c2], pas: [[c1, c2, fait], [c1, c2, fait, csm('m1', 'C’est fait.')]] });
    await page.goto(CHEMIN_CSM.integration('hubspot'));
    await page.getByTestId(TESTID_CSM.hubspotChamps).getByRole('button', { name: 'Retirer Ville' }).click();
    await expect(page.getByTestId(TESTID_CSM.hubspotChamps)).toContainText('Aucun champ choisi');
    await page.getByTestId('csm-saisie').fill('Allumez les listes');
    await page.getByTestId('csm-envoyer').click();
    await expect(page.getByTestId('csm-message-csm')).toContainText('C’est fait', { timeout: 15_000 });
    await expect(page.getByTestId('csm-a-recharger')).toBeVisible();
    await expect(page.getByTestId(TESTID_CSM.hubspotChamps)).toContainText('Aucun champ choisi');
  });
});
