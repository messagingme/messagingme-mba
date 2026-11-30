import { fieldsOfScreens, type FlowFieldType, type FlowScreenDef } from '../meta/flow-json';
import { FlowJsonInvalidError } from '../meta/flows';
import { MetaApiError } from '../meta/errors';
import { classerErreurMeta } from '../api/refus-meta';
import { couperSansDemi } from '../lib/couper';

/** Une condition d'affichage telle que Claude la lit et l'écrit : son champ source par son libellé. */
export interface ConditionLisible { field: string; op: 'eq' | 'neq'; value: string | boolean }

/** Un élément d'écran tel que Claude le lit et l'écrit ; une image, par sa seule présence. */
export type ElementLisible =
  | { kind: 'heading' | 'subheading' | 'body' | 'caption'; text: string; visible_if?: ConditionLisible }
  | { kind: 'image'; visible_if?: ConditionLisible }
  | {
    kind: 'field'; label: string; type: FlowFieldType; required: boolean; options?: string[]; save_to: string;
    visible_if?: ConditionLisible;
  };

export interface EcranLisible { title?: string; cta?: string; elements: ElementLisible[] }

/**
 * LES ÉCRANS D'UN FORMULAIRE TELS QUE CLAUDE LES LIT (lot 1 du CSM virtuel, B10, livraison 7c) : la forme que
 * `create_whatsapp_form` accepte, pour qu'une modification renvoie ce qu'elle a lu. Une condition nomme son champ source
 * par son libellé, un champ dit où sa réponse s'écrit (`save_to`, le rangement du formulaire), une image ne se lit que par
 * sa présence (son fichier ne passe pas par la conversation). La page du oui de la publication montre cette lecture.
 */
export function ecransLisibles(screens: readonly FlowScreenDef[], mapping: Readonly<Record<string, string>>): EcranLisible[] {
  const libelles = new Map(fieldsOfScreens([...screens]).map((f) => [f.key, f.label]));
  return screens.map((s) => ({
    ...(s.title !== undefined ? { title: s.title } : {}),
    ...(s.cta !== undefined ? { cta: s.cta } : {}),
    elements: s.elements.map((e): ElementLisible => {
      const condition = e.visibleIf
        ? { visible_if: { field: libelles.get(e.visibleIf.fieldKey) ?? e.visibleIf.fieldKey, op: e.visibleIf.op, value: e.visibleIf.value } }
        : {};
      if (e.kind === 'image') return { kind: 'image', ...condition };
      if (e.kind === 'field') {
        return {
          kind: 'field', label: e.label, type: e.type, required: e.required, ...(e.options ? { options: e.options } : {}),
          save_to: mapping[e.key] ?? e.key, ...condition,
        };
      }
      return { kind: e.kind, text: e.text, ...condition };
    }),
  }));
}

/** Un formulaire porte-t-il une image ? Elle ne passe pas par la conversation : il se modifie alors dans la console. */
export const porteUneImage = (screens: readonly FlowScreenDef[] | null): boolean =>
  (screens ?? []).some((s) => s.elements.some((e) => e.kind === 'image'));

/** Un refus de Meta, classé comme ailleurs (`classerErreurMeta`) : le contenu refusé, ou le jeton de l'espace. */
export interface RefusDeMeta { code: 'meta_rejected' | 'meta_auth_failed'; message: string }

const net = (s: string, max: number): string => couperSansDemi(s.replace(/\s+/g, ' ').trim(), max);

/**
 * Ce que Meta répond quand il REFUSE un formulaire (sa validation, ou un 4xx définitif : un formulaire rattaché à un
 * modèle approuvé ne se retire pas), dit tel quel ; un jeton refusé, dit à part (le formulaire n'y est pour rien) ; `null`
 * pour tout le reste, une panne passagère comprise, qui lève. 🔴 La phrase se coupe sans demi-caractère : elle entre en
 * base (jsonb). Les outils et le oui la traduisent chacun dans sa forme.
 */
export function refusDeMetaFormulaire(err: unknown): RefusDeMeta | null {
  if (err instanceof FlowJsonInvalidError) return { code: 'meta_rejected', message: `Meta refuse le formulaire : ${net(err.message, 400)}` };
  if (!(err instanceof MetaApiError)) return null;
  const classe = classerErreurMeta(err);
  if (classe.code === 'meta_auth_failed') {
    return { code: 'meta_auth_failed', message: 'Meta refuse le jeton de l’espace : le numéro WhatsApp est à reconnecter dans la console' };
  }
  if (classe.code === 'meta_rejected' && err.httpStatus >= 400 && err.httpStatus < 500) {
    return { code: 'meta_rejected', message: `Meta a refusé : ${net(err.userMessage ?? err.message, 300)}` };
  }
  return null;
}
