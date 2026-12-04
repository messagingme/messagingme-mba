# Intégration Klaviyo : conception (2026-12-04)

Décisions de Julien du 2026-12-04 : les trois usages, dans l'ordre A, B, C ; ouverts en Pro et au-delà. L'étude
d'opportunité (concurrence, à qui ça se vend) est dans `docs/prive/2026-12-04-etude-klaviyo.md`.

## Intention

Un marchand qui garde Klaviyo pour l'e-mail et prend Messaging Me pour WhatsApp veut que les deux outils se parlent :
ses flows Klaviyo déclenchent des messages WhatsApp, ses segments Klaviyo servent d'audiences de campagne, et ce qui se
passe sur WhatsApp revient dans Klaviyo pour ses flows et ses segments. Sans développeur, et sans avoir à monter le
mapping lui-même dans Tools > Webhooks entrants.

## Objectifs

- **A.** Un flow Klaviyo envoie un modèle WhatsApp (ou lance un scénario) au profil qui le traverse, avec les données
  du profil et de l'événement déclencheur dans les variables du modèle.
- **B.** Les segments Klaviyo que le marchand choisit deviennent un critère d'audience du mini-CRM, des campagnes et de
  Claude, et suivent les entrées et sorties du segment.
- **C.** Les signaux WhatsApp du dictionnaire (`src/signaux/types.ts`) arrivent dans Klaviyo en événements et en
  propriétés de profil.

## Non-objectifs

- La place de marché Klaviyo (application OAuth relue par Klaviyo).
- Écrire depuis un scénario une propriété du profil Klaviyo.
- Partager un numéro avec le canal WhatsApp natif de Klaviyo.
- Un message de bienvenue « en temps réel » à l'entrée dans un segment par B : c'est A (un flow Klaviyo déclenché par
  l'entrée dans le segment, qui appelle l'envoi).

## Anti-objectifs (raté même si ça marche)

- 🔴 Un profil Klaviyo CRÉÉ par nous : Klaviyo facture le marchand au nombre de profils actifs, sa facture monterait
  sans qu'il le voie.
- 🔴 Un critère « Segment Klaviyo » qui rend « personne » au lieu d'être refusé quand le segment n'est pas lu : une
  campagne partirait vers zéro destinataire sans le dire (même règle que Shopify).
- Un contact STOP réabonné par un import ou un flow Klaviyo.
- 🔴 Des propriétés du profil Klaviyo du marchand effacées par celles qu'on y écrit (ajouté le 2026-12-04 au plan du lot C :
  la documentation ne dit pas si `attributes.properties` remplace ou complète).

## Contraintes

- Klaviyo : clé privée `pk_...` (droits `segments:read`, `profiles:read`, `profiles:write`, `events:write`), en-tête
  `Authorization: Klaviyo-API-Key`, révision d'API épinglée en une constante. Hôte fixe : `fetch` avec `withRetry`, pas la
  garde d'adresse publique (comme Batch). Profils d'un segment : pages de 100, 75 appels par seconde en rafale et 750 par
  minute. Événements : 350 par seconde, `unique_id` qui déduplique.
- Action « Webhook » d'un flow Klaviyo : HTTPS, en-têtes libres, corps JSON avec les variables `{{ person.* }}` et, pour
  un flow déclenché par un événement, `{{ event.* }}`. À vérifier sur un compte gratuit : l'action est-elle offerte sur
  toutes les offres Klaviyo ?
- Le consentement suit la règle de l'attestation du marchand (2026-11-24) : pas de garde par profil au-delà ; un STOP
  reste infranchissable.
- Offre : Pro et Entreprise, une fonction d'offre neuve (`klaviyo`), tenue par la parité des offres
  (`tests/parite/offres-superieures.ts`). La Free voit la carte et le lien vers le Pro.
- Tables neuves nommées par la purge RGPD : leur migration part SEULE, appliquée avant le code (règle du `CLAUDE.md`).
- Barre latérale touchée (`web/lib/nav.ts`) : `npm run aide:carte` dans le même commit.
- Chaque lot livre ce qu'une fonction embarque : sa section de `features.md`, sa fiche d'aide, le manuel, et les outils de
  Claude quand l'usage en a un.

## Approches

**A. L'envoi depuis un flow.**
- **A1, retenue : la recette assistée sur `POST /v1/sends`.** La page Scénario > Automation > Klaviyo crée une clé d'API
  dédiée (droit `sends:create` seul, nommée « Klaviyo », révocable dans Developers) et fabrique, pour le modèle ou le
  scénario choisi, l'adresse, l'en-tête et le corps JSON à coller dans l'action Webhook. Aucune route neuve : le cœur
  `lancerEnvoiPublic` garde tout (catégorie relue chez Meta, STOP et blocage à l'envoi, fiche créée pour un inconnu,
  limite du mois, campagne scellée). Il a été écrit pour ça : variables par destinataire, `""` toléré pour une variable
  absente, clé d'idempotence dans le corps.
- A2, écartée : un adaptateur dédié comme l'action de workflow HubSpot (route, secret, plafonds propres, ligne de
  Campagnes nommée par le flow). Ce qu'elle ajoute (le nom du flow dans Campagnes, des plafonds à part de ceux de l'API)
  ne justifie pas une route de plus tant qu'aucun marchand ne bute sur le quota d'envois de l'API.
- A3, écartée : un webhook entrant préréglé. Les variables du modèle viendraient de champs de fiche, donc chaque donnée
  d'événement (lien du panier, montant) deviendrait un champ créé et écrit sur la fiche.

**B. Les segments.** Une seule approche raisonnable : recopier les segments Shopify (lot 6c), qui sont en production et
ont tranché les mêmes questions (segments suivis, remplacement des membres en fin de lecture complète, refus nommé). La
lecture incrémentale par `joined_group_at` est écartée en v1 : elle ne voit pas les sorties, il faudrait quand même la
relecture complète.

**C. La remontée.** Une seule approche : le second adaptateur du dictionnaire des signaux, à côté de Batch. L'émetteur
est déjà écrit pour recevoir une destination par adaptateur.

## Conception

### Lot A : un flow Klaviyo envoie un modèle WhatsApp

- **Page** Scénario > Automation > Klaviyo (`/automations/klaviyo`), à côté de Shopify et HubSpot. Un bouton « Nouvel
  envoi depuis un flow » : on choisit un modèle approuvé (ou un scénario en ligne qui commence par un modèle), puis, pour
  chaque variable du modèle, sa valeur Klaviyo dans une liste (prénom, nom, e-mail du profil ; ou une variable
  d'événement saisie, `event.extra.checkout_url` par exemple). La page affiche les trois choses à coller dans l'action
  Webhook de Klaviyo, chacune avec son bouton Copier : l'adresse (`PUBLIC_API_URL` + `/v1/sends`), l'en-tête
  `Authorization`, le corps.
- **Le corps fabriqué** (fonction pure, testée contre `schemaCorps` et `schemaDestinataire`) :
  - `target` : le modèle (nom, langue) ou le scénario ;
  - `recipients[0]` : `phone` = `{{ person.phone_number }}`, prénom et nom du profil, `variables` reliées ;
  - `idempotencyKey` = `klaviyo:{{ person.phone_number }}:<modèle>:<langue>` : sa vie de 24 h vaut « pas deux fois le
    même modèle au même contact en 24 h », comme pour HubSpot. Un second passage dans le flow le même jour rend
    `idempotency_key_reused` et rien ne part ;
  - marketing : `consent: "opted_in"` et `consentSource: "klaviyo"` si le marchand coche « Envoi marketing » (il atteste
    l'accord, comme l'envoi marketing HubSpot) ; sinon rien, et un modèle Marketing est refusé par le cœur.
- **La clé** : créée à la première fabrication, une par espace, montrée une seule fois comme toute clé ; une fabrication
  suivante réutilise l'en-tête déjà donné ou en crée une neuve si la précédente est révoquée.
- **Ce que voit le marchand** : les envois dans Campagnes, comme ceux de l'API ; le quota quotidien d'envois de l'API de
  son offre s'applique, et la page le dit avec son chiffre.
- **Recette d'usage montrée sur la page** : flow « Abandon de panier » ou « Ajouté au segment » > action Webhook > coller.

### Lot B : les segments Klaviyo deviennent des audiences

- **Branchement** dans Tools > Intégrations, volet « Klaviyo » : la clé privée se colle, se teste (nom du compte affiché),
  ne se réaffiche jamais, et branchement comme débranchement entrent au journal des actions. Table `integration_klaviyo`
  (une ligne par espace, clé chiffrée par `ENCRYPTION_KEY`, état, dates). Une case d'attestation du consentement, comme
  `shopify_attestations`.
- **Segments suivis** : la carte liste les segments du compte, le marchand coche ceux à suivre (20 au plus). Tables
  `klaviyo_segments` et `klaviyo_segment_membres`, calquées sur `shopify_segments` et `shopify_segment_membres`.
- **Lecture** : une file `klaviyo-sync` (dans `BASE_QUEUES`), relecture chaque nuit et « Synchroniser maintenant ». Les
  membres d'un segment remplacent ceux d'avant à la fin d'une lecture complète, jamais avant ; un segment qui ne se lit
  pas garde ses membres d'avant et ne bloque pas les autres ; un segment décoché ou disparu perd ses membres.
- **Profils et fiches** : un profil avec un mobile utilisable crée ou rejoint sa fiche ; sous attestation en vigueur,
  une fiche créée porte l'accord avec la source `klaviyo` ; une fiche STOP reste STOP. Le lien profil et fiche se garde
  dans `klaviyo_profils` (le lot C s'en sert). Un profil sans téléphone est compté, pas créé.
- **Critère** : `CLES_SEGMENT.segmentKlaviyo` dans `src/crm/contact-filters.ts` et `src/crm/segments.ts`, bloc « Segments
  Klaviyo » dans les filtres du mini-CRM et des campagnes (dans tous, dans l'un d'eux), refusé en le nommant pour un
  segment pas lu, plus suivi ou disparu. « Copier en étiquette Messaging Me ». Claude : critère `klaviyo_segments` dans
  `src/mcp/cible.ts`, et un outil d'état qui liste les segments et lance la synchronisation.

### Lot C : les signaux WhatsApp remontent dans Klaviyo

- `src/signaux/klaviyo.ts` et son travail de file (`signaux-klaviyo`, dans `BASE_QUEUES`), sur le modèle de
  `batch.ts` et `travail-batch.ts`. Même ligne de réglage que le lot B, avec un interrupteur « Envoyer les événements
  WhatsApp à Klaviyo » et l'option du résumé (décochée par défaut, comme Batch).
- Chaque événement part en `POST /api/events` : nom de métrique = nom du dictionnaire (`em_replied`...), propriétés = ses
  champs, `unique_id` = `em_event_id`, `time` = l'heure où il s'est produit. ~~L'état courant de la fiche (`em_*`) part en
  propriétés du profil.~~ Écarté du lot C le 2026-12-04 (décision 1 de son plan) : la documentation ne dit pas si des
  propriétés écrites remplacent celles du marchand ; elles attendent une mesure sur un compte (`todo.md`).
- 🔴 **Identité** : le profil est désigné par son `id` Klaviyo lu dans `klaviyo_profils`, jamais par le téléphone ni
  l'e-mail, qui feraient créer un profil. Une fiche sans profil n'est pas poussée, et l'écran du réglage compte ces
  signaux. La règle d'identité aujourd'hui écrite en dur pour Batch (`identifiantPoussable`, `src/signaux/completer.ts`)
  devient propre à chaque adaptateur.
- Des clés refusées par Klaviyo (401, 403) suspendent la remontée jusqu'à une clé neuve, et l'écran le dit ; une poussée
  refusée va au journal des erreurs sous le libellé commun, qui ne nomme pas l'outil.

## Ce qui reste au constructeur

- Le nom exact de la fonction d'offre et sa place dans la parité.
- La forme de l'outil d'état de Claude (un outil neuf ou une extension d'un existant).
- Le pas de la relecture (une nuit, comme Shopify) si la mesure sur un vrai compte montre un segment trop lent.

## Essais réels qui ferment chaque lot

- **A** : un compte Klaviyo d'essai, un flow à une action Webhook collée depuis la page, un profil au +33633921577 qui le
  traverse : le modèle arrive, avec la variable d'événement remplie ; un second passage le même jour ne renvoie rien.
- **B** : un segment de ce compte suivi, une campagne ciblée sur lui qui compte les bons destinataires ; un profil retiré
  du segment sort de l'audience à la relecture.
- **C** : une réponse WhatsApp du +33633921577 apparaît comme événement `em_replied` sur son profil Klaviyo, et aucun
  profil neuf n'est créé.
