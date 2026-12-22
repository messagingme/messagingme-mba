import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { pasDeDebordement } from './aide/largeur';
import { REGLAGES, TOTAL } from './aide/proposition';
import { test, expect } from './aide/test';
import { calculer, type ReglagesPage } from '../lib/partage/proposition';

/**
 * LA PAGE D'UNE PROPOSITION, TELLE QUE LE CLIENT L'OUVRE (`site/devis/`, que la vitrine sert sous `/devis/<nom>/`).
 * Ses fichiers sont lus sur le disque et l'API est simulée : ni la console ni la production ne sont appelées. Le calcul
 * a ses propres tests (`tests/proposition-calcul.test.ts`) ; ici, ce que le client voit bouger quand il tape.
 */
const SITE = resolve(__dirname, '../../site');
const MOT_DE_PASSE = 'Exemple-1234-5678';
const ENTREPRISE = 'Exemple & Fils <test>';
const CODE_EQUIPE = 'Code-Invente';
const DEVIS = { numero: 'D-2031-001', montantMicroEur: 5_170_000_000, ecritLe: '2031-01-15T09:00:00.000Z', aJour: true };

/** L'API de papier : ce qu'elle rend se change en cours de test, comme si quelqu'un enregistrait dans `/ops`. */
async function visiter(page: Page, reglages: ReglagesPage = REGLAGES) {
  const api = {
    jetons: ['jeton-1'],
    page: {
      nom: 'exemple', entreprise: ENTREPRISE, version: 1, reglages: structuredClone(reglages), hypotheses: {} as Record<string, unknown>,
      devis: null as typeof DEVIS | null,
      logo: null as string | null, documents: [] as Array<{ id: string; titre: string; groupe: string }>,
    },
    /** Ce que rendent les routes du logo et des documents. */
    logo: { statut: 200, contentType: 'image/svg+xml', body: '' },
    pdf: { statut: 200, body: '%PDF-1.7 politique' },
    demandes: [] as Array<{ codeEquipe: string; hypotheses: Record<string, unknown> }>,
    /** Ce que la prochaine demande de devis reçoit à la place d'un devis. */
    refus: null as { statut: number; error: string } | null,
    enregistrer(changer: (r: ReglagesPage) => void) { changer(this.page.reglages); this.page.version += 1; },
  };
  await page.route('**/*', async (route) => {
    const requete = route.request();
    const { pathname } = new URL(requete.url());
    const json = (corps: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(corps) });
    if (pathname === '/propositions/exemple/ouvrir') {
      if ((requete.postDataJSON() as { motDePasse: string }).motDePasse !== MOT_DE_PASSE) return json({ error: 'refus' }, 401);
      return json({ jeton: api.jetons.at(-1), page: api.page });
    }
    if (pathname.startsWith('/propositions/exemple')) {
      if (!api.jetons.includes(requete.headers().authorization?.replace('Bearer ', '') ?? '')) return json({ error: 'refus' }, 401);
      if (pathname.endsWith('/devis.pdf')) return route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.7 inventé' });
      if (pathname.endsWith('/logo')) return api.logo.statut === 200 ? route.fulfill(api.logo) : json({ error: 'panne' }, api.logo.statut);
      if (pathname.includes('/documents/')) {
        return api.pdf.statut === 200 ? route.fulfill({ contentType: 'application/pdf', body: api.pdf.body }) : json({ error: 'Ce document n’est plus disponible.' }, api.pdf.statut);
      }
      if (pathname.endsWith('/devis')) {
        const demande = requete.postDataJSON() as (typeof api.demandes)[number];
        api.demandes.push(demande);
        if (demande.codeEquipe !== CODE_EQUIPE) return json({ error: 'Le code de l’équipe est incorrect.', code: 'code_equipe' }, 403);
        if (api.refus) return json({ error: api.refus.error }, api.refus.statut);
        api.page.devis = { ...DEVIS, montantMicroEur: calculer(api.page.reglages, demande.hypotheses).totalMicroEur };
        api.page.hypotheses = demande.hypotheses;
      }
      return json({ page: api.page });
    }
    const fichier = resolve(SITE, pathname === '/devis/exemple/' ? 'devis/index.html' : `.${pathname}`);
    return existsSync(fichier) ? route.fulfill({ path: fichier }) : route.abort();
  });
  await page.goto('/devis/exemple/');
  return api;
}
async function entrer(page: Page) {
  await page.locator('#mot-de-passe').fill(MOT_DE_PASSE);
  await page.getByRole('button', { name: 'Ouvrir la proposition' }).click();
}
/** La page se relit chaque minute, et au retour sur l'onglet : c'est ce retour qu'on joue. */
const relire = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
const total = (page: Page) => page.locator('#total');
const deplier = (page: Page, partie: string) => page.locator('summary', { hasText: partie }).click();

test('la porte ne nomme personne, et le mot de passe ouvre sur le total de `/ops`', async ({ page }) => {
  await visiter(page);
  await expect(page.locator('#porte')).toBeVisible();
  await expect(page.locator('img:visible')).toHaveCount(1);
  await expect(page.locator('body')).not.toContainText('Exemple');

  await page.locator('#mot-de-passe').fill('Exemple-0000-0000');
  await page.getByRole('button', { name: 'Ouvrir la proposition' }).click();
  await expect(page.getByRole('alert')).toHaveText('Mot de passe incorrect, ou page inexistante.');

  await entrer(page);
  await expect(page.locator('#porte')).toBeHidden();
  await expect(page.locator('#client')).toHaveText(ENTREPRISE);
  await expect(total(page)).toHaveText(TOTAL);
  // Les trois parties s'ouvrent repliées, et le mot de passe ne se redemande pas au rechargement.
  await expect(page.locator('details')).toHaveCount(3);
  await expect(page.locator('details[open]')).toHaveCount(0);
  await page.reload();
  await expect(total(page)).toHaveText(TOTAL);
});

test('🔴 « 12 » se tape « 1 » puis « 12 » : la mise en place ne se perd pas en route', async ({ page }) => {
  await visiter(page);
  await entrer(page);
  const duree = page.locator('#dureeTotale');
  await duree.fill('');
  await duree.press('1');
  // Un seul mois : plus de place pour la mise en place, le temps de la frappe.
  await expect(page.locator('#miseEnPlace')).toHaveValue('0');
  await duree.press('2');
  await expect(page.locator('#miseEnPlace')).toHaveValue('1');
  await expect(page.locator('#exploitation')).toHaveValue('11');
  await expect(total(page)).toHaveText('8 290,00 €');
});

test('🔴 un mois ajouté à l’exploitation y reste, même quand la durée d’un mois avait effacé la mise en place', async ({ page }) => {
  await visiter(page);
  await entrer(page);
  await page.locator('#dureeTotale').fill('1');
  await page.getByRole('button', { name: 'Augmenter : Exploitation' }).click();
  await expect(page.locator('#exploitation')).toHaveValue('2');
  await expect(page.locator('#miseEnPlace')).toHaveValue('0');
  await expect(page.locator('#dureeTotale')).toHaveValue('2');
});

test('🔴 des inclus baissés dans `/ops` ne facturent rien à qui n’y a pas touché, et un prix changé s’applique seul', async ({ page }) => {
  const api = await visiter(page);
  await entrer(page);
  await deplier(page, 'Messages WhatsApp');
  await page.locator('#cas-promo-volumeAnnuel').fill('24.000');
  await expect(total(page)).toHaveText('5 440,00 €');

  api.enregistrer((r) => { r.licence.utilisateursInclus = 3; r.licence.prixMensuelMicroEur = 350_500_000; });
  await relire(page);
  // 151,50 € de licence en plus sur trois mois, aucun utilisateur facturé, et le volume réglé est gardé.
  await expect(total(page)).toHaveText('5 591,50 €');
  await deplier(page, 'Licence');
  await expect(page.locator('#utilisateurs')).toHaveValue('3');
  await expect(page.locator('#cas-promo-volumeAnnuel')).toHaveValue(/^24\s000$/);
});

test('un champ cliqué mais pas tapé suit un départ changé dans `/ops` ; ce qui se tape reste, et le clavier garde sa place', async ({ page }) => {
  const api = await visiter(page);
  await entrer(page);
  const duree = page.locator('#dureeTotale');
  await duree.click();
  api.enregistrer((r) => { r.calendrier.dureeTotale = 6; });
  await relire(page);
  await expect(duree).toHaveValue('6');
  await expect(duree).toBeFocused();
  await duree.fill('9');
  api.enregistrer((r) => { r.calendrier.dureeTotale = 5; });
  await relire(page);
  await expect(page.locator('#total-sous')).toContainText('9 mois');
  await expect(duree).toHaveValue('9');
  await expect(duree).toBeFocused();

  const plus = page.getByRole('button', { name: 'Augmenter : Durée totale du projet' });
  await plus.click();
  api.enregistrer((r) => { r.licence.prixMensuelMicroEur = 400_000_000; });
  await relire(page);
  await expect(page.locator('#licence-sous')).toContainText('400 € par mois');
  await expect(plus).toBeFocused();
});

test('🔴 un accès expiré redemande le mot de passe, sans perdre les réglages en cours', async ({ page }) => {
  const api = await visiter(page);
  await entrer(page);
  await deplier(page, 'Licence');
  await page.getByRole('button', { name: 'Augmenter : Utilisateurs' }).click();
  await expect(total(page)).toHaveText('5 260,00 €');

  api.jetons = ['jeton-2'];
  await relire(page);
  await expect(page.locator('#porte')).toBeVisible();
  await expect(page.locator('#proposition')).toBeHidden();
  await expect(page.getByRole('alert')).toContainText('vos réglages sont gardés');
  await entrer(page);
  await expect(total(page)).toHaveText('5 260,00 €');
  await expect(page.locator('#utilisateurs')).toHaveValue('6');
});

test('🔴 un navigateur qui interdit le stockage (cookies bloqués) : la porte s’affiche, et le mot de passe ouvre', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'sessionStorage', { get() { throw new DOMException('interdit', 'SecurityError'); } }));
  const api = await visiter(page);
  await expect(page.locator('#porte')).toBeVisible();
  await entrer(page);
  await expect(total(page)).toHaveText(TOTAL);
  api.jetons = ['jeton-2'];
  await relire(page);
  await expect(page.locator('#porte')).toBeVisible();
});

test('une coupure de réseau ne ferme pas la page, et la porte le dit au lieu d’accuser le mot de passe', async ({ page }) => {
  await visiter(page);
  await page.route('**/propositions/**', (route) => route.abort());
  await entrer(page);
  await expect(page.getByRole('alert')).toContainText('momentanément indisponible');
  await page.unroute('**/propositions/**');
  await entrer(page);
  await expect(total(page)).toHaveText(TOTAL);
  await page.route('**/propositions/**', (route) => route.abort());
  await relire(page);
  await expect(total(page)).toHaveText(TOTAL);
  await expect(page.locator('#porte')).toBeHidden();
});

test.describe('le devis', () => {
  const generer = (page: Page) => page.getByRole('button', { name: 'Générer un nouveau devis' });
  const pdf = (page: Page) => page.getByRole('button', { name: 'Télécharger le PDF' });
  const dernier = (page: Page) => page.locator('#devis-dernier');

  test('se génère avec le code de l’équipe, et son PDF se télécharge aussitôt', async ({ page }) => {
    const api = await visiter(page);
    await entrer(page);
    await expect(dernier(page)).toHaveText('Aucun devis pour l’instant.');
    await expect(pdf(page)).toBeHidden();
    await expect(generer(page)).toHaveClass(/gris/);
    await page.locator('#dureeTotale').fill('5');

    await generer(page).click();
    const code = page.getByLabel('Code Messaging Me');
    await expect(code).toBeFocused();
    expect(api.demandes).toEqual([]);
    await code.fill('Code-Faux');
    await expect(generer(page)).not.toHaveClass(/gris/);
    await code.press('Enter');
    await expect(page.locator('#devis-msg')).toHaveText('Le code de l’équipe est incorrect.');
    await expect(code).toHaveValue('');

    await code.fill(CODE_EQUIPE);
    const telecharge = page.waitForEvent('download');
    await generer(page).click();
    expect((await telecharge).suggestedFilename()).toBe('Devis-D-2031-001.pdf');
    // Un mois de licence et ses messages en plus : le devis dit le total affiché.
    await expect(dernier(page)).toContainText('D-2031-001');
    await expect(dernier(page)).toContainText((await total(page).textContent())!);
    await expect(page.locator('#devis-etat')).toBeEmpty();
    // Seulement ce que le client a touché, donc aucun prix ; et le code ne se redemande pas.
    expect(api.demandes.at(-1)).toEqual({ codeEquipe: CODE_EQUIPE, hypotheses: { dureeTotale: 5 } });
    await expect(code).toBeHidden();
    const second = page.waitForEvent('download');
    await generer(page).click();
    await second;
    expect(api.demandes).toHaveLength(3);
  });

  test('la page s’ouvre sur ses réglages ; en bouger un le dit, et le PDF reste celui du devis', async ({ page }) => {
    const api = await visiter(page);
    api.page.hypotheses = { utilisateurs: 6 };
    api.page.devis = { ...DEVIS, montantMicroEur: 5_260_000_000 };
    await entrer(page);
    await expect(total(page)).toHaveText('5 260,00 €');
    await expect(dernier(page)).toContainText(/5\s260,00\s€/);
    await expect(page.locator('#devis-etat')).toBeEmpty();
    await page.locator('#dureeTotale').fill('6');
    await expect(page.locator('#devis-etat')).toHaveText('Vos réglages ne sont plus ceux de ce devis : leur total est différent.');
    await expect(pdf(page)).toBeVisible();
  });

  test('🔴 un prix changé que le devis n’a pas encore suivi : ni montant, ni PDF', async ({ page }) => {
    const api = await visiter(page);
    api.page.devis = { ...DEVIS };
    await entrer(page);
    await expect(pdf(page)).toBeVisible();
    // La page n'a pas changé de version : seul le devis a pris du retard.
    api.page.devis.aJour = false;
    await relire(page);
    await expect(page.locator('#devis-etat')).toHaveText('Ce devis est en cours de mise à jour.');
    await expect(pdf(page)).toBeHidden();
    await expect(dernier(page)).not.toContainText('€');
  });

  test('🔴 un devis généré par un collègue s’affiche sans bousculer les réglages en cours, et propose les siens', async ({ page }) => {
    const api = await visiter(page);
    await entrer(page);
    await page.locator('#dureeTotale').fill('6');
    const avant = (await total(page).textContent())!;
    api.page.hypotheses = { utilisateurs: 6 };
    api.page.devis = { ...DEVIS, montantMicroEur: 5_260_000_000 };
    await relire(page);
    await expect(dernier(page)).toContainText('D-2031-001');
    await expect(total(page)).toHaveText(avant);
    await page.getByRole('button', { name: 'Reprendre ses réglages' }).click();
    await expect(total(page)).toHaveText('5 260,00 €');
    await expect(page.locator('#dureeTotale')).toHaveValue('4');
    await expect(page.locator('#devis-msg')).toBeEmpty();
    // Repris, il ne se repropose pas à la relecture suivante.
    await relire(page);
    await expect(page.getByRole('button', { name: 'Reprendre ses réglages' })).toBeHidden();
  });

  test('🔴 une lecture partie avant la génération ne ramène pas l’ancien devis', async ({ page }) => {
    await visiter(page);
    await entrer(page);
    let liberer = () => undefined as void;
    const retenue = new Promise<void>((r) => { liberer = r; });
    let retenir = true;
    await page.route('**/propositions/exemple', async (route) => {
      if (!retenir) return route.fallback();
      retenir = false;
      await retenue;
      // Ce que l'API avait lu avant la génération.
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ page: { nom: 'exemple', entreprise: ENTREPRISE, version: 1, reglages: REGLAGES, hypotheses: {}, devis: null } }) });
    });
    const ancienne = page.waitForResponse('**/propositions/exemple');
    await relire(page);
    await generer(page).click();
    await page.getByLabel('Code Messaging Me').fill(CODE_EQUIPE);
    await page.getByLabel('Code Messaging Me').press('Enter');
    await expect(dernier(page)).toContainText('D-2031-001');
    liberer();
    await (await ancienne).finished();
    await page.evaluate(() => new Promise((r) => { setTimeout(r, 50); }));
    await expect(dernier(page)).toContainText('D-2031-001');
  });

  test('un refus se lit tel quel, un accès expiré rouvre la porte, et le code reste retenu', async ({ page }) => {
    const api = await visiter(page);
    await entrer(page);
    api.refus = { statut: 409, error: 'Ce devis est accepté : il ne change plus.' };
    await generer(page).click();
    await page.getByLabel('Code Messaging Me').fill(CODE_EQUIPE);
    await page.getByLabel('Code Messaging Me').press('Enter');
    await expect(page.locator('#devis-msg')).toHaveText('Ce devis est accepté : il ne change plus.');
    await expect(generer(page)).toBeEnabled();

    api.jetons = ['jeton-2'];
    await generer(page).click();
    await expect(page.locator('#porte')).toBeVisible();
    await entrer(page);
    api.refus = null;
    const telecharge = page.waitForEvent('download');
    await generer(page).click();
    await telecharge;
    await expect(dernier(page)).toContainText('D-2031-001');
  });
});

test.describe('le logo et les documents RSSI', () => {
  const dessin = (largeur: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${largeur}" height="50"><rect width="${largeur}" height="50"/></svg>`;
  const DOCUMENTS = [
    { id: 'd1', titre: 'Politique de sécurité', groupe: 'Politiques' },
    { id: 'd2', titre: 'Plan de reprise', groupe: 'Plans et procédures' },
    { id: 'd3', titre: 'Contrôle d’accès', groupe: 'Politiques' },
  ];
  const ouvrirDocuments = (page: Page) => page.getByRole('button', { name: /Documents pour votre RSSI/ }).click();

  test('un logo large remplace le nom ; un logo carré le laisse à côté ; retiré, le nom revient', async ({ page }) => {
    const api = await visiter(page);
    const logo = page.locator('#logo'), nom = page.locator('#client');
    Object.assign(api.page, { logo: 'a' });
    api.logo.body = dessin(200);
    await entrer(page);
    await expect(logo).toBeVisible();
    await expect(logo).toHaveAttribute('alt', ENTREPRISE);
    await expect(nom).toBeHidden();

    Object.assign(api.page, { logo: 'b' });
    api.logo.body = dessin(50);
    await relire(page);
    await expect(nom).toBeVisible();
    await expect(logo).toBeVisible();
    // Le nom est écrit à côté : un lecteur d'écran ne le dit pas deux fois.
    await expect(logo).toHaveAttribute('alt', '');

    Object.assign(api.page, { logo: null });
    await relire(page);
    await expect(logo).toBeHidden();
    await expect(nom).toBeVisible();
  });

  test('🔴 un logo illisible, ou un stockage en panne, laisse le nom ; le logo vient à la lecture suivante', async ({ page }) => {
    const api = await visiter(page);
    Object.assign(api.page, { logo: 'a' });
    api.logo.body = 'pas une image';
    await entrer(page);
    await expect(total(page)).toHaveText(TOTAL);
    await expect(page.locator('#client')).toBeVisible();
    await expect(page.locator('#logo')).toBeHidden();
    Object.assign(api.page, { logo: 'b' });
    api.logo.statut = 502;
    await relire(page);
    Object.assign(api.logo, { statut: 200, body: dessin(200) });
    await relire(page);
    await expect(page.locator('#logo')).toBeVisible();
  });

  test('les documents se lisent par thème, dans leur ordre, et se téléchargent à leur titre', async ({ page }) => {
    const api = await visiter(page);
    api.page.documents = DOCUMENTS;
    await entrer(page);
    await expect(page.locator('#rssi-ouvrir')).toContainText('3 documents de conformité en PDF');
    await ouvrirDocuments(page);
    const fenetre = page.getByRole('dialog', { name: 'Sécurité et conformité' });
    await expect(fenetre.locator('h3, .document')).toHaveText([
      'Politiques', /Politique de sécurité/, /Contrôle d’accès/, 'Plans et procédures', /Plan de reprise/,
    ]);
    const [recu] = await Promise.all([page.waitForEvent('download'), fenetre.getByRole('button', { name: /Contrôle d’accès/ }).click()]);
    expect(recu.suggestedFilename()).toBe('Contrôle d’accès.pdf');

    api.pdf.statut = 404;
    await fenetre.getByRole('button', { name: /Plan de reprise/ }).click();
    await expect(fenetre.getByRole('status')).toHaveText('Ce document n’est plus disponible.');
    // La relecture d'une page inchangée ne redessine pas la liste sous la main de qui la parcourt.
    await fenetre.getByRole('button', { name: /Plan de reprise/ }).focus();
    await relire(page);
    await expect(fenetre.getByRole('button', { name: /Plan de reprise/ })).toBeFocused();
    await fenetre.getByRole('button', { name: 'Fermer' }).click();
    await expect(fenetre).toBeHidden();
  });

  test('sans document, ou case décochée, le bouton n’est pas là ; décochée pendant la lecture, la fenêtre se ferme', async ({ page }) => {
    const api = await visiter(page);
    await entrer(page);
    await expect(total(page)).toHaveText(TOTAL);
    await expect(page.locator('#rssi-ouvrir')).toBeHidden();
    api.page.documents = DOCUMENTS.slice(0, 1);
    await relire(page);
    await expect(page.locator('#rssi-ouvrir')).toContainText('1 document de conformité en PDF');
    await ouvrirDocuments(page);
    api.page.documents = [];
    await relire(page);
    await expect(page.locator('#rssi')).toBeHidden();
    await expect(page.locator('#rssi-ouvrir')).toBeHidden();
  });

  test('🔴 un accès expiré devant les documents rouvre une porte où l’on peut taper', async ({ page }) => {
    const api = await visiter(page);
    api.page.documents = DOCUMENTS;
    await entrer(page);
    await ouvrirDocuments(page);
    api.jetons = ['jeton-2'];
    await page.locator('#rssi .document').first().click();
    await expect(page.locator('#refus')).toContainText('Votre accès a expiré');
    await entrer(page);
    await expect(total(page)).toHaveText(TOTAL);
    await expect(page.locator('#rssi')).toBeHidden();
  });
});

test('un service coupé au rechargement garde l’accès : la page s’ouvre d’elle-même quand il revient', async ({ page }) => {
  await visiter(page);
  await entrer(page);
  await expect(total(page)).toHaveText(TOTAL);
  await page.route('**/propositions/**', (route) => route.abort());
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('momentanément indisponible');
  await page.unroute('**/propositions/**');
  await relire(page);
  await expect(total(page)).toHaveText(TOTAL);
  await expect(page.locator('#porte')).toBeHidden();
});

test('tant que l’API tarde, la page dit qu’elle se charge', async ({ page }) => {
  await visiter(page);
  await expect(page.locator('#attente')).toBeHidden();
  await entrer(page);
  await expect(total(page)).toHaveText(TOTAL);
  let liberer = () => undefined as void;
  const retenue = new Promise<void>((r) => { liberer = r; });
  await page.route('**/propositions/**', async (route) => { await retenue; await route.fallback(); });
  await page.reload();
  await expect(page.locator('#attente')).toBeVisible();
  liberer();
  await expect(total(page)).toHaveText(TOTAL);
  await expect(page.locator('#attente')).toBeHidden();
});

test('au clavier et au lecteur d’écran : la page ouverte s’annonce, et la barre du total ne cache aucun réglage', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  await visiter(page);
  await entrer(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Construisez votre proposition WhatsApp' })).toBeFocused();
  // Un clic ne fait relire que le total, pas tout le récapitulatif.
  await expect(page.locator('#recap')).not.toHaveAttribute('aria-live');
  await expect(total(page)).toHaveAttribute('aria-live', 'polite');
  for (const partie of ['Mise en place', 'Licence', 'Messages WhatsApp']) await deplier(page, partie);
  await page.locator('#titre').focus();
  const caches: string[] = [];
  for (let i = 0; i < 60; i += 1) {
    await page.keyboard.press('Tab');
    const cache = await page.evaluate(() => {
      const actif = document.activeElement!, barre = document.querySelector('.flottant')!;
      const a = actif.getBoundingClientRect(), b = barre.getBoundingClientRect();
      return actif !== barre && actif !== document.body && a.bottom > b.top + 1 && a.top < b.bottom ? actif.id || actif.textContent : null;
    });
    if (cache) caches.push(cache);
  }
  expect(caches).toEqual([]);
});

test('les cas, les cartes et les options se lisent, et ce qui est inclus ne descend pas', async ({ page }) => {
  const reglages = structuredClone(REGLAGES);
  reglages.miseEnPlace.options = [{ id: 'renfort', nom: 'Renfort <i>technique</i>', joursParSemaine: 0 }];
  reglages.miseEnPlace.formation = { sessions: 2, heuresParSession: 1.5, prixHeureMicroEur: 80_000_000 };
  reglages.cas.push({ id: 'suivi', nom: 'Suivi', description: 'Chez {entreprise}', destinataires: 'acheteurs', categorie: 'utility', periode: 'mois',
    volumeAnnuel: 1200, delivrance: 100, reponse: 0, echanges: 0 });
  await visiter(page, reglages);
  await entrer(page);

  await deplier(page, 'Mise en place');
  await expect(page.locator('#cartes')).toContainText(`Atelier chez ${ENTREPRISE}`);
  await expect(page.getByText('Renfort <i>technique</i>').first()).toBeVisible();
  await expect(page.locator('#formation')).toContainText('Sessions de 1 h 30');
  await page.getByRole('button', { name: 'Augmenter : Renfort <i>technique</i>' }).click();
  await expect(page.locator('#option-renfort')).toHaveValue('0,25');
  // 5 170 €, 240 € de formation, 1 jour de renfort à 1 000 €, 300 messages de suivi à 0,05 €.
  await expect(total(page)).toHaveText('6 425,00 €');

  await deplier(page, 'Licence');
  await expect(page.getByRole('button', { name: 'Diminuer : Utilisateurs' })).toBeDisabled();
  await page.locator('#utilisateurs').fill('2');
  await page.locator('#utilisateurs').blur();
  await expect(page.locator('#utilisateurs')).toHaveValue('5');

  await deplier(page, 'Messages WhatsApp');
  const suivi = page.locator('.cas').nth(1);
  await expect(suivi).toContainText(`Chez ${ENTREPRISE}`);
  await expect(suivi).toContainText('Acheteurs par mois');
  await expect(page.locator('#cas-suivi-volumeAnnuel')).toHaveValue('100');
  await suivi.getByRole('button', { name: 'Augmenter : Acheteurs par mois' }).click();
  await expect(page.locator('#cas-suivi-volumeAnnuel')).toHaveValue('110');
  // Un volume est entier : ce qui se tape à virgule s'arrondit aussitôt, et le total compte ce que le champ montre.
  await page.locator('#cas-suivi-volumeAnnuel').fill('12,5');
  const compte = (await total(page).textContent())!;
  await page.locator('#cas-suivi-volumeAnnuel').fill('13');
  await expect(total(page)).toHaveText(compte);
});

for (const [largeur, ancien] of [[320, false], [375, false], [375, true], [620, false], [1400, false], [1400, true]] as const) {
  test(`à ${largeur} pixels${ancien ? ', dans un navigateur sans `field-sizing`' : ''}, tout tient et rien n’est coupé, parties dépliées`, async ({ page }) => {
    const reglages = structuredClone(REGLAGES);
    reglages.calendrier.dureeTotale = 24;
    // Le plus gros client qu'on imagine : des volumes et un total à sept chiffres.
    Object.assign(reglages.cas[0]!, { volumeAnnuel: 4_500_000, periode: 'an' });
    await page.setViewportSize({ width: largeur, height: 900 });
    const api = await visiter(page, reglages);
    api.page.devis = { ...DEVIS };
    Object.assign(api.page, { logo: 'large', documents: [{ id: 'd1', titre: 'Plan de maintien en condition opérationnelle et de sécurité (MCO / MCS)', groupe: 'Plans et procédures' }] });
    api.logo.body = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="100"><rect width="1200" height="100"/></svg>';
    await pasDeDebordement(page);
    await entrer(page);
    await expect(page.locator('#logo')).toBeVisible();
    await page.getByRole('button', { name: /Documents pour votre RSSI/ }).click();
    const boite = (await page.locator('#rssi').boundingBox())!;
    expect(boite.x >= 0 && boite.x + boite.width <= largeur).toBe(true);
    expect(await page.locator('#rssi').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    await page.keyboard.press('Escape');
    if (ancien) {
      await page.evaluate(() => {
        for (const feuille of document.styleSheets) {
          for (let i = feuille.cssRules.length - 1; i >= 0; i -= 1) if (feuille.cssRules[i] instanceof CSSSupportsRule) feuille.deleteRule(i);
        }
      });
    }
    await page.getByRole('button', { name: 'Générer un nouveau devis' }).click();
    for (const partie of ['Mise en place', 'Licence', 'Messages WhatsApp']) await deplier(page, partie);
    await expect(page.locator('details[open]')).toHaveCount(3);
    await pasDeDebordement(page);
    // Une boîte arrondie cache ce qui en sort : le document ne déborde pas, et un bouton est coupé.
    const sortis = await page.locator('.compteur').evaluateAll((tous) => tous.filter((c) => {
      const boite = c.closest('.projet, .cas, .interieur')!;
      return c.getBoundingClientRect().right > boite.getBoundingClientRect().right - parseFloat(getComputedStyle(boite).paddingRight) + 1;
    }).map((c) => c.textContent));
    expect(sortis).toEqual([]);
    // Et un nombre coupé se lit comme un autre nombre.
    const coupes = await page.locator('.compteur input, #total, .pan .montant, .total li b, .valeur').evaluateAll((tous) =>
      tous.filter((e) => e.clientWidth > 0 && e.scrollWidth > e.clientWidth).map((e) => `${e.id} ${e instanceof HTMLInputElement ? e.value : e.textContent}`));
    expect(coupes).toEqual([]);
  });
}
