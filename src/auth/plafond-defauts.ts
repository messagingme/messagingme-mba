/**
 * Les plafonds d'appels par défaut de l'API publique ; la configuration les reprend (`config.ts`).
 *
 * 🔴 Dans un fichier À PART, sans aucun import : `config.ts` les lit, et `plafond-espace.ts` dépend, par le refus du plafond
 * du jour (`src/offres/refus.ts`), d'un module qui lit la configuration. Rangés dans `plafond-espace.ts`, ils fermaient la
 * boucle d'imports, et le premier des deux modules chargé trouvait l'autre à moitié initialisé.
 */
export const PLAFOND_API_DEFAUT = { minute: 60, heure: 1000 } as const;
