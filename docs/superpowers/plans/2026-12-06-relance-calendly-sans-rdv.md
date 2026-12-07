# Plan : relance des invités qui n'ont pas réservé (pilote Calendly du CSM, lot A)

Spec : `docs/superpowers/specs/2026-12-06-relance-calendly-sans-rdv-design.md`. Brief :
`docs/BRIEF-CLAUDE-CODE-CSM-INTEGRATEUR-2026-12-05.md`, chantier 2, étape 2.

## Méthode de livraison

Implémenteur par lot, puis une relecture indépendante du diff entier (un seul relecteur), puis l'essai réel : le lot
ajoute un chemin que la production emprunte (un envoi de modèle facturé, déclenché par le temps) et porte des invariants
invisibles (une relance par invitation, un état final qui ne bouge plus, la fiabilité de l'agenda relue avant d'envoyer).
Les critères se testent (balayage pur, magasin sur le banc PGlite), mais l'envoi réel et la lecture de l'abonnement chez
Calendly demandent l'essai.

## Tâches

1. **Migration `calendly_relances`** (bloquante : la purge la nomme). Clé `(automation_id, invitation_id)` ; tenant,
   fiche (nullable), heure de l'invitation, échéance, état, motif, tentatives, décision. Index des suspendues par
   automation, et par fiche pour la purge. Poussée SEULE, appliquée (`migration=avant`) avant que le code arrive sur
   `main`.
2. **Le déclencheur** : `calendly_sans_rdv` dans `AUTOMATION_TRIGGER_KINDS` et `FENETRE_AU_DEPART` (fermée) ; l'événement
   `{ kind: 'calendly_sans_rdv', waId, automationId, invitationId }` (`match.ts`, `event-job.ts`, `kindsFor`) ; le
   lanceur le traite comme un rappel de date (pas d'anti-rebond, claim par l'invitation).
3. **La décision pure** (`src/calendly/relance.ts`) : configuration (`coerceConfigRelance`), candidats, motifs, ordre des
   règles, fiabilité de l'agenda à partir de ce qui a été lu.
4. **Le magasin** (`src/calendly/relances.pg.ts`) : invitations à l'échéance (mesures `sent` du bloc, bornées par la
   création de l'automation), relances suspendues, RDV depuis l'invitation, dernière relance du contact, écriture d'une
   décision (un état final ne bouge plus), issue du lancement, résumé pour l'outil d'état. Chaque requête filtre
   `tenant_id`.
5. **Le balayage** (`runRelanceSweep`) et son câblage dans `src/worker.ts` (même tâche périodique que le balayage des
   dates), plus l'issue du lancement écrite après `runAutomations` dans le job `automation-event`.
6. **La validation** (`src/http/automations.ts`) : la forme, puis les références (scénario d'invitation de l'espace,
   bloc présent, scénario de relance différent, Calendly branché). Les mêmes contrôles servent le oui
   (`jugerModificationAutomation`).
7. **Claude** : `create_automation` et `update_automation` (clés de la configuration, description), le récapitulatif du
   oui (`declencheurEnMots`), `get_calendly_state` (le résumé des relances et la mention du déclencheur).
8. **La console** : le résumé lisible dans la liste des automations ; l'édition GARDE le réglage (le formulaire ne le
   connaît pas encore et l'écraserait par `{}`) ; pas d'option de création.
9. **Le reste** : la purge RGPD (`purgeMany`), la duplication (ne suit pas : `lie_a_la_source`), le manuel
   (`documentation.md`), `features.md` (avec l'empreinte de la fiche d'aide si sa section la porte), le journal, `wip.md`,
   `todo.md`.

## Tests

- `tests/calendly-relance.test.ts` : la décision pure et le balayage sur un faux magasin (chaque motif, la grâce de
  2 minutes, « trop tard », la borne de création, la reprise d'une suspendue, l'abandon à 24 h, une relance par contact
  dans le délai, le plafond de 500, la fiabilité lue une fois par espace).
- `tests/integration/calendly-relances.integration.test.ts` : les vraies requêtes (candidats depuis les mesures du bloc,
  une décision finale qui ne bouge plus, la réservation depuis l'invitation, la purge), jouées sur le banc PGlite.
- Les tests existants qui tiennent les listes (fenêtre au départ, parité des déclencheurs, clés MCP, duplication,
  récapitulatif du oui) étendus au nouveau type.
- Chaque garde vue rouge sans elle, avec son symptôme, par mutations scriptées (md5 avant et après).

## Déploiement

1. Pousser la migration seule ; `deploy-scaleway.yml` avec `migration=avant` ; relire la table en base.
2. Pousser le code (la console comprise : elle n'appelle aucune route neuve) ; déployer sans migration ; relire workers
   et `/health`.
3. Le plugin n'est pas republié pour ce lot (ses outils ne changent pas de nom ; la description suit le serveur).

## Essai réel qui clôt le lot

Celui de la spec, sur la SANDBOX, après l'essai 344 (le compte Calendly gratuit branché).
