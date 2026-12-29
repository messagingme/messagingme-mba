/**
 * UN MESSAGE QUE LE CLIENT MODIFIE OU SUPPRIME SUR WHATSAPP, lu comme sur son téléphone. Meta l'annonce par un message de plus : `edit` porte le
 * texte corrigé, `revoke` rien, et les deux l'identifiant du message visé (`contentOf`, `src/webhooks/inbound.ts`, rangé dans `buttonPayload`).
 * Une seule règle pour l'Inbox et pour la mémoire de l'agent IA (`memoireDuFil`) : ils ne doivent pas lire deux fils différents.
 */
export interface MessageCorrigeable {
  direction: 'in' | 'out';
  type: string | null;
  body: string | null;
  buttonPayload?: string | null;
  metaMessageId?: string | null;
}

/** `masque` : ni affiché ni lu ; `supprime` : le client l'a retiré ; `null` : un message comme un autre. */
export type EtatDuMessage = 'masque' | 'supprime' | null;

/**
 * L'état de chaque message d'un fil, du plus ancien au plus récent. La correction prend la place du message corrigé et reste à son heure.
 * 🔴 L'original reste quand nous avons parlé entre les deux : notre réponse, à côté de la seule correction, n'aurait plus de sens. Il reste aussi
 * quand il porte un fichier, que la correction de sa légende ne porte pas.
 */
export function etatsDesMessages(messages: readonly MessageCorrigeable[]): EtatDuMessage[] {
  const etats: EtatDuMessage[] = messages.map(() => null);
  const versions = new Map<string, number[]>();
  let dernierEnvoi = -1;
  messages.forEach((m, i) => {
    if (m.direction === 'out') { dernierEnvoi = i; return; }
    const cible = m.type === 'edit' || m.type === 'revoke' ? m.buttonPayload ?? null : null;
    const connues = cible === null ? [] : versions.get(cible) ?? [];
    if (m.type === 'revoke') {
      for (const v of connues) if (etats[v] === null) etats[v] = 'supprime';
      if (connues.length > 0) etats[i] = 'masque';
      return;
    }
    const precedente = connues.at(-1);
    if (m.type === 'edit' && m.body && precedente !== undefined && precedente > dernierEnvoi && ['text', 'edit'].includes(messages[precedente]!.type ?? '')) {
      etats[precedente] = 'masque';
    }
    const cle = cible ?? m.metaMessageId ?? null;
    if (cle !== null) versions.set(cle, [...connues, i]);
  });
  return etats;
}
