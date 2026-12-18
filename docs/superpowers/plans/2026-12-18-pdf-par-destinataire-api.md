# Plan : un PDF propre à chaque destinataire, donné par l'API publique

Origine : la demande d'ACTIFF TRANSPORT (espace warxg3, Free, 2026-12-18), un bon de réservation en PDF par dossier
dans l'en-tête Document d'un modèle utilitaire, depuis WordPress. Suite du plan
`2026-11-12-pdf-par-contact-hubspot.md`, qui avait REFUSÉ l'API publique parce qu'elle n'avait pas de fichier à donner :
ce lot lui donne le fichier dans l'appel et lève ce refus pour ce seul cas.

## Décisions de Julien (2026-12-18)

- **Toutes les formules, Free comprise.** Le coût est borné par le quota existant des modèles (500 destinataires par jour
  en Free) et par la conservation de 30 jours.
- **Un seul destinataire par appel dès qu'il porte un document.** Plusieurs destinataires dont un avec document : 400.
- **Un modèle peut être marqué « document par destinataire ».** Marqué, il ne part JAMAIS sans PDF, par aucun chemin.
  Non marqué, il part avec le fichier du modèle, comme aujourd'hui.
- **5 Mo au plus** pour un PDF donné par l'API (la recopie depuis HubSpot garde ses 16 Mo).

## Choix techniques (tranchés ici)

- **Le PDF est recopié PENDANT l'appel**, par `recopierDocumentRecu` (`src/documents/recopie.ts`), avec une borne de
  taille passée en paramètre. L'adresse du client est signée et courte : la lire plus tard, dans le worker ou à un
  renvoi, tomberait sur un lien expiré. Seul le code `doc_…` voyage ensuite. L'adresse n'est jamais journalisée.
- **Le code voyage sur le destinataire**, dans une colonne `campaign_recipients.document_code` (texte, nulle), et pas
  dans `variables` : une clé réservée dans un JSON serait un invariant invisible, et le renvoi d'un destinataire relit
  déjà sa ligne. Le document reste rangé par espace et par numéro (`documents_contact`) : la purge du contact et le
  balayage à 30 jours le couvrent sans rien ajouter.
- **La marque est l'indice de position 0** de `template_param_hints`, déjà lu par tous les chemins, avec une source
  nouvelle `{ type: 'variable', key: 'document' }` à côté de `{ type: 'field' }`. Une fonction unique
  `enteteParDestinataire(indices)` (`src/documents/entete.ts`) dit « ce modèle exige un document par destinataire » ;
  `champDEntete` ne garde que la lecture du champ de fiche, pour le scénario.
- **Pas de recopie en arrière-plan, pas d'état « en préparation »** : un destinataire, une recopie, une réponse.

## Le contrat

- `POST /v1/sends`, cible `template` seulement : `recipients[0].document = { url, filename? }`. `url` en https, 4 096
  caractères au plus, adresse finale (aucune redirection suivie). `filename` facultatif, 100 caractères, sinon le nom
  tiré de l'adresse (`nomDuDocument`).
- Refus, tous avant le compteur d'usage et la clé d'idempotence, comme les variables interdites :
  - `document` sur une cible scénario, bloc ou RCS : 400 `invalid_body` ;
  - `document` avec plus d'un destinataire : 400 `invalid_body` ;
  - modèle sans en-tête Document : 422 `unsendable_target` ;
  - modèle marqué, destinataire sans `document` : 422 `unsendable_target` ;
  - PDF refusé (adresse interne, plus de 5 Mo, pas un PDF, délai) : 422 `invalid_header_media`, avec le motif.
- `POST /v1/templates` : `perRecipientDocument: true` sur un en-tête Document pose la marque à la création.
- `PATCH /v1/templates/{name}` (droit `templates:write`), corps `{ language, perRecipientDocument }` : pose ou retire la
  marque d'un modèle existant, sans rien envoyer à Meta. Sert aux modèles d'ACTIFF, déjà soumis.
- `GET /v1/templates` : `header` reste `document`, et gagne `perRecipientDocument` (booléen).
- MCP : `send_template_to_contact` gagne `document_url` et `document_filename` ; `create_template` et un outil de marque
  suivent le même contrat.

## Lot A : la colonne (migration seule)

1. `campaign_recipients.document_code text` nulle, sans défaut ni index. Numéro lu par `npm run migrations` au moment
   d'écrire, sur une copie à jour d'origin.
2. 🔴 `migration=avant`, poussée et appliquée SEULE : l'insertion des destinataires la nomme, c'est un chemin chaud.

## Lot B : l'API et le moteur

1. `schemaDestinataire` et `schemaCorps` (`src/api/envoi-public.ts`) : le champ, ses refus, la recopie sous une place
   de téléchargement (`placesDeTelechargement`), le code posé sur `BuiltRecipient.documentCode`.
2. `raisonNonEnvoyable` et `resoudreCible` : le modèle marqué sans document refusé, le modèle sans en-tête Document
   avec document refusé.
3. Stores de campagne (`src/campaign/store.pg.ts`) : écrire et relire `document_code` aux trois endroits où `variables`
   voyage déjà (insertion, lecture du run, renvoi d'un destinataire).
4. Moteur (`src/campaign/engine.ts`) : l'en-tête n'est plus seulement lu une fois par run. Un destinataire qui porte un
   code passe par une dépendance nouvelle `preparerDocumentDuContact` (celle du scénario) ; code introuvable ou effacé,
   le destinataire échoue avec sa raison, rien ne part. Un run d'un modèle marqué sans aucun code reste refusé entier.
5. Câblage (`src/worker.ts`, `src/index.ts`) : la dépendance passée au moteur, avec `satisfies` sur l'objet du spread.
   🔴 Fichiers de câblage partagés : annonce aux sessions voisines, commit en plomberie.
6. La marque : `POST /v1/templates`, la route `PATCH`, et `src/templates/corps.ts` qui doit CONSERVER une source
   `variable` en position 0 quand la console réenregistre les variables d'un modèle.
7. Les refus des autres chemins passent à `enteteParDestinataire` : Inbox (`envoyerModeleDansLeFil`), carte HubSpot
   (`hubspot-modeles.ts`, `hubspot-conversation.ts`), campagne de la console (`getTemplateHeaderMedia`), bloc de scénario
   (un modèle marqué « par l'API » y est refusé avec sa raison : la fiche n'a pas de document à lui donner).

## Lot C : ce que la fonction embarque

OpenAPI et doc publique (`doc:md`), tarifs et dictionnaire du catalogue MCP, `FONCTION_DES_OUTILS` et les montages,
skill `regles-whatsapp` et FAQ du plugin (`plugin:generer`, version de `plugin.json` montée), fiche d'aide publique et
ses deux traductions (`vitrine:aide`, `vitrine:anglais`, `vitrine:portugais`), `features.md` avec l'empreinte de la
fiche, `documentation.md` (le refus de l'API publique du plan du 2026-11-12 y est écrit), savoir du CSM si un besoin le
cite. Console : hors lot, sauf la conservation de la marque (lot B, point 6).

## Rayon de souffle

- `champDEntete(...) !== null` sert aujourd'hui de test « en-tête par contact » à quatre endroits : chacun, laissé tel
  quel, laisserait partir le fichier d'exemple d'un modèle marqué par l'API. C'est le point que la relecture cherche.
- `resolveHintParams` et `parseParamHints` ignorent la position 0 : une source `variable` en position 0 ne doit entrer
  dans aucune résolution de `{{1}}`…`{{n}}`.
- La recopie dédoublonne par empreinte pour un même numéro : deux réservations au même PDF partagent un code, voulu.
- Le balayage à 30 jours efface le document : un renvoi après ce délai échoue avec sa raison, il ne retombe sur rien.
- Le quota « modèles » et le plafond d'appels comptent l'appel comme aujourd'hui : la recopie n'ajoute aucun compteur.
- `tests/lib-adresse-privee.test.ts` tient l'inventaire des chemins qui lisent une adresse de client : celui-ci y entre.

## Tests

Dans les deux sens, bornés au correctif : chaque refus du contrat ; PDF de 5 Mo plus un octet ; modèle marqué sans
document refusé par l'API, l'Inbox, la carte HubSpot, la campagne et le scénario (mutation : remettre `champDEntete`) ;
le code d'un autre numéro ou d'un autre espace refusé à l'envoi ; le renvoi qui repart avec son document ; la marque
conservée par la console ; position 0 hors des variables ; parité du schéma annoncé (OpenAPI) et appliqué (Zod).
Intégration : insertion et relecture de `document_code`. Auto-attaque, lint et typecheck avant le push.

## Méthode de livraison

Implémenteur par lot et revue humaine du diff, parce que le lot touche le chemin d'envoi de la production, une
migration nommée par un chemin chaud et un fichier personnel recopié chez nous, avec un invariant qu'aucun test
d'unité ne voit seul (le fichier d'exemple ne part jamais à la place). Une relecture indépendante en fin de lot B.
L'essai réel qui clôt la feature : par l'API, sur l'espace SANDBOX, un modèle marqué envoyé au numéro d'essai de Julien
avec un PDF à son nom, qui arrive en document sous ce nom ; le même appel sans `document` est refusé en 422 et rien
n'arrive ; un renvoi du premier repart avec le même PDF.

## Déploiement

A seul (`migration=avant`), relu en base (colonne, type, nullabilité). Puis B (API et workers ensemble, `migration=aucune`).
Puis C : la doc et la vitrine après l'API, le plugin en dernier (`plugin.yml`, version montée). Retour arrière de B :
l'image d'avant ignore la colonne, rien à défaire.
