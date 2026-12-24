---
source_section: Comptes & authentification
source_empreinte: 9b4aa6
---
# Inviter mon équipe, et gérer les accès

**On n'ajoute un collaborateur que par invitation.** Depuis le menu Compte, en haut à droite,
« Compte & équipe » permet à un administrateur d'inviter quelqu'un par son adresse e-mail et de lui donner
son rôle. La personne reçoit un message à votre nom, avec votre adresse (« X (adresse) vous invite à rejoindre
l'espace Y »). Le lien ouvre la page de l'invitation, qui redit l'espace et qui invite : elle y entre avec Google à
l'adresse invitée, avec son mot de passe actuel si elle a déjà un compte Messaging Me, ou en en choisissant un. Tant
qu'elle ne l'a pas fait, son compte reste « invité », et il n'ouvre rien : ni Google, ni la connexion par mot de passe,
ni Claude Code ne la font entrer dans votre espace sans passer par ce lien. Le lien vaut 7 jours ; passé ce délai,
supprimez le compte invité et invitez-la de nouveau. **L'e-mail n'arrive pas** (filtre de sa messagerie, indésirables) :
sur sa ligne « Invité », « Copier le lien » vous donne un lien neuf, à lui envoyer par le moyen de votre choix. Il vaut
7 jours et remplace celui de l'e-mail. Si son adresse a déjà un compte Messaging Me, ce lien ne lui laisse pas choisir
de mot de passe : elle entre avec Google, ou par l'invitation reçue par e-mail. Supprimer un membre éteint aussi les outils d'agent qu'il avait
activés depuis Claude : un administrateur les rallume depuis l'onglet Outils de l'agent. Vous ne pouvez pas créer un
compte en choisissant vous-même son mot de passe, et c'est voulu : personne d'autre que la personne concernée ne doit
connaître le sien.

**Au-delà des utilisateurs de votre offre**, l'invitation est refusée. En formule Pro, elle vous propose d'ajouter un
utilisateur payé : son prix s'affiche, rien n'est facturé avant votre confirmation, puis le prorata jusqu'à la fin de
la période est prélevé sur la carte de la formule Pro et l'invitation part. La page Offre retire un utilisateur payé, sans
remboursement, une fois le membre en trop désactivé. En Business, un utilisateur de plus se demande au Support.

**Trois rôles, à partir du Business.** En formule Pro, chaque membre est administrateur : l'invitation ne propose pas de
rôle, et un rôle déjà donné reprend effet si l'espace passe en Business.


- **Administrateur** : tout l'espace, réglages compris.
- **Manager** : l'Inbox, plus le centre de Sécurité, où il consulte les désabonnés, la politique d'annonce
  d'IA, le journal des actions et celui des erreurs. Il lit, il ne règle pas : brancher un connecteur sur le
  consentement ou changer la politique d'annonce d'IA engagent votre marque et restent réservés à un
  administrateur. Il dispose aussi, dans Paramètres, du seul réglage qui l'y concerne.
- **Agent** : l'Inbox seule.

**Une même adresse peut ouvrir plusieurs espaces**, avec un seul mot de passe pour tous. Si la vôtre n'en
dessert qu'un, ce qui est le cas courant, vous entrez directement ; si elle en dessert plusieurs, un écran
vous demande lequel ouvrir. Votre rôle peut différer d'un espace à l'autre : administrateur ici, agent
ailleurs. **Une fois connecté, vous passez de l'un à l'autre** depuis le menu du compte, en haut à droite :
« Changer d'espace », juste au-dessus de « Déconnexion », liste vos autres espaces. En choisir un vous y fait entrer
directement, sans redonner votre mot de passe ni votre code, avec votre rôle dans cet espace. Le nom de l'espace où
vous êtes s'affiche en tête de ce menu. Votre session n'en est pas prolongée : elle se termine à la même heure
qu'avant. Un espace suspendu n'y est pas proposé.

**Créer son propre espace** se fait depuis la page d'inscription : vous donnez votre adresse, un lien vous
arrive par e-mail (valable 24 heures, il ne sert qu'une fois), et c'est sur la page de ce lien que vous nommez
l'espace et choisissez votre mot de passe ; vous en êtes l'administrateur. Sans clic de votre part, deux rappels au plus vous
apportent un lien neuf, valable sept jours ; « Ne plus recevoir ces e-mails », en bas, efface votre adresse. Si votre adresse
a déjà un compte, la page vous demande son mot de passe et ajoute l'espace tout de suite. Vous pouvez aussi passer par Google, à
l'inscription comme à la connexion : le rapprochement se fait sur l'adresse e-mail, donc un compte qui existe déjà
est simplement reconnu. Un espace qui vient de naître choisit d'abord sa formule (Free, l'essai de la formule Pro, ou un
échange pour Business et Entreprise), passe ensuite par son numéro WhatsApp (« Plus tard » le saute), puis par une
page qui donne tout pour piloter l'espace depuis Claude Code : les deux commandes qui installent le plugin Messaging Me
(puis /mcp dans Claude Code pour valider la connexion), la clé de votre application, montrée une seule fois, et
/messagingme:demarrer, qui lance la mise en service.

**La double authentification** ajoute un code au mot de passe. Chacun peut l'activer depuis « Mon compte » (menu
du compte, en haut à droite), après avoir redonné son mot de passe. Un administrateur peut aussi l'**exiger de tous
les administrateurs** de l'espace : dans Compte & équipe, carte « Sécurité de l'espace », case « Exiger la double
authentification pour tous les administrateurs ». Elle est décochée à la création de l'espace. Cochée, chaque
administrateur qui ne l'a pas encore la configure à sa prochaine connexion par mot de passe, et ne peut plus la
retirer ; une connexion Google n'en demande pas. Décocher la case redemande votre mot de passe. Pour la
configurer, vous scannez un QR code avec une application d'authentification (Google Authenticator, Microsoft
Authenticator…), vous saisissez le premier code, puis vous recevez **dix codes de secours** à conserver. Ils ne
seront plus affichés, et chacun ne sert qu'une fois. Ensuite, chaque connexion par mot de passe demande le code de
l'application, ou un code de secours dans le même champ ; chacun régénère ses codes de secours depuis « Mon
compte ». Après cinq codes faux de suite, le code de l'application est bloqué un moment (quinze minutes, puis
davantage) ; un code de secours reste accepté pendant ce temps. **Téléphone perdu** : un autre administrateur la
réinitialise depuis Compte & équipe, après avoir redonné son mot de passe ; si la personne a aussi accès à un autre
espace, c'est le support qui s'en charge.

**Mot de passe oublié** : un lien de réinitialisation part par e-mail. La réponse affichée est toujours la
même, que l'adresse existe ou non, pour qu'on ne puisse pas deviner qui a un compte chez vous. Chaque lien vaut
une heure, et une adresse en reçoit cinq par jour au plus : au-delà, ouvrez le plus récent. Pour changer un mot de
passe que vous connaissez, passez par « Mon compte ».

**Une vérification anti-robot à la connexion ?** Quand une adresse a reçu beaucoup d'essais de mot de passe en peu
de temps, d'où qu'ils viennent, la connexion demande cette vérification de Cloudflare avant d'entrer. Attendez
qu'elle se valide (un clic suffit parfois), puis cliquez de nouveau sur « Se connecter » : votre compte n'est pas
bloqué, c'est ce qui arrête un robot qui essaierait des mots de passe à votre place.

**Si votre session expire pendant que vous travaillez**, une bannière apparaît en haut de l'écran avec un
bouton « Se reconnecter ». Rien de ce que vous tentez d'enregistrer ne part en silence.

**Renommer l'espace** : en tête de Compte & équipe, la carte « Espace » montre le nom de l'espace dans un champ
modifiable ; Enregistrer le change tout de suite. C'est ce nom qui s'affiche quand une adresse ouvre plusieurs
espaces et doit choisir le sien à la connexion. Réservé aux administrateurs, de 1 à 80 caractères avec au moins une lettre ou un
chiffre, et chaque renommage apparaît dans le journal des actions (sans l'ancien ni le nouveau nom).
