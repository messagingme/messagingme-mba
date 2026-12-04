/**
 * LE CORPS QU'UN FLOW KLAVIYO POSTE SUR `POST /v1/sends`, fabriqué par la page Scénario > Automation > Klaviyo (spec
 * `docs/superpowers/specs/2026-12-04-integration-klaviyo-design.md`, lot A ; plan du même jour). Le marchand le colle
 * dans l'action « Webhook » de son flow ; Klaviyo remplit les `{{ person.* }}` et `{{ event.* }}` à chaque passage.
 *
 * 🔴 AUCUNE ROUTE PROPRE : le corps vise l'envoi public tel qu'il est (`lancerEnvoiPublic`), qui garde tout (catégorie
 * relue chez Meta, STOP et blocage à l'envoi, fiche créée pour un inconnu). Ce fichier ne décide que de la FORME, et
 * `tests/klaviyo-flow-corps.test.ts` prouve qu'une fois remplie elle passe les schémas du serveur. Il n'importe rien
 * par l'alias `@/` : ce test l'importe depuis la racine.
 *
 * Les choix, et rien d'autre :
 *   - un seul destinataire, désigné par `{{ person.phone_number }}` (E.164 chez Klaviyo) ;
 *   - chaque variable d'un modèle en source `literal` : un appel n'a qu'un destinataire, et le cœur refuse des variables
 *     par destinataire sur un scénario. Klaviyo insère la valeur BRUTE : un guillemet double dans un prénom rend le JSON
 *     illisible (la page le dit) ;
 *   - la clé `klaviyo:<téléphone>:<identifiant Meta du modèle | code du scénario>:<empreinte du réglage>` : sa vie de 24 h
 *     vaut « pas deux fois le même message, du même réglage, au même contact en 24 h », la règle de l'action de workflow
 *     HubSpot. Un second passage aux valeurs différentes prend 422 `idempotency_key_reused` (Klaviyo l'affiche en échec,
 *     la page le dit). L'identifiant plutôt que le nom : un nom va jusqu'à 512 caractères, la clé s'arrête à 255 ;
 *   - « Envoi marketing » : le marchand atteste l'accord, le destinataire le porte avec la source `klaviyo` ; le cœur ne
 *     l'écrit jamais sur une fiche STOP.
 */

export type CleProfil = 'first_name' | 'last_name' | 'email' | 'phone_number';

/** Les propriétés du profil Klaviyo qu'une variable peut prendre, avec leur libellé (français, anglais). */
export const TAGS_PROFIL: ReadonlyArray<{ cle: CleProfil; libelle: readonly [string, string] }> = [
  { cle: 'first_name', libelle: ['Prénom', 'First name'] },
  { cle: 'last_name', libelle: ['Nom', 'Last name'] },
  { cle: 'email', libelle: ['E-mail', 'Email'] },
  { cle: 'phone_number', libelle: ['Téléphone', 'Phone number'] },
];

export type CibleFlow =
  | { kind: 'modele'; id: string; name: string; language: string; nbVariables: number }
  | { kind: 'scenario'; code: string };

export type ValeurVariable =
  | { kind: 'profil'; cle: CleProfil }
  | { kind: 'evenement'; chemin: string }
  | { kind: 'texte'; texte: string };

export interface ChoixFlow {
  cible: CibleFlow;
  /** Une valeur par variable `{{n}}` du modèle, dans l'ordre ; vide pour un scénario. */
  valeurs: ValeurVariable[];
  /** Le repli de chaque variable, à la même position ; vide = aucun repli. */
  replis: string[];
  marketing: boolean;
}

/** La clé d'API que la page crée : son nom, et le seul droit qu'il lui faut. */
export const NOM_CLE_KLAVIYO = 'Klaviyo';
export const DROITS_CLE_KLAVIYO = ['sends:create'] as const;
/** La source de l'accord marketing attesté, gardée sur la fiche. */
export const SOURCE_ACCORD_KLAVIYO = 'klaviyo';

/**
 * Les deux en-têtes à poser dans l'action Webhook (« + Add Headers »), dans l'ordre. 🔴 Klaviyo ne pose pas
 * `Content-Type` de lui-même : sans `application/json`, l'API refuse le corps en 415 avant même de lire la clé (mesuré
 * le 2026-12-04 sur api.messagingme.app : 415 pour un formulaire ou un corps sans type, 401 sans clé pour du JSON). Sans
 * ce premier en-tête, chaque passage du flow échouait.
 */
export function enTetesDuWebhook(valeurDeCle: string): ReadonlyArray<{ cle: string; valeur: string }> {
  return [
    { cle: 'Content-Type', valeur: 'application/json' },
    { cle: 'Authorization', valeur: `Bearer ${valeurDeCle}` },
  ];
}

const TELEPHONE = '{{ person.phone_number }}';
const CHEMIN_MAX = 100;
const CHEMIN = /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$/;

/** Le chemin d'une donnée de l'événement déclencheur (`extra.checkout_url`) : des mots séparés par des points. */
export function cheminEvenementValide(chemin: string): boolean {
  return chemin.length <= CHEMIN_MAX && CHEMIN.test(chemin);
}

/** Ce que Klaviyo remplira pour une variable : une variable de profil, d'événement, ou le texte fixe tel quel. */
export function valeurKlaviyo(v: ValeurVariable): string {
  switch (v.kind) {
    case 'profil': return `{{ person.${v.cle} }}`;
    case 'evenement':
      if (!cheminEvenementValide(v.chemin)) throw new Error(`chemin d’événement invalide : ${v.chemin}`);
      return `{{ event.${v.chemin} }}`;
    case 'texte': return v.texte;
  }
}

/** Le corps à coller dans l'action Webhook. Lève sur un choix que le serveur refuserait. */
/**
 * L'empreinte du RÉGLAGE (le corps sans sa clé, variables Klaviyo non remplies), FNV-1a sur 32 bits : la clé la porte
 * pour qu'un réglage corrigé reparte tout de suite (relecture du 2026-12-04). Sans elle, un essai raté (case marketing
 * oubliée, variable vide) scellait la clé du contact, et l'essai corrigé, d'un autre corps, prenait 422
 * `idempotency_key_reused` pendant 24 h. Le même réglage garde la même clé : la garde des 24 h tient pour lui.
 */
function empreinteDuReglage(corpsSansCle: Record<string, unknown>): string {
  const texte = JSON.stringify(corpsSansCle);
  let h = 0x811c9dc5;
  for (let i = 0; i < texte.length; i += 1) {
    h ^= texte.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function avecCle(reference: string, corpsSansCle: Record<string, unknown>): Record<string, unknown> {
  return { idempotencyKey: `klaviyo:${TELEPHONE}:${reference}:${empreinteDuReglage(corpsSansCle)}`, ...corpsSansCle };
}

export function corpsDuFlow(choix: ChoixFlow): Record<string, unknown> {
  const destinataire = {
    phone: TELEPHONE,
    ...(choix.marketing ? { consent: 'opted_in', consentSource: SOURCE_ACCORD_KLAVIYO } : {}),
  };
  const { cible } = choix;
  if (cible.kind === 'scenario') {
    if (cible.code.trim() === '') throw new Error('scénario sans code');
    return avecCle(cible.code, {
      target: { scenario: cible.code },
      category: choix.marketing ? 'marketing' : 'utility',
      recipients: [destinataire],
    });
  }
  if (cible.id.trim() === '') throw new Error('modèle sans identifiant Meta');
  if (choix.valeurs.length !== cible.nbVariables) {
    throw new Error(`ce modèle porte ${cible.nbVariables} variable(s) et ${choix.valeurs.length} sont reliées`);
  }
  const params = choix.valeurs.map((v, i) => {
    const repli = (choix.replis[i] ?? '').trim();
    return { position: i + 1, source: { type: 'literal', value: valeurKlaviyo(v) }, ...(repli ? { fallback: repli } : {}) };
  });
  return avecCle(cible.id, {
    target: { template: { name: cible.name, language: cible.language } },
    recipients: [destinataire],
    ...(params.length > 0 ? { params } : {}),
  });
}

export function texteDuCorps(choix: ChoixFlow): string {
  return JSON.stringify(corpsDuFlow(choix), null, 2);
}
