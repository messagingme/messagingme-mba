# Shopify : créer son agent IA sur place, et l'agent IA sur les messages entrants

Cadrage du 2026-12-31, d'après la demande de Julien et ses cinq réponses du même jour. Écrit contre `origin/main`
(`fde912232`) : le dossier partagé avait alors 622 commits de retard, et la création d'agent IA y était l'ancienne.

## Intention

Un marchand règle tout ce qui touche sa boutique depuis **Scénario > Automation > Shopify**, sans quitter la page.
Aujourd'hui il la quitte deux fois : pour créer l'agent IA que demande « Panier abandonné avec agent IA » (lien vers
Agent IA), et pour faire répondre un agent IA à ses clients (carte « Qui répond au client » de l'Accueil). Et le scénario
qu'il ouvre se déplie tout en bas de la liste, loin de sa ligne, avec un « Fermer » discret.

## Ce qui existe (lu dans le code)

- `web/components/AutomationsShopify.tsx` : une ligne par automation (`AUTOMATIONS_SHOPIFY`), son interrupteur, « Ouvrir
  le scénario » qui déplie `ScenarioDeLAutomation` SOUS LA LISTE ENTIÈRE. Sans agent actif, la relance avec agent IA est
  grisée et renvoie à `/agents`.
- `web/components/AgentSimple.tsx` (mode Simple, 2026-12-21) : la création d'un agent en quatre questions scriptées dans
  `CadreDialogue` (`DialogueAgent.tsx`) : le nom, ce qu'il lit (le site de la boutique branchée déjà coché), les données
  du client qu'il lit (toutes cochées au départ), le passage à un humain et ses horaires (`HorairesEditeur`). « Terminer
  et activer » l'ACTIVE sans le désigner répondeur, et sa fin dit : « Il répondra à vos clients dès que vous l'aurez placé
  dans un scénario ou désigné comme répondeur. » Il ne prend que `tenantId`, `onOuvrir` et `onQuitter`.
- `web/app/agents/page.tsx` : l'écran de choix, deux cartes, « Simple » et « Toutes les options » (l'entretien
  `AgentConstruction`).
- `src/shopify/lignes-gestion.ts` : le scénario de la relance avec agent naît complet (message, bouton, bloc Agent IA)
  au PREMIER ALLUMAGE, avec l'agent choisi.
- `src/repondeur/` et `web/components/QuiRepond.tsx` : « Qui répond au client », un réglage par espace (`mba`, `agent`,
  `scenario`, `equipe`, `application`). Il ne regarde pas l'heure : la remise « personne ne suit » (`src/inbox/fil.ts`)
  lance l'agent désigné à toute heure.
- Les heures d'ouverture de l'espace (`src/lib/heures-ouvrees.ts`) servent à la condition d'un scénario et à la promesse
  de l'agent quand il passe la main (`agents.transfert_mode`, `src/agent/disponibilite-equipe.ts`).
- Les trois lignes d'événement naissent ÉTEINTES au branchement de la boutique, avec leur scénario et leur message
  standard (`proposerLesMessagesStandard`) ; seule la relance avec agent attend son premier allumage.

## Buts

1. **L'accordéon** : « Ouvrir le scénario » déplie le scénario juste sous sa ligne, les lignes suivantes repoussées plus
   bas, dans un cadre très visible et facile à refermer.
2. **L'agent IA créé sur place** : depuis la ligne « Panier abandonné avec agent IA », une fenêtre crée l'agent (le
   dialogue « Simple » tel qu'il existe), puis montre le scénario de la relance dessous.
3. **Une cinquième ligne, « Agent IA sur les messages entrants »** : un interrupteur qui fait répondre un agent IA aux
   messages que personne ne tient, à toute heure ou seulement quand l'espace est fermé, au choix du marchand.
4. **Un seul réglage** : cette ligne et la carte de l'Accueil lisent et écrivent la même chose, dans les deux sens.

## Hors périmètre

- WooCommerce et HubSpot ne gagnent ni la fenêtre d'agent ni la cinquième ligne (ils gagnent l'accordéon, voir § 1).
- Aucun nouveau chemin de création d'agent : le dialogue « Simple » est réemployé tel quel. « Toutes les options » ne se
  joue pas dans la page Shopify : un lien y mène.
- Les outils MCP de création d'agent (`create_agent`) ne changent pas.
- Le besoin « Répondre hors horaires » du CSM (`src/csm/besoins/repondeur-hors-horaires.ts`) garde ses recettes ; les
  réécrire sur le nouveau réglage part au backlog.

## À ne pas faire

- Un second mécanisme de répondeur à côté de « Qui répond au client » : deux écrans qui se contredisent.
- Un envoi qui part parce qu'une fenêtre s'est ouverte : rien ne s'allume sans le geste du marchand sur l'interrupteur.
- Une ligne Shopify qui annonce « l'agent répond » quand le réglage en vigueur dit autre chose.

## Approches (les heures)

| | Ce que c'est | Pourquoi oui ou non |
|---|---|---|
| **A, retenue** | Les heures entrent dans le réglage du répondeur : une plage sous « Un agent IA » | Deux vues d'un seul réglage, donc jamais de contradiction. Coûte une migration et une retouche de la remise |
| B | Un scénario caché « Agent IA hors horaires » posé comme répondeur | L'Accueil dirait « Un scénario », une seule relance par heure et par contact, cassable à l'édition |
| C | Un interrupteur sans choix d'heures | Écarté par Julien : le choix se fait à l'allumage |

Julien a choisi « choix à l'allumage » ; A est le choix de construction de Claude, la seule qui tienne le but 4.

## Le design

### 1. L'accordéon sous la ligne

- Le scénario ouvert se rend DANS la liste, juste sous sa ligne, sur toute la largeur. Un seul ouvert à la fois.
- Son cadre se voit : bordure et bandeau d'en-tête à la couleur de la marque, le nom du scénario, et un bouton
  « Fermer » plein (pas un lien) dans ce bandeau, qui reste collé en haut pendant qu'on défile dans le scénario. Un second
  « Fermer » en pied.
- Sur la ligne, « Ouvrir le scénario » devient « Fermer le scénario » tant qu'il est ouvert, avec un chevron qui tourne ;
  recliquer la ligne le referme.
- Appel de Claude : les trois pages qui partagent `ScenarioDeLAutomation` (Shopify, HubSpot, WooCommerce) passent à
  l'accordéon, pour ne pas avoir deux comportements du même lien.

```
[ON ] Commande payée                  active            Ouvrir le scénario  v
[ON ] Commande expédiée               active            Fermer le scénario  ^
+==== Commande expédiée ==============================[ Fermer ]====+
|  (le builder du scénario)                                          |
+==============================================================[ Fermer ]+
[OFF] Panier abandonné                éteinte           Ouvrir le scénario  v
[OFF] Panier abandonné avec agent IA  ...
[OFF] Agent IA sur les messages entrants
```

### 2. La fenêtre « Votre agent IA »

- **Où** : sur « Panier abandonné avec agent IA » et sur la cinquième ligne. Sans agent actif, le lien « Créer un agent
  IA » ouvre la fenêtre dans l'accordéon de la ligne, au lieu de partir vers `/agents`. Avec des agents actifs, le
  sélecteur reste, et un lien « Créer un autre agent » ouvre la même fenêtre.
- **Étape 1, « Votre agent IA »** (décision de Julien : « Simple » directement) : `AgentSimple` joué dans l'accordéon,
  ses quatre questions inchangées. Un lien discret « Toutes les options » mène à `/agents`. Ses refus (offre, crédit IA)
  se disent comme dans Agent IA.
- **Les commandes, d'office** (décision de Julien) : c'est déjà le comportement de « Simple », dont la question 3 coche
  au départ toutes les données de la boutique. Appel de Claude : la question reste montrée, cochée, le marchand peut
  décocher. Rien ne change côté serveur pour ce point.
- **La fin du dialogue, sur cette page** : au lieu de la phrase générale et de « Voir mon agent », elle dit la suite ICI
  et y mène. Ligne du panier : le scénario de la relance s'affiche dessous. Cinquième ligne : l'agent est présélectionné
  dans le choix de la ligne, qui reste à allumer.
- **Étape 2, « Le scénario de la relance »** (ligne du panier seulement) : dès que l'agent est actif, le serveur prépare
  la ligne ÉTEINTE avec son scénario complet (message standard, bouton, bloc Agent IA de cet agent), comme il le fait
  pour les trois autres lignes au branchement, et le builder s'affiche sous l'étape 1. L'interrupteur reste au marchand ;
  l'attestation du consentement reste exigée pour allumer.
- Un agent actif existe déjà et la ligne n'a pas encore de scénario : choisir l'agent prépare la ligne de la même façon,
  sans repasser par le dialogue.
- **« Créer un autre agent » sur une relance qui a déjà son agent** (appel de Claude, après relecture) : le nouvel agent
  ne remplace RIEN de lui-même. Il arrive présélectionné dans le choix de la ligne, et c'est « Changer d'agent », le
  geste existant, qui le pose dans le scénario. Une ligne allumée ne change jamais de voix sans ce clic.

### 3. La ligne « Agent IA sur les messages entrants »

- Elle n'est PAS une ligne de `shopify_lignes` : c'est une vue du répondeur de l'espace. Elle n'existe que boutique
  branchée, et se lit comme la carte de l'Accueil (réservée aux admins, comme elle).
- **Allumer** ouvre, sous la ligne : le choix de l'agent (actifs), la plage (« à toute heure » ou « seulement quand vous
  êtes fermés », avec les heures de l'espace rappelées et un lien vers Paramètres pour les changer), puis « Allumer ».
- **Un autre répondeur est en place** (agent de Meta, scénario, application) : la ligne dit qui répond aujourd'hui, et
  allumer demande confirmation avant de le remplacer (pour l'agent de Meta, la confirmation existante
  `confirmationQuitterMba`).
- **Éteindre** rend les messages à l'équipe (mode `equipe`).
- **Allumée**, elle dit l'agent et la plage, tous deux modifiables sur place. Sa cible disparue (agent désactivé), elle
  le dit comme l'Accueil (`cibleDisparue`).
- Elle ne dépend ni de l'attestation ni de la pause de la boutique : ce sont des réponses à qui écrit, pas des envois.
- La ligne ne touche PAS à la promesse de l'agent quand il passe la main (`transfert_mode`). Une première version de ce
  cadrage la posait sur « heures d'ouverture » à l'allumage ; retiré après relecture : le dialogue « Simple » la
  demande déjà (question 4, « pendant nos heures d'ouverture » par défaut), et la poser ici modifierait un agent en
  silence, ou ferait diverger l'Accueil et Shopify selon l'écran d'où l'on allume.

### 4. Les heures : la plage du répondeur

- Une colonne de `tenant_settings`, la plage de l'agent répondeur : `toujours` (défaut) ou `ferme`. Migration « avant » :
  l'ancien code l'ignore, le nouveau la lit.
- La remise « personne ne suit », en mode `agent` : plage `ferme` et espace OUVERT à cet instant, le message va à
  l'équipe (« À traiter »), sous une cause nommée. Fermé, ou plage `toujours` : l'agent part, comme aujourd'hui.
- **Un client passé à l'équipe pendant l'ouverture, qui réécrit une fois fermé** (décision de Julien) : l'agent le prend
  après le délai de reprise de l'espace (`repriseDue`, 2 heures par défaut), la règle des autres répondeurs. Le passage à
  l'équipe « parce que c'est ouvert » ne pose donc PAS la marque d'escalade collante du mode `equipe` : aucune exception
  neuve dans la remise.
- Les heures se lisent par les fonctions existantes de `src/lib/heures-ouvrees.ts`, avec leur défaut d'espace non réglé
  (du lundi au vendredi, de 9 h à 18 h) ; aucune seconde lecture des horaires.
- `modeEffectif` ne change pas : le mode reste `agent` à toute heure, seule la remise regarde la plage. Les écrans qui
  disent « un agent IA répond » restent vrais.
- La plage ne vaut que pour le répondeur de l'ESPACE : l'agent qu'une campagne désigne pour ses réponses répond à toute
  heure, comme aujourd'hui.
- Une conversation que l'agent a prise fermé reste à lui jusqu'à sa fin, même après l'ouverture : c'est le moteur actuel.

### 5. L'Accueil et les autres écrans

- `GET /tenants/:id/repondeur` rend la plage ; `PUT` l'accepte avec le mode `agent`. Absente d'une demande, elle reste
  INCHANGÉE (une console ou un outil plus anciens ne la remettent pas à `toujours` en silence).
- `QuiRepond` montre le même choix de plage sous « Un agent IA ». Changer l'un des deux écrans change l'autre à la
  prochaine lecture.

### 6. Claude Code, l'aide, la vitrine

- `set_default_responder` gagne un paramètre facultatif pour la plage ; sa description change, donc `doc:md` et
  `vitrine:cas`. Aucun outil neuf.
- `features.md` (et l'empreinte de sa fiche), `documentation.md`, la fiche d'aide publique de la boutique Shopify et
  celle de « Qui répond au client » (leurs captures, `vitrine:aide`, la version anglaise, `aide:charger` après le
  déploiement), la skill `shopify` du plugin et sa version.

## Livraison prévue (le plan la fixera)

Trois lots, chacun utilisable seul :

1. **L'accordéon** : console seule.
2. **La fenêtre d'agent** : la préparation de la ligne éteinte côté serveur (le seul geste neuf), puis la console.
   L'API se déploie avant le push de la console.
3. **La plage du répondeur et la cinquième ligne** : migration « avant », remise, routes, Accueil, outil MCP, console.

## L'essai réel qui clôt

Sur l'espace d'essai et sa boutique de test : créer un agent depuis la page Shopify, vérifier qu'il lit une commande ;
allumer la relance avec agent, abandonner un panier, taper « Vous avez une question ? » ; allumer la cinquième ligne en
« seulement quand vous êtes fermés », écrire fermé (l'agent répond) puis ouvert (« À traiter ») ; vérifier que l'Accueil
dit la même chose, puis changer l'Accueil et relire la ligne Shopify.

## Laissé au constructeur

Les noms exacts (colonne, paramètre MCP), la forme du geste serveur qui prépare la ligne éteinte, la façon dont
`AgentSimple` reçoit sa fin propre à la page Shopify, les classes du cadre de l'accordéon dans les formes permises par
`tests/web-formes.test.ts`, les traductions de la console.
