/**
 * Qui lève un STOP, en une phrase pour l'opérateur : la table `LEVE_UN_STOP` de `src/crm/transition-consentement.ts`
 * (la fiche, la personne, l'import CSV case cochée, le bloc « Action » d'un scénario ; jamais l'action en masse). Une
 * seule phrase pour tous les endroits qui la disent : l'avertissement de l'action en masse et son compte après
 * (`web/lib/stops-gardes.ts`), et la page du oui d'un consentement posé en masse depuis Claude
 * (`src/mise-en-ligne/envois.ts`, B10, livraison 7g-4). Écrites chacune de leur côté, les deux premières avaient divergé,
 * et oubliaient toutes deux l'import et le scénario ; partagée ici, l'image de l'API la lit aussi.
 */
export function quiLeveUnStop(t: (fr: string, en?: string) => string): string {
  return t(
    'un STOP se lève depuis la fiche du contact, par la personne elle-même, par un import CSV case cochée ou par un scénario.',
    'a STOP is lifted from the contact’s record, by the person themselves, by a CSV import with the box ticked, or by a scenario.',
  );
}
