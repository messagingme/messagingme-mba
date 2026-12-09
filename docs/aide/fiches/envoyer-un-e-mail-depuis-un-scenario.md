---
ecran: email-templates
source_section: E-mail (menu Tools > SMTP email, menu Contenu > Modèles d'email)
source_empreinte: 7b7479
---
# Envoyer un e-mail depuis un scénario

L'e-mail est le troisième canal, et il est **réservé aux scénarios** : il n'existe ni campagne e-mail ni
inbox e-mail. Un bloc de scénario envoie un message à l'adresse portée par la fiche du contact. Cela se
prépare en deux endroits.

**Connecter votre boîte**, d'abord, depuis le menu Tools, « SMTP email ».

- **Une boîte Gmail ou Google Workspace** : cliquez **« Connecter Gmail »**. Google s'ouvre : choisissez votre
  compte, puis acceptez que Messaging Me envoie des e-mails en votre nom. Si Google affiche **« Google n'a pas
  validé cette application »**, cliquez **« Paramètres avancés »**, puis **« Accéder à Messaging Me »** : c'est
  l'écran que Google montre tant qu'il n'a pas fini d'examiner l'application. Vous revenez sur la liste, où la boîte
  porte la pastille **Gmail**. Aucun mot de passe n'est demandé, et Messaging Me ne peut qu'envoyer : il ne lit
  jamais votre boîte. Les mails partent de l'adresse du compte connecté ; vous pouvez changer le libellé, le nom
  d'expéditeur et l'adresse de réponse.
- **Une autre boîte** : cliquez **« Connecter une boîte SMTP »** et déclarez-la : nom d'affichage, serveur, port,
  identifiant, mot de passe, adresse d'expéditeur, nom d'expéditeur, adresse de réponse. Le mot de passe est chiffré
  chez nous et **jamais réaffiché** : à l'édition, un champ laissé vide veut dire « inchangé ».

Un bouton **« Tester »** envoie un vrai message à l'adresse de votre choix, et c'est le seul moyen de savoir qu'une
boîte envoie bien avant qu'un client n'en fasse les frais.

Si Google retire l'accès à une boîte Gmail (mot de passe du compte changé, accès retiré dans votre compte Google, ou
administrateur de votre Google Workspace qui bloque l'application), la ligne affiche **« Accès retiré »** :
cliquez **« Reconnecter »**. La boîte reste la même, vos scénarios n'ont rien à changer. Gmail limite aussi le nombre
de destinataires par jour (500 pour un compte gmail.com, 2 000 pour Google Workspace) : au-delà, les envois
reprennent le lendemain, et le journal des erreurs le signale.

**Écrire vos modèles**, ensuite, dans Contenu > Modèles d'email : un nom, un sujet, un corps, au choix en
**texte simple** ou en **HTML brut** si vous collez un message préparé ailleurs. En HTML, l'aperçu sous le
code montre le rendu du mail, à chaque frappe ; les variables y restent écrites `{{prenom}}`,
elles prennent leur valeur à l'envoi. Le sujet et le corps
acceptent des variables, insérées par le même bouton « Variable » que les modèles WhatsApp et les messages
RCS, avec la même liste de champs de base et de champs à vous. S'y ajoute **« Lien de la conversation »**, qui
ouvre l'Inbox sur le fil du contact : pratique pour un mail au commercial, « répondez-lui ici ». Vous ne recopiez
jamais un nom de variable à la main.

**Dans le scénario**, le bloc « Envoi de mail » envoie depuis cette boîte, avec ces modèles : son mode d'emploi
est dans sa fiche, « Le bloc Envoi de mail ».
