/** Les écrans de l'espace d'une agence, que son CSM ouvre à côté de son panneau : le serveur et la page lisent les mêmes adresses. */
export const CHEMIN_AGENCE = {
  clients: '/clients',
  marque: '/clients/marque',
  facturation: '/agence',
  equipe: '/admin',
  /** La fiche d'un client ; avec `formule`, la confirmation du changement de formule, son prix écrit. */
  client: (id: string, formule: string | null): string => `/clients?${new URLSearchParams({ client: id, ...(formule === null ? {} : { formule }) }).toString()}`,
} as const;
export type EcranAgence = keyof typeof CHEMIN_AGENCE;

/** La ligne d'un client dans la liste, que le CSM entoure. */
export const TESTID_CLIENT = (id: string): string => `client-${id}`;
