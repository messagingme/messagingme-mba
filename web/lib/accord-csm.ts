import type { ChampFiltrable } from './champs-fiche';
import { declencheurEnMots } from './declencheur-en-mots';
import { USER_FIELD_KIND_LABELS, type UserFieldKind } from './field-kinds';

type Tr = (fr: string, en?: string) => string;

/** Une ligne d'un accord : son libellé et sa valeur, montrés en texte seul. */
export type LigneDAccord = readonly [libelle: string, valeur: string];

const VALEUR_MAX = 300;
const CHAMPS_MAX = 10;
/** Une valeur de l'appel, sur une ligne et bornée : « Le détail » la porte entière. Rien pour une valeur qui ne s'écrit pas. */
const enTexte = (v: unknown): string | null => {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const s = String(v).replace(/\s+/g, ' ').trim();
  return s === '' ? null : s.length > VALEUR_MAX ? `${s.slice(0, VALEUR_MAX)}…` : s;
};
const objet = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {});
const liste = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

interface AccordALire { outil: string; arguments: string; objet?: string | null; destination?: string | null; noms?: Record<string, string> }

/**
 * 🔴 CE QUE L'ADMIN AUTORISE, EN CLAIR (essai du 2026-12-27 : l'accord ne montrait que le JSON de l'appel). Tiré des ARGUMENTS
 * de l'appel et des noms que le serveur a lus dans l'espace (`noms`, par identifiant ; absents d'une API d'avant), jamais des
 * mots du CSM : un texte de tiers qui l'influence ne raconte pas ici autre chose que ce qui partira. Ce qu'aucune ligne ne dit
 * est annoncé (« Autres réglages »), et « Le détail » garde l'appel entier dans tous les cas.
 *
 * 🔴 RIEN NE LÈVE : ces arguments sont ceux que le modèle a écrits, aucun serveur ne les a encore validés, et la console n'a
 * pas de garde de rendu. Une exception ici la ferait tomber entière, « Refuser » compris, à chaque rechargement (relecture du lot).
 */
export function lignesDeLAccord(accord: AccordALire, champsAnalyse: readonly ChampFiltrable[], t: Tr): LigneDAccord[] {
  try { return lire(accord, champsAnalyse, t); } catch { return []; }
}

function lire(accord: AccordALire, champsAnalyse: readonly ChampFiltrable[], t: Tr): LigneDAccord[] {
  const lu: unknown = JSON.parse(accord.arguments);
  if (typeof lu !== 'object' || lu === null || Array.isArray(lu)) return [];
  const a = objet(lu);
  const noms = accord.noms ?? {};
  // Les arguments déjà dits, et ce qui n'a pu se dire qu'en partie : la dernière ligne annonce le reste.
  const dits = new Set<string>(accord.destination ? ['url'] : []);
  let partiel = false;
  const arg = (cle: string): unknown => { dits.add(cle); return a[cle]; };
  const nom = (id: unknown): string | undefined => {
    if (typeof id !== 'string') return undefined;
    if (Object.hasOwn(noms, id)) return noms[id];
    partiel = true;
    return undefined;
  };
  const champ = (cle: unknown): string | null => (typeof cle === 'string' && Object.hasOwn(noms, cle) ? noms[cle]! : enTexte(cle));
  const vide = t('vide', 'empty');
  const valeur = (v: unknown): string | null => (v === null || v === '' ? vide
    : typeof v === 'boolean' ? (v ? t('oui', 'yes') : t('non', 'no')) : enTexte(v));
  const lignes: LigneDAccord[] = [];
  const ligne = (libelle: string, v: string | null | undefined): void => { if (v !== null && v !== undefined) lignes.push([libelle, v]); };
  // Ce que l'appel change est déjà nommé par `objet` : ne pas le redire.
  const autre = (libelle: string, v: string | null | undefined): void => { if (v !== accord.objet) ligne(libelle, v); };

  const cree = accord.outil === 'create_contact';
  const modele = objet(arg('template'));
  const composants = liste(modele.components);
  const estTexte = (c: unknown): boolean => String(objet(c).type).toUpperCase() === 'BODY';
  autre(accord.outil === 'send_template_to_contact' ? t('Modèle', 'Template')
    : accord.objet || accord.outil === 'update_contact' ? t('Nouveau nom', 'New name') : t('Nom', 'Name'),
  arg('name') === null ? vide : enTexte(arg('name') ?? arg('label') ?? arg('nom') ?? modele.name));
  ligne(t('Téléphone', 'Phone'), enTexte(arg('phone')));
  autre(t('Agent IA', 'AI agent'), nom(arg('agent_id')));
  if (typeof a.trigger_kind === 'string') {
    const config = objet(arg('trigger_config'));
    ligne(t('Déclencheur', 'Trigger'), enTexte(declencheurEnMots(String(arg('trigger_kind')), config, {
      champsAnalyse, champ: nom, scenario: (id) => nom(id) ?? id, action: () => undefined,
    }, t)));
    ligne(t('Action', 'Action'), nom(config.actionId));
  }
  autre(t('Scénario', 'Scenario'), nom(arg('scenario_id')) ?? nom(arg('scenario')));
  ligne(t('Modèle', 'Template'), enTexte(arg('template_name')));
  ligne(t('Texte', 'Text'), enTexte(objet(composants.find(estTexte)).text));
  if (composants.some((c) => !estTexte(c))) partiel = true;
  if (/^(create|update)_field$/.test(accord.outil) && typeof a.type === 'string' && Object.hasOwn(USER_FIELD_KIND_LABELS, a.type)) {
    ligne(t('Type', 'Type'), t(...USER_FIELD_KIND_LABELS[arg('type') as UserFieldKind]));
  }
  if (typeof a.key === 'string') autre(t('Champ', 'Field'), champ(arg('key')));
  if (a.value !== undefined) ligne(t('Valeur', 'Value'), valeur(arg('value')));
  ligne(t('Message', 'Message'), enTexte(arg('message')));
  if (cree) {
    const champs = liste(arg('fields'));
    if (champs.length > CHAMPS_MAX) partiel = true;
    for (const f of champs.slice(0, CHAMPS_MAX).map(objet)) { const cle = champ(f.key); if (cle !== null) ligne(cle, valeur(f.value)); }
  }
  const enListe = (v: unknown, dire: (x: unknown) => string | null = enTexte): string | null => enTexte(liste(v).map(dire).filter((x) => x !== null).join(', '));
  ligne(t('Champs vidés', 'Cleared fields'), enListe(arg('clear_fields'), champ));
  // `tags` ne pose des étiquettes qu'à la création d'une fiche ; ailleurs, il choisit des contacts.
  ligne(t('Étiquettes posées', 'Tags added'), enListe(cree ? arg('tags') : arg('add_tags')));
  ligne(t('Étiquettes retirées', 'Tags removed'), enListe(arg('remove_tags')));
  if (liste(a.contact_ids).length > 0) ligne(t('Contacts', 'Contacts'), String(liste(arg('contact_ids')).length));
  // `opt_in` atteste au nom de qui autorise : l'accord le dit, comme celle d'une boutique.
  if (cree && arg('opt_in') === true) ligne(t('Accord marketing', 'Marketing consent'), t('oui, déclaré en votre nom', 'yes, declared on your behalf'));
  if (accord.outil === 'activate_agent' && typeof a.active === 'boolean') {
    ligne(t('État', 'Status'), arg('active') === true ? t('Actif', 'Active') : t('Inactif', 'Inactive'));
  }
  // Une automation naît éteinte, et `enabled` ne fait que préparer le bouton : l'accord n'allume rien.
  if (accord.outil === 'create_automation' || (accord.outil === 'update_automation' && a.enabled === false)) {
    dits.add('enabled');
    ligne(t('État', 'Status'), t('éteinte, rien ne part', 'off, nothing is sent'));
  } else if (accord.outil === 'update_automation' && a.enabled === true) {
    dits.add('enabled');
    ligne(t('État', 'Status'), t('ne s’allume qu’à votre clic sur son bouton', 'turned on only when you click its button'));
  }
  // L'identifiant de ce que l'appel change est dit par `objet`.
  if (partiel || Object.keys(a).some((cle) => !dits.has(cle) && !(accord.objet && cle.endsWith('_id')))) {
    ligne(t('Autres réglages', 'Other settings'), t('dans « Le détail »', 'under “Details”'));
  }
  return lignes;
}
