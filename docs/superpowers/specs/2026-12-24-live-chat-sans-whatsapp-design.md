# Le chat du site, pour un client sans WhatsApp

Conception approuvée par Julien le 24 décembre 2026 (« Oui, construis »). Elle prolonge [la conception du chat](2026-12-23-live-chat-site-design.md), dont les
décisions valent ici. Elle passe devant les trois autres lots : l'équipe en direct, la mise en vente, puis « Continuer sur WhatsApp ».

> **Changé par Julien le 24 décembre au soir, devant les captures de la console.** L'inscription ne parle pas du chat : ni question, ni étape. Un
> client l'ajoute quand il a déjà WhatsApp, et un espace qui ne veut que lui passe par nous, qui l'ouvrons à la main. Il s'appelle « Live
> Chat », en français aussi. Ne valent plus : le point 1, et du point 4 « Votre chat » et « Ajouter WhatsApp ». Le reste vaut pour un espace que
> nous avons ouvert sans numéro.

## Pourquoi

Julien, le 24 décembre : « il y aura des clients qui n'auront juste pas branché le canal WhatsApp ».

Le chat lui-même marche déjà sans numéro : messages, scénarios, agent IA, réponses de l'équipe, photos et documents. Ce qui l'entoure,
non. L'inscription mène à « Connecter WhatsApp », l'Accueil réclame un numéro, l'essai gratuit et le crédit IA offert attendent sa
connexion, et un formulaire se crée chez Meta.

Le lot réussit si quelqu'un qui n'a pas WhatsApp s'inscrit, voit son chat répondre en quelques minutes, le pose sur son site, et n'est
jamais renvoyé vers un numéro. Il est raté si ce qui marche aujourd'hui pour un client WhatsApp change d'un caractère.

## Ce que voit le client

```
 Où vos clients vous écriront-ils ?
 +------------------+   +------------------+   +------------------+
 |  Sur WhatsApp    |   |  Dans le chat    |   |  Les deux        |
 |                  |   |  de votre site   |   |                  |
 +------------------+   +------------------+   +------------------+

 Votre chat                                    +------------------+
 Nom affiché      [ Maison Lin          ]      | Maison Lin       |
 Couleur          [ ]                          |------------------|
 Accueil          [ Une question ?      ]      | Une question ?   |
 Qui répond ?     ( ) L'équipe  ( ) Un agent IA|                  |
                                               | [ Écrire...    ] |
 Collez ce code sur votre site   [ Copier ]    +------------------+
 [ L'envoyer à la personne qui gère le site ]    un vrai chat, à essayer
                                   [ Continuer ]
```

1. **À l'inscription, une question de plus, après la formule.** Rien n'est choisi d'avance. « Sur WhatsApp » mène au parcours
   d'aujourd'hui, inchangé. « Dans le chat » mène à la page ci-dessus. « Les deux » commence par le chat, qui prend deux minutes et ne
   dépend pas de Meta, puis passe au numéro.
2. **L'essai gratuit démarre au premier message reçu par le chat**, vos propres essais compris, ou à la connexion du numéro : le premier
   des deux.
3. **L'euro de crédit IA arrive à l'ouverture du chat**, une fois par espace. L'agent IA répond donc avant même que le code soit posé.
4. **L'Accueil montre « Votre chat »** (à poser, puis en ligne au premier visiteur) à la place de « Votre numéro WhatsApp n'est pas encore
   connecté », et « Ajouter WhatsApp » devient une proposition. « Canaux et services » gagne la ligne « Chat du site », et « Bien
   démarrer » coche sa première étape avec l'un ou l'autre canal. L'e-mail « toujours pas de numéro » ne part plus à qui a un chat.
5. **Les formulaires se créent sans Meta.** Le jour où un numéro est connecté, « Ajouter à WhatsApp » y porte un formulaire d'un clic, et
   les scénarios qui l'utilisent n'ont pas à changer.
6. **En Free**, la page du chat s'ouvre dans la console, comme celle du numéro. Répondre passe par Claude ou par l'API, comme pour
   WhatsApp aujourd'hui.
7. **Claude et le conseiller** ne restent plus bloqués sur « connecter le numéro » quand un chat est ouvert.

## Les approches

**L'euro offert.** En septembre, offert à la création d'un espace, il se récoltait par script et menaçait le plafond qui coupe l'IA de tous
les clients : il attend depuis un numéro vérifié par Meta. Sans numéro, il faut une autre borne. **(A)** L'offrir à l'ouverture du
chat, vingt fois par jour au plus, tous espaces confondus, avec une alerte dès que le compte est atteint : l'agent se montre tout de
suite, et un abus coûte vingt euros par jour au pire. **(B)** L'offrir quand notre serveur trouve le code sur le site du client : une vraie preuve, mais l'agent
reste muet pendant les essais, et un code posé par Google Tag Manager ne se voit pas. **(C)** Ne rien offrir sans numéro. **Retenu : A.**

**Les formulaires.** **(A)** Un formulaire a notre identifiant, et celui de Meta à part quand il y est. **(B)** Deux formulaires jumeaux, l'un chez nous,
l'autre chez Meta : les scénarios devraient en changer le jour où WhatsApp arrive. **Retenu : A.** Ceux d'aujourd'hui gardent leur identifiant,
rien n'est repris.

**Savoir ce que le client veut.** **(A)** Le déduire : un chat ouvert compte comme un canal. **(B)** Garder sa réponse à la question de
l'inscription, et la tenir à jour quand il change d'avis. **Retenu : A.**

## Quand ça s'ouvre

La question de l'inscription ne se montre qu'une fois le chat ouvert à tous, donc à la mise en vente. D'ici là, elle se voit dans un
espace que nous ouvrons à la main. Tout le reste suit l'espace : dès que son chat est ouvert, il vit sans numéro.

## Ce que ça ne fait pas

Les campagnes, les modèles, les publicités et l'agent de Meta : ils passent par WhatsApp, et leurs écrans le disent déjà. Répondre à qui
a quitté le site : c'est le lot suivant, par e-mail. Cacher des entrées du menu à qui n'a pas WhatsApp.

## Livraison

Un implémenteur, une relecture du diff, en deux livraisons : le serveur (essai, crédit, formulaires, état de la mise en service,
e-mails), puis la console (inscription, Accueil, formulaires). Une migration, `avant` : l'identifiant chez Meta d'un formulaire.
Essai réel : un espace neuf, sans aucun numéro, de l'inscription au premier visiteur répondu par l'agent IA, chronométré, puis un
formulaire rempli.

## Annexe : où toucher

- **L'essai** : `A_SON_NUMERO` (`src/offres/essai.pg.ts`) s'élargit à « ou un visiteur du site » (`contacts.visiteur_id`) ; un seul texte SQL
  sert à poser l'essai et à le lancer. Les phrases « à la connexion du numéro » dans la console et ses sept langues.
- **Le crédit** : `credits_offerts` tient déjà « une fois par espace » (clé primaire) ; la ligne porte `chat:` et l'espace, comme `app:`
  aujourd'hui. Le plafond du jour se compte sur ces lignes, réglage `CREDIT_OFFERT_CHAT_PAR_JOUR`, 0 l'éteint. Jamais dans l'espace d'un
  marchand suivi par une agence (`SANS_AGENCE_SQL`).
- **Les formulaires** : `flows.meta_id`, nul ; un formulaire né sans WhatsApp porte un identifiant `site_`. Les listes qui servent à
  Meta (boutons d'un modèle, messages de l'agent de Meta) écartent ceux qui n'y sont pas. Un envoi WhatsApp d'un formulaire absent de Meta est
  refusé en le nommant.
- **L'état** : `mise-en-service.ts` (étape `connecter_numero`), `web/lib/bien-demarrer.ts`, `espacesRecents` (l'e-mail des 24 heures).
- **La console** : `web/app/connecter-whatsapp/page.tsx` et `web/lib/demarrer.ts` (le tunnel, à coordonner avec la session qui le
  redessine), `ReprendreMiseEnService` sur l'Accueil, `web/lib/canaux-services.ts`, `ECRANS_FREE` et `MODULES_OUVERTS_AU_FREE`.
