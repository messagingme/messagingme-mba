import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { AnnotationsMcp, OutilMcp } from './outils';
import { RefusOutil, familleDuRefus, texteObligatoire, type CodeRefus } from './saisie';
import { CHAMPS_CIBLE_EXCLUSIONS, CHAMPS_CIBLE_FILTRES, CHAMPS_CIBLE_IDENTIFIANTS, lireCibleMcp } from './cible';
import { ecriture, LOURDE, plafondCouteux, signataire } from './outils-agent';
import { creerChamp, modifierChamp, supprimerChamp, type ChampsDep } from '../http/fields';
import { defPourEcriture } from '../crm/fields';
import { MAX_OCTETS_CHAMP_JSON, USER_FIELD_TYPES, canonicalizeFieldValue, validateFieldValue } from '../crm/fields';
import type { UserFieldDef } from '../crm/types';
import { SOCLE_FIELDS } from '../../web/lib/partage/champs';
import { LISTES } from './ecran';

/**
 * LES CHAMPS DEPUIS L'ASSISTANT (plan docs/superpowers/plans/2026-10-20-champs-depuis-claude.md) : les lister (une
 * variable de `prepare_campaign` peut en venir), en créer un, en remplir un sur une cible de contacts. 🔴 Aucune logique
 * propre : `creerChamp` est celle de l'écran Contenu et de `POST /v1/fields`, et le remplissage est l'action en masse
 * « définir un champ » du mini-CRM (`defPourEcriture`, `validateFieldValue`, `applyEditsMany`, qui n'émet rien).
 */
export interface DepsChampsMcp {
  /** Le référentiel des champs, le MÊME que l'écran et `/v1/fields` (`PgFieldStore`, passé entier). */
  champs: Pick<ChampsDep, 'list' | 'create' | 'updateField' | 'deleteField'>;
  /** Matérialise un champ de base (prénom, e-mail) absent, comme l'action en masse de la console. */
  ensureSocleField(tenantId: string, key: string, label: string, type: UserFieldDef['type']): Promise<void>;
}

const lecture = (title: string): AnnotationsMcp => ({ title, readOnlyHint: true, openWorldHint: false });

/**
 * La famille d'un refus de `modifierChamp` ou de `supprimerChamp` : leur 403 dit « champ système », pas « droits » (B0a
 * réserve `forbidden` à « passer par une personne connectée », et l'agent l'est déjà). Ce champ-là ne se touche pas.
 */
const familleGestionChamp = (statut: number): CodeRefus => (statut === 403 ? 'unsupported' : familleDuRefus(statut));

/** Libellé d'un champ : de quoi le reconnaître dans la console. */
export const LONGUEUR_MAX_LIBELLE_CHAMP = 80;
/** Clé d'un champ (le slug de son libellé) et valeur saisie, bornées comme la console. */
export const LONGUEUR_MAX_CLE_CHAMP = 120;
/**
 * Une valeur : celle d'un champ `json` (16 Ko, `MAX_OCTETS_CHAMP_JSON`), la plus longue. Les autres types restent bornés à
 * 1 000 caractères par `validateFieldValue`, et la description de `value` le dit.
 */
export const LONGUEUR_MAX_VALEUR_CHAMP = MAX_OCTETS_CHAMP_JSON;

export const OUTILS_CHAMPS: OutilMcp[] = [
  {
    ...ficheOutilMcp('list_fields'),
    fonction: null,
    description:
      'Lists the workspace\'s custom contact fields: key, label, type. A template variable can come from one of them in '
      + 'prepare_campaign ({"type":"field","key":"<key>"}); set_contact_field fills one on a target of contacts. The '
      + 'contact\'s name and number are not fields: use {"type":"attribute","key":"name"} or "phone".',
    annotations: lecture('List contact fields'),
    entree: { type: 'object', properties: {} },
    async executer(deps, tenantId) {
      const champs = await deps.champs.list(tenantId);
      // Les champs de base (prénom, e-mail) existent avant d'avoir servi : la fiche de la console les montre toujours, et
      // set_contact_field les crée à la première écriture. Sans eux, Claude ne saurait pas que le prénom est là.
      const absents = SOCLE_FIELDS.filter((s) => !champs.some((c) => c.key === s.key));
      return { fields: [...absents, ...champs].map((c) => ({ key: c.key, label: c.label, type: c.type })) };
    },
  },
  {
    ...ficheOutilMcp('create_field'),
    fonction: null,
    description:
      'Creates a custom contact field, as the console does: its key is derived from the label and never changes. '
      + 'A label that would duplicate a base field (name, phone…) or an existing field is refused. '
      + 'Type "json" holds the whole answer of a scenario API call block (a valid JSON of 16 KB at most); a json field '
      + 'keeps its type for good, and no field can become json later.',
    annotations: ecriture('Create a contact field', false, false),
    entree: {
      type: 'object',
      properties: {
        label: { type: 'string', minLength: 1, maxLength: LONGUEUR_MAX_LIBELLE_CHAMP, description: 'The field label, e.g. "City".' },
        type: { type: 'string', enum: [...USER_FIELD_TYPES], description: 'The value type.' },
      },
      required: ['label', 'type'],
    },
    ecran: () => LISTES.champs,
    async executer(deps, tenantId, args, personne) {
      signataire(personne);
      const label = texteObligatoire(args, 'label', LONGUEUR_MAX_LIBELLE_CHAMP);
      const r = await creerChamp(deps.champs, tenantId, label, typeof args.type === 'string' ? args.type : '');
      if (!r.ok) throw new RefusOutil(r.erreur, familleDuRefus(r.statut));
      return { key: r.champ.key, label: r.champ.label, type: r.champ.type };
    },
  },
  /*
   * Le reste du menu Contenu > Champs (lot 1 du CSM virtuel, B10, livraison 1a) : où un champ sert, le modifier, le
   * supprimer, par les MÊMES fonctions que la route (`modifierChamp`, `supprimerChamp`).
   */
  {
    ...ficheOutilMcp('get_field_usage'),
    fonction: null,
    description: 'How many contact records have each custom field filled in, out of the total of records: before changing '
      + 'or deleting a field, or to pick the field an email block sends to (a field empty everywhere would send nothing). '
      + 'A key whose field was deleted can appear: its values stay on the records.',
    annotations: lecture('Read field usage'),
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps, tenantId) {
      const u = await deps.contacts.fieldUsage(tenantId);
      return { total: u.total, filled: u.parChamp };
    },
  },
  {
    ...ficheOutilMcp('update_field'),
    fonction: null,
    description: 'Changes the label or the type of a custom contact field, as the console does; its key never changes, so '
      + 'campaigns and records keep working. A system field cannot be changed, a label that would duplicate a base field '
      + 'is refused, and a json field keeps its type for good (no field becomes json). Give label, type or both: only the '
      + 'fields provided change, what is omitted is not touched.',
    annotations: ecriture('Update a contact field', true, false),
    entree: {
      type: 'object',
      properties: {
        key: { type: 'string', minLength: 1, maxLength: LONGUEUR_MAX_CLE_CHAMP, description: 'The field key (list_fields).' },
        label: { type: 'string', minLength: 1, maxLength: LONGUEUR_MAX_LIBELLE_CHAMP, description: 'The new label.' },
        type: { type: 'string', enum: [...USER_FIELD_TYPES], description: 'The new value type.' },
      },
      required: ['key'],
      additionalProperties: false,
    },
    ecran: () => LISTES.champs,
    async executer(deps, tenantId, args, personne) {
      signataire(personne);
      const key = texteObligatoire(args, 'key', LONGUEUR_MAX_CLE_CHAMP);
      const label = args.label === undefined ? undefined : texteObligatoire(args, 'label', LONGUEUR_MAX_LIBELLE_CHAMP);
      const r = await modifierChamp(deps.champs, tenantId, key, { label, type: args.type });
      if (!r.ok) throw new RefusOutil(r.erreur, familleGestionChamp(r.statut));
      return r.valeur;
    },
  },
  {
    ...ficheOutilMcp('delete_field'),
    fonction: null,
    description: 'Deletes a custom contact field, as the console does: it leaves the screens, the variable lists and the '
      + 'filters. The values already written on records are kept, hidden, and what reads the key (a campaign variable, a '
      + 'scenario) still reads them. A system field cannot be deleted. get_field_usage tells how many records have it '
      + 'filled in.',
    annotations: ecriture('Delete a contact field', true, false),
    entree: {
      type: 'object',
      properties: { key: { type: 'string', minLength: 1, maxLength: LONGUEUR_MAX_CLE_CHAMP, description: 'The field key (list_fields).' } },
      required: ['key'],
      additionalProperties: false,
    },
    ecran: () => LISTES.champs,
    async executer(deps, tenantId, args, personne) {
      signataire(personne);
      const key = texteObligatoire(args, 'key', LONGUEUR_MAX_CLE_CHAMP);
      const r = await supprimerChamp(deps.champs, tenantId, key);
      if (!r.ok) throw new RefusOutil(r.erreur, familleGestionChamp(r.statut));
      return r.valeur;
    },
  },
  {
    ...ficheOutilMcp('set_contact_field'),
    fonction: 'console',
    description:
      'Sets a custom field to the same value on every contact of a target (same filters as find_contacts) or of a list '
      + 'of contacts or conversations, like the console\'s bulk action. The field must exist (list_fields, create_field); '
      + 'the value must match its type. It OVERWRITES the current value of every contact of the target: count the target '
      + 'with find_contacts first. Starts no automation. Returns how many contacts were updated. ' + LOURDE,
    annotations: ecriture('Set a contact field', true, false),
    entree: {
      type: 'object',
      properties: {
        key: { type: 'string', minLength: 1, maxLength: LONGUEUR_MAX_CLE_CHAMP, description: 'The field key (list_fields).' },
        value: { type: 'string', minLength: 1, maxLength: LONGUEUR_MAX_VALEUR_CHAMP, description: 'The value, matching the field type (number, date, true or false, https URL, a valid JSON for a json field…). 1,000 characters at most, 16 KB for a json field.' },
        ...CHAMPS_CIBLE_FILTRES,
        ...CHAMPS_CIBLE_IDENTIFIANTS,
        ...CHAMPS_CIBLE_EXCLUSIONS,
      },
      required: ['key', 'value'],
    },
    ecran: () => LISTES.contacts,
    async executer(deps, tenantId, args, personne) {
      signataire(personne);
      const key = texteObligatoire(args, 'key', LONGUEUR_MAX_CLE_CHAMP);
      const value = texteObligatoire(args, 'value', LONGUEUR_MAX_VALEUR_CHAMP);
      const fonctions = (await deps.offres.offreDe(tenantId)).droits.fonctions;
      const cible = await lireCibleMcp(args, fonctions, deps, tenantId, { identifiants: true });
      const def = await defPourEcriture(deps, tenantId, key);
      if (!def) throw new RefusOutil(`champ inconnu : ${key} (list_fields donne les champs de l’espace, create_field en crée un)`, 'not_found');
      if (!validateFieldValue(def.type, value)) throw new RefusOutil(`valeur invalide pour « ${def.label} » (${def.type})`, 'invalid_args');
      await plafondCouteux(deps, tenantId);
      const { affected } = await deps.contacts.applyEditsMany(tenantId, cible, { setField: { key, value: canonicalizeFieldValue(def.type, value) } });
      return { updated: affected };
    },
  },
];
