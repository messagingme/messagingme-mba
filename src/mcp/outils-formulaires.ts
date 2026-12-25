import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { OutilMcp, ProprieteEntree } from './outils';
import { RefusOutil, valeurOuRefus } from './saisie';
import { ecriture, lecture, personneRequise } from './outils-agent';
import {
  creerFormulaireDepuisSaisie, creerFormulaireEnJson, dupliquerFormulaire, lireJsonDuFormulaire, lireSortiesDuFormulaire,
  modifierBrouillon, modifierFormulaireEnJson, rafraichirFormulaires, supprimerFormulaire, type FlowRouteDeps, type FlowsDep,
} from '../http/flows';
import { FLOW_FIELD_TYPES, MAX_SCREENS } from '../meta/flow-json';
import { FormulaireDistantNonConfirme } from '../flow/lifecycle';
import { ecransLisibles, porteUneImage, refusDeMetaFormulaire } from '../flow/lecture';
import type { FlowRow } from '../flow/store.pg';
import type { Issue } from '../lib/issue';
import { proposer } from '../mise-en-ligne/mise-en-ligne';
import { boutonDuOui } from './outils-mise-en-ligne';
import { LISTES, adresseEcran } from './ecran';
import { BASE_SAVE_FIELDS, PROFILE_NAME_SAVE_KEY } from '../../web/lib/partage/cibles-formulaire';
import { ID_FORMULAIRE } from '../workflow/recette';

/**
 * LES FORMULAIRES WHATSAPP DEPUIS CLAUDE (lot 1 du CSM virtuel, B10, livraison 7c) : les Flows du bloc « Formulaire », par
 * les MÊMES fonctions que l'écran Formulaires (`src/http/flows.ts`). Un brouillon ne touche personne : il se crée, se
 * remplace, se duplique et se supprime directement. 🔴 Seul un formulaire PUBLIÉ part vers un contact, et il ne se modifie
 * plus : la publication passe au oui d'un administrateur, la page montrant ce que le contact remplira et où chaque réponse
 * s'écrit ; le retrait d'un formulaire publié (Meta le déprécie, sans retour) aussi. Une image ne passe pas par la
 * conversation : elle se pose dans la console, et un brouillon qui en porte s'y modifie. Fonction `scenarios`, comme l'écran.
 */
export interface DepsFormulairesMcp extends Omit<FlowRouteDeps, 'flows'> {
  /** Le MÊME dépôt que l'écran Formulaires (`PgFlowStore`, passé entier : ses méthodes lisent `this`). */
  flows: FlowsDep & { scenariosQuiEnvoient(tenantId: string, flowId: string): Promise<string[]> };
}

const FORMULAIRE: ProprieteEntree = {
  type: 'string', pattern: ID_FORMULAIRE.source, minLength: 1, maxLength: 40, description: 'The form id (list_whatsapp_forms).',
};
const FORMULAIRE_INCONNU_ICI = 'formulaire introuvable dans cet espace (list_whatsapp_forms)';
const QUE_PREPARE = 'Nothing changes before an administrator clicks the button of go_live in the console (the person clicks it, '
  + 'never you): show the summary, then give the link. Returns the summary and go_live.';
const IMAGE_EN_CONSOLE = 'une image se pose dans la console (Formulaires) : son fichier ne passe pas par la conversation';

const CONDITION: ProprieteEntree = {
  type: 'object',
  description: 'Shows the element only when a dropdown, radio or opt-in field placed BEFORE it on the same screen has (eq) or '
    + 'does not have (neq) this value: one of its options, or true or false for an opt-in.',
  properties: {
    field: { type: 'string', minLength: 1, description: 'The label of that earlier field.' },
    op: { type: 'string', enum: ['eq', 'neq'], description: 'eq: equals; neq: differs.' },
    value: { type: ['string', 'boolean'], description: 'One of its options, or true or false for an opt-in.' },
  },
  required: ['field', 'op', 'value'],
  additionalProperties: false,
};
const ELEMENT: Omit<ProprieteEntree, 'description'> = {
  type: 'object',
  properties: {
    kind: {
      type: 'string', enum: ['heading', 'subheading', 'body', 'caption', 'field'],
      description: 'A text (heading, subheading, body, caption) or a field the contact fills in. An image is added in the console.',
    },
    text: { type: 'string', minLength: 1, description: 'The text of a heading, subheading, body or caption.' },
    label: { type: 'string', minLength: 1, description: 'The question of a field; its key is derived from it, so two fields cannot share one.' },
    type: {
      type: 'string', enum: [...FLOW_FIELD_TYPES],
      description: 'The field type. dropdown, radio and checkbox need options; optin is a consent checkbox.',
    },
    required: { type: 'boolean', description: 'Whether the contact must fill the field (default false).' },
    options: {
      type: 'array', items: { type: 'string', minLength: 1 }, minItems: 2,
      description: 'The choices of a dropdown, radio or checkbox field: at least two distinct.',
    },
    save_to: {
      type: 'string', minLength: 1,
      description: 'The contact field the answer is saved in: prenom, nom_de_famille, email, or the key of a custom field '
        + '(list_fields). Without it, a field named after the question is created; an opt-in goes to the WhatsApp opt-in of the '
        + 'contact, and an explicit target must be an existing yes/no field. Any ticked opt-in subscribes the contact to '
        + 'marketing messages, whatever its target.',
    },
    visible_if: CONDITION,
  },
  required: ['kind'],
  additionalProperties: false,
};
const ECRANS: ProprieteEntree = {
  type: 'array', minItems: 1, maxItems: MAX_SCREENS,
  description: 'The screens, in order, each with at least one element; at least one field in the whole form. Meta checks the '
    + 'lengths and the rest: its refusal is returned as is.',
  items: {
    type: 'object',
    properties: {
      title: { type: 'string', minLength: 1, maxLength: 30, description: 'The screen title (cut at 30 characters).' },
      cta: { type: 'string', minLength: 1, maxLength: 30, description: 'The label of the screen button (cut at 30 characters).' },
      elements: { type: 'array', minItems: 1, items: ELEMENT, description: 'The elements of the screen, in order.' },
    },
    required: ['elements'],
    additionalProperties: false,
  },
};
const NOM: ProprieteEntree = { type: 'string', minLength: 1, description: 'The form name, unique in the WhatsApp account.' };
/**
 * La longueur d'un Flow JSON passé par la conversation (lot « parité du lot 1 », point 5) : le corps d'un appel MCP plafonne à
 * 1 000 000 d'octets (le `bodyLimit` de l'API), qu'un JSON échappé et accentué atteint bien avant 1 000 000 de caractères ;
 * la console en accepte 4 Mo (`FLOW_JSON_MAX_OCTETS`). Annoncée dans le schéma, appliquée par `flowJsonBorne`.
 */
export const LONGUEUR_MAX_FLOW_JSON_OUTIL = 300_000;
/** Le Flow JSON d'un appel, refusé au-delà de la longueur annoncée, avec la raison et le chemin de la console. */
function flowJsonBorne(v: unknown): unknown {
  if (typeof v === 'string' && v.length > LONGUEUR_MAX_FLOW_JSON_OUTIL) {
    throw new RefusOutil(`flow_json : ${LONGUEUR_MAX_FLOW_JSON_OUTIL} caractères au plus par cet outil (la taille d’un appel) : un formulaire plus grand s’écrit dans la console (Formulaires, éditeur JSON)`, 'invalid_args');
  }
  return v;
}
const FLOW_JSON: ProprieteEntree = {
  type: 'string', minLength: 1, maxLength: LONGUEUR_MAX_FLOW_JSON_OUTIL,
  description: 'Instead of screens: the full Flow JSON of Meta, as text, sent to Meta as is. Use it for what screens cannot '
    + 'express (If, Switch, update_data lists that change with an earlier answer, navigate between screens). It must not call '
    + 'a server (no data_exchange, no data_api_version): there is no endpoint. Images are added in the console. Its answers '
    + 'are saved by the "Form" block of a scenario; an OptIn written here subscribes nobody to marketing. To attach it to '
    + 'a template button, name its first screen FORM. publish_whatsapp_form publishes it at the click of an administrator, its page '
    + 'showing it as read at Meta. ' + LONGUEUR_MAX_FLOW_JSON_OUTIL + ' characters at most here (the size of a call); a bigger one '
    + 'is written in the console. Meta refusals come back with their line.',
};
const CTA: ProprieteEntree = { type: 'string', minLength: 1, maxLength: 30, description: 'The label of the final button (cut at 30 characters; default "Envoyer").' };

const CLES_ECRAN = new Set(['title', 'cta', 'elements']);
const CLES_ELEMENT = new Set(['kind', 'text', 'label', 'type', 'required', 'options', 'save_to', 'visible_if']);
const CLES_CONDITION = new Set(['field', 'op', 'value']);

function idDuFormulaire(args: Record<string, unknown>): string {
  const v = args.form_id;
  if (typeof v !== 'string' || !ID_FORMULAIRE.test(v)) throw new RefusOutil('paramètre « form_id » : un identifiant est attendu (list_whatsapp_forms)', 'invalid_args');
  return v;
}

/** Une clé qu'aucun écran ne lit : refusée, jamais ignorée (la route l'ignorerait en silence). */
function cleInconnue(o: object, permises: ReadonlySet<string>, ou: string): void {
  const k = Object.keys(o).find((c) => !permises.has(c));
  if (k !== undefined) throw new RefusOutil(`${ou} : clé inconnue « ${k} »`, 'invalid_args');
}

/**
 * Les écrans que Claude écrit, dans la forme que la route lit (`saveTo`, `visibleIf`). 🔴 Une sortie de modèle : une clé
 * inconnue est refusée, et une image aussi (elle se pose dans la console). Le reste, la route le juge comme celui de l'écran.
 */
function ecransDeLaRoute(ecrans: unknown): unknown {
  if (!Array.isArray(ecrans)) return ecrans;
  return ecrans.map((s, i) => {
    if (s === null || typeof s !== 'object' || Array.isArray(s)) return s;
    cleInconnue(s, CLES_ECRAN, `screens[${i}]`);
    const { elements, ...reste } = s as Record<string, unknown>;
    return { ...reste, elements: Array.isArray(elements) ? elements.map((e, j) => elementDeLaRoute(e, `screens[${i}].elements[${j}]`)) : elements };
  });
}
function elementDeLaRoute(e: unknown, ou: string): unknown {
  if (e === null || typeof e !== 'object' || Array.isArray(e)) return e;
  const el = e as Record<string, unknown>;
  if (el.kind === 'image') throw new RefusOutil(`${ou} : ${IMAGE_EN_CONSOLE}`, 'invalid_args', { action: adresseEcran(LISTES.formulaires) });
  cleInconnue(el, CLES_ELEMENT, ou);
  if (el.visible_if !== null && typeof el.visible_if === 'object') cleInconnue(el.visible_if, CLES_CONDITION, `${ou}.visible_if`);
  const { save_to: saveTo, visible_if: visibleIf, ...reste } = el;
  return { ...reste, ...(saveTo !== undefined ? { saveTo } : {}), ...(visibleIf !== undefined ? { visibleIf } : {}) };
}

/**
 * Le Flow JSON rendu à Claude, sans le base64 de ses images : il ne passe pas par la conversation (comme la liste), et
 * une image se pose dans la console. Un texte illisible revient tel quel.
 */
function sansImages(texte: string): string {
  let json: unknown;
  try {
    json = JSON.parse(texte);
  } catch {
    return texte;
  }
  const visiter = (v: unknown, p: number): void => {
    if (p > 30 || v === null || typeof v !== 'object') return;
    if (Array.isArray(v)) { for (const e of v) visiter(e, p + 1); return; }
    const o = v as Record<string, unknown>;
    if (o.type === 'Image' && typeof o.src === 'string') o.src = '(image omise : elle se pose dans la console)';
    for (const e of Object.values(o)) visiter(e, p + 1);
  };
  visiter(json, 0);
  return JSON.stringify(json, null, 2);
}

/** Un geste qui parle à Meta : son issue, ou le refus de Meta dit tel quel ; une panne lève. */
async function chezMetaBrut<T>(geste: () => Promise<Issue<T>>): Promise<Issue<T>> {
  try {
    return await geste();
  } catch (err) {
    const refusMeta = refusDeMetaFormulaire(err);
    // Un jeton refusé n'est pas une erreur d'arguments : le numéro se reconnecte dans la console.
    if (refusMeta?.code === 'meta_auth_failed') throw new RefusOutil(refusMeta.message, 'conflict');
    if (refusMeta !== null) throw new RefusOutil(refusMeta.message, 'invalid_args', { cause: 'meta_rejected' });
    // Meta a fait le geste, la copie d'ici n'a pas pu le confirmer : le dire, pour qu'il ne soit pas refait à l'aveugle.
    if (err instanceof FormulaireDistantNonConfirme) throw new RefusOutil(err.message, 'conflict');
    throw err;
  }
}
const chezMeta = async <T>(geste: () => Promise<Issue<T>>): Promise<T> => valeurOuRefus(await chezMetaBrut(geste));

/**
 * 🔴 La cible de chaque réponse existe (une sortie de modèle) : un champ de base, comme le constructeur de la console les
 * propose (`BASE_SAVE_FIELDS`, et le profil WhatsApp d'un formulaire qui le garde), ou un champ de l'espace. Une clé
 * inventée rangerait la réponse dans un champ qu'aucun écran ne montre. Un consentement vise un champ Oui/Non existant :
 * la lecture commune le vérifie (`preparerFormulaire`).
 */
async function ciblesConnues(d: DepsFormulairesMcp, tenantId: string, ecrans: unknown): Promise<void> {
  if (!Array.isArray(ecrans)) return;
  const cibles: string[] = [];
  for (const s of ecrans) {
    const elements = s !== null && typeof s === 'object' ? (s as { elements?: unknown }).elements : undefined;
    if (!Array.isArray(elements)) continue;
    for (const e of elements) {
      const el = e !== null && typeof e === 'object' ? (e as { kind?: unknown; type?: unknown; save_to?: unknown }) : null;
      if (el?.kind === 'field' && el.type !== 'optin' && typeof el.save_to === 'string') cibles.push(el.save_to);
    }
  }
  if (cibles.length === 0) return;
  const connues = new Set([...BASE_SAVE_FIELDS.map((c) => c.key), PROFILE_NAME_SAVE_KEY, ...(await d.champs.list(tenantId)).map((c) => c.key)]);
  const inconnue = cibles.find((c) => !connues.has(c));
  if (inconnue !== undefined) {
    throw new RefusOutil(
      `save_to « ${inconnue} » : aucun champ de la fiche ne porte cette clé (prenom, nom_de_famille, email, ou un champ de list_fields ; create_field en crée un)`,
      'invalid_args',
    );
  }
}

/** Un formulaire tel que la liste le montre : jamais ses écrans (une image y pèse jusqu'à 300 Ko), ses champs et leur rangement. */
function vueFormulaire(f: FlowRow, scenarios: string[]) {
  const rangement = f.mapping ?? {};
  return {
    id: f.id, name: f.name, status: f.status, cta: f.cta,
    fields: (f.fields ?? []).map((c) => ({ key: c.key, label: c.label, type: c.type, required: c.required, save_to: rangement[c.key] ?? null })),
    built_here: f.ref !== null, updated_at: f.updatedAt, scenarios,
  };
}

export const OUTILS_FORMULAIRES: OutilMcp[] = [
  {
    ...ficheOutilMcp('list_whatsapp_forms'),
    fonction: 'scenarios',
    description:
      'The workspace\'s WhatsApp forms (Meta Flows), as the console Forms page shows them: name, status (DRAFT or PUBLISHED: '
      + 'only a published form reaches a contact), final button, fields with the contact field each answer is saved in, '
      + 'whether it was built here (a form built in WhatsApp Manager has no known structure), and the scenarios whose '
      + '"Form" block sends it, by their online, scheduled or draft version.',
    annotations: lecture('List the WhatsApp forms'),
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps, tenantId) {
      const d = deps.formulaires;
      // Un formulaire après l'autre : une lecture par formulaire, jamais toutes à la fois sur le pool.
      const formulaires: Array<ReturnType<typeof vueFormulaire>> = [];
      for (const f of await d.flows.list(tenantId)) formulaires.push(vueFormulaire(f, await d.flows.scenariosQuiEnvoient(tenantId, f.id)));
      return { formulaires };
    },
  },
  {
    ...ficheOutilMcp('get_whatsapp_form'),
    fonction: 'scenarios',
    description:
      'A WhatsApp form in full: its screens in the shape create_whatsapp_form and update_whatsapp_form take (an image only by its '
      + 'presence: it is added in the console), and the outputs it returns with the contact field each is saved in. For a '
      + 'form built in WhatsApp Manager, screens is null and the outputs are read at Meta.',
    annotations: lecture('Read a WhatsApp form'),
    entree: {
      type: 'object',
      properties: {
        form_id: FORMULAIRE,
        with_flow_json: { type: 'boolean', description: 'Also return its Flow JSON as Meta keeps it (read at Meta), and whether it can be replaced with update_whatsapp_form and flow_json.' },
      },
      required: ['form_id'],
      additionalProperties: false,
    },
    async executer(deps, tenantId, args) {
      const d = deps.formulaires;
      const id = idDuFormulaire(args);
      const f = await d.flows.getById(id, tenantId);
      if (!f) throw new RefusOutil(FORMULAIRE_INCONNU_ICI, 'not_found');
      let json: { flow_json: string; flow_json_editable: boolean } | null = null;
      if (args.with_flow_json === true) {
        const lu = await lireJsonDuFormulaire(d, tenantId, id);
        if (!lu.ok && lu.statut === 422) throw new RefusOutil(lu.erreur, 'unavailable');
        const v = valeurOuRefus(lu);
        json = { flow_json: sansImages(v.flow_json), flow_json_editable: v.modifiable };
      }
      const lues = await lireSortiesDuFormulaire(d, tenantId, id);
      // Une lecture refusée chez Meta (422) est une indisponibilité, pas une erreur d'arguments.
      if (!lues.ok && lues.statut === 422) throw new RefusOutil(lues.erreur, 'unavailable');
      const sorties = valeurOuRefus(lues);
      return {
        formulaire: {
          ...vueFormulaire(f, await d.flows.scenariosQuiEnvoient(tenantId, f.id)),
          screens: f.screens ? ecransLisibles(f.screens, f.mapping ?? {}) : null,
          outputs: sorties.sorties.map((s) => ({ key: s.cle, label: s.libelle, saved_in: s.cible === '' ? null : s.cible })),
          outputs_read_at: sorties.source === 'meta' ? 'meta' : 'here',
          ...(json ?? {}),
        },
      };
    },
  },
  {
    ...ficheOutilMcp('create_whatsapp_form'),
    fonction: 'scenarios',
    description:
      'Creates a WhatsApp form, as the console Forms page does: a DRAFT at Meta, which reaches nobody until it is published '
      + '(publish_whatsapp_form). Give a name, the screens and, if wanted, the final button. Each answer is saved in a contact '
      + 'field: save_to names it, otherwise a field named after the question is created. Or give flow_json instead of screens '
      + 'and cta, for a form beyond what screens express. Returns the form and its fields (its outputs for a Flow JSON).',
    annotations: ecriture('Create a WhatsApp form', false, true),
    entree: {
      type: 'object',
      properties: { name: NOM, screens: ECRANS, cta: CTA, flow_json: FLOW_JSON },
      required: ['name'],
      additionalProperties: false,
    },
    ecran: () => LISTES.formulaires,
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      if (args.flow_json !== undefined) {
        if (args.cta !== undefined) throw new RefusOutil('cta : il s’écrit dans le Flow JSON (Footer)', 'invalid_args');
        return { formulaire: await chezMeta(() => creerFormulaireEnJson(deps.formulaires, tenantId, { name: args.name, flow_json: flowJsonBorne(args.flow_json), screens: args.screens })) };
      }
      if (args.screens === undefined) throw new RefusOutil('screens ou flow_json requis', 'invalid_args');
      const ecrans = ecransDeLaRoute(args.screens);
      await ciblesConnues(deps.formulaires, tenantId, args.screens);
      const cree = await chezMeta(() => creerFormulaireDepuisSaisie(deps.formulaires, tenantId, { name: args.name, screens: ecrans, cta: args.cta }));
      return { formulaire: cree };
    },
  },
  {
    ...ficheOutilMcp('update_whatsapp_form'),
    fonction: 'scenarios',
    description:
      'Replaces a DRAFT form, as the console Forms page does: its name, screens and final button are replaced by those given, '
      + 'so give them all back (get_whatsapp_form returns them in this shape). A published form no longer changes: '
      + 'duplicate_whatsapp_form makes a draft of it. A draft that carries an image is changed in the console. A draft not '
      + 'built with screens (written in Flow JSON, or in WhatsApp Manager) is replaced with flow_json alone. Returns the '
      + 'form and its fields.',
    annotations: ecriture('Replace a WhatsApp form draft', true, true),
    entree: {
      type: 'object',
      properties: { form_id: FORMULAIRE, name: NOM, screens: ECRANS, cta: CTA, flow_json: FLOW_JSON },
      required: ['form_id'],
      additionalProperties: false,
    },
    ecran: () => LISTES.formulaires,
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      const d = deps.formulaires;
      const id = idDuFormulaire(args);
      const f = await d.flows.getById(id, tenantId);
      if (!f) throw new RefusOutil(FORMULAIRE_INCONNU_ICI, 'not_found');
      if (args.flow_json !== undefined) {
        if (args.name !== undefined || args.cta !== undefined) throw new RefusOutil('avec flow_json, ni name ni cta : tout s’écrit dans le Flow JSON', 'invalid_args');
        return { formulaire: await chezMeta(() => modifierFormulaireEnJson(d, tenantId, id, { flow_json: flowJsonBorne(args.flow_json), screens: args.screens })) };
      }
      if (args.name === undefined || args.screens === undefined) throw new RefusOutil('name et screens requis, ou flow_json seul', 'invalid_args');
      // Son image ne revient pas par la conversation : la remplacer depuis ici l'effacerait.
      if (porteUneImage(f.screens)) {
        throw new RefusOutil(`ce brouillon porte une image ; ${IMAGE_EN_CONSOLE}, et il se modifie là`, 'conflict', { action: adresseEcran(LISTES.formulaires) });
      }
      const ecrans = ecransDeLaRoute(args.screens);
      await ciblesConnues(d, tenantId, args.screens);
      const ecrit = await chezMeta(() => modifierBrouillon(d, tenantId, id, { name: args.name, screens: ecrans, cta: args.cta }));
      return { formulaire: ecrit };
    },
  },
  {
    ...ficheOutilMcp('duplicate_whatsapp_form'),
    fonction: 'scenarios',
    description:
      'Duplicates a WhatsApp form into a new DRAFT (its name followed by "(copie)"), as the duplicate button of the console '
      + 'does: the way to change a published form. Returns the new form.',
    annotations: ecriture('Duplicate a WhatsApp form', false, true),
    entree: { type: 'object', properties: { form_id: FORMULAIRE }, required: ['form_id'], additionalProperties: false },
    ecran: () => LISTES.formulaires,
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      const id = idDuFormulaire(args);
      return { formulaire: await chezMeta(() => dupliquerFormulaire(deps.formulaires, tenantId, id)) };
    },
  },
  {
    ...ficheOutilMcp('refresh_whatsapp_forms'),
    fonction: 'scenarios',
    description:
      'Reads the forms of the WhatsApp account at Meta again, as the console Refresh button does: adds those built in '
      + 'WhatsApp Manager, aligns names and publications, and counts those Meta no longer lists (nothing is deleted).',
    annotations: ecriture('Refresh the WhatsApp forms', true, true),
    entree: { type: 'object', properties: {}, additionalProperties: false },
    ecran: () => LISTES.formulaires,
    async executer(deps, tenantId, _args, personne) {
      personneRequise(personne);
      return chezMeta(() => rafraichirFormulaires(deps.formulaires, tenantId));
    },
  },
  {
    ...ficheOutilMcp('publish_whatsapp_form'),
    fonction: 'scenarios',
    description:
      'Prepares publishing a DRAFT form at Meta: once published, it can reach contacts (a scenario, the Meta agent, the API) '
      + 'and it no longer changes. The page of the click shows what the contact will fill in, screen by screen, the contact '
      + 'field each answer is saved in, and the scenarios that send it; for a form written in Flow JSON (or in WhatsApp '
      + 'Manager), its content as read at Meta: its screens, what it returns and where, whether it calls a server. The click '
      + 'reads Meta again and publishes nothing if the form changed since the page. ' + QUE_PREPARE,
    annotations: ecriture('Prepare publishing a WhatsApp form', false, false),
    entree: { type: 'object', properties: { form_id: FORMULAIRE }, required: ['form_id'], additionalProperties: false },
    ecran: () => LISTES.formulaires,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const id = idDuFormulaire(args);
      const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, p, [{ type: 'publication_formulaire', formulaire: id }]));
      return { form_id: id, recapitulatif: oui.recapitulatif, go_live: boutonDuOui(oui) };
    },
  },
  {
    ...ficheOutilMcp('delete_whatsapp_form'),
    fonction: 'scenarios',
    description:
      'Deletes a WhatsApp form, as the console Forms page does. A DRAFT is deleted at once; the scenarios whose "Form" block '
      + 'named it are returned. A PUBLISHED form is withdrawn at Meta (deprecated, for good: an app that sends it gets an '
      + 'error), so its withdrawal is prepared, on a page that names the scenarios that send it. ' + QUE_PREPARE,
    annotations: ecriture('Delete a WhatsApp form', false, true),
    entree: { type: 'object', properties: { form_id: FORMULAIRE }, required: ['form_id'], additionalProperties: false },
    ecran: () => LISTES.formulaires,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const d = deps.formulaires;
      const id = idDuFormulaire(args);
      const f = await d.flows.getById(id, tenantId);
      if (!f) throw new RefusOutil(FORMULAIRE_INCONNU_ICI, 'not_found');
      if (f.status === 'PUBLISHED') {
        const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, p, [{ type: 'retrait_formulaire', formulaire: id }]));
        return { form_id: id, recapitulatif: oui.recapitulatif, go_live: boutonDuOui(oui) };
      }
      const scenarios = await d.flows.scenariosQuiEnvoient(tenantId, id);
      // 🔴 Le statut jugé ici : publié entre-temps, rien n'est supprimé (son retrait passe par le oui).
      const supprime = await chezMetaBrut(() => supprimerFormulaire(d, tenantId, id, 'DRAFT'));
      // La vérification de l'agent de Meta n'a pas abouti (422) : une indisponibilité, pas une erreur d'arguments.
      if (!supprime.ok && supprime.statut === 422) throw new RefusOutil(supprime.erreur, 'unavailable');
      valeurOuRefus(supprime);
      return { form_id: id, supprime: true, scenarios };
    },
  },
];
