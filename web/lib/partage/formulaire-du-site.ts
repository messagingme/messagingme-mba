/**
 * LE CHAT DU SITE SAIT-IL AFFICHER CE FORMULAIRE ? Il le dessine lui-même, depuis la structure que NOTRE base en garde : un formulaire
 * écrit en JSON ou créé dans WhatsApp Manager n'en a pas, un brouillon ne part nulle part. Une seule règle pour l'envoi
 * (`src/chat-site/formulaire.ts`) et pour l'avertissement d'un widget (`WidgetFormulaire`).
 */
interface Element { kind?: string; type?: string; options?: readonly string[] }

const A_CHOIX = ['dropdown', 'radio', 'checkbox'];

export function formulaireAffichable(f: {
  status: string;
  fields: readonly Element[];
  screens?: readonly { elements: readonly Element[] }[] | null;
}): boolean {
  const elements = f.screens ? f.screens.flatMap((e) => e.elements) : f.fields;
  return f.status === 'PUBLISHED' && elements.length > 0 && !elements.some((e) => A_CHOIX.includes(e.type ?? '') && !e.options?.length);
}
