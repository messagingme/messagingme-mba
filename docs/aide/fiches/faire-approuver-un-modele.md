---
description: Créer un modèle de message WhatsApp et le faire approuver par Meta : le texte, les variables, la durée de validité, la langue, puis la soumission.
ecran: templates
source_section: Templates WhatsApp (menu Contenu)
source_empreinte: 69b2bf
publique: oui
rubrique: parler-aux-clients
rang: 3
comment_faire: oui
video: oui
---
# Créer un modèle et le faire approuver

Un modèle est un message que WhatsApp valide avant que vous ayez le droit de l'envoyer. C'est le passage
obligé pour écrire à quelqu'un qui ne vous a pas répondu récemment.

**1. Composer le message.** Dans l'écran Templates (menu Contenu > WhatsApp), écrivez le corps du texte, puis ajoutez si besoin un en-tête
(texte, image, vidéo ou document PDF), un pied de page et des boutons. Un en-tête Document peut aussi envoyer à chaque
contact son propre PDF : voyez ci-dessous, et « Intégrer WhatsApp à HubSpot » pour un devis.

Le fichier d'un en-tête image, vidéo ou document vient de votre ordinateur, ou de la médiathèque par « Choisir dans la
médiathèque ». L'en-tête texte et le pied de page sont limités à soixante caractères et n'acceptent pas de variable. Sous
chaque champ limité, un compteur dit combien de caractères il vous reste : le corps en accepte 1 024, le texte
d'un bouton 25. Un corps trop long passe en rouge, et le modèle ne part pas tant qu'il dépasse. Vous pouvez
aussi créer un carousel : un message d'introduction commun, puis de deux à dix cartes avec image (160
caractères de texte chacune), chacune portant les mêmes boutons.

**Un PDF propre à chaque destinataire** : un bon de réservation, une facture ou un devis, différent pour chacun.
Créez le modèle avec un en-tête Document et un PDF d'exemple, puis marquez-le « un document par destinataire », par
l'API (à sa création, ou plus tard) ou en le demandant à Claude ou au CSM de la console ; l'écran Modèles le dit à côté
du nom. Chaque envoi porte alors le PDF de son destinataire, de 5 Mo au plus : votre site le donne par l'API, un destinataire par appel, ou Claude le reçoit par son adresse et le
télécharge en préparant l'envoi, qui part au clic d'un administrateur. Le PDF d'exemple ne part plus jamais : un
envoi sans document est refusé, depuis l'Inbox, une campagne ou un scénario.

**Un PDF que vos scénarios envoient tout seuls**, par exemple le devis joint à sa relance : à la création du modèle,
choisissez dans « Document envoyé » **le PDF de la fiche du contact**, puis le champ qui le porte, de type lien. Écrivez-y,
pour chaque client, l'adresse de son PDF : celle d'un fichier de votre médiathèque, ou une adresse publique qui dure. À chaque
nouveau document, changez cette adresse ou videz le champ, sinon l'ancien PDF repart ; un contact dont le champ est vide ne
reçoit rien. Le CSM de la console met tout cela en place avec vous. Seule exception : un tel modèle ne peut pas être le premier
message d'une automation HubSpot, Shopify ou WooCommerce.

**2. Personnaliser avec des variables.** Notez une variable entre doubles accolades : elle est remplacée au
départ par ce qu'il y a dans la fiche du contact.

Un contact dont le champ est vide ne reçoit pas le message : WhatsApp refuse un modèle dont une variable manque,
et vous le retrouvez dans les destinataires écartés de la campagne, avec son motif.

**Un lien propre à chaque contact** : dans l'adresse d'un bouton de lien, le bouton « Variable » insère un champ
de la fiche, par exemple un numéro de commande. Chaque contact arrive sur sa page : le champ est rempli au
moment du clic, et simplement retiré s'il est vide. Un exemple, sous l'adresse, montre ce que le contact
recevra. Le champ se place après le nom du site, jamais dedans, et pas dans les liens des cartes d'un carousel.

**3. Choisir la durée de validité.** Sous la catégorie, dites combien de temps WhatsApp essaie de livrer le
message avant de l'abandonner : de 12 heures à 30 jours pour un modèle marketing, de 1 à 12 heures pour un
modèle utilitaire, et 30 jours si vous n'y touchez pas.

Un message abandonné ne reçoit aucun accusé de livraison. Une promo n'arrive plus après la fin de l'offre, un
rappel plus après le rendez-vous. Pour un modèle marketing, Meta ne l'applique qu'aux envois par son API
Marketing Messages ; et si Meta change la catégorie du modèle, la durée revient à 30 jours.

**4. Choisir la langue et soumettre.** Choisissez la langue dans une liste, puis soumettez : WhatsApp répond en
général en quelques minutes, parfois quelques heures, et l'écran suit le statut pour vous.

**Bon à savoir.** Les clics sur vos boutons de lien sont comptés, sans que vous ayez rien à faire. Vous saisissez
votre lien normalement, et la console vous remontre toujours le vôtre. Les compteurs se lisent dans le détail de
chaque campagne, et dans le Performance Lab (Quantitatif > Funnel).
Deux limites, dites franchement : seuls les **boutons** sont suivis, pas un lien écrit dans le corps du message ;
et un modèle déjà approuvé garde l'adresse figée chez WhatsApp, ses clics restent donc anonymes.

Pour vous y retrouver, rangez vos modèles dans des dossiers : les onglets au-dessus de la liste filtrent, et
« Déplacer vers… » range une ligne ou les modèles cochés. Un modèle se range avec toutes ses langues.
