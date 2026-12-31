import { test, expect, type Page } from './aide/test';
import { reponseDuBuilder } from './aide/routes-builder';
import { repondre } from './aide/confirmation';

/**
 * L'AGENT IA CRÉÉ SUR PLACE, DEPUIS SCÉNARIO > AUTOMATION > SHOPIFY (Julien, 2026-12-31, plan
 * `docs/superpowers/plans/2026-12-31-shopify-agent-ia-sur-place.md`, lot 2) : « Créer un agent IA » ouvre le dialogue
 * « Simple » d'Agent IA dans l'accordéon de la relance avec agent, au lieu de quitter la page ; à la fin, la ligne est
 * préparée ÉTEINTE avec son scénario, montré sous le dialogue. Rien ne s'allume sans l'interrupteur.
 *
 * L'API est simulée : on regarde ce que l'écran MONTRE et ce qu'il ENVOIE. Le serveur tient sa moitié dans
 * `tests/shopify-ligne-agent.test.ts` ; le dialogue lui-même, dans `agents-simple.spec.ts`.
 */
const PAGE = '/automations/shopify';
const LIGNE_AGENT = 'checkout_abandoned_agent';
const BOUTIQUE = {
  domaine: 'ma-boutique.myshopify.com', nom: 'Ma Boutique', etat: 'connectee', dernierEvenementLe: null,
  delaiPanierMinutes: 60, origine: 'claude_code', pauseLe: null,
};
const ATTESTEE = { coche: true, le: '2026-11-20T09:00:00.000Z', email: 'moi@e2e.test', texte: 'J’atteste…' };
const ligne = (evenement: string, o: Record<string, unknown> = {}) => ({
  evenement, actif: false, workflowId: `wf-${evenement}`, scenario: evenement, modele: `m_${evenement}`, langue: 'fr',
  etatChezMeta: 'APPROVED', blocs: 1, versionProgrammee: false, apercu: null, agent: null, avertissements: [], ...o,
});
const CREE = { id: 'ag-neuf', label: 'Conseiller boutique', status: 'active', sorties: [], modele: 'm' };
const ANCIEN = { id: 'ag-ancien', label: 'Vendeur', status: 'active', sorties: [], modele: 'm' };
const FICHE = {
  id: 'ag-neuf', label: 'Conseiller boutique', status: 'draft', mentionIa: 'Vous échangez avec un assistant automatique.',
  modele: 'm', maxTours: 8, maxAppelsOutils: 12, budgetMicroEur: 30000, inactiviteMinutes: 30, contactInconnu: 'lecture_seule',
  transfertMode: null, contenu: { nom: '', objectif: '', ton: '', personnalite: '', reglesTransfert: '', sorties: [] }, ficheVersion: 1,
};

interface Trace { lignes: Array<{ evenement: string; corps: unknown }>; creations: unknown[]; terminer: unknown[]; repondeurs: unknown[] }
/** « Qui répond au client », tel que `GET /repondeur` le rend à une API qui connaît la plage. */
const REPONDEUR = {
  mode: 'equipe', modeEffectif: 'equipe', agentId: null, workflowId: null, adresseId: null, delaiS: 86400, agentPlage: 'toujours',
  mbaAllume: false, mbaConfigurable: true, modeleDisponible: true,
  agentsActifs: [{ id: ANCIEN.id, label: ANCIEN.label }], scenariosPublies: [{ id: 'wf-1', name: 'Bienvenue' }], adressesActives: [],
};

async function monter(page: Page, o: {
  lignes?: Array<Record<string, unknown>>; agents?: Array<Record<string, unknown>>; refusPreparation?: boolean;
  /** « Qui répond au client » : absent, la route rend `{}` (la cinquième ligne ne s'affiche pas). Le mock le fait vivre. */
  repondeur?: Record<string, unknown>;
} = {}): Promise<Trace> {
  const trace: Trace = { lignes: [], creations: [], terminer: [], repondeurs: [] };
  const repondeur = o.repondeur ? { ...o.repondeur } : null;
  let lignes = o.lignes ?? [];
  let agents = o.agents ?? [];
  let imports = 0;
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), { token: 'e2e-token', email: 'moi@e2e.test', role: 'admin', tenantId: 't-e2e' });
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = req.url().split('?')[0]!;
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    // Le dialogue « Simple » : la création, la connaissance, la fin qui active.
    if (req.method() === 'POST' && chemin.endsWith('/agents/simple')) {
      trace.creations.push(req.postDataJSON());
      return json({ agent: FICHE, boutique: { plateforme: 'shopify', adresse: 'https://ma-boutique.example' } }, 201);
    }
    if (req.method() === 'POST' && chemin.endsWith('/knowledge/apercu')) {
      return json({ url: 'https://ma-boutique.example/', portee: 'site', plafondAtteint: false, pages: [{ url: 'https://ma-boutique.example/', fiches: 3, caracteres: 900 }], ecartees: [] });
    }
    if (req.method() === 'POST' && chemin.endsWith('/knowledge/import')) {
      imports++;
      return json({ url: 'https://ma-boutique.example/', retirees: 0, ecrites: 3, plafond: 200 });
    }
    if (chemin.endsWith('/agents/ag-neuf/knowledge')) {
      return json({ fiches: imports === 0 ? [] : [{ id: 'f1', titre: 'Livraison', corps: 'c', source: { type: 'page', url: 'https://ma-boutique.example/' }, sourceUrl: null, derniereLectureAt: null, updatedAt: '2026-12-31T00:00:00Z' }] });
    }
    if (req.method() === 'POST' && chemin.endsWith('/agents/ag-neuf/simple/terminer')) {
      trace.terminer.push(req.postDataJSON());
      // Le serveur : l'agent est désormais actif, la liste des agents le rend.
      agents = [...agents, CREE];
      if (repondeur) repondeur.agentsActifs = [...(repondeur.agentsActifs as unknown[]), { id: CREE.id, label: CREE.label }];
      return json({ agent: { ...FICHE, status: 'active' } });
    }
    // « Qui répond au client » : le réglage que la cinquième ligne lit et écrit, tenu comme le serveur le tient.
    if (repondeur && chemin.endsWith('/repondeur')) {
      if (req.method() === 'PUT') {
        const b = req.postDataJSON() as Record<string, unknown>;
        trace.repondeurs.push(b);
        repondeur.mode = b.mode;
        repondeur.modeEffectif = b.mode;
        repondeur.agentId = b.mode === 'agent' ? b.agentId : null;
        if ('agentPlage' in repondeur) repondeur.agentPlage = b.mode === 'agent' ? (b.plage ?? repondeur.agentPlage) : 'toujours';
        return json({ mode: b.mode });
      }
      return json(repondeur);
    }
    // Les lignes Shopify : la préparation crée la relance avec agent, ÉTEINTE, son scénario et son agent.
    const reglage = /\/integrations\/shopify\/lignes\/([a-z_]+)$/.exec(chemin);
    if (reglage && req.method() === 'PUT') {
      const corps = req.postDataJSON() as { actif: boolean; preparer?: boolean; agentId?: string };
      trace.lignes.push({ evenement: reglage[1]!, corps });
      if (corps.preparer === true && o.refusPreparation) return json({ error: 'Unrecognized key: "preparer"' }, 400);
      if (corps.preparer === true && !lignes.some((l) => l.evenement === LIGNE_AGENT)) {
        lignes = [...lignes, ligne(LIGNE_AGENT, { agent: { id: corps.agentId, label: CREE.label, actif: true } })];
      }
      return json({ ligne: { evenement: reglage[1], workflowId: `wf-${reglage[1]}`, actif: corps.actif, modifieLe: '2026-12-31T10:00:00.000Z' } });
    }
    if (chemin.endsWith('/integrations/shopify')) {
      return json({ boutique: BOUTIQUE, compteurs: {}, paniers: { relances: {}, fermesATemps: 0, enAttente: 0 }, pageApps: null, attestation: ATTESTEE, lignes });
    }
    const lectureScenario = /\/workflows\/([^/]+)$/.exec(chemin);
    if (lectureScenario && req.method() === 'GET') {
      const id = decodeURIComponent(lectureScenario[1]!);
      return json({ workflow: {
        id, name: `Scénario ${id}`, rayon: 'shopify', createdAt: '', updatedAt: '',
        graph: { nodes: [{ id: 'depart', type: 'template', position: { x: 0, y: 0 }, data: {} }], edges: [] },
      } });
    }
    const duBuilder = req.method() === 'GET' ? reponseDuBuilder(chemin) : undefined;
    if (duBuilder !== undefined) return json(duBuilder);
    if (chemin.endsWith('/agents/modeles')) return json({ modeles: [], parDefaut: 'm' });
    if (chemin.endsWith('/agents')) return json({ agents, repondeurAgentId: null });
    if (chemin.endsWith('/settings')) return json({ mbaEnabled: false, timezone: 'Europe/Paris', businessHours: { 1: { closed: false, open: '09:00', close: '18:00' } } });
    if (chemin.endsWith('/automations')) return json({ automations: [] });
    if (chemin.endsWith('/workflows')) return json({ workflows: [] });
    if (chemin.endsWith('/account-status')) return json({ hasNumber: false, hubspotPortal: { connected: false } });
    if (chemin.endsWith('/unread-count')) return json({ count: 0 });
    if (chemin.endsWith('/me')) return json({ email: 'moi@e2e.test', name: 'Moi', role: 'admin' });
    return json({});
  });
  await page.goto(PAGE);
  return trace;
}

/** Le dialogue « Simple », de son nom à « Terminer et activer », sans passage à un humain. */
async function creerLAgent(page: Page): Promise<void> {
  const fenetre = page.getByTestId('fenetre-agent-cadre');
  await fenetre.getByTestId('agent-nouveau-label').fill('Conseiller boutique');
  await fenetre.getByTestId('agent-creer').click();
  await fenetre.getByTestId('simple-continuer').click();
  await fenetre.getByTestId('simple-donnees-continuer').click();
  await fenetre.getByTestId('simple-transfert-non').click();
  await fenetre.getByTestId('simple-reclamation').fill('Écrivez à sav@ma-boutique.example.');
  await fenetre.getByTestId('simple-terminer').click();
}

test.describe('Scénario > Automation > Shopify : l’agent IA créé sur place (2026-12-31)', () => {
  test('🔴 sans agent actif : « Créer un agent IA » ouvre le dialogue sous la ligne, sans quitter la page ; la fin prépare la relance ÉTEINTE et montre son scénario dessous', async ({ page }) => {
    const trace = await monter(page);
    const section = page.getByTestId('automations-shopify');
    const interrupteur = section.getByTestId(`automations-shopify-interrupteur-${LIGNE_AGENT}`);
    await expect(interrupteur).toBeDisabled();
    const lien = section.getByTestId('automations-shopify-creer-agent');
    // L'adresse reste, pour un nouvel onglet ; le clic simple ouvre sur place.
    await expect(lien).toHaveAttribute('href', '/agents');
    await lien.click();
    await expect(page).toHaveURL(/\/automations\/shopify$/);
    await expect(section.locator(`[data-testid="automations-shopify-${LIGNE_AGENT}"] + li`)).toHaveAttribute('data-testid', `automations-shopify-fenetre-agent-${LIGNE_AGENT}`);
    const fenetre = page.getByTestId('fenetre-agent-cadre');
    await expect(page.getByTestId('fenetre-agent-nom')).toHaveText('Votre agent IA');
    await expect(fenetre.getByTestId('fenetre-agent-toutes-les-options')).toHaveAttribute('href', '/agents');
    // Avant la fin du dialogue, rien n'est réglé et aucun scénario n'est montré.
    await expect(page.getByTestId('fenetre-agent-scenario')).toHaveCount(0);

    await creerLAgent(page);
    expect(trace.creations).toEqual([{ label: 'Conseiller boutique' }]);
    // La fin dit la suite SUR CETTE PAGE, pas la phrase générale d'Agent IA.
    await expect(fenetre.getByTestId('simple-fin')).toContainText('Le scénario de la relance s’affiche juste en dessous');
    await expect(fenetre.getByTestId('simple-fin')).not.toContainText('désigné comme répondeur');
    // Le seul réglage parti : la préparation, qui n'allume rien.
    await expect.poll(() => trace.lignes).toEqual([{ evenement: LIGNE_AGENT, corps: { actif: false, preparer: true, agentId: 'ag-neuf' } }]);
    // Le scénario de la relance, sous le dialogue, dans le même cadre.
    await expect(fenetre.getByTestId('fenetre-agent-scenario')).toContainText('Le scénario de la relance');
    await expect(fenetre.getByTestId('fenetre-agent-scenario').locator('.react-flow__node')).toHaveCount(1);
    // La ligne est née éteinte ; son interrupteur est désormais permis, et reste au marchand.
    await expect(interrupteur).toBeEnabled();
    await expect(interrupteur).toHaveAttribute('aria-pressed', 'false');
    // Allumer propose d'abord l'agent qu'on vient de créer.
    await page.getByTestId('fenetre-agent-fermer').click();
    await expect(fenetre).toHaveCount(0);
    await interrupteur.click();
    await expect(section.getByTestId('automations-shopify-choix-agent-liste')).toHaveValue('ag-neuf');
  });

  test('🔴 une relance qui a déjà son agent n’est pas touchée : « Créer un autre agent IA » ne règle rien, et le nouveau est seulement proposé', async ({ page }) => {
    const trace = await monter(page, {
      agents: [ANCIEN],
      lignes: [ligne(LIGNE_AGENT, { actif: true, agent: { id: ANCIEN.id, label: ANCIEN.label, actif: true } })],
    });
    const section = page.getByTestId('automations-shopify');
    await expect(section.getByTestId('automations-shopify-agent-liste')).toHaveValue(ANCIEN.id);
    await section.getByTestId('automations-shopify-creer-autre-agent').click();
    await creerLAgent(page);
    await expect(page.getByTestId('fenetre-agent-cadre').getByTestId('simple-fin')).toContainText('Cette relance garde son agent actuel');
    // Aucun réglage n'est parti : la ligne allumée garde sa voix tant que le marchand ne clique pas « Changer d'agent ».
    expect(trace.lignes).toEqual([]);
    await expect(section.getByTestId('automations-shopify-agent-liste')).toHaveValue('ag-neuf');
    await expect(section.getByTestId(`automations-shopify-interrupteur-${LIGNE_AGENT}`)).toHaveAttribute('aria-pressed', 'true');
  });

  test('une API d’avant la préparation la refuse : l’agent est créé quand même, et la ligne le dit', async ({ page }) => {
    await monter(page, { refusPreparation: true });
    await page.getByTestId('automations-shopify-creer-agent').click();
    await creerLAgent(page);
    await expect(page.getByTestId('automations-shopify-erreur')).toContainText('Le scénario de la relance n’a pas pu être préparé');
    await expect(page.getByTestId('fenetre-agent-scenario')).toHaveCount(0);
    await expect(page.getByTestId(`automations-shopify-interrupteur-${LIGNE_AGENT}`)).toBeEnabled();
  });

  test('un seul accordéon à la fois : ouvrir un scénario referme la fenêtre de l’agent, et l’inverse', async ({ page }) => {
    await monter(page, { lignes: [ligne('order_paid', { actif: true })] });
    await page.getByTestId('automations-shopify-creer-agent').click();
    await expect(page.getByTestId('fenetre-agent-cadre')).toBeVisible();
    await page.getByTestId('automations-shopify-ouvrir-order_paid').click();
    await expect(page.getByTestId('scenario-ouvert-cadre')).toBeVisible();
    await expect(page.getByTestId('fenetre-agent-cadre')).toHaveCount(0);
    await page.getByTestId('automations-shopify-creer-agent').click();
    await expect(page.getByTestId('fenetre-agent-cadre')).toBeVisible();
    await expect(page.getByTestId('scenario-ouvert-cadre')).toHaveCount(0);
  });
});

test.describe('Scénario > Automation > Shopify : la ligne « Agent IA sur les messages entrants » (2026-12-31)', () => {
  const interrupteur = (page: Page) => page.getByTestId('automations-shopify-interrupteur-agent-entrants');

  test('🔴 allumer demande l’agent et la plage, envoie le réglage de l’Accueil, et se relit ; éteindre rend les messages à l’équipe', async ({ page }) => {
    const trace = await monter(page, { agents: [ANCIEN], repondeur: REPONDEUR });
    const ligne = page.getByTestId('automations-shopify-agent-entrants');
    await expect(ligne.getByTestId('agent-entrants-etat')).toHaveText('éteinte : votre équipe répond');
    await expect(ligne).toContainText('Accueil, « Qui répond au client »');
    // L'interrupteur ouvre le choix : rien ne part avant « Allumer ».
    await interrupteur(page).click();
    await expect(page.getByTestId('agent-entrants-agent')).toHaveValue(ANCIEN.id);
    await expect(page.getByTestId('agent-entrants-plage-toujours')).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('agent-entrants-plage-ferme').click();
    expect(trace.repondeurs).toEqual([]);
    await page.getByTestId('agent-entrants-allumer').click();
    await expect.poll(() => trace.repondeurs).toEqual([{ mode: 'agent', agentId: ANCIEN.id, plage: 'ferme' }]);
    await expect(ligne.getByTestId('agent-entrants-etat')).toHaveText('active : Vendeur répond seulement quand vous êtes fermés');
    await expect(interrupteur(page)).toHaveAttribute('aria-pressed', 'true');
    // Allumée, la plage se change sur place : une modification à elle seule.
    await expect(page.getByTestId('agent-entrants-enregistrer')).toBeDisabled();
    await page.getByTestId('agent-entrants-plage-toujours').click();
    await page.getByTestId('agent-entrants-enregistrer').click();
    await expect.poll(() => trace.repondeurs.length).toBe(2);
    expect(trace.repondeurs[1]).toEqual({ mode: 'agent', agentId: ANCIEN.id, plage: 'toujours' });
    await expect(ligne.getByTestId('agent-entrants-etat')).toHaveText('active : Vendeur répond à toute heure');
    // Éteindre : l'équipe.
    await interrupteur(page).click();
    await expect.poll(() => trace.repondeurs.length).toBe(3);
    expect(trace.repondeurs[2]).toEqual({ mode: 'equipe' });
    await expect(ligne.getByTestId('agent-entrants-etat')).toHaveText('éteinte : votre équipe répond');
    // Aucun réglage de la boutique n'est parti : cette ligne n'est pas une automation Shopify.
    expect(trace.lignes).toEqual([]);
  });

  test('🔴 un autre répondeur est en place : la ligne le dit, et allumer se confirme (un refus n’envoie rien)', async ({ page }) => {
    const trace = await monter(page, { agents: [ANCIEN], repondeur: { ...REPONDEUR, mode: 'scenario', modeEffectif: 'scenario', workflowId: 'wf-1' } });
    await expect(page.getByTestId('agent-entrants-etat')).toHaveText('éteinte : Un scénario répond aujourd’hui à vos clients');
    await interrupteur(page).click();
    await page.getByTestId('agent-entrants-allumer').click();
    await repondre(page, false, /Un scénario répond aujourd’hui aux messages que personne ne tient/);
    expect(trace.repondeurs).toEqual([]);
    await page.getByTestId('agent-entrants-allumer').click();
    await repondre(page, true, /L’agent IA prendra sa place/);
    await expect.poll(() => trace.repondeurs).toEqual([{ mode: 'agent', agentId: ANCIEN.id, plage: 'toujours' }]);
  });

  test('🔴 ce que l’Accueil a réglé se lit ici : un agent « seulement fermé » choisi là-bas s’affiche allumé', async ({ page }) => {
    await monter(page, { agents: [ANCIEN], repondeur: { ...REPONDEUR, mode: 'agent', modeEffectif: 'agent', agentId: ANCIEN.id, agentPlage: 'ferme' } });
    await expect(interrupteur(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('agent-entrants-etat')).toHaveText('active : Vendeur répond seulement quand vous êtes fermés');
    await expect(page.getByTestId('agent-entrants-plage-ferme')).toHaveAttribute('aria-checked', 'true');
  });

  test('🔴 sans agent actif : l’interrupteur est grisé, « Créer un agent IA » ouvre le dialogue sous la ligne, et l’agent créé y est proposé', async ({ page }) => {
    const trace = await monter(page, { repondeur: { ...REPONDEUR, agentsActifs: [] } });
    await expect(interrupteur(page)).toBeDisabled();
    await expect(page.getByTestId('agent-entrants-creer')).toContainText('Elle demande un agent IA actif.');
    await page.getByTestId('agent-entrants-creer-agent').click();
    await expect(page.locator('[data-testid="automations-shopify-agent-entrants"] + li')).toHaveAttribute('data-testid', 'automations-shopify-fenetre-agent-entrants');
    await creerLAgent(page);
    await expect(page.getByTestId('fenetre-agent-cadre').getByTestId('simple-fin')).toContainText('Il est proposé sur la ligne « Agent IA sur les messages entrants »');
    // Aucun réglage n'est parti : ni la relance du panier, ni le répondeur. L'interrupteur est permis, l'agent créé proposé.
    expect([trace.lignes, trace.repondeurs]).toEqual([[], []]);
    await expect(interrupteur(page)).toBeEnabled();
    await interrupteur(page).click();
    await expect(page.getByTestId('agent-entrants-agent')).toHaveValue('ag-neuf');
  });

  test('une API d’avant la plage : aucun choix d’heures, et « Allumer » envoie l’agent seul', async ({ page }) => {
    const ancienne: Record<string, unknown> = { ...REPONDEUR };
    delete ancienne.agentPlage;
    const trace = await monter(page, { agents: [ANCIEN], repondeur: ancienne });
    await interrupteur(page).click();
    await expect(page.getByTestId('agent-entrants-plage')).toHaveCount(0);
    await page.getByTestId('agent-entrants-allumer').click();
    await expect.poll(() => trace.repondeurs).toEqual([{ mode: 'agent', agentId: ANCIEN.id }]);
  });

  test('la route du réglage rend `{}` (API d’avant RC6, ou lecture refusée) : la ligne ne s’affiche pas', async ({ page }) => {
    await monter(page, { agents: [ANCIEN] });
    await expect(page.getByTestId('automations-shopify')).toBeVisible();
    await expect(page.getByTestId('automations-shopify-agent-entrants')).toHaveCount(0);
  });
});
