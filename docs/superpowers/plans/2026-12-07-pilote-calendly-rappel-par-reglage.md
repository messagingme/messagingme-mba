# Plan : un rappel par date ET par réglage (pilote Calendly du CSM, lot D)

Brief : `docs/BRIEF-CLAUDE-CODE-CSM-INTEGRATEUR-2026-12-05.md`, chantier 2, étape 3 (« finalement, rappelle deux heures
avant »). Décision de Julien du 2026-12-07 (la décision 5 du lot B) : après « deux heures avant », un contact déjà rappelé
à 24 h reçoit AUSSI le rappel de 2 h. Le moteur compte un rappel par réglage, et plus par date seule. Empilé sur A, B et C.

## Ce qui existe

Le marqueur d'occurrence d'une automation « avant ou après une date » est la DATE (`automation_fires.fired_for`) : un
contact déjà rappelé pour une date ne l'est jamais une seconde fois, quel que soit le réglage. Le balayage (`estDu`) et le
claim du runner (`markFired`) le lisent ; la page du oui du lot B le dit (« déjà rappelés, pas une seconde fois »).

## Ce que le lot change

1. **Le marqueur porte le réglage.** Il s'écrit `<date>|<sens>:<délai en minutes>:<champ>` (24 heures et 1 jour sont le
   même réglage). Tant que le réglage ne change pas, une date ne rappelle qu'une fois ; un autre délai, sens ou champ (même
   un retour à un réglage précédent : le marqueur ne garde que le dernier) rappelle de nouveau, à sa
   nouvelle heure, ceux qui l'ont déjà été pour leur date.
2. **Aucune migration, et aucun rappel déjà parti ne repart au déploiement.** Un marqueur d'avant le lot ne porte que la
   date : il vaut pour le réglage en cours, au balayage comme au claim (une échéance publiée par l'ancien balayage et
   consommée par le nouveau runner ne passe pas le claim). Prix accepté : un contact rappelé AVANT le déploiement n'est pas
   rappelé une seconde fois si le réglage change ensuite ; le cas s'éteint avec les dates en cours.
3. **La page du oui d'une automation de date dit les seconds rappels.** Les contacts déjà rappelés pour leur date sous un
   autre réglage, dont la nouvelle heure est à venir ou tout juste passée, sont comptés dans les rappels à venir (ou qui
   partiraient aussitôt le clic), et une ligne les nomme : ils le seront de nouveau. Un contact déjà rappelé sous le
   même réglage (ou avant le lot) reste « déjà rappelé ». Un second rappel n'est ni « déplacé » ni « perdu ».
4. **Les phrases.** Le récapitulatif d'une automation de date (« une fois par date enregistrée ») dit « et par réglage » ;
   le manuel, les fonctionnalités, la fiche des automations et la description des outils de Claude suivent.
5. **La reprise après une coupure (décision 4 de Julien, le même jour).** Le CSM retrouve où il en était en relisant
   l'espace, sans table d'état : sa méthode (`src/csm/methode.ts`) lui dit de relire ce qui existe (`list_scenarios`,
   `list_automations`, `get_calendly_state`) et l'état d'un bouton déjà montré (`get_go_live`) avant de rejouer quoi que
   ce soit, et qu'un nouveau réglage d'automation remplace le bouton encore ouvert (lot B). La fiche de besoin en base
   (`noter_besoin`) reste au lot 4 du plan du CSM.

## Hors du lot

- Les rappels de rendez-vous HubSpot gardent un rappel par date : leur circuit a sa clé d'idempotence par date (l'origine
  de l'envoi), qu'il faudrait changer avec eux. L'appel du balayage le dit (`reglage: null`).

## Méthode de livraison

Implémenteur par lot, puis une relecture indépendante du diff : le lot touche le balayage des échéances et le claim qui
empêche deux rappels facturés (chemin chaud du worker), avec un invariant invisible (un marqueur d'avant le lot doit valoir
pour le réglage en cours, aux deux endroits). Les critères se testent (décision pure, page sur des faux, claim sur le banc
PGlite) ; l'essai réel clôt le lot.

## Tests

- `tests/automation-avant-date.test.ts` : le marqueur, même réglage (pas de second rappel), autre délai, autre sens, autre
  champ (second rappel), 24 heures égal à 1 jour, marqueur d'avant le lot, HubSpot par date.
- `tests/automation-runner.test.ts` : le marqueur écrit par le runner porte le réglage de l'automation.
- `tests/automation-echeances.test.ts` : les seconds rappels comptés et nommés, ni déplacés ni perdus ; un marqueur du
  même réglage ou d'avant le lot reste « déjà rappelé ».
- `tests/integration/automation-rappel-reglage.integration.test.ts` : le claim en base (même réglage refusé, autre
  réglage accepté, ancien marqueur de la même date refusé, autre date acceptée, tir sans marqueur accepté).
- `tests/csm-methode.test.ts` : la partie « Lire l'espace » de la méthode porte la reprise et ses outils.
- Chaque garde vue rouge sans elle (mutations scriptées).

## Déploiement

Après A, B et C, sans migration, workers et API ensemble (le workflow habituel). La fiche des automations change : le
déploiement recharge l'aide lui-même.

## Essai réel qui clôt le lot

Sur la SANDBOX : un rappel « 24 h avant » d'une date de fiche, allumé, et un contact d'essai (+33633921577) dont la date
tombe dans un peu plus de 24 h ; le rappel arrive. Claude prépare « 2 h avant » : la page dit qu'un contact déjà rappelé
le sera une seconde fois ; Julien clique ; le second rappel arrive deux heures avant la date. Remettre : l'automation
éteinte.
