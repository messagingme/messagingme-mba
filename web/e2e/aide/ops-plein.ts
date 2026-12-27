import type { Page } from '@playwright/test';

/**
 * UNE CONSOLE D'EXPLOITATION PLEINE (2026-12-27) : chaque onglet de `/ops` avec de quoi remplir ses cartes, ses tableaux
 * et ses courbes, noms longs compris. Les autres specs ne montent que la carte qu'ils éprouvent, sur des listes vides : un
 * écran vide ne déborde jamais, et la lecture au téléphone (`ops-mobile.spec.ts`) ne se juge que plein.
 *
 * Tous les noms sont inventés. Les formes sont celles des routes (`lib/api/compte.ts` et voisins).
 */
export const SESSION_OPS = { token: 'session-ops-e2e', email: 'exploitant@e2e.test' };

const heures = (n: number): string => new Date(Date.now() - n * 3600_000).toISOString();
const serie = (base: number): Array<{ heure: string; valeur: number }> =>
  Array.from({ length: 24 }, (_, i) => ({ heure: heures(24 - i), valeur: Math.round((base + (i % 5) * 1.7) * 10) / 10 }));

const SEUILS = {
  accuses: { orange: 60, rouge: 120 }, entrants: { orange: 5, rouge: 30 }, connexions: { orange: 70, rouge: 85 },
  erreurs: { orange: 1, rouge: 5 }, battement: { orange: 120, rouge: 300 }, processeurBase: { orange: 60, rouge: 80 },
  processeurMachine: { orange: 60, rouge: 80 }, memoireWorker: { orange: 70, rouge: 85 }, secondeCopie: { orange: 3, rouge: 60 },
};

const ESPACES = [
  { id: 't-fleuriste', nom: 'Fleuriste Rose et Compagnie du Marché', offre: 'solo' },
  { id: 't-boulangerie', nom: 'Boulangerie Martin', offre: 'pro' },
  { id: 't-libraire', nom: 'Librairie Zoé', offre: 'base' },
];

const OVERVIEW = {
  revision: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0',
  tenants: ESPACES.map((e, i) => ({
    id: e.id, name: e.nom, code: e.id.slice(2, 8), createdAt: '2026-12-01T00:00:00Z', offre: e.offre, mbaEnabled: i === 1,
    users: 3, contacts: 1250, messages: 48_210, templatesUsed: 12, lastSendAt: '2026-12-26T10:00:00Z',
    phone: '+33 5 25 68 02 50', phoneStatus: 'CONNECTED', quality: 'GREEN', emails: [`gerant@${e.id}.exemple.test`],
  })),
  daily: Array.from({ length: 14 }, (_, i) => ({ date: `2026-12-${String(13 + i).padStart(2, '0')}`, count: 400 + i * 37 })),
  queues: [
    { queue: 'webhook', backlog: 3, active: 2, failed: 0, ageMaxSecondes: 4 },
    { queue: 'webhook-status-prioritaire', backlog: 120, active: 8, failed: 1, ageMaxSecondes: 95 },
    { queue: 'campaign-run', backlog: 0, active: 1, failed: 0, ageMaxSecondes: 0 },
    { queue: 'conversation-analysis-avancee', backlog: 14, active: 1, failed: 2, ageMaxSecondes: 310 },
  ],
  queuesParGroupe: [
    { queue: 'campaign-run', groupe: 'aaaaaaaa-0000-4000-8000-000000000001', backlog: 40, ageMaxSecondes: 620 },
    { queue: 'webhook', groupe: '33612345678', backlog: 6, ageMaxSecondes: 45 },
  ],
  workers: [
    { role: 'principal', beatAt: heures(0), bootedAt: heures(30), instance: 'mm-workers-principal-7f9c', ageSeconds: 12 },
    { role: 'analyse', beatAt: heures(0), bootedAt: heures(30), instance: 'mm-workers-analyse-2b4d', ageSeconds: 20 },
    { role: 'campagnes', beatAt: heures(1), bootedAt: heures(30), instance: 'mm-workers-campagnes-9e1a', ageSeconds: 3600 },
  ],
  poolInstantane: { process: 'api', total: 18, libres: 11, enAttente: 0, max: 20, maxMsDepuisDemarrage: 240 },
  attentesPool: Array.from({ length: 30 }, (_, i) => ({
    process: i % 2 ? 'api' : 'worker-principal', minute: new Date(Date.now() - (30 - i) * 60_000).toISOString(),
    echantillons: 60, attentes: i % 7 === 0 ? 4 : 0, maxMs: 30 + i, maxAttenteMs: i % 7 === 0 ? 80 : 0, moyenneMs: 6,
  })),
  latences: [
    { queue: 'webhook', echantillons: 9120, attenteP50Secondes: 0.2, attenteP95Secondes: 1.4, boutEnBoutP95Secondes: 2.1, boutEnBoutMaxSecondes: 9, seuilSecondes: 5 },
    { queue: 'webhook-status-prioritaire', echantillons: 40_210, attenteP50Secondes: 0.4, attenteP95Secondes: 12, boutEnBoutP95Secondes: 14.5, boutEnBoutMaxSecondes: 96, seuilSecondes: 60 },
    { queue: 'conversation-analysis-avancee', echantillons: 310, attenteP50Secondes: 3, attenteP95Secondes: 80, boutEnBoutP95Secondes: 140, boutEnBoutMaxSecondes: 410 },
  ],
  latencesHttp: [
    { methode: 'POST', route: '/webhook/meta', code: 200, groupe: 'webhooks', requetes: 51_230, p50Ms: 9, p95Ms: 41, maxMs: 900, moyenneMs: 14 },
    { methode: 'GET', route: '/tenants/:tenantId/conversations/:conversationId/messages', code: 200, groupe: 'inbox', requetes: 8120, p50Ms: 38, p95Ms: 910, maxMs: 4200, moyenneMs: 120 },
    { methode: 'POST', route: '/v1/sends', code: 429, groupe: 'v1', requetes: 96, p50Ms: 3, p95Ms: 8, maxMs: 20, moyenneMs: 4 },
    { methode: 'GET', route: '/tenants/:tenantId/contacts/:contactId/historique/export', code: 499, groupe: 'autres', requetes: 12, p50Ms: null, p95Ms: null, maxMs: 30_000, moyenneMs: 9000 },
  ],
  tachesFond: [
    { process: 'worker-principal', tache: 'agregats-analyse-des-conversations', passes: 24, echecs: 1, sautees: 0, sommeMs: 720_000, maxMs: 360_000, lignes: 12_400, maxLignes: 3100, derniere: heures(1) },
    { process: 'worker-principal', tache: 'heartbeat', passes: 1440, echecs: 0, sautees: 0, sommeMs: 5800, maxMs: 40, lignes: null, maxLignes: null, derniere: heures(0) },
    { process: 'worker-campagnes', tache: 'webhooks-muets-sweep', passes: 288, echecs: 0, sautees: 3, sommeMs: 91_000, maxMs: 2200, lignes: 40, maxLignes: 8, derniere: heures(0) },
  ],
};

const SANTE = {
  briques: [
    { cle: 'api', etat: 'vert', mesure: 0 },
    { cle: 'workers', etat: 'vert', mesure: 12, detail: 'principal' },
    { cle: 'memoire-workers', etat: 'orange', mesure: 75, detail: 'analyse' },
    { cle: 'machine', etat: 'vert', mesure: 22 },
    { cle: 'base', etat: 'orange', mesure: 75 },
    { cle: 'processeur-base', etat: 'vert', mesure: 6.7 },
    { cle: 'entrants', etat: 'vert', mesure: 2 },
    { cle: 'accuses', etat: 'rouge', mesure: 150 },
    { cle: 'hubspot', etat: 'vert', mesure: 0 },
  ],
  jauge: { margePourcent: 12, signal: 'memoire-workers', partielle: false },
  connexions: { utilisees: 110, max: 147 },
  meta: { dernierMessage: heures(1), dernierAccuse: heures(0) },
  incidents: {
    erreurs5xx: 2, tachesEnEchec: 1, fileEchec: 1,
    demarrages: [{ role: 'principal', demarreLe: heures(30) }, { role: 'analyse', demarreLe: heures(30) }],
    alertes: [
      { signal: 'accuses', etat: 'rouge', mesure: 150, envoyeLe: heures(2) },
      { signal: 'memoire-workers', etat: 'orange', mesure: 75, envoyeLe: heures(5) },
    ],
  },
  seuils: SEUILS,
};

const CAPACITE = {
  jours: 30,
  heures: Array.from({ length: 24 }, (_, i) => ({
    heure: heures(24 - i), copiesMax: 1 + (i % 3 === 0 ? 1 : 0), minutesDeuxCopiesOuPlus: i % 3 === 0 ? 20 : 0,
    attentesApi: i % 6 === 0 ? 2 : 0, attentesWorkers: 0, maxAttenteMs: 20 + i,
  })),
  files: ['webhook', 'webhook-status-prioritaire', 'conversation-analysis-avancee'].flatMap((file, f) => Array.from({ length: 24 }, (_, i) => ({
    file, heure: heures(24 - i), echantillons: 40, attenteP95Secondes: 1 + f, boutEnBoutP95Secondes: 2.5 + f * 3 + (i % 4), boutEnBoutMaxSecondes: 9 + f * 10,
  }))),
  memoires: ['principal', 'analyse', 'campagnes'].flatMap((role, r) => Array.from({ length: 24 }, (_, i) => ({
    role, heure: heures(24 - i), maxOctets: (300 + r * 120 + i * 4) * 1e6, limiteOctets: 1_073_741_824,
  }))),
  cockpit: {
    configure: true,
    series: {
      baseProcesseur: serie(6.7), baseMemoire: serie(28), baseDisque: serie(5.6), baseConnexions: serie(16.7),
      machineProcesseur: serie(1.6), machineMemoire: serie(27), apiMemoire: serie(22),
    },
  },
  seuils: SEUILS,
};

const COUT = {
  periode: '2026-12', totalHt: 103.28, remiseHt: 100, projectionHt: 113.15, joursEcoules: 26.3, joursDuMois: 31,
  postes: [
    { categorie: 'Managed Databases', montantHt: 55.52 }, { categorie: 'Compute', montantHt: 18.48 },
    { categorie: 'Serverless Containers', montantHt: 17.17 }, { categorie: 'Object Storage et transferts sortants', montantHt: 12.11 },
  ],
  lignes: [
    { produit: 'Managed Database DB-DEV-M, haute disponibilité, région Amsterdam', categorie: 'Managed Databases', montantHt: 40.1 },
    { produit: 'Instance DEV1-S (machine des workers)', categorie: 'Compute', montantHt: 18.48 },
  ],
  majLe: heures(3),
};

const MO = 1024 * 1024;
const STOCKAGE = {
  baseOctets: 2147 * MO,
  familles: [
    { famille: 'rcs', elements: 28, octets: 620 * MO, disqueOctets: 620 * MO },
    { famille: 'pubs', elements: 4, octets: 12 * MO, disqueOctets: 12 * MO },
    { famille: 'flows', elements: 9, octets: 0, disqueOctets: 200 * 1024 },
  ],
  tables: [
    { table: 'public.conversation_messages', octets: 980 * MO }, { table: 'public.webhook_deliveries_journal_des_livraisons', octets: 410 * MO },
    { table: 'pgboss.archive', octets: 220 * MO },
  ],
  mesureLe: heures(2),
};

const VERCEL = { configure: true, limiteDollars: 100, depenseEquipeDollars: 61.4, depenseClesMensuellesDollars: 12.53, depenseRetenueDollars: 61.4, part: 0.614 };

const PRIX = {
  margeTemplate: 120, serviceCentimes: 2.48, serviceFranchise: 1000, serviceDepuis: '2026-10-01', rcsSimpleCentimes: 6, rcsConversationnelCentimes: 8,
};

const GRILLE_META = {
  grille: { id: 'g1', enVigueurLe: '2026-10-01' },
  commissionPct: 5,
  marches: [
    { cle: 'FR', nom: 'France', pays: ['FR'] },
    { cle: 'GB', nom: 'United Kingdom', pays: ['GB', 'GG', 'JE', 'IM'] },
    { cle: 'rest_of_western_europe', nom: 'Rest of Western Europe', pays: ['AT', 'BE', 'DK', 'FI', 'IE', 'NO', 'PT', 'SE', 'CH'] },
    { cle: 'other', nom: 'Other', pays: [] },
  ],
  tarifs: ['FR', 'GB', 'rest_of_western_europe', 'other'].flatMap((marche, m) => ['marketing', 'utility', 'authentication', 'service'].map((categorie, c) => ({
    marche, categorie, palier: 0, metaMicroEur: 24_800 + m * 9000 + c * 3100, clientMicroEur: 26_040 + m * 9450 + c * 3255,
  }))),
};

const numero = (o: Record<string, unknown>) => ({ didwwDidId: 'did', tenantId: null, attribueLe: null, creeLe: '2026-10-21T15:30:00Z', dernierCode: null, ailleurs: null, ...o });
const NUMEROS = {
  configure: true, libres: 1,
  numeros: [
    numero({ id: 'n-300', numero: '441555479300', statut: 'libre' }),
    numero({ id: 'n-304', numero: '441555479304', statut: 'attribue', tenantId: 't-boulangerie', attribueLe: '2026-11-02T09:00:00Z', dernierCode: { code: '123456', recuLe: heures(4) } }),
    numero({ id: 'n-305', numero: '441555479305', statut: 'libre', ailleurs: 'application' }),
  ],
};

const texte = (nom: string) => ({ origine: { sujet: `Sujet de ${nom}`, corps: 'Bonjour,', bouton: null }, modifie: null });
const EMAILS = {
  essaiPossible: true,
  modeles: Array.from({ length: 12 }, (_, i) => ({
    cle: `modele_${i}`, categorie: i < 6 ? 'service' : 'commercial', nom: `E-mail de relance de l’essai gratuit numéro ${i}`, quand: 'Deux jours avant la fin de l’essai, une seule fois.',
    variables: [], actif: i !== 3, textes: { fr: texte(`E-mail ${i}`), en: texte(`E-mail ${i}`) }, chiffres: { envoyes: 120 + i, echecs: i % 4, ouverts: 80, cliques: 22 },
  })),
};

const DEUX = (mois: number, precedent: number) => ({ moisMicroEur: mois, moisPrecedentMicroEur: precedent });
const CREDITS = {
  espaces: [
    {
      tenantId: 't-assureur', nom: 'Assureur Exemple, protection juridique', offre: 'entreprise',
      ia: { illimite: true, soldeMicroEur: 4_824_285, consommation: DEUX(180_000_000, 120_000_000), plafondMicroEur: 100_000_000, plafondAtteint: true, cle: true },
      whatsapp: { surLaLigne: true, soldeMicroEur: 0, consommation: DEUX(410_000_000, 388_000_000) }, aFacturer: DEUX(590_000_000, 508_000_000),
    },
    {
      tenantId: 't-fleuriste', nom: 'Fleuriste Rose et Compagnie du Marché', offre: 'solo',
      ia: { illimite: false, soldeMicroEur: 5_794_909, consommation: DEUX(205_091, 0), plafondMicroEur: null, plafondAtteint: false, cle: false },
      whatsapp: { surLaLigne: false, soldeMicroEur: 0, consommation: DEUX(0, 0) }, aFacturer: null,
    },
  ],
  plafondIaParDefautMicroEur: 100_000_000, plafondsEntreprisesAvecCleMicroEur: 100_000_000, plafondsEntreprisesAvecCleDollars: 108.7,
};

const VIDE = { numero: null, chat: null, agent: null, scenario: null, automation: null, bulle: null, modele: null, conversation: null };
const ACTIVATION = {
  jours: 90, genereLe: new Date().toISOString(), tronquee: false,
  espaces: ESPACES.map((e, i) => ({
    id: e.id, code: e.id.slice(2, 8), nom: e.nom, creeLe: heures(24 * (9 + i)), offre: e.offre, notre: false, numeroStatut: i < 2 ? 'CONNECTED' : null,
    provenance: i === 0 ? 'google.com | /tarifs/' : null,
    essai: i === 0 ? { etat: 'en_cours', finLe: heures(-72), formule: 'solo', payee: null }
      : i === 1 ? { etat: 'converti', finLe: heures(48), formule: 'pro', payee: 'pro' }
        : { etat: 'aucun', finLe: null, formule: null, payee: null },
    etapes: i < 2 ? { ...VIDE, numero: heures(24 * (8 + i)), modele: heures(24 * (6 + i)) } : VIDE,
  })),
};

const SANS_SUITE = {
  tronquee: false,
  adresses: [
    { email: 'prenom.nom-compose.tres-long@entreprise-exemple-internationale.test', demandeeLe: heures(20), langue: 'fr', offrePro: true, application: false, provenance: 'google.com | /solutions/shopify/', relances: [heures(17)] },
    { email: 'max@exemple.test', demandeeLe: heures(4), langue: 'en', offrePro: false, application: true, provenance: null, relances: [] },
  ],
};

const PARCOURS = {
  tronquee: false,
  espaces: ESPACES.map((e, i) => ({
    tenantId: e.id, nom: e.nom, debutLe: heures(30), dernierLe: heures(2 + i), derniere: i === 0 ? 'numero.fenetre_annulee' : 'numero.connecte',
    connecteLe: i === 0 ? null : heures(2 + i), echecs: i === 0 ? 3 : 0, passages: i === 2 ? ['claude'] : ['console'],
    ...(i === 2 ? { outil: { nom: 'Outil tiers' } } : {}),
  })),
};

const AGENCES = {
  agences: [{
    id: 'a1', tenantId: 't-agence', nom: 'Agence Paul et Associés', plafondFree: 20, suspendueLe: null, espace: 'Espace de Paul', abonnementVivant: true,
    clients: ESPACES.map((e, i) => ({ id: e.id, nom: e.nom, code: e.id.slice(2, 8), formule: i === 0 ? 'solo' : i === 1 ? 'pro' : 'base', numero: i < 2 ? { numero: '+33 5 25 68 02 50' } : null })),
  }],
};

const PROPOSITIONS = {
  pages: [{
    id: '4169c753-311a-43bb-a334-d8a2cb7caf6f', nom: 'exemple-de-page-de-proposition', entreprise: 'Exemple Société Anonyme', siren: '732829320', site: null,
    statut: 'en_ligne', version: 3, creePar: SESSION_OPS.email, creeLe: heures(240), modifiePar: 'collegue@e2e.test', modifieLe: heures(20),
    devis: { numero: 'D-2031-001', statut: 'en_attente', montantMicroEur: 5_260_000_000, ecritLe: heures(20) }, devisAJour: true,
  }],
};

const PAGES_VILLES = {
  octetsMax: 400_000,
  pages: [
    { cle: 'whatsapp-business-bordeaux', titre: 'WhatsApp Business à Bordeaux', resume: 'La page de la ville, avec ses exemples locaux.', chargee: true, octets: 82_000, par: SESSION_OPS.email, le: heures(48), note: 'relue' },
    { cle: 'whatsapp-business-lyon', titre: 'WhatsApp Business à Lyon', resume: 'La page de la ville, avec ses exemples locaux.', chargee: false },
  ],
};

/** Monte toutes les routes de `/ops` avec leurs données ; rien n'est écrit, toute autre route rend un objet vide. */
export async function monterOpsPlein(page: Page): Promise<void> {
  await page.addInitScript((s) => window.localStorage.setItem('mba.sessionOps', JSON.stringify(s)), SESSION_OPS);
  await page.route('**/api/backend/**', async (route) => {
    const chemin = new URL(route.request().url()).pathname.replace(/^.*\/api\/backend/, '');
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    const reponses: Record<string, unknown> = {
      '/ops/overview': OVERVIEW, '/ops/sante': SANTE, '/ops/capacite': CAPACITE, '/ops/cout': COUT, '/ops/stockage': STOCKAGE,
      '/ops/vercel': VERCEL, '/ops/prix': { prix: PRIX, bornes: { margeTemplate: { min: 1, max: 1000 } } },
      '/ops/seuils': { seuils: SEUILS, defauts: SEUILS, bornes: {}, modifieLe: heures(50), modifiePar: `${SESSION_OPS.email} : après le banc de charge` },
      '/ops/credit-whatsapp/reglages': {
        grille: { id: 'g1', enVigueurLe: '2026-10-01', chargeeLe: heures(900), chargeePar: SESSION_OPS.email, note: 'grille du trimestre', tarifs: 16, perimee: false, prochaine: null },
        commissionPct: 5,
      },
      '/ops/credit-whatsapp/grille': GRILLE_META,
      '/ops/credit-whatsapp/en-attente': {
        numeros: [{ tenantId: 't-boulangerie', espace: 'Boulangerie Martin', phoneNumberId: '106540352242922', numero: '+44 1224 000000', depuis: heures(40) }],
      },
      '/ops/numeros-fournis': NUMEROS, '/ops/emails': EMAILS, '/ops/credits': CREDITS, '/ops/activation': ACTIVATION,
      '/ops/inscriptions-sans-suite': SANS_SUITE, '/ops/mes-espaces': { adresse: SESSION_OPS.email, espaces: ['t-libraire'] },
      '/ops/parcours-connexion': PARCOURS, '/ops/agences': AGENCES, '/ops/propositions': PROPOSITIONS, '/ops/pages': PAGES_VILLES,
      '/ops/duplication/espaces': { espaces: ESPACES.map((e) => ({ id: e.id, nom: e.nom, waba: true })) },
    };
    return json(reponses[chemin] ?? {});
  });
}
