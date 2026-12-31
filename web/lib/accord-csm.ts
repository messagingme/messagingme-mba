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

/**
 * 🔴 CE QUE L'ADMIN AUTORISE, EN CLAIR (essai du 2026-12-27 : l'accord ne montrait que le JSON de l'appel). Tiré des ARGUMENTS
 * de l'appel et des noms que le serveur a lus dans l'espace (`noms`, par identifiant ; absents d'une API d'avant), jamais des
 * mots du CSM : un texte de tiers qui l'influence ne raconte pas ici autre chose que ce qui partira. Des arguments coupés ou
 * illisibles ne donnent aucune ligne ; « Le détail » garde l'appel entier dans tous les cas.
 */
export function lignesDeLAccord(
  accord: { outil: string; arguments: string; objet?: string | null; noms?: Record<string, string> }, champsAnalyse: readonly ChampFiltrable[], t: Tr,
): LigneDAccord[] {
  let lu: unknown;
  try { lu = JSON.parse(accord.arguments); } catch { return []; }
  if (typeof lu !== 'object' || lu === null || Array.isArray(lu)) return [];
  const a = objet(lu);
  const noms = accord.noms ?? {};
  const nom = (id: unknown): string | undefined => (typeof id === 'string' && Object.hasOwn(noms, id) ? noms[id] : undefined);
  const champ = (cle: unknown): string | null => nom(cle) ?? enTexte(cle);
  const valeur = (v: unknown): string | null => (v === null || v === '' ? t('vide', 'empty')
    : typeof v === 'boolean' ? (v ? t('oui', 'yes') : t('non', 'no')) : enTexte(v));
  const lignes: LigneDAccord[] = [];
  const ligne = (libelle: string, v: string | null | undefined): void => { if (v !== null && v !== undefined) lignes.push([libelle, v]); };
  // Ce que l'appel change est déjà nommé par `objet` : ne pas le redire.
  const autre = (libelle: string, v: string | null | undefined): void => { if (v !== accord.objet) ligne(libelle, v); };

  const modele = objet(a.template);
  autre(accord.objet ? t('Nouveau nom', 'New name') : t('Nom', 'Name'), enTexte(a.name ?? a.label ?? a.nom ?? modele.name));
  ligne(t('Téléphone', 'Phone'), enTexte(a.phone));
  autre(t('Agent IA', 'AI agent'), nom(a.agent_id));
  if (typeof a.trigger_kind === 'string') {
    ligne(t('Déclencheur', 'Trigger'), declencheurEnMots(a.trigger_kind, objet(a.trigger_config), {
      champsAnalyse, champ: nom, scenario: (id) => nom(id) ?? id, action: () => undefined,
    }, t));
    ligne(t('Action', 'Action'), nom(objet(a.trigger_config).actionId));
  }
  autre(t('Scénario', 'Scenario'), nom(a.scenario_id) ?? nom(a.scenario));
  ligne(t('Modèle', 'Template'), enTexte(a.template_name));
  ligne(t('Texte', 'Text'), enTexte(objet(liste(modele.components).find((c) => String(objet(c).type).toUpperCase() === 'BODY')).text));
  if (accord.outil === 'create_field' && typeof a.type === 'string' && Object.hasOwn(USER_FIELD_KIND_LABELS, a.type)) {
    ligne(t('Type', 'Type'), t(...USER_FIELD_KIND_LABELS[a.type as UserFieldKind]));
  }
  if (typeof a.key === 'string') autre(t('Champ', 'Field'), champ(a.key));
  if (a.value !== undefined) ligne(t('Valeur', 'Value'), valeur(a.value));
  ligne(t('Message', 'Message'), enTexte(a.message));
  if (accord.outil === 'create_contact') {
    for (const f of liste(a.fields).slice(0, CHAMPS_MAX).map(objet)) { const cle = champ(f.key); if (cle !== null) ligne(cle, valeur(f.value)); }
  }
  const enListe = (v: unknown): string | null => enTexte(liste(v).map(champ).filter((x) => x !== null).join(', '));
  ligne(t('Champs vidés', 'Cleared fields'), enListe(a.clear_fields));
  ligne(t('Étiquettes posées', 'Tags added'), enListe(a.add_tags));
  ligne(t('Étiquettes retirées', 'Tags removed'), enListe(a.remove_tags));
  if (liste(a.contact_ids).length > 0) ligne(t('Contacts', 'Contacts'), String(liste(a.contact_ids).length));
  // Une automation naît éteinte, et `enabled` ne fait que préparer le bouton : l'accord n'allume rien.
  if (accord.outil === 'create_automation' || (accord.outil === 'update_automation' && a.enabled === false)) {
    ligne(t('État', 'Status'), t('éteinte, rien ne part', 'off, nothing is sent'));
  } else if (accord.outil === 'update_automation' && a.enabled === true) {
    ligne(t('État', 'Status'), t('à allumer : rien ne part avant votre clic sur son bouton', 'to be turned on: nothing is sent before you click its button'));
  }
  return lignes;
}
