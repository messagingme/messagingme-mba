<!-- GÉNÉRÉ depuis src/csm/ par scripts/csm/consigne.ts (dépôt messagingme-mba) : ne pas modifier à la main. -->

### Répondre avec les données du client (`donnees_du_client`)

Ce que la personne dit :

- « Mes clients demandent où en est leur commande, et mon agent ne sait pas répondre. »
- « Je voudrais que mon agent sache à qui il parle. »
- « Brancher mon CRM à l’agent IA. »
- « Que les conversations WhatsApp arrivent dans mon CRM. »
- « Mon agent devrait reconnaître un client qui a déjà acheté. »

Les questions de découverte :

- Que doit savoir votre agent de la personne qui écrit : ses commandes, ses rendez-vous, son contrat, son conseiller, ses factures ?
- Où vivent ces informations : votre boutique (laquelle), votre CRM (lequel, et avec quelle offre ?), un outil fait pour vous ?
- L’agent doit-il seulement lire, ou aussi écrire chez vous : une note de chaque conversation, un nouveau prospect, une mise à jour de la fiche ?
- Vos clients y sont-ils retrouvables par leur numéro de portable, et sous quelle forme est-il noté (avec l’indicatif, avec des espaces) ?
- Qui, chez vous, peut créer une clé d’API dans cet outil : un administrateur, votre développeur ?
- Que l’agent ne doit-il jamais dire, même s’il le lit : un montant, une note interne ?

Son outil : quand le besoin passe par son CRM, demandez quel outil la personne utilise, et avec quelle offre, puis lisez sa ligne dans `outils-du-client.md`, dans le dossier de cette compétence, avant de proposer un niveau : elle dit comment le brancher, et ce qu’il ne sait pas faire.

#### Niveau 1 : La fiche. Offre Free (gratuite)

- La solution : Votre agent IA lit la fiche du contact avant de répondre : son nom, ce que vous y avez rangé, ce que ses conversations passées ont appris, et, si votre boutique Shopify est branchée, ses commandes récentes et le lien de suivi de son dernier colis. « Où en est ma commande ? » reçoit une vraie réponse.
- Les prérequis, chacun vérifié par sa lecture :
  - Un agent IA actif, qui répond à vos clients (`list_agents`).
  - Du crédit IA : sans crédit, l’agent ne répond plus et passe la conversation à l’équipe (`get_credit`).
- Ce que vous faites, dans l’ordre : `get_agent`, `get_shopify_state`, `set_agent_tools`, `update_agent`, `test_agent`.
- Ce que la personne fait :
  - Dire ce que l’agent doit savoir de la personne qui écrit, et ce qu’il ne doit jamais en dire.
  - Relire la consigne de l’agent avant qu’elle ne s’applique : elle agit aussitôt sur les vraies conversations.
- Ce qui part au oui : rien, aucun bouton.
- Le test : Au bac à sable, la fiche est celle d’un inconnu : l’agent doit répondre sans rien inventer. La vraie lecture se constate sur une vraie conversation, par exemple la personne qui écrit de son téléphone après une commande d’essai, relue ensuite avec sa fiche. Ses outils : `test_agent`, `list_conversations`, `get_conversation`, `get_contact`.
- Ses limites :
  - L’agent ne sait que ce que porte la fiche : un client que la boutique n’a pas relié à son numéro n’y a pas de commandes.
  - Les commandes viennent de la boutique Shopify branchée, les plus récentes seulement ; celles d’une autre boutique passent par le connecteur d’API.
  - Chaque échange de l’agent consomme du crédit IA, les essais au bac à sable aussi.
- Pour le retoucher seul : la fiche d’aide « Donner des outils à un agent IA » (https://app.messagingme.fr/aide/agent-ia-outils/).

#### Niveau 2 : Son CRM, en lecture. Offre Solo (15 € HT par mois, essai de 7 jours sans carte)

- La solution : Votre agent IA retrouve le client dans votre CRM par son numéro, et répond avec ce que vous savez de lui : son conseiller, ses affaires en cours, son dernier rendez-vous, ses factures. Il interroge votre CRM au moment où la question se pose, sans rien recopier.
- Les prérequis, chacun vérifié par sa lecture :
  - Un agent IA actif, qui répond à vos clients (`list_agents`).
  - Du crédit IA : sans crédit, l’agent ne répond plus et passe la conversation à l’équipe (`get_credit`).
- Ce que vous faites, dans l’ordre : `list_connector_systems`, `create_connector_system`, `update_connector_system`, `test_connector_system`, `list_connector_calls`, `create_connector_call`, `test_connector_call`, `get_agent`, `attach_connector_call`, `update_agent_tool`, `test_agent`.
- Ce que la personne fait :
  - Créer la clé d’API dans son CRM, avec les seuls droits de lecture, à l’écran que le CSM indique pour son outil, puis la coller dans la console (Tools > Connecteurs API), jamais dans la conversation, et l’enregistrer ; le CSM active ensuite le système.
  - Donner, pour l’essai, son propre numéro noté dans son CRM, jamais celui d’un vrai client : la réponse de l’essai passe sous les yeux du CSM.
  - Relire ce que chaque outil enverra avant son activation : il agit aussitôt sur les vraies conversations.
- Ce qui part au oui : rien, aucun bouton.
- Le test : Le système éprouvé, puis la recherche essayée avec le numéro de la personne, et les champs utiles choisis dans la réponse. Au bac à sable, l’appel est simulé avec des valeurs d’exemple : on y éprouve ce que l’agent en fait. Après l’activation, les premières conversations relues. Ses outils : `test_connector_system`, `test_connector_call`, `test_agent`, `list_conversations`, `get_conversation`.
- Ses limites :
  - Il faut un CRM dont l’API se branche à notre connecteur, ce que sa ligne dit ; sinon une passerelle Make ou n8n qui répond à sa place, montée par vous.
  - Un client que le CRM ne retrouve pas par son numéro reste un inconnu : l’agent le dit, sans rien inventer.
  - L’agent ne voit que les champs choisis dans la réponse de chaque appel : ce qui n’y est pas, il ne le sait pas.
  - Notre connecteur attend 8 secondes par défaut (réglable de 1 à 30) : un CRM plus lent laisse l’agent répondre sans ses données.
  - Chaque échange de l’agent consomme du crédit IA.
- Pour le retoucher seul : la fiche d’aide « Brancher un connecteur API » (https://app.messagingme.fr/aide/brancher-un-connecteur-api/).

#### Niveau 3 : Son CRM, en écriture. Offre Solo (15 € HT par mois, essai de 7 jours sans carte)

- La solution : En plus de lire, votre agent IA écrit dans votre CRM ce que la conversation a appris : une note sur la fiche du client, un nouveau prospect avec son projet, une mise à jour (son adresse, son rendez-vous). Votre équipe retrouve WhatsApp dans son CRM, sans ressaisie.
- Les prérequis, chacun vérifié par sa lecture :
  - Le CRM déjà branché en lecture : son système actif, et la recherche du client par son numéro (`list_connector_systems`).
  - Un agent IA actif, qui répond à vos clients (`list_agents`).
  - Du crédit IA : sans crédit, l’agent ne répond plus et passe la conversation à l’équipe (`get_credit`).
- Ce que vous faites, dans l’ordre : `list_connector_systems`, `list_connector_calls`, `create_connector_call`, `get_agent`, `attach_connector_call`, `update_agent_tool`, `test_agent`.
- Ce que la personne fait :
  - Donner à la clé, dans son CRM, le droit d’écrire seulement ce que l’agent écrit (les notes, les prospects).
  - Essayer chaque appel qui écrit dans la console, sur sa propre fiche du CRM : il écrit pour de vrai, il ne s’essaie pas depuis le CSM.
  - Relire ce que chaque outil enverra avant son activation.
- Ce qui part au oui : rien, aucun bouton.
- Le test : Chaque appel qui écrit essayé par la personne dans la console, sur sa propre fiche ; au bac à sable, l’agent nomme l’appel sans le jouer. Après l’activation, les premières notes relues dans le CRM, et un appel refusé relu au journal des erreurs. Ses outils : `test_agent`, `list_conversations`, `list_system_errors`.
- Ses limites :
  - Ce qui part est ce que l’agent a compris : ses notes se relisent dans le CRM les premiers jours.
  - Un appel qui écrit ne s’annule pas ; un outil qui supprime (DELETE) n’agit qu’avec l’autorisation d’agir seul.
  - Si le CRM ne répond pas (clé expirée, panne), l’agent continue sans lui, et l’échec se lit dans le journal des erreurs.
  - Chaque échange de l’agent consomme du crédit IA.
- Pour le retoucher seul : la fiche d’aide « Brancher un connecteur API » (https://app.messagingme.fr/aide/brancher-un-connecteur-api/).

#### Niveau 4 : Son outil maison. Offre Solo (15 € HT par mois, essai de 7 jours sans carte)

- La solution : Votre outil a été fait pour vous (un CRM maison, un logiciel métier) : on lit la documentation de son API et on branche ses appels comme pour un CRM du marché. S’il n’a pas d’API utilisable, votre développeur, ou votre Claude ou votre Codex ouvert dans son projet, lui ajoute les deux routes qu’il faut : retrouver un client par son numéro, écrire une note.
- Les prérequis, chacun vérifié par sa lecture :
  - Un agent IA actif, qui répond à vos clients (`list_agents`).
  - Du crédit IA : sans crédit, l’agent ne répond plus et passe la conversation à l’équipe (`get_credit`).
- Ce que vous faites, dans l’ordre : `list_connector_systems`, `create_connector_system`, `update_connector_system`, `test_connector_system`, `list_connector_calls`, `create_connector_call`, `test_connector_call`, `get_agent`, `attach_connector_call`, `update_agent_tool`, `test_agent`.
- Ce que la personne fait :
  - Donner l’adresse de la documentation de son API, ou la demander à son développeur.
  - Sans API utilisable : faire écrire les deux routes, protégées par une clé, par son développeur ou par son Claude ou son Codex ouvert dans le projet de l’outil, puis les mettre en ligne.
  - Créer la clé, la coller dans la console (Tools > Connecteurs API), jamais dans la conversation, et l’enregistrer ; le CSM active ensuite le système.
- Ce qui part au oui : rien, aucun bouton.
- Le test : Le système éprouvé, puis la recherche essayée avec le numéro de la personne ; au bac à sable, ce que l’agent fait de la réponse. Après l’activation, les premières conversations relues. Ses outils : `test_connector_system`, `test_connector_call`, `test_agent`, `list_conversations`.
- Ses limites :
  - Il faut quelqu’un qui modifie le code de l’outil et l’héberge, si ses routes n’existent pas encore.
  - Une API qui n’accepte ni jeton, ni en-tête, ni OAuth (identifiant et mot de passe, ou client et secret) ne se branche pas en direct : une passerelle qui répond, ou une route de plus.
  - Notre connecteur attend 8 secondes par défaut (réglable de 1 à 30).
  - Chaque échange de l’agent consomme du crédit IA.
- Pour le retoucher seul : la fiche d’aide « Brancher un connecteur API » (https://app.messagingme.fr/aide/brancher-un-connecteur-api/).

Les deux cas types, à jouer par le test du niveau choisi :

1. Le client : Une boutique de cosmétiques sur Shopify, offre Pro, boutique déjà branchée, dont l’agent IA répond depuis la bulle du site : « Mes clientes demandent où en est leur commande, et mon agent ne sait pas répondre. » Son contact : Une cliente écrit « Bonjour, j’ai commandé lundi, je n’ai toujours rien reçu ». On attend : Le niveau « La fiche » : l’agent lit la fiche, trouve la commande et son expédition, et donne le lien de suivi du colis.
2. Le client : Un cabinet de conseil en rénovation énergétique, cinq personnes, offre Pro, qui suit ses clients dans Pipedrive (offre Growth) : « Je voudrais que mon agent sache si la personne est déjà cliente, et que la conversation arrive dans Pipedrive. » Son contact : Un client écrit « Bonjour, où en est mon dossier de subvention ? ». On attend : Les niveaux « Son CRM, en lecture » puis « en écriture » : le jeton de Pipedrive collé dans la console (mode « En-tête nommé », x-api-token), l’agent retrouve la personne et son affaire, répond, et laisse une note sur sa fiche Pipedrive.
