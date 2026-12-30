import { test, expect } from './aide/test';

/** L'ONGLET « COMPTES » DE `/ops` (lot 2 des comptes) : lire l'aperçu, rattacher avec sa note, détacher ; un refus se lit ; une API d'avant la route le dit. */
const SESSION_OPS = { token: 'session-ops-e2e', email: 'exploitant@e2e.test' };
const ESPACES = [{ id: 't-atelier', nom: 'Atelier Durand', waba: true }, { id: 't-lyon', nom: 'Atelier Durand Lyon', waba: true }, { id: 't-abonne', nom: 'Espace abonné', waba: true }];
const APERCU = {
  principal: { id: 't-atelier', nom: 'Atelier Durand', offre: 'solo' }, espace: { id: 't-lyon', nom: 'Atelier Durand Lyon' },
  numeros: { apres: 3, max: 2, geles: 1 }, personnes: { apres: 1, max: 1 }, contacts: { apres: 300, max: 250 },
};

test('🔴 lire l’aperçu, rattacher avec sa note, puis détacher : rien ne part sans note', async ({ page }) => {
  const envois: Array<{ methode: string; chemin: string; corps: unknown }> = [];
  let comptes: unknown[] = [];
  await page.addInitScript((s) => window.localStorage.setItem('mba.sessionOps', JSON.stringify(s)), SESSION_OPS);
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const chemin = url.pathname.replace('/api/backend', '');
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin === '/ops/duplication/espaces') return json({ espaces: ESPACES });
    if (chemin === '/ops/comptes') return json({ comptes });
    if (chemin === '/ops/comptes/t-atelier/rattachement') {
      return url.searchParams.get('espace') === 't-abonne'
        ? json({ refus: 'abonne', message: 'cet espace paie un abonnement : il doit être résilié avant le rattachement' })
        : json({ refus: null, apercu: APERCU });
    }
    if (chemin === '/ops/comptes/t-atelier/espaces/t-lyon') {
      envois.push({ methode: req.method(), chemin, corps: req.postDataJSON() });
      comptes = req.method() === 'PUT'
        ? [{ principal: APERCU.principal, numerosMax: 2, espaces: [
          { id: 't-atelier', nom: 'Atelier Durand', premier: true, ajouteLe: null, gele: false },
          { id: 't-lyon', nom: 'Atelier Durand Lyon', premier: false, ajouteLe: '2026-12-30T10:00:00Z', gele: true },
        ] }]
        : [];
      return json(req.method() === 'PUT' ? { apercu: APERCU } : { ok: true });
    }
    return json({});
  });
  await page.goto('/ops?tab=comptes');
  await expect(page.getByTestId('ops-comptes-vide')).toBeVisible();
  await page.getByTestId('ops-comptes-premier').selectOption('t-atelier');

  // Un refus se lit, et ni la note ni le bouton ne s'offrent.
  await page.getByTestId('ops-comptes-rattache').selectOption('t-abonne');
  await expect(page.getByTestId('ops-comptes-refus')).toContainText('abonnement');
  await expect(page.getByTestId('ops-comptes-rattacher')).toHaveCount(0);

  await page.getByTestId('ops-comptes-rattache').selectOption('t-lyon');
  await expect(page.getByTestId('ops-comptes-numeros')).toContainText('3');
  await expect(page.getByTestId('ops-comptes-numeros')).toContainText('sur 2');
  await expect(page.getByTestId('ops-comptes-depasse')).toContainText('1 numéro serait gelé');
  await expect(page.getByTestId('ops-comptes-depasse')).toContainText('50 contacts au-delà');
  await expect(page.getByTestId('ops-comptes-rattacher')).toBeDisabled();
  await page.getByTestId('ops-comptes-note').fill('demande du client');
  await page.getByTestId('ops-comptes-rattacher').click();
  await expect(page.getByTestId('ops-comptes-fait')).toContainText('rattaché');

  const numero = page.getByTestId('ops-compte-numero-t-lyon');
  await expect(numero).toContainText('Gelé');
  await expect(page.getByTestId('ops-compte-numero-t-atelier')).toContainText('Premier numéro');
  await expect(page.getByTestId('ops-compte-detacher-t-atelier')).toHaveCount(0);
  await page.getByTestId('ops-compte-detacher-t-lyon').click();
  await expect(page.getByTestId('ops-compte-detacher-t-lyon-confirmer')).toBeDisabled();
  await page.getByTestId('ops-compte-detacher-t-lyon-note').fill('erreur de rattachement');
  await page.getByTestId('ops-compte-detacher-t-lyon-confirmer').click();
  await expect(page.getByTestId('ops-comptes-fait')).toContainText('détaché');
  await expect(page.getByTestId('ops-comptes-vide')).toBeVisible();
  expect(envois).toEqual([
    { methode: 'PUT', chemin: '/ops/comptes/t-atelier/espaces/t-lyon', corps: { note: 'demande du client' } },
    { methode: 'DELETE', chemin: '/ops/comptes/t-atelier/espaces/t-lyon', corps: { note: 'erreur de rattachement' } },
  ]);
});

test('une API d’avant la route : l’onglet le dit, sans erreur', async ({ page }) => {
  await page.addInitScript((s) => window.localStorage.setItem('mba.sessionOps', JSON.stringify(s)), SESSION_OPS);
  await page.route('**/api/backend/**', (route) => (new URL(route.request().url()).pathname.endsWith('/ops/comptes')
    ? route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Not Found' }) })
    : route.fulfill({ contentType: 'application/json', body: JSON.stringify({ espaces: [] }) })));
  await page.goto('/ops?tab=comptes');
  await expect(page.getByTestId('ops-comptes-absente')).toBeVisible();
});
