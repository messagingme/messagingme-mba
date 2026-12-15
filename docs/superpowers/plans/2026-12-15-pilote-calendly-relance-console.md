# Plan : la relance Calendly dans la console (pilote Calendly du CSM, lot E)

## Ce qui existe

Les lots A à D du pilote sont en production. La relance des invités qui n'ont pas réservé (`calendly_sans_rdv`) se crée
par Claude seulement : l'écran Automation la montre, garde son réglage à l'enregistrement, et ne la propose pas à la
création. Ses décisions (relancée, a réservé, suspendue et sa cause) ne se lisent que par `get_calendly_state`. La route
des automations accepte déjà ce déclencheur et le juge (`validateTriggerConfig`, `validateTriggerReferences`, la boucle
refusée) ; le balayage, le claim et la page du oui ne changent pas.

## Ce que le lot change

1. **Le formulaire de la relance (Scénario > Automation > Autres).** Le déclencheur « pas de rendez-vous Calendly après
   une invitation » est offert dès qu'un compte Calendly est branché, comme les trois autres. Son réglage : le scénario
   d'invitation, son bloc (modèles et messages rapides, les seuls dont le bouton Calendly porte la marque du contact,
   pris dans la version publiée puis dans le brouillon ; le bloc d'une relance existante reste affiché), le délai (de 5
   minutes à 30 jours, 24 heures par défaut, bornes partagées avec le serveur dans `web/lib/partage/relance-calendly.ts`).
   Le scénario de relance doit différer de celui de l'invitation : l'écran le dit avant l'envoi. Une relance existante
   se modifie ici. Le texte d'aide dit ce que la relance fait et ne voit pas.
2. **Une automation allumée qu'on modifie prévient** (jaune du lot D, et son pendant pour la relance) : un rappel par
   date dont le délai, le côté ou le champ change rappelle de nouveau les contacts déjà rappelés dont la date est à venir ;
   une relance dont le délai, le scénario ou le bloc change déplace l'échéance des invitations en attente (passée depuis
   plus d'une heure, elles ne sont plus relancées).
3. **La carte Calendly montre les décisions** (Tools > Intégrations > Calendly) : sur sept jours, par état et par cause,
   puis jusqu'à vingt relances à regarder (suspendues, abandonnées, non parties, publiées restées sans issue), le même
   résumé que `get_calendly_state` (`PgRelancesCalendlyStore.resume`, fenêtre partagée). La route GET et les réponses des
   gestes le rendent ; la console lit une API d'avant comme « rien à montrer ».
4. **La doc** : `features.md` (les deux sections Calendly), les fiches d'aide qui en dérivent (empreintes), la vitrine,
   `documentation.md`, le journal, `todo.md` (les jaunes soldés), `wip.md`.

## Hors du lot

- Le besoin « agenda » du catalogue du CSM qui propose la relance : à relire par Julien, avec le banc rejouable (lot
  suivant du pilote).
- Retirer le bloc d'invitation en publiant le scénario (jaune du lot C), le plafond horaire de l'automation, une fenêtre de
  relance par campagne.
- Compter dans la console les invitations qu'un changement déplace : la page du oui de Claude le fait déjà.

## Méthode de livraison

En direct, puis une relecture indépendante du diff : un écran et une lecture posés sur des routes de production déjà en
place et déjà gardées (la création, le jugement du réglage et le balayage ne changent pas). Les critères se testent
(fonctions pures du formulaire, route sur le vrai serveur, e2e) ; les textes demandent un œil, d'où l'essai réel.

## Tests

- `web/lib/relance-calendly.test.ts` : les blocs d'invitation (publiés puis brouillon, types, doublons, bloc actuel
  absent), le délai et ses bornes, la configuration envoyée et relue, les libellés des décisions.
- `tests/http-integration-calendly.test.ts` : GET et gestes rendent le résumé de l'espace de la session, sur sept jours.
- `web/lib/declencheur-a-envoyer.test.ts` : le réglage d'une relance ne repart que s'il a changé à l'écran.
- `web/e2e/automations.spec.ts` : créer une relance (corps envoyé, sans anti-rebond), même scénario refusé avant l'envoi,
  modifier une relance allumée (avertissement), modifier un rappel allumé (avertissement).
- `web/e2e/integration-calendly.spec.ts` : la carte montre les décisions, et rien quand l'API n'en rend pas.
- Chaque garde vue rouge sans elle (mutations scriptées).

## Déploiement

Sans migration. La console lit une API sans `relances` comme « rien à montrer » et la création passe par une route déjà en
production : l'ordre du push et du déploiement est libre. Le déploiement (`migration=aucune`) apporte les décisions de la
carte et recharge l'aide.

## Essai réel qui clôt le lot

Sur la SANDBOX, le compte Calendly de l'essai 344 branché : Julien crée DEPUIS LA CONSOLE la relance « 10 minutes » sur le
scénario d'invitation, avec un scénario de relance d'essai, puis l'allume. Depuis son téléphone (+33633921577) : recevoir
l'invitation sans réserver ; dix minutes plus tard la relance arrive, et la carte Calendly dit « 1 relancée ». Puis il
change le délai de la relance allumée : l'avertissement s'affiche. Remettre : l'automation éteinte. Peut se jouer avec
l'essai 354.
