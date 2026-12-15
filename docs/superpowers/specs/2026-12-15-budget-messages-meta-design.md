# Le budget mensuel des messages Meta : un plafond en euros pour le client qui paie Meta par carte (spec du 2026-12-15)

> Un client dont Meta facture les messages sur sa propre carte fixe un budget mensuel en euros ; Messaging Me cesse
> d'envoyer ce qui serait facturé avant que le budget ne soit dépassé. Né d'une demande au support (un espace Free qui
> envoie des rappels de rendez-vous en Allemagne et voulait « 5 € par mois au total, garantis »), cadré avec Julien le
> 2026-12-15 en trois rondes de questions, puis relue à froid par un constructeur qui n'avait que ce document (ses six
> questions et ses cinq corrections du code existant sont tranchées ici, deux par Julien).
>
> Dans ce document, **décision** = tranché par Julien ; **choix de Claude** = un défaut proposé, à relire.

## Ce que veut Julien

Lever la peur de la facture Meta. Aujourd'hui, un client qui pose sa carte chez Meta n'a aucune borne : une campagne,
un scénario qui boucle ou un intégrateur pressé lui coûtent ce qu'ils coûtent, et il le découvre sur sa facture Meta.
Une alerte ne suffit pas (le client du support l'a écrit). Il faut que **nos envois s'arrêtent** avant le montant
choisi par le client.

Le pays ne se déclare pas : Meta facture d'après l'indicatif du **destinataire**, et nous le lisons déjà
(`paysDuDestinataire`, `src/credit-whatsapp/garde.ts`).

## La promesse, et ses limites (à écrire telles quelles partout)

**Ce qu'on promet :** « Messaging Me n'envoie plus aucun message facturé dès que vos messages du mois, comptés au tarif
maximal de Meta, atteindraient votre budget. Le mois où vous le fixez, il compte à partir de ce jour. »

**Ce qu'on ne promet pas,** et que l'aide, la vitrine, Claude et le support disent sans détour :

1. **Le budget est hors taxes** (décision). La grille de Meta est HT ; selon le statut du client, la TVA s'ajoute ou est
   autoliquidée. Nous ne la calculons pas.
2. **Ce qui part sans nous est compté le lendemain** (décision de les compter, voir plus bas). L'application WhatsApp
   Business en coexistence ou une autre application branchée sur le même compte WhatsApp n'est pas arrêtée par nous ;
   leurs messages facturés entrent dans le budget dès que Meta les déclare, par jour de Paris clos. Le budget peut donc
   être dépassé de ce qu'ils ont coûté dans la journée.
3. **Une hausse de tarif de Meta** non encore chargée dans la grille de `/ops` fausse le compte jusqu'au chargement
   (Meta prévient un mois avant, `/ops` signale déjà une grille plus vieille que le trimestre).
4. **La devise** : un compte WhatsApp facturé en dollars ajoute l'écart de change. Notre compte est en euros.
5. **L'agent de Meta** (Meta Business Agent) répond depuis chez Meta : nous ne pouvons pas l'arrêter. Ses messages
   facturés comptent si les volumes de Meta les montrent (lot 0).

## Les décisions

- **Pour qui :** toute offre dont les messages sont facturés sur la carte du client chez Meta (Free, Pro, Business,
  Entreprise). Un numéro sur la ligne de crédit n'est pas concerné : son solde prépayé est déjà un plafond.
- **Ce qui part sans nous compte :** les volumes facturés par Meta au-delà de nos propres envois sont retirés du budget
  (comme la régularisation de la ligne de crédit). Un e-mail aux administrateurs dit d'où vient l'écart.
- **Budget HT**, dit tel quel.
- **Au plafond, tout ce qui est facturé s'arrête** : modèles, campagnes, scénarios, automations, agent IA, Inbox, API
  publique, MCP, Shopify, HubSpot, WooCommerce, Klaviyo. **Ce que Meta ne facture pas passe** : la réponse dans la
  fenêtre de 24 h et l'utilitaire dans une fenêtre ouverte (la garde apprend à lire la fenêtre, voir plus bas). Seule la
  fenêtre gratuite d'une publicité, inconnue d'avance, peut être refusée près du plafond.
- **Une campagne part jusqu'au budget** (décision) : elle n'est pas refusée au lancement ; quand le budget est atteint,
  les destinataires restants ne sont pas servis et le restent. Pas de reprise au mois suivant.
- **Dans la console (Pro, Business, Entreprise) :** l'onglet Crédit WhatsApp, là où l'on parle déjà de payer ses
  messages. La Free, sans console, le règle par l'API publique et par Claude (MCP).
- **Pas dans le tunnel de connexion** (décision ; le tunnel reste une étape à la fois). Le bandeau « Ajoutez votre carte
  chez Meta » et le guide du numéro le proposent une fois la carte posée.
- **Au client du support** : « pas disponible aujourd'hui, en préparation, sans date », avec les limites ci-dessus.
- **Un budget fixé en cours de mois compte depuis sa pose** (décision, après la relecture) : rien n'est réservé pour un
  numéro à carte sans budget, donc nous ne connaissons pas les envois d'avant. Les mois suivants comptent en entier. La
  régularisation ne couvre que les jours entiers qui suivent la pose (sinon tout le volume de la veille passerait pour
  « envoyé hors de nous »). Même règle pour un numéro qui quitte la ligne de crédit pour la carte : son budget compte
  depuis l'instant où il est à carte.
- **La garde lit la fenêtre de 24 h du contact, dans les deux régimes** (décision, après la relecture). Avant un modèle,
  si la fenêtre du contact est ouverte, un utilitaire est réservé à 0 € et passe, même budget atteint ou solde nul. Cela
  corrige aussi la ligne de crédit, qui refuse aujourd'hui ce rappel à solde nul (« accepté en v1 » dans sa spec). Une
  réservation à 0 € doit donc passer même à solde nul ou budget atteint (aujourd'hui `provisionner` exige
  `solde_micro_eur > 0`, `src/credit-whatsapp/credit.pg.ts`). La fenêtre gratuite d'une publicité reste inconnue
  d'avance : réservée au prix, rendue à l'accusé, refusée près du plafond (limite acceptée).

## Les choix de Claude

- **Sans budget, rien ne change.** Le budget est facultatif ; `null` = aucun plafond, le comportement d'aujourd'hui.
- **Le mois est le mois calendaire, à l'heure de Paris.** Une réservation compte dans le mois de son envoi ; la
  régularisation, elle, range par jour de livraison (Meta facture à la livraison) : un message parti le 31 à 23 h 59 et
  livré le 1er peut compter dans les deux mois, au plus prudent. Accepté.
- **Le prix est celui de la grille de `/ops`** (`prixMessage`), sans commission (`commissionPct: 0`, l'argent ne passe
  pas par nous), au premier palier (le plus cher), au tarif le plus cher des catégories de modèle quand la catégorie est
  illisible, au marché le plus cher quand le pays est inconnu. Sans grille chargée, un espace avec budget est refusé
  (comme la ligne : on ne promet pas un plafond qu'on ne sait pas compter).
- **Le service** suit exactement la règle de la garde (sa franchise par numéro), sans écart propre au budget.
- **Seul un administrateur règle le budget**, par Claude (MCP, session d'un utilisateur dont le rôle se lit) ou par la
  console ; chaque changement entre au journal des réglages (`get_settings_history`). **L'API publique le lit mais ne le
  change pas** : une clé porte des droits, pas un rôle, et l'intégrateur pressé est justement le risque que le budget
  borne. Le monter débloque tout de suite ; le baisser sous ce qui est déjà consommé bloque tout de suite.
- **Les comptes 360dialog sont hors périmètre** : la fabrique saute la garde pour eux (`src/meta/factory.ts`) et
  `pricing_analytics` leur est fermé. Le réglage leur est refusé avec une phrase qui le dit.
- **Une campagne s'arrête au premier refus de budget**, même si un destinataire d'un pays moins cher passerait encore :
  prévisible et explicable. L'estimation « N sur M » suit l'ordre d'envoi. Pour une campagne RCS avec repli WhatsApp,
  seul le repli WhatsApp s'arrête ; le RCS n'est pas facturé par Meta.
- **`bloque` et `refusAvantEffets` ne bloquent pas un numéro sur le budget** : ils raisonnent par numéro, et bloqueraient
  les réponses gratuites de l'agent IA et du répondeur. En régime budget, le refus se prend message par message, à
  l'envoi. Conséquence acceptée : un effet placé avant un modèle dans un scénario (un e-mail, un appel) peut partir
  alors que le modèle sera refusé.
- **L'Entreprise à carte est plafonnée comme les autres** : la notion d'« open bar » (`conditions().openBar`) ne vaut que
  pour la ligne de crédit, le régime budget ne la lit pas.
- **Deux e-mails aux administrateurs** : à 80 % du budget, et au premier refus. Une fois par mois chacun.
- **Le refus dit pourquoi et combien** : un code d'erreur propre à l'API (`budget_meta_atteint`, jamais un 5xx :
  Cloudflare remplace le corps), le budget, ce qui est consommé, et le geste (monter le budget, ou attendre le 1er).
- **L'estimation d'une campagne l'annonce** : « environ N destinataires sur M seront servis avant votre budget ».
  Les destinataires non servis portent un motif lisible (« budget atteint ») dans les échecs de la campagne.

## Ce qui existe déjà, et sur quoi on bâtit

La spec du Crédit WhatsApp (`docs/superpowers/specs/2026-10-30-credit-whatsapp-design.md`, « La maîtrise du coût, en
trois étages ») et son code (`src/credit-whatsapp/`) :

1. **La garde avant chaque envoi**, dans la fabrique d'envoi (`MetaClientFactory`, point de passage unique, sauf pour
   un compte 360dialog qu'elle laisse passer sans garde), avec un
   inventaire dérivé du code qui refuse un chemin oublié. Elle réserve le prix d'un message (`provisionner`), le
   rattache au wamid (`apres`), le rend sur un échec net (`surEchec`) ; `refusAvantEffets`, `refusPourMessage` et
   `bloque` répondent avant tout effet (scénarios, `POST /v1/sends`, répondeur, agent IA).
2. **L'ajustement à l'accusé** (`ajustement.ts`) : échec rendu, non facturable rendu, catégorie reclassée corrigée.
3. **La régularisation sur les volumes de Meta** (`regularisation.ts`) : par jour de Paris clos, volumes de
   `pricing_analytics` chiffrés par la même formule, écart avec nos réservations ; elle voit les envois hors Messaging Me.
4. La grille (`grille.ts`, `marches-meta.ts`, tables `grilles_meta` et `grille_meta_tarifs`), les réservations
   (`credit_whatsapp_provisions`), les alertes par e-mail (`alertes.surDebit`, `surEpuise`), la pause de campagne.

## Les approches

- **A. Étendre la garde existante d'un second régime** (décision). Un numéro qui n'est pas sur la ligne de crédit, dans
  un espace qui a un budget, passe en régime « budget » : le « solde » y vaut le budget du mois moins les réservations
  du mois moins les écarts régularisés du mois. Mêmes réservations (marquées du régime), même ajustement, même
  régularisation, mêmes refus déjà traités dans chaque chemin. Risque : on touche une garde de production, donc la
  non-régression de la ligne de crédit est le critère numéro un.
- B. Une seconde garde à côté : la ligne de crédit intouchée, mais réservation, ajustement, régularisation et traitement
  du refus recopiés dans chaque chemin, deux gardes à tenir alignées. Écartée (copie interdite par CLAUDE.md).
- C. Compter après coup sur les accusés : une campagne de 500 messages part entière avant le premier accusé ; ce n'est
  pas un plafond. Écartée.

## Le fonctionnement (approche A)

- **Le budget** : une valeur par espace (micro-euros, `null` = aucun), l'auteur et la date du dernier changement.
- **La garde** : `avant` lit d'abord la ligne du numéro (inchangé) ; sans ligne, elle lit le budget de l'espace ; sans
  budget, elle rend `provisionId: null` comme aujourd'hui. Avec un budget, elle réserve atomiquement le prix du message
  si `budget - consommé du mois >= prix`, sinon elle lève un refus de motif `budget` (distinct de `solde` et de
  `ligne_inactive`, pour que chaque chemin dise la bonne phrase). Deux envois simultanés ne passent pas sur le même
  centime (même exigence que la ligne).
- **Le consommé du mois** : réservations non rendues du régime budget dont l'envoi est dans le mois et après la pose,
  plus les écarts de régularisation des jours entiers du mois qui suivent la pose (positifs : envois hors de nous ;
  négatifs : réservations jamais facturées rendues).
- **L'ajustement** : aujourd'hui il retrouve l'espace par la ligne du numéro (`ligneDesAccuses`) et sort pour un numéro
  sans ligne, puis chiffre avec la commission de l'espace. Il doit retrouver une réservation du régime budget par son
  wamid et la chiffrer sans commission.
- **La régularisation** : aujourd'hui elle filtre par compte WhatsApp couvert par une ligne et par demi-heures entières
  couvertes. Elle doit couvrir les comptes à budget, sans commission et sans mouvement de solde, et porter le régime
  dans ses clés d'unicité (`credit_whatsapp_regularisations` et le mouvement `regularisation` sont uniques par espace et
  par jour) : un espace peut avoir le même jour un numéro sur la ligne et un numéro à carte.
- **La campagne** : aujourd'hui `arreterSurCredit` (`src/campaign/engine.ts`) transforme tout motif autre que `solde` en
  pause `ligne_credit_inactive`, et le balayage des campagnes programmées (`src/campaign/schedule-sweep.ts`) écrit aussi
  la pause. Le motif `budget` n'y est jamais une pause : les destinataires restants passent « non envoyé : budget
  atteint » et la campagne se termine. L'estimation de lancement chiffre le nombre de destinataires servis.
- **Le code HTTP du refus** : `CreditWhatsappRefus.statusCode` donne 409 à tout motif autre que `solde` ; le motif
  `budget` reçoit le sien (choix laissé au constructeur, jamais un 5xx).
- **Le réglage** : une route de l'API publique en lecture, un outil MCP (lire et fixer le budget, lire le consommé du
  mois), l'onglet Crédit WhatsApp pour la console. `get_setup_state` mentionne le budget quand la carte chez Meta est
  posée.

## Ce que le changement casse ailleurs (rayon de souffle)

- **Tout ce qui suppose « pas de ligne = rien à faire »** dans la garde : `refusAvantEffets`, `refusPourMessage`,
  `bloque` et leurs appelants (répondeur, agent IA, scénarios, `POST /v1/sends`) rendaient `null` pour un numéro à
  carte ; ils doivent désormais consulter le budget.
- **Chaque chemin qui attrape le refus de crédit** et en tire une phrase ou une pause : le nouveau motif doit y avoir sa
  phrase, et la campagne ne doit PAS se mettre en pause sur lui (`arreterSurCredit`, le balayage des programmées ;
  `PAUSES_SANS_REPRISE` ne dit que si une pause se reprend).
- **La lecture de la fenêtre dans la garde** change la ligne de crédit en production : un utilitaire en fenêtre ouverte
  passe désormais à solde nul. C'est voulu ; la non-régression porte sur tout le reste. Elle ajoute une lecture par
  modèle sur le chemin chaud de chaque espace sur la ligne ou à budget, pas des autres.
- **La régularisation et l'ajustement** (voir le fonctionnement) : ils supposent tous deux une ligne.
- **Tout ce qui lit `conditions()`** : l'open bar de l'Entreprise ne doit pas fuir dans le régime budget.
- **La vue `/ops`** du Crédit WhatsApp et les écrans du client qui lisent `credit_whatsapp_provisions` : ils ne doivent
  pas additionner les réservations du budget au solde de la ligne.
- **Les tests de parité et d'inventaire** de la garde (`tests/optout-chemins.test.ts` et l'inventaire des chemins du
  Crédit WhatsApp) : à étendre, pas à recopier.

## Claude, l'aide, la vitrine, les docs

Une fonction livrée embarque tout : l'outil MCP (doc publique, dictionnaire, `FONCTION_DES_OUTILS`, montages), la
route de l'API et sa doc, la FAQ du plugin (`scripts/plugin/faq.ts`, version de `plugin.json` montée), la fiche d'aide
sur ce que Meta facture (la promesse et ses cinq limites), le bot d'aide rechargé, la vitrine là où elle parle de la
facture Meta, `features.md`, `documentation.md`.

## Les lots, dans l'ordre (choix de Claude)

0. **Mesures, en lecture seule**, sur un compte WhatsApp payé par carte : fraîcheur de `pricing_analytics`, devise
   rendue, présence des messages de l'application en coexistence (facturés ou non) et de l'agent de Meta dans les
   volumes. Ce lot peut changer les limites 2 et 5 de la promesse.
1. **Migration** : le budget par espace (avec sa date de pose), le régime des réservations et des régularisations,
   dans leurs clés d'unicité (défaut « ligne », pour que l'ancien code survive : `migration=avant`). La table des
   réservations est sur le chemin chaud de chaque envoi : la migration part seule, avant son code.
2. **La garde** : la lecture de la fenêtre (les deux régimes, la réservation à 0 € qui passe toujours), puis le régime
   budget, le consommé du mois, le motif de refus, ses phrases dans chaque chemin.
3. **La campagne** : jusqu'au budget, destinataires non servis, estimation.
4. **La régularisation et les alertes** : écarts du régime budget, e-mails 80 % et premier refus.
5. **Le réglage et tout ce qu'une fonction livrée embarque** : API, MCP, console, aide, plugin, vitrine, docs.

## Méthode de livraison proposée pour le plan

**Implémenteur par lot et relecture humaine du diff** : la garde est sur le chemin de chaque envoi en production, elle
porte des invariants invisibles (réservation atomique, ligne de crédit à ne pas régresser), et un budget mal compté
coupe un client ou laisse passer ce qu'il a interdit. Une relecture indépendante en fin de lot.

**L'essai réel qui clôt la feature** : sur la SANDBOX (carte chez Meta), un budget de quelques centimes, un modèle
envoyé, puis un second refusé avec la bonne phrase par l'API, par Claude et dans la console ; une campagne de trois
destinataires qui s'arrête au budget ; un utilitaire envoyé à un contact qui vient d'écrire, qui passe malgré le
budget atteint ; le budget monté, l'envoi repart. Puis la ligne de crédit relue sur un espace qui l'a : rien n'a bougé,
sauf l'utilitaire en fenêtre ouverte qui passe désormais à solde nul.

## Hors du périmètre (v1)

- Un budget par numéro, par catégorie ou par campagne.
- Une réserve pour les utilitaires (le marketing s'arrêterait avant), proposée et écartée.
- Le calcul de la TVA.
- Arrêter l'application en coexistence ou l'agent de Meta au plafond.
- Les comptes 360dialog.
- Reconstituer les envois d'avant la pose depuis les volumes de Meta.
- Le budget proposé dans le tunnel de connexion.

## Ce qui ferait échouer le projet même s'il marche

- Une promesse écrite plus forte que ce qu'on tient : un client qui lit « garanti » et reçoit une facture Meta au-delà
  de son budget (TVA, envoi hors de nous, hausse de tarif). Les cinq limites sont écrites partout où le budget l'est.
- Un rappel de rendez-vous bloqué alors que Meta ne l'aurait pas facturé.
- La moindre régression de la ligne de crédit.

## Laissé au constructeur

Le nom des tables et colonnes, la forme exacte de la route et de l'outil MCP, la mise en page de l'onglet, le texte
des e-mails (dans le ton des alertes du Crédit WhatsApp).
