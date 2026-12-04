import { test, expect, type Page } from './aide/test';
import { repondre } from './aide/confirmation';

/**
 * TOOLS > INTÉGRATIONS > KLAVIYO, LES SEGMENTS (lot B, livraison B1-console), devant un serveur simulé : la clé privée
 * collée avec l'attestation (dont la phrase vient du serveur), les segments suivis, « Synchroniser maintenant », la clé
 * refusée, le débranchement confirmé. Les routes et leurs refus sont prouvés côté serveur (`tests/http-klaviyo.test.ts`).
 */
const ADMIN = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };
const TEXTE = {
  fr: 'J’atteste que les profils des segments Klaviyo que je suis ont accepté de recevoir mes messages WhatsApp.',
  en: 'I confirm that the profiles in the Klaviyo segments I follow have agreed to receive my WhatsApp messages.',
};
const CLE = 'pk_e2e0123456789abcdef';

const segment = (segmentId: string, nom: string, o: Record<string, unknown> = {}) => ({
  segmentId, nom, suivi: false, absent: false, luLe: null, partiel: false, membres: 0, fiches: 0, sansMobile: 0, horsLimite: 0, ...o,
});
const synchro = { synchroLe: null, enCours: false, refus: null, profilsLus: 0, fichesCreees: 0 };
const NON_BRANCHE = { branchee: false, etat: null, brancheeLe: null, attestation: null, texteAttestation: TEXTE, synchro, segments: [], segmentsMax: 20 };
const BRANCHE = {
  ...NON_BRANCHE, branchee: true, etat: 'branchee', brancheeLe: '2026-12-04T10:00:00.000Z',
  attestation: { texte: TEXTE.fr, email: ADMIN.email, le: '2026-12-04T10:00:00.000Z' },
  synchro: { ...synchro, synchroLe: '2026-12-04T10:05:00.000Z', profilsLus: 120, fichesCreees: 95 },
  segments: [
    segment('Vip01', 'VIP'),
    segment('Pan01', 'Paniers abandonnés', { suivi: true, luLe: '2026-12-04T10:05:00.000Z', membres: 120, fiches: 95, sansMobile: 20, horsLimite: 5 }),
    segment('Old01', 'Ancien segment', { suivi: true, absent: true }),
  ],
};

interface Appel { methode: string; chemin: string; corps: unknown }

async function monter(page: Page, initial: object): Promise<Appel[]> {
  const appels: Appel[] = [];
  let etat: Record<string, unknown> = { ...initial };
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
      if (chemin.endsWith('/cle')) { etat = { ...BRANCHE }; return json(etat); }
      if (chemin.endsWith('/segments')) {
        const suivis = (corps as { suivis: string[] }).suivis;
        etat = { ...etat, segments: (etat.segments as Array<{ segmentId: string }>).map((s) => ({ ...s, suivi: suivis.includes(s.segmentId) })) };
        return json({ ...etat, lancee: true });
      }
      if (chemin.endsWith('/synchroniser')) return json({ ...etat, lancee: true });
      if (req.method() === 'DELETE') { etat = { ...NON_BRANCHE }; return json(etat); }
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
  await expect(volet.getByTestId('klaviyo-segments-volet')).toBeVisible();
  return volet;
};

test('🔴 non branché : la clé et la case d’attestation, puis « Brancher » envoie la clé, la case cochée et la langue ; la clé quitte l’écran', async ({ page }) => {
  const appels = await monter(page, NON_BRANCHE);
  const volet = await ouvrir(page);
  const brancher = volet.getByTestId('klaviyo-brancher');
  await expect(brancher).toBeDisabled();
  await volet.getByTestId('klaviyo-cle').fill(CLE);
  await expect(brancher).toBeDisabled();
  await expect(volet.getByText(TEXTE.fr)).toBeVisible();
  await volet.getByTestId('klaviyo-attestation').check();
  await brancher.click();
  await expect(volet.getByTestId('klaviyo-message')).toContainText('Klaviyo est branché');
  expect(appels.filter((a) => a.methode === 'PUT')).toEqual([
    { methode: 'PUT', chemin: '/tenants/t-e2e/integrations/klaviyo/cle', corps: { cle: CLE, attestation: true, langue: 'fr' } },
  ]);
  await expect(volet.getByTestId('klaviyo-cle')).toHaveCount(0);
  await expect(volet.getByTestId('klaviyo-segment')).toHaveCount(2);
  await expect(page.locator('body')).not.toContainText(CLE);
});

test('🔴 branché : l’état, les segments lus, le choix enregistré tel quel, et « Synchroniser maintenant »', async ({ page }) => {
  const appels = await monter(page, BRANCHE);
  const volet = await ouvrir(page);
  await expect(volet.getByTestId('klaviyo-synchro')).toContainText('120 profils lus, 95 contacts créés');
  await expect(volet.getByTestId('klaviyo-attestation-en-vigueur')).toContainText(ADMIN.email);
  await expect(volet.getByTestId('klaviyo-segments')).toContainText('95 contacts');
  await expect(volet.getByTestId('klaviyo-segments')).toContainText('20 sans mobile');
  await expect(volet.getByTestId('klaviyo-segments')).toContainText('5 au-delà de la limite de votre offre');
  // Un segment supprimé chez Klaviyo ne se coche plus : il est nommé à part.
  await expect(volet.getByTestId('klaviyo-segments-disparus')).toContainText('Ancien segment');
  await expect(volet.getByTestId('klaviyo-segments-enregistrer')).toHaveCount(0);
  await volet.getByTestId('klaviyo-segment').first().check();
  await volet.getByTestId('klaviyo-segments-enregistrer').click();
  await expect(volet.getByTestId('klaviyo-message')).toContainText('Segments suivis enregistrés');
  const choix = appels.find((a) => a.chemin.endsWith('/segments'));
  expect((choix?.corps as { suivis: string[] }).suivis.sort()).toEqual(['Pan01', 'Vip01']);

  await volet.getByTestId('klaviyo-synchroniser').click();
  await expect(volet.getByTestId('klaviyo-message')).toContainText('La synchronisation tourne en arrière-plan.');
  expect(appels.some((a) => a.methode === 'POST' && a.chemin.endsWith('/synchroniser'))).toBe(true);
});

test('🔴 la clé refusée par Klaviyo : la phrase, le champ d’une nouvelle clé, aucun « Synchroniser maintenant »', async ({ page }) => {
  await monter(page, { ...BRANCHE, etat: 'cle_refusee', synchro: { ...BRANCHE.synchro, refus: { code: 'cle_refusee', message: 'refusée' } } });
  const volet = await ouvrir(page);
  await expect(volet.getByTestId('klaviyo-cle-refusee')).toContainText('collez une nouvelle clé privée');
  await expect(volet.getByTestId('klaviyo-brancher')).toHaveText('Remplacer la clé');
  await expect(volet.getByTestId('klaviyo-synchroniser')).toHaveCount(0);
});

test('🔴 débrancher se confirme : refusé, rien ne part ; accepté, le volet revient au branchement', async ({ page }) => {
  const appels = await monter(page, BRANCHE);
  const volet = await ouvrir(page);
  await volet.getByTestId('klaviyo-debrancher').click();
  await repondre(page, false, 'Débrancher Klaviyo ?');
  expect(appels.some((a) => a.methode === 'DELETE')).toBe(false);
  await volet.getByTestId('klaviyo-debrancher').click();
  await repondre(page, true, 'Les contacts déjà créés restent dans votre espace.');
  await expect(volet.getByTestId('klaviyo-cle')).toBeVisible();
  expect(appels.filter((a) => a.methode === 'DELETE')).toHaveLength(1);
});
