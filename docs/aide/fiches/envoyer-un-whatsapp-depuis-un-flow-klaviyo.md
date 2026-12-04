---
description: Un flow Klaviyo envoie un modèle WhatsApp ou lance un scénario par son action Webhook : la console vous donne l'adresse, la clé et le corps à coller.
ecran: automations-klaviyo
source_section: Klaviyo : envoyer un modèle WhatsApp depuis un flow (Scénario > Automation > Klaviyo)
source_empreinte: 872c59
publique: oui
rubrique: parler-aux-clients
rang: 22
captures: non
offre: pro
---
# Envoyer un WhatsApp depuis un flow Klaviyo

Un panier abandonné, une commande, une entrée dans un segment : votre flow Klaviyo envoie un modèle WhatsApp, ou lance
un scénario, au profil qui le traverse. Rien à installer : l'action Webhook du flow appelle Messaging Me.

**1. Choisir ce qui part.** Ouvrez Tools > Intégrations > Klaviyo, puis « Automation Klaviyo » (Klaviyo branché, aussi
dans Scénario > Automation). Choisissez un modèle approuvé, ou un scénario publié qui commence par un modèle WhatsApp. Pour un modèle Marketing, cochez « Envoi marketing » : vous attestez alors que ces
personnes ont accepté vos messages marketing sur WhatsApp.

Sans cette case, un modèle Marketing est refusé. Un contact qui a dit STOP ne reçoit rien, même avec elle.

**2. Relier les variables.** Pour chaque variable du modèle, choisissez d'où vient sa valeur : le prénom, le nom,
l'e-mail ou le téléphone du profil, une donnée de l'événement (par exemple extra.checkout_url pour le lien du panier),
ou un texte fixe. Le champ « Si vide » donne la valeur de repli.

Les données de l'événement se lisent dans l'activité du flow, chez Klaviyo. Sans valeur ni repli, le message ne part
pas. Un scénario prend ses valeurs sur la fiche du contact : seul un modèle envoyé seul reçoit les données de
l'événement.

**3. Créer la clé.** « Créer la clé Klaviyo » crée une clé d'API limitée aux envois (modèles, messages et
scénarios), sans lecture de vos contacts, une fois pour tous vos flows. Copiez sa valeur tout de suite : elle ne se
réaffiche pas.

Perdue, vous en créez une nouvelle au même endroit ; l'ancienne reste valable jusqu'à ce que vous la révoquiez dans
Developers > Clés d'API. Révoquez-la aussi si elle circule hors de Klaviyo.

**4. Coller dans Klaviyo.** Dans Klaviyo, ouvrez Flows puis votre flow et faites glisser l'action « Webhook ». Collez
l'adresse dans « Destination URL », ajoutez deux en-têtes par « + Add Headers » (Key : Content-Type, Value :
application/json ; puis Key : Authorization, Value : la valeur copiée), collez le corps dans « Body », puis « Save ».

Sans l'en-tête Content-Type, Klaviyo n'envoie pas le corps en JSON, et chaque appel est refusé.

Klaviyo demande la double authentification, et un rôle Manager, Admin ou Owner, pour ajouter un webhook.

**Bon à savoir.** Un profil sans téléphone ne reçoit rien : ajoutez au flow le filtre « Phone Number is set ». Un même
contact ne reçoit pas deux fois le même message en 24 heures : Klaviyo montre alors un échec (422) dans l'activité du
webhook, c'est voulu. Un réglage modifié dans la console donne un nouveau corps, qui part aussitôt. Un guillemet double dans une valeur (un prénom, un nom de
produit) empêche ce message de partir. Les envois apparaissent dans Campagnes ; au-delà du plafond d'envois de votre
offre, Klaviyo réessaie pendant 24 heures.
