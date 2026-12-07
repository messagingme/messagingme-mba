# Relance des invités qui n'ont pas réservé (Calendly) : conception (2026-12-06)

Premier lot du pilote Calendly du CSM intégrateur (`docs/BRIEF-CLAUDE-CODE-CSM-INTEGRATEUR-2026-12-05.md`, chantier 2,
étape 2). La demande du client : « Je veux que les gens prennent rendez-vous. Rappelez-leur 24 heures avant. Relancez ceux
qui n'ont pas réservé 24 heures après le premier message. » Le rappel existe (automation « avant une date » sur la date du
RDV). La relance n'existe pas : ce lot la fait.

## Décisions

Prises la nuit du 2026-12-06 par Claude, Julien ayant demandé d'avancer en autonomie ; chacune suit le brief, qui les
tranche presque toutes. Elles se défont sans casse tant que la relance n'est allumée nulle part.

1. **Le périmètre de « n'a pas réservé » : les réservations rattachées par notre lien marqué.** Le système ne prouve que
   celles-là (`utm_content`, spec du 2026-12-04). Une réservation faite par un autre chemin (lien tapé dans un texte, site,
   autre canal) est ignorée et comptée par la carte ; son auteur peut donc être relancé. Le CSM le dit au client, et le
   brief demande exactement cela (« fais apparaître la limite et le périmètre »). Le rapprochement par e-mail ou par
   téléphone reste écarté (anti-objectif de la spec Calendly : jamais un RDV sur la mauvaise fiche).
2. **Un état inconnu de l'agenda SUSPEND la relance, avec un motif visible** (le brief, mot pour mot). La relance
   suspendue est réévaluée à chaque passe ; elle part dès que l'état redevient fiable, et passe « abandonnée » au-delà de
   son délai après l'échéance (entre une heure et 24 h : une relance « 10 minutes » ne part pas le lendemain) si l'état ne
   l'est jamais redevenu.
3. **La relance est un déclencheur d'automation du produit**, « pas de RDV Calendly N après l'invitation », relu juste
   avant de partir. Le moteur des scénarios n'est pas touché : le montage générique (Attente puis Condition) enverrait la
   relance quand la lecture de la fiche échoue (la Condition prend « Sinon »), s'éteindrait quand un autre scénario
   démarre pour le contact, et ne sait pas dire « réservé depuis l'invitation ».
4. **L'invitation est l'envoi d'un BLOC désigné d'un scénario** (le bloc qui porte le bouton Calendly). Son heure est
   celle de la mesure « envoyé » du bloc (`workflow_node_events`), qu'écrivent déjà le moteur des scénarios et le premier
   bloc d'une campagne. Aucun nouveau point d'écriture sur les chemins d'envoi.
5. **« A réservé »** : un RDV reçu pour la fiche DEPUIS l'invitation (actif, déplacé ou annulé depuis), ou un RDV encore
   actif quelle que soit sa date de prise. Un contact qui a réservé puis annulé n'est pas relancé : « RDV annulé » est son
   déclencheur à lui.
6. **Une relance par contact et par automation, tant qu'il n'a pas réservé depuis la précédente** (relecture du lot, le
   rouge) : une relance qui renvoie le bloc d'invitation (un « Aller à » pour redonner le bouton) fait une invitation
   neuve, et deux automations peuvent se renvoyer l'une à l'autre ; compter par invitation, ou dans le seul délai,
   relançait alors chaque jour sans fin. Une nouvelle campagne qui veut relancer à nouveau ses invités a son automation.

La sixième question du brouillon (« après "finalement deux heures avant", ceux qui ont déjà eu le rappel de 24 h en
reçoivent-ils un à 2 h ? ») relève du rappel, pas de la relance : elle va au lot de la correction (étape 3 du brief).

## Le déclencheur

`calendly_sans_rdv`, offert là où un compte Calendly est branché, comme les trois autres déclencheurs Calendly. Sa
configuration :

| Clé | Valeur |
|---|---|
| `invitationWorkflowId` | le scénario qui envoie l'invitation (du Builder de l'espace, différent du scénario de relance) |
| `invitationNodeId` | le bloc de ce scénario qui l'envoie (présent dans sa version publiée ou son brouillon) |
| `delai`, `unite` | le délai après l'envoi : minutes, heures ou jours, de 5 minutes à 30 jours |

Le scénario lancé (celui de l'automation) est la relance elle-même : il part à froid (fenêtre fermée), donc par un modèle.
Une automation dont le scénario de relance est le scénario d'invitation est refusée : chaque relance serait une nouvelle
invitation, et la boucle ne finirait jamais.

## Le balayage

Toutes les minutes, avec le balayage « avant une date ». Pour chaque automation allumée de ce type :

1. **Les invitations à l'échéance** : les envois du bloc dont `envoi + délai` est passé d'au moins 2 minutes (le temps
   qu'une réservation de la dernière minute arrive de Calendly) et d'au plus une heure, sans décision encore. Au-delà (le
   worker arrêté, un délai raccourci), l'invitation ne part plus, comme un rappel de date, et rien ne s'écrit. Une
   invitation antérieure à la création de l'automation n'est jamais candidate. Au plus 500 par automation et par passe.
2. **Les relances suspendues** de l'automation, réévaluées.
3. Pour chacune, dans cet ordre, la première règle qui s'applique décide :
   - aucune fiche pour ce numéro : ignorée, « fiche inconnue » ;
   - contact bloqué : ignorée ;
   - contact désabonné (STOP) : ignorée ;
   - RDV reçu depuis l'invitation : ignorée, « a réservé » ; RDV actif : ignorée, « RDV en cours » ;
   - déjà relancé par cette automation, sans RDV reçu depuis : ignorée ;
   - agenda pas fiable (ci-dessous) : suspendue, avec la cause ;
   - sinon : la relance est publiée dans la file des automations, DANS la transaction qui écrit sa décision.
4. Juste avant le lancement, le job relit la fiche (une réservation faite depuis la décision la retient), et ne relance
   pas une relance déjà traitée. Le lancement passe par le chemin commun (`runAutomations`) : contact bloqué, condition,
   plafond par heure, fil tenu par un opérateur. Ce qu'il en sort s'écrit sur la ligne de la relance : partie, ou non
   partie.

## L'agenda est-il fiable ?

Relu JUSTE AVANT de relancer, une fois par passe et par espace, et seulement quand une relance attend. Tous les comptes
Calendly branchés dans l'espace doivent l'être (le contact peut réserver chez n'importe quel conseiller) :

- l'offre de l'espace ouvre Calendly (Pro et au-delà) ;
- au moins un compte est branché ; aucun jeton refusé ;
- l'abonnement est actif chez nous, et aucun rattrapage n'est en attente (des réservations d'une coupure restent à relire) ;
- **chez Calendly, lu à l'instant** : l'abonnement existe, il est actif, et `retry_started_at` est vide. Ce champ dit
  qu'une livraison a échoué et que Calendly la réessaie : une réservation peut être en route, la fiche n'est pas à jour ;
- une lecture qui échoue est un état inconnu.

Chaque cause a son motif : `hors_offre`, `aucun_compte`, `jeton_refuse`, `abonnement_inactif`, `rattrapage_en_cours`,
`livraisons_en_retard`, `calendly_injoignable`.

## Ce qui se voit

Une ligne par invitation décidée (`calendly_relances`) : l'automation, l'invitation, la fiche, l'heure de l'invitation,
l'échéance, l'état (`publiee`, `relancee`, `non_partie`, `ignoree`, `suspendue`, `abandonnee`), le motif et le nombre de
tentatives (une suspension au même motif ne se réécrit pas). Un état final ne bouge plus. `get_calendly_state` les résume
(sept jours, par état et par motif) et liste celles à regarder : suspendues, abandonnées, non parties, et publiées restées
sans issue depuis un quart d'heure (leur job a échoué). La console l'affichera dans la carte Calendly (lot suivant).

La table nomme une fiche : la purge RGPD l'efface avec les RDV, sa migration part SEULE, appliquée avant le code.

## Limites assumées

- Le périmètre de la décision 1 : une réservation hors de notre bouton ne retient pas la relance. Ni une réservation chez
  un conseiller ou sur un type de rendez-vous que les comptes branchés ne couvrent pas (un jeton de conseiller, portée
  `user`, ne voit pas ses collègues ; un round robin hors de l'organisation branchée) : elle n'arrive jamais, l'agenda
  paraît fiable, et la personne est relancée. Le CSM vérifie la couverture au branchement.
- Le job relit la fiche juste avant de lancer : une réservation qui arrive dans les secondes qui séparent cette relecture
  du départ ne retient plus la relance.
- « Relire l'historique » d'un compte partagé par plusieurs espaces suspend les relances de tous ces espaces le temps du
  rattrapage (quelques minutes).
- Un contact qu'une automation a relancé sans qu'il réserve n'est plus relancé par elle, même invité de nouveau des mois plus
  tard : une campagne qui veut relancer ses invités a son automation.
- Le plafond horaire de l'automation (celui de l'instance, 200 par défaut, sauf réglage propre) borne les relances comme
  tout déclenchement : après une campagne d'invitations plus large, les relances au-delà du plafond sont « non parties »,
  et leur ligne le dit. Ce plafond ne se règle aujourd'hui ni dans l'écran ni par Claude : une invitation de masse au-delà
  de 200 contacts par heure demande d'abord ce réglage (au backlog).
- La console montre et protège une automation de ce type (résumé lisible, réglage gardé à l'enregistrement) mais ne la
  crée pas encore : Claude la crée (`create_automation`), un admin l'allume au oui. Le formulaire de la console vient au
  lot suivant.
- La duplication d'un scénario vers un autre espace ne copie pas cette automation (elle vise un scénario de la source).

## Essai réel qui clôt le lot

Sur la SANDBOX, un compte Calendly gratuit branché (essai 344). D'ABORD l'automation de relance à 10 minutes, créée par
Claude et allumée au oui (une invitation antérieure à la création de l'automation n'est jamais relancée) ; PUIS le
scénario d'invitation (modèle avec le bouton Calendly) envoyé au +33633921577. Sans réserver : la relance arrive, la ligne
dit « relancée ». Une seconde invitation : « déjà relancé ». Une réservation, puis une troisième invitation et une seconde
réservation avant l'échéance : rien ne part, la ligne dit « a réservé ». Le jeton retiré (ou l'abonnement désactivé)
avant une échéance : la ligne dit « suspendue » avec la cause, puis la relance part une fois le compte rétabli. Vérifier
au passage que `retry_started_at` reste posé tant qu'une livraison attend son prochain essai.
