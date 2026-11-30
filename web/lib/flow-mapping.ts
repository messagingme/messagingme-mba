/**
 * Règles PURES du mapping « champ de formulaire -> champ contact ». N'importe QUE des modules eux-mêmes purs
 * (aucun React, aucun Next, rien du DOM) : ce module est testé depuis la suite racine
 * (`tests/web-flow-mapping.test.ts`) par import relatif, ce qui n'est possible que si toute sa chaîne
 * d'imports reste hors de l'arbre web (le tsconfig racine n'a pas la lib DOM).
 */
import { normalizeText } from './normalize';
import { WHATSAPP_OPTIN_FIELD_KEY } from './partage/champs';
import { PROFILE_NAME_SAVE_KEY, BASE_SAVE_FIELDS, type BaseSaveField } from './partage/cibles-formulaire';

/**
 * Cible PAR DÉFAUT d'un champ de formulaire : le serveur l'applique tout seul quand `saveTo` est absent.
 *  - consentement (optin) -> le champ booléen de consentement (`whatsapp_optin`), qui ouvre le statut opt-in ;
 *  - tout autre type -> la clé dérivée du champ lui-même.
 */
export function defaultSaveTo(type: string, fieldKey: string): string {
  return type === 'optin' ? WHATSAPP_OPTIN_FIELD_KEY : fieldKey;
}

/**
 * Cette cible stockée est-elle le mapping PAR DÉFAUT (par opposition à un choix EXPLICITE de l'utilisateur) ?
 *
 * Sert au round-trip d'édition (`toBElems`) : un mapping par défaut doit revenir dans l'éditeur avec un `saveTo`
 * VIDE. Sinon l'éditeur ré-sérialiserait une cible explicite que l'utilisateur n'a jamais choisie, et pour un
 * optin le serveur la revaliderait comme cible booléenne, ce qui peut BLOQUER la ré-édition du formulaire.
 * Une cible absente (champ jamais mappé) compte aussi comme défaut.
 */
export function isDefaultSaveTo(type: string, target: string | undefined, fieldKey: string): boolean {
  if (!target) return true;
  return target === defaultSaveTo(type, fieldKey);
}

/** Les cibles de base, partagées avec le serveur (`./partage/cibles-formulaire`, que l'image de l'API copie). */
export { PROFILE_NAME_SAVE_KEY, BASE_SAVE_FIELDS, type BaseSaveField } from './partage/cibles-formulaire';

/** L'ancienne cible « Nom », le profil WhatsApp : plus proposée, seulement affichée sur un formulaire qui l'a gardée. */
export const NOM_WHATSAPP: BaseSaveField = { key: PROFILE_NAME_SAVE_KEY, label: 'Nom WhatsApp' };

const normalizeLabel = normalizeText;

// Synonymes (normalisés) -> champ de base. Correspondance EXACTE sur le libellé normalisé : « prenom » et
// « nom » ne se marchent donc jamais dessus (pas de piège de sous-chaîne « nom » ⊂ « prenom »).
const SYNONYMS: Record<string, string[]> = {
  email: ['email', 'e-mail', 'mail', 'courriel', 'adresse email', 'adresse e-mail', 'adresse mail'],
  prenom: ['prenom', 'first name', 'firstname', 'given name'],
  // « name » seul n'y est pas : en anglais, il désigne le plus souvent le nom COMPLET, pas le nom de famille.
  nom_de_famille: ['nom', 'nom de famille', 'last name', 'lastname', 'surname', 'family name'],
};

/**
 * Suggère le champ de BASE correspondant au libellé d'un champ de formulaire (ex. « Email » -> email, « Nom » ->
 * nom_de_famille, « Prénom » -> prenom), insensible à la casse et aux accents. null si le libellé ne correspond à aucun
 * champ de base. Sert à proposer « enregistrer sur le champ de base » dans le builder (jamais imposé).
 */
export function suggestBaseField(label: string): BaseSaveField | null {
  const n = normalizeLabel(label);
  if (n === '') return null;
  for (const f of BASE_SAVE_FIELDS) {
    if (SYNONYMS[f.key]!.includes(n)) return f;
  }
  return null;
}
