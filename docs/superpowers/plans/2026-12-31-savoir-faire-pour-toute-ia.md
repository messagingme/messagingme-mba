# Le savoir-faire du CSM pour toute IA branchée au serveur MCP

Relevé du 31 décembre 2026 : les recettes du CSM (neuf besoins, la méthode, la table des outils du client) ne se lisent que dans la console et
dans le plugin de Claude Code. Une IA branchée au serveur MCP sans le plugin a les outils, pas la méthode ; or c'est par elle que les espaces
Free travaillent. Accord de Julien du même jour.

## Ce qui change

Un outil de lecture de plus sur `/mcp`, `get_playbook` : sans `topic`, la méthode et l'index ; avec `topic`, la recette d'un besoin, le format de la
fiche de besoin, la table d'une famille d'outils du client ou les règles de WhatsApp. Le texte vient de la source unique du CSM (`src/csm/`), par
un troisième lecteur : après Claude Code (les fichiers de la compétence) et la console (le panneau), une IA par le serveur.

Ce que ce lecteur change au texte : ni « compétence » ni fichier (un `topic` de l'outil à la place), et un niveau dont cette connexion ne porte pas
les outils (une clé d'API, une portée de lecture seule) se propose sans se construire, au lieu d'envoyer l'IA vers un outil absent.

## Fermé, et pour qui

- Fermé à tous, sauf les espaces de `MCP_EVENEMENTS_ESPACES` (la SANDBOX) : la relecture du plugin par OpenAI court, et `/mcp` répond à tout autre
  espace exactement comme avant (ni l'outil dans `tools/list`, ni sa phrase dans `initialize`, et son appel reste « outil inconnu »).
- L'outil vit hors du catalogue tant qu'il est fermé : ni la documentation, ni le compte d'outils des tarifs, ni le plugin n'en parlent.
- Lot 1 : toute IA sauf un client d'OpenAI. Les recettes nomment nos formules et leurs prix, que la règle 5.1 d'OpenAI interdit dans ChatGPT et
  Codex (la compétence `accompagner` est déjà hors de leur plugin pour cette raison).
- Lot 2 : la variante sans vente, pour ChatGPT et Codex : aucune formule, aucun prix, et pour chaque niveau s'il est compris dans la formule de
  l'espace. Tenue par un test qui la relit en entier.
- L'ouverture est un lot à part, sur un mot de Julien après la réponse d'OpenAI : l'outil entre au catalogue, avec la documentation, les tarifs, le
  plugin, les fiches d'aide et la FAQ.

## Interfaces

- `methode(cible)` : une troisième cible, `ia`. Le texte de `claude_code` et celui de `console` ne bougent pas d'un octet.
- `src/csm/consigne.ts` : `sujetsDuGuide()`, et `guidePourUneIa(sujet, { voit, devise, formule })`, qui rend le texte ou `null` ; `formule` (ce
  que la formule de l'espace comprend) fait la variante sans vente.
- `src/mcp/guide.ts` : l'outil, et `avecLeGuide(deps, ctx)`, qui l'ajoute au catalogue d'un appel quand l'espace est ouvert.
- `DepsMcp.guide.ouvertA(tenantId)`.

## Tests

Fermé : `tools/list`, `initialize` et l'appel de l'outil sont ceux d'avant, octet pour octet. Ouvert : l'outil est listé en tête, chaque sujet se
rend, un sujet inconnu est refusé avec la liste. Le texte d'une IA ne dit ni « Claude », ni « compétence », ne renvoie qu'à des sujets qui existent
et ne nomme que des outils du catalogue. Un niveau hors de portée de la connexion ne livre ni ses outils ni sa recette. La compétence du plugin et
la consigne de la console sortent inchangées. Chaque garde vérifiée dans les deux sens.

## Méthode de livraison

En direct, une relecture indépendante en fin de lot : un outil de lecture, fermé par un interrupteur, sans migration ni envoi ; ce qui compte
(le texte servi, et rien de changé quand c'est fermé) se vérifie par des tests. L'essai réel qui clôt la feature se joue sur la SANDBOX, après
le déploiement (dernière section).

## Déploiement

API seule, `migration=aucune`. Le plugin ne change pas.

## L'essai réel qui clôt

Sur la SANDBOX : l'outil lu par la connexion de Claude à la SANDBOX (la méthode, puis une recette), puis une IA sans plugin à qui Julien dit
« je veux rappeler leurs rendez-vous à mes clients » : elle doit lire la recette d'elle-même et poser ses questions avant de construire.
