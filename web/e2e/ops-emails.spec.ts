import { test, expect } from './aide/test';

/**
 * LES E-MAILS DU PRODUIT DANS /ops : « Modifier » mène au texte, dans les sept langues (2026-12-23, Julien : « il ne se passe rien »). L'édition vit
 * sous les trois listes, à plusieurs écrans de la ligne cliquée : sans défilement, le clic semble mort.
 */
const SESSION_OPS = { token: 'session-ops-e2e', email: 'exploitant@e2e.test' };
const OVERVIEW = { tenants: [], daily: [], queues: [], worker: null };

const texte = (nom: string) => ({ origine: { sujet: `Sujet de ${nom}`, corps: 'Bonjour,', bouton: null }, modifie: null });
const MODELES = Array.from({ length: 40 }, (_, i) => ({
  cle: `modele_${i}`, categorie: i < 20 ? 'service' : 'commercial', nom: `E-mail ${i}`, quand: 'À chaque fois.', variables: [], actif: true,
  textes: { fr: texte(`E-mail ${i}`), en: texte(`E-mail ${i}`), es: texte(`Correo ${i}`) }, chiffres: { envoyes: 0, echecs: 0, ouverts: 0, cliques: 0 },
}));

test('🔴 « Modifier » sur la première ligne amène au texte, et l’essai part', async ({ page }) => {
  const essais: unknown[] = [];
  await page.addInitScript((s) => window.localStorage.setItem('mba.sessionOps', JSON.stringify(s)), SESSION_OPS);
  await page.route('**/api/backend/**', async (route) => {
    const chemin = route.request().url().split('?')[0]!;
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin.endsWith('/ops/overview')) return json(OVERVIEW);
    if (chemin.endsWith('/ops/emails')) return json({ modeles: MODELES, essaiPossible: true });
    if (chemin.endsWith('/ops/emails/modele_0/essai')) { essais.push(route.request().postDataJSON()); return json({ ok: true }); }
    return json({});
  });
  await page.goto('/ops?tab=reglages');

  await page.getByTestId('ops-email-ouvrir-modele_0').click();
  await expect(page.getByTestId('ops-email-sujet')).toHaveValue('Sujet de E-mail 0');
  await expect(page.getByTestId('ops-email-sujet')).toBeInViewport();

  await page.getByTestId('ops-email-essai').click();
  await expect(page.getByTestId('ops-emails-message')).toHaveText('Essai envoyé à votre adresse');
  expect(essais).toHaveLength(1);

  // Une langue traduite se lit et s'essaie, sans se réécrire : ni « Enregistrer », ni brouillon envoyé. Celles que l'API ne rend
  // pas (une API plus ancienne) n'ont pas de bouton.
  await page.getByTestId('ops-email-langue-es').click();
  await expect(page.getByTestId('ops-email-sujet')).toHaveValue('Sujet de Correo 0');
  await expect(page.getByTestId('ops-email-sujet')).not.toBeEditable();
  await expect(page.getByTestId('ops-email-enregistrer')).toHaveCount(0);
  await page.getByTestId('ops-email-essai').click();
  await expect.poll(() => essais.at(-1)).toEqual({ langue: 'es' });
  await expect(page.getByTestId('ops-email-langue-tr')).toHaveCount(0);
});
