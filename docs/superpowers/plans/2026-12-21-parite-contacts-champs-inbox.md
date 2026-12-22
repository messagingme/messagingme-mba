# Parité des deux CSM, lot 7 : les contacts, les champs et l'Inbox, faits par le CSM de la console

## Le constat

Il reste 84 écritures que le CSM de la console fait faire à la personne au lieu de les faire lui-même
(`ECRITURES_A_CARTOGRAPHIER`, `src/csm/console/cibles.ts`), alors que Claude Code les fait. Julien a choisi la famille
de tous les jours en premier (2026-12-21) : les contacts, les champs et l'Inbox.

## Les écritures du lot (onze)

- **Contacts** : `update_contact` (la fiche), `set_contact_field` (un champ d'une fiche), `block_contact` (bloquer ou
  débloquer).
- **Champs** : `update_field` (renommer un champ, ses options).
- **Conversations** : `assign_conversation` (à un membre ou au pot commun), `update_conversation` (traitée, archivée,
  signalée, urgente, lue), `transcribe_message` (transcrire un vocal, payé sur le crédit IA).
- **Réglages** : `update_inbox_settings` (l'Inbox), `set_ai_disclosure` (l'annonce de l'IA aux contacts),
  `set_optout_push` (la poussée des désabonnements).
- **Envoi** : `send_scenario_to_contact` (démarrer un scénario pour une personne, sur sa page du oui).

## Tâche 1 : les cartographier

Chaque écriture mène à l'écran où se voit son effet, avec le repère qui convient (la fiche ou la ligne du contact, la
ligne du champ, l'en-tête de la conversation, la section de l'Inbox, le réglage de l'annonce de l'IA, celui de la
poussée) ; un repère neuf dans `web/` s'ajoute avec son test et son e2e. Une écriture qui prépare un bouton du oui
(`send_scenario_to_contact`, `set_optout_push` si elle en prépare un) ouvre sa page, par la règle commune.
🔴 Ce que le lot ne change pas : l'accord avant d'écrire après une lecture de tiers, le consentement jamais déclaré à la
place de la personne (`send_scenario_to_contact` le déclare au clic de sa page, qui reste le geste de la personne), et
une écriture que la console refuse de montrer reste à faire faire. Une écriture qui coûte (la transcription, sur le
crédit IA) le dit avant de partir.

## Tâche 2 : la méthode et le panneau

Les libellés du panneau pour ces outils (« Je mets à jour la fiche », « J'assigne la conversation »…), et ce que la
variante console de la méthode dit de ces gestes s'il le faut ; `SKILL.md` reste sous ses 20 000 caractères.

## Tests

Les cibles et leurs repères (`tests/csm-cibles.test.ts`), la liste figée des outils de la console, les libellés, les e2e
des repères neufs. Gardes vues rouges par mutation ; avant le push : typecheck, lint, auto-attaque, la suite, `web/` et
l'e2e du panneau.

## Déploiement

Sans migration : l'API et la console ; le plugin seulement si un de ses fichiers change.

## Méthode de livraison

**Implémenteur par lot, avec une relecture indépendante et la revue du diff**, parce que ces écritures touchent les
fiches et les conversations des clients de nos clients (bloquer, clore, assigner, transcrire à leurs frais), et que
leurs gardes (l'accord, le consentement, le coût dit) ne se voient pas au compilateur.

**Essai réel qui clôt :** Julien, dans la console de la SANDBOX, sur sa propre fiche et sa propre conversation :
« mets le champ ville de ma fiche à Paris », « assigne ma conversation à Thomas puis marque-la traitée », « transcris
mon dernier vocal », « active l'annonce de l'IA » ; à chaque fois, l'écran s'ouvre et le changement s'y voit.
