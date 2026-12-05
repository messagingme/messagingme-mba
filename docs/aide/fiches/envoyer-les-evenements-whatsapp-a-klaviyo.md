---
description: Vos événements WhatsApp dans Klaviyo : réponses, lectures, clics et analyses arrivent sur les profils de vos contacts, pour vos flows.
ecran: integrations
source_section: Klaviyo : les événements WhatsApp remontent sur les profils (Tools > Intégrations > Klaviyo)
source_empreinte: d3b928
publique: oui
rubrique: parler-aux-clients
rang: 25
captures: non
offre: pro
---
# Envoyer les événements WhatsApp à Klaviyo

Ce qui se passe sur WhatsApp arrive dans Klaviyo : une réponse, un message lu, un lien cliqué, un désabonnement, une
conversation analysée. Chaque événement s'ajoute à l'activité du profil du contact, et vos flows et vos segments Klaviyo
s'en servent.

**1. Brancher Klaviyo avec le droit Events.** La clé privée doit avoir Events en accès complet (Full Access), en plus de
Segments et Profiles en lecture. Elle se branche comme pour les segments, dans Tools > Intégrations > Klaviyo. Si votre
clé branchée n'a pas ce droit, créez-en une nouvelle dans Klaviyo, puis « Remplacer la clé » sur la carte.

**2. Allumer l'envoi.** Sur la carte Klaviyo, cochez « Envoyer les événements WhatsApp à Klaviyo ». Cochez aussi
« Joindre le résumé de chaque conversation analysée » pour retrouver le résumé dans Klaviyo : il contient des propos de
vos clients.

**3. S'en servir dans Klaviyo.** Les événements arrivent sous leur nom : em_replied pour une réponse, em_message_read
pour un message lu, em_link_clicked pour un clic. Chacun porte ses détails : le bouton tapé, le lien, l'intention et la
satisfaction d'une conversation analysée. Un flow peut partir sur l'un d'eux, par exemple pour arrêter une relance par
e-mail quand le client a répondu sur WhatsApp.

**Bon à savoir.** Seuls les contacts que Klaviyo connaît déjà reçoivent leurs événements : ceux de vos segments suivis.
Aucun profil n'est créé chez Klaviyo. La carte compte les événements envoyés, et les signaux de contacts sans profil
Klaviyo relié : suivre un segment qui contient ces contacts peut les relier. Une clé refusée arrête l'envoi et la carte le
dit ; vos segments ne sont pas touchés.
