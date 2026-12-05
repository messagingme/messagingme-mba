import { test, expect, type Page } from './aide/test';

/**
 * TOOLS > INTÉGRATIONS > KLAVIYO, LES ÉVÉNEMENTS WHATSAPP (lot C, livraison C1-console), devant un serveur simulé : la
 * section n'apparaît que sur l'annonce de l'API (`signaux`), l'interrupteur et l'option du résumé envoient leur réglage
 * tel quel, une remontée suspendue dit pourquoi et offre de coller une nouvelle clé, et les comptes se lisent. La route et
 * ses refus sont prouvés côté serveur (`tests/http-klaviyo.test.ts`).
 */
const ADMIN = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };
const TEXTE = { fr: 'J’atteste.', en: 'I confirm.' };
const CLE = 'pk_e2e0123456789abcdef';
const synchro = { synchroLe: '2026-12-04T10:05:00.000Z', enCours: false, refus: null, profilsLus: 120, fichesCreees: 95 };
const ETEINTS = { actifs: false, resume: false, refus: null, envoyes: 0, envoyesLe: null, sansProfil: 0, sansProfilLe: null };
const BRANCHE = {
  branchee: true, etat: 'branchee', brancheeLe: '2026-12-04T10:00:00.000Z',
  attestation: { texte: TEXTE.fr, email: ADMIN.email, le: '2026-12-04T10:00:00.000Z' }, texteAttestation: TEXTE, synchro,
  segments: [{ segmentId: 'Pan01', nom: 'Paniers abandonnés', suivi: true, absent: false, luLe: '2026-12-04T10:05:00.000Z', partiel: false, membres: 120, fiches: 95, sansMobile: 0, horsLimite: 0 }],
  segmentsMax: 20,
};

interface Appel { methode: string; chemin: string; corps: unknown }

/**
 * `signaux` : l'annonce de l'API ; `undefined` : une API plus ancienne, qui ne la porte pas. `cleRefusee` : la synchronisation
 * des segments a elle aussi refusé la clé (son formulaire est alors en tête de carte).
 */
async function monter(page: Page, signaux: Record<string, unknown> | undefined, o: { cleRefusee?: boolean } = {}): Promise<Appel[]> {
  const appels: Appel[] = [];
  let etat: Record<string, unknown> = { ...BRANCHE, ...(o.cleRefusee ? { etat: 'cle_refusee' } : {}), ...(signaux ? { signaux } : {}) };
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), ADMIN);
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname.replace(/^\/api\/backend/, '');
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin.startsWith('/tenants/t-e2e/integrations/klaviyo')) {
      const brut = req.postData();
      const corps: unknown = brut ? JSON.parse(brut) : null;
      appels.push({ methode: req.method(), chemin, corps });
      if (req.method() === 'GET') return json(etat);
      if (chemin.endsWith('/signaux')) {
        etat = { ...etat, signaux: { ...(etat.signaux as object), ...(corps as object) } };
        return json(etat);
      }
      // Une clé neuve lève les deux refus, comme le vrai magasin.
      if (chemin.endsWith('/cle')) {
        etat = { ...etat, etat: 'branchee', signaux: { ...(etat.signaux as object), refus: null } };
        return json(etat);
      }
    }
    if (chemin.endsWith('/integrations/batch')) return json({ branche: false });
    if (chemin.endsWith('/settings')) return json({ timezone: 'Europe/Paris' });
    if (chemin.endsWith('/unread-count')) return json({ count: 0 });
    if (chemin.endsWith('/me')) return json({ email: ADMIN.email, name: 'Jean Test', role: 'admin' });
    return json({});
  });
  return appels;
}

const ouvrir = async (page: Page) => {
  await page.goto('/integrations#integration-klaviyo');
  const volet = page.getByTestId('volet-klaviyo');
  await expect(volet.getByTestId('klaviyo-segments')).toBeVisible();
  return volet;
};
const reglages = (appels: Appel[]) => appels.filter((a) => a.chemin.endsWith('/signaux')).map((a) => a.corps);

test('🔴 une API qui n’annonce pas la remontée : pas de section, et rien n’est appelé', async ({ page }) => {
  const appels = await monter(page, undefined);
  const volet = await ouvrir(page);
  await expect(volet.getByTestId('klaviyo-evenements')).toHaveCount(0);
  expect(reglages(appels)).toEqual([]);
});

test('🔴 l’interrupteur puis le résumé envoient leur réglage tel quel ; le résumé reste grisé tant que la remontée est éteinte', async ({ page }) => {
  const appels = await monter(page, ETEINTS);
  const volet = await ouvrir(page);
  const section = volet.getByTestId('klaviyo-evenements');
  await expect(section).toBeVisible();
  await expect(section).toContainText('aucun profil n’est créé');
  await expect(section.getByTestId('klaviyo-evenements-comptes')).toHaveText('Aucun événement envoyé pour l’instant.');
  const actifs = section.getByTestId('klaviyo-evenements-actifs');
  const resume = section.getByTestId('klaviyo-evenements-resume');
  await expect(actifs).not.toBeChecked();
  await expect(resume).toBeDisabled();
  // Les cases montrent l'état du SERVEUR : elles ne basculent qu'à sa réponse (`click`, puis l'état attendu ; `check`
  // exigerait un changement immédiat).
  await actifs.click();
  await expect(volet.getByTestId('klaviyo-message')).toHaveText('Les événements WhatsApp partent vers Klaviyo.');
  await expect(actifs).toBeChecked();
  await expect(resume).toBeEnabled();
  await resume.click();
  await expect(resume).toBeChecked();
  await actifs.click();
  await expect(volet.getByTestId('klaviyo-message')).toHaveText('Les événements WhatsApp ne partent plus vers Klaviyo.');
  await expect(actifs).not.toBeChecked();
  expect(reglages(appels)).toEqual([
    { actifs: true, resume: false },
    { actifs: true, resume: true },
    { actifs: false, resume: true },
  ]);
});

test('🔴 une remontée suspendue faute du droit Events : la cause, puis une clé neuve collée avec l’attestation la lève', async ({ page }) => {
  const appels = await monter(page, { ...ETEINTS, actifs: true, refus: { cause: 'droits', le: '2026-12-04T11:00:00.000Z' } });
  const volet = await ouvrir(page);
  const section = volet.getByTestId('klaviyo-evenements');
  await expect(section.getByTestId('klaviyo-evenements-refus')).toContainText('Events en accès complet (Full Access)');
  // Un seul formulaire de clé : celui de la section (la synchronisation, elle, n'a pas refusé la clé).
  await expect(volet.getByTestId('klaviyo-cle-formulaire')).toHaveCount(1);
  await section.getByTestId('klaviyo-cle').fill(CLE);
  await section.getByTestId('klaviyo-attestation').check();
  await section.getByTestId('klaviyo-brancher').click();
  await expect(section.getByTestId('klaviyo-evenements-refus')).toHaveCount(0);
  expect(appels.filter((a) => a.chemin.endsWith('/cle')).map((a) => a.corps)).toEqual([{ cle: CLE, attestation: true, langue: 'fr' }]);
});

test('une clé refusée par Klaviyo : la phrase de la remontée ; les comptes envoyés et sans profil se lisent', async ({ page }) => {
  await monter(page, {
    ...ETEINTS, actifs: true, refus: { cause: 'cle', le: '2026-12-04T11:00:00.000Z' },
    envoyes: 12, envoyesLe: '2026-12-04T12:00:00.000Z', sansProfil: 3, sansProfilLe: '2026-12-04T12:00:00.000Z',
  });
  const volet = await ouvrir(page);
  const section = volet.getByTestId('klaviyo-evenements');
  await expect(section.getByTestId('klaviyo-evenements-refus')).toContainText('Klaviyo a refusé la clé');
  const comptes = section.getByTestId('klaviyo-evenements-comptes');
  await expect(comptes).toContainText('12 événements envoyés, le dernier le');
  await expect(comptes).toContainText('3 signaux de contacts sans profil Klaviyo relié, jamais envoyés');
});

test('🔴 sans refus, « Remplacer la clé » ouvre le formulaire dans la section : une clé avec le droit Events se colle sans attendre un refus', async ({ page }) => {
  const appels = await monter(page, { ...ETEINTS, actifs: true });
  const volet = await ouvrir(page);
  const section = volet.getByTestId('klaviyo-evenements');
  await expect(volet.getByTestId('klaviyo-cle-formulaire')).toHaveCount(0);
  await section.getByTestId('klaviyo-evenements-remplacer').click();
  await expect(section.getByTestId('klaviyo-cle-formulaire')).toHaveCount(1);
  await section.getByTestId('klaviyo-cle').fill(CLE);
  await section.getByTestId('klaviyo-attestation').check();
  await section.getByTestId('klaviyo-brancher').click();
  await expect(volet.getByTestId('klaviyo-message')).toHaveText('Clé remplacée : la synchronisation et l’envoi des événements reprennent avec elle.');
  expect(appels.filter((a) => a.chemin.endsWith('/cle')).map((a) => a.corps)).toEqual([{ cle: CLE, attestation: true, langue: 'fr' }]);
});

test('🔴 une clé refusée partout (segments ET événements) : un seul formulaire, en tête de carte, et la section y renvoie', async ({ page }) => {
  await monter(page, { ...ETEINTS, actifs: true, refus: { cause: 'cle', le: '2026-12-04T11:00:00.000Z' } }, { cleRefusee: true });
  const volet = await ouvrir(page);
  const section = volet.getByTestId('klaviyo-evenements');
  await expect(volet.getByTestId('klaviyo-cle-formulaire')).toHaveCount(1);
  await expect(section.getByTestId('klaviyo-cle-formulaire')).toHaveCount(0);
  await expect(section.getByTestId('klaviyo-evenements-refus')).toContainText('Collez une nouvelle clé privée en haut de la carte.');
  await expect(section.getByTestId('klaviyo-evenements-remplacer')).toHaveCount(0);
});

test('écran de 13 pouces : la section tient dans la largeur', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await monter(page, { ...ETEINTS, actifs: true, refus: { cause: 'droits', le: '2026-12-04T11:00:00.000Z' }, envoyes: 12, envoyesLe: '2026-12-04T12:00:00.000Z', sansProfil: 3, sansProfilLe: null });
  const volet = await ouvrir(page);
  await expect(volet.getByTestId('klaviyo-evenements')).toBeVisible();
  const deborde = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(deborde).toBe(false);
});
