import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { pasDeDebordement } from './aide/largeur';
import { REGLAGES, TOTAL } from './aide/proposition';
import { test, expect } from './aide/test';
import type { ReglagesPage } from '../lib/partage/proposition';

/**
 * LA PAGE D'UNE PROPOSITION, TELLE QUE LE CLIENT L'OUVRE (`site/devis/`, que la vitrine sert sous `/devis/<nom>/`).
 * Ses fichiers sont lus sur le disque et l'API est simulée : ni la console ni la production ne sont appelées. Le calcul
 * a ses propres tests (`tests/proposition-calcul.test.ts`) ; ici, ce que le client voit bouger quand il tape.
 */
const SITE = resolve(__dirname, '../../site');
const MOT_DE_PASSE = 'Exemple-1234-5678';
const ENTREPRISE = 'Exemple & Fils <test>';

/** L'API de papier : ce qu'elle rend se change en cours de test, comme si quelqu'un enregistrait dans `/ops`. */
async function visiter(page: Page, reglages: ReglagesPage = REGLAGES) {
  const api = {
    jetons: ['jeton-1'],
    page: { nom: 'exemple', entreprise: ENTREPRISE, version: 1, reglages: structuredClone(reglages), hypotheses: {} as Record<string, unknown> },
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
    if (pathname === '/propositions/exemple') {
      return api.jetons.includes(requete.headers().authorization?.replace('Bearer ', '') ?? '') ? json({ page: api.page }) : json({ error: 'refus' }, 401);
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
});

for (const largeur of [375, 1400]) {
  test(`à ${largeur} pixels, tout tient dans la largeur, parties dépliées`, async ({ page }) => {
    const reglages = structuredClone(REGLAGES);
    reglages.calendrier.dureeTotale = 24;
    await page.setViewportSize({ width: largeur, height: 900 });
    await visiter(page, reglages);
    await pasDeDebordement(page);
    await entrer(page);
    for (const partie of ['Mise en place', 'Licence', 'Messages WhatsApp']) await deplier(page, partie);
    await expect(page.locator('details[open]')).toHaveCount(3);
    await pasDeDebordement(page);
    // Une boîte arrondie cache ce qui en sort : le document ne déborde pas, et un bouton est coupé.
    const sortis = await page.locator('.compteur').evaluateAll((tous) => tous.filter((c) => {
      const boite = c.closest('.projet, .cas, .interieur')!;
      return c.getBoundingClientRect().right > boite.getBoundingClientRect().right - parseFloat(getComputedStyle(boite).paddingRight) + 1;
    }).map((c) => c.textContent));
    expect(sortis).toEqual([]);
  });
}
