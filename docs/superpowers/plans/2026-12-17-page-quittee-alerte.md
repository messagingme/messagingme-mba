# La page quittée pendant la fenêtre de Meta : une fenêtre sans retour, alertée comme le contact perdu

Constat (sonde en lecture seule du 2026-12-17, espace warxg3, ACTIFF TRANSPORT, venu par ChatGPT) : trois fenêtres de Meta
ouvertes en coexistence, trois `numero.fenetre_quittee`, aucun `numero.contact_perdu`. La deuxième page s'est déchargée à
17 h 42 min 16 s, la minute où Meta disait au client « association réussie » : le code n'avait plus de page où arriver.
Le client a écrit au support à 17 h 48 ; Julien n'avait reçu aucune alerte, le client aucun e-mail d'aide, et
`watch_whatsapp_connection` ne disait rien à l'assistant qui attendait. Le signal `fenetre_quittee` (lot A du plan
`2026-12-17-tunnel-fenetre-meta.md`) n'était qu'une ligne de journal. Le client s'est relié seul à 17 h 53 depuis la
console, en rouvrant la fenêtre (Meta n'a redemandé que la confirmation).

Une page quittée fenêtre ouverte est une fenêtre sans retour, comme le contact perdu : le code de Meta, s'il vient, n'a
plus de page où arriver. Elle en prend donc les trois suites.

## Tâches (serveur seul)

1. `journaliserEtape` (`src/http/embedded-signup.ts`) : après la trace de `fenetre_quittee`, la même suite que
   `signalerContactPerdu` (e-mail d'aide qui compte, alerte Telegram), par une fonction commune. La retenue de l'alerte
   est la MÊME clé que le contact perdu : une alerte par espace et par demi-heure, quelle que soit la cause. Le texte de
   l'alerte dit la cause.
2. Le compte de l'e-mail d'aide (`compter`) et l'heure lue par l'attente de Claude (`fenetreSansRetour`) prennent les
   deux actions (`ACTIONS_SANS_RETOUR`) : `PgAuditStore.derniere` et `compterDepuis` acceptent une liste d'actions.
3. La phrase de `watch_whatsapp_connection` (`FENETRE_SANS_RETOUR`) nomme aussi la page quittée.
4. `ACTIONS_ECHEC` (bilan de `/ops`, onglet « Connexions ») compte la page quittée.
5. Aucun changement de la console : le journal garde déjà le navigateur de chaque requête (`agent_utilisateur`, 0351),
   d'où le téléphone se lira au prochain cas.

Tests : la route `/etape` sur `fenetre_quittee` (trace, alerte, aide appelée ; retenue partagée avec le contact perdu ;
les autres étapes n'alertent toujours pas) ; l'intégration (`derniere` et `compterDepuis` sur deux actions).

## Méthode de livraison

**Implémenteur par lot + revue humaine du diff**, en direct, une relecture indépendante en fin de lot. Raison : la route
est empruntée par chaque connexion de numéro en production, et l'e-mail d'aide part chez le client (il ne se rappelle
pas) ; le risque est le bruit (une page simplement fermée alerte aussi), borné par la retenue d'une demi-heure et
l'occasion unique de l'e-mail.

Déploiement : l'API seule, sans migration (aucune colonne, aucune table). La console n'a rien à attendre.

**L'essai réel qui clôt** : sur la SANDBOX sans numéro (ou un espace d'essai), ouvrir la fenêtre de Meta en coexistence
puis fermer l'onglet de la page : une alerte Telegram « page quittée » arrive, la ligne `numero.fenetre_quittee` est au
journal ; rouvrir et refermer une deuxième fois dans la demi-heure : pas de seconde alerte, l'e-mail d'aide part aux
admins.
