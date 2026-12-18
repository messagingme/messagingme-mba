# Parité des deux CSM, lot 3 : l'offre annoncée, plan d'exécution

Spec : `docs/superpowers/specs/2026-12-16-parite-des-deux-csm-design.md`, § « Les lots » (lot 3).

## Le constat

- Un outil MCP fermé à l'offre d'un espace reste listé et ne refuse qu'À L'APPEL, avec le lien de l'offre
  (`src/mcp/serveur.ts`, le gel de l'offre). Sa description ne dit jamais quelle offre l'ouvre : Claude Code (et tout
  client MCP) ne peut dire « il faut le Solo » qu'après un refus, alors que la méthode du CSM commande « l'offre et ses
  limites d'abord ». 199 des 345 outils sont fermés à la Free (109 au Solo, 45 au Business, 45 à l'Entreprise).
- La compétence `accompagner` du plugin se génère sur le poste, sans les prix de Stripe : sa liste des offres omet le Solo
  (`offresAnnoncees`, `src/csm/consigne.ts`), alors qu'il est en vente depuis le 2026-12-16. Claude Code ne peut donc pas
  nommer le Solo comme la plus petite offre qui ouvre une demande.

## Tâche 1 : l'offre dans `tools/list`

- `src/offres/offre-des-outils.ts` : la plus petite offre PROPOSABLE qui ouvre une fonction (le Solo seulement en vente,
  la même règle que les refus, `soloEnVente`).
- `src/mcp/serveur.ts`, `descriptionOutil` : un outil dont la `fonction` n'est pas nulle finit sa description par une
  phrase dérivée, « Plan: Solo or above. » (en anglais, comme les descriptions). Pas pour un client d'OpenAI (catalogue
  sans vente, `src/mcp/vente.ts`). Les descriptions écrites (`OUTILS`) ne changent pas : la doc générée non plus.
- Le CSM de la console lit le même catalogue (`chercher_outils`, `lire_outil`) : rien à y ajouter.

## Tâche 2 : le Solo dans la compétence du plugin

- `OptionsConsigne` gagne un choix explicite des offres en vente ; `scripts/plugin/generer.ts` le pose (le plugin parle au
  service de production, où le Solo est en vente). La console garde sa lecture de Stripe.
- `SKILL.md` reste sous 20 000 caractères : la place se reprend dans la partie propre à la compétence, sans retirer de
  règle. Le plugin monte d'une version dans les deux manifestes.

## Tests

- Chaque outil fermé de `tools/list` finit par sa phrase, dérivée de `DROITS` (un outil ouvert n'en a pas) ; le client
  d'OpenAI n'en reçoit aucune ; sans Solo en vente, la phrase dit Pro.
- La compétence générée nomme le Solo et son prix ; la consigne de la console suit toujours Stripe.
- Gardes vues rouges par mutation. Avant le push : typecheck, lint, auto-attaque, la suite.

## Déploiement

Sans migration : l'API, puis la publication du plugin.

## Méthode de livraison

**Implémenteur par lot, avec une relecture indépendante et la revue du diff**, parce que `tools/list` est lu par chaque
client MCP en production et que la phrase y est dérivée d'invariants que le compilateur ne voit pas (l'ordre des offres,
le Solo seulement en vente, le catalogue sans vente d'OpenAI).

**Essai réel qui clôt :** après le déploiement, la liste des outils lue par le connecteur Messaging Me d'une session
Claude Code (reconnecté) porte l'offre de chaque outil fermé (`launch_campaign` : Solo ; `connect_rcs_channel` :
Entreprise), et le plugin publié nomme le Solo dans sa liste des offres. Pas de mesure au banc (décision de Julien).
