/**
 * Ce qu'un contact a lu d'un modèle WhatsApp (`conversation_messages.contenu` d'un message de type `template`). Écrit par
 * `src/inbox/contenu-modele.ts` à l'envoi, lu par la bulle de l'Inbox, la mémoire de l'agent IA et `get_messages`.
 *
 * 🔴 NI LIEN NI ADRESSE DE FICHIER. Un bouton tracé porte le jeton du contact : cliqué depuis l'Inbox, il compterait un clic
 * qu'il n'a pas fait. Et l'adresse d'un visuel de Meta expire.
 */
export interface ContenuDuModele {
  /** Le corps, avec les valeurs de CET envoi. */
  texte: string;
  /** L'en-tête texte. */
  titre?: string;
  /** Le fichier d'en-tête. `nom` : celui que le contact voit, seul un document en a un. */
  fichier?: { genre: 'image' | 'video' | 'document'; nom?: string };
  pied?: string;
  /** Les libellés, dans l'ordre du modèle. */
  boutons?: string[];
  cartes?: { texte: string; boutons: string[] }[];
}

/** Le même, avec le nom du modèle : ce que lit la bulle. */
export type ModeleRecu = ContenuDuModele & { nom: string | null };
