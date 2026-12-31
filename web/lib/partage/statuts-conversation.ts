/**
 * Les statuts d'une conversation que le bloc Condition d'un scénario sait tester (champ système « Statut de la
 * conversation »), PARTAGÉS par le moteur (`src/workflow/conditions.ts`), la recette de Claude et l'éditeur de la console.
 *
 * Ce sont ceux de l'Inbox, avec ses définitions (`STATUT_SQL`, `src/inbox/store.pg.ts`). Ils ne s'excluent pas tous : une
 * conversation peut être urgente ET à traiter, donc « est » veut dire « porte ce statut ».
 */
export const STATUTS_CONVERSATION = ['a_traiter', 'en_attente', 'traitee', 'urgente', 'signalee', 'archivee'] as const;
export type StatutConversation = (typeof STATUTS_CONVERSATION)[number];
