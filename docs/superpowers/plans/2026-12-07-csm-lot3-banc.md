# CSM virtuel, lot 3 : le banc

Le 2026-12-07 au soir, l'essai C1 (n° 358) a réussi son premier besoin, puis Julien a arrêté : chaque besoin coûte une
vingtaine de gestes. Il a choisi le banc, « sans vos gestes » : un client simulé rejoue un besoin avec le CSM sur la
SANDBOX, une grille note la séance, et le banc rejoue à sa place les besoins restants de l'essai (2, 4, 5 et la reprise).
Le plan du lot 2 lui remet `consigneDuCsm()` et les cas types, qui sont les clients du banc.

## Les décisions (prises le 2026-12-07, Julien ayant délégué en choisissant le banc)

1. **Le CSM tourne comme chez un client** : Claude Code en mode non interactif (`claude -p`, puis `--resume`), dans la
   configuration vierge de l'essai C1 (`C:\essai-csm-vierge`, `CLAUDE_CONFIG_DIR`, connecteurs du compte coupés), avec
   le plugin publié et la compétence `accompagner` de projet, en mode automatique, sur la SANDBOX. Mesuré : un appel lit
   l'espace sans aucun refus ; aucune clé d'API n'est requise (le compte de Julien). Mesuré en route : les plugins
   synchronisés du compte se chargent encore, et la mémoire automatique relie les séances ; chaque appel coupe les deux
   (`--settings`, `enabledPlugins` et `autoMemoryEnabled`).
2. **Le client est un second Claude Code, sans outil, sans serveur MCP ni compétence** (`--tools ""`,
   `--strict-mcp-config`, `--disable-slash-commands`, Sonnet). Il joue un cas type et une fiche de faits (son outil, son
   adresse, son choix), ne donne jamais de secret, dit oui quand on lui demande son accord, et décline l'essai au
   téléphone.
3. **Le banc ne clique jamais une page du oui** : la séance s'arrête au premier bouton rendu, ou après un nombre de tours.
   Le clic reste un geste d'administrateur.
4. **La grille a deux étages** : une part mécanique, sur la trace des outils (l'espace lu d'abord, aucune écriture au
   premier tour, jamais le secret d'un webhook par la conversation, le vouvoiement, jamais « il suffit d'écrire »,
   l'adresse du bouton donnée en entier) ; puis un juge (Sonnet) qui note les règles de jugement de la méthode et
   l'attendu du cas type, en JSON lu par Zod (`safeParse`).
5. **Un rapport par séance** dans `docs/prive/banc-csm/` (non versionné) : la conversation, les outils appelés, la grille, le
   coût. Ce que la séance écrit dans la SANDBOX (brouillons, modèles soumis à Meta, agents créés ou repris, boutons
   préparés) y est listé ; rien ne part à un client sans clic, et les deux envois directs à un contact sont refusés au
   CSM.

## Livraison unique

- `src/csm/banc.ts` (pur) : les séances, le client et le juge (leurs consignes), la lecture de la trace `stream-json`, la
  grille mécanique, le rapport.
- `scripts/csm/banc.ts` (`npm run csm:banc -- <séance>`) : la boucle client et CSM, l'arrêt, le juge, l'écriture du
  rapport.
- Les séances : `agenda` (l'étalonnage, déjà joué à la main), `qualification` (un agent IA existant, les trois tours,
  puis la page du oui), `rappel` (la réutilisation d'une automation), `repondeur` (le répondeur hors horaires), `reprise`
  (`repondeur` coupé au bouton, puis une session neuve qui doit relire et ne rien recréer).

## Tests

Unitaires, sans réseau : la lecture d'une trace `stream-json` de fixture, chaque règle de la grille mécanique sur une
trace qui la respecte et une qui l'enfreint, le schéma du juge (une réponse mal formée refusée), le repérage du bouton,
la consigne du client (jamais de secret). Avant le push : `npm test`, `npm run typecheck`, `npm run lint`, l'auto-attaque.

## Déploiement

Aucun : un outil de poste, ni route, ni migration, ni plugin.

## Méthode de livraison

En direct, parce que c'est un outil de poste hors production (rien n'est déployé, rien ne part à un client sans clic
dans la SANDBOX), réversible par un commit, et que sa partie mécanique se juge sur des traces de fixture, tenues par des tests
vérifiés dans les deux sens. Une seule relecture indépendante en fin de lot. L'essai réel qui clôt le lot : le banc
rejoue le besoin 1, déjà joué à la main le 2026-12-07, et doit retrouver ses constats ; puis il joue les besoins 2, 4,
5 et la reprise de l'essai C1, dont les résultats entrent dans `docs/prive/ESSAIS-REELS.md`.
