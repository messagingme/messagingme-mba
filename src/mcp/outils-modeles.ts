import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import { META_TEMPLATE_LANGUAGES, isValidTemplateLanguage } from '../../web/lib/partage/langues-modeles';
import { DUREE_PAR_DEFAUT, dureeAffichee } from '../../web/lib/partage/duree-validite';
import type { AnnotationsMcp, DepsMcp, OutilMcp, PersonneMcp, ProprieteEntree } from './outils';
import { RefusOutil, entierBorne, familleDuRefus, refusDuCoeur, refusDuPlafond, valeurOuRefus } from './saisie';
import { journaliser } from '../lib/journal';
import { messageDeForme } from '../api/forme';
import { BORNES_DUREE, BORNES_MODELE, MOTIF_NOM_MODELE, schemaModeleMeta, versModeleConsole, type ModeleMeta } from '../api/modele-meta';
import { creerModeleDepuisMeta, estNomDeModele, marquerModele, refusDeMeta, statutsDuModele, type DepsCreationModele, type StatutLangue } from '../api/creer-modele';
import { ADRESSE_DOCUMENT_API_MAX, NOM_DOCUMENT_API_MAX, schemaDocument } from '../api/envoi-public';
import { PLAFOND_DOCUMENT_API } from '../documents/recopie';
import { enteteParDestinataire, SOURCE_DOCUMENT_API } from '../documents/entete';
import { CHAMP_DOCUMENT } from '../documents/store.pg';
import { modifierUnModele, supprimerUnModele, type RefusGestionModele } from '../templates/gestion';
import { codeDuLienTrace } from '../links/rewrite';
import type { TemplateSummary } from '../meta/templates';
import { VALEUR_ACCEPTEE } from '../api/modele-envoi';
import { LOURDE, ecriture, personneRequise, plafondCouteux, signataire } from './outils-agent';
import { proposer, type DemandeAction } from '../mise-en-ligne/mise-en-ligne';
import type { PersonneDEnvoi } from '../mise-en-ligne/envois';
import { boutonDuOui } from './outils-mise-en-ligne';
import { e164DepuisSaisie } from '../crm/phone';
import type { GrilleMeta } from '../credit-whatsapp/grille';
import { categorieDePrix, prixMetaFrance, type PrixMeta } from './prix-meta';
import { LISTES } from './ecran';

/**
 * LES MODÈLES DEPUIS CLAUDE (lot 13, domaine 3, spec § 5) : créer un modèle au format de Meta, suivre sa validation,
 * lister ceux de l'espace, et en envoyer un à UN contact (livraison B, par le cœur de `POST /v1/sends`). Les MÊMES fonctions que `POST /v1/templates` et `GET /v1/templates/{name}`
 * (`src/api/creer-modele.ts`), elles-mêmes passées par la création de l'écran Modèles. Un seul contrôle propre ici :
 * la correction refuse ce que son format perdrait (`ceQueCeFormatPerdrait`). Ouverts à toutes les offres, comme l'écran
 * Modèles.
 */
export interface DepsModelesMcp extends DepsCreationModele {
  /** Les modèles du compte WhatsApp de l'espace, la MÊME lecture (en cache une minute) que le catalogue `/v1/templates`. */
  lister(tenantId: string): Promise<TemplateSummary[]>;
  /** Oublie cette liste en cache pour l'espace : après une création, une correction ou une suppression par Claude. */
  oublier(tenantId: string): Promise<void>;
  /**
   * La grille de Meta en vigueur (`PgCreditWhatsappReglagesStore.grilleEnVigueur`, celle du Crédit WhatsApp), d'où Claude
   * tire le prix d'un message (`prixMetaFrance`, plan 2026-11-06). `null` : aucune grille chargée.
   */
  grilleMeta(): Promise<GrilleMeta | null>;
}

/**
 * Les tarifs de Meta pour la France, ou `null` : une grille absente ou illisible ne fait échouer ni la liste ni la
 * création d'un modèle (le prix est une aide, pas une condition), et le journal le dit.
 */
async function prixMeta(deps: DepsMcp, tenantId: string): Promise<PrixMeta | null> {
  try {
    return prixMetaFrance(await deps.modeles.grilleMeta());
  } catch (err) {
    journaliser('warn', 'mcp_prix_meta_illisible', { tenantId, erreur: err instanceof Error ? err.message : String(err) });
    return null;
  }
}

/**
 * Après un changement fait par Claude, la liste en cache (une minute) montrerait l'ancien état, et Claude croirait le geste
 * raté (vu à l'essai réel du 2026-10-23 : un modèle supprimé encore listé « approuvé »). Un raté de l'oubli ne fait rien
 * échouer : la liste se rafraîchit au plus une minute plus tard, et le journal le dit. ⚠️ Le cache vit dans UNE copie de
 * l'API (`cacheCourt`) : avec plusieurs copies, une autre peut montrer l'ancien état jusqu'à une minute ; un changement fait
 * dans l'écran Modèles ne l'oublie pas non plus.
 */
async function oublierLaListe(deps: DepsMcp, tenantId: string): Promise<void> {
  try {
    await deps.modeles.oublier(tenantId);
  } catch (err) {
    journaliser('warn', 'mcp_modeles_liste_non_oubliee', { tenantId, erreur: err instanceof Error ? err.message : String(err) });
  }
}

/** La durée de validité d'une langue, telle que `get_template_status` la rend, sous le nom de `create_template`. */
interface DureeRelue { message_send_ttl_seconds: number | null; message_send_ttl_default: boolean | null }

/** La durée qu'on ne dit pas : une liste illisible, trop lente, ou en retard sur Meta pour cette langue. */
const DUREE_INCONNUE: DureeRelue = { message_send_ttl_seconds: null, message_send_ttl_default: null };

/**
 * L'attente de la liste pour la durée (relecture de la 9g) : sur un cache froid, toujours juste après une création, une
 * correction ou une suppression, `lister` lit jusqu'à 20 pages chez Meta en série (+6 s mesurés). Passé ce délai, la
 * durée vaut `null` et le journal le dit ; la lecture en vol continue et remplit le cache pour l'appel suivant.
 */
export const ATTENTE_DUREE_MS = 3_000;

/**
 * 🔴 LA DURÉE DE VALIDITÉ RELUE (B10, livraison 9g) : Claude la règle par `create_template` et `update_template`, et la
 * relit ici, langue par langue. Elle vient de la liste des modèles de l'espace (`lister`, la MÊME que `list_templates`,
 * lue par `MetaTemplateClient.list`), et se dit comme l'éditeur de l'écran Modèles la montre (`dureeAffichee`) : absente
 * chez Meta (jamais réglée, ou effacée par un reclassement), c'est le défaut de la catégorie, dit comme tel
 * (`message_send_ttl_default`, vrai aussi quand Meta rend ce défaut, ou une durée que la catégorie refuse, que l'éditeur
 * montre par le défaut). Une catégorie dont l'éditeur ne règle pas la durée (l'authentification) rend celle de Meta, ou
 * `null` et le défaut. Appelée sur une langue que la liste dit comme le statut (`listeEnRetard`), sa catégorie est la
 * même que celle de Meta.
 */
/**
 * 🔴 LE TEXTE D'UN MODÈLE RELU (plan `2026-12-07-csm-lot2-corrections-essai-353.md`, B2). À l'essai 353, le CSM devait
 * demander au client de COPIER depuis la console le texte d'un modèle pour en changer un bouton, faute d'outil qui le
 * rende ; et, après une coupure, il ne savait plus quelle variable remplissait quoi. Le texte vient de la MÊME liste que la
 * durée (celle de `list_templates`) : en retard sur Meta, il vaut `null`, comme elle.
 */
interface ContenuRelu {
  corps: string;
  entete: { format: string; texte?: string } | null;
  pied: string | null;
  boutons: Array<{ type: string; texte: string; url?: string }>;
  boutons_non_relus?: true;
  carrousel?: true;
}

function contenuRelu(resume: TemplateSummary): ContenuRelu {
  return {
    corps: resume.body,
    entete: resume.headerFormat ? { format: resume.headerFormat, ...(resume.headerText ? { texte: resume.headerText } : {}) } : null,
    pied: resume.footer ?? null,
    boutons: (resume.buttons ?? []).map((b) => ({ type: b.type, texte: b.text, ...(b.url ? { url: b.url } : {}) })),
    ...(resume.boutonsNonRelus ? { boutons_non_relus: true as const } : {}),
    ...(resume.isCarousel ? { carrousel: true as const } : {}),
  };
}

function dureeRelue(resume: TemplateSummary): DureeRelue {
  const categorie = resume.category.toUpperCase();
  if (categorie !== 'UTILITY' && categorie !== 'MARKETING') {
    return { message_send_ttl_seconds: resume.ttlSecondes ?? null, message_send_ttl_default: resume.ttlSecondes === undefined };
  }
  const secondes = dureeAffichee(categorie, resume.ttlSecondes);
  return { message_send_ttl_seconds: secondes, message_send_ttl_default: secondes === DUREE_PAR_DEFAUT[categorie] };
}

/**
 * 🔴 LA LISTE EN RETARD SUR META (relecture de la 9g) : la liste est en cache une minute, le statut vient d'être lu chez
 * Meta. Une langue que la liste ne montre pas, ou qu'elle dit sous un autre statut ou une autre catégorie, prouve qu'elle
 * a changé depuis : sa durée y serait celle d'avant (une catégorie lue à l'instant avec la durée d'une liste en retard
 * fabriquait un défaut jamais lu), et les outils de scénario, qui lisent le MÊME cache, refuseraient un modèle approuvé
 * entre-temps (`template_not_approved`, jusqu'à une minute). La durée de la langue vaut alors `null`, et la liste
 * s'oublie, pour que le prochain lecteur la relise. Un statut sans catégorie ne compare que le statut.
 */
function listeEnRetard(resume: TemplateSummary | undefined, l: StatutLangue): boolean {
  if (resume === undefined) return true;
  return resume.status.toLowerCase() !== l.status || (l.category !== null && resume.category.toLowerCase() !== l.category);
}

/**
 * La liste des modèles, pour la durée seule, attendue au plus `attenteMs` : illisible ou trop lente, le statut se rend
 * quand même (la durée vaut alors `null`), et le journal le dit. Lue APRÈS le statut, qu'un refus (aucun compte, modèle
 * inconnu) arrête sans la lire. `Promise.race` garde sa rejection tardive : elle n'est jamais « non traitée ».
 */
async function listePourLaDuree(deps: DepsMcp, tenantId: string, attenteMs = ATTENTE_DUREE_MS): Promise<TemplateSummary[] | null> {
  let minuteur: ReturnType<typeof setTimeout> | undefined;
  const delai = new Promise<'delai'>((r) => { minuteur = setTimeout(() => r('delai'), attenteMs); });
  try {
    const lue = await Promise.race([deps.modeles.lister(tenantId), delai]);
    if (lue !== 'delai') return lue;
    journaliser('warn', 'mcp_modeles_duree_illisible', { tenantId, erreur: `liste des modèles non lue en ${attenteMs} ms` });
    return null;
  } catch (err) {
    journaliser('warn', 'mcp_modeles_duree_illisible', { tenantId, erreur: err instanceof Error ? err.message : String(err) });
    return null;
  } finally {
    clearTimeout(minuteur);
  }
}

/**
 * 🔴 Une correction par `update_template` REMPLACE les composants, et son format ne porte que des boutons « réponse
 * rapide » et « lien » sans variable (`schemaModeleMeta`) : le bouton Flow d'un modèle, que la console sait garder, et le
 * lien dont une variable vient d'un scénario ou de Shopify (son panier) disparaîtraient en silence. Jugé sur le modèle tel
 * que Meta le rend, lu une fois par `modifierUnModele` (jamais le cache d'une minute de `lister`). Nos liens tracés
 * (`/r/<code>/{{1}}`, sous tout hôte, `codeDuLienTrace`) se retracent à la correction : ils passent, mais seulement si
 * leur code est l'un des nôtres pour CET espace (`notreCode`) : une adresse du client de la même forme reste un lien à
 * variable (relectures des lots 4 et 5). Rien n'est lu en base pour un modèle sans lien de cette forme.
 */
async function ceQueCeFormatPerdrait(
  existant: TemplateSummary,
  notreCode: (code: string) => Promise<boolean>,
): Promise<string | null> {
  if (existant.buttons?.some((b) => b.type === 'FLOW')) {
    return 'ce modèle porte un bouton Flow, que ce format ne sait pas renvoyer : la correction le supprimerait. Il ne se '
      + 'corrige pas depuis une IA connectée';
  }
  for (const b of existant.buttons ?? []) {
    if (b.type !== 'URL' || !/\{\{\s*\d+\s*\}\}/.test(b.url ?? '')) continue;
    const code = codeDuLienTrace(b.url ?? '');
    if (code !== null && await notreCode(code)) continue;
    return 'ce modèle porte un bouton de lien qui prend une variable ({{1}}), que ce format ne sait pas renvoyer : la '
      + 'correction le changerait, et les envois qui la remplissent échoueraient. Il ne se corrige pas depuis une IA connectée';
  }
  return null;
}

/**
 * UN envoi à UNE personne par Claude (`send_template_to_contact`, `send_scenario_to_contact`), AU OUI depuis B8 (lot 1 du
 * CSM virtuel, décisions de Julien du 2026-11-26) : l'outil prépare et rend le bouton, un admin clique dans la console, et
 * le clic envoie par le cycle de `POST /v1/sends`, sous une clé tirée du oui (`src/mise-en-ligne/envois.ts`). La personne
 * par `phone` OU `contact_id`, et `values` en sources littérales, positions 1..N.
 * 🔴 L'ACCORD DE LA PERSONNE EST DÉCLARÉ PAR LE CLIENT (décision de Julien du 2026-10-25 : « si je demande d'envoyer à
 * tel numéro, c'est le choix du client », sa responsabilité, pas la nôtre), au nom de la personne qui prépare, et le
 * récapitulatif du bouton le dit à l'admin qui clique. Le chemin partagé de `POST /v1/sends` l'écrit sur la fiche au clic
 * et refuse d'y lever un STOP (`appliquerConsentement`) ; une personne qui a dit STOP est refusée dès la préparation.
 * Le plafond des opérations coûteuses se compte ici, à la préparation ; le clic ne compte ni lui ni le quota du jour de
 * l'API : c'est un envoi de la console.
 * 🔴 LE PDF PROPRE À LA PERSONNE (`document_url`, `document_filename`, lot C du plan du 2026-12-18) : jugé ici sur sa forme
 * (`schemaDocument`, celle de `recipients[0].document`), puis TÉLÉCHARGÉ à la préparation par le oui (`documentDeLaPersonne`,
 * `src/mise-en-ligne/envois.ts`), une fois le modèle jugé : l'adresse est signée et courte, le clic d'un admin viendra
 * trop tard pour la lire. Seul son code attend le clic.
 */
export async function preparerEnvoiIndividuel(
  deps: DepsMcp, tenantId: string, args: Record<string, unknown>, personne: PersonneMcp | null,
  cible: { type: 'modele'; modele: string; langue: string } | { type: 'envoi_scenario'; scenario: string },
): Promise<Record<string, unknown>> {
  const qui = personneRequise(personne);
  const saisi = typeof args.phone === 'string' ? args.phone : undefined;
  const contactId = typeof args.contact_id === 'string' ? args.contact_id : undefined;
  if ((saisi === undefined) === (contactId === undefined)) throw new RefusOutil('désignez la personne par phone OU par contact_id, pas les deux', 'invalid_args');
  // Ramené au format de la fiche, comme `get_contact` : la recherche de la fiche (STOP, bloquée) se fait sur le numéro exact.
  const phone = saisi === undefined ? undefined : e164DepuisSaisie(saisi);
  if (phone === null) throw new RefusOutil('numéro illisible : donnez-le au format international (+33612345678)', 'invalid_args');
  const values = Array.isArray(args.values) ? args.values : [];
  if (values.some((v) => typeof v !== 'string' || v === '')) throw new RefusOutil('values : une chaîne non vide par variable', 'invalid_args');
  if (values.some((v) => !VALEUR_ACCEPTEE.test(v as string))) {
    throw new RefusOutil('values : ni retour à la ligne, ni tabulation, ni plus de quatre espaces de suite (Meta refuserait le message)', 'invalid_args');
  }
  const document = documentDonne(args, cible.type === 'modele');
  await plafondCouteux(deps, tenantId);
  const destinataire: PersonneDEnvoi = phone !== undefined ? { telephone: phone } : { contact: contactId as string };
  const commun = { valeurs: values as string[], declarePar: qui.userId, ...destinataire };
  const demande: DemandeAction = cible.type === 'modele'
    ? { ...cible, ...commun, ...(document === null ? {} : { document }) }
    : { ...cible, ...commun };
  const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, qui, [demande]));
  return {
    recapitulatif: oui.recapitulatif,
    go_live: boutonDuOui(oui),
    a_savoir: 'Rien n’est parti. Montre le récapitulatif à la personne, puis le lien : un administrateur clique « '
      + `${oui.libelle} » dans la console, et le message part à ce clic, une seule fois. Après le clic, get_go_live avec `
      + 'go_live_id rend send_id (resultat.envoi de l’action).',
  };
}

/**
 * Le champ de fiche qui porte l'adresse du PDF de chaque contact (`document_from_field`), jugé avant tout appel à Meta : le
 * modèle a un en-tête Document, et le champ existe dans l'espace, de type lien, ou c'est celui que HubSpot remplit. `null` :
 * aucun demandé. L'écran Modèles propose tous les champs ; ici, un champ d'un autre type est une erreur de l'assistant.
 */
async function champDuDocument(deps: DepsMcp, tenantId: string, demande: unknown, modele: ModeleMeta): Promise<string | null> {
  if (demande === undefined || demande === null) return null;
  if (!modele.components.some((c) => c.type === 'HEADER' && c.format === 'DOCUMENT')) {
    throw new RefusOutil('document_from_field : seulement sur un modèle à en-tête DOCUMENT', 'invalid_args');
  }
  const champ = (await deps.champs.list(tenantId)).find((c) => c.key === demande);
  if (champ === undefined || (champ.type !== 'url' && champ.key !== CHAMP_DOCUMENT)) {
    throw new RefusOutil('document_from_field : la clé d’un champ de type lien de cet espace (list_fields ; create_field, type url)', 'invalid_args');
  }
  return champ.key;
}

/**
 * Le PDF propre à la personne, lu sur `document_url` et `document_filename` par la forme de `recipients[0].document`
 * (`schemaDocument`) : une adresse `https` sans espace, et un nom de 100 caractères au plus. `null` : aucun document. Un
 * nom sans adresse, ou un document pour un scénario (qui lit le sien sur la fiche), est refusé, jamais ignoré.
 */
function documentDonne(args: Record<string, unknown>, modele: boolean): { url: string; nom?: string } | null {
  const url = args.document_url;
  const nom = args.document_filename;
  if (url === undefined || url === null) {
    if (nom !== undefined && nom !== null) throw new RefusOutil('document_filename : seulement avec document_url', 'invalid_args');
    return null;
  }
  if (!modele) throw new RefusOutil('document_url : seulement pour un modèle à en-tête Document', 'invalid_args');
  const lu = schemaDocument.safeParse({ url, ...(nom === undefined || nom === null ? {} : { filename: nom }) });
  if (!lu.success) {
    const champ = lu.error.issues[0]?.path[0] === 'filename' ? 'document_filename' : 'document_url';
    throw new RefusOutil(`${champ} : ${messageDeForme(lu.error).replace(/^(url|filename) : /, '')}`, 'invalid_args');
  }
  return { url: lu.data.url, ...(lu.data.filename !== undefined ? { nom: lu.data.filename } : {}) };
}

const NOM = { type: 'string' as const, minLength: 1, maxLength: BORNES_MODELE.nom, pattern: '^[a-z0-9_]+$', description: 'The template name (lowercase letters, digits and _).' };
const lecture = (title: string): AnnotationsMcp => ({ title, readOnlyHint: true, openWorldHint: false });

/*
 * 🔴 LE FORMAT DE META, ANNONCÉ (décision de Julien du 2026-12-02, CSM, B10, livraison 9a). `create_template` et
 * `update_template` disent au modèle la forme du corps qu'ils prennent (`schemaModeleMeta`, celui de `POST /v1/templates`),
 * chaque borne et chaque valeur permise comprises, composant par composant (`oneOf`, chaque forme nommée par son `type`).
 * Écrit ici avec les bornes de `BORNES_MODELE`, il est tenu au schéma Zod par `tests/mcp-modeles-format.test.ts`, qui met
 * les deux à plat comme la parité des champs (`z.toJSONSchema`) : une borne, un type ou une valeur que Zod applique sans
 * qu'il les annonce rend la suite rouge. Ce que Zod juge par une règle s'annonce par ce qu'elle permet quand cela s'écrit
 * (la liste des langues, `https://`, les bornes des durées), sinon en mots (les variables contiguës, deux boutons lien, la
 * durée selon la catégorie). Le contenu soumis à Meta ne change pas : seul le schéma annoncé s'enrichit.
 */
const texteAnnonce = (max: number, description: string): ProprieteEntree => ({ type: 'string', minLength: 1, maxLength: max, description });
/** Le `type` d'un composant ou d'un bouton, qui nomme sa forme. */
const forme = (type: string, description: string): ProprieteEntree => ({ type: 'string', enum: [type], description });
/**
 * Une adresse `https://` : le fichier d'un en-tête, que notre serveur télécharge, ou le lien d'un bouton, que nous traçons.
 * Sans `format: 'uri'` (relecture de la 9a) : un validateur strict y refuse un champ de la fiche (`{ville}`) ou un accent,
 * que Zod accepte, et un modèle qui « corrigerait » en `%7Bville%7D` casserait le champ (`analyserChampsUrl`).
 */
const ADRESSE_HTTPS: Omit<ProprieteEntree, 'description'> = {
  type: 'string', minLength: 1, maxLength: BORNES_MODELE.url, pattern: '^https://',
};

/** L'en-tête ; `media` faux pour une correction, qui ne pose qu'un en-tête texte (son refus `unsupported`, ci-dessous). */
function enTeteAnnonce(media: boolean): Omit<ProprieteEntree, 'description'> {
  return {
    type: 'object',
    properties: {
      type: forme('HEADER', 'HEADER, at most once.'),
      format: media
        ? { type: 'string', enum: ['TEXT', 'IMAGE', 'VIDEO', 'DOCUMENT'], description: 'TEXT, or IMAGE, VIDEO or DOCUMENT given by the address of the file.' }
        : { type: 'string', enum: ['TEXT'], description: 'TEXT only: an edit sets no image, video or document header (create a new template instead).' },
      text: texteAnnonce(BORNES_MODELE.enTete, 'Format TEXT only: a fixed title, without variable.'),
      ...(media ? {
        example: {
          type: 'object',
          description: 'Formats IMAGE, VIDEO and DOCUMENT only.',
          properties: {
            header_url: {
              type: 'array', minItems: 1, maxItems: 1, items: ADRESSE_HTTPS,
              description: 'The address of the file, without redirect: a JPEG or PNG image of 5 MB, an MP4 video or a PDF '
                + 'document of 16 MB. The server downloads it and uploads it to Meta.',
            },
          },
          required: ['header_url'],
          additionalProperties: false,
        },
      } : {}),
    },
    // Un en-tête texte exige son texte : celui d'une correction, le seul qu'elle pose, le dit.
    required: media ? ['type', 'format'] : ['type', 'format', 'text'],
    additionalProperties: false,
  };
}

const CORPS_ANNONCE: Omit<ProprieteEntree, 'description'> = {
  type: 'object',
  properties: {
    type: forme('BODY', 'BODY, required, once.'),
    text: texteAnnonce(BORNES_MODELE.corps, 'The message. Variables {{1}}, {{2}}... contiguous from {{1}}; a named variable ({{first_name}}) is refused.'),
    example: {
      type: 'object',
      description: 'Required when the text has variables.',
      properties: {
        body_text: {
          type: 'array', minItems: 1, maxItems: 1,
          items: { type: 'array', items: { type: 'string', minLength: 1, maxLength: BORNES_MODELE.exemple } },
          description: '[[one sample value per variable, in order, never blank]].',
        },
      },
      required: ['body_text'],
      additionalProperties: false,
    },
  },
  required: ['type', 'text'],
  additionalProperties: false,
};

const PIED_ANNONCE: Omit<ProprieteEntree, 'description'> = {
  type: 'object',
  properties: {
    type: forme('FOOTER', 'FOOTER, at most once.'),
    text: texteAnnonce(BORNES_MODELE.pied, 'A short text, without variable.'),
  },
  required: ['type', 'text'],
  additionalProperties: false,
};

const BOUTONS_ANNONCES: Omit<ProprieteEntree, 'description'> = {
  type: 'object',
  properties: {
    type: forme('BUTTONS', 'BUTTONS, at most once.'),
    buttons: {
      type: 'array', minItems: 1, maxItems: BORNES_MODELE.boutons,
      items: {
        type: 'object',
        oneOf: [
          {
            type: 'object',
            properties: { type: forme('QUICK_REPLY', 'A quick reply.'), text: texteAnnonce(BORNES_MODELE.texteBouton, 'The button text.') },
            required: ['type', 'text'],
            additionalProperties: false,
          },
          {
            type: 'object',
            properties: {
              type: forme('URL', 'A link.'),
              text: texteAnnonce(BORNES_MODELE.texteBouton, 'The button text.'),
              url: {
                ...ADRESSE_HTTPS,
                description: 'Without {{1}}: its clicks are tracked. A contact field {key} of the workspace is allowed (list_fields).',
              },
            },
            required: ['type', 'text', 'url'],
            additionalProperties: false,
          },
        ],
      },
      description: `QUICK_REPLY or URL buttons, ${BORNES_MODELE.boutonsLien} URL buttons at most.`,
    },
  },
  required: ['type', 'buttons'],
  additionalProperties: false,
};

/** La durée de validité : la règle de la console (`dureeValide`), ses bornes toutes catégories confondues annoncées. */
const DUREE_REGLES = `UTILITY: 30 to 43200 (12 hours), or -1 for 30 days, the default. MARKETING: 43200 (12 hours) to ${BORNES_DUREE.max} `
  + '(30 days, the default), applied by Meta only to the messages sent through its Marketing Messages API.';

/** Le corps de Meta, tel que `create_template` (`correction` faux) et `update_template` (vrai) le prennent. */
function modeleAnnonce(correction: boolean): ProprieteEntree {
  return {
    type: 'object',
    description: correction
      ? 'Meta\'s body, as for create_template, for example { "name": "order_ready", "language": "en", "category": "UTILITY", '
        + '"components": [{ "type": "BODY", "text": "Hello {{1}}, your order is ready.", "example": { "body_text": [["Marie"]] } }] }. '
        + 'An unknown field is refused.'
      : 'Meta\'s body, for example { "name": "order_ready", "language": "en", "category": "UTILITY", "components": [{ "type": '
        + '"BODY", "text": "Hello {{1}}, your order is ready.", "example": { "body_text": [["Marie"]] } }] }. An unknown field is refused.',
    properties: {
      name: {
        type: 'string', minLength: 1, maxLength: BORNES_MODELE.nom, pattern: MOTIF_NOM_MODELE.source,
        description: correction ? 'The name of the template to edit.' : 'The template name: lowercase letters, digits and _.',
      },
      language: {
        type: 'string', enum: META_TEMPLATE_LANGUAGES.map((l) => l.code),
        description: correction ? 'The language to edit.' : 'The template language, from the WhatsApp list.',
      },
      category: { type: 'string', enum: ['UTILITY', 'MARKETING'], description: 'UTILITY or MARKETING; Meta may reclassify it at its review.' },
      parameter_format: { type: 'string', enum: ['POSITIONAL'], description: 'Optional, POSITIONAL only: variables {{1}}, {{2}}...' },
      components: {
        type: 'array', minItems: 1, maxItems: 4,
        items: { type: 'object', oneOf: [enTeteAnnonce(!correction), CORPS_ANNONCE, PIED_ANNONCE, BOUTONS_ANNONCES] },
        description: 'Each type at most once, BODY required.',
      },
      message_send_ttl_seconds: {
        type: ['integer', 'null'], minimum: BORNES_DUREE.min, maximum: BORNES_DUREE.max,
        // Une correction sans durée n'en envoie aucune, et Meta garde celle du modèle : MESURÉ à l'essai réel 327
        // (2026-12-03, la SANDBOX : un modèle utility à une heure, corrigé sans durée, relu « 1 heure » pendant la
        // validation comme après). La relecture de la 9a avait retiré l'affirmation tant qu'elle n'était pas mesurée ;
        // elle revient datée, et bornée à ce qui a été mesuré, un modèle UTILITY (B10, livraison 9g et sa relecture). Le
        // changement de catégorie, lui, n'est pas mesuré : sa consigne reste.
        description: `The validity period in seconds: past it, WhatsApp abandons a message it could not deliver. ${DUREE_REGLES} `
          + (correction
            ? 'Omitted or null: no period is sent with the edit, and Meta keeps the template\'s (measured on 2026-12-03 on '
              + `a UTILITY template). To set the default, send it (-1 for UTILITY, ${BORNES_DUREE.max} for MARKETING); a `
              + 'category change sends no period by itself, so give the one of the new category (its default clears the old one).'
            : 'Omitted or null: none is sent, and Meta applies its default.'),
      },
    },
    required: ['name', 'language', 'category', 'components'],
    additionalProperties: false,
  };
}

/** Ce que `create_template` et `update_template` annoncent de leur `template` (tenus au schéma Zod par leur test). */
const MODELE_ANNONCE = modeleAnnonce(false);
const CORRECTION_ANNONCEE = modeleAnnonce(true);

/** Un refus de l'écran Modèles, avec les campagnes actives nommées : la personne sait quoi arrêter d'abord. */
function phraseDuRefus(r: RefusGestionModele): string {
  const campagnes = r.campaigns?.map((c) => `« ${c.name} »`).join(', ');
  return campagnes ? `${r.error} : ${campagnes}` : r.error;
}

/**
 * Une erreur de Meta connue devient un refus lisible (`refusDeMeta`, le classement de l'API), une panne remonte. La route
 * de la console laisse ces erreurs en 500 ; un modèle ne doit pas faire croire à une panne là où Meta a dit pourquoi.
 */
async function ouRefusDeMeta<T>(appel: () => Promise<T>): Promise<T> {
  try {
    return await appel();
  } catch (err) {
    const r = refusDeMeta(err);
    if (r === null) throw err;
    throw refusDuCoeur(r);
  }
}

export const OUTILS_MODELES: OutilMcp[] = [
  {
    ...ficheOutilMcp('list_templates'),
    fonction: null,
    description:
      'The workspace\'s WhatsApp templates, each with its language, its category (utility, marketing...) and its '
      + 'status at Meta (approved, pending, rejected, paused...). Only an approved template can be sent. The reason for '
      + 'a rejection: get_template_status.',
    annotations: lecture('List templates'),
    entree: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 500, description: 'Number of templates (1 to 500, default 100).' },
      },
    },
    async executer(deps: DepsMcp, tenantId, args) {
      const limit = entierBorne(args, 'limit', 100, 1, 500);
      const [tous, prix] = await Promise.all([deps.modeles.lister(tenantId), prixMeta(deps, tenantId)]);
      return {
        templates: tous.slice(0, limit).map((t) => ({
          name: t.name, language: t.language, category: t.category.toLowerCase(), status: t.status.toLowerCase(),
        })),
        tronque: tous.length > limit,
        // Ce que Meta facture par message livré en France, par catégorie, d'après sa grille en vigueur (plan 2026-11-06).
        prix_meta: prix,
      };
    },
  },
  {
    ...ficheOutilMcp('get_template_status'),
    fonction: null,
    description:
      'A template\'s status at Meta, language by language (approved, pending, rejected...), with the reason for a '
      + 'rejection (rejectedReason, null without a reason). It follows up create_template: Meta\'s review takes from a '
      + 'few minutes to a few hours. Each language also gives paramHints, what fills each variable of the template when a '
      + 'campaign or a scenario sends it, as the console Templates page sets it: { position, source }, the source being a '
      + 'contact field ({ type: "field", key }), a contact attribute ({ type: "attribute", key: "name", "phone"... }), the '
      + 'current date ({ type: "now" }) or a fixed text ({ type: "literal", value }); empty when nothing is set. Position 0 '
      + 'is not a variable: it is the document of a Document header, taken from a contact field ({ type: "field" }, sent by a '
      + 'scenario), or given at each send ({ type: "variable", key: "document" }). per_recipient_document says whether the '
      + 'language has one: true, its sample file is never sent, and each send needs the PDF of its recipient '
      + '(send_template_to_contact with document_url, or a scenario for a contact field); '
      + 'set_template_per_recipient_document sets or removes it. And each language gives '
      + 'message_send_ttl_seconds, its validity period in seconds as create_template and update_template take it, read '
      + 'from Meta\'s template list, the one of list_templates, as the console Templates editor shows it: without a period '
      + `at Meta, the default of the category, ${DUREE_PAR_DEFAUT.UTILITY} (30 days) for UTILITY or `
      + `${DUREE_PAR_DEFAUT.MARKETING} (30 days) for MARKETING. message_send_ttl_default says whether it is that default. `
      + 'For another category: the period Meta gives, or null without one (message_send_ttl_default true). Both are null '
      + 'when that list is behind what Meta has just returned for the language (missing from it, or another status or '
      + `category; the next call reads it again), or does not answer within ${ATTENTE_DUREE_MS / 1000} seconds. `
      + 'And each language gives contenu, what the template says, read from that same list: corps (the body, with its '
      + '{{1}}, {{2}}... in order), entete (its format, TEXT, IMAGE, VIDEO or DOCUMENT, with texte for a TEXT header; null '
      + 'without a header), pied (the footer, or null) and boutons (each { type QUICK_REPLY, URL or FLOW, texte, url for a '
      + 'URL button }, in Meta\'s order; boutons_non_relus true when a phone, copy-code, call or catalog button is shown '
      + 'there as a quick reply; carrousel true for a carousel). contenu is null when the period is, for the same reasons. '
      + 'A template\'s text is read here, as Meta keeps it, without copying it from the console.',
    annotations: lecture('Read a template status'),
    entree: {
      type: 'object',
      properties: {
        name: NOM,
        language: { type: 'string', minLength: 2, maxLength: 20, description: 'A single language (fr, en_US...). Absent: all.' },
      },
      required: ['name'],
      additionalProperties: false,
    },
    async executer(deps: DepsMcp, tenantId, args) {
      const name = typeof args.name === 'string' ? args.name : '';
      const language = typeof args.language === 'string' ? args.language : undefined;
      const r = await statutsDuModele(deps.modeles, tenantId, name, language);
      if ('refus' in r) throw refusDuCoeur(r.refus);
      // Le rattachement des variables (B10, livraison 7e-2) : la MÊME lecture que l'écran Modèles (`GET .../param-hints`).
      const indices = deps.modeles.modeles.indices;
      // La durée de validité (B10, livraison 9g) : la liste de `list_templates`, lue une fois pour toutes les langues, EN
      // MÊME TEMPS que leurs sources, et attendue au plus `ATTENTE_DUREE_MS` (relecture de la 9g).
      const [liste, avecSources] = await Promise.all([
        listePourLaDuree(deps, tenantId),
        Promise.all(r.languages.map(async (l) => ({ ...l, paramHints: await indices.get(tenantId, r.name, l.language) }))),
      ]);
      let enRetard = false;
      const languages = avecSources.map((l) => {
        const resume = liste?.find((t) => t.name === r.name && t.language === l.language);
        const retard = liste !== null && listeEnRetard(resume, l);
        if (retard) enRetard = true;
        const inconnue = resume === undefined || retard;
        return {
          ...l, per_recipient_document: enteteParDestinataire(l.paramHints),
          ...(inconnue ? DUREE_INCONNUE : dureeRelue(resume)), contenu: inconnue ? null : contenuRelu(resume),
        };
      });
      // La liste dit autre chose que Meta à l'instant : elle s'oublie, et le prochain lecteur la relit (relecture de la 9g).
      if (enRetard) await oublierLaListe(deps, tenantId);
      return { ...r, languages };
    },
  },
  {
    ...ficheOutilMcp('create_template'),
    fonction: null,
    description:
      'Creates a WhatsApp template and submits it to Meta\'s review, in META\'S FORMAT, whose schema gives every field and '
      + 'bound: { name (lowercase letters, digits and _, 512 at most), language (fr, en_US...), category (UTILITY or '
      + 'MARKETING), components, message_send_ttl_seconds (optional) }. Each component at most once. HEADER: format TEXT '
      + 'with text (60 characters, no variable), or IMAGE, VIDEO, DOCUMENT with example.header_url: ["https://..."] (2,000 '
      + 'characters, no redirect; JPEG or PNG image of 5 MB, MP4 video or PDF document of 16 MB; the file is downloaded and '
      + 'uploaded to Meta; the address of a file of the media library, list_media, works too). BODY required (1,024 characters; variables {{1}}, {{2}}... contiguous, with example.body_text: '
      + '[[one value per variable, 200 characters]]). FOOTER (60 characters, no variable). BUTTONS (10 at most, text of 25 '
      + 'characters): QUICK_REPLY, or URL (2 at most, https address without {{1}}, tracked by us). message_send_ttl_seconds: '
      + 'how long WhatsApp keeps trying to deliver a message of this template, by category (UTILITY: 30 to 43200 seconds, '
      + 'or -1 for 30 days; MARKETING: 43200 to 2592000); omitted, Meta\'s default, 30 days. per_recipient_document (DOCUMENT '
      + 'header only, outside template): true marks the template "one document per recipient", for a quote, a booking '
      + 'form or an invoice of its own to each person: its sample file is then never sent, and each send needs the PDF of '
      + 'its recipient (send_template_to_contact with document_url, or POST /v1/sends). document_from_field (DOCUMENT header '
      + 'only, outside template): the same mark, for a template a SCENARIO sends: the key of the contact field that holds the '
      + 'address of each contact\'s PDF. Returns the initial status (often '
      + 'pending), which get_template_status follows up, and per_recipient_document and document_from_field as recorded. '
      + 'Counts toward the workspace\'s heavy operations.',
    // Monde ouvert : le modèle part chez Meta et y reste (le supprimer est un autre geste, depuis la console).
    // Destructrice pour la règle du répertoire de Claude (voir `AnnotationsMcp`).
    annotations: { title: 'Create a template', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    // Le format de Meta, annoncé (B10, livraison 9a) : `MODELE_ANNONCE`, tenu au schéma Zod qui le juge.
    entree: {
      type: 'object',
      properties: {
        template: MODELE_ANNONCE,
        // NOTRE marque (lot C du plan du 2026-12-18), hors de `template` : elle ne part jamais chez Meta.
        per_recipient_document: {
          type: 'boolean',
          description: 'DOCUMENT header only. true: each send of this template carries the PDF of its recipient, and the '
            + 'sample file given in example.header_url is never sent. Not sent to Meta. Omitted: false.',
        },
        document_from_field: {
          type: 'string', minLength: 1, maxLength: 100, pattern: '^[A-Za-z0-9_.-]+$',
          description: 'DOCUMENT header only: the key of a contact field of type url (create_field), whose value is the https '
            + 'address of the PDF of this contact: a file of the media library, or a public address that lasts and does not '
            + `redirect. A scenario that sends this template copies it at each send, ${PLAFOND_DOCUMENT_API / (1024 * 1024)} MB at most; a contact whose field is empty `
            + 'is sent nothing, and the error log says so. send_template_to_contact with document_url sends it too; the Inbox '
            + 'and a campaign refuse it.',
        },
      },
      required: ['template'],
      additionalProperties: false,
    },
    ecran: () => LISTES.modeles,
    async executer(deps: DepsMcp, tenantId, args, personne) {
      const lu = schemaModeleMeta.safeParse(args.template);
      if (!lu.success) throw new RefusOutil(`modèle invalide : ${messageDeForme(lu.error)}`, 'invalid_args');
      const marque = args.per_recipient_document ?? false;
      if (typeof marque !== 'boolean') throw new RefusOutil('per_recipient_document : true ou false', 'invalid_args');
      // La règle de `POST /v1/templates` (`schemaCreationModeleV1`) : la marque n'a de sens que sur un en-tête Document.
      if (marque && !lu.data.components.some((c) => c.type === 'HEADER' && c.format === 'DOCUMENT')) {
        throw new RefusOutil('per_recipient_document : seulement sur un modèle à en-tête DOCUMENT', 'invalid_args');
      }
      const champ = await champDuDocument(deps, tenantId, args.document_from_field, lu.data);
      const c = await deps.couteux.consommer(tenantId);
      if (!c.accepte) throw refusDuPlafond(c.attenteMs);
      const source = champ !== null ? { type: 'field' as const, key: champ } : marque ? SOURCE_DOCUMENT_API : null;
      const r = await creerModeleDepuisMeta(deps.modeles, tenantId, lu.data, source);
      if ('refus' in r) throw refusDuCoeur(r.refus);
      await oublierLaListe(deps, tenantId);
      journaliser('info', 'mcp_modele_cree', { tenantId, userId: personne?.userId ?? null, nom: r.modele.name, langue: r.modele.language });
      // Le prix de SA catégorie, celle qui a été demandée : Meta peut la changer à sa revue, et le prix suit (list_templates).
      const prix = await prixMeta(deps, tenantId);
      const categorie = categorieDePrix(lu.data.category);
      const parMessage = prix && categorie ? prix.par_message_livre[categorie] : undefined;
      return {
        ...r.modele,
        // `null` alors qu'il était demandé : le modèle est chez Meta, sa source n'a pas pu s'écrire.
        ...(champ !== null ? { document_from_field: r.modele.perRecipientDocument ? champ : null } : {}),
        prix_meta: prix && categorie && parMessage !== undefined
          ? { categorie, par_message_livre: parMessage, marche: prix.marche, grille_du: prix.grille_du, devise: prix.devise, hors_taxes: true }
          : null,
      };
    },
  },
  {
    ...ficheOutilMcp('send_template_to_contact'),
    fonction: null,
    description:
      'Prepares sending an APPROVED WhatsApp template to ONE person, even outside the 24-hour window, and returns its '
      + 'summary (recapitulatif) and go_live, the button of its yes: the link of the console page where an administrator '
      + 'of the workspace clicks its send button. NOTHING IS SENT BEFORE THAT CLICK, which the person gives, never you: show '
      + 'the summary, then give the link. The click sends once, through the same path as POST /v1/sends: STOP, number '
      + 'unlinked or suspended, the plan\'s monthly templates. A template that is not approved, or a missing variable, is '
      + 'refused here, before the button. The click declares, on the user\'s behalf and under their responsibility, that '
      + 'the person agreed to receive their messages: the record becomes opted in (marketing included), with who declared '
      + 'it; consent is not a parameter. A person who sent STOP is refused. The person is designated by phone (with the '
      + 'country code: +33612345678) or contact_id; an unknown number creates its contact record at the click. values: one '
      + 'value per variable {{1}}, {{2}}... of the body, in order. A DOCUMENT header sends the template\'s own file, unless '
      + 'document_url gives the PDF of this person (a quote, a booking form, an invoice), sent in its place under '
      + 'document_filename: REQUIRED when the template is marked per_recipient_document (get_template_status), refused on a '
      + `template without a Document header. The PDF (an https address, final, without redirect, ${PLAFOND_DOCUMENT_API / (1024 * 1024)} MB at most) is `
      + 'downloaded NOW, while preparing, so a short-lived signed address is fine: only its copy waits for the click, and '
      + 'the summary names it. After the click, get_go_live with go_live_id returns '
      + 'send_id. It does not take a conversation escalated to the team out of "To handle": once the person has answered, '
      + `control_conversation (hand_back) does. ${LOURDE}`,
    // Rien ne part avant le clic d'un admin ; chaque appel prépare un nouveau oui : pas idempotente, rien chez un tiers.
    // Destructrice pour la règle du répertoire de Claude (une écriture du scope `mcp:write`, voir `AnnotationsMcp`).
    annotations: ecriture('Send a template to a contact', false, false),
    entree: {
      type: 'object',
      properties: {
        name: NOM,
        language: { type: 'string', minLength: 2, maxLength: 20, description: 'The template language (fr, en_US...).' },
        phone: { type: 'string', pattern: '^\\+[1-9][0-9]{7,14}$', description: 'The number with the country code. Or contact_id.' },
        contact_id: { type: 'string', format: 'uuid', minLength: 36, maxLength: 36, description: 'The id of a contact record. Or phone.' },
        values: {
          type: 'array', maxItems: 50,
          items: { type: 'string', minLength: 1, maxLength: 1024, pattern: VALEUR_ACCEPTEE.source },
          description: 'One value per body variable, in order ({{1}} then {{2}}...), without line breaks, tabs or more '
            + 'than four spaces in a row (Meta refuses them). Empty if the body has none.',
        },
        // Le PDF propre à la personne (lot C du plan du 2026-12-18) : la forme de `recipients[0].document` (`schemaDocument`).
        document_url: {
          type: 'string', minLength: 9, maxLength: ADRESSE_DOCUMENT_API_MAX, pattern: '^https://\\S+$',
          description: 'DOCUMENT header only: the https address of this person\'s PDF, final (no redirect is followed), or that of '
            + 'a PDF of the media library (list_media), '
            + `${PLAFOND_DOCUMENT_API / (1024 * 1024)} MB at most, downloaded while preparing. Required when the template is marked per_recipient_document.`,
        },
        document_filename: {
          type: 'string', minLength: 1, maxLength: NOM_DOCUMENT_API_MAX,
          description: 'With document_url only: the name the person sees (".pdf" is added). Omitted: the last segment of the address.',
        },
      },
      required: ['name', 'language'],
      additionalProperties: false,
    },
    ecran: () => LISTES.inbox,
    async executer(deps: DepsMcp, tenantId, args, personne) {
      const modele = typeof args.name === 'string' ? args.name : '';
      const langue = typeof args.language === 'string' ? args.language : '';
      if (!estNomDeModele(modele) || langue.length < 2 || langue.length > 20) throw new RefusOutil('name et language : le nom et la langue d’un modèle (list_templates)', 'invalid_args');
      return preparerEnvoiIndividuel(deps, tenantId, args, personne, { type: 'modele', modele, langue });
    },
  },
  /*
   * La marche arrière (plan du 2026-10-22, tâche 3) : corriger un modèle refusé sous le même nom, et supprimer un modèle,
   * par l'édition et la suppression de l'écran Modèles (`modifierUnModele`, `supprimerUnModele`). Une garde de plus pour
   * la correction : ce que son format perdrait (`ceQueCeFormatPerdrait`, lots 3 et 4). La Free n'a plus cet écran. Les règles de Meta citées sont celles de sa page « Template management » (lue le 2026-10-22).
   */
  {
    ...ficheOutilMcp('update_template'),
    fonction: null,
    description:
      'Edits ONE language of a template already submitted, in META\'S FORMAT, the same as create_template: name and '
      + 'language designate it, and the components REPLACE the current ones (send them all). Only a template made of a '
      + 'BODY, with BUTTONS, a FOOTER or a TEXT HEADER, can be edited; an image, video or document header can be neither '
      + 'added nor kept: create a new template instead. A template with a Flow button, or with a link button that takes a '
      + 'variable ({{1}}, filled by a scenario or Shopify), is refused too: this format cannot send that button back, and '
      + 'the edit would remove or change it. Meta\'s rules: an APPROVED template can be edited '
      + 'once in 24 hours and 10 times in 30 days, and its category cannot change; a REJECTED or PAUSED one without limit. The '
      + 'template goes back to review (pending), which get_template_status follows. Refused while an active campaign uses '
      + 'it. message_send_ttl_seconds follows the rules of create_template; omitted, no period is sent with the edit, and '
      + 'Meta keeps the template\'s (measured on 2026-12-03 on a UTILITY template), which get_template_status reads; '
      + 'setting the default means sending it (-1 for UTILITY, 2592000 for MARKETING). A category change (a REJECTED or '
      + 'PAUSED template) sends no period by itself: give the one of the new category, its default to clear the old one. '
      + LOURDE,
    // Monde ouvert : le modèle repart chez Meta. Pas idempotente : chaque édition d'un modèle approuvé use une des dix du
    // mois. Destructrice pour la règle du répertoire de Claude (voir `AnnotationsMcp`).
    annotations: { title: 'Edit a template', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    // Le format de Meta, annoncé (B10, livraison 9a) : celui de create_template, un en-tête texte seulement.
    entree: {
      type: 'object',
      properties: { template: CORRECTION_ANNONCEE },
      required: ['template'],
      additionalProperties: false,
    },
    ecran: () => LISTES.modeles,
    async executer(deps: DepsMcp, tenantId, args, personne) {
      const lu = schemaModeleMeta.safeParse(args.template);
      if (!lu.success) throw new RefusOutil(`modèle invalide : ${messageDeForme(lu.error)}`, 'invalid_args');
      const { input, enteteMedia } = versModeleConsole(lu.data);
      // L'écran ne refait pas un en-tête média (il faudrait le redéposer) : le garder ou l'ajouter le perdrait en silence.
      if (enteteMedia) {
        throw new RefusOutil('un en-tête image, vidéo ou document ne se met pas par une correction : créez un nouveau modèle (create_template)', 'unsupported');
      }
      await plafondCouteux(deps, tenantId);
      const { name, language, ...champs } = input;
      // Un code de nos liens tracés, confirmé ou non : une confirmation ou une restauration ratée laisse la ligne non
      // confirmée, et le lien reste le nôtre. Son espace le dit (`getByCode`, la lecture de la redirection publique).
      // Une panne de la base est un refus lisible, jamais un « lien à variable » qui serait faux.
      const notreCode = async (code: string): Promise<boolean> => {
        try {
          return (await deps.modeles.modeles.tracking.liens.getByCode(code))?.tenantId === tenantId;
        } catch (err) {
          journaliser('error', 'mcp_modele_lien_illisible', { tenantId, nom: name, erreur: err instanceof Error ? err.message : String(err) });
          throw new RefusOutil('les liens tracés de ce modèle n’ont pas pu être relus : réessayez dans un instant', 'unavailable');
        }
      };
      await ouRefusDeMeta(async () => {
        const issue = await modifierUnModele(deps.modeles.modeles, tenantId, name, language, champs, undefined,
          (existant) => ceQueCeFormatPerdrait(existant, notreCode));
        if ('refus' in issue) throw new RefusOutil(phraseDuRefus(issue.refus), familleDuRefus(issue.refus.statut));
      });
      await oublierLaListe(deps, tenantId);
      journaliser('info', 'mcp_modele_modifie', { tenantId, userId: personne?.userId ?? null, nom: name, langue: language });
      return { name, language, status: 'pending' };
    },
  },
  /*
   * LA MARQUE « UN DOCUMENT PAR DESTINATAIRE » D'UN MODÈLE EXISTANT (lot C du plan du 2026-12-18) : la MÊME fonction que
   * `PATCH /v1/templates/{name}` (`marquerModele`). Un outil à part : `update_template` renvoie le modèle chez Meta, qui le
   * revalide, et refuse justement un en-tête Document ; la marque, elle, ne part pas chez Meta. Directe, comme la route :
   * posée, elle ne fait que REFUSER (le fichier d'exemple ne part plus) ; retirée, le fichier du modèle repart, ce que la
   * description dit.
   */
  {
    ...ficheOutilMcp('set_template_per_recipient_document'),
    fonction: null,
    description:
      'Sets or removes, on ONE language of an existing template with a DOCUMENT header, the mark "one document per '
      + 'recipient": true, its sample file (a sample quote or booking form) is never sent again by any path, and each send '
      + 'needs the PDF of its recipient (send_template_to_contact with document_url, or POST /v1/sends); the Inbox, a '
      + 'campaign or a scenario refuse it. false: the template\'s own file is sent again, to everyone. Nothing is sent to '
      + 'Meta and the template is not reviewed again; it is read at Meta, whatever its status. Refused on a template '
      + 'without a Document header (removing it is always allowed), and on a template whose document comes from a contact '
      + 'field, chosen in the console Templates page (that one is already per recipient, sent by a scenario). '
      + 'get_template_status says per_recipient_document. ' + LOURDE,
    // Rien chez un tiers ; poser deux fois la même marque ne change rien. Destructrice pour la règle du répertoire de Claude.
    annotations: ecriture('Mark a template one document per recipient', true, false),
    entree: {
      type: 'object',
      properties: {
        name: NOM,
        language: { type: 'string', enum: META_TEMPLATE_LANGUAGES.map((l) => l.code), description: 'The language to mark (fr, en_US...).' },
        per_recipient_document: { type: 'boolean', description: 'true: one document per recipient. false: the template\'s own file again.' },
      },
      required: ['name', 'language', 'per_recipient_document'],
      additionalProperties: false,
    },
    ecran: () => LISTES.modeles,
    async executer(deps: DepsMcp, tenantId, args, personne) {
      const name = typeof args.name === 'string' ? args.name : '';
      const language = typeof args.language === 'string' ? args.language : '';
      if (!estNomDeModele(name)) throw new RefusOutil('name : un nom de modèle, en lettres minuscules, chiffres et _', 'invalid_args');
      if (!isValidTemplateLanguage(language)) throw new RefusOutil('language : une langue de la liste WhatsApp (fr, en_US, es…)', 'invalid_args');
      if (typeof args.per_recipient_document !== 'boolean') throw new RefusOutil('per_recipient_document : true ou false', 'invalid_args');
      await plafondCouteux(deps, tenantId);
      const r = await marquerModele(deps.modeles, tenantId, name, { language, perRecipientDocument: args.per_recipient_document });
      if ('refus' in r) throw refusDuCoeur(r.refus);
      journaliser('info', 'mcp_modele_marque', { tenantId, userId: personne?.userId ?? null, nom: name, langue: language, marque: r.perRecipientDocument });
      return { name: r.name, language: r.language, per_recipient_document: r.perRecipientDocument };
    },
  },
  {
    ...ficheOutilMcp('delete_template'),
    fonction: null,
    description:
      'Deletes a template, ALL its languages, at Meta and in the workspace. Refused while an active campaign uses it. '
      + 'Before deleting, check that nothing else sends it: a Shopify automation (get_shopify_state) or a published scenario '
      + 'that uses it would then fail without warning. If the template was APPROVED, Meta forbids creating a new one '
      + 'with the same name for 30 days. ' + LOURDE,
    // Monde ouvert : la suppression se fait chez Meta. Supprimer deux fois ne supprime rien de plus.
    annotations: { title: 'Delete a template', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    entree: {
      type: 'object',
      properties: { name: NOM },
      required: ['name'],
      additionalProperties: false,
    },
    ecran: () => LISTES.modeles,
    async executer(deps: DepsMcp, tenantId, args, personne) {
      const name = typeof args.name === 'string' ? args.name : '';
      if (!estNomDeModele(name)) throw new RefusOutil('name : un nom de modèle, en lettres minuscules, chiffres et _', 'invalid_args');
      await plafondCouteux(deps, tenantId);
      await ouRefusDeMeta(async () => {
        const issue = await supprimerUnModele(deps.modeles.modeles, tenantId, name);
        if ('refus' in issue) throw new RefusOutil(phraseDuRefus(issue.refus), familleDuRefus(issue.refus.statut));
        if (!issue.res.success) throw new RefusOutil('Meta n’a pas confirmé la suppression : vérifiez avec get_template_status avant de réessayer', 'unavailable');
      });
      await oublierLaListe(deps, tenantId);
      journaliser('info', 'mcp_modele_supprime', { tenantId, userId: personne?.userId ?? null, nom: name });
      return { supprime: true, name };
    },
  },
];
