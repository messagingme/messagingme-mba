# Plan : la correction préparée par le CSM, sans personne (lot 6, livraison 6.2)

## Ce que la livraison fait

Pour un constat de `csm_suivis` à l'état `a_corriger` écrit après son déploiement, le CSM ouvre une séance de SUIVI, au
nom de l'administrateur qui avait cliqué la mise en ligne (`acceptee_par`), lui donne le défaut en message, et fait des
pas jusqu'à une proposition sur la page du oui, ou jusqu'à un arrêt. Le constat finit `corrige` (la proposition est
prête, son lien gardé) ou `sans_correction` (avec sa cause). Rien n'est mis en ligne sans le clic d'un administrateur.
Le plan du lot : `docs/superpowers/plans/2026-12-16-csm-lot6-suivi-apres-seance.md`.

## Les décisions

1. **Aucune lecture de tiers en suivi** (Julien, 2026-12-16). Le garde-fou contre un texte piégé reste entier : la
   politique de suivi refuse les lectures de tiers et les sorties. Un défaut qui demande un diagnostic chez un tiers
   (un connecteur en échec) finit souvent `sans_correction`, et sa cause le dit.
2. **Les refus d'avant l'appel passent avant l'accord** (accord de la session parité). Une seule fonction pure (nom au
   catalogue, exclusion, renvoi à `appeler_outil`, politique), appelée dans `executerLesAppels` AVANT `raisonDAccord`,
   et gardée dans `executerUnAppel` pour l'appel accordé. Elle corrige aussi la limite de la console, où une écriture
   hors politique attendait l'accord au lieu d'être refusée.
3. **Seules des écritures qui attendent le clic.** En suivi : les brouillons de scénario (`create_scenario`,
   `update_scenario` avec `brouillon: true`, l'argument vérifié par la politique) et `propose_go_live`. Un défaut qui
   demanderait une autre écriture finit `sans_correction`, cause « hors_portee ». Les outils de séance qui écrivent
   sont refusés en suivi.
4. **La séance de suivi vit hors de `csm_seances`** : un magasin en mémoire, le temps de la séance. L'index unique des
   séances ouvertes ne bouge pas, aucune donnée de contact n'entre en table, et une séance coupée par un déploiement
   rend son constat à `a_corriger` pour la passe suivante.
5. **Une minuterie de l'API**, sur le modèle des balayages de 60 secondes de `src/index.ts` (`travauxEnVol`, une passe
   à la fois par copie) : seule l'API a `gatewayAide` et le câblage du MCP. Le constat se réclame en base
   (`a_corriger` vers `en_correction` par une mise à jour conditionnelle), une séance à la fois par espace.
6. **Les bornes** : les 40 pas d'un message et le budget du CSM (l'enveloppe de l'espace, puis le crédit IA au prix
   client), plus une durée de séance propre au suivi (10 minutes). Avant de lancer : l'administrateur est encore actif,
   et l'offre ouvre les assistants.
7. **La consigne** : celle de la console, plus un premier message qui dit le suivi (personne ne répond, ne jamais
   poser de question, proposer puis s'arrêter), et le défaut tenu dans la borne d'un message.

## La migration

`csm_suivis` gagne `cause` (texte, liste fermée par un CHECK), `correction_id` (vers `mises_en_ligne`, `on delete set
null`) et `corrige_le`. Elle part en `migration=avant` : des colonnes vides que l'ancien code n'écrit pas. Le contrôle
de la 6.1 (`aControler`) ne prend plus une mise en ligne qui est elle-même une correction.

## Méthode de livraison

Implémenteur par lot et revue humaine du diff, car la livraison emprunte des chemins de production (une dépense de
crédit, une proposition préparée seule) et porte des invariants invisibles (l'ordre des gardes devant l'accord, une
correction par constat, l'index unique des séances ouvertes). Les critères se testent : fonctions pures, banc PGlite
pour la migration et les réclamations, mutations dans les deux sens. L'essai réel clôt la livraison.

## Tests

- L'ordre des gardes : un appel refusé par la politique ou l'exclusion ne passe jamais en `a_accorder`, en console
  comme en suivi ; les tests du lot 1 de la parité restent verts.
- La politique de suivi : lecture de tiers, sortie, écriture hors liste et scénario sans brouillon refusés.
- La séance : un défaut mène à `corrige` avec le lien de la proposition ; budget, durée, pas, panne du modèle et
  administrateur perdu mènent à `sans_correction` avec leur cause ; jamais deux corrections pour un constat.
- La migration et les requêtes au banc PGlite ; l'isolation par espace.

## Déploiement

Après la sonde du lendemain de la 6.1 (aucun faux défaut sur les mises en ligne réelles). La migration en
`migration=avant`, puis le code ; la session parité prévenue avant toute écriture dans `src/csm/console/`.

## Essai réel qui clôt la livraison

Sur la SANDBOX, une mise en ligne au défaut connu (un scénario dont le modèle n'existe plus chez Meta) : son constat
J+1 passe `a_corriger`, la séance de suivi dépose un brouillon corrigé et son bouton sur la page du oui, et Julien lit
la page avant de cliquer, ou non.
