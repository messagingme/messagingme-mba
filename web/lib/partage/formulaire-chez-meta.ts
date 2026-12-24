/**
 * UN FORMULAIRE EST-IL SUR WHATSAPP, ET SOUS QUEL IDENTIFIANT ? Presque tous portent celui de Meta. Celui d'un espace qui n'a que le chat
 * de son site porte le nôtre (`site_` et trente-deux caractères), et celui de Meta à part, `metaId`, une fois ajouté à WhatsApp.
 * Partagé par l'API et la console.
 */
const PREFIXE = 'site_';

export const nouvelIdDeFormulaire = (hexadecimaux: string): string => `${PREFIXE}${hexadecimaux}`;

/** Né sans WhatsApp : c'est nous qui l'avons nommé, et rien de ce qui le touche ici ne concerne Meta. */
export const neSansMeta = (id: string): boolean => id.startsWith(PREFIXE);

/** L'identifiant d'un formulaire chez Meta, `null` s'il n'y est pas. 🔴 `metaId` rempli veut toujours dire « publié chez Meta ». */
export const idChezMeta = (f: { id: string; metaId?: string }): string | null => f.metaId ?? (neSansMeta(f.id) ? null : f.id);

/** Les formulaires publiés que WhatsApp peut ouvrir, sous leur identifiant chez Meta : ce qu'un modèle ou l'agent de Meta désignent. */
export const publiesChezMeta = <F extends { id: string; metaId?: string; status: string }>(formulaires: readonly F[]): F[] =>
  formulaires.flatMap((f) => {
    const id = f.status === 'PUBLISHED' ? idChezMeta(f) : null;
    return id === null ? [] : [{ ...f, id }];
  });
