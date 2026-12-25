# Le Live Chat : l'équipe en direct

Conception approuvée par Julien le 2026-12-25. Elle prolonge
[la conception du canal](2026-12-23-live-chat-site-design.md), dont les décisions valent ici, surtout la règle « dans le doute, le
site fait comme WhatsApp ».

## Pourquoi

Sur un site, on attend une minute ou deux, puis on part. Or aujourd'hui, une conversation confiée à l'équipe se signale par une
pastille relue toutes les 30 secondes dans la console, et par un e-mail aux administrateurs, dix par jour au plus. Le visiteur, lui, ne
sait pas si quelqu'un est là.

Le lot réussit si une demande est prise pendant que le visiteur attend et si, quand personne ne peut la prendre, il sait quand on
lui répondra.

## Ce que voit l'équipe

```
 (2) Inbox                                 <- le nombre qui attend, dans l'onglet du navigateur
 +--------------------------------------------------------------------+
 | Visiteur 1a24   [Live Chat]   (o) en ligne   sur : /canapes/lin    |
 |--------------------------------------------------------------------|
 | Vous livrez en Suisse ?                                            |
 |                                                                    |
 | Parti il y a 12 min : il lira votre réponse à son retour.          |
```

1. **Un son et une notification** quand une conversation entre dans « À traiter », quel que soit le canal, sur toutes les pages de la
   console, même quand son onglet est derrière. Chacun l'allume pour son navigateur, par une cloche dans l'Inbox (le navigateur
   exige un clic pour l'autoriser). Un clic sur la notification ouvre la conversation.
2. **« En ligne » ou « parti il y a 4 min »**, et la page où il est, sans ce qui suit le « ? » de l'adresse, qui peut porter un nom
   ou un e-mail.
3. **Répondre ne change pas** : on écrit dans l'Inbox. S'il est parti, l'écran le dit avant qu'on écrive.

## Ce que voit le visiteur

```
  Personne n'est là                         Le panneau est fermé, on lui a répondu
 +------------------------------------+         +--------------------------+
 | Maison Lin                       x |         | Maison Lin : Oui, sous   |
 |------------------------------------|         | trois jours.             |
 |  Vous livrez en Suisse ?           |         +--------------------------+
 |                                    |                               (1) O
 |  Notre équipe reprend lundi 9 h.   |
 +------------------------------------+
```

4. **Un point sur la bulle, et le début du message**, quand on lui a répondu alors que le panneau est fermé, ou quand il revient.
5. **Si l'équipe est là.** Quand c'est à elle de répondre et qu'elle est fermée, le panneau dit quand elle reprend. Rien à régler :
   les horaires et le mode de transfert de l'espace existent (`disponibiliteEquipe`), et un agent IA les lit déjà.

## Les approches

**Prévenir l'équipe.** (A) La console ouverte dans un onglet fait le guet, toutes les 10 secondes : rien à installer, aucun
service extérieur, mais personne n'est prévenu console fermée. (B) Des notifications du système, console fermée comprise : une clé
par navigateur à garder, un envoi par le worker, et sur iPhone seulement si la console est posée sur l'écran d'accueil. **Retenu :
A**, B restant possible plus tard sans rien défaire. L'e-mail d'aujourd'hui reste, pour les absents.

**Rejoindre qui est parti.** (A) Par e-mail : son adresse demandée dans le panneau, la réponse envoyée par nous, un bouton qui rouvre la
conversation. Une seconde messagerie à construire, un quota d'envoi à surveiller, et ce qu'il répondrait à l'e-mail se perdrait. (B) Par
WhatsApp : tout client du Live Chat l'a, le visiteur prouve lui-même son numéro, et l'échange se poursuit dans la même conversation.
**Retenu : B**, et c'est le lot suivant, rien n'en est construit ici.

## Comment

- **Présence et page** : deux colonnes sur `conversations` (`visiteur_vu_le`, `visiteur_page`), nulles pour WhatsApp, écrites par la
  relecture du panneau, au plus toutes les 20 secondes par visiteur. Une migration, `avant`.
- **Le panneau fermé continue de lire**, toutes les 30 secondes au lieu de 2, et dit à la bulle ce qui n'a pas été vu. Au retour d'un
  visiteur qui a déjà parlé, la bulle charge le panneau caché. Un visiteur qui n'a jamais écrit ne coûte toujours rien.
- **Le guet** : la route de la pastille rend aussi l'heure de la dernière entrée dans « À traiter » (`A_TRAITER_SQL`), avec les
  mêmes droits de voir. Un minuteur hors de la page : un navigateur ralentit à une minute ceux d'un onglet caché.

## Ce que ça ne fait pas

Prévenir une équipe dont la console est fermée, sauf par l'e-mail d'aujourd'hui. Écrire à qui a quitté le site : le lot suivant. Montrer ce
que le visiteur est en train d'écrire.

## Livraison

Un implémenteur, une relecture du diff. Essai réel : un visiteur écrit depuis un téléphone pendant que la console est derrière un
autre onglet, la demande est prise dans la minute ; il ferme le panneau, l'équipe lui répond, le point s'allume sur la bulle ; le soir,
équipe fermée, le panneau dit l'heure de reprise.
