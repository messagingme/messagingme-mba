import { formulaireAffichable } from '../../web/lib/partage/formulaire-du-site';
import type { FlowRow } from '../flow/store.pg';
import { texteSain } from '../lib/couper';
import { isChoiceFieldType, libelleDEcran, libelleFinal, titreDEcran, type FlowElement, type FlowFieldEl, type FlowFieldType, type FlowScreenDef } from '../meta/flow-json';

/**
 * LE FORMULAIRE DU SITE. WhatsApp affiche un formulaire et en juge la saisie ; sur le site, c'est nous. Le panneau guide le
 * visiteur, ce fichier décide : une réponse n'est gardée que si elle suit le formulaire que NOUS relisons.
 *
 * Ce qui sort d'ici a la forme du retour de Meta (une clé par champ, un champ masqué ou laissé vide ABSENT) : le rangement de la
 * fiche, les conditions du scénario et l'Inbox lisent la même chose quel que soit le canal.
 */
export interface EcranDuSite { titre: string; bouton: string; elements: FlowElement[] }

export type ReponsesDuFormulaire = Record<string, string | boolean | string[]>;

/** Un formulaire tel que le panneau l'affiche, ou pourquoi il ne le peut pas. Un ancien formulaire simple a un écran, fait de ses champs, et parfois pas de `ref`. */
export function formulaireDuSite(f: FlowRow | null): { ref: string | null; ecrans: EcranDuSite[] } | { refus: string } {
  if (f === null) return { refus: 'ce formulaire n’existe pas dans cet espace' };
  if (f.status !== 'PUBLISHED') return { refus: 'ce formulaire n’est pas publié' };
  if (!formulaireAffichable(f)) return { refus: 'le chat du site n’affiche pas un formulaire écrit en JSON ou créé dans WhatsApp Manager' };
  const ecrans: readonly FlowScreenDef[] = f.screens ?? [{ elements: f.fields.map((c) => ({ kind: 'field' as const, ...c })) }];
  return {
    ref: f.ref,
    ecrans: ecrans.map((e, i) => ({
      titre: titreDEcran(f.name, e.title),
      bouton: i === ecrans.length - 1 ? libelleFinal(f.cta) : libelleDEcran(e.cta),
      elements: e.elements,
    })),
  };
}

/** Les longueurs que WhatsApp impose à une saisie : un champ court, un champ long. */
const COURT = 80;
const LONG = 600;

const FORMES: Partial<Record<FlowFieldType, RegExp>> = {
  email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  phone: /^(?=(?:\D*\d){6})[+\d\s()./-]+$/,
  number: /^-?\d+(?:[.,]\d+)?$/,
  passcode: /^\d+$/,
  date: /^\d{4}-\d{2}-\d{2}$/,
};

/** Ce que vaut un champ : `undefined` s'il est laissé vide, `null` si ce qu'on en dit ne suit pas ses règles. */
function valeurDe(champ: FlowFieldEl, brut: unknown): string | boolean | string[] | undefined | null {
  if (brut === undefined || brut === null) return undefined;
  if (champ.type === 'optin') return typeof brut === 'boolean' ? brut : null;
  const options: readonly unknown[] = champ.options ?? [];
  if (champ.type === 'checkbox') {
    if (!Array.isArray(brut) || new Set(brut).size !== brut.length || !brut.every((v) => options.includes(v))) return null;
    return brut.length === 0 ? undefined : brut;
  }
  if (typeof brut !== 'string') return null;
  if (isChoiceFieldType(champ.type)) return brut === '' ? undefined : options.includes(brut) ? brut : null;
  const texte = texteSain(brut);
  if (texte === '') return undefined;
  if (texte.length > (champ.type === 'textarea' ? LONG : COURT) || FORMES[champ.type]?.test(texte) === false) return null;
  // Un 31 février a la forme d'une date : Postgres ou un appel API le refuserait plus loin, sans personne pour le corriger.
  if (champ.type === 'date' && new Date(`${texte}T00:00:00Z`).getUTCDate() !== Number(texte.slice(8))) return null;
  return texte;
}

/** Cet élément se montre-t-il, vu ce qui est déjà rempli ? Un accord jamais touché vaut « non coché ». */
function visible(el: FlowElement, valeurs: ReadonlyMap<string, unknown>): boolean {
  const si = el.visibleIf;
  if (!si) return true;
  const lue = valeurs.get(si.fieldKey) ?? (typeof si.value === 'boolean' ? false : undefined);
  return (lue === si.value) === (si.op === 'eq');
}

/**
 * Les réponses à garder, ou `null` si une seule ne suit pas le formulaire. Une condition ne lit que ce qui est gardé : un champ masqué
 * ne montre rien, même renvoyé. Une clé inconnue est ignorée, comme `processFlowCompletions` ignore ce qui n'est pas dans son réglage.
 */
export function validerReponse(ecrans: readonly Pick<EcranDuSite, 'elements'>[], brut: Readonly<Record<string, unknown>>): ReponsesDuFormulaire | null {
  const valeurs = new Map<string, string | boolean | string[]>();
  for (const el of ecrans.flatMap((e) => e.elements)) {
    if (el.kind !== 'field' || !visible(el, valeurs)) continue;
    const v = valeurDe(el, Object.hasOwn(brut, el.key) ? brut[el.key] : undefined);
    if (v === null || (el.required && (v === undefined || v === false))) return null;
    if (v !== undefined) valeurs.set(el.key, v);
  }
  return Object.fromEntries(valeurs);
}
