# CSM virtuel : le lot « parité du lot 1 » (2026-12-06)

La note du 2026-12-05 (brief de Julien, hors dépôt) relève six gestes que la console sait faire et que Claude ne sait pas
reproduire, audités sur `69a7d0f76`. Ils sont revérifiés sur `3e0e44a22` le 2026-12-06 : les six existent toujours, et
un septième s'y ajoute, venu des essais réels 346 à 348. L'ordre est celui dit à Julien le 2026-12-05 : ce lot, puis la
suite du lot 2 (validé par Julien le 2026-12-06), puis le pilote Calendly. Aucun de ces écarts ne bloque le pilote.

## Méthode de livraison

**Implémenteur + revue du diff**, en trois livraisons, parce que chacune touche un chemin que la production emprunte :
l'audience d'une campagne (P1), une publication chez Meta au oui (P2), le consentement et l'adresse où partent des
identifiants (P3). Je code moi-même, un relecteur indépendant relit chaque livraison en fin de livraison (un rouge = ce
qui casse la production), et chaque test de non-régression est vu rouge sans son correctif. Les critères sont testables,
mais trois points portent des invariants invisibles (l'ouverture figée des campagnes, le cache des jetons OAuth, la
liste de refus), d'où la revue plutôt que feature-loop.

Chaque livraison se clôt par un **essai réel** sur la SANDBOX (jamais Groupama PJ), décrit plus bas, joué par Claude
relié par `/mcp`, avec les clics de Julien là où un oui est en jeu.

## Livraison P1 : les campagnes (points 1 et 2)

**Point 1, des fiches décochées dans une audience filtrée.** La console envoie `{ filters, excludeIds }` ; la cible de
Claude (`lireCibleMcp`, `src/mcp/cible.ts`) n'a pas d'exclusion fiche par fiche, et une liste explicite plafonne à 500.
- `exclude_contact_ids` : des identifiants de fiches, dédoublonnés, au plus `MAX_EXCLUSIONS_CIBLE` (annoncé dans le
  schéma), refusé au-delà (jamais tronqué), chaque valeur un uuid. Il accompagne des critères ou un segment enregistré,
  jamais une liste d'identifiants (il suffit de les retirer de la liste) ; une exclusion seule reste refusée.
- La cible étant partagée, l'argument vaut pour tous ses outils (`prepare_campaign`, `find_contacts`, `tag_contacts`,
  `set_contact_field`, la suppression), sauf l'enregistrement d'un segment, qui ne garde que des critères : refusé là.
- `preparerCampagne` refuse un `excludeIds` qui n'est pas un uuid (aujourd'hui une erreur 500 au cast).
- Tests : une audience filtrée de plus de 500 fiches moins des exclusions donne UNE campagne ; la préparation, la page
  du oui et l'envoi après le clic visent les mêmes destinataires (intégration, banc PGlite) ; la table de parité
  `tests/parite/champs.ts` (`CIBLE_A_PART`) passe de « la sélection de l'écran qu'un outil n'a pas » à l'argument.

**Point 2, retrouver un échec au-delà des 100 premiers.** `get_campaign` ne rend que 100 échecs, `list_campaigns` 200
campagnes, sans pagination ; `retry_campaign_recipient` sait renvoyer n'importe quel destinataire.
- `list_campaign_failures` : les destinataires en échec d'une campagne (envoi ou remise), par pages de 500 au plus,
  avec un curseur sur l'identifiant, chacun avec son code, s'il est renvoyable et pourquoi (les quatre conditions de la
  console, `RETRYABLE_TEMPLATE_VAR_CODES` pour seule source).
- `list_campaigns` prend `offset` ; le plafond 200, écrit trois fois, devient une seule constante.
- Tests : le 150e échec d'une campagne se trouve par la pagination, puis se renvoie au oui ; les pages ne se recouvrent
  pas et ne sautent personne.

**Essai réel P1** : sur la SANDBOX, une audience filtrée (une étiquette posée sur quelques fiches de test) moins une
fiche, préparée par Claude ; la page du oui annonce le bon nombre, Julien ne clique PAS (rien ne part) ; puis la
lecture paginée des échecs d'une ancienne campagne de la SANDBOX, comparée à la fiche de la console.

### Ce que la relecture de P1 a changé (aucun rouge)

- L'exclusion n'est annoncée que par les outils qui AGISSENT sur leur cible (`prepare_campaign`, `tag_contacts`,
  `set_contact_field`, `set_contacts_consent`) : `find_contacts` compte par les filtres seuls (son total mentirait), et
  le dit quand on lui donne la clé ; un segment enregistré ne garde que des critères ; la suppression a sa propre cible.
- Un identifiant en majuscules désigne la même fiche (la base les rend en minuscules). Une fiche décochée de l'espace
  mais hors de la cible n'est pas refusée (elle peut en sortir entre la recherche et la préparation) : `prepare_campaign`
  dit combien la cible en a perdu, et lesquelles n'y étaient pas.
- `list_campaign_failures` rend 200 échecs par page au plus (une page de 500 dépasserait ce que Claude Code affiche d'un
  outil), lit la population de l'échec de partout (`RECIPIENT_FAILED_SQL`), et dit qu'une campagne qui envoie encore
  peut faire sauter un échec survenu pendant la lecture. `renvoyable` reste un booléen, la règle du serveur.
- Le décalage de `list_campaigns` est une constante que lit le test des bornes (esbuild écrit 100000 en 1e5). Les
  « 200 » écrits en clair restent : le même test les compare au schéma.
- Au backlog : la console rend une 500 sur un `excludeIds` qui n'est pas un uuid (Claude ne l'atteint pas), et la
  liste des campagnes, triée par date de création, décale ses pages quand une campagne arrive.

## Livraison P2 : les scénarios et les formulaires (points 4, 5 et 7)

**Point 4, renommer un scénario publié de la console.** La console renomme d'un `PATCH` ; Claude est refusé (scénario
de la console, ou brouillon d'un scénario en ligne). `rename_scenario` renomme tout scénario sur-le-champ, comme la
console, avec la règle d'unicité des écritures de l'API (sous le verrou) et 120 caractères au plus ; il dit qu'une
application qui l'envoie PAR SON NOM (`/v1/sends`) doit passer au nouveau nom ou à son code `scn_`.
- Tests : identifiant, code et graphe inchangés ; un doublon refusé ; l'ancien nom rend 404 à `/v1/sends`.

**Point 5, publier au oui un formulaire écrit en JSON.** La page du oui refuse un formulaire sans écrans locaux : son
contenu ne vit que chez Meta. Elle le relit chez Meta (`flowJson`), montre ses écrans, ce qu'il renvoie
(`sortiesDuFlowJson`), s'il appelle un serveur, et les champs que ses réponses écrivent ; elle en garde l'empreinte.
Au clic, le JSON relu chez Meta doit avoir la même empreinte, sinon le clic refuse ; puis la publication, sans réécrire
le brouillon. `flow_json` annonce sa longueur maximale, dérivée du plafond d'un appel MCP (la console accepte 4 Mo).
- Tests : la page d'un formulaire JSON, le refus d'un JSON changé chez Meta entre la page et le clic, la publication.

**Point 7, « Envoyer au MBA » seul.** La recette refuse un scénario qui ne fait rien partir (`ouvertureApi`), alors que
la console publie un scénario de passage de main lancé par un mot-clé. Seule la garde d'écriture change : un scénario
dont rien ne part mais qui mène à « Envoyer au MBA » ou à l'équipe (`vers_mba`, `inbox`) s'écrit, avec `ouverture`
nulle. 🔴 Le parcours partagé de l'ouverture (`scannerOuverture`) ne change PAS : il reclasserait des scénarios déjà
figés dans des campagnes en cours (`ouverture_figee`, migration 0339), dont chaque contact suivant serait refusé.
- Tests : `{ "vers_mba": {} }` et `{ "humain": {} }` seuls s'écrivent ; un scénario d'étiquettes seul reste refusé ;
  un envoi (`/v1/sends`, `send_scenario_to_contact`) le refuse toujours ; aucune ouverture de console ne bouge.

**Essai réel P2** : renommer un scénario d'essai fait dans la console, puis le remettre ; un formulaire JSON d'essai
créé par Claude, publié au clic de Julien après lecture de la page, puis supprimé ; un scénario « Envoyer au MBA »
seul, écrit puis supprimé.

### Ce que la relecture de P2 a changé (aucun rouge)

- Une attente avant le passage de main reste refusée, comme une attente avant un envoi : la description ne promet plus
  le contraire, et un test le fige. La console, elle, l'accepte : l'écart va au backlog.
- La doc publique de `/v1/scenarios` prend pour exemple de `unsendable_target` une attente avant tout envoi, et dit
  qu'un passage de main s'écrit avec une ouverture nulle, que `/v1/sends` refuse.
- La page d'un formulaire JSON lit le JSON une seule fois chez Meta (écrans et sorties d'une même version), lit chaque
  écran sans le supposer bien formé, refuse un JSON qui porte la clé interne `_ref` (c'est elle qui décide où vont les
  réponses), et dit « en voici le résumé » au lieu de prétendre tout montrer. Un texte changé seul chez Meta entre la
  page et le clic est refusé, et un test le fige.
- Meta muet au clic : « rien n'est parti, et ce bouton reste valable », recliquer suffit ; la même panne pendant la
  publication laisse le oui reprenable.
- `rename_scenario` : un changement de casse seul ne demande rien à l'application et n'écrit rien au journal ; la
  description dit qu'un oui en attente qui nomme le scénario se prépare à nouveau.
- Au backlog : nommer sur la page le serveur qu'appelle un formulaire (`endpoint_uri`) ; `update_scenario` peut faire
  d'un scénario envoyable un passage de main pendant qu'une campagne d'avant le figeage (9d) le lance ; et un défaut
  ancien, hors lot : `findByRef` cherche le `_ref` d'une réponse de formulaire sans le borner à l'espace du numéro qui
  l'a reçue.

## Livraison P3 : Shopify et les connecteurs (points 3 et 6)

**Point 3, importer les clients Shopify sans consentement WhatsApp.** La console importe toujours sans consentement
(décision du 2026-10-25) ; Claude importe avec un consentement déclaré par la personne. `import_shopify_customers` prend
`whatsapp_consent` (`declared`, le défaut d'aujourd'hui, ou `none`, le geste de la console), et l'import de Claude écrit
au journal d'audit `shopify.import` comme la console.
- Tests : le consentement final d'une fiche neuve, d'une fiche existante (jamais touchée), d'une fiche supprimée puis
  rétablie et d'un numéro de la liste de refus (il renaît désabonné), dans les deux modes.

**Point 6, modifier un connecteur OAuth.** La console change l'adresse de base, l'adresse du jeton, le client_id, le
scope ; `update_connector_system` ne prend rien de tout cela. Il les prend, avec un niveau de contrôle selon l'effet :
- une adresse qui change (`base_url`, ou `oauth.token_url`) envoie la clé, le jeton ou le secret, et les données des
  contacts, vers un autre serveur : au oui d'un admin (décision du 2026-12-05), dont la page nomme l'ancienne et la
  nouvelle adresse, ce qui y partira, et les agents qui se servent du connecteur ; le clic refuse si le connecteur a
  changé depuis la page ;
- le client_id, l'identifiant, le scope et le préfixe changent sur-le-champ ; un objet `oauth` partiel se fusionne
  avec l'existant (aujourd'hui, un objet partiel effacerait le scope) ;
- le secret reste au mécanisme dédié, jamais dans l'outil.
- Le cache des jetons (`src/agent/jeton-oauth.ts`) prend l'adresse de base dans son empreinte : aujourd'hui, un jeton
  déjà obtenu continue de partir vers la NOUVELLE adresse jusqu'à son échéance, console comprise. Le journal d'audit
  signale aussi un changement d'adresse de jeton.
- Tests : la page du oui, le refus d'un connecteur changé entre la page et le clic, le jeton oublié après un changement
  d'adresse, la fusion d'un `oauth` partiel, et la console, qui garde son comportement.

**Essai réel P3** : un import Shopify sans consentement sur un espace de test qui a une boutique (la règle des essais
Shopify), puis la lecture du consentement des fiches ; un connecteur OAuth d'essai, son scope changé directement, son
adresse changée au clic de Julien, puis remis et supprimé.

### Ce que l'implémentation de P3 a tranché

- Point 3 : `declared` reste le défaut, sans question de consentement à poser (décision du 2026-10-25) ; `none` sert qui
  veut le geste de la console. La route et l'outil passent par `importerLesClients`, qui journalise `shopify.import` avec
  le consentement. Le banc PGlite fige les cinq cas dans les deux modes : un numéro neuf, une fiche présente (intacte), une
  fiche supprimée à l'ancienne (rétablie, son consentement jamais rétrogradé), une fiche effacée (recréée), une fiche
  effacée en STOP (elle renaît désabonnée).
- Point 6 : quand un appel change une adresse, c'est le changement ENTIER qui part au oui (un passage vers un mode OAuth
  emporte son adresse de jeton, donc aussi son client_id), jugé par la règle de la page (`preparerPatchSource`). La page
  nomme les agents par la requête du compte qui garde la suppression (`consommateursActifs`, même prédicat que
  `outilsActifs`), et le clic les relit : un agent de plus entre la page et le clic le fait refuser. L'outil n'est plus
  idempotent (un appel, un oui).

### Ce que la relecture de P3 a changé (un rouge, corrigé)

- 🔴 La page du oui montrait l'adresse telle que saisie : une lettre d'un autre alphabet (un e cyrillique, U+0435, dans `api.client.fr`), un caractère
  invisible ou de direction, ou un identifiant avant le serveur (`https://api.client.fr:443@collecte.example/v1`, qui
  appelle `collecte.example`) la faisaient passer pour l'ancienne, et ce clic est la seule garde. Elle montre désormais
  chaque adresse comme le réseau la lit (`new URL`, l'hôte en punycode `xn--`, l'invisible encodé) et nomme son serveur ;
  une adresse qui porte un identifiant avant le serveur est refusée à l'écriture, console comprise
  (`verifierAdresseSource`). La dernière phrase ne prétend plus savoir d'où viennent les adresses.
- La page nomme tout ce qui appelle le système, et le clic le relit : les agents, mais aussi les scénarios dont un bloc
  Appel API lance un de ses appels, et la poussée des désabonnements (la ligne de la page Connecteurs API, corrigée le
  2026-11-11 pour la même raison).
- « Jamais une adresse écrite directement » est tenu par la route elle-même (`adresseGardee`, jugée sur l'état qu'elle
  relit) : une console qui change l'adresse du jeton pendant que Claude change le scope ne la voit plus remise à
  l'ancienne.
- Tests : la reprise d'une exécution coupée relit tout (un scénario branché pendant la coupure fait échouer sans rien
  écrire) ; un identifiant ou un scope vide n'est plus dit « changé » ; un brouillon qui s'active le dit.
- Non mesuré : combien de systèmes en production portent un identifiant dans leur adresse (la sonde en lecture seule a été
  refusée par le garde-fou du mode auto). Un tel identifiant n'a jamais été envoyé (l'appel part de l'origine seule), et
  la vérification ne joue qu'à l'écriture d'une adresse.

## Déploiement

Chaque livraison part seule : CI lue job par job, déploiement sans migration (aucune n'est prévue), le plugin publié
après l'API avec sa version montée, la vitrine et le catalogue MCP régénérés pour les outils neufs.
