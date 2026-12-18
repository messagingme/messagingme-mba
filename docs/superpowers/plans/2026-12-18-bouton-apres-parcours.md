# Plan : l'ancien bouton d'un modèle rejoue sa branche, une fois le scénario fini

Origine : MUTAC, 2026-12-17, conversation de M. Aidara. Le scénario `devis_avec_pdf` (lancé par un workflow HubSpot)
envoie le modèle `relance_pdf` à deux boutons : `btn:0` « Prendre RDV » mène au lien d'agenda, `btn:1` « Vous avez une
question ? » mène à « Je vous écoute ? » puis « Envoyer au MBA ». Le client clique `btn:1`, le parcours finit et rend la
main à l'agent de Meta ; douze secondes plus tard il clique `btn:0`. Aucun parcours n'attend ce clic : il part à la remise,
chez l'agent de Meta, comme le texte « Prendre RDV », et l'agent le transfère à un conseiller au lieu d'envoyer le lien.

## Décisions de Julien (2026-12-18)

- **30 jours** au plus entre l'envoi du modèle et le clic. Au-delà, le chemin d'aujourd'hui.
- **Un conseiller qui tient la conversation la garde** : la branche ne joue pas, le clic lui arrive comme aujourd'hui
  (la règle du clic sur une publicité ou sur la bulle, `sauf_operateur`).
- **Scénario republié depuis l'envoi** : la branche du bouton dans la version publiée du jour, si le bloc envoie encore
  ce modèle. Sinon (autre modèle, bouton sans flèche), le chemin d'aujourd'hui.
- **Un autre parcours tient déjà le client** (agent IA répondeur, scénario qui attend) : il reçoit le clic comme
  aujourd'hui, lu comme une réponse écrite. L'ancien bouton ne coupe pas une conversation en cours.
- **Le double appui** (relecture du lot) : le même bouton repris moins de 2 minutes après le premier est ignoré, rien ne
  part ; plus tard, il rejoue sa branche.
- **L'équipe garde la conversation même son délai de reprise écoulé** (relecture du lot) : la branche ne joue pas.

## Choix techniques (tranchés ici)

- **Un type de lancement neuf, `bouton_apres_parcours`**, dans la table (`src/workflow/lancements.ts`) : reprise
  `sauf_operateur` (décision), étiquettes publiées (un client, un clic), graphe publié (décision), fenêtre levée (le clic
  est un message entrant, il ouvre la fenêtre), session remplacée `interrompue`, gelé hors offre (un scénario du client),
  garde marketing `accord_fiche` (le parcours d'origine n'est pas relu : la règle la plus stricte, un modèle Marketing de
  la branche n'y part qu'à une fiche `opted_in`), tous les rayons (le clic rejoue le scénario qui a envoyé, quel qu'il
  soit), `cede` devant un parcours d'événement. Départ `bloc`, sur la CIBLE de la flèche du bouton, le clic inscrit comme
  déjà reçu (`messageDeclencheur`).
- **Un module, `src/workflow/bouton-apres-parcours.ts`**, appelé par `avanceDuParcours` (`src/webhooks/workflow-advance.ts`)
  quand aucun parcours n'attendait le contact et que l'exécuteur n'a pas pris le message. Dépendance REQUISE. Rend `true`
  quand la branche est partie : la remise laisse alors le message. Toute autre issue rend `false`, le chemin d'aujourd'hui.
- **Les gardes, dans l'ordre** : un clic `btn:` ou `card:` qui cite un message, ni réaction, ni formulaire, ni signal de
  bloc, ni redélivrance ; puis UNE requête (`src/workflow/bouton-apres-parcours.pg.ts`) : le bloc qui a envoyé le message
  cité À CE contact (mesure `sent`) et quand, le modèle parti (`conversation_messages.template_name`), un parcours du contact
  en cours (attend ou dort), un parcours d'événement de ce scénario pour ce contact. Refus si : message inconnu, plus de
  30 jours, parcours en cours, scénario d'événement (ses variables ne renaissent pas : l'origine est déjà née, 0300).
  Puis le graphe publié : le bloc existe, c'est un bloc template, il envoie le modèle parti (nom sans espaces), une flèche
  part de ce bouton. Puis le double appui (ce bouton de ce bloc mesuré `reply_button` pour ce contact depuis moins de
  2 minutes : pris, rien ne part). Puis le lancement (offre, rayon, conseiller, désabonnement et numéro délié par les
  gardes habituelles de `runFrom` et `apply`). Parti : la mesure `reply_button` du bloc (best-effort), comme un clic d'un
  parcours qui attend. Le modèle parti ne se lit que d'un envoi de SCÉNARIO (origine `scenario`) : le premier modèle d'un
  événement, envoyé par le moteur de campagne, garde sa mesure `sent` même quand son parcours n'est pas né. Le crédit
  WhatsApp qui refuse après un effet de la branche (`CreditWhatsappRefusApresEffets`) : le message est pris.
- **Index** : chaque sous-requête suit un index existant (`idx_wf_node_events_message`, `conversation_messages_wamid_uidx`,
  `workflow_runs_actif_idx`, `workflow_runs_evenement_idx`), prédicats repris mot pour mot. Aucune migration.
- **Non couverts** : les messages rapides et les menus d'une Question (ce lot ne vise que les modèles) ; un clic qui
  arrive en `standby` (le contact sur la liste de l'agent de Meta, ou l'audience « tout le monde » sans le routage des
  réponses aux modèles), qui n'atteint jamais l'avance ; la langue du modèle, que `conversation_messages` ne garde pas.

## Tests

- `tests/bouton-apres-parcours.test.ts` : chaque garde vue rouge puis verte (message inconnu, délai, parcours en cours,
  événement, autre modèle, bouton sans flèche, réaction, redélivrance, texte), le départ sur la cible avec le message
  déclencheur, la mesure seulement quand c'est parti, un refus du lancement qui rend `false`.
- `tests/workflow-advance-gele.test.ts` ou voisin : `avanceDuParcours` appelle la relance seulement sans parcours en
  attente, et rend `true` quand elle part.
- `tests/workflow-lancements.test.ts` : la ligne neuve dans chaque table (reprise sur le vrai fil, publication, graphe,
  fenêtre, rayons, gel, garde marketing).
- `tests/integration/bouton-apres-parcours.integration.test.ts` : la requête sur une vraie base (CI), espace étranger,
  autre contact, statuts, événement.
- Le cas MUTAC de bout en bout sur le vrai exécuteur : parcours fini par `vers_mba`, clic sur l'autre bouton, le lien
  part, le fil repris à l'agent de Meta puis rendu.

## Déploiement

Aucune migration : `gh workflow run deploy-scaleway.yml --ref main -f migration=aucune`, après la CI lue job par job, sur
l'approbation de Julien. Rien côté console ni plugin.

## Méthode de livraison

**Implémenteur par lot + revue humaine du DIFF**, en un seul lot, parce que le chemin est celui de chaque message entrant
en production : il envoie des messages qui ne se rappellent pas, il reprend le fil à l'agent de Meta, et il porte des
invariants invisibles (la règle « un parcours tient le fil », la garde marketing figée, la place unique d'un parcours
d'événement). Une relecture indépendante unique à la fin du lot, rayon de souffle compris. L'essai réel qui clôt la
feature : depuis le téléphone de Julien, sur la SANDBOX, un modèle à deux boutons ; un clic sur le second finit le
parcours, puis un clic sur le premier fait partir SA branche, vu dans la conversation et dans le parcours du contact.
