# Les vocaux de l'agent IA : transcrits avant son tour (2026-12-10)

**Constat** (Julien, essai Eduservices) : l'agent IA ne comprend pas un message vocal. Sa mémoire lit `body`, qui vaut
`[audio]` pour un vocal ; la transcription n'existe que sur le bouton de l'Inbox, à la demande.

**Décision de Julien** : brancher la transcription automatique des vocaux pour l'agent, sur le crédit IA de l'espace,
comme la transcription de l'Inbox.

## Tâches

1. `src/inbox/store.pg.ts` : `vocauxSansTranscription(tenant, waId, depuis, limite)` (les vocaux REÇUS, sans
   transcription, depuis une borne, les plus récents d'abord) ; `messagesDepuis` rend aussi `transcription`.
2. `src/agent/vocaux.ts` : `transcrireVocauxPourAgent`, une passe bornée (24 h, trois vocaux) qui transcrit chacun par
   `transcrireMessage` (crédit, débit, idempotence : le module de l'Inbox) ; une panne ou un crédit épuisé se journalise
   et ne fait jamais échouer le tour.
3. `src/agent/memoire.ts` : un message REÇU qui porte une transcription entre en mémoire par elle, plus `[audio]`.
4. `src/agent/run-turn.ts` : la dépendance optionnelle `transcrireVocaux`, appelée juste avant `lireConversation`.
5. `src/worker.ts` : son câblage, seulement si la clé du Gateway et le modèle de transcription sont posés.

## Tests

`tests/agent-vocaux.test.ts` (la passe : bornes, panne avalée, aucun appel sans vocal) ; `tests/agent-memoire.test.ts`
(un vocal transcrit entre par sa transcription ; un vocal sans transcription garde `[audio]`) ; `tests/agent-run-turn`
(la passe a lieu avant la lecture de la conversation). Le cas mémoire vérifié dans les deux sens.

## Méthode de livraison

**Implémenteur par lot + revue humaine du diff**, parce que le lot touche un chemin que la production emprunte (le tour
de l'agent, qui envoie) et un débit du crédit du client : une relecture indépendante en fin de lot, puis déploiement de
l'API et des workers. Essai réel qui clôt le lot : un vocal envoyé à l'agent de Pigier Paris depuis le téléphone de
Julien, et la réponse de l'agent qui en reprend le contenu.
