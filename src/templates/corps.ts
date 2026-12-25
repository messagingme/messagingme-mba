import { z } from 'zod';
import { POSITION_ENTETE } from '../documents/entete';
import type { CarouselCard, CreateTemplateInput, TemplateHeader } from '../meta/templates';
import { countTemplateVariables, isValidSource, type ParamSource } from '../crm/template';
import { isValidTemplateLanguage } from '../../web/lib/partage/langues-modeles';
import { isSendableButtonUrl } from '../../web/lib/partage/button-url';
import { dureeValide } from '../../web/lib/partage/duree-validite';
import type { ChampsModele, DepsGestionModeles, IndicesModele } from './gestion';

/**
 * LA LECTURE DU CORPS D'UN MODÈLE, partagée par l'écran Templates (`POST` et `PATCH /templates`) et la création depuis
 * un bloc du constructeur (menu « Scénario », lot 3) : la forme se valide ici, une seule fois, avant de confier les
 * décisions et les effets au module des modèles (`./gestion`).
 *
 * 🔴 PAR SON SCHÉMA (CSM, B10, livraison 8c-4) : `corpsCreationModele` et `corpsModificationModele`, que la parité des
 * champs compare à `create_template` et `update_template` (`tests/parite/champs.ts`). Chaque champ se lit par le schéma de
 * son champ (`.shape`), un après l'autre, DANS L'ORDRE DES REFUS D'AVANT : trois règles lient deux champs (les exemples et
 * les variables du corps, la durée de validité et la catégorie, la source de l'en-tête et son format), et chacune tombe à
 * sa place entre deux champs, ce qu'une lecture d'un bloc ne tiendrait pas. Un champ ajouté au corps entre donc par le
 * schéma, jamais lu par `b.x` à côté, sinon la parité comparerait à l'outil un schéma qui ne le dit pas. Les phrases et
 * les tolérances sont celles d'avant : un pied de page vide ou `null` vaut absent, une liste d'exemples d'une autre forme
 * vaut une liste vide, un texte qui part garde ses blancs (l'en-tête texte et le pied de page sont rognés, comme avant).
 */

/** Une chaîne non vide (la même règle que `nonEmpty` des routes, recopiée ici : le domaine ne lit pas la couche HTTP). */
function nonEmpty(v: unknown): v is string {
  return typeof v === 'string' && v.trim() !== '';
}

/** Un texte non blanc, gardé tel quel : `min(1)` le dit au schéma JSON, le `refine` refuse un texte fait de blancs. */
function texteNonBlanc(phrase: string) {
  return z.string({ error: phrase }).min(1, { error: phrase }).refine(nonEmpty, { error: phrase });
}

/** La première phrase d'un champ refusé : celle de la première règle qui le refuse, dans l'ordre d'avant. */
function phraseDe(r: { error?: z.ZodError }): string {
  return r.error?.issues[0]?.message ?? 'corps invalide';
}

const HEADER_MAX = 60;
const FOOTER_MAX = 60;
const BOUTONS_INVALIDES = 'buttons invalides';
const CARTES = 'carousel : entre 2 et 10 cartes';
const INDICES_INVALIDES = 'paramHints invalides';
const ENTETE_DEPUIS_CHAMP = 'enteteDepuisChamp : la clé d’un champ, sur un modèle à en-tête Document seulement';

/**
 * Un bouton du modèle : une réponse rapide (son texte), un lien (son texte et une adresse envoyable, `isSendableButtonUrl`)
 * ou un Flow (son texte et l'identifiant du Flow). Rien n'est rogné, et le bouton passe tel quel, une autre clé comprise,
 * comme avant : Meta n'en reçoit que ces champs (`mapButton`).
 */
const texteDeBouton = texteNonBlanc(BOUTONS_INVALIDES);
const boutonDuModele = z.discriminatedUnion('type', [
  z.looseObject({ type: z.literal('QUICK_REPLY'), text: texteDeBouton }),
  z.looseObject({ type: z.literal('URL'), text: texteDeBouton, url: texteNonBlanc(BOUTONS_INVALIDES).refine(isSendableButtonUrl, { error: BOUTONS_INVALIDES }) }),
  z.looseObject({ type: z.literal('FLOW'), text: texteDeBouton, flowId: texteDeBouton }),
], { error: BOUTONS_INVALIDES });
/** Un bouton Flow est seul sur son modèle. */
const boutonsDuModele = z.array(boutonDuModele, { error: BOUTONS_INVALIDES })
  .refine((v) => !v.some((bouton) => bouton.type === 'FLOW') || v.length === 1, { error: BOUTONS_INVALIDES });

/** La signature des boutons d'une carte : leurs types, dans l'ordre (toutes les cartes ont la même). */
function signature(c: { buttons?: unknown } | null | undefined): string {
  return Array.isArray(c?.buttons) ? c.buttons.map((x) => (x as { type?: unknown } | null)?.type).join(',') : '';
}

/**
 * Les cartes d'un carrousel, jugées une à une dans l'ordre d'avant (son image, la signature de ses boutons, leur nombre,
 * puis chacun) : la première phrase qui refuse, ou `null`. Le corps et les autres clés d'une carte passent tels quels,
 * comme avant. Une carte ou un bouton à `null`, qui faisaient tomber la route en 500, se refusent par la phrase de la
 * règle qui les juge.
 */
function refusDesCartes(cartes: readonly unknown[]): string | null {
  const premiere = signature(cartes[0] as { buttons?: unknown } | null);
  for (const [i, brute] of cartes.entries()) {
    const c = brute as { headerHandle?: unknown; buttons?: unknown } | null;
    if (!nonEmpty(c?.headerHandle)) return 'chaque carte doit avoir une image';
    if (signature(c) !== premiere) return 'toutes les cartes doivent avoir les mêmes types de boutons, dans le même ordre (le texte et le lien, eux, peuvent différer)';
    if (!Array.isArray(c?.buttons)) continue;
    if (c.buttons.length > 2) return 'une carte ne peut pas avoir plus de 2 boutons';
    for (const [j, brut] of c.buttons.entries()) {
      const btn = brut as { type?: unknown; text?: unknown; url?: unknown } | null;
      if (btn?.type === 'QUICK_REPLY' && nonEmpty(btn.text)) continue;
      if (btn?.type === 'URL' && nonEmpty(btn.text) && nonEmpty(btn.url)) {
        if (!isSendableButtonUrl(btn.url)) return `carte ${i + 1}, bouton ${j + 1} : « ${btn.url} » n'est pas une adresse valide (commence par https://)`;
        continue;
      }
      return `carte ${i + 1}, bouton ${j + 1} : invalide (réponse rapide ou lien uniquement, texte requis)`;
    }
  }
  return null;
}

/** Un carrousel : de 2 à 10 cartes, puis chaque carte (`refusDesCartes`). Ses autres clés ne passent pas. */
const carrouselDuModele = z.object({
  cards: z.array(z.unknown(), { error: CARTES }).min(2, { error: CARTES }).max(10, { error: CARTES }),
}, { error: CARTES }).superRefine((c, ctx) => {
  const refus = refusDesCartes(c.cards);
  if (refus !== null) ctx.addIssue({ code: 'custom', path: ['cards'], message: refus });
});

/**
 * L'en-tête : un texte (requis, 60 caractères avant d'être rogné, sans variable), ou un média par son handle (gardé tel
 * quel). `null` ou absent : pas d'en-tête. Une autre clé est ignorée, comme avant.
 */
const ENTETE_TEXTE_REQUIS = 'en-tête texte requis';
const enteteDuModele = z.discriminatedUnion('format', [
  z.object({
    format: z.literal('TEXT'),
    text: texteNonBlanc(ENTETE_TEXTE_REQUIS)
      .max(HEADER_MAX, { error: `en-tête texte trop long (max ${HEADER_MAX})` })
      .refine((t) => !/\{\{\s*\d+\s*\}\}/.test(t), { error: 'variable non supportée dans l\'en-tête (V1) : utilise un texte fixe' })
      .trim(),
  }),
  z.object({
    format: z.enum(['IMAGE', 'VIDEO', 'DOCUMENT']),
    handle: texteNonBlanc('en-tête média : handle requis (uploader le fichier d\'abord)'),
  }),
], { error: 'en-tête : format invalide (TEXT|IMAGE|VIDEO|DOCUMENT)' });

/** Le pied de page : vide ou `null` vaut absent ; sinon un texte non blanc de 60 caractères avant d'être rogné. */
const PIED_INVALIDE = 'pied de page invalide';
const piedDuModele = z.string({ error: PIED_INVALIDE })
  .refine((v) => v === '' || nonEmpty(v), { error: PIED_INVALIDE })
  .max(FOOTER_MAX, { error: `pied de page trop long (max ${FOOTER_MAX})` })
  .trim();

/**
 * Une source de variable (un champ, un attribut du contact, la date, un texte fixe) : la règle de `parseParamHints` et
 * de `validateParamMapping` (`isValidSource`), dont la forme dépend de son type. Passée telle quelle, comme avant.
 */
export const sourceDeVariable = z.custom<ParamSource>((s) => isValidSource(s));

/**
 * Les sources des variables (`paramHints`, la règle de `parseParamHints`) : des positions entières à partir de 1, chacune
 * une fois, éparses (un `{{n}}` tapé à la main n'en a pas). Une position se lit par `Number.isInteger`, comme avant.
 */
const indicesDuModele = z.array(z.object({
  position: z.number({ error: INDICES_INVALIDES }).refine(Number.isInteger, { error: INDICES_INVALIDES }).min(1, { error: INDICES_INVALIDES }),
  source: sourceDeVariable,
}), { error: INDICES_INVALIDES }).refine((v) => new Set(v.map((h) => h.position)).size === v.length, { error: INDICES_INVALIDES });

/**
 * La phrase d'une durée de validité refusée, par catégorie : celle de la route, que le format de Meta de l'API et de Claude
 * (`schemaModeleMeta`, B10, livraison 9a) rend aussi, pour la même règle (`dureeValide`). Dans le format de Meta, les
 * 30 jours d'un utility s'écrivent `-1` : sa phrase le dit (relecture de la 9a) ; celle de la console, où l'on choisit
 * « 30 jours » dans une liste, ne change pas.
 */
export function refusDeDuree(categorie: 'MARKETING' | 'UTILITY', ecriture: 'console' | 'meta' = 'console'): string {
  if (categorie === 'MARKETING') return 'durée de validité invalide : de 12 heures à 30 jours pour un modèle marketing';
  return `durée de validité invalide : de 30 secondes à 12 heures, ou ${ecriture === 'meta' ? '-1 (30 jours)' : '30 jours'}, pour un modèle utilitaire`;
}

/** Les champs communs à la création et à la modification, une instance par champ : les deux schémas les partagent. */
const CHAMPS_DU_MODELE = {
  category: z.enum(['MARKETING', 'UTILITY'], { error: 'category invalide (MARKETING|UTILITY)' }),
  body: texteNonBlanc('body requis'),
  buttons: boutonsDuModele.optional(),
  carousel: carrouselDuModele.optional(),
  header: enteteDuModele.nullish(),
  footer: piedDuModele.nullish(),
  /** Une valeur par variable, lue en texte ; une liste d'une autre forme vaut une liste vide (leurs règles : `parseTemplateFields`). */
  example: z.array(z.unknown()).catch([]).transform((v) => v.map(String)),
  /**
   * La durée de validité, en secondes ; ses bornes dépendent de la catégorie (`dureeValide`, `parseTemplateFields`). Un
   * entier (B10, livraison 9a) : la règle n'en accepte pas d'autre, et la parité compare ainsi le type que l'outil annonce ;
   * aucune réponse ne change, un nombre qui n'est pas un entier sûr étant déjà refusé, à la même place, par la même phrase.
   */
  ttlSecondes: z.number().int().nullish(),
  paramHints: indicesDuModele.optional(),
  /** La clé du champ qui porte le document d'un en-tête Document (son format : `enteteDe`), `null` pour revenir au fichier. */
  enteteDepuisChamp: z.string({ error: ENTETE_DEPUIS_CHAMP }).regex(/^[A-Za-z0-9_.-]{1,100}$/, { error: ENTETE_DEPUIS_CHAMP }).nullish(),
};

/** `PATCH /templates/:templateName` : la langue (non vide ; le nom est dans l'adresse), puis les champs du modèle. */
export const corpsModificationModele = z.object({ language: texteNonBlanc('language requis'), ...CHAMPS_DU_MODELE });

/**
 * `POST /templates`, et un modèle créé depuis un bloc (son nom généré côté serveur) : le nom, la langue (dans la liste de
 * WhatsApp), puis les champs du modèle.
 */
export const corpsCreationModele = z.object({
  name: texteNonBlanc('name requis'),
  language: texteNonBlanc('language requis').refine(isValidTemplateLanguage, { error: 'language non supportée (hors liste WhatsApp)' }),
  ...CHAMPS_DU_MODELE,
});

/**
 * Validation de la forme HTTP, avant de confier les décisions et les effets au module des modèles : chaque champ par son
 * schéma, dans l'ordre d'avant, les règles qui lient deux champs à leur place.
 */
export function parseTemplateFields(b: Record<string, unknown>): { error: string } | { fields: ChampsModele } {
  const c = CHAMPS_DU_MODELE;
  const categorie = c.category.safeParse(b.category);
  if (!categorie.success) return { error: phraseDe(categorie) };
  const corps = c.body.safeParse(b.body);
  if (!corps.success) return { error: phraseDe(corps) };
  const boutons = c.buttons.safeParse(b.buttons);
  if (!boutons.success) return { error: phraseDe(boutons) };
  const carrousel = c.carousel.safeParse(b.carousel);
  if (!carrousel.success) return { error: phraseDe(carrousel) };
  const entete = c.header.safeParse(b.header);
  if (!entete.success) return { error: phraseDe(entete) };
  const pied = c.footer.safeParse(b.footer);
  if (!pied.success) return { error: phraseDe(pied) };

  const varCount = countTemplateVariables(corps.data);
  // Le schéma ne refuse aucune forme (une autre vaut une liste vide) : ses deux règles suivent, à leur place d'avant.
  const example = c.example.safeParse(b.example).data ?? [];
  if (varCount > 0 && example.length < varCount) return { error: `exemples manquants : ${varCount} variable(s) dans le corps` };
  if (example.some((e) => e.trim() === '')) return { error: 'chaque exemple de variable doit être non vide (Meta rejette un exemple vide)' };

  const duree = c.ttlSecondes.safeParse(b.ttlSecondes);
  if (!duree.success || (typeof duree.data === 'number' && !dureeValide(categorie.data, duree.data))) {
    return { error: refusDeDuree(categorie.data) };
  }

  const carousel = carrousel.data === undefined ? undefined : { cards: carrousel.data.cards as CarouselCard[] };
  const header = entete.data ?? undefined;
  return {
    fields: {
      category: categorie.data,
      body: corps.data,
      ...(!carousel && header ? { header } : {}),
      ...(!carousel && pied.data ? { footer: pied.data } : {}),
      ...(varCount > 0 ? { example: example.slice(0, varCount) } : {}),
      ...(carousel ? { carousel } : boutons.data !== undefined ? { buttons: boutons.data } : {}),
      ...(typeof duree.data === 'number' ? { ttlSecondes: duree.data } : {}),
    },
  };
}

/** Les sources des variables : absentes (rien ne change), lues, ou `null` quand le schéma les refuse. */
export function indicesDe(b: Record<string, unknown>): IndicesModele | null | undefined {
  const lu = CHAMPS_DU_MODELE.paramHints.safeParse(b.paramHints);
  return lu.success ? lu.data : null;
}

/**
 * LA SOURCE DE L'EN-TÊTE DOCUMENT (plan du 2026-11-12, lot B2) : `enteteDepuisChamp` est la clé du champ de la fiche qui
 * porte le document (le PDF recopié de HubSpot, ou l'adresse d'un PDF), `null` pour revenir au fichier du modèle, absent pour ne rien changer.
 * Seulement sur un en-tête DOCUMENT : sur une image, une vidéo ou sans en-tête, c'est refusé (400).
 */
export function enteteDe(b: Record<string, unknown>, header: TemplateHeader | undefined): string | null | undefined | 'invalide' {
  const lu = CHAMPS_DU_MODELE.enteteDepuisChamp.safeParse(b.enteteDepuisChamp);
  if (!lu.success) return 'invalide';
  if (lu.data === undefined || lu.data === null) return lu.data;
  return header?.format === 'DOCUMENT' ? lu.data : 'invalide';
}

/**
 * Les sources à enregistrer : les variables (reçues, ou celles déjà posées) et la position 0 de l'en-tête. 🔴 Le store
 * REMPLACE toutes les sources d'un modèle : un enregistrement des seules variables garde la source d'en-tête déjà posée,
 * et un modèle qui n'a plus d'en-tête DOCUMENT la perd. `undefined` quand rien ne change (aucune écriture).
 *
 * 🔴 La marque posée par l'API publique (`{ type: 'variable' }`, `PATCH /v1/templates/{name}`, plan du 2026-12-18) est
 * CONSERVÉE quoi que dise `enteteDepuisChamp` : la console ne sait ni la montrer ni la choisir, et « le fichier du
 * modèle » (`null`) ou un champ de fiche l'effaceraient sans que personne l'ait voulu. Le fichier d'exemple repartirait
 * alors à la place du PDF de chaque destinataire. Elle ne se retire que par la route qui l'a posée.
 */
export async function sourcesAEnregistrer(
  deps: DepsGestionModeles, tenant: string, name: string, language: string,
  indices: IndicesModele | undefined, entete: string | null | undefined, header: TemplateHeader | undefined,
): Promise<IndicesModele | undefined> {
  const existantes = await deps.indices.get(tenant, name, language);
  const zeroExistant = existantes.find((h) => h.position === POSITION_ENTETE);
  const zero = header?.format !== 'DOCUMENT' ? undefined
    : entete === undefined || zeroExistant?.source.type === 'variable' ? zeroExistant
      : entete === null ? undefined : { position: POSITION_ENTETE, source: { type: 'field' as const, key: entete } };
  if (indices === undefined && JSON.stringify(zero) === JSON.stringify(zeroExistant)) return undefined;
  const variables = indices ?? existantes.filter((h) => h.position !== POSITION_ENTETE);
  return [...variables, ...(zero ? [zero] : [])];
}

/**
 * Le corps d'une CRÉATION, lu et validé : le nom vient de l'appelant (saisi dans l'écran Templates et lu par
 * `corpsCreationModele`, généré côté serveur pour un bloc), tout le reste se lit ici, dans l'ordre de `POST /templates`.
 */
export async function lireCreationDeModele(
  deps: DepsGestionModeles, tenant: string, b: Record<string, unknown>, name: string,
): Promise<{ error: string } | { entree: CreateTemplateInput; sources: IndicesModele | undefined }> {
  const langue = corpsCreationModele.shape.language.safeParse(b.language);
  if (!langue.success) return { error: phraseDe(langue) };
  const parsed = parseTemplateFields(b);
  if ('error' in parsed) return { error: parsed.error };
  const indices = indicesDe(b);
  if (indices === null) return { error: INDICES_INVALIDES };
  const entete = enteteDe(b, parsed.fields.header);
  if (entete === 'invalide') return { error: ENTETE_DEPUIS_CHAMP };
  const sources = await sourcesAEnregistrer(deps, tenant, name, langue.data, indices, entete, parsed.fields.header);
  return { entree: { name, language: langue.data, ...parsed.fields }, sources };
}
