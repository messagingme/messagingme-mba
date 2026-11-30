/**
 * Les cibles de BASE d'un champ de formulaire (le builder de la console et les outils MCP des formulaires,
 * `src/mcp/outils-formulaires.ts`). Rangées ici, et non dans `web/lib/flow-mapping.ts` qui les réexporte, parce que le
 * serveur les importe et que l'image de l'API ne copie que `web/lib/partage/` : importées depuis `web/lib/`, elles ont
 * fait tomber le worker au démarrage (module introuvable, incident du 2026-11-30).
 */

/**
 * Cible « Nom WhatsApp » (profile_name), l'ancienne cible « Nom » (voir `BASE_SAVE_FIELDS`), qui n'est plus proposée
 * mais reste routée pour les formulaires qui la portent. SENTINELLE `@profile_name` : le `@` ne peut JAMAIS être produit
 * par `slugify` (qui n'émet que `[a-z0-9]` séparés par `_`), donc la cible « Nom » est IMPOSSIBLE à obtenir par
 * collision de slug d'un libellé quelconque. Le routage report vers profile_name (src/webhooks/flow-mapping.ts,
 * PROFILE_NAME_TARGET) ne se déclenche donc QUE sur le choix EXPLICITE du champ de base, jamais par défaut.
 * ⚠️ Doit rester STRICTEMENT égale à PROFILE_NAME_TARGET côté serveur (test anti-drift).
 */
export const PROFILE_NAME_SAVE_KEY = '@profile_name';

/**
 * Un champ de BASE ciblable comme destination d'un champ de formulaire : les trois champs socle, rangés dans
 * `contacts.fields` (`SOCLE_FIELDS`).
 *
 * 🔴 « Nom » est le NOM DE FAMILLE (`nom_de_famille`) depuis le 2026-11-10 (choix de Julien). Il visait le nom du
 * PROFIL WhatsApp (`PROFILE_NAME_SAVE_KEY`), que chaque message reçu réécrit : la valeur saisie disparaissait au message
 * suivant, et le vrai champ « Nom », créé le 2026-10-21, n'était pas proposé. Un formulaire déjà réglé sur le profil
 * le garde (le serveur route toujours la sentinelle) : l'éditeur l'affiche alors sous `NOM_WHATSAPP`.
 */
export interface BaseSaveField { key: string; label: string }
export const BASE_SAVE_FIELDS: BaseSaveField[] = [
  { key: 'prenom', label: 'Prénom' },
  { key: 'nom_de_famille', label: 'Nom' },
  { key: 'email', label: 'Email' },
];
