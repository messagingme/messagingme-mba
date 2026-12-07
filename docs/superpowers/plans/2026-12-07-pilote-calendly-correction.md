# Plan : la correction du client au oui (pilote Calendly du CSM, lot B)

Brief : `docs/BRIEF-CLAUDE-CODE-CSM-INTEGRATEUR-2026-12-05.md`, chantier 2, étape 3 (« finalement, rappelle deux heures
avant »). Lot A (la relance) : `docs/superpowers/plans/2026-12-06-relance-calendly-sans-rdv.md`. Écrit la nuit du
2026-12-06 au 07, Julien ayant demandé d'avancer en autonomie ; aucune décision produit n'y est prise (voir « Hors du lot »).

## Ce qui existe

Le oui refuse déjà un clic sur un réglage changé depuis la préparation (l'empreinte, `modifiee`) : une automation
éteinte corrigée par `update_automation` rend caduc le bouton qui l'allumait.

## Ce que le lot ajoute

1. **Une correction rend caduque la proposition précédente sur la même automation.** Une automation ALLUMÉE se change au
   oui (`configuration_automation`) ; tant que rien n'est cliqué, son état ne bouge pas, et deux propositions (12 heures,
   puis la correction : 2 heures) restent cliquables toutes les deux : un admin qui clique la plus ancienne règle ce que
   le client a corrigé. Désormais, préparer une proposition qui règle une automation fait expirer aussitôt les propositions
   encore ouvertes de l'espace qui règlent la même automation. Leur page et le clic disent « remplacée par une demande plus
   récente » (état `remplacee`), et l'outil qui prépare dit lesquelles il a remplacées. Sans migration : une proposition
   remplacée est une proposition dont l'expiration est ramenée à sa création.
2. **Le oui d'une automation « avant ou après une date » dit les échéances qu'il déplace.** Quand le clic laissera une
   automation `avant_date` allumée (un allumage, ou un changement de délai, de sens ou de champ d'une automation allumée),
   la page compte, au moment de la préparation : les rappels à venir et le prochain (avec, pour un changement, son heure
   d'avant) ; ceux qui partiraient aussitôt le clic (leur nouvelle heure est passée depuis moins d'une heure) ; ceux qui ne
   partiront plus (leur nouvelle heure est passée au-delà, alors que l'ancienne était à venir) ; les contacts déjà rappelés
   pour la même date, qui ne le seront pas une seconde fois (le marqueur d'occurrence est la date). Rien n'est « préparé » :
   le balayage recalcule chaque minute depuis le réglage, et le compte ne fait pas partie de l'empreinte (il bouge avec
   l'heure).

## Hors du lot (décisions de Julien)

- L'état persistant du chantier du CSM (la dernière décision, les identifiants et résultats des opérations, la proposition
  en cours) : le plan du CSM le range au lot 4 (`noter_besoin`).
- Après « deux heures avant », un contact déjà rappelé à 24 h ne l'est pas à 2 h : c'est le comportement du moteur, que le
  lot montre sans le changer.

## Méthode de livraison

Implémenteur par lot, puis une relecture indépendante du diff : le lot touche le oui, chemin que la production emprunte
pour chaque mise en ligne, et un invariant invisible (l'empreinte ne doit pas contenir ce qui bouge avec l'heure). Les
critères se testent (magasin sur le banc PGlite, récapitulatif sur des faux) ; l'essai réel clôt le lot.

## Tests

- `tests/mise-en-ligne-remplacee.test.ts` : la proposition plus récente remplace l'ancienne de la même automation, pas
  celles d'une autre automation ni d'un autre espace, ni une acceptée ; le clic sur une remplacée est refusé (`remplacee`).
- `tests/integration/mises-en-ligne.integration.test.ts` (ou le fichier existant) : la requête de remplacement en base.
- `tests/automation-echeances.test.ts` : le compte pur (déplacés, aussitôt, perdus, déjà rappelés, prochain), et la page.
- Chaque garde vue rouge sans elle (mutations scriptées).

## Déploiement

Avec le lot A, après lui : aucune migration. La console (l'état « remplacée » sur la page du oui) part avec le code.

## Essai réel qui clôt le lot

Sur la SANDBOX : une automation « 24 h avant » allumée, Claude prépare « 12 h avant » puis « 2 h avant » ; le premier
bouton dit « remplacée », le second montre les rappels déplacés ; Julien clique le second.
