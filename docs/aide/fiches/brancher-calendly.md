---
description: Les rendez-vous pris sur Calendly remontent sur la fiche du contact et déclenchent vos automations : un jeton personnel, puis votre lien dans un bouton.
ecran: integrations
source_section: Calendly : les rendez-vous remontent sur la fiche (Tools > Intégrations > Calendly)
source_empreinte: dd188d
publique: oui
rubrique: parler-aux-clients
rang: 24
prerequis: connecter-mon-numero-whatsapp
offre: pro
bouton_console: Brancher Calendly dans la console
ancre_console: integration-calendly
---
# Brancher Calendly

Les rendez-vous que vos contacts prennent sur Calendly remontent sur leur fiche : pris ou non, la date, le conseiller. Ils
déclenchent vos automations, pour confirmer, rappeler ou relancer sur WhatsApp.

**1. Créer le jeton dans Calendly.** Dans Calendly, ouvrez le menu de votre profil, puis Developer, onglet Personal access
tokens. Cliquez « Create personal access token », nommez-le « Messaging Me », puis « Next ». Cochez users:read,
organizations:read, webhooks:write et scheduled_events:read, puis « Create ». Calendly vous envoie un code par e-mail ;
copiez le jeton, il ne s'affiche qu'une fois.

Le jeton d'un administrateur de votre organisation Calendly couvre tous ses conseillers. Sans organisation, créez un jeton
par conseiller.

**2. Brancher Calendly.** Dans Tools > Intégrations, dépliez Calendly, collez le jeton, puis « Brancher Calendly ». Le
jeton est essayé avant d'être gardé, et ne se réaffiche jamais. Les rendez-vous des trente derniers jours se relisent en
arrière-plan.

Le jeton d'un autre conseiller se colle au même endroit. Un jeton refusé (révoqué, ou sans les quatre droits) se dit sur
la carte : collez-en un neuf du même compte.

**3. Envoyer votre lien dans un bouton.** Un rendez-vous ne se rattache à un contact que si votre lien Calendly lui est
parvenu dans un bouton de lien de Messaging Me : celui d'un message rapide de scénario, ou celui d'un modèle. Le lien y
reçoit de quoi reconnaître le contact. Un lien partagé autrement est compté sur la carte, sans être rattaché.

**4. Lancer vos automations.** Dans Automations, choisissez « un rendez-vous Calendly est pris », « … est déplacé » ou
« … est annulé », puis le scénario à lancer. Il commence par un modèle, la fenêtre de 24 heures pouvant être fermée. Pour
un rappel la veille, ajoutez une automation « un délai avant ou après une date enregistrée » sur « Date du RDV
(Calendly) ».

Pour relancer qui n'a pas réservé après une invitation, choisissez « pas de rendez-vous Calendly après une invitation » :
le scénario et le bloc qui envoient votre lien, le délai, puis le scénario de relance, qui commence par un modèle. La carte
Calendly dit ensuite ce que chaque relance a décidé.

**Bon à savoir.** La fiche porte « RDV pris (Calendly) », la date, la date en clair (« lundi 7 décembre à 14 h »), le
conseiller, le type de rendez-vous et son identifiant, à utiliser dans vos modèles et vos scénarios. Un déplacement change
la date sans repasser par « Non » ; une annulation remet « Non ». « Relire l'historique » relit un compte jusqu'à un an en
arrière. Débrancher arrête les nouveaux rendez-vous de ce compte ; les fiches gardent ce qu'elles ont reçu. Les boutons de
l'agent de Meta ne portent pas la marque : un rendez-vous pris par l'un d'eux n'est pas rattaché.
