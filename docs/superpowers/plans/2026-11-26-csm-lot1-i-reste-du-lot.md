# Lot 1 du CSM virtuel, lot I : le reste du lot (B10)

Source : le plan « Lot 1 : tout en outils » (https://claude.ai/artifact/LfwZTpZXFZ6sNALo6jsGAw), ligne B10 des briques
(« Le reste du lot : les autres domaines, dans l'ordre que donnent les tests de parité », après B0 et B1). La liste de
travail est la table de parité (`tests/parite/adresses.ts`) : chaque `aFaire('B10', …)` y devient un outil, un geste
humain ou une exclusion écrite. Le lot 1 est fini quand il n'en reste aucun, ni aucun `reste` : le test qui l'exige
s'ajoute à la dernière livraison.

## Le but

Que tout ce que fait la console d'un espace Pro se fasse aussi depuis Claude, avec les garde-fous du lot : ce qui touche
de vrais contacts ou ne se défait pas part sur le oui d'un admin, un secret ne passe jamais par la conversation, un
paiement reste un geste de la personne.

## Les règles, communes à chaque livraison

- Une lecture est un outil de lecture (`mcp:read`), dans l'espace du jeton, sans donnée personnelle de plus que l'écran.
- Une écriture de réglage passe par le MÊME service que la route de la console (jamais une seconde implémentation), au nom
  d'une personne quand elle signe (`exigePersonne`), avec les acquis de B0 : l'écran de ce qu'elle a fait (B0b), sa trace
  au journal d'audit (B0c), un champ omis jamais touché (B0d), un refus dans le vocabulaire fermé (B0a).
- 🔴 Part sur le OUI d'un admin (une action de la mise en ligne, seule dans la sienne, comme B8) ce que la table de parité
  marque « au clic », et seulement cela : la table le dit route par route, on la suit sans en ajouter. Une écriture qui
  reste dans l'espace est directe, au nom d'une personne, même quand elle ne se défait pas (supprimer un champ, renommer
  ou retirer une étiquette) : sa description le dit.
- Une route dont la logique vit dans son handler voit cette logique extraite en fonction partagée, que la route et
  l'outil appellent (comme `creerChamp`) : jamais deux implémentations.
- 🔴 Un secret (mot de passe SMTP, clé d'un système ou d'un serveur MCP) ne passe jamais par la conversation : l'outil rend
  l'adresse de la page de la console où la personne le saisit, connectée.
- Un paiement rend le lien de Stripe (comme `buy_credit`) : la personne paie, jamais Claude.
- Chaque outil neuf entre au catalogue partagé (`web/lib/partage/catalogue-mcp.ts`), à sa famille, aux textes de la console
  (`web/lib/mcp-outils.ts`), à la documentation générée et aux tarifs (le nombre d'outils par offre de `site/tarifs/`).

## Livraisons, dans l'ordre de la table

1. **Contacts, champs et étiquettes** (17 routes), en trois temps. **1a** : savoir où un champ sert, le modifier, le
   supprimer ; lister, renommer et supprimer une étiquette ; ajouter un contact (7 outils ; l'accord s'y DIT, `opt_in`
   obligatoire, là où l'écran pré-coche la case sous les yeux de la personne). **1b** : l'aperçu et l'import
   de contacts (🔴 depuis Claude, jamais l'autorité qui réabonne un STOP : `import`, l'accord déclaré par le client) ; les
   listes des désabonnés, des STOP ambigus et des bloqués ; l'historique, le bilan et l'export RGPD d'une fiche (sa trace
   au journal, comme la console). **1c** : l'appel de connecteur prévenu à chaque désabonnement, le lire, et le choisir
   au oui (des données partent chez un tiers).
2. **L'Inbox** (15) : archiver, signaler, marquer urgent ou traité (et l'inverse), marquer lu ; lire le média d'un
   message ; transcrire un vocal (débité sur le crédit IA, comme la console) ; effacer les messages d'une conversation
   (au oui, ne se rattrape pas) ; qui peut prendre une conversation et le délai de reprise.
3. **L'agent IA** (15) : activer, désactiver, rattacher un outil, régler son autonomie (sur un appel `DELETE`, elle reste
   un clic dans la console), les outils encore offrables, le catalogue, les essais gardés, l'historique des réglages,
   modifier une fiche de connaissance, la mention d'IA, la promesse du transfert, la consommation et les messages d'un
   agent ; supprimer un agent (au oui).
4. **Les connecteurs API et MCP de l'agent** (19) : déclarer, modifier, éprouver et supprimer un système ou un serveur
   (sa clé se saisit sur la page de la console), déclarer, essayer et supprimer un appel, son risque compris ; l'aperçu,
   l'import et le réglage des outils d'un serveur MCP.
5. **Les campagnes** (10) : la liste et le statut ; les destinataires en échec d'une campagne et le renvoi à l'un d'eux
   (au oui, comme tout envoi) ; arrêter, archiver, désarchiver, supprimer ; les brouillons du formulaire de la console
   sont de la plomberie d'écran (exclue, raison écrite). Et les critères d'audience que la cible MCP ne pose pas encore
   (les `aFaire` de `tests/parite/criteres.ts`, ajoutés le 2026-11-26 : exclure une étiquette, écarter les injoignables,
   le risque, un champ personnalisé, un nom ou un numéro combinés aux autres critères), qui lèvent le `reste` de
   `GET /contacts`, `/contacts/count` et `/contacts/ids`.
6. **L'offre, le compte, l'équipe et le numéro** (31) : les factures, le tarif réel, l'état de la ligne de crédit, le
   portail Stripe, les sièges et les packs (lien de paiement) ; résilier et démarrer le Pro avant la fin de l'essai (au
   oui) ; les applications autorisées, les clés d'API (révoquer : au oui), les préférences d'e-mails, le nom et le fuseau ;
   inviter, renommer, changer un rôle, désactiver, retirer un membre (retirer : au oui) ; délier et relier le numéro, ce
   que la déconnexion coupera, déconnecter (au oui, ne se rattrape pas), remplacer ou abandonner le numéro fourni.
7. **Le reste** (45) : l'e-mail (boîtes d'envoi, mot de passe sur la page de la console ; modèles d'e-mail), les webhooks
   entrants (brancher un scénario : au oui), les formulaires WhatsApp (publier chez Meta : au oui), les automations
   (allumer : au oui), les scénarios (dupliquer, la Fonction JS d'essai, le modèle d'un bloc, annuler une programmation),
   la médiathèque, les médias d'en-tête, les chiffres (audit, statistiques, ROI, joignabilité), les réglages lus, le
   rejeu des échecs des webhooks sortants, supprimer un widget ; Shopify, tranché le 2026-11-26 (la pause de la boutique,
   les achats d'une fiche, retirer l'attestation, chercher un produit, une collection ou une étiquette Shopify au-delà de
   ce que `get_shopify_state` rend, l'écart `agent_id` de `set_shopify_message`) ; puis le test qui exige qu'il ne reste ni `aFaire` ni
   `reste`, dans `tests/parite/adresses.ts` comme dans `tests/parite/criteres.ts`. Les 116 routes Business et
   Entreprise (`tests/parite/offres-superieures.ts`) ne sont pas de ce lot : c'est la liste du lot 7.
8. **Ce qu'aucune garde ne voyait** (audit de la session Shopify du 2026-11-27 sur `d44f95b1c`, à la demande de
   Julien). (a) Les paramètres des routes de LECTURE, hors contacts : la parité des champs ne lit que le corps des
   écritures, et une route `GET` marquée `outil(...)` passe pour servie même si l'outil ne prend pas ses filtres. Une
   garde mécanique : au montage, un `preHandler` note chaque clé de `req.query` lue (comme l'inventaire des adresses), et
   une table `tests/parite/lectures.ts` déclare pour chacune l'argument de l'outil, une exclusion motivée (pagination
   d'écran, sondage) ou un `aFaire` ; limite écrite : une clé lue seulement après une branche que la sonde n'atteint pas
   lui échappe. Trous déjà mesurés : `list_conversations` (urgentes, signalées, archivées, traitées, affectée, recherche),
   `get_messages` (la traduction du fil, débitée), `list_agents` (les inactifs), `list_scenarios` (les rayons) ; puis à
   passer au crible : `/historique`, `/audit`, `/stats` et ses sous-routes, `/nodes`, `/dossiers`, `/evenements`, les
   aides des paramètres de modèle, `/hubspot/lists`, `DELETE /tags`. (b) Les routes HORS ESPACE (le module `auth`,
   `oauth`) : une table qui les déclare humaines, chacune avec sa raison (identité, secret, second facteur, consentement
   d'une application), ferme la liste. Le test final du lot exige alors aussi une table des lectures sans `aFaire`.

**Les routes « en partie » (ajouté le 2026-11-28, à la question de Julien sur l'ordre des lots).** Le test final exige
aussi zéro `reste`, et 24 routes en portaient un sans être rangées dans une livraison : un trou de lecture du plan. Elles
partent avec leur domaine : les trois des contacts (liste, compte, identifiants) avec la 5b, qui pose les critères
d'audience qu'elles attendaient ; les trois recherches Shopify (produit, collection, étiquette) avec le Shopify de la 7 ;
les dix-huit autres en fin de livraison 7 (les réglages des outils d'un agent, les blocs de scénario que la recette ne
dit pas encore, les détails des contacts, les rôles des membres, la progression « Bien démarrer », le fichier d'un
document de connaissance, l'attestation Shopify), chacune servie par un outil ou tranchée par une décision écrite. Les
décomptes se lisent dans `tests/parite/adresses.ts` (ses `aFaire` et ses `reste`), jamais ici.

**La livraison 6 en quatre temps (2026-11-28)**, chacun avec sa relecture et son déploiement : 6a l'offre (factures,
tarif, portail, sièges, packs, résiliation, démarrage du Pro, ligne de crédit), 6b le compte (applications autorisées,
clés d'API, préférences d'e-mails, fuseau), 6c l'équipe, 6d le numéro. Décision : un siège, un pack de contacts ou une
place de la ligne de crédit se paient sur la carte du Pro dès le clic de la console ; depuis Claude, ils passent donc au
oui de mise en ligne, comme résilier et démarrer la formule Pro. Le paiement reste au clic d'un administrateur, et Claude ne fait
qu'en préparer le récapitulatif ; le premier pack d'un Business, qui ouvre une page de paiement Stripe, la rend après ce
clic. Pour 6b (2026-11-29) : révoquer une clé d'API ou une application passe au oui, comme tout ce qui ne se rattrape
pas (une intégration coupée, et pour une application les clés et les adresses qu'elle a créées) ; le fuseau entre dans
`set_business_hours`, qui l'accepte seul, plutôt que dans un outil de plus ; les préférences d'e-mails sont celles de la
personne connectée, comme sur sa page Mon compte, et s'y réabonner aux e-mails d'information reste sur cette page (un
consentement, qu'une consigne glissée dans un message lu par Claude ne doit pas pouvoir donner à sa place, décision de la
relecture) ; le nom de l'espace s'y ajoute (`rename_workspace`), sa lecture seule (`GET /nom`) restant à la livraison 7.
Pour 6c (2026-11-29) : 🔴 tout geste qui DONNE accès à l'espace passe au oui d'un admin, en plus du retrait que la table
y mettait : inviter (une adresse du dehors reçoit un e-mail et un compte), nommer administrateur, réactiver un compte
désactivé. Une consigne glissée dans un message qu'un contact écrit, et que Claude lit, ferait sinon entrer un inconnu,
administrateur, ou revenir un ancien collaborateur : c'est la prise de contrôle la plus complète qu'une telle consigne
puisse obtenir, de la famille de `DROITS_PAR_CLAUDE` et de l'autonomie d'un outil d'agent. Ce qui ne fait que retirer un
accès (désactiver, rétrograder) ou renommer reste direct, au nom de la personne, avec les gardes de la console (pas sur
soi-même, un administrateur actif au moins). Le lien d'une invitation est un secret au porteur (qui le tient entre dans
l'espace) : il se tire sur la page Compte & équipe, jamais dans la conversation (`humain`). `list_members` dit l'état de
chaque membre (désactivé, invitation en attente, dernière connexion), ce qui lève le `reste` de `GET /users`.
L'adresse et le nom d'un membre montrés au oui s'effacent de la mise en ligne quand elle se ferme ou expire, comme le
destinataire d'un envoi à une personne. L'essai réel qui clôt 6c, sur la SANDBOX : inviter depuis Claude une adresse de
test que Julien choisit, cliquer, recevoir l'e-mail ; puis nommer ce compte administrateur (au clic) et le rétrograder,
le désactiver, le réactiver (au clic), le retirer (au clic). La SANDBOX est une Entreprise, où les rôles se règlent ; en
formule Pro, nommer administrateur est refusé, et c'est voulu.
Pour 6d (2026-11-29) : 🔴 tout geste du numéro qui ÉCRIT passe au oui d'un admin, et pas seulement la déconnexion que la
table y mettait. Délier coupe les envois et n'enregistre plus les messages que les clients écrivent (perdus pendant ce
temps) ; relier fait repartir les campagnes mises en pause par le déliement ; déconnecter ne se rattrape pas. Une consigne
glissée dans un message lu par Claude couperait sinon le numéro d'un client, ou relancerait des envois arrêtés à dessein.
Ce que la déconnexion coupera se LIT (`get_disconnection_impact`), comme la confirmation de la console le montre. Les
gestes passent par les MÊMES fonctions que l'Accueil, celles du câblage de l'inscription (`depsEmbeddedSignup`).
Remplacer et abandonner le numéro fourni sont des boutons du parcours de connexion, que le lien de
`start_whatsapp_connection` ouvre (`/brancher`, sous le jeton du lien), comme obtenir et payer ce numéro (sans
confirmation de plus, comme dans la console) : la parité les range avec eux (`ICI_PAR_LE_LIEN`), sans outil de plus.

**La livraison 7 en sept temps (2026-11-30)**, chacun avec sa relecture et son déploiement, dans l'ordre où le risque
décroît le moins vite : 7a les webhooks entrants (lister, lire, créer, modifier, supprimer, leur secret, effacer le
dernier contenu reçu ; brancher un scénario au oui) ; 7b l'e-mail (les boîtes d'envoi, dont le mot de passe se saisit
sur une page de la console, le test d'une boîte, les modèles d'e-mail) ; 7c les formulaires WhatsApp (publier chez Meta
au oui) ; 7d les automations (allumer au oui) ; 7e les scénarios et les médias (dupliquer, éprouver une Fonction JS, le
modèle d'un bloc et l'état des modèles, annuler une programmation, la médiathèque, le média d'en-tête, supprimer un
widget, le nom de l'espace, les réglages lus, le rattachement des variables d'un modèle, le rejeu des échecs des
webhooks sortants) ; 7f les chiffres et Shopify (le journal d'audit, les statistiques par modèle, les échecs par code et
leurs contacts, la performance, le ROI, la joignabilité ; la pause de la boutique, les achats d'une fiche, l'attestation,
les recherches de produit, de collection et d'étiquette) ; 7g les routes « en partie » restantes. Chaque temps dit en
tête ce qui y passe au oui et pourquoi, sur la règle des livraisons 6 : ce qui touche de vrais contacts, donne un accès
ou ne se rattrape pas.
Pour 7a (2026-11-30) : l'adresse d'un webhook entrant est un pouvoir d'écriture sur les contacts (créer des fiches, les
déclarer consentantes) et, quand il lance un scénario ou alimente une campagne au fil de l'eau, un pouvoir d'ENVOI à qui
l'appelle. 🔴 Tant qu'un webhook actif envoie (après le changement), tout changement autre que son nom passe au oui d'un
admin : brancher ou changer le scénario, son bloc de départ, l'allumer, changer ce qu'il range, s'il crée des contacts,
le consentement déclaré, l'anti-rebond. Le récapitulatif dit ce que chaque appel fera, à qui, et si un secret le garde.
L'éteindre, le débrancher et le renommer restent directs (ils ne font que retirer), comme tout réglage d'un webhook qui
n'envoie pas : il écrit des fiches, ce que `create_contact` et `import_contacts` font déjà directement, et le clic tombe à
son allumage avec un scénario. La suppression passe au oui (l'adresse ne revient jamais, l'outil qui l'appelle reçoit une
erreur, ce que dit la confirmation de la console), et retirer le secret aussi (l'adresse seule suffit alors : un accès
donné). Poser ou renouveler le secret est direct et le rend dans la réponse, une seule fois, comme `create_api_key` et
`create_webhook_endpoint` : il restreint l'accès, et l'application qui appelle doit le porter ; la réponse dit qu'un appel
sans lui est refusé dès maintenant. Comme pour `import_contacts`, la création exige que le consentement soit déclaré
(`opt_in`), jamais supposé. L'adresse (son code est le secret de la porte) et le dernier contenu reçu (des données de
contact, peut-être) ne se lisent que par une personne ; la connexion de Claude est réservée aux admins, comme l'écran.
Corrigé à la relecture : l'adresse ne se rend qu'à la création (Claude peut répondre directement dans une conversation
ouverte, une consigne glissée dans un message ne doit pas pouvoir la faire sortir), et les sept outils ont la fonction
`console`, l'écran Webhooks étant fermé en Free. Effacer le dernier contenu reçu est direct. Les gestes passent par les MÊMES
fonctions que les routes de l'écran, extraites de `webhooks-admin.ts`. L'essai réel qui clôt 7a, sur la SANDBOX : créer un
webhook depuis Claude, l'appeler avec un contenu d'essai, régler son mapping sur ce contenu, poser un secret, préparer le
branchement d'un scénario (clic de Julien), l'appeler avec le numéro d'essai de Julien, puis préparer sa suppression.
Pour 7b (2026-11-30) : une boîte d'envoi porte un mot de passe SMTP, qui ne passe jamais par la conversation. Elle se crée
donc dans la console (E-mail > Boîtes d'envoi), où la personne tape son mot de passe ; Claude lit les boîtes (jamais un mot
de passe), les teste, change leur libellé et leur nom d'expéditeur. 🔴 L'hôte, le port, la sécurité et l'identifiant ne
changent que dans la console : le mot de passe stocké partirait, à l'envoi suivant, vers le serveur nouvellement désigné.
L'expéditeur (nom, adresse d'expédition, adresse de réponse) d'une boîte qu'un scénario utilise ne change aussi que dans
la console (une adresse de réponse détournée enverrait ailleurs les réponses des contacts) ; sur une boîte qu'aucun
scénario n'utilise, il est direct. Un scénario compte par son graphe en ligne, programmé ou en brouillon : une
publication programmée part sans nouveau clic, et la page de publication d'un brouillon ne montre pas le contenu du
modèle. La suppression d'une boîte passe au oui : plus aucun e-mail ne part par elle passé cinq minutes (le cache du
worker), et les blocs « Envoi de mail » qui la désignent s'arrêtent. Les modèles d'e-mail se lisent, se créent, se
modifient et se suppriment directement tant qu'aucun scénario ne les envoie, seuls les champs donnés s'écrivant ; 🔴
modifier ou supprimer un modèle qu'un scénario envoie passe au oui, la page montrant ce qui change du sujet et du corps,
avant et après, EN ENTIER, dans le texte qui l'entoure (un passage changé de plus de 3 000 caractères d'un seul tenant se
fait dans la console), et les scénarios touchés : rien ne relit un e-mail avant qu'il parte, à la différence d'un modèle
WhatsApp, que Meta revoit. Un libellé de boîte ou un nom de modèle déjà pris est un refus 409, jamais une panne. Le test
d'une boîte est direct (un message fixe, vers l'adresse donnée), compté parmi les opérations lourdes. Fonction `email`,
comme ses écrans. L'essai réel : la boîte de la SANDBOX, si elle en a une, lue, testée vers l'adresse de Julien, et un
modèle créé, modifié, puis supprimé depuis Claude.
Pour 7c (2026-11-30) : un formulaire WhatsApp (un Flow) se construit en brouillon chez Meta, et seul un formulaire PUBLIÉ
part vers un contact : un scénario, l'agent de Meta et l'API publique l'envoient sans le mode brouillon
(`sendFlowMessage`). 🔴 La publication passe donc au oui d'un admin, la page montrant ce que le contact remplira, écran
par écran (chaque champ, son type, s'il est obligatoire, ses choix, la condition qui l'affiche, le champ de la fiche où
sa réponse s'écrit, une case de consentement rangée dans « Opt-in WhatsApp » le disant), le bouton final et les scénarios
qui l'envoient (en ligne, programmés ou en brouillon) : un formulaire publié ne se modifie plus, et ce qu'il range
s'écrit sur la fiche de chaque contact qui le remplit. Le retrait d'un formulaire publié (Meta le déprécie, sans retour,
et l'application d'un client qui l'envoie par l'API reçoit une erreur) passe aussi au oui, la page nommant les scénarios
qui l'envoient ; le refus de la console quand un message interactif de l'agent de Meta l'ouvre reste le même. Créer,
modifier (un remplacement, comme l'écran) et dupliquer un brouillon, supprimer un brouillon, relire la liste chez Meta et
lire un formulaire sont directs : un brouillon ne touche personne. Une image se pose dans la console (son fichier ne passe
pas par la conversation) : un brouillon qui en porte se modifie dans la console. Fonction `scenarios` pour les huit
outils, comme l'écran Formulaires. Les gestes passent par les MÊMES fonctions que les routes, extraites de
`src/http/flows.ts` ; la lecture des scénarios qui portent un bloc devient commune au bloc « Envoi de mail » et au bloc
« Formulaire » (`src/workflow/scenarios-du-bloc.pg.ts`). Corrigé à la relecture : au clic, le brouillon de Meta est
réécrit depuis la ligne montrée (son empreinte vérifiée) avant d'être publié, la page dit les boutons tels que Meta les
affiche et le consentement marketing que donne toute case cochée, la suppression d'un brouillon s'arrête s'il a été
publié entre-temps, et la cible d'une réponse doit exister (un champ de base ou de l'espace). L'essai réel, sur la SANDBOX : créer depuis Claude un
formulaire de deux champs, le modifier, préparer sa publication (clic de Julien), l'envoyer au numéro d'essai de Julien,
le remplir et lire la fiche, puis préparer son retrait.
Pour 7d (2026-11-30) : une automation allumée lance un scénario sur un événement (un mot-clé, un premier message, un tag,
une publicité, une date, une action de l'agent, une analyse, un risque), donc écrit à de vrais contacts sans relecture,
et une date ou un tag la déclenchent en masse (seul son plafond horaire la borne). 🔴 L'allumer passe au oui d'un admin,
comme tout changement d'une automation qui reste allumée, son nom mis à part : la page dit en mots ce qui la déclenche,
le nombre de ses conditions et leur logique (ni l'écran ni Claude ne les règlent, et elles ne font que restreindre), le
scénario lancé et son bloc de départ, nommé, l'anti-rebond, le plafond horaire, l'attestation marketing si
elle est posée, et l'avertissement de fenêtre de l'écran. Le clic écrit le réglage JUGÉ, entier (la leçon de 7a).
L'éteindre, la créer (toujours éteinte), modifier une automation éteinte, la renommer et la supprimer sont directs : ils
ne font que retirer, ou rien ne part. 🔴 L'attestation marketing (la case « accord ») inscrit un consentement sur la fiche
de chaque contact touché, au nom de l'admin qui coche : elle se coche et se décoche dans la console seule, jamais par
Claude. Les actions d'agent qui peuvent déclencher se lisent avec la liste. Écritures réservées aux admins, comme
l'écran ; la fonction `console`, comme lui (l'écran est fermé en Free ; le déclencheur d'analyse garde son refus hors
Entreprise). 🔴 Sur une automation attestée, Claude ne change ni son déclencheur ni son scénario : l'accord a été attesté
pour eux (relecture du 2026-11-30) ; la console le fait, en décochant puis en faisant recocher. Hors du oui, une écriture
de Claude éteint toujours, ou ne change que le nom : jamais une automation allumée que personne n'a jugée. Les gestes passent
par les MÊMES fonctions que les routes, extraites de `src/http/automations.ts`. L'essai réel, sur la SANDBOX : créer
depuis Claude une automation sur un mot-clé, préparer son allumage (clic de Julien), écrire le mot-clé depuis le numéro
d'essai de Julien et voir le scénario partir, puis l'éteindre et la supprimer depuis Claude.
Pour 7e (2026-11-30) : en deux temps, pour des relectures courtes. 7e-1, les scénarios : rien n'y touche un contact.
Dupliquer un scénario donne un brouillon, que rien ne lance hors de son lien de test ; éprouver une Fonction JS fait
tourner le code du client dans le MÊME bac à sable que le parcours, sur une valeur d'essai, sans rien écrire ; créer le
modèle d'un bloc le soumet à Meta, comme `create_template`, sous le plafond des opérations coûteuses ; l'état des modèles
que nomme le brouillon et la publication programmée se lisent ; annuler une publication programmée ne fait que retirer
(la version en ligne ne change pas). Tout est direct, par les MÊMES fonctions que l'écran, extraites de
`src/http/workflows.ts`, fonction `scenarios`. 7e-2, les médias et le reste : la médiathèque se lit, reçoit un fichier
par son adresse publique (comme l'en-tête de `create_template`, qui couvre déjà `POST /media` : la console y dépose
l'en-tête avant de créer, Claude le donne par son adresse) et perd un fichier qui ne sert plus ; le nom de l'espace, ses
réglages et le rattachement des variables d'un modèle se lisent ; le rejeu des échecs d'une adresse de webhook sortant
renvoie au client ses propres événements. 🔴 Supprimer une bulle passe au oui : son script, posé sur le site du client,
cesse de répondre, et une nouvelle bulle a un autre code à reposer.
Pour 7e-2 (2026-12-01), tranché : six outils et deux lectures ajoutées. La médiathèque (`list_media`, `add_media`,
`delete_media`, fonction `scenarios` comme l'écran) : un fichier entre par son adresse, téléchargé sous les gardes de
l'en-tête d'un modèle (un seul transport gardé, `telechargerOctets`) et jugé par les contrôles de la route, extraits
(`jugerFichier`) ; ajouter et retirer exigent une personne, une image de la médiathèque étant servie publiquement sous
notre adresse ; un fichier qui sert ne se retire pas. Supprimer une bulle, `delete_widget` au oui (`suppression_widget`),
ouvert à toutes les offres comme l'écran Widgets. Le nom de l'espace dans `get_setup_state`, les heures d'ouverture par
`get_business_hours`, le rattachement des variables dans `get_template_status`. Le rejeu des échecs,
`replay_failed_deliveries`, au nom d'une personne et sous le plafond coûteux, comme le rejeu d'un envoi et sa route.
Pour 7f-1 (2026-12-01) : les chiffres de 7f, sa partie Shopify restant à faire. Sept lectures, rien au oui : aucune
n'écrit ni n'envoie. Chaque outil passe par la fonction de sa route, extraite quand la logique vivait dans le handler
(`statistiquesDesModeles` et `contactsDuCode` de `src/http/stats.ts`, `lireJournalAudit` de `src/http/contacts.ts`, les
routes répondant comme avant), et par son MÊME câblage : celui des routes de statistiques devient un objet
(`depsStatistiques`, `src/index.ts`) que les outils reprennent tel quel (`chiffres.route`), et le journal d'audit est le
même dépôt (`compte.journal`). Les agrégats entrent dans `src/mcp/outils-chiffres.ts` (`get_template_stats`,
`get_error_stats`, `get_team_performance`, `get_roi_stats`, `get_reachability_stats`) ; les contacts d'un code d'échec
(`list_error_contacts`) rejoignent `list_delivery_errors`, et le journal d'audit (`get_audit_log`) les outils du compte,
parce qu'ils nomment des personnes. `list_error_contacts` n'exige pas de personne : il rend les lignes que
`list_delivery_errors` rend déjà à une clé. 🔴 `get_audit_log`, si (corrigé à la relecture) : les détails du journal gardent
l'adresse entière d'un webhook sortant (`evenements.adresse_creee`, le jeton d'un Make ou d'un Zapier est dans son
chemin), les clés d'API et leurs droits, les applications autorisées, les refus de connexion et de second facteur des
administrateurs, les adresses d'anciens membres et des exploitants : ce que `list_webhook_endpoints`, `list_api_keys` et
`list_authorized_apps` réservent à une personne, qu'une clé aurait lu par ce détour. La fonction de chaque outil est celle
que l'offre applique à sa route (`fonctionDesStatistiques`, puis la console fermée en Free) : `console` pour les modèles,
les échecs, leurs contacts et le journal, `statistiques` pour la performance, le ROI et la joignabilité ; aucun ne s'ouvre
au Free, ce que seule une décision de produit ferait (comme pour `get_message_stats`). Les modèles, les échecs et leurs
contacts sont sans objet sur la filière application, comme `get_campaign_stats`. Une borne que la route applique en
coupant (une liste de 200 valeurs, un filtre de 120 caractères) est un refus pour l'outil, annoncé dans son schéma ; et
chaque sortie tient dans le budget d'un client MCP (relecture) : 100 contacts d'un code (la route en montre 200), 100
entrées du journal dont chaque liste du détail de plus de 20 valeurs n'est rendue que par son nombre, 20 lignes par code
d'échec, le reste regroupé. `get_template_stats` est une lecture en monde ouvert : il rend la facture de Meta elle-même,
quand les autres chiffres n'en tirent qu'une estimation, depuis des tarifs en cache. Le ROI rend sa série à la maille des
autres chiffres (le dernier jour de chaque maille, ses cumuls tels quels). L'essai réel, sur la SANDBOX : demander à
Claude les sept lectures sur une même période et les comparer aux écrans de la console (Quantitatif, Sécurité > Audit
trails), le journal d'audit refusé à une clé.

Chaque livraison a sa relecture indépendante, ses mutations, son déploiement et la note de version du plugin.

Pour 7f-2 (2026-12-01), Shopify, tranché : la pause ne se pose plus nulle part depuis la carte refaite du 2026-11-26,
donc `resume_shopify_store` ne fait que reprendre une boutique déjà en pause (direct : il relance des automations que le
marchand a allumées sur son attestation, comme `set_shopify_message`) ; `withdraw_shopify_consent` retire l'attestation,
ce qui éteint les automations (direct : il arrête des envois) ; `get_shopify_purchases` lit l'onglet Shopify d'une fiche ;
`get_shopify_state` cherche par `search` dans les produits vus, les collections et les étiquettes, comme les sélecteurs
du volet. Tous au nom d'une personne et ouverts à toutes les offres, comme le connecteur. La reprise et l'attestation
passent par les gestes de la route, extraits avec leur journal (`mettreEnPause`, `attesterOuRetirer`). L'écart `agent_id`
de `set_shopify_message` est voulu, comme ceux de 4b : l'identifiant est annoncé `format: uuid`, le motif de zod n'apprend
rien au modèle. La reprise reste directe après la relecture, qui la rapprochait de « relier » (6d, au oui) : reprendre ne
se rattrape pas, puisque la pause ne se pose plus, mais mesuré en production le 2026-12-01, aucune boutique n'est en pause
(2 connectées), et aucune ne peut plus l'être ; l'outil ne peut donc relancer aucun envoi qu'un marchand aurait arrêté
exprès. Les achats rendus à Claude sont projetés en clés anglaises et bornés (`limit`, 20 par défaut, 100 au plus).

## Tests

Par outil : son service est celui de la route (un faux qui compte les appels du service, pas une copie) ; ses refus ;
l'espace du jeton ; un outil au oui ne fait rien sans clic, et le clic exécute ce qui a été montré, une fois. La parité
des adresses et des champs (B1) passe chaque `aFaire` à son outil.

## Déploiement

Sans migration a priori (les outils appellent des services existants, et le oui garde ses actions dans
`mises_en_ligne.actions`). Une livraison qui en demanderait une le dit dans son plan.

La livraison 4a en demande une : 0331 relâche `agent_tool_sources_auth_chk` pour qu'un système connecté se déclare sans
sa clé tant qu'il n'est pas actif (Claude ne voit jamais une clé ; la personne la colle sur la page Connecteurs API). Un
système actif sans clé reste refusé par la base. `migration=avant` : l'ancien code y survit, il n'écrit jamais de ligne
sans clé.

## Méthode de livraison

Implémenteur par livraison, puis la relecture indépendante du diff avant chaque déploiement : la production emprunte ces
chemins (des écritures dans l'espace, des envois, des suppressions), et certains portent des invariants invisibles (le
oui, les secrets, l'offre). Les critères se testent (le service appelé, le refus sans clic) ; l'essai réel qui clôt chaque
livraison se joue sur la SANDBOX, par Claude, sur un geste de chaque famille, un geste au oui compris.

À partir de la 7f (décision de Julien du 2026-12-01, pour aller plus vite) : un implémenteur en parallèle prend un lot de
lectures (7f-1, les chiffres) dans sa propre copie pendant que le lot suivant avance ; chaque lot garde sa relecture
indépendante et ses mutations ; un seul déployeur fusionne, pousse et déploie, et deux lots partent ensemble (un
déploiement, une publication du plugin, une séance d'essai réel).
