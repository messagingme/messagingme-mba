---
description: Vos segments Klaviyo deviennent des audiences WhatsApp : une clé privée en lecture, les segments à suivre, puis le volet Klaviyo de vos filtres.
ecran: integrations
source_section: Klaviyo : les segments deviennent des audiences (Tools > Intégrations > Klaviyo)
source_empreinte: 57ac15
publique: oui
rubrique: parler-aux-clients
rang: 23
captures: non
offre: pro
---
# Cibler un segment Klaviyo

Vos segments Klaviyo deviennent des audiences WhatsApp : leurs profils entrent dans vos contacts, et vous les ciblez dans
vos campagnes. La lecture des segments n'écrit rien chez Klaviyo.

**1. Créer la clé privée dans Klaviyo.** Dans Klaviyo, ouvrez Settings, puis API keys, et cliquez « Create Private API
Key ». Donnez l'accès en lecture (Read Access) à Segments et à Profiles, et Events en accès complet (Full Access) pour
envoyer aussi les événements WhatsApp, puis copiez la clé : elle commence par pk_.

**2. Brancher Klaviyo.** Dans Tools > Intégrations, dépliez Klaviyo, collez la clé, cochez l'attestation, puis « Brancher
Klaviyo ». Vous attestez que les profils des segments que vous suivrez ont accepté de recevoir vos messages WhatsApp. La
clé est essayée chez Klaviyo avant d'être gardée, et ne se réaffiche jamais.

Une clé refusée (révoquée, ou sans les deux accès) se dit sur la carte : collez une nouvelle clé au même endroit, vos
segments et leurs contacts sont gardés.

**3. Choisir les segments.** La liste de vos segments Klaviyo apparaît quelques instants après le branchement. Cochez ceux
à suivre, 20 au plus, puis « Enregistrer les segments suivis » : leur lecture part en arrière-plan. Ils sont relus chaque
jour, et « Synchroniser maintenant » les relit tout de suite.

Chaque profil au mobile utilisable rejoint le contact de son numéro, ou en crée un, consentant sur la foi de votre
attestation et étiqueté « Klaviyo ».

**4. Cibler.** Dans le mini-CRM, ouvrez les filtres, dépliez le volet Klaviyo et cliquez « Cibler » sur un segment
lu. Ciblez-en plusieurs, puis choisissez « tous » ou « l'un d'eux ». L'audience d'une campagne a le même volet, dans sa
liste de contacts.

« Copier en étiquette Messaging Me » pose une étiquette sur les contacts du segment, une fois : elle ne suit pas Klaviyo
ensuite. Depuis Claude, demandez par exemple une campagne pour le segment « Paniers abandonnés » : il le cible, et vous
montre l'audience avant l'envoi.

**Bon à savoir.** Un contact supprimé de votre espace n'est jamais recréé, ni un numéro qui a dit STOP. Au-delà de la
limite de contacts de votre offre, les profils en trop sont comptés sur la carte, jamais ajoutés. Un segment pas encore
lu, plus suivi ou supprimé chez Klaviyo ne se cible pas : le refus le nomme. Débrancher efface la clé et les segments
suivis ; les contacts déjà créés restent.
