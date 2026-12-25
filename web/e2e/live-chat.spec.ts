import { test, expect, type Page } from './aide/test';
import { pasDeDebordement } from './aide/largeur';
import { mockAccueil } from './support/accueil';
import { LANGUES } from '../lib/partage/langues';

/**
 * LE LIVE CHAT DANS LA CONSOLE (Julien, 2026-12-24) : un canal de plus pour qui a déjà WhatsApp, jamais une question du tunnel d'inscription.
 * Il paraît dans « Canaux et services », dans la barre, sur la page des widgets et dans les formulaires, là seulement où l'API le dit permis
 * (`chatDuSite`). Un espace sans numéro, que nous ouvrons à la main, a les mêmes écrans. Le serveur est simulé.
 */
const LE = '2026-12-24T10:00:00.000Z';
const SANS_NUMERO = { hasNumber: false, phoneNumberId: null, number: null, numberStatus: null, codeVerificationStatus: null, status: { dot: 'grey', label: 'Aucun numéro', reason: 'Aucun numéro connecté.' } };
const CONSOLE = ['inbox', 'scenarios', 'statistiques', 'agent_meta', 'aide', 'assistants', 'email', 'console'];
const LIMITES = {
  utilisateurs: 3, admins: 2, contacts: 5000, envoisModelesMois: null, automations: null, suppressionsJour: null, adressesWebhook: 5,
  journalWebhooksJours: 30, conservationJours: 90, commissionPct: 20, badge: false, numeroInclus: true,
};
const WIDGET = {
  id: '0b0e6f3e-7a55-4c57-9d3b-3a5d5c0f8a11', code: 'w8k2p', nom: 'Bulle du site', phrase: 'Bonjour, réf. 1a2b3c4d', devenir: null, workflowId: null,
  couleur: '#25d366', position: 'bas_droite', libelle: null, avatarUrl: null, badge: true, actif: true, maxParHeure: null, createdAt: LE, updatedAt: LE,
  adresseScript: 'https://api.exemple.fr/widget/w8k2p.js', balise: '<script src="https://api.exemple.fr/widget/w8k2p.js" async></script>', waMeUrl: null, scenarioSupprime: false,
  chat: { ouvre: 'site', reglage: { nom: 'Boutique X', accueil: 'Que cherchez-vous ?', phrases: [], whatsapp: false, confidentialite: null }, essai: 'https://api.exemple.fr/chat/w8k2p/essai' },
};

type Etat = {
  /** L'API dit le Live Chat permis à cet espace. */
  permis?: true;
  numero?: true;
  /** Une bulle allumée l'ouvre. */
  ouvert?: true;
  /** En Free ; absent : un Pro dont l'essai attend la connexion du numéro. */
  free?: true;
  formulaires?: Array<Record<string, unknown>>;
};

async function monter(page: Page, etat: Etat = {}) {
  const ajoutes: string[] = [];
  let formulaires = etat.formulaires ?? [];
  await mockAccueil(page, { account: etat.numero ? undefined : SANS_NUMERO, inscription: { complete: {} } });
  await page.route((url) => url.pathname.startsWith('/api/backend/'), async (route) => {
    const chemin = new URL(route.request().url()).pathname;
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin.endsWith('/widgets')) return json({ widgets: etat.ouvert ? [WIDGET] : [], limite: 1, ...(etat.permis ? { chat: true, ...(etat.numero ? { whatsapp: true } : {}) } : {}) });
    if (chemin.endsWith('/demarrage')) return json({ numero: etat.numero === true, outil: false, scenarioOuCampagne: false, agent: false, bulle: etat.ouvert === true, ...(etat.permis && etat.ouvert ? { chat: true } : {}) });
    if (chemin.endsWith('/accueil/volumes')) return json({ jours: 30, whatsapp: { envoyes: 12, recus: 9 }, rcs: { envoyes: 0, recus: 0 }, ...(etat.ouvert ? { site: { envoyes: 4, recus: 7 } } : {}) });
    if (chemin.endsWith('/workflows')) return etat.free ? json({ error: 'La console complète. Passez en Pro.', code: 'plan_feature_unavailable', fonction: 'console' }, 402) : json({ workflows: [] });
    if (/\/flows\/[^/]+\/whatsapp$/.test(chemin)) {
      const id = chemin.split('/').at(-2)!;
      ajoutes.push(id);
      formulaires = formulaires.map((f) => (f.id === id ? { ...f, metaId: '7777777777777777' } : f));
      return json({ id, metaId: '7777777777777777' });
    }
    if (chemin.endsWith('/flows')) return json({ flows: formulaires });
    if (chemin.endsWith('/credit-whatsapp/etat')) return json({ etat: 'a_prendre', enVente: false });
    if (chemin.endsWith('/offre')) {
      return json({
        offre: etat.free ? 'base' : 'pro', fonctions: etat.free ? [] : CONSOLE, limites: LIMITES, usage: { envoisModelesMois: null, contacts: 0, automations: 0, membres: 1 },
        grille: { free: { fonctions: [], limites: LIMITES }, pro: { fonctions: CONSOLE, limites: LIMITES }, entreprise: { fonctions: [...CONSOLE, 'widget_personnalise', 'hubspot'], limites: LIMITES } },
        prixPro: { moisCentimes: 4900, anCentimes: 49000 }, prixSolo: null,
        essai: etat.free || etat.numero ? null : { jours: 14, joursSolo: 7, possible: true, finLe: null, formule: 'pro', enAttente: true },
        sieges: null, suiteDuNumero: null, abonnement: null, upgradeUrl: 'https://console.e2e.test/offre', ongletCreditWhatsapp: false,
        ...(etat.permis ? { chatDuSite: true } : {}),
      });
    }
    return route.fallback();
  });
  return { ajoutes };
}

const contenu = (page: Page) => page.locator('main');

test.describe('le tunnel d’inscription', () => {
  test('🔴 il ne dit pas un mot du Live Chat, même là où il est permis : chaque page est la même, au caractère près', async ({ page, context }) => {
    const permise = await context.newPage();
    await monter(page);
    await monter(permise, { permis: true, ouvert: true });
    for (const [adresse, repere] of [['/connecter-whatsapp?suite=demarrer', 'qui-regle-meta'], ['/demarrer', 'demarrer-numero']] as const) {
      const lus: string[] = [];
      for (const p of [page, permise]) {
        const offre = p.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/offre'));
        await p.goto(adresse);
        await offre;
        await expect(p.getByTestId(repere)).toBeVisible();
        if (adresse === '/demarrer') await expect(p.getByTestId('demarrer-connecter-numero')).toBeVisible();
        else await expect(p.getByTestId('tunnel-formule')).toContainText('essai gratuit de 14 jours dès la connexion de votre numéro');
        lus.push(await contenu(p).innerText());
      }
      expect(lus[1], adresse).toBe(lus[0]);
      expect(lus[1], adresse).not.toMatch(/live chat|votre chat/i);
    }
    await permise.goto('/accueil');
    await expect(permise.getByText('Votre numéro WhatsApp n’est pas encore connecté')).toBeVisible();
    await expect(permise.getByTestId('continuer-mise-en-service')).toHaveAttribute('href', '/connecter-whatsapp');
  });
});

test.describe('un client qui a WhatsApp', () => {
  test('🔴 l’Accueil propose le Live Chat parmi les canaux ; ouvert, il dit ses messages, et l’interrupteur mène à son écran', async ({ page }) => {
    const etat: Etat = { permis: true, numero: true };
    await monter(page, etat);
    await page.goto('/accueil');
    const carte = page.getByTestId('canal-chat');
    await expect(carte).toContainText('Live Chat');
    await expect(page.getByTestId('canal-chat-etat')).toHaveText('Fermé. L’allumer ouvre l’écran où il se crée.');
    etat.ouvert = true;
    await page.reload();
    await expect(page.getByTestId('canal-chat-etat')).toHaveText('Ouvert : ses messages arrivent dans votre Inbox, comme ceux de WhatsApp.');
    await expect(page.getByTestId('canal-chat-chiffre')).toContainText('4');
    await expect(page.getByTestId('canal-chat-chiffre')).toContainText('7');
    await page.getByTestId('canal-chat-toggle').click();
    await page.waitForURL('**/widgets');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Widgets et Live Chat');
    await expect(page.getByTestId('widget-w8k2p')).toContainText('Ouvre le Live Chat sur votre site.');
  });

  test('🔴 là où l’API ne le dit pas permis, rien n’en parle : ni carte, ni barre, ni titre', async ({ page }) => {
    await monter(page, { numero: true });
    await page.goto('/accueil');
    await expect(page.getByTestId('canal-numero')).toBeVisible();
    await expect(page.getByTestId('canal-chat')).toHaveCount(0);
    await page.goto('/widgets');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Widget WhatsApp');
    await expect(page.locator('body')).not.toContainText('Live Chat');
  });

  test('🔴 en Free, la page qui le règle s’ouvre, sans « Qui répond » ni les scénarios que son offre n’a pas', async ({ page }) => {
    await monter(page, { permis: true, numero: true, ouvert: true, free: true });
    await page.goto('/widgets');
    await expect(page.getByTestId('widgets-liste')).toContainText('Bulle du site');
    await expect(page.getByTestId('widgets-erreur')).toHaveCount(0);
    await page.getByRole('button', { name: 'Modifier' }).click();
    await expect(page.getByText('Quand on clique sur la bulle')).toBeVisible();
    await expect(page.getByText('Qui répond', { exact: true })).toHaveCount(0);
  });
});

test.describe('les formulaires', () => {
  const champ = { kind: 'field', key: 'ville', label: 'Ville', type: 'text', required: true };
  const formulaire = (id: string, name: string) => ({ id, name, status: 'PUBLISHED', fields: [champ], screens: [{ elements: [champ] }], cta: null, createdAt: LE });
  const SITE = `site_${'a'.repeat(32)}`;

  test('🔴 un espace que nous avons ouvert sans numéro : « Live Chat seulement », et rien qui passe par Meta', async ({ page }) => {
    await monter(page, { permis: true, ouvert: true, formulaires: [formulaire(SITE, 'Contact')] });
    await page.goto('/flows');
    await expect(page.getByTestId(`formulaire-site-${SITE}`)).toHaveText('Live Chat seulement');
    for (const absent of ['Rafraîchir', 'Créer en JSON', 'JSON', 'Ajouter à WhatsApp']) await expect(page.getByRole('button', { name: absent, exact: true }), absent).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Créer un formulaire' })).toBeVisible();
  });

  test('🔴 son numéro connecté : « Ajouter à WhatsApp » l’y porte d’un clic, et la pastille s’en va', async ({ page }) => {
    const { ajoutes } = await monter(page, { permis: true, ouvert: true, numero: true, formulaires: [formulaire(SITE, 'Contact'), formulaire('111', 'Avis')] });
    await page.goto('/flows');
    await expect(page.getByRole('button', { name: 'Rafraîchir' })).toBeVisible();
    await expect(page.getByTestId('formulaire-whatsapp-111')).toHaveCount(0);
    await page.getByTestId(`formulaire-whatsapp-${SITE}`).click();
    await expect(page.getByTestId('flows-note-rafraichissement')).toContainText('« Contact » s’ouvre maintenant aussi dans WhatsApp');
    await expect(page.getByTestId(`formulaire-site-${SITE}`)).toHaveCount(0);
    expect(ajoutes).toEqual([SITE]);
  });
});

test('🔴 au téléphone, sur tablette et sur ordinateur, dans les sept langues : rien ne déborde', async ({ page }) => {
  test.setTimeout(120_000);
  const formulaire = { id: `site_${'a'.repeat(32)}`, name: 'Contact', status: 'PUBLISHED', fields: [], screens: [], cta: null, createdAt: LE };
  await monter(page, { permis: true, numero: true, ouvert: true, formulaires: [formulaire] });
  for (const langue of LANGUES) {
    await page.addInitScript((l) => window.localStorage.setItem('mba_locale', l), langue);
    for (const [adresse, repere] of [['/accueil', 'canal-chat'], ['/widgets', 'widget-w8k2p'], ['/flows', `formulaire-whatsapp-${formulaire.id}`]] as const) {
      await page.goto(adresse);
      const bloc = page.getByTestId(repere);
      await expect(bloc, `${langue}, ${adresse}`).toBeVisible();
      // Le dictionnaire est arrivé : la phrase française a disparu.
      if (langue !== 'fr') await expect(page.locator('body'), `${langue}, ${adresse}`).not.toContainText(/Ouvre le Live Chat|Ouvert : ses messages|Ajouter à WhatsApp/);
      if (adresse === '/widgets') {
        await bloc.getByRole('button').nth(1).click(); // « Modifier » : le formulaire de réglage s'ouvre au-dessus de la carte
        await expect(page.getByTestId('widget-formulaire'), langue).toBeVisible();
      }
      for (const width of [360, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await pasDeDebordement(page);
        const sortis = await bloc.evaluate((b) => [...b.querySelectorAll('button, a, p, h2, h3, span')]
          .filter((e) => e.getBoundingClientRect().right > b.getBoundingClientRect().right + 1).map((e) => e.textContent));
        expect(sortis, `${langue}, ${adresse}, ${width} px`).toEqual([]);
      }
    }
  }
});
