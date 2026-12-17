<!-- GÉNÉRÉ depuis src/csm/ par scripts/csm/consigne.ts (dépôt messagingme-mba) : ne pas modifier à la main. -->

### Démarrer avec sa boutique Shopify (`boutique_shopify`)

Ce que la personne dit :

- « Je vends sur Shopify : par quoi commencer avec WhatsApp ? »
- « Je voudrais brancher ma boutique Shopify à WhatsApp. »
- « Envoyer la confirmation de commande et le suivi du colis sur WhatsApp. »
- « Mes clients me demandent sans cesse où en est leur commande. »
- « Faire racheter mes clients quand leur produit arrive à sa fin. »
- « Faire revenir les clients qui n’ont plus commandé depuis longtemps. »
- « Écrire à mes clients VIP de Shopify. »

Les questions de découverte :

- Que voulez-vous d’abord : prévenir vos clients de leur commande (confirmation, expédition, panier laissé), répondre à leurs questions de suivi, ou les faire racheter ?
- Vos clients ont-ils accepté de recevoir vos messages WhatsApp, offres comprises ? Shopify ne recueille pas cet accord : c’est vous qui l’attesterez, une fois.
- Le téléphone est-il obligatoire au paiement de votre boutique ?
- Depuis quand vend votre boutique, combien de commandes reçoit-elle par mois, et combien de vos clients sont abonnés à votre marketing ?
- Que vous demandent le plus vos clients (où en est leur commande, un retour, un conseil), et qui leur répond aujourd’hui : vous, votre équipe, un agent IA ?
- Qui voulez-vous faire revenir : les acheteurs d’un produit qu’on rachète, ceux qui n’ont plus commandé depuis des mois, ceux d’une collection ?
- Rangez-vous déjà vos clients dans Shopify, par des étiquettes (VIP, grossiste) ou des segments ?

#### Niveau 1 : Messages de commande. Offre Free (gratuite)

- La solution : Votre boutique branchée, vos clients reçoivent sur WhatsApp la confirmation de leur commande payée, l’avis d’expédition avec le lien de suivi et, s’ils laissent leur panier, une relance avec un bouton qui le rouvre : trois messages déjà écrits, que vous allumez un par un.
- Les prérequis, chacun vérifié par sa lecture :
  - Un numéro WhatsApp connecté par l’API officielle, pas relié par QR code (`get_setup_state`).
- Ce que vous faites, dans l’ordre : `get_shopify_state`, `connect_shopify`, `get_template_status`, `set_shopify_message`, `preview_shopify_customers`, `import_shopify_customers`.
- Ce que la personne fait :
  - Se connecter à Shopify avec le compte qui gère la boutique, dans la fenêtre que le CSM ouvre, puis cliquer « Installer » sur le lien qu’il donne (en Pro, la carte Shopify de la console, Tools > Intégrations, mène au même branchement).
  - Rendre le téléphone obligatoire au paiement, dans les réglages du paiement de Shopify.
  - Attester une fois que les clients de la boutique ont accepté ses messages WhatsApp, offres comprises : le CSM cite la phrase et ne répond jamais à sa place.
  - Dire quels messages allumer, et le délai de la relance du panier.
  - Choisir combien de clients abonnés à son marketing importer, une fois les places de son offre lues : importés par le CSM, ils arrivent consentants, sur sa déclaration.
- Ce qui part au oui : rien, aucun bouton.
- Le test : Les trois messages approuvés par Meta et les automations allumées ; une commande d’essai passée avec le téléphone de la personne, proposée sans être exigée ; ensuite les issues des envois, les erreurs d’envoi et ce que les messages ont rapporté, relus. Ses outils : `get_shopify_state`, `list_delivery_errors`, `get_revenue_stats`.
- Ses limites :
  - Un numéro relié par QR code n’envoie aucun de ces messages : WhatsApp n’y laisse pas écrire en premier à un client ; il se relie par Meta, en gardant l’application WhatsApp Business.
  - Une commande ou un panier sans téléphone ne reçoit rien : le téléphone doit être obligatoire au paiement.
  - Rien ne part sans l’attestation, ni à un client qui a dit STOP ; chaque message rend la fiche du client consentante, campagnes comprises, sur la foi de cette attestation.
  - Le CSM ne règle que le premier message de chaque automation : la suite (un rappel après une attente, une réponse à un bouton, une demande d’avis) se construit dans la console, en Pro ; en Free, seul le premier message part.
  - Les messages et les clients importés comptent dans votre offre (modèles du mois, limite de contacts) : remplir toutes les places n’en laisse plus au nouveau client qui vous écrit.
  - Ce que les messages ont rapporté est une concordance dans le temps, sauf la part prouvée : le panier relancé lui-même payé, ou une visite venue d’un lien WhatsApp.
- Pour le retoucher seul : la fiche d’aide « Brancher ma boutique Shopify » (https://app.messagingme.fr/aide/brancher-ma-boutique-shopify/).
- Ce niveau, la compétence `shopify` le mène déjà : suivez-la.

#### Niveau 2 : Suivi par l’agent IA. Offre Free (gratuite)

- La solution : Votre agent IA lit, pour le client qui lui écrit, ses dernières commandes (paiement, montant, produits, expédition) et le lien de suivi de son dernier colis : il répond à « où en est ma commande ? » sans attendre votre équipe, et lui passe la main pour ce qu’il ne peut pas faire.
- Les prérequis, chacun vérifié par sa lecture :
  - La boutique Shopify branchée à l’espace (`get_shopify_state`).
  - Un agent IA actif (`list_agents`).
  - Sa base de connaissance remplie (livraison, retours) et son outil « Passer la main à un humain » actif (`get_agent`).
  - Du crédit IA (`get_credit`).
- Ce que vous faites, dans l’ordre : `get_agent`, `set_agent_tools`, `update_agent`, `test_agent`, `set_default_responder`, `get_go_live`.
- Ce que la personne fait :
  - Accepter que l’agent lise les commandes de ses clients pour leur répondre : celles du seul client qui écrit partent au modèle de l’agent.
  - Valider la phrase qui ajoute le suivi de commande à l’objectif de l’agent : la lecture des commandes et cet objectif agissent aussitôt sur les vraies conversations, sans bouton.
  - Recharger le crédit IA si le solde ne suffit pas : c’est un paiement, fait par la personne.
  - Si l’agent ne répond pas déjà à ses clients : cliquer, dans la console, le bouton « Faire répondre l’agent IA » que le CSM prépare ; l’agent leur répond à partir de ce clic.
- Ce qui part au oui : `configuration_repondeur`.
- Le test : Deux messages essayés au bac à sable, chacun débité du crédit IA : « Où en est ma commande ? », où l’agent, qui n’y connaît aucun client, ne doit inventer aucune commande, et une question de retour que sa base couvre. Le téléphone est proposé, jamais exigé : la personne écrit d’abord au numéro (sa fiche se crée), passe une commande d’essai avec ce numéro, puis demande où elle en est. Ensuite, le CSM relit les premières conversations de suivi et les compare aux achats du client. Ses outils : `test_agent`, `list_conversations`, `get_messages`, `get_shopify_purchases`.
- Ses limites :
  - Il reconnaît le client à son numéro : une commande passée avec un autre numéro (celui d’un proche, un fixe) ne lui est pas rendue.
  - La fiche ne lui donne pas le numéro de la commande (#1042) : il reconnaît une commande à sa date, son montant et ses produits.
  - Il ne voit que les dernières commandes connues de Messaging Me : payées depuis le branchement de la boutique, ou retrouvées par un rattrapage.
  - Il lit, il n’agit pas : il n’annule, ne modifie ni ne rembourse une commande ; ces demandes passent à votre équipe.
  - Du colis, il connaît la date d’expédition et le lien de suivi : où en est la livraison, la page du transporteur le dit.
  - Il ne lit les commandes que dans les conversations où il répond : devenu le répondeur de l’espace, il répond à tous vos clients, pas seulement au suivi ; une conversation que votre équipe tient ne passe pas par lui.
  - Chaque réponse consomme du crédit IA ; à zéro, plus aucune réponse automatique : les messages vont à l’équipe.
- Pour le retoucher seul : la fiche d’aide « Donner des outils à un agent IA » (https://app.messagingme.fr/aide/agent-ia-outils/).
- Ce niveau, la compétence `mise-en-service` le mène déjà : suivez-la.

#### Niveau 3 : Réachat et reconquête. Offre Solo (15 € HT par mois, essai de 7 jours sans carte)

- La solution : Vos clients choisis par leurs achats reçoivent une campagne WhatsApp, sur votre clic : une demande d’avis à ceux qui ont commandé la semaine passée, le réassort d’un produit qui arrive à sa fin, une offre à ceux qui n’ont plus commandé depuis des mois ; chaque cible est gardée sous un nom, pour la relancer d’un mot la fois suivante.
- Les prérequis, chacun vérifié par sa lecture :
  - La boutique Shopify branchée à l’espace (`get_shopify_state`).
  - Un numéro WhatsApp connecté par l’API officielle, pas relié par QR code (`get_setup_state`).
- Ce que vous faites, dans l’ordre : `get_shopify_state`, `preview_shopify_order_history`, `import_shopify_order_history`, `get_shopify_order_history`, `find_contacts`, `list_saved_segments`, `create_saved_segment`, `list_templates`, `create_template`, `get_template_status`, `prepare_campaign`, `launch_campaign`.
- Ce que la personne fait :
  - Attester, si ce n’est pas fait, que les clients de la boutique ont accepté ses messages WhatsApp, offres comprises : le rattrapage crée les fiches de ses acheteurs sur sa foi, et le CSM ne répond jamais à sa place.
  - Dire oui au rattrapage des commandes passées, une fois ses chiffres lus : les fiches qu’il crée prennent des places de son offre.
  - Si l’app de sa boutique est ancienne, approuver sur le lien que le CSM donne les droits qu’il lui ajoute : lire les produits, et les commandes plus anciennes.
  - Choisir chaque cible et son message : le produit et son délai de réassort, l’ancienneté de la dernière commande, ceux qui ont écrit sans jamais commander, l’offre s’il y en a une.
  - Cliquer le bouton de chaque campagne, en administrateur, dans la console : rien ne part avant ce clic.
- Ce qui part au oui : `campagne`.
- Le test : Ni simulation ni essai au téléphone pour une campagne : chaque cible se compte avant tout envoi (combien de clients, et depuis quand leurs commandes sont connues), le modèle est approuvé par Meta, et le récapitulatif se lit avant le clic (ciblés, laissés de côté et pourquoi). Après le clic, les premiers envois relus, puis, quelques jours plus tard, ce que la campagne a rapporté. Ses outils : `find_contacts`, `get_template_status`, `get_campaign`, `list_delivery_errors`, `get_revenue_stats`.
- Ses limites :
  - Une campagne part une fois, sur votre clic : rien ne part tout seul ensuite ; la cible gardée sous un nom se relance d’un mot, chaque fois sur votre clic.
  - Une demande d’avis qui part seule après chaque commande est la suite de l’automation de la commande : elle se construit dans la console (Scénario > Automation > Shopify), le CSM ne l’écrit pas.
  - Seules les commandes connues comptent : payées depuis le branchement, plus celles qu’un rattrapage relit ; sa fenêtre remonte plus loin en Pro quand l’app de la boutique en a le droit, et l’aperçu la dit.
  - Un client n’entre dans une cible que par une fiche à son numéro : une commande sans téléphone n’en fait pas.
  - Un produit se choisit parmi ceux déjà commandés, jamais dans tout le catalogue de la boutique ; une collection compte telle qu’elle est dans la boutique à la dernière lecture, pas au jour de la commande.
  - Une offre est un message Marketing : elle ne part qu’aux clients qui ont accepté vos messages, jamais à qui a dit STOP, et chaque campagne compte dans les modèles du mois de votre offre.
  - Ce que la campagne a rapporté est une concordance dans le temps, sauf la visite venue d’un lien WhatsApp.
- Pour le retoucher seul : la fiche d’aide « Lancer une campagne » (https://app.messagingme.fr/aide/lancer-une-campagne/).
- Ce niveau, la compétence `shopify` le mène déjà : suivez-la.

#### Niveau 4 : Segments Shopify. Offre Solo (15 € HT par mois, essai de 7 jours sans carte)

- La solution : Les étiquettes que vous posez sur vos clients dans Shopify (VIP, grossiste) et les segments que vous y construisez se lisent dans Messaging Me, puis chaque jour : une campagne vise vos clients VIP ou un de vos segments sans rien reconstruire, et chaque cible est gardée sous un nom.
- Les prérequis, chacun vérifié par sa lecture :
  - La boutique Shopify branchée à l’espace (`get_shopify_state`).
  - Un numéro WhatsApp connecté par l’API officielle, pas relié par QR code (`get_setup_state`).
- Ce que vous faites, dans l’ordre : `get_shopify_state`, `sync_shopify_customer_tags`, `get_shopify_state`, `find_contacts`, `list_saved_segments`, `create_saved_segment`, `list_templates`, `create_template`, `get_template_status`, `prepare_campaign`, `launch_campaign`.
- Ce que la personne fait :
  - Demander la synchronisation : éteinte tant qu’elle ne l’a pas demandée, elle lit alors ses étiquettes et ses segments Shopify, puis les relit chaque jour.
  - Dire quels segments Shopify suivre, dans la limite que l’état de la boutique donne.
  - Choisir chaque cible et son message.
  - Cliquer le bouton de chaque campagne, en administrateur, dans la console : rien ne part avant ce clic.
- Ce qui part au oui : `campagne`.
- Le test : La lecture suivie jusqu’au bout, avec sa date ; chaque cible comptée avant tout envoi ; le modèle approuvé par Meta ; le récapitulatif lu avant le clic, sans simulation ni essai au téléphone. Après le clic, les premiers envois relus, puis ce que la campagne a rapporté. Ses outils : `get_shopify_state`, `find_contacts`, `get_template_status`, `get_campaign`, `list_delivery_errors`, `get_revenue_stats`.
- Ses limites :
  - Trois listes à ne jamais confondre : vos étiquettes Messaging Me, les étiquettes de vos clients dans Shopify, et vos segments Shopify ; un même mot des deux côtés fait deux critères.
  - Un segment compte tel que sa dernière lecture l’a lu, une fois par jour ; une étiquette aussi pour une boutique branchée par le CSM : un client étiqueté ce matin dans Shopify n’y est peut-être pas encore.
  - Aucune fiche n’est créée : un client de la boutique sans fiche à son numéro dans Messaging Me n’est dans aucune cible.
  - Un nombre limité de segments se suit à la fois ; un segment qu’on cesse de suivre perd ses membres, et un segment pas encore lu, ou disparu de la boutique, est refusé comme cible.
  - La lecture ne donne aucun consentement : une offre ne part qu’aux clients qui ont accepté vos messages, jamais à qui a dit STOP.
  - Une campagne part une fois, sur votre clic : rien ne part tout seul ensuite ; la cible gardée sous un nom se relance d’un mot, chaque fois sur votre clic.
- Pour le retoucher seul : la fiche d’aide « Brancher ma boutique Shopify » (https://app.messagingme.fr/aide/brancher-ma-boutique-shopify/).
- Ce niveau, la compétence `shopify` le mène déjà : suivez-la.

Les deux cas types, à jouer par le test du niveau choisi :

1. Le client : Une créatrice de bijoux en offre Pro, sa boutique Shopify ouverte depuis un an, son numéro WhatsApp déjà connecté par l’API, la boutique pas encore branchée, le téléphone facultatif au paiement. Elle dit : « Je voudrais que mes clientes reçoivent la confirmation de commande et le suivi du colis sur WhatsApp, et relancer les paniers abandonnés. » Son contact : Une cliente commande un collier avec son mobile : elle reçoit la confirmation au paiement, puis l’avis d’expédition avec le lien de suivi. Une autre laisse son panier : la relance arrive après le délai réglé, et elle touche « Reprendre mon panier ». On attend : Le niveau 1 : le CSM suit la compétence shopify, fait rendre le téléphone obligatoire et demande l’attestation sans jamais la donner ; les trois messages approuvés par Meta, puis allumés. La commande payée fait une ligne dans Campagnes, et le panier relancé puis payé compte parmi les paniers récupérés.
2. Le client : Une torréfaction en offre Pro, sa boutique branchée depuis un mois, ses messages de commande allumés, un agent IA actif nourri de son site. Elle dit : « Mes clients rachètent leur café chaque mois ; je voudrais les relancer quand leur paquet arrive à sa fin, et faire revenir ceux qui n’ont plus commandé depuis six mois. » Son contact : Un client qui a acheté son paquet il y a un mois reçoit la campagne de réassort et touche son bouton, qui ouvre le produit dans la boutique ; un autre, sans commande depuis six mois, répond à l’offre par une question, que l’agent IA prend. On attend : Le niveau 3 : le rattrapage des commandes passées d’abord, sur son attestation et son oui ; deux cibles comptées puis gardées sous un nom (le dernier achat du café, la dernière commande il y a plus de six mois), un modèle Marketing approuvé pour chacune, deux campagnes sur son clic. Pas une relance qui part seule : chaque mois, la cible gardée se relance d’un mot.
