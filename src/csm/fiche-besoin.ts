import { z } from 'zod';
import { DROITS, type Offre } from '../offres/offres';
import { offrePublique } from '../offres/vue';
import { CATALOGUE } from './catalogue';
import { MODE_DE_L_ETAPE } from './modes';
import { FAMILLES_OUTIL } from './outils-du-client';

/**
 * LA FICHE DE BESOIN DU CSM (lot 2 du CSM virtuel, livraison 2 ; cadrage, « Catalogue de solutions, méthode d'entretien,
 * fiche de besoin ») : ce que le CSM note au fil de l'entretien, du premier mot de la personne au récapitulatif. Elle lui
 * sert de mémoire, part au Support avec un besoin hors du catalogue (décision 6), et sera l'entrée de `noter_besoin` au
 * lot 4, comme la grille du banc au lot 3. Aujourd'hui, Claude Code la tient dans la conversation, au format que la
 * compétence générée montre : son JSON Schema, DÉRIVÉ de ce schéma Zod, jamais écrit à côté.
 *
 * 🔴 STRICTE, ET CHAQUE BORNE APPLIQUÉE EST ANNONCÉE (la règle du dépôt sur une sortie de modèle) : chaque objet refuse
 * une clé inconnue, chaque texte et chaque liste a sa longueur, chaque valeur fermée son énumération, et aucune règle
 * (`refine`) ne juge ce que le JSON Schema ne dirait pas. `tests/csm-methode.test.ts` compare ce que Zod applique à ce
 * que le JSON Schema annonce. Les énumérations se lisent dans le code (les modes, les étapes, les offres, les besoins du
 * catalogue) : une valeur neuve y entre sans qu'on la recopie.
 */

/** Les longueurs de la fiche, toutes dans son JSON Schema. */
export const BORNES_FICHE = {
  /** La demande, dans les mots de la personne. */
  demande: 1000,
  /** Une ligne de la fiche. */
  texte: 300,
  /** Les lignes d'une liste. */
  liste: 12,
  /** Les niveaux proposés : quatre au plus, comme ceux d'un besoin du catalogue. */
  niveaux: 4,
  /** Le nom d'un outil du serveur MCP. */
  outil: 64,
} as const;

/** L'état d'une action du chantier, celui du panneau du cadrage : proposée, validée, construite, testée, en ligne. */
export const ETATS_ACTION = ['propose', 'valide', 'construit', 'teste', 'en_ligne'] as const;

/** Un nom d'outil du serveur MCP : minuscules et tirets bas. */
const MOTIF_OUTIL = /^[a-z]+(?:_[a-z]+)*$/;

/** Une liste lue dans le code, qui ne peut pas être vide : une énumération vide ne s'écrit pas en Zod. */
function nonVide<T>(liste: readonly T[]): [T, ...T[]] {
  const [premier, ...reste] = liste;
  if (premier === undefined) throw new Error('fiche de besoin : une énumération vide');
  return [premier, ...reste];
}

const MODES = nonVide([...new Set(Object.values(MODE_DE_L_ETAPE))]);
const ETAPES = nonVide(Object.keys(MODE_DE_L_ETAPE));
const OFFRES = nonVide((Object.keys(DROITS) as Offre[]).map(offrePublique));
const BESOINS = nonVide(CATALOGUE.map((b) => b.id));

const texte = (max: number = BORNES_FICHE.texte) => z.string().min(1).max(max);
const liste = <T extends z.ZodType>(element: T) => z.array(element).max(BORNES_FICHE.liste);

export const ficheBesoinSchema = z.strictObject({
  demande: texte(BORNES_FICHE.demande).describe('La demande, dans les mots de la personne, telle qu’elle l’a dite.'),
  besoin: z.enum(BESOINS).nullable()
    .describe('Le besoin du catalogue que la demande reconnaît, ou null : hors du catalogue, ou pas encore reconnu.'),
  mode: z.enum(MODES).describe('Le mode de la séance ; il peut changer en route.'),
  contexte: z.strictObject({
    espace: texte().nullable().describe('Le nom de l’espace (nom_espace de get_setup_state), ou null s’il est illisible.'),
    offre: z.enum(OFFRES).nullable().describe('L’offre de l’espace (offre de get_setup_state), ou null si elle est illisible.'),
    etape: z.enum(ETAPES).describe('L’étape de la séance : celle de get_setup_state, ou premiers_scenarios.'),
    alertes: liste(texte()).describe('Les alertes du bilan de santé, dites avant la demande.'),
  }).describe('L’espace, tel que get_setup_state le lit au démarrage.'),
  outils_du_client: liste(z.strictObject({
    famille: z.enum(FAMILLES_OUTIL).describe('Ce que l’outil tient chez la personne.'),
    outil: texte().describe('L’outil, tel que la personne le nomme : Calendly, Google Agenda.'),
    offre: texte().nullable().describe('Son offre chez l’éditeur quand elle compte (Calendly Free), ou null.'),
  })).describe('Les outils que la personne a déjà et dont le besoin dépend, lus dans « Les outils du client ».'),
  prerequis_verifies: liste(z.strictObject({
    quoi: texte().describe('Le prérequis, tel que le catalogue le dit.'),
    verifie_par: z.string().max(BORNES_FICHE.outil).regex(MOTIF_OUTIL).describe('L’outil de lecture qui l’a vérifié.'),
    rempli: z.boolean().describe('Ce que la lecture a montré.'),
  })).describe('Les prérequis vérifiés, chacun par sa lecture, jamais sur parole.'),
  niveaux_proposes: z.array(z.strictObject({
    titre: texte().describe('Le niveau, par son titre au catalogue.'),
    offre: z.enum(OFFRES).describe('L’offre qu’il demande.'),
    limites: texte().describe('Ses limites, telles qu’elles ont été dites.'),
  })).max(BORNES_FICHE.niveaux).describe('Les niveaux proposés, du plus simple au plus poussé.'),
  niveau_choisi: z.number().int().min(1).max(BORNES_FICHE.niveaux).nullable()
    .describe('Le rang du niveau choisi dans niveaux_proposes (1 pour le premier), ou null tant que rien n’est choisi.'),
  plan: liste(texte()).describe('Le plan annoncé : ce qui sera créé, dans l’ordre.'),
  actions: liste(z.strictObject({
    quoi: texte().describe('L’action, en une ligne.'),
    etat: z.enum(ETATS_ACTION).describe('Où elle en est.'),
  })).describe('Le chantier : chaque action du plan et son état.'),
  ecrans: liste(z.strictObject({
    quoi: texte().describe('Ce qui a été créé ou réglé.'),
    ou: texte().describe('Où le retrouver pour le retoucher seul : l’écran de la console, la fiche d’aide.'),
  })).describe('Les écrans, pour le récapitulatif.'),
  questions_ouvertes: liste(texte()).describe('Les questions qui restent ouvertes.'),
});

export type FicheBesoin = z.infer<typeof ficheBesoinSchema>;

/** Le JSON Schema de la fiche, dérivé du schéma Zod : celui que la compétence montre, et que `noter_besoin` prendra. */
export const SCHEMA_FICHE_BESOIN: Record<string, unknown> = (() => {
  const { $schema: _version, ...schema } = z.toJSONSchema(ficheBesoinSchema);
  return schema;
})();

