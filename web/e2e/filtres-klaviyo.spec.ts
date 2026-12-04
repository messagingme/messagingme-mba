import { test, expect } from './aide/test';
import { TREIZE_POUCES, pasDeDebordement } from './aide/largeur';

/**
 * LE VOLET « KLAVIYO » DES FILTRES (intégration Klaviyo, lot B, livraison B2-console) : les segments Klaviyo suivis et lus
 * se ciblent dans la liste des contacts (et l'audience d'une campagne, même panneau), un par un ou cumulés, ou se copient
 * en étiquette Messaging Me par l'action en masse.
 *
 * 🔴 Les cas qui comptent le plus : un segment pas encore lu ne se cible pas ; sans Klaviyo branché, aucun volet ; mais un
 * critère déjà posé (un segment enregistré par Claude, Klaviyo débranché depuis) garde le volet visible et ouvert, pour
 * qu'on voie pourquoi la liste a maigri et qu'on puisse le retirer.
 */
const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };
const CONTACT = {
  id: 'ct1', profileName: 'Anna Vip', phoneE164: '+33600000001', bsuid: null, optInStatus: 'opted_in',
  tags: ['Klaviyo'], fields: {}, createdAt: '2026-01-01T00:00:00Z',
};
/** `GET .../contacts/segments` : l'API annonce la liste des segments Klaviyo, ou ne la connaît pas. */
const ANNONCE = { boutique: null, activiteCompleteDepuis: '2026-11-03', segmentsKlaviyo: true };
const SANS_ANNONCE = { boutique: null, activiteCompleteDepuis: '2026-11-03' };

const segment = (segmentId: string, nom: string, o: Record<string, unknown> = {}) => ({
  segmentId, nom, suivi: true, absent: false, luLe: '2026-12-04T08:00:00.000Z', partiel: false,
  membres: 9, fiches: 4, sansMobile: 0, horsLimite: 0, ...o,
});
/** `GET .../contacts/segments/segments-klaviyo` : la vue de la carte de Tools > Intégrations, sans la clé. */
const vue = (segments: unknown[], o: Record<string, unknown> = {}) => ({
  branchee: true, etat: 'branchee', brancheeLe: '2026-12-04T07:00:00.000Z', attestation: null,
  texteAttestation: { fr: '', en: '' },
  synchro: { synchroLe: '2026-12-04T08:00:00.000Z', enCours: false, refus: null, profilsLus: 12, fichesCreees: 4 },
  segments, segmentsMax: 20, ...o,
});
const LUS = vue([
  segment('Y6nRLr', 'Paniers abandonnés'), segment('Xa12', 'VIP', { fiches: 1, partiel: true }),
  segment('Nv01', 'Nouveaux', { luLe: null, fiches: 0 }),
  segment('Ps01', 'Pas suivi', { suivi: false }), segment('Ds01', 'Disparu', { absent: true }),
]);
const DEBRANCHE = vue([], { branchee: false, etat: null, brancheeLe: null, synchro: { synchroLe: null, enCours: false, refus: null, profilsLus: 0, fichesCreees: 0 } });
const CRITERE = '{"segments":["Y6nRLr"],"mode":"toutes"}';

interface Trace { requetes: URLSearchParams[]; masse: unknown[]; lectures: number }

/**
 * `klaviyo` : la vue rendue par la liste des segments, ou une fonction du numéro de l'appel. `enregistres` : les segments
 * enregistrés de l'espace (`GET .../contacts/segments-enregistres`).
 */
async function mock(
  page: import('@playwright/test').Page,
  segments: unknown,
  klaviyo: unknown | ((appel: number) => unknown) = LUS,
  enregistres: unknown[] = [],
): Promise<Trace> {
  const trace: Trace = { requetes: [], masse: [], lectures: 0 };
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const url = new URL(route.request().url());
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (url.pathname.endsWith('/contacts/segments/segments-klaviyo')) {
      trace.lectures += 1;
      return json(typeof klaviyo === 'function' ? klaviyo(trace.lectures) : klaviyo);
    }
    if (url.pathname.endsWith('/contacts/segments-enregistres')) return json({ segments: enregistres });
    if (url.pathname.endsWith('/contacts/bulk')) { trace.masse.push(route.request().postDataJSON()); return json({ affected: 4 }); }
    if (url.pathname.endsWith('/contacts/segments')) return json(segments);
    if (url.pathname.endsWith('/conversations/todo-count')) return json({ count: 0 });
    if (url.pathname.endsWith('/contacts')) { trace.requetes.push(url.searchParams); return json({ contacts: [CONTACT], total: 1 }); }
    if (url.pathname.endsWith('/user-fields')) return json({ fields: [] });
    if (url.pathname.endsWith('/tags')) return json({ tags: [] });
    if (url.pathname.endsWith('/me')) return json({ email: 'admin@e2e.test', name: 'Jean Test', role: 'admin' });
    return json({});
  });
  return trace;
}

/** Le critère Klaviyo de la dernière requête de la liste (il voyage dans `fields`, opérateur `segment`). */
function critere(trace: Trace): string | undefined {
  let champs: unknown;
  try { champs = JSON.parse(trace.requetes.at(-1)?.get('fields') ?? '[]'); } catch { return undefined; }
  if (!Array.isArray(champs)) return undefined;
  const c = champs.find((x) => x?.op === 'segment' && x?.key === 'segment_segment_klaviyo');
  return c === undefined ? undefined : String(c.value);
}

async function ouvrir(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/contacts');
  await page.getByTestId('contacts-toggle-filters').click();
}

/** Déplie le volet Klaviyo, replié par défaut. */
async function deplier(page: import('@playwright/test').Page): Promise<void> {
  await expect(page.getByTestId('filtres-klaviyo')).not.toHaveAttribute('open', '');
  await page.getByTestId('filtres-klaviyo-titre').click();
  await expect(page.getByTestId('filtres-klaviyo')).toHaveAttribute('open', '');
}

test.describe('Contacts : le volet Klaviyo des filtres', () => {
  test.use({ viewport: TREIZE_POUCES });

  test('🔴 seuls les segments suivis et lus se ciblent ; deux se cumulent, le mode change, retirer le retire', async ({ page }) => {
    const trace = await mock(page, ANNONCE);
    await ouvrir(page);
    await deplier(page);
    const resultats = page.getByTestId('filtre-segments-klaviyo-resultat');
    await expect(resultats).toHaveCount(3);
    await expect(resultats.nth(0)).toContainText('Paniers abandonnés · 4 contacts · lu le');
    await expect(resultats.nth(1)).toContainText('VIP · 1 contact · lu le');
    await expect(resultats.nth(1)).toContainText('lecture en cours ou inachevée');
    await expect(resultats.nth(2)).toContainText('Nouveaux · pas encore lu');
    await expect(resultats.nth(2).getByTestId('segment-klaviyo-cibler')).toHaveCount(0);
    await expect(page.getByTestId('filtre-segments-klaviyo-resultats')).not.toContainText('Pas suivi');
    await expect(page.getByTestId('filtre-segments-klaviyo-resultats')).not.toContainText('Disparu');

    await resultats.nth(0).getByTestId('segment-klaviyo-cibler').click();
    await expect(page.getByTestId('filtre-segment-klaviyo-puce')).toHaveText(/Paniers abandonnés/);
    await expect.poll(() => critere(trace)).toBe(CRITERE);
    await resultats.nth(1).getByTestId('segment-klaviyo-cibler').click();
    await expect.poll(() => critere(trace)).toBe('{"segments":["Y6nRLr","Xa12"],"mode":"toutes"}');
    await page.getByTestId('filtre-segment-klaviyo-mode').selectOption('une');
    await expect.poll(() => critere(trace)).toBe('{"segments":["Y6nRLr","Xa12"],"mode":"une"}');
    // Cibler deux fois le même segment ne le double pas.
    await resultats.nth(0).getByTestId('segment-klaviyo-cibler').click();
    await expect(page.getByTestId('filtre-segment-klaviyo-puce')).toHaveCount(2);
    await page.getByTestId('filtre-segment-klaviyo-retirer').first().click();
    await expect.poll(() => critere(trace)).toBe('{"segments":["Xa12"],"mode":"une"}');
    await page.getByTestId('filtre-segment-klaviyo-retirer').first().click();
    await expect.poll(() => critere(trace)).toBeUndefined();
    await expect(page.getByTestId('filtre-segment-klaviyo')).toHaveCount(0);
  });

  test('🔴 la copie en étiquette Messaging Me : par l’action en masse sur ce segment, sans poser de critère', async ({ page }) => {
    const trace = await mock(page, ANNONCE);
    await ouvrir(page);
    await deplier(page);
    await page.getByTestId('segment-klaviyo-copier').first().click();
    await expect(page.getByTestId('segment-klaviyo-copie')).toContainText('elle ne suivra pas Klaviyo ensuite, et elle ne donne aucun consentement');
    await expect(page.getByTestId('segment-klaviyo-copie-nom')).toHaveValue('Paniers abandonnés');
    await page.getByTestId('segment-klaviyo-copie-nom').fill('Paniers');
    await page.getByTestId('segment-klaviyo-copie-valider').click();
    await expect(page.getByTestId('segment-klaviyo-copiee')).toContainText(
      'Étiquette Messaging Me « Paniers » posée sur 4 contacts. Elle ne suivra pas le segment Klaviyo ensuite.',
    );
    expect(trace.masse).toEqual([{
      target: { filters: { fieldFilters: [{ key: 'segment_segment_klaviyo', op: 'segment', value: CRITERE }] } },
      action: { type: 'add_tag', tags: ['Paniers'] },
    }]);
    expect(critere(trace)).toBeUndefined();
  });

  test('🔴 aucun segment suivi : la phrase dit où les choisir', async ({ page }) => {
    await mock(page, ANNONCE, vue([segment('Ps01', 'Pas suivi', { suivi: false })]));
    await ouvrir(page);
    await deplier(page);
    await expect(page.getByTestId('filtre-segments-klaviyo-aucun')).toContainText('choisissez ceux à suivre dans Tools > Intégrations > Klaviyo');
    await expect(page.getByTestId('filtre-segments-klaviyo-aucun').getByRole('link')).toHaveAttribute('href', '/integrations#integration-klaviyo');
    await expect(page.getByTestId('filtre-segments-klaviyo-resultat')).toHaveCount(0);
  });

  test('🔴 Klaviyo pas branché : la liste est lue, aucun volet', async ({ page }) => {
    const trace = await mock(page, ANNONCE, DEBRANCHE);
    await ouvrir(page);
    await expect.poll(() => trace.lectures).toBeGreaterThan(0);
    await expect(page.getByTestId('segments-enregistres')).toBeVisible();
    await expect(page.getByTestId('filtres-klaviyo')).toHaveCount(0);
  });

  test('🔴 une API qui n’annonce pas la liste : aucun volet, aucune lecture', async ({ page }) => {
    const trace = await mock(page, SANS_ANNONCE);
    await ouvrir(page);
    await expect(page.getByTestId('segments-enregistres')).toBeVisible();
    await expect(page.getByTestId('filtres-klaviyo')).toHaveCount(0);
    expect(trace.lectures).toBe(0);
  });

  test('🔴 un segment enregistré avec un segment Klaviyo, Klaviyo débranché : le volet le montre ouvert, et on le retire', async ({ page }) => {
    const trace = await mock(page, ANNONCE, DEBRANCHE, [
      { id: 'sg1', nom: 'Paniers (Claude)', filtres: { fieldFilters: [{ key: 'segment_segment_klaviyo', op: 'segment', value: CRITERE }] } },
    ]);
    await ouvrir(page);
    await expect(page.getByTestId('filtres-klaviyo')).toHaveCount(0);
    await page.getByTestId('segments-enregistres-liste').selectOption('sg1');
    await expect(page.getByTestId('filtres-klaviyo')).toHaveAttribute('open', '');
    // Débranché, la liste ne nomme plus le segment : son identifiant Klaviyo le désigne.
    await expect(page.getByTestId('filtre-segment-klaviyo-puce')).toHaveText(/Y6nRLr/);
    await expect.poll(() => critere(trace)).toBe(CRITERE);
    await page.getByTestId('filtre-segment-klaviyo-retirer').click();
    await expect.poll(() => critere(trace)).toBeUndefined();
    await expect(page.getByTestId('filtres-klaviyo')).toHaveCount(0);
  });

  test('🔴 un critère Klaviyo illisible (un segment enregistré abîmé) : le volet le montre, et on le retire', async ({ page }) => {
    const abime = '{"segments":[],"mode":"toutes"}';
    const trace = await mock(page, ANNONCE, DEBRANCHE, [
      { id: 'sg2', nom: 'Abîmé', filtres: { fieldFilters: [{ key: 'segment_segment_klaviyo', op: 'segment', value: abime }] } },
    ]);
    await ouvrir(page);
    await page.getByTestId('segments-enregistres-liste').selectOption('sg2');
    await expect(page.getByTestId('filtres-klaviyo')).toHaveAttribute('open', '');
    await expect(page.getByTestId('filtre-segment-klaviyo-illisible')).toContainText('Un critère Klaviyo illisible est posé.');
    await expect.poll(() => critere(trace)).toBe(abime);
    await page.getByTestId('filtre-segment-klaviyo-illisible-retirer').click();
    await expect.poll(() => critere(trace)).toBeUndefined();
    await expect(page.getByTestId('filtres-klaviyo')).toHaveCount(0);
  });

  test('pendant une lecture, la liste se relit jusqu’à ce qu’elle finisse', async ({ page }) => {
    const enCours = vue([segment('Y6nRLr', 'Paniers abandonnés', { luLe: null, fiches: 0, partiel: true })], {
      synchro: { synchroLe: null, enCours: true, refus: null, profilsLus: 0, fichesCreees: 0 },
    });
    const trace = await mock(page, ANNONCE, (appel: number) => (appel === 1 ? enCours : LUS));
    await ouvrir(page);
    await deplier(page);
    await expect(page.getByTestId('filtre-segments-klaviyo-en-cours')).toBeVisible();
    await expect(page.getByTestId('segment-klaviyo-cibler')).toHaveCount(0);
    await expect(page.getByTestId('segment-klaviyo-cibler').first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('filtre-segments-klaviyo-en-cours')).toHaveCount(0);
    expect(trace.lectures).toBeGreaterThanOrEqual(2);
  });

  test('sur un 13 pouces, le volet Klaviyo ne fait pas déborder le panneau', async ({ page }) => {
    await mock(page, ANNONCE);
    await ouvrir(page);
    await deplier(page);
    await page.getByTestId('segment-klaviyo-cibler').first().click();
    await page.getByTestId('segment-klaviyo-cibler').nth(1).click();
    await expect(page.getByTestId('filtre-segment-klaviyo-mode')).toBeVisible();
    await page.getByTestId('segment-klaviyo-copier').first().click();
    await expect(page.getByTestId('segment-klaviyo-copie')).toBeVisible();
    await pasDeDebordement(page);
  });
});
