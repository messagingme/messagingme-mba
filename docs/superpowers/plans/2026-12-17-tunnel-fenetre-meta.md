# Le tunnel de la fenêtre de Meta : quatre parades aux échecs du 17 décembre

Constat (sondes en lecture seule du 2026-12-17) : quatre espaces Free dans la journée choisissent de garder leur
application WhatsApp Business et n'arrivent pas au bout de la fenêtre de Meta.
- 7jgxyw / 7ghc8q (Allan, Portugal) : fenêtre ouverte sur le chemin API (`coexistence: false`) dans un doublon vide,
  Meta rend l'erreur 3441072 (« ce partenaire ne relie pas encore les numéros de l'application ») ; le mode passé par
  Claude à `start_whatsapp_connection` n'est écrit nulle part.
- f243gv (Julie) et pvksg2 (Brésil) : téléphone Android, coexistence, cinq et trois « contacts perdus » ; le lien entre
  la fenêtre et la console casse quand la personne passe dans WhatsApp Business pour scanner ou confirmer.
- yn00xf : trois ouvertures sur des pages neuves, aucune fin vue : la page a été quittée fenêtre ouverte.

La préparation de l'écran du numéro de Meta (« ajouter un nouveau numéro », jamais « numéro virtuel ») est portée par
la session « Tunnel offre Free et clarifications UI » ; ce plan ne la touche pas.

## Méthode de livraison

**Implémenteur par lot + revue humaine du DIFF**, en direct par moi, une relecture indépendante en fin de lot. Raison :
la page de connexion du numéro et les e-mails produit sont des chemins que la production emprunte (un e-mail parti ne se
rappelle pas), et l'écran partage ses fichiers avec une session voisine ; les critères sont en partie testables (journal,
outils MCP, déclencheur d'e-mail) et en partie visuels (conseil sur mobile), donc pas feature-loop.

L'essai réel qui clôt : la section « Essai réel qui clôt » plus bas (un numéro de l'application relié depuis un
téléphone Android, et l'aide 3441072 suivie jusqu'au bout).

Ordre imposé par le partage des fichiers : `ParcoursNumero.tsx` et `ContactPerdu.tsx` appartiennent à la session
Tunnel jusqu'à son push. Les lots A à C n'y touchent pas ; le lot D attend son push et se rebase dessus.

## Lot A : voir ce qui se passe (point 4)

- `start_whatsapp_connection` écrit son mode (`apporte`, `coexistence`, `fourni`, `fourni_application`) dans le détail
  de sa trace `mcp.ecriture` ; la frise de `/ops` l'affiche.
- Nouvelle étape de page `fenetre_quittee` (`ETAPES_PAGE`, `corpsEtape` strict) : la page la signale par
  `navigator.sendBeacon` à `pagehide` quand une fenêtre de Meta est ouverte (`busy`) et n'a rendu ni code ni fin.
  Libellé de frise « Page quittée, fenêtre de Meta ouverte ». ⚠️ `sendBeacon` n'envoie pas l'en-tête `Authorization` :
  la route reçoit le jeton autrement (corps, ou jeton court délivré à l'ouverture), à trancher en lisant `adminOuLien`.
- Tests : parité `ETAPES_PAGE` / `corpsEtape` / libellés ; mode présent dans la trace ; refus d'un champ de trop.

## Lot B : l'erreur 3441072, côté Claude et texte (point 3, moitié serveur)

- `erreurs-meta.ts` : une entrée `NUMERO_DE_L_APPLICATION` (3441072, et 3441070, même cause) : cause « ce numéro est
  dans votre application WhatsApp Business », sortie « Garder mon application ». Le dépannage de la vitrine la reprend.
- `watch_whatsapp_connection` lit la dernière `numero.fenetre_erreur` de l'heure : sur 3441072, il dit à Claude de
  relancer `start_whatsapp_connection` en mode `coexistence`, avant toute autre suite.
- Tests : la sortie MCP sur 3441072 ; l'aide rendue pour les deux codes, rien pour un code inconnu.

## Lot C : un e-mail au client après deux contacts perdus (point 5)

- Dans `signalerContactPerdu` : au deuxième `numero.contact_perdu` en 30 minutes sans numéro relié, émission unique par
  espace d'un e-mail `aide_connexion` aux admins (occasion en base, une fois par espace) : « la connexion n'a pas
  abouti », la consigne de l'ordinateur (le téléphone ne sert qu'à scanner), le lien de la page de connexion, et une
  réponse directe à Julien. Catégorie service (décision de Julien, 2026-12-17) : il part même à qui s'est
  désinscrit des e-mails commerciaux (cas d'Allan), sans lien de désinscription.
- Le même modèle sert au lot D (« m'envoyer le lien par e-mail »).
- Tests : pas d'e-mail au premier contact perdu, un au deuxième, jamais deux ; rien si un numéro est relié.

## Lot D : sur un téléphone, conseiller l'ordinateur ; le bouton de la 3441072 (points 1 et 3, moitié écran)

Après le push de la session Tunnel, rebasé dessus.
- Carte « garder l'application » sur un écran tactile étroit : un encadré avant le bouton, « Faites cette étape depuis
  un ordinateur : votre téléphone servira à scanner le code QR », avec « M'envoyer le lien par e-mail » (lot C) ; le
  bouton de la fenêtre reste, pour qui veut essayer quand même.
- `AideErreurMeta` sur 3441072 : un bouton « Garder mon application » qui rouvre la fenêtre en coexistence
  (`connect({ coexistence: true })`).
- e2e : l'encadré sur mobile et pas sur ordinateur ; le bouton sur l'erreur simulée.

## Essai réel qui clôt

Un numéro de l'application WhatsApp Business relié depuis un téléphone Android en suivant le conseil (ordinateur pour la
fenêtre, téléphone pour le code QR), et une fenêtre ouverte en mode API sur ce numéro qui affiche l'aide 3441072 puis
aboutit par « Garder mon application ». À inscrire dans `docs/prive/ESSAIS-REELS.md`.
