// scripts/vitrine/privees.ts
// Les pages PRIVÉES de la vitrine : une proposition commerciale pour un client, derrière un mot de passe. Son contenu
// est chiffré dans la page (il ne s'ouvre qu'avec le mot de passe), et elle est fabriquée hors de ce dépôt, dans le
// dépôt du client. Elle ne fait pas partie du site public : ni en-tête ni pied du site, ni jumelle anglaise, ni plan du
// site, ni bouton des cookies. Les outils de la vitrine (`entete.ts`) et ses tests (`tests/vitrine-lecture.ts`)
// l'écartent par cette liste ; `tests/vitrine-privees.test.ts` vérifie qu'elle reste hors des moteurs de recherche.
export const DOSSIERS_PRIVES: readonly string[] = ['maaf/', 'msh/'];

/** Une page de `site/`, en chemin relatif (`maaf/index.html`), est-elle privée ? */
export const estPrivee = (chemin: string): boolean => DOSSIERS_PRIVES.some((d) => chemin.startsWith(d));
