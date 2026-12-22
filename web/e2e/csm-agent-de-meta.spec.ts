import { test, expect, type Page } from './aide/test';
import { mockMba, type MbaFixtures } from './support/mba';
import { CHEMIN_CSM, TESTID_CSM } from '../lib/partage/cibles-console';

/**
 * L'AGENT DE META RÉGLÉ PAR LE CSM DE LA CONSOLE (parité des deux CSM, lot 9, plan `2026-12-22-parite-agent-de-meta.md`) :
 * chaque réglage ouvre SON onglet et entoure ce qu'il vient de changer, dans la liste, jamais dans une fiche. Ce que seul
 * un test de bout en bout voit : chaque repère de la table est à l'écran, sur la bonne ligne ; l'écran se relit après
 * chaque écriture ; une saisie en cours le retient, une fiche ouverte et intacte ne le retient pas.
 */
const LE = '2026-12-22T10:00:00.000Z';
const PRO = ['inbox', 'scenarios', 'statistiques', 'email', 'console', 'assistants', 'agent_meta'];
const limites = {
  utilisateurs: 3, admins: null, contacts: null, envoisModelesMois: null, automations: null, suppressionsJour: null, adressesWebhook: 5,
  journalWebhooksJours: 30, conservationJours: 90, commissionPct: 20, badge: false, numeroInclus: true,
};
const OFFRE = {
  offre: 'pro', fonctions: PRO, limites, usage: { envoisModelesMois: 0, contacts: 0, automations: 0, membres: 1 },
  grille: { free: { fonctions: [], limites }, pro: { fonctions: PRO, limites }, entreprise: { fonctions: PRO, limites } }, upgradeUrl: 'https://console.e2e.test/offre',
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

const OUTIL = {
  id: 'o1', name: 'suivi_commande', title: 'Suivi de commande', description: 'Le client demande où en est sa commande.', nePasUtiliser: 'Jamais pour annuler.',
  type: 'tag', cible: { type: 'tag', tag: 'suivi' }, cibleManquante: null, aussiUtilisePar: [], actif: true, publiable: true, risque: 'write',
};
/** L'identifiant d'un objet chez Meta : des chiffres, un tiret bas ; seul le premier `_` d'une suppression sépare le genre. */
const ID = '12_34';
const AGENT: MbaFixtures = {
  faqs: [{ id: ID, question: 'Vos horaires ?', answer: '9 h à 18 h' }],
  skills: [{ id: ID, title: 'accueil', description: 'Au premier message', skill: 'Saluer.' }],
  messagesInteractifs: [{
    id: ID, titre: 'boutons-rdv', type: 'interactive_reply_buttons', actif: true, formulaireId: null, creeLe: 1, modifieLe: 1,
    consigne: 'Quand : le client veut un rendez-vous\nTexte du message : Quel créneau ?\nBoutons : Matin, Soir',
  }],
  websites: [{ id: ID, url: 'https://exemple.fr', crawl_status: 'completed' }],
  files: [{ id: ID, file_name: 'guide.pdf' }],
  essaisTest: [{ id: 'e1', conversationId: 'conv-1', message: 'Bonjour', reponse: 'Bonjour !', raisonPassage: null, raisonSansReponse: null, createdAt: LE }],
};

/** La page de l'agent de Meta, avec, à la demande, la séance du CSM et ses pas ; `avant` écrit chez Meta avant chaque pas. */
async function monter(page: Page, o: {
  fixtures?: MbaFixtures; depart?: Entree[]; pas?: Entree[][]; avant?: (n: number) => void;
  /** Le fil après le message de la personne : les pas ne sont dus qu'ensuite. Absent, ils le sont dès l'ouverture. */
  auMessage?: Entree[];
} = {}): Promise<void> {
  let joues = 0;
  let fil = o.depart ?? [];
  let du = o.auMessage === undefined;
  const pas = [...(o.pas ?? [])];
  if (o.depart) await page.addInitScript(() => window.sessionStorage.setItem('mm.csm.ouvert', '1'));
  await mockMba(page, {
    ...AGENT, ...o.fixtures,
    custom: async (route, method, url, body) => {
      const json = async (b: unknown): Promise<true> => { await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) }); return true; };
      if (o.fixtures?.custom && await o.fixtures.custom(route, method, url, body)) return true;
      if (url.endsWith('/offre')) return json(OFFRE);
      if (url.includes('/mba-publication')) return json({ gestes: [], phoneNumberId: 'PN1' });
      if (url.includes('/mba-outils')) return json({ outils: [OUTIL], phoneNumberId: 'PN1' });
      if (url.includes('/tags')) return json({ tags: [] });
      if (url.includes('/csm/seance')) {
        if (url.endsWith('/pas')) {
          joues += 1;
          o.avant?.(joues);
          fil = pas.shift() ?? fil;
          return json({ seance: seance(fil, pas.length > 0), suite: pas.length > 0 });
        }
        if (url.endsWith('/message')) { fil = o.auMessage ?? fil; du = true; }
        return json({ seance: seance(fil, du && pas.length > 0) });
      }
      return false;
    },
  });
}

/** Ce qu'une fiche de l'écran déclare au CSM : il ne quitte ni ne relit la page tant qu'un contenu y attend. */
const declare = (page: Page) => page.locator('[data-saisie-non-enregistree]');

test.describe('CSM : l’agent de Meta', () => {
  for (const [onglet, liste, ligne, genre, bouton] of [
    ['faq', TESTID_CSM.mbaFaqListe, TESTID_CSM.mbaFaqLigne(ID), 'faq', 'Supprimer'],
    ['competences', TESTID_CSM.mbaConsignesListe, TESTID_CSM.mbaConsigneLigne(ID), 'skill', 'Supprimer'],
    ['messages_interactifs', TESTID_CSM.mbaMessagesListe, TESTID_CSM.mbaMessageLigne(ID), 'message', 'Supprimer'],
    ['sites', TESTID_CSM.mbaSitesListe, TESTID_CSM.mbaSiteLigne(ID), 'website', 'Retirer'],
    ['fichiers', TESTID_CSM.mbaDocumentsListe, TESTID_CSM.mbaDocumentLigne(ID), 'file', 'Supprimer'],
    ['outils', TESTID_CSM.mbaOutils, TESTID_CSM.mbaOutilLigne(OUTIL.name), 'outil', 'Supprimer'],
  ] as const) {
    test(`🔴 l’onglet ${onglet} : sa liste, la ligne de l’objet et SON bouton, sous le mot que le CSM dit`, async ({ page }) => {
      await monter(page);
      await page.goto(CHEMIN_CSM.agentMeta(onglet));
      const dansLaListe = page.getByTestId(liste).getByTestId(ligne);
      await expect(dansLaListe).toBeVisible();
      await expect(dansLaListe.getByTestId(TESTID_CSM.mbaSupprimer(genre, genre === 'outil' ? OUTIL.id : ID))).toHaveText(bouton);
    });
  }

  test('🔴 les réglages : chaque section, chaque choix et l’essai d’une conversation portent leur repère', async ({ page }) => {
    await monter(page);
    const porte = async (onglet: Parameters<typeof CHEMIN_CSM.agentMeta>[0], reperes: string[]): Promise<void> => {
      await page.goto(CHEMIN_CSM.agentMeta(onglet));
      for (const r of reperes) await expect(page.getByTestId(r), r).toBeVisible();
    };
    await porte('apercu', [TESTID_CSM.mbaPhrasesInterdites, TESTID_CSM.mbaRelances, TESTID_CSM.mbaMessageDePassage]);
    await porte('activation', [TESTID_CSM.mbaPassage('always'), TESTID_CSM.mbaPassage('business_hours'), TESTID_CSM.mbaPassage('never'), TESTID_CSM.mbaPlafond]);
    await porte('business', [
      TESTID_CSM.mbaActivite, TESTID_CSM.mbaContact,
      ...['description', 'purchaseInfo', 'deliveryAndShipping', 'returnPolicy', 'paymentMethod', 'email', 'hours_of_operation', 'address'].map(TESTID_CSM.mbaInfo),
    ]);
    await porte('test', [TESTID_CSM.mbaEssais, TESTID_CSM.mbaEssai('conv-1')]);
    await expect(page.getByTestId(TESTID_CSM.mbaEssai('conv-1')).getByTestId('mba-test-conversation')).toContainText('Bonjour !');
  });

  // Une fiche ouverte et intacte ne retient pas l'écran ; un contenu qui diffère le retient ; remis comme avant, il le rend.
  for (const [quoi, onglet, ouvrir, champ, depart] of [
    ['une question de la FAQ', 'faq', (p: Page) => p.getByTestId(TESTID_CSM.mbaFaqLigne(ID)).getByRole('button', { name: 'Modifier' }).click(), 'mba-faq-answer', '9 h à 18 h'],
    ['une question neuve', 'faq', (p: Page) => p.getByTestId('mba-faq-new').click(), 'mba-faq-question', ''],
    ['une consigne', 'competences', (p: Page) => p.getByTestId(TESTID_CSM.mbaConsigneLigne(ID)).getByRole('button', { name: 'Modifier' }).click(), 'mba-skill-body', 'Saluer.'],
    ['un message interactif', 'messages_interactifs', (p: Page) => p.getByTestId(`mba-message-modifier-${ID}`).click(), 'mba-message-quand', 'le client veut un rendez-vous'],
    ['un outil', 'outils', (p: Page) => p.getByTestId(`mba-outil-modifier-${OUTIL.id}`).click(), 'mba-form-quand', OUTIL.description],
    ['le plafond', 'activation', async () => {}, 'mba-plafond-max', ''],
    ['les informations', 'business', async () => {}, TESTID_CSM.mbaInfo('returnPolicy'), ''],
  ] as ReadonlyArray<readonly [string, Parameters<typeof CHEMIN_CSM.agentMeta>[0], (p: Page) => Promise<void>, string, string]>) {
    test(`🔴 ${quoi} : ouvert et intact, rien n’est déclaré ; retouché, oui ; remis comme avant, plus rien`, async ({ page }) => {
      await monter(page);
      await page.goto(CHEMIN_CSM.agentMeta(onglet));
      await ouvrir(page);
      const saisie = page.getByTestId(champ);
      await expect(saisie).toHaveValue(depart);
      await expect(declare(page)).toHaveCount(0);
      await saisie.fill('250');
      await expect(declare(page)).toHaveCount(1);
      await saisie.fill(depart);
      await expect(declare(page)).toHaveCount(0);
    });
  }

  test('🔴 un import préparé et « Notre texte » coché retiennent l’écran, comme une fiche ; l’import fait, plus rien', async ({ page }) => {
    await monter(page, { fixtures: {
      preview: { source: 'csv', total: 1, aCreer: [{ question: 'Q', answer: 'R' }], aMettreAJour: [], inchangees: 0 },
      importResult: { source: 'csv', created: 1, updated: 0, unchanged: 0, remaining: 0, ids: { created: ['9'], updated: [] }, failed: null },
    } });
    await page.goto(CHEMIN_CSM.agentMeta('faq'));
    await expect(page.getByTestId(TESTID_CSM.mbaFaqListe)).toBeVisible();
    await page.getByTestId('mba-faq-import-open').click();
    await expect(page.getByTestId('mba-faq-import')).toBeVisible();
    await expect(declare(page)).toHaveCount(0);
    await page.getByTestId('mba-import-csv').fill('question,answer\nQ,R');
    await expect(declare(page)).toHaveCount(1);
    await page.getByTestId('mba-import-analyse').click();
    await page.getByTestId('mba-import-confirm').click();
    await expect(declare(page)).toHaveCount(0);

    await page.goto(CHEMIN_CSM.agentMeta('apercu'));
    await expect(page.getByTestId(TESTID_CSM.mbaMessageDePassage)).toBeVisible();
    await expect(declare(page)).toHaveCount(0);
    await page.getByTestId('mba-passage-CUSTOM').click();
    await expect(declare(page)).toHaveCount(1);
  });

  test('🔴 le CSM ajoute deux questions puis règle un champ : l’onglet s’ouvre, l’écran se relit, chaque changement est entouré', async ({ page }) => {
    const faqs: Array<Record<string, unknown>> = [];
    const c1 = client('c1', 'Réglez mon agent');
    const FAQ = CHEMIN_CSM.agentMeta('faq');
    const un = outil('o1', 'add_meta_agent_faq', FAQ, TESTID_CSM.mbaFaqLigne('71'));
    const deux = outil('o2', 'add_meta_agent_faq', FAQ, TESTID_CSM.mbaFaqLigne('72'));
    const infos = outil('o3', 'update_meta_agent_business_info', CHEMIN_CSM.agentMeta('business'), TESTID_CSM.mbaInfo('returnPolicy'));
    await monter(page, {
      depart: [c1],
      pas: [[c1, un], [c1, un, deux], [c1, un, deux, infos], [c1, un, deux, infos, csm('m1', 'C’est réglé.')]],
      avant: (n) => { if (n <= 2) faqs.push({ id: `7${n}`, question: `Question ${n} ?`, answer: 'Oui.' }); },
      fixtures: { custom: async (route, method, url) => {
        if (method !== 'GET' || !url.includes('/mba/') || !url.includes('/faq')) return false;
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ faqs, count: faqs.length }) });
        return true;
      } },
    });
    await page.goto('/accueil');
    const cadre = page.getByTestId('csm-cadre');
    await expect(page).toHaveURL(/\/mba\/parametres\?tab=faq$/, { timeout: 15_000 });
    await expect(cadre).toHaveAttribute('data-cible', TESTID_CSM.mbaFaqLigne('71'));
    // La seconde question, à la même adresse : la liste se relit, sans que la page se recharge.
    await expect(page.getByTestId(TESTID_CSM.mbaFaqLigne('72'))).toBeVisible({ timeout: 15_000 });
    await expect(cadre).toHaveAttribute('data-cible', TESTID_CSM.mbaFaqLigne('72'));
    // Un autre onglet de la MÊME page : son adresse change, l'onglet suit.
    await expect(page).toHaveURL(/\/mba\/parametres\?tab=business$/, { timeout: 15_000 });
    await expect(cadre).toHaveAttribute('data-cible', TESTID_CSM.mbaInfo('returnPolicy'));
    await expect(page.getByTestId('csm-message-csm')).toContainText('C’est réglé', { timeout: 15_000 });
    // Le cadre tient le champ, pas la page.
    const champ = page.getByTestId(TESTID_CSM.mbaInfo('returnPolicy'));
    await expect.poll(async () => {
      const [c, l] = [await cadre.boundingBox(), await champ.boundingBox()];
      return c !== null && l !== null && c.y <= l.y && c.y + c.height >= l.y + l.height && c.height < l.height + 60;
    }).toBe(true);
  });

  test('🔴 un import préparé, son champ quitté pour l’autre mode, retient la page : elle ne se relit pas, rien n’est perdu', async ({ page }) => {
    const c1 = client('c1', 'Bonjour');
    const c2 = client('c2', 'Ajoutez mon site');
    const ici = outil('o1', 'add_meta_agent_faq', CHEMIN_CSM.agentMeta('faq'), TESTID_CSM.mbaFaqLigne(ID));
    const ailleurs = outil('o2', 'add_meta_agent_website', CHEMIN_CSM.agentMeta('sites'), TESTID_CSM.mbaSiteLigne(ID));
    const pas = [[c1, c2, ici], [c1, c2, ici, ailleurs], [c1, c2, ici, ailleurs, csm('m1', 'C’est fait.')]];
    await monter(page, { depart: [c1], pas, auMessage: [c1, c2] });
    await page.goto(CHEMIN_CSM.agentMeta('faq'));
    await page.getByTestId('mba-faq-import-open').click();
    await page.getByTestId('mba-import-csv').fill('question,answer\nQ,R');
    // Le champ rempli a quitté la page : seule la fiche dit encore qu'un contenu l'attend.
    await page.getByTestId('mba-import-mode-url').click();
    await expect(page.getByTestId('mba-import-csv')).toHaveCount(0);
    await page.getByTestId('csm-saisie').fill('Ajoutez mon site');
    await page.getByTestId('csm-envoyer').click();
    await expect(page.getByTestId('csm-message-csm')).toContainText('C’est fait', { timeout: 15_000 });
    await expect(page).toHaveURL(/tab=faq$/);
    await expect(page.getByTestId('csm-a-recharger')).toBeVisible();
    await page.getByTestId('mba-import-mode-texte').click();
    await expect(page.getByTestId('mba-import-csv')).toHaveValue('question,answer\nQ,R');
  });
});
