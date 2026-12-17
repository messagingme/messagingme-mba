<!-- GÉNÉRÉ depuis src/csm/ par scripts/csm/consigne.ts (dépôt messagingme-mba) : ne pas modifier à la main. -->

### Qualifier des leads (`qualification_leads`)

Ce que la personne dit :

- « Je reçois beaucoup de demandes, je voudrais savoir lesquelles sont sérieuses. »
- « Poser quelques questions avant de passer la main à mon équipe. »
- « Trier les prospects chauds et froids qui m’écrivent sur WhatsApp. »
- « Mon équipe perd du temps avec des curieux qui n’achèteront jamais. »
- « Les gens qui remplissent le formulaire de mon site, je voudrais les qualifier sur WhatsApp. »

Les questions de découverte :

- Qui vous écrit sur WhatsApp : surtout de nouveaux prospects, ou aussi vos clients pour leurs questions ?
- D’où viennent vos prospects : ils vous écrivent d’eux-mêmes (votre site, votre fiche Google, une publicité), ou ils remplissent un formulaire que vous recevez ailleurs (lequel, et avec quelle offre ?) ?
- À quoi reconnaissez-vous un prospect sérieux : un délai proche, un budget, une zone, un type de projet ?
- Que doit-il arriver à un prospect sérieux, et aux autres : un appel de votre équipe, un simple remerciement, une relance plus tard ?
- Avez-vous déjà un agent IA qui répond à vos clients ? Sinon, on le monte d’abord : c’est lui qui qualifiera.
- Vos prospects sont-ils parfois déjà clients (de votre boutique, dans votre CRM) ? L’agent peut lire ce que l’on sait d’eux pour leur répondre.
- Combien de demandes recevez-vous par jour, et qui les reprend dans votre équipe ?

Son outil : quand le besoin passe par son formulaire, demandez quel outil la personne utilise, et avec quelle offre, puis lisez sa ligne dans `outils-du-client.md`, dans le dossier de cette compétence, avant de proposer un niveau : elle dit comment le brancher, et ce qu’il ne sait pas faire.

#### Niveau 1 : Avant l’équipe. Offre Free (gratuite)

- La solution : Votre agent IA garde la conversation ; quand un prospect demande un devis ou veut parler à quelqu’un, il lui pose vos questions en un message, range ses réponses sur sa fiche, puis passe la conversation à votre équipe.
- Les prérequis, chacun vérifié par sa lecture :
  - Un agent IA actif, qui répond à vos clients (`list_agents`).
  - Du crédit IA : sans crédit, l’agent ne répond plus et passe la conversation à l’équipe (`get_credit`).
- Ce que vous faites, dans l’ordre : `get_agent`, `list_fields`, `create_field`, `add_agent_tool`, `update_agent_tool`, `test_agent`.
- Ce que la personne fait :
  - Valider les questions avant l’activation : l’outil agit aussitôt sur les vraies conversations, sans bouton.
  - Si l’activation est refusée pour une règle d’arrêt cochée « passe à un humain », décocher cette case dans l’onglet Outils de l’agent.
  - Reprendre les prospects qualifiés dans « À traiter ».
- Ce qui part au oui : rien, aucun bouton.
- Le test : Au bac à sable, deux conversations d’essai : le prospect qui demande un devis reçoit les questions en un message, puis le transfert ; celui qui pose une question de fond n’est pas transféré. Après l’activation, les premiers transferts relus dans « À traiter », réponses rangées comprises. Ses outils : `test_agent`, `list_conversations`, `get_contact`.
- Ses limites :
  - L’agent choisit le moment : un prospect qui ne demande ni devis ni quelqu’un de l’équipe n’est pas qualifié.
  - Les questions partent en un seul message, une seule fois : l’agent transfère avec ce que le prospect a donné, même rien.
  - Aucun tri chaud ou froid : tout prospect qualifié va à l’équipe, qui lit ses réponses sur sa fiche.
  - L’outil remplace « Passer la main à un humain » : l’agent ne transfère plus sans poser les questions.
  - L’outil s’active sans bouton de mise en ligne : il agit aussitôt sur les vraies conversations.
  - Chaque échange consomme du crédit IA, les essais au bac à sable aussi.
- Pour le retoucher seul : la fiche d’aide « Donner des outils à un agent IA » (https://app.messagingme.fr/aide/agent-ia-outils/).
- Ce qu’il pose :
  - le champ `besoin`, lu par l’équipe, sur la fiche du contact ouverte à côté de la conversation qu’elle reprend.
  - le champ `delai_projet`, lu par l’équipe, sur la fiche du contact, et la cible d’une campagne (`find_contacts` sur ce champ).

#### Niveau 2 : En conversation. Offre Free (gratuite)

- La solution : Votre agent IA répond à tous ; quand un prospect parle d’un projet, il comprend vos critères au fil de la conversation (le délai, le budget, la zone…), les range sur sa fiche, pose l’étiquette lead_chaud ou lead_froid, et passe à votre équipe le prospect sérieux, avec ce qu’il a appris. Il lit aussi la fiche du contact : un client qui revient est reconnu, ses achats Shopify compris.
- Les prérequis, chacun vérifié par sa lecture :
  - Un agent IA actif, qui répond à vos clients (`list_agents`).
  - Du crédit IA : sans crédit, l’agent ne répond plus et passe la conversation à l’équipe (`get_credit`).
- Ce que vous faites, dans l’ordre : `get_agent`, `list_tags`, `list_fields`, `create_field`, `update_agent`, `add_agent_tool`, `update_agent_tool`, `set_agent_tools`, `test_agent`.
- Ce que la personne fait :
  - Dire ce qui fait un prospect sérieux (un délai proche, un budget, une zone, un type de projet), et ce que l’agent doit faire de celui qui se renseigne.
  - Relire l’objectif de l’agent et ses outils avant leur activation : ils agissent aussitôt sur les vraies conversations.
  - Reprendre les prospects sérieux dans « À traiter ».
- Ce qui part au oui : rien, aucun bouton.
- Le test : Au bac à sable, deux conversations d’essai : un prospect pressé (ses critères rangés, lead_chaud, le passage à l’équipe), un curieux (lead_froid, aucun passage). Après l’activation, les premières conversations relues, fiches comprises. Ses outils : `test_agent`, `list_conversations`, `get_contact`.
- Ses limites :
  - L’agent juge ce qu’il comprend : un prospect évasif reste sans étiquette, et un critère qu’il ne peut pas déduire, il le demande, une question à la fois.
  - Les outils s’activent sans bouton de mise en ligne : ils agissent aussitôt sur les vraies conversations.
  - Les prospects sérieux attendent dans « À traiter » ; leur répartition entre vos commerciaux passe par les groupes, en Business et Entreprise.
  - Chaque échange de l’agent consomme du crédit IA, les essais au bac à sable aussi.
- Pour le retoucher seul : la fiche d’aide « Donner des outils à un agent IA » (https://app.messagingme.fr/aide/agent-ia-outils/).
- Ce qu’il pose :
  - l’étiquette `lead_chaud`, lue par le nombre de prospects sérieux (`list_tags` compte les fiches de chaque étiquette).
  - l’étiquette `lead_froid`, lue par la cible d’une campagne de relance, plus tard (`find_contacts` par étiquette).
  - le champ `besoin`, lu par l’équipe, sur la fiche du contact ouverte à côté de la conversation qu’elle reprend.
  - le champ `delai_projet`, lu par l’équipe, sur la fiche du contact, et la cible d’une campagne (`find_contacts` sur ce champ).

#### Niveau 3 : Prospects reçus. Offre Solo (15 € HT par mois, essai de 7 jours sans carte)

- La solution : Les prospects que vous recevez d’ailleurs (le formulaire de votre site, une publicité de Meta, votre CRM) reçoivent aussitôt sur WhatsApp un modèle qui les invite à répondre ; à leur réponse, votre agent IA prend la conversation, lit ce que le formulaire a déjà dit, et les qualifie comme en conversation : le prospect sérieux passe à votre équipe.
- Les prérequis, chacun vérifié par sa lecture :
  - Un numéro WhatsApp connecté et activé (`get_setup_state`).
  - Un agent IA actif qui qualifie déjà vos prospects : le niveau « En conversation », posé avant celui-ci (`get_agent`).
  - Du crédit IA : sans crédit, l’agent ne répond plus et passe la conversation à l’équipe (`get_credit`).
- Ce que vous faites, dans l’ordre : `list_templates`, `create_template`, `get_template_status`, `list_agents`, `list_fields`, `create_field`, `create_scenario`, `simulate_scenario`, `propose_go_live`, `create_incoming_webhook`, `get_incoming_webhook`, `update_incoming_webhook`, `get_go_live`.
- Ce que la personne fait :
  - Affirmer que les prospects transmis ont accepté d’être contactés sur WhatsApp : le consentement du webhook est le sien, jamais déduit.
  - Brancher l’adresse du webhook sur son formulaire, de la façon que le CSM indique pour son outil (un réglage du formulaire, une extension ou une passerelle comme Make), puis envoyer un prospect d’essai avec son propre numéro.
  - Cliquer sur les deux boutons : la mise en ligne du parcours, puis le webhook qui le lance.
  - Reprendre les prospects sérieux dans « À traiter ».
- Ce qui part au oui : `publier`, `configuration_webhook`.
- Le test : Le parcours simulé depuis le modèle : une réponse du prospect passe à l’agent IA. Puis le prospect d’essai envoyé par le formulaire : le contenu reçu, sa fiche et son parcours relus jusqu’à l’agent. Ses outils : `simulate_scenario`, `get_incoming_webhook`, `get_contact_journey`, `list_delivery_errors`.
- Ses limites :
  - Le premier message est un modèle, que Meta doit approuver avant tout envoi et qu’il facture selon sa catégorie.
  - Le consentement n’est pas vérifié : c’est vous qui affirmez que ces prospects ont accepté WhatsApp, et un contact qui a dit STOP reste désabonné.
  - À la réponse, c’est l’agent qui mène, avec les outils du niveau « En conversation » : sans eux, il répond sans qualifier.
  - Un prospect qui ne répond pas au modèle n’est pas relancé par ce parcours : le délai « pas de réponse » d’un modèle se règle dans l’éditeur de la console.
  - Un numéro mal saisi, ou sans WhatsApp, ne reçoit rien : l’échec se lit dans le journal des erreurs de livraison.
  - Le webhook ne garde que le dernier contenu reçu, sept jours au plus : ce n’est pas un historique de vos prospects.
- Pour le retoucher seul : la fiche d’aide « Recevoir des données par webhook » (https://app.messagingme.fr/aide/recevoir-des-donnees-par-webhook/).
- Ce qu’il pose :
  - le champ `besoin`, lu par l’agent IA, sur la fiche (`lire_contact`), au lieu de reposer la question, puis l’équipe : le message du formulaire, quand il en porte un.

Les deux cas types, à jouer par le test du niveau choisi :

1. Le client : Une entreprise de rénovation de salles de bain, deux personnes, offre Pro, sans agent IA : les particuliers lui écrivent depuis la bulle de son site. « Je reçois beaucoup de demandes, je voudrais savoir lesquelles sont sérieuses. » Son contact : Un particulier écrit « Bonjour, c’est pour refaire ma salle de bain, environ 6 m², j’aimerais commencer avant l’été ». On attend : D’abord l’agent IA, monté depuis son site (la mise en service), puis le niveau « En conversation » : l’agent range le projet et le délai sur sa fiche, pose lead_chaud et passe la conversation à l’équipe, dans « À traiter », avec ce qu’il a appris.
2. Le client : Un organisme de formation, offre Pro, dont l’agent IA répond déjà aux questions sur les sessions et qui veut le garder : « Je voudrais que mon équipe ne rappelle que les gens vraiment intéressés. » Son contact : Une personne demande les dates de la prochaine session (l’agent répond), puis dit qu’elle s’inscrira « un jour ». On attend : Le niveau « En conversation » : l’agent répond, pose lead_froid et ne passe pas la main ; son message suivant lui revient.
