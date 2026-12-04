# Formulaire WhatsApp écrit en JSON (Contenu > Formulaires)

Demande de Julien (2026-12-04) : écrire un Flow JSON Meta complet dans la console, avec des listes conditionnelles,
et qu'il parte tel quel dans le compte Meta, sans endpoint (pas le montage de Keolis Auxerre).

## Conception (approuvée le 2026-12-04)

- **Créer** : « Créer en JSON » à côté de « Créer un formulaire ». Un nom, le JSON tel qu'écrit, envoyé à Meta
  sans retouche (le texte même, pour que les numéros de ligne des erreurs de Meta collent à ce qu'on voit). Les
  erreurs de Meta s'affichent une par une, avec leur ligne.
- **Refus avant Meta** : JSON illisible, pas un objet avec `version` et `screens`, ou un JSON qui appelle un serveur
  (`data_api_version`, action `data_exchange`) : Messaging Me ne fournit pas d'endpoint.
- **Ce que devient le formulaire** : une ligne comme un formulaire importé du Business Manager (`ref` nul, pas de
  structure en base). Tout ce qui existe pour eux s'applique déjà : liste, publication, suppression, sorties lues
  dans le JSON chez Meta, rangement par le bloc Formulaire d'un scénario.
- **Modifier** : un brouillon SANS structure en base (créé en JSON ou dans le Business Manager) se modifie en JSON
  (`/assets`). Un brouillon du constructeur visuel ne se modifie pas en JSON (sa structure en base divergerait).
- **Voir le JSON** de n'importe quel formulaire (lu chez Meta), pour partir d'un existant : ouvre la création en
  JSON pré-remplie.
- **Claude** : `create_whatsapp_form` et `update_whatsapp_form` acceptent `flow_json` à la place de `screens` ;
  `get_whatsapp_form` rend le JSON sur demande (`with_flow_json`).
- **Hors périmètre** : tout endpoint ; le rangement des réponses au niveau du formulaire (il se fait sur le bloc,
  comme pour un formulaire du Business Manager).

## Approches considérées

1. **Mode JSON brut qui réutilise le circuit « formulaire du Business Manager »** (retenue) : aucune migration,
   lecture des sorties et rangement déjà éprouvés.
2. Traduire le JSON Meta vers notre modèle d'écrans : impossible pour `If`, `update_data` et tout ce que le
   constructeur ne sait pas représenter, ce qui est précisément le besoin.
3. Stocker le JSON chez nous et le rejouer : doublon de ce que Meta garde déjà, deux vérités.

## Méthode de livraison

**En direct**, puis une relecture indépendante en fin de lot : changement isolé et réversible (un brouillon chez
Meta ne touche personne), parce que l'envoi et l'enregistrement des réponses passent par du code existant et inchangé.
L'essai réel qui clôt le lot est décrit plus bas. Ordre de mise en ligne : le serveur d'abord (commit et déploiement de
l'API), la console ensuite, pour qu'aucun écran n'appelle une route absente.

## Tâches

1. `src/meta/flows.ts` : `createRaw(waba, name, texte)` et `updateDraftRaw(flowId, texte)` ; les erreurs de
   validation gardent ligne et colonne ; `flowJson(flowId)` rend le JSON lu.
2. `src/meta/flow-sorties.ts` : `appelleUnEndpoint`, `porteUnRefInterne`, `sansRefInterne` ; le parcours borné
   devient linéaire (relecture : un JSON piégé gelait l'API).
3. `src/http/flows.ts` : `lireFlowJsonSaisi` (texte ou objet, plafond 4 Mo, forme minimale, refus endpoint et
   `_ref`) ; « Dupliquer » d'un formulaire sans structure en fait une copie JSON ; création et
   modification branchent sur `flow_json` ; `GET /tenants/:t/flows/:id/json`. Erreurs Meta en 422 avec la liste.
4. `src/mcp/outils-formulaires.ts` : `flow_json` sur create et update, `with_flow_json` sur get.
5. Console : `web/components/FlowJsonEditeur.tsx`, boutons sur la page et les cartes, client API.
6. Tests : unitaires des gestes (création, modification, refus), du refus d'endpoint, des outils ; `doc:md`,
   suite `web/`, auto-attaque, lint, typecheck.
7. Doc : `features.md` § Formulaires et sa fiche `creer-un-formulaire-whatsapp.md` (empreinte), `documentation.md`,
   journal.

## Essai réel qui clôt

Sur la SANDBOX : un formulaire JSON où une liste déroulante (région) change les options d'une seconde (ville) par
`update_data`, publié, envoyé par un bloc Formulaire au +33633921577, rempli depuis le téléphone, réponses rangées
dans la fiche.
