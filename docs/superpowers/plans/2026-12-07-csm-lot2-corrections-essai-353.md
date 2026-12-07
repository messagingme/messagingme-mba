# CSM virtuel, lot 2 : les corrections de l'essai 353, avant la publication

L'essai 353 (2026-12-07, sur la SANDBOX) a joué les sept besoins de la compétence `accompagner` générée, Julien dans le
rôle du client. Ce que le CSM construit fonctionne en vrai (réservation et confirmation, tri des prospects, webhook,
rappel la veille, message d'absence, aiguillage Shopify). Mais il va trop vite et décide à la place du client : il met
en ligne sans le oui, il devine au lieu de demander, il ouvre les outils du client sans accord. Le détail, besoin par
besoin, vit dans le rapport privé de l'essai (`docs/prive/ESSAI-353-ECARTS.md`, non versionné).

Ce plan corrige la méthode et les besoins dans `src/csm/` (jamais dans la compétence générée), plus trois changements du
produit décidés par Julien. La publication (livraison 9 du plan `2026-12-03-csm-lot2-savoir-faire.md`) vient après.

## Les décisions de Julien (2026-12-07)

1. **Les prix de Meta se disent**, lus dans l'outil (`list_templates`, `create_template`), présentés comme le prix de
   Meta et non le nôtre, avec la date de la grille, pour la catégorie FINALE, et redits si Meta reclasse. La méthode
   s'aligne sur la compétence `regles-whatsapp`, qui l'exigeait déjà : les deux textes se contredisaient.
2. **Une page du oui pour mettre un agent IA en répondeur.** Le CSM ne peut plus le faire seul.
3. **Une date ambiguë est refusée à l'import**, avec la forme à écrire. Pas d'option « format français ».
4. **Le texte d'un modèle se lit depuis Claude** : corps, variables, en-tête, pied et boutons.
5. **La page du oui vaut pour tous les robots** : agent IA, scénario, agent de Meta, y compris
   `set_meta_agent_active` quand il ferait répondre l'agent de Meta à tous. L'équipe reste immédiate.
6. **Le répondeur « votre application » reste immédiat** depuis Claude, comme l'équipe (contre la recommandation de le
   passer au oui).
7. **La démo de la page Développeurs de la vitrine reste telle quelle**, avec son « C'est en place » juste après
   `set_default_responder` (contre la recommandation de la corriger).

## Livraisons

### A. La méthode et les besoins (`src/csm/`)

- **A1. Le oui avant toute mise en ligne.** Rien ne s'allume, ne s'active ni ne répond aux clients sans le clic du
  client : une automation par `update_automation` (préparée), un scénario répondeur par `propose_go_live`, un agent
  répondeur par la page de B1. Annoncer la préparation avant de l'appeler (« je prépare le bouton, rien ne part avant
  votre clic »). Sur un refus de Claude Code : dire ce que c'était, demander un oui dans la conversation, relancer une
  fois ; ne jamais demander au client de changer ses permissions. Après un changement du brouillon, préparer un nouveau
  bouton (l'ancien est refusé au clic).
- **A2. Itérer avant de construire un agent**, en trois tours : la solution et ses niveaux ; les choix du client (ce que
  l'agent doit savoir, ses questions, son ton, le sort des froids, qui reçoit les chauds) ; le résultat montré (les
  questions telles que l'agent les pose, deux conversations d'essai), puis « je le mets en ligne sur votre numéro ? ».
- **A3. Demander au lieu de deviner.** L'adresse du site et les pages à donner, jamais déduites du nom de l'espace ;
  chaque lien confié à un agent vérifié (il rend la page, pas une redirection vers l'accueil) ; l'agenda du client et
  son offre avant de recommander un outil ; un objet existant réutilisé dit ce qu'il cesse de faire, sinon on en crée un
  second ; un état se lit au moment de l'affirmer, jamais de mémoire.
- **A4. Les données et les outils du client.** Un outil du client branché dans Claude ne s'ouvre qu'avec son accord, pour
  le strict besoin ; aucune donnée d'une vraie personne en exemple ; un secret se colle dans la console, jamais dans la
  conversation ; écrire dans un outil du client demande son accord explicite.
- **A5. Les messages.** À un client qui vient d'écrire, un message rapide à bouton de lien plutôt qu'un modèle ; la
  catégorie FINALE de chaque modèle relue avant le oui, et la conséquence d'un marketing dite (accord attesté, ou
  message rapide) ; les prix selon la décision 1.
- **A6. Une compétence aiguillée garde la main**, ses annonces comprises (Shopify : dire le chemin avant la première
  commande, prévenir de la fenêtre de connexion et du compte à utiliser).
- **A7. Les tiers.** Le besoin `agenda` et la ligne Calendly du catalogue portent le chemin exact du jeton, les groupes
  de « Portées du jeton » à garder, et « un compte Calendly gratuit suffit ». La fiche publique « Brancher Calendly »
  (les groupes de droits) attend l'accord de Julien : c'est une page de la vitrine.
- **A8. La reprise.** Ce qui vit chez un tiers (le réglage de Make, par exemple) s'écrit dans l'espace, au nom ou à la
  description du webhook ; à la reprise, demander au client comment l'outil tiers est réglé avant de supposer.
- **A9. La forme.** Vouvoyer sans condition ; tout en français.
- **A10. Le catalogue.** La recette de relance (`relance_devis_panier`, niveaux 2 et 3) sans attente avant le premier
  envoi ; un webhook qui déclenche des envois porte un secret ; le délai entre deux relances, compté par contact, est dit
  comme tel ; un message d'absence ne recopie pas les horaires en dur.

### B. Le produit

- **B1. La page du oui met un agent IA en répondeur** (décision 2). Depuis Claude, désigner un répondeur qui fait parler
  un robot (agent, scénario, agent de Meta) se PRÉPARE : le changement part au clic, avec un récapitulatif (qui répond,
  à quels messages, ce que devient l'équipe). « L'équipe répond » reste immédiat, comme éteindre une automation. La
  console garde son geste direct : c'est déjà le clic d'un administrateur. La règle vaut pour TOUS les robots, agent IA,
  scénario et agent de Meta (décision de Julien du 2026-12-07, demandée après le besoin 5, où le CSM avait mis un
  scénario en répondeur seul).
- **B2. Le texte d'un modèle** (décision 4) : `get_template_status` rend, par langue, le corps avec ses variables,
  l'en-tête, le pied et les boutons (type, libellé, adresse).
- **B3. Une date ambiguë refusée à l'import** (décision 3) : un champ date ou date et heure dont la valeur ne se
  normalise pas n'est plus rangé brut ; l'aperçu et le rapport le disent par ligne, avec la forme à écrire
  (`2026-12-09 14:30`). Même chemin pour la console, l'API et `import_contacts`.
- **B4. Comprendre le refus du mode automatique** de Claude Code sur `update_automation` (allumage préparé, jugé
  « destructif ») : relire les annotations de l'outil et sa description, corriger si un indice trompe. **Conclu sans
  changement du produit** : aucun indice ne trompe, chaque écriture du MCP porte `destructiveHint: true` par décision de
  Julien du 2026-10-14 (la règle du répertoire de Claude, tenue par `tests/mcp-repertoire.test.ts`), donc le mode
  automatique la juge destructive, allumage préparé compris. Le remède est dans la méthode (étape 8 : dire ce que
  faisait l'appel, un oui dans la conversation, une seule relance, jamais un changement de permissions).
- **B5. La recette décrit le message rapide à bouton de lien** (trouvé en écrivant A5, 2026-12-07). La console sait
  poser un message rapide dont le bouton ouvre une adresse (le moteur l'envoie déjà, et ce bouton rattache une
  réservation Calendly au contact) ; la recette ne le décrit pas, si bien que le CSM n'avait qu'un modèle de Meta pour
  inviter un client qui vient d'écrire, avec la revue de Meta, le reclassement en marketing et l'accord exigé. La
  recette apprend `message.lien` (texte et adresse, exclusif des réponses rapides), dans les deux sens (écrire et
  relire), bornes annoncées dans le schéma. Le niveau « Simple » du besoin `agenda` s'en sert.
- **B6. Les jaunes de la relecture de la livraison 1**, faits dans la livraison 2 :
  1. la forme d'étape de `create_scenario` et `update_scenario` (`FORME_ETAPE`) et la page API des scénarios disent
     `lien` ; « 1024 with a file, quick replies or a link button » ;
  2. `lien` jugé à l'écriture par la règle du moteur (`problemeLienBouton` : port, adresse illisible, `{{`), dans la
     recette et à la relecture ;
  3. le test de borne vise `lien.texte` ; un bloc de la console à bouton de lien réécrit par Claude garde son id, son
     code et sa place ;
  4. `simulate_scenario` montre le bouton ;
  5. le niveau Simple de `agenda` : la réservation ne se rattache que si l'intégration Calendly est branchée ;
  6. le secret d'un webhook entrant : la personne clique « Générer un secret » dans la console (page Webhooks) et le
     colle dans son outil ; le CSM ne le pose pas par `set_incoming_webhook_secret`, qui le ferait passer par la
     conversation (règle A4) ;
  7. le répondeur hors horaires : les trois textes qui supposent encore les horaires dans le message, et la consigne
     « les écrire si la personne le veut » portée par la compétence, plus par un commentaire ;
  8. la relance : la vraie raison (seule une recette refuse une attente d'ouverture), la relance part à l'heure notée
     plus le délai, la ligne « le logiciel appelle » au niveau 3 seul ;
  9. `preview_site` peut cacher une redirection : un aperçu à une seule page, ou à pages identiques, s'ouvre ;
  10. avec B1 : le niveau « Agent à toute heure » passe par la page du oui, et l'étape 8 dit le libellé de chaque page ;
  11. l'en-tête de `tests/csm-recettes-serveur.test.ts` dit ce que le test prouve, et ce qu'il ne prouve pas.

### C. L'essai de clôture, puis la publication

- **C1.** Régénérer la compétence ; rejouer en CONFIGURATION VIERGE (un dossier hors du dossier personnel de Julien, une
  configuration de Claude Code sans `CLAUDE.md` global, sans crochets ni connecteurs du compte) les besoins 1 (invitation),
  2 (agent mis en ligne par la page du oui), 4 (réutilisation), 5 (répondeur) et la reprise complète (le nouveau bouton
  qui remplace l'ancien). L'essai de ce jour était biaisé : la séance chargeait la configuration de Julien.
- **C2.** La livraison 9 (publication du plugin), seulement après C1.

## Ce que le lot ne fait pas

Un aperçu de site qui signale « toutes les pages redirigent vers X », une relance unique par devis (et non par contact),
la fiche « Brancher Calendly » sans l'accord de Julien : au backlog (`todo.md`).

## Tests

- `tests/csm-methode.test.ts` : chaque règle de A1 à A9 présente dans la consigne générée, vérifiée dans les deux sens.
- Un test qui passe CHAQUE recette du catalogue par le validateur du serveur (celui de `create_scenario`) : il aurait
  refusé la recette de A10.
- B1 : l'action de mise en ligne (préparation, clic, refus pour un agent inactif, « équipe » immédiat), au banc PGlite
  pour le magasin ; B2 : la parité du schéma annoncé, un modèle à boutons ; B3 : une date française refusée et dite,
  une date ISO gardée.
- Avant chaque push : `npm test`, `npm run typecheck`, `npm run lint`, l'auto-attaque.

## Déploiement

A ne déploie rien (la compétence n'est pas publiée). B1, B2 et B3 partent par le workflow habituel ; B1 ajoute peut-être
une valeur d'action au oui : si une contrainte de la base la nomme, la migration part en `avant`. Le plugin se publie à la
main, en C2.

## Méthode de livraison

En direct pour A, B2, B3, B4 et B5, parce que ce sont des textes de méthode tenus par des gardes, une lecture d'outil, une
règle d'import qui ne fait que refuser et un bloc que le moteur envoie déjà : courts, réversibles par un commit, et la
production n'emprunte pas A avant la publication. Implémenteur par lot pour B1, parce qu'il touche la mise en ligne, un
chemin que la production emprunte (un clic qui fait répondre un robot aux clients) et qui porte des invariants (le oui
ne sert qu'une fois, il expire, le dernier préparé remplace les autres). Deux livraisons, une relecture indépendante
chacune : A et B5 d'abord (la méthode et la recette, qui vont ensemble : le besoin `agenda` écrit un bouton de lien),
puis B1 à B4 (le produit). L'essai réel qui clôt le lot : C1, les besoins rejoués en configuration vierge sur la
SANDBOX, dont un agent mis en ligne par la page du oui et vérifié sur le téléphone de Julien.
