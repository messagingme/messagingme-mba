# Import de l'historique WhatsApp, lot 2 : qu'il marche, et en Free aussi

**But :** un client qui garde son application répond Oui à « Reprendre vos conversations récentes ? », et les retrouve, dans
toutes les offres. Décision de Julien du 2026-12-24 : la Free y a droit, « comme ça les gens arrivent plus vite à 100 ».

**Spec :** `docs/superpowers/specs/2026-12-22-import-historique-whatsapp-design.md`, amendée le même jour.

## Méthode de livraison

**Implémenteur par lot + revue humaine du DIFF** : écrit en direct dans cette session, puis UNE relecture indépendante du
diff serveur avant le déploiement. Pourquoi : la connexion d'un numéro et l'effacement de fiches sont des chemins de
production, et le second ne se rattrape pas. **L'essai réel qui clôt la feature** : un numéro WhatsApp Business avec un vrai
passé, relié en répondant Oui, partage accepté sur le téléphone (essai 405).

## Ce qui change par rapport à la spec

- **La Free importe**, jusqu'à 80 fiches (la règle des 80 % reste : 20 places pour les nouveaux clients).
- **Plus de liste d'espaces** : c'est la réponse du client qui ouvre l'import. `HISTORIQUE_WHATSAPP=ferme` le coupe pour tous.
- **La Free n'a pas d'Inbox** : les messages repris se lisent aussi par Claude (`get_messages`) et par l'API
  (`GET /v1/conversations/{id}/messages`), marqués `imported`. Toujours invisibles à l'agent IA, à l'analyse, aux
  statistiques, aux automations et à HubSpot.
- **Retour en Free** : l'effacement des fiches reprises et muettes, décidé le 2026-12-22, ne part PAS dans ce lot. Il est
  irréversible, et la décision du 2026-12-24 (arriver plus vite à la limite) le remet en question : Julien tranche. Un essai
  Solo dure sept jours, donc aucun espace qui importe n'est concerné avant.

## Tâches

1. **Les cinq points bloquants** (`src/historique-whatsapp/store.pg.ts`, `contact-store.pg.ts`, `envois.ts`, `recap.pg.ts`) :
   une personne effacée ne revient pas, avant comme pendant l'écriture ; une fiche née pendant l'écriture n'est pas touchée ;
   un numéro déconnecté arrête l'écriture sans succès annoncé ; « Effacer le contenu » marche sur un fil repris ; le
   récapitulatif du jour ne compte pas les fils repris comme nouveaux. Et la fin de l'import : 100 % ne vaut fin que sur la
   dernière phase de Meta, sinon deux heures de silence.
2. **La réponse du client** : `/complete` et l'état signé de la redirection portent `historique` ; sans Oui, rien n'est noté.
   La configuration de la fenêtre dit s'il y a une question à poser, combien de conversations et combien de jours.
3. **Lire les messages repris** : l'Inbox (`repris`, à la première lecture du fil), Claude et l'API (même pagination).
4. **L'état** : `historiqueWhatsapp` de l'état du compte, une ligne sur l'Accueil et « Connecter WhatsApp », et pour Claude.
5. **La console**, poussée APRÈS le déploiement de l'API : la question, la carte d'état, la séparation dans l'Inbox.

## Déploiement

Aucune migration. L'API et le worker d'abord ; la console tolère une API sans ces champs (elle ne pose alors pas la question),
et l'API tolère l'ancienne console (sans réponse, rien n'est importé). Les textes publics (aide, vitrine) disent encore « ne
reprend pas vos anciennes conversations » : ils changent après l'essai réel, un test les tient.
