import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { lireFicheDuDepot, publicationDe, type PublicationFiche, type Rubrique } from '../src/aide/fiches';
import { DROITS, type Fonction } from '../src/offres/offres';
import { erreursDeStructure } from '../src/aide/structure';
import { chargerCarte } from '../src/aide/carte';

/**
 * LE CONTENU DES FICHES D'AIDE, vérifié comme du code.
 *
 * 🔴 CES FICHES SONT LUES PAR DES CLIENTS, et c'est ce qui rend ce test obligatoire. Notre documentation
 * interne parle de migrations, de fichiers source et d'incidents datés ; une fiche qui en garde un morceau
 * expose notre cuisine à un client, ou le renvoie vers quelque chose qu'il ne peut pas voir. La parade n'est
 * pas « relire attentivement », parce qu'une relecture attentive se relâche au dixième fichier : c'est ce
 * test, qui ne se relâche pas.
 *
 * ⚠️ LES FICHES SONT LA SOURCE, LA BASE EST L'INDEX. Elles vivent dans le dépôt, donc leur relecture est un
 * diff git : versionnée, attribuable, réversible, et faite là où l'on relit déjà tout le reste. C'est ce qui
 * a permis de supprimer l'écran d'administration que la conception prévoyait d'abord.
 */
const DOSSIER = new URL('../docs/aide/fiches/', import.meta.url);
const fichiers = readdirSync(DOSSIER).filter((n) => n.endsWith('.md'));

/**
 * Ce qui trahit une fiche recopiée de notre documentation interne.
 *
 * ⚠️ Cette liste se COMPLÈTE quand on trouve une nouvelle fuite, elle ne se raccourcit pas pour faire passer
 * une fiche. Une fiche qui déclenche un de ces motifs se réécrit, elle ne se blanchit pas.
 */
const MARQUEURS_INTERNES: Array<[RegExp, string]> = [
  [/db\/migrations\//, 'un chemin de migration'],
  [/\bsrc\//, 'un chemin du code serveur'],
  [/\bweb\//, 'un chemin du code front'],
  [/migration \d{3,4}/i, 'un numéro de migration'],
  [/\bvécu le\b/i, 'un récit d’incident interne'],
  [/\.tsx?\b/, 'un nom de fichier TypeScript'],
  [/\bcommit\b/i, 'du vocabulaire de dépôt'],
  [/\bpooler\b/i, 'du vocabulaire d’infrastructure'],
  [/\bpg-boss\b/i, 'du vocabulaire d’infrastructure'],
  [/\bUChat\b/i, 'le nom de l’infrastructure sous-jacente, invisible du client'],
];

describe('les fiches d’aide', () => {
  it('il y en a au moins une', () => {
    // Garde-fou du test lui-même : sur un dossier vide, toutes les boucles ci-dessous passeraient sans rien
    // vérifier, et ce fichier annoncerait une garantie qu'il n'apporte pas.
    expect(fichiers.length).toBeGreaterThan(0);
  });

  it('🔴 aucune ne contient de marqueur INTERNE', () => {
    for (const nom of fichiers) {
      const texte = readFileSync(new URL(nom, DOSSIER), 'utf8');
      for (const [motif, quoi] of MARQUEURS_INTERNES) {
        expect(motif.test(texte), `${nom} contient ${quoi} (${motif})`).toBe(false);
      }
    }
  });

  it('🔴 chaque `ecran` désigne un écran RÉEL de la carte', () => {
    // Une fiche qui pointe vers un écran disparu ferait produire au bot un lien mort, c'est-à-dire
    // exactement la faute que toute cette conception cherche à rendre impossible.
    const cles = new Set(chargerCarte().map((e) => e.cle));
    for (const nom of fichiers) {
      const f = lireFicheDuDepot(nom, readFileSync(new URL(nom, DOSSIER), 'utf8'));
      if (f.ecran === null) continue;
      expect(cles.has(f.ecran), `${nom} pointe vers l’écran « ${f.ecran} », absent de la carte`).toBe(true);
    }
  });

  it('chaque fiche a un titre et un corps qui disent quelque chose', () => {
    for (const nom of fichiers) {
      const f = lireFicheDuDepot(nom, readFileSync(new URL(nom, DOSSIER), 'utf8'));
      expect(f.titre.trim(), `${nom} sans titre`).not.toBe('');
      expect(f.corps.trim().length, `${nom} a un corps trop court pour répondre à quoi que ce soit`)
        .toBeGreaterThan(80);
    }
  });

  it('⚠️ aucun tiret cadratin ni demi-cadratin', () => {
    // Même règle que le reste de la documentation du dépôt : c'est un marqueur « écrit par IA », repérable
    // immédiatement, et ces fiches sont la voix du produit.
    for (const nom of fichiers) {
      const texte = readFileSync(new URL(nom, DOSSIER), 'utf8');
      expect(/[—–]/.test(texte), `${nom} contient un tiret long`).toBe(false);
    }
  });

  it('🔴 aucun résidu d’en-tête ne se retrouve dans le CORPS', () => {
    // Une fiche sans rien à déclarer porte un en-tête VIDE (`---` suivi de `---`). La première version du
    // lecteur ne le reconnaissait pas et laissait les deux tirets dans le corps, donc sous les yeux du
    // client. Ce test garde le cas quelle que soit la façon dont le lecteur sera réécrit.
    for (const nom of fichiers) {
      const f = lireFicheDuDepot(nom, readFileSync(new URL(nom, DOSSIER), 'utf8'));
      expect(f.corps.trimStart().startsWith('---'), `${nom} garde un résidu d’en-tête dans son corps`).toBe(false);
      expect(f.corps).not.toContain('source_empreinte');
    }
  });

  it('⚠️ un en-tête VIDE est reconnu comme tel', () => {
    const f = lireFicheDuDepot('x.md', '---\n---\n# Titre\n\nUn corps.');
    expect(f.corps).toBe('Un corps.');
    expect(f.ecran).toBeNull();
  });

  it('la CLÉ d’une fiche est le nom de son fichier, et elle est unique', () => {
    // C'est elle qui rend le chargement idempotent : recharger met à jour, il ne duplique pas.
    const cles = fichiers.map((nom) => lireFicheDuDepot(nom, readFileSync(new URL(nom, DOSSIER), 'utf8')).cle);
    expect(new Set(cles).size).toBe(cles.length);
    for (const c of cles) expect(c).toMatch(/^[a-z0-9-]+$/);
  });
});

describe('fichesDuDepot', () => {
  it('🔴 le chargeur VOIT les fiches du dépôt', async () => {
    // Le chargeur construit son chemin depuis `db/`, ce test depuis `tests/`. Un chemin faux ne se verrait
    // qu'au déploiement, au moment où le bot répondrait « je ne sais pas » à tout, et on chercherait le
    // défaut dans le modèle.
    const { fichesDuDepot } = await import('../db/charger-aide');
    const lues = fichesDuDepot();
    expect(lues.length).toBe(fichiers.length);
    expect(lues.map((f) => f.cle)).toContain('lancer-une-campagne');
  });
});

describe('lireFicheDuDepot', () => {
  const exemple = [
    '---',
    'ecran: campagnes',
    'source_section: Campagnes',
    'source_empreinte: 8f2a1c',
    '---',
    '# Lancer une campagne',
    '',
    'Une campagne envoie un message à une liste de contacts.',
  ].join('\n');

  it('lit l’en-tête, le titre et le corps', () => {
    const f = lireFicheDuDepot('lancer-une-campagne.md', exemple);
    expect(f).toEqual({
      cle: 'lancer-une-campagne',
      titre: 'Lancer une campagne',
      corps: 'Une campagne envoie un message à une liste de contacts.',
      ecran: 'campagnes',
      sourceSection: 'Campagnes',
      sourceEmpreinte: '8f2a1c',
    });
  });

  it('⚠️ un en-tête ABSENT ne jette pas : la fiche existe, elle ne pointe simplement vers aucun écran', () => {
    // Une fiche mal formée qui ferait échouer le chargement priverait le bot de TOUTES les autres. Le
    // défaut sûr est de charger ce qu'on comprend ; le test de format, lui, refuse le fichier en amont.
    const f = lireFicheDuDepot('sans-entete.md', '# Un titre\n\nDu texte.');
    expect(f.titre).toBe('Un titre');
    expect(f.corps).toBe('Du texte.');
    expect(f.ecran).toBeNull();
  });

  it('un champ VIDE vaut absent, il ne vaut pas la chaîne vide', () => {
    // Sans ça, `ecran: ` produirait une clé d'écran vide, que la carte ne résoudrait jamais et que personne
    // ne verrait, au lieu d'une fiche honnêtement sans écran.
    const f = lireFicheDuDepot('x.md', '---\necran:   \n---\n# T\n\nCorps.');
    expect(f.ecran).toBeNull();
  });

  it('le titre reste hors du corps : il est déjà donné au modèle à part', () => {
    // Le laisser dans le corps le ferait compter deux fois dans la vectorisation et dans le rappel lexical,
    // ce qui avantagerait les fiches au titre long sans aucune raison.
    const f = lireFicheDuDepot('x.md', '# Mon titre\n\nMon corps.');
    expect(f.corps).toBe('Mon corps.');
  });
});

/**
 * LES FICHES PUBLIQUES (plan du centre d'aide, tâche 3). Une fiche marquée `publique: oui` devient une page de la
 * vitrine : elle suit la grammaire de `src/aide/structure.ts`, et la première vague est celle que Julien a validée.
 */
describe('les fiches publiques', () => {
  /**
   * La première vague (plan, « Global Constraints ») : rubrique et rang. Puis la boutique Shopify, rendue publique le
   * 2026-10-24 (conception `2026-10-23-vitrine-shopify-design.md`, lot 1), et le guide « Garder mon application WhatsApp
   * Business » (demandé par Julien le 2026-10-25), juste après la connexion du numéro.
   */
  const VAGUE: Record<string, [Rubrique, number]> = {
    // « Démarrer » coupée en deux au lot 4a de l'aide à la connexion : la rubrique principale de chaque fiche, et son rang.
    'choisir-mon-offre': ['demarrer-console', 1],
    'ce-qu-il-faut-chez-meta': ['demarrer-claude', 3],
    'connecter-mon-numero-whatsapp': ['demarrer-console', 3],
    'garder-mon-application-whatsapp-business': ['demarrer-claude', 5],
    'me-reperer-dans-la-console': ['demarrer-console', 6],
    // « Bien démarrer » (2026-11-24, guide de démarrage) : la checklist de la console et son film, choisie par Julien.
    'bien-demarrer': ['demarrer-console', 2],
    // Le CSM de la console (lot 4, livraison 4.6 b) : même rang que « Connecter mon numéro WhatsApp », juste après elle.
    'se-faire-accompagner': ['demarrer-console', 3],
    'repondre-dans-l-inbox': ['parler-aux-clients', 1],
    // Les groupes de l'Inbox, rendus publics le 2026-12-04 (Julien : rien sur le site n'expliquait ce qu'est un groupe).
    'repartir-les-conversations-en-groupes': ['parler-aux-clients', 21],
    'la-fenetre-de-24-heures': ['parler-aux-clients', 2],
    'faire-approuver-un-modele': ['parler-aux-clients', 3],
    'importer-mes-contacts': ['parler-aux-clients', 4],
    'lancer-une-campagne': ['parler-aux-clients', 5],
    'brancher-ma-boutique-shopify': ['parler-aux-clients', 6],
    // Quatre fiches choisies par Julien le 2026-10-26 (plan SEO, C6, D5), publiées sans capture.
    'integrer-whatsapp-a-hubspot': ['demarrer-console', 7],
    'poser-une-bulle-whatsapp-sur-mon-site': ['parler-aux-clients', 7],
    'publier-sur-ma-chaine-whatsapp': ['parler-aux-clients', 8],
    'envoyer-un-message-rcs': ['parler-aux-clients', 9],
    // Les trois fiches longues du même choix, publiées après la bascule Scaleway.
    'construire-un-agent-ia': ['parler-aux-clients', 10],
    'le-repondeur-de-meta': ['parler-aux-clients', 11],
    'creer-une-publicite': ['parler-aux-clients', 12],
    'brancher-un-connecteur-api': ['parler-aux-clients', 13],
    // L'aide de l'agent IA refaite (Julien, 2026-11-19) : la fiche d'entrée, rang 10, puis une fiche par sujet.
    'agent-ia-base-de-connaissance': ['parler-aux-clients', 14],
    'agent-ia-outils': ['parler-aux-clients', 15],
    'agent-ia-tester': ['parler-aux-clients', 16],
    'agent-ia-modele-credit-garde-fous': ['parler-aux-clients', 17],
    // Make, n8n, Zapier (Julien, 2026-11-20) : la fiche-chapeau, puis les deux sens du webhook.
    'brancher-make-n8n-ou-zapier': ['parler-aux-clients', 18],
    'recevoir-des-donnees-par-webhook': ['parler-aux-clients', 19],
    'envoyer-les-evenements-a-votre-outil': ['parler-aux-clients', 20],
    // Klaviyo, lot A (2026-12-04) : un flow Klaviyo envoie un modèle WhatsApp, publiée sans capture.
    'envoyer-un-whatsapp-depuis-un-flow-klaviyo': ['parler-aux-clients', 22],
    // Klaviyo, lot B (2026-12-04) : les segments Klaviyo en audiences, publiée sans capture avec le volet des filtres.
    'cibler-un-segment-klaviyo': ['parler-aux-clients', 23],
    // Calendly (2026-12-04) : les rendez-vous sur la fiche, publiée sans capture d'abord, comme Klaviyo.
    'brancher-calendly': ['parler-aux-clients', 24],
    // Klaviyo, lot C (2026-12-04) : les événements WhatsApp sur les profils Klaviyo, publiée sans capture avec la carte.
    'envoyer-les-evenements-whatsapp-a-klaviyo': ['parler-aux-clients', 25],
    // Google Sheets (2026-12-05) : les scénarios écrivent la ligne d'un contact, publiée sans capture d'abord, comme Calendly.
    'ecrire-dans-google-sheets': ['parler-aux-clients', 26],
    // WooCommerce (2026-12-07) : les messages de commande, publiée avec ses captures après l'essai réel du lot 2.
    'brancher-ma-boutique-woocommerce': ['parler-aux-clients', 27],
    // Team performance (2026-12-31) : le traitement des conversations affectées, publiée avec ses captures.
    'suivre-la-performance-de-mon-equipe': ['parler-aux-clients', 28],
    // Le Crédit WhatsApp, à la vente le 2026-11-11 (aide à la connexion, lot 3v-2d), après la connexion du numéro.
    'payer-ses-messages-sans-carte-chez-meta': ['demarrer-console', 4],
    // Le mode op D, un numéro fourni par la fenêtre de Meta, avec sa vidéo (lot 6, 2026-11-13) : à côté du mode op A.
    'numero-fourni-par-messaging-me': ['demarrer-claude', 5],
    // Le nom et la photo du numéro, qui se changent chez Meta (Julien, 2026-11-17, avec ses captures) : en fin des deux
    // rubriques de démarrage, la console d'abord.
    'changer-le-nom-et-la-photo-de-mon-numero': ['demarrer-console', 10],
    // ChatGPT (Julien, 2026-12-27, avec ses captures) : la voie d'une IA sans plugin, à côté de l'installation du plugin.
    'brancher-messaging-me-dans-chatgpt': ['demarrer-claude', 2],
    // Une fiche par bloc du constructeur de scénario (spec `2026-11-17-fiches-par-bloc-design.md`), dans l'ordre de la palette.
    // Lot 3 : « Créer un scénario » publique en tête, puis les blocs dans l'ordre de la palette (`NODE_ORDER`), puis ceux
    // qu'elle présente à part.
    'creer-un-scenario': ['construire-un-scenario', 1],
    'bloc-envoi-template': ['construire-un-scenario', 2],
    'bloc-message-rapide': ['construire-un-scenario', 3],
    'bloc-question': ['construire-un-scenario', 4],
    'bloc-formulaire': ['construire-un-scenario', 5],
    'bloc-action': ['construire-un-scenario', 6],
    'bloc-condition': ['construire-un-scenario', 7],
    'bloc-attente': ['construire-un-scenario', 8],
    'bloc-assigner': ['construire-un-scenario', 9],
    'bloc-envoyer-au-mba': ['construire-un-scenario', 10],
    'bloc-aller-a': ['construire-un-scenario', 11],
    'bloc-fonction-js': ['construire-un-scenario', 12],
    'bloc-message-rcs': ['construire-un-scenario', 13],
    'bloc-envoi-de-mail': ['construire-un-scenario', 14],
    'bloc-agent-ia': ['construire-un-scenario', 15],
    'bloc-appel-api': ['construire-un-scenario', 16],
    'bloc-extraire-du-json': ['construire-un-scenario', 17],
    // L'offre marque blanche (2026-12-24) : ouvrir son agence, puis gérer ses clients.
    'lancer-mon-agence': ['agences', 1],
    'gerer-les-clients-de-mon-agence': ['agences', 2],
    'mettre-un-client-en-route': ['agences', 3],
  };
  /** Les neuf écrans qui portent « Comment faire », et leur page. */
  const COMMENT_FAIRE: Record<string, string> = {
    accueil: 'connecter-mon-numero-whatsapp',
    offre: 'choisir-mon-offre',
    inbox: 'repondre-dans-l-inbox',
    templates: 'faire-approuver-un-modele',
    contacts: 'importer-mes-contacts',
    campagnes: 'lancer-une-campagne',
    workflows: 'creer-un-scenario',
    webhooks: 'recevoir-des-donnees-par-webhook',
    'webhooks-sortants': 'envoyer-les-evenements-a-votre-outil',
  };
  const texteDe = (nom: string) => readFileSync(new URL(nom, DOSSIER), 'utf8');
  const publiques = fichiers
    .map((nom) => ({ nom, cle: nom.replace(/\.md$/, ''), texte: texteDe(nom), publication: publicationDe(texteDe(nom)) }))
    .filter((f): f is typeof f & { publication: PublicationFiche } => f.publication !== null);

  it('la première vague, et elle seule, est publique, à sa place', () => {
    expect(Object.fromEntries(publiques.map((f) => [f.cle, [f.publication.rubrique, f.publication.rang]]))).toEqual(VAGUE);
  });

  it('🔴 chaque fiche publique suit la grammaire : aucune étape ne se perdrait en simple paragraphe', () => {
    for (const f of publiques) {
      expect(erreursDeStructure(lireFicheDuDepot(f.nom, f.texte).corps, 'fr'), f.cle).toEqual([]);
    }
  });

  it('« Comment faire » : une page par écran, sur les six écrans prévus', () => {
    const vus: Record<string, string> = {};
    for (const f of publiques.filter((x) => x.publication.commentFaire)) {
      const ecran = lireFicheDuDepot(f.nom, f.texte).ecran;
      expect(ecran, `${f.cle} est la page d’un écran, il lui faut son ecran`).not.toBeNull();
      expect(vus[ecran!], `deux pages pour l’écran ${ecran}`).toBeUndefined();
      vus[ecran!] = f.cle;
    }
    expect(vus).toEqual(COMMENT_FAIRE);
  });

  it('les pages sans capture et sans mention d’offre sont celles prévues', () => {
    expect(publiques.filter((f) => !f.publication.captures).map((f) => f.cle).sort())
      .toEqual(['brancher-make-n8n-ou-zapier', 'ce-qu-il-faut-chez-meta', 'creer-une-publicite',
        'ecrire-dans-google-sheets', 'envoyer-un-message-rcs',
        'integrer-whatsapp-a-hubspot', 'la-fenetre-de-24-heures', 'poser-une-bulle-whatsapp-sur-mon-site',
        'publier-sur-ma-chaine-whatsapp']);
    // Connecter son numéro et garder son application se font depuis Claude Code (Free) ou l'Accueil, ouvert à la
    // Free (`ECRANS_FREE`, `MODULES_OUVERTS_AU_FREE`) : aucune offre à dire. Brancher ChatGPT non plus : la Free se pilote
    // depuis une IA.
    expect(publiques.filter((f) => !f.publication.offre).map((f) => f.cle).sort())
      .toEqual(['brancher-messaging-me-dans-chatgpt', 'ce-qu-il-faut-chez-meta', 'changer-le-nom-et-la-photo-de-mon-numero', 'choisir-mon-offre',
        'connecter-mon-numero-whatsapp', 'garder-mon-application-whatsapp-business', 'gerer-les-clients-de-mon-agence', 'la-fenetre-de-24-heures', 'lancer-mon-agence', 'mettre-un-client-en-route',
        'numero-fourni-par-messaging-me']);
  });

  it('🔴 spec Business : chaque fiche dit l’offre la moins chère qui ouvre sa fonction (publicités, RCS et chaînes : l’Entreprise)', () => {
    const fonctionDe: Record<string, Fonction> = {
      'creer-une-publicite': 'publicites', 'envoyer-un-message-rcs': 'rcs', 'publier-sur-ma-chaine-whatsapp': 'chaines',
      'le-repondeur-de-meta': 'agent_meta', 'repondre-dans-l-inbox': 'inbox', 'integrer-whatsapp-a-hubspot': 'hubspot',
    };
    for (const [cle, fonction] of Object.entries(fonctionDe)) {
      const attendue = (['pro', 'business', 'entreprise'] as const).find((o) => DROITS[o].fonctions.has(fonction));
      expect(publiques.find((f) => f.cle === cle)?.publication.offre, cle).toBe(attendue);
    }
    expect(() => publicationDe('---\npublique: oui\nrubrique: demarrer-console\nrang: 1\noffre: oui\n---\n# T')).toThrow(/offre/);
  });

  it('un prérequis désigne une autre fiche publique', () => {
    const cles = new Set(publiques.map((f) => f.cle));
    for (const f of publiques.filter((x) => x.publication.prerequis !== null)) {
      expect(cles.has(f.publication.prerequis!), `${f.cle} -> ${f.publication.prerequis}`).toBe(true);
      expect(f.publication.prerequis).not.toBe(f.cle);
    }
  });

  it('publicationDe lève sur un champ mal écrit, en le nommant', () => {
    const fiche = (entete: string) => `---\npublique: oui\n${entete}\n---\n# T\n\nC.`;
    expect(() => publicationDe(fiche('rubrique: autre\nrang: 1'))).toThrow(/rubrique/);
    expect(() => publicationDe(fiche('rubrique: demarrer\nrang: 1'))).toThrow(/rubrique/);
    expect(() => publicationDe(fiche('rubrique: demarrer-console\nrang: 0'))).toThrow(/rang/);
    expect(() => publicationDe(fiche('rubrique: demarrer-console\nrang: 2\ncaptures: peut-etre'))).toThrow(/captures/);
    expect(publicationDe('---\necran: offre\n---\n# T\n\nC.')).toBeNull();
    expect(() => publicationDe(fiche('rubrique: demarrer-console\nrang: 2\nclaude_code: si'))).toThrow(/claude_code/);
    expect(publicationDe(fiche('rubrique: demarrer-console\nrang: 2'))).toEqual({
      rubrique: 'demarrer-console', rang: 2, places: [{ rubrique: 'demarrer-console', rang: 2 }], commentFaire: false,
      captures: true, video: false, videoVoie: null, prerequis: null, offre: 'pro', claudeCode: false,
    });
    expect(publicationDe(fiche('rubrique: demarrer-console\nrang: 2\nclaude_code: oui'))?.claudeCode).toBe(true);
  });

  it('🔴 une fiche dans deux rubriques : un rang par rubrique, dans le même ordre, la première est la principale (lot 4a)', () => {
    const fiche = (entete: string) => `---\npublique: oui\n${entete}\n---\n# T\n\nC.`;
    expect(publicationDe(fiche('rubrique: demarrer-claude, demarrer-console\nrang: 3, 2'))).toMatchObject({
      rubrique: 'demarrer-claude', rang: 3,
      places: [{ rubrique: 'demarrer-claude', rang: 3 }, { rubrique: 'demarrer-console', rang: 2 }],
    });
    expect(() => publicationDe(fiche('rubrique: demarrer-claude, demarrer-console\nrang: 3'))).toThrow(/un rang par rubrique/);
    expect(() => publicationDe(fiche('rubrique: demarrer-claude, demarrer-claude\nrang: 3, 4'))).toThrow(/en double/);
    expect(() => publicationDe(fiche('rubrique: demarrer-claude, autre\nrang: 3, 4'))).toThrow(/rubrique/);
    expect(() => publicationDe(fiche('rubrique: demarrer-claude, demarrer-console\nrang: 3, deux'))).toThrow(/rang/);
  });

  it('🔴 les places de la vague : les fiches de « Démarrer » partagées entre Claude Code et la console (lot 4a)', () => {
    const places = (cle: string) => publiques.find((f) => f.cle === cle)?.publication.places;
    expect(places('ce-qu-il-faut-chez-meta')).toEqual([{ rubrique: 'demarrer-claude', rang: 3 }, { rubrique: 'demarrer-console', rang: 2 }]);
    expect(places('garder-mon-application-whatsapp-business')).toEqual([{ rubrique: 'demarrer-claude', rang: 5 }, { rubrique: 'demarrer-console', rang: 5 }]);
    expect(places('brancher-ma-boutique-shopify')).toEqual([{ rubrique: 'parler-aux-clients', rang: 6 }, { rubrique: 'demarrer-console', rang: 8 }]);
    expect(places('changer-le-nom-et-la-photo-de-mon-numero')).toEqual([{ rubrique: 'demarrer-console', rang: 10 }, { rubrique: 'demarrer-claude', rang: 8 }]);
  });
});
