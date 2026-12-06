# Gmail dans Tools > SMTP email : conception (2026-12-06)

Demande de Julien du 2026-12-06 : « intégrer une boîte Gmail dans Tools > SMTP mail ». Entre le préréglage à mot de
passe d'application et un bouton « Connecter Gmail », Julien a choisi le bouton, le même jour.

## Intention

Un client qui écrit déjà depuis Gmail ou Google Workspace veut que le bloc « Envoi de mail » de ses scénarios parte de
cette boîte, sans saisir de serveur, de port ni de mot de passe d'application. Aujourd'hui, l'écran accepte Gmail
seulement si on y tape `smtp.gmail.com`, 465, SSL et un mot de passe d'application. Rien ne le dit, et le mot de passe
normal du compte est refusé par Google. Un administrateur Workspace peut aussi avoir interdit ces mots de passe.

## Objectifs

- Un bouton « Connecter Gmail » dans Tools > SMTP email. Il ouvre Google, l'admin choisit son compte et accepte l'envoi
  de mails, puis la boîte apparaît dans la liste à côté des boîtes SMTP, avec son adresse.
- Une boîte Gmail sert partout où sert une boîte SMTP : le bloc « Envoi de mail », le bouton « Tester », le choix de la
  boîte dans l'éditeur, la recette d'un scénario (`list_email_accounts`, `create_scenario`).
- Ce qui se modifie sur une boîte Gmail : le libellé, le nom d'expéditeur, l'adresse de réponse. Rien d'autre.
- Un accès retiré chez Google (mot de passe changé, accès révoqué, six mois sans usage) se voit sur la ligne
  (« Accès retiré »). « Reconnecter » garde la MÊME boîte, donc les scénarios qui la désignent continuent.
- Gmail personnel et Google Workspace.

## Non-objectifs

- Lire, recevoir ou archiver des mails : aucun droit de lecture n'est demandé.
- Les alias « Envoyer en tant que » de Gmail : on envoie depuis l'adresse du compte connecté.
- Connecter Gmail depuis Claude : c'est un geste de l'admin dans la console, comme pour Google Sheets. Claude voit la
  boîte, la teste, la renomme et la choisit dans un scénario.
- Outlook et Microsoft 365 en OAuth.
- Relever les plafonds d'envoi de Gmail : ce sont ceux du compte du client.

## Anti-objectifs (raté même si ça marche)

- 🔴 Le droit `https://mail.google.com/`, qui lit et supprime toute la boîte. Il est « restreint » et impose un audit de
  sécurité annuel. On demande seulement `gmail.send`, plus `openid email` pour connaître l'adresse.
- 🔴 Un destinataire en copie cachée perdu ou exposé. Le bloc met le premier destinataire en « À » et les autres en
  copie cachée (fuite de données personnelles sinon, `src/workflow/wiring.ts`). L'API Gmail lit les destinataires dans
  les en-têtes du message brut, et nodemailer RETIRE l'en-tête `Bcc` du message qu'il compile, sauf demande expresse.
  Sans précaution, les destinataires cachés ne reçoivent rien, en silence.
- 🔴 Un envoi depuis la boîte d'un autre espace. La règle reste celle des boîtes SMTP : tout se lit par espace et par
  identifiant, et le cache du résolveur garde sa clé `${tenantId}:${accountId}`.
- 🔴 Couper Google Sheets, ou la boîte Gmail d'un autre espace, en supprimant une boîte. Une révocation chez Google
  retire à l'application tous les droits que ce compte lui avait donnés.
- Un échec silencieux : un accès retiré ou un plafond Gmail atteint doit produire un message clair au bouton « Tester »
  et, depuis un scénario, une ligne dans Sécurité > Journal des erreurs (moitié système).
- 🔴 Couper les boîtes Gmail en débranchant Google Sheets : le débranchement de Sheets révoque aujourd'hui dès qu'aucun
  autre espace n'a de connexion Sheets sur ce compte, sans regarder les boîtes Gmail.

## Contraintes (faits relevés le 2026-12-06)

Lus sur developers.google.com et support.google.com, sauf ce qui est marqué « à constater » :

- `https://www.googleapis.com/auth/gmail.send` est classé « Sensitive » ; `https://mail.google.com/` est « Restricted ».
  L'envoi SMTP par XOAUTH2 exige le second, d'où l'envoi par l'API Gmail.
- Un droit sensible impose la **vérification de l'application par Google**. Il faut une page d'accueil sur un domaine
  vérifié, une politique de confidentialité liée depuis cette page et depuis l'écran de consentement, une vidéo de
  démonstration du parcours et de l'usage du droit, et une justification. Google ne s'engage sur aucun délai (« might
  require several months »). Avant la vérification, l'utilisateur voit l'écran « Google n'a pas validé cette
  application » avant le consentement, et l'application est limitée à **100 nouveaux utilisateurs au total**.
- Le client « code » de Google Identity Services, celui de Google Sheets (`web/lib/google-scripts.ts`), n'a pas de champ
  `prompt`, et `requestCode()` ne prend aucun paramètre. Google ne rend un jeton de rafraîchissement qu'au premier
  consentement d'un compte, sauf avec `prompt=consent`. Sheets contourne ce point en prêtant le jeton d'un autre espace
  (`jetonDuMemeCompte`).
- La révocation (`oauth2.googleapis.com/revoke`) retire tous les droits que le compte a donnés à l'application, pour
  tous ses jetons. Le commentaire de `src/http/integration-google-sheets.ts` le dit aussi.
- API Gmail : `POST https://gmail.googleapis.com/gmail/v1/users/me/messages/send`, corps `{ "raw": <message RFC 2822
  en base64url> }`. C'est un hôte fixe de confiance : `fetch` avec `withRetry`, pas `fetchPublic`. Gmail réécrit l'en-tête
  `From` vers l'adresse du compte quand ce n'est pas un alias configuré, et retire `Bcc` des copies livrées (à constater
  à l'essai réel).
- Plafonds d'envoi de Gmail : 500 destinataires par jour pour un compte gmail.com, 2 000 pour Workspace (aide Google,
  « Gmail sending limits »). C'est le plafond qui mord en premier. Au-delà, Gmail refuse l'envoi jusqu'au lendemain.
- Existant à réutiliser : la table `email_accounts` (0062), `EmailAccountResolver` (`src/email/resolver.ts`, cache de
  cinq minutes), et `src/google/oauth.ts` (échange du code, jeton d'identité vérifié, jetons d'accès gardés en mémoire
  par processus, `ConnexionGoogleRefusee` sur `invalid_grant`, révocation). `GOOGLE_CLIENT_ID` est posé des deux côtés ;
  `GOOGLE_CLIENT_SECRET` ne l'est pas encore. Google Sheets l'attend aussi.
- Les routes email sont réservées aux admins et à l'offre qui a la fonction `email` (`toutes('email')`,
  `src/server.ts`). Les nouvelles routes entrent dans le même module, donc sous la même garde.
- La politique de confidentialité vit sur www.messagingme.fr (WordPress), hors du dépôt.

## Approches

**Comment le client branche Gmail** (tranché par Julien le 2026-12-06)
- **Retenue : un bouton « Connecter Gmail » (OAuth), avec envoi par l'API Gmail.**
- Écartée : un préréglage SMTP avec mot de passe d'application. Livrable le jour même et sans validation Google, mais il
  exige la validation en deux étapes, et certains admins Workspace interdisent ces mots de passe.
- Écartée : SMTP en XOAUTH2, qui exige le droit restreint `https://mail.google.com/`.

**La fenêtre de Google** (choix du concepteur)
- **Retenue : une redirection pleine page vers Google**, avec `access_type=offline` et `prompt=consent select_account`.
  Google revient sur une page de la console, qui passe le code à l'API sous la session de l'admin. Avec
  `prompt=consent`, Google rend un jeton de rafraîchissement à CHAQUE connexion : aucun prêt de jeton entre espaces, et
  une reconnexion marche toujours.
- Écartée : le client « code » de GIS en fenêtre surgissante, celui de Sheets. Sans `prompt`, il ne rend pas de jeton
  à la deuxième connexion d'un même compte (deuxième espace, boîte supprimée puis reconnectée, compte déjà branché à
  Sheets). Le prêt de jeton n'y répond qu'en partie : un jeton de Sheets n'a pas le droit d'envoyer.
- Écartée : une fenêtre surgissante ouverte par la console vers l'adresse de Google. Le lien `window.opener` risque de
  se perdre au passage chez Google (Cross-Origin-Opener-Policy), ce qui demanderait un canal de plus. La redirection
  pleine page n'a pas ce risque.

**Le rangement** (choix du concepteur)
- **Retenu : une boîte Gmail est une ligne de `email_accounts`.** Le bloc, la recette, les outils de Claude et la
  duplication d'un scénario désignent déjà `email_accounts.id`. On ajoute deux colonnes : `fournisseur` (`smtp` ou
  `gmail`, défaut `smtp`) et `acces_retire_le`. Pour une boîte Gmail, `password_enc` porte le jeton de rafraîchissement
  chiffré, `username` et `from_address` portent l'adresse du compte, et `host`, `port`, `secure` portent le point d'accès
  de l'API (`gmail.googleapis.com`, 443, vrai). Aucune colonne NOT NULL n'est relâchée.
- Écartée : une table `gmail_connexions` à part. Chaque lecteur d'une boîte devrait lire deux tables.

## Conception

### Le parcours de connexion

1. Tools > SMTP email affiche deux boutons : « Connecter Gmail » et « Connecter une boîte SMTP » (le bouton actuel).
   « Connecter Gmail » ne s'affiche que si l'instance a son client OAuth Google et sait chiffrer. `GET email/accounts`
   rend `gmailDisponible`.
2. Au clic, la console appelle une route d'espace (admin) avec son origine et, pour une reconnexion, l'identifiant de
   la boîte. L'API rend l'adresse de Google. Cette adresse porte un état signé par le serveur, qui ne se forge pas et
   qu'on ne peut pas rejouer ailleurs : l'espace, le membre, la boîte à reconnecter, une expiration à dix minutes. La
   console navigue vers Google.
3. Google revient sur une page de la console (sous `AppShell`, donc avec la session), avec `code` et `state`, ou avec
   `error=access_denied` (l'admin a refusé). La page poste le code, l'état et son origine à une route d'espace.
4. L'API vérifie que l'état est intact, non expiré, émis pour CET espace et CE membre (refus nommé sinon, par exemple
   quand l'admin a changé d'espace dans un autre onglet). Elle n'accepte que l'origine d'une page de la console
   (`originesConsole`, comme Sheets), échange le code avec l'adresse de retour exacte, et exige trois choses : le droit
   `gmail.send` parmi les droits accordés (Google laisse décocher), une adresse vérifiée dans le jeton d'identité, et un
   jeton de rafraîchissement.
5. Pour une connexion neuve, l'API crée la boîte, avec l'adresse comme libellé (suffixée si ce libellé est pris). Pour
   une reconnexion, elle remplace le jeton de la boîte désignée, efface `acces_retire_le` et invalide le cache, mais
   seulement si l'adresse est la même. Sinon, refus 409 : « Connectez le compte <adresse> ». Le geste entre au journal
   des actions avec le fournisseur, jamais avec le jeton.
6. La console revient sur la liste et propose « Tester ».

### L'envoi

- `EmailAccountResolver.prepareSend` sait quel fournisseur sert chaque boîte. Pour une boîte Gmail, l'envoyeur compile
  le message avec nodemailer (mêmes champs que `sendSmtpEmail` : nom d'expéditeur, réponse à, À, copie cachée, sujet,
  texte ou HTML), **en gardant l'en-tête `Bcc` dans le brut**. Il l'encode en base64url et le poste à l'API Gmail avec
  un jeton d'accès de `JetonsGoogle`.
- Sur un 401, l'envoyeur oublie le jeton d'accès et rejoue une seule fois. Sur `ConnexionGoogleRefusee` (invalid_grant)
  ou sur un 403 de droit manquant, il pose `acces_retire_le`, invalide le cache, puis lève « Google a retiré l'accès à
  cette boîte : reconnectez-la dans Tools > SMTP email ». Sur un 429 ou un 5xx, il fait des reprises bornées
  (`withRetry`), puis lève. Sur un refus de plafond quotidien, il lève « Plafond d'envoi quotidien de Gmail atteint ».
  Au bouton « Tester », elles donnent un 422 avec leur message. Dans un scénario, l'envoi reste au mieux, comme un échec
  SMTP d'aujourd'hui (le parcours continue, l'échec est compté). Mais ce chemin ne garde aucun message lisible
  (`src/workflow/executor.ts`, branche `sendEmail`), donc les deux causes nommées entrent en plus au journal des erreurs
  système, comme les échecs de Google Sheets (`noterEchecSheets`, `src/google/ecriture-scenario.ts`, source `scenario` :
  aucune contrainte à élargir) : une ligne quand l'accès est marqué retiré (une seule fois, au marquage), et une ligne par
  boîte et par jour pour le plafond quotidien (retenue en mémoire du processus : au pire une ligne par copie du worker).
  Un échec SMTP ordinaire n'y entre pas dans ce lot (backlog).
- `JetonsGoogle` et le client HTTP de Google sont injectés dans le résolveur, au socle : l'API (bouton « Tester ») et le
  worker (scénarios) envoient tous les deux. Le cache de cinq minutes du résolveur couvre une reconnexion faite par
  l'API et que le worker n'a pas vue.

### La liste et l'édition

- Chaque ligne affiche le fournisseur (pastille « Gmail »), l'adresse et l'état : « Vérifiée », « Non testée » ou
  « Accès retiré ».
- « Modifier » sur une boîte Gmail n'ouvre que trois champs : le libellé, le nom d'expéditeur et la réponse à. Côté
  serveur, un changement de `host`, `port`, `secure`, `username`, `password` ou `fromAddress` sur une boîte Gmail est
  refusé (400). Le refus vaut pour la route et pour `update_email_account`.
- « Reconnecter » est toujours proposé sur une boîte Gmail, et mis en avant quand l'accès est retiré.
- La suppression reste douce, comme aujourd'hui. La révocation chez Google n'a lieu que si aucune autre boîte Gmail
  vivante (tous espaces confondus) ni aucune connexion Google Sheets ne porte la même adresse. Elle se tente au mieux :
  un échec chez Google n'empêche pas la suppression.
- Le lot touche aussi Google Sheets (`src/http/integration-google-sheets.ts`) : son débranchement ne révoque plus si
  une boîte Gmail vivante porte la même adresse, et son message `sans_jeton` dit que retirer l'accès chez Google coupe
  aussi les boîtes Gmail de ce compte (elles passent alors en « Accès retiré » et se reconnectent).

### L'ouverture (décision de Julien, 2026-12-06)

Le bouton s'affiche chez tous les espaces qui ont la fonction `email` dès le déploiement, sans attendre la vérification
de Google. Conséquences acceptées :
- chaque client voit l'écran « Google n'a pas validé cette application » avant le consentement. La fiche d'aide le
  montre et dit le geste pour passer (« Paramètres avancés », puis « Accéder à Messaging Me ») ;
- chaque connexion prend une des 100 places d'avant validation, valables à vie pour le projet Google ;
- un compte Workspace dont l'administrateur bloque les applications non validées ne peut pas se connecter. Le refus le
  dit et renvoie vers son administrateur.

### Les outils de Claude

- `list_email_accounts` rend le fournisseur et l'état de l'accès. Sa description dit qu'une boîte Gmail se connecte dans
  la console.
- `update_email_account` refuse les champs SMTP sur une boîte Gmail et dit pourquoi.
- `test_email_account` ne change pas.

### La migration

Deux colonnes sur `email_accounts` : `fournisseur text not null default 'smtp'` avec un CHECK nommé (`smtp`, `gmail`),
et `acces_retire_le timestamptz`. Le chemin chaud la lit (`getDecrypted`, appelé par le bloc « Envoi de mail ») : elle
part **seule**, en `migration=avant`, avant le code. L'ancien code ignore les deux colonnes, donc il survit. Elle prend un
`lock_timeout` de 5 s. Son numéro se lit par `npm run migrations` au moment de l'écrire (0348 est prise par WooCommerce
le 2026-12-06).

Retour arrière d'image : l'ancien code traiterait une boîte Gmail comme une boîte SMTP vers `gmail.googleapis.com:443`,
avec le jeton comme mot de passe. L'envoi échoue avec un message, sans fuite.

### Côté Google (gestes de Julien, textes préparés par le lot)

- Google Auth Platform, « Data access » : ajouter `https://www.googleapis.com/auth/gmail.send`.
- « Clients », le client web : ajouter l'adresse de retour de la page de la console, pour chaque origine qui sert la
  console.
- « Branding » : la page d'accueil et la politique de confidentialité. La politique de www.messagingme.fr reçoit un
  paragraphe Gmail, avec l'engagement « Limited Use » des données Google. Le texte est préparé par le lot.
- « Verification Center » : soumettre avec la justification et la vidéo. Le lot prépare le texte de la justification et
  le déroulé de la vidéo. La vidéo se tourne après le déploiement, sur la vraie console.
- L'application doit être « In production », sinon les jetons expirent au bout de sept jours. Google Sheets le demande
  déjà.
- `GOOGLE_CLIENT_SECRET`, sur le conteneur et sur la machine des workers. C'est le même geste que pour Sheets.

### Ce que la livraison embarque

La section SMTP email de `features.md`, la fiche d'aide qui explique comment brancher une boîte (et sa version anglaise,
avec les empreintes), le manuel (`documentation.md`), le journal, les descriptions des outils de Claude (puis `doc:md`),
le bot d'aide rechargé (`aide:charger`), et les textes pour Google (justification, vidéo, paragraphe de confidentialité).

### L'essai réel qui clôt la fonction

Après le déploiement et les réglages Google, dans la SANDBOX :
- connecter un Gmail (l'écran « non validée » est attendu tant que Google n'a pas vérifié l'application) ;
- « Tester » vers une autre adresse ;
- un scénario dont le bloc « Envoi de mail » a deux destinataires : la copie cachée est reçue et n'apparaît pas dans
  les en-têtes de l'autre ;
- « Reconnecter » ;
- supprimer la boîte : l'accès disparaît de myaccount.google.com/permissions, sauf si Sheets se sert du même compte ;
- refaire le tout avec un compte Workspace si on en a un sous la main.

### Laissé au constructeur

- Le chemin de la page de retour dans la console, et la forme exacte de l'état signé : HMAC sur une clé dérivée d'un
  secret serveur existant, ou ligne en base.
- Le suffixe d'un libellé déjà pris.
- La mise en page des deux boutons et de la pastille, sans logo Gmail tant que Julien ne l'a pas accordé (comme Sheets).
- Le classement exact des réponses d'erreur de l'API Gmail (plafond quotidien, droit manquant, message invalide), à
  partir de leur documentation.
