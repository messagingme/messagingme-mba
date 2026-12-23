# Étude : un live chat sur le site, troisième canal (2026-12-23)

Demande de Julien : un chat ouvert par un widget sur le site du client, à côté de WhatsApp et du RCS, avec les mêmes
fonctions que WhatsApp, pour que les parcours existants y passent sans être refaits (boutons, formulaires, agent IA).

Précision de Julien le même jour : le chat vient **en plus** de WhatsApp, dans le même espace. Une conversation du site
y arrive comme une conversation WhatsApp, et la règle « Qui répond au client » vaut quel que soit le canal d'entrée.

Étude seulement : rien n'est construit. Code lu sur `origin/main` à `7740cb600`. Les propositions sont signalées comme
telles ; tout le reste a été vérifié dans le code ou à la source citée.

## Réponse courte

**C'est faisable, et la base s'y prête.** Le canal est déjà porté par chaque message et par chaque parcours, un contact
a un seul fil quel que soit le canal, et les envois d'un scénario passent par un module isolé.

**La fenêtre de chat n'est pas le gros du travail.** Il est là où le produit suppose WhatsApp sans le dire : l'identité
du contact, la réponse de l'agent IA, le répondeur par défaut, la limite de contacts.

**Proposition** : un vrai troisième canal, en six lots, ouvert au seul espace SANDBOX jusqu'au dernier.

## Ce que verrait le visiteur

```
  Site du client                         Panneau ouvert par la bulle
 +---------------------------+          +------------------------------+
 |                           |          | Boutique X          en ligne |
 |                           |          |------------------------------|
 |                           |          | Bonjour, que cherchez-vous ? |
 |                           |  clic    |  [ Un devis ] [ Ma commande ]|
 |                           |  ---->   |                 Ma commande  |
 |                    ( o )  |          | Votre numéro ?  [Formulaire] |
 +---------------------------+          |------------------------------|
                                        | Écrire...            Envoyer |
                                        +------------------------------+
```

Le script du widget actuel est servi par nous à chaque chargement de page : une balise déjà posée pourrait donc passer
de « ouvre WhatsApp » à « discute ici » par un réglage de la console, sans retoucher le site.

## Ce que deviennent les blocs d'un scénario

| Bloc | Sur le site |
|---|---|
| Message rapide (texte, boutons, image, vidéo, PDF, lien) | Identique |
| Question (liste de choix) | Identique |
| Formulaire fait dans la console (10 écrans, 11 types de champ, champs conditionnels) | Identique, l'affichage est à écrire |
| Formulaire créé directement chez Meta | Impossible en l'état : sa structure n'est pas dans notre base |
| Agent IA, Condition, Étiquette, Champ, Action, Attente, Appel API, JS, Extraction, Aller à, E-mail, Équipe | Identiques, sauf ce qui a besoin du numéro (écrire dans Google Sheets, par exemple), sans effet tant qu'il manque |
| Template | N'existe pas sur le web. Proposition : afficher son texte et ses boutons comme un message normal |
| Envoyer au MBA, activer ou couper le MBA | Sans objet : l'agent de Meta ne répond que sur WhatsApp |
| Message RCS | Sans objet |

## Qui répond : une seule règle, tous les canaux

La règle existe déjà, unique par espace (Accueil, « Qui répond au client »). Mais **elle ne vaut aujourd'hui que pour
WhatsApp** : `features.md` et `documentation.md` écrivent que le répondeur ne répond pas aux messages RCS.

| Réglage de l'espace | WhatsApp | Site (proposé) | RCS aujourd'hui |
|---|---|---|---|
| Un agent IA | Répond | Répond | Ne répond pas |
| Un scénario | Démarre | Démarre | Ne démarre pas |
| L'équipe | Arrive dans « À traiter » | Arrive dans « À traiter » | N'entre pas dans « À traiter » |
| Votre application | Reçoit le message, répond par l'API | Pareil, avec une adresse de réponse pour le site | Ne reçoit pas la demande de réponse |
| L'agent de Meta | Répond | **Ne peut pas** : la conversation va à l'équipe | Ne répond pas |

- **L'ordre ne change pas** : un scénario qui attend, un mot-clé ou un membre de l'équipe passent avant la règle.
- **La seule exception est l'agent de Meta.** Il ne parle que sur WhatsApp. Quand le répondeur choisi ne peut pas
  répondre (agent supprimé, scénario supprimé, agent de Meta éteint), le produit passe déjà la conversation à l'équipe
  (`modeEffectif`) : le site suivrait la même règle. Le widget peut toujours lancer un scénario avec un agent IA.
- **Deux pistes écartées pour le faire parler sur le site.** Son API cite `webchat` parmi ses canaux, sans dire comment
  le brancher. Et son banc d'essai (`agent_test`) répond bien sans WhatsApp, mais c'est un outil de test : 500 appels par
  heure et par numéro, ni bouton ni formulaire, et rien n'y est facturé. S'en servir pour de vrais clients le détournerait.
- **Le widget garde son option actuelle** de démarrer un scénario précis à l'arrivée. Par défaut, il suit la règle.
- **Le RCS** : pour que la règle vaille partout, il doit la suivre aussi. La relecture de la conception a montré que c'est un
  chantier à part (agent IA, STOP, « qui répond » partagé avec WhatsApp, messages facturés) : il aura sa conception.

## Ce qui résiste

1. **L'identité.** Une fiche exige un numéro ou un identifiant WhatsApp, et tout le reste se lit comme un identifiant
   WhatsApp (`src/crm/identity.ts`). Un visiteur n'a ni l'un ni l'autre. Il lui faut une troisième identité, que
   l'envoi vers Meta refuse par construction (`messagingTarget`, par où passent tous les messages).
2. **La limite de contacts.** Toute personne inconnue qui écrit crée une fiche, et toutes les fiches comptent (100 en
   Free, 250 en Solo, 1 000 en Pro, 5 000 en Business). Des visiteurs anonymes rempliraient l'espace, puis feraient
   refuser de nouveaux contacts WhatsApp, ou effacer les plus anciens quand le client a choisi cette option.
3. **Le visiteur qui écrit hors du script.** Le moteur ne transmet un texte libre au répondeur que s'il vient de
   WhatsApp. Recopier la façon dont le RCS est branché laisserait ce visiteur sans réponse, sans aucune erreur.
4. **L'agent IA et la règle « Qui répond ».** Les réponses de l'agent partent toujours par WhatsApp, quel que soit le
   canal du parcours, et sa consigne dit « répond sur WhatsApp ». La règle, elle, s'arrête quand aucun numéro n'est
   relié, ou que le numéro ou le crédit WhatsApp est bloqué : le site ne doit pas se taire pour autant.
5. **Réafficher la conversation.** L'Inbox n'enregistre que le texte d'un message envoyé, ni ses boutons, ni son
   image ; un template y est réduit à son nom. Le panneau doit pouvoir tout remontrer après un changement de page.
6. **Le direct.** Rien n'est poussé en temps réel aujourd'hui : l'Inbox relit sa liste toutes les 15 secondes environ
   et le fil ouvert toutes les 4. Elle n'a ni son ni notification du navigateur, alors qu'un visiteur attend devant son
   écran.
7. **Le visiteur parti.** Page fermée, il ne reçoit plus rien : il lira la réponse en revenant sur le site, avec le même
   navigateur. C'est la vraie différence avec WhatsApp, où la réponse arrive sur le téléphone.
8. **La même personne sur deux canaux.** Qui écrit sur le site puis sur WhatsApp apparaît deux fois dans l'Inbox : rien ne
   prouve que c'est la même personne, et le produit ne sait pas fusionner deux fiches. C'est l'objet du lot 5.

**Le précédent du RCS.** Ajouté à partir du 2026-08-17, il a demandé dès le 2026-08-25 un audit d'étanchéité : 6 défauts
bloquants et 9 mineurs, presque tous des mélanges entre canaux. Aujourd'hui, 51 fichiers du serveur et 28 de la console
nomment le RCS, et au moins 4 lectures du serveur rangent en « WhatsApp » toute valeur qu'elles ne connaissent pas : un
troisième canal y serait pris pour WhatsApp sans erreur. D'où le premier lot.

## Les voies possibles

| Voie | Pour | Contre |
|---|---|---|
| **A. Un vrai troisième canal** (proposée, et c'est ce que décrit Julien) | Mêmes scénarios, même Inbox, même fiche, mêmes agents | Le plus de travail, et chaque futur bloc se pense pour trois canaux |
| B. Un chat pour les robots seuls, hors de l'Inbox | Plus court | L'équipe ne peut pas répondre, la conversation n'apparaît nulle part |
| C. Brancher un outil de chat du marché | Rapide pour des réponses humaines | Ni bouton, ni formulaire, ni scénario : la demande n'est pas remplie |
| D. En rester à la bulle WhatsApp actuelle | Rien à construire | Perd ceux qui ne veulent pas quitter le site ou n'ont pas WhatsApp |

Une cinquième voie est écartée : déguiser le visiteur en contact WhatsApp. Ce serait plus court, mais il deviendrait
une cible de campagne et un envoi pourrait partir chez Meta.

## Ce que je propose de construire

- **Le panneau** est une page servie par notre domaine et affichée dans un cadre (iframe) par le script du widget. Notre
  API ne s'ouvre à aucun autre domaine. Le site du client, lui, garde la clé de la conversation de son visiteur (Safari
  l'efface partout ailleurs) : ses scripts pourraient donc la lire, celle-là et aucune autre.
- **Envoyer, c'est écrire en base.** Pas de fournisseur, pas de refus, aucun coût par message : seule l'IA se paie.
- **Recevoir, c'est relire** toutes les 2 secondes pendant l'échange, puis de moins en moins souvent, et jamais quand
  le panneau est fermé. Un vrai temps réel pourra venir plus tard sans changer le reste.
- **La fiche d'un visiteur** naît à son premier message, pas à l'ouverture du panneau.
- **Un numéro saisi n'est pas une preuve.** Le site ne montre jamais les messages WhatsApp d'une personne. Le lien avec
  sa fiche WhatsApp se fait quand elle écrit depuis son téléphone, par le bouton « Continuer sur WhatsApp ».
- **Des plafonds dès le premier jour** (par visiteur, par réseau, par widget, par espace) : une porte publique dépense
  le crédit IA du client.

### Les lots

| Lot | Contenu | Essai réel qui le clôt |
|---|---|---|
| 1. Le canal | Une seule liste des canaux, l'identité du visiteur, moteur et agent IA qui suivent le canal, règle « Qui répond » appliquée au site. Aucun chat à l'écran | Un scénario WhatsApp rejoué en SANDBOX, sans différence |
| 2. Discuter | Panneau, texte, boutons, listes, fichiers, scénario, agent IA, Inbox, plafonds | Le même scénario à boutons joué sur le site et sur WhatsApp, dans le même espace, puis une réponse de l'équipe à chacun |
| 3. Formulaires | L'affichage des 11 types de champ, l'enregistrement dans la fiche | Un formulaire de plusieurs écrans, mêmes champs remplis que par WhatsApp |
| 4. L'équipe en direct | Son et notification (utiles aussi à WhatsApp), visiteur présent ou parti, horaires, coordonnées à laisser | Une demande prise par l'équipe pendant que le visiteur attend |
| 5. Relier la même personne | Un bouton facultatif « Continuer sur WhatsApp », et une seule fiche une fois la preuve faite | Commencer sur le site, finir sur le téléphone, une seule fiche dans l'Inbox |
| 6. Mise en vente | Offre, chiffres, aide, vitrine, outils de Claude, API publique | Un premier client pilote |

Méthode de livraison proposée : un implémenteur par lot et une relecture du diff, parce que les lots 1 et 2 touchent des
chemins que la production emprunte (réception, moteur, agent).

**Hors de la première version** : enregistrer un vocal dans le navigateur, HubSpot, campagnes (on n'écrit pas le premier à
un visiteur). Les fichiers du visiteur arrivent avec le lot 3 : un bloc Question peut en attendre un.

**La conception détaillée** : `docs/superpowers/specs/2026-12-23-live-chat-site-design.md`. Elle fait foi sur l'étude.

### La charge

Calcul, à mesurer avant d'ouvrir à tous : 100 visiteurs en train d'échanger au même moment font environ 50 appels par
seconde, un tiers de ce qu'une copie de l'API a tenu au banc (150 par seconde), avec deux copies au plus. Un temps réel
par connexion ouverte irait mal à ce conteneur, qui allume une seconde copie vers 35 requêtes simultanées.

### Cookies

Pas de bandeau à ajouter si rien n'est déposé avant le clic sur la bulle : la CNIL range alors le traceur du chat parmi
ceux qui ne demandent pas de consentement (article 82 de la loi Informatique et Libertés,
[fiche chatbots](https://www.cnil.fr/fr/chatbots-les-conseils-de-la-cnil-pour-respecter-les-droits-des-personnes)).

## Les choix à faire

| Question | Proposition |
|---|---|
| Un visiteur anonyme compte-t-il dans la limite de contacts ? | ✅ **Oui, comme WhatsApp** (Julien, 2026-12-23) : aucune exception à la règle du 2026-11-25. Conséquence à protéger dans la conception : un robot qui ouvrirait des conversations en série remplirait l'espace |
| Un template dans un scénario joué sur le site ? | **Affiché comme un message normal**, avec ses boutons |
| Qui répond sur le site si l'agent de Meta est le répondeur ? | **L'équipe**, comme pour tout répondeur qui ne peut pas répondre |
| La règle « Qui répond » s'étend-elle aussi au RCS ? | **Oui**, dans un chantier à part, avec sa propre conception |
| Dans quelles offres ? | **Toutes, dans le nombre de widgets déjà prévu** (1 en Free et Solo, 5 en Pro, sans limite au-delà) |

⚠️ Le `CLAUDE.md` du projet range le multicanal hors du périmètre (« discipline anti-tailor-made ») : retenir la voie A,
c'est changer cette règle.

## Annexe : où toucher

| Sujet | Où |
|---|---|
| Canal du message, du parcours | Migrations `0056`, `0082` ; contrainte `0134` sur les étages de campagne (hors sujet pour le site) |
| Valeur inconnue lue comme WhatsApp | `src/api/conversations-v1.pg.ts:91`, `src/api/suivi-envoi.ts:78`, `src/campaign/store.pg.ts:1510`, `src/inbox/store.pg.ts:351` |
| Identité | Contrainte `contacts_identity_present` (`0001`), `src/crm/identity.ts`, `src/meta/types.ts` (`messagingTarget`) |
| Limite de contacts | `src/crm/contact-store.pg.ts` (`inconnusRefuses`, `verifierPlaceContacts`), `src/offres/offres.ts` |
| Envois d'un bloc | `src/workflow/envois-bloc.ts` (`EnvoisDeBloc`), choix du canal dans `apply` (`src/workflow/executor.ts`) |
| Texte hors script | `src/workflow/executor.ts:2729`, `2922`, `2950`, `2985`, `3009` (tests sur `canalRetour === 'whatsapp'`) |
| Agent IA | `envoyerTexteAgent` (`src/workflow/wiring.ts:755`), `numeroBloque` (`src/agent/run-turn.ts`), consigne (`src/agent/prompt.ts:59`) |
| Règle « Qui répond » | `remettreSiPersonneNeSuit` (`src/inbox/fil.ts:703`, gardes `numeroBloque` et `peutEnvoyer`), `src/repondeur/demarrer.ts`, `modeEffectif` (`web/lib/partage/repondeur-modes.ts`) ; l'entrée RCS ne l'appelle pas (`src/rcs/message-entrant.ts`) |
| Mode « Votre application » | `src/evenements/besoin-reponse.ts:77` et `:83` : canal et adresse de réponse WhatsApp écrits en dur |
| Contenu d'un message envoyé | `recordOutboundByWaId` (`src/inbox/store.pg.ts`) : texte seul |
| Formulaires | `src/meta/flow-json.ts` (`screensOf`), `rafraichirFormulaires` (`src/http/flows.ts:454`) pour ceux importés sans structure |
| Réponse de l'équipe | `src/inbox/repondre.ts` : la fenêtre de 24 heures ne vaut que pour WhatsApp |
| Widget | `src/widgets/script.ts`, `src/http/widget-public.ts`, `src/widgets/arrivee.ts` |
| Plafonds | `compteurs_debit`, `reseauDuClient` (adresse réelle du visiteur derrière Cloudflare), Turnstile déjà en place |

**À régler dans la conception** : une personne qui a dit STOP sur WhatsApp puis écrit sur le site doit recevoir une
réponse, alors que la garde actuelle fait taire tout robot ; les fiches sans numéro ni identifiant WhatsApp ne doivent
devenir cible d'aucune campagne ; un site qui restreint les cadres (CSP `frame-src`) devra autoriser notre domaine ;
l'API publique rendra une troisième valeur de canal, à annoncer aux intégrateurs.

**Pas vérifié** : la tenue de connexions longues chez Scaleway (sa documentation n'en dit rien de clair), sans effet
tant que le panneau relit au lieu d'écouter. Si l'on passe au temps réel, Cloudflare coupe une réponse muette après
125 secondes ([limites](https://developers.cloudflare.com/fundamentals/reference/connection-limits/)).
