# L'e-mail aller-retour du Business

> **Pour l'agent qui exécute :** superpowers:executing-plans, tâche par tâche, un test rouge avant chaque code.

**But** : un client répond à un e-mail de scénario, sa réponse arrive dans sa conversation, et l'équipe lui répond par e-mail
depuis l'Inbox. C'est la dernière fonction que la page Tarifs dit incluse dans le Business et que le code n'a pas.

**Spec** : [2026-10-27-offre-business-design.md](../specs/2026-10-27-offre-business-design.md), « L'e-mail aller/retour (lot 3) ».

## Ce que Julien a décidé (2026-12-27)

- **Un e-mail reçu va dans « À traiter »**, et le scénario ou l'agent IA qui suit le client sur WhatsApp continue. Aucune
  automation « E-mail reçu » dans ce lot.
- **Un interrupteur par boîte**, « Recevoir les réponses dans l'Inbox » (Tools > SMTP email). Éteint sur les boîtes en place,
  allumé sur une boîte créée en Business ou en Entreprise. Éteint, rien ne change : la réponse part à la boîte du client.

## La réception : Cloudflare Email Routing

| | Cloudflare | Resend |
|---|---|---|
| Prix | Réception gratuite, sans limite ; un Worker, 100 000 appels par jour en gratuit | Chaque e-mail reçu compte dans nos 100 par jour, ceux des liens d'inscription |
| Contenu | Transmis, pas gardé | Gardé 30 jours, aux États-Unis |
| Sous-traitant | Déjà déclaré, notre DNS y est | Déjà déclaré, pour nos e-mails de service |

Lu dans leurs documentations le 2026-12-27. Un Worker reçoit l'e-mail, le signe et le poste à notre API. L'adresse est
`reponse+<jeton>@reponses.messagingme.app` : la règle fixe et le « + » sont obligatoires, l'attrape-tout de Cloudflare ne vaut
pas pour un sous-domaine. L'espace d'un client d'agence prend `reponses.` sur `DOMAINE_AGENCES`, jamais notre nom.

## Contraintes

- 🔴 Le jeton (130 bits, minuscules, 64 caractères au plus avant le @) désigne seul l'espace et la conversation. L'adresse de
  l'expéditeur s'affiche, elle ne décide de rien.
- 🔴 La signature se vérifie avant toute lecture du message : HMAC SHA-256 de l'instant, du destinataire, de l'expéditeur et de
  l'empreinte du corps, à temps constant, cinq minutes de tolérance. `EMAIL_ENTRANT_SECRET` vide : tout est refusé.
- 🔴 Une réponse n'est jamais perdue en silence. Un refus (jeton inconnu, message trop lourd) revient à l'expéditeur par son
  propre serveur, avec une phrase lisible ; une panne chez nous lui fait réessayer.
- 🔴 Une réponse à une adresse déjà donnée entre tant que la conversation existe, même si l'espace a changé d'offre ou éteint
  l'interrupteur depuis. Conversation effacée : l'expéditeur reçoit le refus.
- 🔴 Règle de lecture : ce qui MONTRE le fil inclut l'e-mail ; ce qui décide d'un geste WhatsApp, le compte ou le facture
  l'exclut (fenêtre de 24 h, mémoire de l'agent IA, analyse, HubSpot, temps de réponse de l'équipe).
- Le HTML reçu ne s'affiche jamais : on garde le texte, 20 000 caractères au plus. Le type d'une pièce se lit sur ses octets.

## Tâche 0 : l'essai à blanc de Cloudflare, avant tout code produit

`ops/cloudflare/reception-email/` (le Worker, sa configuration, son test). Il vérifie la taille (15 Mo), signe, poste, essaie
trois fois. Trois mesures, qui peuvent changer la suite :

1. Ce que reçoit l'expéditeur quand le Worker échoue. La documentation ne le dit pas. Un refus définitif : il doit porter notre
   phrase. Un refus temporaire : son serveur réessaie, c'est ce qu'on veut.
2. Le temps de calcul d'un message de 15 Mo : le gratuit donne 10 ms. Au-delà, plafond plus bas ou offre payante, au choix de Julien.
3. Nos e-mails d'inscription passent toujours SPF et DKIM une fois la réception allumée : elle ajoute un MX et un SPF à la racine
   du domaine, qui n'en a pas aujourd'hui.

## Tâche 1 : la base et l'offre

- Migration (numéro par `npm run migrations`) : `email_accounts.reponses_dans_inbox` (faux par défaut) ;
  `conversations.email_a_traiter_le` ; table `email_fils` (jeton, espace, conversation en cascade, boîte, sujet, identifiant et
  références du dernier message reçu). Aucune adresse de personne dans `email_fils`.
- Fonction d'offre `email_aller_retour` : Business et Entreprise. `email` ne bouge pas.
- `email` entre dans `CANAUX`. 🔴 `canalDuFil` doit le laisser passer : aujourd'hui, tout message du fil d'un visiteur est forcé
  en `site`, et un e-mail s'afficherait dans son panneau de live chat.
- 🔴 `email_fils` entre dans `SUIVENT_LE_FIL` : sinon le jeton meurt quand un visiteur continue sur WhatsApp.

**Tests** : la grille ; le fil d'un visiteur ; la réunion de deux fils ; l'effacement d'un contact emporte ses jetons.

## Tâche 2 : l'aller

`src/workflow/wiring.ts`, `src/email/{smtp,gmail,resolver}.ts`, `src/email/fils.pg.ts` (neuf).

- Fonction ouverte, interrupteur allumé et destinataire égal au champ `email` de la fiche : l'e-mail part seul, avec son adresse
  de réponse au nom de la boîte, et s'inscrit dans la conversation (canal `email`, sujet, texte).
- 🔴 Les autres destinataires du bloc reçoivent un second e-mail, avec l'adresse de réponse de la boîte : avec le même, la réponse
  d'un collègue en copie cachée entrerait dans la conversation du client.
- `SmtpMessage` gagne `replyTo`, `inReplyTo`, `references`, en SMTP comme en Gmail. Une trace ratée ne fait pas échouer l'envoi.

**Tests** : interrupteur éteint = l'envoi d'aujourd'hui, à l'octet près ; adresse fixe ; trois destinataires dont le contact ; Gmail.

## Tâche 3 : le retour

`src/http/webhook-email.ts` (classe `signature-service`), `src/email/entrant.ts`, file `email-entrant`.

- La porte : signature, jeton, plafonds par fil et par espace (`CompteurDebit`), lecture du message (`postal-mime`, sans
  dépendance), dépôt des pièces, mise en file. Elle ne répond « reçu » qu'une fois le message en file.
- Le worker : `recordInbound` en canal `email`, `email_a_traiter_le` posé, rien d'autre. Ni parcours, ni agent, ni automation.
- Le texte nouveau est séparé de l'historique cité (Gmail, Outlook, Apple Mail, français et anglais). Dans le doute, tout est
  gardé ; coupé, le message entier reste lisible d'un clic.
- Cinq pièces au plus, un message chacune, dans `documents_contact` : sept jours, comme un média WhatsApp. Une pièce refusée est
  nommée dans le fil. Les images de signature sont ignorées.
- Une réponse automatique (`Auto-Submitted`, `Precedence`) est écartée et journalisée. Le mot STOP seul vaut un STOP, comme sur WhatsApp.
- Le même message livré deux fois n'entre qu'une fois (identifiant tiré du jeton et du `Message-ID`).

**Tests** : signature fausse, vieille, absente ; jeton d'un autre espace ; doublon ; réponse d'absence ; de vrais messages
anonymisés de Gmail, Outlook et Apple Mail ; un programme renommé en PDF ; un message sans texte.

## Tâche 4 : voir, dans l'Inbox

- 🔴 `A_TRAITER_SQL` : `email_a_traiter_le` y suffit, MÊME si un scénario tient le fil (il l'exclut aujourd'hui). Il s'efface à la
  réponse d'un opérateur ou à « Traité », jamais par un message du scénario. La cloche sonne aussi ; la page HubSpot, non.
- La bulle : pastille « E-mail », sujet, « Voir le message entier », et l'adresse de l'expéditeur si ce n'est pas celle de la fiche.
- `tests/canal-email-inventaire.test.ts` : chaque fichier de `src/` qui lit `conversation_messages` est classé « montre » ou
  « exclut », avec sa raison. Un lecteur neuf non classé rend le test rouge.

## Tâche 5 : répondre, dans l'Inbox

- `POST /tenants/:tenantId/conversations/:conversationId/reply-email` `{ text, redactionOrigine? }`, par
  `envoyerEmailDansLeFil` (`src/inbox/envoi-operateur.ts`). « Re: » du sujet, même fil, même adresse de réponse. Texte seul.
- Elle part à l'expéditeur du dernier e-mail reçu, affiché avant l'envoi. Ni fenêtre de 24 h, ni prise de main sur WhatsApp : ce
  sont deux échanges, comme pour un e-mail reçu.
- Elle entre dans `tests/optout-chemins.test.ts`, exemptée comme toute réponse humaine. La machine n'a pas ce chemin.
- Le composeur montre « WhatsApp » et « E-mail » dès qu'un e-mail a été reçu, réglé sur le canal du dernier message du client.
  Boîte supprimée, non vérifiée ou accès Google retiré : le choix est grisé et dit pourquoi. Au téléphone aussi.

**Tests** : affectation à un autre ; fenêtre fermée ; boîte supprimée ; e2e ordinateur et téléphone.

## Tâche 6 : ce que la fonction embarque

- L'interrupteur dans Tools > SMTP email et dans l'outil `update_email_account` ; `get_conversation` montre le canal.
- Neuf langues (`console:langues`), fiches d'aide de l'envoi d'e-mail et de l'Inbox (français, anglais, portugais), FAQ du plugin,
  `doc:md`, `vitrine:cas`. Page Tarifs : la ligne prend `data-fonction="business:email_aller_retour"`. Page Sous-traitants :
  Cloudflare reçoit aussi les réponses par e-mail.
- `documentation.md`, `features.md`, et la règle « pas de multicanal » du `CLAUDE.md`, réécrite.

## Tâche 7 : les jaunes qui partent avec ce lot

L'analyse des conversations (`todo.md`, relecture du 2026-12-24) : un refus durable marqué `failed`, le double débit, l'espace
redescendu, le test de la garde ; et l'annonce des cinq outils HubSpot par `offreDeLOutil`. Commit séparé.

## Hors du lot

L'automation « E-mail reçu », les pièces jointes envoyées, l'agent IA qui répond par e-mail, l'étage e-mail des campagnes,
l'analyse des e-mails, un événement webhook pour un e-mail reçu.

## Méthode de livraison

**Implémenteur par lot + revue humaine du DIFF**, parce que la production emprunte tous ces chemins (envoi, webhook, migration) et
que le fil porte des invariants invisibles : « À traiter », la fenêtre de 24 h, la réunion de deux fils. UNE relecture
indépendante, en fin de lot. L'interrupteur éteint est le retour arrière.

**L'essai réel qui clôt le lot**, sur la SANDBOX en Business, depuis un vrai téléphone : un scénario envoie un e-mail ; y répondre
de Gmail avec une photo ; la conversation passe dans « À traiter » pendant que le scénario continue ; répondre de l'Inbox ; le
message arrive dans le même fil Gmail ; répondre encore. Puis d'Outlook. Puis écrire à une adresse inventée : le refus revient.

## Déploiement

1. **Julien, chez Cloudflare** : allumer Email Routing sur le domaine et sur celui des agences, ajouter le sous-domaine
   `reponses`, activer les adresses avec « + », puis lancer la commande qui dépose le Worker.
2. **Julien** : `EMAIL_ENTRANT_SECRET`, la même valeur dans le Worker et dans le conteneur de l'API.
3. API et workers, `migration=avant` : l'effacement d'un contact et l'Inbox lisent les colonnes neuves.
4. La console APRÈS l'API : elle appelle une route neuve. Puis le plugin, l'aide et la vitrine.
5. L'essai réel, puis l'annonce. Aucune boîte existante ne bascule d'elle-même.
