# Le numéro d'effacement et le certificat d'effacement (2026-12-09)

Décision de Julien du 2026-12-09 : pouvoir démontrer à une personne, sur demande, que sa fiche a été effacée, quand, et par
quelle opération. Aujourd'hui trois traces existent sans lien entre elles : la ligne du journal (« N contacts effacés »,
des identifiants internes), l'empreinte du numéro dans `numeros_effaces` (avec sa date), et l'absence des données.

## Ce que le lot livre

1. **Un numéro d'effacement par purge.** `purgerDans` tire un identifiant (UUID) par transaction, l'écrit à côté de
   l'empreinte de chaque numéro effacé (`numeros_effaces.lot`, migration 0355) et le rend dans `BilanPurge`.
2. **Chaque chemin de purge l'inscrit dans sa ligne du journal d'audit**, sous la clé `effacement` (la clé `lot` porte
   déjà un nombre de fiches) : la purge du mini-CRM, l'API publique, la mise en ligne, le remplacement des plus anciens,
   les contacts sans message. Les deux chemins qui n'écrivaient AUCUNE ligne en écrivent une : la demande d'effacement
   transmise par Shopify et le ménage des fiches Shopify sans WhatsApp (131026).
3. **Le certificat** : `GET /tenants/:tenantId/contacts/effacement?numero=` (administrateur ou manager, comme le
   journal), qui rend pour un numéro : effacé ou non, la date, le numéro d'effacement, la ligne du journal qui le porte,
   la recherche du numéro dans les tables que la purge vide (toutes à zéro), le STOP gardé par la liste de refus, et la
   date de sortie des sauvegardes (effacement + 7 jours).
4. **L'écran** : un bloc « Vérifier un effacement » dans Sécurité > Audit trails.

Hors lot (backlog) : l'outil Claude du certificat, un horodatage par un tiers (RFC 3161).

## Interfaces

- `BilanPurge.effacement: string` ; `InactifsPurges.effacement` ; `RemplacementFait.effacement`.
- `PgContactStore.certificatEffacement(tenantId, numero)`.
- Le journal : `detail.effacement` sur `contact.purged`, `contacts.remplaces`, `contacts.inactifs_effaces`.

## Tests

- Intégration : une purge écrit le même numéro dans `numeros_effaces` et le rend ; le certificat relie le numéro à la
  ligne du journal et ne trouve le numéro dans aucune table.
- Unitaires : chaque chemin de purge inscrit `effacement` (inventaire des appelants de `purgeMany`, `purgerDans`) ; la
  route refuse un agent et un numéro illisible.

## Déploiement

La migration 0355 est BLOQUANTE (la purge l'écrit dans sa transaction) : poussée seule, appliquée en `migration=avant`
avant que le code n'arrive sur `main`. Le code part ensuite en `migration=aucune`, l'API avant la console (l'écran
appelle une route neuve).

## Méthode de livraison

Implémenteur (moi) puis une relecture indépendante du diff, parce que le lot touche la purge RGPD, un chemin que la
production emprunte, irréversible, avec un invariant invisible (tout chemin de purge doit signer sa ligne du journal).
L'essai réel qui clôt le lot : dans un espace de test en production, effacer un contact au numéro connu, puis demander son
certificat dans la console et vérifier que la ligne du journal porte le même numéro d'effacement.
