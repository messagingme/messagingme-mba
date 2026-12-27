import { test, expect } from './aide/test';

/**
 * L'ONGLET « ACTIVATION » DE `/ops` (lot 0 du CSM virtuel ; route `GET /ops/activation`, tenue côté serveur par
 * `tests/ops-activation.test.ts` et `tests/integration/ops-activation.integration.test.ts`).
 *
 * Ce que ces tests protègent à l'écran : l'entonnoir et le taux de passage au payant calculés sur les espaces AFFICHÉS
 * (masquer les nôtres les retire des deux), la ligne d'un espace avec ses étapes en J+n, la fenêtre demandée à la
 * route, et une API plus ancienne qui dit « pas encore disponible » au lieu d'une erreur brute.
 */
const SESSION_OPS = { token: 'session-ops-e2e', email: 'exploitant@e2e.test' };
const GENERE = '2026-12-04T12:00:00.000Z';
const VIDE = { numero: null, agent: null, scenario: null, automation: null, bulle: null, modele: null, conversation: null };
const CLIENT = {
  id: 't-boulangerie', code: 'BOUL', nom: 'Boulangerie Martin', creeLe: '2026-11-20T09:00:00.000Z', offre: 'pro',
  notre: false, numeroStatut: 'CONNECTED',
  essai: { etat: 'en_cours', finLe: '2026-12-08T09:00:00.000Z' },
  etapes: { ...VIDE, numero: '2026-11-21T10:00:00.000Z', modele: '2026-11-25T10:00:00.000Z' },
};
const PERDU = {
  id: 't-garage', code: 'GARA', nom: 'Garage Durand', creeLe: '2026-10-20T09:00:00.000Z', offre: 'base',
  notre: false, numeroStatut: null,
  essai: { etat: 'perdu', finLe: '2026-11-03T09:00:00.000Z' }, etapes: VIDE,
};
const NOTRE = {
  id: 't-sandbox', code: 'SAND', nom: 'SANDBOX', creeLe: '2026-11-01T09:00:00.000Z', offre: 'pro',
  notre: true, numeroStatut: 'CONNECTED',
  essai: { etat: 'converti', finLe: '2026-11-15T09:00:00.000Z' },
  etapes: { ...VIDE, numero: '2026-11-01T10:00:00.000Z', agent: '2026-11-02T10:00:00.000Z' },
};
const FIL = {
  code: 'BOUL', nom: 'Boulangerie Martin', creeLe: '2026-11-20T09:00:00.000Z', origine: 'client_mcp', genereLe: GENERE,
  tronque: false,
  evenements: [
    { le: '2026-11-20T10:05:00.000Z', genre: 'email_ouvert', quoi: 'bienvenue', cible: null, canal: null, detail: { occasion: 'bienvenue' }, email: null },
    { le: '2026-11-20T09:58:00.000Z', genre: 'action', quoi: 'numero.contact_perdu', cible: 'tenant:t-boulangerie', canal: 'console', detail: { via: 'console' }, email: null },
    {
      le: '2026-11-20T09:56:00.000Z', genre: 'email', quoi: 'bienvenue', cible: null, canal: null, detail: { occasion: 'bienvenue' },
      email: { statut: 'envoye', livreLe: '2026-11-20T09:56:05.000Z', ouvertLe: '2026-11-20T10:05:00.000Z', cliqueLe: null, rebondLe: null, plainteLe: null },
    },
    { le: '2026-11-20T09:00:00.000Z', genre: 'espace', quoi: 'espace.cree', cible: null, canal: null, detail: null, email: null },
  ],
};
const vue = (jours: number) => ({ jours, genereLe: GENERE, tronquee: false, espaces: [CLIENT, PERDU, NOTRE] });

async function ouvrir(page: import('@playwright/test').Page, o: { status?: number; body?: unknown; sansSuite?: unknown } = {}) {
  const fenetres: string[] = [];
  await page.addInitScript((s) => window.localStorage.setItem('mba.sessionOps', JSON.stringify(s)), SESSION_OPS);
  await page.route('**/api/backend/**', async (route) => {
    const url = new URL(route.request().url());
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (url.pathname.endsWith('/ops/activation/BOUL/fil')) return json(FIL);
    if (url.pathname.endsWith('/fil')) return json({ error: 'aucun espace ne porte ce code' }, 404);
    // Sans réponse donnée : une API d'avant la relance des inscriptions, qui n'a pas la route.
    if (url.pathname.endsWith('/ops/inscriptions-sans-suite')) return o.sansSuite === undefined ? json({ message: 'Route not found' }, 404) : json(o.sansSuite);
    if (url.pathname.endsWith('/ops/activation')) {
      const jours = url.searchParams.get('jours') ?? '';
      fenetres.push(jours);
      return json(o.body ?? vue(Number(jours)), o.status ?? 200);
    }
    return json({});
  });
  await page.goto('/ops?tab=activation');
  return fenetres;
}

test.describe('Ops : l’onglet Activation', () => {
  test('🔴 l’entonnoir et le taux se calculent sans nos espaces, puis avec quand on les montre', async ({ page }) => {
    await ouvrir(page);
    await expect(page.getByTestId('mba-tab-activation')).toHaveAttribute('aria-selected', 'true');
    // Nos espaces masqués par défaut : deux espaces, un numéro relié, un essai converti exclu, donc un perdu sur un tranché.
    await expect(page.getByTestId('ops-activation-etape-inscription')).toContainText('2');
    await expect(page.getByTestId('ops-activation-etape-numero')).toContainText(/1\s·\s50\s?%/);
    await expect(page.getByTestId('ops-activation-taux')).toHaveText(/0\s?%/);
    await expect(page.getByTestId('ops-activation-ligne-t-sandbox')).toHaveCount(0);

    await page.getByTestId('ops-activation-masquer').uncheck();
    await expect(page.getByTestId('ops-activation-etape-inscription')).toContainText('3');
    await expect(page.getByTestId('ops-activation-taux')).toHaveText(/50\s?%/);
    await expect(page.getByTestId('ops-activation-ligne-t-sandbox')).toBeVisible();
  });

  test('🔴 la ligne d’un espace : son essai, et chaque étape en J+n depuis l’inscription', async ({ page }) => {
    await ouvrir(page);
    const l = page.getByTestId('ops-activation-ligne-t-boulangerie');
    await expect(l).toContainText('Boulangerie Martin');
    await expect(l.getByTestId('ops-activation-etat-essai')).toContainText('En cours');
    await expect(l.getByTestId('ops-activation-numero')).toHaveText('J+1');
    await expect(l.getByTestId('ops-activation-modele')).toHaveText('J+5');
    await expect(l.getByTestId('ops-activation-agent')).toHaveText('·');
  });

  test('la fenêtre demandée part à la route : 90 jours à l’ouverture, puis celle choisie', async ({ page }) => {
    const fenetres = await ouvrir(page);
    await expect(page.getByTestId('ops-activation-table')).toBeVisible();
    await page.getByTestId('ops-activation-jours').selectOption('365');
    await expect.poll(() => fenetres).toEqual(['90', '365']);
  });

  test('une lecture en échec (503) : l’écran le dit, sans planter', async ({ page }) => {
    await ouvrir(page, { status: 503, body: { error: 'activation illisible pour le moment' } });
    await expect(page.getByTestId('ops-activation-erreur')).toContainText(/Activation illisible/);
  });

  test('une API plus ancienne (404) : « pas encore disponible », pas une erreur brute', async ({ page }) => {
    await ouvrir(page, { status: 404, body: { message: 'Route GET:/ops/activation not found' } });
    await expect(page.getByTestId('ops-activation-erreur')).toContainText(/pas encore disponible/);
  });

  test('🔴 le fil d’un espace : un clic sur son code montre ses actions et ses e-mails, ouverture comprise', async ({ page }) => {
    await ouvrir(page);
    await page.getByTestId('ops-activation-ligne-t-boulangerie').getByTestId('ops-activation-fil').click();
    const fil = page.getByTestId('ops-fil');
    await expect(fil).toContainText('Boulangerie Martin · BOUL');
    await expect(fil.getByTestId('ops-fil-email_ouvert')).toContainText('A ouvert l’e-mail « bienvenue »');
    await expect(fil.getByTestId('ops-fil-action')).toContainText('numero.contact_perdu');
    await expect(fil.getByTestId('ops-fil-etat-email')).toContainText('ouvert');
    await expect(fil.getByTestId('ops-fil-etat-email')).toContainText('cliqué ·');
    await fil.getByTestId('ops-fil-fermer').click();
    await expect(page.getByTestId('ops-fil')).toHaveCount(0);
  });

  test('🔴 les adresses laissées sans créer d’espace : à qui écrire, d’où elles venaient, ce qu’elles ont reçu', async ({ page }) => {
    await ouvrir(page, { sansSuite: { tronquee: false, adresses: [
      { email: 'lea@exemple.fr', demandeeLe: '2026-12-22T09:00:00.000Z', langue: 'de', offrePro: true, application: false, provenance: 'google.com | /tarifs/', relances: ['2026-12-22T12:05:00.000Z'] },
      { email: 'max@exemple.fr', demandeeLe: '2026-12-23T09:00:00.000Z', langue: 'fr', offrePro: false, application: false, provenance: null, relances: [] },
    ] } });
    const lignes = page.getByTestId('ops-sans-suite-ligne');
    await expect(lignes).toHaveCount(2);
    await expect(lignes.first()).toContainText('google.com | /tarifs/');
    await expect(lignes.first()).toContainText('voulait le Pro');
    await expect(lignes.first().getByRole('link', { name: 'lea@exemple.fr' })).toHaveAttribute('href', 'mailto:lea%40exemple.fr');
    await expect(lignes.last()).toContainText('Aucune encore');
    await expect(page.getByTestId('ops-activation-table')).toBeVisible();
  });

  test('🔴 une adresse laissée depuis le chemin Solo du tunnel se lit « voulait le Solo » ; une API d’avant ne le dit pas', async ({ page }) => {
    await ouvrir(page, { sansSuite: { tronquee: false, adresses: [
      // Ce que rend `GET /ops/inscriptions-sans-suite` pour une demande venue de `signup?offre=solo` (migration 0393).
      { email: 'zoe@exemple.fr', demandeeLe: '2026-12-27T09:00:00.000Z', langue: 'fr', offrePro: false, offreAgence: false, offreSolo: true, application: false, provenance: 'google.com | /demarrer/', relances: [] },
      // Une API d'avant la 0393 ne rend pas le champ : la ligne s'affiche, sans rien dire du Solo.
      { email: 'lea@exemple.fr', demandeeLe: '2026-12-22T09:00:00.000Z', langue: 'fr', offrePro: true, application: false, provenance: 'google.com | /tarifs/', relances: [] },
      { email: 'max@exemple.fr', demandeeLe: '2026-12-21T09:00:00.000Z', langue: 'fr', offrePro: false, offreAgence: false, offreSolo: false, application: false, provenance: null, relances: [] },
    ] } });
    const lignes = page.getByTestId('ops-sans-suite-ligne');
    await expect(lignes).toHaveCount(3);
    await expect(lignes.nth(0)).toContainText('Français · voulait le Solo');
    await expect(lignes.nth(0)).toContainText('google.com | /demarrer/');
    await expect(lignes.nth(0)).not.toContainText('voulait le Pro');
    await expect(lignes.nth(1)).toContainText('voulait le Pro');
    await expect(lignes.nth(1)).not.toContainText('voulait le Solo');
    await expect(lignes.nth(2)).not.toContainText('voulait');
  });

  test('une API sans cette liste : l’activation s’affiche, la liste non', async ({ page }) => {
    await ouvrir(page);
    await expect(page.getByTestId('ops-activation-table')).toBeVisible();
    await expect(page.getByTestId('ops-sans-suite')).toHaveCount(0);
  });

  test('le fil par son code saisi ; un code que personne ne porte : l’écran le dit', async ({ page }) => {
    await ouvrir(page);
    await page.getByTestId('ops-fil-code').fill('zz9zz9');
    await page.getByTestId('ops-fil-ouvrir').click();
    await expect(page.getByTestId('ops-fil-erreur')).toContainText('Aucun espace ne porte le code « zz9zz9 »');
  });
});
