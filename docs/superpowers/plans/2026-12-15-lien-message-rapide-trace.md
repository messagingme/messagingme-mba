# Le lien d'un message rapide, mesuré dans Mes tableaux (2026-12-15)

**Le besoin** (Julien) : dans Analytics > Mes tableaux, un bloc « message rapide » qui porte un bouton de lien ne
propose aucune mesure de clic. En WhatsApp, le bouton part avec l'adresse saisie, jamais par notre redirection `/r/`.
En RCS, il passe déjà par `/r/`, mais l'écran ne lit que les liens des blocs `rcs_message`.

## Tâches

1. **Envoi WhatsApp** (`src/workflow/envois-bloc.ts`) : l'adresse du bouton passe par `/r/<code>/<jeton du contact>`,
   avec le même code que la même adresse en RCS (`allocateRcs`, clé espace et adresse). Elle n'est pas tracée dans
   trois cas :
   - l'adresse saisie porte une variable, parce qu'un champ que le contact écrit lui-même ferait de notre domaine un
     redirecteur ouvert. L'exécuteur le dit par `sansVariable` ;
   - l'adresse est une page Calendly, qui garde sa marque de fiche ;
   - l'adresse n'est pas traçable (`estTracable`).

   Toute panne laisse partir l'adresse d'origine : on perd la mesure, jamais le message.
2. **Câblage** (`src/workflow/wiring.ts`) : le `TraceurLiensRcs` est monté une seule fois et partagé par le RCS et ce
   bouton, avec un seul cache. Il gagne une méthode `tracerAdresse`.
3. **Mesures** (`src/links/mesures.ts`) : `liensRcsDesNoeuds` lit aussi le lien d'un `quick_message`
   (`lienActif`), sous `lien:0`, avec les mêmes exclusions qu'à l'envoi. `getWorkflowNodeCounts` n'a pas à changer.
4. **Console** (`web/lib/mesures-scenario.ts`) : la mesure prend le libellé `lienTexte`.

## Tests

- L'envoi trace une adresse simple, avec le jeton.
- Il ne trace pas une adresse à variable, ni une page Calendly.
- Une panne du traceur garde l'adresse d'origine.
- `liensRcsDesNoeuds` lit le lien d'un message rapide (et pas un lien éteint, à variable ou Calendly).
- Le libellé de la console.

Chaque test se vérifie dans les deux sens.

## Méthode de livraison

**Implémenteur par lot, puis une relecture indépendante du diff**, parce que le lot touche le chemin d'envoi de
production (chaque message rapide à lien d'un scénario) et le fichier de câblage partagé `src/workflow/wiring.ts`.
Il crée aussi des liens `/r/` qui circulent dans des messages livrés, une porte à sens unique.

**L'essai réel qui clôt la feature** : après le déploiement de l'API, envoyer au numéro d'essai un scénario dont un
message rapide porte un lien, cliquer le bouton reçu sur le téléphone, puis voir le clic compté dans Mes tableaux.

## Déploiement

L'API d'abord (aucune migration), puis la console. Pendant la fenêtre, la console d'avant ignore simplement le
handle `lien:0` d'un message rapide, sous le repli « Lien 1 ».
