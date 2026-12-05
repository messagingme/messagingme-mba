---
description: Vos scénarios écrivent la ligne d'un contact dans une Sheet de votre Drive : connecter Google, choisir la Sheet, puis l'action « Écrire dans Google Sheets ».
ecran: integrations
source_section: Google Sheets : les scénarios écrivent la ligne d'un contact (Tools > Intégrations > Google Sheets)
source_empreinte: fa89a1
publique: oui
rubrique: parler-aux-clients
rang: 26
captures: non
prerequis: connecter-mon-numero-whatsapp
offre: pro
bouton_console: Connecter Google dans la console
ancre_console: integration-google-sheets
---
# Écrire dans Google Sheets

Vos scénarios écrivent la ligne d'un contact dans une Sheet de votre Drive : ses champs, le résumé de sa conversation, la
date. Sa ligne se retrouve par son téléphone, et se met à jour au passage suivant.

Avant de commencer, écrivez les en-têtes de vos colonnes sur la première ligne de l'onglet, dans Google Sheets : une
colonne pour le téléphone, puis celles à remplir (Prénom, Formation, Résumé, Date…).

**1. Connecter Google.** Dans Tools > Intégrations, dépliez Google Sheets, puis « Connecter Google ». Choisissez le compte
dans la fenêtre de Google et acceptez l'accès. Messaging Me n'ouvre que les fichiers que vous lui choisissez : rien
d'autre de votre Drive. Connectez le compte dans chaque espace qui écrit dans une Sheet : le même compte peut servir
plusieurs espaces.

**2. Choisir la Sheet.** Dans la même carte, « Ajouter une Sheet » ouvre le sélecteur de Google : choisissez votre Sheet.
Seul le membre qui a connecté le compte ouvre le sélecteur, puisqu'il montre son Drive.

**3. Régler l'action.** Dans un scénario, ajoutez un bloc Action, puis « Écrire dans Google Sheets ». Choisissez la Sheet,
l'onglet et la colonne du téléphone, puis, sous chaque en-tête, ce qui s'y écrit : un champ de la fiche, une valeur
calculée (téléphone, date de l'écriture, résumé de la conversation, nom de l'espace) ou un texte fixe.

**Bon à savoir.** « Mettre à jour la ligne du contact, ou l'ajouter » garde une ligne par contact ; « Ajouter une ligne à
chaque passage » en ajoute une à chaque fois. Les colonnes se retrouvent par leur en-tête : déplacez-les ou ajoutez-en
sans toucher au scénario, mais un en-tête renommé arrête l'écriture, et la raison va au journal des erreurs. Le scénario
n'attend pas : la ligne s'écrit quelques secondes après. Une Sheet partagée par plusieurs espaces prend une colonne de
l'espace : la ligne se retrouve alors par le téléphone et l'espace. Une ligne écrite dans votre Sheet n'est pas effacée
quand une fiche est supprimée : elle vit dans votre Drive. Déconnecter arrête toutes les écritures ; vos fichiers restent
dans votre Drive.
