import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import type { Locator, Page } from '@playwright/test';
import { NAVIGATEUR, OFFRE_PRO, capturer, communs, langue, type Locale } from './donnees-demo';
import { LIMITES_DEMO } from './offre-demo';

/**
 * L'AGENCE DE DÉMONSTRATION, pour les captures de la vitrine (page « Agences ») et des trois guides d'une agence : « Boréale », ses
 * boutiques, son crédit et la console d'un de ses clients, à sa marque. Tout est inventé, chaque adresse est en `.test`.
 *
 * 🔴 La console d'un CLIENT ne porte jamais notre nom : `sansNotreNom` le vérifie avant chaque photo.
 * ⚠️ La marque d'une agence ne s'affiche que dans un build qui porte `NEXT_PUBLIC_DOMAINE_AGENCES`, et sa page de connexion ne se
 * sert qu'à son adresse : `NEXT_PUBLIC_DOMAINE_AGENCES=agences.localhost NEXT_PUBLIC_API_URL=http://127.0.0.1:3000/api/backend npm run build`.
 */
export const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" width="230" height="48" viewBox="0 0 230 48"><path d="M6 38 24 8l18 30z" fill="#0f766e"/><path d="M20 38 32 18l12 20z" fill="#5eead4"/><text x="56" y="34" font-family="Georgia,serif" font-size="30" font-weight="700" fill="#134e4a">Boréale</text></svg>';
export const MARQUE = { nom: 'Boréale', couleur: '#0f766e', emailSupport: 'aide@boreale.test', logo: '/marque/logo/boreale.png' };
/** Un client de l'agence, vu de sa console : le rôle que rend le serveur, et la marque qui l'habille. */
export const chezLeClient = (marque: Record<string, unknown> = MARQUE) => ({ role: 'marchand', nom: 'Boréale', marque });
export const LEA = 'lea@boreale.test';

export const TEXTES = {
  fr: {
    boutiques: ['Maison Colline', 'Petit Voilier', 'Les Bocaux de Jeanne', 'Vélo Tempo', 'Atelier Lin'], client: 'marie@maison-colline.test',
    messages: ['Bonjour ! La lampe Écume existe en vert ?', 'Bonjour Inès, oui, en vert sauge. Il en reste deux.', 'Parfait, je la prends. Vous livrez avant samedi ?'],
    noms: ['Inès Petit', 'Hugo Bernard', 'Chloé Garnier', 'Nathan Roux'],
    apercus: ['Parfait, je la prends. Vous livrez avant samedi ?', 'Merci, colis bien reçu !', 'Mon code de réduction marche encore ?', 'À demain, alors.'],
    resume: 'Veut la lampe Écume en vert sauge, livrée avant samedi.',
    accueil: 'Vos conversations WhatsApp, au même endroit',
    invitation: 'Bonjour, voici votre espace WhatsApp. Je vous appelle demain pour relier votre numéro.',
  },
  en: {
    boutiques: ['Hillside Home', 'Little Harbour', 'Jane’s Jars', 'Tempo Bikes', 'Linen Studio'], client: 'mary@hillside-home.test',
    messages: ['Hello! Does the Foam lamp come in green?', 'Hello Ines, yes, in sage green. Two left.', 'Great, I’ll take it. Can you deliver before Saturday?'],
    noms: ['Ines Petit', 'Hugo Bernard', 'Chloe Garnier', 'Nathan Roux'],
    apercus: ['Great, I’ll take it. Can you deliver before Saturday?', 'Thanks, parcel received!', 'Does my discount code still work?', 'See you tomorrow, then.'],
    resume: 'Wants the Foam lamp in sage green, delivered before Saturday.',
    accueil: 'Your WhatsApp conversations, in one place',
    invitation: 'Hello, here is your WhatsApp workspace. I will call you tomorrow to connect your number.',
  },
} as const;

/** Le crédit de l'agence, le même sur tous ses écrans : de quoi payer le mois qui vient. */
export const SOLDE_EUROS = 215;
const HEURES = ['09:42', '09:15', '08:58', '08:31'];
const jour = (heure: string) => `2026-12-22T${heure}:00Z`;

export const ia = (mode: string, donne = 0, reste = 0) => ({ mode, donneMicroEur: donne * 1e6, resteMicroEur: reste * 1e6, coutDuMoisMicroEur: (donne - reste) * 1e6 });
/** La boutique `i` de la liste, son numéro connecté ; `o` remplace ce que l'étape montre (son état, sa formule). */
export const boutique = (locale: Locale, i: number, formule: string, o: Record<string, unknown> = {}) => ({
  id: `t-${i}`, code: `b${i}`, nom: TEXTES[locale].boutiques[i], formule, ia: ia('aucune'), creditMessagesMicroEur: 0, utilisateurs: formule === 'pro' ? 3 : 1,
  numero: { numero: `+33 6 39 98 01 1${i}`, etat: 'relie', statutMeta: 'CONNECTED' }, ...o,
});
/** Une ligne du compte de l'agence, à son prix et à sa date (`compteDeLAgence`, `src/agences/prix.ts`). */
export const ligneDuCompte = (locale: Locale, objet: string, i: number | null, formule: string | null, centimes: number, fin: string | null, o: Record<string, unknown> = {}) => ({
  objet, clientId: i === null ? null : `t-${i}`, nom: i === null ? null : TEXTES[locale].boutiques[i], formule, premier: objet === 'client' && i === 0, centimes,
  payeJusquAu: fin === null ? null : `${fin}T10:00:00.000Z`, arretee: false, sansCredit: false, ...o,
});
export const cout = (locale: Locale, i: number | null, famille: string, poste: string, euros: number) =>
  ({ client: i === null ? null : { id: `t-${i}`, nom: TEXTES[locale].boutiques[i] }, famille, poste, microEur: Math.round(euros * 1e6) });

/** Les prix d'une agence (`PRIX_AGENCE_HT_CENTIMES`) : le premier client au prix normal, les suivants au tarif agence. */
const PRIX = { agence: 0, solo: 1_000, pro: 3_000, ligne: 2_000, premier: { solo: 1_500, pro: 4_900 } };

export interface EspaceDemo {
  /** Ce que l'offre dit de l'espace ouvert : `{ role: 'agence' }`, un client (`chezLeClient`), ou `null`, pas encore une agence. */
  agence: unknown;
  /** L'offre servie, `OFFRE_PRO` par défaut. */
  offre?: Record<string, unknown>;
  clients?: ReadonlyArray<Record<string, unknown>>;
  soldeEuros?: number;
  lignes?: ReadonlyArray<{ centimes: number }>;
  manque?: { le: string; centimes: number } | null;
  couts?: readonly unknown[];
  widgetPris?: boolean;
  /** Faux : la page Facturation sans sa carte des options, quand la photo la couperait en deux. */
  options?: boolean;
  marque?: Record<string, unknown> | null;
  /** Ce qu'un écran de plus demande à l'API : `undefined` laisse la main aux réponses communes. */
  autres?: (chemin: string, methode: string) => unknown;
}

/**
 * L'API simulée d'une agence et de la console d'un client. Une route inconnue continue vers les réponses communes
 * (`communs`), comme sur les autres captures.
 */
export async function simulerAgence(page: Page, locale: Locale, o: EspaceDemo): Promise<void> {
  const t = TEXTES[locale];
  const solde = o.soldeEuros ?? SOLDE_EUROS;
  await langue(page, locale);
  await communs(page);
  await page.route('**/marque/logo/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: LOGO }));
  await page.route('**/api/backend/**', async (route) => {
    const requete = route.request();
    const chemin = new URL(requete.url()).pathname;
    const json = (b: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    const autre = o.autres?.(chemin, requete.method());
    if (autre !== undefined) return json(autre);
    if (chemin.includes('/marque/logo/')) return route.fulfill({ contentType: 'image/svg+xml', body: LOGO });
    if (chemin.endsWith('/offre')) return json({ ...(o.offre ?? OFFRE_PRO), agence: o.agence });
    if (chemin.endsWith('/clients')) return json({ agence: { nom: 'Boréale', plafondFree: 20, suspendue: false }, clients: o.clients ?? [] });
    if (/\/tenants\/[^/]+\/agence$/.test(chemin)) {
      const options = [{ option: 'support', centimes: 10_000, prise: false, payee: false, payeJusquAu: null },
        { option: 'widget', centimes: 900, prise: o.widgetPris === true, payee: o.widgetPris === true, payeJusquAu: o.widgetPris ? '2027-01-09T10:00:00.000Z' : null }];
      const lignes = o.lignes ?? [];
      return json({
        enVente: true, prix: PRIX, refus: null, agence: o.agence === null ? null : { nom: 'Boréale', suspendue: false }, options: o.options === false ? [] : options,
        compte: o.agence === null ? null : { soldeCentimes: solde * 100, totalCentimes: lignes.reduce((n, l) => n + l.centimes, 0), lignes, manque: o.manque ?? null },
      });
    }
    if (chemin.endsWith('/agence/couts')) return json({ couts: o.couts ?? [] });
    if (chemin.endsWith('/agence/historique')) return json({ entries: [], suite: null });
    if (chemin.endsWith('/offre/factures')) return json({ factures: [], plusSurStripe: false });
    if (chemin.endsWith('/agents/solde')) return json({ soldeMicroEur: solde * 1e6, illimite: false, consommationDuMoisMicroEur: 42_000_000, plafondAtteint: false, agence: null });
    if (chemin.endsWith('/clients/marque')) {
      const version = o.marque === undefined ? { ...MARQUE, version: 'v1' } : o.marque;
      return json({ proposee: version, validee: version, domaine: null });
    }
    if (/\/conversations\/c0\/detail$/.test(chemin)) {
      return json({
        conversationId: 'c0', identite: { contactId: 'c0', waId: '33639980100', nom: 'Petit', prenom: t.noms[0].split(' ')[0], telephone: '+33639980100', email: 'ines@exemple.test', tags: [], desabonne: false, bloque: false },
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
      const toutes = t.noms.map((profileName, i) => ({ id: `c${i}`, waId: `3363998010${i}`, profileName, lastPreview: t.apercus[i], lastMessageAt: jour(HEURES[i]!), controlOwner: 'app_human', unread: i === 0 || i === 2, curseur: jour(HEURES[i]!), signaleeMain: false }));
      // Le dossier « À traiter » : les deux conversations où la balle est dans son camp.
      return json({ conversations: /traiter/i.test(new URL(requete.url()).search) ? toutes.filter((c) => c.unread) : toutes });
    }
    return route.fallback();
  });
}

/** La session de la démo sous l'adresse de qui regarde l'écran : l'agence, ou son client. À poser après `simulerAgence`. */
export async function connecteEnTantQue(page: Page, email: string, name: string): Promise<void> {
  await page.addInitScript((e) => window.localStorage.setItem('mba.session', JSON.stringify({ token: 'demo', email: e, role: 'admin', tenantId: 't-demo' })), email);
  await page.route('**/api/backend/**/me', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ email, name, role: 'admin' }) }));
}

/** L'agence vient d'ouvrir l'espace de ce client depuis sa liste : le bandeau « Revenir à mes clients » s'affiche (`lib/espace-agence.ts`). */
export const entreeChez = (page: Page, nom: string): Promise<unknown> =>
  page.addInitScript((n) => window.sessionStorage.setItem('mba.agence.client', JSON.stringify({ agence: 't-agence', client: 't-demo', nom: n })), nom);

/** 🔴 La console d'un client d'agence ne nous nomme nulle part : ni dans un texte, ni dans une image, ni dans une infobulle. */
export async function sansNotreNom(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
  const vus = await page.evaluate(() => [document.title, document.body.innerText,
    ...[...document.querySelectorAll('body *')].filter((e) => e.checkVisibility()).flatMap((e) => ['alt', 'title', 'aria-label', 'placeholder', 'src'].map((a) => e.getAttribute(a) ?? ''))]);
  const fautif = vus.find((v) => /messaging ?me/i.test(v));
  if (fautif !== undefined) throw new Error(`notre nom chez le client d'une agence : ${fautif.slice(0, 200)}`);
}

/**
 * L'e-mail d'invitation au nom de l'agence, rendu par le VRAI gabarit du serveur (`emailInvitation`, `src/auth/emails-compte.ts`), dans un
 * processus de la racine : la console n'importe rien de `src/`, que son build ne sait pas lire.
 */
export function invitation(locale: Locale): string {
  const t = TEXTES[locale];
  const demande = [locale,
    { inviterName: 'Léa Martin', inviterEmail: LEA, workspaceName: t.boutiques[0], acceptUrl: 'https://app.boreale.test/invite?token=exemple', role: 'admin' },
    { nom: MARQUE.nom, couleur: MARQUE.couleur, logo: 'https://app.boreale.test/marque/logo/boreale.png', support: MARQUE.emailSupport, invitation: t.invitation, domaine: 'boreale.test' }];
  const script = `import { emailInvitation } from './src/auth/emails-compte.ts'; process.stdout.write(emailInvitation(...${JSON.stringify(demande)}).html);`;
  const html = execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], { cwd: '..', encoding: 'utf8' });
  if (/messaging ?me/i.test(html)) throw new Error('notre nom dans l’e-mail d’une agence');
  return html;
}

/** Comment une étape se photographie, quand le défaut ne suffit pas. */
export interface Cadrage {
  /** Le bloc que la photo de la fiche montre autour du geste ; la barre du haut (`header`) : la fenêtre entière. */
  contexte?: Locator;
  fleche?: 'horizontale';
  /** Une fenêtre plus grande, en 16:10, pour un écran qui ne tient pas dans 1280 x 800. */
  vue?: { width: number; height: number };
  /** Où clique le curseur du film, le geste par défaut ; `null` : aucun clic, la caméra cadre le geste. */
  curseur?: Locator | null;
  /** Son rang dans le film, quand il montre un écran que la fiche n'a pas. */
  scene?: number;
}

/**
 * Une étape d'un guide : la photo de sa fiche (le cadre, la flèche), puis celle de son film, l'écran entier sans flèche, dans
 * `sortie/films/<clé>/` : le film pose son propre curseur (`SORTIE` de `~/engageme-motion/engageme-aide/construire.cjs`), et ses boîtes se
 * lisent toujours pour une fenêtre de 1280 x 800.
 */
export async function etape(page: Page, cle: string, numero: number, locale: Locale, geste: Locator, o: Cadrage = {}): Promise<void> {
  if (o.vue) await page.setViewportSize(o.vue);
  await capturer(page, cle, numero, locale, undefined, 'haut', geste, o.fleche ?? true, o.contexte);
  const scene = o.scene ?? numero;
  await capturer(page, `films/${cle}`, scene, locale, o.curseur === null ? geste : undefined, 'haut', o.curseur === null ? undefined : o.curseur ?? geste, false, o.contexte);
  if (!o.vue) return;
  const fichier = `e2e/captures/sortie/films/${cle}/etape-${scene}${locale === 'en' ? '-en' : ''}.json`;
  const reduire = (_: string, v: unknown): unknown => (typeof v === 'number' ? Math.round((v * 1280) / o.vue!.width) : v);
  await writeFile(fichier, JSON.stringify(JSON.parse(await readFile(fichier, 'utf8')), reduire));
}

/** Ce que les trois guides partagent : la langue du navigateur, l'hôte de la fausse API, et la double densité d'une photo rognée. */
export const ECRAN = (locale: Locale) => ({ ...NAVIGATEUR[locale], baseURL: 'http://127.0.0.1:3000', deviceScaleFactor: 2 });
/** La grille avec sa formule Solo, que la fenêtre de création lit : une personne, 250 contacts. */
export const OFFRE_AGENCE = { ...OFFRE_PRO, grille: { ...OFFRE_PRO.grille, solo: { fonctions: OFFRE_PRO.fonctions, limites: { ...LIMITES_DEMO.free, contacts: 250 } } } };
