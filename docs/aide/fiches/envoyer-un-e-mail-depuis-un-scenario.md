---
ecran: email-templates
source_section: E-mail (menu Tools > SMTP email, menu Contenu > Modèles d'email)
source_empreinte: d3d8d9
---
# Envoyer un e-mail depuis un scénario

L'e-mail est le troisième canal. L'envoi est **réservé aux scénarios** : il n'existe pas de campagne e-mail. Un
bloc de scénario envoie un message à l'adresse portée par la fiche du contact, et sa réponse peut revenir dans
l'Inbox. Cela se prépare en deux endroits.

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

**Recevoir les réponses dans l'Inbox** (formules Business et Entreprise). Dans le formulaire d'une boîte, allumez
« Recevoir les réponses dans l'Inbox ». Quand un contact répond à un e-mail de scénario parti de cette boîte, sa
réponse arrive alors dans sa conversation de l'Inbox, qui passe dans « À traiter », et votre équipe lui répond de là
par « Répondre par e-mail ».

- L'interrupteur est allumé d'office sur une boîte que vous connectez en Business ou en Entreprise, et éteint sur
  celles que vous aviez déjà : éteint, la réponse arrive dans votre boîte, comme avant.
- Il vaut pour l'adresse du champ « E-mail » de la fiche. Un autre destinataire du bloc (une adresse fixe, un champ à
  vous) reçoit son e-mail à part, et sa réponse part à l'adresse de réponse de la boîte.
- Un contact qui répond seulement STOP est désabonné, comme sur WhatsApp. Une réponse automatique d'absence n'entre pas.
- Ses pièces jointes se gardent sept jours, cinq par e-mail au plus.
- Un e-mail reçu ne déclenche aucune automation, et le scénario ou l'agent IA qui suit ce contact sur WhatsApp continue.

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
