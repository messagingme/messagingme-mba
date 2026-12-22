// scripts/vitrine/privees.ts
// Les pages PRIVÉES de la vitrine : une proposition commerciale pour un client, derrière un mot de passe. Les premières
// ont été faites à la main, hors de ce dépôt, dans celui du client : leur contenu est chiffré dans la page. `devis/` est la
// page de toutes les propositions créées dans `/ops` : elle ne contient rien, et demande tout à l'API une fois le mot de
// passe donné. Une page privée ne fait pas partie du site public : ni en-tête ni pied du site, ni jumelle anglaise, ni plan du
// site, ni bouton des cookies. Les outils de la vitrine (`entete.ts`) et ses tests (`tests/vitrine-lecture.ts`)
// l'écartent par cette liste ; `tests/vitrine-privees.test.ts` vérifie qu'elle reste hors des moteurs de recherche.

/** Celles qui portent leur contenu, donc chiffré. */
export const DOSSIERS_CHIFFRES: readonly string[] = ['maaf/', 'msh/'];
export const DOSSIERS_PRIVES: readonly string[] = [...DOSSIERS_CHIFFRES, 'devis/'];

/** Une page de `site/`, en chemin relatif (`maaf/index.html`), est-elle privée ? */
export const estPrivee = (chemin: string): boolean => DOSSIERS_PRIVES.some((d) => chemin.startsWith(d));
