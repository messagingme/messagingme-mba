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
const poses = (sorte: string, noms: readonly NomPose[]): string[] => noms.map((p) => `${sorte} \`${p.nom}\`, lu par ${p.luPar}`);

function sectionDuNiveau(n: Niveau, rang: number): string[] {
  const ce = [...poses('l’étiquette', n.etiquettes), ...poses('le champ', n.champs)];
  return [
    `#### Niveau ${rang} : ${n.titre}. Offre ${offreEtPrix(offreDeLaCarte({ outils: n.outils }))}`,
    '',
    `- La solution : ${n.solution}`,
    `- Les prérequis, chacun vérifié par sa lecture : ${n.prerequis.length === 0 ? 'aucun'
      : n.prerequis.map((p) => `${p.quoi} (\`${p.verifiePar}\`)`).join(' ; ')}.`,
    `- Ce que vous faites, dans l’ordre : ${enCode(n.outils)}.`,
    `- Ce que la personne fait : ${n.gestesDeLaPersonne.length === 0 ? 'rien d’autre que le oui' : n.gestesDeLaPersonne.join(' ; ')}.`,
    `- Ce qui part au oui : ${n.auOui.length === 0 ? 'rien, aucun bouton' : enCode(n.auOui)}.`,
    `- Le test : ${n.test.comment} (${enCode(n.test.outils)}).`,
    `- Ses limites : ${n.limites.join(' ; ')}.`,
    `- Pour le retoucher seul : la fiche d’aide ${ficheDAide(n.fiche)}.`,
    ...(n.competence === undefined ? [] : [`- Ce niveau, la compétence \`${n.competence}\` le mène déjà : suivez-la.`]),
    ...(ce.length === 0 ? [] : [`- Ce qu’il pose : ${ce.join(' ; ')}.`]),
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
  return [
    `### ${b.titre} (\`${b.id}\`)${b.etat === 'premier_jet' ? ', premier jet' : ''}`,
    '',
    `Ce que la personne dit : ${b.declencheurs.map((d) => `« ${d} »`).join(' ; ')}.`,
    '',
    'Les questions de découverte :',
    '',
    ...b.questions.map((q) => `- ${q}`),
    '',
    ...b.niveaux.flatMap((n, i) => sectionDuNiveau(n, i + 1)),
    'Les deux cas types, à jouer par `simulate_scenario` :',
    '',
    ...b.casTypes.map((c, i) => `${i + 1}. Le client : ${c.client} Son contact : ${c.contact} On attend : ${c.attendu}`),
    '',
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
