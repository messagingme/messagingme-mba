import { test, expect } from './aide/test';

/**
 * CRÉER UNE AUDIENCE META DEPUIS SES CONTACTS, VU DE L'ÉCRAN (lot 3 du plan des audiences depuis un segment).
 *
 * 🔴 CE QUE CE SPEC PROTÈGE, ET QU'AUCUN TEST DE SERVEUR NE VOIT : ce que l'écran PROMET au client avant qu'il
 * envoie les numéros de ses contacts chez Meta. Le serveur écarte en SQL qui a répondu STOP, les contacts bloqués
 * et les fiches sans numéro ; si la fenêtre ne le dit pas, ou le dit autrement, le client croit envoyer autre chose
 * que ce qui part. Les trois exclusions sont donc vérifiées dans le TEXTE de la fenêtre.
 *
 * 🔴 ET IL PROTÈGE L'ORDRE DES ROUTES DU BOUCHON, qui est le piège de ce fichier : `/pubs/audiences/listes` (notre
 * suivi) satisfait aussi `/pubs/audiences` (les audiences du compte chez Meta). Le suivi se teste donc EN PREMIER,
 * sinon il reçoit la liste de Meta, `audiences` vaut `undefined`, le repli `?? []` rend le cas vert, et plus rien
 * n'éprouve le suivi. C'est le même défaut que les brouillons avaient dans `publicites-creation.spec.ts`.
 */

const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };

const CONNEXION = {
  comptePubId: '111', compteNom: 'GMC', pageId: 'p1', pageNom: 'Page test', devise: 'EUR',
  fuseau: 'Europe/Paris', pageLiee: 'oui', connectePar: 'u-1',
  connecteLe: '2026-12-01T08:00:00.000Z', jetonRejeteLe: null,
};

const A_JOUR = {
  id: 'aud-1', audienceId: '120000000000001', nom: 'Mes clients WhatsApp', statut: 'a_jour',
  pousses: 73, recus: 73, invalides: 0, erreur: null,
  creeLe: '2026-12-01T10:00:00.000Z', majLe: '2026-12-01T10:01:00.000Z',
};

interface Options {
  /** Le suivi rendu par le serveur. */
  suivi?: unknown[];
  /** La création : `ok` inscrit l'audience, `refus` rend un 400 avec son message. */
  creation?: 'ok' | 'refus';
  /** Le suivi est illisible (500) : le bouton doit rester utilisable. */
  suiviCasse?: boolean;
}

let corpsCreation: Record<string, unknown> | null = null;

const brancher = async (page: import('@playwright/test').Page, o: Options = {}) => {
  await page.unrouteAll();
  corpsCreation = null;
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const url = route.request().url();
    const chemin = url.split('?')[0] ?? '';
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });

    if (chemin.includes('/pubs/connexion')) {
      return json({
        configure: true, configId: 'cfg', appId: 'app', graphVersion: 'v23.0',
        connexion: CONNEXION, compte: { statut: 1, raisonDesactivation: 0, moyenPaiement: true },
      });
    }
    // 🔴 LE SUIVI AVANT LES AUDIENCES DU COMPTE : voir l'en-tête de ce fichier.
    if (/\/pubs\/audiences\/listes$/.test(chemin)) {
      if (o.suiviCasse === true) {
        return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"suivi illisible"}' });
      }
      return json({ audiences: o.suivi ?? [] });
    }
    if (/\/pubs\/audiences$/.test(chemin)) {
      if (route.request().method() === 'POST') {
        corpsCreation = route.request().postDataJSON() as Record<string, unknown>;
        if (o.creation === 'refus') {
          return route.fulfill({
            status: 400, contentType: 'application/json',
            body: JSON.stringify({ error: 'Les conditions des audiences personnalisées ne sont pas acceptées.' }),
          });
        }
        return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ ...A_JOUR, statut: 'en_cours', pousses: 0, recus: 0 }) });
      }
      // Les audiences du compte chez Meta : aucune, pour que la phrase « vous pouvez en créer une » se montre.
      return json({ audiences: [], tronquee: false });
    }
    if (/\/pubs\/brouillons/.test(chemin)) return json({ brouillons: [] });
    if (/\/workflows/.test(chemin)) return json({ workflows: [] });
    if (/\/settings/.test(chemin)) return json({});
    if (/\/pubs$/.test(chemin)) return json({ publicites: [] });
    return json({});
  });
};

const ouvrirFormulaire = async (page: import('@playwright/test').Page) => {
  await page.goto('/publicites');
  await page.getByTestId('pubs-creer').click();
  await expect(page.getByTestId('pub-formulaire')).toBeVisible();
};

test.describe('créer une audience depuis ses contacts', () => {
  test('🔴 la fenêtre dit les TROIS exclusions du serveur, et que Meta ne reçoit pas les numéros', async ({ page }) => {
    await brancher(page);
    await ouvrirFormulaire(page);
    await page.getByTestId('audience-segment-ouvrir').click();

    const qui = page.getByTestId('audience-segment-qui');
    await expect(qui).toContainText(/STOP/);
    await expect(qui).toContainText(/bloqués/);
    await expect(qui).toContainText(/sans numéro/);
    // L'empreinte, pas le numéro : c'est la promesse de confidentialité du geste.
    await expect(page.getByTestId('audience-segment-modale')).toContainText(/empreinte/);
  });

  test('le bouton de création reste inerte sans nom, puis envoie le nom et aucun critère', async ({ page }) => {
    await brancher(page);
    await ouvrirFormulaire(page);
    await page.getByTestId('audience-segment-ouvrir').click();

    await expect(page.getByTestId('audience-segment-creer')).toBeDisabled();
    await page.getByTestId('audience-segment-nom').fill('Mes clients WhatsApp');
    await page.getByTestId('audience-segment-creer').click();

    await expect(page.getByTestId('audience-segment-modale')).toHaveCount(0);
    expect(corpsCreation).toEqual({ nom: 'Mes clients WhatsApp', filtres: {} });
  });

  test('un refus du serveur s’affiche SANS fermer la fenêtre, pour que le nom saisi ne soit pas perdu', async ({ page }) => {
    await brancher(page, { creation: 'refus' });
    await ouvrirFormulaire(page);
    await page.getByTestId('audience-segment-ouvrir').click();
    await page.getByTestId('audience-segment-nom').fill('Mes clients');
    await page.getByTestId('audience-segment-creer').click();

    await expect(page.getByTestId('audience-segment-erreur')).toContainText(/conditions des audiences/i);
    await expect(page.getByTestId('audience-segment-modale')).toBeVisible();
    await expect(page.getByTestId('audience-segment-nom')).toHaveValue('Mes clients');
  });

  test('le suivi montre ce qu’on a envoyé et ce que Meta a reçu, jamais un nombre de personnes reconnues', async ({ page }) => {
    await brancher(page, { suivi: [A_JOUR] });
    await ouvrirFormulaire(page);

    const liste = page.getByTestId('audience-segment-liste');
    await expect(liste).toContainText('Mes clients WhatsApp');
    await expect(liste).toContainText(/73 contacts envoyés/);
    await expect(liste).toContainText(/73 reçus par Meta/);
    await expect(page.getByTestId('audience-segment-etat-aud-1')).toHaveText('à jour');
    // ⚠️ Aucun « personnes », « reconnues » ou « correspondances » : ce chiffre n'existe pas chez Meta.
    await expect(liste).not.toContainText(/reconnue|correspondance/i);
  });

  test('une erreur d’entretien se montre sur l’audience concernée', async ({ page }) => {
    await brancher(page, { suivi: [{ ...A_JOUR, erreur: 'entretien : meta 500' }] });
    await ouvrirFormulaire(page);
    await expect(page.getByTestId('audience-segment-erreur-aud-1')).toContainText('entretien : meta 500');
    // Le statut reste « à jour » : une erreur d'entretien n'arrête pas l'audience (lot 2).
    await expect(page.getByTestId('audience-segment-etat-aud-1')).toHaveText('à jour');
  });

  test('un suivi illisible n’empêche pas de créer une audience', async ({ page }) => {
    await brancher(page, { suiviCasse: true });
    await ouvrirFormulaire(page);
    await expect(page.getByTestId('audience-segment-liste-erreur')).toBeVisible();
    await expect(page.getByTestId('audience-segment-ouvrir')).toBeEnabled();
  });
});
