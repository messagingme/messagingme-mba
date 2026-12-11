# CSM de la console : les corrections de l'essai 371 (chaque flèche au bon endroit)

Essai 371 joué par Julien le 2026-12-11 sur la SANDBOX (« Branchez mon CRM pour que l'agent crée une demande »). Trois
écarts, tous du même ordre : la flèche ne vise pas l'endroit EXACT (Julien : « la grande difficulté c'est vraiment d'être
fin [...] particulièrement si tu demandes au client de faire des trucs »).

1. « par notre connecteur d'API » : la flèche visait le système HubSpot, déplié par un pas précédent, alors que Julien
   venait de dire « CRM maison » ; il fallait l'entrée « Connecteurs API » du menu. Cause : aucun objet ne désigne un
   ÉCRAN, et le modèle s'est rabattu sur le seul système qu'il avait en tête.
2. « 1. Regardez les valeurs d'essai. 2. Cliquez « Essayer » » : une seule flèche, vers le premier geste. Julien en veut
   une par geste.
3. « l'outil creer_demande_crm » : la flèche visait tout l'onglet Outils de l'agent ; il fallait le bouton « Activer » de
   CET outil, le geste qui reste au client. Cause : aucun objet ne désigne un outil d'agent ni son bouton, et l'action
   qui le rattache entourait l'onglet entier.

## Méthode de livraison

En direct, par moi, puis UNE relecture indépendante du diff : c'est le panneau que voient les clients et la consigne du
modèle (la production emprunte ce chemin), mais c'est réversible, sans migration, et vérifiable par des tests unitaires
et e2e. L'essai réel 374 (le 371 rejoué par Julien sur la SANDBOX) clôt la livraison.

## Tâches

- **A. Un écran se désigne** : `objet:ecran:<clé de la carte>` (les clés d'`emmener`) vise l'entrée du menu
  (`nav-entree-<clé>`, posé sur chaque entrée de la barre). Son adresse vient d'une table émise par `npm run aide:carte`
  dans `web/lib/partage/ecrans-console.ts` : la barre reste la seule source, et le test de la carte compare l'émission.
  La consigne : une fonction en général se lie par son écran, jamais par un objet qui y vit.
- **B. Un outil d'agent se désigne** : `objet:agent_outil:<agent>_<outil>` (sa ligne, une mention) et
  `objet:agent_outil_activer:<agent>_<outil>` (son bouton « Activer », un geste). `attach_connector_call` et
  `add_agent_tool` entourent la ligne de l'outil posé (plus l'onglet entier), et leur résultat dit le geste qui reste,
  lien exact compris, puisque l'outil naît inactif.
- **C. Une flèche par geste** : un message entoure chacun des gestes qu'il demande (trois au plus, sur l'écran du
  premier), une flèche par geste ; une mention seule garde sa flèche unique, et le bloc des alternatives de la page du
  numéro ne change pas. Le cadre du panneau devient une liste ; chaque cadre s'efface au clic sur son élément.

## Interfaces

`liensAOuvrir` (`web/lib/csm-texte.ts`, `lienAOuvrir` en devient le premier) ; les types `ecran`, `agent_outil`,
`agent_outil_activer` de `OBJETS_CSM` et `TESTID_CSM.entreeDuMenu` (`web/lib/partage/cibles-console.ts`) ;
`ECRANS_CONSOLE` (émis) ; `CIBLES_DES_ECRITURES` et `GESTES_DES_ECRITURES` d'`attach_connector_call` et
d'`add_agent_tool` (`src/csm/console/cibles.ts`).

## Tests

`tests/csm-texte.test.ts` (les gestes d'un message, l'ordre, le plafond), `tests/csm-cibles.test.ts` (les zones des
trois types, chaque lien de geste résolu), `tests/aide-carte.test.ts` (la table émise à jour), e2e `csm-panneau` (deux
flèches pour deux gestes, l'entrée du menu, le bouton « Activer »). Chaque test vérifié dans les deux sens.

## Déploiement

Pousser : Vercel publie la console. Puis l'API (`migration=aucune`), pour la consigne et les gestes des deux outils,
approuvée par Julien. L'ordre est libre : un lien qu'une console ne connaît pas reste du texte, et une console en avance
attend des liens que le modèle n'écrit pas encore.

## Essai réel qui clôt

371 rejoué : la flèche d'un écran sur son entrée du menu, deux flèches pour deux gestes, et le bouton « Activer » de
l'outil rattaché (`docs/prive/ESSAIS-REELS.md`).
