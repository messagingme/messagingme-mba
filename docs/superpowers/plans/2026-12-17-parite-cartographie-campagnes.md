# Plan : la cartographie des campagnes (parité des deux CSM, premier lot de cartographie)

## Ce que le lot fait

Le CSM de la console prépare lui-même une campagne, son audience et ses étiquettes, et montre chaque écriture là où elle
se fait, l'élément exact entouré (décisions 2 et 9 de la spec `docs/superpowers/specs/2026-12-16-parite-des-deux-csm-design.md`).
Les trois effacements de la famille restent des gestes de la personne (décision 4), mais le CSM ouvre leur écran et
entoure EXACTEMENT le bouton à cliquer. Le test des cibles tient désormais TOUTES les écritures, pas seulement celles que
nomment les textes du CSM. Feuille de route du 2026-12-17 : après la 6.3, avant le lot 2.

## L'état de départ (reconnaissance du 2026-12-17, sur `783d09c63`)

- Aucune écriture de la famille n'est cartographiée ni au socle : la console les refuse (« ouvrez l'écran »). `find_contacts`
  est une lecture de tiers : un `prepare_campaign` qui la suit attend l'accord de l'administrateur, ce qui est voulu.
- L'univers de `tests/csm-cibles.test.ts` est la liste figée des outils que nomment les textes (`tests/csm-console.test.ts`) :
  ajouter une écriture de la famille aux tables le casse aujourd'hui (« ni outil inconnu »).
- La règle commune mène déjà toute écriture qui rend un `go_live` à la page du oui, bouton `mise-en-ligne-bouton` entouré
  (« Envoyer à N contacts » et ses variantes, `libelleEnvoi`) : `prepare_campaign`, la reprise de `control_campaign` et
  `retry_campaign_recipient` y gagnent dès qu'ils sont cartographiés.
- `launch_campaign` n'envoie rien sans le clic : il rend ce que le clic a fait, et reprend un envoi coupé. Il se
  cartographie, ce n'est pas une exclusion.
- `/campaigns` ne lit aucun paramètre d'adresse et sa ligne n'a pas de `data-testid` ; `/tags` n'en a aucun ; les segments
  enregistrés vivent dans un `<select>` d'un panneau de `/contacts` fermé par défaut. Rien ne relie une exclusion à son
  bouton.

## Les décisions

1. **L'univers des écritures devient le catalogue entier** permis par `appeler_outil` (hors `jamaisDansLaConsole`) : chaque
   écriture est cartographiée (`CIBLES_DES_ECRITURES`), sans cible avec sa raison (`ECRITURES_SANS_CIBLE`), ou listée dans
   `ECRITURES_A_CARTOGRAPHIER`, la liste de ce qui reste, qui ne fait que diminuer lot après lot. Un test refuse qu'une
   écriture n'appartienne à aucune des trois, ou à deux.
2. **Les écritures de la famille et leur cible** :
   - `prepare_campaign`, `retry_campaign_recipient`, `control_campaign` en reprise : la règle commune (la page du oui) ;
   - `control_campaign` (pause, déprogrammation), `launch_campaign`, `archive_campaign` : `/campaigns?id=<campagne>`, la
     ligne de la campagne entourée (pour une archivée, la liste des archivées ouverte). L'arrêt, sans retour, reste le geste
     de la personne comme les effacements (décision 3, relecture du 2026-12-17) ;
   - `create_saved_segment`, `update_saved_segment` : `/contacts?segment=<id>`, le panneau des filtres ouvert, le segment
     appliqué, son cadre entouré ;
   - `create_tag`, `rename_tag`, `tag_contacts` : `/tags`, la ligne de l'étiquette ; `tag_conversation` : la conversation,
     le bloc de ses étiquettes ;
   - les voisines qui touchent les audiences (`set_contact_field`, `set_contacts_consent`, les synchronisations Shopify et
     Klaviyo, l'import HubSpot) restent `ECRITURES_A_CARTOGRAPHIER`, pour le lot de leur famille.
3. **Le bouton de chaque exclusion** : une table `BOUTONS_DES_EXCLUSIONS` (outil exclu vers l'écran et le bouton), dont le
   refus d'une exclusion se sert : le CSM ouvre l'écran et entoure le bouton, sans jamais l'appeler. Pour ce lot :
   `delete_campaign` (« Supprimer » de la ligne), l'arrêt de `control_campaign` (« Arrêter » de la ligne), `delete_saved_segment` (« Supprimer » du segment appliqué), `delete_tag`
   (« Supprimer » de la ligne). `chercher_outils` rend aussi cet écran pour un outil à faire faire.
4. **La console porte les repères** : la ligne et les boutons d'une campagne par son id, la ligne et les boutons d'une
   étiquette par une clé dérivée de son nom (une fonction partagée de `web/lib/partage/`, sûre pour un sélecteur), le
   renommage d'un segment. `/campaigns?id=` et `/contacts?segment=` se relisent à CHAQUE changement d'adresse, pas
   seulement au montage (le panneau emmène sans recharger la page). Les `data-testid` déjà visés par un e2e ne bougent pas.
5. **Le panneau dit ce que fait chaque outil de la famille** (ses libellés), au lieu de « Je fais un réglage ».
6. **Trois jaunes du lot 1 vivent ici**, et quittent le plan du lot 2 : `appeler_outil.arguments` prend `{}` par défaut,
   annoncé dans le schéma ; `catalogue()` ne garde pas une liste vide ; `lire_outil` de `prepare_campaign` mesuré sous la
   borne de 24 000 caractères.

## Tests

- L'univers : toute écriture du catalogue est dans une table et une seule ; la liste de ce qui reste ne contient aucun
  outil cartographié.
- Chaque lecteur de la famille : l'écran et le testid lus dans les arguments et le résultat d'essai ; un identifiant piégé
  n'entre jamais dans un sélecteur ; chaque `data-testid` visé est porté par la console ; chaque clé d'argument lue existe
  dans le schéma de l'outil.
- Les exclusions : chaque outil exclu de la famille a son bouton ; son refus nomme l'écran et le bouton, et ne l'appelle
  jamais.
- La console : `/campaigns?id=`, `/contacts?segment=` (montage et changement d'adresse) ; la clé partagée d'une étiquette
  à accent, espace ou deux-points ; les e2e de `/campaigns`, `/contacts` et de l'Inbox restent verts.
- Chaque garde vue rouge sans elle, dans les deux sens.

## Méthode de livraison

Implémenteur par lot et revue humaine du diff, car le CSM y prépare des envois à des contacts en production et le lot porte
des invariants qu'aucun compilateur ne voit (des `data-testid` partagés entre le serveur et la console, des e2e qui les
visent, les exclusions qui ne s'appellent jamais, la règle de la page du oui). Les critères se testent ; la qualité d'une
séance se mesure au banc. L'essai réel décrit plus bas clôt le lot.

## Déploiement

Un seul push : la console (ses repères) part chez Vercel avec le push, l'API qui les vise après l'approbation de Julien,
donc la console est toujours en avance. Aucune migration. Puis la mesure au banc de la console sur « Banc CSM » (la séance
« cliqueurs », plus une séance d'étiquette à supprimer), APRÈS que Julien a lu la dépense de la clé maison (plafond gardé à
30 $) ; le lot échoue si une séance coûte plus de 20 % au-dessus de la référence.

## L'essai réel qui clôt le lot

Dans la console, sur un espace de test en Pro : « monte-moi une campagne pour ceux qui ont cliqué sur un de mes envois des
30 derniers jours ». Le CSM compte l'audience, prépare le brouillon, ouvre la page du oui et entoure « Envoyer à N
contacts ». Puis « supprime l'étiquette Essai » : il ouvre `/tags` et entoure le « Supprimer » de cette étiquette, sans
rien effacer lui-même.
