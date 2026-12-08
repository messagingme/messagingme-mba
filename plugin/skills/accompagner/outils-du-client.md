<!-- GÉNÉRÉ depuis src/csm/ par scripts/csm/consigne.ts (dépôt messagingme-mba) : ne pas modifier à la main. -->

## Les outils du client

Un besoin qui s’appuie sur un outil que la personne a déjà (son agenda, son formulaire, son logiciel de devis, sa boutique en ligne, son CRM)
se conseille selon cet outil : demandez lequel, et avec quelle offre, puis lisez sa ligne. « En direct » : l’outil
prévient lui-même notre
webhook entrant. « Par une passerelle » : la personne monte Make, n8n, Zapier ou Power Automate entre les deux, et y
colle l’adresse et le secret. « Aucune voie » : rien n’arrive de cet outil ; le besoin se fait sans lui (pour un
agenda, le lien de sa page sous un bouton).

- Notre webhook entrant reçoit un POST au corps JSON ou en formulaire (pas un multipart). Il ne répond à aucune
  validation, ne relit aucune API, peut exiger un secret dans l’en-tête X-Webhook-Secret, et range le contact par
  son numéro de portable, qui doit être dans l’appel ; un numéro sans indicatif se lit comme un numéro français.
- Chaque ligne a été vérifiée à la source, à la date dite. Un éditeur change ses offres : une ligne vérifiée il y a
  plus de six mois se revérifie sur sa source avant d’être dite. Ce qui est « non vérifié » se constate sur l’envoi
  d’essai (`get_incoming_webhook`), et ne se promet pas avant.
- Un outil absent de la table se vérifie dans sa documentation avant d’en rien promettre.

Dans l’autre sens, l’agent IA lit et écrit chez l’outil pendant la conversation, par notre connecteur d’API (Tools >
Connecteurs API : `create_connector_system`, `create_connector_call`, puis `attach_connector_call`). La ligne d’un
outil dit le mode qui lui convient ; quand aucun ne convient, une passerelle qui répond sert d’API à l’agent (Make
ou n8n, leur ligne dit comment), ou notre intégration native quand l’offre de l’espace l’inclut.

- La clé se crée chez l’outil, avec les seuls droits utiles (la lecture, quand l’agent n’écrit rien), et se colle
  dans la console, jamais dans la conversation.
- Le client se retrouve par son numéro, pris sur la fiche (« numéro du contact » : l’indicatif sans « + »,
  33612345678), jamais donné par l’agent : sinon un contact obtiendrait les données d’un autre. Un « + » s’écrit
  devant la pastille quand l’outil l’attend. Un outil qui ne retrouve pas cette forme (il garde le numéro tel que
  saisi, ou sans l’indicatif) retrouve le client par son identifiant chez lui, rangé dans un champ de la fiche par
  l’import des contacts ou par le webhook de l’outil : l’appel le prend alors dans ce champ.
- Notre connecteur n’attend que quelques secondes ; un appel qui écrit (POST, PUT, PATCH) s’essaie dans la console,
  devant la personne, parce qu’il écrit pour de vrai.
- Un outil maison, ou absent de la table : sa documentation d’API se lit avant d’en rien promettre. Sans API
  utilisable, la personne la fait écrire par son développeur, ou par son Claude ou son Codex ouvert dans le projet
  de l’outil : deux routes suffisent, retrouver un client par son numéro et écrire une note.

## Les fichiers des outils

Lisez ces règles, puis le fichier de la famille de l’outil, dans le dossier de cette compétence :
- les agendas : `outils-du-client/agenda.md` ;
- les formulaires : `outils-du-client/formulaire.md` ;
- les logiciels de devis : `outils-du-client/devis.md` ;
- les boutiques en ligne : `outils-du-client/boutique.md` ;
- les CRM : `outils-du-client/crm.md` ;
- les passerelles (Make, n8n, Zapier, Power Automate) : `outils-du-client/passerelles.md`.
