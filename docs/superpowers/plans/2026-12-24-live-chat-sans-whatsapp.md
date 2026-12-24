# Plan : le chat du site, pour un client sans WhatsApp

Conception : [le chat du site, pour un client sans WhatsApp](../specs/2026-12-24-live-chat-sans-whatsapp-design.md), approuvée par Julien
le 24 décembre 2026.

## Méthode de livraison

**Implémenteur par lot, puis UNE relecture indépendante du diff**, en deux livraisons. L'essai gratuit, le crédit offert et l'envoi d'un
formulaire sont des chemins que la production emprunte, et l'offre du crédit porte un invariant invisible (une fois par espace, borne du
jour). Essai réel qui clôt : un espace neuf, sans numéro, de l'inscription au premier visiteur répondu par l'agent IA, chronométré.

## Contraintes

- Rien ne change pour un espace dont le chat est fermé (`CHAT_SITE_ESPACES`) : ni un texte, ni un refus, ni une route.
- Les tests d'aujourd'hui sur l'essai, le crédit, les formulaires et le tunnel passent SANS modification (ajouts permis).
- Un chat « ouvert » = un widget actif qui ouvre le site (`widgets.actif and ouvre = 'site'`), dans un espace où le chat est permis.
- La console tolère une API plus ancienne ; sept langues ; aucune réponse choisie d'avance.

## Livraison A : le serveur

**A1. Migration (numéro lu au moment du push), `avant`** : `flows.meta_id text null`, index unique partiel. Rien à reprendre.

**A2. L'essai.** `src/offres/essai.pg.ts` : `A_SON_NUMERO` devient `A_UN_CANAL` (un numéro, ou une fiche `visiteur_id`, servie par l'index de la
0376). `VueOffre.essai` dit s'il attend « un numéro » ou « un canal ». Refus sans le mot « numéro » quand le chat est ouvert.
Tests : un essai en attente part au premier visiteur, pas avant ; un numéro le lance toujours ; un espace agence, jamais ; posé
APRÈS un premier visiteur, il part tout de suite.

**A3. Le crédit.** `offrirALOuvertureDuChat(client, tenantId, montantMicroEur, parJour): Promise<number>` (`src/agent/credits.pg.ts`), clé
`chat:<espace>`, verrou consultatif pour la borne du jour, jamais dans l'espace d'une agence. Réglage `CREDIT_OFFERT_CHAT_PAR_JOUR` (20 ;
0 éteint). Appelé après un `creerWidget` ou un `modifierWidget` réussi qui laisse un chat ouvert ; son échec n'empêche jamais d'enregistrer.
Alerte Telegram avec la dernière offre du jour, avant le premier refus. 🔴 Un `$n` ne sert pas de `uuid` ET de texte (42P08).
Tests (intégration) : une fois par espace, même après le numéro, et l'inverse ; la 21e du jour refusée puis due ; deux ouvertures
simultanées ; bulle WhatsApp : rien ; chat éteint : rien.

**A4. Les formulaires.** Sans compte WhatsApp ET avec le chat permis, `creerFormulaireDepuisSaisie`, `modifierBrouillon`,
`dupliquerFormulaire`, `publierFormulaire` et `supprimerFormulaire` n'appellent pas Meta ; identifiant `site_` et 32 hexadécimaux.
`porterChezMeta(tenant, flowId)` : crée et publie chez Meta sous le MÊME `ref`, écrit `meta_id` ; un refus de Meta efface le brouillon
distant et rend sa raison. `meta_id` rempli = publié chez Meta, toujours.
- L'envoi WhatsApp (`envois-bloc.ts`, le seul endroit) : l'identifiant de Meta au message et à l'écran d'entrée, le nôtre au jeton. Absent de
  Meta : refus qui nomme le formulaire.
- Boutons d'un modèle et messages de l'agent de Meta : `isPublished` et `listPublies` écartent ce qui n'est pas chez Meta.
- 🔴 « Rafraîchir » : un formulaire connu par son `meta_id` n'est pas importé une seconde fois.
- Suppression : la vérification chez l'agent de Meta ne se fait que si le formulaire y est.
Tests : chacun de ces points ; un formulaire d'aujourd'hui part à l'identique, octet pour octet.

**A5. L'état.** `EtatDemarrage.chat`, `mise-en-service` (l'étape `connecter_numero` ne bloque plus un espace dont le chat est ouvert), et
`balayerAccompagnement` (`chatOuvert` : pas de `relance_numero`). « Activation » dans /ops montre « chat ouvert ».

**A6. La Free.** Le module `widgets` s'ouvre à elle quand le chat lui est permis, et l'écran avec lui.

## Livraison B : la console

> **B1 est abandonnée et B2 réduite** (Julien, 24 décembre au soir) : l'inscription ne parle pas du chat, l'Accueil n'a que la ligne « Live Chat » de
> « Canaux et services », et le canal s'appelle « Live Chat » partout (`tests/nom-du-live-chat.test.ts`). L'essai qui clôt : un client qui a son
> numéro l'allume depuis l'Accueil et répond à son premier visiteur ; un espace neuf s'inscrit sans en lire un mot.

**B1. Le tunnel.** Après la formule : « Où vos clients vous écriront-ils ? » (trois cartes, rien de choisi, la suite montée après la réponse,
réponse gardée dans l'onglet pour CET espace). « Dans le chat » : nom, couleur, accueil, aperçu vivant dans un cadre (l'adresse de
l'API entre dans `frame-src`, `web/next.config.mjs`), « Qui répond ? » (le réglage de l'espace, jamais celui du widget), code à copier, envoi au
webmestre. « Les deux » : le chat, puis le numéro. Chat pas permis : la question n'existe pas, le tunnel est celui d'aujourd'hui.

**B2. L'Accueil.** Carte « Votre chat », « Ajouter WhatsApp » en proposition, ligne « Chat du site » dans « Canaux et services », première
étape de « Bien démarrer ».

**B3. Les formulaires.** « Ajouter à WhatsApp », la pastille « Site seulement ».

Tests : e2e du tunnel (les trois réponses, rechargement, téléphone, tablette 768, sept langues), Accueil avec et sans chat, API
ancienne. Captures montrées à Julien avant le push.

## Déploiement

A : migration `avant`, workers, API. B poussée APRÈS le déploiement de A. Sondes : l'essai et le crédit par le vrai code en lecture
seule ; la réception WhatsApp avant et après. Coordination : partir de `main` une fois poussé le lot « Business : HubSpot et l'analyse, outils par formule » de
la session « Onboarding tunnel page redesign » (il touche `ChoixOffre.tsx`, `CarteFormule.tsx`, `src/offres/offres.ts`, `src/server.ts` et les
dictionnaires ; elle n'a rien en cours dans `connecter-whatsapp/page.tsx` ni `demarrer.ts`, dit le 24 à 11 h). Prévenir celle qui tient
« Activation » dans /ops.
