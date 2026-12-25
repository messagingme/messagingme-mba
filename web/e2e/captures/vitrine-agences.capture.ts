import { test, expect, type Page } from '../aide/test';
import { NAVIGATEUR, OFFRE_PRO, communs, langue, type Locale } from './donnees-demo';

/**
 * LES TROIS ÉCRANS DE LA PAGE « AGENCES » DE LA VITRINE : l'Inbox d'un client, à la marque de son agence, la liste des clients de cette
 * agence, et sa facturation. L'agence (« Boréale ») et ses boutiques sont inventées.
 * ⚠️ La marque d'une agence ne s'affiche que dans un build qui porte `NEXT_PUBLIC_DOMAINE_AGENCES`.
 */
const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" width="230" height="48" viewBox="0 0 230 48"><path d="M6 38 24 8l18 30z" fill="#0f766e"/><path d="M20 38 32 18l12 20z" fill="#5eead4"/><text x="56" y="34" font-family="Georgia,serif" font-size="30" font-weight="700" fill="#134e4a">Boréale</text></svg>';
const MARQUE = { nom: 'Boréale', couleur: '#0f766e', emailSupport: 'aide@boreale.test', logo: '/marque/logo/boreale.png' };
const T = {
  fr: { boutiques: ['Maison Colline', 'Petit Voilier', 'Les Bocaux de Jeanne', 'Vélo Tempo', 'Atelier Lin'], messages: ['Bonjour ! La lampe Écume existe en vert ?', 'Bonjour Inès, oui, en vert sauge. Il en reste deux.', 'Parfait, je la prends. Vous livrez avant samedi ?'], noms: ['Inès Petit', 'Hugo Bernard', 'Chloé Garnier', 'Nathan Roux'], apercus: ['Parfait, je la prends. Vous livrez avant samedi ?', 'Merci, colis bien reçu !', 'Mon code de réduction marche encore ?', 'À demain, alors.'], resume: 'Veut la lampe Écume en vert sauge, livrée avant samedi.' },
  en: { boutiques: ['Hillside Home', 'Little Harbour', 'Jane’s Jars', 'Tempo Bikes', 'Linen Studio'], messages: ['Hello! Does the Foam lamp come in green?', 'Hello Ines, yes, in sage green. Two left.', 'Great, I’ll take it. Can you deliver before Saturday?'], noms: ['Ines Petit', 'Hugo Bernard', 'Chloe Garnier', 'Nathan Roux'], apercus: ['Great, I’ll take it. Can you deliver before Saturday?', 'Thanks, parcel received!', 'Does my discount code still work?', 'See you tomorrow, then.'], resume: 'Wants the Foam lamp in sage green, delivered before Saturday.' },
} as const;
/** Le crédit de l'agence, le même sur les deux écrans : de quoi payer le mois qui vient. */
const SOLDE_EUROS = 215;
const HEURES = ['09:42', '09:15', '08:58', '08:31'];
const jour = (heure: string) => `2026-12-22T${heure}:00Z`;

async function monter(page: Page, locale: Locale, agence: unknown): Promise<void> {
  const t = T[locale];
  await langue(page, locale);
  await communs(page);
  await page.route('**/marque/logo/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: LOGO }));
  await page.route('**/api/backend/**', async (route) => {
    const url = route.request().url();
    const chemin = new URL(url).pathname;
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin.includes('/marque/logo/')) return route.fulfill({ contentType: 'image/svg+xml', body: LOGO });
    if (chemin.endsWith('/offre')) return json({ ...OFFRE_PRO, agence });
    if (chemin.endsWith('/clients')) {
      const ia = (mode: string, donne = 0, reste = 0) => ({ mode, donneMicroEur: donne * 1e6, resteMicroEur: reste * 1e6, coutDuMoisMicroEur: (donne - reste) * 1e6 });
      const formules = ['pro', 'solo', 'solo', 'pro', 'base'];
      const ias = [ia('illimite', 14, 0), ia('budget', 20, 13), ia('aucune'), ia('budget', 30, 0), ia('aucune')];
      return json({
        agence: { nom: 'Boréale', plafondFree: 20, suspendue: false },
        clients: t.boutiques.map((nom, i) => ({
          id: `t-${i}`, code: `b${i}`, nom, formule: formules[i], ia: ias[i], creditMessagesMicroEur: 0, utilisateurs: [4, 1, 1, 3, 1][i],
          numero: i === 4 ? null : { numero: `+33 6 39 98 01 1${i}`, etat: 'relie', statutMeta: 'CONNECTED' },
        })),
      });
    }
    if (/\/tenants\/[^/]+\/agence$/.test(chemin)) {
      const ligne = (objet: string, i: number | null, formule: string | null, centimes: number, fin: string) => ({ objet, clientId: i === null ? null : `t-${i}`, nom: i === null ? null : t.boutiques[i], formule, premier: objet === 'client' && i === 0, centimes, payeJusquAu: `${fin}T10:00:00.000Z`, arretee: false, sansCredit: false });
      const lignes = [ligne('client', 0, 'pro', 4_900, '2027-01-14'), ligne('client', 1, 'solo', 1_000, '2027-01-03'), ligne('client', 2, 'solo', 1_000, '2027-01-18'), ligne('client', 3, 'pro', 3_000, '2027-01-21'), ligne('ligne', 0, null, 2_000, '2027-01-14'), ligne('widget', null, null, 900, '2027-01-09')];
      return json({ enVente: true, prix: { agence: 0, solo: 1_000, pro: 3_000, ligne: 2_000, premier: { solo: 1_500, pro: 4_900 } }, refus: null, agence: { nom: 'Boréale', suspendue: false },
        options: [{ option: 'support', centimes: 10_000, prise: false, payee: false, payeJusquAu: null }, { option: 'widget', centimes: 900, prise: true, payee: true, payeJusquAu: '2027-01-09T10:00:00.000Z' }], compte: { soldeCentimes: SOLDE_EUROS * 100, totalCentimes: 12_800, lignes, manque: null } });
    }
    if (chemin.endsWith('/agence/couts')) {
      const cout = (i: number | null, famille: string, poste: string, euros: number) => ({ client: i === null ? null : { id: `t-${i}`, nom: t.boutiques[i] }, famille, poste, microEur: Math.round(euros * 1e6) });
      return json({ couts: [cout(0, 'mois', 'pro', 49), cout(0, 'mois', 'ligne', 20), cout(0, 'ia', 'agent', 14), cout(3, 'mois', 'pro', 30), cout(3, 'ia', 'agent', 21), cout(1, 'mois', 'solo', 10), cout(1, 'ia', 'agent', 7), cout(2, 'mois', 'solo', 10), cout(null, 'mois', 'widget', 9)] });
    }
    if (chemin.endsWith('/agence/historique')) return json({ entries: [], suite: null });
    if (chemin.endsWith('/offre/factures')) return json({ factures: [], plusSurStripe: false });
    if (chemin.endsWith('/agents/solde')) return json({ soldeMicroEur: SOLDE_EUROS * 1e6, illimite: false, consommationDuMoisMicroEur: 42_000_000, plafondAtteint: false, agence: null });
    if (chemin.endsWith('/clients/marque')) return json({ proposee: { ...MARQUE, version: 'v1' }, validee: { ...MARQUE, version: 'v1' }, domaine: null });
    if (/\/conversations\/c0\/detail$/.test(chemin)) {
      return json({
        conversationId: 'c0', identite: { contactId: 'c0', waId: '33639980100', nom: 'Petit', prenom: 'Inès', telephone: '+33639980100', email: 'ines@exemple.test', tags: [], desabonne: false, bloque: false },
        resume: t.resume, assignation: null, historique: [],
      });
    }
    if (/\/conversations\/counts/.test(chemin)) return json({ tout: 4, aTraiter: 2, signalees: 0, archivees: 0, traitees: 2, nonAffectees: 2, parMembre: [], parGroupe: [] });
    if (/\/conversations\/c0\/messages/.test(chemin)) {
      return json({
        messages: t.messages.map((body, i) => ({ id: `m${i}`, direction: i === 1 ? 'out' : 'in', type: 'text', body, buttonPayload: null, createdAt: jour(`09:4${i}`), ...(i === 1 ? { status: 'read' } : {}) })),
        windowOpen: true, controlOwner: 'app_human', waId: '33639980100', lastInboundAt: jour('09:42'),
      });
    }
    if (/\/conversations$/.test(chemin)) {
      return json({ conversations: t.noms.map((profileName, i) => ({ id: `c${i}`, waId: `3363998010${i}`, profileName, lastPreview: t.apercus[i], lastMessageAt: jour(HEURES[i]!), controlOwner: 'app_human', unread: i === 0 || i === 2, curseur: jour(HEURES[i]!), signaleeMain: false })) });
    }
    return route.fallback();
  });
}
const ecrire = (page: Page, nom: string, locale: Locale) => page.screenshot({ path: `e2e/captures/sortie/agences/${nom}${locale === 'en' ? '-en' : ''}.png` });

for (const locale of ['fr', 'en'] as Locale[]) {
  test.describe(locale, () => {
    test.use({ ...NAVIGATEUR[locale], baseURL: 'http://127.0.0.1:3000', viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5 });

    test(`l’Inbox d’un client, à la marque de son agence (${locale})`, async ({ page }) => {
      await monter(page, locale, { role: 'marchand', nom: 'Boréale', marque: MARQUE });
      await page.goto('/inbox');
      await expect(page.getByRole('img', { name: 'Boréale' }).first()).toBeVisible();
      await page.getByRole('button', { name: /Ouvrir la conversation|Open (the )?conversation/ }).first().click();
      await expect(page.getByText(T[locale].messages[1]).last()).toBeVisible();
      await expect(page.locator('body')).not.toContainText(/messaging ?me/i);
      await ecrire(page, 'inbox', locale);
    });

    test(`les clients de l’agence (${locale})`, async ({ page }) => {
      await monter(page, locale, { role: 'agence' });
      await page.goto('/clients');
      await expect(page.getByTestId('clients-a-regler')).toBeVisible();
      await expect(page.getByTestId('chiffre-credit')).toBeVisible();
      await ecrire(page, 'clients', locale);
    });

    test(`la facturation de l’agence (${locale})`, async ({ page }) => {
      await monter(page, locale, { role: 'agence' });
      await page.goto('/agence');
      await expect(page.getByTestId('agence-total')).toHaveText(/128/);
      await ecrire(page, 'facturation', locale);
    });
  });
}
