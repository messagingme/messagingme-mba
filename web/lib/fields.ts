import type { ParamSource, UserFieldDef } from './api';
import {
  CLE_LIEN_CONVERSATION, LIBELLE_LIEN_CONVERSATION, SOCLE_FIELDS, SYSTEM_FIELD_KEYS as CLES_SYSTEME, SYSTEM_FIELD_LABELS,
  type SystemFieldKey,
} from './partage/champs';

/**
 * Champs de BASE (« système ») : toujours proposés comme source de variable, toujours présents dans Contenu > Champs,
 * NON supprimables/renommables. Clés, ordre d'affichage et libellés sont partagés avec le serveur
 * (`./partage/champs`). Chaque champ porte la `source` qui dit comment la variable se résout par contact :
 *  - attribut name/phone/bsuid/wa_id -> lu hors `contacts.fields` (profil, numéro, BSUID, wa_id dérivé) ;
 *  - champ prenom/email -> lu dans `contacts.fields` (valeur posée par import/inbox).
 */
export interface SystemField {
  key: string;
  /**
   * Libellé dans les DEUX langues, `[fr, en]`. Même convention que `NODE_META` : ce fichier est un `.ts` pur,
   * `useT()` y est inappelable, et le rendu fait `t(...f.label)`. Il n'a longtemps porté que le français, ce
   * qui affichait « Prénom » et « Téléphone » dans une console en anglais.
   */
  label: [string, string];
  source: ParamSource;
}

/** Source de variable de chaque champ système. Typé en `Record` sur les clés partagées : une clé ajoutée sans sa
 *  source ne compile pas. */
const SOURCE_DU_CHAMP: Record<SystemFieldKey, ParamSource> = {
  name: { type: 'attribute', key: 'name' },
  prenom: { type: 'field', key: 'prenom' },
  nom_de_famille: { type: 'field', key: 'nom_de_famille' },
  phone: { type: 'attribute', key: 'phone' },
  bsuid: { type: 'attribute', key: 'bsuid' },
  wa_id: { type: 'attribute', key: 'wa_id' },
  email: { type: 'field', key: 'email' },
};

/** CONSTRUIT à partir de la liste partagée, dans son ordre : c'est ce que la page Champs affiche. */
export const SYSTEM_FIELDS: SystemField[] = CLES_SYSTEME.map((key) => ({
  key, label: [...SYSTEM_FIELD_LABELS[key]], source: SOURCE_DU_CHAMP[key],
}));

export const SYSTEM_FIELD_KEYS: readonly string[] = SYSTEM_FIELDS.map((f) => f.key);

export function isSystemFieldKey(key: string): boolean {
  return SYSTEM_FIELD_KEYS.includes(key);
}

/**
 * Clés des champs SOCLE (`SOCLE_FIELDS`, partagés avec le serveur, qui les MATÉRIALISE à la première écriture). Ils
 * n'existent donc pas dans `user_fields` tant que personne ne les a remplis, ce qui les rendait invisibles ET non
 * ajoutables sur une fiche contact vierge : un contact sans email était impossible à compléter depuis sa fiche
 * (signalé par Julien le 2026-08-25). Ils ont désormais leur ligne dédiée sur la fiche, toujours affichée, même vide.
 */
export const SOCLE_CLES: readonly string[] = SOCLE_FIELDS.map((f) => f.key);

/**
 * Identifiant WhatsApp d'un contact. Il n'est PAS stocké : il est DÉRIVÉ, exactement comme le fait la
 * résolution serveur (`MATCH_BY_WAID_SQL`, src/crm/contact-store.pg.ts) : les chiffres du numéro, ou le BSUID
 * à défaut. C'est la clé qui relie un contact à sa conversation, à ses parcours et à ses automations.
 *
 * Le dériver ici plutôt que de l'inventer côté écran garantit qu'on montre bien la MÊME valeur que celle sur
 * laquelle le serveur fait ses jointures : un « identifiant » affiché qui ne servirait à rien à la recherche
 * serait pire que pas d'identifiant du tout.
 */
export function waIdDuContact(c: { phoneE164?: string | null; bsuid?: string | null }): string | null {
  const chiffres = (c.phoneE164 ?? '').replace(/[^0-9]/g, '');
  return chiffres !== '' ? chiffres : (c.bsuid ?? null);
}

/** Champs perso à afficher/proposer = les user fields HORS clés système (évite le doublon avec Prénom/Email système). */
export function customFieldsOnly(fields: UserFieldDef[]): UserFieldDef[] {
  return fields.filter((f) => !isSystemFieldKey(f.key));
}

/**
 * Champs RÉSOLUBLES par le node « Envoi de mail » : variable `{{champ}}` d'un modèle, ou destinataire en mode
 * variable. La table de substitution email (`src/crm/render.ts::contactVars`) ne couvre que `phone`/`bsuid`
 * (ajoutés à part par le résolveur) et les clés de `contacts.fields` : `name` et `wa_id` sont des champs système
 * de type ATTRIBUT (pas stockés dans `contacts.fields`, cf. `SYSTEM_FIELDS`) et resteraient donc TOUJOURS vides
 * si on les proposait. Exclusion volontairement étroite (ces deux clés nommément), pas une règle générique sur
 * `source.type` : elle dériverait du contrat serveur sans le dire si `contactVars` change un jour.
 */
export function emailResolvableFields(fields: UserFieldDef[]): UserFieldDef[] {
  return fields.filter((f) => f.key !== 'name' && f.key !== 'wa_id');
}

/**
 * Champs proposés comme DESTINATAIRE « variable » du bloc « Envoi de mail » : le champ de base « Email » EN TÊTE, même
 * jamais rempli, puis les autres champs résolubles.
 *
 * 🔴 Signalé par Julien le 2026-11-20 : « je n'accède même pas au champ de base qui est l'email ». La liste venait de
 * `GET /user-fields`, où un champ SOCLE n'existe qu'après sa première écriture (`SOCLE_CLES`) : sur un espace où aucune
 * fiche n'avait encore d'email, le seul champ qu'on veut ici était absent. Le moteur, lui, le lit sans condition
 * (`adressesDestinataires` sur `contactVars`, qui verse `contacts.fields`). Même défaut que `champsEcrivables`.
 */
export function champsDestinataireEmail(fields: UserFieldDef[], t: (fr: string, en: string) => string): UserFieldDef[] {
  const perso = emailResolvableFields(fields);
  const email = perso.find((f) => f.key === 'email') ?? { key: 'email', label: t(...SYSTEM_FIELD_LABELS.email), type: 'text' as const };
  return [email, ...perso.filter((f) => f.key !== 'email')];
}

/**
 * Variables de BASE réellement résolues dans un corps de message (mail ou RCS), avec leur clé SERVEUR.
 *
 * 🔴 Elles n'étaient proposées NULLE PART, et c'est le défaut signalé par Julien le 2026-08-25 (« je ne vois
 * pas le nom ou le numéro de tel »). La cause : la liste de champs vient de `GET /user-fields`, qui ne renvoie
 * que les champs PERSO du tenant (table `user_fields`). Les champs de base sont des constantes du front
 * (`SYSTEM_FIELDS`) qui n'avaient jamais été versées dans le sélecteur de variables.
 *
 * ⚠️ La CLÉ compte plus que le libellé, et c'est le deuxième piège. `contactVars` (`src/crm/render.ts`) ne
 * fournit que `phone`, `phone_e164`, `bsuid`, `profile_name` et les clés de `contacts.fields`. Le nom du
 * contact s'y appelle donc `profile_name`, PAS `name` : c'est exactement pour ça que `name` est exclu par
 * `emailResolvableFields` ci-dessus, il rendrait toujours du vide. Proposer « Nom » sans corriger la clé
 * aurait reproduit le défaut en le rendant invisible.
 *
 * `bsuid` n'est volontairement pas proposé : c'est un identifiant technique, il n'a rien à faire dans un
 * message lu par un humain.
 */
const VARS_DE_BASE: Array<{ key: string; label: [string, string] }> = [
  { key: 'profile_name', label: ['Nom WhatsApp', 'WhatsApp name'] },
  { key: 'phone', label: ['Téléphone', 'Phone'] },
  // 🔴 PAS `lien_conversation` par défaut : ce sélecteur sert AUSSI aux messages envoyés au client (RCS, Question, message
  // rapide, campagne), où l'adresse de la console n'a rien à faire, et le RCS en ferait un lien tracé, qui ne se retire
  // plus une fois envoyé. Seuls les modèles d'email le demandent (`avecLienConversation`) : un mail au commercial,
  // « répondez-lui ici » (Julien, 2026-12-09).
];

/**
 * Variables proposables dans un CORPS de message : les variables de base réellement résolues, PUIS les champs
 * perso du tenant. Distinct de `emailResolvableFields`, qui sert à choisir un champ CONTENANT une adresse
 * (destinataire du bloc email) : y proposer « Téléphone » serait un piège.
 *
 * Un champ perso qui porterait la même clé qu'une variable de base gagne : c'est lui que `contactVars`
 * renverra, puisqu'il écrase la clé système en fin de construction (sauf `lien_conversation`, calculé après, et que ce
 * sélecteur ne propose pas).
 *
 * 🔴 Les champs SOCLE (Prénom, Nom, Email) y sont même jamais remplis (Julien, 2026-11-21) : `GET /user-fields` ne les
 * rend qu'après leur première écriture, et un espace neuf ne pouvait pas écrire « Bonjour {{prenom}} ». Le serveur les
 * lit dans `contacts.fields` comme tout champ perso. Même règle, et même libellé distinct, que `champsEcrivables`.
 *
 * `avecLienConversation` ajoute le lien de la conversation (`{{lien_conversation}}`), réservé aux surfaces dont le
 * texte part en e-mail (les modèles d'email). Aucun champ perso ne peut porter sa clé (réservée), et le serveur le
 * calcule APRÈS les champs libres : il est donc toujours ajouté, jamais dédoublonné.
 */
export function emailVariableFields(
  fields: UserFieldDef[], t: (fr: string, en: string) => string, opts: { avecLienConversation?: boolean } = {},
): UserFieldDef[] {
  const perso = emailResolvableFields(champsEcrivables(fields, t, { avecJson: true }))
    .filter((f) => f.key !== CLE_LIEN_CONVERSATION);
  const dejaLa = new Set(perso.map((f) => f.key));
  const base: UserFieldDef[] = VARS_DE_BASE
    .filter((v) => !dejaLa.has(v.key))
    .map((v) => ({ key: v.key, label: t(v.label[0], v.label[1]), type: 'text' as const }));
  const lien: UserFieldDef[] = opts.avecLienConversation
    ? [{ key: CLE_LIEN_CONVERSATION, label: t(...LIBELLE_LIEN_CONVERSATION), type: 'text' }]
    : [];
  return [...base, ...lien, ...perso];
}

/**
 * Les champs qu'un bloc de scénario peut ÉCRIRE : les champs SOCLE (Prénom, Nom, Email), même jamais remplis, puis les
 * champs de l'espace.
 *
 * 🔴 Signalé par Julien le 2026-11-10 : « Mettre à jour un champ » ne proposait ni le prénom ni le nom. La liste venait
 * de `GET /user-fields`, où un champ socle n'existe qu'après sa première écriture (`SOCLE_CLES`) : sur un espace neuf,
 * les trois champs que l'on veut le plus souvent remplir étaient absents. Le moteur, lui, les écrit sans condition
 * (`mergeFieldsByPhone` range la clé dans `contacts.fields`, que la fiche lit).
 *
 * « Nom WhatsApp » (`name`) et le téléphone n'y sont PAS : ce sont des attributs, hors de `contacts.fields`, et le
 * premier est réécrit à chaque message reçu. Un socle déjà créé garde sa ligne de `user_fields`, sans doublon.
 *
 * ⚠️ Un champ de l'espace peut porter le MÊME libellé qu'un socle : un formulaire réglé par défaut crée `nom`,
 * libellé « Nom », à côté du socle `nom_de_famille`, libellé « Nom » aussi. Le socle se dit alors « (champ de base) »,
 * sinon deux options identiques laisseraient écrire dans le mauvais (relecture du 2026-11-10).
 *
 * 🔴 Un champ JSON n'y est que sur demande (`avecJson`, spec du 2026-11-11) : il ne se remplit que par le bloc « Appel
 * API » et la Fonction JS. Une valeur tapée ailleurs (Action, Question) le viderait, faute d'être un JSON valide.
 */
export function champsEcrivables(
  fields: UserFieldDef[], t: (fr: string, en: string) => string, opts: { avecJson?: boolean } = {},
): UserFieldDef[] {
  if (!opts.avecJson) fields = sansJson(fields);
  const dejaLa = new Set(fields.map((f) => f.key));
  const libellesPris = new Set(fields.map((f) => f.label.trim().toLowerCase()));
  const socle: UserFieldDef[] = SOCLE_FIELDS
    .filter((s) => !dejaLa.has(s.key))
    .map((s) => {
      const label = t(...SYSTEM_FIELD_LABELS[s.key]);
      return { key: s.key, label: libellesPris.has(label.trim().toLowerCase()) ? `${label} ${t('(champ de base)', '(base field)')}` : label, type: s.type };
    });
  return [...socle, ...fields];
}

/**
 * Les champs qu'une SAISIE peut viser : tous sauf ceux de type JSON (spec du 2026-11-11, décision 9). La fiche, l'action
 * en masse, un formulaire, un webhook entrant ou l'outil « Enregistrer une information » d'un agent ne le proposent pas.
 */
export function sansJson<T extends { type: string }>(fields: readonly T[]): T[] {
  return fields.filter((f) => f.type !== 'json');
}

/** Code public DÉTERMINISTE d'un champ SYSTÈME. Défini dans `./codes` (module PUR, testé depuis la suite
 *  racine) et ré-exporté ici pour rester avec les autres helpers de champs. */
export { systemFieldCode } from './codes';

/** Exemple d'aperçu lisible pour un champ système (miniature WhatsApp). Un champ perso -> `[libellé]`. */
export function systemFieldExample(key: string): string {
  switch (key) {
    case 'name':
      return 'Julie';
    case 'prenom':
      return 'Julie';
    case 'nom_de_famille':
      return 'Martin';
    case 'phone':
      return '+33 6 12 34 56 78';
    case 'bsuid':
      return 'BSU_ab12cd34';
    case 'wa_id':
      return '33612345678';
    case 'email':
      return 'julie@exemple.fr';
    default:
      return '…';
  }
}

/**
 * Valeur d'un champ perso d'un contact, insensible à la casse de la clé (les clés posées à l'import peuvent
 * être « prenom » comme « Prénom »). null si absente ou vide après trim.
 *
 * Partagée par le mini-CRM et l'écran Tags, qui en portaient chacun une copie.
 */
export function fieldValue(c: { fields?: Record<string, unknown> | null }, key: string): string | null {
  const f = c.fields ?? {};
  const v = f[key] ?? f[key.toLowerCase()];
  return v == null || String(v).trim() === '' ? null : String(v);
}

/**
 * Nombre de variables `{{n}}` DISTINCTES d'un corps de template : c'est ce nombre qui dit combien de valeurs
 * l'envoi doit fournir. Partagé par l'inbox et la création de campagne.
 *
 * ⚠️ La règle est aussi écrite côté serveur (`src/meta/template-components.ts`) : les deux builds ne
 * partagent aucun module, la synchro reste une convention, verrouillée par les tests de parité.
 */
export function varCountOf(body: string | undefined | null): number {
  return body ? new Set(body.match(/\{\{\s*\d+\s*\}\}/g) ?? []).size : 0;
}
