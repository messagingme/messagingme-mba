---
source_section: Groupes et règles d'affectation
source_empreinte: 36379b
publique: oui
rubrique: parler-aux-clients
rang: 21
offre: business
---
# Répartir les conversations en groupes

Un groupe réunit les membres de l'équipe qui traitent un même sujet, et décide qui s'occupe de chaque conversation.
Offres Business et Entreprise.

**À quoi ça sert.** Sans groupe, une conversation va à une personne choisie à la main, ou reste dans les non affectées
jusqu'à ce que quelqu'un la prenne. Avec un groupe, vous envoyez la conversation au groupe « Sinistres », et c'est sa règle
qui la donne aussitôt au bon agent : au hasard selon un poids, chacun son tour, ou personne en particulier, en attendant
qu'un manager la confie. Vous pouvez aussi régler ce que chaque agent et chaque manager voient dans l'Inbox : seulement
les siennes, celles de leurs groupes, ou toute l'entreprise.

**1. Créer le groupe.** Ouvrez le menu Compte, en haut à droite, puis « Compte & équipe ». Sous la liste des comptes,
dans la carte « Groupes », tapez un nom (par exemple « Sinistres ») et cliquez « Créer un groupe ». Seuls les
administrateurs créent, modifient et suppriment les groupes, et deux groupes d'un même espace ne portent pas le même nom.

**2. Choisir ses membres et sa règle.** Sur la ligne du groupe, cliquez « Modifier ». Cochez les membres qui en font
partie, choisissez la règle d'affectation, puis cliquez « Enregistrer » : rien ne change avant, et la carte confirme
« Groupe … enregistré ». « Annuler » oublie vos changements.

Les trois règles :
- **Pas d'affectation** : la conversation reste au groupe. Elle apparaît sous son nom dans l'Inbox (« Groupe
  Sinistres »), ses membres y répondent, et un manager la confie à l'un d'eux.
- **Au hasard, selon le poids** : la conversation part aussitôt à un agent du groupe tiré au sort. Chaque agent a un
  poids de 0 à 100 (100 au départ) : un poids de 50 reçoit moitié moins qu'un poids de 100, et 0 ne reçoit rien, utile
  pour un nouvel arrivant ou quelqu'un d'absent.
- **Chacun son tour** : la conversation part aussitôt à l'agent qui attend la sienne depuis le plus longtemps.

Seuls les **agents** d'un groupe reçoivent des conversations automatiquement, et seulement s'ils se sont déjà connectés
une fois. Ses managers et ses administrateurs le supervisent : ils voient ses conversations et les répartissent à la
main. C'est pourquoi le poids ne s'affiche qu'en face des agents, et seulement pour la règle « au hasard ». Un groupe
sans agent qui puisse recevoir garde la conversation.

**3. Lui envoyer des conversations.** Dans l'Inbox, le menu d'affectation de la conversation ouverte propose les
groupes, puis les personnes. Choisissez un groupe : sa règle s'applique tout de suite, et le badge à côté du nom du
client dit qui la suit (le prénom de l'agent choisi, ou « Groupe Sinistres » quand le groupe la garde).

Dans un
scénario, le bloc « Assigner à un groupe/agent » fait la même chose sans personne : un client qui choisit « Déclarer un
sinistre » part au groupe « Sinistres ».

Dans le menu de gauche de l'Inbox, sous « Affectation », chaque groupe a sa ligne avec le nombre de conversations qu'il
garde, sous « Non affecté » et avant les collaborateurs.

**4. Régler qui réaffecte, et ce que voit chacun.** Dans Paramètres > Général, la section « Affectation et visibilité »
réunit les réglages des administrateurs. Changez ce qu'il faut, puis cliquez « Enregistrer ».

Qui peut confier une conversation à quelqu'un d'autre :
- « Un agent peut réaffecter une conversation qui lui est confiée », coupé au départ : activé, il la confie aux membres
  et aux groupes de ses groupes, ou à toute l'équipe s'il n'est dans aucun groupe ;
- « Un manager peut affecter hors de ses groupes », activé au départ : coupé, il ne confie qu'aux membres et aux groupes
  de ses groupes, ou à toute l'équipe s'il n'est dans aucun groupe.

Ce que voit chacun dans l'Inbox :
- un agent voit **les siennes**, **les siennes et celles de ses groupes** (celles qu'un de ses groupes garde),
  **les siennes, celles de ses groupes et de ses collègues de groupe**, ou **toute l'entreprise** ;
- un manager voit **celles de ses groupes, affectées ou non**, ou **toute l'entreprise** ;
- chacun a sa case « Et les conversations non affectées ».

Une conversation qu'un membre ne voit pas n'existe pas pour lui : ni dans ses dossiers, ni dans ses compteurs, ni par
son adresse. Les administrateurs voient tout et affectent partout. Au départ, tout le monde voit toute l'entreprise,
non affectées comprises : rien ne change tant que vous ne restreignez pas.

**Bon à savoir.** Supprimer un groupe (« Supprimer », sur sa ligne) rend les conversations qu'il gardait aux non
affectées ; la confirmation dit combien. Retirer quelqu'un d'un groupe ne lui retire pas les conversations qui lui sont
déjà confiées. En offre Pro, tout membre est administrateur : la carte Groupes s'affiche fermée, avec le lien vers
l'offre. Les mêmes gestes se font depuis Claude, connecté à votre espace : lister, créer, modifier ou supprimer un
groupe, lui confier une conversation, régler ces règles, et monter un scénario dont le bloc « Assigner » vise un groupe.
