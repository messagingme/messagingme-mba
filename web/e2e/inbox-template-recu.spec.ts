import { test, expect } from './aide/test';

/**
 * LA BULLE D'UN TEMPLATE ENVOYÉ MONTRE CE QUE LE CLIENT A LU (plan du 2026-12-24) : son texte avec ses valeurs, le nom de son
 * PDF, ses boutons. Un template parti avant, ou dont le texte était illisible à l'envoi, garde son nom seul.
 */
const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };
const CONV = {
  id: 'c1', waId: '33600000001', profileName: 'Alice', lastPreview: 'Template « guide »', lastMessageAt: '2026-12-24T10:00:00Z',
  controlOwner: 'app_human', unread: false, curseur: '2026-12-24T10:00:00Z', signaleeMain: false,
};
const base = { direction: 'out', type: 'template', buttonPayload: null, channel: 'whatsapp', origin: 'scenario' };
const MESSAGES = [
  { ...base, id: 'm-ancien', body: 'Template « ancien »', createdAt: '2026-12-20T09:00:00Z', modele: null },
  {
    ...base, id: 'm-guide', body: 'Template « guide »', createdAt: '2026-12-24T09:00:00Z',
    modele: {
      nom: 'guide', titre: 'Votre document', fichier: { genre: 'document', nom: 'Livre blanc.pdf' },
      texte: 'Bonjour Alice,\nvoici votre *livre blanc*.', pied: 'STOP pour ne plus recevoir', boutons: ['Une question', 'Voir le site'],
    },
  },
];

async function ouvrirLeFil(page: import('@playwright/test').Page, messages: unknown[]) {
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const url = route.request().url();
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (/\/conversations\/counts/.test(url)) return json({ tout: 1, aTraiter: 1, signalees: 0, archivees: 0, traitees: 0, nonAffectees: 1, parMembre: [] });
    if (url.endsWith('/c1/messages')) return json({ messages, windowOpen: true, controlOwner: 'app_human' });
    if (/\/conversations\?|\/conversations$/.test(url)) return json({ conversations: [CONV] });
    if (url.includes('/users')) return json({ users: [] });
    if (url.includes('/unread-count')) return json({ count: 0 });
    if (url.endsWith('/me')) return json({ email: SESSION.email, name: 'Jean Test', role: 'admin' });
    return json({});
  });
  await page.goto('/inbox');
  await page.getByRole('button', { name: /Ouvrir la conversation|Open conversation/ }).first().click();
}

test('le texte reçu, le nom du PDF et les boutons, sans aucun lien ; un ancien template garde son nom', async ({ page }) => {
  await ouvrirLeFil(page, MESSAGES);
  const bulle = page.getByTestId('bulle-modele');
  await expect(bulle).toHaveCount(1);
  await expect(bulle).toContainText('Template « guide »');
  await expect(bulle).toContainText('Votre document');
  await expect(page.getByTestId('bulle-modele-fichier')).toHaveText('Livre blanc.pdf');
  // La mise en forme de WhatsApp est rendue, pas ses étoiles.
  await expect(bulle.locator('strong')).toHaveText('livre blanc');
  await expect(bulle).toContainText('STOP pour ne plus recevoir');
  await expect(bulle.getByRole('listitem')).toHaveText(['Une question', 'Voir le site']);
  // 🔴 Un clic d'ici compterait pour le client : rien ne se clique dans la bulle.
  await expect(bulle.locator('a, button')).toHaveCount(0);
  await expect(page.getByText('Template « ancien »')).toBeVisible();
});

test.describe('au téléphone', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

  test('🔴 une longue adresse, un long nom de fichier et un long bouton restent dans la bulle : le fil ne défile pas de côté', async ({ page }) => {
    const long = 'W'.repeat(25);
    await ouvrirLeFil(page, [{
      ...base, id: 'm-large', body: 'Template « large »', createdAt: '2026-12-24T09:00:00Z',
      modele: {
        nom: `nom_de_template_${'x'.repeat(60)}`, titre: long, fichier: { genre: 'document', nom: `${'devis_signe_'.repeat(8)}.pdf` },
        texte: `Suivez : https://exemple.fr/${'suivi'.repeat(30)}`, boutons: [long], cartes: [{ texte: 'a'.repeat(120), boutons: [long] }],
      },
    }]);
    await expect(page.getByTestId('bulle-modele')).toBeVisible();
    const { depasse, bulles } = await page.getByTestId('fil-messages').evaluate((fil) => ({
      depasse: fil.scrollWidth - fil.clientWidth,
      bulles: [...fil.querySelectorAll('[data-testid="bulle-modele"], [data-testid="bulle-modele"] *')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').length,
    }));
    expect(depasse).toBe(0);
    expect(bulles).toBe(0);
  });
});
