# Plan : le oui d'une relance Calendly dit ce qu'il fait aux invitations en attente (pilote Calendly du CSM, lot C)

Brief : `docs/BRIEF-CLAUDE-CODE-CSM-INTEGRATEUR-2026-12-05.md`, chantier 2, étape 3 (« après activation, montre quelles
échéances seront déplacées »). Le lot B l'a fait pour le rappel « avant ou après une date » ; son cadrage prévoyait la
même page pour la relance des invités sans RDV (lot A). Écrit la nuit du 2026-12-07, empilé sur A et B (pas encore
poussés) ; aucune décision produit n'y est prise.

## Ce que le lot ajoute

1. **La page du oui d'une relance Calendly dit ce que le clic fait aux invitations en attente.** Quand le clic laisse une
   automation `calendly_sans_rdv` allumée (un allumage, un changement de délai, de scénario ou de bloc d'invitation), la
   page compte, à la préparation et sous l'heure de la préparation, les INVITATIONS en attente (le balayage écarte encore,
   à l'échéance, qui a réservé, répondu STOP, été bloqué ou déjà été relancé, et la page le dit) : celles dont la relance
   est à venir et la prochaine (avec son heure d'avant quand le délai change une relance encore due), celles dont
   l'échéance est tout juste passée (la rafale du clic, et ce que le plafond horaire de l'automation en laissera), celles
   qui n'auront pas de relance (nouvelle échéance passée au-delà de la tolérance, alors que l'ancienne était encore due).
   Quitter la relance (autre déclencheur, autre bloc d'invitation) dit combien d'invitations de l'ancienne règle n'auront
   plus de relance. Comme pour les dates : hors de l'empreinte (le compte bouge avec l'heure), et une lecture qui échoue
   le dit sans bloquer. 🔴 Compté EN BASE, sans plafond (relecture : une lecture bornée taisait la rafale du clic).
2. **Un scénario d'invitation ne se supprime plus en silence sous une relance.** Une automation de relance qui relance
   les invités d'un scénario le retient comme une automation qui le lance (`UTILISATIONS`) : sa suppression est refusée en
   la nommant, et `get_scenario` la liste (`used_by`). Jaune de la relecture du lot A.

## Hors du lot

- Retirer le bloc d'invitation en publiant une nouvelle version éteint encore la relance sans un mot (au backlog).
- Les relances suspendues gardent l'échéance écrite à leur suspension : la page ne les compte pas.

## Méthode de livraison

Implémenteur par lot, puis une relecture indépendante du diff : le lot touche la page du oui (chemin de chaque mise en
ligne) et la requête qui retient ou laisse partir un scénario. Les critères se testent (compte pur, page sur des faux,
lecture des invitations et refus de suppression sur le banc PGlite) ; l'essai réel clôt le lot.

## Tests

- `tests/calendly-echeances-relance.test.ts` : le compte pur (à venir, déplacées, aussitôt, perdues, allumage), les
  lignes (en-tête, plafond, quittée), puis la page du oui d'une relance qu'on corrige, qu'on allume, qu'on quitte.
- `tests/integration/calendly-relances.integration.test.ts` : le compte en base contre son modèle en mémoire (parité sur
  quatre règles, bornes écrites en clair), et rien hors du bloc, de l'espace, de la création, ni décidé par elle.
- `tests/integration/scenarios-api.integration.test.ts` : la relance qui retient son scénario d'invitation.
- Chaque garde vue rouge sans elle (mutations scriptées).

## Déploiement

Après A et B, sans migration. La console ne change pas. La fiche des automations change : `aide:charger` en
production après le déploiement (le déroulé du matin le fait déjà pour le lot A).

## Essai réel qui clôt le lot

Sur la SANDBOX, après l'essai du lot A : la relance réglée à 1 heure, une invitation envoyée ; avant l'heure (une
invitation relancée n'est plus en attente), Claude prépare « 2 heures » ; la page dit l'invitation dont la relance change
d'heure et sa nouvelle heure ; supprimer le scénario d'invitation est refusé et nomme la relance.
