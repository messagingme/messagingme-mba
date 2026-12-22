import { test, expect } from './aide/test';
import type { Page } from '@playwright/test';
import { calculer } from '../lib/partage/proposition';
import { repondre, repondreSurPlace } from './aide/confirmation';
import { pasDeDebordement } from './aide/largeur';
import { REGLAGES, TOTAL } from './aide/proposition';
import type { DevisDePage, DocumentRssi, EtatProposition, PageProposition, SuiteDevis } from '../lib/api/propositions';

/**
 * L'ONGLET « PAGES DEVIS » DE `/ops` : créer une page, la régler, la mettre en ligne, donner son mot de passe, l'archiver.
 * Les règles sont tenues côté serveur (`tests/ops-propositions.test.ts`) et le calcul par `tests/proposition-calcul.test.ts` ;
 * ici, ce que l'équipe voit et ce qui part vraiment. Les prix et les entreprises sont inventés.
 */
const SESSION_OPS = { token: 'session-ops-e2e', email: 'exploitant@e2e.test' };

const ID = '4169c753-311a-43bb-a334-d8a2cb7caf6f';
const page0 = (sur: Partial<PageProposition> = {}): PageProposition => ({
  id: ID, nom: 'exemple', entreprise: 'Exemple SA', siren: '732829320', site: null, statut: 'brouillon', version: 1,
  creePar: SESSION_OPS.email, creeLe: '2031-01-10T09:00:00.000Z', modifiePar: 'collegue@e2e.test', modifieLe: '2031-01-12T09:00:00.000Z',
  devis: null, devisAJour: true, anciensDevis: [], regleeParLeClient: false, reglages: structuredClone(REGLAGES), aUnMotDePasse: false, logo: null, ...sur,
});
const document0 = (sur: Partial<DocumentRssi> = {}): DocumentRssi => ({
  id: '0b6c9a1e-2f3d-4c5b-8a7e-6d5c4b3a2f10', titre: 'Politique de sécurité', groupe: 'Politiques', octets: 245_760, ajoutePar: 'collegue@e2e.test',
  ajouteLe: '2031-01-11T09:00:00.000Z', ...sur,
});
const DEVIS: DevisDePage = { numero: 'D-2031-001', statut: 'en_attente', montantMicroEur: 5_260_000_000, ecritLe: '2031-01-12T09:00:00.000Z' };

/** Une API de papier, avec sa mémoire : les pages, et ce que l'écran lui a envoyé. */
async function ouvrir(page: Page, depart: PageProposition[], documents: DocumentRssi[] = []) {
  const pages = [...depart];
  /** Ce que la recherche d'un logo trouve : sa marque, ou `null`. */
  const fichiers = { trouve: 'logo-trouve' as string | null };
  /** Ce que Pennylane répondra : `ok`, le devis suit la page ; sinon il prend du retard. */
  const comptabilite = { suite: 'ok' as SuiteDevis };
  const suivre = (p: PageProposition) => {
    if (p.devis) {
      p.devisAJour = comptabilite.suite === 'ok' || comptabilite.suite === 'ferme';
      if (comptabilite.suite === 'ok') p.devis = { ...p.devis, montantMicroEur: calculer(p.reglages, null).totalMicroEur };
    }
    return { page: p, devis: comptabilite.suite };
  };
  const envois: Array<{ geste: string; corps: Record<string, unknown> | null }> = [];
  await page.addInitScript((s) => window.localStorage.setItem('mba.sessionOps', JSON.stringify(s)), SESSION_OPS);
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname.replace(/^.*\/api\/backend/, '');
    const json = (corps: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(corps) });
    if (!chemin.startsWith('/ops/propositions')) return json({});
    if (chemin.startsWith('/ops/propositions/documents')) {
      const [, id, pdf] = /documents(?:\/([^/]+)(\/pdf)?)?$/.exec(chemin)!;
      const envoi = req.method() === 'GET' ? null : req.postDataJSON() as Partial<DocumentRssi> & { fichier?: string } | null;
      if (req.method() !== 'GET') envois.push({ geste: `${req.method()} document`, corps: envoi });
      if (pdf) return route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.7 politique' });
      if (req.method() === 'GET') return json({ documents });
      if (req.method() === 'POST') {
        const { fichier: _, ...champs } = envoi!;
        documents.push(document0({ ...champs, id: `document-${documents.length + 1}` }));
        return json({ document: documents.at(-1) }, 201);
      }
      const rang = documents.findIndex((d) => d.id === id);
      if (req.method() === 'DELETE') { documents.splice(rang, 1); return json({ ok: true }); }
      const { fichier, ...champs } = envoi!;
      documents[rang] = { ...documents[rang]!, ...champs, ...(fichier ? { octets: 1_258_291 } : {}) };
      return json({ document: documents[rang] });
    }
    const [, id, suite] = /^\/ops\/propositions(?:\/([^/]+)(?:\/(.+))?)?$/.exec(chemin)!;
    const methode = req.method();
    if (methode !== 'GET') envois.push({ geste: `${methode} ${suite ?? (id ? 'page' : 'liste')}`, corps: req.postDataJSON() as Record<string, unknown> | null });
    if (!id && methode === 'GET') return json({ pages: pages.map(({ reglages: _r, aUnMotDePasse: _m, anciensDevis: _a, regleeParLeClient: _c, ...etat }): EtatProposition => etat) });
    if (!id) {
      const c = req.postDataJSON() as { entreprise: string; nom: string; depuis: string | null };
      const source = pages.find((p) => p.id === c.depuis);
      const neuve = page0({ id: '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f', nom: c.nom, entreprise: c.entreprise, siren: null, reglages: structuredClone(source!.reglages) });
      pages.unshift(neuve);
      return json({ page: neuve }, 201);
    }
    const p = pages.find((x) => x.id === id)!;
    if (methode === 'GET' && !suite) return json({ page: p });
    if (suite === 'mot-de-passe') return json({ motDePasse: methode === 'GET' ? 'Exemple-1234-5678' : 'Exemple-8765-4321' });
    if (suite === 'devis') return json(suivre(p));
    if (suite === 'logo') {
      if (methode === 'GET') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="20"><rect width="80" height="20"/></svg>' });
      if (methode === 'POST' && fichiers.trouve === null) return json({ error: 'aucun logo trouvé sur ce site : déposez-en un', code: 'aucun_logo' }, 422);
      p.logo = methode === 'DELETE' ? null : methode === 'PUT' ? 'logo-depose' : fichiers.trouve;
      return json({ page: p });
    }
    if (suite === 'archive') { Object.assign(p, { statut: 'archivee', version: p.version + 1 }); return json({ page: p }); }
    const corps = req.postDataJSON() as Partial<PageProposition> & { version: number };
    if (corps.version !== p.version) {
      return json({ error: 'quelqu’un a modifié cette page depuis que vous l’avez ouverte : rechargez-la', code: 'version' }, 409);
    }
    if (suite === 'mise-en-ligne') {
      Object.assign(p, { statut: 'en_ligne', version: p.version + 1, aUnMotDePasse: true });
      return json({ ...suivre(p), motDePasse: 'Exemple-1234-5678' });
    }
    Object.assign(p, corps, { version: p.version + 1 });
    return json(suivre(p));
  });
  await page.goto('/ops?tab=devis');
  return { pages, envois, comptabilite, fichiers };
}
const envoye = (envois: Array<{ geste: string; corps: Record<string, unknown> | null }>, geste: string) => envois.filter((e) => e.geste === geste);

test('d’une page à la suivante : recopier, régler, voir le total bouger, mettre en ligne, donner le mot de passe, archiver', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const { envois } = await ouvrir(page, [page0({ statut: 'en_ligne', aUnMotDePasse: true })]);
  await expect(page.getByTestId('propositions-ligne-exemple')).toContainText('Exemple SA');
  await expect(page.getByTestId('propositions-ligne-exemple')).toContainText('En ligne');

  await page.getByTestId('propositions-nouvelle').click();
  await expect(page.getByTestId('proposition-nouvelle-depuis')).toHaveValue(ID);
  await page.getByTestId('proposition-nouvelle-entreprise').fill('Société d’Été & Fils <b>');
  await expect(page.getByTestId('proposition-nouvelle-nom')).toHaveValue('societe-d-ete-fils-b');
  await page.getByTestId('proposition-nouvelle-nom').fill('ete');
  await page.getByTestId('proposition-nouvelle-creer').click();
  expect(envoye(envois, 'POST liste')[0]!.corps).toEqual({ entreprise: 'Société d’Été & Fils <b>', nom: 'ete', siren: null, site: null, depuis: ID });

  // Le formulaire s'ouvre sur les réglages repris ; il ne manque que ce qui est propre au client.
  await expect(page.getByTestId('proposition-formulaire')).toContainText('Société d’Été & Fils <b>');
  await expect(page.getByTestId('proposition-total')).toHaveText(TOTAL);
  await expect(page.getByTestId('proposition-manques')).toContainText('le SIREN de l’entreprise');
  await expect(page.getByTestId('proposition-publier')).toBeDisabled();

  await page.getByTestId('proposition-licence').fill('350,50');
  await expect(page.getByTestId('proposition-total')).toHaveText('5 321,50 €');
  await page.getByTestId('proposition-siren').fill('732 829 321');
  await expect(page.getByTestId('proposition-a-corriger')).toBeVisible();
  await page.getByTestId('proposition-siren').fill('732 829 320');
  await expect(page.getByTestId('proposition-manques')).toHaveCount(0);

  // « Mettre en ligne » enregistre d'abord ce qui est à l'écran.
  await page.getByTestId('proposition-publier').click();
  await expect(page.getByTestId('proposition-acces-mot-de-passe')).toHaveText('Exemple-1234-5678');
  await expect(page.getByTestId('proposition-acces-adresse')).toHaveAttribute('href', 'https://app.messagingme.fr/devis/ete/');
  const enregistre = envoye(envois, 'PUT page')[0]!.corps as unknown as PageProposition;
  expect(enregistre).toMatchObject({ version: 1, siren: '732829320', site: null });
  expect(enregistre.reglages).toEqual({ ...REGLAGES, licence: { ...REGLAGES.licence, prixMensuelMicroEur: 350_500_000 } });
  expect(envoye(envois, 'POST mise-en-ligne')[0]!.corps).toEqual({ version: 2 });

  await page.getByTestId('proposition-acces-copier').click();
  await expect(page.getByTestId('proposition-acces-copier')).toHaveText('Copié');
  // Windows range les retours à la ligne du presse-papiers en « \r\n ».
  expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, '')).toBe('https://app.messagingme.fr/devis/ete/\nMot de passe : Exemple-1234-5678');
  await page.getByTestId('proposition-acces-changer').click();
  await repondreSurPlace(page, true);
  await expect(page.getByTestId('proposition-acces-mot-de-passe')).toHaveText('Exemple-8765-4321');
  await page.getByTestId('modale-fermer').click();

  await expect(page.getByTestId('proposition-nom')).toBeDisabled();
  await page.getByTestId('proposition-archiver').click();
  await repondre(page, true, 'ne pourra plus l’ouvrir');
  await expect(page.getByTestId('proposition-publier')).toHaveText('Remettre en ligne');
  // Archivée, elle garde l'adresse que son client a reçue : un autre client se fait par une copie.
  await expect(page.getByTestId('proposition-nom')).toBeDisabled();
  await page.getByTestId('proposition-retour').click();
  await page.getByTestId('propositions-archivees').click();
  await expect(page.getByTestId('propositions-ligne-ete')).toContainText('Archivée');
});

test('🔴 un montant mal tapé ne part jamais, et ne devient pas un autre montant', async ({ page }) => {
  const { envois } = await ouvrir(page, [page0()]);
  await page.getByTestId('propositions-ouvrir').click();
  await page.getByTestId('proposition-licence').fill('1.100');
  await expect(page.getByTestId('proposition-licence')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByTestId('proposition-total')).toHaveText('à corriger');
  await expect(page.getByTestId('proposition-enregistrer')).toBeDisabled();
  await expect(page.getByTestId('proposition-publier')).toBeDisabled();

  await page.getByTestId('proposition-licence').fill('1 250');
  await expect(page.getByTestId('proposition-total')).toHaveText('8 020,00 €');
  // Un prix vidé n'est pas un prix à zéro : il se réclame, et le brouillon s'enregistre quand même.
  await page.getByTestId('proposition-prix-tranche').fill('');
  await expect(page.getByTestId('proposition-manques')).toContainText('le prix d’une tranche de conversations');
  await page.getByTestId('proposition-enregistrer').click();
  await expect(page.getByTestId('proposition-enregistrer')).toHaveText('Enregistrée');
  const { reglages } = envoye(envois, 'PUT page')[0]!.corps as unknown as PageProposition;
  expect(reglages.licence).toMatchObject({ prixMensuelMicroEur: 1_250_000_000, prixTrancheMicroEur: null });
});

test('🔴 un collègue a enregistré entre-temps : la saisie reste à l’écran, et on choisit de la remplacer', async ({ page }) => {
  const { pages } = await ouvrir(page, [page0()]);
  await page.getByTestId('propositions-ouvrir').click();
  await page.getByTestId('proposition-licence').fill('400');
  Object.assign(pages[0]!, { version: 2, reglages: { ...REGLAGES, licence: { ...REGLAGES.licence, prixMensuelMicroEur: 999_000_000 } } });
  await page.getByTestId('proposition-enregistrer').click();
  await expect(page.getByTestId('proposition-refus')).toContainText('quelqu’un a modifié cette page');
  await expect(page.getByTestId('proposition-licence')).toHaveValue('400');
  await page.getByTestId('proposition-recharger').click();
  await expect(page.getByTestId('proposition-licence')).toHaveValue('999');
  await expect(page.getByTestId('proposition-enregistrer')).toBeDisabled();
});

test('🔴 archiver une page qu’un collègue vient de changer n’écrase pas son travail ensuite', async ({ page }) => {
  const { pages, envois } = await ouvrir(page, [page0({ statut: 'en_ligne', aUnMotDePasse: true })]);
  await page.getByTestId('propositions-ouvrir').click();
  await page.getByTestId('proposition-licence').fill('400');
  Object.assign(pages[0]!, { version: 2, reglages: { ...REGLAGES, licence: { ...REGLAGES.licence, prixMensuelMicroEur: 999_000_000 } } });
  await page.getByTestId('proposition-archiver').click();
  await repondre(page, true, 'ne pourra plus l’ouvrir');
  await expect(page.getByTestId('proposition-formulaire')).toContainText('Archivée');
  await page.getByTestId('proposition-enregistrer').click();
  await expect(page.getByTestId('proposition-refus')).toContainText('quelqu’un a modifié cette page');
  expect(envoye(envois, 'PUT page')[0]!.corps).toMatchObject({ version: 1 });
  expect(pages[0]!.reglages.licence.prixMensuelMicroEur).toBe(999_000_000);
});

test('🔴 quitter sans enregistrer se demande, par le retour comme par un autre onglet', async ({ page }) => {
  await ouvrir(page, [page0()]);
  await page.getByTestId('propositions-ouvrir').click();
  await page.getByTestId('proposition-licence').fill('400');
  await page.getByTestId('mba-tab-dupliquer').click();
  await repondre(page, false, 'sera perdu');
  await expect(page.getByTestId('proposition-licence')).toHaveValue('400');
  await page.getByTestId('proposition-retour').click();
  await repondre(page, true, 'sera perdu');
  await expect(page.getByTestId('propositions')).toBeVisible();
  // Plus rien à perdre : l'onglet change sans rien demander.
  await page.getByTestId('mba-tab-dupliquer').click();
  await expect(page.getByTestId('propositions')).toHaveCount(0);
});

test('🔴 une session qui finit pendant la saisie ne l’efface pas : elle est reprise à la réouverture, et peut s’abandonner', async ({ page }) => {
  const { envois } = await ouvrir(page, [page0()]);
  await page.getByTestId('propositions-ouvrir').click();
  await page.getByTestId('proposition-licence').fill('400');
  await page.getByTestId('proposition-carte-titre').fill('Un titre retapé');
  await page.route('**/api/backend/ops/propositions/**', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"non"}' }));
  await page.getByTestId('proposition-enregistrer').click();
  await expect(page.getByTestId('proposition-formulaire')).toHaveCount(0);

  // Reconnecté dans le même onglet.
  await page.unroute('**/api/backend/ops/propositions/**');
  await page.goto('/ops?tab=devis');
  await page.getByTestId('propositions-ouvrir').click();
  await expect(page.getByTestId('proposition-saisie-reprise')).toContainText('n’avait pas été enregistrée');
  await expect(page.getByTestId('proposition-licence')).toHaveValue('400');
  await expect(page.getByTestId('proposition-carte-titre')).toHaveValue('Un titre retapé');
  await page.getByTestId('proposition-saisie-abandonner').click();
  await expect(page.getByTestId('proposition-licence')).toHaveValue('300');
  await expect(page.getByTestId('proposition-saisie-reprise')).toHaveCount(0);

  // Reprise puis enregistrée, elle ne se repropose plus, et ce qui se tape ensuite n'est pas « la dernière saisie ».
  await page.getByTestId('proposition-licence').fill('450');
  await page.goto('/ops?tab=devis');
  await page.getByTestId('propositions-ouvrir').click();
  await expect(page.getByTestId('proposition-saisie-reprise')).toBeVisible();
  await page.getByTestId('proposition-enregistrer').click();
  await expect(page.getByTestId('proposition-enregistrer')).toHaveText('Enregistrée');
  expect((envoye(envois, 'PUT page').at(-1)!.corps as unknown as PageProposition).reglages.licence.prixMensuelMicroEur).toBe(450_000_000);
  await page.getByTestId('proposition-licence').fill('460');
  await expect(page.getByTestId('proposition-saisie-reprise')).toHaveCount(0);
  await page.getByTestId('proposition-licence').fill('450');
  await page.getByTestId('proposition-enregistrer').click();
  await expect(page.getByTestId('proposition-enregistrer')).toHaveText('Enregistrée');
  await page.getByTestId('proposition-retour').click();
  await page.getByTestId('propositions-ouvrir').click();
  await expect(page.getByTestId('proposition-licence')).toHaveValue('450');
  await expect(page.getByTestId('proposition-saisie-reprise')).toHaveCount(0);
});

test('🔴 « Précédent » et le rechargement ne perdent pas la saisie, et « Quitter » la demande', async ({ page }) => {
  await ouvrir(page, [page0()]);
  // Entré sans changer de document, comme par le menu du compte : le navigateur ne demande alors rien.
  await page.evaluate(() => { window.history.pushState(null, '', '/ops?tab=devis'); });
  await page.getByTestId('propositions-ouvrir').click();
  await page.getByTestId('proposition-licence').fill('400');
  await page.goto('/ops?tab=devis');
  await page.getByTestId('propositions-ouvrir').click();
  await expect(page.getByTestId('proposition-licence')).toHaveValue('400');

  await page.getByRole('button', { name: 'Quitter' }).click();
  await repondre(page, false, 'sera perdu');
  await expect(page.getByTestId('proposition-licence')).toHaveValue('400');
  await page.getByRole('button', { name: 'Quitter' }).click();
  await repondre(page, true, 'sera perdu');
  await expect(page.getByTestId('proposition-formulaire')).toHaveCount(0);
  await page.goto('/ops?tab=devis');
  await page.getByTestId('propositions-ouvrir').click();
  await expect(page.getByTestId('proposition-licence')).toHaveValue('300');
});

test('les cas d’usage, les cartes, les options et la formation se règlent, et partent comme on les a tapés', async ({ page }) => {
  const { envois } = await ouvrir(page, [page0()]);
  await page.getByTestId('propositions-ouvrir').click();
  // Par mois : le même volume, montré autrement.
  await page.getByTestId('proposition-cas-periode').selectOption('mois');
  await expect(page.getByTestId('proposition-cas-volume')).toHaveValue(/^1\s000$/);
  await expect(page.getByTestId('proposition-total')).toHaveText(TOTAL);
  await page.getByTestId('proposition-cas-volume').fill('2000');
  await expect(page.getByTestId('proposition-total')).toHaveText('5 440,00 €');
  // Un volume illisible ne survit pas au changement d'unité : il se redemande, au lieu d'afficher « NaN ».
  await page.getByTestId('proposition-cas-volume').fill('deux mille');
  await page.getByTestId('proposition-cas-periode').selectOption('an');
  await expect(page.getByTestId('proposition-cas-volume')).toHaveValue('');
  await expect(page.getByTestId('proposition-manques')).toContainText('le volume du cas « Promotions »');
  await page.getByTestId('proposition-cas-volume').fill('24000');
  await expect(page.getByTestId('proposition-total')).toHaveText('5 440,00 €');

  await page.getByTestId('proposition-cas-ajouter').click();
  const second = page.getByTestId('proposition-cas').nth(1);
  await second.getByTestId('proposition-cas-nom').fill('Suivi de commande');
  await expect(page.getByTestId('proposition-manques')).toContainText('le volume du cas « Suivi de commande »');
  await page.getByTestId('proposition-cas').first().getByTestId('proposition-cas-retirer').click();
  await repondreSurPlace(page, true);
  await expect(page.getByTestId('proposition-cas')).toHaveCount(1);
  await expect(page.getByTestId('proposition-cas-nom')).toHaveValue('Suivi de commande');

  await page.getByTestId('proposition-carte-points').fill('Un point\n\n  Un autre  \n');
  await page.getByTestId('proposition-option-ajouter').click();
  await page.getByTestId('proposition-option-nom').fill('Renfort');
  await page.getByTestId('proposition-option-jours').fill('0,5');
  await page.getByTestId('proposition-formation').check();
  await page.getByTestId('proposition-formation-sessions').fill('2');
  await page.getByTestId('proposition-formation-heures').fill('1,5');
  await page.getByTestId('proposition-formation-prix').fill('80');
  await page.getByTestId('proposition-enregistrer').click();
  await expect(page.getByTestId('proposition-enregistrer')).toHaveText('Enregistrée');

  const { reglages } = envoye(envois, 'PUT page')[0]!.corps as unknown as PageProposition;
  expect(reglages.cas).toHaveLength(1);
  expect(reglages.cas[0]).toMatchObject({ nom: 'Suivi de commande', volumeAnnuel: null, delivrance: 92 });
  // 🔴 Jamais l'identifiant d'un cas retiré : le client retrouverait sur l'un ce qu'il avait réglé sur l'autre.
  expect(reglages.cas[0]!.id).toMatch(/^[a-z0-9]{12,24}$/);
  expect(reglages.miseEnPlace.cartes).toEqual([{ titre: 'Cadrage', points: ['Un point', 'Un autre'] }]);
  expect(reglages.miseEnPlace.options).toMatchObject([{ nom: 'Renfort', joursParSemaine: 0.5 }]);
  expect(reglages.miseEnPlace.formation).toEqual({ sessions: 2, heuresParSession: 1.5, prixHeureMicroEur: 80_000_000 });
});

test('une erreur de clic se rattrape : la durée rétablie, l’option confirmée, la formation retrouvée', async ({ page }) => {
  await ouvrir(page, [page0()]);
  await page.getByTestId('propositions-ouvrir').click();
  await page.getByTestId('proposition-duree').selectOption('1');
  await expect(page.getByTestId('proposition-setup')).toHaveValue('0');
  await page.getByTestId('proposition-duree').selectOption(String(REGLAGES.calendrier.dureeTotale));
  await expect(page.getByTestId('proposition-setup')).toHaveValue(String(REGLAGES.calendrier.miseEnPlace));
  await expect(page.getByTestId('proposition-total')).toHaveText(TOTAL);

  await page.getByTestId('proposition-option-ajouter').click();
  await page.getByTestId('proposition-option-retirer').click();
  await repondreSurPlace(page, false);
  await expect(page.getByTestId('proposition-option')).toHaveCount(1);

  await page.getByTestId('proposition-formation').check();
  await page.getByTestId('proposition-formation-prix').fill('80');
  await page.getByTestId('proposition-formation').uncheck();
  await expect(page.getByTestId('proposition-formation-prix')).toHaveCount(0);
  await page.getByTestId('proposition-formation').check();
  await expect(page.getByTestId('proposition-formation-prix')).toHaveValue('80');
});

test('une carte trop longue se voit avant d’enregistrer, et une question ouverte ne passe pas d’une carte à l’autre', async ({ page }) => {
  const reglages = structuredClone(REGLAGES);
  reglages.miseEnPlace.cartes = ['Un', 'Deux', 'Trois'].map((titre) => ({ titre, points: ['Un point'] }));
  await ouvrir(page, [page0({ reglages })]);
  await page.getByTestId('propositions-ouvrir').click();
  const carte = (n: number) => page.getByTestId('proposition-carte').nth(n);
  await carte(1).getByTestId('proposition-carte-retirer').click();
  await carte(0).getByTestId('proposition-carte-retirer').click();
  await carte(0).getByTestId('confirmation-oui').click();
  await expect(page.getByTestId('proposition-carte')).toHaveCount(2);
  await expect(page.getByTestId('confirmation-en-ligne')).toHaveCount(0);

  const points = carte(0).getByTestId('proposition-carte-points');
  await points.fill(Array.from({ length: 13 }, (_, i) => `Point ${i + 1}`).join('\n'));
  await expect(points).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByTestId('proposition-enregistrer')).toBeDisabled();
  await points.fill('Un seul point');
  await expect(points).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByTestId('proposition-enregistrer')).toBeEnabled();
});

test('deux cas du même nom : la liste de ce qui manque ne garde pas de ligne fantôme', async ({ page }) => {
  const reglages = structuredClone(REGLAGES);
  reglages.cas = ['un', 'deux'].map((id) => ({ ...REGLAGES.cas[0]!, id, volumeAnnuel: null }));
  await ouvrir(page, [page0({ reglages, siren: null })]);
  await page.getByTestId('propositions-ouvrir').click();
  const lignes = page.getByTestId('proposition-manques').locator('li');
  await expect(lignes).toHaveCount(3);
  // Une ligne d'avant les deux jumelles s'en va : React, à clés égales, en laissait une de trop à l'écran.
  await page.getByTestId('proposition-siren').fill('732 829 320');
  await expect(lignes).toHaveCount(2);
});

test('une création en cours ne se ferme pas : sa réponse ne remplace jamais une autre page ouverte entre-temps', async ({ page }) => {
  await ouvrir(page, [page0()]);
  let liberer = () => undefined as void;
  const retenue = new Promise<void>((r) => { liberer = r; });
  await page.route('**/api/backend/ops/propositions', async (route) => {
    if (route.request().method() === 'POST') await retenue;
    await route.fallback();
  });
  await page.getByTestId('propositions-nouvelle').click();
  await page.getByTestId('proposition-nouvelle-entreprise').fill('Autre SA');
  await page.getByTestId('proposition-nouvelle-creer').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('proposition-nouvelle')).toBeVisible();
  liberer();
  await expect(page.getByTestId('proposition-formulaire')).toContainText('Autre SA');
});

test('une panne se dit et se réessaie : la liste, et un mot de passe dont on ignore s’il a changé', async ({ page }) => {
  await ouvrir(page, [page0({ statut: 'en_ligne', aUnMotDePasse: true })]);
  await page.route('**/api/backend/ops/propositions', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"en panne"}' }));
  await page.goto('/ops?tab=devis');
  await expect(page.getByTestId('propositions-erreur')).toBeVisible();
  await page.unroute('**/api/backend/ops/propositions');
  await page.getByTestId('propositions-reessayer').click();

  await page.getByTestId('propositions-acces').click();
  await expect(page.getByTestId('proposition-acces-mot-de-passe')).toHaveText('Exemple-1234-5678');
  await page.route('**/mot-de-passe', (route) => route.abort());
  await page.getByTestId('proposition-acces-changer').click();
  await repondreSurPlace(page, true);
  await expect(page.getByTestId('proposition-acces-refus')).toBeVisible();
  await expect(page.getByTestId('proposition-acces-mot-de-passe')).toHaveCount(0);
});

test('une page en ligne ne s’enregistre pas incomplète, et le bouton dit pourquoi', async ({ page }) => {
  await ouvrir(page, [page0({ statut: 'en_ligne', aUnMotDePasse: true })]);
  await page.getByTestId('propositions-ouvrir').click();
  await page.getByTestId('proposition-licence').fill('');
  await expect(page.getByTestId('proposition-manques')).toContainText('À remplir pour enregistrer');
  await expect(page.getByTestId('proposition-enregistrer')).toBeDisabled();
});

test('le devis se lit dans la liste et dans la page ; enregistrer un prix le fait suivre', async ({ page }) => {
  await ouvrir(page, [
    page0({ statut: 'en_ligne', aUnMotDePasse: true, devis: DEVIS, regleeParLeClient: true, anciensDevis: [{ ...DEVIS, numero: 'D-2030-009', statut: 'expire' }] }),
    page0({ id: '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f', nom: 'sans-devis' }),
  ]);
  const ligne = page.getByTestId('propositions-ligne-exemple');
  await expect(ligne).toContainText('D-2031-001');
  await expect(ligne).toContainText(/5\s260,00\s€ HT/);
  await expect(page.getByTestId('propositions-ligne-sans-devis')).toContainText('Pas de devis');

  await ligne.getByTestId('propositions-ouvrir').click();
  const bloc = page.getByTestId('proposition-devis');
  await expect(bloc).toContainText('D-2031-001');
  await expect(bloc).toContainText(/5\s260,00\s€ HT/);
  // Le total au départ en dit un autre : c'est le client qui a réglé celui-ci.
  await expect(bloc).toContainText('avec les réglages du client');
  await expect(bloc).toContainText('Avant lui : D-2030-009 (expiré)');
  await page.getByTestId('proposition-licence').fill('350,50');
  await page.getByTestId('proposition-enregistrer').click();
  await expect(bloc).toContainText(/5\s321,50\s€ HT/);
  await expect(page.getByTestId('proposition-devis-retard')).toHaveCount(0);
});

test('🔴 un devis qui n’a pas suivi le dit avec sa raison, et se rattrape sans ressaisir', async ({ page }) => {
  const { envois, comptabilite } = await ouvrir(page, [page0({ statut: 'en_ligne', aUnMotDePasse: true, devis: DEVIS })]);
  await page.getByTestId('propositions-ouvrir').click();
  comptabilite.suite = 'panne';
  await page.getByTestId('proposition-licence').fill('350,50');
  await page.getByTestId('proposition-enregistrer').click();
  // La page, elle, est enregistrée.
  await expect(page.getByTestId('proposition-enregistrer')).toHaveText('Enregistrée');
  await expect(page.getByTestId('proposition-devis-retard')).toContainText('Pennylane n’a pas répondu');
  comptabilite.suite = 'siren_introuvable';
  await page.getByTestId('proposition-devis-reessayer').click();
  await expect(page.getByTestId('proposition-devis-retard')).toContainText('ce SIREN');
  comptabilite.suite = 'ok';
  await page.getByTestId('proposition-devis-reessayer').click();
  await expect(page.getByTestId('proposition-devis-retard')).toHaveCount(0);
  await expect(page.getByTestId('proposition-devis')).toContainText(/5\s321,50\s€ HT/);
  expect(envoye(envois, 'PUT page')).toHaveLength(1);
});

test('🔴 un devis accepté, ou mort, se dit avant d’enregistrer', async ({ page }) => {
  const { comptabilite } = await ouvrir(page, [page0({ statut: 'en_ligne', aUnMotDePasse: true, devis: { ...DEVIS, statut: 'accepte' } })]);
  comptabilite.suite = 'ferme';
  await page.getByTestId('propositions-ouvrir').click();
  const avis = page.getByTestId('proposition-devis-ferme');
  await expect(avis).toContainText('accepté');
  await expect(avis).toContainText('pas le devis');
  await page.getByTestId('proposition-licence').fill('350,50');
  await page.getByTestId('proposition-enregistrer').click();
  await expect(page.getByTestId('proposition-enregistrer')).toHaveText('Enregistrée');
  await expect(page.getByTestId('proposition-devis')).toContainText(/5\s260,00\s€ HT/);
  await expect(page.getByTestId('proposition-devis-retard')).toHaveCount(0);
});

test('une page archivée n’appelle pas à réessayer : son devis suivra à sa remise en ligne', async ({ page }) => {
  await ouvrir(page, [page0({ statut: 'archivee', aUnMotDePasse: true, devis: DEVIS, devisAJour: false })]);
  await page.getByTestId('propositions-archivees').click();
  await page.getByTestId('propositions-ouvrir').click();
  await expect(page.getByTestId('proposition-devis-retard')).toContainText('remise en ligne');
  await expect(page.getByTestId('proposition-devis-reessayer')).toHaveCount(0);
});

const PNG = { name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') };
const pdf = (name: string, octets = 20) => ({ name, mimeType: 'application/pdf', buffer: Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(octets)]) });

test('le logo se cherche dès qu’on quitte le site, se remplace et se retire, sans rien enregistrer d’autre', async ({ page }) => {
  const { envois, pages } = await ouvrir(page, [page0()]);
  await page.getByTestId('propositions-ouvrir').click();
  const bloc = page.getByTestId('proposition-logo');
  await expect(bloc).toContainText('Pas encore de logo');
  await expect(bloc.getByTestId('proposition-logo-chercher')).toBeDisabled();
  await page.getByTestId('proposition-licence').fill('400');
  await page.getByTestId('proposition-site').fill('www.exemple.fr');
  await page.getByTestId('proposition-siren').focus();
  await expect(bloc.locator('img')).toBeVisible();
  // 🔴 Jamais une adresse `blob:` : elle vit dans l'origine de la console, et ce SVG, ouvert dans un onglet, y lirait la session.
  await expect(bloc.locator('img')).toHaveAttribute('src', /^data:image\/svg\+xml;base64,/);
  expect(envoye(envois, 'POST logo').map((e) => e.corps)).toEqual([{ site: 'www.exemple.fr' }]);
  // Le reste de la saisie attend toujours « Enregistrer », et l'enregistrer ne perd pas le logo.
  await expect(page.getByTestId('proposition-licence')).toHaveValue('400');
  await page.getByTestId('proposition-enregistrer').click();
  await expect(page.getByTestId('proposition-enregistrer')).toHaveText('Enregistrée');
  await expect(bloc.locator('img')).toBeVisible();

  await bloc.getByTestId('proposition-logo-fichier').setInputFiles(PNG);
  await expect.poll(() => envoye(envois, 'PUT logo').length).toBe(1);
  expect(envoye(envois, 'PUT logo')[0]!.corps).toEqual({ fichier: `data:image/png;base64,${PNG.buffer.toString('base64')}` });
  // Une page qui a son logo ne le perd pas parce qu'on repasse par le site.
  await page.getByTestId('proposition-site').fill('www.exemple.com');
  await page.getByTestId('proposition-siren').focus();
  await bloc.getByTestId('proposition-logo-fichier').setInputFiles({ ...PNG, buffer: Buffer.alloc(300_001) });
  await expect(bloc).toContainText('300 Ko');
  expect(envoye(envois, 'POST logo')).toHaveLength(1);
  expect(envoye(envois, 'PUT logo')).toHaveLength(1);

  await bloc.getByTestId('proposition-logo-retirer').click();
  await repondreSurPlace(page, true);
  await expect(bloc).toContainText('Pas encore de logo');
  expect(pages[0]!.logo).toBeNull();
});

test('un logo introuvable se dit, sans insister à chaque passage ; le bouton, lui, recommence', async ({ page }) => {
  const { envois, fichiers } = await ouvrir(page, [page0({ site: 'https://www.exemple.fr/' })]);
  fichiers.trouve = null;
  await page.getByTestId('propositions-ouvrir').click();
  const bloc = page.getByTestId('proposition-logo');
  // Regarder le champ ne lance rien : seulement un site qu'on vient de changer.
  await page.getByTestId('proposition-site').focus();
  await page.getByTestId('proposition-siren').focus();
  await page.getByTestId('proposition-site').fill('www.exemple.com');
  await page.getByTestId('proposition-siren').focus();
  await expect(bloc).toContainText('déposez-en un');
  await page.getByTestId('proposition-site').focus();
  await page.getByTestId('proposition-siren').focus();
  expect(envoye(envois, 'POST logo')).toHaveLength(1);
  fichiers.trouve = 'logo-trouve';
  await bloc.getByTestId('proposition-logo-chercher').click();
  await expect(bloc.locator('img')).toBeVisible();
  await expect(bloc).not.toContainText('déposez-en un');
});

test('un site corrigé pendant qu’on cherche encore le premier : une seule recherche à la fois', async ({ page }) => {
  const { envois } = await ouvrir(page, [page0()]);
  await page.getByTestId('propositions-ouvrir').click();
  let repondreMaintenant = () => undefined as void;
  const attente = new Promise<void>((ok) => { repondreMaintenant = ok; });
  await page.route('**/ops/propositions/*/logo', async (route) => { if (route.request().method() === 'POST') await attente; await route.fallback(); });
  const site = page.getByTestId('proposition-site');
  await site.fill('www.exemple.fr');
  await site.blur();
  await expect(page.getByTestId('proposition-logo')).toContainText('Un instant');
  await site.fill('www.exemple.com');
  await site.blur();
  repondreMaintenant();
  await expect(page.getByTestId('proposition-logo').locator('img')).toBeVisible();
  expect(envoye(envois, 'POST logo').map((e) => e.corps)).toEqual([{ site: 'www.exemple.fr' }]);
});

test('un refus au milieu de plusieurs PDF nomme ceux qui ne sont pas partis', async ({ page }) => {
  const { envois } = await ouvrir(page, [page0()], [document0()]);
  const section = page.getByTestId('documents-rssi');
  let refuser = true;
  await page.route('**/ops/propositions/documents', (route) => (refuser && (route.request().postDataJSON() as { titre?: string } | null)?.titre === 'Reprise'
    ? route.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"le stockage ne répond pas"}' }) : route.fallback()));
  await section.getByTestId('documents-rssi-fichiers').setInputFiles([pdf('Sauvegarde.pdf'), pdf('Reprise.pdf'), pdf('Continuité.pdf')]);
  await expect(section).toContainText('Pas ajoutés : Reprise.pdf, Continuité.pdf');
  await expect(section.getByTestId('document-rssi')).toHaveCount(2);
  refuser = false;
  await section.getByTestId('documents-rssi-fichiers').setInputFiles([pdf('Reprise.pdf'), pdf('Continuité.pdf')]);
  await expect(section.getByTestId('document-rssi')).toHaveCount(4);
  await expect(section).not.toContainText('Pas ajoutés');
  expect(envoye(envois, 'POST document').map((e) => e.corps!.titre)).toEqual(['Sauvegarde', 'Reprise', 'Continuité']);
});

test('ce qu’on retape pendant que le titre s’enregistre n’est pas remplacé', async ({ page }) => {
  const { envois } = await ouvrir(page, [page0()], [document0()]);
  const titre = page.getByTestId('document-rssi-titre');
  let repondreMaintenant = () => undefined as void;
  const attente = new Promise<void>((ok) => { repondreMaintenant = ok; });
  await page.route('**/ops/propositions/documents/*', async (route) => { await attente; await route.fallback(); });
  await titre.fill('PSSI');
  await titre.blur();
  await titre.fill('PSSI 2031');
  repondreMaintenant();
  await expect.poll(() => envoye(envois, 'PUT document').length).toBe(1);
  await expect(page.getByTestId('document-rssi-telecharger')).toBeEnabled();
  await expect(titre).toHaveValue('PSSI 2031');
  await titre.blur();
  await expect.poll(() => envoye(envois, 'PUT document').map((e) => e.corps)).toEqual([{ titre: 'PSSI' }, { titre: 'PSSI 2031' }]);
});

test('les documents RSSI s’ajoutent à plusieurs, dans l’ordre, à leur thème et au titre de leur fichier', async ({ page }) => {
  const { envois } = await ouvrir(page, [page0()], [document0()]);
  const section = page.getByTestId('documents-rssi');
  await expect(section.getByTestId('document-rssi')).toHaveCount(1);
  await expect(section.getByTestId('document-rssi')).toContainText('240 Ko');
  await section.getByTestId('documents-rssi-theme').fill('Plans');
  await section.getByTestId('documents-rssi-fichiers').setInputFiles([pdf('Plan_de_reprise.pdf'), pdf('Énorme.pdf', 10 * 1024 * 1024), pdf('Plan de continuité.PDF')]);
  await expect(section.getByTestId('document-rssi')).toHaveCount(3);
  expect(envoye(envois, 'POST document').map((e) => [e.corps!.titre, e.corps!.groupe])).toEqual([['Plan de reprise', 'Plans'], ['Plan de continuité', 'Plans']]);
  expect(envoye(envois, 'POST document')[0]!.corps!.fichier).toMatch(/^data:application\/pdf;base64,JVBERi0xLjcK/);
  await expect(section).toContainText('Énorme.pdf');
  await expect(section).toContainText('10 Mo');
});

test('un document RSSI se renomme et change de thème sur place, se remplace, se télécharge et se retire', async ({ page }) => {
  const { envois } = await ouvrir(page, [page0()], [document0(), document0({ id: 'autre', titre: 'Annexe', groupe: '' })]);
  const premier = page.getByTestId('document-rssi').first();
  const titre = premier.getByTestId('document-rssi-titre'), theme = premier.getByTestId('document-rssi-theme');
  await titre.fill('PSSI');
  await theme.fill('Contrat');
  await titre.focus();
  await expect.poll(() => envoye(envois, 'PUT document').map((e) => e.corps)).toEqual([{ titre: 'PSSI' }, { groupe: 'Contrat' }]);
  // Rien de changé, rien ne part ; un titre vidé par erreur revient.
  await theme.focus();
  await titre.fill('  ');
  await theme.focus();
  await expect(titre).toHaveValue('PSSI');
  expect(envoye(envois, 'PUT document')).toHaveLength(2);

  await premier.getByTestId('document-rssi-fichier').setInputFiles(pdf('PSSI_v2.pdf'));
  await expect(premier).toContainText('1,2 Mo');
  // Son titre et sa place ne changent pas : c'est le même document, dans une version plus récente.
  await expect(titre).toHaveValue('PSSI');
  expect(Object.keys(envoye(envois, 'PUT document').at(-1)!.corps!)).toEqual(['fichier']);

  const [recu] = await Promise.all([page.waitForEvent('download'), premier.getByTestId('document-rssi-telecharger').click()]);
  expect(recu.suggestedFilename()).toBe('PSSI.pdf');
  await premier.getByTestId('document-rssi-retirer').click();
  await repondreSurPlace(page, true);
  await expect(page.getByTestId('document-rssi')).toHaveCount(1);
  await expect(page.getByTestId('document-rssi-titre')).toHaveValue('Annexe');
});

test('🔴 une modification refusée reste à l’écran avec sa raison, et repart à la sortie suivante', async ({ page }) => {
  const { envois } = await ouvrir(page, [page0()], [document0()]);
  const titre = page.getByTestId('document-rssi-titre');
  await page.route('**/ops/propositions/documents/*', (route) => route.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"le stockage ne répond pas"}' }));
  await titre.fill('PSSI');
  await titre.blur();
  await expect(page.getByTestId('documents-rssi')).toContainText('le stockage ne répond pas');
  await expect(titre).toHaveValue('PSSI');
  await page.unroute('**/ops/propositions/documents/*');
  await titre.focus();
  await titre.blur();
  await expect.poll(() => envoye(envois, 'PUT document').map((e) => e.corps)).toEqual([{ titre: 'PSSI' }]);
  await expect(page.getByTestId('documents-rssi')).not.toContainText('le stockage ne répond pas');
});

test('la case d’une page retire les documents RSSI à son client', async ({ page }) => {
  const { envois } = await ouvrir(page, [page0()]);
  await page.getByTestId('propositions-ouvrir').click();
  await expect(page.getByTestId('proposition-documents-rssi')).toBeChecked();
  await page.getByTestId('proposition-documents-rssi').uncheck();
  await page.getByTestId('proposition-enregistrer').click();
  await expect(page.getByTestId('proposition-enregistrer')).toHaveText('Enregistrée');
  expect((envoye(envois, 'PUT page')[0]!.corps as unknown as PageProposition).reglages.documentsRssi).toBe(false);
});

test('🔴 une API d’avant le logo et les documents : rien ne s’en montre, et la page s’enregistre', async ({ page }) => {
  const ancienne = page0();
  delete ancienne.logo;
  const { envois } = await ouvrir(page, [ancienne]);
  await page.route('**/ops/propositions/documents', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"cette page n’existe pas"}' }));
  await page.goto('/ops?tab=devis');
  await expect(page.getByTestId('propositions-ligne-exemple')).toBeVisible();
  await expect(page.getByTestId('documents-rssi')).toHaveCount(0);
  await page.getByTestId('propositions-ouvrir').click();
  await page.getByTestId('proposition-site').fill('www.exemple.fr');
  await page.getByTestId('proposition-siren').focus();
  await expect(page.getByTestId('proposition-logo')).toHaveCount(0);
  await expect(page.getByTestId('proposition-documents-rssi')).toHaveCount(0);
  await page.getByTestId('proposition-enregistrer').click();
  await expect(page.getByTestId('proposition-enregistrer')).toHaveText('Enregistrée');
  expect(envoye(envois, 'POST logo')).toEqual([]);
});

test('une API d’avant : l’onglet dit que les pages ne sont pas encore disponibles', async ({ page }) => {
  await page.addInitScript((s) => window.localStorage.setItem('mba.sessionOps', JSON.stringify(s)), SESSION_OPS);
  await page.route('**/api/backend/**', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"Not Found"}' }));
  await page.goto('/ops?tab=devis');
  await expect(page.getByTestId('propositions-erreur')).toContainText('pas encore disponibles');
});

test('au téléphone, le formulaire tient dans la largeur', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await ouvrir(page, [page0({ entreprise: 'Une entreprise au nom vraiment très long & Fils', statut: 'en_ligne', aUnMotDePasse: true, devis: DEVIS, devisAJour: false, logo: 'a' })], [document0()]);
  await expect(page.getByTestId('document-rssi')).toBeVisible();
  await pasDeDebordement(page);
  await page.getByTestId('propositions-ouvrir').click();
  await page.getByTestId('proposition-option-ajouter').click();
  await expect(page.getByTestId('proposition-total')).toHaveText(TOTAL);
  await pasDeDebordement(page);
});
