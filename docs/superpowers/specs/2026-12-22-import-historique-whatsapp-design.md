# L'import de l'historique WhatsApp à la connexion : conception

> **Décision** = tranché par Julien (2026-12-22, trois rondes de questions) ; **choix de Claude** = un défaut proposé, à
> relire. Remplace la ligne « L'historique à la connexion : rien » de `2026-10-24-coexistence-design.md`.

> 🔴 **Amendée le 2026-12-24 par Julien** : la Free importe aussi (jusqu'à 80 fiches), « comme ça les gens arrivent plus vite à
> 100 ». D'où, dans ce qui suit : la question ne propose plus le Solo ; il n'y a plus de liste d'espaces, la réponse du client ouvre
> l'import ; sans Inbox en Free, les messages repris se lisent aussi par Claude et par l'API, marqués `imported`. L'effacement au
> retour en Free n'est pas construit, à rejuger par Julien. Le détail : `docs/superpowers/plans/2026-12-24-import-historique-whatsapp-lot-2.md`.

> 🔴 **Amendée le 2026-12-30 par Julien** : l'import remplit 90 % de la limite de contacts, plus 80 % (90 fiches en Free, 225 en Solo).

## Pourquoi

Un client qui garde son application WhatsApp Business et relie son numéro trouve une Inbox vide. Ses conversations
restent sur son téléphone, l'équipe repart de zéro. Meta permet de les reprendre, une seule fois, dans les 24 heures.
Le but : retrouver ses échanges récents dans l'Inbox, et donner une raison de prendre le Solo dès la connexion.

**Réussi** : le client ouvre l'Inbox et lit ses conversations du mois avec leur vrai passé et leurs vraies dates.
**Raté, même si l'import marche** : un vieux message fait partir quoi que ce soit (agent IA, automation, HubSpot, analyse
facturée), ou l'import remplit l'espace et fait perdre le message d'un nouveau client.

## Ce que dit Meta (relu le 2026-12-22)

Sources : `onboarding-business-app-users` (Embedded Signup), références des webhooks `history` et `smb_app_state_sync`.

- `POST /<phone_number_id>/smb_app_data`, `sync_type: smb_app_state_sync` (les contacts du téléphone) puis `history`.
  **Une seule fois chacun, dans les 24 h.** Au-delà, ou pour recommencer : déconnecter et refaire la fenêtre de Meta.
- Le client accepte ou refuse le partage **sur son téléphone**, pendant la connexion. Refusé : un webhook `history` porte
  l'erreur `2593109`.
- 180 jours de discussions individuelles, jamais les groupes. Trois phases (jour 0 à 1, 1 à 90, 90 à 180), en morceaux qui
  peuvent arriver dans le désordre ; `progress` à 100 dit la fin (les deux pages se contredisent sur le sens de `phase`).
- Un message porte `from`, `id`, `timestamp`, `type`, son contenu. `from` égal au numéro de l’entreprise : message envoyé, sinon reçu.
- Un média arrive en `media_placeholder`, son contenu dans un webhook à part, pour les 14 derniers jours seulement.
- Un fil ne porte pas le nom de la personne : il vient des contacts.

## Ce que voit le client

1. **Dans le tunnel**, sur chaque voie qui garde l'application et avant la fenêtre de Meta : « Reprendre vos conversations
   récentes ? », Oui ou Non, aucune réponse choisie d'avance (**décision**). Oui rappelle d'accepter le partage sur le
   téléphone, sinon Meta ne donne rien.
2. **En Free** (**décision**) : la question se pose aussi. Oui dit que c'est compris à partir du Solo, essai gratuit de 7
   jours accepté, et propose de le lancer. Il peut continuer sans.
3. **Après la connexion**, sur l'Accueil et « Connecter WhatsApp », une carte dit l'état : l'heure limite tant qu'il reste
   du temps, « import en cours », « N conversations reprises », « le partage a été refusé sur le téléphone », ou « délai
   passé ». Un client Free qui prend le Solo avant l'heure limite n'a rien d'autre à faire.
4. **Dans l'Inbox**, les anciens messages sont au-dessus des nouveaux, sous une séparation « Repris de WhatsApp ».

```
  Marie Dupont
  ─────────── Repris de WhatsApp ───────────
  12 nov.   Bonjour, vous livrez à Lyon ?
                    Oui, sous 3 jours.   12 nov.
  ─────────── Depuis votre connexion ───────
  22 déc.   Bonjour, je voudrais recommander
```

## Les règles

- **Offres** : Solo, Pro, Business, Entreprise, essai compris (**décision**). L'offre est relue au moment de la demande.
- **Périmètre** (**décision**) : les conversations dont le dernier message est plus récent que la conservation de l'offre
  (30 jours en Solo, 60 en Pro), chacune avec tous ses messages reçus de Meta, les plus récentes d'abord.
- **Fiches contact** (**décision**) : chaque conversation importée crée sa fiche, jusqu'à **80 % de la limite de
  contacts**, fiches existantes comprises (200 en Solo). Les 20 % restants accueillent les nouveaux clients : un espace
  plein écarte leurs messages (`src/webhooks/espace-plein.ts`). Une fiche déjà connue ne prend pas de place.
- **Retour en Free** (**décision**) : les fiches importées **muettes** sont effacées, les plus anciennes d'abord, jusqu'à
  80 fiches en tout. Muette (choix de Claude) : aucun message dans un sens ou l'autre depuis l'import, et aucune
  modification par l'équipe. La même règle vaut à la fin d'un abonnement payé, pas seulement d'un essai (choix de Claude).
  L'e-mail de J-2 et l'écran de fin d'essai le disent, avec le nombre.
- **Usage** (**décision**) : lecture par l'équipe seule.
- **Consentement** (choix de Claude) : `unknown`, comme un entrant. Si le dernier message reçu de la personne est un STOP,
  la fiche naît en STOP.
- **Médias** (choix de Claude) : la première version affiche « Photo », « Message vocal »... sans télécharger le fichier.
- **Bienvenue** : un client importé est connu, il ne déclenche donc pas « premier message d'un nouveau contact ».

## Les approches

1. **Une table à part, lue par le seul affichage du fil : retenue (choix de Claude).** `conversation_messages` est lue par
   plus de trente fichiers (agent IA, analyse, statistiques, HubSpot, Shopify, API, MCP). Dans une autre table, un vieux
   message leur est invisible par construction. Le prix : l'écran du fil lit deux sources.
2. **La même table, avec une marque.** Un seul affichage, mais chaque lecteur présent et futur doit exclure la marque ; un
   oubli ne se voit pas. Écartée.
3. **Sans fiche contact.** Aucune place prise, rien à effacer au retour en Free. Proposée à Julien, qui a préféré les
   fiches avec une marge : ces clients doivent exister dans les contacts.

## Comment (choix de Claude)

- **Une demande par connexion**, en base : numéro, heure de connexion, choix du client, état, compteurs. Une tâche
  régulière prend les demandes « oui », dont l'offre y donne droit et dont l'heure limite n'est pas passée, puis appelle
  Meta. Elle couvre ainsi toutes les façons de passer au Solo (essai, paiement, `/ops`) sans en connaître aucune. La
  réclamation est atomique ; une réponse perdue ne se redemande pas à l'aveugle, l'arrivée des webhooks tranche.
- **Une zone tampon.** Les morceaux arrivent dans le désordre : la sélection ne peut se faire qu'à la fin. Chaque morceau y
  est rangé, puis une finalisation (à `progress` 100, ou après un long silence de Meta) choisit les conversations, écrit
  fiches, fils et messages, et **vide le tampon**, carnet d'adresses compris. Rien reçu en 48 heures : il est vidé ; une écriture
  qui échoue encore trois jours après le dernier morceau : aussi.
- **Un fil importé naît discret** : `last_message_at` à la vraie date, sens du dernier message nul (donc hors de « À
  traiter »), aucun message dans `conversation_messages` (donc ni non lu, ni fenêtre de 24 h ouverte). L'analyse le classe
  sans appeler de modèle, faute de message du client. Un fil où l'on a déjà écrit depuis la connexion garde ses valeurs.
- **Doublons** : un message déjà présent dans `conversation_messages` (même identifiant Meta) n'est pas repris.
- **API publique et MCP** : un fil qui n'a que des messages importés n'y est pas listé.
- **Aucun événement** : l'import est un chemin de masse. Ni automation, ni webhook sortant, ni poussée vers un tiers.
- **Effacement** : la table suit la conversation en cascade ; « Effacer le contenu » et l'export RGPD la couvrent aussi.

## Les risques à tenir par des tests

1. Un import complet ne fait partir ni agent, ni automation, ni analyse, ni poussée HubSpot, ni webhook sortant.
2. Un inventaire automatique : aucun fichier hors de la liste ne lit la table des messages importés.
3. Un import de 1 000 fils en Solo s'arrête à 200 fiches, et un nouveau client qui écrit ensuite entre.
4. Le retour en Free n'efface jamais une fiche qui a reçu ou envoyé un message, ou que l'équipe a modifiée.
5. Des morceaux dans le désordre, redélivrés ou incomplets donnent le même résultat, une fois.
6. Un numéro qui change d'espace, ou une demande d'un autre espace : aucun message ne passe de l'un à l'autre.
7. Le tampon est vide après la finalisation, après un refus, et après un abandon (rien en 48 heures, trois jours d'échecs).

## Points vérifiés le 2026-12-22, après validation

- **La taille** : un webhook de Meta peut peser 3 Mo, `src/server.ts` refuse au-delà de 1 Mo. Relevé à 4 Mo pour cette route.
- **La file** : l'historique n'y passe pas du tout, il va droit au tampon. Aucune copie à effacer ailleurs.
- **Les médias** arrivent comme des messages ordinaires sous `field: "history"` : le receveur les écarte avant toute lecture.
- **L'ordre contacts puis historique** n'est pas écrit comme obligatoire ; nous le suivons, pour les noms.
- **Une personne sans numéro visible** (nom d'utilisateur WhatsApp) n'est pas reprise dans la première version, mais comptée.
- **Reste à relire avant l'essai** : la version 5 de la fenêtre de Meta, qui change le parcours de l'application.

## Ce que ça ne fait pas

Ni les groupes, ni les fichiers des médias, ni l'usage par l'agent IA ou les statistiques, ni le rattrapage d'un numéro
connecté depuis plus de 24 heures, ni un second import.

## Livraison

C'est un projet, en trois lots : **1.** la réception (tampon, demande à Meta, finalisation), invisible et fermée à tous
sauf à un espace d'essai ; **2.** l'Inbox, le tunnel, la carte d'état et la fin d'essai ; **3.** les textes publics. L'aide,
la vitrine (`/coexistence-whatsapp/`, trois langues) et la skill disent aujourd'hui « Messaging Me ne reprend pas vos
anciennes conversations » : elles ne changent qu'après l'essai réel, et un test tient cette retenue.

**Gestes de Julien** : abonner l'app de Meta à `history` et `smb_app_state_sync` (avant l'essai du lot 1), et approuver
les déploiements.

## Essai réel qui clôt la feature

Un numéro WhatsApp Business avec un vrai passé, relié sur un espace en essai Solo : partage accepté sur le téléphone, les
conversations du mois lisibles dans l'Inbox avec leurs dates, aucun message parti, aucun crédit débité. Un contact importé
réécrit : son message arrive sous la séparation, et l'agent IA n'a pas lu l'ancien. Puis la fin de l'essai avancée en
base : les fiches muettes effacées, celle qui a réécrit gardée. Un second numéro refuse le partage : la carte le dit.
