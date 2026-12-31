---
description: Le bloc Condition d'un scénario WhatsApp : les conditions, leurs types, les familles et leurs sorties, et les pièges des valeurs vides.
ecran: workflows
source_section: Automatisations (menu « Scénario », ex-« Flow »)
source_empreinte: a8df17
publique: oui
rubrique: construire-un-scenario
rang: 7
---
# Le bloc Condition

Aiguille le contact selon son état : ses étiquettes, ses champs, son consentement, le jour ou l'heure.

**1. Ajouter une condition.** Cliquez sur le bloc, puis « Ajouter une condition » et choisissez son type : champ,
dernière analyse (quand elle est proposée), étiquette, jour, heures d'ouverture, heure, coordonnées ou consentement.

- Un champ texte ou nombre, ou une langue, laissé vide ne retient rien : la condition est toujours vraie. Une
  étiquette, des jours ou des pays laissés vides ne retiennent personne : elle est toujours fausse.
- « est exactement » respecte les majuscules, « contient » non. Une étiquette se compare lettre pour lettre,
  majuscules comprises.
- Un champ nombre vide n'est jamais comparé : ni plus grand, ni plus petit, ni égal.
- Jour, heure et heures d'ouverture suivent le fuseau de votre espace.

**2. Combiner plusieurs conditions.** Dès deux conditions, choisissez : « toutes les conditions sont vraies » ou « au
moins une condition est vraie ».

**3. Lire les champs Système.** Dans la liste des champs, sous « Système » : le dernier message reçu, la langue détectée,
le pays de l'indicatif et le statut de la conversation.

- Le pays vient du numéro du contact : sans numéro, aucun pays ne le retient. Les départements d'outre-mer ont leur
  propre indicatif, à cocher en plus de la France.
- Une langue jamais détectée compte comme vide.
- « Dernier message reçu » est la date de son dernier message, réactions exclues.
- « Statut de la conversation » compare avec les dossiers de l'Inbox : À traiter, En attente, Traité, Urgent, Signalé,
  Archivé. Une conversation peut en porter plusieurs : « est » veut dire qu'elle porte ce statut.

**4. Ajouter des familles.** « Ajouter une famille » crée une autre branche, avec son nom et ses conditions.

- 10 familles au plus.
- Le contact suit la première famille vraie, de haut en bas ; si aucune ne l'est, il part sur « Sinon ».
- « Monter » et « Descendre » changent l'ordre sans décrocher les flèches. Retirer une famille retire sa flèche.

**5. Relier chaque sortie.** Une sortie par famille, à son nom, puis « Sinon ».

- Une sortie reliée à rien arrête le parcours, sans aucun avertissement.
- Un contact dont la fiche ne peut pas être lue part sur « Sinon ».

## Le statut de la conversation : ce qu'il sait faire

**Écarter d'une campagne les conversations en cours.** C'est l'usage principal : une campagne à scénario commence par une
condition « Statut de la conversation n'est pas En attente », et « n'est pas À traiter ». Les contacts avec qui votre équipe
est en train d'échanger ne reçoivent rien.

**Quand il est lu.** Au démarrage d'un scénario lancé par une campagne, depuis l'Inbox ou par un lien : le statut que la
conversation avait juste avant le lancement. Après une attente ou une réponse du client : celui du moment.

**Ce qu'il ne sait pas faire.**
- « En attente » et « À traiter » ne servent qu'au démarrage d'un scénario lancé exprès (campagne, Inbox, lien). Une
  automation, ou un parcours de votre boutique ou de HubSpot, n'agit pas sur une conversation que votre équipe tient : il
  s'arrête avant de lire la condition. Le critère ne permet donc pas de relancer tout seul un client « En attente ».
- Dans un scénario qu'un message du client démarre, « Traité » et « En attente » sont déjà effacés par ce message, et une
  conversation archivée est déjà sortie des archives.
- « Traité », « Urgent », « Signalé » et « Archivé » se lisent dans tous les scénarios.

**Bon à savoir.** Une campagne à scénario reprend la conversation de chaque destinataire avant d'appliquer la condition. Une
conversation « En attente » que la condition écarte ne reçoit rien, mais elle perd son statut. Un contact sans conversation
ne porte aucun statut : « est » est toujours faux pour lui, « n'est pas » toujours vrai.
