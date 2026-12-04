/**
 * `npm run csm:consigne -- <dossier> [--premiers-jets]` : écrit la consigne du CSM en compétence de Claude Code,
 * `<dossier>/SKILL.md` (lot 2 du CSM virtuel, livraison 2). `consigneDuCsm()` assemble la méthode (`src/csm/methode.ts`), la
 * fiche de besoin (`src/csm/fiche-besoin.ts`) et les besoins du catalogue (`src/csm/catalogue.ts`) : les besoins relus
 * seulement, ou les premiers jets aussi pour une compétence d'essai ; un besoin à écrire n'y entre jamais, il se conduit
 * hors du catalogue. Le banc du lot 3 et l'agent du lot 4 liront la même consigne.
 *
 * 🔴 L'OFFRE D'UN NIVEAU ET SON PRIX SE TIRENT DU CODE, ICI ET NULLE PART AILLEURS : l'offre par ses outils
 * (`offreDeLaCarte`, que `src/` ne peut pas importer), le prix par les constantes de l'offre (`src/offres/offres.ts`).
 * 🔴 Rien dans `plugin/` avant la livraison 9 : la publication du plugin emporte la tête de `main`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { lireFicheDuDepot } from '../../src/aide/fiches';
import { CATALOGUE } from '../../src/csm/catalogue';
import { SCHEMA_FICHE_BESOIN } from '../../src/csm/fiche-besoin';
import { methode } from '../../src/csm/methode';
import {
  FAMILLES_OUTIL, LIBELLE_DES_DONNEES, MOT_DE_LA_FAMILLE, OUTILS_DU_CLIENT, PASSERELLES, PLURIEL_DE_LA_FAMILLE,
  type ApiDuClient, type ModeApi, type OutilDuClient, type Passerelle, type Source, type Voie,
} from '../../src/csm/outils-du-client';
import type { Besoin, BesoinEcrit, Niveau, NomPose } from '../../src/csm/types';
import { DROITS, ESSAI_PRO_JOURS, PRIX_BUSINESS_HT_CENTIMES, PRIX_PRO_HT_CENTIMES, type Offre } from '../../src/offres/offres';
import { VITRINE_AIDE } from '../../web/lib/partage/aide-connexion';
import { NOMS_OFFRES, offreDeLaCarte } from '../vitrine/offres-outils';

export interface OptionsConsigne {
  /** Les premiers jets aussi, pour une compétence d'essai ; sinon, les besoins relus seulement. */
  premiersJets?: boolean;
  /** Le catalogue assemblé : le vrai par défaut. */
  catalogue?: readonly Besoin[];
}

/** Un prix en euros, à la française : « 49 € », « 3,50 € ». */
function euros(centimes: number): string {
  const e = centimes / 100;
  return `${Number.isInteger(e) ? e : e.toFixed(2).replace('.', ',')} €`;
}

/** Le prix de chaque offre, tiré de ses constantes : une offre neuve ne compile pas sans le sien. */
const PRIX_DE_L_OFFRE = {
  base: 'gratuite',
  pro: `${euros(PRIX_PRO_HT_CENTIMES.mois)} HT par mois, essai de ${ESSAI_PRO_JOURS} jours`,
  business: `${euros(PRIX_BUSINESS_HT_CENTIMES.mois)} HT par mois`,
  entreprise: 'sur devis',
} as const satisfies Record<Offre, string>;

/** Une offre et son prix : « Pro (49 € HT par mois, essai de 14 jours) ». */
export const offreEtPrix = (offre: Offre): string => `${NOMS_OFFRES.fr[offre]} (${PRIX_DE_L_OFFRE[offre]})`;

const RACINE = resolve(fileURLToPath(new URL('../..', import.meta.url)));

/** La fiche d'aide d'un niveau, par son titre, et son adresse publique quand elle est publiée sur la vitrine. */
function ficheDAide(nom: string): string {
  const texte = readFileSync(resolve(RACINE, 'docs', 'aide', 'fiches', `${nom}.md`), 'utf8');
  const { titre } = lireFicheDuDepot(`${nom}.md`, texte);
  return /^publique:\s*oui\s*$/m.test(texte) ? `« ${titre} » (${VITRINE_AIDE}/aide/${nom}/)` : `« ${titre} », dans l’aide de la console`;
}

const enCode = (noms: readonly string[]): string => noms.map((n) => `\`${n}\``).join(', ');
/** L'étiquette est lue, le champ est lu : l'accord suit le nom. */
const poses = (sorte: string, participe: string, noms: readonly NomPose[]): string[] =>
  noms.map((p) => `${sorte} \`${p.nom}\`, ${participe} par ${p.luPar}`);

/** Une phrase finie : un point au bout, sauf si elle finit déjà sur une ponctuation finale (guillemet fermant compris). */
export function finie(texte: string): string {
  const t = texte.trim();
  return /[.!?…]$/.test(t.replace(/[\s»)]+$/u, '')) && !/\)$/.test(t) ? t : `${t}.`;
}

/**
 * Une liste en puces sous sa ligne : chaque élément garde sa ponctuation, aucun séparateur ne se confond avec un « ; »
 * écrit dans un élément, et aucun point ne s'ajoute à un point.
 */
const sousListe = (elements: readonly string[]): string[] => elements.map((e) => `  - ${finie(e)}`);

/** Une ligne et sa liste, ou sa phrase quand la liste est vide. */
const listeOu = (titre: string, elements: readonly string[], siVide: string): string[] =>
  elements.length === 0 ? [`- ${titre} : ${siVide}.`] : [`- ${titre} :`, ...sousListe(elements)];

function sectionDuNiveau(n: Niveau, rang: number): string[] {
  const ce = [...poses('l’étiquette', 'lue', n.etiquettes), ...poses('le champ', 'lu', n.champs)];
  return [
    `#### Niveau ${rang} : ${n.titre}. Offre ${offreEtPrix(offreDeLaCarte({ outils: n.outils }))}`,
    '',
    `- La solution : ${finie(n.solution)}`,
    ...listeOu('Les prérequis, chacun vérifié par sa lecture', n.prerequis.map((p) => `${p.quoi} (\`${p.verifiePar}\`)`), 'aucun'),
    `- Ce que vous faites, dans l’ordre : ${enCode(n.outils)}.`,
    ...listeOu('Ce que la personne fait', n.gestesDeLaPersonne, 'rien d’autre que le oui'),
    `- Ce qui part au oui : ${n.auOui.length === 0 ? 'rien, aucun bouton' : enCode(n.auOui)}.`,
    `- Le test : ${finie(n.test.comment)} Ses outils : ${enCode(n.test.outils)}.`,
    ...listeOu('Ses limites', n.limites, 'aucune'),
    `- Pour le retoucher seul : la fiche d’aide ${ficheDAide(n.fiche)}.`,
    ...(n.competence === undefined ? [] : [`- Ce niveau, la compétence \`${n.competence}\` le mène déjà : suivez-la.`]),
    ...(ce.length === 0 ? [] : ['- Ce qu’il pose :', ...sousListe(ce)]),
    ...(n.recette === undefined ? [] : [
      '- Sa recette type, pour `create_scenario` en brouillon, à adapter à l’espace :',
      '',
      '```json',
      JSON.stringify(n.recette, null, 2),
      '```',
    ]),
    '',
  ];
}

function sectionDuBesoin(b: BesoinEcrit): string[] {
  const familles = b.outilsDuClient ?? [];
  return [
    `### ${b.titre} (\`${b.id}\`)${b.etat === 'premier_jet' ? ', premier jet' : ''}`,
    '',
    'Ce que la personne dit :',
    '',
    ...b.declencheurs.map((d) => `- « ${d} »`),
    '',
    'Les questions de découverte :',
    '',
    ...b.questions.map((q) => `- ${q}`),
    '',
    ...(familles.length === 0 ? [] : [
      `Son outil : quand le besoin passe par ${familles.map((f) => MOT_DE_LA_FAMILLE[f]).join(' ou ')}, demandez quel `
        + 'outil la personne utilise, et avec quelle offre, puis lisez sa ligne dans « Les outils du client » (plus bas) '
        + 'avant de proposer un niveau : elle dit comment le brancher, et ce qu’il ne sait pas faire.',
      '',
    ]),
    ...b.niveaux.flatMap((n, i) => sectionDuNiveau(n, i + 1)),
    'Les deux cas types, à jouer par `simulate_scenario` :',
    '',
    ...b.casTypes.map((c, i) =>
      `${i + 1}. Le client : ${finie(c.client)} Son contact : ${finie(c.contact)} On attend : ${finie(c.attendu)}`),
    '',
  ];
}

/** Ce qu'une voie veut dire, dans le titre de la ligne d'un outil. */
const SENS_DE_LA_VOIE = {
  direct: 'en direct',
  passerelle: 'par une passerelle',
  aucune: 'aucune voie',
} as const satisfies Record<Voie, string>;

/** Le mode de notre connecteur, sous son libellé de la console. */
const MOT_DU_MODE = {
  bearer: 'le mode « Jeton (Bearer) »',
  header: 'le mode « En-tête nommé »',
  oauth_password: 'le mode « Identifiant et mot de passe (OAuth) »',
  oauth_client: 'le mode « Client et secret (OAuth) »',
  aucun: 'aucun de nos modes',
} as const satisfies Record<ModeApi, string>;

const lignesDeLApi = (a: ApiDuClient): string[] => [
  `- Par notre connecteur d’API, ${MOT_DU_MODE[a.mode]} : ${finie(a.acces)}`,
  `- Le retrouver par son numéro : ${finie(a.recherche)}`,
  `- Ce que l’agent peut y lire : ${finie(a.lecture)}`,
  `- Ce qu’il peut y écrire : ${finie(a.ecriture)}`,
];

/** La date de lecture et les pages d'une ligne : « Vérifié le 2026-12-04 : https://…, https://…. ». */
function verifie(sources: readonly Source[]): string {
  const dates = [...new Set(sources.map((s) => s.lue))].sort();
  return `Vérifié le ${dates.join(', le ')} : ${sources.map((s) => s.url).join(', ')}.`;
}

function sectionDeLOutil(o: OutilDuClient): string[] {
  return [
    `#### ${o.nom} : ${SENS_DE_LA_VOIE[o.voie]}`,
    '',
    `- Comment il prévient : ${finie(o.prevenir)}`,
    `- Le secret d’en-tête : ${finie(o.secret)}`,
    `- Le numéro de portable : ${finie(o.telephone)}`,
    `- ${LIBELLE_DES_DONNEES[o.famille]} : ${finie(o.donnees)}`,
    `- Par une passerelle : ${finie(o.passerelles)}`,
    ...(o.api === undefined ? [] : lignesDeLApi(o.api)),
    ...(o.pieges.length === 0 ? [] : ['- Ce qui surprend :', ...sousListe(o.pieges)]),
    `- ${verifie(o.sources)}`,
    '',
  ];
}

function sectionDeLaPasserelle(p: Passerelle): string[] {
  return [
    `#### ${p.nom}`,
    '',
    `- Pour envoyer à notre webhook : ${finie(p.envoyer)}`,
    `- Le délai : ${finie(p.delai)}`,
    ...(p.repondre === undefined ? [] : [`- Pour répondre à l’agent IA (servir d’API) : ${finie(p.repondre)}`]),
    `- ${verifie(p.sources)}`,
    '',
  ];
}

/** La table des outils du client (`src/csm/outils-du-client.ts`), que les besoins renvoient lire. */
export function sectionDesOutils(): string[] {
  return [
    '## Les outils du client',
    '',
    `Un besoin qui s’appuie sur un outil que la personne a déjà (${FAMILLES_OUTIL.map((f) => MOT_DE_LA_FAMILLE[f]).join(', ')})`,
    'se conseille selon cet outil : demandez lequel, et avec quelle offre, puis lisez sa ligne. « En direct » : l’outil',
    'prévient lui-même notre',
    'webhook entrant. « Par une passerelle » : la personne monte Make, n8n, Zapier ou Power Automate entre les deux, et y',
    'colle l’adresse et le secret. « Aucune voie » : rien n’arrive de cet outil ; le besoin se fait sans lui (pour un',
    'agenda, le lien de sa page sous un bouton).',
    '',
    '- Notre webhook entrant reçoit un POST au corps JSON ou en formulaire (pas un multipart). Il ne répond à aucune',
    '  validation, ne relit aucune API, peut exiger un secret dans l’en-tête X-Webhook-Secret, et range le contact par',
    '  son numéro de portable, qui doit être dans l’appel ; un numéro sans indicatif se lit comme un numéro français.',
    '- Chaque ligne a été vérifiée à la source, à la date dite. Un éditeur change ses offres : une ligne vérifiée il y a',
    '  plus de six mois se revérifie sur sa source avant d’être dite. Ce qui est « non vérifié » se constate sur l’envoi',
    '  d’essai (`get_incoming_webhook`), et ne se promet pas avant.',
    '- Un outil absent de la table se vérifie dans sa documentation avant d’en rien promettre.',
    '',
    'Dans l’autre sens, l’agent IA lit et écrit chez l’outil pendant la conversation, par notre connecteur d’API (Tools >',
    'Connecteurs API : `create_connector_system`, `create_connector_call`, puis `attach_connector_call`). La ligne d’un',
    'outil dit le mode qui lui convient ; quand aucun ne convient, une passerelle qui répond sert d’API à l’agent (Make',
    'ou n8n, leur ligne dit comment), ou notre intégration native quand l’offre de l’espace l’inclut.',
    '',
    '- La clé se crée chez l’outil, avec les seuls droits utiles (la lecture, quand l’agent n’écrit rien), et se colle',
    '  dans la console, jamais dans la conversation.',
    '- Le client se retrouve par son numéro, pris sur la fiche (« numéro du contact » : l’indicatif sans « + »,',
    '  33612345678), jamais donné par l’agent : sinon un contact obtiendrait les données d’un autre. Un « + » s’écrit',
    '  devant la pastille quand l’outil l’attend. Un outil qui ne retrouve pas cette forme (il garde le numéro tel que',
    '  saisi, ou sans l’indicatif) retrouve le client par son identifiant chez lui, rangé dans un champ de la fiche par',
    '  l’import des contacts ou par le webhook de l’outil : l’appel le prend alors dans ce champ.',
    '- Notre connecteur attend dix secondes au plus ; un appel qui écrit (POST, PUT, PATCH) s’essaie dans la console,',
    '  devant la personne, parce qu’il écrit pour de vrai.',
    '- Un outil maison, ou absent de la table : sa documentation d’API se lit avant d’en rien promettre. Sans API',
    '  utilisable, la personne la fait écrire par son développeur, ou par son Claude ou son Codex ouvert dans le projet',
    '  de l’outil : deux routes suffisent, retrouver un client par son numéro et écrire une note.',
    '',
    ...FAMILLES_OUTIL.flatMap((f) => [
      `### Les ${PLURIEL_DE_LA_FAMILLE[f]}`,
      '',
      ...OUTILS_DU_CLIENT.filter((o) => o.famille === f).flatMap(sectionDeLOutil),
    ]),
    '### Les passerelles',
    '',
    ...PASSERELLES.flatMap(sectionDeLaPasserelle),
  ];
}

/** La consigne du CSM : la méthode, la fiche de besoin, puis les besoins du catalogue qu'elle porte. */
export function consigneDuCsm(options: OptionsConsigne = {}): string {
  const besoins = (options.catalogue ?? CATALOGUE).filter((b): b is BesoinEcrit =>
    b.etat === 'relu' || (b.etat === 'premier_jet' && options.premiersJets === true));
  const offres = (Object.keys(DROITS) as Offre[]).map(offreEtPrix).join(', ');
  return [
    '# Accompagner : le CSM de Messaging Me',
    '',
    methode(),
    '',
    '## La fiche de besoin',
    '',
    'Tenez-la au fil de l’entretien, à ce format ; montrez-la au récapitulatif, et joignez-la au Support pour un besoin',
    'hors du catalogue.',
    '',
    '```json',
    JSON.stringify(SCHEMA_FICHE_BESOIN, null, 2),
    '```',
    '',
    '## Le catalogue de solutions',
    '',
    `Les offres, dans l’ordre : ${offres}.`,
    '',
    ...(besoins.length === 0
      ? ['Aucun besoin n’y est encore écrit : toute demande se conduit hors du catalogue (plus haut).', '']
      : besoins.flatMap(sectionDuBesoin)),
    ...sectionDesOutils(),
  ].join('\n');
}

/** La description de la compétence : ses déclencheurs, les besoins du catalogue, sans « : » ni « # » (son en-tête est du YAML). */
function description(catalogue: readonly Besoin[]): string {
  const besoins = catalogue.map((b) => b.titre.charAt(0).toLowerCase() + b.titre.slice(1)).join(', ');
  return 'Le CSM de Messaging Me, qui accompagne la personne d’une demande dite en une phrase jusqu’à ce qui tourne sur '
    + `WhatsApp, en conseillant avant d’exécuter. À utiliser quand la personne veut ${besoins}, ou demande comment faire `
    + 'quelque chose avec Messaging Me.';
}

/** Le `SKILL.md` de la compétence `accompagner`, au format des compétences du plugin. */
export function skillDuCsm(options: OptionsConsigne = {}): string {
  return [
    '---',
    'name: accompagner',
    `description: ${description(options.catalogue ?? CATALOGUE)}`,
    '---',
    '',
    '<!-- GÉNÉRÉ par `npm run csm:consigne` depuis src/csm/ (dépôt messagingme-mba) : ne pas modifier à la main. -->',
    '',
    consigneDuCsm(options),
  ].join('\n');
}

/**
 * Pourquoi le script refuse d'écrire dans ce dossier (lu depuis le dossier courant), ou `null`. 🔴 Rien dans `plugin/`
 * avant la livraison 9 : la publication du plugin emporte la tête de `main`, une compétence posée là partirait avec le
 * lot d'un pair ; la 9 l'y écrira par `scripts/plugin/generer.ts`.
 */
export function refusDeLaCible(dossier: string): string | null {
  const dansPlugin = relative(resolve(RACINE, 'plugin'), resolve(dossier));
  return dansPlugin === '' || (!dansPlugin.startsWith('..') && !isAbsolute(dansPlugin))
    ? 'rien dans plugin/ avant la livraison 9 (la publication emporte la tête de main)' : null;
}

function main(): void {
  const [dossier, ...drapeaux] = process.argv.slice(2);
  if (dossier === undefined || drapeaux.some((d) => d !== '--premiers-jets')) {
    console.error('usage : npm run csm:consigne -- <dossier> [--premiers-jets]');
    process.exit(2);
  }
  const refus = refusDeLaCible(dossier);
  if (refus !== null) {
    console.error(`csm:consigne : ${refus}`);
    process.exit(2);
  }
  const cible = resolve(dossier);
  if (!existsSync(cible)) mkdirSync(cible, { recursive: true });
  writeFileSync(resolve(cible, 'SKILL.md'), skillDuCsm({ premiersJets: drapeaux.includes('--premiers-jets') }));
  console.log(`${resolve(cible, 'SKILL.md')} écrit${drapeaux.length > 0 ? ', premiers jets compris' : ''}`);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main();
