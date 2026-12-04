# CSM virtuel, lot 0 : mesurer le point de départ (l'onglet Activation de `/ops`)

Le lot 0 du programme « Agent d'accompagnement » (https://claude.ai/artifact/Q26dfeJZWWojMoubm4kHrg) : lire où les
espaces s'arrêtent aujourd'hui dans la mise en service, et combien d'essais Pro passent au payant, pour pouvoir dire
ensuite si le CSM fait mieux. C'est la première des « prochaines étapes » du cadrage
(https://claude.ai/artifact/DQeqdHF1c4UoibGJpYBfzv). Livrable : un tableau de bord d'activation. Fini quand : les étapes
d'activation sont mesurées sur les essais en cours.

Lancé le 2026-12-04 au soir à la demande de Julien (« avance sur un autre lot »), pendant que le lot 2 attend sa
relecture. Le lot ne dépend de rien et ne lit que la base.

## Les décisions prises en son absence (à revoir s'il le souhaite)

1. **Les étapes mesurées** (la question ouverte du lot 0) : celles que la base sait dater, dans l'ordre du parcours :
   l'inscription (la création de l'espace), le numéro relié (sa première ligne `phone_numbers`), l'agent IA actif, le
   premier scénario publié (hors scénario système du répondeur), la première automation allumée, la bulle posée, le
   premier modèle envoyé (un message sortant de type `template`, hors conversation d'essai) et la première conversation
   entrante (un message reçu, hors conversation d'essai). Le « premier modèle approuvé » de la question ne se lit pas en
   base (les modèles vivent chez Meta) : le premier modèle ENVOYÉ le remplace, et il dit plus (quelque chose part).
   Une étape sans date propre (l'agent activé, l'automation allumée) prend la création de l'objet : c'est une borne
   basse, dite à l'écran.
2. **La cohorte** : les espaces créés dans les 30, 90 (défaut) ou 365 derniers jours, 500 au plus, les plus récents
   d'abord.
3. **L'essai Pro**, lu sur `abonnements_offre` en `livemode` seulement : `en_cours` (fin d'essai à venir, abonnement
   vivant), `converti` (un abonnement de l'espace a payé : sa période payée, `periode_fin`, dépasse de plus d'un jour la
   fin de son essai ou sa création), `impaye` (essai passé, abonnement vivant sans rien avoir payé : sa première facture
   se joue encore), `perdu` (essai fini, ou résilié à une date passée, sans paiement), `paye_sans_essai` (un Pro payé dès
   le départ), `aucun` (jamais de Pro). Le taux de passage se calcule sur les essais tranchés : convertis sur convertis
   plus perdus. Corrigé par la relecture : le premier jet lisait « a payé » sur la date de FIN (fini plus d'un jour
   après l'essai), ce qui comptait converti un essai dont la première facture a échoué et que Stripe a fini des jours
   plus tard, après ses relances.
4. **Nos espaces** : une case « Masquer nos espaces », cochée par défaut, retire ceux dont un membre actif a une adresse
   `@messagingme.fr`, jugé en base (les adresses ne vont pas au navigateur). Les autres espaces d'essai restent
   visibles : aucun drapeau ne les distingue en base.
5. **Lecture seule** : aucune migration, aucun appel externe, une seule requête, sous un délai de 20 s posé en
   `set local` dans une transaction en lecture seule (un `set` de session resterait sur la connexion du pool).
6. **Hors du lot** : l'étape « premiers scénarios et automatismes » de `get_setup_state` (le cadrage la demande, mais
   elle change l'outil du CSM : elle ira avec le lot qui le touche) ; l'historique (l'onglet est un instantané, sans
   courbe).

## Ce qui est livré

- `web/lib/partage/activation.ts` : les étapes (`ETAPES_ACTIVATION`, leur ordre et leurs libellés), la ligne d'un espace
  (`LigneActivation`), l'état de l'essai (`etatDeLEssai`, fonction pure), le filtre de nos espaces (`estNotreEspace`)
  et l'entonnoir (`entonnoir`, les étapes atteintes sur un ensemble de lignes). Partagé : le serveur produit les lignes,
  la console calcule l'entonnoir sur les lignes qu'elle affiche.
- `src/ops/activation.pg.ts` : `PgActivationStore.lire(jours)`, la requête.
- `src/http/ops-activation.ts` : `GET /ops/activation?jours=30|90|365`, sous la garde d'exploitation ; un `jours`
  hors des trois valeurs est refusé en 400.
- `src/server.ts` (une entrée `opsActivation`, classe `session-ops`) et `src/index.ts` (le magasin) : câblage partagé,
  annoncé aux sessions voisines au push. `scripts/auto-attaque.mts` déclare la fausse autorité du module.
- `web/lib/api/compte.ts` (`getOpsActivation`), `web/components/OpsActivation.tsx`, et l'onglet « Activation » de
  `web/app/ops/page.tsx`. Une route absente (404) se dit en clair, comme l'onglet Crédits : la console part au push,
  l'API au déploiement.

## Tests

- `tests/ops-activation.test.ts` : l'état de l'essai dans ses six cas et à ses bornes, l'entonnoir, le filtre de nos
  espaces ; la route (sans session d'exploitation : refusée ; `jours` hors liste : 400 ; la forme rendue).
- `tests/integration/ops-activation.integration.test.ts` : sur Postgres, chaque étape posée une à une et lue à sa date,
  les conversations d'essai écartées, le scénario système du répondeur écarté, un abonnement de test (`livemode` faux)
  ignoré, la cohorte bornée par la date de création.
- `web/e2e/ops-activation.spec.ts` : l'onglet, l'entonnoir et une ligne sur une réponse simulée ; le 404 dit en clair.
- Avant le push : `npm test`, `npm run typecheck`, `npm run lint`, l'auto-attaque, et dans `web/` le lint et l'e2e.

## Déploiement

Aucune migration. L'API se déploie par `deploy-scaleway.yml` (`migration=aucune`) quand Julien peut l'approuver ; la
console part au push et dit « pas encore disponible » jusque-là.

## Méthode de livraison

En direct, par moi, avec une seule relecture indépendante en fin de lot : la production ne l'emprunte pas (une lecture
de `/ops`, réservée à l'exploitation), tout se défait par un commit, et les critères se vérifient par des tests (la
requête sur Postgres, l'écran en e2e). Le seul invariant porté est l'autorité de `/ops` (la garde nominative et la
classe du module), tenu par `tests/scope-tenant.test.ts` et l'auto-attaque.

L'essai réel qui clôt le lot, après le déploiement : une sonde en lecture seule en production (le vrai
`PgActivationStore`, dans `mba-worker`), comparée à des comptes faits à la main sur deux espaces connus ; puis Julien
ouvre `/ops?tab=activation` et y retrouve les essais en cours avec leurs étapes (essai 340 de `docs/prive/ESSAIS-REELS.md`).
