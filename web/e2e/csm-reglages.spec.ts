import { test, expect, type Page } from './aide/test';
import { mockAccueil } from './support/accueil';
import { CHEMIN_CSM, OBJETS_CSM, TESTID_CSM } from '../lib/partage/cibles-console';

/**
 * L'AGENT IA, LES CONNECTEURS, LES WEBHOOKS SORTANTS, L'ÉQUIPE, LA CHAÎNE ET LE WIDGET RÉGLÉS PAR LE CSM DE LA CONSOLE (parité
 * des deux CSM, lot 11, plan `2026-12-23-parite-agent-connecteurs-equipe.md`) : ce que seul un test de bout en bout voit. Les
 * repères de ces écrans sont sur la bonne ligne ; une saisie pas enregistrée retient l'écran, et elle
 * seule ; un webhook que le CSM essaie s'ouvre sur son journal ; le secret montré une seule fois ne disparaît pas sous lui.
 */
const LE = '2026-12-23T10:00:00.000Z';
const A = '0b0e6f3e-7a55-4c57-9d3b-3a5d5c0f8a11';
const B = '1c1f7a4f-8b66-4d68-8e4c-4b6e6d1a9b22';
const FONCTIONS = ['inbox', 'scenarios', 'statistiques', 'email', 'console', 'assistants', 'agent_meta', 'widget_personnalise', 'groupes', 'chaines'];
const limites = {
  utilisateurs: 5, admins: null, contacts: null, envoisModelesMois: null, automations: null, suppressionsJour: null, adressesWebhook: 5,
  journalWebhooksJours: 30, conservationJours: 90, commissionPct: 10, badge: false, numeroInclus: true,
};
const OFFRE = {
  offre: 'entreprise', fonctions: FONCTIONS, limites, usage: { envoisModelesMois: 0, contacts: 0, automations: 0, membres: 1 },
  grille: { free: { fonctions: [], limites }, pro: { fonctions: FONCTIONS, limites }, entreprise: { fonctions: FONCTIONS, limites } },
  prixPro: { moisCentimes: 4900, anCentimes: 49000 }, suiteDuNumero: null, essai: { jours: 14, possible: false, finLe: null }, sieges: null,
  prixSiege: { moisCentimes: 1500, anCentimes: 15000 }, upgradeUrl: 'https://console.e2e.test/offre',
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

const adresse = (id: string) => ({
  id, url: `https://app.exemple.fr/${id.slice(0, 4)}`, description: '', types: ['message.received'], active: true, creeLe: LE,
  ancienSecretJusqua: null, derniereLivraisonLe: null, enReessai: 0, echecs: 0,
});
const envoi = (id: string) => ({
  id, evenementId: `evt_${id}`, type: 'test', statut: 'livre', tentatives: 1, dernierCode: 200, derniereReponse: 'ok', prochainEssaiLe: null,
  creeLe: LE, livreLe: LE, corps: '{}',
});
const groupe = (id: string, nom: string) => ({ id, nom, regle: 'aucune', conversations: 0, membres: [] });
const MEMBRES = [{ id: 'u1', email: 'alice@e2e.test', name: 'Alice', role: 'agent', disabled: false, pending: false, createdAt: LE, lastLoginAt: null }];
const OUTIL_MCP = {
  id: B, name: 'crm_chercher', nomDistant: 'chercher', title: 'Chercher un dossier', description: 'cherche', nePasUtiliser: '', risk: 'read', annonce: {},
  nonActivable: null, indisponibleLe: null, consommateursActifs: 0, propose: true, params: [],
};
const LIEN = {
  id: A, tenantId: 't-e2e', workflowId: 'wf1', startNodeId: null, token: 'cm-1', phrase: 'Je veux un devis', automationId: 'au1', maxParHeure: null,
  createdAt: LE, texteRempli: 'Je veux un devis', waMeUrl: 'https://wa.me/33100000000?text=x', enabled: true,
};
const WIDGET = {
  id: A, code: 'w8k2p', nom: 'Site', phrase: 'Bonjour', devenir: null, workflowId: null, couleur: '#25D366', position: 'bas_droite', libelle: null,
  avatarUrl: null, badge: false, actif: true, maxParHeure: null, createdAt: LE, updatedAt: LE, adresseScript: 'https://api.exemple.fr/w/w8k2p.js',
  balise: '<script async></script>', waMeUrl: null, scenarioSupprime: false,
};
const BOITE = {
  id: A, label: 'Support', host: 'smtp.exemple.fr', port: 465, secure: true, username: 'support@exemple.fr', fromAddress: 'support@exemple.fr',
  fromName: null, replyTo: null, verifiedAt: LE, createdAt: LE, hasPassword: true,
};

/** La console d'un espace en Entreprise ; `depart` et `pas` : la séance du CSM, `avant` écrit avant chaque pas. */
async function monter(page: Page, o: {
  depart?: Entree[]; pas?: Entree[][]; avant?: (n: number) => void; groupes?: () => unknown[]; envois?: (adresse: string) => unknown[];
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
    const chemin = new URL(req.url()).pathname;
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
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
    if (chemin.endsWith('/evenements/adresses')) {
      if (req.method() === 'POST') return json({ adresse: adresse(A), secret: 'whsec_e2e' }, 201);
      return json({ adresses: [adresse(A), adresse(B)], limite: null, types: ['message.received', 'message.read'], typesParDefaut: ['message.received'], chiffrementPret: true });
    }
    const journal = /\/evenements\/adresses\/([^/]+)\/envois$/.exec(chemin);
    if (journal) return json({ envois: o.envois?.(journal[1]!) ?? [envoi('e1')] });
    if (chemin.endsWith('/nom')) return json({ nom: 'Espace E2E' });
    if (chemin.endsWith('/groupes')) return json({ groupes: o.groupes?.() ?? [groupe(A, 'Ventes'), groupe(B, 'Sinistres')] });
    if (chemin.endsWith('/users')) return json({ users: MEMBRES });
    if (chemin.endsWith('/mcp')) return json({ serveurs: [{ id: A, label: 'Notre CRM', baseUrl: 'https://mcp.exemple.fr', authKind: 'none', authHeaderName: null, status: 'active', lastOkAt: LE, lastError: null }] });
    if (chemin.includes('/mcp/') && chemin.endsWith('/outils')) return json({ outils: [OUTIL_MCP], champs: ['email'], champsContact: ['wa_id'] });
    if (chemin.endsWith('/channels-me/connection')) {
      return json({ connection: { orgId: 'o1', channelId: 'c1', hasApiKey: true, hasSecret: true, verifiedAt: LE }, organisation: { id: 'o1', name: 'Exemple', monthly_messages_count: 0, allowed_message_quota: 1000 }, channels: [{ id: 'c1', name: 'Exemple', messages_count: 1 }], distant: 'ok' });
    }
    if (chemin.endsWith('/channels-me/links/conversations')) return json({ parLien: [], partiel: false });
    if (chemin.endsWith('/channels-me/links')) return json({ links: [LIEN], phone: '33100000000' });
    if (chemin.endsWith('/channels-me/posts')) {
      return json({ posts: [{ id: 'p1', providerPostId: 'x1', linkId: A, createdAt: LE, message: { id: 'x1', text: 'Bonjour', status: 'sent' } }], distant: 'ok' });
    }
    if (chemin.endsWith('/widgets')) return json({ widgets: [WIDGET], limite: null });
    if (chemin.endsWith('/email/accounts')) return json({ accounts: [BOITE] });
    if (chemin.endsWith('/workflows')) return json({ workflows: [{ id: 'wf1', name: 'Devis', nodeCount: 2 }] });
    if (chemin.endsWith('/account-status')) return json({ hasNumber: true, phoneNumberId: 'PN1' });
    if (chemin.endsWith('/settings/agents-peuvent-prendre')) return json({ actif: false });
    if (chemin.endsWith('/unread-count')) return json({ count: 0 });
    if (chemin.endsWith('/me')) return json({ email: 'moi@e2e.test', name: 'Moi', role: 'admin' });
    return json({});
  });
}

/** Ce qu'une saisie de l'écran déclare au CSM : il ne quitte ni ne relit la page tant qu'elle attend. */
const declare = (page: Page) => page.locator('[data-saisie-non-enregistree]');

test.describe('CSM : agent IA, connecteurs, webhooks, équipe, chaîne et widget', () => {
  test('🔴 l’adresse d’un webhook demandée s’ouvre sur SON journal, et chaque « Supprimer » est celui de sa ligne', async ({ page }) => {
    await monter(page);
    await page.goto(CHEMIN_CSM.adresseSortante(B));
    const carte = page.getByTestId(TESTID_CSM.adresseSortante(B));
    await expect(carte.getByTestId('evt-envoi')).toHaveCount(1);
    await expect(page.getByTestId(TESTID_CSM.adresseSortante(A)).getByTestId('evt-envoi')).toHaveCount(0);
    const bouton = OBJETS_CSM.objet_supprimer.cible(`adresse_${B}`);
    await expect(carte.getByTestId(bouton.testid!)).toHaveText('Supprimer');
  });

  test('🔴 une adresse en création : les événements cochés retiennent l’écran, puis le secret, montré une seule fois', async ({ page }) => {
    await monter(page);
    await page.goto(CHEMIN_CSM.adressesSortantes);
    await expect(page.getByTestId('evt-type-message.received')).toBeChecked();
    await expect(declare(page)).toHaveCount(0);
    await page.getByTestId('evt-type-message.read').check();
    await expect(declare(page)).toHaveCount(1);
    // Remis comme il était, plus rien n'est à perdre.
    await page.getByTestId('evt-type-message.read').uncheck();
    await expect(declare(page)).toHaveCount(0);
    await page.getByTestId('evt-type-message.read').check();
    await page.getByTestId('evt-url').fill('https://app.exemple.fr/hook');
    await page.getByTestId('evt-creer').click();
    await expect(page.getByTestId('evt-secret')).toHaveText('whsec_e2e');
    await expect(declare(page)).toHaveCount(1);
    await page.getByRole('button', { name: 'J’ai copié le secret' }).click();
    await expect(declare(page)).toHaveCount(0);
    await expect(page.getByTestId('evt-type-message.read')).not.toBeChecked();
  });

  test('🔴 un groupe : sa ligne et son « Supprimer » ; un membre coché et pas enregistré retient l’écran, annulé, plus rien', async ({ page }) => {
    await monter(page);
    await page.goto(CHEMIN_CSM.equipe);
    const ligne = page.getByTestId(TESTID_CSM.groupe(B));
    await expect(ligne).toContainText('Sinistres');
    await expect(ligne.getByTestId(TESTID_CSM.groupeSupprimer(B))).toHaveText('Supprimer');
    await expect(page.getByTestId(TESTID_CSM.espaceNom)).toBeVisible();
    await ligne.getByTestId('groupe-modifier').click();
    await expect(declare(page)).toHaveCount(0);
    await ligne.getByTestId('groupe-membre-u1').getByRole('switch').check();
    await expect(declare(page)).toHaveCount(1);
    await ligne.getByRole('button', { name: 'Annuler' }).click();
    await expect(declare(page)).toHaveCount(0);
  });

  test('🔴 un serveur MCP et chacun de ses outils ont leur repère ; un risque choisi et pas enregistré retient l’écran', async ({ page }) => {
    await monter(page);
    await page.goto(CHEMIN_CSM.connecteursMcp);
    const serveur = page.getByTestId(TESTID_CSM.serveurMcp(A));
    await expect(serveur.getByTestId(TESTID_CSM.serveurMcpSupprimer(A))).toHaveText('Supprimer');
    await expect(serveur.getByTestId(TESTID_CSM.outilMcp(B))).toContainText('Chercher un dossier');
    await page.getByTestId('mcp-deplier-crm_chercher').click();
    await expect(declare(page)).toHaveCount(0);
    await page.getByTestId('mcp-risque-crm_chercher').selectOption('write');
    await expect(declare(page)).toHaveCount(1);
    await page.getByTestId('mcp-enregistrer-crm_chercher').click();
    await expect(page.getByTestId('mcp-reglage-ok-crm_chercher')).toBeVisible();
    await expect(declare(page)).toHaveCount(0);
  });

  test('🔴 la chaîne : la publication qui porte le lien, et la liste des liens ; un lien choisi pour une publication retient l’écran', async ({ page }) => {
    await monter(page);
    await page.goto(CHEMIN_CSM.chaine);
    await expect(page.getByTestId(TESTID_CSM.chaineLien(A))).toContainText('Je veux un devis');
    const liens = page.getByTestId(TESTID_CSM.chaineLiens);
    await expect(declare(page)).toHaveCount(0);
    await liens.selectOption(A);
    await expect(declare(page)).toHaveCount(1);
    await liens.selectOption('');
    await expect(declare(page)).toHaveCount(0);
  });

  test('🔴 un widget et une boîte d’envoi : leur ligne, leur « Supprimer » ; un widget retouché retient l’écran', async ({ page }) => {
    await monter(page);
    await page.goto(CHEMIN_CSM.widgets);
    const carte = page.getByTestId(TESTID_CSM.widgetCarte('w8k2p'));
    await expect(carte.getByTestId(TESTID_CSM.widgetSupprimer(A))).toHaveAttribute('aria-label', 'Supprimer');
    await carte.getByRole('button', { name: 'Modifier' }).click();
    await expect(declare(page)).toHaveCount(0);
    await page.getByTestId('widget-devenir-mba').check();
    await expect(declare(page)).toHaveCount(1);
    await page.goto(CHEMIN_CSM.boitesEmail);
    const boite = page.getByTestId(TESTID_CSM.boiteEmail(A));
    await expect(boite).toContainText('Vérifiée');
    await expect(boite.getByTestId(TESTID_CSM.boiteEmailSupprimer(A))).toHaveText('Supprimer');
  });

  test('🔴 l’Accueil : l’interrupteur de la chaîne est celui que le CSM entoure pour la débrancher', async ({ page }) => {
    const connection = { orgId: 'o1', channelId: 'c1', hasApiKey: true, hasSecret: true, verifiedAt: null };
    await mockAccueil(page, { canaux: { gestes: [], chaine: { connection, organisation: null, channels: [{ id: 'c1', name: 'Exemple' }], distant: 'ok' }, posts: [] } });
    const cible = OBJETS_CSM.integration_debrancher.cible('chaine');
    await expect(page.getByTestId('canal-chaine-etat')).toContainText('Branchée');
    await page.getByTestId(cible.testid!).click();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Débrancher', exact: true })).toBeVisible();
  });

  test('🔴 le CSM crée un groupe puis essaie un webhook : la ligne neuve s’entoure, puis l’adresse, son journal ouvert et relu', async ({ page }) => {
    const groupes: unknown[] = [];
    const envois: unknown[] = [];
    const c1 = client('c1', 'Un groupe Sinistres, puis un essai de mon webhook');
    const un = outil('o1', 'create_group', CHEMIN_CSM.equipe, TESTID_CSM.groupe(A));
    const deux = outil('o2', 'send_test_event', CHEMIN_CSM.adresseSortante(B), TESTID_CSM.adresseSortante(B));
    const trois = outil('o3', 'replay_webhook_delivery', CHEMIN_CSM.adresseSortante(B), TESTID_CSM.adresseSortante(B));
    await monter(page, {
      depart: [c1],
      pas: [[c1, un], [c1, un, deux], [c1, un, deux, trois], [c1, un, deux, trois, csm('m1', 'C’est fait.')]],
      avant: (n) => {
        if (n === 1) groupes.push(groupe(A, 'Sinistres'));
        if (n === 2) envois.push(envoi('e1'));
        if (n === 3) envois.push(envoi('e2'));
      },
      groupes: () => groupes,
      envois: (a) => (a === B ? envois : []),
    });
    await page.goto(CHEMIN_CSM.equipe);
    const cadre = page.getByTestId('csm-cadre');
    // La page y était déjà : elle se relit, et montre le groupe que le CSM vient de créer.
    await expect(page.getByTestId(TESTID_CSM.groupe(A))).toContainText('Sinistres', { timeout: 15_000 });
    await expect(cadre).toHaveAttribute('data-cible', TESTID_CSM.groupe(A));
    await expect(page).toHaveURL(/\/developers\/evenements\?adresse=/, { timeout: 15_000 });
    await expect(cadre).toHaveAttribute('data-cible', TESTID_CSM.adresseSortante(B));
    // Le rejeu arrive à la même adresse : le journal se relit, sans se refermer.
    await expect(page.getByTestId(TESTID_CSM.adresseSortante(B)).getByTestId('evt-envoi')).toHaveCount(2, { timeout: 15_000 });
    await expect(page.getByTestId('csm-message-csm')).toContainText('C’est fait', { timeout: 15_000 });
  });

  test('🔴 un groupe en cours de composition : le CSM en règle un autre, la page ne se recharge pas par-dessus', async ({ page }) => {
    const c1 = client('c1', 'Bonjour');
    const c2 = client('c2', 'Renommez le groupe Ventes');
    const fait = outil('o1', 'update_group', CHEMIN_CSM.equipe, TESTID_CSM.groupe(A));
    await monter(page, { depart: [c1], auMessage: [c1, c2], pas: [[c1, c2, fait], [c1, c2, fait, csm('m1', 'C’est fait.')]] });
    await page.goto(CHEMIN_CSM.equipe);
    const ligne = page.getByTestId(TESTID_CSM.groupe(B));
    await ligne.getByTestId('groupe-modifier').click();
    await ligne.getByTestId('groupe-regle-tour_de_role').check();
    await page.getByTestId('csm-saisie').fill('Renommez le groupe Ventes');
    await page.getByTestId('csm-envoyer').click();
    await expect(page.getByTestId('csm-message-csm')).toContainText('C’est fait', { timeout: 15_000 });
    await expect(page.getByTestId('csm-a-recharger')).toBeVisible();
    await expect(ligne.getByTestId('groupe-regle-tour_de_role')).toBeChecked();
  });
});
