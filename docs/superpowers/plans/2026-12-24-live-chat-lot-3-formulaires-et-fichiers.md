# Le chat sur le site, lot 3 : formulaires et fichiers

> **Pour l'agent qui exécute :** superpowers:executing-plans, tâche par tâche, un test rouge avant chaque code.

**But** : un visiteur remplit sur le site un formulaire fait dans Messaging Me, et envoie une photo, un document ou un son.
Le scénario avance, la fiche se remplit et l'Inbox montre la même chose que sur WhatsApp. À la fin de ce lot, un premier
client peut essayer le chat.

**Conception** : [2026-12-23-live-chat-site-design.md](../specs/2026-12-23-live-chat-site-design.md). Lots précédents :
[le canal](2026-12-23-live-chat-lot-1-canal.md), [discuter](2026-12-23-live-chat-lot-2-discuter.md). Leurs contraintes valent
ici, ce plan ne les redit pas.

**Une livraison, une relecture. Aucune migration** : les fichiers se rangent dans `documents_contact` (0291), qui sait déjà
garder un fichier par personne dans le bucket privé, l'effacer avec elle (purge) et le balayer à échéance.

## Contraintes de ce lot

- 🔴 Une réponse à un formulaire se juge sur le formulaire que NOUS relisons, jamais sur ce que le navigateur en dit : les
  champs, les choix permis, les conditions, ce qui est obligatoire.
- 🔴 Le type d'un fichier se lit sur ses octets. L'Inbox n'affiche que `MIMES_AFFICHABLES`, le reste se télécharge.
- 🔴 Passé la porte, c'est le code de WhatsApp : même message entrant (`formulaire`, `reponseFormulaire`, `media`), même
  rangement, même ordre. Aucune règle de formulaire ni de pièce jointe n'est réécrite pour le site.
- Les limites de Meta sont les nôtres : 80 caractères pour un champ court, 600 pour un champ long, un formulaire publié
  seulement (publié, il ne change plus : rien à figer dans le message).

## Tâche 1 : le formulaire, côté serveur

`src/chat-site/formulaire.ts`, `contenu.ts`, `envois.ts`.

- `BoutonDuSite` accepte `{ texte: string; formulaire: string }` : l'identifiant du formulaire que ce bouton ouvre. Un bloc
  Formulaire et un bouton de modèle qui en ouvre un s'écrivent tous deux ainsi.
- `formulaireDuSite(f)` : les écrans d'un formulaire publié ; un ancien formulaire simple en a un, fait de ses champs ; un refus
  nommé pour un formulaire écrit en JSON ou créé chez Meta.
- `validerReponse(ecrans, brut: unknown): Record<string, string | boolean | string[]> | null`. Dans l'ordre des écrans : un
  élément masqué par sa condition ou un champ facultatif vide sont ABSENTS du résultat (Meta fait pareil) ; une clé inconnue est
  ignorée ; un obligatoire manquant, un choix hors de la liste, un e-mail, un nombre, un téléphone ou une date mal formés rendent
  `null`.
- `sendFlow` du site écrit le message avec son bouton ; sinon il refuse, et l'équipe prend la conversation comme aujourd'hui.
  Le refus dit pourquoi : formulaire écrit en JSON ou créé chez Meta, ou pas encore publié.

**Tests** : les 11 types, chacun accepté et refusé ; une condition vraie, fausse, et sur un champ lui-même masqué ; l'ancien
formulaire simple ; un brouillon et un formulaire d'un autre espace refusés ; un modèle dont le bouton ouvre un formulaire.

## Tâche 2 : la porte

`src/http/chat-site.ts`, `lecture.pg.ts`.

| Route | Ce qu'elle fait |
|---|---|
| `GET /chat/:code/formulaires/:formulaire?message=` | Le formulaire que CE message propose à CE visiteur : ses écrans et son bouton final |
| `POST /chat/:code/messages` avec `formulaire: { id, message, valeurs }` | La réponse, à la place d'un texte |

Un message qui ne propose pas ce formulaire rend `appui` ; des réponses refusées rendent un code neuf, `formulaire` (422). Le
corps d'un message passe de 64 à 128 Ko. La définition ne se garde pas en cache : elle porte les images du formulaire.

**Tests** : le formulaire d'un autre visiteur, d'un autre espace, d'un message WhatsApp ; deux envois du même numéro.

## Tâche 3 : recevoir la réponse

`src/chat-site/entrant.ts`, `src/webhooks/flow-mapping.ts`.

- Le job porte `formulaire: { id, ref, valeurs } | null`. L'entrant est un `interactive`, `formulaire: true`,
  `reponseFormulaire` avec `_ref` et `flow_token` (`jetonDeFormulaire`), et `buttonPayload` en JSON : l'Inbox montre sa carte
  « Formulaire rempli » sans rien changer.
- `appliquerFormulaires(completions, …)` sort de `processFlowCompletions`, qui l'appelle.
- L'ordre de `handleWebhookJob` : ce que le bloc en attente range (`rangerParLesParcours`), le réglage du formulaire, puis les
  automations et l'avance.

**Tests** (intégration) : le même formulaire de deux écrans rempli sur WhatsApp et sur le site laisse la même fiche, le même
consentement, la même suite du scénario ; un élément rangé par le bloc n'est pas rangé une seconde fois.

## Tâche 4 : le panneau, remplir

`panneau.client.js`, `panneau.css`. Le bouton ouvre le formulaire par-dessus le fil : titre, retour à l'écran précédent,
fermer (ce qui est saisi reste tant que la page est ouverte), « Continuer », bouton final. Les 11 types, en champs natifs du
navigateur, qui signalent eux-mêmes ce qui manque. Les conditions jouent à chaque changement. Après l'envoi, le fil montre
« Formulaire envoyé » et le bouton est pris. Tout au clavier, chaque champ nommé, le focus rendu au bouton à la fermeture.

**Tests** : `tests/chat-site-panneau.test.ts` exécute le vrai fichier : aller-retour entre écrans, condition, obligatoire
manquant, refus du serveur (rien n'est perdu), double appui, un libellé hostile posé en texte.

## Tâche 5 : ranger et relire un fichier

`src/chat-site/pieces.ts`, `src/documents/store.pg.ts`, `src/inbox/media-entrant.ts`, `src/inbox/store.pg.ts`.

- `typeDePiece(octets): { type: 'image' | 'video' | 'document' | 'audio'; mime: string } | null` : JPEG, PNG, GIF, WebP ; PDF ;
  Word, Excel, PowerPoint et OpenDocument (anciens et nouveaux) ; texte ; MP4 et MOV (l'iPhone) ; MP3, M4A, OGG, WAV. Le reste
  est refusé.
- `PgDocumentsContact.deposerPiece({ tenantId, visiteurId, messageId, nom, mime, octets }, plafondOctets): Promise<string | null>` :
  la ligne d'abord, qui réserve la place sous le plafond de l'espace, puis l'objet ; `null` si l'espace est plein. L'identifiant
  (`site:chat_…`) dérive du message : un envoi renvoyé ne range rien deux fois. `lirePiece(tenantId, mediaId)`.
- `purgerEchus` efface une pièce au bout de `DUREE_MEDIA_RECU_JOURS`, un PDF au bout de ses 30 jours.
- `mediasRecusParEspace` lit une pièce du site là où elle est : l'Inbox, l'API, Claude, la transcription, l'agent IA et le lien
  donné à un appel API suivent sans autre changement. Absente, elle est « expirée ».
- « Effacer le contenu » d'une conversation marque ses fichiers dans la même instruction.
- Réglages : `CHAT_SITE_FICHIERS_PAR_JOUR` (10), `CHAT_SITE_FICHIERS_MO` (500). 0 ferme l'envoi de fichiers, pas le chat.

**Tests** : un fichier d'un autre espace ne se lit pas, même par son identifiant exact ; un `.jpg` qui contient du HTML ; la
purge d'une personne, « Effacer le contenu » et le balayage effacent l'objet ET la ligne ; un PDF de HubSpot garde ses 30 jours ;
le plafond de l'espace.

## Tâche 6 : la porte et la réception d'un fichier

`POST /chat/:code/fichiers` : les octets bruts, et un en-tête `x-chat-envoi` pour le reste (le numéro, le nom, et la naissance
au premier message), jamais dans l'adresse. Même entrée qu'un message (défi, naissance, plafonds, place), par UNE fonction
partagée. 16 Mo, dix par jour et par visiteur, quatre dépôts à la fois par copie dont deux pour un même espace, pris AVANT de
lire le corps ; trop lent, il reçoit une réponse au lieu d'une connexion coupée. Le job porte
`piece: { id, type, mime, nom }`, l'entrant un `media`. À la relecture, le fil montre « Photo » ou le nom du document.

**Tests** : trop lourd, type refusé, plafond, espace plein, sans magasin d'objets ; un premier message qui est une photo ; un
bloc Question qui attend un PDF prend « Fichier reçu », et refuse une photo comme sur WhatsApp.

## Tâche 7 : le panneau, joindre

Un trombone à côté du champ, absent si l'envoi de fichiers est fermé. Le fichier part tout de suite, avec son aperçu si c'est une
image (`blob:` entre dans la politique de la page). `accept` nomme les types, pour qu'un iPhone convertisse ses photos. Trop
lourd ou refusé : dit avant l'envoi quand on le sait, sinon avec « Réessayer ».

## Tâche 8 : la console et les pages

- L'avertissement du widget (« ce scénario contient un formulaire ») ne reste que pour un formulaire que le chat n'affiche pas.
- L'Inbox : le fichier d'un visiteur s'ouvre comme un autre, et « expiré » ne nomme plus WhatsApp pour lui.
- `documentation.md`, journal, `wip.md`, `DEPLOY.md` (les deux réglages). `features.md`, l'aide et la vitrine : lot 6.

## Ce que les tests ne disent pas, et qui mordrait

1. **Les photos d'iPhone** (HEIC) : converties en JPEG par le navigateur quand `accept` ne nomme pas le HEIC. À voir au téléphone.
2. **Le clavier d'un téléphone** cache la moitié du formulaire : le champ actif doit rester visible.
3. **La page du site change** : le panneau se recharge, une saisie en cours est perdue. Accepté, comme sur WhatsApp.
4. **Un fichier de 16 Mo sur un réseau lent** : l'envoi dure, le fil doit continuer de se relire pendant ce temps.
5. **Un formulaire renvoyé deux fois** depuis deux onglets : deux réponses, comme sur WhatsApp. La seconde ne retrouve plus le
   bloc, le réglage du formulaire la range seule.

## Méthode de livraison

**Un implémenteur, puis UNE relecture indépendante du diff.** La production emprunte déjà ce que ce lot touche (réception d'un
formulaire, lecture d'un fichier reçu, balayage qui efface), une suppression d'objet est irréversible, et une partie des règles
ne se voit que dans un navigateur. 🔴 **L'essai réel qui clôt le lot**, dans la SANDBOX : le même formulaire de deux écrans rempli
sur le site puis sur WhatsApp laisse la même fiche ; une photo prise à l'iPhone et un PDF arrivent dans l'Inbox et s'ouvrent.

## Déploiement

`migration=aucune`. L'API et les workers avant la console n'est pas nécessaire : les deux écrans touchés tolèrent l'ancienne API.
Le chat reste réservé aux espaces de `CHAT_SITE_ESPACES`. Retour arrière : l'image précédente ignore `formulaire` et `piece` dans
un job, et un fichier rangé s'efface à son échéance.
