import { test, expect, type Page } from './aide/test';
import { TREIZE_POUCES, pasDeDebordement, pasDeChevauchement } from './aide/largeur';

/**
 * E2E de l'étape Audience de l'assistant, après son retour au niveau de l'écran en service.
 *
 * 🔴 CE QUE CES CAS PROTÈGENT, ET POURQUOI ILS EXISTENT. L'étape a été livrée réduite à deux boutons
 * radio (« tous » / « ceux qui portent un de ces tags ») alors que l'ancien formulaire offrait les filtres
 * complets du mini-CRM, les exclusions, l'import de fichier, les listes HubSpot et la sélection ligne à
 * ligne. Aucun test ne pouvait le voir : ils vérifiaient ce que l'écran FAISAIT, pas ce qu'il avait
 * cessé de savoir faire. Chaque cas ci-dessous nomme une capacité qui doit rester là.
 *
 * 🔴 LE DERNIER CAS LIT LE CORPS DE LA REQUÊTE, ET C'EST LE SEUL QUI PROUVE QUELQUE CHOSE. Un écran peut
 * afficher des cases, les cocher, compter juste, et n'en rien envoyer : c'était exactement l'état de
 * `entreeDeCreation`, qui posait `contactTarget: { filters }` quoi qu'on ait coché. Une campagne serait
 * partie à tout ce que les filtres décrivent, donc à plus de monde que ce que l'opérateur a validé.
 */

const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };

const TEMPLATES = [{ id: 't1', name: 'promo_rentree', status: 'APPROVED', category: 'MARKETING', language: 'fr', body: 'Bonjour' }];
const CHAMPS = [{ key: 'ville', label: 'Ville', type: 'text' }];

/** Trois contacts affichables, dont un opt-out : c'est ce que le mini-CRM rend vraiment. */
const CONTACTS = [
  { id: 'c1', phoneE164: '+33600000001', bsuid: null, profileName: 'Anna', optInStatus: 'opted_in', fields: {}, tags: ['vip'], createdAt: '' },
  { id: 'c2', phoneE164: '+33600000002', bsuid: null, profileName: 'Bruno', optInStatus: 'opted_in', fields: {}, tags: [], createdAt: '' },
  { id: 'c3', phoneE164: '+33600000003', bsuid: null, profileName: 'Chloé', optInStatus: 'opted_out', fields: {}, tags: [], createdAt: '' },
];

interface Options {
  etape?: string;
  hubspot?: boolean;
  hubspotEnPause?: boolean;
  /**
   * Un portail HubSpot est-il LIE (lot 9, 2026-09-23) ? `undefined` = une API anterieure a ce lot ne rend
   * pas le champ, et l'ecran garde alors le comportement d'hier.
   */
  portail?: boolean;
  /** Le total SERVEUR. Plus grand que la liste affichée = « Tout sélectionner (N) » apparaît. */
  total?: number;
  /** Les corps des POST de création, remplis au fil de l'eau. */
  creations?: Array<Record<string, unknown>>;
  /**
   * La boutique que `/contacts/segments` annonce : `null` = aucune boutique, absent = une API qui ne répond pas à la
   * route (le comportement d'avant les segments, celui de tous les autres cas de ce fichier).
   */
  boutique?: { coupeeLe: string | null } | null;
  /** Le compte des deux boutons prêts (lot 4) que `/contacts/segments` rend ; absent, une API qui ne les compte pas. */
  boutons?: { ecritSansCommande: number; clicSansCommande: number };
  /** L'audience d'un brouillon repris (`?brouillon=d1`), au format de l'assistant. */
  brouillon?: Record<string, unknown>;
  /**
   * COMBIEN DE CONTACTS L'ESPACE CONTIENT, servis PAR PAGES (`limit` et `offset` de la requete).
   *
   * 🔴 LE FAUX DOIT PAGINER, SINON IL NE PROUVE RIEN : un faux qui rend les memes lignes a tous les decalages
   * laisserait passer un « Page d'apres » qui n'envoie pas son decalage. L'ecran annoncerait « 21 a 40 » en
   * montrant les vingt premiers, et aucun test ne le verrait.
   */
  pages?: number;
  /** Le chat du site est ouvert dans l'espace : ses visiteurs y sont des contacts. */
  visiteurs?: boolean;
  /** Le paramètre `fields` de chaque lecture de contacts (la liste et les comptes), dans l'ordre. */
  lues?: Array<string | null>;
}

/** `n` contacts nommes « Contact 1 », « Contact 2 »..., pour les cas de pagination. */
function beaucoupDeContacts(n: number): Array<Record<string, unknown>> {
  return Array.from({ length: n }, (_, i) => ({
    id: `p${i + 1}`, phoneE164: `+3360000${String(i + 1).padStart(4, '0')}`, bsuid: null,
    profileName: `Contact ${i + 1}`, optInStatus: 'opted_in', fields: {}, tags: [], createdAt: '',
  }));
}

async function monter(page: Page, sur: Options = {}): Promise<void> {
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const url = new URL(route.request().url());
    const chemin = url.pathname.replace('/api/backend', '');
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin.endsWith('/settings')) {
      return json({
        controlHandbackSeconds: null, mbaHandoffMode: null, mbaEnabled: false, rcsEnabled: false,
        hubspotListsEnabled: sur.hubspot === true, campaignsPaused: sur.hubspotEnPause === true,
        ...(sur.portail === undefined ? {} : { hubspotPortalConnecte: sur.portail }),
        autoRetryEnabled: true, timezone: 'Europe/Paris', businessHours: {},
      });
    }
    if (chemin.endsWith('/contacts/segments') && sur.boutique !== undefined) {
      return json({
        boutique: sur.boutique === null ? null : { devise: 'EUR', commandesDepuis: '2026-11-03T10:00:00.000Z', coupeeLe: sur.boutique.coupeeLe },
        activiteCompleteDepuis: '2026-11-03',
        ...(sur.boutons ? { boutons: sur.boutons } : {}),
      });
    }
    if (chemin.endsWith('/campaign-drafts') && sur.brouillon) {
      return json({ drafts: [{ id: 'd1', name: 'Reprise', updatedAt: '2026-11-20T10:00:00.000Z', state: { assistant: 1, audience: sur.brouillon } }] });
    }
    if (chemin.endsWith('/champs-fiche') && sur.visiteurs) return json({ champs: [], visiteurs: true });
    if (/\/contacts(\/count)?$/.test(chemin)) sur.lues?.push(url.searchParams.get('fields'));
    if (chemin.endsWith('/contacts/count')) return json({ total: sur.pages ?? sur.total ?? CONTACTS.length });
    if (chemin.endsWith('/contacts')) {
      if (sur.pages === undefined) return json({ contacts: CONTACTS });
      const limite = Number(url.searchParams.get('limit') ?? 20);
      const decalage = Number(url.searchParams.get('offset') ?? 0);
      return json({ contacts: beaucoupDeContacts(sur.pages).slice(decalage, decalage + limite), total: sur.pages });
    }
    if (chemin.endsWith('/templates')) return json({ templates: TEMPLATES });
    if (chemin.endsWith('/user-fields')) return json({ fields: CHAMPS });
    if (chemin.endsWith('/tags')) return json({ tags: [{ tag: 'vip', count: 1 }] });
    if (chemin.endsWith('/phone-numbers')) return json({ phoneNumbers: [{ id: 'pn1', displayPhoneNumber: '+33 5 25 68 02 50', verifiedName: 'Messaging Me' }] });
    if (chemin.endsWith('/campaigns') && route.request().method() === 'POST') {
      sur.creations?.push(JSON.parse(route.request().postData() ?? '{}') as Record<string, unknown>);
      return json({ campaignId: 'camp-1', recipientCount: 2, skipped: [] });
    }
    if (chemin.endsWith('/run')) return json({ ok: true });
    return json({});
  });
  const q = new URLSearchParams({ etape: sur.etape ?? 'audience', canal: 'whatsapp', ...(sur.brouillon ? { brouillon: 'd1' } : {}) });
  await page.goto(`/campaigns/nouvelle?${q.toString()}`);
  if ((sur.etape ?? 'audience') === 'audience') await expect(page.getByTestId('etape-audience')).toBeVisible();
}

test('les filtres du mini-CRM sont la, pas deux boutons radio', async ({ page }) => {
  await monter(page);
  // 🔴 LE PANNEAU PARTAGÉ, RECONNAISSABLE À SES COMMANDES : consentement, joignabilité, étiquettes,
  // champs. Les rapatrier à la main aurait donné un second moteur de recherche à tenir d'accord.
  await expect(page.getByTestId('filtre-joignabilite')).toBeVisible();
  await expect(page.getByRole('combobox').first()).toBeVisible();
  await expect(page.getByText('Réinitialiser les filtres')).toBeVisible();
  // ⚠️ Et plus aucune trace de l'écran réduit : deux radios pour toute l'audience.
  await expect(page.getByRole('radio', { name: 'Ceux qui portent un de ces tags' })).toHaveCount(0);
});

test('la liste des contacts est cochable, et decocher retire du compte', async ({ page }) => {
  await monter(page);
  await expect(page.getByTestId('audience-compte')).toHaveText(/3 contacts retenus/);
  // Par défaut, l'audience vise « tout ce qui correspond » : décocher une ligne l'EXCLUT.
  await expect(page.getByTestId('campagne-cible-filtre')).toBeVisible();
  await page.getByTestId('destinataires-liste').getByRole('checkbox').first().uncheck();
  await expect(page.getByTestId('audience-compte')).toHaveText(/2 contacts retenus/);
});

/**
 * 🔴 L'AUTRE MODE, ET IL EST INVERSE. « Vider » bascule sur une LISTE : plus personne n'est visé tant
 * qu'on n'a rien coché, et cocher ajoute. Une implémentation qui ne tiendrait qu'un seul des deux modes
 * passerait le cas du dessus et enverrait à tout l'espace ici.
 */
test('vider bascule sur une selection ligne a ligne', async ({ page }) => {
  await monter(page);
  // ⚠️ ON ATTEND UN ÉTAT RENDU AVANT D'AGIR. Le chargement de la liste RECOCHE (des filtres qui changent
  // désignent un autre ensemble) : cliquer « Vider » pendant qu'il est en vol ferait recocher juste
  // après, et le test mesurerait une course plutôt que le comportement.
  await expect(page.getByTestId('audience-compte')).toHaveText(/3 contacts retenus/);
  await page.getByRole('button', { name: 'Vider' }).click();
  await expect(page.getByTestId('campagne-cible-filtre')).toHaveCount(0);
  await expect(page.getByTestId('audience-compte')).toHaveText(/0 contacts retenus/);
  await page.getByTestId('destinataires-liste').getByRole('checkbox').nth(1).check();
  await expect(page.getByTestId('audience-compte')).toHaveText(/1 contacts retenus/);
});

/** Ses visiteurs sont dans le mini-CRM, et aucune campagne ne leur écrit : un compte qui les garderait promettrait des envois en trop. */
test('🔴 un espace ou le chat du site est ouvert : la liste et les comptes se demandent sans ses visiteurs', async ({ page }) => {
  const lues: Array<string | null> = [];
  await monter(page, { visiteurs: true, lues });
  const sans = JSON.stringify([{ key: 'visiteur_id', op: 'empty', value: '' }]);
  await expect.poll(() => lues.slice(-2)).toEqual([sans, sans]);
  await expect(page.getByTestId('filtre-joignabilite')).toBeVisible();
  await expect(page.getByTestId('filtre-visiteurs')).toHaveCount(0);
  lues.length = 0;
  await page.goto('/campaigns/nouvelle?etape=recap&canal=whatsapp');
  await expect.poll(() => lues.at(-1)).toBe(sans);
});

/** La case d'en-tête décoche tout d'un coup, puis recoche les lignes affichées (demande de Julien, 2026-10-30). */
test('la case d en-tete decoche puis recoche toutes les lignes', async ({ page }) => {
  await monter(page);
  await expect(page.getByTestId('audience-compte')).toHaveText(/3 contacts retenus/);
  const entete = page.getByTestId('destinataires-tout').getByRole('checkbox');
  await expect(entete).toBeChecked();
  await entete.uncheck();
  await expect(page.getByTestId('audience-compte')).toHaveText(/0 contacts retenus/);
  for (const ligne of await page.getByTestId('destinataires-liste').getByRole('checkbox').all()) await expect(ligne).not.toBeChecked();
  await entete.check();
  await expect(page.getByTestId('audience-compte')).toHaveText(/3 contacts retenus/);
});

/**
 * ⚠️ « TOUT SÉLECTIONNER » N'APPARAÎT QUE QUAND LE TOTAL DÉPASSE L'AFFICHAGE, et c'est là qu'il compte :
 * il retient une INTENTION plutôt que de rapatrier jusqu'à 100 000 identifiants dans le navigateur.
 */
test('tout selectionner vise le total serveur, pas les lignes affichees', async ({ page }) => {
  await monter(page, { total: 1200 });
  await expect(page.getByTestId('audience-compte')).toHaveText(/1\s?200 contacts retenus/);
  await page.getByRole('button', { name: 'Vider' }).click();
  await page.getByRole('button', { name: /Tout sélectionner \(1200\)/ }).click();
  await expect(page.getByTestId('campagne-cible-filtre')).toContainText('1200');
  await expect(page.getByTestId('audience-compte')).toHaveText(/1\s?200 contacts retenus/);
});

/**
 * LES PAGES DE CONTACTS DE L'AUDIENCE (demande de Julien, 2026-11-30, « comme dans le mini CRM ») : le MEME pied de
 * liste que le mini-CRM (20, 50 ou 100), et la page se coche ou se decoche d'un geste.
 *
 * 🔴 CE QUE CES CAS PROTEGENT, et qu'aucun compilateur ne voit : un pas de page qui n'envoie pas son decalage
 * (l'ecran annonce « 21 a 40 » et montre les vingt premiers), et un chargement de page qui RECOCHE tout, donc des
 * decochages perdus et une campagne qui part a plus de monde que ce que l'operateur a regle.
 */
test.describe('les pages de contacts de l audience', () => {
  test('le pied de liste est celui du mini-CRM : 20, 50 ou 100', async ({ page }) => {
    await monter(page, { pages: 60 });
    await expect(page.getByTestId('destinataires-liste').getByRole('checkbox')).toHaveCount(20);
    await expect(page.getByTestId('contacts-pagination')).toContainText('1 à 20 sur 60');
    await expect(page.getByTestId('contacts-taille-page').locator('option')).toHaveText(['20', '50', '100']);
    await page.getByTestId('contacts-taille-page').selectOption('50');
    await expect(page.getByTestId('destinataires-liste').getByRole('checkbox')).toHaveCount(50);
    await expect(page.getByTestId('contacts-pagination')).toContainText('1 à 50 sur 60');
  });

  test('🔴 la page d apres envoie son decalage, et la derniere ferme le pas', async ({ page }) => {
    await monter(page, { pages: 60 });
    await expect(page.getByTestId('contacts-page-precedente')).toBeDisabled();
    await page.getByTestId('contacts-page-suivante').click();
    await expect(page.getByTestId('contacts-pagination')).toContainText('21 à 40 sur 60');
    // La preuve que le decalage est bien PARTI : la premiere ligne est le 21e contact, pas le premier.
    await expect(page.getByTestId('destinataires-liste')).toContainText('Contact 21');
    await expect(page.getByTestId('destinataires-liste').getByText('Contact 1', { exact: true })).toHaveCount(0);
    await page.getByTestId('contacts-page-suivante').click();
    await expect(page.getByTestId('contacts-pagination')).toContainText('41 à 60 sur 60');
    await expect(page.getByTestId('contacts-page-suivante')).toBeDisabled();
  });

  test('🔴 decocher une page tient quand on change de page et qu on revient', async ({ page }) => {
    await monter(page, { pages: 60 });
    await expect(page.getByTestId('audience-compte')).toHaveText(/60 contacts retenus/);
    // La page entiere se decoche d'un geste : 60 - 20.
    await page.getByTestId('destinataires-tout').getByRole('checkbox').uncheck();
    await expect(page.getByTestId('audience-compte')).toHaveText(/40 contacts retenus/);
    // 🔴 LE COEUR DU CAS : tourner une page ne recoche rien, et revenir retrouve le decochage.
    await page.getByTestId('contacts-page-suivante').click();
    await expect(page.getByTestId('contacts-pagination')).toContainText('21 à 40 sur 60');
    await expect(page.getByTestId('audience-compte')).toHaveText(/40 contacts retenus/);
    await expect(page.getByTestId('destinataires-tout').getByRole('checkbox')).toBeChecked();
    await page.getByTestId('contacts-page-precedente').click();
    await expect(page.getByTestId('contacts-pagination')).toContainText('1 à 20 sur 60');
    await expect(page.getByTestId('audience-compte')).toHaveText(/40 contacts retenus/);
    await expect(page.getByTestId('destinataires-tout').getByRole('checkbox')).not.toBeChecked();
  });

  test('🔴 ce qui part apres un decochage de page : les filtres MOINS cette page', async ({ page }) => {
    const creations: Array<Record<string, unknown>> = [];
    await monter(page, { etape: 'nom', creations, pages: 60 });
    await page.getByLabel('Nom de la campagne').fill('Essai pages');
    await page.getByRole('button', { name: 'Suivant' }).click();
    await page.getByRole('radio', { name: 'WhatsApp', exact: true }).check();
    await page.getByRole('button', { name: 'Suivant' }).click();
    await page.getByRole('button', { name: /Étage 1/ }).click();
    await page.getByTestId('modele-1').selectOption('promo_rentree');
    await page.getByRole('button', { name: 'Suivant' }).click();
    await expect(page.getByTestId('etape-audience')).toBeVisible();
    await expect(page.getByTestId('audience-compte')).toHaveText(/60 contacts retenus/);
    await page.getByTestId('destinataires-tout').getByRole('checkbox').uncheck();
    await expect(page.getByTestId('audience-compte')).toHaveText(/40 contacts retenus/);
    await page.getByRole('button', { name: 'Suivant' }).click();
    await page.getByTestId('bouton-lancer').click();
    await expect(page.getByTestId('recap-lancee')).toBeVisible();

    expect(creations).toHaveLength(1);
    // La cible reste « tout ce qui correspond », avec les vingt lignes retirees en EXCLUSIONS : surtout pas une
    // liste de quarante identifiants (ce serait la fenetre affichee prise pour l'audience).
    const cible = creations[0]!.contactTarget as { filters?: unknown; excludeIds?: string[] };
    expect(cible.filters).toEqual({});
    expect(cible.excludeIds).toHaveLength(20);
    expect(cible.excludeIds).toContain('p1');
    expect(creations[0]!.contactIds).toBeUndefined();
  });

  test('un filtre change ramene a la premiere page', async ({ page }) => {
    await monter(page, { pages: 60 });
    await page.getByTestId('contacts-page-suivante').click();
    await expect(page.getByTestId('contacts-pagination')).toContainText('21 à 40 sur 60');
    await page.getByTestId('filtre-joignabilite').selectOption({ index: 1 });
    await expect(page.getByTestId('contacts-pagination')).toContainText('1 à 20 sur 60');
  });
});

test('l import de fichier est une source de l etape', async ({ page }) => {
  await monter(page);
  await page.getByRole('button', { name: 'Import fichier', exact: true }).click();
  // Le composant d'import partagé avec l'écran en service : sa zone de dépôt le désigne sans ambiguïté.
  await expect(page.getByTestId('destinataires-liste')).toHaveCount(0);
  await expect(page.getByText(/CSV/i).first()).toBeVisible();
});

/**
 * ⚠️ HUBSPOT EST MASQUÉ QUAND LE CONNECTEUR EST ÉTEINT, GRISÉ QUAND IL EST EN PAUSE, et les deux sont
 * délibérés : un bouton grisé pour une intégration qu'on n'a pas est du bruit (demande de Julien du
 * 2026-08-26), alors qu'une pause se lève d'un clic et mérite donc d'être vue.
 */
test('la source HubSpot suit le connecteur : absente, presente, ou grisee', async ({ page }) => {
  await monter(page);
  await expect(page.getByTestId('audience-source-hubspot')).toHaveCount(0);
});

test('HubSpot branche mais en pause : visible et grise', async ({ page }) => {
  await monter(page, { hubspot: true, hubspotEnPause: true });
  await expect(page.getByTestId('audience-source-hubspot')).toBeDisabled();
});

test('HubSpot branche et actif : cliquable', async ({ page }) => {
  await monter(page, { hubspot: true });
  await expect(page.getByTestId('audience-source-hubspot')).toBeEnabled();
});

test('🔴 interrupteur ALLUME mais AUCUN portail lie : la source disparait', async ({ page }) => {
  /**
   * LE DEFAUT QUE CE CAS INTERDIT (arbitrage de Julien du 2026-09-23). La source se masquait sur le seul
   * `hubspotListsEnabled`, qui est un INTERRUPTEUR d'espace : un client qui DELIE son portail gardait son
   * interrupteur allume, donc la source restait offerte et ne menait nulle part. Les deux drapeaux
   * repondent a deux questions, « ce client VEUT-il cette source ? » et « est-elle seulement POSSIBLE ? ».
   */
  await monter(page, { hubspot: true, portail: false });
  await expect(page.getByTestId('audience-source-hubspot')).toHaveCount(0);
});

test('🔴 interrupteur allume ET portail lie : la source revient', async ({ page }) => {
  // La preuve inverse : sans elle, un masquage qui cacherait TOUT passerait le cas du dessus.
  await monter(page, { hubspot: true, portail: true });
  await expect(page.getByTestId('audience-source-hubspot')).toBeEnabled();
});

test('⚠️ une API qui ne rend PAS le drapeau garde le comportement d hier', async ({ page }) => {
  // La fenetre entre le deploiement de la console et celui de l'API : traiter `undefined` comme « pas
  // connecte » ferait disparaitre la source d'un client qui l'a, sans recours, pendant toute la fenetre.
  await monter(page, { hubspot: true });
  await expect(page.getByTestId('audience-source-hubspot')).toBeEnabled();
});

test('l etape tient dans un 13 pouces, filtres et liste compris', async ({ page }) => {
  await page.setViewportSize(TREIZE_POUCES);
  await monter(page);
  await expect(page.getByTestId('destinataires-liste')).toBeVisible();
  await pasDeDebordement(page);
  await pasDeChevauchement(page, ['audience-sources', 'destinataires-liste', 'audience-compte']);
  // L'audience prend la place utile (la largeur « liste »), plus la colonne de 768 px des autres étapes (2026-11-26).
  expect((await page.getByTestId('assistant-campagne').boundingBox())!.width).toBeGreaterThan(900);
});

/**
 * 🔴 LE SEUL CAS QUI PROUVE QUE LA SÉLECTION PART. Tout le reste vérifie un écran ; celui-ci lit le
 * CORPS de la requête de création. `entreeDeCreation` posait `contactTarget: { filters }` quoi qu'on ait
 * coché : l'écran montrait deux contacts et la campagne partait à tout l'espace, sans qu'aucun
 * compilateur, aucun test unitaire d'écran et aucune relecture d'interface ne puisse le voir.
 */
test('🔴 ce qui est coche est ce qui PART', async ({ page }) => {
  const creations: Array<Record<string, unknown>> = [];
  await monter(page, { etape: 'nom', creations });

  await page.getByLabel('Nom de la campagne').fill('Essai audience');
  await page.getByRole('button', { name: 'Suivant' }).click(); // -> canal
  await expect(page.getByTestId('etape-canal')).toBeVisible();
  // ⚠️ LE CANAL SE CHOISIT, DEPUIS LE 2026-09-14 : il n'a plus de defaut, et « Suivant » est garde tant
  // qu'aucune des trois entrees n'est cochee. Ce parcours traversait l'etape sans rien y toucher.
  await page.getByRole('radio', { name: 'WhatsApp', exact: true }).check();
  await page.getByRole('button', { name: 'Suivant' }).click(); // -> contenu
  await expect(page.getByTestId('etape-contenu')).toBeVisible();
  // ⚠️ Le cadre d'un étage est REPLIÉ tant qu'on ne l'ouvre pas : sans ce clic, le sélecteur de modèle
  // n'est pas monté, et l'échec ressemble à un modèle manquant plutôt qu'à un panneau fermé.
  await page.getByRole('button', { name: /Étage 1/ }).click();
  await page.getByTestId('modele-1').selectOption('promo_rentree');
  await page.getByRole('button', { name: 'Suivant' }).click(); // -> audience

  await expect(page.getByTestId('etape-audience')).toBeVisible();
  await expect(page.getByTestId('audience-compte')).toHaveText(/3 contacts retenus/);
  await page.getByRole('button', { name: 'Vider' }).click();
  await page.getByTestId('destinataires-liste').getByRole('checkbox').nth(0).check();
  await page.getByTestId('destinataires-liste').getByRole('checkbox').nth(1).check();
  await expect(page.getByTestId('audience-compte')).toHaveText(/2 contacts retenus/);

  await page.getByRole('button', { name: 'Suivant' }).click(); // -> recap
  await page.getByTestId('bouton-lancer').click();
  await expect(page.getByTestId('recap-lancee')).toBeVisible();

  expect(creations).toHaveLength(1);
  expect(creations[0]!.contactIds).toEqual(['c1', 'c2']);
  // ⚠️ ET SURTOUT PAS LES DEUX : le serveur refuse une création qui porte une liste ET des filtres, et
  // laisser passer les filtres ici viserait tout l'espace pendant que l'écran annonce deux personnes.
  expect(creations[0]!.contactTarget).toBeUndefined();
});

/**
 * L'ONGLET « SHOPIFY » DE L'AUDIENCE (spec du 2026-11-21, lot 1) : pas un import, la même liste filtrée, volet Shopify
 * ouvert. 🔴 Ce que ces cas protègent : un onglet qui garderait ses propres filtres, ou un compte qui ne se calculerait
 * pas sous cet onglet, annoncerait un nombre et en enverrait un autre.
 */
test.describe('l onglet Shopify de l audience', () => {
  const COMMANDES = { key: 'segment_commandes', op: 'segment', value: '{"min":2}' };

  test('sans boutique, pas d onglet Shopify, et pas de volet', async ({ page }) => {
    await monter(page, { boutique: null });
    await expect(page.getByTestId('destinataires-liste')).toBeVisible();
    await expect(page.getByTestId('audience-source-shopify')).toHaveCount(0);
    await expect(page.getByTestId('filtres-shopify')).toHaveCount(0);
  });

  test('avec une boutique : la meme liste, le volet ouvert, le meme compte', async ({ page }) => {
    await monter(page, { boutique: { coupeeLe: null } });
    await expect(page.getByTestId('audience-compte')).toHaveText(/3 contacts retenus/);
    // Sous « Liste de contacts », le volet reste replié.
    await expect(page.getByTestId('filtres-shopify')).not.toHaveAttribute('open', '');
    await page.getByTestId('audience-source-shopify').click();
    await expect(page.getByTestId('audience-source-shopify')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('filtres-shopify')).toHaveAttribute('open', '');
    await expect(page.getByTestId('filtre-commandes-min')).toBeVisible();
    await expect(page.getByTestId('destinataires-liste')).toBeVisible();
    // Le pied dit le nombre visé, jamais la phrase des imports.
    await expect(page.getByTestId('audience-compte')).toHaveText(/3 contacts retenus/);
  });

  test('🔴 les filtres restent d un onglet a l autre', async ({ page }) => {
    await monter(page, { boutique: { coupeeLe: null } });
    await page.getByTestId('audience-source-shopify').click();
    await page.getByTestId('filtre-commandes-min').fill('2');
    await page.getByRole('button', { name: 'Liste de contacts', exact: true }).click();
    await expect(page.getByTestId('filtre-commandes-min')).toHaveValue('2');
    await page.getByTestId('audience-source-shopify').click();
    await expect(page.getByTestId('filtre-commandes-min')).toHaveValue('2');
  });

  test('boutique coupee : l onglet reste cliquable et l aide date la coupure', async ({ page }) => {
    await monter(page, { boutique: { coupeeLe: '2026-11-15T10:00:00.000Z' } });
    const bouton = page.getByTestId('audience-source-shopify');
    await expect(bouton).toBeEnabled();
    await expect(bouton).toHaveAttribute('title', /Boutique débranchée le 15\/11\/2026/);
    await bouton.click();
    await expect(page.getByTestId('filtres-achats-suivi')).toContainText('Boutique débranchée le');
  });

  // Un brouillon repris montre ce qui filtre : un volet fermé cacherait pourquoi la liste a maigri.
  test('un brouillon qui porte un critere Shopify ouvre le volet, meme sous Liste de contacts', async ({ page }) => {
    await monter(page, {
      boutique: { coupeeLe: null },
      brouillon: { source: 'crm', webhookId: '', filtres: { fieldFilters: [COMMANDES] }, toutFiltre: true, selected: [], exclus: [] },
    });
    await expect(page.getByTestId('filtres-shopify')).toHaveAttribute('open', '', { timeout: 15_000 });
    await expect(page.getByTestId('filtre-commandes-min')).toHaveValue('2');
    await expect(page.getByTestId('audience-source-shopify')).toHaveAttribute('aria-pressed', 'false');
  });

  // 🔴 Un brouillon qui porte un bouton prêt (lot 4) le garde visible, même à zéro : sinon on ne pourrait plus le retirer.
  test('un brouillon qui porte un bouton pret le montre meme a zero, et un clic le retire', async ({ page }) => {
    const ECRIT = { key: 'segment_ecrit_sans_commande', op: 'segment', value: 'true' };
    await monter(page, {
      boutique: { coupeeLe: null }, boutons: { ecritSansCommande: 0, clicSansCommande: 0 },
      brouillon: { source: 'shopify', webhookId: '', filtres: { fieldFilters: [ECRIT] }, toutFiltre: true, selected: [], exclus: [] },
    });
    await expect(page.getByTestId('filtre-bouton-ecrit')).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
    await expect(page.getByTestId('filtre-bouton-ecrit-compte')).toHaveText(/·\s*0$/);
    await expect(page.getByTestId('filtre-bouton-clic')).toHaveCount(0);
    // Retiré et à zéro, il disparaît : un bouton à zéro ne se montre pas.
    await page.getByTestId('filtre-bouton-ecrit').click();
    await expect(page.getByTestId('filtre-bouton-ecrit')).toHaveCount(0);
  });

  test('un brouillon repris sous l onglet Shopify y revient', async ({ page }) => {
    await monter(page, {
      boutique: { coupeeLe: null },
      brouillon: { source: 'shopify', webhookId: '', filtres: {}, toutFiltre: true, selected: [], exclus: [] },
    });
    await expect(page.getByTestId('audience-source-shopify')).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
    await expect(page.getByTestId('filtres-shopify')).toHaveAttribute('open', '');
  });

  test('🔴 ce qui part depuis l onglet Shopify : les filtres, critere de commande compris', async ({ page }) => {
    const creations: Array<Record<string, unknown>> = [];
    await monter(page, { etape: 'nom', creations, boutique: { coupeeLe: null } });
    await page.getByLabel('Nom de la campagne').fill('Essai Shopify');
    await page.getByRole('button', { name: 'Suivant' }).click();
    await page.getByRole('radio', { name: 'WhatsApp', exact: true }).check();
    await page.getByRole('button', { name: 'Suivant' }).click();
    await page.getByRole('button', { name: /Étage 1/ }).click();
    await page.getByTestId('modele-1').selectOption('promo_rentree');
    await page.getByRole('button', { name: 'Suivant' }).click();

    await page.getByTestId('audience-source-shopify').click();
    await page.getByTestId('filtre-commandes-min').fill('2');
    await expect(page.getByTestId('audience-compte')).toHaveText(/3 contacts retenus/);
    await page.getByRole('button', { name: 'Suivant' }).click();
    await page.getByTestId('bouton-lancer').click();
    await expect(page.getByTestId('recap-lancee')).toBeVisible();

    expect(creations).toHaveLength(1);
    expect(creations[0]!.contactIds).toBeUndefined();
    const cible = creations[0]!.contactTarget as { filters?: { fieldFilters?: unknown[] } } | undefined;
    expect(cible?.filters?.fieldFilters).toEqual([COMMANDES]);
  });
});
